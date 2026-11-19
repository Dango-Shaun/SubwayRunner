import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { laneX, LANE_COUNT, TRAIN, RAIL, SEGMENT_LENGTH, THEME_PLAN } from '../core/constants.js';
import { gapDistanceAt, blockedLaneCountAt, phaseAt, getModeConfig } from '../core/difficulty.js';

/**
 * 障碍物管理：生成、移动、回收。
 *
 * 坐标约定与赛道一致：
 *   X = 车道左右（障碍物中心对齐 laneX(laneIndex)）
 *   Y = 向上（模型底面在 y = 0）
 *   Z = 前后（在生成距离 spawnZ() 处生成，沿 -Z 向玩家移动，越过 RECYCLE_Z 后回收）
 *
 * 设计要点：
 *   1. 对象池：每种障碍物预先创建固定数量，运行期间只复用、不新建 Mesh；
 *   2. 生成规则简单可复现：固定种子的线性同余随机，跑两次结果完全一致；
 *   3. 生成以"布局"为单位（solo / stagger / mixed），每次最多占 2 条车道，
 *      第三条永远空着，因此任何 z 截面都至少有一条完整的地面通道。
 *
 * 本阶段不做碰撞判定，只负责"看得见、会移动、会被回收"。
 */

// ---------- 生成参数 ----------
// 生成距离按难度切换：普通 150m（开局缓冲），地狱 85m（起步就遇到车流）
function spawnZ() {
  return getModeConfig().spawnZ ?? 150;
}
const RECYCLE_Z = -25; // 越过这个 Z 就回收（已在摄像机身后）
const MAX_ACTIVE = 44; // 同时存在的上限（列车变密后需要更大余量，否则生成会被整体跳过）
const SEED = 20261118; // 固定随机种子，保证生成序列可复现

// 生成间距不再固定：由 core/difficulty.js 按"当前速度 × 时间间隔"换算，
// 速度越高间距越长，玩家感受到的是节奏变紧而不是障碍突然贴脸。

// ---------- 三种障碍物的尺寸（描述"多大"） ----------
// 高度依据：玩家跳跃最高约 1.18、滑铲时模型高约 1.31，因此
//   路障 0.73（跳得过去）、横杆下沿 1.4（滑得过去、站着会撞）、列车 2.2（只能走坡道）
const SIZE = {
  barricade: { width: 1.6, height: 0.73, depth: 0.32 },
  barrier: { width: 2.8, height: 1.6, depth: 0.2 },
  train: { width: 2.4, height: TRAIN.roofY, depth: TRAIN.halfLength * 2 },
};

// ---------- 碰撞盒（真正挡人的那一块，不是整个模型外框） ----------
//   barricade：整块低矮板，脚下 0 ~ 0.65，跳跃可过
//              （模型顶面 0.73，判定比模型低 8cm —— 跳跃时"擦着上沿过去"不会判死）
//   barrier  ：只有上面那根横杆（1.4 ~ 1.6），下方空间留给人滑铲通过
//   train    ：整节车身 0 ~ 2.2，跳跃/滑铲都过不去，只能换道或走坡道
const COLLISION = {
  barricade: { halfWidth: 0.8, minY: 0, maxY: 0.65, halfDepth: 0.16 },
  barrier: { halfWidth: 1.4, minY: 1.4, maxY: 1.6, halfDepth: 0.1 },
  // 列车是"可攀爬"的实体：这里只保留横向范围与足迹长度，
  // 竖直方向不再用固定上限，而是由 collisionSystem 按 trainSurfaceTop() 的
  // 楔形体顶面逐 z 判定（站上坡道/车顶时不会被误判为撞车）。
  train: { halfWidth: TRAIN.halfWidth, minY: 0, maxY: TRAIN.roofY, halfDepth: TRAIN.halfLength },
};

// ---------- 每种障碍物的池大小 ----------
const POOL_SIZE = {
  barricade: 12,
  barrier: 10,
  train: 20, // 列车要支撑"并排 + 错位 + 单节"同时在场，池太小会频繁降级成普通障碍
};

const TYPES = ['barricade', 'barrier', 'train'];

// ---------- 列车布局参数（M1~M3） ----------
// 布局是"数据驱动"的：一次生成选择一种布局，布局决定用哪几条车道、每辆车在什么 z、
// 两端坡道开不开。不再每行独立洗牌车道、独立随机列车位置。
/**
 * 跨车道双车的纵向错位：必须跟"玩家从车顶末端起跳的射程"匹配。
 *
 * 跳跃滞空约 0.68 秒，射程 = 速度 × 0.68（14 时 9.5m，25 时 17m）。
 * 错位太小 -> 高速时玩家跳过头，落到落点车后面；
 * 错位太大 -> 低速时玩家跳不到，落在落点车前面撞车头。
 * 固定值 12.7 只在速度 14 附近成立，速度一上来这条核心路线就断了。
 * 所以这里按当前速度算：落点车中心正好落在玩家跳跃的落点上（+2 留一点余量）。
 */
function staggerOffset(speed) {
  return Math.min(20, Math.max(10, speed * 0.68 + 2));
}
const TRAIN_MIN_GAP = 4; // 同车道两车"足迹"之间必须留出的净距（不是机械套用 40m 长度）

const LAYOUT_TRAIN_CHANCE = 0.97; // 单车道行采用 solo（独立列车）的概率，其余为普通障碍
const LAYOUT_STAGGER_CHANCE = 0.45; // 双车道行采用 stagger（跨道错位双车，可跳车顶）的概率
const LAYOUT_PAIR_CHANCE = 0.35; // 双车道行采用 pair（并排双车，视觉最密）的概率，其余为 mixed
// 单车道行被"升级"成双车行的概率：让跨车顶组合从开局就出现，而不是等到 600m 之后。
// 不宜再高：双车行的足迹更长，连续出现会被 canPlaceLayout 拒绝并降级成普通障碍，密度反而下降。
const STAGGER_UPGRADE_CHANCE = 0.6;

/**
 * 列车坡道样式：同一套几何，按样式决定前后坡道开不开。
 *   both      两端都有（独立车：上坡→车顶→下坡）
 *   frontOnly 只有上车坡道（车顶末端是断崖，必须跳下去或跳到另一辆车）
 *   rearOnly  只有下车坡道（正面是墙，只能从空中落到车顶，或换道避开）
 *   none      两端都没有（纯车顶，只有从另一辆车跳过来才能站上去）
 *
 * 重要：独立列车（solo）**永远带前坡道**。
 * 之前 solo 有 20% 概率是 rearOnly / 无坡道，从地面正面撞上就是必死，
 * 而且和"有坡道的车"长得几乎一样，玩家会觉得自己"莫名其妙撞墙"。
 * 现在"正面墙"只出现在跨道组合的落点车上 —— 那辆车本来就要从车顶跳过去。
 */
const STYLE_WEIGHTS_EARLY = [
  ['both', 0.7],
  ['frontOnly', 0.3],
];
const STYLE_WEIGHTS_LATE = [
  ['both', 0.5],
  ['frontOnly', 0.5],
];
// 错位双车里"落点车"（第二辆）的样式：它不需要上车坡道
const LANDING_WEIGHTS_EARLY = [['rearOnly', 1]];
const LANDING_WEIGHTS_LATE = [['rearOnly', 0.6], ['none', 0.4]];

// ---------- 配色：三种障碍物颜色差异明显，且与橙色玩家、灰色跑道区分 ----------
const COLORS = {
  barricade: 0xff8a3d, // 路障：橙色
  barricadeLeg: 0x8d5b2d,
  barrier: 0xe63946, // 横杆：红色
  barrierPost: 0x9d1c26,
  // 列车车身：多套配色轮转，避免"所有车长得一模一样"
  trainBodies: [0x3b5bdb, 0x0f9b8e, 0x6741d9, 0x1864ab],
  trainDark: 0x18212b, // 车门 / 裙板 / 转向架 / 贯通风挡
  trainGlass: 0xa8c8e8, // 侧窗与挡风玻璃：浅蓝玻璃，比近黑色更像地铁车窗
  trainRoof: 0x2b3644, // 车顶盖板
  trainWheel: 0x0d1319, // 轮对
  trainHeadlight: 0xfff4cf,
  trainTaillight: 0xff3b30,
  ramp: 0x5d6b7d, // 上下坡道：深灰蓝（钢结构栈桥），不再用浅色"土坡"配色
  rampStripe: 0xffc93c, // 坡道边缘警示条
  rampRail: 0xd8e2ee, // 坡道两侧栈桥扶手：浅银灰，一眼看出是"通道"而不是土坡
};

/** 线性同余随机数（固定种子 → 序列可复现） */
function createRandom(seed) {
  let value = seed;
  return function next() {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

/**
 * 坡道几何：架空的"登车栈桥"，而不是实心三角土坡。
 *
 * 之前是实心三角棱柱 —— 全长 8m、高 2.2m 的大三角从正面看几乎把车厢整个挡住，
 * 所以用户的第一印象就是"一个坡"。这里改成：
 *   - 一块 14cm 厚的斜钢板（顶面精确落在 heightAt 的斜面上，踩上去不会浮空/陷入）
 *   - 4 根落地支撑柱
 *   - 两侧栏杆（见 buildRampRailGeometry）
 * 中间是镂空的，能从侧面看到车身和地面，读起来就是"架起来的检修通道"。
 *
 * 几何必须是 BoxGeometry（indexed），不能和手写 non-indexed 顶点混着合并。
 */
function buildRampGeometry(length, height, width) {
  const angle = Math.atan2(height, length);
  const slope = Math.hypot(length, height);
  const thickness = 0.14;
  const parts = [];

  // 斜面板：顶面 = height * z / length（与 trainSurfaceTop 完全一致）
  const deck = new THREE.BoxGeometry(width, thickness, slope);
  deck.rotateX(-angle);
  deck.translate(
    0,
    height / 2 - (thickness / 2) * Math.cos(angle),
    length / 2 + (thickness / 2) * Math.sin(angle)
  );
  parts.push(deck);

  // 支撑柱：让坡道"架起来"，而不是一块从地里长出来的土
  for (const t of [0.26, 0.52, 0.78, 1.0]) {
    const h = height * t - thickness;
    if (h <= 0.12) continue;
    const post = new THREE.BoxGeometry(width * 0.11, h, width * 0.11);
    post.translate(0, h / 2, length * t);
    parts.push(post);
  }

  return mergeGeometries(parts);
}

/**
 * 列车视觉几何：两节车厢 + 车头/车尾细节 + 贯通风挡。
 *
 * 为什么要把几十个盒子合并成 3 个几何体：
 *   池里最多同时有 20 列车，如果每辆车用十几个独立 Mesh，场上就是几百个 draw call，
 *   帧率会被拖垮。这里按材质把静态部件合并（车身 / 深色件 / 车顶），
 *   每辆车只需要 3 个 Mesh + 4 个轮对 + 2 个灯，20 辆车约 180 个 Mesh。
 *
 * 几何约定与碰撞完全一致：
 *   - z ∈ [-6.5, 6.5]，x ∈ [-1.2, 1.2]（碰撞半宽 1.25，留 5cm 余量）
 *   - 车顶盖板顶面正好 = TRAIN.roofY，玩家站上去脚底不会陷入也不会悬空
 *   - 车顶上的检修带只高出 1cm，属于"看得见但踩不出"的装饰
 */
function buildTrainVisualGeometry() {
  const halfLength = TRAIN.halfLength;
  const halfW = 1.2; // 视觉车体半宽（碰撞 1.25）
  const bodyBottom = 0.45;
  const bodyTop = TRAIN.roofY - 0.13; // 车顶盖板下沿
  const bodyH = bodyTop - bodyBottom;
  const carriageLength = 5.9;
  const carriageZ = [-3.05, 3.05]; // 两节车厢中心

  const bodyParts = [];
  const darkParts = [];
  const windowParts = [];
  const roofParts = [];

  /** 造一个盒子并直接烘焙位置（rotX 用于挡风玻璃这类需要倾斜的部件） */
  const box = (w, h, d, x, y, z, rotX = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rotX !== 0) g.rotateX(rotX);
    g.translate(x, y, z);
    return g;
  };

  for (const cz of carriageZ) {
    // 车身
    bodyParts.push(box(halfW * 2, bodyH, carriageLength, 0, bodyBottom + bodyH / 2, cz));
    // 车顶盖板（顶面 = roofY）
    roofParts.push(box(halfW * 2 + 0.02, 0.13, carriageLength, 0, TRAIN.roofY - 0.065, cz));
    // 车顶两条检修带 + 中间一道设备槽，都只有 1cm 高
    roofParts.push(box(0.34, 0.02, carriageLength - 0.8, -0.62, TRAIN.roofY + 0.01, cz));
    roofParts.push(box(0.34, 0.02, carriageLength - 0.8, 0.62, TRAIN.roofY + 0.01, cz));
    roofParts.push(box(0.42, 0.016, carriageLength - 1.4, 0, TRAIN.roofY + 0.008, cz));

    for (const side of [-1, 1]) {
      // 侧窗带：一整条浅蓝玻璃，比一排小方块更接近地铁车厢
      windowParts.push(box(0.05, 0.52, 4.7, side * (halfW + 0.012), 1.58, cz));
      // 腰线
      darkParts.push(box(0.03, 0.07, 5.6, side * (halfW + 0.006), 0.98, cz));
      // 车门（一扇，覆盖窗带中间一段）
      darkParts.push(box(0.055, 1.5, 0.95, side * (halfW + 0.014), 1.25, cz));
      // 门缝：门正中一道车身色细线，读起来就是"两扇对开门"
      bodyParts.push(box(0.02, 1.42, 0.045, side * (halfW + 0.042), 1.25, cz));
      // 门框上沿
      darkParts.push(box(0.06, 0.06, 0.99, side * (halfW + 0.016), 2.0, cz));
      // 窗下的一道浅色裙边，让侧面有层次
      bodyParts.push(box(0.04, 0.06, 4.7, side * (halfW + 0.03), 1.3, cz));
    }

    // 裙板：只做到 0.44，把车轮下半截让出来 —— 车轮转起来才看得见
    darkParts.push(box(halfW * 2 - 0.06, 0.16, carriageLength, 0, 0.36, cz));

    // 两个转向架
    for (const bz of [-1.85, 1.85]) {
      darkParts.push(box(1.86, 0.26, 1.5, 0, 0.3, cz + bz));
    }
  }

  // 车厢之间的贯通风挡：比车身窄一圈，读起来像"两节"而不是"一节能钻过去"
  darkParts.push(box(2.16, 1.5, 0.62, 0, 1.26, 0));

  // ---------- 车头（-Z 端）----------
  windowParts.push(box(1.86, 0.66, 0.07, 0, 1.6, -halfLength + 0.04, -0.16)); // 挡风玻璃（后仰）
  darkParts.push(box(2.32, 0.3, 0.22, 0, 0.5, -halfLength - 0.04)); // 保险杠
  darkParts.push(box(2.2, 0.18, 0.16, 0, 0.2, -halfLength - 0.02)); // 车头下裙边

  // ---------- 车尾（+Z 端）----------
  darkParts.push(box(1.7, 0.5, 0.06, 0, 1.55, halfLength - 0.02));

  return {
    body: mergeGeometries(bodyParts),
    dark: mergeGeometries(darkParts),
    glass: mergeGeometries(windowParts),
    roof: mergeGeometries(roofParts),
    wheelPair: buildWheelPairGeometry(),
    headlights: mergeGeometries([
      box(0.3, 0.16, 0.06, -0.78, 0.88, -halfLength - 0.1),
      box(0.3, 0.16, 0.06, 0.78, 0.88, -halfLength - 0.1),
    ]),
    taillights: mergeGeometries([
      box(0.22, 0.12, 0.05, -0.78, 1.0, halfLength + 0.04),
      box(0.22, 0.12, 0.05, 0.78, 1.0, halfLength + 0.04),
    ]),
  };
}

/** 一个轮对（左右两个轮子 + 一根轴），几何原点在轴心，绕 X 轴旋转即为滚动 */
function buildWheelPairGeometry() {
  const radius = 0.22;
  const parts = [];
  for (const side of [-1, 1]) {
    // 轮盘做薄，把外侧面让给轮辐
    const wheel = new THREE.CylinderGeometry(radius, radius, 0.045, 12);
    wheel.rotateZ(Math.PI / 2); // 圆柱默认沿 Y 轴，转成沿 X 轴
    wheel.translate(side * 0.96, 0, 0);
    parts.push(wheel);

    // 轮缘：略大一圈的薄片
    const flange = new THREE.CylinderGeometry(radius * 1.07, radius * 1.07, 0.035, 12);
    flange.rotateZ(Math.PI / 2);
    flange.translate(side * 1.0, 0, 0);
    parts.push(flange);

    // 4 根轮辐：这是"看得出在转"的关键。
    // 圆柱 + 圆环都是旋转对称的，就算每帧转 60°，画面上也完全没有变化，
    // 之前"火车会动"看不出来，根因就在这里 —— 不是转速，而是缺少非对称特征。
    for (let k = 0; k < 4; k++) {
      const spoke = new THREE.BoxGeometry(0.07, radius * 1.45, 0.055);
      spoke.rotateX((k * Math.PI) / 4); // 绕轮轴（X）分布成"米"字形
      spoke.translate(side * 1.015, 0, 0);
      parts.push(spoke);
    }
  }
  const axle = new THREE.CylinderGeometry(0.05, 0.05, 2.0, 6);
  axle.rotateZ(Math.PI / 2);
  parts.push(axle);
  return mergeGeometries(parts);
}

/**
 * 坡道警示条：两侧边缘两条黄条 + 三条横向防滑条。
 *
 * 坡道斜面从 (z=0, y=0) 升到 (z=rampLength, y=roofY)，
 * 所以整组条带都先绕 X 轴倾斜 -atan(roofY/rampLength)，再平移到斜面对应位置。
 */
function buildRampStripeGeometry() {
  const L = TRAIN.rampLength;
  const H = TRAIN.roofY;
  const angle = -Math.atan2(H, L);
  const parts = [];

  const stripe = (w, h, d, x, y, z) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.rotateX(angle);
    g.translate(x, y, z);
    return g;
  };

  const slope = Math.hypot(L, H);
  for (const side of [-1, 1]) {
    parts.push(stripe(0.1, 0.03, slope, side * (TRAIN.rampWidth / 2 - 0.07), H / 2 + 0.012, L / 2));
  }
  for (const t of [0.28, 0.52, 0.76]) {
    parts.push(stripe(TRAIN.rampWidth - 0.14, 0.025, 0.14, 0, H * t + 0.012, L * t));
  }
  return mergeGeometries(parts);
}

/**
 * 坡道两侧的"栈桥扶手"。
 *
 * 用户反馈"火车看起来像一个坡"：坡道的实心三角棱柱太显眼，盖过了车厢。
 * 斜面几何必须和 heightAt / collisionSystem 的高度场完全一致，不能改成台阶，
 * 所以这里在坡道两侧（x = ±rampWidth/2，不侵入玩家可站立的中间区域）加
 * 立柱 + 上下两道横杆 —— 有栏杆的斜面读起来立刻就是"登车栈桥 / 检修通道"，
 * 而不是一堆土。整组按材质合并成 1 个几何，每段坡道只多 1 个 draw call。
 */
function buildRampRailGeometry() {
  const L = TRAIN.rampLength;
  const H = TRAIN.roofY;
  const angle = -Math.atan2(H, L); // 让 z 长轴沿斜面上升
  const slope = Math.hypot(L, H);
  const railX = TRAIN.rampWidth / 2 - 0.04; // 贴着坡道边缘，玩家在中间不受影响
  const railH = 0.52;
  const parts = [];

  const bar = (w, h, d, x, y, z, tilt) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (tilt) g.rotateX(angle);
    g.translate(x, y, z);
    return g;
  };

  for (const side of [-1, 1]) {
    const x = side * railX;
    // 立柱：沿斜面均布，底端正好落在斜面上
    const posts = Math.max(3, Math.round(L / 2));
    for (let i = 0; i <= posts; i++) {
      const t = i / posts;
      parts.push(bar(0.07, railH, 0.07, x, H * t + railH / 2, L * t, false));
    }
    // 上扶手 + 中横杆：沿斜面通长，形成"栏杆"而不是"一排柱子"
    parts.push(bar(0.075, 0.075, slope, x, H / 2 + railH, L / 2, true));
    parts.push(bar(0.05, 0.05, slope, x, H / 2 + railH * 0.5, L / 2, true));
  }
  return mergeGeometries(parts);
}

/**
 * 创建障碍物管理器。
 * @param {THREE.Scene} scene
 * @param {{speed:number}} state 游戏状态（只读取 speed / distance）
 */
export function createObstacleManager(scene, state, getThemeInfo, getThemeExitAt) {
  const group = new THREE.Group();
  group.name = 'obstacles';
  scene.add(group);

  const random = createRandom(SEED);

  // ---------- 共用材质（每种类型一份，所有实例复用） ----------
  const trainBodyMaterials = COLORS.trainBodies.map(
    (color) => new THREE.MeshLambertMaterial({ color })
  );
  const materials = {
    barricade: new THREE.MeshLambertMaterial({ color: COLORS.barricade }),
    barricadeLeg: new THREE.MeshLambertMaterial({ color: COLORS.barricadeLeg }),
    barrier: new THREE.MeshLambertMaterial({ color: COLORS.barrier }),
    barrierPost: new THREE.MeshLambertMaterial({ color: COLORS.barrierPost }),
    trainBodies: trainBodyMaterials,
    trainDark: new THREE.MeshLambertMaterial({ color: COLORS.trainDark }),
    trainGlass: new THREE.MeshLambertMaterial({ color: COLORS.trainGlass }),
    trainRoof: new THREE.MeshLambertMaterial({ color: COLORS.trainRoof }),
    trainWheel: new THREE.MeshLambertMaterial({ color: COLORS.trainWheel }),
    // 车灯不受光照影响：无论场景多亮，前照灯都是"亮着"的
    trainHeadlight: new THREE.MeshBasicMaterial({ color: COLORS.trainHeadlight }),
    trainTaillight: new THREE.MeshBasicMaterial({ color: COLORS.trainTaillight }),
    // 坡道用双面材质：三角棱柱的法线朝向由手写顶点决定，双面可以避免个别面意外消失
    ramp: new THREE.MeshLambertMaterial({ color: COLORS.ramp, side: THREE.DoubleSide }),
    rampStripe: new THREE.MeshLambertMaterial({ color: COLORS.rampStripe }),
    rampRail: new THREE.MeshLambertMaterial({ color: COLORS.rampRail }),
  };

  // ---------- 共用几何体（同类型实例复用，避免重复创建） ----------
  const trainVisual = buildTrainVisualGeometry();
  const geometries = {
    barricadeBoard: new THREE.BoxGeometry(SIZE.barricade.width, 0.34, 0.16),
    barricadeLeg: new THREE.BoxGeometry(0.14, 0.5, SIZE.barricade.depth),
    barrierBar: new THREE.BoxGeometry(SIZE.barrier.width, 0.2, 0.2),
    barrierPost: new THREE.BoxGeometry(0.14, 1.6, 0.14),
    // 列车：按材质合并后的整车几何（车身 / 深色件 / 车顶 / 轮对 / 灯）
    trainBody: trainVisual.body,
    trainDark: trainVisual.dark,
    trainGlass: trainVisual.glass,
    trainRoof: trainVisual.roof,
    trainWheel: trainVisual.wheelPair,
    trainHeadlights: trainVisual.headlights,
    trainTaillights: trainVisual.taillights,
    // 坡道：三角棱柱，斜面从 z=0 的 y=0 升到 z=rampLength 的 y=roofY
    ramp: buildRampGeometry(TRAIN.rampLength, TRAIN.roofY, TRAIN.rampWidth),
    rampStripe: buildRampStripeGeometry(),
    rampRail: buildRampRailGeometry(),
  };

  // ---------- 三种障碍物的构建函数 ----------
  function buildBarricade() {
    const root = new THREE.Group();
    root.name = 'barricade';

    const board = new THREE.Mesh(geometries.barricadeBoard, materials.barricade);
    board.position.y = 0.56; // 顶面 0.73
    root.add(board);

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(geometries.barricadeLeg, materials.barricadeLeg);
      leg.position.set(side * 0.6, 0.25, 0);
      root.add(leg);
    }
    return root;
  }

  function buildBarrier() {
    const root = new THREE.Group();
    root.name = 'barrier';

    // 两根立柱 + 一根横杆；横杆下沿 1.4，站着会撞、滑铲能过
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(geometries.barrierPost, materials.barrierPost);
      post.position.set(side * 1.3, 0.8, 0);
      root.add(post);
    }
    const bar = new THREE.Mesh(geometries.barrierBar, materials.barrier);
    bar.position.y = 1.5;
    root.add(bar);

    return root;
  }

  /**
   * 列车：两节车厢 + 车头车尾细节 + 两端坡道。
   *
   * 静态部件全部烘焙进合并几何（见 buildTrainVisualGeometry），
   * 这里只组装 Mesh，并把需要每帧动的部件（轮对 / 车身）记到 userData 上：
   *   - wheels：4 个轮对，按速度绕 X 轴滚动
   *   - bodyGroup：整车视觉容器，做极小幅度的上下颠簸
   */
  function buildTrain(bodyMaterial) {
    const root = new THREE.Group();
    root.name = 'train';

    // 视觉容器：整车颠簸只影响这里，不影响 root（root 的 y 参与站位/碰撞语义）
    const bodyGroup = new THREE.Group();
    bodyGroup.name = 'train-body';
    root.add(bodyGroup);

    bodyGroup.add(new THREE.Mesh(geometries.trainBody, bodyMaterial));
    bodyGroup.add(new THREE.Mesh(geometries.trainDark, materials.trainDark));
    bodyGroup.add(new THREE.Mesh(geometries.trainGlass, materials.trainGlass));
    bodyGroup.add(new THREE.Mesh(geometries.trainRoof, materials.trainRoof));
    bodyGroup.add(new THREE.Mesh(geometries.trainHeadlights, materials.trainHeadlight));
    bodyGroup.add(new THREE.Mesh(geometries.trainTaillights, materials.trainTaillight));

    // 轮对：每节车厢两个（对应两个转向架），共 4 个
    const wheels = [];
    for (const cz of [-3.05, 3.05]) {
      for (const bz of [-1.85, 1.85]) {
        const wheel = new THREE.Mesh(geometries.trainWheel, materials.trainWheel);
        // 轮底落在钢轨顶面（0.105）上：轮心 = 轨面 + 轮半径 0.22
        wheel.position.set(0, RAIL.topY + 0.22, cz + bz);
        bodyGroup.add(wheel);
        wheels.push(wheel);
      }
    }

    // ---------- 两端坡道（作为列车的子对象，随列车一起移动与回收） ----------
    // 列车沿 -Z 移动，玩家先遇到的是 -Z 端，所以"上行坡道"挂在这一端，
    // 斜面沿 +Z 方向升高，顶端与车顶等高、与车头竖直面贴合。
    const frontRamp = buildRamp();
    frontRamp.position.z = -(TRAIN.halfLength + TRAIN.rampLength);
    root.add(frontRamp);

    // 尾端下坡：镜像后接在车尾后方（+Z 侧），从车顶高度降回地面
    const backRamp = buildRamp();
    backRamp.position.z = TRAIN.halfLength + TRAIN.rampLength;
    backRamp.rotation.y = Math.PI;
    root.add(backRamp);

    // 坡道可以按编组角色单独关闭（入口车只要上车坡道、中间车都不要、出口车只要下车坡道），
    // 所以这里把两个坡道的引用挂到 root 上，生成时按实例配置控制显隐。
    // 注意：显隐必须与 heightAt / collisionSystem 读取的 rampFront/rampRear 保持一致，
    // 否则会出现"看不见的坡道却仍然能踩"的隐形支撑面。
    root.userData.frontRamp = frontRamp;
    root.userData.rearRamp = backRamp;
    root.userData.wheels = wheels;
    root.userData.bodyGroup = bodyGroup;
    // 每辆车一个固定相位，避免整场列车同频抖动
    root.userData.bobPhase = (root.id % 97) * 0.37;
    bodyGroup.position.y = 0;

    return root;
  }

  /** 一段坡道：主体 + 黄色警示条（合并成一个 Group，方便整体显隐） */
  function buildRamp() {
    const ramp = new THREE.Group();
    ramp.name = 'train-ramp';
    ramp.add(new THREE.Mesh(geometries.ramp, materials.ramp));
    ramp.add(new THREE.Mesh(geometries.rampStripe, materials.rampStripe));
    ramp.add(new THREE.Mesh(geometries.rampRail, materials.rampRail));
    return ramp;
  }

  const builders = {
    barricade: buildBarricade,
    barrier: buildBarrier,
    train: buildTrain,
  };

  // ---------- 对象池：每种类型预先创建固定数量，运行中只复用 ----------
  const pools = {};
  for (const type of TYPES) {
    pools[type] = [];
    for (let i = 0; i < POOL_SIZE[type]; i++) {
      // 列车按池索引轮转车身配色，同一批里不会出现两辆同色的车
      const root =
        type === 'train'
          ? buildTrain(materials.trainBodies[i % materials.trainBodies.length])
          : builders[type]();
      root.visible = false; // 池中的对象不参与渲染
      group.add(root);
      pools[type].push(root);
    }
  }

  const active = []; // 当前在场上的障碍物
  let distanceSinceSpawn = 0; // 距离上次生成走了多远
  let trainGroupSeq = 0; // 列车编组序号（同一次生成的多节车厢共用一个 id）
  let elapsed = 0; // 视觉动画用的累计时间（车轮滚动相位、车身颠簸相位）
                   // 只驱动视觉，不参与任何玩法判定，所以单独计时、不依赖外部状态

  /**
   * 从池里取一个障碍物，放到指定车道和 Z 位置。
   *
   * @param {string} type 障碍类型
   * @param {number} laneIndex 车道索引
   * @param {number} z 生成位置
   * @param {{rampFront?: boolean, rampRear?: boolean, groupId?: number}} [options]
   *   仅对列车有效：坡道配置与编组 id。缺省为"两端都有坡道"（= 独立列车，行为与之前一致）。
   */
  function spawn(type, laneIndex, z, options) {
    const pool = pools[type];
    if (pool.length === 0) return null; // 池空就跳过，不新建 Mesh

    const root = pool.pop();
    root.position.set(laneX(laneIndex), 0, z);
    root.visible = true;

    const obstacle = {
      type,
      laneIndex,
      root,
      z,
      prevZ: z, // 上一帧的 Z，供碰撞检测做"扫掠"判定，避免高速穿过时漏判
      size: SIZE[type],
      collision: COLLISION[type], // 碰撞盒（与视觉尺寸分离）
      halfDepth: SIZE[type].depth / 2,
    };

    if (type === 'train') {
      // 坡道配置：视觉（Mesh 显隐）与逻辑（heightAt / collisionSystem）读的是同一份数据
      const rampFront = options?.rampFront !== false;
      const rampRear = options?.rampRear !== false;
      obstacle.rampFront = rampFront;
      obstacle.rampRear = rampRear;
      obstacle.groupId = options?.groupId ?? 0;
      root.userData.frontRamp.visible = rampFront;
      root.userData.rearRamp.visible = rampRear;
    }

    active.push(obstacle);
    return obstacle;
  }

  /**
   * 一辆列车沿 z 方向的"足迹"（车心到两端的距离）。
   *
   * 注意坡道是可选的：有坡道的那一端会多出 rampLength。
   * 所以不能对所有列车都统一用 40 —— 中间车（无坡道）只有 16。
   */
  function trainExtents(rampFront, rampRear) {
    return {
      front: TRAIN.halfLength + (rampFront ? TRAIN.rampLength : 0),
      rear: TRAIN.halfLength + (rampRear ? TRAIN.rampLength : 0),
    };
  }

  /** 同车道已有列车的"足迹净距"（没有同车道列车则返回 Infinity） */
  function sameLaneGap(laneIndex, z, extents) {
    let minGap = Infinity;
    for (const other of active) {
      if (other.type !== 'train' || other.laneIndex !== laneIndex) continue;
      const otherExt = trainExtents(other.rampFront !== false, other.rampRear !== false);
      // 两个 z 区间 [z-front, z+rear] 之间的净距（负数表示已经重叠）
      const gap = Math.max(
        other.z - otherExt.front - (z + extents.rear),
        z - extents.front - (other.z + otherExt.rear)
      );
      if (gap < minGap) minGap = gap;
    }
    return minGap;
  }

  /**
   * 一组列车能否放进场景（同一布局的多辆车必须"整体"检查，不能各自检查）。
   *
   * 三条硬约束：
   *   1. 同车道足迹净距 >= TRAIN_MIN_GAP（避免视觉上连成一列长车）；
   *   2. 本组占用的车道之间互不重复（双车必须在不同车道）；
   *   3. 任何一个 z 截面上最多 2 条车道有列车 —— 按"足迹区间是否重叠"逐段判断，
   *      所以隔了一行（20~24 单位）的列车不会把第三条车道锁死。
   *
   * 第 3 条以前写的是"只要第三车道上有列车与本组重叠就拒绝"，对单列车（solo）过严：
   * solo 只占 1 条车道，另外两条本来就可以有车（那样也只是 2 条车道有车）。
   * 过严的结果是 solo 大量被拒绝、降级成普通障碍，画面里自然看不到车。
   * 现在改成"对本组的每个 z 段，统计该段内所有有列车的车道，超过 2 条才拒绝"。
   *
   * 因为所有对象同速同向移动、相对位置恒定，所以"生成时检查一次"对整个生命周期都成立。
   *
   * @param {Array<{lane:number, z:number, front:boolean, rear:boolean}>} cars
   */
  function canPlaceLayout(cars) {
    const ownLanes = new Set();
    const ranges = cars.map((car) => {
      const extents = trainExtents(car.front, car.rear);
      ownLanes.add(car.lane);
      return { lane: car.lane, z: car.z, extents, front: car.z - extents.front, rear: car.z + extents.rear };
    });
    if (ownLanes.size !== cars.length) return false; // 同一布局不能用同一条车道两次

    // 1. 同车道净距
    for (const range of ranges) {
      if (sameLaneGap(range.lane, range.z, range.extents) < TRAIN_MIN_GAP) return false;
    }

    // 2. 列车足迹（车身 + 坡道）不能压住任何已有普通障碍。
    //    曾经只检查列车之间，结果横杆/路障会生成在坡道正中间 ——
    //    玩家顺着坡道往上跑，到顶就被横杆撞死，看起来像"楼梯上卡了个栏杆"。
    const props = active.filter((o) => o.type !== 'train');
    for (const range of ranges) {
      for (const prop of props) {
        if (prop.laneIndex !== range.lane) continue;
        const propHalf = prop.halfDepth || 0.2;
        if (prop.z + propHalf > range.front && prop.z - propHalf < range.rear) return false;
      }
    }

    // 3 & 4. 逐个 z 段统计"该段内所有有列车的车道"
    const others = active.filter((o) => o.type === 'train');
    for (const range of ranges) {
      const lanesInSlice = new Set(ownLanes);
      for (const other of others) {
        const otherExt = trainExtents(other.rampFront !== false, other.rampRear !== false);
        const otherFront = other.z - otherExt.front;
        const otherRear = other.z + otherExt.rear;
        if (otherFront < range.rear && otherRear > range.front) lanesInSlice.add(other.laneIndex);
      }
      if (lanesInSlice.size >= LANE_COUNT) return false; // 三条车道全被占 -> 无路可走
    }

    return true;
  }

  /**
   * 生成一个普通障碍（路障/横杆），不参与列车布局。
   *
   * 必须检查列车足迹：列车可能先于本行生成，它的车身/坡道覆盖了这里。
   * 如果不查，横杆就会卡在坡道上 —— 玩家爬坡爬到一半撞死。
   */
  function spawnProp(laneIndex, z = spawnZ()) {
    const candidates = TYPES.filter((t) => t !== 'train' && pools[t].length > 0);
    if (candidates.length === 0) return false;

    const half = SIZE[candidates[0]].depth / 2;
    for (const obstacle of active) {
      if (obstacle.type !== 'train' || obstacle.laneIndex !== laneIndex) continue;
      const extents = trainExtents(obstacle.rampFront !== false, obstacle.rampRear !== false);
      const trainFront = obstacle.z - extents.front;
      const trainRear = obstacle.z + extents.rear;
      if (z + half > trainFront && z - half < trainRear) return false;
    }

    const type = candidates[Math.floor(random() * candidates.length)];
    spawn(type, laneIndex, z);
    return true;
  }

  /** 按权重表随机取一个样式名 */
  function pickWeighted(weights) {
    let roll = random();
    for (const [name, weight] of weights) {
      roll -= weight;
      if (roll <= 0) return name;
    }
    return weights[weights.length - 1][0];
  }

  /** 样式 -> 两段坡道开关 */
  function rampOfStyle(style) {
    return {
      front: style === 'both' || style === 'frontOnly',
      rear: style === 'both' || style === 'rearOnly',
    };
  }

  /** 当前距离阶段决定"敢用多奇怪的样式" */
  function isEarlyPhase() {
    return phaseAt(state.distance) === 'beginner';
  }

  /**
   * solo：单车道独立列车。坡道样式随机，所以场景里会同时存在
   * "两端都有 / 只有上坡 / 只有下坡"几种外观不同的列车。
   * 对象池不足时它就是降级目标。
   */
  function spawnSolo(laneIndex, z = spawnZ()) {
    if (pools.train.length < 1) return false;

    const style = pickWeighted(isEarlyPhase() ? STYLE_WEIGHTS_EARLY : STYLE_WEIGHTS_LATE);
    const ramp = rampOfStyle(style);
    if (!canPlaceLayout([{ lane: laneIndex, z, front: ramp.front, rear: ramp.rear }])) return false;

    spawn('train', laneIndex, z, {
      rampFront: ramp.front,
      rampRear: ramp.rear,
      groupId: ++trainGroupSeq,
    });
    return true;
  }

  /**
   * stagger：相邻车道、纵向错位的双列车（本次核心布局）。
   *
   *   中间车道（落点车，z 较大）      ████  无前坡道、带后坡道
   *   外侧车道（入口车，z 较小）  ████      前坡道上车、无后坡道（车顶到末端就是断崖）
   *   纵向错位由 staggerOffset(当前速度) 决定，保证玩家跳跃落点正好在落点车顶中心
   *
   * 坡道角色依据（已核对列车沿 -Z 移动、玩家先接触 z 更小的一端）：
   *   - 入口车在前，上车坡道挂在它的 front，玩家先爬上去；
   *   - 入口车不能有 rear 坡道，否则车顶末端变成下坡，"跳过去"就不成立；
   *   - 落点车的车头不挂坡道 —— 玩家是从入口车车顶跳过去的，正面撞上应该算撞车；
   *   - 落点车的车尾挂 rear 坡道，玩家才能正常回到地面。
   *
   * **落点车必须放在中间车道**（这一条是无解局面的唯一解）：
   * 落点车是"正面墙"，玩家如果正好在它那条车道上且没跳上车顶，就只能换道。
   *   落点车在 lane1 + 入口车在 lane0/2  -> 玩家可以直接换到另一侧的外侧车道，永远有路；
   *   落点车在 lane0 + 入口车在 lane1     -> 唯一出路是 lane2，但换道要横穿 lane1，
   *                                          而 lane1 正被入口车车身挡着 —— 必死，无解。
   * 所以入口车只能在两条外侧车道，落点车固定在中间。
   *
   * 返回 false 表示条件不满足（同车道太近 / 窗口内已有 2 条车道 / 池不足），
   * 由调用方降级成 mixed 或普通障碍行，绝不生成半套错误组合。
   */
  function spawnStagger(entryLane, landingLane) {
    if (pools.train.length < 2) return false;

    // 落点车的样式随机：多数带下车坡道，后期也可能完全没有坡道（纯车顶，末端要跳下去）
    const landingStyle = pickWeighted(isEarlyPhase() ? LANDING_WEIGHTS_EARLY : LANDING_WEIGHTS_LATE);
    const landingRamp = rampOfStyle(landingStyle);

    // 两辆车必须整体检查：它们自身在 z 上就是重叠的，逐辆检查会漏掉"第三车道插进来"
    const offset = staggerOffset(state.speed);
    const ok = canPlaceLayout([
      { lane: entryLane, z: spawnZ(), front: true, rear: false },
      { lane: landingLane, z: spawnZ() + offset, front: false, rear: landingRamp.rear },
    ]);
    if (!ok) return false;

    const groupId = ++trainGroupSeq;
    spawn('train', entryLane, spawnZ(), { rampFront: true, rampRear: false, groupId });
    spawn('train', landingLane, spawnZ() + offset, {
      rampFront: false,
      rampRear: landingRamp.rear,
      groupId,
    });
    return true;
  }

  /**
   * pair：同一 z、相邻车道的两列车（并排）。
   *
   * 这是"视觉密度"最高的布局：玩家一眼就能看到两节车厢并排压过来，
   * 第三条车道是唯一的地面通道。因为两车都不带前坡道吗？——不是，两辆都带，
   * 玩家可以从任意一辆的坡道爬上去，然后在两列车顶之间横跳。
   *
   * 公平性由 canPlaceLayout 保证：第三条车道上不能有列车与这段 z 重叠。
   */
  function spawnPair(laneA, laneB) {
    if (pools.train.length < 2) return false;

    const weights = isEarlyPhase() ? STYLE_WEIGHTS_EARLY : STYLE_WEIGHTS_LATE;
    const rampA = rampOfStyle(pickWeighted(weights));
    const rampB = rampOfStyle(pickWeighted(weights));

    const ok = canPlaceLayout([
      { lane: laneA, z: spawnZ(), front: true, rear: rampA.rear },
      { lane: laneB, z: spawnZ(), front: true, rear: rampB.rear },
    ]);
    if (!ok) return false;

    const groupId = ++trainGroupSeq;
    spawn('train', laneA, spawnZ(), { rampFront: true, rampRear: rampA.rear, groupId });
    spawn('train', laneB, spawnZ(), { rampFront: true, rampRear: rampB.rear, groupId });
    return true;
  }

  /**
   * 这一行到达玩家时，哪些车道已经被列车占住了。
   *
   * 所有对象同速同向移动，相对位置恒定，所以可以直接推算：
   * 这一行从 spawnZ() 走到 z=0 时，已有列车会走到 o.z - spawnZ()，
   * 它的足迹要覆盖 0，就要求 o.z ∈ [spawnZ() - rear, spawnZ() + front]。
   */
  function lanesBlockedOnArrival() {
    const lanes = new Set();
    for (const other of active) {
      if (other.type !== 'train') continue;
      const ext = trainExtents(other.rampFront !== false, other.rampRear !== false);
      if (other.z >= spawnZ() - ext.rear && other.z <= spawnZ() + ext.front) lanes.add(other.laneIndex);
    }
    return lanes;
  }

  // 调试计数：每次 spawnRow 的结果，用来验证"降级率"（不影响玩法）
  const debugStats = { rows: 0, solo: 0, pair: 0, stagger: 0, mixed: 0, props: 0, skipped: 0, tunnelBlock: 0 };

  // 隧道封路冷却：封完一次隔 1~2 行再封，避免隧道里每行都是墙
  let tunnelBlockCooldown = 0;

  /**
   * 隧道封路：在主题计划指定的车道上放「无坡道列车」，正面完全撞死、必须换道。
   *
   * 复用列车的碰撞与高度场，只把两端坡道关掉 —— 这样不需要新增障碍类型，
   * 碰撞系统、surfaceSystem、车轮滚动全都自然生效。
   *
   * 三道保险：只封 1~2 条（永远留一条完整通道）、入口 2 段内 / 出口前不封、
   * 走 canPlaceLayout 检查净距，绝不和已有列车叠成无解墙。
   */
  function tryTunnelBlock(theme) {
    const lanes = theme.blockedLanes;
    if (!lanes || lanes.length === 0 || lanes.length >= LANE_COUNT) return false;

    const arrival = state.distance + spawnZ();
    if (arrival - theme.start < 2 * SEGMENT_LENGTH) return false; // 进隧道先给一段适应区
    // 出口保护：快出洞了就不再封路，否则玩家躲完这堵墙刚出隧道又撞上洞外障碍
    if (theme.start + theme.length - arrival < THEME_PLAN.blockGuardNearExit) return false;

    const z = spawnZ();
    // 被封车道上若已有普通障碍，列车会把它埋进车身里，这次就不封
    for (const obstacle of active) {
      if (obstacle.type === 'train') continue;
      if (lanes.includes(obstacle.laneIndex) &&
          Math.abs(obstacle.z - z) < obstacle.halfDepth + TRAIN.halfLength + TRAIN.rampLength) return false;
    }

    const cars = lanes.map((lane) => ({ lane, z, front: false, rear: false }));
    if (!canPlaceLayout(cars)) return false;

    const groupId = ++trainGroupSeq;
    for (const lane of lanes) {
      spawn('train', lane, z, { rampFront: false, rampRear: false, groupId });
    }
    debugStats.tunnelBlock++;
    return true;
  }

  /**
   * 生成一次：先按难度决定占用几条车道，再由"布局"决定具体内容。
   *
   * 公平性保证：
   *   1. 每次最多占 2 条车道，第三条完全空着（列车与普通障碍都不放）；
   *   2. 每组最多 2 辆列车，且一定分处不同车道；
   *   3. 同车道列车之间至少留 TRAIN_MIN_GAP 的足迹净距，不会再出现"一列超长火车"；
   *   4. 条件不满足时逐级降级（pair → stagger → mixed → 普通障碍），不生成错误组合。
   */
  function spawnRow() {
    debugStats.rows++;
    if (active.length >= MAX_ACTIVE) {
      debugStats.skipped++;
      return;
    }

    // 隧道封路优先：把主题计划指定的车道整条堵死，剩下的车道本行留空保证通行。
    // 冷却 1~2 行，否则长隧道里会变成一堵接一堵的墙。
    const arrival = state.distance + spawnZ();
    const theme = getThemeInfo ? getThemeInfo(arrival) : null;

    if (theme && theme.type === 'tunnel' && tunnelBlockCooldown <= 0 && tryTunnelBlock(theme)) {
      tunnelBlockCooldown = 1 + Math.floor(random() * 2);
      return;
    }
    if (tunnelBlockCooldown > 0) tunnelBlockCooldown--;

    // 隧道出口安全区：出口后先给一段呼吸区（整行跳过），再过渡到只放单车道行 ——
    // 玩家刚在隧道里躲完封路墙，出洞立刻面对满密度障碍必死无疑。
    // 用 getThemeExitAt 而不是 theme：出洞后那一段已经属于下一个区间，普通查询拿不到刚结束的隧道。
    let exitSoftZone = false;
    if (getThemeExitAt) {
      const zone = getThemeExitAt(arrival);
      if (zone) {
        // 隧道尾口停发带 + 出口后呼吸区：zone.afterExit 隧道内为负、出洞后为正
        if (zone.afterExit >= -THEME_PLAN.exitTailGuard && zone.afterExit < THEME_PLAN.exitCalmZone) {
          debugStats.skipped++;
          return;
        }
        exitSoftZone = zone.afterExit >= THEME_PLAN.exitCalmZone && zone.afterExit < THEME_PLAN.exitSoftZone;
      }
    }

    // 本行到达玩家时已经被列车占住的车道
    const blocked = lanesBlockedOnArrival();
    // 已占 1 条 -> 最多再加 1 条；已占 2 条 -> 只能加到已占的车道上（否则三条全有东西）
    let count = Math.min(blockedLaneCountAt(state.distance, random, state.pressure || 0), LANE_COUNT - 1);

    // 单车道行有一定概率升级成"双车道组合"：这样开局就能见到并排/错位的车
    // （出口缓冲区内禁止升级，只放最简单的单障碍行）
    if (count === 1 && !exitSoftZone && random() < STAGGER_UPGRADE_CHANCE) count = 2;
    if (blocked.size >= 1) count = Math.min(count, 1);
    if (exitSoftZone) count = 1; // 出口缓冲区只放最简单的单障碍行

    // 打乱车道顺序；下面会"逐条尝试"，而不是只尝试第一条 ——
    // 否则某条车道刚好被上一行占着时，这一行就白白降级成普通障碍，密度上不去。
    const order = [0, 1, 2];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }

    if (count === 1) {
      if (random() < LAYOUT_TRAIN_CHANCE) {
        for (const lane of order) {
          if (spawnSolo(lane)) {
            debugStats.solo++;
            return;
          }
        }
      }
      spawnProp(order[0]);
      debugStats.props++;
      return;
    }

    // 双车道行：三种组合按权重尝试，任何一个成功就结束
    //   pair   并排双车（视觉最密，第三条车道是唯一通道）
    //   stagger 错位双车（可以从前车车顶跳到后车车顶）
    //   mixed  一车一障碍
    const pairs = random() < 0.5 ? [[0, 1], [1, 2]] : [[1, 2], [0, 1]];
    const roll = random();

    // stagger 的落点车固定在中间车道，入口车在两条外侧车道里挑（顺序随机，入口可左可右）
    const outerLanes = random() < 0.5 ? [0, 2] : [2, 0];

    if (roll < LAYOUT_STAGGER_CHANCE) {
      for (const outer of outerLanes) {
        if (spawnStagger(outer, 1)) {
          debugStats.stagger++;
          return;
        }
      }
    } else if (roll < LAYOUT_STAGGER_CHANCE + LAYOUT_PAIR_CHANCE) {
      for (const pair of pairs) {
        if (spawnPair(pair[0], pair[1])) {
          debugStats.pair++;
          return;
        }
      }
    }

    // 再兜一圈：pair 失败就试 stagger，stagger 失败就试 pair
    if (roll < LAYOUT_STAGGER_CHANCE) {
      for (const pair of pairs) {
        if (spawnPair(pair[0], pair[1])) {
          debugStats.pair++;
          return;
        }
      }
    } else {
      for (const outer of outerLanes) {
        if (spawnStagger(outer, 1)) {
          debugStats.stagger++;
          return;
        }
      }
    }

    // mixed：一条车道列车 + 另一条车道普通障碍（两者在同一 z 上）
    for (const lane of order) {
      if (spawnSolo(lane)) {
        const other = order.find((l) => l !== lane);
        spawnProp(other);
        debugStats.mixed++;
        return;
      }
    }

    // 兜底：两个普通障碍
    spawnProp(order[0]);
    spawnProp(order[1]);
    debugStats.props++;
  }

  /** 回收：把越界的障碍物还回对应的池 */
  function recycle(obstacle) {
    obstacle.root.visible = false;
    // 复位到池中，位置交给下次 spawn 时重新设置
    obstacle.root.position.set(0, 0, 0);

    // 坡道配置是"实例状态"，必须一起复位：
    // 否则一辆"中间车"（无坡道）被回收后，下次以独立车身份复用时坡道会是隐藏的，
    // 视觉上少了坡道，逻辑上却没有支撑（隐性不一致）。
    if (obstacle.type === 'train') {
      obstacle.root.userData.frontRamp.visible = true;
      obstacle.root.userData.rearRamp.visible = true;
      obstacle.rampFront = true;
      obstacle.rampRear = true;
      obstacle.groupId = 0;
    }

    pools[obstacle.type].push(obstacle.root);
  }

  /**
   * 每帧更新：沿 -Z 移动、回收出界的、按距离间隔生成新的。
   * @param {number} deltaTime 帧间隔（秒）
   */
  function update(deltaTime) {
    const moveDistance = state.speed * deltaTime;
    elapsed += deltaTime;

    // 1. 所有障碍物随赛道向玩家方向移动
    for (let i = active.length - 1; i >= 0; i--) {
      const obstacle = active[i];
      obstacle.prevZ = obstacle.z; // 记录移动前的位置，供碰撞扫掠判定
      obstacle.z -= moveDistance;
      obstacle.root.position.z = obstacle.z;

      // 1.1 列车的"活着"的部分：轮子按行进距离滚动、车身极小幅颠簸。
      //     两者都只作用在视觉层（bodyGroup / wheel），不改变 root，
      //     所以车顶高度、碰撞盒、站位判定完全不受影响。
      if (obstacle.type === 'train') {
        const data = obstacle.root.userData;
        if (data.wheels) {
          // 滚动角 = 位移 / 等效半径。这里用 0.3（略大于真实轮半径 0.22），
          // 让视觉转速比物理值慢一档，避免 60fps 下轮辐出现明显频闪。
          const spin = moveDistance / 0.3;
          for (const wheel of data.wheels) {
            wheel.rotation.x = (wheel.rotation.x - spin) % (Math.PI * 2);
          }
        }
        if (data.bodyGroup) {
          data.bodyGroup.position.y = Math.sin(elapsed * 6.5 + data.bobPhase) * 0.012;
        }
      }

      // 2. 完全越过回收边界 -> 还回池
      if (obstacle.z + obstacle.halfDepth < RECYCLE_Z) {
        recycle(obstacle);
        active.splice(i, 1);
      }
    }

    // 3. 按"走过的距离"累积生成；间距随难度与当前速度动态变化
    //    （用距离累积而不是按帧计时，保证不同帧率下节奏一致）
    //
    // 【地狱算法 3｜节奏加速】压力波期间把"距离累积"直接乘系数，
    // 等效于在波峰里连续多生成几行，不改布局生成器就能让车流成串出现。
    // 普通模式的 surge 恒为 0，所以这里等价于原来的 moveDistance。
    const surge = state.surge || 0;
    distanceSinceSpawn += moveDistance * (1 + surge * 0.6);
    let gap = gapDistanceAt(state.distance, state.speed, state.pressure || 0);
    while (distanceSinceSpawn >= gap) {
      distanceSinceSpawn -= gap;
      spawnRow();
      gap = gapDistanceAt(state.distance, state.speed, state.pressure || 0);
    }
  }

  /** 清空场上所有障碍物（回到对象池），用于重开游戏或调试 */
  function clear() {
    for (const obstacle of active) recycle(obstacle);
    active.length = 0;
    distanceSinceSpawn = 0;
    tunnelBlockCooldown = 0;
  }

  /**
   * 护盾被撞破时的"场景刷新"：清掉场上所有障碍，但不重置随机序列。
   *
   * 与 clear() 的区别很关键：clear() 是重开一局，随机序列要回到起点；
   * 这里只是换掉当前这一段关卡，如果也重置随机，玩家会反复撞到同一批障碍。
   * 清场后 distanceSinceSpawn 归零，新障碍会按正常距离节奏重新生成，
   * 分数与距离完全不受影响。
   */
  function refresh() {
    for (const obstacle of active) recycle(obstacle);
    active.length = 0;
    distanceSinceSpawn = 0;
    tunnelBlockCooldown = 0;
  }

  return {
    update,
    clear,
    refresh,
    // 供后续碰撞检测（P3.2）读取
    getActive: () => active,
    getActiveCount: () => active.length,
    // 供调试/测试使用
    stats: () => ({
      active: active.length,
      pooled: TYPES.reduce((sum, type) => sum + pools[type].length, 0),
      total: group.children.length,
      layouts: { ...debugStats },
    }),
  };
}
