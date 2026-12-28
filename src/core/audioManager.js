/**
 * 音效管理：外部音频文件优先，Web Audio 合成音回退。
 *
 * 设计要点：
 *   1. 把音频文件放进 public/audio/ 即可自动生效（文件名见 AUDIO_FILES）；
 *      文件缺失 / 加载失败 / file:// 直接打开时，静默回退到原来的合成音，
 *      所以转发版 地铁跑酷.html 即使没有素材也完全可玩。
 *   2. 浏览器禁止无交互自动播放 → 首次按键/点击时才创建 AudioContext 并加载文件；
 *   3. 所有调用都做了保护，音频不可用时静默降级，绝不影响游戏逻辑；
 *   4. 同一事件有最小间隔节流，避免连吃金币时音量叠加爆音；
 *   5. BGM 与音效共用 masterGain，静音开关一并生效；
 *   6. 没有外部 bgm.mp3 时，内置一个 Web Audio 音序器现场合成 BGM
 *      （鼓 + 贝斯 + 琶音，128 BPM / A 小调 / 8 小节循环），
 *      零素材也有音乐，单文件转发版同样能听到。
 */

const MASTER_VOLUME = 0.22;
const BGM_VOLUME = 0.3; // 外部 BGM 单独一档，避免盖过金币/心跳提示音
const THROTTLE_MS = 60; // 同一音效的最小触发间隔

// ---------- 内置 BGM 音序器参数 ----------
const SYNTH_BPM = 128;
const SYNTH_STEP = 60 / SYNTH_BPM / 4; // 一个十六分音符的时长（秒）
const SYNTH_STEPS = 128; // 8 小节 × 16 步
const LOOKAHEAD = 0.12; // 提前调度窗口（秒）
const SCHEDULER_MS = 25; // 调度器轮询间隔
// A 小调进行：Am - F - C - G，每两小节换一个和弦
const CHORDS = [
  { bass: 45, notes: [57, 60, 64] }, // Am
  { bass: 41, notes: [53, 57, 60] }, // F
  { bass: 48, notes: [60, 64, 67] }, // C
  { bass: 43, notes: [55, 59, 62] }, // G
];
const midiToFreq = (m) => 440 * 2 ** ((m - 69) / 12);

/**
 * 外部素材清单。键是事件名，值是 public/audio/ 下的文件名。
 * 想换音效：直接把同名文件丢进 public/audio/ 覆盖即可，无需改代码。
 * 五种道具支持各自独立音效，也支持共用一个 powerup.mp3。
 */
const AUDIO_FILES = {
  bgm: 'bgm.mp3',
  coin: 'coin.mp3',
  jump: 'jump.mp3',
  slide: 'slide.mp3',
  powerup: 'powerup.mp3',
  'powerup-magnet': 'powerup-magnet.mp3',
  'powerup-shield': 'powerup-shield.mp3',
  'powerup-spring': 'powerup-spring.mp3',
  'powerup-jetpack': 'powerup-jetpack.mp3',
  'powerup-skate': 'powerup-skate.mp3',
  heartbeat: 'heartbeat.mp3',
  'chaser-lunge': 'chaser-lunge.mp3',
  'shield-break': 'shield-break.mp3',
  'game-over': 'game-over.mp3',
};

export function createAudioManager() {
  let context = null;
  let masterGain = null;
  let muted = false;
  let failed = false;
  let assetsLoading = false;
  let bgmSource = null;
  let bgmGain = null; // 合成 BGM 的独立音量节点
  let bgmTimer = null; // 合成 BGM 调度器
  let nextStepTime = 0;
  let stepIndex = 0;
  let noiseBuffer = null; // 鼓点复用的白噪声
  const buffers = {};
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

  /** 首次用户交互时解锁，并开始加载外部素材 */
  function unlock() {
    const ctx = ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      // resume 返回 Promise，失败也不影响游戏
      ctx.resume().catch(() => {});
    }
    loadAssets();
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

  /**
   * 异步加载 public/audio/ 下的素材并解码成 AudioBuffer。
   * 用相对路径 'audio/xxx' 而非 '/audio/xxx'，兼容部署到子目录；
   * file:// 下 fetch 会失败，走 catch 静默回退合成音。
   */
  async function loadAssets() {
    if (assetsLoading || !context) return;
    assetsLoading = true;
    await Promise.all(
      Object.entries(AUDIO_FILES).map(async ([key, file]) => {
        try {
          const response = await fetch(`audio/${file}`);
          if (!response.ok) return; // 404：没有这个素材，用合成音
          const data = await response.arrayBuffer();
          buffers[key] = await context.decodeAudioData(data);
        } catch {
          /* 素材不可用：静默回退合成音 */
        }
      }),
    );
    startBgm();
  }

  // ---------- 内置 BGM：Web Audio 现场合成 ----------

  /** 生成 1 秒白噪声，供军鼓/踩镲复用（避免每次创建 buffer） */
  function getNoiseBuffer() {
    if (noiseBuffer) return noiseBuffer;
    try {
      const length = Math.floor(context.sampleRate);
      noiseBuffer = context.createBuffer(1, length, context.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    } catch {
      noiseBuffer = null;
    }
    return noiseBuffer;
  }

  /** 单个音符：振荡器 + 指数包络，用完自动断开 */
  function synthNote(freq, time, duration, type, volume, endFreq = null) {
    try {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(freq, time);
      if (endFreq) oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), time + duration);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.exponentialRampToValueAtTime(volume, time + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
      oscillator.connect(gain);
      gain.connect(bgmGain);
      oscillator.start(time);
      oscillator.stop(time + duration + 0.02);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
    } catch {
      /* 单音失败不影响整体 */
    }
  }

  /** 噪声打击乐：军鼓（带通）/ 踩镲（高通） */
  function synthNoise(time, duration, volume, filterType, frequency) {
    const buffer = getNoiseBuffer();
    if (!buffer) return;
    try {
      const source = context.createBufferSource();
      source.buffer = buffer;
      const filter = context.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = frequency;
      const gain = context.createGain();
      gain.gain.setValueAtTime(volume, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(bgmGain);
      source.start(time);
      source.stop(time + duration + 0.02);
      source.onended = () => {
        source.disconnect();
        filter.disconnect();
        gain.disconnect();
      };
    } catch {
      /* 打击乐失败不影响整体 */
    }
  }

  /** 安排一个十六分音符步：step 0..127 */
  function scheduleStep(step, time) {
    const inBar = step % 16; // 小节内位置
    const chord = CHORDS[Math.floor(step / 32) % CHORDS.length]; // 每 2 小节换和弦
    // 底鼓：每拍（第 0、4、8、12 步），末拍加一个切分
    if (inBar % 4 === 0 || inBar === 14) synthNote(120, time, 0.14, 'sine', 0.5, 42);
    // 军鼓：第 2、4 拍
    if (inBar === 4 || inBar === 12) synthNoise(time, 0.13, 0.16, 'bandpass', 1800);
    // 踩镲：每个八分音符，正拍重、反拍轻
    if (inBar % 2 === 0) synthNoise(time, 0.035, inBar % 4 === 0 ? 0.055 : 0.03, 'highpass', 7000);
    // 贝斯：每拍根音，第 3 拍跳到五度
    if (inBar % 4 === 0) {
      const note = inBar === 8 ? chord.bass + 7 : chord.bass;
      synthNote(midiToFreq(note), time, 0.2, 'triangle', 0.22);
    }
    // 琶音：每两个十六分一个音，走和弦音；隔小节上八度
    if (inBar % 2 === 1) {
      const arpIndex = Math.floor(step / 2) % chord.notes.length;
      const octave = Math.floor(step / 16) % 2 ? 12 : 0;
      synthNote(midiToFreq(chord.notes[arpIndex] + octave), time, 0.12, 'square', 0.045);
    }
  }

  /** 前瞻调度器：提前 120ms 把音符排进 AudioContext 时间轴，避免 JS 抖动导致节奏不稳 */
  function scheduleAhead() {
    if (!context || !bgmGain) return;
    while (nextStepTime < context.currentTime + LOOKAHEAD) {
      scheduleStep(stepIndex, nextStepTime);
      nextStepTime += SYNTH_STEP;
      stepIndex = (stepIndex + 1) % SYNTH_STEPS;
    }
  }

  /** 启动合成 BGM */
  function startSynthBgm() {
    if (!context || !masterGain || bgmTimer) return;
    try {
      if (!bgmGain) {
        bgmGain = context.createGain();
        bgmGain.gain.value = 0.85; // 合成乐整体留一点余量给音效
        bgmGain.connect(masterGain);
      }
      nextStepTime = context.currentTime + 0.06;
      stepIndex = 0;
      scheduleAhead();
      bgmTimer = setInterval(scheduleAhead, SCHEDULER_MS);
    } catch {
      bgmTimer = null;
    }
  }

  /** BGM 入口：外部 mp3 优先，缺失则启动内置合成 */
  function startBgm() {
    if (!context || !masterGain) return;
    const buffer = buffers.bgm;
    if (buffer) {
      try {
        if (bgmSource) return;
        bgmSource = context.createBufferSource();
        bgmSource.buffer = buffer;
        bgmSource.loop = true;
        const gain = context.createGain();
        gain.gain.value = BGM_VOLUME;
        bgmSource.connect(gain);
        gain.connect(masterGain);
        bgmSource.start();
      } catch {
        bgmSource = null;
      }
      return;
    }
    // 没有素材：现场合成（转发版走这条）
    if (!bgmTimer) startSynthBgm();
  }

  /** 播放一个外部素材。成功返回 true；没有素材时返回 false 让调用方回退合成音 */
  function playBuffer(key, volume = 1) {
    const buffer = buffers[key];
    if (!buffer || !context || !masterGain) return false;
    try {
      const source = context.createBufferSource();
      source.buffer = buffer;
      const gain = context.createGain();
      gain.gain.value = volume;
      source.connect(gain);
      gain.connect(masterGain);
      source.start();
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
      };
      return true;
    } catch {
      return false;
    }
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

  // ---------- 各事件音效：外部文件优先，合成音兜底 ----------
  function playCoin() {
    if (!canPlay('coin')) return;
    if (playBuffer('coin')) return;
    tone({ freqStart: 900, freqEnd: 1500, duration: 0.09, type: 'sine', volume: 0.16 });
  }

  function playJump() {
    if (!canPlay('jump')) return;
    if (playBuffer('jump')) return;
    tone({ freqStart: 320, freqEnd: 640, duration: 0.13, type: 'triangle', volume: 0.14 });
  }

  function playSlide() {
    if (!canPlay('slide')) return;
    if (playBuffer('slide')) return;
    tone({ freqStart: 520, freqEnd: 170, duration: 0.18, type: 'sine', volume: 0.12 });
  }

  /** 拾取道具：优先用该道具的独立音效，其次共用 powerup.mp3，最后合成音 */
  function playPowerup(type) {
    if (!canPlay(`powerup-${type}`)) return;
    if (playBuffer(`powerup-${type}`) || playBuffer('powerup')) return;
    const base = { magnet: 620, shield: 440, spring: 780, jetpack: 520, skate: 700 }[type] || 600;
    tone({ freqStart: base, freqEnd: base * 1.9, duration: 0.16, type: 'triangle', volume: 0.16 });
    tone({ freqStart: base * 1.5, freqEnd: base * 2.8, duration: 0.14, type: 'sine', volume: 0.1, delay: 0.06 });
  }

  /** 追逐者心跳：两下低频"咚—咚"，间隔由外部按危险度控制 */
  function playHeartbeat() {
    if (!canPlay('heartbeat')) return;
    if (playBuffer('heartbeat')) return;
    tone({ freqStart: 72, freqEnd: 42, duration: 0.16, type: 'sine', volume: 0.3 });
    tone({ freqStart: 64, freqEnd: 36, duration: 0.2, type: 'sine', volume: 0.22, delay: 0.19 });
  }

  /** 追逐者扑击：低频轰鸣 + 一记尖锐的嘶声 */
  function playChaserLunge() {
    if (!canPlay('chaserlunge')) return;
    if (playBuffer('chaser-lunge')) return;
    tone({ freqStart: 180, freqEnd: 32, duration: 0.5, type: 'sawtooth', volume: 0.2 });
    tone({ freqStart: 1600, freqEnd: 200, duration: 0.36, type: 'square', volume: 0.08, delay: 0.04 });
  }

  /** 护盾/滑板破碎：短促的下滑音 + 一层金属感泛音 */
  function playShieldBreak() {
    if (!canPlay('shieldbreak')) return;
    if (playBuffer('shield-break')) return;
    tone({ freqStart: 1200, freqEnd: 260, duration: 0.32, type: 'square', volume: 0.1 });
    tone({ freqStart: 700, freqEnd: 180, duration: 0.38, type: 'triangle', volume: 0.14, delay: 0.03 });
  }

  function playGameOver() {
    if (!canPlay('gameover')) return;
    if (playBuffer('game-over')) return;
    tone({ freqStart: 440, freqEnd: 220, duration: 0.42, type: 'triangle', volume: 0.18 });
    tone({ freqStart: 300, freqEnd: 150, duration: 0.5, type: 'sine', volume: 0.12, delay: 0.1 });
  }

  // ---------- 静音开关 ----------
  function toggleMute() {
    muted = !muted;
    if (masterGain) masterGain.gain.value = muted ? 0 : MASTER_VOLUME;
    return muted;
  }

  /** 切到后台时停掉合成调度器（省电、避免积压音符），回来再续上 */
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (bgmTimer) {
          clearInterval(bgmTimer);
          bgmTimer = null;
        }
      } else if (context && !buffers.bgm && !bgmTimer) {
        // 静音状态下回来也照常恢复调度器：增益为 0 听不见，但保证之后
        // 取消静音立即有 BGM。旧版这里被 !muted 拦住：静音切后台再回来，
        // 调度器永远没人重启（toggleMute 只改增益），BGM 从此消失。
        nextStepTime = context.currentTime + 0.06;
        scheduleAhead();
        bgmTimer = setInterval(scheduleAhead, SCHEDULER_MS);
      }
    });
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
    // 测试/调试用：loaded 列出成功加载的素材键
    isAvailable: () => !failed && context !== null,
    loadedAssets: () => Object.keys(buffers),
    isBgmPlaying: () => Boolean(bgmSource || bgmTimer),
  };
}
