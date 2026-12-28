/**
 * 暂停面板：继续 / 玩法规则 / 重新开始 / 切换难度 + 音效开关。
 * 显示时世界完全冻结（由 main.js 的 paused 状态保证），这里只做界面。
 */
import { createOverlay } from './overlay.js';

export function createPauseOverlay(container) {
  const overlay = createOverlay({
    className: 'overlay--pause',
    html: [
      '<section class="pause__panel station-panel" role="dialog" aria-modal="true" aria-labelledby="pause-title">',
      '  <header class="station-panel__header">',
      '    <h2 class="pause__title" id="pause-title">已暂停</h2>',
      '    <span class="station-panel__mode" data-pause-mode></span>',
      '  </header>',
      '  <dl class="pause__readout">',
      '    <div><dt>本局距离</dt><dd><b data-pause-distance>0</b> <small>m</small></dd></div>',
      '    <div><dt>本局得分</dt><dd><b data-pause-score>0</b></dd></div>',
      '  </dl>',
      '  <div class="pause__actions">',
      '    <button type="button" class="btn station-primary" data-action="resume">继续奔跑 <span aria-hidden="true">↗</span></button>',
      '    <button type="button" class="btn" data-action="help">玩法规则</button>',
      '    <button type="button" class="btn" data-action="restart">重新开始</button>',
      '    <button type="button" class="btn btn--ghost" data-action="menu">切换难度</button>',
      '  </div>',
      '  <div class="pause__toggles">',
      '    <button type="button" class="pause__mute" data-action="mute">音效 开</button>',
      '    <button type="button" class="pause__mute pause__god" data-action="god">无敌模式（测试）关</button>',
      '  </div>',
      '  <p class="pause__hint">按 P / Esc 继续</p>',
      '</section>',
    ].join(''),
  });
  container.appendChild(overlay.root);

  const distanceField = overlay.root.querySelector('[data-pause-distance]');
  const scoreField = overlay.root.querySelector('[data-pause-score]');
  const modeField = overlay.root.querySelector('[data-pause-mode]');
  const muteButton = overlay.root.querySelector('[data-action="mute"]');
  const godButton = overlay.root.querySelector('[data-action="god"]');
  const resumeButton = overlay.root.querySelector('[data-action="resume"]');

  function bind(action, handler) {
    overlay.root.querySelector(`[data-action="${action}"]`).addEventListener('click', handler);
  }

  return {
    root: overlay.root,
    show() {
      overlay.show();
      resumeButton.focus({ preventScroll: true });
    },
    hide: overlay.hide,
    isOpen: overlay.isOpen,
    setStats: ({ distance, score, difficulty }) => {
      distanceField.textContent = distance.toLocaleString('zh-CN');
      scoreField.textContent = score.toLocaleString('zh-CN');
      modeField.textContent = difficulty;
    },
    onResume: (handler) => bind('resume', handler),
    onOpenHelp: (handler) => bind('help', handler),
    onRestart: (handler) => bind('restart', handler),
    onBackToMenu: (handler) => bind('menu', handler),
    onToggleMute: (handler) => bind('mute', handler),
    onToggleGod: (handler) => bind('god', handler),
    setMuted: (muted) => {
      muteButton.textContent = muted ? '音效 关' : '音效 开';
      muteButton.classList.toggle('is-muted', muted);
    },
    setGodMode: (enabled) => {
      godButton.textContent = enabled ? '无敌模式（测试）开' : '无敌模式（测试）关';
      godButton.classList.toggle('is-god-on', enabled);
    },
  };
}
