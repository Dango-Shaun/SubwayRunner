/**
 * 分数倍率系统：纯逻辑，不依赖 three。
 *
 * 两条独立的成长线相乘：
 *   1. 连击：短时间内连续吃金币，每 10 连击 +0.5 倍；2.5 秒不吃则清零；
 *   2. 里程碑：每跑 500m 固定 +0.5 倍，与连击无关，保证长局收益持续膨胀。
 *
 * 关键结算规则：金币分与距离分都在「发生的那一帧」按当时倍率结算入账，
 * 之后倍率涨跌都不会重算历史收入 —— 否则连击一断，之前的得分会凭空蒸发。
 */

const COMBO_WINDOW = 2.5; // 连击保持窗口（秒）
const COMBO_STEP = 10; // 每多少连击提升一级
const COMBO_BONUS = 0.5; // 每级连击加成
const MILESTONE_DISTANCE = 500; // 每多少米一个里程碑
const MILESTONE_BONUS = 0.5; // 每个里程碑加成
const MAX_MULTIPLIER = 5; // 总倍率上限
const COIN_VALUE = 10; // 单枚金币基础分

export {
  COMBO_WINDOW,
  COMBO_STEP,
  COMBO_BONUS,
  MILESTONE_DISTANCE,
  MILESTONE_BONUS,
  MAX_MULTIPLIER,
  COIN_VALUE,
};

export function createScoreSystem(state) {
  // 增量结算的游标：记录上一帧已结算到多少米。
  // 距离分与金币分同一规则：按"当帧倍率"结算新增的米数，历史收入永不重算。
  // 旧版 getScore 用当前倍率乘全部累计距离，连击一断倍率回落（5×→2×），
  // 总分当场倒退（1000m 处会掉 3000 分），与下方"得分不蒸发"的设计承诺冲突。
  let lastDistance = 0;

  /** 吃一枚金币：由 coinSystem 的收集回调调用 */
  function onCoin() {
    state.combo += 1;
    state.comboTimer = COMBO_WINDOW;
    state.bestCombo = Math.max(state.bestCombo, state.combo);
    state.comboMultiplier = Math.min(3, 1 + Math.floor(state.combo / COMBO_STEP) * COMBO_BONUS);
    state.coinScore += COIN_VALUE * getMultiplier();
  }

  /** 当前总倍率 = 连击倍率 × 里程碑倍率，封顶 5 */
  function getMultiplier() {
    return Math.min(MAX_MULTIPLIER, state.comboMultiplier * state.milestoneMultiplier);
  }

  /** 每帧推进：连击倒计时、里程碑倍率、距离分增量结算 */
  function update(deltaTime) {
    state.milestoneMultiplier = 1 + Math.floor(state.distance / MILESTONE_DISTANCE) * MILESTONE_BONUS;

    // 里程碑先更新再结算增量：跨过里程碑的那一米按新倍率算，长线收益不损失。
    // delta < 0 只在异常回退时出现（正常 distance 单调增），游标跟着回防呆。
    const delta = state.distance - lastDistance;
    if (delta > 0) {
      state.distanceScore += delta * getMultiplier();
    }
    lastDistance = state.distance;

    if (state.comboTimer > 0) {
      state.comboTimer = Math.max(0, state.comboTimer - deltaTime);
      if (state.comboTimer === 0) {
        state.combo = 0;
        state.comboMultiplier = 1;
      }
    }
  }

  /** 最终得分 = 已结算距离分 + 已结算金币分（单调不减） */
  function getScore() {
    return Math.floor(state.distanceScore) + Math.floor(state.coinScore);
  }

  /** 重开：所有局内数据归零 */
  function reset() {
    state.combo = 0;
    state.comboTimer = 0;
    state.bestCombo = 0;
    state.comboMultiplier = 1;
    state.milestoneMultiplier = 1;
    state.coinScore = 0;
    state.distanceScore = 0;
    lastDistance = 0;
  }

  reset();

  return { onCoin, update, getMultiplier, getScore, reset };
}
