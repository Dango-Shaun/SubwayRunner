import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paintedSurface } from './paintedTextures.js';
import { createTunnelScenery, REGION_TUNNEL_STYLE, TUNNEL_STYLES } from './tunnelScenery.js';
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
const TUNNEL_SEQUENCES = {
  [REGION_TUNNEL_STYLE.shrine]: ['both', 'hall', 'gallery-left', 'service', 'gallery-right'],
  [REGION_TUNNEL_STYLE.forest]: ['balcony', 'gallery-left', 'service', 'both', 'gallery-right', 'hall'],
  [REGION_TUNNEL_STYLE.mountain]: ['both', 'gallery-right', 'hall', 'balcony', 'gallery-left', 'service'],
};
const DEFAULT_TUNNEL_SEQUENCE = ['gallery-left', 'service', 'gallery-right', 'hall'];

export { TUNNEL_STYLES };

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
  const headParts = [];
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
      const tint = [0.78, 0.94, 0.85, 1, 0.89][(t * 7 + lane * 3) % 5];
      const tieColors = new Float32Array(tie.attributes.position.count * 3).fill(tint);
      tie.setAttribute('color', new THREE.BufferAttribute(tieColors, 3));
      tieParts.push(tie);
      for (const side of [-1, 1]) {
        const clip = new THREE.BoxGeometry(0.24, 0.025, 0.16);
        clip.translate(cx + side * RAIL.gaugeHalf, 0.064, z);
        railParts.push(clip);
      }
    }

    // 两条钢轨：轨腰 + 轨头，轨头顶面 = RAIL.topY（车轮底面对齐这里）
    for (const side of [-1, 1]) {
      const x = cx + side * RAIL.gaugeHalf;
      const web = new THREE.BoxGeometry(0.055, 0.06, SEGMENT_LENGTH);
      web.translate(x, 0.045, 0);
      railParts.push(web);
      const head = new THREE.BoxGeometry(0.115, 0.03, SEGMENT_LENGTH);
      head.translate(x, 0.09, 0);
      headParts.push(head);
    }
  }

  return Object.fromEntries(Object.entries({
    ballast: ballastParts,
    ties: tieParts,
    rails: railParts,
    heads: headParts,
  }).map(([name, parts]) => {
    const geometry = mergeGeometries(parts);
    parts.forEach((part) => part.dispose());
    return [name, geometry];
  }));
}

// ---------- 分段主题装饰 ----------
// 三种主题按段交错铺开，段循环时按"在队列中的位置"重新分配，保证相邻段永远不同主题。
// 所有装饰都只挂在段 Group 上，不参与高度场、碰撞与玩家位置。
const THEME_COLORS = {
  viaductDeck: 0x3e4a63,
  viaductRail: 0x6c7f9e,
};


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
  let lastTunnelStyle = -1; // 上一条隧道的风格，保证相邻隧道外观不同
  let tunnelCount = 0; // 已生成的隧道数：前三条强制用非白瓷主题，开局就有明显差异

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
    // 隧道风格：
    //  - 前三条强制用 1/2/3（科技/工地/工业），都不是"经典白瓷"——旧版就是白瓷，
    //    玩家开局头几条洞必须一眼看出变化，否则会以为"隧道没改"。
    //  - 之后随机取，仍保证与上一条不同（相邻两条洞不撞衫）。
    let styleIndex = 0;
    if (type === 'tunnel') {
      if (tunnelCount < 3) {
        styleIndex = 1 + (tunnelCount % (TUNNEL_STYLES.length - 1)); // 1,2,3
      } else {
        styleIndex = Math.floor(random() * TUNNEL_STYLES.length);
        if (styleIndex === lastTunnelStyle) styleIndex = (styleIndex + 1) % TUNNEL_STYLES.length;
      }
      lastTunnelStyle = styleIndex;
      tunnelCount++;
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
      styleIndex,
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
    lastTunnelStyle = -1;
    tunnelCount = 0;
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
export function createTrackManager(scene, state, getRegionAtTime) {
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
  const railMaterial = new THREE.MeshLambertMaterial({ color: COLORS.rail, map: paintedSurface('plaster', 1, 9) });
  const shoulderGeometry = new THREE.BoxGeometry(1.62, 0.18, SEGMENT_LENGTH);
  const shoulderMaterial = new THREE.MeshLambertMaterial({ color: 0x8c8174, map: paintedSurface('gravel', 2, 23) });
  const gutterParts = [];
  for (const side of [-1, 1]) {
    const x = side * 5.21;
    gutterParts.push(new THREE.BoxGeometry(0.30, 0.044, SEGMENT_LENGTH).translate(x, -0.015, 0));
    for (const z of [-8.8, -1.3, 6.3, 10.2]) {
      for (let grate = 0; grate < 5; grate++) {
        gutterParts.push(new THREE.BoxGeometry(0.26, 0.018, 0.032).translate(x, 0.011, z + grate * 0.059));
      }
    }
  }
  const gutterGeometry = mergeGeometries(gutterParts);
  gutterParts.forEach((geometry) => geometry.dispose());
  const gutterMaterial = new THREE.MeshLambertMaterial({ color: 0x656667 });

  // 铁轨：所有车道、所有枕木和钢轨合并为每份 3 个几何，所有分段共享
  const railway = buildRailwayGeometry();
  const ballastMaterial = new THREE.MeshLambertMaterial({ color: 0x6a676a, map: paintedSurface('gravel', 2, 28) });
  const tieMaterial = new THREE.MeshLambertMaterial({ color: 0x816552, vertexColors: true });
  const steelRailMaterial = new THREE.MeshLambertMaterial({ color: 0x534b50 });
  const railHeadMaterial = new THREE.MeshLambertMaterial({ color: 0xa2a7a8 });

  const tunnelScenery = createTunnelScenery();
  const viaductScenery = buildViaductDecor();
  viaductScenery.visible = true;
  const visualPlans = new WeakMap();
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
    segment.add(new THREE.Mesh(railway.heads, railHeadMaterial));

    // 赛道两侧的护栏
    const halfTrackWidth = (LANE_COUNT * LANE_WIDTH) / 2;
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(railGeometry, railMaterial);
      rail.position.set(side * (halfTrackWidth + 0.2), 0.15, 0);
      segment.add(rail);
      const shoulder = new THREE.Mesh(shoulderGeometry, shoulderMaterial);
      shoulder.position.set(side * 5.57, -0.103, 0);
      segment.add(shoulder);
    }
    segment.add(new THREE.Mesh(gutterGeometry, gutterMaterial));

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
    segments.push({ root, z });
  }

  /**
   * 按「段所在的赛道里程」查主题区间，而不是按段索引轮流切换。
   *
   * 段每帧向 -Z 移动、里程每帧增加同样的距离，所以 distance + segment.z 对同一段是恒定的：
   * 它代表这段赛道在世界里的固定位置。段回收到队尾时里程跳到前方，自然接上新主题，
   * 视觉上就是"一直往前开"，不会出现主题在眼前突然翻转的卡顿。
   */
  function tunnelSection(plan, index, style) {
    if (index <= 0) return 'entry';
    if (index >= plan.segments - 1) return 'exit';
    const sections = TUNNEL_SEQUENCES[style] ?? DEFAULT_TUNNEL_SEQUENCE;
    const offset = style >= TUNNEL_STYLES.length ? 0 : (style % 2) * 2;
    const section = sections[(index - 1 + offset) % sections.length];
    // 观景窗优先开在通行车道外侧，避免被封路墙挡住。
    if (section === 'gallery-left' && plan.blockedLanes.includes(LANE_COUNT - 1)) return 'gallery-right';
    if (section === 'gallery-right' && plan.blockedLanes.includes(0)) return 'gallery-left';
    return section;
  }

  function getTunnelVisualStyle(plan) {
    if (!visualPlans.has(plan)) {
      const midpoint = plan.start + plan.length / 2;
      const arrival = state.elapsed + (midpoint - state.distance) / Math.max(1, state.speed);
      const region = getRegionAtTime?.(Math.max(0, arrival));
      visualPlans.set(plan, REGION_TUNNEL_STYLE[region] ?? plan.styleIndex);
    }
    return visualPlans.get(plan);
  }

  function assignThemes() {
    for (const segment of segments) {
      const worldDistance = state.distance + segment.z;
      const plan = planner.at(worldDistance);
      segment.theme = THEME_INDEX[plan.type];
      segment.plan = plan;

      let section;
      let style;
      let key = plan.type;
      if (plan.type === 'tunnel') {
        style = getTunnelVisualStyle(plan);
        section = tunnelSection(plan, Math.floor((worldDistance - plan.start) / SEGMENT_LENGTH), style);
        key = `${style}:${section}`;
      }
      if (key === segment.decorKey) continue;
      segment.decor?.removeFromParent();
      segment.decorKey = key;
      segment.decor = plan.type === 'tunnel' ? tunnelScenery(style, section)
        : plan.type === 'viaduct' ? viaductScenery.clone() : null;
      if (segment.decor) segment.root.add(segment.decor);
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
    getTunnelVisualStyle,
    getTunnelRoofs: () => segments
      .filter((segment) => segment.theme === THEME_INDEX.tunnel && !segment.decorKey.endsWith(':both'))
      .map((segment) => segment.z),
    /** 全部主题计划（封路墙提前扫描用：隧道一进视野就铺墙，与赛道网格同步） */
    getThemePlans: () => planner.getPlans(),
    /** 按世界 z 查当前段主题，给调试/测试用 */
    getThemeAt(z) {
      const segment = segments.find((s) => z >= s.z - SEGMENT_LENGTH / 2 && z <= s.z + SEGMENT_LENGTH / 2);
      return segment ? THEME_NAMES[segment.theme] : 'street';
    },
    /** 重开：主题计划回到起点，保证同一难度下关卡节奏可复现 */
    reset() {
      planner.reset();
      for (let i = 0; i < segments.length; i++) {
        const segment = segments[i];
        segment.z = TRACK_START_Z + (i + 0.5) * SEGMENT_LENGTH;
        segment.root.position.z = segment.z;
      }
      assignThemes();
    },
    stats: () => ({
      plans: planner.getPlans().map((p) => ({
        id: p.id,
        type: p.type,
        start: Math.round(p.start),
        length: p.length,
        blockedLanes: p.blockedLanes,
        styleIndex: p.styleIndex,
        styleName: p.type === 'tunnel' ? TUNNEL_STYLES[p.styleIndex].name : null,
      })),
      segments: segments.map((s) => ({ z: Math.round(s.z), theme: THEME_NAMES[s.theme] })),
    }),
  };
}
