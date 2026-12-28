/**
 * 界面文案与结构化内容：纯数据 + 生成 HTML 字符串，不碰 DOM、不读运行时状态。
 *
 * 所有数字都从 constants / difficulty / scoreSystem 读取后插值，
 * 调整手感时文案会自动跟着变，不会出现"说明写 8 秒、实际 10 秒"的漂移。
 */
import { POWERUP, POWERUP_STYLE, TRAIN } from '../core/constants.js';
import { DIFFICULTY_MODES, DIFFICULTY_IDS } from '../core/difficulty.js';
import {
  COMBO_WINDOW,
  COMBO_STEP,
  COMBO_BONUS,
  MILESTONE_DISTANCE,
  MILESTONE_BONUS,
  MAX_MULTIPLIER,
  COIN_VALUE,
} from '../core/scoreSystem.js';

/** 道具图标字（HUD 状态条与规则页共用，避免两处各写一份） */
export const POWERUP_GLYPH = {
  magnet: '磁',
  shield: '盾',
  spring: '弹',
  jetpack: '喷',
  skate: '板',
};

export const POWERUP_ORDER = ['magnet', 'shield', 'spring', 'jetpack', 'skate'];

/** 每种道具的一句话效果（时长与名称从常量取） */
const POWERUP_BLURB = {
  magnet: '金币自动飞向你，不用刻意换道去吃金币串',
  shield: '撞上障碍自动挡一次，破盾后有短暂无敌',
  spring: '跳得更高，能从地面直接跳上列车车顶',
  jetpack: '升到空中飞行，越过所有障碍；前方天空还铺着一串金币',
  skate: '滑板替你挡一次撞击，碎板后短暂无敌',
};

export const ONBOARDING_STEPS = [
  {
    key: 'controls',
    title: '先学会跑',
    lead: '三条道，四种动作，键盘和手机都能玩。',
  },
  {
    key: 'obstacles',
    title: '看懂障碍',
    lead: '每种障碍只有一种过法，认对颜色就不会死。',
  },
  {
    key: 'powerups',
    title: '用好道具',
    lead: '路上会刷新五种道具，捡到就能救命。',
  },
];

/** 玩家视角的操作方式（键盘一列、触屏一列） */
export const CONTROL_ROWS = [
  { action: '向左换道', key: 'A / ←', touch: '向左滑' },
  { action: '向右换道', key: 'D / →', touch: '向右滑' },
  { action: '跳跃', key: '空格 / W / ↑', touch: '上滑或轻点' },
  { action: '滑铲', key: 'S / ↓', touch: '向下滑' },
  { action: '暂停', key: 'P / Esc', touch: '右上角暂停键' },
];

export const CONTROL_TIPS = [
  '跳跃最高约 1.3m，跳不上列车车顶 —— 要走车头坡道（弹簧鞋除外）。',
  '滑铲到一半想出坑，直接按跳跃就能打断，不用等它结束。',
  '在空中按下滑铲会立刻俯冲落地，落地瞬间就能再起跳。',
];

/** 障碍：过法固定，颜色即提示 */
export const OBSTACLE_ROWS = [
  {
    key: 'barricade',
    name: '橙色路障',
    pass: '跳过去',
    desc: '齐腰高的矮栏，跳跃就能越过。',
  },
  {
    key: 'barrier',
    name: '红色横杆',
    pass: '滑铲穿过',
    desc: '只挡住头部高度，站着必撞，滑铲轻松过。',
  },
  {
    key: 'train',
    name: '列车',
    pass: '换道或走坡道',
    desc: `车顶高 ${TRAIN.roofY}m，跳不上去；从车头坡道可以跑上车顶，车顶还能跳到相邻列车。`,
  },
];

export const OBSTACLE_NOTES = [
  '每一行最多占两条车道，永远给你留一条完整通路。',
  '进入隧道后可能被封住 1~2 条道，但同样会留一条；隧道进出口附近会留出缓冲，不会堵死。',
];

/** 计分规则 */
export function scoringRows() {
  return [
    `每枚金币 ${COIN_VALUE} 分 × 拾取时的倍率，吃到就锁定`,
    `${COMBO_WINDOW} 秒内连续吃金币算连击，每 ${COMBO_STEP} 连 +${COMBO_BONUS} 倍`,
    `连击倍率最高 ×3；每跑 ${MILESTONE_DISTANCE}m 再 +${MILESTONE_BONUS} 倍（无上限叠加）`,
    `总倍率 = 连击 × 里程碑，最高 ×${MAX_MULTIPLIER}`,
    '距离分逐米按当时的倍率结算、只涨不跌：活得越久、倍率越高涨得越快，连击断了已得分数不倒退',
  ];
}

/** 难度说明：数值全部取自难度配置 */
export function difficultyRows() {
  return DIFFICULTY_IDS.map((id) => {
    const mode = DIFFICULTY_MODES[id];
    return {
      id,
      name: mode.name,
      tagline: mode.tagline,
      speed: `${mode.speed.base} → ${mode.speed.max} 后持续加速 · 无上限`,
      desc: mode.description,
      extra: id === 'hell'
        ? '周期压力波会短暂提速、压缩间距；长时间不失误还会被自适应加压。'
        : '没有压力波与自适应压迫，适合第一次接触跑酷的玩家。',
    };
  });
}

/** 道具卡片 HTML（规则页与引导页共用） */
export function powerupCardsHTML({ compact = false } = {}) {
  return POWERUP_ORDER.map((type) => {
    const style = POWERUP_STYLE[type];
    const glyph = POWERUP_GLYPH[type];
    const seconds = `${POWERUP[type]} 秒`;
    return [
      `<article class="help-powerup powerup--${type}${compact ? ' help-powerup--compact' : ''}">`,
      `  <span class="powerup__icon" aria-hidden="true">${glyph}</span>`,
      '  <div class="help-powerup__text">',
      `    <p class="help-powerup__name">${style.name}<span class="help-powerup__time">${seconds}</span></p>`,
      `    <p class="help-powerup__desc">${POWERUP_BLURB[type]}</p>`,
      '  </div>',
      '</article>',
    ].join('');
  }).join('');
}

/** 难度卡片 HTML（开始界面用；selected 由 startScreen 控制 class） */
export function difficultyCardsHTML() {
  return DIFFICULTY_IDS.map((id) => {
    const mode = DIFFICULTY_MODES[id];
    return [
      `<button type="button" class="difficulty-card${id === 'hell' ? ' difficulty-card--hell' : ''}" data-mode="${id}" role="radio" aria-checked="false">`,
      `  <span class="difficulty-card__name">${mode.name}</span>`,
      `  <span class="difficulty-card__tag">${id === 'hell' ? '高速起步 · 障碍密集' : '经典节奏 · 稳步加速'}</span>`,
      '  <span class="difficulty-card__best">',
      `    历史最高 <b data-field="best-${id}">0</b>`,
      '  </span>',
      '</button>',
    ].join('');
  }).join('');
}

/** 操作说明 HTML（规则页用） */
export function controlsHTML() {
  const rows = CONTROL_ROWS.map((row) => [
    '<tr>',
    `  <th scope="row">${row.action}</th>`,
    `  <td>${row.key}</td>`,
    `  <td>${row.touch}</td>`,
    '</tr>',
  ].join('')).join('');

  return [
    '<div class="help-table-wrap">',
    '  <table class="help-table">',
    '    <thead><tr><th scope="col">动作</th><th scope="col">键盘</th><th scope="col">手机</th></tr></thead>',
    `    <tbody>${rows}</tbody>`,
    '  </table>',
    '</div>',
    `<ul class="help-tips">${CONTROL_TIPS.map((tip) => `<li>${tip}</li>`).join('')}</ul>`,
  ].join('');
}

/** 障碍说明 HTML */
export function obstaclesHTML() {
  return OBSTACLE_ROWS.map((row) => [
    '<article class="help-obstacle">',
    `  <span class="obstacle-icon obstacle-icon--${row.key}" aria-hidden="true"></span>`,
    '  <div class="help-obstacle__text">',
    `    <p class="help-obstacle__name">${row.name}<span class="help-obstacle__pass">${row.pass}</span></p>`,
    `    <p class="help-obstacle__desc">${row.desc}</p>`,
    '  </div>',
    '</article>',
  ].join('')).join('');
}
