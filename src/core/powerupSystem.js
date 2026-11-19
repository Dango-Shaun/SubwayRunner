/**
 * 道具效果系统：纯逻辑模块，不依赖 Three.js。
 *
 * 只做三件事：
 *   1. 推进五种计时（磁铁 / 护盾 / 弹簧 / 喷气背包 / 滑板）+ 护盾破碎后的无敌帧；
 *   2. 拾取时激活对应效果（同类道具拾取 = 刷新时长，不叠加）；
 *   3. 碰撞命中时消费护盾/滑板，返回是否挡下这次撞击。
 *
 * 3D 道具的生成与移动在 scene/powerupManager.js，两者通过 main.js 装配。
 */

import { POWERUP, POWERUP_STYLE } from './constants.js';
import { getModeConfig } from './difficulty.js';

const DURATIONS = {
  magnet: POWERUP.magnet,
  shield: POWERUP.shield,
  spring: POWERUP.spring,
  jetpack: POWERUP.jetpack,
  skate: POWERUP.skate,
};

const STATE_KEYS = {
  magnet: 'magnetTime',
  shield: 'shieldTime',
  spring: 'springTime',
  jetpack: 'jetpackTime',
  skate: 'skateTime',
};

/** 按距离计算道具生成间隔（前期稀疏、后期略密），与难度曲线同思路 */
export function spawnGapAt(distance, mode) {
  const { spawnGapStart, spawnGapEnd, spawnGapRampStart, spawnGapRampEnd } = POWERUP;
  const t = Math.max(0, Math.min(1, (distance - spawnGapRampStart) / (spawnGapRampEnd - spawnGapRampStart)));
  const eased = t * t * (3 - 2 * t);
  // 地狱模式道具间隔 ×1.6：救命的护盾/磁铁更稀有，不能再靠道具硬抗
  return (spawnGapStart + (spawnGapEnd - spawnGapStart) * eased) * getModeConfig(mode).powerupGapScale;
}

export function createPowerupSystem(state) {
  /** 每帧推进计时；clamp 到 0，避免浮点负数让 HUD 显示 -0.0 */
  function update(deltaTime) {
    for (const key of ['magnetTime', 'shieldTime', 'springTime', 'jetpackTime', 'skateTime']) {
      if (state[key] > 0) state[key] = Math.max(0, state[key] - deltaTime);
    }
    if (state.invulnerableTime > 0) state.invulnerableTime = Math.max(0, state.invulnerableTime - deltaTime);
  }

  /**
   * 拾取一个道具。同类重复拾取刷新时长而不是叠加，避免无限续杯。
   * @returns {string|null} 实际激活的类型，未知类型返回 null
   */
  function activate(type) {
    const key = STATE_KEYS[type];
    if (!key) return null;
    state[key] = DURATIONS[type];
    return type;
  }

  /**
   * 碰撞命中时尝试消费护盾。
   * @returns {boolean} true = 护盾挡下，本局继续；false = 没有护盾，应正常 Game Over
   */
  function consumeShield() {
    if (state.shieldTime <= 0) return false;
    state.shieldTime = 0;
    // 给一小段无敌时间：同一障碍在后续帧的扫掠区间里仍会被判命中，
    // 没有这段容错的话，护盾挡下第一帧、第二帧照样死。
    state.invulnerableTime = POWERUP.shieldInvulnerable;
    return true;
  }

  /**
   * 逐帧检查并拾取道具。判定与金币类似：X/Y 宽容 + Z 轴扫掠，避免低帧率漏收。
   * @param {object} player 玩家对象
   * @param {object} manager scene/powerupManager
   * @param {(type:string, position:object) => void} [onCollect] 拾取回调（特效/音效）
   * @returns {number} 本帧拾取数量
   */
  function checkPickup(player, manager, onCollect) {
    if (state.status !== 'running') return 0;

    const px = player.root.position.x;
    const py = player.root.position.y + 0.9; // 道具大致在胸口高度
    const items = manager.getActive();
    let picked = 0;

    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      if (Math.abs(item.root.position.x - px) > POWERUP.pickupHalfWidth) continue;
      if (Math.abs(item.y - py) > 1.1) continue;

      const zPrev = item.prevZ === undefined ? item.z : item.prevZ;
      const zMin = Math.min(item.z, zPrev) - item.halfDepth;
      const zMax = Math.max(item.z, zPrev) + item.halfDepth;
      if (zMin >= POWERUP.pickupHalfDepth || zMax <= -POWERUP.pickupHalfDepth) continue;

      const position = { x: item.root.position.x, y: item.y, z: item.z };
      if (!manager.collect(item)) continue;

      const type = activate(item.type);
      picked++;
      if (onCollect && type) onCollect(type, position);
    }

    return picked;
  }

  /**
   * 碰撞命中时尝试消费滑板。与护盾同级的一次性免死：
   * 滑板碎裂 + 短暂无敌，区别只是它有固定时长（护盾拾取即得、滑板按秒倒计时）。
   * @returns {boolean} true = 滑板挡下，本局继续；false = 没有滑板
   */
  function consumeSkate() {
    if (state.skateTime <= 0) return false;
    state.skateTime = 0;
    state.invulnerableTime = POWERUP.shieldInvulnerable; // 与护盾共用同一份无敌帧时长
    return true;
  }

  /** 供 HUD 显示的当前生效道具列表 */
  function getActive() {
    const list = [];
    for (const type of ['magnet', 'shield', 'spring', 'jetpack', 'skate']) {
      const key = STATE_KEYS[type];
      if (state[key] > 0) {
        list.push({ type, name: POWERUP_STYLE[type].name, remaining: state[key], duration: DURATIONS[type] });
      }
    }
    return list;
  }

  return { update, activate, consumeShield, consumeSkate, checkPickup, getActive };
}
