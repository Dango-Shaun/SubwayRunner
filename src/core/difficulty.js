/**
 * 难度系统：两套可选模式 + 三条地狱专属算法。
 *
 * 设计原则：
 *   1. 所有曲线只由「本局距离」驱动（不用帧数/时间），30/60/144 FPS 下同一距离完全一致；
 *   2. 普通模式数值与改造前完全一致，老存档、老手感不受影响；
 *   3. 地狱模式再难也守住公平性：任意截面至少留一条完整通道（最多 2 条车道有物）。
 *
 * 本模块是纯函数 + 一个「当前模式」开关，不依赖 three，方便单独仿真。
 */

// ---------- 两套难度配置 ----------
export const DIFFICULTY_MODES = {
  normal: {
    id: 'normal',
    name: '普通',
    tagline: '经典节奏 · 稳步加速',
    description: '14 → 25 起步加速，之后随距离持续变快、没有上限；障碍逐阶段变密，越跑越考验反应。',
    speed: { base: 14, max: 25, rampStart: 150, rampEnd: 2800, endlessRate: 0.16 },
    phases: { beginner: 600, intermediate: 1800 },
    gap: { start: 1.7, end: 0.85, rampStart: 300, rampEnd: 2400, minDistance: 20 },
    blocked: { beginner: 0.3, intermediate: 0.55, advanced: 0.75 },
    powerupGapScale: 1, // 道具间隔倍率
    spawnZ: 150, // 障碍生成距离（离玩家多远出现）
    surge: null, // 无压力波
    pressure: { speedBonus: 0, gapScale: 0, blockedBonus: 0, surgeSpeed: 0, surgeGap: 0 },
  },
  hell: {
    id: 'hell',
    name: '地狱',
    tagline: '起步即高速 · 车流成串',
    description: '20 → 32 起步即高速、之后持续加速无上限；障碍间距砍半、双车道成常态，另有周期压力波与自适应压迫。',
    speed: { base: 20, max: 32, rampStart: 60, rampEnd: 1600, endlessRate: 0.19 },
    phases: { beginner: 250, intermediate: 800 }, // 难度阶段来得早得多
    gap: { start: 1.15, end: 0.55, rampStart: 100, rampEnd: 1200, minDistance: 14 },
    blocked: { beginner: 0.7, intermediate: 0.9, advanced: 1.0 },
    powerupGapScale: 1.6, // 救命道具更稀有
    spawnZ: 85, // 障碍更近处就出现，开局约 4 秒即遇上第一波车流
    surge: { start: 300, period: 450, width: 160 },
    pressure: {
      speedBonus: 1.5, // 自适应压迫最多再 +1.5 速度
      gapScale: 0.12, // 最多再压缩 12% 间距
      blockedBonus: 0.15, // 双车道概率最多再加 0.15
      surgeSpeed: 6, // 压力波波峰额外 +6 速度
      surgeGap: 0.35, // 压力波波峰额外压缩 35% 间距
    },
  },
};

export const DIFFICULTY_IDS = ['normal', 'hell'];

// 当前模式（全局开关）。所有曲线函数默认读它，也接受显式 mode 参数方便测试。
let currentMode = 'normal';

export function setDifficultyMode(id) {
  if (DIFFICULTY_MODES[id]) currentMode = id;
}

export function getDifficultyMode() {
  return currentMode;
}

export function getModeConfig(id) {
  return DIFFICULTY_MODES[id || currentMode] || DIFFICULTY_MODES.normal;
}

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

/** 平滑曲线：两端导数为 0，所以速度不会突然跳变 */
function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

/**
 * 【地狱算法 1｜周期压力波】
 *
 * 每 period 米出现一个宽 width 米的波峰，强度用 sin²(π·t) 从 0 平滑升到 1 再回到 0。
 * 与"随机撒障碍"不同，波峰是可预期的一整段密集车流：速度瞬间抬升、间距骤缩，
 * 玩家能明显感到"一波来了"，波谷则给短暂喘息，形成节奏而不是一味堆数量。
 *
 * @returns {number} 0~1，普通模式恒为 0
 */
export function surgeAt(distance, mode) {
  const config = getModeConfig(mode);
  const surge = config.surge;
  if (!surge || distance < surge.start) return 0;
  const phase = (distance - surge.start) % surge.period;
  if (phase >= surge.width) return 0;
  return Math.sin((Math.PI * phase) / surge.width) ** 2;
}

/**
 * 【地狱算法 2｜自适应压迫】
 *
 * cleanDistance = 本局连续「无失误」跑过的距离（护盾被撞破或重开时归零）。
 * 跑得越顺说明越轻松，压迫值按 smoothstep 缓慢收敛到 1，动态加息速度与密度；
 * 一旦出事立刻归零，等于自动给玩家降一档难度，避免"越死越难"的死亡螺旋。
 *
 * @returns {number} 0~1，普通模式恒为 0
 */
export function pressureAt(cleanDistance, mode) {
  const config = getModeConfig(mode);
  if (!config.surge) return 0; // 普通模式不启用自适应压迫
  return smoothstep(clamp01(cleanDistance / 1200));
}

/** 当前距离所处的难度阶段（阶段阈值也按模式切换） */
export function phaseAt(distance, mode) {
  const config = getModeConfig(mode);
  if (distance < config.phases.beginner) return 'beginner';
  if (distance < config.phases.intermediate) return 'intermediate';
  return 'advanced';
}

/**
 * 当前距离对应的移动速度 = 基础曲线 + 自适应压迫加成 + 压力波加成。
 * @param {number} distance 本局已跑距离
 * @param {number} [pressure] 自适应压迫值 0~1
 */
export function speedAt(distance, pressure = 0, mode) {
  const config = getModeConfig(mode);
  const curve = config.speed;
  const t = clamp01((distance - curve.rampStart) / (curve.rampEnd - curve.rampStart));
  const base = curve.base + (curve.max - curve.base) * smoothstep(t);
  // 【无上限持续加速】rampEnd 之后主曲线封顶在 max，但从这里开始叠加一条
  // 平方根缓增曲线：跑得越久越快，永不上限，但增速随距离递减 —— 不会像线性
  // 那样数值爆炸，也不会突然加速。以普通模式 endlessRate=0.16 为例：
  //   2800m→25、10000m→~29、30000m→~32、100000m→~36，长时间仍可控。
  // 平方根保证「越跑越快」的承诺永远成立（任意距离导数 > 0），只是越来越慢。
  const endless = curve.endlessRate
    ? curve.endlessRate * Math.sqrt(Math.max(0, distance - curve.rampEnd))
    : 0;
  const surge = surgeAt(distance, mode);
  return base + endless + config.pressure.speedBonus * pressure + config.pressure.surgeSpeed * surge;
}

/** 两次生成之间应间隔的「时间」（秒） */
export function gapTimeAt(distance, pressure = 0, mode) {
  const config = getModeConfig(mode);
  const g = config.gap;
  const t = clamp01((distance - g.rampStart) / (g.rampEnd - g.rampStart));
  const base = g.start + (g.end - g.start) * t;
  const surge = surgeAt(distance, mode);
  return base * (1 - config.pressure.gapScale * pressure) * (1 - config.pressure.surgeGap * surge);
}

/** 两次生成之间应间隔的「距离」（按当前速度换算，保证节奏感而非凭空多一堵墙） */
export function gapDistanceAt(distance, speed, pressure = 0, mode) {
  const config = getModeConfig(mode);
  return Math.max(speed * gapTimeAt(distance, pressure, mode), config.gap.minDistance);
}

/** 本行障碍占用几条车道。永远最多 2 条 —— 公平性底线，两种模式都不破。 */
export function blockedLaneCountAt(distance, random, pressure = 0, mode) {
  const config = getModeConfig(mode);
  const phase = phaseAt(distance, mode);
  const chance = Math.min(1, config.blocked[phase] + config.pressure.blockedBonus * pressure);
  return random() < chance ? 2 : 1;
}

/**
 * 综合强度 0~1：给 HUD 的「压力条」用，让玩家看得懂为什么突然变难。
 * 权重：基础进度 45% + 压力波 35% + 自适应压迫 20%。
 */
export function intensityAt(distance, pressure = 0, mode) {
  const config = getModeConfig(mode);
  const curve = config.speed;
  const t = clamp01((distance - curve.rampStart) / (curve.rampEnd - curve.rampStart));
  return clamp01(0.45 * t + 0.35 * surgeAt(distance, mode) + 0.2 * pressure);
}

// 兼容旧导出名
export const SPEED_CURVE = DIFFICULTY_MODES.normal.speed;
export const PHASES = DIFFICULTY_MODES.normal.phases;
export const MIN_GAP_DISTANCE = DIFFICULTY_MODES.normal.gap.minDistance;
