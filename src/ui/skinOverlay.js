import { createOverlay } from './overlay.js';
import {
  DEFAULT_SKIN_ID,
  PLAYER_SKINS,
  getSkinById,
  getSkinUnlockProgress,
  isSkinUnlocked,
} from '../core/skins.js';
import { PORTRAITS } from './portraits.js';
import './skinGallery.css';

const UNLOCK_LABELS = {
  total: '累计里程',
  hellTotal: '地狱累计',
  best: '最佳单局',
};

const MARKS = {
  check: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m4 10 4 4 8-8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  lock: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="5" y="9" width="10" height="8" rx="2" stroke="currentColor" stroke-width="1.5"/><path d="M7 9V7a3 3 0 0 1 6 0v2m-3 3v2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  arrow: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4 10h11m-4-4 4 4-4 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

function formatNumber(value) {
  return Math.floor(value).toLocaleString('zh-CN');
}

function skinCardHTML(skin, progress, selectedSkinId) {
  const unlocked = isSkinUnlocked(skin, progress);
  const selected = skin.id === selectedSkinId;
  const state = selected ? MARKS.check : unlocked ? MARKS.arrow : MARKS.lock;
  const unlock = getSkinUnlockProgress(skin, progress);
  const status = unlocked
    ? '<span class="skin-card__status">' + (selected ? '当前使用' : '可使用') + '</span>'
    : '<span class="skin-card__progress"><span>' + UNLOCK_LABELS[skin.unlock.type] + '</span>' +
      '<span>' + formatNumber(unlock.current) + ' / ' + formatNumber(unlock.target) + ' m</span></span>' +
      '<span class="skin-card__track"><i style="width:' + Math.round(unlock.ratio * 100) + '%"></i></span>';

  return [
    '<button type="button" class="skin-card" data-skin="' + skin.id + '" aria-pressed="' + selected + '"',
    ' aria-disabled="' + !unlocked + '">',
    '  <span class="skin-card__portrait" aria-hidden="true">',
    '    <img src="' + PORTRAITS[skin.id] + '" alt="" draggable="false">',
    '    <span class="skin-card__mark">' + state + '</span>',
    '  </span>',
    '  <span class="skin-card__content">',
    '    <strong class="skin-card__name">' + skin.name + '</strong>',
    '    <span class="skin-card__role">' + skin.role + '</span>',
    '    ' + status,
    '  </span>',
    '</button>',
  ].join('');
}

export function createSkinOverlay(container) {
  const overlay = createOverlay({
    className: 'overlay--skin',
    html: [
      '<section class="skin-panel" role="dialog" aria-modal="true" aria-labelledby="skin-title">',
      '  <header class="skin-header">',
      '    <h2 id="skin-title">角色皮肤</h2>',
      '    <dl class="skin-summary">',
      '      <div><dt>累计里程</dt><dd data-field="total-distance"></dd></div>',
      '      <div><dt>最佳单局</dt><dd data-field="best-distance"></dd></div>',
      '      <div><dt>地狱累计</dt><dd data-field="hell-distance"></dd></div>',
      '    </dl>',
      '    <button type="button" class="skin-close" data-action="close" aria-label="返回主菜单">×</button>',
      '  </header>',
      '  <div class="skin-layout" data-scrollable>',
      '    <div class="skin-feature" data-skin-tone="student">',
      '      <div class="skin-feature__stage">',
      '        <img class="skin-feature__portrait" alt="" draggable="false">',
      '      </div>',
      '      <div class="skin-feature__info" aria-live="polite">',
      '        <span class="skin-feature__status">' + MARKS.check + '当前使用</span>',
      '        <h3 data-field="active-name"></h3>',
      '        <p data-field="active-description"></p>',
      '      </div>',
      '    </div>',
      '    <div class="skin-collection">',
      '      <div class="skin-collection__heading"><h3>全部角色</h3><span data-field="skin-count"></span></div>',
      '      <div class="skin-list"></div>',
      '    </div>',
      '  </div>',
      '</section>',
    ].join(''),
  });
  container.appendChild(overlay.root);

  const field = (name) => overlay.root.querySelector('[data-field="' + name + '"]');
  const totalField = field('total-distance');
  const bestField = field('best-distance');
  const hellField = field('hell-distance');
  const countField = field('skin-count');
  const nameField = field('active-name');
  const descriptionField = field('active-description');
  const body = overlay.root.querySelector('.skin-list');
  const feature = overlay.root.querySelector('.skin-feature');
  const portrait = feature.querySelector('img');
  const closeButton = overlay.root.querySelector('[data-action="close"]');
  const closeHandlers = new Set();
  let selectHandler = () => {};
  let currentProgress;
  let currentSkinId = DEFAULT_SKIN_ID;
  let opener;

  function render() {
    const activeSkin = getSkinById(currentSkinId);
    const unlocked = PLAYER_SKINS.filter((skin) => isSkinUnlocked(skin, currentProgress));
    totalField.textContent = formatNumber(currentProgress.totalDistance) + ' m';
    bestField.textContent = formatNumber(currentProgress.bestDistance) + ' m';
    hellField.textContent = formatNumber(currentProgress.hellDistance ?? 0) + ' m';
    countField.textContent = '已解锁 ' + unlocked.length + ' / ' + PLAYER_SKINS.length;
    feature.dataset.skinTone = activeSkin.id;
    portrait.src = PORTRAITS[activeSkin.id];
    portrait.alt = activeSkin.name + '的全身造型';
    nameField.textContent = activeSkin.name;
    descriptionField.textContent = activeSkin.description;
    body.innerHTML = PLAYER_SKINS.map((skin) => skinCardHTML(skin, currentProgress, currentSkinId)).join('');
  }

  function close() {
    overlay.hide();
    opener?.focus({ preventScroll: true });
    for (const handler of closeHandlers) handler();
  }

  body.addEventListener('click', (event) => {
    const card = event.target.closest('[data-skin]');
    if (!card || card.getAttribute('aria-disabled') === 'true') return;
    const skin = getSkinById(card.dataset.skin);
    if (skin.id === currentSkinId) return;
    const restoreFocus = document.activeElement === card;
    currentSkinId = skin.id;
    render();
    if (restoreFocus) body.querySelector('[data-skin="' + skin.id + '"]').focus({ preventScroll: true });
    selectHandler(skin.id);
  });

  closeButton.addEventListener('click', close);
  overlay.root.addEventListener('keydown', (event) => {
    if (event.code === 'Space') event.stopPropagation();
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
    if (event.key === 'Tab') {
      const buttons = overlay.root.querySelectorAll('button');
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  return {
    root: overlay.root,
    hide: overlay.hide,
    isOpen: overlay.isOpen,
    show: (progress, selectedSkinId) => {
      opener = document.activeElement;
      currentProgress = progress;
      currentSkinId = getSkinById(selectedSkinId).id;
      render();
      overlay.body.scrollTop = 0;
      overlay.show();
      closeButton.focus({ preventScroll: true });
    },
    refresh: render,
    onSelect: (handler) => { selectHandler = handler; },
    onClose: (handler) => { closeHandlers.add(handler); },
  };
}
