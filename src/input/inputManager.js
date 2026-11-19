/**
 * 输入层：只负责把键盘/触摸事件翻译成"意图"，不关心玩家怎么动。
 *
 * 键盘：
 *   A / ←  向左换道
 *   D / →  向右换道
 *   Space / W / ↑  跳跃
 *   S / ↓  滑铲
 *
 * 触屏（手机适配）：
 *   向左/右滑  换道
 *   向上滑 / 轻点  跳跃
 *   向下滑  滑铲
 *
 * 说明：
 * - 按住不放时浏览器会以一定频率重复触发 keydown，
 *   这里通过 e.repeat 过滤掉重复事件，保证"按一次 = 一次意图"。
 * - 滑动判定在 touchend 时做：位移超过阈值才算一次手势，
 *   位移小且时间短的算"轻点"（= 跳跃），操作门槛和正版一致。
 * - touchmove 必须以 passive:false 注册才能 preventDefault，
 *   否则浏览器会把滑动当成页面滚动/下拉刷新。
 */

const SWIPE_MIN_DISTANCE = 28; // 滑动判定的最小位移（CSS 像素）
const TAP_MAX_DURATION = 250; // 轻点的最长按压时间（毫秒）

export function createInputManager({ onLeft, onRight, onJump, onSlide }) {
  function handleKeyDown(event) {
    if (event.repeat) return; // 忽略长按产生的自动重复事件

    switch (event.code) {
      case 'KeyA':
      case 'ArrowLeft':
        onLeft();
        break;
      case 'KeyD':
      case 'ArrowRight':
        onRight();
        break;
      case 'Space':
      case 'KeyW':
      case 'ArrowUp':
        onJump();
        break;
      case 'KeyS':
      case 'ArrowDown':
        onSlide();
        break;
      default:
        return; // 其他按键不处理
    }

    event.preventDefault(); // 阻止方向键/空格滚动页面
  }

  // ---------- 触屏手势 ----------
  let touch = null; // { startX, startY, startTime, id }

  function handleTouchStart(event) {
    // 只跟踪第一根手指：多指同时按会把位移算乱
    if (touch) return;
    const t = event.changedTouches[0];
    touch = { x: t.clientX, y: t.clientY, time: performance.now(), id: t.identifier };
  }

  function handleTouchMove(event) {
    // 游戏页面不需要滚动/缩放，全程拦掉浏览器的默认手势（下拉刷新、边缘滑动）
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
