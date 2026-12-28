import { BASE_SPEED } from './constants.js';

/**
 * 游戏状态：整个游戏唯一的数据源。
 * 各模块共享同一个 state 对象，通过读写它来传递数据（单向数据流）。
 */
export function createGameState() {
  return {
    status: 'ready', // ready | running | gameover（P1 阶段只用到 running）
    speed: BASE_SPEED, // 当前移动速度
    distance: 0, // 已跑过的距离
    elapsed: 0, // 已经过的时间（秒）
    score: 0, // 本局得分（= floor(distance)）
    bestScore: 0, // 历史最高分（从 localStorage 载入，重开不清零）
    coins: 0, // 金币数量

    // 车道状态：laneIndex 是"目标车道"，currentLaneIndex 是"实际所在车道"
    // 换道动画进行中时两者可能不同，动画结束后由 playerControl 同步为一致
    laneIndex: 1, // 目标车道（0=屏幕最左，2=屏幕最右）
    currentLaneIndex: 1, // 玩家实际所在车道

    // 动作状态：running 正常 / jumping 跳跃中 / sliding 滑铲中（三者互斥）
    action: 'running',
    slideElapsed: 0, // 滑铲已持续时间（秒）
    // 是否站在支撑面上（由 player 每帧回报）。走下边缘后会变成 false，
    // 用于拦住"空中二段跳"，也用于 HUD/调试查看。
    grounded: true,

    // 道具剩余时间（秒），全部只在本局有效
    magnetTime: 0, // 磁铁：自动吸附附近金币
    shieldTime: 0, // 护盾：抵挡一次碰撞
    springTime: 0, // 弹簧鞋：增强跳跃
    jetpackTime: 0, // 喷气背包：升空飞行，无视障碍
    skateTime: 0, // 滑板：被撞碎板免死一次
    invulnerableTime: 0, // 护盾破碎后的短暂无敌，避免同一障碍连续命中

    // 测试用无敌：屏蔽一切碰撞伤害，专供验证长隧道/封路/道具等远处内容。
    // 属于"设置"而非本局状态——跨局保留（重开不清），但默认关闭，需玩家显式开启。
    godMode: false,

    // ---------- 难度模式 ----------
    difficulty: 'normal', // 'normal' | 'hell'（跨局保留，由开局选择面板设置）
    pressure: 0, // 自适应压迫值 0~1：连续无失误越久越高，出事归零
    cleanDistance: 0, // 本局连续无失误跑过的距离（护盾破碎/重开时归零）
    surge: 0, // 当前压力波强度 0~1（仅地狱模式）
    chaseGap: 0, // 追逐者与玩家的距离（米），越小越危险

    // ---------- 分数倍率 ----------
    combo: 0, // 当前连续吃到的金币数
    bestCombo: 0, // 本局最高连击
    comboTimer: 0, // 连击剩余时间（秒），归零即断连
    comboMultiplier: 1, // 连击提供的倍率
    milestoneMultiplier: 1, // 距离里程碑提供的倍率
    coinScore: 0, // 已按收集时倍率结算的金币总分
    distanceScore: 0, // 已按当帧倍率逐米结算的距离分（连击断裂不回溯，清零走 scoreSystem.reset()）
  };
}

/** 把所有数值恢复为初始值（重开游戏时调用）。
 *  注意：bestScore 属于跨局数据，这里故意不重置。 */
export function resetGameState(state) {
  state.status = 'ready';
  state.speed = BASE_SPEED;
  state.distance = 0;
  state.elapsed = 0;
  state.score = 0;
  state.coins = 0;
  state.laneIndex = 1;
  state.currentLaneIndex = 1;
  state.action = 'running';
  state.slideElapsed = 0;
  state.grounded = true;
  state.magnetTime = 0;
  state.shieldTime = 0;
  state.springTime = 0;
  state.jetpackTime = 0;
  state.skateTime = 0;
  state.invulnerableTime = 0;
  // difficulty 是玩家选的模式，重开本局时保留
  state.pressure = 0;
  state.cleanDistance = 0;
  state.surge = 0;
  state.chaseGap = 0; // 由 chaserManager.reset() 设为初始值
  // 倍率数据由 scoreSystem.reset() 清零（必须走它，避免两处状态不一致）
}
