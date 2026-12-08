/**
 * 零外部素材依赖的 Web Audio API「场景感知 · 纯合成冬夜音效系统」
 * 彻底取消背景音乐（八音盒曲目播放），聚焦真实耐听的冬夜自然与节日场景拟音，
 * 并提供 7 项独立分项音效开关与实时场景感知环境调制：
 *  - wind           冬夜风声（常驻低开销双通道噪声滤波，随风力实时呼吸调制）
 *  - bells          圣诞铃铛声（彩灯/花环/窗角挂饰交互与大风远景风铃微响）
 *  - treeRustle     圣诞树摇曳声（松针沙沙双层滤波噪声 + 轻雪滑落颗粒）
 *  - sleighReindeer 圣诞老人驾驭与麋鹿声（雪橇串铃、雪空蹄踏节奏与温暖 Ho-Ho-Ho 韵律）
 *  - snowCrunch     雪碎与搓雪声（雪崩/雪人摔碎松脆扑簌、冰凌晶莹碎裂、搓雪滚球）
 *  - snowballThrow  扔雪球与打雪仗声（破空咻声、雪团命中噗哧、伙伴互动轻音）
 *  - festiveEvents  铲雪车与节日彩蛋声（萌系迷你铲雪车汽笛、烟花绽放、礼物砸落/开盒）
 */

export type SoundChannelKey =
  | 'wind'
  | 'bells'
  | 'treeRustle'
  | 'sleighReindeer'
  | 'snowCrunch'
  | 'snowballThrow'
  | 'festiveEvents';

export const SOUND_CHANNEL_KEYS: readonly SoundChannelKey[] = [
  'wind',
  'bells',
  'treeRustle',
  'sleighReindeer',
  'snowCrunch',
  'snowballThrow',
  'festiveEvents',
];

export type SoundChannelToggles = Record<SoundChannelKey, boolean>;

export const DEFAULT_SOUND_CHANNELS: SoundChannelToggles = {
  wind: true,
  bells: true,
  treeRustle: true,
  sleighReindeer: true,
  snowCrunch: true,
  snowballThrow: true,
  festiveEvents: true,
};

export interface SoundChannelCatalogEntry {
  key: SoundChannelKey;
  label: string;
  hint: string;
}

export const SOUND_CHANNEL_CATALOG: SoundChannelCatalogEntry[] = [
  { key: 'wind', label: '冬夜风声', hint: '随风力实时呼吸的雪夜微风与阵风' },
  { key: 'bells', label: '圣诞铃铛', hint: '彩灯、窗角挂饰与微风远景铜铃' },
  { key: 'treeRustle', label: '松树摇曳', hint: '风拂圣诞树松针沙沙与轻雪滑落' },
  { key: 'sleighReindeer', label: '麋鹿雪橇', hint: '圣诞老人驾驭串铃、蹄踏与笑声' },
  { key: 'snowCrunch', label: '雪碎冰裂', hint: '窗雪崩落、雪人摔碎、冰凌脆裂与搓雪' },
  { key: 'snowballThrow', label: '打雪仗声', hint: '扔雪球破空、命中爆散与伙伴轻音' },
  { key: 'festiveEvents', label: '节日彩蛋', hint: '迷你铲雪车汽笛、烟花与礼物落盒' },
];

export interface SceneAmbientAudioContext {
  snowing: boolean;
  windStrength: number;      // -100 ~ 100
  treeCount: number;         // 当前场景含背景主角树 + 用户放置圣诞树数量
  bellDecorCount: number;    // 当前场景含窗饰 / 彩灯 / 铃铛 / 花环数量
  sleighActive: boolean;
  sleighProgress: number;    // 0 ~ 1
}

export type SleighReindeerPhase = 'launch' | 'cruise' | 'hohoho';
export type CompanionChirpMood = 'happy' | 'throw' | 'land' | 'build';

export interface AmbientDebugState {
  soundEnabled: boolean;
  paused: boolean;
  masterVolume: number;
  windTargetGain: number;
  windCurrentGain: number;
  windCutoffHz: number;
  windStrength: number;
  channels: SoundChannelToggles;
  triggerCounts: Record<SoundChannelKey, number>;
  eventCounts: {
    bell: number;
    treeRustle: number;
    sleighLaunch: number;
    sleighCruise: number;
    sleighHohoho: number;
    snowRoll: number;
    snowShatter: number;
    icicleBreak: number;
    snowballThrow: number;
    snowballHit: number;
    companionChirp: number;
    plowHorn: number;
    fireworkBurst: number;
    giftChime: number;
    giftImpact: number;
    snowmanPop: number;
    toggleClick: number;
  };
  lastContext: SceneAmbientAudioContext | null;
}

/** @deprecated 背景八音盒音乐已停用，保留静态导出仅作过渡期类型兼容，SoundEngine 不再演奏任何背景音乐 */
export {
  BUILTIN_CHRISTMAS_TRACKS,
  DEFAULT_TRACK_ID,
  type BuiltinMusicTrack,
  type BuiltinTrackId,
} from './ChristmasPlaylist';

/** @deprecated 背景八音盒音乐已停用，保留空壳类型仅作过渡期类型兼容 */
export type MusicTrackSource = 'builtin' | 'local';
/** @deprecated 背景八音盒音乐已停用 */
export interface MusicTrackInfo {
  id: string;
  title: string;
  subtitle: string;
  source: MusicTrackSource;
  src?: string;
  fileName?: string;
}
/** @deprecated 背景八音盒音乐已停用 */
export interface LocalTrackInput {
  id?: string;
  title: string;
  subtitle?: string;
  src: string;
  fileName?: string;
}
/** @deprecated 背景八音盒音乐已停用 */
export interface MusicBoxState {
  playing: boolean;
  currentTrackId: string;
  shuffle: boolean;
  musicVolume: number;
  tracks: MusicTrackInfo[];
  lastError?: string | null;
}
/** @deprecated 背景八音盒音乐已停用 */
export interface MusicSyncConfig {
  enabled?: boolean;
  trackId?: string;
  shuffle?: boolean;
  musicVolume?: number;
  localTracks?: Array<{
    id: string;
    title: string;
    subtitle?: string;
    src: string;
    fileName?: string;
  }>;
}

/** 规范化 7 项独立音效开关（缺省字段自动补全为 true） */
export function sanitizeSoundChannels(
  raw?: Partial<SoundChannelToggles> | null
): SoundChannelToggles {
  const out: SoundChannelToggles = { ...DEFAULT_SOUND_CHANNELS };
  if (!raw || typeof raw !== 'object') return out;
  for (const key of SOUND_CHANNEL_KEYS) {
    if (typeof raw[key] === 'boolean') {
      out[key] = raw[key]!;
    }
  }
  return out;
}

interface WindPipeline {
  bedSource: AudioBufferSourceNode;
  bedFilter: BiquadFilterNode;
  bedGain: GainNode;
  gustSource: AudioBufferSourceNode;
  gustFilter: BiquadFilterNode;
  gustGain: GainNode;
  busGain: GainNode;
}

function clamp01(v: number, fallback = 0.55): number {
  if (typeof v !== 'number' || Number.isNaN(v) || !Number.isFinite(v)) {
    return fallback;
  }
  return Math.max(0, Math.min(1, v));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function getAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private crispNoiseBuffer: AudioBuffer | null = null;
  private windNoiseBuffer: AudioBuffer | null = null;
  private windPipeline: WindPipeline | null = null;

  private soundEnabled = true;
  private volume = 0.55;
  private paused = false;
  private channels: SoundChannelToggles = { ...DEFAULT_SOUND_CHANNELS };

  // 墙钟节流时间戳（初始化为极小值避免进程刚启动首帧误节流）
  private lastBellAt = -1e9;
  private lastSnowRollAt = -1e9;
  private lastTreeRustleAt = -1e9;
  private lastSnowShatterAt = -1e9;
  private lastIcicleBreakAt = -1e9;
  private lastSnowballThrowAt = -1e9;
  private lastSnowballHitAt = -1e9;
  private lastChirpAt = -1e9;
  private lastGiftImpactAt = -1e9;
  private lastSleighLaunchAt = -1e9;
  private lastSleighCruiseAt = -1e9;
  private lastSleighHohohoAt = -1e9;

  // 环境调度与风声动态调制状态（在无浏览器单测下亦完整推进）
  private ambientTimeSec = 0;
  private windTargetGain = 0;
  private windCurrentGain = 0;
  private windCutoffHz = 220;
  private lastWindStrength = 0;
  private windWasAudible = false;
  private nextTreeRustleCooldown = 2.6;
  private nextAmbientBellCooldown = 3.4;

  // 雪橇状态去重追踪（无缝兼容外部主动调用与 updateAmbient 自动触发）
  private prevSleighActive = false;
  private sleighHohohoPlayedInPass = false;
  private lastSleighLaunchSimSec = -1e9;
  private lastSleighCruiseSimSec = -1e9;
  private lastSleighHohohoSimSec = -1e9;
  private lastContext: SceneAmbientAudioContext | null = null;

  // 试听延迟定时器句柄，方便 dispose 彻底清理
  private previewTimers = new Set<ReturnType<typeof setTimeout>>();

  // 调试与单测验证统计计数
  private triggerCounts: Record<SoundChannelKey, number> = {
    wind: 0,
    bells: 0,
    treeRustle: 0,
    sleighReindeer: 0,
    snowCrunch: 0,
    snowballThrow: 0,
    festiveEvents: 0,
  };

  private eventCounts: AmbientDebugState['eventCounts'] = {
    bell: 0,
    treeRustle: 0,
    sleighLaunch: 0,
    sleighCruise: 0,
    sleighHohoho: 0,
    snowRoll: 0,
    snowShatter: 0,
    icicleBreak: 0,
    snowballThrow: 0,
    snowballHit: 0,
    companionChirp: 0,
    plowHorn: 0,
    fireworkBurst: 0,
    giftChime: 0,
    giftImpact: 0,
    snowmanPop: 0,
    toggleClick: 0,
  };

  // ==========================================================================
  // AudioContext 与噪声缓冲区初始化
  // ==========================================================================

  private ensureContext(): AudioContext | null {
    if (this.paused) return null;
    if (!this.ctx) {
      const AudioCtx = getAudioContextCtor();
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createPinkNoiseBuffer(this.ctx, 1.4);
      this.crispNoiseBuffer = this.createCrispNoiseBuffer(this.ctx, 0.9);
      this.windNoiseBuffer = this.createSeamlessWindBuffer(this.ctx, 4.0);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** 柔和粉红噪声（用于搓雪、风切、烟花星屑、树叶摩擦） */
  private createPinkNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.08 * white) / 1.08;
      data[i] = last * 3.1;
    }
    return buffer;
  }

  /** 高频明亮雪晶/冰脆颗粒噪声（用于松针雪粉、冰凌碎裂、彩纸沙沙） */
  private createCrispNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let prev = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // 轻微高通倾向，保留雪粒爽脆微粒感而不尖刺
      const high = white - 0.35 * prev;
      prev = white;
      data[i] = clamp(high * 0.72, -1, 1);
    }
    return buffer;
  }

  /** 4 秒无缝循环温润冬夜风声缓冲区（Voss-McCartney 近似粉棕噪声 + 首尾 200ms 交叉淡化） */
  private createSeamlessWindBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(256, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let brown = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      brown = (brown + 0.035 * white) / 1.035;
      data[i] = clamp((b0 + b1 + b2 + brown * 1.6) * 0.78, -1, 1);
    }
    // 首尾 200ms 余弦交叉淡化确保 loop 绝对无接缝咔哒声
    const fadeLen = Math.min(Math.floor(ctx.sampleRate * 0.2), Math.floor(length / 4));
    for (let i = 0; i < fadeLen; i++) {
      const ratio = i / fadeLen;
      const fadeIn = 0.5 - 0.5 * Math.cos(Math.PI * ratio);
      const fadeOut = 1 - fadeIn;
      const tailIdx = length - fadeLen + i;
      data[i] = data[i] * fadeIn + data[tailIdx] * fadeOut;
    }
    return buffer;
  }

  /** 懒启动常驻低开销双通道冬夜风声滤波管线 */
  private ensureWindPipeline(ctx: AudioContext): WindPipeline | null {
    if (this.windPipeline) return this.windPipeline;
    if (!this.masterGain || !this.windNoiseBuffer) return null;

    const busGain = ctx.createGain();
    busGain.gain.value = 0;
    busGain.connect(this.masterGain);

    // 底层宽广雪夜低频夜风
    const bedSource = ctx.createBufferSource();
    bedSource.buffer = this.windNoiseBuffer;
    bedSource.loop = true;

    const bedFilter = ctx.createBiquadFilter();
    bedFilter.type = 'lowpass';
    bedFilter.frequency.value = 240;
    bedFilter.Q.value = 0.72;

    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.78;

    bedSource.connect(bedFilter);
    bedFilter.connect(bedGain);
    bedGain.connect(busGain);

    // 高层立体阵风呜咽共振带通
    const gustSource = ctx.createBufferSource();
    gustSource.buffer = this.windNoiseBuffer;
    gustSource.loop = true;
    gustSource.playbackRate.value = 0.91;

    const gustFilter = ctx.createBiquadFilter();
    gustFilter.type = 'bandpass';
    gustFilter.frequency.value = 460;
    gustFilter.Q.value = 2.8;

    const gustGain = ctx.createGain();
    gustGain.gain.value = 0.16;

    gustSource.connect(gustFilter);
    gustFilter.connect(gustGain);
    gustGain.connect(busGain);

    bedSource.start(ctx.currentTime);
    gustSource.start(ctx.currentTime, 1.35);

    this.windPipeline = {
      bedSource,
      bedFilter,
      bedGain,
      gustSource,
      gustFilter,
      gustGain,
      busGain,
    };
    return this.windPipeline;
  }

  private fadeWindToZero(): void {
    this.windTargetGain = 0;
    this.windWasAudible = false;
    if (this.windPipeline && this.ctx) {
      const now = this.ctx.currentTime;
      // timeConstant = 0.08s => ~240ms 平滑淡出至静默
      this.windPipeline.busGain.gain.setTargetAtTime(0, now, 0.08);
    }
  }

  private destroyWindPipeline(): void {
    if (!this.windPipeline) return;
    try {
      this.windPipeline.bedSource.stop();
      this.windPipeline.gustSource.stop();
      this.windPipeline.bedSource.disconnect();
      this.windPipeline.gustSource.disconnect();
      this.windPipeline.busGain.disconnect();
    } catch {
      // 忽略已停止异常
    }
    this.windPipeline = null;
  }

  // ==========================================================================
  // 全局电源、音量、暂停与 7 项分项开关 API
  // ==========================================================================

  public unlock(): void {
    if (!this.soundEnabled || this.paused) return;
    const ctx = this.ensureContext();
    if (ctx && this.channels.wind && this.lastContext) {
      this.applyWindAudioNodes(ctx, this.windTargetGain, this.windCutoffHz, this.lastWindStrength);
    }
  }

  /**
   * 全局音效总开关与主音量设置。
   * 保留 3 参数兼容签名 `(soundEnabled, musicBoxEnabled, volume)`，
   * 第二参数 `musicBoxEnabled` 已按用户要求彻底忽略，不再播放任何背景音乐。
   */
  public setSettings(soundEnabled: boolean, musicBoxEnabled: boolean, volume: number): void;
  public setSettings(soundEnabled: boolean, volume: number): void;
  public setSettings(soundEnabled: boolean, arg2: boolean | number, arg3?: number): void {
    this.soundEnabled = Boolean(soundEnabled);
    const nextVolume = typeof arg2 === 'number' ? arg2 : typeof arg3 === 'number' ? arg3 : this.volume;
    this.volume = clamp01(nextVolume, this.volume);

    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
    }

    if (!this.soundEnabled) {
      this.fadeWindToZero();
    }
  }

  public setPaused(paused: boolean): void {
    const next = Boolean(paused);
    if (this.paused === next) return;
    this.paused = next;

    if (next) {
      this.fadeWindToZero();
      this.windCurrentGain = 0;
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    } else if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setChannelToggles(patch: Partial<SoundChannelToggles>): void {
    if (!patch || typeof patch !== 'object') return;
    for (const key of SOUND_CHANNEL_KEYS) {
      if (typeof patch[key] === 'boolean') {
        this.channels[key] = patch[key]!;
      }
    }
    if (!this.channels.wind) {
      this.fadeWindToZero();
    }
  }

  public getChannelToggles(): SoundChannelToggles {
    return { ...this.channels };
  }

  public setChannelEnabled(key: SoundChannelKey, enabled: boolean): void {
    if (!SOUND_CHANNEL_KEYS.includes(key)) return;
    this.channels[key] = Boolean(enabled);
    if (key === 'wind' && !this.channels.wind) {
      this.fadeWindToZero();
    }
  }

  /** 在控制面板点击试听按钮时立即播放该声道代表音效（风声播 1.25s 独立阵风样本） */
  public previewChannel(key: SoundChannelKey): void {
    if (this.paused || !this.soundEnabled) return;
    this.ensureContext();

    switch (key) {
      case 'wind':
        this.playWindPreviewBurst();
        break;
      case 'bells':
        this.playBellInternal(0.76, 1.04, true, true);
        this.schedulePreviewTimer(() => {
          this.playBellInternal(0.56, 1.26, true, true);
        }, 165);
        break;
      case 'treeRustle':
        this.playTreeRustleInternal(0.82, true, true);
        break;
      case 'sleighReindeer':
        this.playSleighReindeerInternal('launch', 0.8, true, true);
        this.schedulePreviewTimer(() => {
          this.playSleighReindeerInternal('hohoho', 0.82, true, true);
        }, 360);
        break;
      case 'snowCrunch':
        this.playSnowShatterInternal(0.82, true, true);
        this.schedulePreviewTimer(() => {
          this.playIcicleBreakInternal(true, true);
        }, 210);
        break;
      case 'snowballThrow':
        this.playSnowballThrowInternal(true, true);
        this.schedulePreviewTimer(() => {
          this.playSnowballHitInternal(true, true);
        }, 170);
        break;
      case 'festiveEvents':
        this.playPlowHornInternal(true);
        this.schedulePreviewTimer(() => {
          this.playGiftImpactInternal(true, true);
        }, 280);
        break;
    }
  }

  /**
   * 每帧/定期场景感知环境音频更新：
   *  1. 严格随 `windStrength` 和 `snowing` 调制常驻冬夜风声增益与截止频率；
   *  2. 当场景存在圣诞树且风力较大（|windStrength| >= 40）时偶发松针摇曳轻响；
   *  3. 当场景存在铃铛/彩灯/窗饰且风力较大（|windStrength| >= 35）时偶发极轻柔远景风铃；
   *  4. 仅在雪橇飞过夜空（sleighActive）时按进程协调驯鹿串铃与圣诞老人欢笑（与外部调用自动去重）。
   */
  public updateAmbient(dt: number, ctx: SceneAmbientAudioContext): void {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.25);
    this.ambientTimeSec += safeDt;

    const cleanCtx: SceneAmbientAudioContext = {
      snowing: Boolean(ctx.snowing),
      windStrength: clamp(Number.isFinite(ctx.windStrength) ? ctx.windStrength : 0, -100, 100),
      treeCount: Math.max(0, Math.floor(Number.isFinite(ctx.treeCount) ? ctx.treeCount : 0)),
      bellDecorCount: Math.max(0, Math.floor(Number.isFinite(ctx.bellDecorCount) ? ctx.bellDecorCount : 0)),
      sleighActive: Boolean(ctx.sleighActive),
      sleighProgress: clamp(Number.isFinite(ctx.sleighProgress) ? ctx.sleighProgress : 0, 0, 1),
    };
    this.lastContext = cleanCtx;
    this.lastWindStrength = cleanCtx.windStrength;

    const absWind = Math.abs(cleanCtx.windStrength);
    const windNorm = clamp01(absWind / 100, 0);

    // 1. 持续冬夜风声目标增益与滤波频率调制
    const windAllowed = this.soundEnabled && !this.paused && this.channels.wind;
    if (!windAllowed) {
      this.windTargetGain = 0;
      this.windCutoffHz = 210;
    } else {
      // 双频缓慢阵风呼吸包络，模拟真实雪夜阵风起伏
      const gustWave =
        0.5 +
        0.5 *
          Math.sin(this.ambientTimeSec * 0.43 + 0.4) *
          Math.cos(this.ambientTimeSec * 0.19 - 0.3);
      const gustMult = 0.82 + gustWave * 0.34;
      const baseSnowBreath = cleanCtx.snowing ? 0.032 : windNorm > 0.02 ? 0.012 : 0;
      const dynamicWind = Math.pow(windNorm, 1.12) * 0.195;
      this.windTargetGain = clamp((baseSnowBreath + dynamicWind) * gustMult, 0, 0.28);
      this.windCutoffHz = Math.round(200 + windNorm * 560 + gustWave * (40 + windNorm * 140));
    }

    // 一阶指数平滑（约 250ms 响应，静音/关开关平滑淡出至 0）
    const smoothAlpha = safeDt > 0 ? 1 - Math.exp(-safeDt / 0.11) : 1;
    this.windCurrentGain += (this.windTargetGain - this.windCurrentGain) * smoothAlpha;
    if (this.windTargetGain === 0 && this.windCurrentGain < 0.0005) {
      this.windCurrentGain = 0;
    }

    const windNowAudible = windAllowed && this.windTargetGain > 0.015;
    if (windNowAudible && !this.windWasAudible) {
      this.triggerCounts.wind++;
    }
    this.windWasAudible = windNowAudible;

    if (this.ctx && this.ctx.state === 'running') {
      this.applyWindAudioNodes(this.ctx, this.windTargetGain, this.windCutoffHz, cleanCtx.windStrength);
    }

    if (!this.soundEnabled || this.paused) {
      this.prevSleighActive = cleanCtx.sleighActive;
      return;
    }

    // 2. 场景有圣诞树且风力 >= 40：周期偶发柔和松针摇曳沙沙声
    if (this.channels.treeRustle && cleanCtx.treeCount > 0 && absWind >= 40) {
      const rateScale = 0.8 + windNorm * 0.75 + Math.min(3, cleanCtx.treeCount - 1) * 0.12;
      this.nextTreeRustleCooldown -= safeDt * rateScale;
      if (this.nextTreeRustleCooldown <= 0) {
        const rustleIntensity = clamp(0.24 + (windNorm - 0.35) * 0.42, 0.22, 0.56);
        this.playTreeRustleInternal(rustleIntensity, true, false);
        this.nextTreeRustleCooldown = 5.2 + Math.random() * 5.8;
      }
    } else {
      // 无树或微风时保持适度等待，避免风刚起就瞬间堆响
      this.nextTreeRustleCooldown = Math.max(this.nextTreeRustleCooldown, 1.4);
    }

    // 3. 场景有彩灯/铃铛/窗饰且风力 >= 35：偶发极轻柔远景风铃微响
    if (this.channels.bells && cleanCtx.bellDecorCount > 0 && absWind >= 35) {
      const bellRate = 0.75 + windNorm * 0.65 + Math.min(4, cleanCtx.bellDecorCount - 1) * 0.08;
      this.nextAmbientBellCooldown -= safeDt * bellRate;
      if (this.nextAmbientBellCooldown <= 0) {
        const intensity = clamp(0.16 + windNorm * 0.16, 0.15, 0.32);
        const pitch = 1.1 + Math.random() * 0.28;
        this.playBellInternal(intensity, pitch, true, false);
        this.nextAmbientBellCooldown = 6.5 + Math.random() * 7.0;
      }
    } else {
      this.nextAmbientBellCooldown = Math.max(this.nextAmbientBellCooldown, 1.8);
    }

    // 4. 圣诞老人雪橇飞过夜空（仅在 sleighActive 时响应，自动与外部主动触发去重）
    if (cleanCtx.sleighActive) {
      if (!this.prevSleighActive) {
        this.sleighHohohoPlayedInPass = false;
      }
      if (this.channels.sleighReindeer) {
        const nowWall = nowMs();
        if (
          !this.prevSleighActive &&
          this.ambientTimeSec - this.lastSleighLaunchSimSec > 1.2 &&
          nowWall - this.lastSleighLaunchAt > 650
        ) {
          this.playSleighReindeerInternal('launch', 0.76, true, false);
        } else if (
          cleanCtx.sleighProgress >= 0.26 &&
          cleanCtx.sleighProgress <= 0.78 &&
          this.ambientTimeSec - this.lastSleighCruiseSimSec > 1.55 &&
          nowWall - this.lastSleighCruiseAt > 700
        ) {
          this.playSleighReindeerInternal('cruise', 0.64, true, false);
        }

        if (
          !this.sleighHohohoPlayedInPass &&
          cleanCtx.sleighProgress >= 0.44 &&
          cleanCtx.sleighProgress <= 0.72 &&
          this.ambientTimeSec - this.lastSleighHohohoSimSec > 2.4 &&
          nowWall - this.lastSleighHohohoAt > 900
        ) {
          this.sleighHohohoPlayedInPass = true;
          this.playSleighReindeerInternal('hohoho', 0.78, true, false);
        }
      }
    } else if (this.prevSleighActive) {
      this.sleighHohohoPlayedInPass = false;
    }

    this.prevSleighActive = cleanCtx.sleighActive;
  }

  private applyWindAudioNodes(
    ctx: AudioContext,
    targetGain: number,
    cutoffHz: number,
    windStrength: number
  ): void {
    if (targetGain <= 0.0005 && !this.windPipeline) return;
    const pipe = this.ensureWindPipeline(ctx);
    if (!pipe) return;

    const now = ctx.currentTime;
    const windNorm = clamp01(Math.abs(windStrength) / 100, 0);
    const tc = targetGain === 0 ? 0.08 : 0.14;

    pipe.busGain.gain.setTargetAtTime(targetGain, now, tc);
    pipe.bedFilter.frequency.setTargetAtTime(cutoffHz, now, 0.16);

    // 阵风呜咽共振仅在中大风时自然浮现，微风时几乎静默避免尖啸
    const gustFreq = 320 + windNorm * 680 + Math.sin(this.ambientTimeSec * 0.62) * (60 + windNorm * 90);
    const gustLevel = windNorm > 0.25 ? clamp((windNorm - 0.25) * 0.42, 0, 0.34) : 0.02;
    pipe.gustFilter.frequency.setTargetAtTime(clamp(gustFreq, 240, 1250), now, 0.18);
    pipe.gustFilter.Q.setTargetAtTime(2.4 + windNorm * 1.6, now, 0.2);
    pipe.gustGain.gain.setTargetAtTime(gustLevel, now, 0.18);
  }

  /** 返回当前环境风声增益、7 项开关状态与全部音效触发计数（便于单元测试精准断言） */
  public getAmbientDebugState(): AmbientDebugState {
    return {
      soundEnabled: this.soundEnabled,
      paused: this.paused,
      masterVolume: this.volume,
      windTargetGain: this.windTargetGain,
      windCurrentGain: this.windCurrentGain,
      windCutoffHz: this.windCutoffHz,
      windStrength: this.lastWindStrength,
      channels: { ...this.channels },
      triggerCounts: { ...this.triggerCounts },
      eventCounts: { ...this.eventCounts },
      lastContext: this.lastContext ? { ...this.lastContext } : null,
    };
  }

  public dispose(): void {
    for (const timer of this.previewTimers) {
      globalThis.clearTimeout(timer);
    }
    this.previewTimers.clear();
    this.destroyWindPipeline();
    this.windTargetGain = 0;
    this.windCurrentGain = 0;
    this.windWasAudible = false;

    if (this.ctx && typeof this.ctx.close === 'function') {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.noiseBuffer = null;
      this.crispNoiseBuffer = null;
      this.windNoiseBuffer = null;
    }
  }

  // ==========================================================================
  // 7 大场景感知拟音公开触发方法
  // ==========================================================================

  /** 1. 冬夜风声试听（1.25s 起落阵风样本，不依赖当前场景风力） */
  private playWindPreviewBurst(): void {
    this.triggerCounts.wind++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.windNoiseBuffer) return;

    const t = ctx.currentTime;
    const dur = 1.25;

    const src = ctx.createBufferSource();
    src.buffer = this.windNoiseBuffer;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(240, t);
    lp.frequency.exponentialRampToValueAtTime(760, t + 0.52);
    lp.frequency.exponentialRampToValueAtTime(260, t + dur);
    lp.Q.value = 0.9;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(380, t);
    bp.frequency.exponentialRampToValueAtTime(920, t + 0.55);
    bp.frequency.exponentialRampToValueAtTime(420, t + dur);
    bp.Q.value = 3.0;

    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.78;
    const gustGain = ctx.createGain();
    gustGain.gain.value = 0.26;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.24, t + 0.36);
    env.gain.setValueAtTime(0.22, t + 0.72);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(lp);
    lp.connect(bedGain);
    bedGain.connect(env);

    src.connect(bp);
    bp.connect(gustGain);
    gustGain.connect(env);

    env.connect(this.masterGain);
    src.start(t, Math.random() * 2.0);
    src.stop(t + dur + 0.05);
  }

  /** 2. 清脆圣诞金属铃铛声（受 channels.bells 门控，带柔和双音颤振与泛音） */
  public playBell(intensity = 0.7, pitchScale = 1.0): void {
    this.playBellInternal(intensity, pitchScale, false, false);
  }

  private playBellInternal(
    intensity: number,
    pitchScale: number,
    bypassThrottle: boolean,
    bypassChannelGate: boolean
  ): void {
    if (!this.soundEnabled || this.paused) return;
    if (!bypassChannelGate && !this.channels.bells) return;

    const now = nowMs();
    if (!bypassThrottle && now - this.lastBellAt < 95) return;
    this.lastBellAt = now;

    this.triggerCounts.bells++;
    this.eventCounts.bell++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const t = ctx.currentTime;
    const baseFreq = (1180 + Math.random() * 140) * pitchScale;
    const harmonics = [1.0, 1.004, 2.02, 2.76, 4.12];
    const gains = [0.22, 0.09, 0.13, 0.085, 0.036];
    const amp = clamp(intensity, 0.12, 1);

    harmonics.forEach((ratio, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx <= 1 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(baseFreq * ratio, t);

      const peak = gains[idx] * amp;
      const decay = idx <= 1 ? 1.15 : 0.46 / (idx * 0.55 + 0.5);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);

      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + decay + 0.02);
    });
  }

  /** 3. 圣诞树摇曳声（双层松针沙沙滤波噪声 + 轻雪滑落颗粒，受 channels.treeRustle 门控） */
  public playTreeRustle(intensity = 0.7): void {
    this.playTreeRustleInternal(intensity, false, false);
  }

  private playTreeRustleInternal(
    intensity: number,
    bypassThrottle: boolean,
    bypassChannelGate: boolean
  ): void {
    if (!this.soundEnabled || this.paused) return;
    if (!bypassChannelGate && !this.channels.treeRustle) return;

    const now = nowMs();
    if (!bypassThrottle && now - this.lastTreeRustleAt < 160) return;
    this.lastTreeRustleAt = now;

    this.triggerCounts.treeRustle++;
    this.eventCounts.treeRustle++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer || !this.crispNoiseBuffer) return;

    const t = ctx.currentTime;
    const amp = clamp(intensity, 0.15, 1);

    // 层 A：高频松针两段晃动沙沙声（主摇摆 + 余摆）
    const sways = [
      { offset: 0, dur: 0.42, gain: 0.13 * amp, fStart: 2700, fEnd: 1750 },
      { offset: 0.24, dur: 0.34, gain: 0.085 * amp, fStart: 2250, fEnd: 1450 },
    ];
    for (const s of sways) {
      const st = t + s.offset;
      const src = ctx.createBufferSource();
      src.buffer = this.crispNoiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(980, st);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(s.fStart + Math.random() * 280, st);
      bp.frequency.exponentialRampToValueAtTime(s.fEnd, st + s.dur);
      bp.Q.value = 1.35;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(s.gain, st + 0.07);
      g.gain.exponentialRampToValueAtTime(0.0001, st + s.dur);

      src.connect(hp);
      hp.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(st, Math.random() * 0.3, s.dur + 0.04);
    }

    // 层 B：枝条柔和弹性中低频衬底
    const branchSrc = ctx.createBufferSource();
    branchSrc.buffer = this.noiseBuffer;
    const branchFilter = ctx.createBiquadFilter();
    branchFilter.type = 'bandpass';
    branchFilter.frequency.setValueAtTime(520 + Math.random() * 140, t);
    branchFilter.Q.value = 2.0;
    const branchGain = ctx.createGain();
    branchGain.gain.setValueAtTime(0.0001, t);
    branchGain.gain.linearRampToValueAtTime(0.065 * amp, t + 0.05);
    branchGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);

    branchSrc.connect(branchFilter);
    branchFilter.connect(branchGain);
    branchGain.connect(this.masterGain);
    branchSrc.start(t, Math.random() * 0.5, 0.36);

    // 层 C：松针上轻雪簌簌滑落的细腻雪粉微粒
    const flakeCount = amp > 0.5 ? 4 : 2;
    for (let i = 0; i < flakeCount; i++) {
      const st = t + 0.07 + i * 0.075 + Math.random() * 0.035;
      const fSrc = ctx.createBufferSource();
      fSrc.buffer = this.crispNoiseBuffer;
      const fBp = ctx.createBiquadFilter();
      fBp.type = 'bandpass';
      fBp.frequency.setValueAtTime(3600 + Math.random() * 1500, st);
      fBp.Q.value = 2.6;
      const fGain = ctx.createGain();
      fGain.gain.setValueAtTime(0.0001, st);
      fGain.gain.linearRampToValueAtTime(0.045 * amp, st + 0.012);
      fGain.gain.exponentialRampToValueAtTime(0.0001, st + 0.072);

      fSrc.connect(fBp);
      fBp.connect(fGain);
      fGain.connect(this.masterGain);
      fSrc.start(st, Math.random() * 0.4, 0.09);
    }
  }

  /**
   * 4. 圣诞老人驾驭与麋鹿声（受 channels.sleighReindeer 门控）：
   *  - 'launch'：雪橇串铃急摇 + 奔腾蹄踏节奏 + 高空破风起飞
   *  - 'cruise'：律动串铃轻摇 + 轻快雪空蹄踏 + 淡淡高空气流
   *  - 'hohoho'：温暖共振峰合成低沉三节“Ho-Ho-Ho”欢笑 + 轻盈银铃尾韵
   */
  public playSleighReindeer(
    phase: SleighReindeerPhase = 'cruise',
    intensity = 0.8
  ): void {
    this.playSleighReindeerInternal(phase, intensity, false, false);
  }

  private playSleighReindeerInternal(
    phase: SleighReindeerPhase,
    intensity: number,
    bypassThrottle: boolean,
    bypassChannelGate: boolean
  ): void {
    if (!this.soundEnabled || this.paused) return;
    if (!bypassChannelGate && !this.channels.sleighReindeer) return;

    const now = nowMs();
    if (phase === 'launch') {
      if (!bypassThrottle && now - this.lastSleighLaunchAt < 500) return;
      this.lastSleighLaunchAt = now;
      this.lastSleighLaunchSimSec = this.ambientTimeSec;
      this.eventCounts.sleighLaunch++;
    } else if (phase === 'cruise') {
      if (!bypassThrottle && now - this.lastSleighCruiseAt < 320) return;
      this.lastSleighCruiseAt = now;
      this.lastSleighCruiseSimSec = this.ambientTimeSec;
      this.eventCounts.sleighCruise++;
    } else {
      if (!bypassThrottle && now - this.lastSleighHohohoAt < 700) return;
      this.lastSleighHohohoAt = now;
      this.lastSleighHohohoSimSec = this.ambientTimeSec;
      this.eventCounts.sleighHohoho++;
    }
    this.triggerCounts.sleighReindeer++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const t = ctx.currentTime;
    const amp = clamp(intensity, 0.15, 1);

    if (phase === 'hohoho') {
      this.synthSantaHohoho(ctx, t, amp);
      return;
    }

    const isLaunch = phase === 'launch';
    // 1. 雪橇串铃（Sleigh Bells 高频多铜铃摇响）
    const jingleOffsets = isLaunch
      ? [0, 0.055, 0.11, 0.18, 0.25, 0.34, 0.44]
      : [0, 0.09, 0.18, 0.31, 0.41];
    jingleOffsets.forEach((off, idx) => {
      const accent = idx % 2 === 0 ? 1.0 : 0.72;
      this.synthSleighBellShake(ctx, t + off, amp * accent * (isLaunch ? 0.95 : 0.78));
    });

    // 2. 驯鹿奔腾蹄踏节奏（da-da-da-DUM / da-DUM）
    const hoofPattern = isLaunch
      ? [
          { off: 0.02, weight: 0.72 },
          { off: 0.12, weight: 0.85 },
          { off: 0.21, weight: 0.68 },
          { off: 0.33, weight: 1.0 },
        ]
      : [
          { off: 0.04, weight: 0.65 },
          { off: 0.17, weight: 0.85 },
          { off: 0.34, weight: 0.72 },
        ];
    for (const h of hoofPattern) {
      this.synthReindeerHoof(ctx, t + h.off, amp * h.weight);
    }

    // 3. 高空掠风滑翔气流
    if (this.noiseBuffer) {
      const airDur = isLaunch ? 0.65 : 0.48;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(isLaunch ? 680 : 540, t);
      bp.frequency.exponentialRampToValueAtTime(isLaunch ? 1480 : 980, t + airDur * 0.45);
      bp.frequency.exponentialRampToValueAtTime(480, t + airDur);
      bp.Q.value = 1.6;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime((isLaunch ? 0.1 : 0.055) * amp, t + airDur * 0.35);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + airDur);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.masterGain);
      src.start(t, Math.random() * 0.4, airDur + 0.04);
    }
  }

  /** 单次高频雪橇串铃摇动（多颗小铜铃非谐高频闪烁） */
  private synthSleighBellShake(ctx: AudioContext, startTime: number, amp: number): void {
    if (!this.masterGain) return;
    const bellFreqs = [2350, 3120, 3980, 4860];
    bellFreqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const detune = (Math.random() - 0.5) * 90;
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f + detune, startTime);

      const peak = (idx === 0 ? 0.055 : 0.036 / (idx * 0.55 + 0.5)) * amp;
      const decay = 0.095 + Math.random() * 0.065;
      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(peak, startTime + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + decay);

      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(startTime);
      osc.stop(startTime + decay + 0.015);
    });
  }

  /** 轻快麋鹿蹄踏节奏脉冲 */
  private synthReindeerHoof(ctx: AudioContext, startTime: number, amp: number): void {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(155 + Math.random() * 20, startTime);
    osc.frequency.exponentialRampToValueAtTime(64, startTime + 0.07);

    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(0.11 * amp, startTime + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.085);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + 0.1);

    if (this.crispNoiseBuffer) {
      const n = ctx.createBufferSource();
      n.buffer = this.crispNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1650 + Math.random() * 350, startTime);
      bp.Q.value = 1.8;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, startTime);
      ng.gain.linearRampToValueAtTime(0.035 * amp, startTime + 0.006);
      ng.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.048);

      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.masterGain);
      n.start(startTime, Math.random() * 0.3, 0.06);
    }
  }

  /** 温暖低沉的三节共振峰圣诞老人 “Ho-Ho-Ho” 欢笑韵律 */
  private synthSantaHohoho(ctx: AudioContext, startTime: number, amp: number): void {
    if (!this.masterGain) return;
    const syllables = [
      { off: 0.0, pitch: 152, endPitch: 138, dur: 0.185, weight: 0.9 },
      { off: 0.23, pitch: 138, endPitch: 124, dur: 0.185, weight: 0.96 },
      { off: 0.46, pitch: 126, endPitch: 112, dur: 0.25, weight: 1.0 },
    ];

    for (const s of syllables) {
      const st = startTime + s.off;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(s.pitch, st);
      osc.frequency.exponentialRampToValueAtTime(s.endPitch, st + s.dur);

      // 柔和笑意微颤音
      const vib = ctx.createOscillator();
      const vibGain = ctx.createGain();
      vib.type = 'sine';
      vib.frequency.setValueAtTime(5.6, st);
      vibGain.gain.setValueAtTime(2.8, st);
      vib.connect(vibGain);
      vibGain.connect(osc.frequency);

      // 双并联共振峰模拟温暖元音 /o/（F1 ≈ 470Hz, F2 ≈ 860Hz）
      const f1 = ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(470, st);
      f1.Q.value = 4.2;

      const f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.setValueAtTime(860, st);
      f2.Q.value = 5.0;

      const f1Gain = ctx.createGain();
      f1Gain.gain.value = 0.82;
      const f2Gain = ctx.createGain();
      f2Gain.gain.value = 0.36;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, st);
      env.gain.linearRampToValueAtTime(0.145 * amp * s.weight, st + 0.032);
      env.gain.setValueAtTime(0.125 * amp * s.weight, st + s.dur * 0.55);
      env.gain.exponentialRampToValueAtTime(0.0001, st + s.dur);

      osc.connect(f1);
      f1.connect(f1Gain);
      f1Gain.connect(env);

      osc.connect(f2);
      f2.connect(f2Gain);
      f2Gain.connect(env);

      env.connect(this.masterGain);

      osc.start(st);
      vib.start(st);
      osc.stop(st + s.dur + 0.025);
      vib.stop(st + s.dur + 0.025);

      // 开头 35ms 柔和 "H" 呼气气声前导
      if (this.noiseBuffer) {
        const breath = ctx.createBufferSource();
        breath.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1050, st);
        bp.Q.value = 1.6;
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.0001, st);
        bg.gain.linearRampToValueAtTime(0.036 * amp * s.weight, st + 0.014);
        bg.gain.exponentialRampToValueAtTime(0.0001, st + 0.048);

        breath.connect(bp);
        bp.connect(bg);
        bg.connect(this.masterGain);
        breath.start(st, Math.random() * 0.5, 0.06);
      }
    }

    // 欢笑末尾叠加两颗温柔远景银铃余韵
    this.synthSleighBellShake(ctx, startTime + 0.56, amp * 0.55);
    this.synthSleighBellShake(ctx, startTime + 0.68, amp * 0.38);
  }

  /** 5a. 滚雪球搓雪沙沙声（受 channels.snowCrunch 门控） */
  public playSnowRoll(): void {
    if (!this.soundEnabled || this.paused || !this.channels.snowCrunch) return;
    const now = nowMs();
    if (now - this.lastSnowRollAt < 130) return;
    this.lastSnowRollAt = now;

    this.triggerCounts.snowCrunch++;
    this.eventCounts.snowRoll++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;

    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900 + Math.random() * 400, t);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.11, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(t, Math.random() * 0.4, 0.16);
  }

  /** 5b. 雪碎声（窗口雪崩、雪块落地、雪人摔碎的饱满松脆压碎扑簌声，受 channels.snowCrunch 门控） */
  public playSnowShatter(intensity = 0.8): void {
    this.playSnowShatterInternal(intensity, false, false);
  }

  private playSnowShatterInternal(
    intensity: number,
    bypassThrottle: boolean,
    bypassChannelGate: boolean
  ): void {
    if (!this.soundEnabled || this.paused) return;
    if (!bypassChannelGate && !this.channels.snowCrunch) return;

    const now = nowMs();
    if (!bypassThrottle && now - this.lastSnowShatterAt < 85) return;
    this.lastSnowShatterAt = now;

    this.triggerCounts.snowCrunch++;
    this.eventCounts.snowShatter++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer || !this.crispNoiseBuffer) return;

    const t = ctx.currentTime;
    const amp = clamp(intensity, 0.2, 1);

    // 1. 厚雪砸地柔和钝噗低频
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(120 + Math.random() * 20, t);
    thud.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    thudGain.gain.setValueAtTime(0.0001, t);
    thudGain.gain.linearRampToValueAtTime(0.16 * amp, t + 0.01);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    thud.connect(thudGain);
    thudGain.connect(this.masterGain);
    thud.start(t);
    thud.stop(t + 0.18);

    // 2. 主雪团松脆压碎中高频突发扑簌噪声
    const crush = ctx.createBufferSource();
    crush.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450 + Math.random() * 260, t);
    bp.frequency.exponentialRampToValueAtTime(640, t + 0.26);
    bp.Q.value = 1.15;
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.0001, t);
    cGain.gain.linearRampToValueAtTime(0.19 * amp, t + 0.018);
    cGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    crush.connect(bp);
    bp.connect(cGain);
    cGain.connect(this.masterGain);
    crush.start(t, Math.random() * 0.4, 0.31);

    // 3. 错落飞散的细雪块扑簌颗粒余响
    const crumbCount = amp > 0.55 ? 4 : 2;
    for (let i = 0; i < crumbCount; i++) {
      const st = t + 0.045 + i * 0.042 + Math.random() * 0.025;
      const src = ctx.createBufferSource();
      src.buffer = this.crispNoiseBuffer;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(2100 + Math.random() * 1400, st);
      f.Q.value = 1.9;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(0.075 * amp * (1 - i * 0.14), st + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.085);

      src.connect(f);
      f.connect(g);
      g.connect(this.masterGain);
      src.start(st, Math.random() * 0.3, 0.1);
    }
  }

  /** 5c. 冰凌高脆碎裂声（受 channels.snowCrunch 门控） */
  public playIcicleBreak(): void {
    this.playIcicleBreakInternal(false, false);
  }

  private playIcicleBreakInternal(
    bypassThrottle: boolean,
    bypassChannelGate: boolean
  ): void {
    if (!this.soundEnabled || this.paused) return;
    if (!bypassChannelGate && !this.channels.snowCrunch) return;

    const now = nowMs();
    if (!bypassThrottle && now - this.lastIcicleBreakAt < 80) return;
    this.lastIcicleBreakAt = now;

    this.triggerCounts.snowCrunch++;
    this.eventCounts.icicleBreak++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const t = ctx.currentTime;

    // 1. 极短清脆断裂咔嚓瞬态
    if (this.crispNoiseBuffer) {
      const snap = ctx.createBufferSource();
      snap.buffer = this.crispNoiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(3000, t);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, t);
      sg.gain.linearRampToValueAtTime(0.11, t + 0.004);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
      snap.connect(hp);
      hp.connect(sg);
      sg.connect(this.masterGain);
      snap.start(t, Math.random() * 0.2, 0.045);
    }

    // 2. 晶莹冰晶碎片高频非谐叮铃散落
    const shards = [2680, 3490, 4420, 5260];
    shards.forEach((freq, idx) => {
      const st = t + idx * 0.024 + Math.random() * 0.012;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq + (Math.random() - 0.5) * 180, st);

      const decay = 0.14 + Math.random() * 0.09;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(0.068 * (1 - idx * 0.14), st + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, st + decay);

      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(st);
      osc.stop(st + decay + 0.02);
    });
  }

  /** 5d. 雪人放置或跳跃的可爱弹出音（受 channels.snowCrunch 门控） */
  public playSnowmanPop(): void {
    if (!this.soundEnabled || this.paused || !this.channels.snowCrunch) return;
    this.triggerCounts.snowCrunch++;
    this.eventCounts.snowmanPop++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, t);
    osc.frequency.exponentialRampToValueAtTime(680, t + 0.11);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.18, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  /** 6a. 扔雪球空气破空「咻」声（受 channels.snowballThrow 门控） */
  public playSnowballThrow(): void {
    this.playSnowballThrowInternal(false, false);
  }

  private playSnowballThrowInternal(
    bypassThrottle: boolean,
    bypassChannelGate: boolean
  ): void {
    if (!this.soundEnabled || this.paused) return;
    if (!bypassChannelGate && !this.channels.snowballThrow) return;

    const now = nowMs();
    if (!bypassThrottle && now - this.lastSnowballThrowAt < 70) return;
    this.lastSnowballThrowAt = now;

    this.triggerCounts.snowballThrow++;
    this.eventCounts.snowballThrow++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const t = ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.14;

    // 柔和下扫破空风声
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1880 * jitter, t);
      bp.frequency.exponentialRampToValueAtTime(580 * jitter, t + 0.14);
      bp.Q.value = 2.3;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.15, t + 0.028);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(t, Math.random() * 0.4, 0.17);
    }

    // 轻巧气流滑音增强「咻」的方向动感
    const whoosh = ctx.createOscillator();
    const wGain = ctx.createGain();
    whoosh.type = 'sine';
    whoosh.frequency.setValueAtTime(780 * jitter, t);
    whoosh.frequency.exponentialRampToValueAtTime(300 * jitter, t + 0.11);
    wGain.gain.setValueAtTime(0.0001, t);
    wGain.gain.linearRampToValueAtTime(0.06, t + 0.018);
    wGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    whoosh.connect(wGain);
    wGain.connect(this.masterGain);
    whoosh.start(t);
    whoosh.stop(t + 0.13);
  }

  /** 6b. 雪球命中目标「噗哧」爆散声（受 channels.snowballThrow 门控） */
  public playSnowballHit(): void {
    this.playSnowballHitInternal(false, false);
  }

  private playSnowballHitInternal(
    bypassThrottle: boolean,
    bypassChannelGate: boolean
  ): void {
    if (!this.soundEnabled || this.paused) return;
    if (!bypassChannelGate && !this.channels.snowballThrow) return;

    const now = nowMs();
    if (!bypassThrottle && now - this.lastSnowballHitAt < 65) return;
    this.lastSnowballHitAt = now;

    this.triggerCounts.snowballThrow++;
    this.eventCounts.snowballHit++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const t = ctx.currentTime;

    // 软弹低中频砸中「噗」声
    const pop = ctx.createOscillator();
    const popGain = ctx.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(195 + Math.random() * 25, t);
    pop.frequency.exponentialRampToValueAtTime(66, t + 0.095);
    popGain.gain.setValueAtTime(0.0001, t);
    popGain.gain.linearRampToValueAtTime(0.16, t + 0.008);
    popGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    pop.connect(popGain);
    popGain.connect(this.masterGain);
    pop.start(t);
    pop.stop(t + 0.12);

    // 蓬松雪粉炸开「哧」声
    if (this.noiseBuffer) {
      const puff = ctx.createBufferSource();
      puff.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1600 + Math.random() * 300, t);
      bp.frequency.exponentialRampToValueAtTime(680, t + 0.17);
      bp.Q.value = 1.1;
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.0001, t);
      pg.gain.linearRampToValueAtTime(0.17, t + 0.012);
      pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
      puff.connect(bp);
      bp.connect(pg);
      pg.connect(this.masterGain);
      puff.start(t, Math.random() * 0.4, 0.21);
    }
  }

  /** 6c. 圣诞伙伴互动轻音效（受 channels.snowballThrow 门控） */
  public playCompanionChirp(mood: CompanionChirpMood = 'happy'): void {
    if (!this.soundEnabled || this.paused || !this.channels.snowballThrow) return;
    const now = nowMs();
    if (now - this.lastChirpAt < 75) return;
    this.lastChirpAt = now;

    this.triggerCounts.snowballThrow++;
    this.eventCounts.companionChirp++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const t = ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;

    if (mood === 'throw') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(540 * jitter, t);
      osc.frequency.exponentialRampToValueAtTime(980 * jitter, t + 0.08);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.12);
      return;
    }

    if (mood === 'land') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(360 * jitter, t);
      osc.frequency.exponentialRampToValueAtTime(210 * jitter, t + 0.09);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.14);
      return;
    }

    const freqs = mood === 'build' ? [659.25, 880, 1046.5] : [740, 1046.5];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const st = t + idx * 0.05;
      osc.type = idx === freqs.length - 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f * jitter, st);
      osc.frequency.exponentialRampToValueAtTime(f * jitter * 1.04, st + 0.07);

      gain.gain.setValueAtTime(0.0001, st);
      gain.gain.linearRampToValueAtTime(0.095, st + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, st + 0.17);

      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(st);
      osc.stop(st + 0.19);
    });
  }

  /** 7a. 迷你圣诞铲雪车萌系双音汽笛（受 channels.festiveEvents 门控） */
  public playPlowHorn(): void {
    this.playPlowHornInternal(false);
  }

  private playPlowHornInternal(bypassChannelGate: boolean): void {
    if (!this.soundEnabled || this.paused) return;
    if (!bypassChannelGate && !this.channels.festiveEvents) return;

    this.triggerCounts.festiveEvents++;
    this.eventCounts.plowHorn++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const t = ctx.currentTime;
    // 圆润俏皮的复古迷你铲雪车双短鸣（C5 + E5 温暖柔和和弦汽笛）
    [0, 0.16].forEach((offset) => {
      [523.25, 659.25].forEach((freq) => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, t + offset);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1250, t + offset);

        gain.gain.setValueAtTime(0.0001, t + offset);
        gain.gain.linearRampToValueAtTime(0.068, t + offset + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + offset + 0.125);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.masterGain!);
        osc.start(t + offset);
        osc.stop(t + offset + 0.145);
      });
    });
  }

  /** 7b. 烟花绽放音效（受 channels.festiveEvents 门控） */
  public playFireworkBurst(): void {
    if (!this.soundEnabled || this.paused || !this.channels.festiveEvents) return;
    this.triggerCounts.festiveEvents++;
    this.eventCounts.fireworkBurst++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;

    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.28);
    oscGain.gain.setValueAtTime(0.24, t);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.32);

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600, t);
    filter.frequency.exponentialRampToValueAtTime(520, t + 0.55);
    filter.Q.value = 0.9;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, t);
    nGain.gain.linearRampToValueAtTime(0.22, t + 0.02);
    nGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);

    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.65);

    const sparkleNotes = [1568, 2093, 2637];
    sparkleNotes.forEach((f, i) => {
      const sp = ctx.createOscillator();
      const sg = ctx.createGain();
      const st = t + 0.04 + i * 0.045;
      sp.type = 'sine';
      sp.frequency.setValueAtTime(f + Math.random() * 120, st);
      sg.gain.setValueAtTime(0.0001, st);
      sg.gain.linearRampToValueAtTime(0.045, st + 0.01);
      sg.gain.exponentialRampToValueAtTime(0.0001, st + 0.22);
      sp.connect(sg);
      sg.connect(this.masterGain!);
      sp.start(st);
      sp.stop(st + 0.25);
    });
  }

  /** 7c. 礼盒开启或圣诞彩蛋清脆和弦音（受 channels.festiveEvents 门控） */
  public playGiftChime(): void {
    if (!this.soundEnabled || this.paused || !this.channels.festiveEvents) return;
    this.triggerCounts.festiveEvents++;
    this.eventCounts.giftChime++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const t = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const st = t + idx * 0.055;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, st);
      gain.gain.setValueAtTime(0.0001, st);
      gain.gain.linearRampToValueAtTime(0.14, st + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, st + 0.55);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(st);
      osc.stop(st + 0.58);
    });
  }

  /** 7d. 礼盒砸中窗顶或地面物体的弹性咚响 + 星尘叮当（受 channels.festiveEvents 门控） */
  public playGiftImpact(): void {
    this.playGiftImpactInternal(false, false);
  }

  private playGiftImpactInternal(
    bypassThrottle: boolean,
    bypassChannelGate: boolean
  ): void {
    if (!this.soundEnabled || this.paused) return;
    if (!bypassChannelGate && !this.channels.festiveEvents) return;

    const now = nowMs();
    if (!bypassThrottle && now - this.lastGiftImpactAt < 75) return;
    this.lastGiftImpactAt = now;

    this.triggerCounts.festiveEvents++;
    this.eventCounts.giftImpact++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const t = ctx.currentTime;

    // 1. 礼盒弹性咚响
    const boing = ctx.createOscillator();
    const bGain = ctx.createGain();
    boing.type = 'sine';
    boing.frequency.setValueAtTime(220, t);
    boing.frequency.exponentialRampToValueAtTime(84, t + 0.13);
    bGain.gain.setValueAtTime(0.0001, t);
    bGain.gain.linearRampToValueAtTime(0.18, t + 0.01);
    bGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    boing.connect(bGain);
    bGain.connect(this.masterGain);
    boing.start(t);
    boing.stop(t + 0.17);

    // 2. 包装丝带彩纸轻脆沙沙
    if (this.crispNoiseBuffer) {
      const wrap = ctx.createBufferSource();
      wrap.buffer = this.crispNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400, t);
      bp.Q.value = 1.8;
      const wg = ctx.createGain();
      wg.gain.setValueAtTime(0.0001, t);
      wg.gain.linearRampToValueAtTime(0.085, t + 0.01);
      wg.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);
      wrap.connect(bp);
      bp.connect(wg);
      wg.connect(this.masterGain);
      wrap.start(t, Math.random() * 0.2, 0.11);
    }

    // 3. 暖金星尘双音叮当
    [880, 1318.5].forEach((freq, idx) => {
      const st = t + 0.025 + idx * 0.045;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, st);
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(0.11, st + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.34);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(st);
      osc.stop(st + 0.36);
    });
  }

  /** 轻脆切换声（木屋开关窗灯、切换圣诞树彩灯，受总开关控制） */
  public playToggleClick(): void {
    if (!this.soundEnabled || this.paused) return;
    this.eventCounts.toggleClick++;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(1174, t + 0.06);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.11, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  private schedulePreviewTimer(fn: () => void, delayMs: number): void {
    const timer = globalThis.setTimeout(() => {
      this.previewTimers.delete(timer);
      if (!this.paused && this.soundEnabled) {
        fn();
      }
    }, delayMs);
    this.previewTimers.add(timer);
  }

  // ==========================================================================
  // 过渡兼容无声空壳（背景八音盒音乐已彻底取消，不播放任何旋律或本地音频）
  // ==========================================================================

  /** @deprecated 背景八音盒音乐已取消，始终返回 playing=false 且不发声 */
  public getMusicState(): MusicBoxState {
    return {
      playing: false,
      currentTrackId: '',
      shuffle: false,
      musicVolume: 0,
      tracks: [],
    };
  }

  /** @deprecated 背景八音盒音乐已取消 */
  public setOnMusicStateChange(_cb: ((state: MusicBoxState) => void) | null): void {}
  /** @deprecated 背景八音盒音乐已取消 */
  public selectTrack(_trackId: string, _autoPlay?: boolean): boolean {
    return false;
  }
  /** @deprecated 背景八音盒音乐已取消 */
  public toggleMusicPlay(): boolean {
    return false;
  }
  /** @deprecated 背景八音盒音乐已取消 */
  public setMusicPlaying(_playing: boolean): void {}
  /** @deprecated 背景八音盒音乐已取消 */
  public nextTrack(_autoPlay?: boolean): MusicTrackInfo {
    return { id: '', title: '', subtitle: '', source: 'builtin' };
  }
  /** @deprecated 背景八音盒音乐已取消 */
  public prevTrack(_autoPlay?: boolean): MusicTrackInfo {
    return { id: '', title: '', subtitle: '', source: 'builtin' };
  }
  /** @deprecated 背景八音盒音乐已取消 */
  public setMusicShuffle(_shuffle: boolean): void {}
  /** @deprecated 背景八音盒音乐已取消 */
  public setMusicVolume(_volume: number): void {}
  /** @deprecated 背景八音盒音乐已取消 */
  public getEffectiveMusicVolume(): number {
    return 0;
  }
  /** @deprecated 背景八音盒音乐已取消 */
  public addLocalTrack(track: LocalTrackInput, _autoPlay = false): MusicTrackInfo {
    return {
      id: track.id ?? '',
      title: track.title,
      subtitle: track.subtitle ?? '',
      source: 'local',
      src: track.src,
      fileName: track.fileName,
    };
  }
  /** @deprecated 背景八音盒音乐已取消 */
  public removeLocalTrack(_trackId: string): boolean {
    return false;
  }
  /** @deprecated 背景八音盒音乐已取消 */
  public syncMusicConfig(_cfg: MusicSyncConfig): void {}
}
