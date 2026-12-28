/**
 * 碰撞检测：玩家 AABB 与障碍物碰撞盒的重叠判断。
 *
 * 纯逻辑模块（不 import three），只读取普通数值，方便单元测试。
 *
 * 玩家碰撞盒的两条规则：
 *   1. 竖直方向用"脚底 = 玩家当前实际 Y（跳跃高度）"，所以跳跃是否够高由真实高度决定，
 *      而不是简单地把 jumping 当成无敌；
 *   2. 滑铲时用更矮的碰撞高度（SLIDE_COLLISION_HEIGHT），对应压低的姿态。
 *
 * 障碍物的碰撞盒不是整个模型的外框，而是"真正挡人的那一块"：
 *   路障 = 整块低矮板；横杆 = 只有上面那根横杆（下沿 1.4，滑铲能过）；列车 = 整节车身。
 *
 * 列车是唯一的"可站立障碍物"，所以它不用 AABB，而用"楔形体"判定：
 *   列车在任意 z 处的顶面高度由 trainSurfaceTop() 给出（车顶平 + 两端斜 ramp）。
 *   - 脚底在顶面之上（含容差）→ 玩家站在/跳在它上面，不判碰撞；
 *   - 脚底明显低于顶面       → 玩家捅进了斜面体内部，按撞击处理。
 * 这样做的原因：AABB 的"车身上限 2.2 + 本帧扫掠区间"会在下坡的第一帧把玩家
 * 判成撞车（脚底刚降到 2.2 以下，但扫掠把车尾边缘又往 +Z 推了一帧的距离）。
 * 用几何顶面比较，任何帧率、任何速度下都不可能误判。
 */

import { trainSurfaceTop } from './surfaceSystem.js';
import { MAX_STEP_UP } from './constants.js';

// 滑铲时的碰撞高度：滑铲姿态下模型实际高度约 1.31，这里取 1.25 稍留余量
const SLIDE_COLLISION_HEIGHT = 1.25;

// 玩家脚底允许比列车顶面低多少仍算"站在上面"（坡道上坡度带来的毫厘误差）
const TRAIN_SURFACE_TOLERANCE = 0.12;


export function createCollisionSystem() {
  // 复用一个对象，避免每帧分配新内存
  const playerBox = {
    x: 0,
    halfWidth: 0,
    minY: 0,
    maxY: 0,
    halfDepth: 0,
  };

  /** 根据玩家当前位置与动作，刷新碰撞盒 */
  function updatePlayerBox(player, state) {
    const size = player.collision; // 独立的碰撞尺寸，与视觉模型无关

    playerBox.x = player.root.position.x; // 用实际 X，换道途中也能正确判定
    playerBox.halfWidth = size.width / 2;
    playerBox.halfDepth = size.depth / 2;

    // 脚底 = root 的 Y（地面时为 0，跳跃时是当前真实高度）
    const feetY = player.root.position.y;
    const height = state.action === 'sliding' ? SLIDE_COLLISION_HEIGHT : size.height;

    playerBox.minY = feetY;
    playerBox.maxY = feetY + height;
  }

  /**
   * 检测与所有障碍物的碰撞。
   * @returns {object|null} 命中的第一个障碍物，没有则返回 null
   */
  function check(player, state, obstacles) {
    // 测试用无敌模式：屏蔽一切碰撞伤害（唯一死亡入口就在本函数的返回值之后），
    // 让测试者能长距离跑动验证隧道/道具生成，而不会被障碍打断。
    // 放在最前面，连碰撞盒都不用算，零性能开销。
    if (state.godMode) return null;

    updatePlayerBox(player, state);
    const playerZ = player.root.position.z; // 玩家恒定在 z = 0

    for (const obstacle of obstacles) {
      const box = obstacle.collision;

      // 1. X 轴：车道方向。刚好贴边不算碰撞（留一点容错，手感更友好）
      const dx = Math.abs(obstacle.root.position.x - playerBox.x);
      if (dx >= box.halfWidth + playerBox.halfWidth) continue;

      // ---------- 列车：用"楔形体顶面"判定，而不是 AABB ----------
      if (obstacle.type === 'train') {
        // 坡道配置与高度场读取同一份实例数据，几何定义完全一致
        const top = trainSurfaceTop(
          playerZ - obstacle.z,
          obstacle.rampFront !== false,
          obstacle.rampRear !== false
        );
        if (top <= 0) continue; // 不在列车足迹内（或被关掉的坡道区域）
        // 顶面比脚底高出不到一个"可跨上的台阶" -> 直接踩上去，不判撞。
        // 这一条消掉了两类"看着没碰到却死了"：擦到坡道末端最低的那一截、
        // 以及从车顶边缘走出去时脚底刚沉下去一点点就被判成撞侧面。
        if (top - playerBox.minY <= MAX_STEP_UP) continue;
        // 脚底已经在该处顶面之上 -> 站在车顶/坡道上，或正从空中落到坡面
        if (playerBox.minY >= top - TRAIN_SURFACE_TOLERANCE) continue;
        // 脚底明显低于顶面 -> 撞在列车（车身或斜面）侧面
        return obstacle;
      }

      // 2. Y 轴：玩家碰撞盒区间 [minY, maxY] 与障碍物 [box.minY, box.maxY] 是否重叠
      //    贴着边不算碰撞
      if (playerBox.maxY <= box.minY || playerBox.minY >= box.maxY) continue;

      // 3. Z 轴：障碍物本帧从 prevZ 移动到 z，扫过的区间是
      //    [min(z,prevZ) - halfDepth, max(z,prevZ) + halfDepth]。
      //    用扫过的区间而不是单点，避免高速/低帧率时"一帧跨过障碍物"而漏判。
      const zPrev = obstacle.prevZ === undefined ? obstacle.z : obstacle.prevZ;
      const zMin = Math.min(obstacle.z, zPrev) - box.halfDepth;
      const zMax = Math.max(obstacle.z, zPrev) + box.halfDepth;
      if (zMin >= playerBox.halfDepth || zMax <= -playerBox.halfDepth) continue;

      return obstacle; // 三个轴都重叠 -> 命中
    }

    return null;
  }

  return {
    check,
    // 测试与调试用：查看当前碰撞盒数值
    getPlayerBox: () => ({ ...playerBox }),
  };
}
