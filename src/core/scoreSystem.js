/**
 * 分数倍率系统：纯逻辑，不依赖 three。
 *
 * 两条独立的成长线相乘：
 *   1. 连击：短时间内连续吃金币，每 10 连击 +0.5 倍；2.5 秒不吃则清零；
 *   2. 里程碑：每跑 500m 固定 +0.5 倍，与连击无关，保证长局收益持续膨胀。
 *
 * 关键结算规则：金币分在「收集的那一帧」按当时倍率算入 coinScore，
 * 之后倍率涨跌都不会重算历史收入 —— 否则连击一断，之前的得分会凭空蒸发。
 */

const COMBO_WINDOW = 2.5; // 连击保持窗口（秒）
const COMBO_STEP = 10; // 每多少连击提升一级
const COMBO_BONUS = 0.5; // 每级连击加成
const MILESTONE_DISTANCE = 500; // 每多少米一个里程碑
const MILESTONE_BONUS = 0.5; // 每个里程碑加成
const MAX_MULTIPLIER = 5; // 总倍率上限
const COIN_VALUE = 10; // 单枚金币基础分

export { COMBO_WINDOW, MAX_MULTIPLIER };

export function createScoreSystem(state) {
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

  /** 每帧推进：连击倒计时、里程碑倍率 */
  function update(deltaTime) {
    state.milestoneMultiplier = 1 + Math.floor(state.distance / MILESTONE_DISTANCE) * MILESTONE_BONUS;

    if (state.comboTimer > 0) {
      state.comboTimer = Math.max(0, state.comboTimer - deltaTime);
      if (state.comboTimer === 0) {
        state.combo = 0;
        state.comboMultiplier = 1;
      }
    }
  }

  /** 最终得分 = 距离 × 当前倍率 + 已结算金币分 */
  function getScore() {
    return Math.floor(state.distance * getMultiplier()) + Math.floor(state.coinScore);
  }

  /** 重开：所有局内数据归零 */
  function reset() {
    state.combo = 0;
    state.comboTimer = 0;
    state.bestCombo = 0;
    state.comboMultiplier = 1;
    state.milestoneMultiplier = 1;
    state.coinScore = 0;
  }

  reset();

  return { onCoin, update, getMultiplier, getScore, reset };
}
