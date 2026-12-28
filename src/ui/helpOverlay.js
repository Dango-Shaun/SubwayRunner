/**
 * 玩法规则页：操作 / 障碍 / 道具 / 计分 / 难度，五个分区。
 * 内容全部来自 uiContent（数值插值常量），这里只负责组装与显隐。
 */
import { createOverlay, bindClose } from './overlay.js';
import {
  controlsHTML,
  obstaclesHTML,
  OBSTACLE_NOTES,
  powerupCardsHTML,
  scoringRows,
  difficultyRows,
} from './uiContent.js';

export function createHelpOverlay(container) {
  const difficulties = difficultyRows().map((row) => [
    '<article class="help-difficulty">',
    `  <p class="help-difficulty__name">${row.name}<span class="help-difficulty__speed">速度 ${row.speed}</span></p>`,
    `  <p class="help-difficulty__desc">${row.desc}</p>`,
    `  <p class="help-difficulty__extra">${row.extra}</p>`,
    '</article>',
  ].join('')).join('');

  const overlay = createOverlay({
    className: 'overlay--help',
    html: [
      '<div class="overlay__panel overlay__panel--wide">',
      '  <header class="overlay__head">',
      '    <div>',
      '      <h2 class="overlay__title">玩法规则</h2>',
      '      <p class="overlay__subtitle">一分钟看完，第一次玩也能马上上手</p>',
      '    </div>',
      '    <button type="button" class="overlay__close" data-action="close" aria-label="关闭">×</button>',
      '  </header>',
      '  <div class="overlay__body" data-scrollable>',
      '    <section class="help__section">',
      '      <h3 class="help__heading">怎么操作</h3>',
      `      ${controlsHTML()}`,
      '    </section>',
      '    <section class="help__section">',
      '      <h3 class="help__heading">障碍怎么过</h3>',
      `      ${obstaclesHTML()}`,
      `      <ul class="help-tips">${OBSTACLE_NOTES.map((note) => `<li>${note}</li>`).join('')}</ul>`,
      '    </section>',
      '    <section class="help__section">',
      '      <h3 class="help__heading">五种道具</h3>',
      '      <p class="help__note">同类道具重复拾取只刷新时长，不叠加。</p>',
      `      <div class="help-powerups">${powerupCardsHTML()}</div>`,
      '    </section>',
      '    <section class="help__section">',
      '      <h3 class="help__heading">怎么算分</h3>',
      `      <ul class="help-list">${scoringRows().map((row) => `<li>${row}</li>`).join('')}</ul>`,
      '    </section>',
      '    <section class="help__section">',
      '      <h3 class="help__heading">两种难度</h3>',
      `      <div class="help-difficulties">${difficulties}</div>`,
      '    </section>',
      '  </div>',
      '  <div class="overlay__foot">',
      '    <button type="button" class="btn btn--primary" data-action="close">知道了</button>',
      '  </div>',
      '</div>',
    ].join(''),
  });
  container.appendChild(overlay.root);
  bindClose(overlay.root, () => overlay.hide());

  return {
    root: overlay.root,
    show: overlay.show,
    hide: overlay.hide,
    isOpen: overlay.isOpen,
    onClose: (handler) => {
      for (const button of overlay.root.querySelectorAll('[data-action="close"]')) {
        button.addEventListener('click', handler);
      }
    },
  };
}
