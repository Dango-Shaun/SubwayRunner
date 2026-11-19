/**
 * 金币收集判定：独立于障碍物的碰撞算法。
 *
 * 与障碍物的区别：
 *   - 目标是"捡到"而不是"撞到"，所以横向/纵向判定更宽容；
 *   - 玩家跳跃时用 root.position.y 的真实高度，空中也能收金币；
 *   - Z 轴用 prevZ 扫掠，避免低帧率下一帧跨过金币而漏收；
 *   - 每枚金币命中后立刻调用 coinManager.collect()，同枚不会重复计数。
 */

import { POWERUP } from './constants.js';

// 横向宽容：玩家身体半宽 0.35 + 金币半径 0.28，再多留一点余量
const PICKUP_HALF_WIDTH = 0.7;
// 纵向判定厚度：配合扫掠使用，不是让玩家"隔空吸金"
const PICKUP_HALF_DEPTH = 0.45;
// 滑铲时的玩家高度（与 collisionSystem 一致）
const SLIDE_HEIGHT = 1.25;

export function createCoinSystem(state) {
  /**
   * 逐帧检查并收集金币。
   * @param {object} player 玩家对象（用 root.position 的实际坐标）
   * @param {object} coinManager 金币管理器
   * @param {(position:{x:number,y:number,z:number}) => void} [onCollect] 收集回调（用于特效/音效）
   * @returns {number} 本帧收集到的金币数量
   */
  function update(player, coinManager, onCollect) {
    // Game Over 后不再收集
    if (state.status !== 'running') return 0;

    const playerX = player.root.position.x;
    const minY = player.root.position.y;
    const height = state.action === 'sliding' ? SLIDE_HEIGHT : player.collision.height;
    const maxY = minY + height;
    const magnetActive = state.magnetTime > 0;

    let collected = 0;

    // 倒序遍历：collect 会把金币从 active 中移除，倒序不会跳过后面的元素
    const coins = coinManager.getActive();
    for (let i = coins.length - 1; i >= 0; i--) {
      const coin = coins[i];

      // 磁铁生效时改用"以玩家为中心的球形范围"，金币只要进入吸引圈就算收集。
      // 这样即使金币还没完全飞到身上（低帧率/高速）也不会漏收。
      if (magnetActive) {
        const dx = coin.root.position.x - playerX;
        const dy = coin.y - (minY + height * 0.5);
        if (Math.hypot(dx, dy, coin.z) > POWERUP.magnetRadius) continue;
      } else {
        // 1. X 轴：横向宽容
        if (Math.abs(coin.root.position.x - playerX) > PICKUP_HALF_WIDTH) continue;

        // 2. Y 轴：玩家实际高度区间与金币圆面区间是否重叠（跳跃时用真实高度）
        if (maxY < coin.y - coin.radius || minY > coin.y + coin.radius) continue;

        // 3. 纵轴扫掠：本帧从 prevZ 移动到 z 之间扫过的区域
        const zPrev = coin.prevZ === undefined ? coin.z : coin.prevZ;
        const zMin = Math.min(coin.z, zPrev) - coin.halfDepth;
        const zMax = Math.max(coin.z, zPrev) + coin.halfDepth;
        if (zMin >= PICKUP_HALF_DEPTH || zMax <= -PICKUP_HALF_DEPTH) continue;
      }

      // 命中：先记录位置（collect 会把金币位置复位），再移除金币并计数
      const position = {
        x: coin.root.position.x,
        y: coin.root.position.y,
        z: coin.root.position.z,
      };

      if (coinManager.collect(coin)) {
        state.coins += 1;
        collected++;
        if (onCollect) onCollect(position); // 每枚金币只回调一次
      }
    }

    return collected;
  }

  return { update };
}
