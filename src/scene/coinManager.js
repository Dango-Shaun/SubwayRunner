import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { laneX, LANE_COUNT, TRAIN, POWERUP } from '../core/constants.js';
import { trainSurfaceTop } from '../core/surfaceSystem.js';

/**
 * 金币管理：生成（单枚 / 同车道连续 / 车道间切换）、移动、旋转、回收。
 *
 * 与赛道、障碍物使用同一速度源 state.speed * deltaTime，沿 -Z 移动。
 * 对象池固定大小，运行中只复用不新建。
 *
 * 注意：本模块只负责金币的"存在与移动"，收集判定在 core/coinSystem.js，
 * 收集后的实际移除走本模块的 collect()。
 */

// ---------- 参数 ----------
const SPAWN_Z = 150; // 与障碍物同一个生成距离，不会在出生点附近出现
const RECYCLE_Z = -25; // 越过这个 Z 回收
const COIN_GAP = 52; // 两组金币之间的距离间隔
const COIN_SPACING = 3; // 同一组内相邻金币的间距
const COIN_Y = 1.05; // 金币中心高度（站立和跳跃的中途都能收到）
const COIN_ROOF_OFFSET = 0.85; // 贴到车顶时，金币中心比车顶高多少（正好在玩家胸口）
const COIN_RADIUS = 0.28; // 金币半径
const COIN_THICKNESS = 0.09; // 金币厚度
const COIN_SPIN = 3.2; // 自转速度（弧度/秒）
const POOL_SIZE = 48; // 池大小：列车变密后同时在场金币增多（部分会贴到车顶）
const MAX_ACTIVE = 40;
const SEED = 987654321; // 固定随机种子，保证序列可复现

// 天空金币串（喷气背包专用）
const SKY_TRAIL_SPACING = 4; // 串内相邻金币间距（m）
const SKY_TRAIL_COUNT = 12; // 一串 12 枚 ≈ 44m，恰好覆盖喷气背包的 6s 飞行全程

// 金黄色：与橙色路障(0xff8a3d)、红色横杆(0xe63946)、蓝色列车(0x3b5bdb)区分开
const COIN_COLOR = 0xffd24a;

/**
 * 精细金币几何：把多层次的浮雕合并成单个几何体，顶点色承载明暗分层。
 *
 * 设计目标：卡通低模风格下的"精致感" —— 靠层次与轮廓，不靠面数堆砌。
 * 构成（金币圆面朝 ±Y，createCoin 里旋转 90° 朝摄像机）：
 *   - 主体圆盘 + 外缘亮环（主体金的明暗两档）
 *   - 内凹圆盘（暗一档）营造"铸造"的层次
 *   - 双面五角星浮雕（正面朝玩家，背面在翻转时也能看到）
 *   - 圆周滚花 24 道（侧面细齿，转动时有金属反光感）
 *
 * 性能：所有部件 mergeGeometries 成一个 geometry + 一种 vertexColors 材质，
 * 金币仍是 1 个 Mesh / 1 draw call，只是三角形数从 32 增到约 720（池化 48 个，一次性建好）。
 * 碰撞半径 COIN_RADIUS 与厚度 COIN_THICKNESS 完全不变 —— 收集判定不受影响。
 */
function buildCoinGeometry() {
  const parts = [];
  // 顶点色工具：给一个几何体的所有顶点刷同一颜色。
  // 注意统一转非 indexed —— ExtrudeGeometry(五角星) 是非索引的，其余是索引的，
  // mergeGeometries 要求全部一致，否则静默返回 null。
  const tinted = (geometry, hex) => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const color = new THREE.Color(hex);
    const count = flat.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return flat;
  };

  // 1. 主体圆盘：金币的"底"，亮金
  const body = new THREE.CylinderGeometry(COIN_RADIUS, COIN_RADIUS, COIN_THICKNESS, 24);
  parts.push(tinted(body, 0xffd24a));

  // 2. 外缘亮环：贴着正反两面各一圈，制造"边缘倒角"的明暗
  for (const sign of [1, -1]) {
    const rim = new THREE.TorusGeometry(COIN_RADIUS * 0.9, 0.018, 4, 24);
    rim.rotateX(Math.PI / 2);
    rim.translate(0, sign * (COIN_THICKNESS / 2 + 0.004), 0);
    parts.push(tinted(rim, 0xffe585));
  }

  // 3. 内凹圆盘：比主体略低一档的暖金，形成"铸造内圈"
  for (const sign of [1, -1]) {
    const inner = new THREE.CylinderGeometry(COIN_RADIUS * 0.7, COIN_RADIUS * 0.7, 0.012, 24);
    inner.translate(0, sign * (COIN_THICKNESS / 2 + 0.002), 0);
    parts.push(tinted(inner, 0xefae1f));
  }

  // 4. 五角星浮雕：正面一枚（玩家主要看到它），背面一枚（翻转时出现）
  const starPoints = 5;
  const starOuter = COIN_RADIUS * 0.5;
  const starInner = COIN_RADIUS * 0.22;
  for (const sign of [1, -1]) {
    const shape = new THREE.Shape();
    for (let i = 0; i < starPoints * 2; i++) {
      const r = i % 2 === 0 ? starOuter : starInner;
      const angle = (i / (starPoints * 2)) * Math.PI * 2 - Math.PI / 2;
      const x = Math.cos(angle) * r;
      const y = Math.sin(angle) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    const star = new THREE.ExtrudeGeometry(shape, {
      depth: 0.016, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 1,
    });
    // ExtrudeGeometry 在 XY 平面挤出；转成金币的 XZ 圆面（法线沿 Y）
    star.rotateX(-Math.PI / 2);
    star.translate(0, sign * (COIN_THICKNESS / 2 + 0.012), 0);
    parts.push(tinted(star, 0xfff3b0)); // 星标最亮，远处也能认出"这是钱"
  }

  // 5. 圆周滚花：24 道细齿沿侧面排布，转动时产生细碎的金属反光
  const ridgeGeometry = new THREE.BoxGeometry(0.012, COIN_THICKNESS * 0.92, 0.02);
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2;
    const ridge = ridgeGeometry.clone();
    ridge.rotateY(-angle);
    ridge.translate(
      Math.cos(angle) * COIN_RADIUS,
      0,
      Math.sin(angle) * COIN_RADIUS
    );
    parts.push(tinted(ridge, 0xe8a91c));
  }

  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  ridgeGeometry.dispose();
  return merged;
}

/** 线性同余随机（与障碍物相同的做法，序列可复现） */
function createRandom(seed) {
  let value = seed;
  return function next() {
    value = (value * 1103513645 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

/**
 * @param {THREE.Scene} scene
 * @param {{speed:number}} state
 * @param {() => Array} getObstacles 可选：返回场上障碍物，用于避开被占住的位置
 */
export function createCoinManager(scene, state, getObstacles) {
  const group = new THREE.Group();
  group.name = 'coins';
  scene.add(group);

  let random = createRandom(SEED);

  // ---------- 共用几何体与材质 ----------
  // 精细浮雕几何 + 顶点色：仍是单个 Mesh / draw call，碰撞半径与厚度不变。
  const geometry = buildCoinGeometry();
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });

  function createCoin() {
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(geometry, material);
    // 圆柱默认沿 Y 轴，转成沿 Z 轴，让圆形面朝向摄像机
    mesh.rotation.x = Math.PI / 2;
    root.add(mesh);
    root.visible = false;
    group.add(root);
    return root;
  }

  // ---------- 对象池：一次性建好，之后只复用 ----------
  const pool = [];
  for (let i = 0; i < POOL_SIZE; i++) pool.push(createCoin());

  const active = [];
  let distanceSinceSpawn = COIN_GAP; // 初始化为满值，让第一组尽快出现

  /** 该位置是否被障碍物占住（避免金币直接嵌在列车/路障里面） */
  function isBlocked(laneIndex, z) {
    if (!getObstacles) return false;
    for (const obstacle of getObstacles()) {
      if (obstacle.laneIndex !== laneIndex) continue;
      // 列车不挡金币：金币会贴到车顶上（见 update 里的贴顶逻辑），
      // 正好把玩家往车顶路线上引。只有路障/横杆需要避开。
      if (obstacle.type === 'train') continue;
      if (Math.abs(obstacle.z - z) < obstacle.halfDepth + 1.5) return true;
    }
    return false;
  }

  /**
   * 计算金币在当前车道上的"应处高度"。
   *
   * 列车密度提高后，金币经常"正好落在列车里"。以前的做法是直接回收，
   * 结果是玩家眼看着前方一排金币凭空消失。现在改成：被列车覆盖的金币贴到车顶，
   * 坡道段高度连续变化，看起来就像金币顺着坡道滑上去 —— 顺便把玩家往车顶路线上引。
   *
   * @returns {{y:number, blocked:boolean}} y = 金币中心高度；blocked = 被普通障碍压住
   */
  function resolveHeight(laneIndex, z) {
    let y = COIN_Y;
    if (!getObstacles) return { y, blocked: false };

    for (const obstacle of getObstacles()) {
      if (obstacle.laneIndex !== laneIndex) continue;
      if (obstacle.type === 'train') {
        const top = trainSurfaceTop(
          z - obstacle.z,
          obstacle.rampFront !== false,
          obstacle.rampRear !== false
        );
        // 只贴明显高于地面的部分（坡道中后段 + 车顶）；坡道最前端 0.6 以下仍然算地面金币
        if (top > 0.6 && top + COIN_ROOF_OFFSET > y) y = top + COIN_ROOF_OFFSET;
      } else if (Math.abs(obstacle.z - z) < obstacle.halfDepth + 0.15) {
        return { y, blocked: true };
      }
    }
    return { y, blocked: false };
  }

  /** 放出一枚金币 */
  function spawnCoin(laneIndex, z) {
    if (active.length >= MAX_ACTIVE || pool.length === 0) return null;
    if (isBlocked(laneIndex, z)) return null; // 不与障碍物挤在一起

    const root = pool.pop();
    const height = resolveHeight(laneIndex, z);
    if (height.blocked) {
      pool.push(root); // 被路障/横杆压住，这枚不生成
      return null;
    }
    root.position.set(laneX(laneIndex), height.y, z);
    root.rotation.y = 0;
    root.visible = true;

    const coin = {
      root,
      laneIndex,
      z,
      prevZ: z, // 上一帧位置，收集判定用它做 Z 轴扫掠，避免低帧率漏收
      y: height.y,
      radius: COIN_RADIUS,
      halfDepth: COIN_THICKNESS / 2,
      sky: false, // 天空金币见 spawnSkyTrail
    };
    active.push(coin);
    return coin;
  }

  /**
   * 天空金币串：配合喷气背包，在道具生成点前方的飞行高度摆一串金币，
   * 让玩家飞起来后有事可做、有分可拿。
   * 与地面金币的区别：sky=true 后每帧跳过贴地高度求解（resolveHeight），
   * 否则会被拽回 COIN_Y 的地面高度，变成一串悬空断线的"幽灵金币"。
   * @param {number} laneIndex 车道
   * @param {number} startZ 串头 Z（越正越靠远处生成点）
   * @param {number} [count] 金币数量
   */
  function spawnSkyTrail(laneIndex, startZ, count = SKY_TRAIL_COUNT) {
    for (let i = 0; i < count; i++) {
      if (active.length >= MAX_ACTIVE || pool.length === 0) break;
      const z = startZ + i * SKY_TRAIL_SPACING;
      const root = pool.pop();
      root.position.set(laneX(laneIndex), POWERUP.jetpackAltitude, z);
      root.rotation.y = 0;
      root.visible = true;
      active.push({
        root,
        laneIndex,
        z,
        prevZ: z,
        y: POWERUP.jetpackAltitude,
        radius: COIN_RADIUS,
        halfDepth: COIN_THICKNESS / 2,
        sky: true,
      });
    }
  }

  /** 生成一组金币：单枚 / 同车道连续 / 车道间切换 */
  function spawnPattern() {
    const pattern = Math.floor(random() * 3);
    const laneIndex = Math.floor(random() * LANE_COUNT);

    if (pattern === 0) {
      spawnCoin(laneIndex, SPAWN_Z); // 1. 单枚
    } else if (pattern === 1) {
      for (let i = 0; i < 6; i++) spawnCoin(laneIndex, SPAWN_Z + i * COIN_SPACING); // 2. 同车道连续
    } else {
      // 3. 两条车道之间切换排列
      const otherLane = (laneIndex + 1) % LANE_COUNT;
      for (let i = 0; i < 8; i++) {
        spawnCoin(i % 2 === 0 ? laneIndex : otherLane, SPAWN_Z + i * COIN_SPACING);
      }
    }
  }

  /**
   * 收集一枚金币：隐藏并回收到对象池。
   * 由 coinSystem 在判定命中时调用，每枚金币只会被调用一次（之后不再在 active 中）。
   */
  function collect(coin) {
    const index = active.indexOf(coin);
    if (index === -1) return false; // 已被收集
    coin.root.visible = false;
    coin.root.position.set(0, COIN_Y, 0);
    pool.push(coin.root);
    active.splice(index, 1);
    return true;
  }

  /** 回收一枚未收集就离开视野的金币 */
  function recycle(coin) {
    coin.root.visible = false;
    coin.root.position.set(0, COIN_Y, 0);
    pool.push(coin.root);
    active.splice(active.indexOf(coin), 1);
  }

  /**
   * 每帧更新：移动、自转、回收、按距离间隔生成新的一组。
   * @param {number} deltaTime 帧间隔（秒）
   * @param {{x:number,y:number,z:number}|null} magnetTarget 磁铁开启时玩家的位置，金币会朝它飞拢
   */
  function update(deltaTime, magnetTarget = null) {
    const moveDistance = state.speed * deltaTime;
    const attractRate = Math.min(1, 9 * deltaTime); // 指数逼近，帧率无关

    for (let i = active.length - 1; i >= 0; i--) {
      const coin = active[i];
      coin.prevZ = coin.z;
      coin.z -= moveDistance;
      coin.root.position.z = coin.z;
      coin.root.rotation.y += COIN_SPIN * deltaTime; // 绕竖直轴自转，正反面交替

      // ---------- 磁铁：范围内的金币朝玩家飞拢 ----------
      if (magnetTarget && Math.abs(coin.z) <= POWERUP.magnetRadius) {
        const targetY = magnetTarget.y + 0.9; // 略微高过玩家脚底，像被吸到胸口
        coin.root.position.x += (magnetTarget.x - coin.root.position.x) * attractRate;
        coin.root.position.y += (targetY - coin.root.position.y) * attractRate;
        coin.y = coin.root.position.y; // 同步逻辑高度，收集判定才能跟上
        // 被吸住的金币不再跟随坡道高度场，否则会被拽回地面
        if (coin.z + coin.halfDepth < RECYCLE_Z) recycle(coin);
        continue;
      }

      // 高度每帧重新求解：列车坡道扫过来时金币顺着斜面"滑"到车顶，不会突然跳变。
      // 天空金币固定在飞行高度，不参与贴地求解（会被拽回地面）。
      if (!coin.sky) {
        const height = resolveHeight(coin.laneIndex, coin.z);
        if (height.blocked) {
          recycle(coin); // 被后生成的路障/横杆压住，收不到，回收
          continue;
        }
        if (Math.abs(height.y - coin.y) > 1e-4) {
          coin.y = height.y;
          coin.root.position.y = height.y;
        }
      }

      if (coin.z + coin.halfDepth < RECYCLE_Z) recycle(coin);
    }

    distanceSinceSpawn += moveDistance;
    while (distanceSinceSpawn >= COIN_GAP) {
      distanceSinceSpawn -= COIN_GAP;
      spawnPattern();
    }
  }

  /** 清空并重置生成状态（重开时调用） */
  function clear() {
    for (let i = active.length - 1; i >= 0; i--) recycle(active[i]);
    active.length = 0;
    distanceSinceSpawn = COIN_GAP;
    random = createRandom(SEED); // 重置随机序列
  }

  /** 护盾破碎时的场景刷新：清空场上金币，但保留随机序列，避免重复同一批金币布局 */
  function refresh() {
    for (let i = active.length - 1; i >= 0; i--) recycle(active[i]);
    active.length = 0;
    distanceSinceSpawn = COIN_GAP;
  }

  return {
    update,
    clear,
    refresh,
    collect,
    spawnSkyTrail,
    getActive: () => active,
    getActiveCount: () => active.length,
    stats: () => ({ active: active.length, pooled: pool.length, total: group.children.length }),
  };
}
