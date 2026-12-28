import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { laneX, LANE_COUNT, LANE_WIDTH, TRAIN, RAIL, SEGMENT_LENGTH, SEGMENT_COUNT, THEME_PLAN } from '../core/constants.js';
import { gapDistanceAt, blockedLaneCountAt, phaseAt, getModeConfig } from '../core/difficulty.js';
import { wouldKeepPassable, analyzeTunnel } from '../core/passability.js';
import { tunnelPartitionMaterial, TUNNEL_WALL_STYLES } from './tunnelScenery.js';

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

// 隧道封路墙：从地面一直砌到隧道顶棚（内面 9.62m），比喷气飞行最高点 9.06m 还高，
// 玩家无论跳/滑/飞行都翻不过去，只能换到没封的车道。长度在生成时按整条隧道拉伸。
const TUNNEL_WALL_HEIGHT = 9.62; // 顶棚内面 9.62，墙顶精确贴合、不留缝
const TUNNEL_WALL_BASE_DEPTH = SEGMENT_LENGTH; // 单位几何深度，实际用 scale.z 拉到整条隧道长度
const WALL_DETAIL_INTERVAL = SEGMENT_LENGTH / 3;
const WALL_DETAIL_CAPACITY = (THEME_PLAN.tunnel.maxSegments + THEME_PLAN.longTunnelBonus[1]) * 3;

// 封路墙"提前量"：隧道网格是由固定分段一直铺到远处的（SEGMENT_COUNT×SEGMENT_LENGTH），
// 玩家在 ~(SEGMENT_COUNT-1)*段长≈260m 外就能看到洞口。墙必须在这个距离就铺下，
// 才能与隧道同时出现在视野里。旧实现靠 spawnRow 的 arrival(=distance+spawnZ) 进洞才铺：
// 普通 150m、地狱仅 85m，再叠加生成周期与 MAX_ACTIVE 上限延迟 -> 墙贴脸出现、反应不过来。
const WALL_SPAWN_AHEAD = (SEGMENT_COUNT - 1) * SEGMENT_LENGTH + 4; // 12 段 → 268m，与最远可视段齐平

// ---------- 三种障碍物的尺寸（描述"多大"） ----------
// 高度依据：玩家跳跃最高约 1.18、滑铲时模型高约 1.31，因此
//   路障 0.73（跳得过去）、横杆下沿 1.4（滑得过去、站着会撞）、列车 2.2（只能走坡道）
const SIZE = {
  barricade: { width: 1.6, height: 0.73, depth: 0.32 },
  barrier: { width: 2.8, height: 1.6, depth: 0.2 },
  train: { width: 2.4, height: TRAIN.roofY, depth: TRAIN.halfLength * 2 },
  tunnelWall: { width: LANE_WIDTH, height: TUNNEL_WALL_HEIGHT, depth: TUNNEL_WALL_BASE_DEPTH },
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
  // 封路墙：普通 AABB（非列车，走 collisionSystem 的通用分支）。横向占满整条车道（半宽 1.5），
  // 竖直从地面到顶（0~9.6），追不上的高度保证跳/滑/飞行一律撞。halfDepth 在 spawn 时按隧道长度设置。
  tunnelWall: { halfWidth: LANE_WIDTH / 2, minY: 0, maxY: TUNNEL_WALL_HEIGHT, halfDepth: TUNNEL_WALL_BASE_DEPTH / 2 },
};

// ---------- 每种障碍物的池大小 ----------
const POOL_SIZE = {
  barricade: 12,
  barrier: 10,
  train: 20, // 列车要支撑"并排 + 错位 + 单节"同时在场，池太小会频繁降级成普通障碍
  tunnelWall: 8, // 同时最多 2 条隧道 × 2 条封道 = 4 堵，8 留足余量
};

const TYPES = ['barricade', 'barrier', 'train', 'tunnelWall'];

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

// ---------- 封路隧道的"动作恢复窗口"下限 ----------
// 空间被封路墙压缩后，玩家失去换道权：每个障碍都必须用跳/滑精确处理，
// 反应成本翻倍。而全局间距曲线是按"三道可换"的开阔区设计的，直接套进来
// 就是连续动作链断裂 -> 必死。实测普通单通道隧道 100% 的障碍间隔 <1.0s。
//
// 这是生理约束、与难度无关，所以两种模式都强制生效：
//   跳/滑动作 0.7s（SLIDE_DURATION）+ 落地硬直 ~0.2s + 看清下一障碍 ~0.3s + 容错 ~0.3s ≈ 1.5s
//   单通道（封2留1）：完全没有换道余地 -> 1.5s
//   双通道（封1留2）：还剩一条道能换 -> 1.1s（略有容错，但不至于让隧道空掉）
// 只作用于"真的铺了墙"的封路隧道；无封路隧道和开阔区维持原节奏。
const TUNNEL_GAP_SINGLE_LANE = 1.5;
const TUNNEL_GAP_DOUBLE_LANE = 1.1;

// ---------- 连击呼吸（打断无限长的连续障碍串） ----------
// 诊断发现全局障碍行间隔中位仅 0.84s（地狱 0.53s），且每行必生成障碍，
// 最坏出现连续 42（地狱 66）行紧连 —— 玩家半分钟里每行都要躲，纯疲劳不是难度。
//
// 设计：不降低整体密度（那会回到"空空如也"），而是按"连续已放障碍行数"逐步
// 插入呼吸行。金币由 coinManager 独立生成，呼吸行赛道上仍有金币，只是没有要躲的东西，
// 玩家借此观察下一段。短组合（连2行）保留节奏感，连4强制断开。
//   BREATHER_CHANCE[streak] = 本行作为呼吸行跳过的概率
const BREATHER_CHANCE = [0.08, 0.14, 0.8, 1]; // 索引封顶在末位：streak>=3 必呼吸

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
  // 障碍精修：警示斜纹 / 反光条 / 底座 / 金属件。色调与主色同族，不引入赛博或写实。
  hazardYellow: 0xffc93c, // 警示黄（斜纹亮条）
  hazardBlack: 0x2b2f36, // 警示黑（斜纹底 / 螺栓）
  reflective: 0xfff6d8, // 反光白（夜间反光条，暖白不刺眼）
  baseConcrete: 0x9aa3ab, // 混凝土底座灰
  metalTrim: 0xd7dee6, // 金属件银灰（立柱帽 / 连接箍）
  hazardRed: 0xd92b2b, // 横杆红白警示段中的红
  hazardWhite: 0xf2f4f6, // 横杆红白警示段中的白
  // 列车车身：多套配色轮转，避免"所有车长得一模一样"
  trainBodies: [0x638b94, 0x448b7c, 0xad655c, 0xc49c5e],
  trainDark: 0x243c44, // 车门 / 裙板 / 转向架 / 贯通风挡
  trainGlass: 0x648c9e,
  trainRoof: 0x354951,
  trainWheel: 0x0d1319, // 轮对
  trainTrim: 0xd2c5aa,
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
  const trimParts = []; // 银灰饰条：窗框 / 门框 / 腰线 / 前脸装饰
  const glazingParts = [];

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
    // 车顶两端各一台空调机组（扁平盒体），让车顶轮廓不再是一块平板
    for (const acz of [-1.75, 1.75]) {
      darkParts.push(box(0.78, 0.16, 1.05, 0, TRAIN.roofY + 0.08, cz + acz));
      trimParts.push(box(0.82, 0.04, 1.09, 0, TRAIN.roofY + 0.17, cz + acz));
      // 散热格栅：几道深色细条
      for (const gz of [-0.3, 0, 0.3]) {
        darkParts.push(box(0.62, 0.03, 0.06, 0, TRAIN.roofY + 0.195, cz + acz + gz));
      }
    }
    // 车顶端部的圆弧过渡块（弱化方盒子感）
    for (const ez of [-carriageLength / 2 + 0.12, carriageLength / 2 - 0.12]) {
      roofParts.push(box(halfW * 1.7, 0.1, 0.24, 0, TRAIN.roofY + 0.05, cz + ez));
    }

    for (const side of [-1, 1]) {
      // 侧窗带：一整条浅蓝玻璃，比一排小方块更接近地铁车厢
      windowParts.push(box(0.05, 0.52, 4.7, side * (halfW + 0.012), 1.58, cz));
      // 窗框竖梃：把长窗带切成 5 扇独立车窗，中间那扇留作车门上方，不再是一整条玻璃
      for (const wz of [-2.35, -1.41, -0.47, 0.47, 1.41, 2.35]) {
        trimParts.push(box(0.055, 0.56, 0.05, side * (halfW + 0.038), 1.58, cz + wz));
      }
      // 窗户上下沿银色饰条
      trimParts.push(box(0.05, 0.035, 4.72, side * (halfW + 0.04), 1.86, cz));
      trimParts.push(box(0.05, 0.035, 4.72, side * (halfW + 0.04), 1.3, cz));
      for (const wz of [-1.88, -0.94, 0.94, 1.88]) {
        glazingParts.push(box(0.028, 0.095, 0.78, side * (halfW + 0.037), 1.75, cz + wz));
      }
      // 腰线
      darkParts.push(box(0.03, 0.07, 5.6, side * (halfW + 0.006), 0.98, cz));
      // 车门（一扇，覆盖窗带中间一段）
      darkParts.push(box(0.055, 1.5, 0.95, side * (halfW + 0.014), 1.25, cz));
      // 门缝：门正中一道车身色细线，读起来就是"两扇对开门"
      bodyParts.push(box(0.02, 1.42, 0.045, side * (halfW + 0.042), 1.25, cz));
      // 门框上沿
      darkParts.push(box(0.06, 0.06, 0.99, side * (halfW + 0.016), 2.0, cz));
      // 门框左右竖边 + 门上小窗：让车门有清晰结构
      for (const dz of [-0.5, 0.5]) {
        trimParts.push(box(0.06, 1.52, 0.05, side * (halfW + 0.05), 1.25, cz + dz));
      }
      trimParts.push(box(0.055, 0.06, 1.0, side * (halfW + 0.05), 0.52, cz));
      windowParts.push(box(0.056, 0.34, 0.66, side * (halfW + 0.048), 1.66, cz));
      // 门把手：一对竖直银色小条
      for (const hz of [-0.14, 0.14]) {
        trimParts.push(box(0.035, 0.2, 0.045, side * (halfW + 0.06), 1.15, cz + hz));
      }
      // 窗下的一道浅色裙边，让侧面有层次
      bodyParts.push(box(0.04, 0.06, 4.7, side * (halfW + 0.03), 1.3, cz));
      // 车身色带：腰线下方一条贯穿的亮色饰带
      trimParts.push(box(0.045, 0.09, carriageLength - 0.4, side * (halfW + 0.032), 0.86, cz));
    }

    // 裙板：只做到 0.44，把车轮下半截让出来 —— 车轮转起来才看得见
    darkParts.push(box(halfW * 2 - 0.06, 0.16, carriageLength, 0, 0.36, cz));
    // 车底设备舱：两块深色设备箱，让侧面下方的空白有机械细节
    for (const bz of [-0.85, 0.85]) {
      darkParts.push(box(1.9, 0.2, 1.5, 0, 0.32, cz + bz));
      for (const vx of [-0.6, 0, 0.6]) {
        trimParts.push(box(0.06, 0.03, 1.3, vx, 0.43, cz + bz));
      }
    }

    // 两个转向架
    for (const bz of [-1.85, 1.85]) {
      darkParts.push(box(1.86, 0.26, 1.5, 0, 0.3, cz + bz));
      // 转向架侧梁 + 轴箱：把"一块黑板"变成能看出结构的走行部
      for (const side of [-1, 1]) {
        darkParts.push(box(0.12, 0.18, 1.7, side * 0.98, 0.34, cz + bz));
        for (const ax of [-0.72, 0.72]) {
          trimParts.push(box(0.1, 0.12, 0.22, side * 1.0, 0.3, cz + bz + ax));
        }
      }
    }
  }

  // 车厢之间的贯通风挡：比车身窄一圈，读起来像"两节"而不是"一节能钻过去"
  darkParts.push(box(2.16, 1.5, 0.62, 0, 1.26, 0));
  // 风挡的褶皱竖条（风琴式连接）与上下压条
  for (const fz of [-0.18, 0, 0.18]) {
    darkParts.push(box(2.14, 1.5, 0.05, 0, 1.26, fz));
  }
  trimParts.push(box(2.24, 0.05, 0.7, 0, 2.02, 0));
  trimParts.push(box(2.24, 0.05, 0.7, 0, 0.5, 0));

  // ---------- 车头（-Z 端）----------
  windowParts.push(box(1.86, 0.66, 0.07, 0, 1.6, -halfLength + 0.04, -0.16)); // 挡风玻璃（后仰）
  darkParts.push(box(2.32, 0.3, 0.22, 0, 0.5, -halfLength - 0.04)); // 保险杠
  darkParts.push(box(2.2, 0.18, 0.16, 0, 0.2, -halfLength - 0.02)); // 车头下裙边
  // 挡风玻璃四周银色边框 + 中缝，把一整块玻璃切成左右两扇
  trimParts.push(box(2.0, 0.06, 0.07, 0, 1.94, -halfLength + 0.02, -0.16));
  trimParts.push(box(2.0, 0.06, 0.07, 0, 1.27, -halfLength + 0.02, -0.16));
  trimParts.push(box(0.05, 0.66, 0.07, 0, 1.6, -halfLength + 0.045, -0.16));
  for (const side of [-1, 1]) {
    trimParts.push(box(0.06, 0.68, 0.07, side * 0.95, 1.6, -halfLength + 0.045, -0.16));
    glazingParts.push(box(0.76, 0.105, 0.025, side * 0.46, 1.78, -halfLength - 0.028, -0.16));
    trimParts.push(box(0.64, 0.06, 0.039, side * 0.78, 1.0, -halfLength - 0.015));
  }
  trimParts.push(box(0.24, 0.19, 0.05, 0, 1.04, -halfLength - 0.025));
  darkParts.push(box(0.13, 0.05, 0.05, 0, 1.04, -halfLength - 0.052));
  // 路线牌（车头顶部发光的深色小面板）+ 两根雨刷
  darkParts.push(box(0.92, 0.2, 0.06, 0, 2.02, -halfLength + 0.06));
  for (const wx of [-0.42, 0.42]) {
    darkParts.push(box(0.04, 0.5, 0.03, wx, 1.55, -halfLength + 0.09, -0.16));
  }
  // 车头底部排障器：两道银色导流条
  for (const py of [0.12, 0.28]) {
    trimParts.push(box(2.1, 0.05, 0.12, 0, py, -halfLength - 0.11, -0.2));
  }

  // ---------- 车尾（+Z 端）----------
  darkParts.push(box(1.7, 0.5, 0.06, 0, 1.55, halfLength - 0.02));
  trimParts.push(box(1.8, 0.05, 0.07, 0, 1.82, halfLength + 0.01));
  trimParts.push(box(1.8, 0.05, 0.07, 0, 1.26, halfLength + 0.01));

  return {
    body: mergeGeometries(bodyParts),
    dark: mergeGeometries(darkParts),
    glass: mergeGeometries(windowParts),
    glazing: mergeGeometries(glazingParts),
    roof: mergeGeometries(roofParts),
    trim: mergeGeometries(trimParts),
    wheelPair: buildWheelPairGeometry(),
    headlights: mergeGeometries([
      box(0.3, 0.16, 0.06, -0.78, 0.88, -halfLength - 0.1),
      box(0.3, 0.16, 0.06, 0.78, 0.88, -halfLength - 0.1),
      box(0.72, 0.11, 0.05, 0, 2.02, -halfLength + 0.1), // 路线牌发光面
    ]),
    taillights: mergeGeometries([
      box(0.22, 0.12, 0.05, -0.78, 1.0, halfLength + 0.04),
      box(0.22, 0.12, 0.05, 0.78, 1.0, halfLength + 0.04),
    ]),
  };
}

/**
 * 隧道封路墙：一堵实打实的水泥墙把车道彻底封死，替代早期"悬空红色警示灯"。
 * 视觉高度 = TRAIN.roofY(2.2m)，与列车碰撞盒一致 —— 跳跃/滑铲都过不去，只能换道。
 * 深度覆盖整节车身（halfLength*2=13m），是一堵厚墙而不是会被看穿的薄板。
 * 深色砖缝 + 顶部黄黑警示带，传达"此路不通"不需要学习成本。
 */
// 封边车道时，墙向隧道侧壁延伸的宽度：车道外缘 x=4.5，侧壁内面 x≈5.77，
// 需要补上约 1.27m。取 1.35 让翼尖微微插进侧壁，杜绝任何可见缝隙。
const WALL_WING_LENGTH = 1.35;

function buildTunnelWallGeometry() {
  const h = TUNNEL_WALL_HEIGHT;
  const w = LANE_WIDTH;

  // 墙主体：单位深度 (=1)，运行时由 body.scale.z 拉伸到整条隧道长度。
  // 从地面 y=0 砌到顶 y=9.62，与顶棚内面严丝合缝。
  const wall = new THREE.BoxGeometry(w, h, 1);
  wall.translate(0, h / 2, 0);

  // 贴侧壁延伸翼：单位宽 (=1)，spawn 时按封的是左/最左道决定 scale.x 与位置。
  // 它让最外侧车道的墙一直砌到隧道壁，不再出现"墙与隧道之间一条缝"。
  // 高度与主体相同、深度同为 1，因此跟主体一起被 scale.z 拉伸，浑然一体。
  const wing = new THREE.BoxGeometry(1, h, 1);
  wing.translate(0, h / 2, 0);

  // 瓷砖横缝 + 腰线：与隧道侧墙同款，让墙读起来是"隧道本身砌死的"。
  // 只做沿 y 分层、沿 z 连续的横条 —— 沿 z 的竖缝会被 scale.z 拉伸变形，故不画。
  const seamParts = [];
  for (let y = 1.5; y < h - 0.2; y += 1.5) {
    const seam = new THREE.BoxGeometry(w + 0.02, 0.035, 1.02);
    seam.translate(0, y, 0);
    seamParts.push(seam);
  }
  const belt = new THREE.BoxGeometry(w + 0.02, 0.3, 1.02);
  belt.translate(0, 1.5, 0);

  // 迎面封路标识（朝玩家、固定在近端、不参与拉伸）：低调的深色底板 + 两道斜纹，
  // 用隧道风格色系而非刺眼亮黄，尺寸缩小、下移到视线高度 —— "融进来"而非"糊一脸"。
  const plate = new THREE.BoxGeometry(w * 0.62, 0.58, 0.06);
  plate.translate(0, 2.35, -0.04);
  const crossParts = [];
  for (const angle of [Math.PI / 4, -Math.PI / 4]) {
    const bar = new THREE.BoxGeometry(w * 0.5, 0.1, 0.05);
    bar.rotateZ(angle);
    bar.translate(0, 2.35, -0.09);
    crossParts.push(bar);
  }
  const mounts = [], caps = [], markers = [];
  for (const side of [-1, 1]) {
    const x = side * (w / 2 + 0.032);
    mounts.push(new THREE.BoxGeometry(0.09, 8.9, 0.24).translate(x, h / 2, 0));
    mounts.push(new THREE.BoxGeometry(0.10, 0.83, 0.58).translate(x, 2.77, 0.44));
    caps.push(new THREE.BoxGeometry(0.11, 0.18, 0.41).translate(x, 1.68, 0));
    caps.push(new THREE.BoxGeometry(0.11, 0.12, 0.40).translate(x, 6.56, 0));
    markers.push(new THREE.BoxGeometry(0.025, 0.21, 0.31).translate(x + side * 0.066, 2.78, 0.44));
  }

  return {
    wall,
    wing,
    seam: mergeGeometries(seamParts),
    belt,
    plate,
    cross: mergeGeometries(crossParts),
    mounts: mergeGeometries(mounts),
    caps: mergeGeometries(caps),
    markers: mergeGeometries(markers),
  };
}

/**
 * 路障精修几何：经典施工路障，按材质分组，返回 merge 后的几何供组装。
 *
 * 严格保持视觉外框与原件一致：宽 1.6、顶面 0.73、深 0.32 —— 碰撞盒不变，
 * 只是把原来"一块板 + 两条腿"补成有警示斜纹、反光条、底座和警示灯的路障。
 */
function buildBarricadeGeometry() {
  const W = SIZE.barricade.width; // 1.6
  const part = {};
  const box = (w, h, d, x, y, z, rz = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rz) g.rotateZ(rz);
    g.translate(x, y, z);
    return g;
  };

  // --- 橙色主体横板：整块，顶面 0.73（与原件一致）---
  const boardBottom = 0.39;
  const boardTop = 0.73;
  const boardH = boardTop - boardBottom;
  part.board = box(W, boardH, 0.16, 0, boardBottom + boardH / 2, 0);

  // --- 黑黄警示斜纹：黑底一整条，上面压若干 45° 黄条 ---
  // 玩家从 -z 迎面而来，所以 -z 面是主展示面；两面都做，任何角度都醒目。
  // 板厚 0.16（半厚 0.08），装饰贴在 ±0.086 上。
  const faceZ = 0.086;
  part.black = [];
  part.yellow = [];
  // 6 道倾斜黄条，沿板宽均布；旋转 36° 读作施工警示斜纹
  const stripeW = 0.09;
  const stripeH = 0.26;
  for (const fz of [-faceZ, faceZ]) {
    const dir = Math.sign(fz);
    part.black.push(box(W - 0.12, 0.2, 0.012, 0, 0.56, fz));
    for (let i = 0; i < 6; i++) {
      const sx = -W / 2 + 0.18 + i * ((W - 0.36) / 5);
      part.yellow.push(box(stripeW, stripeH, 0.016, sx, 0.56, fz + dir * 0.008, Math.PI / 5));
    }
  }

  // --- 反光白条（上下各一细条），两面都贴，暗处也醒目 ---
  part.reflective = [];
  for (const fz of [-faceZ, faceZ]) {
    const dir = Math.sign(fz);
    part.reflective.push(box(W - 0.2, 0.035, 0.014, 0, 0.7, fz + dir * 0.02));
    part.reflective.push(box(W - 0.2, 0.03, 0.014, 0, 0.43, fz + dir * 0.02));
  }

  // --- 两侧立柱：深棕方柱 + 混凝土底座 + 银色柱帽 + 螺栓 ---
  part.leg = [];
  part.base = [];
  part.trim = [];
  part.blackBolts = [];
  for (const side of [-1, 1]) {
    const lx = side * 0.6;
    part.leg.push(box(0.14, 0.5, SIZE.barricade.depth, lx, 0.25, 0));
    // 底座：略宽于立柱的扁平混凝土块
    part.base.push(box(0.34, 0.1, 0.42, lx, 0.05, 0));
    // 柱帽：立柱顶端的银色小方块
    part.trim.push(box(0.17, 0.06, 0.36, lx, 0.52, 0));
    // 底座两颗螺栓（深色小圆柱感用扁盒近似）
    for (const dz of [-0.13, 0.13]) {
      part.blackBolts.push(box(0.05, 0.03, 0.05, lx, 0.11, dz));
    }
  }

  // --- 顶部两盏黄色警示灯：小方块，Basic 材质自发光 ---
  part.lamp = [];
  for (const side of [-1, 1]) {
    part.lamp.push(box(0.13, 0.1, 0.13, side * 0.52, boardTop + 0.05, 0));
  }

  return {
    board: part.board,
    black: mergeGeometries(part.black),
    yellow: mergeGeometries(part.yellow),
    reflective: mergeGeometries(part.reflective),
    leg: mergeGeometries(part.leg),
    base: mergeGeometries(part.base),
    trim: mergeGeometries(part.trim),
    bolts: mergeGeometries(part.blackBolts),
    lamp: mergeGeometries(part.lamp),
  };
}

/**
 * 栏杆精修几何：交通护栏，按材质分组。
 *
 * 严格保持原件外框：宽 2.8、立柱高 1.6、横杆下沿 1.4（滑铲能过、站着撞）。
 * 下方保持完全通透，不放任何横撑，避免"看着能过实际撞"或反之的误导。
 * 只在立柱与上方横杆本身加细节：红白警示段、混凝土底座、柱帽、反光条、警示牌、连接箍。
 */
function buildBarrierGeometry() {
  const W = SIZE.barrier.width; // 2.8
  const part = {};
  const box = (w, h, d, x, y, z) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    return g;
  };

  // --- 两根立柱（深红），高 1.6 ---
  part.post = [];
  part.base = [];
  part.cap = [];
  part.reflective = [];
  for (const side of [-1, 1]) {
    const px = side * 1.3;
    part.post.push(box(0.14, 1.6, 0.14, px, 0.8, 0));
    // 混凝土底座
    part.base.push(box(0.4, 0.12, 0.4, px, 0.06, 0));
    // 银色柱帽
    part.cap.push(box(0.18, 0.08, 0.18, px, 1.6, 0));
    // 立柱两面各一道反光条（竖向，暖白），玩家从 -z 迎面来也能看到
    part.reflective.push(box(0.05, 0.5, 0.02, px, 1.0, -0.08));
    part.reflective.push(box(0.05, 0.5, 0.02, px, 1.0, 0.08));
  }

  // --- 上横杆：红白警示段。底 1.4、顶 1.6，正好是碰撞盒高度 ---
  // 用红底 + 若干白段拼成，正面读起来就是红白相间警示杆
  part.barRed = [];
  part.barWhite = [];
  const barY = 1.5;
  const barH = 0.2;
  const segCount = 7;
  const segW = W / segCount;
  for (let i = 0; i < segCount; i++) {
    const sx = -W / 2 + segW / 2 + i * segW;
    (i % 2 === 0 ? part.barWhite : part.barRed).push(box(segW, barH, 0.2, sx, barY, 0));
  }

  // --- 横杆中部警示牌：贴在横杆两面（不抬高整体外框），黑底 + 黄色感叹号 ---
  // 牌子高度 0.18 < 横杆高 0.2，嵌在横杆正面，视觉顶仍是柱帽 1.6
  part.sign = [box(0.4, 0.18, 0.04, 0, 1.5, -0.12), box(0.4, 0.18, 0.04, 0, 1.5, 0.12)];
  part.signMark = [
    box(0.05, 0.1, 0.02, 0, 1.52, -0.15), // 感叹号竖（迎面）
    box(0.05, 0.035, 0.02, 0, 1.45, -0.15), // 感叹号点（迎面）
    box(0.05, 0.1, 0.02, 0, 1.52, 0.15),
    box(0.05, 0.035, 0.02, 0, 1.45, 0.15),
  ];

  // --- 横杆与立柱连接箍：银色小方块 ---
  part.trim = [];
  for (const side of [-1, 1]) {
    part.trim.push(box(0.2, 0.26, 0.24, side * 1.3, 1.5, 0));
  }

  return {
    post: mergeGeometries(part.post),
    base: mergeGeometries(part.base),
    cap: mergeGeometries(part.cap),
    reflective: mergeGeometries(part.reflective),
    barRed: mergeGeometries(part.barRed),
    barWhite: mergeGeometries(part.barWhite),
    sign: mergeGeometries(part.sign),
    signMark: mergeGeometries(part.signMark),
    trim: mergeGeometries(part.trim),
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

    // 5 根轮辐：这是"看得出在转"的关键。
    // 圆柱 + 圆环都是旋转对称的，就算每帧转 60°，画面上也完全没有变化，
    // 之前"火车会动"看不出来，根因就在这里 —— 不是转速，而是缺少非对称特征。
    // 5 根（奇数）比 4 根在旋转时更不容易和相邻帧重合，转动感更强。
    for (let k = 0; k < 5; k++) {
      const spoke = new THREE.BoxGeometry(0.07, radius * 1.4, 0.055);
      spoke.rotateX((k * Math.PI) / 5); // 绕轮轴（X）分布
      spoke.translate(side * 1.015, 0, 0);
      parts.push(spoke);
    }
    // 轮毂盖：中心一小段凸起圆柱，让轮子有"轴心"而不是一片平板
    const hub = new THREE.CylinderGeometry(radius * 0.3, radius * 0.3, 0.075, 10);
    hub.rotateZ(Math.PI / 2);
    hub.translate(side * 1.045, 0, 0);
    parts.push(hub);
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
export function createObstacleManager(scene, state, getThemeInfo, getThemeExitAt, getThemePlans, getTunnelVisualStyle) {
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
    // 障碍精修材质
    hazardYellow: new THREE.MeshLambertMaterial({ color: COLORS.hazardYellow }),
    hazardBlack: new THREE.MeshLambertMaterial({ color: COLORS.hazardBlack }),
    reflective: new THREE.MeshBasicMaterial({ color: COLORS.reflective }), // 反光条自发光，暗处也醒目
    baseConcrete: new THREE.MeshLambertMaterial({ color: COLORS.baseConcrete }),
    metalTrim: new THREE.MeshLambertMaterial({ color: COLORS.metalTrim }),
    hazardRed: new THREE.MeshLambertMaterial({ color: COLORS.hazardRed }),
    hazardWhite: new THREE.MeshLambertMaterial({ color: COLORS.hazardWhite }),
    trainBodies: trainBodyMaterials,
    trainDark: new THREE.MeshLambertMaterial({ color: COLORS.trainDark }),
    trainGlass: new THREE.MeshLambertMaterial({ color: COLORS.trainGlass }),
    trainGlazing: new THREE.MeshLambertMaterial({ color: 0xa6bbbd, emissive: 0x273d44 }),
    trainRoof: new THREE.MeshLambertMaterial({ color: COLORS.trainRoof }),
    trainTrim: new THREE.MeshLambertMaterial({ color: COLORS.trainTrim }),
    trainWheel: new THREE.MeshLambertMaterial({ color: COLORS.trainWheel }),
    // 车灯不受光照影响：无论场景多亮，前照灯都是"亮着"的
    trainHeadlight: new THREE.MeshBasicMaterial({ color: COLORS.trainHeadlight }),
    trainTaillight: new THREE.MeshBasicMaterial({ color: COLORS.trainTaillight }),
    // 坡道用双面材质：三角棱柱的法线朝向由手写顶点决定，双面可以避免个别面意外消失
    ramp: new THREE.MeshLambertMaterial({ color: COLORS.ramp, side: THREE.DoubleSide }),
    rampStripe: new THREE.MeshLambertMaterial({ color: COLORS.rampStripe }),
    rampRail: new THREE.MeshLambertMaterial({ color: COLORS.rampRail }),
    // 隧道封路墙按所在隧道风格换材质，让墙与所在隧道
    // 用同一种瓷砖 —— 墙看起来就是隧道本身砌死的，而不是凭空插入的水泥柱。
    // 每套：主体(受光瓷砖) + 瓷砖缝(深) + 腰线(深) + 迎面牌底(深) + 迎面斜纹(浅)。
    wallStyles: TUNNEL_WALL_STYLES.map((s) => ({
      body: tunnelPartitionMaterial(s),
      seam: new THREE.MeshLambertMaterial({ color: s.plinth }),
      belt: new THREE.MeshLambertMaterial({ color: s.beam }),
      plate: new THREE.MeshLambertMaterial({ color: s.beam }),
      cross: new THREE.MeshBasicMaterial({ color: s.edge }),
      marker: new THREE.MeshBasicMaterial({ color: s.light }),
    })),
  };

  // ---------- 共用几何体（同类型实例复用，避免重复创建） ----------
  const trainVisual = buildTrainVisualGeometry();
  const tunnelWall = buildTunnelWallGeometry();
  const barricadeVisual = buildBarricadeGeometry();
  const barrierVisual = buildBarrierGeometry();
  const geometries = {
    // 路障精修：按材质分组的合并几何
    barricadeBoard: barricadeVisual.board,
    barricadeBlack: barricadeVisual.black,
    barricadeYellow: barricadeVisual.yellow,
    barricadeReflective: barricadeVisual.reflective,
    barricadeLeg: barricadeVisual.leg,
    barricadeBase: barricadeVisual.base,
    barricadeTrim: barricadeVisual.trim,
    barricadeBolts: barricadeVisual.bolts,
    barricadeLamp: barricadeVisual.lamp,
    // 栏杆精修：按材质分组的合并几何
    barrierPost: barrierVisual.post,
    barrierBase: barrierVisual.base,
    barrierCap: barrierVisual.cap,
    barrierReflective: barrierVisual.reflective,
    barrierBarRed: barrierVisual.barRed,
    barrierBarWhite: barrierVisual.barWhite,
    barrierSign: barrierVisual.sign,
    barrierSignMark: barrierVisual.signMark,
    barrierTrim: barrierVisual.trim,
    // 列车：按材质合并后的整车几何（车身 / 深色件 / 车顶 / 轮对 / 灯）
    trainBody: trainVisual.body,
    trainDark: trainVisual.dark,
    trainGlass: trainVisual.glass,
    trainGlazing: trainVisual.glazing,
    trainRoof: trainVisual.roof,
    trainTrim: trainVisual.trim,
    trainWheel: trainVisual.wheelPair,
    trainHeadlights: trainVisual.headlights,
    trainTaillights: trainVisual.taillights,
    // 坡道：三角棱柱，斜面从 z=0 的 y=0 升到 z=rampLength 的 y=roofY
    ramp: buildRampGeometry(TRAIN.rampLength, TRAIN.roofY, TRAIN.rampWidth),
    rampStripe: buildRampStripeGeometry(),
    rampRail: buildRampRailGeometry(),
    // 封路墙（整条隧道长）
    tunnelWall: tunnelWall.wall,
    tunnelWallWing: tunnelWall.wing,
    tunnelWallSeam: tunnelWall.seam,
    tunnelWallBelt: tunnelWall.belt,
    tunnelWallPlate: tunnelWall.plate,
    tunnelWallCross: tunnelWall.cross,
  };

  // ---------- 三种障碍物的构建函数 ----------
  function buildBarricade() {
    const root = new THREE.Group();
    root.name = 'barricade';
    // 几何已烘焙世界坐标，Mesh 全部停留在原点；每种材质一个 Mesh 控 draw call。
    root.add(new THREE.Mesh(geometries.barricadeBoard, materials.barricade));
    root.add(new THREE.Mesh(geometries.barricadeBlack, materials.hazardBlack));
    root.add(new THREE.Mesh(geometries.barricadeYellow, materials.hazardYellow));
    root.add(new THREE.Mesh(geometries.barricadeReflective, materials.reflective));
    root.add(new THREE.Mesh(geometries.barricadeLeg, materials.barricadeLeg));
    root.add(new THREE.Mesh(geometries.barricadeBase, materials.baseConcrete));
    root.add(new THREE.Mesh(geometries.barricadeTrim, materials.metalTrim));
    root.add(new THREE.Mesh(geometries.barricadeBolts, materials.hazardBlack));
    root.add(new THREE.Mesh(geometries.barricadeLamp, materials.hazardYellow)); // 警示灯用黄色亮面
    return root;
  }

  function buildBarrier() {
    const root = new THREE.Group();
    root.name = 'barrier';
    // 几何已烘焙世界坐标；横杆下沿 1.4、立柱高 1.6，站着会撞、滑铲能过（碰撞盒不变）。
    root.add(new THREE.Mesh(geometries.barrierPost, materials.barrierPost));
    root.add(new THREE.Mesh(geometries.barrierBase, materials.baseConcrete));
    root.add(new THREE.Mesh(geometries.barrierCap, materials.metalTrim));
    root.add(new THREE.Mesh(geometries.barrierReflective, materials.reflective));
    root.add(new THREE.Mesh(geometries.barrierBarRed, materials.hazardRed));
    root.add(new THREE.Mesh(geometries.barrierBarWhite, materials.hazardWhite));
    root.add(new THREE.Mesh(geometries.barrierSign, materials.hazardBlack));
    root.add(new THREE.Mesh(geometries.barrierSignMark, materials.hazardYellow));
    root.add(new THREE.Mesh(geometries.barrierTrim, materials.metalTrim));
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
    bodyGroup.add(new THREE.Mesh(geometries.trainGlazing, materials.trainGlazing));
    bodyGroup.add(new THREE.Mesh(geometries.trainRoof, materials.trainRoof));
    bodyGroup.add(new THREE.Mesh(geometries.trainTrim, materials.trainTrim));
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

  /**
   * 隧道封路墙：一堵从地面砌到顶棚、贯穿整条隧道的实墙，占满一条车道。
   *
   * body 承载墙主体 + 侧面警示带，spawn 时用 body.scale.z 拉到整条隧道长度；
   * 迎面封路牌（黄色 X）固定在墙的近端（-Z 端，玩家先看到的一面），不随长度拉伸，
   * 单独由 wallFace 定位到 -length/2 + 0.05。
   */
  function buildTunnelWall() {
    const root = new THREE.Group();
    root.name = 'tunnelWall';

    const style0 = materials.wallStyles[0];
    const body = new THREE.Group();
    body.name = 'wall-body';
    const wallMesh = new THREE.Mesh(geometries.tunnelWall, style0.body);
    const wingMesh = new THREE.Mesh(geometries.tunnelWallWing, style0.body);
    const seamMesh = new THREE.Mesh(geometries.tunnelWallSeam, style0.seam);
    const beltMesh = new THREE.Mesh(geometries.tunnelWallBelt, style0.belt);
    wingMesh.visible = false; // 封最外侧车道时才显示（贴住隧道壁）
    body.add(wallMesh, wingMesh, seamMesh, beltMesh);
    root.add(body);

    const face = new THREE.Group();
    face.name = 'wall-face';
    const plateMesh = new THREE.Mesh(geometries.tunnelWallPlate, style0.plate);
    const crossMesh = new THREE.Mesh(geometries.tunnelWallCross, style0.cross);
    face.add(plateMesh, crossMesh);
    root.add(face);
    const details = [
      new THREE.InstancedMesh(tunnelWall.mounts, style0.belt, WALL_DETAIL_CAPACITY),
      new THREE.InstancedMesh(tunnelWall.caps, style0.seam, WALL_DETAIL_CAPACITY),
      new THREE.InstancedMesh(tunnelWall.markers, style0.marker, WALL_DETAIL_CAPACITY),
    ];
    for (const detail of details) detail.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(...details);
    root.userData.details = details;

    root.userData.body = body;
    root.userData.face = face;
    root.userData.wallMesh = wallMesh;
    root.userData.wingMesh = wingMesh;
    root.userData.seamMesh = seamMesh;
    root.userData.beltMesh = beltMesh;
    root.userData.plateMesh = plateMesh;
    root.userData.crossMesh = crossMesh;
    return root;
  }

  const builders = {
    barricade: buildBarricade,
    barrier: buildBarrier,
    train: buildTrain,
    tunnelWall: buildTunnelWall,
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

    if (type === 'tunnelWall') {
      // 整条隧道墙：body 沿 z 拉伸到隧道全长，迎面封路牌固定在近端（-Z 端，玩家先看到）。
      // 每条隧道长度不同，碰撞盒必须用自己的副本 —— 不能直接改共享的 COLLISION 对象。
      const length = options?.wallLength ?? TUNNEL_WALL_BASE_DEPTH;
      // 墙几何的单位深度 = 1，所以 scale.z 直接等于隧道长度（米），不是 length/BASE。
      root.userData.body.scale.z = length;
      root.userData.face.position.z = -length / 2 + 0.06;
      obstacle.collision = { ...COLLISION.tunnelWall, halfDepth: length / 2 };
      obstacle.halfDepth = length / 2;
      obstacle.wallLength = length;

      // 墙跟随所在隧道的风格配色：同一条洞的侧壁与封墙是同一种瓷砖，视觉上融为一体。
      const styleIndex = options?.styleIndex ?? 0;
      const style = materials.wallStyles[styleIndex % materials.wallStyles.length];
      const u = root.userData;
      u.wallMesh.material = style.body;
      u.wingMesh.material = style.body;
      u.seamMesh.material = style.seam;
      u.beltMesh.material = style.belt;
      u.plateMesh.material = style.plate;
      u.crossMesh.material = style.cross;
      const detailMaterials = [style.belt, style.seam, style.marker];
      const count = Math.min(WALL_DETAIL_CAPACITY, Math.floor(length / WALL_DETAIL_INTERVAL));
      const mount = new THREE.Matrix4();
      for (const [i, detail] of u.details.entries()) {
        detail.count = count;
        detail.material = detailMaterials[i];
        for (let j = 0; j < count; j++) {
          mount.makeTranslation(0, 0, -length / 2 + WALL_DETAIL_INTERVAL * (j + 0.5));
          detail.setMatrixAt(j, mount);
        }
        detail.instanceMatrix.needsUpdate = true;
        detail.computeBoundingSphere();
      }

      // 封最外侧车道时贴住隧道侧壁：lane0 在屏幕左(x=+3)，翼往 +X 延伸；
      // lane2 在屏幕右(x=-3)，翼往 -X 延伸；中间道不贴壁（两边都是通道）。
      // 墙宽 = LANE_WIDTH，翼中心的局部 x = ±(LANE_WIDTH/2 + WING/2)。
      u.wingMesh.visible = laneIndex !== 1;
      if (laneIndex !== 1) {
        const sign = laneIndex === 0 ? 1 : -1;
        u.wingMesh.scale.x = WALL_WING_LENGTH;
        u.wingMesh.position.x = sign * (LANE_WIDTH / 2 + WALL_WING_LENGTH / 2);
      }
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

    // 3. 可通过性守卫（防死路的唯一真相来源）。
    //    旧实现把"车道上有车"一律算占用，封 2 道时墙+车>=3 条就拒绝 —— 连一辆带
    //    坡道的 solo 都放不进唯一通道，隧道因此空空如也。
    //    分析器按"玩家能否用现有动作通过"判定：带前坡道的车可爬车顶、路障可跳、
    //    横杆可滑，都算可通过；只有墙和无坡道正面车算阻断。这样既保住唯一通道
    //    里的内容，又严格保证任意截面至少一条车道可通行。
    const candidates = ranges.map((r) => ({
      type: 'train',
      laneIndex: r.lane,
      z: r.z,
      rampFront: r.front,
      rampRear: r.rear,
      halfDepth: TRAIN.halfLength,
    }));
    return wouldKeepPassable(active, candidates);
  }

  /**
   * 生成一个普通障碍（路障/横杆），不参与列车布局。
   *
   * 必须检查列车足迹：列车可能先于本行生成，它的车身/坡道覆盖了这里。
   * 如果不查，横杆就会卡在坡道上 —— 玩家爬坡爬到一半撞死。
   */
  function spawnProp(laneIndex, z = spawnZ()) {
    // 只从普通路障/横杆里挑；train 是列车、tunnelWall 是封路墙，都不能当普通障碍生成。
    const candidates = TYPES.filter(
      (t) => t !== 'train' && t !== 'tunnelWall' && pools[t].length > 0
    );
    if (candidates.length === 0) return false;

    const half = SIZE[candidates[0]].depth / 2;
    for (const obstacle of active) {
      if (obstacle.laneIndex !== laneIndex) continue;
      // 墙占整条隧道：这一 lane 的普通障碍绝不能压在墙上
      if (obstacle.type === 'tunnelWall') {
        if (z + half > obstacle.z - obstacle.halfDepth && z - half < obstacle.z + obstacle.halfDepth) return false;
        continue;
      }
      if (obstacle.type !== 'train') continue;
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
  const debugStats = { rows: 0, solo: 0, pair: 0, stagger: 0, mixed: 0, props: 0, skipped: 0, tunnelBlock: 0, breather: 0, streakHist: {} };

  // 连击呼吸：连续"真正放了障碍"的行数，达到阈值后插一行呼吸（不放障碍，金币照常）
  let obstacleStreak = 0;

  // 已经为哪些隧道计划生成过封路墙（按 plan.id）。一条隧道只生成一次整条墙，
  // 避免每次 spawnRow 都重复铺墙；clear/refresh 时清空，保证护盾清场后能重新铺。
  const walledPlans = new Set();

  /**
   * 隧道封路：按主题计划，在封死车道上砌一堵贯穿整条隧道的实体墙（从地面到顶棚）。
   *
   * 一堵墙覆盖 [plan.start, plan.start+length] 整个世界区间，整条隧道连续封死。
   * 墙采用所在隧道的风格配色、封边道时贴住侧壁 —— 看起来是隧道本身砌死的，
   * 而不是凭空插入的异物。
   *
   * 关键改变（本次）：铺墙**不再挂在 spawnRow 上**，而由 ensureTunnelWalls() 每帧提前扫描，
   * 隧道一进视野就铺好 —— 墙与隧道网格同时出现，不再贴脸弹出。
   * 铺墙后也不阻止 spawnRow 生成障碍：封路隧道里通道车道照常有火车 / 路障 / 金币，
   * 只是通过"墙车道计入占用"保证永远留一条干净通道，绝不死路。
   *
   * 世界里程与 z 的换算：物体当前 z = 世界里程 - state.distance。
   * 墙中心世界里程 = start + length/2，所以生成 z = start + length/2 - state.distance；
   * halfDepth = length/2，正好覆盖整条隧道。所有障碍与赛道同速移动，相对位置恒定。
   */
  function tryTunnelBlock(theme) {
    const lanes = theme.blockedLanes;
    if (theme.type !== 'tunnel' || !lanes || lanes.length === 0 || lanes.length >= LANE_COUNT) return;

    // 每条隧道只铺一次墙（护盾清场后会清空 walledPlans，从而重铺）
    if (walledPlans.has(theme.id)) return;
    const length = theme.length;
    const z = theme.start + length / 2 - state.distance;
    const wallNear = z - length / 2;
    const wallFar = z + length / 2;

    // 墙是提前 ~268m 铺下的，此刻封车道上可能还有"隧道入口之前生成"的旧障碍。
    // 不回收就会与墙穿模（车轮插进墙里）。把这些落在墙区间内的旧障碍收回池，
    // 视觉干净、物理一致；它们本来就在不可通行的封车道上，回收不影响可玩性。
    for (let i = active.length - 1; i >= 0; i--) {
      const o = active[i];
      if (o.type === 'tunnelWall' || !lanes.includes(o.laneIndex)) continue;
      const oHalf = o.halfDepth || 0.2;
      if (o.z + oHalf > wallNear && o.z - oHalf < wallFar) {
        recycle(o);
        active.splice(i, 1);
      }
    }

    let placed = 0;
    const styleIndex = getTunnelVisualStyle?.(theme) ?? theme.styleIndex;
    for (const lane of lanes) {
      if (spawn('tunnelWall', lane, z, { wallLength: length, styleIndex })) placed++;
    }
    if (placed > 0) {
      walledPlans.add(theme.id);
      debugStats.tunnelBlock++;
    }
  }

  /**
   * 每帧扫描：只要某条封路隧道的洞口进入视野（前方 WALL_SPAWN_AHEAD 内），
   * 就立刻铺好整条墙，与赛道网格同步。
   *
   * 这条路径完全独立于 spawnRow —— 不再受"生成周期"和 MAX_ACTIVE 上限牵制，
   * 因此不会出现"看到洞了墙还没铺 / 走近才突然冒出来"。
   *
   * 通过 walledPlans 去重：一条隧道只铺一次；护盾清场 / 重开会清空，下一帧自动重铺。
   */
  function ensureTunnelWalls() {
    if (!getThemePlans) return;
    const plans = getThemePlans();
    for (const plan of plans) {
      if (plan.type !== 'tunnel' || !plan.blockedLanes || plan.blockedLanes.length === 0) continue;
      if (walledPlans.has(plan.id)) continue;
      // 洞口已进视野，且隧道尚未完全从身后掠过（避免给早已通过的计划补墙）
      const ahead = plan.start - state.distance;
      if (ahead <= WALL_SPAWN_AHEAD && plan.start + plan.length > state.distance) {
        tryTunnelBlock(plan);
      }
    }
  }

  /**
   * 新行到达玩家（里程 = arrival）时，哪些车道被封路墙占住。
   *
   * 墙的世界区间固定为 [墙中心里程 - halfDepth, 墙中心里程 + halfDepth]
   * = 整条隧道。只要 arrival 落在这个区间内，该车道就不可通行。
   * 用 active 里的真墙来判定（而不是主题计划），这样与"墙是否真的铺成功"始终一致。
   */
  function wallLanesAt(arrival) {
    const set = new Set();
    for (const o of active) {
      if (o.type !== 'tunnelWall') continue;
      const worldNear = state.distance + o.z - o.halfDepth;
      const worldFar = state.distance + o.z + o.halfDepth;
      if (arrival >= worldNear && arrival < worldFar) set.add(o.laneIndex);
    }
    return set;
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

    // 本行到达玩家时的世界里程。封路墙已改由 ensureTunnelWalls() 每帧提前铺好，
    // 与隧道网格同步，不再挂在 spawnRow 上（也就不再受生成周期 / MAX_ACTIVE 牵制）。
    const arrival = state.distance + spawnZ();

    // 新行到达时，被封路墙占住的车道
    const wallLanes = wallLanesAt(arrival);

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

    // 连击呼吸：连续放了太多行障碍后，插一行"只留金币"的呼吸行。
    // 判定放在出口缓冲区之后 —— 出口本就是天然呼吸，不该计入连击也不该被它消耗。
    // 金币由 coinManager 独立生成，呼吸行赛道上依旧有金币/道具，不会空空如也。
    const breathIdx = Math.min(obstacleStreak, BREATHER_CHANCE.length - 1);
    if (random() < BREATHER_CHANCE[breathIdx]) {
      obstacleStreak = 0; // 呼吸后重新计数
      debugStats.breather++;
      debugStats.skipped++;
      return;
    }
    obstacleStreak++; // 本行确定要放障碍，计入连击
    debugStats.streakHist[Math.min(obstacleStreak, 10)] = (debugStats.streakHist[Math.min(obstacleStreak, 10)] || 0) + 1;

    // 本行到达玩家时已被列车占住的车道 + 被封路墙占住的车道
    const trainBlocked = lanesBlockedOnArrival();
    const blocked = new Set(trainBlocked);
    for (const lane of wallLanes) blocked.add(lane);

    // 通道车道 = 没被墙封死的车道。封路隧道里只能在通道里生成内容。
    // 旧实现用 maxNew = LANE_COUNT-1-blocked.size，封 2 道时 =0 直接 return，
    // 导致整条隧道只剩金币 —— 这正是"隧道有时空空如也"的根因。
    // 新规则：把"墙占的道"和"火车占的道"分开看，只要通道车道里还有空位就照常生成。
    const corridorLanes = [];
    for (let l = 0; l < LANE_COUNT; l++) if (!wallLanes.has(l)) corridorLanes.push(l);
    if (corridorLanes.length === 0) {
      debugStats.skipped++;
      return; // 理论上不会发生（planner 最多封 2 道），纯防御
    }

    // 死路防护：通道车道里必须至少留一条能过。
    // 注意 blocked 里"被火车占"的车道未必真的阻断 —— 带前坡道的车能爬车顶 ——
    // 但为保守起见仍视为占用，避免连续两行在一条道上叠出无解布局。
    // maxNew = 通道里还能新增几条车道的内容。
    const corridorBlocked = corridorLanes.filter((l) => blocked.has(l)).length;
    const maxNew = corridorLanes.length - corridorBlocked;
    if (maxNew <= 0) {
      debugStats.skipped++;
      return;
    }

    // 难度决定本行想占几条车道。
    let count = Math.min(blockedLaneCountAt(state.distance, random, state.pressure || 0), LANE_COUNT - 1);

    // 单车道行升级成"双车道组合"：让并排/错位车尽早出现。
    // 出口缓冲区、以及"通道只剩 1 条"的封路隧道里禁止升级 —— 那里容不下双车。
    const narrowCorridor = wallLanes.size >= LANE_COUNT - 1; // 只剩 1 条通道
    if (count === 1 && !exitSoftZone && !narrowCorridor && random() < STAGGER_UPGRADE_CHANCE) count = 2;
    if (blocked.size >= 1) count = Math.min(count, 1);
    if (exitSoftZone) count = 1; // 出口缓冲区只放最简单的单障碍行
    count = Math.min(count, maxNew); // 通道里留余地，绝不占满

    // 打乱"可用车道"顺序（只含通道车道，绝不往封死的墙上放东西）。
    // 下面逐条尝试而非只试第一条，避免某条道刚好被上一行占着就白白降级。
    const order = corridorLanes.slice();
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

    // 双车道行：三种组合按权重尝试，任何一个成功就结束。
    // 全部只在 order（= 没被墙封的通道车道）里选，绝不往封死的墙上放东西。
    //   pair   并排双车（视觉最密，带坡道，可被分析器判为可通过）
    //   stagger 错位双车（落点固定中间道、入口在外侧；中间道被封时不可用）
    //   mixed  一车一障碍
    const pathA = order[0];
    const pathB = order[1];
    const pairs = random() < 0.5 ? [[pathA, pathB], [pathB, pathA]] : [[pathB, pathA], [pathA, pathB]];

    // stagger 硬约束：落点车必须在中间道（lane 1），入口车在外侧道。
    // 只有中间道没被墙封、且通道里有外侧道时才可能。
    const outerEntries = order.filter((l) => l !== 1 && wallLanes.has(1) === false);
    const canStagger = !wallLanes.has(1) && outerEntries.length > 0;
    const roll = random();

    if (canStagger && roll < LAYOUT_STAGGER_CHANCE) {
      for (const outer of outerEntries) {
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

    // 再兜一圈：主选失败就试另一种，仍然只在通道里
    if (canStagger && roll < LAYOUT_STAGGER_CHANCE) {
      for (const pair of pairs) {
        if (spawnPair(pair[0], pair[1])) {
          debugStats.pair++;
          return;
        }
      }
    } else {
      for (const pair of pairs) {
        if (spawnPair(pair[0], pair[1])) {
          debugStats.pair++;
          return;
        }
      }
      if (canStagger) {
        for (const outer of outerEntries) {
          if (spawnStagger(outer, 1)) {
            debugStats.stagger++;
            return;
          }
        }
      }
    }

    // mixed：一条通道列车 + 另一条通道普通障碍（同一 z 上）
    for (const lane of order) {
      if (spawnSolo(lane)) {
        const other = order.find((l) => l !== lane);
        spawnProp(other);
        debugStats.mixed++;
        return;
      }
    }

    // 兜底：两个普通障碍（仍落在通道里）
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
   * 下一行的生成间距 = 全局难度曲线，但在"封路隧道"里抬到动作恢复窗口下限。
   *
   * 关键：查询的是**新行到达玩家时的落点**（state.distance + spawnZ），
   * 与 spawnRow 里铺墙/选道用的是同一个 arrival，避免"用街道间距生成、结果落在隧道里"。
   * 无封路的隧道、开阔区一律走原曲线，不受影响。
   *
   * @param {object} plan getThemeInfo(arrival) 的结果
   */
  function gapForNextRow(plan) {
    let gap = gapDistanceAt(state.distance, state.speed, state.pressure || 0);
    if (plan && plan.type === 'tunnel' && plan.blockedLanes && plan.blockedLanes.length > 0) {
      const openLanes = LANE_COUNT - plan.blockedLanes.length;
      // 只剩 1 条通道必须严格留 1.5s；还剩 2 条可换道，1.1s 够用
      const minSeconds = openLanes <= 1 ? TUNNEL_GAP_SINGLE_LANE : TUNNEL_GAP_DOUBLE_LANE;
      gap = Math.max(gap, state.speed * minSeconds);
    }
    return gap;
  }

  /**
   * 每帧更新：沿 -Z 移动、回收出界的、按距离间隔生成新的。
   * @param {number} deltaTime 帧间隔（秒）
   */
  function update(deltaTime) {
    const moveDistance = state.speed * deltaTime;
    elapsed += deltaTime;

    // 0. 封路墙提前扫描：洞口一进视野就铺墙，与赛道网格同时出现。
    //    独立于 spawnRow，不受生成间隔与 MAX_ACTIVE 限制，杜绝"墙贴脸弹出"。
    ensureTunnelWalls();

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
    //
    // 封路隧道是"受控难度区"：墙拿走了换道权，必须按动作恢复窗口给足间距。
    // 压力波加速在这里必须禁用 —— 否则会把下面的间距下限重新压缩成必死密度。
    const surge = state.surge || 0;
    const arrivalNow = state.distance + spawnZ();
    const planNow = getThemeInfo ? getThemeInfo(arrivalNow) : null;
    const blockedTunnel = planNow && planNow.type === 'tunnel' && planNow.blockedLanes && planNow.blockedLanes.length > 0;
    distanceSinceSpawn += moveDistance * (blockedTunnel ? 1 : 1 + surge * 0.6);
    let gap = gapForNextRow(planNow);
    while (distanceSinceSpawn >= gap) {
      distanceSinceSpawn -= gap;
      spawnRow();
      // 生成位置可能已经跨进下一段隧道，重新查询该行的落点主题
      const nextArrival = state.distance + spawnZ();
      gap = gapForNextRow(getThemeInfo ? getThemeInfo(nextArrival) : null);
    }
  }

  /** 清空场上所有障碍物（回到对象池），用于重开游戏或调试 */
  function clear() {
    for (const obstacle of active) recycle(obstacle);
    active.length = 0;
    distanceSinceSpawn = 0;
    walledPlans.clear();
    obstacleStreak = 0;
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
    // 墙被一并清掉了，允许护盾清场后重新铺当前隧道的墙
    walledPlans.clear();
    obstacleStreak = 0; // 清场后连击归零，给玩家一个干净的重新开始
  }

  return {
    update,
    clear,
    refresh,
    // 供后续碰撞检测（P3.2）读取
    getActive: () => active,
    getActiveCount: () => active.length,
    // 可通过性自检：传入 z 区间，返回隧道分析报告（测试/调试用，不影响玩法）
    inspectPassability: (front, rear, step) => analyzeTunnel(active, { front, rear }, step),
    // 供调试/测试使用
    stats: () => ({
      active: active.length,
      pooled: TYPES.reduce((sum, type) => sum + pools[type].length, 0),
      total: group.children.length,
      layouts: { ...debugStats },
    }),
  };
}
