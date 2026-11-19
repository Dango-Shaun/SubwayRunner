import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  LANE_COUNT,
  LANE_WIDTH,
  LANE_HEIGHT,
  laneX,
  SEGMENT_LENGTH,
  SEGMENT_COUNT,
  TRACK_START_Z,
  RECYCLE_Z,
  COLORS,
  RAIL,
  THEME_PLAN,
} from '../core/constants.js';

const THEME_INDEX = { street: 0, tunnel: 1, viaduct: 2 };
const THEME_NAMES = ['street', 'tunnel', 'viaduct'];

/**
 * 一条车道上的铁路轨道几何（道床 / 枕木 / 钢轨），按整段合并成 3 个几何。
 *
 * 为什么要合并：每段 3 条道 × (20 根枕木 + 2 条钢轨) ≈ 66 个物体，
 * 12 段就是 800 个 Mesh。合并后每段只有 3 个 Mesh，且所有段共享同一份几何。
 *
 * 枕木间距必须整除 SEGMENT_LENGTH，否则每段首尾的枕木间距会不一致，
 * 循环复用时接缝处会出现一眼可见的"疏密断层"。
 */
function buildRailwayGeometry() {
  const ballastParts = [];
  const tieParts = [];
  const railParts = [];
  const tieCount = Math.round(SEGMENT_LENGTH / RAIL.tieSpacing);

  for (let lane = 0; lane < LANE_COUNT; lane++) {
    const cx = laneX(lane);

    // 道床：略宽于轨距的深色带，顶面只比路面高 1cm，不干扰玩家脚底
    const bed = new THREE.BoxGeometry(2.62, 0.012, SEGMENT_LENGTH);
    bed.translate(cx, 0.004, 0);
    ballastParts.push(bed);

    // 枕木：沿 Z 均布，底面略陷入道床，避免悬空
    for (let t = 0; t < tieCount; t++) {
      const z = -SEGMENT_LENGTH / 2 + RAIL.tieSpacing / 2 + t * RAIL.tieSpacing;
      const tie = new THREE.BoxGeometry(2.36, 0.07, 0.26);
      tie.translate(cx, 0.025, z);
      tieParts.push(tie);
    }

    // 两条钢轨：轨腰 + 轨头，轨头顶面 = RAIL.topY（车轮底面对齐这里）
    for (const side of [-1, 1]) {
      const x = cx + side * RAIL.gaugeHalf;
      const web = new THREE.BoxGeometry(0.055, 0.06, SEGMENT_LENGTH);
      web.translate(x, 0.045, 0);
      railParts.push(web);
      const head = new THREE.BoxGeometry(0.115, 0.03, SEGMENT_LENGTH);
      head.translate(x, 0.09, 0);
      railParts.push(head);
    }
  }

  return {
    ballast: mergeGeometries(ballastParts),
    ties: mergeGeometries(tieParts),
    rails: mergeGeometries(railParts),
  };
}

// ---------- 分段主题装饰 ----------
// 三种主题按段交错铺开，段循环时按"在队列中的位置"重新分配，保证相邻段永远不同主题。
// 所有装饰都只挂在段 Group 上，不参与高度场、碰撞与玩家位置。
const THEME_COLORS = {
  tunnelTile: 0xc3ccd6, // 浅灰瓷砖：受光后能看清细节，不再是漆黑一团
  tunnelGrout: 0x8793a2, // 瓷砖缝 / 腰线
  tunnelLight: 0xfff6da, // 顶灯灯管
  tunnelFixture: 0x5b6775, // 灯罩与管线
  tunnelRing: 0x9aa6b4, // 管片环门框
  viaductDeck: 0x3e4a63,
  viaductRail: 0x6c7f9e,
};

/**
 * 现实地铁隧道风格：浅灰瓷砖墙 + 分缝 + 深色腰线 + 广告牌 + 通风管 + 贯穿顶灯 + 两端管片环。
 *
 * 关键：墙面用受光的浅色 Lambert，而不是深色 Basic —— 之前那版 0x2c3546 深灰墙
 * 在隧道里看起来就是一整块黑板。瓷砖缝和广告把尺度感做出来，才像"地铁隧道"。
 * 顶棚 y=9.8（内面 9.62）高于喷气飞行时的相机最高点 9.06m（6.2 + 5.2×0.55），
 * 相机始终在隧道内部，喷气背包飞行也不会穿顶。
 */
function buildTunnelDecor() {
  const wallParts = [];
  const groutParts = [];
  const fixtureParts = [];
  const lightParts = [];
  const ringParts = [];
  const adParts = [];

  const wallMat = new THREE.MeshLambertMaterial({ color: THEME_COLORS.tunnelTile, side: THREE.DoubleSide });
  const groutMat = new THREE.MeshLambertMaterial({ color: THEME_COLORS.tunnelGrout });
  const fixtureMat = new THREE.MeshLambertMaterial({ color: THEME_COLORS.tunnelFixture });
  const lightMat = new THREE.MeshBasicMaterial({ color: THEME_COLORS.tunnelLight });
  const ringMat = new THREE.MeshLambertMaterial({ color: THEME_COLORS.tunnelRing });
  const adMats = [
    new THREE.MeshBasicMaterial({ color: 0x3b82f6 }),
    new THREE.MeshBasicMaterial({ color: 0x14b8a6 }),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
  ];

  // 墙体与顶棚（9.8m 高：给喷气背包飞行和抬升后的相机留出净空）
  for (const side of [-1, 1]) {
    const wall = new THREE.BoxGeometry(0.36, 9.8, SEGMENT_LENGTH);
    wall.translate(side * 5.95, 4.9, 0);
    wallParts.push(wall);
  }
  const roof = new THREE.BoxGeometry(12.26, 0.36, SEGMENT_LENGTH);
  roof.translate(0, 9.8, 0);
  wallParts.push(roof);

  for (const side of [-1, 1]) {
    const innerX = side * 5.78; // 比墙面内侧再往里 2cm，避免 z-fighting

    // 瓷砖横缝：每 1.5m 一条
    for (let y = 0.75; y < 9.5; y += 1.5) {
      const seam = new THREE.BoxGeometry(0.02, 0.035, SEGMENT_LENGTH);
      seam.translate(innerX, y, 0);
      groutParts.push(seam);
    }
    // 瓷砖竖缝：每 2m 一条（覆盖整面墙高）
    for (let z = -SEGMENT_LENGTH / 2 + 2; z < SEGMENT_LENGTH / 2; z += 2) {
      const seam = new THREE.BoxGeometry(0.02, 8.6, 0.035);
      seam.translate(innerX, 4.4, z);
      groutParts.push(seam);
    }

    // 腰线：现实隧道常见的深色瓷砖带
    const belt = new THREE.BoxGeometry(0.045, 0.3, SEGMENT_LENGTH);
    belt.translate(side * 5.78, 1.5, 0);
    groutParts.push(belt);

    // 通风管 / 线缆：墙上部一条深色管道
    const duct = new THREE.BoxGeometry(0.16, 0.16, SEGMENT_LENGTH);
    duct.translate(side * 5.75, 5.9, 0);
    fixtureParts.push(duct);

    // 广告牌：每侧两块，相邻段颜色轮转不了（模板共享），这里用两个色差明显的色块
    for (const z of [-6, 6]) {
      const frame = new THREE.BoxGeometry(0.07, 1.15, 2.35);
      frame.translate(side * 5.77, 3.0, z);
      fixtureParts.push(frame);
    }
  }

  // 广告面板：单独一组，材质颜色不同 -> 不能和别的合并
  const adSpecs = [
    { x: -5.72, z: -6, mat: 0 },
    { x: -5.72, z: 6, mat: 1 },
    { x: 5.72, z: -6, mat: 2 },
    { x: 5.72, z: 6, mat: 0 },
  ];
  const adGroups = adMats.map(() => []);
  for (const spec of adSpecs) {
    const panel = new THREE.BoxGeometry(0.03, 0.96, 2.1);
    panel.translate(spec.x, 3.0, spec.z);
    adGroups[spec.mat].push(panel);
  }

  // 顶灯：灯罩 + 灯管都贯穿整段（不留间隙），段与段拼接后就是连续灯带
  for (const x of [-2.5, 0, 2.5]) {
    const fixture = new THREE.BoxGeometry(0.44, 0.14, SEGMENT_LENGTH);
    fixture.translate(x, 9.62, 0);
    fixtureParts.push(fixture);
    const tube = new THREE.BoxGeometry(0.26, 0.05, SEGMENT_LENGTH);
    tube.translate(x, 9.52, 0);
    lightParts.push(tube);
  }

  // 两端管片环门框：地铁隧道由预制环片拼成，接缝处有一圈凸出的环
  for (const zEnd of [-SEGMENT_LENGTH / 2 + 0.2, SEGMENT_LENGTH / 2 - 0.2]) {
    for (const side of [-1, 1]) {
      const ring = new THREE.BoxGeometry(0.5, 9.4, 0.36);
      ring.translate(side * 5.82, 4.7, zEnd);
      ringParts.push(ring);
    }
    const topRing = new THREE.BoxGeometry(11.8, 0.5, 0.36);
    topRing.translate(0, 9.4, zEnd);
    ringParts.push(topRing);
  }

  const group = new THREE.Group();
  group.name = 'theme-tunnel';
  group.add(new THREE.Mesh(mergeGeometries(wallParts), wallMat));
  group.add(new THREE.Mesh(mergeGeometries(groutParts), groutMat));
  group.add(new THREE.Mesh(mergeGeometries(fixtureParts), fixtureMat));
  group.add(new THREE.Mesh(mergeGeometries(lightParts), lightMat));
  group.add(new THREE.Mesh(mergeGeometries(ringParts), ringMat));
  adGroups.forEach((parts, i) => {
    if (parts.length) group.add(new THREE.Mesh(mergeGeometries(parts), adMats[i]));
  });
  group.visible = false;
  return group;
}

/** 高架：路面下方的桥面与斜撑 + 镂空侧栏，营造悬空感 */
function buildViaductDecor() {
  const deckParts = [];
  const railParts = [];
  const deckMat = new THREE.MeshLambertMaterial({ color: THEME_COLORS.viaductDeck });
  const railMat = new THREE.MeshLambertMaterial({ color: THEME_COLORS.viaductRail });

  // 桥面：在路面下方 1.3m，宽度略窄于赛道
  const deck = new THREE.BoxGeometry(10, 0.4, SEGMENT_LENGTH);
  deck.translate(0, -1.3, 0);
  deckParts.push(deck);

  // 贴地遮挡板：sceneManager 有一张 y=-0.2 的大地面，会把桥下结构填成草地。
  // 这里在 y=-0.16 铺一块深色板盖住它，高架段才看得出"桥下是深渊"而不是草坪。
  const cover = new THREE.BoxGeometry(10.6, 0.08, SEGMENT_LENGTH);
  cover.translate(0, -0.16, 0);
  deckParts.push(cover);

  for (const side of [-1, 1]) {
    // 斜撑：每 6m 一组，撑在路面与桥面之间
    for (let i = 0; i < 4; i++) {
      const z = -SEGMENT_LENGTH / 2 + 3 + i * 6;
      const brace = new THREE.BoxGeometry(0.22, 1.5, 0.22);
      brace.translate(side * 4.9, -0.55, z);
      deckParts.push(brace);
    }
    // 镂空侧栏：上下两根横杆 + 立柱（原实心护栏保留，这层在其外侧）
    const top = new THREE.BoxGeometry(0.14, 0.12, SEGMENT_LENGTH);
    top.translate(side * 5.1, 1.05, 0);
    railParts.push(top);
    const bottom = new THREE.BoxGeometry(0.14, 0.1, SEGMENT_LENGTH);
    bottom.translate(side * 5.1, 0.45, 0);
    railParts.push(bottom);
    for (let i = 0; i < 8; i++) {
      const z = -SEGMENT_LENGTH / 2 + 1.5 + i * 3;
      const post = new THREE.BoxGeometry(0.14, 0.65, 0.14);
      post.translate(side * 5.1, 0.75, z);
      railParts.push(post);
    }
  }

  const group = new THREE.Group();
  group.name = 'theme-viaduct';
  group.add(new THREE.Mesh(mergeGeometries(deckParts), deckMat));
  group.add(new THREE.Mesh(mergeGeometries(railParts), railMat));
  group.visible = false;
  return group;
}

const THEME_BUILDERS = [() => new THREE.Group(), buildTunnelDecor, buildViaductDecor]; // 0=street 无装饰
const THEME_COUNT = THEME_BUILDERS.length;

/** 线性同余随机：主题计划可复现，重开后回到同一套关卡节奏 */
function createPlanRandom(seed) {
  let value = seed;
  return function next() {
    value = (value * 1103513645 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

/**
 * 主题计划：按世界里程把赛道切成任意长的一段段，而不是按段索引轮流切换。
 *
 * 段长必须是 SEGMENT_LENGTH 的整数倍，段边界才能和主题边界严丝合缝；
 * 起点对齐到 TRACK_START_Z，保证"段中心"永远落在某个区间内部，不会横跨两种主题。
 */
function createThemePlanner() {
  let random = createPlanRandom(13572468);
  let plans = [];
  // 独立递增的 id：plans 会 shift() 清理旧计划，用 length 当 id 会重复
  let nextPlanId = 0;
  // 从赛道起点往回退 30 段开始铺计划，覆盖开局时 z 为负的那几段
  let cursor = TRACK_START_Z - 30 * SEGMENT_LENGTH;

  let lastTunnelEnd = null; // 上一个隧道区间的结束里程
  let firstTunnelDone = false;
  let lastPlanWasTunnel = false; // 隧道后必须隔一个街道/高架，避免扎堆

  function makePlan(start) {
    const roll = random();
    let type = 'street';

    // 保底：第一个隧道不晚于 firstTunnelAt；此后隧道间隔不超过 maxTunnelGap。
    // 纯随机时首隧道要 1350m 才出现，玩家根本看不到。
    // 注意用 start（区间起点）判断而不是 start+200，否则开局几个区间会同时满足
    // "不晚于 380m"，连着强制出三个隧道，中间没有街道喘息。
    const firstDeadline = THEME_PLAN.firstTunnelAt;
    const gapDeadline = lastTunnelEnd === null ? Infinity : lastTunnelEnd + THEME_PLAN.maxTunnelGap;
    const forceTunnel = !lastPlanWasTunnel &&
      ((!firstTunnelDone && start >= firstDeadline) || start >= gapDeadline);

    if (forceTunnel) type = 'tunnel';
    // 随机也要遵守"不连续隧道"：否则会出现三个隧道紧贴、玩家一直在洞里
    else if (lastPlanWasTunnel && roll < THEME_PLAN.tunnelChance) type = 'street';
    else if (roll < THEME_PLAN.tunnelChance) type = 'tunnel';
    else if (roll < THEME_PLAN.tunnelChance + THEME_PLAN.viaductChance) type = 'viaduct';

    const range = THEME_PLAN[type];
    let segments = range.minSegments + Math.floor(random() * (range.maxSegments - range.minSegments + 1));

    // 长隧道：额外加 4~7 段，最长可达 15 段 = 360m
    if (type === 'tunnel' && random() < THEME_PLAN.longTunnelChance) {
      const [lo, hi] = THEME_PLAN.longTunnelBonus;
      segments += lo + Math.floor(random() * (hi - lo + 1));
    }

    // 封路车道：只有够长的隧道才有，最多两条相邻车道，永远留一条完整通道
    let blockedLanes = [];
    if (type === 'tunnel' && segments >= THEME_PLAN.blockMinSegments) {
      const rollBlock = random();
      const firstLane = Math.floor(random() * LANE_COUNT);
      if (rollBlock < THEME_PLAN.blockOneChance) {
        blockedLanes = [firstLane];
      } else if (rollBlock < THEME_PLAN.blockOneChance + THEME_PLAN.blockTwoChance) {
        // 两条必须是相邻车道（不许 [0,2] 两侧封死只留中间），留外侧那条给玩家
        blockedLanes = firstLane === 0
          ? [0, 1]
          : firstLane === LANE_COUNT - 1
            ? [LANE_COUNT - 2, LANE_COUNT - 1]
            : random() < 0.5 ? [0, 1] : [1, 2];
      }
    }

    const length = segments * SEGMENT_LENGTH;
    if (type === 'tunnel') {
      firstTunnelDone = true;
      lastTunnelEnd = start + length;
    }
    lastPlanWasTunnel = type === 'tunnel';

    return {
      type,
      start,
      length,
      segments,
      blockedLanes,
      id: nextPlanId++,
    };
  }

  function ensure(distance) {
    while (cursor < distance + 600) {
      const plan = makePlan(cursor);
      plans.push(plan);
      cursor += plan.length;
    }
    // 丢掉远远身后的计划，避免数组无限增长
    while (plans.length > 6 && plans[1].start + plans[1].length < distance - 400) plans.shift();
  }

  function at(distance) {
    ensure(distance);
    if (distance < plans[0].start) return plans[0];
    for (let i = plans.length - 1; i >= 0; i--) {
      const plan = plans[i];
      if (distance >= plan.start && distance < plan.start + plan.length) return plan;
    }
    return plans[plans.length - 1];
  }

  /**
   * 查询某里程处的"隧道出口上下文"：该里程要么还在隧道里（afterExit < 0），
   * 要么刚离开一个隧道（afterExit >= 0，返回刚结束的那个隧道）。
   * 障碍生成器用它实现"隧道出口安全区" —— 玩家出洞后那一段里程
   * 已经属于下一个街道区间，普通 at() 查不到刚结束的隧道。
   */
  function zoneAt(distance) {
    ensure(distance);
    const plan = at(distance);
    if (plan.type === 'tunnel') {
      return { tunnel: plan, afterExit: distance - (plan.start + plan.length) };
    }
    const idx = plans.indexOf(plan);
    if (idx > 0) {
      const prev = plans[idx - 1];
      if (prev.type === 'tunnel') {
        return { tunnel: prev, afterExit: distance - (prev.start + prev.length) };
      }
    }
    return null;
  }

  function reset() {
    random = createPlanRandom(13572468);
    plans = [];
    nextPlanId = 0;
    lastTunnelEnd = null;
    firstTunnelDone = false;
    lastPlanWasTunnel = false;
    cursor = TRACK_START_Z - 30 * SEGMENT_LENGTH;
    ensure(0);
  }

  reset();
  return { at, zoneAt, reset, getPlans: () => plans };
}

/**
 * 赛道管理：维护固定数量的赛道分段，让赛道从远处不断向玩家方向移动。
 *
 * 实现要点：
 * 1. 分段数量固定（SEGMENT_COUNT），运行过程中不会创建新的 Mesh；
 * 2. 几何体和材质只创建一次，所有分段共享，避免浪费显存；
 * 3. 分段越过回收边界后，被移动到最远的前方重新使用，因此相邻分段始终严丝合缝；
 * 4. 玩家固定在 z = 0，所以整条赛道是"向 -Z 方向移动"的。
 */
export function createTrackManager(scene, state) {
  const trackGroup = new THREE.Group();
  scene.add(trackGroup);

  // ---------- 共享的几何体与材质（所有分段复用同一批） ----------
  const laneGeometry = new THREE.BoxGeometry(LANE_WIDTH, LANE_HEIGHT, SEGMENT_LENGTH);
  const laneMaterials = COLORS.lanes.map(
    (color) => new THREE.MeshLambertMaterial({ color })
  );
  const separatorGeometry = new THREE.BoxGeometry(0.24, 0.12, SEGMENT_LENGTH);
  const separatorMaterial = new THREE.MeshLambertMaterial({ color: COLORS.separator });
  const railGeometry = new THREE.BoxGeometry(0.4, 0.7, SEGMENT_LENGTH);
  const railMaterial = new THREE.MeshLambertMaterial({ color: COLORS.rail });

  // 铁轨：所有车道、所有枕木和钢轨合并为每份 3 个几何，所有分段共享
  const railway = buildRailwayGeometry();
  const ballastMaterial = new THREE.MeshLambertMaterial({ color: COLORS.ballast });
  const tieMaterial = new THREE.MeshLambertMaterial({ color: COLORS.tie });
  const steelRailMaterial = new THREE.MeshLambertMaterial({ color: COLORS.steelRail });

  // 三套主题各造一份模板，段里用 clone() 复用 —— clone 共享几何与材质，不额外占显存
  const themeTemplates = THEME_BUILDERS.map((build) => build());
  const planner = createThemePlanner();

  /** 创建一段跑道（三条道 + 分隔线 + 铁轨 + 两侧护栏 + 三套主题装饰） */
  function createSegment() {
    const segment = new THREE.Group();

    // 三条并行的跑道面板
    for (let i = 0; i < LANE_COUNT; i++) {
      const lane = new THREE.Mesh(laneGeometry, laneMaterials[i]);
      lane.position.set(laneX(i), -LANE_HEIGHT / 2, 0);
      segment.add(lane);
    }

    // 跑道之间的黄色分隔线，让三条道一眼可辨
    // 位置公式为 -LANE_WIDTH/2 + i * LANE_WIDTH：
    // i=0 时 x = -1.5，i=1 时 x = 1.5，正好是两条车道之间的内部标线（不会跑到路面外沿）
    for (let i = 0; i < LANE_COUNT - 1; i++) {
      const separator = new THREE.Mesh(separatorGeometry, separatorMaterial);
      separator.position.set(
        -LANE_WIDTH / 2 + i * LANE_WIDTH,
        0.06,
        0
      );
      segment.add(separator);
    }

    // 铁轨：铺在每条车道上，位于路面之上、玩家脚底两侧。
    // 注意 y 坐标全部 ≤ 0.105，不会改变高度场（玩家仍站在 y=0 的路面上）。
    segment.add(new THREE.Mesh(railway.ballast, ballastMaterial));
    segment.add(new THREE.Mesh(railway.ties, tieMaterial));
    segment.add(new THREE.Mesh(railway.rails, steelRailMaterial));

    // 赛道两侧的护栏
    const halfTrackWidth = (LANE_COUNT * LANE_WIDTH) / 2;
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(railGeometry, railMaterial);
      rail.position.set(side * (halfTrackWidth + 0.2), 0.15, 0);
      segment.add(rail);
    }

    // 主题装饰：三套都挂上，由 assignThemes() 决定每段显示哪一套
    const decors = themeTemplates.map((template) => template.clone());
    for (const decor of decors) segment.add(decor);
    segment.userData.decors = decors;

    return segment;
  }

  // ---------- 创建固定数量的分段并首尾相连 ----------
  const segments = [];
  for (let i = 0; i < SEGMENT_COUNT; i++) {
    const root = createSegment();
    // 每段长度为 SEGMENT_LENGTH，分段 i 覆盖 [TRACK_START_Z + i * L, +L]
    const z = TRACK_START_Z + i * SEGMENT_LENGTH + SEGMENT_LENGTH / 2;
    root.position.z = z;
    trackGroup.add(root);
    segments.push({ root, z, decors: root.userData.decors });
  }

  /**
   * 按「段所在的赛道里程」查主题区间，而不是按段索引轮流切换。
   *
   * 段每帧向 -Z 移动、里程每帧增加同样的距离，所以 distance + segment.z 对同一段是恒定的：
   * 它代表这段赛道在世界里的固定位置。段回收到队尾时里程跳到前方，自然接上新主题，
   * 视觉上就是"一直往前开"，不会出现主题在眼前突然翻转的卡顿。
   */
  function assignThemes() {
    for (const segment of segments) {
      const worldDistance = state.distance + segment.z;
      const plan = planner.at(worldDistance);
      const theme = THEME_INDEX[plan.type];
      segment.decors.forEach((decor, j) => {
        decor.visible = j === theme;
      });
      segment.theme = theme;
      segment.plan = plan;
    }
  }
  assignThemes();

  /**
   * 每帧更新：整体向玩家（-Z）移动，越过回收边界的分段被移到最远端循环复用。
   */
  function update(deltaTime) {
    const moveDistance = state.speed * deltaTime;

    // 1. 所有分段向玩家方向移动
    for (const segment of segments) {
      segment.z -= moveDistance;
      segment.root.position.z = segment.z;
    }

    // 2. 找到当前最远的分段（Z 最大的那个）
    let farthestZ = segments[0].z;
    for (const segment of segments) {
      if (segment.z > farthestZ) farthestZ = segment.z;
    }

    // 3. 整段已经越过回收边界 -> 移到最远的前方重新使用
    for (const segment of segments) {
      const frontEdge = segment.z + SEGMENT_LENGTH / 2; // 该分段最靠前的一端
      if (frontEdge < RECYCLE_Z) {
        farthestZ += SEGMENT_LENGTH; // 接到队尾，保证与前一段严丝合缝
        segment.z = farthestZ;
        segment.root.position.z = segment.z;
      }
    }

    // 4. 里程推进了，重新查每段所属的主题区间
    assignThemes();
  }

  return {
    segments,
    update,
    /** 按里程查主题计划（障碍生成器用它决定隧道里封哪几条车道） */
    getThemeInfoAtDistance: (distance) => planner.at(distance),
    getThemeExitAt: (distance) => planner.zoneAt(distance),
    /** 按世界 z 查当前段主题，给调试/测试用 */
    getThemeAt(z) {
      const segment = segments.find((s) => z >= s.z - SEGMENT_LENGTH / 2 && z <= s.z + SEGMENT_LENGTH / 2);
      return segment ? THEME_NAMES[segment.theme] : 'street';
    },
    /** 重开：主题计划回到起点，保证同一难度下关卡节奏可复现 */
    reset() {
      planner.reset();
      assignThemes();
    },
    stats: () => ({
      plans: planner.getPlans().map((p) => ({
        id: p.id,
        type: p.type,
        start: Math.round(p.start),
        length: p.length,
        blockedLanes: p.blockedLanes,
      })),
      segments: segments.map((s) => ({ z: Math.round(s.z), theme: THEME_NAMES[s.theme] })),
    }),
  };
}
