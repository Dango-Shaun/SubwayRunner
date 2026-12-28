import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState, resetGameState } from '../src/core/gameState.js';
import { createPlayerControl } from '../src/core/playerControl.js';
import { createScoreSystem } from '../src/core/scoreSystem.js';
import { createPowerupSystem } from '../src/core/powerupSystem.js';
import { createCoinSystem } from '../src/core/coinSystem.js';
import { createCollisionSystem } from '../src/core/collisionSystem.js';
import { trainSurfaceTop } from '../src/core/surfaceSystem.js';
import { speedAt, surgeAt, pressureAt } from '../src/core/difficulty.js';
import { regionAtTime } from '../src/scene/environmentManager.js';

const runner = () => ({
  root: { position: { x: 0, y: 0, z: 0 } },
  collision: { width: 0.7, height: 1.8, depth: 0.6 },
});

test('G01 换道不越界，蓄力与跳滑衔接', () => {
  const s = createGameState(), c = createPlayerControl(s);
  assert.ok(c.moveLeft());
  assert.equal(c.moveLeft(), false);
  assert.equal(s.currentLaneIndex, 1);
  c.update(0.03, 3, true);
  assert.equal(s.currentLaneIndex, 0);
  assert.ok(c.requestJump());
  c.update(0.03, 3, true, true);
  assert.equal(c.requestJump(), false);
  c.update(0.1, 3, false);
  assert.ok(c.requestSlide());
  c.update(0.7, 3, true);
  assert.equal(s.action, 'running');
  assert.ok(c.requestSlide() && c.requestJump());
  s.jetpackTime = 2;
  assert.equal(c.requestSlide(), false);
  assert.equal(c.requestJump(), false);
});

test('G02 断连不扣旧分，里程结算有上限，重开回到零', () => {
  const s = createGameState(), score = createScoreSystem(s);
  for (let i = 0; i < 10; i++) score.onCoin();
  assert.equal(score.getScore(), 105);
  s.distance = 499;
  score.update(2.5);
  assert.equal(score.getScore(), 853);
  assert.equal(s.combo, 0);
  s.distance = 500;
  score.update(0.04);
  assert.equal(score.getScore(), 855);
  s.distance = 5000;
  score.update(0.04);
  assert.equal(score.getMultiplier(), 5);
  Object.assign(s, { difficulty: 'hell', bestScore: 512, shieldTime: 3 });
  resetGameState(s);
  score.reset();
  assert.deepEqual(s, { ...createGameState(), difficulty: 'hell', bestScore: 512 });
  s.distance = 2;
  score.update(0.1);
  assert.equal(score.getScore(), 2);
});

test('G03 高速扫过横杆、滑铲避障和车顶高度', () => {
  const p = runner(), c = createCollisionSystem(), s = createGameState();
  const bar = { type: 'barrier', root: { position: { x: 0 } }, z: -2, prevZ: 2,
    collision: { halfWidth: 1, halfDepth: 0.2, minY: 1.4, maxY: 1.6 } };
  assert.equal(c.check(p, s, [bar]), bar);
  s.action = 'sliding';
  assert.equal(c.check(p, s, [bar]), null);
  const train = { ...bar, type: 'train', z: 0 };
  assert.equal(c.check(p, s, [train]), train);
  p.root.position.y = trainSurfaceTop(0);
  assert.equal(c.check(p, s, [train]), null);
  assert.equal(trainSurfaceTop(-10.5), 1.1);
  assert.equal(trainSurfaceTop(-10.5, false), 0);
});

test('G04 五种道具刷新、消耗与到期', () => {
  const s = createGameState(), powers = createPowerupSystem(s);
  for (const [type, duration] of Object.entries({ magnet: 8, shield: 12, spring: 10, jetpack: 6, skate: 12 })) {
    powers.activate(type);
    powers.update(0.25);
    powers.activate(type);
    assert.equal(s[type + 'Time'], duration);
  }
  assert.equal(powers.getActive().length, 5);
  assert.ok(powers.consumeShield());
  assert.equal(s.invulnerableTime, 1.2);
  assert.equal(powers.consumeShield(), false);
  assert.ok(powers.consumeSkate());
  powers.update(20);
  assert.deepEqual(powers.getActive(), []);
  assert.equal(s.invulnerableTime, 0);
});

test('G05 磁铁跨道拾取，暂停与回收不重复计数', () => {
  const s = createGameState(), system = createCoinSystem(s);
  const coins = [{root: {position: {x: 3, y: 1, z: 1}}, y: 1, z: 1}];
  const manager = { getActive: () => coins, collect: () => !!coins.pop() };
  s.status = 'running';
  assert.equal(system.update(runner(), manager), 0);
  s.magnetTime = 1;
  s.status = 'paused';
  assert.equal(system.update(runner(), manager), 0);
  s.status = 'running';
  assert.equal(system.update(runner(), manager), 1);
  assert.equal(system.update(runner(), manager), 0);
  assert.equal(s.coins, 1);
});

test('G06 难度初速、波峰、压力和持续加速', () => {
  assert.equal(speedAt(0, 0, 'normal'), 14);
  assert.equal(speedAt(0, 0, 'hell'), 20);
  assert.equal(surgeAt(380, 'normal'), 0);
  assert.equal(surgeAt(380, 'hell'), 1);
  assert.equal(pressureAt(1200, 'hell'), 1);
  assert.ok(speedAt(10000, 0, 'normal') > 25);
});

test('G07 四区主场景在混合中点交接，245 秒循环', () => {
  assert.deepEqual([0, 50.49, 50.5, 115.5, 170.5, 240.5, 245].map(regionAtTime),
    ['campus', 'campus', 'forest', 'mountain', 'shrine', 'campus', 'campus']);
});
