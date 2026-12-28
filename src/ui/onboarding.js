/**
 * 首次进入的新手引导：三步图卡（操作 → 障碍 → 道具）。
 * 只负责步骤切换与回调，是否显示由 main.js 决定（firstRun 判断首访）。
 */
import { createOverlay } from './overlay.js';
import {
  ONBOARDING_STEPS,
  obstaclesHTML,
  powerupCardsHTML,
} from './uiContent.js';

const STEP_TIPS = {
  controls: [
    '滑铲到一半想出坑？直接按跳跃就能打断。',
    '空中按下滑铲会立刻俯冲落地。',
  ],
  obstacles: [
    '每一行最多占两条车道，永远留一条通路。',
  ],
  powerups: [
    '喷气背包前方天上会铺一串金币，记得吃。',
  ],
};

export function createOnboarding(container) {
  const sections = ONBOARDING_STEPS.map((step, index) => [
    `<section class="onboarding__step" data-step="${index + 1}">`,
    `  <h2 class="onboarding__title">${step.title}</h2>`,
    `  <p class="onboarding__lead">${step.lead}</p>`,
    index === 0 ? [
      '  <div class="onboarding__art onboarding__art--controls">',
      '    <div class="onb-lanes" aria-hidden="true"><i></i><i></i><i></i></div>',
      '    <div class="onb-keys" aria-hidden="true">',
      '      <span class="onb-key">←</span><span class="onb-key">→</span>',
      '      <span class="onb-key onb-key--wide">空格</span>',
      '      <span class="onb-key">↓</span>',
      '    </div>',
      '    <p class="onb-caption">换道 · 跳跃 · 滑铲，手机用滑动手势</p>',
      '  </div>',
    ].join('') : '',
    index === 1 ? [
      '  <div class="onboarding__art onboarding__art--obstacles">',
      `    ${obstaclesHTML()}`,
      '  </div>',
    ].join('') : '',
    index === 2 ? [
      '  <div class="onboarding__art onboarding__art--powerups">',
      `    ${powerupCardsHTML({ compact: true })}`,
      '  </div>',
    ].join('') : '',
    `  <ul class="onboarding__tips">${STEP_TIPS[step.key].map((tip) => `<li>${tip}</li>`).join('')}</ul>`,
    '</section>',
  ].join('')).join('');

  const dots = ONBOARDING_STEPS.map((_, index) =>
    `<span class="onboarding__dot" data-dot="${index + 1}"></span>`).join('');

  const overlay = createOverlay({
    className: 'overlay--onboarding',
    html: [
      '<div class="onboarding__panel">',
      '  <div class="onboarding__head">',
      '    <span class="onboarding__count" data-count>1 / 3</span>',
      '    <button type="button" class="onboarding__skip" data-action="skip">跳过引导</button>',
      '  </div>',
      `  <div class="onboarding__body" data-scrollable>${sections}</div>`,
      '  <div class="onboarding__foot">',
      `    <div class="onboarding__dots" aria-hidden="true">${dots}</div>`,
      '    <button type="button" class="btn btn--primary onboarding__next" data-action="next">下一步</button>',
      '  </div>',
      '</div>',
    ].join(''),
  });
  container.appendChild(overlay.root);

  const countLabel = overlay.root.querySelector('[data-count]');
  const nextButton = overlay.root.querySelector('[data-action="next"]');
  const skipButton = overlay.root.querySelector('[data-action="skip"]');
  const stepNodes = [...overlay.root.querySelectorAll('.onboarding__step')];
  const dotNodes = [...overlay.root.querySelectorAll('.onboarding__dot')];

  let step = 0;
  let onFinishHandler = () => {};

  function render() {
    overlay.root.dataset.step = String(step + 1);
    countLabel.textContent = `${step + 1} / ${stepNodes.length}`;
    nextButton.textContent = step === stepNodes.length - 1 ? '开始吧' : '下一步';
    skipButton.hidden = step === stepNodes.length - 1;
    stepNodes.forEach((node, index) => node.classList.toggle('is-active', index === step));
    dotNodes.forEach((node, index) => node.classList.toggle('is-done', index <= step));
    overlay.root.querySelector('.onboarding__body').scrollTop = 0;
  }

  function finish() {
    overlay.hide();
    onFinishHandler();
  }

  nextButton.addEventListener('click', () => {
    if (step < stepNodes.length - 1) {
      step += 1;
      render();
    } else {
      finish();
    }
  });
  skipButton.addEventListener('click', finish);

  return {
    root: overlay.root,
    show: () => {
      step = 0;
      render();
      overlay.show();
    },
    hide: overlay.hide,
    isOpen: overlay.isOpen,
    onFinish: (handler) => {
      onFinishHandler = handler;
    },
  };
}
