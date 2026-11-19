import { createGameState, resetGameState } from './core/gameState.js';
import { createSceneManager } from './scene/sceneManager.js';
import { createTrackManager } from './scene/trackManager.js';
import { createObstacleManager } from './scene/obstacleManager.js';
import { createCoinManager } from './scene/coinManager.js';
import { createCityManager } from './scene/cityManager.js';
import { createPlayer } from './scene/player.js';
import { createPlayerControl } from './core/playerControl.js';
import { createCollisionSystem } from './core/collisionSystem.js';
import { createCoinSystem } from './core/coinSystem.js';
import { createPowerupSystem } from './core/powerupSystem.js';
import { createScoreSystem, COMBO_WINDOW } from './core/scoreSystem.js';
import { createPowerupManager } from './scene/powerupManager.js';
import { createSurfaceSystem } from './core/surfaceSystem.js';
import { createEffectManager } from './scene/effectManager.js';
import { createChaserManager } from './scene/chaserManager.js';
import { createAudioManager } from './core/audioManager.js';
import { loadBestScore, saveBestScore } from './core/bestScore.js';
import {
  DIFFICULTY_MODES,
  setDifficultyMode,
  getModeConfig,
  speedAt,
  pressureAt,
  surgeAt,
  intensityAt,
} from './core/difficulty.js';
import { createInputManager } from './input/inputManager.js';
import { createHud } from './ui/hud.js';
import { MAX_DELTA_TIME, laneX, POWERUP, POWERUP_STYLE, CHASER } from './core/constants.js';

/**
 * 入口文件：负责"装配"各个模块并驱动主循环。
 * 这里不写具体的游戏规则，规则都在 core/ 与 scene/ 各自的模块里。
 */

// ---------- 装配 ----------
const app = document.querySelector('#app');
const state = createGameState();
state.bestScore = loadBestScore(state.difficulty); // 每个难度单独一条最高纪录

const sceneManager = createSceneManager(app);
const trackManager = createTrackManager(sceneManager.scene, state);
// 障碍生成器读取主题计划：长隧道里会按计划封住 1~2 条车道
const obstacleManager = createObstacleManager(
  sceneManager.scene,
  state,
  (distance) => trackManager.getThemeInfoAtDistance(distance),
  (distance) => trackManager.getThemeExitAt(distance),
);
// 金币：与障碍物同速同坐标；传入障碍物读取函数，避免金币直接长在障碍物里面
const coinManager = createCoinManager(sceneManager.scene, state, () => obstacleManager.getActive());
// 道具：与金币/障碍同速；传入障碍读取函数，避免道具生成在列车或路障里。
// 喷气背包道具生成时，在它前方天空铺一串飞行高度的金币串（见 coinManager.spawnSkyTrail）
const powerupManager = createPowerupManager(
  sceneManager.scene,
  state,
  () => obstacleManager.getActive(),
  {
    onJetpackSpawned: (laneIndex, z) => coinManager.spawnSkyTrail(laneIndex, z),
  }
);
// 城市环境：纯装饰，与赛道同速循环，不参与任何玩法判定
const cityManager = createCityManager(sceneManager.scene, state);

// 玩家：放在中间车道（laneX(1) === 0）、赛道上（y = 0 时脚底正好触地）、z = 0
const player = createPlayer();
player.root.position.set(laneX(state.laneIndex), 0, 0);
sceneManager.scene.add(player.root);

// 特效与音效：都做了降级保护，失败也不影响游戏本身
const effectManager = createEffectManager(sceneManager.scene);
const audioManager = createAudioManager();

// 可站立表面：从当前场上的列车几何实时查询高度（列车回收即自然消失，不会留幽灵地形）
const surfaceSystem = createSurfaceSystem({
  laneX,
  getObstacles: () => obstacleManager.getActive(),
});

// 追逐者：纯视觉压迫感，不参与碰撞；在玩家身后按距离关系跟随。
// 传入高度场查询，让它和玩家踩在同一片地形上（坡道/车顶也会一起爬）。
// 必须在 surfaceSystem 之后创建：构造函数里的 reset() 就会查询一次高度。
const chaserManager = createChaserManager(
  sceneManager.scene,
  state,
  (x, z) => surfaceSystem.heightAt(x, z)
);

// 控制层与输入层：输入 -> 控制（判断动作是否合法、改状态）-> 玩家模型（表现与运动）
const playerControl = createPlayerControl(state);
createInputManager({
  onLeft: () => playerControl.moveLeft(),
  onRight: () => playerControl.moveRight(),
  // 只有动作真的被接受时才配音效（越界/冲突的输入不发声）
  onJump: () => {
    if (playerControl.requestJump()) audioManager.playJump();
  },
  onSlide: () => {
    if (playerControl.requestSlide()) audioManager.playSlide();
  },
});

const collisionSystem = createCollisionSystem();
const coinSystem = createCoinSystem(state);
const powerupSystem = createPowerupSystem(state);
const scoreSystem = createScoreSystem(state);

// ---------- 界面 ----------
const hud = createHud(app);
hud.setStats({ distance: 0, score: 0, coins: 0, best: state.bestScore });

/** 把当前成绩同步到 HUD（距离取整数米） */
function refreshHud() {
  hud.setStats({
    distance: Math.floor(state.distance),
    score: state.score,
    coins: state.coins,
    best: state.bestScore,
  });
  hud.setIntensity(intensityAt(state.distance, state.pressure), state.surge > 0.55);
  hud.setScoreInfo({
    multiplier: scoreSystem.getMultiplier(),
    combo: state.combo,
    comboRatio: state.comboTimer / COMBO_WINDOW,
  });
}

/** 进入结束状态（只执行一次，避免重复触发或重复写存档） */
function endGame() {
  if (state.status === 'gameover') return;
  state.status = 'gameover';

  // 只有真正打破纪录才写入；纪录按当前难度分开存
  if (state.score > state.bestScore) {
    state.bestScore = state.score;
    saveBestScore(state.bestScore, state.difficulty);
    hud.setStartBest(state.difficulty, state.bestScore);
  }

  // 反馈：受击挣扎 + 追逐者扑上来抓住 + 相机飞到抓捕特写，
  // 演出播完（0.9s 镜头飞行 + 抓住后的持续挣扎）再弹面板
  player.playHitFeedback();
  chaserManager.lunge();
  sceneManager.playCaptureShot(player.root.position.x);
  audioManager.playChaserLunge();
  audioManager.playGameOver();
  hud.setDanger(1);

  const result = {
    distance: Math.floor(state.distance),
    score: state.score,
    coins: state.coins,
    best: state.bestScore,
    bestCombo: state.bestCombo,
    multiplier: scoreSystem.getMultiplier(),
  };
  setTimeout(() => {
    if (state.status === 'gameover') hud.showGameOver(result);
  }, 1250);
}

/**
 * 按指定难度开一局：切换全局难度模式、载入该难度的历史最高、把本局状态全部归零。
 * 开局选择面板与结束面板的「重新开始」都走这里。
 */
function startGame(modeId) {
  const config = DIFFICULTY_MODES[modeId] ? modeId : 'normal';
  setDifficultyMode(config);
  state.difficulty = config;
  state.bestScore = loadBestScore(config);

  resetGameState(state);
  trackManager.reset(); // 主题计划回到起点，关卡节奏可复现
  obstacleManager.clear();
  coinManager.clear(); // 清空未收集的金币，并重置生成与随机状态
  powerupManager.clear(); // 清空未拾取的道具
  effectManager.clear(); // 清掉上一局残留的特效
  player.root.position.set(laneX(state.laneIndex), 0, 0);
  player.resetVisual(); // 复位受击姿势与道具光效
  sceneManager.resetCamera(); // 相机从抓捕特写回到常规机位
  chaserManager.reset(laneX(state.laneIndex)); // 追逐者归位，清除上一局的扑击姿态
  scoreSystem.reset(); // 连击/倍率/金币分归零
  hud.setDanger(0);
  heartbeatTimer = 1.2;
  jetpackWasActive = false;

  const mode = getModeConfig(config);
  hud.setDifficulty(config, mode.name);
  hud.setIntensity(0, false);
  hud.setPowerups([]);
  hud.hideGameOver();
  hud.hideStartScreen();
  refreshHud();
  state.status = 'running';
  lastTime = performance.now(); // 防止暂停期间累积出过大的 deltaTime
}

/** 回到难度选择（结束面板上的「切换难度」） */
function backToMenu() {
  state.status = 'ready';
  hud.hideGameOver();
  hud.setDanger(0);
  sceneManager.resetCamera();
  chaserManager.reset(laneX(state.laneIndex));
  hud.setStartBest('normal', loadBestScore('normal'));
  hud.setStartBest('hell', loadBestScore('hell'));
  hud.showStartScreen();
}

hud.onRestart(() => startGame(state.difficulty));
hud.onSelectDifficulty(startGame);
hud.onBackToMenu(backToMenu);
hud.onToggleMute(() => {
  hud.setMuted(audioManager.toggleMute());
});

// ---------- 主循环 ----------
let lastTime = performance.now();
let heartbeatTimer = 1.2; // 心跳音效倒计时，间隔随危险度缩短
let jetpackWasActive = false; // 上一帧是否在喷气飞行（用于识别"刚落地"这一刻）

/** 只在 running 状态推进游戏世界；gameover 时冻结世界但继续渲染 */
function updateWorld(deltaTime) {
  // 1. 难度算法：自适应压迫（连续无失误距离）+ 周期压力波
  //    两者都只由距离驱动，帧率无关；普通模式下恒为 0，等于原来的纯速度曲线
  state.pressure = pressureAt(state.cleanDistance);
  state.surge = surgeAt(state.distance);
  state.speed = speedAt(state.distance, state.pressure);

  // 距离按真实速度 × 时间累计（复用唯一计数器，不另开第二套）
  state.elapsed += deltaTime;
  const step = state.speed * deltaTime;
  state.distance += step;
  state.cleanDistance += step;
  scoreSystem.update(deltaTime); // 连击倒计时 + 里程碑倍率

  // 2. 赛道
  trackManager.update(deltaTime);

  // 2.1 城市环境（建筑 / 人行道 / 路灯 / 树 / 广告牌），与赛道同速循环
  cityManager.update(deltaTime);

  // 3. 道具计时（在金币/碰撞之前推进，保证本帧状态一致）
  powerupSystem.update(deltaTime);

  // 3.1 喷气背包降落保护：起飞的这一帧结束后计时归零，接下来是自由落体，
  //     从 5.2m 掉下来的过程里撞到列车侧面不该判死（否则起飞反而是自杀）
  const flying = state.jetpackTime > 0;
  if (jetpackWasActive && !flying) {
    state.invulnerableTime = Math.max(state.invulnerableTime, POWERUP.jetpackLandInvulnerable);
  }
  jetpackWasActive = flying;

  // 4. 障碍物与金币：磁铁开启时把玩家位置传给金币管理器，金币会朝玩家飞拢
  obstacleManager.update(deltaTime);
  const magnetTarget = state.magnetTime > 0
    ? { x: player.root.position.x, y: player.root.position.y }
    : null;
  coinManager.update(deltaTime, magnetTarget);
  powerupManager.update(deltaTime);

  // 5. 玩家（动作与姿态），再让控制层推进计时与收尾。
  //    弹簧鞋只放大起跳初速度，落地物理不变；
  //    喷气背包直接把"地表高度"换成飞行高度，玩家会被托到空中。
  const groundHeight = flying
    ? POWERUP.jetpackAltitude
    : surfaceSystem.heightAt(player.root.position.x, 0);
  const jumpMultiplier = state.springTime > 0 ? POWERUP.springJumpMultiplier : 1;
  player.update(
    deltaTime,
    playerControl.getTargetX(),
    state.action,
    state.slideElapsed,
    state.speed,
    groundHeight,
    jumpMultiplier,
    flying,
    state.skateTime > 0
  );
  playerControl.update(deltaTime, player.root.position.x, player.isGrounded());
  // 喷气飞行时相机跟着抬，避免角色在地平线附近缩成一个小点
  sceneManager.setFlightLift(flying ? player.root.position.y : 0);

  // 5.05 追逐者：跟随玩家 X、按距离自然逼近；吃金币/道具能拉开距离
  chaserManager.update(deltaTime, player.root.position.x);
  hud.setDanger(chaserManager.getDanger());
  heartbeatTimer -= deltaTime;
  if (heartbeatTimer <= 0 && chaserManager.getDanger() > 0.12) {
    audioManager.playHeartbeat();
    heartbeatTimer = 1.15 - chaserManager.getDanger() * 0.78;
  }

  // 5.1 道具拾取：在碰撞之前，这样本帧吃到的护盾可以立刻挡下本帧的撞击
  powerupSystem.checkPickup(player, powerupManager, (type, position) => {
    effectManager.spawnPowerupBurst(position, POWERUP_STYLE[type].main);
    audioManager.playPowerup(type);
    chaserManager.relief(CHASER.powerupRelief);
  });

  // 5.2 金币收集：先捡金币再算分，保证本帧收集立刻体现在分数里
  coinSystem.update(player, coinManager, (position) => {
    // 每枚金币只回调一次 → 特效与音效各触发一次
    effectManager.spawnCoinBurst(position);
    audioManager.playCoin();
    chaserManager.relief(CHASER.coinRelief);
    scoreSystem.onCoin(); // 连击 +1，金币分按当帧倍率立即结算
  });
  state.score = scoreSystem.getScore(); // 距离 × 倍率 + 已结算金币分

  // 5.1 特效推进（金币闪光等），用 deltaTime 保证不同帧率时长一致
  effectManager.update(deltaTime);

  // 6. 界面数字
  refreshHud();

  // 7. 碰撞：护盾/滑板被撞破时清空并刷新整段场景（对齐正版表现）。
  //    只让护盾消失是不够的 —— 被撞的障碍仍卡在玩家身上，视觉穿模、逻辑反复判定。
  //    清场后新场景靠原有的距离累积自然生成，分数/距离/速度都不受影响。
  const hit = collisionSystem.check(player, state, obstacleManager.getActive());
  if (hit) {
    if (state.invulnerableTime > 0) {
      // 刷新后的短暂无敌 / 喷气背包降落保护：正常情况下场景已清空不会触发，仅作最后保险
    } else if (powerupSystem.consumeShield() || powerupSystem.consumeSkate()) {
      // 护盾与滑板是同级的"一次性免死"，共用同一套清场与演出
      obstacleManager.refresh();
      coinManager.refresh();
      powerupManager.refresh();
      state.cleanDistance = 0; // 出事了，自适应压迫归零，给玩家降一档难度
      chaserManager.penalty(CHASER.shieldPenalty); // 追逐者趁机猛扑一段
      effectManager.spawnShieldBreak(player.root.position);
      audioManager.playShieldBreak();
      hud.flash();
    } else {
      endGame(); // 此时分数已是最终综合得分
    }
  }

  // 8. 道具状态同步到 HUD 与角色光效
  const activePowerups = powerupSystem.getActive();
  hud.setPowerups(activePowerups);
  player.setPowerupVisuals({
    magnet: state.magnetTime > 0,
    shield: state.shieldTime > 0,
    spring: state.springTime > 0,
    jetpack: state.jetpackTime > 0,
    skate: state.skateTime > 0,
  });
}

function loop() {
  const now = performance.now();
  // deltaTime 单位为秒；封顶是为了防止切换标签页回来时一次跨越太远距离
  const deltaTime = Math.min((now - lastTime) / 1000, MAX_DELTA_TIME);
  lastTime = now;

  if (state.status === 'running') {
    updateWorld(deltaTime);
  } else if (state.status === 'gameover') {
    // 世界冻结，但追逐者的扑击/抓捕演出要持续播放（面板延迟 1.25 秒弹出）
    chaserManager.tickLunge(deltaTime);
  }

  // 相机演出（抓捕特写）在 gameover 时也要推进；常规状态下是空操作
  sceneManager.updateCamera(deltaTime);

  // 渲染始终进行：结束界面是新的一帧，重开按钮也要能响应
  sceneManager.render();

  requestAnimationFrame(loop);
}

// 开局先停在难度选择界面：世界静止但持续渲染，面板背后能看到跑道。
// 选完难度由 startGame() 把 status 切到 running。
hud.setDifficulty(state.difficulty, getModeConfig(state.difficulty).name);
hud.setStartBest('normal', loadBestScore('normal'));
hud.setStartBest('hell', loadBestScore('hell'));
hud.showStartScreen();

// 开发期调试钩子：仅 dev server 存在，生产构建会被摇树掉。
// 用于无头验证道具效果（喷气飞行/滑板），不给游戏逻辑增加任何分支。
if (import.meta.env.DEV) {
  window.__debug = {
    state, player, powerupSystem, chaserManager, powerupManager, coinManager,
    trackManager, obstacleManager,
  };
}

requestAnimationFrame(loop);
