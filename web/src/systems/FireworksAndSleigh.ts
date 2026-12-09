import type { SoundEngine } from '../audio/SoundEngine';
import type { ObstacleRect } from '../types';
import { drawOpticalGlow, getSharedSceneLighting } from '../utils/OpticalLights';
import type { SnowHeightmap } from './SnowHeightmap';

export type SleighOccluderLayer = 'none' | 'skyline' | 'foreground';

/** 雪橇空投礼物盒碰撞事件（碰撞软件窗口顶面或地面物体/雪面时触发） */
export interface GiftImpactEvent {
  giftId: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  surface: 'window' | 'ground';
}

/** 外部场景回调对礼盒碰撞的处理结果 */
export interface GiftImpactResult {
  hitObject: boolean;
  objectLabel?: string;
  /** 为 true 时表示物体保留不消失（如圣诞树），礼盒从其上方/侧边弹性弹开落至旁侧雪地 */
  bounceOff?: boolean;
}

/** 点击礼盒开盲盒后建议生成的实体可互动圣诞物品类型 */
export type GiftSurpriseKind = 'ornament' | 'tree' | 'snowman' | 'branch' | 'companion';

/** 点击打开雪橇礼物盒时触发的实体物品开盒事件（纯视觉礼花与实体物，绝不显示画布文字） */
export interface GiftOpenEvent {
  giftId: number;
  x: number;
  y: number;
  boxColor: string;
  ribbonColor: string;
  suggestedKind: GiftSurpriseKind;
}

export interface GiftDebugState {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  angle: number;
  state: 'falling' | 'settled';
  bounces: number;
  settleTimer: number;
  alpha: number;
  hitObject: boolean;
  treeBounced: boolean;
}

type SleighAudioExt = SoundEngine & {
  playSleighReindeer?: (phase: 'launch' | 'cruise' | 'hohoho', intensity?: number) => void;
  playGiftImpact?: () => void;
  playSnowShatter?: (intensity?: number) => void;
};

type SnowHeightmapDepositCompat = SnowHeightmap & {
  depositAt?: (x: number, amount: number) => void;
};

interface FireworkRocket {
  x: number;
  y: number;
  targetY: number;
  vx: number;
  vy: number;
  color: string;
}

interface FireworkSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  life: number;
  maxLife: number;
  twinkle: boolean;
  isFrostDust?: boolean;
  isGiftFx?: boolean;
  isSnowMist?: boolean;
}

interface GiftImpactWave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
  festive: boolean;
}

interface PoppedGiftLid {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  angle: number;
  spin: number;
  boxColor: string;
  boxLight: string;
  boxDark: string;
  ribbonColor: string;
  ribbonHi: string;
  life: number;
  maxLife: number;
}

interface SleighState {
  active: boolean;
  x: number;
  y: number;
  dir: 1 | -1;
  /** 归一化景深曲线飞行进度 [0, 1] */
  progress: number;
  /** 单趟巡航时长（秒） */
  duration: number;
  /** 当前透视缩放比例（远山后小 -> 高空渐大 -> 屋脊后渐隐） */
  scale: number;
  /** 空气透视冷夜雾度 [0, 0.5] */
  haze: number;
  /** 飞行切线俯仰角（弧度） */
  pitchRad: number;
  /** 整体淡入淡出透明度 */
  alpha: number;
  /** 当前应叠加在雪橇前方的场景遮挡层 */
  occluderLayer: SleighOccluderLayer;
  /** 动态围巾末端本地 Y 采样（用于验证尾部柔体行波动画） */
  scarfTipY: number;
  /** 雪橇尾部主绸带末端本地 Y 采样 */
  ribbonTipY: number;
  /** 尾带行波相位（弧度） */
  ribbonPhase: number;
  /** 星尘尾流行波相位（弧度） */
  wakePhase: number;
}

interface GiftPalette {
  boxColor: string;
  boxDark: string;
  boxLight: string;
  ribbonColor: string;
  ribbonHi: string;
}

interface FallingGift {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  angle: number;
  spin: number;
  phase: number;
  boxColor: string;
  boxDark: string;
  boxLight: string;
  ribbonColor: string;
  ribbonHi: string;
  state: 'falling' | 'settled';
  bounces: number;
  settleTimer: number;
  maxSettleSec: number;
  alpha: number;
  squashY: number;
  squashVel: number;
  windowBounceCooldown: number;
  crownProbeSent: boolean;
  midGroundProbeSent: boolean;
  groundImpactSent: boolean;
  hitObject: boolean;
  treeBounced: boolean;
  sparkleAccum: number;
}

const FW_PALETTES = [
  ['#ffd166', '#ff9f1c', '#fff3b0'],
  ['#ff595e', '#ffca3a', '#ffe8d6'],
  ['#64dfdf', '#80ffdb', '#ffffff'],
  ['#ff70a6', '#ffd670', '#ffffff'],
];

/** 圣诞雪橇空投礼物盒 4 款节日丝带配色（红金 / 绿红 / 蓝金 / 紫金） */
const GIFT_PALETTES: readonly GiftPalette[] = [
  {
    boxColor: '#d62839',
    boxDark: '#8c1422',
    boxLight: '#ff6472',
    ribbonColor: '#ffd166',
    ribbonHi: '#fff4c2',
  },
  {
    boxColor: '#1f7a4c',
    boxDark: '#124a2d',
    boxLight: '#3fa973',
    ribbonColor: '#e63946',
    ribbonHi: '#ff8e96',
  },
  {
    boxColor: '#2364aa',
    boxDark: '#143c6b',
    boxLight: '#4e95e0',
    ribbonColor: '#f7c948',
    ribbonHi: '#fff1b8',
  },
  {
    boxColor: '#7b3fa0',
    boxDark: '#4d2268',
    boxLight: '#ab6cd1',
    ribbonColor: '#ffd166',
    ribbonHi: '#fff5c8',
  },
];

/** 点击礼盒开盲盒的实体圣诞物品权重池（不连续重复同类） */
const GIFT_SURPRISE_WEIGHTS: ReadonlyArray<{ kind: GiftSurpriseKind; weight: number }> = [
  { kind: 'ornament', weight: 34 },
  { kind: 'branch', weight: 18 },
  { kind: 'tree', weight: 16 },
  { kind: 'snowman', weight: 16 },
  { kind: 'companion', weight: 16 },
];

const GIFT_GRAVITY = 430;
const GIFT_SETTLE_DURATION_SEC = 9.0;

function cubicBezier(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

function cubicBezierDeriv(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return 3 * u * u * (p1 - p0) + 6 * u * t * (p2 - p1) + 3 * t * t * (p3 - p2);
}

/**
 * 圣诞烟花 & 写实景深穿梭圣诞老人驯鹿雪橇 + 物理碰撞空投礼物盒系统
 * - 远 -> 中 -> 远三维透视弧线飞行，配合场景 `skyline` / `foreground` 双遮挡层，
 *   实现从远景阿尔卑斯雪峰后优雅掠出 -> 穿行哥特教堂尖塔后方 -> 隐入右侧半木酒馆屋顶后的真实空间纵深；
 * - 写实光照材质绘制（驯鹿毛皮分层、绒毛天鹅绒圣诞老人、烤漆红金雕花实木雪橇、防风马灯暖光漫射与高空大气透视融合）；
 * - 每次雪橇巡航在可见弧段（progress 0.18~0.80）自然抛洒 3~5 个丝带蝴蝶结礼物盒，带真实重力/空气阻尼/旋转、
 *   软件窗口顶面弹性反弹顺缘落雪、砸中地面物体爆礼花雪雾触发消失回调、落雪稳停微闪支持点击开盒送祝福；
 * - 飞行各阶段联动 `sound.playSleighReindeer('launch' | 'cruise' | 'hohoho')` 触发驯鹿蹄铃与圣诞老人温暖笑声。
 */
export class FireworksAndSleigh {
  private width = 1280;
  private height = 720;

  private rockets: FireworkRocket[] = [];
  private sparks: FireworkSpark[] = [];
  private impactWaves: GiftImpactWave[] = [];
  private poppedLids: PoppedGiftLid[] = [];

  private sleigh: SleighState = {
    active: false,
    x: -220,
    y: 120,
    dir: 1,
    progress: 0,
    duration: 15.0,
    scale: 0.45,
    haze: 0.35,
    pitchRad: 0,
    alpha: 0,
    occluderLayer: 'none',
    scarfTipY: -18,
    ribbonTipY: -12,
    ribbonPhase: 0,
    wakePhase: 0,
  };
  private nextAutoSleighTimer = 36;
  private launchCount = 0;
  private giftIdSeq = 1;
  private paletteCursor = 0;
  private plannedDropProgresses: number[] = [];
  private nextDropIndex = 0;
  private sleighAudioLaunchPlayed = false;
  private sleighAudioCruiseStage = 0;
  private sleighAudioHohohoPlayed = false;

  private gifts: FallingGift[] = [];
  private lastOpenedSurpriseKind: GiftSurpriseKind | null = null;
  /** 2x HiDPI 离屏合成画布，用于无缝施加高空大气透视色温融合，不污染主画布 */
  private sleighBuffer: HTMLCanvasElement | null = null;

  constructor(width: number, height: number) {
    this.resize(width, height);
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
    if (this.sleigh.active) {
      this.evaluateSleighPose(this.sleigh.progress, 0);
    }
  }

  public isSleighActive(): boolean {
    return this.sleigh.active;
  }

  public getSleighOccluderLayer(): SleighOccluderLayer {
    return this.sleigh.active ? this.sleigh.occluderLayer : 'none';
  }

  public getSleighDebugState(): Readonly<{
    active: boolean;
    x: number;
    y: number;
    dir: 1 | -1;
    progress: number;
    scale: number;
    haze: number;
    occluderLayer: SleighOccluderLayer;
    giftCount: number;
    scarfTipY: number;
    ribbonTipY: number;
    ribbonPhase: number;
    wakePhase: number;
  }> {
    return {
      active: this.sleigh.active,
      x: this.sleigh.x,
      y: this.sleigh.y,
      dir: this.sleigh.dir,
      progress: this.sleigh.progress,
      scale: this.sleigh.scale,
      haze: this.sleigh.haze,
      occluderLayer: this.sleigh.occluderLayer,
      giftCount: this.gifts.length,
      scarfTipY: this.sleigh.scarfTipY,
      ribbonTipY: this.sleigh.ribbonTipY,
      ribbonPhase: this.sleigh.ribbonPhase,
      wakePhase: this.sleigh.wakePhase,
    };
  }

  /** 返回当前场上全部掉落/静止礼物盒的物理快照（供测试与调试） */
  public getGiftDebugStates(): ReadonlyArray<GiftDebugState> {
    return this.gifts.map((g) => ({
      id: g.id,
      x: g.x,
      y: g.y,
      vx: g.vx,
      vy: g.vy,
      radius: g.radius,
      angle: g.angle,
      state: g.state,
      bounces: g.bounces,
      settleTimer: g.settleTimer,
      alpha: g.alpha,
      hitObject: g.hitObject,
      treeBounced: g.treeBounced,
    }));
  }

  /** 返回当前画布漂浮文字数量（已全面取消文字显示，恒为 0，供单测严格断言） */
  public getFloatingTextCount(): number {
    return 0;
  }

  /** 返回当前可点击礼物盒的透明穿透交互热区 */
  public getGiftInteractiveZones(): Array<{ x: number; y: number; width: number; height: number }> {
    return this.gifts
      .filter((g) => g.alpha > 0.12)
      .map((g) => {
        const pad = g.radius + 14;
        return {
          x: Math.round(g.x - pad),
          y: Math.round(g.y - pad),
          width: Math.round(pad * 2),
          height: Math.round(pad * 2),
        };
      });
  }

  /** 在点击位置发射一枚圣诞烟花 */
  public launchFirework(targetX: number, targetY: number, sound?: SoundEngine): void {
    const clampedY = Math.max(60, Math.min(this.height * 0.68, targetY));
    const palette = FW_PALETTES[Math.floor(Math.random() * FW_PALETTES.length)];
    const startY = Math.min(this.height - 60, clampedY + 130);
    const flightTime = 0.28;
    this.rockets.push({
      x: targetX + (Math.random() - 0.5) * 18,
      y: startY,
      targetY: clampedY,
      vx: (targetX - (targetX + (Math.random() - 0.5) * 18)) / flightTime,
      vy: (clampedY - startY) / flightTime,
      color: palette[0],
    });
    if (this.rockets.length > 10) {
      this.rockets.shift();
    }
    if (sound) {
      // 绽放时由 update 触发声音
    }
  }

  /** 连续绽放一组节日礼花 */
  public launchBurstGroup(sound?: SoundEngine): void {
    for (let i = 0; i < 3; i++) {
      const tx = this.width * (0.24 + i * 0.26 + (Math.random() - 0.5) * 0.08);
      const ty = this.height * (0.18 + Math.random() * 0.22);
      this.explodeAt(tx, ty, i === 0 ? sound : undefined);
    }
  }

  /** 为单趟雪橇巡航规划 3 ~ 5 个自然分布在可见弧段 [0.18, 0.80] 的礼盒空投进度点 */
  private planSleighGiftDrops(): void {
    const count = 3 + Math.floor(Math.random() * 3); // 3, 4 或 5 个礼物盒
    const minP = 0.19;
    const maxP = 0.78;
    const span = maxP - minP;
    const step = span / Math.max(1, count - 1);
    const points: number[] = [];
    for (let i = 0; i < count; i++) {
      const base = count === 1 ? 0.5 : minP + step * i;
      const jitter = (Math.random() - 0.5) * Math.min(0.06, step * 0.36);
      points.push(Math.max(0.18, Math.min(0.80, base + jitter)));
    }
    points.sort((a, b) => a - b);
    this.plannedDropProgresses = points;
    this.nextDropIndex = 0;
  }

  /** 从圣诞老人的礼袋抛出一只带物理速度与旋转的彩色丝带蝴蝶结礼物盒 */
  private spawnGiftFromSleigh(): void {
    if (this.gifts.length >= 16) {
      this.gifts.shift();
    }
    const sl = this.sleigh;
    const sc = Math.max(0.45, sl.scale);
    const palette = GIFT_PALETTES[this.paletteCursor % GIFT_PALETTES.length];
    this.paletteCursor++;

    const startX = Math.max(24, Math.min(this.width - 24, sl.x - sl.dir * 24 * sc));
    const startY = Math.max(18, sl.y + 4 * sc);
    const radius = 11.2 + Math.random() * 2.2;
    const vx = sl.dir * (66 + Math.random() * 62) + (Math.random() - 0.5) * 28;
    const vy = -(26 + Math.random() * 34);

    this.gifts.push({
      id: this.giftIdSeq++,
      x: startX,
      y: startY,
      vx,
      vy,
      radius,
      angle: (Math.random() - 0.5) * 0.5,
      spin: sl.dir * (2.4 + Math.random() * 2.8),
      phase: Math.random() * Math.PI * 2,
      boxColor: palette.boxColor,
      boxDark: palette.boxDark,
      boxLight: palette.boxLight,
      ribbonColor: palette.ribbonColor,
      ribbonHi: palette.ribbonHi,
      state: 'falling',
      bounces: 0,
      settleTimer: 0,
      maxSettleSec: GIFT_SETTLE_DURATION_SEC,
      alpha: 1,
      squashY: 1,
      squashVel: 0,
      windowBounceCooldown: 0,
      crownProbeSent: false,
      midGroundProbeSent: false,
      groundImpactSent: false,
      hitObject: false,
      treeBounced: false,
      sparkleAccum: 0,
    });

    // 抛礼瞬间的轻盈星屑微闪
    this.spawnGiftSplash(startX, startY, palette.ribbonColor, 8, false);
  }

  /** 召唤写实圣诞老人驯鹿雪橇沿远山->尖塔->屋脊景深弧线飞跃夜空并空投物理礼盒 */
  public summonSleigh(sound?: SoundEngine, forcedDir?: 1 | -1): void {
    if (this.sleigh.active) return;
    // 首趟默认左->右（远山后掠出 -> 掠过教堂尖塔 -> 隐入右侧半木酒馆屋顶后），后续偶发反向巡航
    const dir: 1 | -1 = forcedDir ?? (this.launchCount % 3 === 2 ? -1 : 1);
    this.launchCount++;
    this.sleigh = {
      active: true,
      x: 0,
      y: 0,
      dir,
      progress: 0,
      duration: 14.8 + Math.random() * 1.8,
      scale: 0.36,
      haze: 0.4,
      pitchRad: 0,
      alpha: 0,
      occluderLayer: dir === 1 ? 'skyline' : 'foreground',
      scarfTipY: -18,
      ribbonTipY: -12,
      ribbonPhase: 0,
      wakePhase: 0,
    };
    this.planSleighGiftDrops();
    this.sleighAudioLaunchPlayed = false;
    this.sleighAudioCruiseStage = 0;
    this.sleighAudioHohohoPlayed = false;

    this.evaluateSleighPose(0, 0);
    this.nextAutoSleighTimer = 85 + Math.random() * 40;

    if (sound) {
      const extSound = sound as SleighAudioExt;
      if (typeof extSound.playSleighReindeer === 'function') {
        extSound.playSleighReindeer('launch', 0.92);
      } else {
        sound.playBell(0.85, 1.15);
      }
      this.sleighAudioLaunchPlayed = true;
    }
  }

  /** 按趣味权重轮换抽取下一次礼盒盲盒物品类型（绝不连续两次重复同类） */
  private pickNextSurpriseKind(): GiftSurpriseKind {
    const candidates = GIFT_SURPRISE_WEIGHTS.filter((entry) => entry.kind !== this.lastOpenedSurpriseKind);
    const pool = candidates.length > 0 ? candidates : GIFT_SURPRISE_WEIGHTS;
    let totalWeight = 0;
    for (const entry of pool) totalWeight += entry.weight;
    let roll = Math.random() * totalWeight;
    let picked: GiftSurpriseKind = pool[0].kind;
    for (const entry of pool) {
      roll -= entry.weight;
      if (roll <= 0) {
        picked = entry.kind;
        break;
      }
    }
    this.lastOpenedSurpriseKind = picked;
    return picked;
  }

  /** 点击下落中或雪地上的闪烁礼物盒：爆出华丽礼花+飞起礼盒盖并触发真实圣诞物品开盒回调（零画布文字） */
  public tryClickGift(
    px: number,
    py: number,
    sound: SoundEngine,
    onGiftOpened?: (event: GiftOpenEvent) => void
  ): boolean {
    for (let i = this.gifts.length - 1; i >= 0; i--) {
      const g = this.gifts[i];
      if (g.alpha <= 0.1) continue;
      if (Math.hypot(px - g.x, py - g.y) <= Math.max(26, g.radius + 16)) {
        this.gifts.splice(i, 1);

        // 1. 华丽多层金色/彩色礼花星尘 + 飞舞彩带 + 双层扩散光环（纯视觉无文字）
        this.explodeAt(g.x, g.y - 4, undefined, 34, true);
        this.spawnGiftSplash(g.x, g.y, g.ribbonColor, 18, false);
        this.spawnImpactWave(g.x, g.y, 48, g.ribbonColor, true);
        this.spawnImpactWave(g.x, g.y, 32, '#fff0b3', true);

        // 2. Q 弹礼盒盖伴随旋转飞起微粒
        if (this.poppedLids.length >= 12) {
          this.poppedLids.shift();
        }
        const lidW = g.radius * 1.82 + 2.6;
        const lidH = Math.max(4.4, g.radius * 1.62 * 0.29);
        const tossDir = Math.random() > 0.5 ? 1 : -1;
        this.poppedLids.push({
          x: g.x,
          y: g.y - g.radius * 0.55,
          vx: tossDir * (58 + Math.random() * 54),
          vy: -(165 + Math.random() * 65),
          width: lidW,
          height: lidH,
          angle: g.angle,
          spin: tossDir * (6.2 + Math.random() * 4.5),
          boxColor: g.boxColor,
          boxLight: g.boxLight,
          boxDark: g.boxDark,
          ribbonColor: g.ribbonColor,
          ribbonHi: g.ribbonHi,
          life: 0,
          maxLife: 0.92,
        });

        sound.playGiftChime();

        // 3. 触发实体开盒回调，由 SceneManager 在落点生成真实可互动圣诞挂饰/小树/雪人/树枝/伙伴
        const suggestedKind = this.pickNextSurpriseKind();
        onGiftOpened?.({
          giftId: g.id,
          x: g.x,
          y: g.y,
          boxColor: g.boxColor,
          ribbonColor: g.ribbonColor,
          suggestedKind,
        });
        return true;
      }
    }
    return false;
  }

  private evaluateSleighPose(tRaw: number, timeSec: number): void {
    const sl = this.sleigh;
    const t = Math.max(0, Math.min(1, tRaw));
    const w = this.width;
    const h = this.height;
    const viewScale = Math.max(0.75, Math.min(1.45, h / 720));

    // 左->右标准景深弧线（严格贴合新参考 3 阿尔卑斯雪峰鞍部、哥特教堂尖塔与右侧半木屋顶的空间坐标！）
    // P0: 左侧阿尔卑斯远山鞍部后方 (0.04, 0.245) -> 被 skyline 遮挡自然掠出
    // P1: 爬升至左雪峰与哥特教堂之间的开阔极光夜空 (0.25, 0.112)
    // P2: 掠过哥特尖塔针尖后方与右侧星夜 (0.56, 0.105) -> 被 foreground 尖塔/屋顶遮挡
    // P3: 优雅滑降隐入右侧高耸半木酒馆屋顶后方 (0.86, 0.225)
    const p0x = sl.dir === 1 ? 0.04 * w : 0.86 * w;
    const p1x = sl.dir === 1 ? 0.25 * w : 0.58 * w;
    const p2x = sl.dir === 1 ? 0.56 * w : 0.26 * w;
    const p3x = sl.dir === 1 ? 0.86 * w : 0.04 * w;

    const p0y = sl.dir === 1 ? 0.245 * h : 0.225 * h;
    const p1y = sl.dir === 1 ? 0.112 * h : 0.105 * h;
    const p2y = sl.dir === 1 ? 0.105 * h : 0.112 * h;
    const p3y = sl.dir === 1 ? 0.225 * h : 0.245 * h;

    const baseX = cubicBezier(p0x, p1x, p2x, p3x, t);
    const baseY = cubicBezier(p0y, p1y, p2y, p3y, t);
    const dxdt = cubicBezierDeriv(p0x, p1x, p2x, p3x, t);
    const dydt = cubicBezierDeriv(p0y, p1y, p2y, p3y, t);

    // 极轻柔的马蹄腾空微起伏，避免生硬轨道感
    const gallopBob = Math.sin(timeSec * 3.1) * 3.0 * viewScale;
    sl.x = baseX;
    sl.y = baseY + gallopBob;

    // 真实切线俯仰角（面向飞行方向限幅在 [-0.26, 0.24] rad）
    const forwardDx = Math.max(40, Math.abs(dxdt));
    const rawPitch = Math.atan2(dydt, forwardDx);
    sl.pitchRad = Math.max(-0.26, Math.min(0.24, rawPitch * 0.72 + Math.cos(timeSec * 3.1) * 0.025));

    // 远 -> 中 -> 远 透视尺寸曲线（远山后小 -> 教堂上空饱满精致 -> 半木屋顶后自然收远）
    const midBell = Math.sin(Math.PI * Math.pow(t, 0.92));
    sl.scale = (0.40 + 0.52 * midBell) * viewScale;

    // 远近高空大气透视雾度（刚出远山或隐入远空时冷雾较重，高空中段通透明晰呈现毛皮与红金细节）
    sl.haze = Math.max(0.08, 0.38 - 0.28 * midBell);

    // 边缘平滑淡入淡出（配合遮挡层隐出隐入，彻底无突兀出现/消失）
    const fadeIn = Math.min(1, t / 0.08);
    const fadeOut = Math.min(1, (1 - t) / 0.11);
    sl.alpha = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));

    // 三层景深遮挡切换：
    // - 位于左侧阿尔卑斯远山段时使用 `'skyline'`（被远山雪峰完整遮挡）
    // - 越过左山峰进入教堂上空与右侧酒馆段时切为 `'foreground'`（处于远山之前、哥特教堂尖塔与右侧半木屋顶之后！）
    const nx = sl.x / Math.max(1, w);
    if (sl.dir === 1) {
      sl.occluderLayer = t < 0.20 || nx < 0.19 ? 'skyline' : 'foreground';
    } else {
      sl.occluderLayer = t > 0.80 || nx < 0.19 ? 'skyline' : 'foreground';
    }

    // 实时同步尾部柔体行波相位与末端采样点（供渲染与单测验证动态位移，确保永无 NaN）
    const safeT = Number.isFinite(timeSec) ? timeSec : 0;
    sl.ribbonPhase = safeT * 7.8;
    sl.wakePhase = safeT * 6.4;
    const scarfSegs = 10;
    const scarfWave =
      Math.sin(safeT * 8.6 - scarfSegs * 0.68) * 5.6 +
      Math.sin(safeT * 14.2 - scarfSegs * 1.15) * 1.85;
    sl.scarfTipY = -18.5 + scarfWave - 1.2;
    const ribbonSegs = 12;
    const ribbonWave =
      Math.sin(sl.ribbonPhase - ribbonSegs * 0.56) * 7.2 +
      Math.cos(safeT * 12.6 - ribbonSegs * 0.92) * 2.4;
    sl.ribbonTipY = -13.5 + ribbonWave;
  }

  private explodeAt(x: number, y: number, sound?: SoundEngine, count = 52, isGiftFx = false): void {
    const palette = FW_PALETTES[Math.floor(Math.random() * FW_PALETTES.length)];
    for (let i = 0; i < count; i++) {
      if (this.sparks.length > 480) break;
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.18;
      const ringFactor = i % 3 === 0 ? 0.55 : 1.0;
      const spd = (75 + Math.random() * 115) * ringFactor;
      this.sparks.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        r: 1.6 + Math.random() * 2.1,
        color: palette[i % palette.length],
        life: 0,
        maxLife: 0.95 + Math.random() * 0.65,
        twinkle: Math.random() > 0.45,
        isGiftFx,
      });
    }
    sound?.playFireworkBurst();
  }

  /** 生成礼盒碰撞时的雪花与彩色星屑飞溅（window 弹跳 / 雪地着陆 / 砸中地面物体爆散） */
  private spawnGiftSplash(x: number, y: number, accentColor: string, count: number, includeMist: boolean): void {
    const colors = ['#ffffff', '#eef6ff', accentColor, '#ffd166', '#ff70a6'];
    for (let i = 0; i < count; i++) {
      if (this.sparks.length > 480) break;
      const upAngle = -Math.PI * (0.1 + Math.random() * 0.8);
      const speed = 42 + Math.random() * 118;
      const isMist = includeMist && i % 3 === 0;
      this.sparks.push({
        x: x + (Math.random() - 0.5) * 10,
        y: y + (Math.random() - 0.5) * 4,
        vx: Math.cos(upAngle) * speed * (isMist ? 0.55 : 1),
        vy: Math.sin(upAngle) * speed * (isMist ? 0.45 : 1) - (isMist ? 10 : 18),
        r: isMist ? 5.0 + Math.random() * 5.2 : 1.4 + Math.random() * 2.0,
        color: isMist ? '#ffffff' : colors[i % colors.length],
        life: 0,
        maxLife: isMist ? 0.55 + Math.random() * 0.35 : 0.48 + Math.random() * 0.42,
        twinkle: !isMist && Math.random() > 0.35,
        isGiftFx: true,
        isSnowMist: isMist,
      });
    }
  }

  private spawnImpactWave(x: number, y: number, maxRadius: number, color: string, festive: boolean): void {
    if (this.impactWaves.length >= 20) {
      this.impactWaves.shift();
    }
    this.impactWaves.push({
      x,
      y,
      radius: 4,
      maxRadius,
      life: 0,
      maxLife: festive ? 0.58 : 0.44,
      color,
      festive,
    });
  }

  private depositGiftSnowRipple(heightmap: SnowHeightmap | undefined, x: number, impactVy: number, impactVx: number): void {
    if (!heightmap) return;
    const compat = heightmap as SnowHeightmapDepositCompat;
    const amount = Math.min(2.2, 0.8 + Math.abs(impactVy) / 280);
    if (typeof heightmap.depositChunk === 'function') {
      heightmap.depositChunk(x, amount, impactVx);
    } else if (typeof compat.depositAt === 'function') {
      compat.depositAt(x, amount);
    } else if (typeof heightmap.deposit === 'function') {
      heightmap.deposit(x, amount);
    }
  }

  /**
   * 礼盒砸中保留不消失的弹性物体（如圣诞树）时的轻快侧向弹跳反馈：
   * - 反转并减弱 vy 向上微弹，附带朝空旷侧的水平速度与俏皮旋转，标记 treeBounced 防止重复卡顿；
   * - 爆出柔和金色星屑与细雪花微粒、播清脆礼盒铃音，随后稳稳落在圣诞树旁雪地成为可点击礼盒！
   */
  private triggerTreeBounceOff(
    gift: FallingGift,
    impactX: number,
    impactY: number,
    impactVx: number,
    impactVy: number,
    sound: SoundEngine
  ): void {
    gift.treeBounced = true;
    gift.hitObject = true;
    gift.crownProbeSent = true;
    gift.midGroundProbeSent = true;
    gift.groundImpactSent = true;
    gift.bounces = 0;

    // 根据入射水平速度与屏幕边缘留白选择清晰的侧向弹开方向
    let bounceDir = Math.abs(impactVx) >= 22 ? Math.sign(impactVx) : Math.random() > 0.5 ? 1 : -1;
    if (impactX < 130) bounceDir = 1;
    else if (impactX > this.width - 130) bounceDir = -1;

    gift.vy = -Math.max(138, Math.min(220, Math.abs(impactVy) * 0.48));
    gift.vx = bounceDir * Math.max(118, Math.min(205, Math.abs(impactVx) * 0.82 + 98));
    gift.spin = bounceDir * (4.8 + Math.random() * 4.2);
    gift.squashY = 0.72;
    gift.squashVel = 4.0;

    // 柔和金色星屑 + 细腻松枝雪花微粒 + 暖金轻环 + 礼盒叮当音（零画布文字）
    this.spawnGiftSplash(impactX, impactY, '#ffd166', 16, false);
    this.spawnGiftSplash(impactX, impactY - 4, '#ffffff', 8, false);
    this.spawnImpactWave(impactX, impactY, 40, '#ffe082', true);
    sound.playGiftChime();
  }

  /** 礼盒砸中场景物体（窗顶或地面物体）时的绚丽礼花 + 雪雾冲击波 + 音效反馈（零画布文字） */
  private triggerObjectImpactCelebration(
    gift: FallingGift,
    impactX: number,
    impactY: number,
    sound: SoundEngine,
    _objectLabel?: string
  ): void {
    gift.hitObject = true;
    const extSound = sound as SleighAudioExt;
    if (typeof extSound.playGiftImpact === 'function') {
      extSound.playGiftImpact();
    } else {
      sound.playFireworkBurst();
    }
    if (typeof extSound.playSnowShatter === 'function') {
      extSound.playSnowShatter(0.85);
    } else {
      sound.playSnowRoll();
    }

    this.explodeAt(impactX, impactY - 6, undefined, 26, true);
    this.spawnGiftSplash(impactX, impactY, gift.ribbonColor, 18, true);
    this.spawnImpactWave(impactX, impactY, 54, '#ffd166', true);
    this.spawnImpactWave(impactX, impactY, 38, '#ffffff', false);
  }

  public update(
    dt: number,
    timeSec: number,
    sound: SoundEngine,
    obstacles?: ObstacleRect[],
    heightmap?: SnowHeightmap,
    onGiftImpact?: (impact: GiftImpactEvent) => GiftImpactResult | void
  ): void {
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
    const safeTime = Number.isFinite(timeSec) ? timeSec : 0;
    const extSound = sound as SleighAudioExt;

    // 1. 升空火箭
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.x += r.vx * safeDt;
      r.y += r.vy * safeDt;
      if (r.y <= r.targetY) {
        this.explodeAt(r.x, r.y, sound);
        this.rockets.splice(i, 1);
      }
    }

    // 2. 烟花余烬、冰晶霜雾尾迹 & 礼盒飞溅粒子
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += safeDt;
      if (s.isSnowMist) {
        s.vx *= Math.pow(0.24, safeDt);
        s.vy = s.vy * Math.pow(0.35, safeDt) - 6 * safeDt;
        s.r += safeDt * 14;
      } else if (s.isFrostDust) {
        s.vx *= Math.pow(0.45, safeDt);
        s.vy = s.vy * Math.pow(0.55, safeDt) + 12 * safeDt;
      } else {
        s.vx *= Math.pow(0.28, safeDt);
        s.vy = s.vy * Math.pow(0.35, safeDt) + 92 * safeDt;
      }
      s.x += s.vx * safeDt;
      s.y += s.vy * safeDt;
      if (s.life >= s.maxLife) {
        this.sparks.splice(i, 1);
      }
    }

    // 2b. 礼盒碰撞雪雾/星环冲击波
    for (let i = this.impactWaves.length - 1; i >= 0; i--) {
      const w = this.impactWaves[i];
      w.life += safeDt;
      const p = Math.min(1, w.life / w.maxLife);
      w.radius = 4 + (w.maxRadius - 4) * (1 - Math.pow(1 - p, 2.2));
      if (w.life >= w.maxLife) {
        this.impactWaves.splice(i, 1);
      }
    }

    // 2c. 开盒飞起的 Q 弹礼盒盖微粒
    for (let i = this.poppedLids.length - 1; i >= 0; i--) {
      const lid = this.poppedLids[i];
      lid.life += safeDt;
      lid.vy += GIFT_GRAVITY * 1.05 * safeDt;
      lid.vx *= Math.pow(0.75, safeDt);
      lid.x += lid.vx * safeDt;
      lid.y += lid.vy * safeDt;
      lid.angle += lid.spin * safeDt;
      if (lid.life >= lid.maxLife) {
        this.poppedLids.splice(i, 1);
      }
    }

    // 3. 写实景深穿梭圣诞驯鹿雪橇 + 沿途空投物理礼物盒 + 驯鹿雪橇音效联动
    if (!this.sleigh.active) {
      this.nextAutoSleighTimer -= safeDt;
      if (this.nextAutoSleighTimer <= 0) {
        this.summonSleigh(sound);
      }
    } else {
      const sl = this.sleigh;
      sl.progress += safeDt / Math.max(6, sl.duration);
      if (sl.progress >= 1) {
        sl.active = false;
        sl.occluderLayer = 'none';
      } else {
        this.evaluateSleighPose(sl.progress, safeTime);

        // 驯鹿与圣诞老人阶段音效触发（出发 / 巡航中段 / 温暖 Ho-Ho-Ho）
        if (!this.sleighAudioLaunchPlayed && sl.progress >= 0.02) {
          this.sleighAudioLaunchPlayed = true;
          extSound.playSleighReindeer?.('launch', 0.9);
        }
        if (this.sleighAudioCruiseStage === 0 && sl.progress >= 0.28) {
          this.sleighAudioCruiseStage = 1;
          extSound.playSleighReindeer?.('cruise', 0.85);
        } else if (this.sleighAudioCruiseStage === 1 && sl.progress >= 0.64) {
          this.sleighAudioCruiseStage = 2;
          extSound.playSleighReindeer?.('cruise', 0.68);
        }
        if (!this.sleighAudioHohohoPlayed && sl.progress >= 0.44) {
          this.sleighAudioHohohoPlayed = true;
          extSound.playSleighReindeer?.('hohoho', 0.95);
        }

        // 在可见飞行弧段（0.18 ~ 0.80）自然抛洒 3~5 个物理礼盒
        while (
          this.nextDropIndex < this.plannedDropProgresses.length &&
          sl.progress >= this.plannedDropProgresses[this.nextDropIndex]
        ) {
          this.spawnGiftFromSleigh();
          this.nextDropIndex++;
        }

        // 细腻清冷冰晶星尘尾迹（仅在雪橇可见且非极远遮挡起止点时轻盈洒出）
        if (sl.alpha > 0.35 && this.sparks.length < 380 && Math.random() < 0.72) {
          const sc = sl.scale;
          const emitCount = Math.random() < 0.55 ? 2 : 1;
          for (let e = 0; e < emitCount; e++) {
            const fromHoof = Math.random() < 0.42;
            const localX = fromHoof ? (44 + Math.random() * 92) * sc : -(46 + Math.random() * 26) * sc;
            const localY = (fromHoof ? 5 + (Math.random() - 0.5) * 14 : 13 + (Math.random() - 0.5) * 7) * sc;
            const wx = sl.x + sl.dir * localX;
            const wy = sl.y + localY;
            const coldGold = Math.random() > 0.42;
            this.sparks.push({
              x: wx,
              y: wy,
              vx: -sl.dir * (10 + Math.random() * 18) * sc,
              vy: (3 + (Math.random() - 0.45) * 11) * sc,
              r: (0.7 + Math.random() * 1.15) * Math.max(0.6, sc),
              color: coldGold ? '#f6dfaa' : '#cfe8ff',
              life: 0,
              maxLife: 0.85 + Math.random() * 0.65,
              twinkle: true,
              isFrostDust: true,
            });
          }
        }
      }
    }

    // 4. 更新物理掉落礼物盒（重力、阻尼、旋转、窗口顶边弹跳、砸中地面物体联动与雪地稳停淡出）
    this.updateFallingGifts(safeDt, sound, obstacles, heightmap, onGiftImpact);
  }

  private updateFallingGifts(
    dt: number,
    sound: SoundEngine,
    obstacles?: ObstacleRect[],
    heightmap?: SnowHeightmap,
    onGiftImpact?: (impact: GiftImpactEvent) => GiftImpactResult | void
  ): void {
    if (this.gifts.length === 0) return;

    const extSound = sound as SleighAudioExt;
    const windowObstacles = (obstacles ?? []).filter(
      (o) => o.kind === 'window' && o.width >= 50
    );

    for (let i = this.gifts.length - 1; i >= 0; i--) {
      const g = this.gifts[i];

      // 弹簧回弹形变恢复
      const squashForce = (1 - g.squashY) * 120 - g.squashVel * 14;
      g.squashVel += squashForce * dt;
      g.squashY = Math.max(0.62, Math.min(1.28, g.squashY + g.squashVel * dt));

      if (g.windowBounceCooldown > 0) {
        g.windowBounceCooldown = Math.max(0, g.windowBounceCooldown - dt);
      }

      const groundSurfaceY = heightmap ? heightmap.getSurfaceY(g.x) : this.height - 22;

      if (g.state === 'settled') {
        g.settleTimer += dt;
        const targetY = groundSurfaceY - g.radius * 0.72;
        g.y += (targetY - g.y) * Math.min(1, dt * 10);
        const slope = heightmap ? heightmap.getSlopeAt(g.x) : 0;
        const targetAngle = Math.max(-0.24, Math.min(0.24, slope * 0.6));
        g.angle += (targetAngle - g.angle) * Math.min(1, dt * 8);

        // 静止约 9 秒后在最后 1.6 秒优雅淡出
        const fadeStart = Math.max(0.5, g.maxSettleSec - 1.6);
        if (g.settleTimer >= fadeStart) {
          g.alpha = Math.max(0, 1 - (g.settleTimer - fadeStart) / 1.6);
        }
        if (g.settleTimer >= g.maxSettleSec) {
          this.gifts.splice(i, 1);
        }
        continue;
      }

      // 下落物理积分（重力 + 空气阻尼 + 旋转）
      const prevY = g.y;
      g.vy += GIFT_GRAVITY * dt;
      g.vx *= Math.pow(0.86, dt);
      g.spin *= Math.pow(0.92, dt);
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      g.angle += g.spin * dt;

      // 屏幕左右边界柔和弹回，确保礼盒留在可见区域内
      const minX = g.radius + 8;
      const maxX = Math.max(minX + 10, this.width - g.radius - 8);
      if (g.x < minX) {
        g.x = minX;
        g.vx = Math.abs(g.vx) * 0.62;
        g.spin = Math.abs(g.spin) * 0.8 + 1.2;
      } else if (g.x > maxX) {
        g.x = maxX;
        g.vx = -Math.abs(g.vx) * 0.62;
        g.spin = -Math.abs(g.spin) * 0.8 - 1.2;
      }

      // 空中轻盈星屑微尾迹
      g.sparkleAccum += dt;
      if (g.sparkleAccum >= 0.08 && this.sparks.length < 440) {
        g.sparkleAccum = 0;
        this.sparks.push({
          x: g.x + (Math.random() - 0.5) * 6,
          y: g.y - g.radius * 0.5,
          vx: -g.vx * 0.12 + (Math.random() - 0.5) * 16,
          vy: -12 - Math.random() * 14,
          r: 1.0 + Math.random() * 0.9,
          color: g.ribbonHi,
          life: 0,
          maxLife: 0.34 + Math.random() * 0.22,
          twinkle: true,
          isGiftFx: true,
        });
      }

      // 碰撞检测 1：与可见软件窗口顶面真实弹性反弹（并顺窗缘弹落继续下坠）
      let bouncedOnWindow = false;
      if (g.vy > 0 && g.windowBounceCooldown <= 0 && windowObstacles.length > 0) {
        for (const win of windowObstacles) {
          const winTop = win.y;
          if (winTop < 18) continue;
          const withinX = g.x >= win.x - g.radius * 0.35 && g.x <= win.x + win.width + g.radius * 0.35;
          const crossedTop = prevY + g.radius <= winTop + 14 && g.y + g.radius >= winTop - 2;
          if (!withinX || !crossedTop) continue;

          const impactVx = g.vx;
          const impactVy = g.vy;
          g.y = winTop - g.radius;
          g.windowBounceCooldown = 0.14;

          // 计算朝向窗缘的水平滑弹方向，让礼盒顺着窗口边缘弹落继续下坠
          const distLeft = g.x - win.x;
          const distRight = win.x + win.width - g.x;
          const edgeDir = Math.abs(g.vx) > 48 ? Math.sign(g.vx) : distLeft < distRight ? -1 : 1;
          g.vy = -Math.max(125, Math.min(275, impactVy * 0.54));
          const minSlideSpeed = 128 + Math.random() * 44;
          g.vx = edgeDir * Math.max(minSlideSpeed, Math.abs(g.vx) * 0.92 + 52);
          g.spin = edgeDir * (4.6 + Math.random() * 4.2);
          g.squashY = 0.72;
          g.squashVel = 3.8;

          this.spawnGiftSplash(g.x, winTop, g.ribbonColor, 12, false);
          this.spawnImpactWave(g.x, winTop, 30, '#ffffff', false);

          const winRes = onGiftImpact?.({
            giftId: g.id,
            x: g.x,
            y: winTop,
            vx: impactVx,
            vy: impactVy,
            radius: g.radius,
            surface: 'window',
          });

          if (winRes && winRes.hitObject) {
            if (winRes.bounceOff) {
              this.triggerTreeBounceOff(g, g.x, winTop, impactVx, impactVy, sound);
            } else {
              this.triggerObjectImpactCelebration(g, g.x, winTop, sound, winRes.objectLabel);
            }
          } else if (typeof extSound.playGiftImpact === 'function') {
            extSound.playGiftImpact();
          } else {
            sound.playBell(0.32, 1.32 + Math.random() * 0.22);
          }

          bouncedOnWindow = true;
          break;
        }
      }
      if (bouncedOnWindow) continue;

      // 碰撞检测 2-0：下落穿过圣诞树冠中上层（约雪面上方 135px）时探测树冠弹性弹开，避免礼盒穿树而过
      if (
        !g.crownProbeSent &&
        !g.treeBounced &&
        !g.hitObject &&
        g.vy > 60 &&
        g.y + g.radius >= groundSurfaceY - 135 &&
        g.y + g.radius < groundSurfaceY - 42
      ) {
        g.crownProbeSent = true;
        const crownRes = onGiftImpact?.({
          giftId: g.id,
          x: g.x,
          y: g.y,
          vx: g.vx,
          vy: g.vy,
          radius: g.radius + 4,
          surface: 'ground',
        });
        if (crownRes && crownRes.hitObject) {
          if (crownRes.bounceOff) {
            this.triggerTreeBounceOff(g, g.x, g.y, g.vx, g.vy, sound);
          } else {
            g.groundImpactSent = true;
            this.triggerObjectImpactCelebration(g, g.x, g.y, sound, crownRes.objectLabel);
            g.vy = -Math.max(105, Math.min(175, Math.abs(g.vy) * 0.38));
            g.vx = g.vx * 0.52 + (Math.random() - 0.5) * 48;
            g.spin = (Math.random() - 0.5) * 6.5;
            g.squashY = 0.70;
            g.squashVel = 4.2;
            g.bounces = Math.max(g.bounces, 1);
          }
          continue;
        }
      }

      // 碰撞检测 2a：高速下落进入地面物体高度区（约雪面上方 36px）时提前探测高个雪人/圣诞树/伙伴碰撞
      if (
        !g.midGroundProbeSent &&
        !g.treeBounced &&
        !g.hitObject &&
        g.vy > 75 &&
        g.y + g.radius >= groundSurfaceY - 36 &&
        g.y + g.radius < groundSurfaceY - 2
      ) {
        g.midGroundProbeSent = true;
        const midRes = onGiftImpact?.({
          giftId: g.id,
          x: g.x,
          y: g.y,
          vx: g.vx,
          vy: g.vy,
          radius: g.radius + 4,
          surface: 'ground',
        });
        if (midRes && midRes.hitObject) {
          if (midRes.bounceOff) {
            this.triggerTreeBounceOff(g, g.x, g.y, g.vx, g.vy, sound);
          } else {
            g.groundImpactSent = true;
            this.triggerObjectImpactCelebration(g, g.x, g.y, sound, midRes.objectLabel);
            // 砸中物体后二次轻弹再落地
            g.vy = -Math.max(105, Math.min(175, Math.abs(g.vy) * 0.38));
            g.vx = g.vx * 0.52 + (Math.random() - 0.5) * 48;
            g.spin = (Math.random() - 0.5) * 6.5;
            g.squashY = 0.70;
            g.squashVel = 4.2;
            g.bounces = Math.max(g.bounces, 1);
          }
          continue;
        }
      }

      // 碰撞检测 2b：触达底部雪面
      if (g.y + g.radius >= groundSurfaceY) {
        const impactVx = g.vx;
        const impactVy = g.vy;
        g.y = groundSurfaceY - g.radius;

        let justHitGroundObj = false;
        if (!g.groundImpactSent && !g.treeBounced) {
          g.groundImpactSent = true;
          const groundRes = onGiftImpact?.({
            giftId: g.id,
            x: g.x,
            y: groundSurfaceY,
            vx: impactVx,
            vy: impactVy,
            radius: g.radius + 4,
            surface: 'ground',
          });
          if (groundRes && groundRes.hitObject) {
            justHitGroundObj = true;
            if (groundRes.bounceOff) {
              this.triggerTreeBounceOff(g, g.x, groundSurfaceY, impactVx, impactVy, sound);
            } else {
              this.triggerObjectImpactCelebration(g, g.x, groundSurfaceY, sound, groundRes.objectLabel);
              g.vy = -Math.max(110, Math.min(165, Math.abs(impactVy) * 0.4));
              g.vx = g.vx * 0.48 + (Math.random() - 0.5) * 40;
              g.spin = (Math.random() - 0.5) * 5.2;
              g.squashY = 0.72;
              g.squashVel = 3.8;
              g.bounces = 1;
            }
          }
        }

        if (justHitGroundObj) continue;

        // 落到空雪地（或砸中物体后的二次着陆）：堆出小雪涟漪并弹跳 1~2 次后稳稳停住
        if (g.bounces === 0) {
          this.depositGiftSnowRipple(heightmap, g.x, impactVy, impactVx);
          this.spawnGiftSplash(g.x, groundSurfaceY, g.ribbonColor, 8, false);
          this.spawnImpactWave(g.x, groundSurfaceY, 28, '#e8f4ff', false);
          if (typeof extSound.playSnowShatter === 'function') {
            extSound.playSnowShatter(0.36);
          } else {
            sound.playSnowRoll();
          }
        }

        if (g.bounces === 0 && impactVy > 90) {
          g.vy = -Math.min(142, impactVy * 0.35);
          g.vx *= 0.50;
          g.spin = (Math.random() - 0.5) * 3.6;
          g.squashY = 0.75;
          g.squashVel = 3.2;
          g.bounces = 1;
        } else if (g.bounces === 1 && impactVy > 58) {
          g.vy = -Math.min(68, impactVy * 0.26);
          g.vx *= 0.42;
          g.spin *= 0.45;
          g.squashY = 0.86;
          g.squashVel = 2.0;
          g.bounces = 2;
        } else {
          g.state = 'settled';
          g.vx = 0;
          g.vy = 0;
          g.spin = 0;
          g.y = groundSurfaceY - g.radius * 0.72;
          g.settleTimer = 0;
          g.squashY = 0.88;
          g.squashVel = 1.6;
        }
      }
    }
  }

  /** 仅渲染写实雪橇与驯鹿编队 + 冰晶霜雾尾迹（供 SceneManager 在雪山/屋脊遮挡层之前精准插入！） */
  public renderSleighOnly(ctx: CanvasRenderingContext2D, timeSec: number): void {
    ctx.save();
    // 1. 仅渲染归属雪橇的冰晶霜尘（受同一景深遮挡层遮挡，绝不穿帮！）
    ctx.globalCompositeOperation = 'lighter';
    for (const s of this.sparks) {
      if (!s.isFrostDust) continue;
      const remain = Math.max(0, 1 - s.life / s.maxLife);
      const flicker = s.twinkle ? 0.5 + 0.5 * Math.sin(timeSec * 19 + s.x * 0.1) : 1;
      ctx.globalAlpha = Math.max(0, remain * flicker * 0.72);
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(0.2, s.r * (0.45 + 0.55 * remain)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    if (this.sleigh.active && this.sleigh.alpha > 0.01) {
      this.renderPhotorealSleighTeam(ctx, timeSec);
    }
    ctx.restore();
  }

  /** 渲染物理掉落/雪地闪烁礼物盒 + 开盒飞盖 + 碰撞冲击波与礼花雪雾（可供 SceneManager 插入前景层，避免被窗口/底雪遮挡） */
  public renderGifts(ctx: CanvasRenderingContext2D, timeSec: number): void {
    const safeTime = Number.isFinite(timeSec) ? timeSec : 0;
    if (
      this.gifts.length === 0 &&
      this.impactWaves.length === 0 &&
      this.poppedLids.length === 0 &&
      !this.sparks.some((s) => s.isGiftFx)
    ) {
      return;
    }

    ctx.save();

    // 1. 碰撞雪雾/星环冲击波
    for (const w of this.impactWaves) {
      const p = Math.min(1, w.life / w.maxLife);
      const alpha = Math.max(0, (1 - p) * (w.festive ? 0.78 : 0.58));
      const rx = Math.max(1, w.radius);
      const ry = Math.max(0.6, w.radius * (w.festive ? 0.48 : 0.34));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = w.color;
      ctx.lineWidth = Math.max(0.8, (w.festive ? 2.8 : 2.0) * (1 - p * 0.6));
      ctx.beginPath();
      ctx.ellipse(w.x, w.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 2. 礼盒碰撞雪雾团 & 缤纷星屑粒子
    for (const s of this.sparks) {
      if (!s.isGiftFx) continue;
      const remain = Math.max(0, 1 - s.life / s.maxLife);
      if (s.isSnowMist) {
        const rad = Math.max(1, s.r);
        const mg = ctx.createRadialGradient(s.x, s.y, 0.5, s.x, s.y, rad);
        mg.addColorStop(0, `rgba(255, 255, 255, ${(0.55 * remain).toFixed(3)})`);
        mg.addColorStop(0.55, `rgba(222, 238, 255, ${(0.24 * remain).toFixed(3)})`);
        mg.addColorStop(1, 'rgba(200, 224, 250, 0)');
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(s.x, s.y, rad, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const flicker = s.twinkle ? 0.55 + 0.45 * Math.sin(safeTime * 22 + s.x) : 1;
        ctx.globalAlpha = Math.max(0, remain * flicker);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, Math.max(0.3, s.r * (0.45 + 0.55 * remain)), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 3. 精美丝带蝴蝶结礼物盒本体
    for (const g of this.gifts) {
      if (g.alpha <= 0.01) continue;
      this.drawGiftBox(ctx, g, safeTime);
    }

    // 4. 开盒飞起的 Q 弹礼盒盖与蝴蝶结
    for (const lid of this.poppedLids) {
      const remain = Math.max(0, 1 - lid.life / lid.maxLife);
      const alpha = Math.min(1, remain * 1.45);
      if (alpha <= 0.01) continue;
      const hw = Math.max(4, lid.width * 0.5);
      const hh = Math.max(2, lid.height * 0.5);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(lid.x, lid.y);
      ctx.rotate(lid.angle);
      const lidGrad = ctx.createLinearGradient(-hw, -hh, hw, hh);
      lidGrad.addColorStop(0.0, lid.boxLight);
      lidGrad.addColorStop(0.55, lid.boxColor);
      lidGrad.addColorStop(1.0, lid.boxDark);
      ctx.fillStyle = lidGrad;
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, hw * 2, hh * 2, 2.2);
      ctx.fill();
      ctx.fillStyle = lid.ribbonColor;
      ctx.fillRect(-1.9, -hh, 3.8, hh * 2);
      ctx.beginPath();
      ctx.ellipse(-4.2, -hh - 1.6, 4.0, 2.1, -0.35, 0, Math.PI * 2);
      ctx.ellipse(4.2, -hh - 1.6, 4.0, 2.1, 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = lid.ribbonHi;
      ctx.beginPath();
      ctx.arc(0, -hh - 0.8, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  private drawGiftBox(ctx: CanvasRenderingContext2D, g: FallingGift, timeSec: number): void {
    const r = Math.max(6, g.radius);
    const sy = Math.max(0.62, Math.min(1.28, g.squashY));
    const sx = 1 / Math.sqrt(sy);
    const shimmer = 0.65 + 0.35 * Math.sin(timeSec * 5.2 + g.phase);

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, g.alpha));

    // 静止在雪地上时的接触软影与柔和提示光晕
    if (g.state === 'settled') {
      ctx.fillStyle = 'rgba(24, 48, 84, 0.28)';
      ctx.beginPath();
      ctx.ellipse(g.x, g.y + r * 0.78, r * 1.15, Math.max(1.5, r * 0.32), 0, 0, Math.PI * 2);
      ctx.fill();
      drawOpticalGlow(ctx, g.x, g.y - 2, r * (2.2 + 0.35 * shimmer), g.ribbonColor, 0.42 * shimmer * g.alpha, false);
    } else {
      drawOpticalGlow(ctx, g.x, g.y, r * 1.9, g.ribbonHi, 0.32 * g.alpha, false);
    }

    ctx.translate(g.x, g.y);
    ctx.rotate(g.angle);
    ctx.scale(sx, sy);

    const w = r * 1.82;
    const h = r * 1.62;
    const hw = w * 0.5;
    const hh = h * 0.5;

    // 1. 盒身主体（立体斜向光影渐变）
    const boxGrad = ctx.createLinearGradient(-hw, -hh, hw, hh);
    boxGrad.addColorStop(0.0, g.boxLight);
    boxGrad.addColorStop(0.45, g.boxColor);
    boxGrad.addColorStop(1.0, g.boxDark);
    ctx.fillStyle = boxGrad;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh + 2.2, w, h - 2.2, 3.0);
    ctx.fill();

    // 盒盖下方微暗投影
    ctx.fillStyle = 'rgba(18, 10, 24, 0.25)';
    ctx.fillRect(-hw, -hh + 4.8, w, 2.2);

    // 2. 略微外扩的立体盒盖
    const lidW = w + 2.6;
    const lidH = Math.max(4.4, h * 0.29);
    const lidGrad = ctx.createLinearGradient(-lidW * 0.5, -hh, lidW * 0.5, -hh + lidH);
    lidGrad.addColorStop(0.0, g.boxLight);
    lidGrad.addColorStop(0.55, g.boxColor);
    lidGrad.addColorStop(1.0, g.boxDark);
    ctx.fillStyle = lidGrad;
    ctx.beginPath();
    ctx.roundRect(-lidW * 0.5, -hh, lidW, lidH, 2.4);
    ctx.fill();

    // 3. 竖向与横向绸缎丝带 + 高光细丝
    const bandW = Math.max(3.2, r * 0.32);
    ctx.fillStyle = g.ribbonColor;
    ctx.fillRect(-bandW * 0.5, -hh, bandW, h);
    ctx.fillRect(-hw, -bandW * 0.32 + 1.4, w, bandW * 0.85);

    ctx.fillStyle = g.ribbonHi;
    ctx.fillRect(-bandW * 0.18, -hh, bandW * 0.36, h);
    ctx.fillRect(-hw, -bandW * 0.1 + 1.4, w, bandW * 0.28);

    // 4. 顶面饱满蝴蝶结（双耳环 + 中心丝结 + 俏皮飘尾）
    const bowY = -hh - 0.5;
    ctx.strokeStyle = g.ribbonColor;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-1.2, bowY + 0.5);
    ctx.lineTo(-4.8, bowY + 4.2);
    ctx.moveTo(1.2, bowY + 0.5);
    ctx.lineTo(4.8, bowY + 4.2);
    ctx.stroke();

    ctx.fillStyle = g.ribbonColor;
    ctx.beginPath();
    ctx.ellipse(-r * 0.38, bowY - 2.1, r * 0.38, r * 0.22, -0.35, 0, Math.PI * 2);
    ctx.ellipse(r * 0.38, bowY - 2.1, r * 0.38, r * 0.22, 0.35, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = g.ribbonHi;
    ctx.beginPath();
    ctx.ellipse(-r * 0.34, bowY - 2.4, r * 0.18, r * 0.09, -0.35, 0, Math.PI * 2);
    ctx.ellipse(r * 0.34, bowY - 2.4, r * 0.18, r * 0.09, 0.35, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = g.ribbonColor;
    ctx.beginPath();
    ctx.arc(0, bowY - 0.8, Math.max(1.6, r * 0.18), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = g.ribbonHi;
    ctx.beginPath();
    ctx.arc(-0.4, bowY - 1.2, Math.max(0.7, r * 0.08), 0, Math.PI * 2);
    ctx.fill();

    // 5. 柔和顶沿暖白高光描边 + 闪烁四角小星芒
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.roundRect(-hw + 0.5, -hh + 0.5, w - 1, h - 1, 2.6);
    ctx.stroke();

    if (g.state === 'settled') {
      const starR = (2.0 + 1.4 * shimmer) * (r / 12);
      ctx.save();
      ctx.translate(-hw * 0.55, -hh * 0.45);
      ctx.rotate(timeSec * 1.4 + g.phase);
      ctx.fillStyle = `rgba(255, 252, 232, ${(0.55 + 0.45 * shimmer).toFixed(3)})`;
      ctx.beginPath();
      for (let p = 0; p < 8; p++) {
        const rad = p % 2 === 0 ? starR * 1.9 : starR * 0.42;
        const a = (p * Math.PI) / 4;
        if (p === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  /** 仅渲染烟花与祝福语（默认兼容绘制礼物盒；SceneManager 单独调 renderGifts 时可传 includeGifts=false 防重绘） */
  public renderFireworksAndBlessings(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    includeGifts = true
  ): void {
    ctx.save();

    // 1. 升空火箭
    for (const r of this.rockets) {
      ctx.fillStyle = '#fff6d6';
      ctx.beginPath();
      ctx.arc(r.x, r.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(r.x - r.vx * 0.04, r.y - r.vy * 0.04);
      ctx.stroke();
    }

    // 2. 烟花余烬星芒
    ctx.globalCompositeOperation = 'lighter';
    for (const s of this.sparks) {
      if (s.isFrostDust || s.isGiftFx) continue;
      const remain = Math.max(0, 1 - s.life / s.maxLife);
      const flicker = s.twinkle ? 0.55 + 0.45 * Math.sin(timeSec * 24 + s.x) : 1;
      ctx.globalAlpha = Math.max(0, remain * flicker);
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(0.25, s.r * (0.4 + 0.6 * remain)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    if (includeGifts) {
      this.renderGifts(ctx, timeSec);
    }

    ctx.restore();
  }

  /** 兼容旧调用：一次性绘制写实雪橇、烟花、祝福语与物理礼盒 */
  public render(ctx: CanvasRenderingContext2D, timeSec: number): void {
    this.renderSleighOnly(ctx, timeSec);
    this.renderFireworksAndBlessings(ctx, timeSec, false);
    this.renderGifts(ctx, timeSec);
  }

  /**
   * 写实风格圣诞老人、鎏金实木雕花雪橇与 4 匹解剖级毛皮驯鹿队：
   * - 在 2× HiDPI 独立离屏缓冲中精细渲染后，按当前景深 `haze` 以 `source-atop` 施加高空冷蓝大气透视融合；
   * - 与实拍雪松圣诞树共享同一冷月顶光 + 暖金底光双光源，杜绝廉价黑剪影与贴图违和感！
   */
  private renderPhotorealSleighTeam(ctx: CanvasRenderingContext2D, timeSec: number): void {
    const sl = this.sleigh;
    const lighting = getSharedSceneLighting();
    const lanternFlick = (0.88 + 0.12 * Math.sin(timeSec * 6.4)) * (0.82 + 0.18 * lighting.liveFlicker);

    // 优先使用 2.5× HiDPI 离屏缓冲进行大气透视融合，Node 单测环境自动直绘
    const canOffscreen = typeof document !== 'undefined';
    if (canOffscreen) {
      const bufLogicalW = 420;
      const bufLogicalH = 156;
      const bufScale = 2.5;
      const originX = 176;
      const originY = 86;
      if (!this.sleighBuffer || this.sleighBuffer.width !== Math.round(bufLogicalW * bufScale)) {
        this.sleighBuffer = document.createElement('canvas');
        this.sleighBuffer.width = Math.round(bufLogicalW * bufScale);
        this.sleighBuffer.height = Math.round(bufLogicalH * bufScale);
      }
      const bctx = this.sleighBuffer.getContext('2d');
      if (bctx) {
        bctx.setTransform(1, 0, 0, 1, 0, 0);
        bctx.clearRect(0, 0, this.sleighBuffer.width, this.sleighBuffer.height);
        bctx.save();
        bctx.scale(bufScale, bufScale);
        // 雪橇本地原点设在 (176, 86)，向左留足动态围巾/双绸带空间，向右留足 4 匹驯鹿空间
        bctx.translate(originX, originY);
        this.drawPhotorealTeamLocal(bctx, timeSec, lanternFlick);

        // 高空大气透视融合：按景深雾度为整队蒙上一层极通透的阿尔卑斯夜蓝冷空气感
        if (sl.haze > 0.02) {
          bctx.globalCompositeOperation = 'source-atop';
          bctx.fillStyle = `rgba(34, 58, 96, ${(sl.haze * 0.68).toFixed(3)})`;
          bctx.fillRect(-originX - 4, -originY - 4, bufLogicalW + 8, bufLogicalH + 8);
        }
        bctx.restore();

        ctx.save();
        ctx.translate(sl.x, sl.y);
        ctx.scale(sl.dir * sl.scale, sl.scale);
        ctx.rotate(sl.pitchRad);
        ctx.globalAlpha = sl.alpha;

        // 多股动态行波金银极光星霜拖尾（直接叠加在主画布，保留半透明光效通透感）
        this.drawFrostWakeRibbon(ctx, timeSec, 1 - sl.haze * 0.65);

        ctx.imageSmoothingEnabled = true;
        if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(
          this.sleighBuffer,
          0,
          0,
          this.sleighBuffer.width,
          this.sleighBuffer.height,
          -originX,
          -originY,
          bufLogicalW,
          bufLogicalH
        );

        // 在大气融色后再叠加船头马灯与鲁道夫鼻尖真实光学辉光，保证穿透薄雾的星芒质感！
        const glowGain = (1 - sl.haze * 0.62) * lanternFlick;
        drawOpticalGlow(ctx, 21, -7, 36 * glowGain, '#ffca6b', 0.56 * glowGain, true);
        drawOpticalGlow(ctx, 21, -7, 12 * glowGain, '#fff8de', 0.72 * glowGain, false);
        const leadCycle = timeSec * 9.8 + 3.45;
        const leadLift = Math.cos(leadCycle) * 3.6;
        drawOpticalGlow(ctx, 148, -16.5 - leadLift, 13 * glowGain, '#ff4c4c', 0.64 * glowGain, false);
        ctx.restore();
        return;
      }
    }

    // 兜底直绘（测试环境）
    ctx.save();
    ctx.translate(sl.x, sl.y);
    ctx.scale(sl.dir * sl.scale, sl.scale);
    ctx.rotate(sl.pitchRad);
    ctx.globalAlpha = sl.alpha;
    this.drawFrostWakeRibbon(ctx, timeSec, 1 - sl.haze * 0.65);
    this.drawPhotorealTeamLocal(ctx, timeSec, lanternFlick);
    ctx.restore();
  }

  /** 多股波浪翻卷的动态金银极光星霜拖尾 + 旋转闪烁星芒 + 尾涡碎霜 */
  private drawFrostWakeRibbon(ctx: CanvasRenderingContext2D, timeSec: number, visibility: number): void {
    const v = Math.max(0.15, visibility);
    const wakePhase = timeSec * 6.4;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // 3 股独立相位的行波流动流纱（暖金星尘流 / 极光冰蓝流纱 / 银白高速尾涡细丝）
    const streams: Array<{
      startX: number;
      startY: number;
      len: number;
      amp: number;
      freq: number;
      phaseShift: number;
      width: number;
      cStart: string;
      cMid: string;
      cEnd: string;
    }> = [
      {
        startX: -54,
        startY: 13.5,
        len: 148,
        amp: 6.2,
        freq: 0.052,
        phaseShift: 0,
        width: 5.4,
        cStart: `rgba(255, 224, 152, ${(0.34 * v).toFixed(3)})`,
        cMid: `rgba(176, 224, 255, ${(0.20 * v).toFixed(3)})`,
        cEnd: 'rgba(150, 210, 255, 0)',
      },
      {
        startX: -52,
        startY: 5.0,
        len: 132,
        amp: 7.4,
        freq: 0.064,
        phaseShift: 1.9,
        width: 3.1,
        cStart: `rgba(164, 240, 232, ${(0.26 * v).toFixed(3)})`,
        cMid: `rgba(196, 228, 255, ${(0.16 * v).toFixed(3)})`,
        cEnd: 'rgba(180, 220, 255, 0)',
      },
      {
        startX: -48,
        startY: -4.5,
        len: 112,
        amp: 5.8,
        freq: 0.078,
        phaseShift: 3.7,
        width: 1.7,
        cStart: `rgba(255, 244, 206, ${(0.32 * v).toFixed(3)})`,
        cMid: `rgba(232, 244, 255, ${(0.18 * v).toFixed(3)})`,
        cEnd: 'rgba(220, 240, 255, 0)',
      },
    ];

    const steps = 22;
    for (const st of streams) {
      const grad = ctx.createLinearGradient(st.startX, st.startY, st.startX - st.len, st.startY);
      grad.addColorStop(0, st.cStart);
      grad.addColorStop(0.48, st.cMid);
      grad.addColorStop(1, st.cEnd);

      ctx.strokeStyle = grad;
      ctx.lineWidth = st.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const px = st.startX - u * st.len;
        // 真实向后传播的行波：振幅随距离渐展，产生自然空气尾涡起伏
        const env = Math.pow(u, 0.85);
        const py =
          st.startY +
          Math.sin(wakePhase - u * st.len * st.freq + st.phaseShift) * st.amp * env +
          Math.cos(wakePhase * 1.65 - u * st.len * st.freq * 1.7 + st.phaseShift) * (st.amp * 0.28) * env;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // 柔和尾涡霜雾云团（沿主行波向后漂移消散）
    for (let i = 0; i < 6; i++) {
      const flow = ((timeSec * 0.95 + i / 6) % 1 + 1) % 1;
      const vx = -54 - flow * 124;
      const vy = 8.5 + Math.sin(wakePhase - flow * 6.8 + i) * (4.5 + flow * 4.2) + (i % 2 === 0 ? -3 : 3) * flow;
      const vr = (4.2 + flow * 9.5);
      const puffAlpha = Math.sin(flow * Math.PI) * 0.14 * v;
      const rg = ctx.createRadialGradient(vx, vy, 0, vx, vy, vr);
      rg.addColorStop(0, `rgba(220, 240, 255, ${puffAlpha.toFixed(3)})`);
      rg.addColorStop(1, 'rgba(180, 216, 255, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(vx, vy, vr, 0, Math.PI * 2);
      ctx.fill();
    }

    // 旋转闪烁的四角魔法星芒粒子（沿流纱持续向后飘散）
    for (let i = 0; i < 9; i++) {
      const flow = ((timeSec * 1.25 + i / 9) % 1 + 1) % 1;
      const sx = -50 - flow * 138;
      const sy = 5.5 + Math.sin(wakePhase * 1.1 - flow * 7.6 + i * 1.4) * (5.2 + flow * 4.0) + ((i % 3) - 1) * 5.2 * flow;
      const twinkle = 0.45 + 0.55 * Math.sin(timeSec * 14 + i * 2.3);
      const starA = Math.sin(flow * Math.PI) * twinkle * 0.85 * v;
      const sr = (1.6 + (i % 3) * 0.75) * (1 - flow * 0.35);
      const rot = timeSec * 2.6 + i * 0.9;

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(rot);
      ctx.fillStyle = i % 2 === 0
        ? `rgba(255, 236, 174, ${starA.toFixed(3)})`
        : `rgba(206, 242, 255, ${starA.toFixed(3)})`;
      ctx.beginPath();
      for (let p = 0; p < 8; p++) {
        const rad = p % 2 === 0 ? sr * 2.2 : sr * 0.48;
        const a = (p * Math.PI) / 4;
        if (p === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  /** 在本地坐标系绘制整支立体写实驯鹿雪橇队 */
  private drawPhotorealTeamLocal(ctx: CanvasRenderingContext2D, timeSec: number, lanternFlick: number): void {
    const deerTeam = [
      { x: 56, y: -7, scale: 0.86, phase: 0.0, back: true, rudolph: false },
      { x: 112, y: -9, scale: 0.89, phase: 2.25, back: true, rudolph: false },
      { x: 68, y: 1, scale: 0.96, phase: 1.12, back: false, rudolph: false },
      { x: 124, y: -1, scale: 1.0, phase: 3.45, back: false, rudolph: true },
    ];

    // 1. 后排两匹景深驯鹿（偏冷调衬托队列立体纵深）
    for (const d of deerTeam) {
      if (d.back) {
        this.drawRealisticReindeer(ctx, d.x, d.y, d.scale, timeSec, d.phase, true, false, lanternFlick);
      }
    }

    // 2. 动态鞭波真皮挽缰 + 晃动黄铜小铃（随驯鹿奔跑节拍与拉缰动作实时起伏甩动！）
    this.drawDynamicReins(ctx, deerTeam, timeSec, lanternFlick);

    // 3. 3/4 透视立体红金雕花实木雪橇 + 飘飞长围巾圣诞老人 + 双绸带 + 立体大礼袋
    this.drawRealisticSleighAndSanta(ctx, timeSec, lanternFlick);

    // 4. 前排两匹高光细节驯鹿（含领头鲁道夫温润鼻尖与马灯暖光漫射）
    for (const d of deerTeam) {
      if (!d.back) {
        this.drawRealisticReindeer(ctx, d.x, d.y, d.scale, timeSec, d.phase, false, d.rudolph, lanternFlick);
      }
    }
  }

  /** 动态鞭波真皮挽缰与闪耀黄铜小铜铃 */
  private drawDynamicReins(
    ctx: CanvasRenderingContext2D,
    deerTeam: Array<{ x: number; y: number; scale: number; phase: number; back: boolean }>,
    timeSec: number,
    lanternFlick: number
  ): void {
    const handPull = Math.sin(timeSec * 4.9) * 1.3;
    const handX = -0.4 + handPull * 0.45;
    const handY = -9.4 + Math.cos(timeSec * 4.9) * 0.9;

    const drawReinStrand = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      phase: number,
      isBack: boolean
    ) => {
      const segs = 12;
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const bx = x0 + (x1 - x0) * u;
        const sag = Math.sin(u * Math.PI) * (isBack ? 2.4 : 3.6);
        // 沿缰绳向前传播的动态鞭波抖动
        const whip = Math.sin(timeSec * 10.2 - u * 4.6 + phase) * Math.sin(u * Math.PI) * (isBack ? 1.5 : 2.3);
        const by = y0 + (y1 - y0) * u + sag + whip;
        pts.push([bx, by]);
      }

      ctx.strokeStyle = isBack ? '#3d2417' : '#58331d';
      ctx.lineWidth = isBack ? 1.15 : 1.45;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
        else ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.stroke();

      // 暖金受光高光丝边
      if (!isBack) {
        ctx.strokeStyle = `rgba(248, 212, 138, ${(0.62 * lanternFlick).toFixed(3)})`;
        ctx.lineWidth = 0.65;
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          if (i === 0) ctx.moveTo(pts[i][0], pts[i][1] - 0.55);
          else ctx.lineTo(pts[i][0], pts[i][1] - 0.55);
        }
        ctx.stroke();

        // 缰绳中段系挂随波晃动的黄铜小铃铛
        const midPt = pts[Math.floor(segs * 0.55)];
        const bellSwing = Math.sin(timeSec * 11.4 + phase) * 0.9;
        ctx.fillStyle = '#f2cc70';
        ctx.beginPath();
        ctx.arc(midPt[0] + bellSwing * 0.3, midPt[1] + 1.4, 1.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff6d0';
        ctx.beginPath();
        ctx.arc(midPt[0] + bellSwing * 0.3 - 0.35, midPt[1] + 1.05, 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    ctx.save();
    // 后排挽缰：圣诞老人手 -> 后左鹿 -> 后右鹿
    const backNear = deerTeam[0];
    const backFar = deerTeam[1];
    const liftB0 = Math.cos(timeSec * 9.8 + backNear.phase) * 3.6;
    const liftB1 = Math.cos(timeSec * 9.8 + backFar.phase) * 3.6;
    drawReinStrand(handX - 1.5, handY - 0.8, backNear.x + 10 * backNear.scale, backNear.y - liftB0 - 2.5, backNear.phase, true);
    drawReinStrand(backNear.x + 10 * backNear.scale, backNear.y - liftB0 - 2.5, backFar.x + 10 * backFar.scale, backFar.y - liftB1 - 2.5, backFar.phase, true);

    // 前排主挽缰：圣诞老人手 -> 前左鹿 -> 领头鲁道夫
    const frontNear = deerTeam[2];
    const frontLead = deerTeam[3];
    const liftF0 = Math.cos(timeSec * 9.8 + frontNear.phase) * 3.6;
    const liftF1 = Math.cos(timeSec * 9.8 + frontLead.phase) * 3.6;
    drawReinStrand(handX, handY, frontNear.x + 11 * frontNear.scale, frontNear.y - liftF0 - 2.0, frontNear.phase, false);
    drawReinStrand(frontNear.x + 11 * frontNear.scale, frontNear.y - liftF0 - 2.0, frontLead.x + 11 * frontLead.scale, frontLead.y - liftF1 - 2.0, frontLead.phase, false);
    ctx.restore();
  }

  /** 绘制雪橇尾柱双金红丝绸彩带（多段行波翻飞飘动） */
  private drawSleighTailRibbons(ctx: CanvasRenderingContext2D, timeSec: number, lanternFlick: number): void {
    const ribbons = [
      {
        ax: -51.5,
        ay: -13.5,
        len: 48,
        segs: 12,
        freq: 7.8,
        lag: 0.56,
        amp: 7.2,
        phaseOffset: 0,
        width: 3.1,
        mainCol: '#b61f30',
        trimCol: `rgba(248, 212, 128, ${(0.88 * lanternFlick).toFixed(3)})`,
      },
      {
        ax: -49.5,
        ay: -8.5,
        len: 40,
        segs: 11,
        freq: 9.1,
        lag: 0.64,
        amp: 5.8,
        phaseOffset: 2.1,
        width: 2.2,
        mainCol: '#dfa846',
        trimCol: 'rgba(255, 244, 206, 0.78)',
      },
    ];

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const rb of ribbons) {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= rb.segs; i++) {
        const u = i / rb.segs;
        const env = Math.pow(u, 0.9);
        const px = rb.ax - u * rb.len;
        const py =
          rb.ay +
          Math.sin(timeSec * rb.freq - i * rb.lag + rb.phaseOffset) * rb.amp * env +
          Math.cos(timeSec * (rb.freq * 1.62) - i * (rb.lag * 1.65) + rb.phaseOffset) * (rb.amp * 0.33) * env;
        pts.push([px, py]);
      }

      // 丝带暗底影增强立体翻折厚度
      ctx.strokeStyle = 'rgba(46, 10, 18, 0.52)';
      ctx.lineWidth = rb.width + 0.9;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1] + 0.9);
        else ctx.lineTo(pts[i][0], pts[i][1] + 0.9);
      }
      ctx.stroke();

      // 丝带本体
      ctx.strokeStyle = rb.mainCol;
      ctx.lineWidth = rb.width;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
        else ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.stroke();

      // 上缘丝绸光泽滚边
      ctx.strokeStyle = rb.trimCol;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1] - rb.width * 0.32);
        else ctx.lineTo(pts[i][0], pts[i][1] - rb.width * 0.32);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 绘制圣诞老人颈后多段柔体长围巾（深红丝绒 + 金线滚边 + 末端摇曳金流苏穗） */
  private drawFlowingScarf(ctx: CanvasRenderingContext2D, timeSec: number): void {
    const segs = 10;
    const len = 36;
    const ax = -17.5;
    const ay = -18.5;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const env = Math.pow(u, 0.88);
      const px = ax - u * len;
      const py =
        ay -
        1.2 * u +
        Math.sin(timeSec * 8.6 - i * 0.68) * 5.6 * env +
        Math.sin(timeSec * 14.2 - i * 1.15) * 1.85 * env;
      pts.push([px, py]);
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 围巾立体暗影
    ctx.strokeStyle = 'rgba(54, 10, 18, 0.58)';
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) ctx.moveTo(pts[i][0], pts[i][1] + 1.0);
      else ctx.lineTo(pts[i][0], pts[i][1] + 1.0);
    }
    ctx.stroke();

    // 围巾深红丝绒本体
    const scarfGrad = ctx.createLinearGradient(ax, ay, ax - len, ay);
    scarfGrad.addColorStop(0, '#c62436');
    scarfGrad.addColorStop(0.55, '#9d1828');
    scarfGrad.addColorStop(1, '#7a1220');
    ctx.strokeStyle = scarfGrad;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
      else ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.stroke();

    // 金线滚边与冷月光边缘高光
    ctx.strokeStyle = '#f2cc70';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) ctx.moveTo(pts[i][0], pts[i][1] - 1.1);
      else ctx.lineTo(pts[i][0], pts[i][1] - 1.1);
    }
    ctx.stroke();

    // 末端 3 根摇曳金流苏穗
    const tip = pts[pts.length - 1];
    ctx.strokeStyle = '#f6d884';
    ctx.lineWidth = 0.9;
    for (let f = -1; f <= 1; f++) {
      const fWave = Math.sin(timeSec * 15.5 + f * 1.3) * 1.4;
      ctx.beginPath();
      ctx.moveTo(tip[0], tip[1] + f * 1.0);
      ctx.lineTo(tip[0] - 4.4, tip[1] + f * 2.1 + fWave);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 绘制 3/4 透视立体红金实木雕花雪橇 + 雕塑感圣诞老人 + 立体大礼袋与 3D 礼盒 */
  private drawRealisticSleighAndSanta(ctx: CanvasRenderingContext2D, timeSec: number, lanternFlick: number): void {
    const hatLag1 = Math.sin(timeSec * 7.6 - 0.8) * 3.1;
    const hatLag2 = Math.sin(timeSec * 7.6 - 1.7) * 4.4 + Math.cos(timeSec * 12.4) * 0.9;
    const handPull = Math.sin(timeSec * 4.9) * 1.3;

    ctx.save();

    // 0. 雪橇尾柱系挂的双金红丝绸彩带（位于车厢后方自然翻飞）
    this.drawSleighTailRibbons(ctx, timeSec, lanternFlick);

    // 1. 远侧内滑刃与远侧支柱（压暗微偏形成真实双滑轨 3D 厚度！）
    ctx.strokeStyle = '#47311b';
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(-40, 11.5);
    ctx.lineTo(-35, 3);
    ctx.moveTo(-14, 11.5);
    ctx.lineTo(-10, 3);
    ctx.moveTo(8, 11.5);
    ctx.lineTo(11, 2);
    ctx.stroke();

    ctx.strokeStyle = '#5c4124';
    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-54, 11.8);
    ctx.lineTo(13, 11.8);
    ctx.bezierCurveTo(23.5, 11.8, 27.5, 4.8, 23, -1.8);
    ctx.stroke();

    // 1b. 3/4 透视远侧车厢内壁深影 + 酒红绗缝丝绒靠背内衬（彻底打破平面剪影！）
    const innerWallGrad = ctx.createLinearGradient(-50, -18, 16, 4);
    innerWallGrad.addColorStop(0, '#360a14');
    innerWallGrad.addColorStop(0.55, '#52111d');
    innerWallGrad.addColorStop(1, '#2a070e');
    ctx.fillStyle = innerWallGrad;
    ctx.beginPath();
    ctx.moveTo(-49, -18);
    ctx.bezierCurveTo(-40, -18.5, -32, -8, -19, -8);
    ctx.lineTo(1, -8);
    ctx.bezierCurveTo(8, -9, 13, -14.5, 16.5, -13.5);
    ctx.lineTo(13, 2);
    ctx.lineTo(-47, 2);
    ctx.closePath();
    ctx.fill();

    // 远侧内壁顶部暗金包边 + 丝绒靠背绗缝菱格微光
    ctx.strokeStyle = 'rgba(182, 138, 66, 0.72)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-49, -18);
    ctx.bezierCurveTo(-40, -18.5, -32, -8, -19, -8);
    ctx.lineTo(1, -8);
    ctx.bezierCurveTo(8, -9, 13, -14.5, 16.5, -13.5);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(20, 4, 8, 0.45)';
    ctx.lineWidth = 0.7;
    for (let qx = -46; qx <= -32; qx += 4.5) {
      ctx.beginPath();
      ctx.moveTo(qx, -16);
      ctx.lineTo(qx + 4, -8);
      ctx.moveTo(qx + 4, -16);
      ctx.lineTo(qx, -8);
      ctx.stroke();
    }

    // 2. 粗糙织物亚麻圣诞大礼袋（带多面布褶体积光影 + 探出真透视三面受光 3D 礼盒）
    const sackGrad = ctx.createRadialGradient(-34, -19, 2, -35, -12, 20);
    sackGrad.addColorStop(0, '#d8b484');
    sackGrad.addColorStop(0.42, '#967048');
    sackGrad.addColorStop(0.82, '#5c4028');
    sackGrad.addColorStop(1, '#322014');
    ctx.fillStyle = sackGrad;
    ctx.beginPath();
    ctx.moveTo(-47, -2);
    ctx.bezierCurveTo(-54, -14, -45, -27, -33, -24);
    ctx.bezierCurveTo(-24, -22, -21, -12, -23, -1);
    ctx.closePath();
    ctx.fill();

    // 礼袋受船头马灯照亮的前侧暖光弧 + 褶皱阴影线
    ctx.strokeStyle = `rgba(255, 212, 136, ${(0.38 * lanternFlick).toFixed(3)})`;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(-27, -21);
    ctx.bezierCurveTo(-23, -16, -22, -9, -23.5, -3);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(38, 20, 10, 0.58)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-43, -18);
    ctx.quadraticCurveTo(-36, -12, -39, -4);
    ctx.moveTo(-34, -21);
    ctx.quadraticCurveTo(-29, -13, -31, -4);
    ctx.stroke();

    // 顶部探出的真 3D 透视三面受光礼盒（顶面亮绿 / 受光正面中绿 / 阴影侧面深绿 + 金丝带结）
    ctx.fillStyle = '#3f8c60';
    ctx.beginPath();
    ctx.moveTo(-45, -25.5);
    ctx.lineTo(-39.5, -27.2);
    ctx.lineTo(-35.5, -25.2);
    ctx.lineTo(-41, -23.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2d6c48';
    ctx.beginPath();
    ctx.moveTo(-41, -23.5);
    ctx.lineTo(-35.5, -25.2);
    ctx.lineTo(-35.5, -19.8);
    ctx.lineTo(-41, -18.2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1d4830';
    ctx.beginPath();
    ctx.moveTo(-45, -25.5);
    ctx.lineTo(-41, -23.5);
    ctx.lineTo(-41, -18.2);
    ctx.lineTo(-45, -20.2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#f2ca68';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(-38.2, -26.2);
    ctx.lineTo(-38.2, -19.2);
    ctx.moveTo(-43, -24.5);
    ctx.lineTo(-37.5, -26.2);
    ctx.stroke();

    // 礼袋顶部冷月银轮廓光
    ctx.strokeStyle = 'rgba(216, 234, 255, 0.52)';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(-48, -14);
    ctx.bezierCurveTo(-44, -24, -34, -26, -27, -21);
    ctx.stroke();

    // 3. 雕塑感立体圣诞老人（颈后飘飞长围巾 + 双光源绒袍褶皱 + 分层立体卷胡须 + 滞后甩动尖帽）
    // 3a. 飘飞长围巾（先画于肩背之后，呈自然风阻流线）
    this.drawFlowingScarf(ctx, timeSec);

    // 3b. 躯干厚重红绒大衣（冷月背光暗部 -> 丝绒中调 -> 马灯暖金前胸高光）
    const coatGrad = ctx.createLinearGradient(-28, -21, -5, -2);
    coatGrad.addColorStop(0, '#5a0e18');
    coatGrad.addColorStop(0.45, '#9d1828');
    coatGrad.addColorStop(0.82, '#d83a3e');
    coatGrad.addColorStop(1, '#f29c5a');
    ctx.fillStyle = coatGrad;
    ctx.beginPath();
    ctx.moveTo(-27, 0);
    ctx.bezierCurveTo(-29, -12, -22, -21, -14, -21);
    ctx.bezierCurveTo(-7, -20, -6, -11, -8, -1);
    ctx.closePath();
    ctx.fill();

    // 大衣立体褶皱暗影与背部冷月光轮廓边（Rim Light）
    ctx.strokeStyle = 'rgba(64, 8, 16, 0.45)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-22, -17);
    ctx.quadraticCurveTo(-19, -10, -21, -2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(202, 226, 255, 0.58)';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(-26.8, -4);
    ctx.bezierCurveTo(-27.8, -12.5, -22.2, -19.8, -16, -20.6);
    ctx.stroke();

    // 黑色皮革腰带与立体高光黄铜扣
    ctx.strokeStyle = '#1b1312';
    ctx.lineWidth = 2.7;
    ctx.beginPath();
    ctx.moveTo(-25, -6);
    ctx.quadraticCurveTo(-17, -4.5, -8, -6);
    ctx.stroke();
    ctx.fillStyle = '#e5bd67';
    ctx.fillRect(-13.5, -7.3, 3.4, 2.7);
    ctx.fillStyle = '#fff5cc';
    ctx.fillRect(-12.8, -6.9, 1.4, 0.9);

    // 蓬松白毛大衣翻领（带下沿接触暗影）
    ctx.fillStyle = 'rgba(62, 16, 22, 0.42)';
    ctx.beginPath();
    ctx.ellipse(-15, -18.5, 7.2, 2.4, -0.1, 0, Math.PI * 2);
    ctx.fill();
    const collarGrad = ctx.createLinearGradient(-22, -20, -8, -19);
    collarGrad.addColorStop(0, '#cfd8e6');
    collarGrad.addColorStop(0.55, '#f2eee8');
    collarGrad.addColorStop(1, '#ffe4be');
    ctx.fillStyle = collarGrad;
    ctx.beginPath();
    ctx.ellipse(-15, -19.6, 7.3, 2.6, -0.1, 0, Math.PI * 2);
    ctx.fill();

    // 前伸动态拉缰手臂（红绒袖带受光面 + 白毛袖口 + 皮革手套）
    const hx = -0.4 + handPull * 0.45;
    const hy = -9.4 + Math.cos(timeSec * 4.9) * 0.9;
    ctx.strokeStyle = '#a81c2b';
    ctx.lineWidth = 4.3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-12, -15);
    ctx.quadraticCurveTo(-6, -13.5, hx - 1.1, hy - 0.6);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 198, 128, ${(0.38 * lanternFlick).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-10, -14.2);
    ctx.quadraticCurveTo(-5.5, -12.6, hx - 2.0, hy - 0.5);
    ctx.stroke();
    ctx.fillStyle = '#f2ece2';
    ctx.beginPath();
    ctx.arc(hx - 2.3, hy - 1.1, 2.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2e1d16';
    ctx.beginPath();
    ctx.arc(hx, hy, 2.05, 0, Math.PI * 2);
    ctx.fill();

    // 立体头部侧颜（马灯暖光照亮面颊鼻梁）+ 多簇分层蓬松立体卷胡须
    const faceGrad = ctx.createRadialGradient(-11.6, -24.5, 0.5, -13.5, -24.5, 4.2);
    faceGrad.addColorStop(0, '#ffd8b8');
    faceGrad.addColorStop(0.65, '#e2ac8c');
    faceGrad.addColorStop(1, '#a8745c');
    ctx.fillStyle = faceGrad;
    ctx.beginPath();
    ctx.arc(-13.5, -24.5, 3.9, 0, Math.PI * 2);
    ctx.fill();

    // 分层蓬松立体银白胡须（底暗层 + 主体卷层 + 暖光尖梢）
    ctx.fillStyle = '#cfd6e2';
    ctx.beginPath();
    ctx.moveTo(-14.6, -23.6);
    ctx.bezierCurveTo(-9.5, -23.2, -7.8, -18.0, -11.6, -14.6);
    ctx.bezierCurveTo(-15.6, -14.4, -18.0, -18.2, -16.8, -22.8);
    ctx.closePath();
    ctx.fill();
    const beardGrad = ctx.createLinearGradient(-16.5, -22, -9.5, -16);
    beardGrad.addColorStop(0, '#e2e6ee');
    beardGrad.addColorStop(0.55, '#f8f6f2');
    beardGrad.addColorStop(1, '#ffe8c8');
    ctx.fillStyle = beardGrad;
    ctx.beginPath();
    ctx.moveTo(-14.0, -23.8);
    ctx.bezierCurveTo(-10.2, -23.4, -8.5, -18.8, -11.4, -15.6);
    ctx.bezierCurveTo(-14.4, -15.6, -16.6, -18.6, -15.8, -22.5);
    ctx.closePath();
    ctx.fill();

    // 深红绒面圣诞尖帽（双频滞后甩动帽尾 + 立体毛球）
    const hatGrad = ctx.createLinearGradient(-29, -32, -10, -26);
    hatGrad.addColorStop(0, '#72101c');
    hatGrad.addColorStop(0.55, '#a81b2a');
    hatGrad.addColorStop(1, '#d6363e');
    ctx.fillStyle = hatGrad;
    ctx.beginPath();
    ctx.moveTo(-18.2, -26.2);
    ctx.quadraticCurveTo(-14, -34.6, -9.8, -26.8);
    ctx.quadraticCurveTo(-21, -32.4 + hatLag1 * 0.55, -30.4, -27.2 + hatLag2 * 0.75);
    ctx.quadraticCurveTo(-22.8, -25.4 + hatLag1 * 0.25, -18.2, -26.2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(208, 228, 255, 0.52)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(-14, -31.2);
    ctx.quadraticCurveTo(-22, -31.8 + hatLag1 * 0.5, -30.0, -27.5 + hatLag2 * 0.72);
    ctx.stroke();

    ctx.strokeStyle = '#f4efe7';
    ctx.lineWidth = 2.45;
    ctx.beginPath();
    ctx.moveTo(-18.2, -26.4);
    ctx.quadraticCurveTo(-14, -28.0, -9.8, -26.6);
    ctx.stroke();

    const pomX = -30.8;
    const pomY = -27.2 + hatLag2 * 0.75;
    const pomGrad = ctx.createRadialGradient(pomX + 0.6, pomY - 0.6, 0.3, pomX, pomY, 2.4);
    pomGrad.addColorStop(0, '#ffffff');
    pomGrad.addColorStop(0.7, '#e8e4dc');
    pomGrad.addColorStop(1, '#b6bfd0');
    ctx.fillStyle = pomGrad;
    ctx.beginPath();
    ctx.arc(pomX, pomY, 2.35, 0, Math.PI * 2);
    ctx.fill();

    // 车厢内圣诞老人与礼袋的柔和接触阴影（AO）
    ctx.fillStyle = 'rgba(18, 4, 8, 0.48)';
    ctx.beginPath();
    ctx.ellipse(-26, -1.5, 22, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // 4. 3/4 透视复古实木烤漆酒红雕花雪橇车厢（双曲率高光 + 木纹压槽 + 马灯暖反射）
    const bodyGrad = ctx.createLinearGradient(-52, -16, 18, 7);
    bodyGrad.addColorStop(0, '#4d0e1a');
    bodyGrad.addColorStop(0.32, '#861826');
    bodyGrad.addColorStop(0.66, '#b52634');
    bodyGrad.addColorStop(0.88, '#cf443c');
    bodyGrad.addColorStop(1, '#58121b');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(-51, -15);
    ctx.bezierCurveTo(-56, -16.5, -55, -3.5, -47, 5.5);
    ctx.lineTo(9.5, 5.5);
    ctx.bezierCurveTo(17.5, 3.2, 20, -6.5, 14.5, -11.5);
    ctx.bezierCurveTo(9, -12.5, 4.5, -6, -3.5, -5);
    ctx.lineTo(-22, -5);
    ctx.bezierCurveTo(-35, -5, -43, -15.5, -51, -15);
    ctx.closePath();
    ctx.fill();

    // 车厢弧面垂直曲率高光带（塑造漆面立体圆柱感）
    const sheenGrad = ctx.createLinearGradient(0, -14, 0, 5.5);
    sheenGrad.addColorStop(0, 'rgba(255, 226, 186, 0.24)');
    sheenGrad.addColorStop(0.45, 'rgba(255, 210, 150, 0.06)');
    sheenGrad.addColorStop(0.72, 'rgba(30, 5, 12, 0.16)');
    sheenGrad.addColorStop(1, 'rgba(18, 3, 8, 0.48)');
    ctx.fillStyle = sheenGrad;
    ctx.fill();

    // 车厢侧板木纹压槽与高光斜边
    ctx.strokeStyle = 'rgba(42, 8, 14, 0.46)';
    ctx.lineWidth = 0.85;
    for (let sx = -42; sx <= 6; sx += 9.5) {
      ctx.beginPath();
      ctx.moveTo(sx, -4.5);
      ctx.lineTo(sx - 1.5, 5);
      ctx.stroke();
    }

    // 华丽拉丝黄铜车厢卷草滚边（暗金底槽 + 亮金高光双层浮雕感）
    ctx.strokeStyle = '#8a6022';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-51, -14.4);
    ctx.bezierCurveTo(-43, -14.9, -35, -4.4, -22, -4.4);
    ctx.lineTo(-3.5, -4.4);
    ctx.bezierCurveTo(4.5, -5.4, 9, -11.9, 14.5, -10.9);
    ctx.stroke();

    ctx.strokeStyle = '#f2cc72';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-51, -15);
    ctx.bezierCurveTo(-43, -15.5, -35, -5, -22, -5);
    ctx.lineTo(-3.5, -5);
    ctx.bezierCurveTo(4.5, -6, 9, -12.5, 14.5, -11.5);
    ctx.stroke();

    // 侧腹立体卷草雕花曲线
    ctx.strokeStyle = 'rgba(255, 236, 174, 0.82)';
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(-43, 1.5);
    ctx.bezierCurveTo(-32, -3.5, -18, 2.5, -4, -1.5);
    ctx.bezierCurveTo(4, -3.5, 10, -2, 13, -6);
    ctx.stroke();

    // 5. 近侧鎏金锻铁大弯滑刃 + 双色立体雕花支柱
    ctx.strokeStyle = '#8c6224';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-43, 14);
    ctx.quadraticCurveTo(-40, 8.5, -37, 5);
    ctx.moveTo(-17, 14);
    ctx.quadraticCurveTo(-15, 8.5, -13, 5);
    ctx.moveTo(5, 14);
    ctx.quadraticCurveTo(7.5, 7.5, 9.5, 3);
    ctx.stroke();

    ctx.strokeStyle = '#f0c86a';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-42.3, 13.6);
    ctx.quadraticCurveTo(-39.3, 8.3, -36.5, 5);
    ctx.moveTo(-16.3, 13.6);
    ctx.quadraticCurveTo(-14.3, 8.3, -12.5, 5);
    ctx.moveTo(5.6, 13.6);
    ctx.quadraticCurveTo(8.1, 7.3, 10.0, 3);
    ctx.stroke();

    ctx.strokeStyle = '#dfb256';
    ctx.lineWidth = 2.7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-59, 14.5);
    ctx.lineTo(11, 14.5);
    ctx.bezierCurveTo(23.5, 14.5, 29, 6.2, 23.5, -1.2);
    ctx.bezierCurveTo(20, -5.4, 14, -3.6, 15.6, 0.6);
    ctx.stroke();
    // 滑刃金属高光细线
    ctx.strokeStyle = 'rgba(255, 250, 222, 0.9)';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(-56, 13.5);
    ctx.lineTo(11, 13.5);
    ctx.bezierCurveTo(22, 13.5, 26.8, 6.1, 22, -0.4);
    ctx.stroke();

    // 6. 船头锻铁防风马灯（玻璃灯罩 + 琥珀火芯）
    ctx.strokeStyle = '#c89844';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(14.5, -11.5);
    ctx.quadraticCurveTo(20.5, -13, 21, -8.5);
    ctx.stroke();
    ctx.fillStyle = '#3b281c';
    ctx.fillRect(19, -9.2, 4, 1.5);
    ctx.fillRect(19.2, -4.5, 3.6, 1.3);
    ctx.fillStyle = '#ffe294';
    ctx.fillRect(19.5, -7.8, 3.0, 3.4);
    ctx.fillStyle = '#fffef0';
    ctx.beginPath();
    ctx.arc(21, -6.2, 1.45 * lanternFlick, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  /**
   * 写实材质解剖级奔腾驯鹿（真实棕栗毛皮明暗、乳白颈鬃、硬质分叉鹿角、皮革挽具黄铜铃、月光冷顶边 + 暖灯底漫射）
   */
  private drawRealisticReindeer(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    scale: number,
    timeSec: number,
    phase: number,
    isBack: boolean,
    isRudolph: boolean,
    lanternFlick: number
  ): void {
    const cycle = timeSec * 9.8 + phase;
    const gallop = Math.sin(cycle);
    const lift = Math.cos(cycle);
    const bodyTilt = -0.09 + gallop * 0.082;

    ctx.save();
    ctx.translate(x, y - lift * 3.6);
    ctx.scale(scale, scale);
    ctx.rotate(bodyTilt);

    const coatTop = isBack ? '#5f4b3e' : '#8d6c53';
    const coatMid = isBack ? '#47362d' : '#6c4d38';
    const coatBelly = isBack ? '#6e5c4e' : '#bfa184';
    const legDark = isBack ? '#2c221d' : '#3d2a20';
    const maneCol = isBack ? '#9e958b' : '#dfd5c6';

    const drawArticulatedLeg = (
      hipX: number,
      hipY: number,
      kneeX: number,
      kneeY: number,
      hoofX: number,
      hoofY: number,
      upperW: number,
      col: string
    ) => {
      ctx.strokeStyle = col;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = upperW;
      ctx.beginPath();
      ctx.moveTo(hipX, hipY);
      ctx.lineTo(kneeX, kneeY);
      ctx.stroke();
      ctx.lineWidth = upperW * 0.62;
      ctx.beginPath();
      ctx.moveTo(kneeX, kneeY);
      ctx.lineTo(hoofX, hoofY);
      ctx.stroke();
      // 深色硬蹄
      ctx.fillStyle = '#1d1411';
      ctx.beginPath();
      ctx.arc(hoofX, hoofY, upperW * 0.38, 0, Math.PI * 2);
      ctx.fill();
    };

    // 1. 远侧双腿（暗沉退后增强立体感）
    const f2 = Math.sin(cycle + 0.78);
    const b2 = -Math.sin(cycle + 0.78);
    drawArticulatedLeg(7.5, 2.6, 11.4 + f2 * 3.1, 8.2 - f2 * 1.9, 15.2 + f2 * 5.2, 13.0 - f2 * 3.4, 2.0, legDark);
    drawArticulatedLeg(-9.5, 2.6, -13.6 + b2 * 3.0, 8.6 + b2 * 1.3, -18.0 + b2 * 4.8, 13.4 + b2 * 2.5, 2.1, legDark);

    // 2. 饱满流线型毛皮躯干（脊背冷月银棕 -> 腹部浅暖米棕 + 肩臀肌肉立体体积光影）
    const torsoGrad = ctx.createLinearGradient(0, -8, 0, 5);
    torsoGrad.addColorStop(0, coatTop);
    torsoGrad.addColorStop(0.58, coatMid);
    torsoGrad.addColorStop(1, coatBelly);
    ctx.fillStyle = torsoGrad;
    ctx.beginPath();
    ctx.moveTo(-15.5, -2.0);
    ctx.bezierCurveTo(-10.5, -7.8, 4.5, -7.4, 12.2, -4.5);
    ctx.bezierCurveTo(15.2, -2.5, 14.2, 3.4, 8.5, 4.4);
    ctx.bezierCurveTo(2.0, 5.4, -7.2, 4.0, -13.4, 3.4);
    ctx.bezierCurveTo(-16.8, 2.5, -17.2, 0.2, -15.5, -2.0);
    ctx.closePath();
    ctx.fill();

    // 肩部与后臀肌肉圆润体积高光 + 肋腹暗部凹陷（打破平面剪影感）
    const shoulderGrad = ctx.createRadialGradient(8.5, -2.2, 0.8, 7.5, -1.2, 6.2);
    shoulderGrad.addColorStop(0, isBack ? 'rgba(138, 114, 96, 0.34)' : 'rgba(210, 174, 138, 0.44)');
    shoulderGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shoulderGrad;
    ctx.beginPath();
    ctx.arc(7.5, -1.2, 6.2, 0, Math.PI * 2);
    ctx.fill();

    const rumpGrad = ctx.createRadialGradient(-9.5, -1.8, 0.8, -9.5, -1.2, 5.8);
    rumpGrad.addColorStop(0, isBack ? 'rgba(128, 108, 92, 0.32)' : 'rgba(198, 166, 134, 0.38)');
    rumpGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rumpGrad;
    ctx.beginPath();
    ctx.arc(-9.5, -1.2, 5.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(28, 16, 12, 0.28)';
    ctx.beginPath();
    ctx.ellipse(-1.2, 2.4, 7.2, 2.0, 0.06, 0, Math.PI * 2);
    ctx.fill();

    // 蓬松浅色翘尾
    ctx.fillStyle = maneCol;
    ctx.beginPath();
    ctx.moveTo(-14.8, -1.8);
    ctx.quadraticCurveTo(-19.4, -5.2, -18.2, -1.2);
    ctx.quadraticCurveTo(-16.2, 0.8, -14.8, 0.5);
    ctx.closePath();
    ctx.fill();

    // 3. 昂扬脖颈与蓬松冬季乳白颈鬃领圈
    const neckGrad = ctx.createLinearGradient(8, -17, 23, 2);
    neckGrad.addColorStop(0, coatTop);
    neckGrad.addColorStop(0.65, coatMid);
    neckGrad.addColorStop(1, maneCol);
    ctx.fillStyle = neckGrad;
    ctx.beginPath();
    ctx.moveTo(8.0, -4.6);
    ctx.bezierCurveTo(12.2, -10.8, 15.8, -15.4, 18.8, -17.0);
    ctx.lineTo(24.5, -15.2);
    ctx.quadraticCurveTo(24.8, -13.1, 22.0, -12.5);
    ctx.quadraticCurveTo(18.5, -12.1, 16.5, -8.3);
    ctx.bezierCurveTo(14.5, -3.6, 13.6, 0.8, 10.4, 3.2);
    ctx.closePath();
    ctx.fill();

    // 冬季驯鹿标志性厚实乳白胸鬃
    ctx.fillStyle = maneCol;
    ctx.beginPath();
    ctx.moveTo(15.5, -8.8);
    ctx.quadraticCurveTo(18.0, -4.2, 14.5, 1.5);
    ctx.quadraticCurveTo(11.0, 3.6, 8.8, 2.4);
    ctx.quadraticCurveTo(12.2, -2.2, 13.5, -8.2);
    ctx.closePath();
    ctx.fill();

    // 灵动鹿耳（外棕内浅）
    ctx.fillStyle = coatMid;
    ctx.beginPath();
    ctx.moveTo(16.8, -16.4);
    ctx.lineTo(14.3, -20.2);
    ctx.lineTo(17.9, -17.7);
    ctx.closePath();
    ctx.fill();

    // 4. 红色皮革挽具胸带与闪亮黄铜小铃铛
    ctx.strokeStyle = isBack ? '#5c1a22' : '#96202d';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(11.8, -4.4);
    ctx.quadraticCurveTo(13.2, -0.5, 10.0, 3.5);
    ctx.moveTo(1.5, -6.4);
    ctx.quadraticCurveTo(0.8, -1.0, 1.8, 4.2);
    ctx.stroke();
    // 胸口黄铜铃铛
    ctx.fillStyle = '#f2cc74';
    ctx.beginPath();
    ctx.arc(12.4, -0.2, 1.35, 0, Math.PI * 2);
    ctx.fill();

    // 5. 分层立体骨质象牙棕多分叉鹿角（远侧暗角 + 近侧亮角 + 顶沿冷银霜边高光）
    ctx.strokeStyle = isBack ? '#5c5048' : '#7b6856';
    ctx.lineWidth = 1.15;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(16.6, -16.8);
    ctx.bezierCurveTo(14.5, -21.8, 11.2, -25.2, 8.2, -26.4);
    ctx.moveTo(15.4, -20.2);
    ctx.quadraticCurveTo(18.6, -21.8, 20.0, -23.4);
    ctx.stroke();

    ctx.strokeStyle = isBack ? '#86786c' : '#c6b094';
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(17.4, -16.8);
    ctx.bezierCurveTo(15.6, -22.2, 12.2, -26.0, 9.0, -27.5);
    ctx.moveTo(16.4, -20.4);
    ctx.quadraticCurveTo(19.8, -22.4, 21.4, -24.2);
    ctx.moveTo(13.8, -23.7);
    ctx.quadraticCurveTo(15.4, -26.7, 16.5, -28.0);
    ctx.moveTo(11.3, -26.0);
    ctx.lineTo(12.2, -28.8);
    ctx.stroke();

    // 鹿角冷银霜边微光
    ctx.strokeStyle = isBack ? 'rgba(202, 224, 250, 0.28)' : 'rgba(228, 242, 255, 0.62)';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(17.1, -17.4);
    ctx.bezierCurveTo(15.3, -22.5, 12.0, -26.3, 8.9, -27.8);
    ctx.stroke();

    // 6. 近侧有力双关节奔跃四肢
    const f1 = gallop;
    const b1 = -gallop;
    drawArticulatedLeg(9.6, 2.2, 14.8 + f1 * 3.8, 7.2 - f1 * 2.2, 19.8 + f1 * 6.4, 11.4 - f1 * 4.5, 2.45, coatMid);
    drawArticulatedLeg(-11.6, 2.2, -16.2 + b1 * 3.6, 7.6 + b1 * 1.4, -21.8 + b1 * 6.0, 12.2 + b1 * 3.1, 2.55, coatMid);

    // 7. 双光源写实轮廓光：脊背受冷月银蓝顶光，腹侧/臀部受船头马灯微暖金光反照
    ctx.strokeStyle = isBack ? 'rgba(182, 212, 248, 0.42)' : 'rgba(204, 228, 255, 0.65)';
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(-14.8, -2.3);
    ctx.bezierCurveTo(-9.2, -7.5, 4.2, -7.0, 10.6, -5.0);
    ctx.bezierCurveTo(13.6, -10.6, 16.6, -15.0, 19.2, -16.5);
    ctx.lineTo(24.0, -15.0);
    ctx.stroke();

    if (!isBack) {
      ctx.strokeStyle = `rgba(255, 210, 134, ${(0.34 * lanternFlick).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-14.0, 2.8);
      ctx.bezierCurveTo(-6.0, 4.2, 4.0, 4.8, 10.0, 3.6);
      ctx.stroke();
    }

    // 8. 细节点睛（黑亮眼睛 + 领头鲁道夫温润红鼻晕 + 寒夜节奏白雾喘息！）
    ctx.fillStyle = '#18110e';
    ctx.beginPath();
    ctx.arc(20.6, -14.8, 0.75, 0, Math.PI * 2);
    ctx.fill();
    if (isRudolph) {
      const noseHalo = ctx.createRadialGradient(24.6, -14.3, 0.5, 24.6, -14.3, 5.2);
      noseHalo.addColorStop(0, `rgba(255, 86, 86, ${(0.72 * lanternFlick).toFixed(3)})`);
      noseHalo.addColorStop(1, 'rgba(255, 64, 64, 0)');
      ctx.fillStyle = noseHalo;
      ctx.beginPath();
      ctx.arc(24.6, -14.3, 5.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#e83c42';
      ctx.beginPath();
      ctx.arc(24.6, -14.3, 1.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffecec';
      ctx.beginPath();
      ctx.arc(24.2, -14.8, 0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 寒夜奔腾节奏白雾喘息（随奔跑相位周期性从鼻孔呼出并向后飘散）
    const breathPhase = ((timeSec * 1.45 + phase * 0.42) % 1 + 1) % 1;
    if (breathPhase < 0.65) {
      const bt = breathPhase / 0.65;
      const bAlpha = Math.sin(bt * Math.PI) * (isBack ? 0.22 : 0.36);
      const bx = 25.0 - bt * 8.5;
      const by = -13.2 - bt * 3.8 + Math.sin(timeSec * 8 + phase) * 0.6;
      const br = 1.6 + bt * 3.6;
      const bg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
      bg.addColorStop(0, `rgba(232, 244, 255, ${bAlpha.toFixed(3)})`);
      bg.addColorStop(1, 'rgba(210, 232, 255, 0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}
