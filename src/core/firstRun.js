/** 首访标记：是否已经看过新手引导（localStorage 不可用时按"已看过"处理，避免每次启动都强制引导） */
const KEY = 'subwayRunnerOnboarded';

export function hasSeenOnboarding() {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true;
  }
}

export function markOnboardingSeen() {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // 隐私模式/存储被禁用：忽略，最多下次再看一遍引导
  }
}
