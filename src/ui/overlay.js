/**
 * 通用浮层骨架：统一"遮罩 + 面板 + 显隐 + 无障碍标记"。
 *
 * 只用 opacity/visibility 做过渡（不用 display），关闭后仍可播放淡出；
 * 每个浮层自己的 z-index 由 className 在 CSS 里指定（见 style.css 顶部 token）。
 */
export function createOverlay({ className, html }) {
  const root = document.createElement('div');
  root.className = `overlay ${className}`;
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = html;

  function show() {
    root.classList.add('is-visible');
    root.setAttribute('aria-hidden', 'false');
  }

  function hide() {
    root.classList.remove('is-visible');
    root.setAttribute('aria-hidden', 'true');
  }

  return {
    root,
    show,
    hide,
    isOpen: () => root.classList.contains('is-visible'),
    body: root.querySelector('[data-scrollable]'),
  };
}

/** 绑定面板里的关闭按钮（右上角 ×） */
export function bindClose(root, handler) {
  for (const button of root.querySelectorAll('[data-action="close"]')) {
    button.addEventListener('click', handler);
  }
}
