/**
 * 开始界面：标题 + 难度选择（选中态）+「开始跑」+ 规则/引导/音效入口。
 *
 * 点难度卡只切换选中高亮，必须按「开始跑」才真正开局 ——
 * 给第一次玩的玩家留出看说明的时间，也避免误触直接开跑。
 */
import { createOverlay } from './overlay.js';
import { difficultyCardsHTML } from './uiContent.js';
import { PORTRAITS } from './portraits.js';

export function createStartScreen(container) {
  const overlay = createOverlay({
    className: 'overlay--start',
    html: [
      '<div class="station-menu" data-scrollable>',
      '  <div class="station-menu__art" aria-hidden="true"></div>',
      '  <header class="station-menu__bar">',
      '    <span class="station-menu__mark"><i aria-hidden="true"></i>SUBWAY RUNNER</span>',
      '    <nav class="station-menu__tools" aria-label="游戏菜单">',
      '      <button type="button" data-action="help">玩法规则</button>',
      '      <button type="button" data-action="onboarding">新手引导</button>',
      '      <button type="button" data-action="mute" aria-pressed="false">音效 开</button>',
      '    </nav>',
      '  </header>',
      '  <div class="station-menu__main">',
      '    <div class="station-menu__console">',
      '      <h1>地铁<span>跑酷</span></h1>',
      '      <div class="station-menu__departure">',
      '        <h2 id="departure-mode">选择难度</h2>',
      `        <div class="departure-modes" role="radiogroup" aria-labelledby="departure-mode">${difficultyCardsHTML()}</div>`,
      '        <button type="button" class="start-btn station-primary" data-action="start">开始奔跑 <span aria-hidden="true">↗</span></button>',
      '      </div>',
      '    </div>',
      '    <button type="button" class="station-menu__character" data-action="skins">',
      '      <img alt="" draggable="false">',
      '      <span class="station-menu__character-label"><span><small>角色皮肤</small><b></b></span><i aria-hidden="true">↗</i></span>',
      '    </button>',
      '  </div>',
      '  <footer class="station-menu__controls">',
      '    <span><kbd>←</kbd><kbd>→</kbd> 换道</span><span><kbd>空格</kbd> 跳跃</span><span><kbd>↓</kbd> 滑铲</span>',
      '  </footer>',
      '</div>',
    ].join(''),
  });
  container.appendChild(overlay.root);

  const panel = overlay.root.querySelector('.station-menu');
  const cards = [...overlay.root.querySelectorAll('.difficulty-card')];
  const startButton = overlay.root.querySelector('[data-action="start"]');
  const muteButton = overlay.root.querySelector('[data-action="mute"]');
  const characterButton = overlay.root.querySelector('[data-action="skins"]');
  const bestFields = {
    normal: overlay.root.querySelector('[data-field="best-normal"]'),
    hell: overlay.root.querySelector('[data-field="best-hell"]'),
  };

  let selected = 'normal';

  function renderSelection() {
    for (const card of cards) {
      const active = card.dataset.mode === selected;
      card.classList.toggle('is-selected', active);
      card.setAttribute('aria-checked', String(active));
      card.tabIndex = active ? 0 : -1;
    }
  }

  for (const card of cards) {
    card.addEventListener('click', () => {
      selected = card.dataset.mode;
      renderSelection();
    });
  }
  renderSelection();

  panel.addEventListener('keydown', (event) => {
    if (event.code === 'Space' && event.target.matches('button')) event.stopPropagation();
    const current = cards.indexOf(event.target);
    if (current === -1 || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const direction = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1;
    const next = cards[(current + direction + cards.length) % cards.length];
    next.click();
    next.focus();
  });

  function onStart(handler) {
    startButton.addEventListener('click', () => handler(selected));
  }

  function onOpenHelp(handler) {
    overlay.root.querySelector('[data-action="help"]').addEventListener('click', handler);
  }

  function onOpenSkins(handler) {
    characterButton.addEventListener('click', handler);
  }

  function onOpenOnboarding(handler) {
    overlay.root.querySelector('[data-action="onboarding"]').addEventListener('click', handler);
  }

  function onToggleMute(handler) {
    muteButton.addEventListener('click', handler);
  }

  function setMuted(muted) {
    muteButton.textContent = muted ? '音效 关' : '音效 开';
    muteButton.setAttribute('aria-pressed', String(muted));
  }

  function setBest(mode, value) {
    if (bestFields[mode]) bestFields[mode].textContent = Number(value).toLocaleString('zh-CN');
  }

  return {
    root: overlay.root,
    panel,
    show: overlay.show,
    hide: overlay.hide,
    setBest,
    setCharacter(skin) {
      characterButton.querySelector('img').src = PORTRAITS[skin.id];
      characterButton.querySelector('b').textContent = skin.name;
    },
    getSelected: () => selected,
    setSelected: (mode) => {
      selected = mode;
      renderSelection();
    },
    onStart,
    onOpenHelp,
    onOpenSkins,
    onOpenOnboarding,
    onToggleMute,
    setMuted,
  };
}
