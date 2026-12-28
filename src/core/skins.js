/**
 * 角色皮肤与长期进度。
 *
 * 皮肤只改变玩家外观，不改变碰撞尺寸、跑速或得分。
 * 进度保存在 localStorage；累计里程适合长期收集，最佳单局适合技术挑战。
 */

export const SKIN_STORAGE_KEY = 'subwayRunnerSkinProgressV1';
export const DEFAULT_SKIN_ID = 'student';
export const TRIAL_RUNNER_ID = 'blue-hoodie';

export const PLAYER_SKINS = [
  {
    id: 'student',
    name: '学园新生',
    role: '晨光学生',
    description: '细金属框眼镜、藏青运动校服和棕色斜挎包，从熟悉的校门出发。',
    unlock: { type: 'default' },
    colors: {
      skin: 0xffcaa5,
      hair: 0x2d211c,
      top: 0x263956,
      bottom: 0x202b42,
      shoes: 0xf2eee6,
      accent: 0xc95353,
      detail: 0xe9eef5,
    },
    style: 'student',
    swatches: [0x263956, 0xe9eef5, 0xc95353],
  },
  {
    id: 'sakura',
    name: '樱风学生',
    role: '春日优等生',
    description: '长马尾别着樱花，玫瑰色短夹克配百褶裙，跑过的地方会飘起花瓣。',
    unlock: { type: 'total', value: 10000 },
    colors: {
      skin: 0xffd0ad,
      hair: 0x3a261f,
      top: 0xe79caf,
      bottom: 0xf3e7e8,
      shoes: 0xffffff,
      accent: 0xd44b69,
      detail: 0xfff2f5,
    },
    style: 'sakura',
    swatches: [0xe79caf, 0xf3e7e8, 0xd44b69],
  },
  {
    id: 'explorer',
    name: '林间探险者',
    role: '雨林调查员',
    description: '宽檐帽上架着护目镜，橄榄绿背心配皮手套，登山包上绑着一卷野营毯。',
    unlock: { type: 'total', value: 50000 },
    colors: {
      skin: 0xf3bd94,
      hair: 0x3b2b22,
      top: 0x536b48,
      bottom: 0x3d4b35,
      shoes: 0x5a4433,
      accent: 0xd5aa4f,
      detail: 0x8ea57b,
    },
    style: 'explorer',
    swatches: [0x536b48, 0x3d4b35, 0xd5aa4f],
  },
  {
    id: 'traveler',
    name: '黄昏旅人',
    role: '山道旅行者',
    description: '修剪过的短胡茬、暖黄色外套和红围巾，迎着山风前进。',
    unlock: { type: 'best', value: 10000 },
    colors: {
      skin: 0xeeb68c,
      hair: 0x35271f,
      top: 0xc59645,
      bottom: 0x334561,
      shoes: 0x563f30,
      accent: 0xc84d3f,
      detail: 0xf1d7a0,
    },
    style: 'traveler',
    swatches: [0xc59645, 0x334561, 0xc84d3f],
  },
  {
    id: 'shrine',
    name: '雪夜巫女',
    role: '山巅守望者',
    description: '黑色长发系着朱红发带，交领白衣和红袴随步伐摆动，身后掠过一缕雪光。',
    unlock: { type: 'best', value: 20000 },
    colors: {
      skin: 0xffd2b2,
      hair: 0x241c22,
      top: 0xf3eee7,
      bottom: 0xa9323d,
      shoes: 0xe9e4dd,
      accent: 0xc63d4d,
      detail: 0xfff8ee,
    },
    style: 'shrine',
    swatches: [0xf3eee7, 0xa9323d, 0x241c22],
  },
  {
    id: 'oni',
    name: '地狱巡礼者',
    role: '最高难度限定',
    description: '一对赤角配金边肩甲，绛红长袍绣着火纹，脚步带着一点余烬。',
    unlock: { type: 'hellTotal', value: 100000 },
    colors: {
      skin: 0xe7a987,
      hair: 0x17131a,
      top: 0x19151d,
      bottom: 0x25202c,
      shoes: 0xb72d3d,
      accent: 0xe33d4f,
      detail: 0xffb35c,
    },
    style: 'oni',
    swatches: [0x19151d, 0xe33d4f, 0xffb35c],
  },
  {
    id: TRIAL_RUNNER_ID,
    name: '蓝帽衫少年',
    role: '街头跑者',
    description: '蓬松卷发，蓝色连帽衫的袖口印着白色折线，深色工装裤配白球鞋。',
    unlock: { type: 'default' },
    colors: {
      skin: 0xf1ba90,
      hair: 0x795139,
      top: 0x3a74ba,
      bottom: 0x343437,
      shoes: 0x396cb2,
      accent: 0x518dda,
      detail: 0xf0f1f4,
    },
    style: 'blue-hoodie',
    swatches: [0x3a74ba, 0x343437, 0xf0f1f4],
  },
];

const SKIN_BY_ID = new Map(PLAYER_SKINS.map((skin) => [skin.id, skin]));

export function getSkinById(id) {
  return SKIN_BY_ID.get(id) || SKIN_BY_ID.get(DEFAULT_SKIN_ID);
}

export function isSkinUnlocked(skin, progress) {
  if (skin.unlock.type === 'default') return true;
  if (skin.unlock.type === 'total') return progress.totalDistance >= skin.unlock.value;
  if (skin.unlock.type === 'best') return progress.bestDistance >= skin.unlock.value;
  if (skin.unlock.type === 'hellTotal') return (progress.hellDistance ?? 0) >= skin.unlock.value;
  return false;
}

export function getUnlockedSkins(progress) {
  return PLAYER_SKINS.filter((skin) => isSkinUnlocked(skin, progress));
}

export function getSkinUnlockProgress(skin, progress) {
  if (skin.unlock.type === 'default') {
    return { current: 1, target: 1, ratio: 1 };
  }
  const current = skin.unlock.type === 'total'
    ? progress.totalDistance
    : skin.unlock.type === 'hellTotal'
      ? (progress.hellDistance ?? 0)
      : progress.bestDistance;
  const target = skin.unlock.value;
  return {
    current,
    target,
    ratio: Math.min(1, current / target),
  };
}

function sanitizeDistance(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

export function getDefaultSkinProgress() {
  return {
    totalDistance: 0,
    bestDistance: 0,
    hellDistance: 0,
    selectedSkinId: DEFAULT_SKIN_ID,
  };
}

export function loadSkinProgress() {
  const fallback = getDefaultSkinProgress();
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(SKIN_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const progress = {
      totalDistance: sanitizeDistance(parsed.totalDistance),
      bestDistance: sanitizeDistance(parsed.bestDistance),
      hellDistance: sanitizeDistance(parsed.hellDistance),
      selectedSkinId: getSkinById(parsed.selectedSkinId).id,
    };
    const selected = getSkinById(progress.selectedSkinId);
    if (!isSkinUnlocked(selected, progress)) progress.selectedSkinId = DEFAULT_SKIN_ID;
    return progress;
  } catch {
    return fallback;
  }
}

export function saveSkinProgress(progress) {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(SKIN_STORAGE_KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

export function selectSkin(progress, skinId) {
  const skin = getSkinById(skinId);
  if (!isSkinUnlocked(skin, progress)) return progress;
  const next = { ...progress, selectedSkinId: skin.id };
  saveSkinProgress(next);
  return next;
}

/**
 * 一局结束时只调用一次，避免重复累计里程。
 * 返回新解锁皮肤，供结算界面提示。
 */
export function recordRunDistance(progress, distance, difficulty = 'normal') {
  const amount = sanitizeDistance(distance);
  const before = new Set(getUnlockedSkins(progress).map((skin) => skin.id));
  const next = {
    ...progress,
    totalDistance: progress.totalDistance + amount,
    bestDistance: Math.max(progress.bestDistance, amount),
    hellDistance: (progress.hellDistance ?? 0) + (difficulty === 'hell' ? amount : 0),
  };
  const unlockedSkins = getUnlockedSkins(next).filter((skin) => !before.has(skin.id));
  saveSkinProgress(next);
  return {
    progress: next,
    unlockedSkins,
    isNewBest: amount > progress.bestDistance,
  };
}
