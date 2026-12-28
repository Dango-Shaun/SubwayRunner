/**
 * 隧道可通过性分析器（Tunnel Passability Analyzer）
 * ============================================================================
 * 这是"隧道能不能过"的**唯一真相来源**。任何往隧道里放东西的地方（封路墙、
 * 火车、路障）都必须先经过它，测试也用它证明"任意里程截面至少一条可通过路径"。
 *
 * 设计前提（游戏设计师视角）：
 *   隧道的乐趣 = 通道被墙压缩后，玩家在窄道里连续做换道/跳跃/滑铲的微决策。
 *   所以"可通过"不等于"完全空"，而是"至少有一条车道，玩家用现有动作能过"：
 *     - 空车道              -> 直接跑过           [可通过]
 *     - 带前坡道的火车       -> 从坡道爬上车顶走过  [可通过]
 *     - 路障 barricade(0.65) -> 跳过               [可通过]
 *     - 横杆 barrier(1.4~1.6)-> 滑过               [可通过]
 *     - 封路墙 tunnelWall    -> 跳/滑/飞都翻不过    [阻断]
 *     - 无前坡道的火车正面    -> 地面正面撞上必死     [阻断]
 *
 *   注意"无前坡道的落点车"：它在 stagger 组合里是合法的，因为玩家是从入口车
 *   车顶跳过去的。它单独占的那条道对该 z 截面记为阻断，但整条隧道仍可通过 ——
 *   分析器按"截面"聚合，只要有任一车道可通过，这条截面就不是死路。
 *
 * 两个核心 API：
 *   - wouldKeepPassable(obstacles, candidates, ctx)  生成守卫：加候选后仍可通过？
 *   - analyzeTunnel(obstacles, ctx)                  全程扫描：返回最窄截面/瓶颈报告
 *
 * 所有函数都是纯逻辑：不依赖 THREE、不依赖场景，Node 仿真可直接 import 验证。
 */

import { LANE_COUNT, TRAIN } from './constants.js';

/** 障碍在给定 z 截面是否"阻断"该车道（玩家无法用任何动作通过） */
export function isBlocking(obstacle, z) {
  const { type } = obstacle;
  if (type === 'tunnelWall') return true; // 从地面砌到顶，无任何翻越手段
  if (type === 'train') {
    // 火车足迹 = 车身 + 可选坡道。坡道在车头（近端，z 更小，玩家先接触）。
    // rampFront=false => 近端是纯车身正面墙，从地面撞上去必死 => 该段阻断。
    // rampFront=true  => 玩家能踩坡道上车顶走过去 => 可通过（不算阻断）。
    const ext = trainFootprint(obstacle);
    if (z < ext.front || z > ext.rear) return false; // 不在这辆车的足迹里
    return obstacle.rampFront === false;
  }
  // 路障 / 横杆：可跳可滑，永远不构成阻断
  return false;
}

/** 火车的 z 足迹（车心前后各多远），与 obstacleManager.trainExtents 保持同一套定义 */
function trainFootprint(o) {
  const front = TRAIN.halfLength + (o.rampFront !== false ? TRAIN.rampLength : 0);
  const rear = TRAIN.halfLength + (o.rampRear !== false ? TRAIN.rampLength : 0);
  return { front: o.z - front, rear: o.z + rear };
}

/** 障碍在 z 截面的覆盖范围 [near, far]（世界 z，物体同速移动时相对不变） */
export function footprint(o) {
  if (o.type === 'train') return trainFootprint(o);
  const h = o.halfDepth ?? 0.2;
  return { front: o.z - h, rear: o.z + h };
}

/**
 * 某 z 截面：三条车道能否通过。
 * @returns {boolean[]} 长度 LANE_COUNT，true=该车道可通过
 */
export function lanePassabilityAt(obstacles, z) {
  const result = [];
  for (let lane = 0; lane < LANE_COUNT; lane++) {
    let passable = true;
    for (const o of obstacles) {
      if (o.laneIndex !== lane) continue;
      const fp = footprint(o);
      if (z < fp.front || z > fp.rear) continue;
      if (isBlocking(o, z)) { passable = false; break; }
    }
    result.push(passable);
  }
  return result;
}

// 生成器的 car.front/rear 是坡道开关，而 ranges.front/rear 是区间坐标。
export function canAddTrains(obstacles, cars) {
  return wouldKeepPassable(obstacles, cars.map(({ lane, z, front, rear }) => ({
    type: 'train', laneIndex: lane, z, rampFront: front, rampRear: rear,
  })));
}

// 阻断区间是闭区间。新增重叠的起点必然是某个障碍的前沿或检查范围左端。
function criticalPoints(obstacles, range) {
  const points = new Set([range.front, range.rear]);
  for (const o of obstacles) {
    const { front } = footprint(o);
    if (front > range.front && front < range.rear) points.add(front);
  }
  return points;
}

/**
 * 生成守卫：把 candidates 放进 obstacles 后，隧道是否仍可通过。
 *
 * 只需检查候选**新覆盖**的 z 截面 —— 其余截面在放入前已通过，且所有对象同速
 * 移动、相对位置恒定，放入前后那些截面的可达性不会改变。
 *
 * @param {Array} obstacles 当前场上障碍（每项含 type/laneIndex/z/rampFront/halfDepth）
 * @param {Array} candidates 待放入的候选（字段同上；火车额外带 rampFront/rampRear）
 * @returns {boolean} true=放进去也不会造成死路
 */
export function wouldKeepPassable(obstacles, candidates) {
  if (!candidates || candidates.length === 0) return true;
  const combined = obstacles.concat(candidates);

  for (const c of candidates) {
    for (const z of criticalPoints(combined, footprint(c))) {
      const lanes = lanePassabilityAt(combined, z);
      if (!lanes.some(Boolean)) return false; // 三条全阻断 => 死路
    }
  }
  return true;
}

/**
 * 全程扫描：给出隧道的可通过性报告（测试 / 调试 / HUD 诊断用）。
 *
 * @param {Array} obstacles 场上障碍
 * @param {{front:number, rear:number}} range 要扫描的 z 区间（世界坐标，front<rear）
 * @param {number} [step=0.5] 采样步长
 * @returns {{passable:boolean, samples:number, deadZ:number|null,
 *            minOpenLanes:number, narrowest:Array, contentCount:number}}
 *   deadZ          : 第一个死路截面的 z（无死路则 null）
 *   minOpenLanes   : 全程出现过的最少可通过车道数
 *   narrowest      : 达到 minOpenLanes 的样例截面（最多 8 个）
 *   contentCount   : 非墙障碍数量（衡量"隧道里有没有东西"）
 */
export function analyzeTunnel(obstacles, range, step = 0.5) {
  const span = range.rear - range.front;
  if (!Number.isFinite(span) || span < 0 || !Number.isFinite(step) || step <= 0 || span / step > 1e6) {
    throw new RangeError('隧道扫描需要有效范围、正步长，等距采样不能超过一百万步');
  }
  const points = criticalPoints(obstacles, range);
  for (let i = 1; i < span / step; i++) points.add(range.front + i * step);
  let deadZ = null;
  let minOpenLanes = LANE_COUNT;
  const narrowest = [];

  for (const z of [...points].sort((a, b) => a - b)) {
    const lanes = lanePassabilityAt(obstacles, z);
    const open = lanes.filter(Boolean).length;
    if (open < minOpenLanes) {
      minOpenLanes = open;
      narrowest.length = 0;
    }
    if (open === 0 && deadZ === null) deadZ = z;
    if (open === minOpenLanes && narrowest.length < 8) narrowest.push(+z.toFixed(1));
  }

  const contentCount = obstacles.filter((o) => o.type !== 'tunnelWall').length;
  return {
    passable: deadZ === null,
    deadZ,
    minOpenLanes,
    narrowest,
    contentCount,
    samples: points.size,
  };
}
