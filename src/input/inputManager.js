/**
 * 输入层：只负责把键盘/触摸事件翻译成"意图"，不关心玩家怎么动。
 *
 * 键盘：
 *   A / ←  向左换道        D / →  向右换道
 *   Space / W / ↑  跳跃    S / ↓  滑铲
 *   P / Esc  暂停 / 继续
 *
 * 触屏（手机适配）：
 *   向左/右滑  换道        向上滑 / 轻点  跳跃        向下滑  滑铲
 *
 * 说明：
 * - 按住不放时浏览器会以一定频率重复触发 keydown，这里用 e.repeat 过滤，
 *   保证"按一次 = 一次意图"。
 * - 滑动判定在 touchend 时做：位移超过阈值才算手势，位移小且时间短算轻点（= 跳跃）。
 * - 只有"游戏进行中"才接管手势与键盘；落在按钮/规则页滚动区上的触摸直接放行，
 *   否则规则页划不动，点暂停按钮还会顺带触发跳跃。
 */

const SWIPE_MIN_DISTANCE = 28; // 滑动判定的最小位移（CSS 像素）
const TAP_MAX_DURATION = 250; // 轻点的最长按压时间（毫秒）

export function createInputManager({
  onLeft,
  onRight,
  onJump,
  onSlide,
  onPause,
  isGameplayActive = () => true,
}) {
  const active = () => isGameplayActive();

  /** 按钮、浮层、可滚动区域：触摸交给浏览器/界面自己处理 */
  function isUiTarget(target) {
    return Boolean(
      target &&
      typeof target.closest === 'function' &&
      target.closest('button, [data-scrollable], .overlay, .hud__tools')
    );
  }

  function handleKeyDown(event) {
    if (event.repeat) return; // 忽略长按产生的自动重复事件
    if (event.code === 'Space' && !active() && event.target?.closest?.('button')) return;

    switch (event.code) {
      case 'KeyP':
      case 'Escape':
        if (onPause) onPause();
        return; // 不 preventDefault：避免影响浏览器全屏退出
      case 'KeyA':
      case 'ArrowLeft':
        if (active()) onLeft();
        break;
      case 'KeyD':
      case 'ArrowRight':
        if (active()) onRight();
        break;
      case 'Space':
      case 'KeyW':
      case 'ArrowUp':
        if (active()) onJump();
        break;
      case 'KeyS':
      case 'ArrowDown':
        if (active()) onSlide();
        break;
      default:
        return; // 其他按键不处理
    }

    event.preventDefault(); // 阻止方向键/空格滚动页面
  }

  // ---------- 触屏手势 ----------
  let touch = null; // { x, y, time, id }

  function handleTouchStart(event) {
    // 只跟踪第一根手指：多指同时按会把位移算乱
    if (touch) return;
    const t = event.changedTouches[0];
    if (!active() || isUiTarget(event.target)) return; // UI 上的触摸不参与手势
    touch = { x: t.clientX, y: t.clientY, time: performance.now(), id: t.identifier };
  }

  function handleTouchMove(event) {
    // 非游戏状态 / 规则页滚动区：不拦默认行为，让浏览器正常滚动
    if (!active() || isUiTarget(event.target)) return;
    // 游戏画面不需要滚动/缩放，全程拦掉（下拉刷新、边缘滑动）
    event.preventDefault();
  }

  function handleTouchEnd(event) {
    if (!touch) return;
    const t = Array.from(event.changedTouches).find((c) => c.identifier === touch.id);
    if (!t) {
      touch = null;
      return;
    }

    const dx = t.clientX - touch.x;
    const dy = t.clientY - touch.y;
    const duration = performance.now() - touch.time;
    touch = null;

    if (!active()) return;

    const distance = Math.hypot(dx, dy);
    if (distance < SWIPE_MIN_DISTANCE) {
      // 位移太小：判定为轻点，轻点 = 跳跃（正版也是这个手感）
      if (duration < TAP_MAX_DURATION) onJump();
      return;
    }

    // 按位移主轴判定方向
    if (Math.abs(dx) > Math.abs(dy)) {
      if (dx > 0) onRight();
      else onLeft();
    } else {
      if (dy < 0) onJump();
      else onSlide();
    }
  }

  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('touchstart', handleTouchStart, { passive: true });
  window.addEventListener('touchmove', handleTouchMove, { passive: false });
  window.addEventListener('touchend', handleTouchEnd);
  window.addEventListener('touchcancel', () => (touch = null));

  return {
    dispose() {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
    },
  };
}
