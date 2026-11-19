/**
 * 最高纪录的持久化（localStorage）。
 *
 * 两个难度分开存：地狱难度跑得更快、得分天然更高，如果共用一条纪录，
 * 普通模式的最高分会被永久淹没，面板上的「历史最高」也就失去意义。
 *
 * 只做两件事：读、写。所有异常都吞掉并降级为 0，
 * 因为最高纪录坏掉也不应该影响游戏本身能玩。
 */

// 独立前缀，避免和同域名下其他项目的 key 冲突
export const BEST_SCORE_KEY = 'subwayRunnerBestScore';

function keyFor(mode) {
  return `${BEST_SCORE_KEY}_${mode || 'normal'}`;
}

/** 拿到可用的 localStorage；隐私模式/Node 环境下返回 null */
function getStorage() {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null; // 某些浏览器在禁用存储时，访问 localStorage 本身就会抛错
  }
}

/**
 * 读取最高分。
 * 兼容：key 不存在、值不是数字、值为负数、值为 Infinity/NaN、存储不可用。
 * 普通模式额外兼容改造前的旧 key，老玩家的纪录不会丢。
 * @param {string} [mode] 难度 id
 * @returns {number} 非负整数，异常时为 0
 */
export function loadBestScore(mode = 'normal') {
  const storage = getStorage();
  if (!storage) return 0;

  let raw;
  try {
    raw = storage.getItem(keyFor(mode));
    if (raw === null && mode === 'normal') raw = storage.getItem(BEST_SCORE_KEY);
  } catch {
    return 0;
  }
  if (raw === null || raw === '') return 0;

  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return 0;

  return Math.floor(value);
}

/**
 * 写入最高分。
 * @param {number} score
 * @param {string} [mode] 难度 id
 * @returns {boolean} 是否写入成功（存储不可用时返回 false，调用方无需处理）
 */
export function saveBestScore(score, mode = 'normal') {
  const storage = getStorage();
  if (!storage) return false;
  if (!Number.isFinite(score) || score < 0) return false;

  try {
    storage.setItem(keyFor(mode), String(Math.floor(score)));
    return true;
  } catch {
    return false; // 存储配额满或被禁用
  }
}
