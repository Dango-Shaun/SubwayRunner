import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBestScore, saveBestScore, BEST_SCORE_KEY } from '../src/core/bestScore.js';
import { hasSeenOnboarding, markOnboardingSeen } from '../src/core/firstRun.js';
import { getDefaultSkinProgress, loadSkinProgress, recordRunDistance, selectSkin,
  getUnlockedSkins, SKIN_STORAGE_KEY } from '../src/core/skins.js';

// 每项测试使用进程内替身，不读取玩家实际保存的成绩。
function memory(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const store = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true,
    value: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  return store;
}

test('P01 新手标记与分难度最高分，兼容旧记录', t => {
  const store = memory(t);
  assert.equal(hasSeenOnboarding(), false);
  markOnboardingSeen();
  assert.ok(hasSeenOnboarding());
  store.set(BEST_SCORE_KEY, '57');
  assert.equal(loadBestScore(), 57);
  assert.equal(loadBestScore('hell'), 0);
  assert.ok(saveBestScore(120.9, 'hell'));
  assert.ok(saveBestScore(75));
  assert.equal(loadBestScore('hell'), 120);
  assert.equal(loadBestScore(), 75);
  assert.equal(saveBestScore(Infinity), false);
});

test('P02 角色累计、单局、地狱门槛与持久选择', t => {
  memory(t);
  const start = getDefaultSkinProgress();
  assert.equal(getUnlockedSkins(start).length, 2);
  assert.equal(selectSkin(start, 'oni').selectedSkinId, 'student');
  const a = recordRunDistance(start, 9999.9);
  assert.equal(a.unlockedSkins.length, 0);
  const b = recordRunDistance(a.progress, 1);
  assert.deepEqual(b.unlockedSkins.map(s => s.id), ['sakura']);
  const c = recordRunDistance(b.progress, 99999, 'hell');
  assert.deepEqual(c.unlockedSkins.map(s => s.id), ['explorer', 'traveler', 'shrine']);
  const d = recordRunDistance(c.progress, 1, 'hell');
  assert.deepEqual(d.unlockedSkins.map(s => s.id), ['oni']);
  selectSkin(d.progress, 'oni');
  assert.equal(loadSkinProgress().selectedSkinId, 'oni');
});

test('P03 异常存档与禁用存储时安全降级', t => {
  const store = memory(t);
  store.set(SKIN_STORAGE_KEY, '{');
  assert.deepEqual(loadSkinProgress(), getDefaultSkinProgress());
  store.set(SKIN_STORAGE_KEY, JSON.stringify({ totalDistance: -10, selectedSkinId: 'oni' }));
  assert.deepEqual(loadSkinProgress(), getDefaultSkinProgress());
  Object.defineProperty(globalThis, 'localStorage', { get() { throw Error('disabled'); } });
  assert.equal(saveBestScore(200), false);
  assert.equal(loadBestScore(), 0);
  assert.ok(hasSeenOnboarding());
  assert.deepEqual(loadSkinProgress(), getDefaultSkinProgress());
});
