/**
 * 界面层：运行中的 HUD 与游戏结束面板。
 *
 * 只负责 DOM 操作，不读也不写游戏状态——数值全部由 main.js 传入，
 * 这样界面改动不会牵连游戏逻辑。
 */

/** 创建 HUD 与结束面板，并把它们挂到传入的容器上 */
export function createHud(container) {
  // ---------- 运行中的 HUD ----------
  const root = document.createElement('div');
  root.className = 'hud';
  root.innerHTML = [
    '<div class="hud__item">',
    '  <span class="hud__label">距离</span>',
    '  <span class="hud__value" data-field="distance">0</span>',
    '  <span class="hud__unit">m</span>',
    '</div>',
    '<div class="hud__item hud__item--coins">',
    '  <span class="hud__coin-dot" aria-hidden="true"></span>',
    '  <span class="hud__label">金币</span>',
    '  <span class="hud__value" data-field="coins">0</span>',
    '</div>',
    '<div class="hud__item">',
    '  <span class="hud__label">得分</span>',
    '  <span class="hud__value" data-field="score">0</span>',
    '</div>',
    '<div class="hud__item">',
    '  <span class="hud__label">最高</span>',
    '  <span class="hud__value" data-field="best">0</span>',
    '</div>',
    '<button type="button" class="hud__mute" aria-label="切换音效">音效 开</button>',
    '<div class="powerups" data-powerups></div>',
    '<div class="score-multiplier" data-multiplier>',
    '  <span class="score-multiplier__value">×1.0</span>',
    '  <span class="score-multiplier__combo" data-combo></span>',
    '  <span class="score-multiplier__bar"><i data-combo-fill></i></span>',
    '</div>',
    '<div class="hud__difficulty" data-difficulty>普通</div>',
    '<div class="intensity" data-intensity>',
    '  <span class="intensity__label">强度</span>',
    '  <span class="intensity__bar"><i data-intensity-fill></i></span>',
    '  <span class="intensity__surge">压力波!</span>',
    '</div>',
    '<div class="screen-flash" data-flash aria-hidden="true"></div>',
  ].join('');
  container.appendChild(root);
  root.classList.add('is-hidden'); // 开局先显示难度选择面板，HUD 暂时不出现
  const flashLayer = root.querySelector('[data-flash]');

  // 危险暗角：独立于 .hud，choices 面板和 GameOver 时也不该残留
  const vignette = document.createElement('div');
  vignette.className = 'vignette';
  container.appendChild(vignette);
  const difficultyBadge = root.querySelector('[data-difficulty]');
  const multiplierBox = root.querySelector('[data-multiplier]');
  const multiplierValue = root.querySelector('.score-multiplier__value');
  const comboLabel = root.querySelector('[data-combo]');
  const comboFill = root.querySelector('[data-combo-fill]');
  const intensityBox = root.querySelector('[data-intensity]');
  const intensityFill = root.querySelector('[data-intensity-fill]');

  // 六种道具各一个状态条，初始隐藏；每帧只改文本与进度条，不重建 DOM
  const powerupBar = root.querySelector('[data-powerups]');
  const powerupNodes = {};
  for (const type of ['magnet', 'shield', 'spring', 'jetpack', 'skate']) {
    const chip = document.createElement('div');
    chip.className = `powerup powerup--${type}`;
    chip.innerHTML = [
      `<span class="powerup__icon">${{ magnet: '磁', shield: '盾', spring: '弹', jetpack: '喷', skate: '板' }[type]}</span>`,
      '<span class="powerup__info">',
      '  <span class="powerup__name"></span>',
      '  <span class="powerup__time"></span>',
      '</span>',
      '<span class="powerup__bar"><i></i></span>',
    ].join('');
    powerupBar.appendChild(chip);
    powerupNodes[type] = {
      chip,
      name: chip.querySelector('.powerup__name'),
      time: chip.querySelector('.powerup__time'),
      fill: chip.querySelector('.powerup__bar i'),
    };
  }

  const hudFields = {
    distance: root.querySelector('[data-field="distance"]'),
    coins: root.querySelector('[data-field="coins"]'),
    score: root.querySelector('[data-field="score"]'),
    best: root.querySelector('[data-field="best"]'),
  };

  // ---------- 开局难度选择面板 ----------
  const startScreen = document.createElement('div');
  startScreen.className = 'start-screen is-visible';
  startScreen.innerHTML = [
    '<div class="start-screen__panel">',
    '  <h1 class="start-screen__title">地铁跑酷</h1>',
    '  <p class="start-screen__subtitle">选择难度</p>',
    '  <div class="difficulty-cards">',
    '    <button type="button" class="difficulty-card" data-mode="normal">',
    '      <span class="difficulty-card__name">普通</span>',
    '      <span class="difficulty-card__tag">经典节奏 · 稳步加速</span>',
    '      <span class="difficulty-card__desc">14 → 25 速度，障碍逐阶段变密，留足反应时间</span>',
    '      <span class="difficulty-card__best">历史最高 <b data-field="best-normal">0</b></span>',
    '    </button>',
    '    <button type="button" class="difficulty-card difficulty-card--hell" data-mode="hell">',
    '      <span class="difficulty-card__name">地狱</span>',
    '      <span class="difficulty-card__tag">起步即高速 · 车流成串</span>',
    '      <span class="difficulty-card__desc">20 → 32 速度，间距砍半、双道成常态，还有周期压力波与自适应压迫</span>',
    '      <span class="difficulty-card__best">历史最高 <b data-field="best-hell">0</b></span>',
    '    </button>',
    '  </div>',
    '  <p class="start-screen__hint">A / D 或 ← / → 换道　空格跳跃　S / ↓ 滑铲</p>',
    '</div>',
  ].join('');
  container.appendChild(startScreen);

  const startBestFields = {
    normal: startScreen.querySelector('[data-field="best-normal"]'),
    hell: startScreen.querySelector('[data-field="best-hell"]'),
  };

  // ---------- 游戏结束面板 ----------
  const overlay = document.createElement('div');
  overlay.className = 'gameover';
  overlay.innerHTML = [
    '<div class="gameover__panel">',
    '  <h2 class="gameover__title">游戏结束</h2>',
    '  <dl class="gameover__stats">',
    '    <div class="gameover__row"><dt>本局距离</dt><dd><strong data-field="go-distance">0</strong> m</dd></div>',
    '    <div class="gameover__row gameover__row--coins"><dt>本局金币</dt><dd><strong data-field="go-coins">0</strong> 枚</dd></div>',
    '    <div class="gameover__row"><dt>本局得分</dt><dd><strong data-field="go-score">0</strong></dd></div>',
    '    <div class="gameover__row gameover__row--combo"><dt>最高连击</dt><dd><strong data-field="go-combo">0</strong></dd></div>',
    '    <div class="gameover__row gameover__row--multiplier"><dt>最终倍率</dt><dd><strong data-field="go-multiplier">×1.0</strong></dd></div>',
    '    <div class="gameover__row gameover__row--best"><dt>历史最高</dt><dd><strong data-field="go-best">0</strong></dd></div>',
    '  </dl>',
    '  <div class="gameover__actions">',
    '    <button type="button" class="gameover__btn">重新开始</button>',
    '    <button type="button" class="gameover__btn gameover__btn--menu">切换难度</button>',
    '  </div>',
    '</div>',
  ].join('');
  container.appendChild(overlay);

  const overlayFields = {
    distance: overlay.querySelector('[data-field="go-distance"]'),
    coins: overlay.querySelector('[data-field="go-coins"]'),
    score: overlay.querySelector('[data-field="go-score"]'),
    best: overlay.querySelector('[data-field="go-best"]'),
    combo: overlay.querySelector('[data-field="go-combo"]'),
    multiplier: overlay.querySelector('[data-field="go-multiplier"]'),
  };
  const restartButton = overlay.querySelector('.gameover__btn');

  // 缓存上一次显示的值，只有变化时才写 DOM，避免无谓的布局计算
  const shown = { distance: null, coins: null, score: null, best: null };

  /**
   * 刷新 HUD 数字。
   * @param {{distance:number, coins:number, score:number, best:number}} stats
   */
  function setStats(stats) {
    if (stats.distance !== shown.distance) {
      hudFields.distance.textContent = String(stats.distance);
      shown.distance = stats.distance;
    }
    if (stats.coins !== shown.coins) {
      hudFields.coins.textContent = String(stats.coins);
      shown.coins = stats.coins;
    }
    if (stats.score !== shown.score) {
      hudFields.score.textContent = String(stats.score);
      shown.score = stats.score;
    }
    if (stats.best !== shown.best) {
      hudFields.best.textContent = String(stats.best);
      shown.best = stats.best;
    }
  }

  /**
   * 刷新道具状态条。传入当前生效的道具列表（可能为空）。
   * @param {Array<{type:string,name:string,remaining:number,duration:number}>} list
   */
  function setPowerups(list) {
    const active = new Map(list.map((item) => [item.type, item]));
    for (const [type, node] of Object.entries(powerupNodes)) {
      const item = active.get(type);
      node.chip.classList.toggle('is-active', Boolean(item));
      if (!item) continue;
      node.name.textContent = item.name;
      node.time.textContent = `${item.remaining.toFixed(1)}s`;
      node.fill.style.transform = `scaleX(${Math.max(0, Math.min(1, item.remaining / item.duration))})`;
    }
  }

  /** 切换 HUD 上的难度徽章；强度条只在地狱模式显示 */
  function setDifficulty(id, name) {
    difficultyBadge.textContent = name;
    difficultyBadge.classList.toggle('is-hell', id === 'hell');
    intensityBox.classList.toggle('is-hell', id === 'hell');
  }

  /**
   * 刷新综合强度条（0~1）与压力波提示。
   * @param {number} value 强度
   * @param {boolean} surgeActive 是否正处于压力波波峰
   */
  function setIntensity(value, surgeActive) {
    intensityFill.style.transform = `scaleX(${Math.max(0, Math.min(1, value))})`;
    intensityBox.classList.toggle('is-surging', Boolean(surgeActive));
  }

  /**
   * 刷新倍率显示。
   * @param {{multiplier:number, combo:number, comboRatio:number}} info
   */
  function setScoreInfo(info) {
    multiplierValue.textContent = `×${info.multiplier.toFixed(1)}`;
    comboLabel.textContent = info.combo > 0 ? `${info.combo} 连击` : '';
    comboFill.style.transform = `scaleX(${Math.max(0, Math.min(1, info.comboRatio))})`;
    multiplierBox.classList.toggle('is-boosted', info.multiplier > 1);
    multiplierBox.classList.toggle('is-combo', info.combo > 0);
  }

  /** 追逐者危险度 0~1：越高四周越暗、越红 */
  function setDanger(level) {
    const v = Math.max(0, Math.min(1, level));
    vignette.style.opacity = String(v * 0.95);
  }

  /** 更新选择面板上某个难度的历史最高分 */
  function setStartBest(mode, value) {
    if (startBestFields[mode]) startBestFields[mode].textContent = String(value);
  }

  /** 显示开局难度选择面板（同时隐藏 HUD） */
  function showStartScreen() {
    startScreen.classList.add('is-visible');
    root.classList.add('is-hidden');
  }

  function hideStartScreen() {
    startScreen.classList.remove('is-visible');
    root.classList.remove('is-hidden');
  }

  /** 绑定难度卡片点击，回传 'normal' / 'hell' */
  function onSelectDifficulty(handler) {
    for (const card of startScreen.querySelectorAll('.difficulty-card')) {
      card.addEventListener('click', () => handler(card.dataset.mode));
    }
  }

  /** 显示结束面板，并填入本局成绩 */
  function showGameOver(stats) {
    overlayFields.distance.textContent = String(stats.distance);
    overlayFields.coins.textContent = String(stats.coins);
    overlayFields.score.textContent = String(stats.score);
    overlayFields.best.textContent = String(stats.best);
    overlayFields.combo.textContent = String(stats.bestCombo ?? 0);
    overlayFields.multiplier.textContent = `×${(stats.multiplier ?? 1).toFixed(1)}`;
    overlay.classList.add('is-visible');
    root.classList.add('is-hidden'); // 结束界面弹出时隐藏 HUD，避免遮挡
  }

  /** 隐藏结束面板并恢复 HUD */
  function hideGameOver() {
    overlay.classList.remove('is-visible');
    root.classList.remove('is-hidden');
  }

  /**
   * 护盾破碎瞬间的全屏白闪：重放动画用移除/加回 class 的方式触发。
   * 0.42 秒淡出，正好盖住"场景清空 → 新场景出现"的切换瞬间。
   */
  function flash() {
    flashLayer.classList.remove('is-flashing');
    void flashLayer.offsetWidth; // 强制回流，保证连续触发时动画能重新播放
    flashLayer.classList.add('is-flashing');
  }

  /** 绑定重开按钮 */
  function onRestart(handler) {
    restartButton.addEventListener('click', handler);
  }

  /** 绑定结束面板里的「切换难度」按钮 */
  function onBackToMenu(handler) {
    overlay.querySelector('.gameover__btn--menu').addEventListener('click', handler);
  }

  const muteButton = root.querySelector('.hud__mute');

  /** 绑定静音开关 */
  function onToggleMute(handler) {
    muteButton.addEventListener('click', handler);
  }

  /** 更新静音按钮文案 */
  function setMuted(muted) {
    muteButton.textContent = muted ? '音效 关' : '音效 开';
    muteButton.classList.toggle('is-muted', muted);
  }

  return {
    setStats, setPowerups, setDifficulty, setIntensity, setScoreInfo, setDanger, setStartBest,
    flash, showStartScreen, hideStartScreen, onSelectDifficulty,
    showGameOver, hideGameOver, onRestart, onBackToMenu, onToggleMute, setMuted,
  };
}
