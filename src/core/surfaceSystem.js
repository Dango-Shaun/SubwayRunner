import { TRAIN } from './constants.js';

/**
 * 可站立表面系统（高度场）。
 *
 * 核心思想：玩家的"地面高度"不是一个开关或计时器，而是对当前真实存在的
 * 几何面向下"射击"得到的最高点。因此：
 *   - 坡道上是连续变化的斜高，不是分段跳变；
 *   - 列车被回收后，它自然不在 provider 的列表里，表面也就随之消失（不会留下幽灵地形）；
 *   - 30/60/144 FPS 只是采样点不同，高度函数本身与帧率无关。
 *
 * 表面定义（列车沿 -Z 移动，玩家固定在 z = 0）：
 *   玩家先遇到的是列车的 -Z 端（前端），所以"上坡道"挂在这一端，从车头向 -Z 延伸；
 *   车尾（+Z 端）挂"下坡道"，同样向 +Z 延伸。
 *
 *       z_t-8-L      z_t-8            z_t+8      z_t+8+L
 *   0 ────╱──────────┤  车顶 2.345  ├──────────╲──── 0
 *        上行坡道               车顶          下行坡道
 *
 * 这里刻意不做"本帧扫过区间取最大"：那会让玩家在坡道真正到达之前就提前升高。
 * 每帧只采样玩家当前 z 处的高度，坡道扫过玩家时高度自然连续爬升。
 */

/**
 * 列车在局部 z 偏移处"顶面"的高度（同样的公式也供碰撞系统使用）。
 *
 * 列车被当成一个"楔形体"：车顶一段是平的，两端各有一段连续的斜面。
 * 高度场和碰撞判定共用这一个函数，两条路径不可能出现口径不一致。
 *
 * @param {number} dz 相对列车中心的 z 偏移（玩家 z 减列车 z）
 * @param {boolean} [rampFront=true] 车头（-Z 端）是否有上坡道
 * @param {boolean} [rampRear=true] 车尾（+Z 端）是否有下坡道
 * @returns {number} 该处的顶面高度；完全不在列车足迹内时为 0
 */
export function trainSurfaceTop(dz, rampFront = true, rampRear = true) {
  const { halfLength, rampLength, roofY } = TRAIN;

  // 车顶
  if (dz >= -halfLength && dz <= halfLength) return roofY;

  // 前端上行坡道：车头向 -Z 延伸，越靠近车头越高
  if (rampFront && dz < -halfLength && dz >= -halfLength - rampLength) {
    return roofY * ((dz + halfLength + rampLength) / rampLength); // 0 -> 1
  }

  // 尾端下行坡道：车尾向 +Z 延伸，越远离车尾越低
  if (rampRear && dz > halfLength && dz <= halfLength + rampLength) {
    return roofY * ((halfLength + rampLength - dz) / rampLength); // 1 -> 0
  }

  return 0;
}

export function createSurfaceSystem({ laneX, getObstacles }) {
  /**
   * 计算某条列车在给定局部 z 处的高度。
   * @param {number} dz 相对列车中心的 z 偏移
   */
  function trainHeightAt(dz, rampFront = true, rampRear = true) {
    return trainSurfaceTop(dz, rampFront, rampRear);
  }

  /**
   * 查询 (x, z) 处可站立的高度。
   * 多个表面重叠时取最高者（站在高处优先，避免车顶玩家被地面"吸下去"）。
   *
   * @param {number} x 玩家世界 X
   * @param {number} z 玩家世界 Z（固定 0）
   * @returns {number} 高度，没有表面时为 0（地面）
   */
  function heightAt(x, z) {
    let best = 0;

    for (const obstacle of getObstacles()) {
      if (obstacle.type !== 'train') continue;
      // 横向支撑范围比车身半宽多留 0.25（玩家半个身宽 0.35）：
      // 玩家中心只要还压在车顶边缘上就还有支撑，不会"半个身子在车里却突然掉下去"。
      // 这段余量仍小于碰撞半宽（1.25 + 0.35 = 1.6），所以不会出现"站在车外空气上"。
      if (Math.abs(x - laneX(obstacle.laneIndex)) > TRAIN.halfWidth + 0.25) continue;

      // 坡道配置按实例读取：中间车没有坡道，就不能在那里给出支撑
      const height = trainHeightAt(
        z - obstacle.z,
        obstacle.rampFront !== false,
        obstacle.rampRear !== false
      );
      if (height > best) best = height;
    }

    return best;
  }

  /**
   * 调试/测试用：返回当前所有列车表面的描述（不做分配优化，只在测试里调用）。
   */
  function describe() {
    return getObstacles()
      .filter((o) => o.type === 'train')
      .map((o) => {
        const front = o.rampFront !== false;
        const rear = o.rampRear !== false;
        return {
          laneIndex: o.laneIndex,
          z: o.z,
          roof: TRAIN.roofY,
          rampFront: front,
          rampRear: rear,
          // 足迹范围按实际坡道配置收缩：关掉的坡道不再算进可站立区域
          from: o.z - TRAIN.halfLength - (front ? TRAIN.rampLength : 0),
          to: o.z + TRAIN.halfLength + (rear ? TRAIN.rampLength : 0),
        };
      });
  }

  return { heightAt, describe, trainHeightAt };
}
