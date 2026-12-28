import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { createGameState } from '../src/core/gameState.js';
import { createObstacleManager } from '../src/scene/obstacleManager.js';
import { canAddTrains, wouldKeepPassable, lanePassabilityAt, analyzeTunnel } from '../src/core/passability.js';

const walls = [0, 1].map(laneIndex => ({ type: 'tunnelWall', laneIndex, z: 40, halfDepth: 20 }));

test('T01 双封道仅允许有上车坡道的列车', () => {
  const train = { type: 'train', laneIndex: 2, z: 40, rampRear: true };
  assert.equal(wouldKeepPassable(walls, [{ ...train, rampFront: false }]), false);
  assert.equal(wouldKeepPassable(walls, [{ ...train, rampFront: true }]), true);
  assert.deepEqual(lanePassabilityAt(walls, 61), [true, true, true]);
  assert.equal(canAddTrains(walls, [{lane: 2, z: 40, front: false, rear: true}]), false);
  assert.equal(canAddTrains(walls, [{lane: 2, z: 40, front: true, rear: false}]), true);
});

test('T04 扫描不越过右端点，无效步长被拒绝', () => {
  const blocked = [...walls, {...walls[0], laneIndex: 2}];
  assert.equal(analyzeTunnel(blocked, { front: 19, rear: 19.5 }).passable, true);
  assert.equal(analyzeTunnel(blocked, { front: 20, rear: 20 }).samples, 1);
  assert.throws(() => analyzeTunnel([], { front: 0, rear: 1 }, 0), RangeError);
});

test('T02 跨度不足半米的重叠也会封死通道', () => {
  const candidate = { type: 'train', z: 26.2, laneIndex: 2, rampFront: false, rampRear: false };
  const shortWalls = walls.map(o => ({...o, z: 20.14, halfDepth: 0.04}));
  assert.equal(wouldKeepPassable(shortWalls, [candidate]), false);
  assert.equal(analyzeTunnel([...shortWalls, candidate], { front: 18, rear: 21 }).passable, false);
});

test('T03 在连续双封道压力场景中检查真实生成器与对象池', () => {
  // 只替代贴图绘制，布局、池化、几何构造与运行时共用。
  const ctx = new Proxy({}, { get: () => () => ctx });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  const state = Object.assign(createGameState(), { status: 'running', speed: 25 });
  const plan = { type: 'tunnel', id: 1, start: 0, length: 5000, blockedLanes: [0, 1], styleIndex: 0 };
  const manager = createObstacleManager(new Scene(), state, () => plan, null, () => [plan]);
  const size = manager.stats().total;
  let sawTrain = false;
  for (let step = 0; step < 3800; step++) {
    state.distance += 1;
    manager.update(0.04);
    const active = manager.getActive();
    assert.equal(active.filter(o => o.type === 'tunnelWall').length, 2);
    for (const car of active.filter(o => o.type === 'train')) {
      sawTrain = true;
      assert.ok(lanePassabilityAt(active, car.z).some(Boolean), '三道同时阻断，生成时里程 ' + state.distance);
    }
  }
  assert.ok(sawTrain);
  manager.clear();
  assert.equal(manager.getActiveCount(), 0);
  assert.equal(manager.stats().pooled, size);
});
