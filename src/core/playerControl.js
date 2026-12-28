import { LANE_COUNT, SLIDE_DURATION, laneX } from './constants.js';

/**
 * 土狼时间：走出平台边缘后，仍然允许起跳的宽限。
 *
 * 列车车顶是一块 13m 长的窄平台，玩家往往在"脚刚离开车顶"的那几帧才按跳。
 * 如果严格按"必须站在支撑面上"判定，这种输入会被直接丢弃 —— 玩家会觉得
 * "我明明按了跳，角色却直接掉下去"。0.12 秒的宽限能吃掉这段操作误差，
 * 又不足以变成空中二段跳（跳跃过程中 action 是 jumping，requestJump 直接拒绝）。
 */
const COYOTE_TIME = 0.12;

/**
 * 玩家控制逻辑（纯数据，不涉及 Three.js 对象）。
 *
 * 职责：
 *   1. 维护"目标车道" state.laneIndex（0 / 1 / 2）；
 *   2. 处理换道、跳跃、滑铲的动作意图，并判断它们是否合法（互斥规则在这里）；
 *   3. 推进滑铲计时、在玩家落地后把动作状态恢复为 running；
 *   4. 玩家实际位置到达目标车道后，同步 state.currentLaneIndex。
 *
 * 设计说明：
 *   控制层只负责"能不能做、做到什么时候"，具体怎么移动/怎么变形由 scene/player.js 负责，
 *   输入层则只产生意图，三层各管一件事。
 */
export function createPlayerControl(state) {
  let airTime = 0; // 已经离地多久（用于土狼时间）

  /**
   * 按方向移动一条车道。越界（已在最左/最右）时返回 false 且不改变状态，也不排队。
   * 换道与动作互不影响：跳跃、滑铲过程中都可以换道。
   */
  function moveBy(delta) {
    const nextLane = state.laneIndex + delta;
    if (nextLane < 0 || nextLane > LANE_COUNT - 1) return false;
    state.laneIndex = nextLane;
    return true;
  }

  /**
   * 请求跳跃。
   * 滑铲中允许打断：滑铲是一个固定时长的硬动作，如果它的尾巴恰好压住
   * 下一个障碍，玩家没有任何手段自救 —— "滑铲不能接跳"等于必死局。
   * 打断时立即清空滑铲计时，滑铲姿势权重会在 player.update 里平滑归零，
   * 起跳不会出现姿态跳变。
   * 空中（jumping）再次请求仍被忽略，所以不会叠加高度，
   * 也不会因为土狼时间变成二段跳。
   */
  function requestJump() {
    // 喷气飞行中不允许起跳：脚底是被飞行高度托着的，"跳"没有物理意义
    if (state.jetpackTime > 0) return false;
    if (state.action === 'sliding') {
      state.action = 'jumping';
      state.slideElapsed = 0; // 清计时，防止残留的滑铲进度影响后续判定
      return true;
    }
    if (state.action !== 'running') return false;
    if (!state.grounded && airTime > COYOTE_TIME) return false;
    state.action = 'jumping';
    return true;
  }

  /**
   * 请求滑铲。
   * 空中允许"俯冲"：跳跃滞空期按下滑铲会立刻收腿下坠（额外重力见 DIVE_EXTRA_GRAVITY），
   * 落地后剩余的滑铲时长照常生效。没有这一招，跳早了就只能干看着障碍撞上来。
   * 滑铲中再次请求仍被忽略，因此不会重入也不会续时。
   */
  function requestSlide() {
    // 喷气飞行中按住下滑会变成"空中劈叉"，没有实际收益，直接忽略
    if (state.jetpackTime > 0) return false;
    if (state.action === 'jumping') {
      state.action = 'sliding';
      state.slideElapsed = 0;
      return true;
    }
    if (state.action !== 'running') return false;
    state.action = 'sliding';
    state.slideElapsed = 0;
    return true;
  }

  /** 目标车道的中心 X 坐标，交给玩家模型做平滑移动 */
  function getTargetX() {
    return laneX(state.laneIndex);
  }

  /**
   * 每帧调用，负责状态推进（动作计时与收尾）。
   * @param {number} deltaTime 帧间隔（秒）
   * @param {number} playerX 玩家当前实际 X
   * @param {boolean} grounded 玩家是否已落地
   * @param {boolean} jumpCharging 玩家是否正在起跳下蹲蓄力（脚未离地，但动作仍是 jumping）
   */
  function update(deltaTime, playerX, grounded, jumpCharging = false) {
    state.grounded = grounded; // 供 requestJump 判断是否在地面上
    airTime = grounded && !jumpCharging ? 0 : airTime + deltaTime;

    // 动作状态推进
    if (state.action === 'sliding') {
      state.slideElapsed += deltaTime;
      if (state.slideElapsed >= SLIDE_DURATION) {
        state.action = 'running'; // 时间到，自动恢复
        state.slideElapsed = 0;
      }
    } else if (state.action === 'jumping') {
      // 蓄力阶段脚还没离地，但这一跳才刚开始 —— 绝不能当成"落地"把动作复位，
      // 否则 player 下一帧收到 running 就取消蓄力，起跳凭空消失。
      if (grounded && !jumpCharging) {
        state.action = 'running'; // 真正落地，恢复
      }
    }

    // 换道到位后同步"当前车道"
    if (Math.abs(playerX - getTargetX()) < 1e-6) {
      state.currentLaneIndex = state.laneIndex;
    }
  }

  return {
    moveLeft: () => moveBy(-1),
    moveRight: () => moveBy(1),
    requestJump,
    requestSlide,
    getTargetX,
    update,
  };
}
