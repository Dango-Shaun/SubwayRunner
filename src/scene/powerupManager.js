import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LANE_COUNT, POWERUP, POWERUP_STYLE, laneX } from '../core/constants.js';
import { spawnGapAt } from '../core/powerupSystem.js';

/**
 * 道具管理器：三种道具的 3D 造型、生成、移动、回收。
 *
 * 与金币模块完全对称：池化复用、与赛道同速沿 -Z 移动、生成时避开障碍。
 * 判定（拾取）由 main.js 调用 core 侧逻辑完成，本模块只提供 getActive/collect。
 */

const SPAWN_Z = 150;
const RECYCLE_Z = -25;
const SKY_TRAIL_LEAD = 10; // 天空金币串从喷气道具前方 10m 处开始铺
const POOL_PER_TYPE = 3; // 每种道具 3 个实例，同时在场最多 12 个，足够
const MAX_ACTIVE = 12;
const TYPES = ['magnet', 'shield', 'spring', 'jetpack', 'skate'];
const SEED = 246813579;
const FLOAT_AMPLITUDE = 0.18; // 上下浮动幅度
const SPIN_SPEED = 1.8; // 自转速度（弧度/秒）

/** U 形马蹄磁铁：两条竖腿 + 底梁，腿端是银色极头 */
function buildMagnet() {
  const main = [];
  const accent = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.BoxGeometry(0.16, 0.44, 0.2);
    leg.translate(side * 0.2, 0.06, 0);
    main.push(leg);
    const tip = new THREE.BoxGeometry(0.18, 0.1, 0.22);
    tip.translate(side * 0.2, 0.31, 0);
    accent.push(tip);
  }
  const base = new THREE.BoxGeometry(0.56, 0.16, 0.2);
  base.translate(0, -0.2, 0);
  main.push(base);
  return { main: mergeGeometries(main), accent: mergeGeometries(accent) };
}

/** 六边形盾牌：扁圆柱（6 边）面朝相机，内嵌一枚浅色小盾 */
function buildShield() {
  const outer = new THREE.CylinderGeometry(0.38, 0.38, 0.09, 6);
  outer.rotateX(Math.PI / 2);
  const inner = new THREE.CylinderGeometry(0.25, 0.25, 0.11, 6);
  inner.rotateX(Math.PI / 2);
  inner.translate(0, 0, 0.035);
  return { main: outer, accent: inner };
}

/** 弹簧鞋：三圈弹簧 + 上下两块踏板 */
function buildSpring() {
  const main = [];
  const accent = [];
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.TorusGeometry(0.2, 0.055, 6, 14);
    ring.translate(0, (i - 1) * 0.14, 0);
    main.push(ring);
  }
  const top = new THREE.BoxGeometry(0.5, 0.08, 0.32);
  top.translate(0, 0.27, 0);
  const bottom = new THREE.BoxGeometry(0.5, 0.08, 0.32);
  bottom.translate(0, -0.27, 0);
  accent.push(top, bottom);
  return { main: mergeGeometries(main), accent: mergeGeometries(accent) };
}

/** 喷气背包：圆罐背包 + 顶部喷口 + 两侧背带 */
export function buildJetpack() {
  const tank = new THREE.CapsuleGeometry(0.22, 0.36, 4, 10);
  const nozzle = new THREE.CylinderGeometry(0.14, 0.19, 0.14, 10);
  nozzle.translate(0, -0.36, 0);
  const main = mergeGeometries([tank, nozzle]);
  // 银色喷口圈 + 两侧背带横杆
  const rim = new THREE.TorusGeometry(0.17, 0.045, 6, 12);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, -0.42, 0);
  const straps = [];
  for (const side of [-1, 1]) {
    const bar = new THREE.BoxGeometry(0.08, 0.5, 0.1);
    bar.translate(side * 0.26, 0.05, 0);
    straps.push(bar);
  }
  return { main, accent: mergeGeometries([rim, ...straps]) };
}

/** 滑板：带翘头的板面 + 前后两对轮子 */
export function buildSkate() {
  const deck = new THREE.BoxGeometry(0.36, 0.06, 0.85);
  const nose = new THREE.CylinderGeometry(0.18, 0.18, 0.06, 12, 1, false, 0, Math.PI);
  nose.rotateX(Math.PI / 2);
  nose.rotateZ(Math.PI / 2);
  nose.translate(0, 0, 0.42);
  const main = mergeGeometries([deck, nose]);
  const wheels = [];
  for (const dz of [-0.28, 0.28]) {
    for (const dx of [-0.13, 0.13]) {
      const wheel = new THREE.CylinderGeometry(0.07, 0.07, 0.06, 10);
      wheel.rotateZ(Math.PI / 2);
      wheel.translate(dx, -0.08, dz);
      wheels.push(wheel);
    }
  }
  return { main, accent: mergeGeometries(wheels) };
}

function createRandom(seed) {
  let value = seed;
  return function next() {
    value = (value * 1103513645 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

/**
 * @param {THREE.Scene} scene
 * @param {{speed:number, distance:number}} state
 * @param {() => Array} getObstacles 返回场上障碍物，用于避开被占住的车道
 * @param {{onJetpackSpawned?: (laneIndex:number, z:number) => void}} [hooks]
 *        喷气背包道具生成时的回调：main.js 在这里让金币管理器
 *        在道具前方的飞行高度摆一串天空金币
 */
export function createPowerupManager(scene, state, getObstacles, hooks = {}) {
  const group = new THREE.Group();
  group.name = 'powerups';
  scene.add(group);

  let random = createRandom(SEED);

  // 每种道具共用一套几何与材质，池内实例只换位置与朝向
  const geometry = {
    magnet: buildMagnet(),
    shield: buildShield(),
    spring: buildSpring(),
    jetpack: buildJetpack(),
    skate: buildSkate(),
  };
  const material = {};
  for (const type of TYPES) {
    material[type] = {
      main: new THREE.MeshLambertMaterial({
        color: POWERUP_STYLE[type].main,
        emissive: POWERUP_STYLE[type].main,
        emissiveIntensity: 0.3, // 自发光让道具在远处也能一眼认出
      }),
      accent: new THREE.MeshLambertMaterial({
        color: POWERUP_STYLE[type].accent,
        emissive: POWERUP_STYLE[type].accent,
        emissiveIntensity: 0.2,
      }),
    };
  }

  const pools = {};
  const active = [];
  for (const type of TYPES) {
    pools[type] = [];
    for (let i = 0; i < POOL_PER_TYPE; i++) {
      const root = new THREE.Group();
      root.add(new THREE.Mesh(geometry[type].main, material[type].main));
      root.add(new THREE.Mesh(geometry[type].accent, material[type].accent));
      root.visible = false;
      group.add(root);
      pools[type].push(root);
    }
  }

  // 初始只走一半间隔：开局约 75m 就能见到第一个道具
  let distanceSinceSpawn = spawnGapAt(0) * 0.5;
  let elapsed = 0;

  // 生成记录（最近 60 条）：排查"某类道具是不是太少"用，不影响游戏逻辑
  const spawnLog = [];

  // 类型洗牌袋：袋空了就把 6 种全部装回并洗匀再抽。
  // 保证任意连续 6 次生成恰好各出现一次——新道具不会因为纯随机的手气连续缺席。
  let bag = [];
  function nextType() {
    if (bag.length === 0) {
      bag = [...TYPES];
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
    }
    return bag.pop();
  }

  /** 该车道在生成位置附近是否有障碍物（道具不能被埋进车身） */
  function isLaneSafe(laneIndex, z) {
    if (!getObstacles) return true;
    for (const obstacle of getObstacles()) {
      if (obstacle.laneIndex !== laneIndex) continue;
      if (Math.abs(obstacle.z - z) < obstacle.halfDepth + 4) return false;
    }
    return true;
  }

  function spawn(type, laneIndex, z) {
    if (active.length >= MAX_ACTIVE || pools[type].length === 0) return null;
    const root = pools[type].pop();
    root.visible = true;
    root.position.set(laneX(laneIndex), POWERUP.pickupY, z);
    root.rotation.set(0, 0, 0);

    const item = {
      type,
      root,
      laneIndex,
      z,
      prevZ: z,
      y: POWERUP.pickupY,
      halfDepth: 0.35,
      phase: random() * Math.PI * 2, // 每枚道具浮动相位不同，避免整排同频起伏
      elapsed: 0,
    };
    active.push(item);
    return item;
  }

  /** 生成一个道具：类型走洗牌袋，车道从安全的里面随机挑 */
  function spawnOne() {
    const type = nextType();
    const start = Math.floor(random() * LANE_COUNT);
    for (let i = 0; i < LANE_COUNT; i++) {
      const lane = (start + i) % LANE_COUNT;
      if (isLaneSafe(lane, SPAWN_Z)) {
        spawn(type, lane, SPAWN_Z);
        spawnLog.push({ d: Math.round(state.distance), type, spawned: true });
        // 喷气背包生成 = 同时在它前方的天空摆一串金币（飞行高度），玩家起飞就能吃到
        if (type === 'jetpack' && hooks.onJetpackSpawned) {
          hooks.onJetpackSpawned(lane, SPAWN_Z + SKY_TRAIL_LEAD);
        }
        return;
      }
    }
    // 三条道都被占：本次放弃，下一轮再试（不硬塞进障碍里）
    spawnLog.push({ d: Math.round(state.distance), type, spawned: false });
  }

  /** 拾取：回收到对应类型的池 */
  function collect(item) {
    const index = active.indexOf(item);
    if (index === -1) return false;
    item.root.visible = false;
    pools[item.type].push(item.root);
    active.splice(index, 1);
    return true;
  }

  /** 未拾取就离开视野：同样回收 */
  function recycle(item) {
    item.root.visible = false;
    pools[item.type].push(item.root);
    active.splice(active.indexOf(item), 1);
  }

  /** 每帧更新：移动 + 旋转浮动 + 按距离生成 */
  function update(deltaTime) {
    const moveDistance = state.speed * deltaTime;
    elapsed += deltaTime;

    for (let i = active.length - 1; i >= 0; i--) {
      const item = active[i];
      item.prevZ = item.z;
      item.z -= moveDistance;
      item.elapsed += deltaTime;

      item.root.position.z = item.z;
      item.root.position.y = POWERUP.pickupY + Math.sin(item.elapsed * 3 + item.phase) * FLOAT_AMPLITUDE;
      item.y = item.root.position.y;
      item.root.rotation.y += SPIN_SPEED * deltaTime;

      // 后生成的障碍物可能压到已存在的道具，直接回收，避免拿到"埋在车里"的道具
      if (!isLaneSafe(item.laneIndex, item.z)) {
        recycle(item);
        continue;
      }
      if (item.z + item.halfDepth < RECYCLE_Z) recycle(item);
    }

    distanceSinceSpawn += moveDistance;
    const gap = spawnGapAt(state.distance);
    while (distanceSinceSpawn >= gap) {
      distanceSinceSpawn -= gap;
      spawnOne();
    }
  }

  /** 重开：清空场上道具，随机序列换新种子（每局道具分布不同，不会每局都见到同一种） */
  function clear() {
    for (let i = active.length - 1; i >= 0; i--) recycle(active[i]);
    active.length = 0;
    distanceSinceSpawn = spawnGapAt(0) * 0.5;
    elapsed = 0;
    bag.length = 0;
    random = createRandom(Math.floor(Math.random() * 2147483647) || 1);
    spawnLog.length = 0;
  }

  /** 护盾破碎时的场景刷新：清空场上道具，保留随机序列 */
  function refresh() {
    for (let i = active.length - 1; i >= 0; i--) recycle(active[i]);
    active.length = 0;
    distanceSinceSpawn = spawnGapAt(state.distance) * 0.5;
  }

  return {
    update,
    clear,
    refresh,
    collect,
    getActive: () => active,
    spawnLog: () => spawnLog.slice(-60),
    stats: () => ({
      active: active.length,
      pooled: TYPES.reduce((sum, type) => sum + pools[type].length, 0),
      total: group.children.length,
    }),
  };
}
