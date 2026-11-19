/**
 * 音效管理：用 Web Audio API 现场合成，不依赖任何音频素材或第三方库。
 *
 * 关键点：
 *   1. 浏览器禁止无交互自动播放 → 首次按键/点击时才创建并恢复 AudioContext；
 *   2. 所有调用都做了保护，音频不可用时静默降级，绝不影响游戏逻辑；
 *   3. 同一事件有最小间隔节流，避免连吃金币时音量叠加爆音。
 */

const MASTER_VOLUME = 0.22;
const THROTTLE_MS = 60; // 同一音效的最小触发间隔

export function createAudioManager() {
  let context = null;
  let masterGain = null;
  let muted = false;
  let failed = false;
  const lastPlayedAt = {};

  function ensureContext() {
    if (failed) return null;
    if (context) return context;
    try {
      if (typeof window === 'undefined') return null;
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        failed = true;
        return null;
      }
      context = new AudioContextClass();
      masterGain = context.createGain();
      masterGain.gain.value = muted ? 0 : MASTER_VOLUME;
      masterGain.connect(context.destination);
      return context;
    } catch {
      failed = true; // 初始化失败：之后所有播放都直接跳过
      return null;
    }
  }

  /** 首次用户交互时解锁（浏览器自动播放限制） */
  function unlock() {
    const ctx = ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      // resume 返回 Promise，失败也不影响游戏
      ctx.resume().catch(() => {});
    }
  }

  if (typeof window !== 'undefined') {
    const onFirstGesture = () => {
      unlock();
      window.removeEventListener('keydown', onFirstGesture);
      window.removeEventListener('pointerdown', onFirstGesture);
    };
    window.addEventListener('keydown', onFirstGesture);
    window.addEventListener('pointerdown', onFirstGesture);
  }

  /** 判断是否允许这次播放（静音/节流/不可用） */
  function canPlay(kind) {
    if (muted || failed) return false;
    const now = Date.now();
    if (lastPlayedAt[kind] && now - lastPlayedAt[kind] < THROTTLE_MS) return false;
    lastPlayedAt[kind] = now;
    return true;
  }

  /**
   * 播放一段短音：频率从 freqStart 滑到 freqEnd，音量做快速起落。
   */
  function tone({ freqStart, freqEnd, duration, type = 'sine', volume = 0.15, delay = 0 }) {
    const ctx = ensureContext();
    if (!ctx || !masterGain) return;

    try {
      const startAt = ctx.currentTime + delay;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();

      oscillator.type = type;
      oscillator.frequency.setValueAtTime(freqStart, startAt);
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), startAt + duration);

      // 用指数包络避免爆音（起音 10ms，收尾到极小值）
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(volume, startAt + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

      oscillator.connect(gain);
      gain.connect(masterGain);
      oscillator.start(startAt);
      oscillator.stop(startAt + duration + 0.02);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
    } catch {
      /* 播放失败不影响游戏 */
    }
  }

  // ---------- 各事件音效 ----------
  function playCoin() {
    if (!canPlay('coin')) return;
    tone({ freqStart: 900, freqEnd: 1500, duration: 0.09, type: 'sine', volume: 0.16 });
  }

  function playJump() {
    if (!canPlay('jump')) return;
    tone({ freqStart: 320, freqEnd: 640, duration: 0.13, type: 'triangle', volume: 0.14 });
  }

  function playSlide() {
    if (!canPlay('slide')) return;
    tone({ freqStart: 520, freqEnd: 170, duration: 0.18, type: 'sine', volume: 0.12 });
  }

  /** 拾取道具：三种类型用不同起始频率，听感上也能区分 */
  function playPowerup(type) {
    if (!canPlay(`powerup-${type}`)) return;
    const base = { magnet: 620, shield: 440, spring: 780, jetpack: 520, skate: 700 }[type] || 600;
    tone({ freqStart: base, freqEnd: base * 1.9, duration: 0.16, type: 'triangle', volume: 0.16 });
    tone({ freqStart: base * 1.5, freqEnd: base * 2.8, duration: 0.14, type: 'sine', volume: 0.1, delay: 0.06 });
  }

  /** 追逐者心跳：两下低频"咚—咚"，间隔由外部按危险度控制 */
  function playHeartbeat() {
    if (!canPlay('heartbeat')) return;
    tone({ freqStart: 72, freqEnd: 42, duration: 0.16, type: 'sine', volume: 0.3 });
    tone({ freqStart: 64, freqEnd: 36, duration: 0.2, type: 'sine', volume: 0.22, delay: 0.19 });
  }

  /** 追逐者扑击：低频轰鸣 + 一记尖锐的嘶声 */
  function playChaserLunge() {
    if (!canPlay('chaserlunge')) return;
    tone({ freqStart: 180, freqEnd: 32, duration: 0.5, type: 'sawtooth', volume: 0.2 });
    tone({ freqStart: 1600, freqEnd: 200, duration: 0.36, type: 'square', volume: 0.08, delay: 0.04 });
  }

  /** 护盾破碎：短促的下滑音 + 一层金属感泛音 */
  function playShieldBreak() {
    if (!canPlay('shieldbreak')) return;
    tone({ freqStart: 1200, freqEnd: 260, duration: 0.32, type: 'square', volume: 0.1 });
    tone({ freqStart: 700, freqEnd: 180, duration: 0.38, type: 'triangle', volume: 0.14, delay: 0.03 });
  }

  function playGameOver() {
    if (!canPlay('gameover')) return;
    tone({ freqStart: 440, freqEnd: 220, duration: 0.42, type: 'triangle', volume: 0.18 });
    tone({ freqStart: 300, freqEnd: 150, duration: 0.5, type: 'sine', volume: 0.12, delay: 0.1 });
  }

  // ---------- 静音开关 ----------
  function toggleMute() {
    muted = !muted;
    if (masterGain) masterGain.gain.value = muted ? 0 : MASTER_VOLUME;
    return muted;
  }

  return {
    unlock,
    playCoin,
    playJump,
    playSlide,
    playPowerup,
    playHeartbeat,
    playChaserLunge,
    playShieldBreak,
    playGameOver,
    toggleMute,
    isMuted: () => muted,
    // 测试/调试用
    isAvailable: () => !failed && context !== null,
  };
}
