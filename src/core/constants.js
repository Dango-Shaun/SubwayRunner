/**
 * 全局常量：所有可调的数值都集中在这里，方便统一调整游戏手感。
 *
 * 坐标约定（整个项目统一使用，不要混用）：
 *   X 轴 = 左右方向（三条跑道分布在这个轴上）
 *   Y 轴 = 垂直方向（向上为正）
 *   Z 轴 = 赛道前后方向（+Z 是远离玩家的远方，-Z 是玩家身后）
 *   玩家未来的固定位置为 z = 0，摄像机在玩家身后朝 +Z 方向观察。
 */

// ---------- 跑道 ----------
export const LANE_COUNT = 3; // 跑道数量
export const LANE_WIDTH = 3; // 每条跑道的宽度（世界单位）
export const LANE_HEIGHT = 0.2; // 跑道面板厚度

/**
 * 第 index 条跑道中心所在的 X 坐标（三条道左右对称）。
 *
 * 注意这里的 X 方向：摄像机位于 -Z 处朝 +Z 方向观察，
 * 在这种朝向下"屏幕左侧"对应世界坐标的 +X（右手坐标系）。
 * 因此索引 0（屏幕上最左的车道）对应 x = +3，索引越大越靠屏幕右侧，
 * 这样"按左键向左、按右键向右"才符合直觉。
 */
export function laneX(index) {
  return ((LANE_COUNT - 1) / 2 - index) * LANE_WIDTH;
}

// ---------- 赛道分段 ----------
export const SEGMENT_LENGTH = 24; // 每段跑道的长度（世界单位）
export const SEGMENT_COUNT = 12; // 固定的分段数量（循环复用，数量恒定不变）
export const TRACK_START_Z = -20; // 初始时最近一段跑道的起点 Z
export const RECYCLE_Z = TRACK_START_Z; // 回收边界：整段越过该位置后被移到最远端

// ---------- 运动 ----------
export const BASE_SPEED = 14; // 初始移动速度（单位/秒）
export const MAX_DELTA_TIME = 0.05; // 单帧最大时间步长，防止切换标签页后瞬移
export const LANE_CHANGE_DURATION = 0.3; // 一次换道动画的时长（秒）

// ---------- 跳跃 / 滑铲 ----------
export const GRAVITY = 22; // 重力加速度（单位/秒²）
export const DIVE_EXTRA_GRAVITY = 44; // 空中滑铲（俯冲）的额外下压加速度：总下坠约 3 倍重力，1.3m 高的跳跃约 0.2s 就能砸回地面
// 起跳初速度 7.5 -> 跳跃高度约 v²/(2g) ≈ 1.28，滞空约 0.68 秒。
// 留出足够余量：路障判定高 0.65，30FPS 下离散积分的峰值（约 1.15）也不会擦到。
export const JUMP_VELOCITY = 7.5;
export const SLIDE_DURATION = 0.7; // 滑铲持续时间（秒）

// ---------- 列车与立体路线 ----------
// 车顶高度、坡道长度、阻挡上限统一在这里定义，其他模块不要再写死 2.345
export const TRAIN = {
  halfLength: 6.5, // 车身半长（总长 13）
  halfWidth: 1.25, // 可站立、可阻挡的半宽
  rampWidth: 2.5, // 坡道视觉宽度（判定用 halfWidth）
  roofY: 2.2, // 车顶可站立高度（玩家跳跃最高 1.28，仍必须走坡道）
  rampLength: 8, // 坡道水平长度（速度 25 时约 0.32 秒走完）
  blockTopY: 2.1, // 车身实体的顶面（仅作描述用：列车碰撞改为按"楔形体顶面"判定，见 collisionSystem）
};

// 单帧允许"直接迈上去"的最大高差。
// 坡道每帧抬升最多 = speed × dt × 斜率(2.2/8)：
//   普通满速 25 × 0.05 × 0.275 ≈ 0.34；地狱满速 39.5(含压迫+压力波) × 0.05 × 0.275 ≈ 0.54。
// 取 0.6 覆盖地狱最坏情况并留 ~10% 余量；仍远小于"从相邻车道横向挤进车顶"
// 的高差 2.2，不可能出现"从侧面一步跨上车顶"的瞬移。
// （旧值 0.45 只按普通速度计算，地狱满速 + 低帧率时每帧抬升 0.54 > 0.45，
//  脚底跟不上坡面、被误判成撞车侧面 —— 修复：Node 仿真 20/24fps 必现。）
export const MAX_STEP_UP = 0.6;

// 站在支撑面上时，单帧允许"跟着往下走"的最大高度差（下坡用）。
// 与 MAX_STEP_UP 对称取 0.6：地狱满速低帧率下下坡每帧下降同样 ≈0.54，
// 低于 0.6 时玩家仍贴住坡面（旧值 0.4 会导致下坡一路小浮空）；
// 而车顶末端无坡道的落差是 2.2，远超 0.6，该转自由落体的场景照转。
export const MAX_STEP_DOWN = 0.6;

/**
 * 无上限加速下「已站在坡道上」的单帧跟随上限。
 *
 * 背景：主曲线在 rampEnd 后仍持续加速（无上限），坡道每帧抬升 = speed × dt × (roofY/rampLength)。
 * 固定 0.6 在高距离高速下会被超过，导致脚底跟不上坡面、被误判撞车（旧 bug 复发）。
 *
 * 为什么只能放宽「站立跟随」、不能放宽碰撞判定：
 *   跳跃最高约 1.28，车顶 2.2，差值 0.92 —— 固定 0.6 < 0.92 保证玩家跳不上车顶。
 *   若把碰撞判定的上限也放宽到 >0.92，就会出现「跳一下直接踩上车顶」的瞬移。
 *   而「站在坡道上跟随」时玩家本就在坡面，放宽只影响坡道跟随，不涉及横向跨车顶，安全。
 *
 * @param {number} speed 当前速度
 * @param {number} deltaTime 本帧时长（已被 MAX_DELTA_TIME 钳制）
 * @returns {number} 动态步高上限：至少 0.6（保留原手感），覆盖本帧坡道抬升并留 30% 余量
 */
export function rampFollowStep(speed, deltaTime) {
  const slope = TRAIN.roofY / TRAIN.rampLength; // 0.275
  const rampRise = Math.max(0, speed) * Math.max(0, deltaTime) * slope;
  // 兜底 TRAIN.roofY：站坡道上时脚底已 >0，表面最高就是车顶 2.2，故 diff 恒 < 2.2，
  // 这个上限在数学上永远够用；调用方另行保证「站地面(脚底=0)」时不走动态路径，
  // 所以不会把冲到脚下的车顶瞬间吸上去。
  return Math.min(TRAIN.roofY, Math.max(MAX_STEP_UP, rampRise * 1.3));
}

// ---------- 道具（仅影响本局，重开清零） ----------
export const POWERUP = {
  // 五种持续时间（秒）
  magnet: 8,
  shield: 12,
  spring: 10,
  jetpack: 6, // 喷气背包：升空飞行，全程无视障碍
  skate: 12, // 滑板：定时护体，被撞碎板免死一次
  // 喷气背包的飞行高度（脚底离地）。隧道顶棚内面 9.62、飞行时相机最高约 9.06，
  // 5.2 出不了画面也不会穿顶（顶棚原 7.32 时相机会穿出隧道，已抬高到 9.8）
  jetpackAltitude: 5.2,
  // 起飞/降落时的竖直速度（米/秒）：0.75 秒左右从地面升到飞行高度
  jetpackRiseSpeed: 7,
  // 喷气背包结束后的落地保护：从 5.2 自由落体期间撞到列车侧面不算死
  jetpackLandInvulnerable: 1.4,
  // 磁铁吸附半径（玩家与金币的 XZ 平面距离）
  magnetRadius: 7,
  // 弹簧鞋跳跃倍率：基础跳高 1.28 → 约 2.5，足以从地面直接跳上车顶（2.2）
  springJumpMultiplier: 1.4,
  // 护盾破碎后的无敌时间：防止同一障碍在后续帧反复命中
  shieldInvulnerable: 1.2,
  // 道具生成间隔（米），前期密、后期略收。
  // 起步 120：普通局平均 180~260m，开局 60m 第一个、180m 第二个，短局也能见到 2 个
  spawnGapStart: 120,
  spawnGapEnd: 130,
  spawnGapRampStart: 300,
  spawnGapRampEnd: 1800,
  // 拾取判定宽容度
  pickupHalfWidth: 0.85,
  pickupHalfDepth: 0.7,
  pickupY: 1.15,
};

// ---------- 赛道主题区间（按世界里程生成，长度随机且都是段长的整数倍） ----------
export const THEME_PLAN = {
  // 各主题的段数范围（× SEGMENT_LENGTH = 实际长度）
  street: { minSegments: 7, maxSegments: 15 }, // 168~360m，街道是主体
  viaduct: { minSegments: 3, maxSegments: 6 }, // 72~144m
  tunnel: { minSegments: 3, maxSegments: 8 }, // 72~192m
  longTunnelChance: 0.25, // 25% 的隧道额外加 4~7 段 -> 最长 360m
  longTunnelBonus: [4, 7],
  tunnelChance: 0.34, // 每次生成区间时选隧道的概率
  // 保底节奏：玩家跑几百米就该见到隧道，不能靠纯随机（实测纯随机首个隧道在 1350m）
  firstTunnelAt: 380, // 第一个隧道不晚于这个里程出现
  maxTunnelGap: 620, // 两个隧道之间最多隔这么远
  viaductChance: 0.22,
  // 隧道封路：只有 ≥3 段的隧道才可能封；最多封 2 条相邻车道，永远留至少一条完整通道。
  // 封路隧道是核心特色，出现率要高：封 1 条 0.55 + 封 2 条 0.35 = 合格隧道 90% 会封路
  blockMinSegments: 3,
  blockOneChance: 0.55,
  blockTwoChance: 0.35,
  // 隧道出口安全区（米）：出口前这么远内不再封路（否则刚出的墙还没躲完又来一堵）；
  // 出口后 exitCalmZone 内整行跳过（呼吸区）；exitCalmZone~exitSoftZone 内只放单车道行。
  // exitTailGuard：隧道尾口停发"带坡道"的新行。旧值 28m 太长，隧道本身才 72~192m，
  // 尾部近 30m 什么都不生成，玩家眼里就是"隧道后半段空了"。压到 14m：
  // 带坡道车的足迹前伸最多 14.5m（ramp8+车身半长6.5），14m 已经能挡住绝大多数
  // 会"扎进出洞瞬间"的落点车；偶有边缘情况由出口呼吸区兜底。
  blockGuardNearExit: 40,
  exitTailGuard: 14,
  exitCalmZone: 20,
  exitSoftZone: 36,
};

// ---------- 追逐者（纯视觉，不参与碰撞） ----------
export const CHASER = {
  initialGap: 7, // 初始与玩家的纵向距离（米）
  minGap: 1.5,
  maxGap: 12,
  creepRate: 0.32, // 每秒自然逼近的距离
  coinRelief: 0.35, // 每吃一枚金币拉开的距离
  powerupRelief: 1.6, // 吃到道具拉开的距离
  shieldPenalty: 3.2, // 护盾被撞破时猛扑一段
  dangerRange: 5.5, // 从 initialGap 逼近多少米后危险度到满
  // 侧后方错位：避免以背后俯视机位看时把玩家整个挡住（否则看不到跑/滑板姿势）
  flankOffset: 0.55, // 基础横向偏移
  flankSpread: 0.4, // 危险度拉满时再向侧面多让开的距离
};

// 道具配色与名称（3D 模型、特效、HUD 共用同一份，避免颜色漂移）
export const POWERUP_STYLE = {
  magnet: { main: 0xff4d6d, accent: 0xf2f6fa, name: '磁铁' },
  shield: { main: 0x2f80ed, accent: 0xa8dcff, name: '护盾' },
  spring: { main: 0x57cc99, accent: 0x238b5f, name: '弹簧鞋' },
  jetpack: { main: 0xff9f1c, accent: 0xffe066, name: '喷气背包' },
  skate: { main: 0xb388eb, accent: 0xffd166, name: '滑板' },
};

// ---------- 摄像机 ----------
export const CAMERA_FOV = 58;
export const CAMERA_POSITION = [0, 4.8, -8.05];
export const CAMERA_LOOK_AT = [0, 0.9, 17];

// ---------- 颜色（明亮卡通风格） ----------
export const COLORS = {
  sky: 0x87ceeb, // 天空 / 背景（也是雾色，渐变天空的中间段取这个值）
  ground: 0x8bcf90, // 两侧地面（比原来降低一档饱和度，避免荧光绿压过城市）
  lanes: [0xf6f6f0, 0xe9e7dc, 0xf6f6f0], // 三条跑道面板（中间一条略深，便于区分）
  separator: 0xffc93c, // 跑道之间的黄色分隔线
  rail: 0x8fa3b8, // 两侧护栏（原来是高饱和亮蓝，压过城市，改成柔和灰蓝）
  ballast: 0x5d6470, // 铁轨道床（每条车道一条深色带）
  tie: 0x6b4f3a, // 枕木
  steelRail: 0xc9d3dc, // 钢轨（亮银灰，带金属反光感）
};

// ---------- 铁路轨道（纯视觉，不参与碰撞与高度场） ----------
export const RAIL = {
  gaugeHalf: 0.98, // 轨距的一半，与列车轮对横距一致
  tieSpacing: 1.2, // 枕木间距；必须整除 SEGMENT_LENGTH，循环接缝才不会错位
  topY: 0.105, // 轨面高度（车轮底面对齐这里）
};
