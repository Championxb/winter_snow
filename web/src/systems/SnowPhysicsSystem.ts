import type { ObstacleRect, WallpaperSettings } from '../types';
import {
  drawOpticalGlow,
  getBokehSnowSprite,
  getSharedSceneLighting,
  getSnowGrainCanvas,
  getSoftFlakeSprite,
} from '../utils/OpticalLights';
import {
  getEffectiveWindowZ,
  getOccludingWindows,
  getWindowsAboveZ,
  isPointOccludedByUpperWindow,
  isWindowObstacle,
  sortWindowsBackToFront,
  withUpperWindowsClip,
  withWindowOcclusionClip,
} from '../utils/WindowOcclusion';
import type { SnowHeightmap } from './SnowHeightmap';

/** 窗口实时运动学状态（供雪堆惯性、彩条摆动与窗顶雪人平衡共享） */
export interface WindowKinematics {
  vx: number;
  vy: number;
  ax: number;
  ay: number;
  speed: number;
  accel: number;
  updatedAt: number;
}

/** 可选雪碎与冰裂拟音接口（完全兼容升级版 SoundEngine） */
export interface SnowPhysicsSoundLike {
  playSnowShatter?: (intensity?: number) => void;
  playIcicleBreak?: () => void;
}

/** 可选雪崩/冰凌碎裂事件回调钩子 */
export interface SnowPhysicsAudioHooks {
  onSnowShatter?: (intensity: number, x: number, y: number) => void;
  onIcicleBreak?: (x: number, y: number) => void;
}

const CRYSTAL_SNOWFLAKE_COUNT = 6;
let crystalFlakeSpritesCache: HTMLCanvasElement[] | null = null;

/**
 * 预绘 6 款高分辨率（64×64）经典六瓣对称晶莹雪花离屏精灵图：
 * 0 = 经典六瓣星状枝晶（Stellar Dendrite）
 * 1 = 精细蕨叶羽状雪花（Fernlike Dendrite）
 * 2 = 六角棱片冰晶（Sectored Hexagonal Plate）
 * 3 = 星芒棱柱晶花（Radiant Star Crystal）
 * 4 = 冰花蔷薇晶体（Frosted Rosette）
 * 5 = 纤细钻石针星雪（Diamond Needle Star）
 */
function buildCrystalFlakeSprite(kind: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const half = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.translate(half, half);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. 底层清透冰蓝光学折射柔晕
  const halo = ctx.createRadialGradient(0, 0, 1, 0, 0, 29);
  halo.addColorStop(0.0, 'rgba(255, 255, 255, 0.52)');
  halo.addColorStop(0.32, 'rgba(186, 232, 255, 0.34)');
  halo.addColorStop(0.72, 'rgba(128, 198, 248, 0.12)');
  halo.addColorStop(1.0, 'rgba(120, 190, 245, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, 29, 0, Math.PI * 2);
  ctx.fill();

  const drawSixFold = (drawArm: () => void) => {
    for (let k = 0; k < 6; k++) {
      ctx.save();
      ctx.rotate((k * Math.PI) / 3);
      drawArm();
      ctx.restore();
    }
  };

  // 双遍描边：先画半透明冰蓝折射晶体底层，再叠加锐利纯白晶棱高光
  const strokeDual = (trace: () => void, iceWidth: number, whiteWidth: number) => {
    ctx.beginPath();
    trace();
    ctx.strokeStyle = 'rgba(154, 218, 255, 0.78)';
    ctx.lineWidth = iceWidth;
    ctx.stroke();

    ctx.beginPath();
    trace();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.lineWidth = whiteWidth;
    ctx.stroke();
  };

  if (kind === 0) {
    // 0. 经典六瓣星状枝晶（Stellar Dendrite）
    drawSixFold(() => {
      strokeDual(() => {
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -25);
        // 内层 60° 对称分枝
        ctx.moveTo(0, -10);
        ctx.lineTo(-7.5, -15.5);
        ctx.moveTo(0, -10);
        ctx.lineTo(7.5, -15.5);
        // 外层 60° 对称分枝
        ctx.moveTo(0, -17.5);
        ctx.lineTo(-5.5, -22.2);
        ctx.moveTo(0, -17.5);
        ctx.lineTo(5.5, -22.2);
      }, 3.0, 1.35);
    });
  } else if (kind === 1) {
    // 1. 精细蕨叶羽状雪花（Fernlike Dendrite）
    drawSixFold(() => {
      strokeDual(() => {
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -26);
        const tiers: Array<[number, number, number]> = [
          [-7, 6.2, -11.2],
          [-12.5, 8.2, -17.8],
          [-18, 6.0, -22.2],
          [-22.2, 3.2, -24.8],
        ];
        for (const [y0, dx, y1] of tiers) {
          ctx.moveTo(0, y0);
          ctx.lineTo(-dx, y1);
          ctx.moveTo(0, y0);
          ctx.lineTo(dx, y1);
        }
      }, 2.5, 1.15);
    });
  } else if (kind === 2) {
    // 2. 六角棱片冰晶（Sectored Hexagonal Plate）
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3 - Math.PI / 2;
      const px = Math.cos(a) * 18.5;
      const py = Math.sin(a) * 18.5;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const plateGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, 19);
    plateGrad.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
    plateGrad.addColorStop(0.55, 'rgba(182, 228, 255, 0.52)');
    plateGrad.addColorStop(1, 'rgba(130, 198, 248, 0.34)');
    ctx.fillStyle = plateGrad;
    ctx.fill();

    drawSixFold(() => {
      strokeDual(() => {
        // 棱片外缘与内部晶脉
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -24.5);
        ctx.moveTo(0, -18.5);
        ctx.lineTo(16.0, -9.25);
        ctx.moveTo(0, -11);
        ctx.lineTo(9.5, -5.5);
        ctx.moveTo(0, -20.5);
        ctx.lineTo(-3.6, -23.2);
        ctx.moveTo(0, -20.5);
        ctx.lineTo(3.6, -23.2);
      }, 2.4, 1.1);
    });
  } else if (kind === 3) {
    // 3. 星芒棱柱晶花（Radiant Star Crystal）
    drawSixFold(() => {
      // 半透明菱形主晶体花瓣
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(-4.4, -14.5);
      ctx.lineTo(0, -26);
      ctx.lineTo(4.4, -14.5);
      ctx.closePath();
      ctx.fillStyle = 'rgba(198, 238, 255, 0.56)';
      ctx.fill();
      strokeDual(() => {
        ctx.moveTo(0, -4);
        ctx.lineTo(-4.4, -14.5);
        ctx.lineTo(0, -26);
        ctx.lineTo(4.4, -14.5);
        ctx.closePath();
        ctx.moveTo(0, -4);
        ctx.lineTo(0, -25.5);
      }, 2.2, 1.05);

      // 30° 副星芒细尖
      ctx.save();
      ctx.rotate(Math.PI / 6);
      strokeDual(() => {
        ctx.moveTo(0, -5);
        ctx.lineTo(0, -15.5);
      }, 2.0, 0.95);
      ctx.restore();
    });
  } else if (kind === 4) {
    // 4. 冰花蔷薇晶体（Frosted Rosette）
    drawSixFold(() => {
      strokeDual(() => {
        ctx.moveTo(0, -5.5);
        ctx.lineTo(-5.2, -13);
        ctx.lineTo(0, -21);
        ctx.lineTo(5.2, -13);
        ctx.closePath();
        ctx.moveTo(0, -21);
        ctx.lineTo(0, -25.5);
        ctx.moveTo(0, -8.5);
        ctx.lineTo(7.4, -4.25);
      }, 2.5, 1.15);

      // 瓣尖晶莹冰珠
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, -25.5, 1.65, 0, Math.PI * 2);
      ctx.fill();
    });
  } else {
    // 5. 纤细钻石针星雪（Diamond Needle Star）
    drawSixFold(() => {
      strokeDual(() => {
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -26.5);
        // 中段纤细菱形晶节
        ctx.moveTo(0, -11);
        ctx.lineTo(-3.4, -15);
        ctx.lineTo(0, -19);
        ctx.lineTo(3.4, -15);
        ctx.closePath();
      }, 2.2, 1.05);
    });
  }

  // 中心六角钻光与十字微星芒
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(6, 0);
  ctx.moveTo(0, -6);
  ctx.lineTo(0, 6);
  ctx.stroke();

  ctx.restore();
  return canvas;
}

export function getCrystalFlakeSprites(): HTMLCanvasElement[] | null {
  if (typeof document === 'undefined') return null;
  if (crystalFlakeSpritesCache) return crystalFlakeSpritesCache;
  const list: HTMLCanvasElement[] = [];
  for (let i = 0; i < CRYSTAL_SNOWFLAKE_COUNT; i++) {
    const spr = buildCrystalFlakeSprite(i);
    if (spr) list.push(spr);
  }
  if (list.length === CRYSTAL_SNOWFLAKE_COUNT) {
    crystalFlakeSpritesCache = list;
    return crystalFlakeSpritesCache;
  }
  return null;
}

interface Snowflake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  layer: 0 | 1 | 2; // 0=远景极细雪雾 1=中景柔焦与经典晶莹雪花 2=前景晶莹雪花与镜头大光圈散景
  isBokeh: boolean;
  /** 经典六瓣晶莹雪花款式索引（0~5），-1 表示柔焦或散景雪片 */
  crystalKind: number;
  goldenRank: number;
  alpha: number;
  phase: number;
  spin: number;
  angle: number;
}

/** 落在窗口积雪斜坡后产生微弹跳与顺坡翻滚的雪粒（告别碰线瞬间消失的生硬感） */
interface RollingGrain {
  obstacleId: string;
  /** 相对于窗口左上角 X 的局部横坐标 */
  localX: number;
  /** 高于雪面的局部微弹高度 */
  offsetY: number;
  vx: number;
  vy: number;
  r: number;
  amount: number;
  life: number;
  maxLife: number;
  bounces: number;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  life: number;
  maxLife: number;
  /** 粒子类型：powder=轻盈慢飘雪雾，crystal=明亮微晶雪粒 */
  kind: 'powder' | 'crystal';
}

interface FallingIcicle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  width: number;
  angle: number;
  spin: number;
  life: number;
  maxLife: number;
  sourceWindowId?: string;
  sourceZ?: number;
}

/** 冰凌撞击地面或下层窗口时飞溅的晶莹多面体冰屑 */
interface IceShard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  angle: number;
  spin: number;
  life: number;
  maxLife: number;
  alpha: number;
}

/** 较长冰凌尖端周期性凝聚并滴落的晶莹小水珠 */
interface IcicleDrop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
  sourceWindowId?: string;
  sourceZ?: number;
}

interface IcicleNode {
  offset: number;
  len: number;
  width: number;
  intact: boolean;
  phase: number;
  dripCooldown: number;
}

/** 窗口拖动撕裂、晃动或关闭时整块脱落、带旋转角速度与多尺度有机轮廓坠落的雪块 */
interface FallingSnowChunk {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  angle: number;
  spin: number;
  volume: number;
  /** 多尺度雪团轮廓确定性种子 */
  seed: number;
  /** 短暂级联脱落延迟（秒），呈现自然由边向心的雪崩波次 */
  releaseDelay: number;
  /** 碎裂代数（0=原始大块，1=撞击下层窗口后飞溅的次级碎块） */
  generation: number;
  sourceWindowId?: string;
  sourceZ?: number;
}

interface WindowMoveSample {
  x: number;
  y: number;
  t: number;
}

interface ObstacleSnowCap {
  rect: ObstacleRect;
  slots: Float32Array; // 每 4px 一槽的顶部积雪高度
  /** 槽位微晶确定性相位（避免渲染闪烁跳跃） */
  seedPhase: number;
  /** 左右竖直边框迎风绕流凝结的细腻侧边挂霜层（每 8px 一槽） */
  leftEdgeFrost: Float32Array;
  rightEdgeFrost: Float32Array;
  topIcicles: IcicleNode[];
  bottomIcicles: IcicleNode[];
  /** 窗口冰凌生长系数 [0, 1] */
  icicleGrowth: number;
  /** 清除积雪或晃窗折断冰凌后的冷却倒计时（秒），冷却期内严格保持冰凌为 0 */
  icicleCooldown: number;
  /** 最近移动轨迹（用于检测左右快速晃动清雪） */
  moveHistory: WindowMoveSample[];
  lastShakeAt: number;
  /** 边角积雪过厚雪崩冷却计时 */
  edgeSpillCooldown: number;
  /** 加速度剪应力撕裂冷却计时 */
  tearCooldown: number;
  /** 实时窗口运动学状态 */
  kinematics: WindowKinematics;
  /** 惯性视觉剪切微偏移（使雪檐在窗口急动时可见轻微迟滞摆动） */
  visualShearX: number;
  visualLiftY: number;
  /** 内部交替休止角扫描奇偶 */
  relaxParity: number;
  /** 最近一帧的窗口有效前景深度（窗口关闭后仍可用于坠落碎块防穿模裁剪） */
  effectiveZ: number;
}

/**
 * 高真实度窗口落雪与积雪物理引擎
 * - 着陆微物理：雪花触碰窗顶斜坡产生雪粉飞溅、弹性微跳与顺坡翻滚（RollingGrain），再沿休止角松弛塑形
 * - 窗口运动学惯性响应：逐帧追踪窗口速度 (vx, vy) 与加速度 (ax, ay)，拖动/急停/急拉时窗顶积雪向反方向惯性堆叠、
 *   高凸雪檐被剪应力撕裂成带旋转角速度的多尺度不规则雪块与飘扬雪雾，脆弱冰凌同步断裂坠落
 * - 窗口关闭/最小化多尺度级联雪崩，支持砸向下层打开的软件窗口并溅射二次堆积或最终汇入底部雪地
 * - 窗口四边空气动力学绕流缓冲场 + 自然风吹迎风角薄霜，绝无穿模与生硬珠串
 * - 多层次立体雪檐渲染：暖金迎光坡 + 冷蓝背光体积阴影 + 悬挑雪檐（Snow Cornice）+ 雪粒纹理 + 微晶星闪
 */
export class SnowPhysicsSystem {
  private readonly slotWidth = 4;
  private readonly maxIconCapHeight = 14;
  private readonly maxWindowCapHeight = 25;
  /** 最大化/贴顶窗口右端控制按钮（— □ ×）安全避让宽度（px），范围内彻底收薄至 0 */
  private readonly maximizedCaptionSafeWidth = 172;
  /** 窗控按钮区左侧平滑收薄过渡带宽度（px） */
  private readonly maximizedCaptionTaperWidth = 44;
  /** 清除/晃落冰凌后的自然再生冷却期（秒，25~35s）：冷却期内严格不长新冰凌 */
  private readonly icicleClearCooldownSec = 28;
  /** 窗顶平均积雪达到此自然厚度阈值（px）后才开始缓慢萌发冰凌 */
  private readonly icicleMinSnowDepth = 5.0;

  private width = 1280;
  private height = 720;
  private flakes: Snowflake[] = [];
  private rollingGrains: RollingGrain[] = [];
  private bursts: BurstParticle[] = [];
  private fallingIcicles: FallingIcicle[] = [];
  private iceShards: IceShard[] = [];
  private icicleDrops: IcicleDrop[] = [];
  private fallingChunks: FallingSnowChunk[] = [];
  private caps = new Map<string, ObstacleSnowCap>();
  private activeObstacles: ObstacleRect[] = [];
  private kinematicsCache = new Map<string, WindowKinematics>();
  private lastRenderTimeSec = 0;

  private shakeCallback?: (obstacleId: string, impulseX: number) => void;
  private windowClosedCallback?: (obstacleId: string, rect: ObstacleRect) => void;
  private soundEngine: SnowPhysicsSoundLike | null = null;
  private audioHooks: SnowPhysicsAudioHooks | null = null;
  private snowShatterAudioCooldown = 0;
  private icicleBreakAudioCooldown = 0;

  constructor(width: number, height: number) {
    this.resize(width, height);
    this.syncFlakeCount(115, true);
  }

  public setOnWindowShaken(cb: (obstacleId: string, impulseX: number) => void): void {
    this.shakeCallback = cb;
  }

  public setOnWindowClosed(cb: (obstacleId: string, rect: ObstacleRect) => void): void {
    this.windowClosedCallback = cb;
  }

  /** 绑定可选音效引擎，在窗顶雪崩/雪块砸落或冰凌折断碎裂时触发 playSnowShatter / playIcicleBreak */
  public setSoundEngine(sound: SnowPhysicsSoundLike | null | undefined): void {
    this.soundEngine = sound ?? null;
  }

  /** 绑定可选音频事件回调钩子（独立于 SoundEngine，便于定制监听或静音隔离） */
  public setAudioHooks(hooks: SnowPhysicsAudioHooks | null | undefined): void {
    this.audioHooks = hooks ?? null;
  }

  private emitSnowShatter(
    intensity: number,
    x: number,
    y: number,
    soundOverride?: SnowPhysicsSoundLike
  ): void {
    if (this.snowShatterAudioCooldown > 0) return;
    const clamped = Math.max(0.2, Math.min(1.0, intensity));
    this.snowShatterAudioCooldown = 0.16;
    const target = soundOverride ?? this.soundEngine;
    target?.playSnowShatter?.(clamped);
    this.audioHooks?.onSnowShatter?.(clamped, x, y);
  }

  private emitIcicleBreak(x: number, y: number, soundOverride?: SnowPhysicsSoundLike): void {
    if (this.icicleBreakAudioCooldown > 0) return;
    this.icicleBreakAudioCooldown = 0.14;
    const target = soundOverride ?? this.soundEngine;
    target?.playIcicleBreak?.();
    this.audioHooks?.onIcicleBreak?.(x, y);
  }

  /** 判断窗口是否为最大化或贴近屏幕顶部的软件窗口（需要避让右上角控制按钮区） */
  public isMaximizedOrTopDockedWindow(rect: ObstacleRect): boolean {
    if (!isWindowObstacle(rect)) return false;
    return (
      Boolean((rect as ObstacleRect & { isMaximized?: boolean }).isMaximized) ||
      rect.y <= 16
    );
  }

  /**
   * 获取指定窗口右端控制按钮（— □ ×）安全清空宽度（px）：
   * - 最大化或贴顶宽窗（rect.isMaximized || (rect.y <= 16 && rect.width >= 0.75 * screenW)）：严格让出 172px；
   * - 贴顶分屏窄窗（rect.y <= 16）：按比例收敛至最多 172px；
   * - 普通浮动窗口：返回 0，保持完整窗顶雪毯与左右圆润垂檐。
   */
  public getWindowCaptionClearWidth(rect: ObstacleRect): number {
    if (!isWindowObstacle(rect)) return 0;
    const isMaxOrTopWide =
      Boolean((rect as ObstacleRect & { isMaximized?: boolean }).isMaximized) ||
      (rect.y <= 16 && rect.width >= this.width * 0.75);
    if (isMaxOrTopWide) {
      return Math.min(rect.width * 0.45, this.maximizedCaptionSafeWidth);
    }
    if (rect.y <= 16) {
      return Math.min(this.maximizedCaptionSafeWidth, Math.max(120, rect.width * 0.36));
    }
    return 0;
  }

  /**
   * 计算指定横坐标在窗口顶边的平滑收薄权重 [0, 1]：
   * - 最大化/贴顶窗右端 172px 控制按钮区严格返回 0（绝不画垂雪、不画冰凌）；
   * - 按钮区左侧 44px 过渡带内以平滑余弦曲线渐薄至 0。
   */
  private getCaptionSafeTaperFactor(rect: ObstacleRect, worldX: number): number {
    const clearW = this.getWindowCaptionClearWidth(rect);
    if (clearW <= 0) return 1;
    const clearStartX = rect.x + rect.width - clearW;
    if (worldX >= clearStartX) return 0;
    const taperStartX = clearStartX - this.maximizedCaptionTaperWidth;
    if (worldX <= taperStartX) return 1;
    const u = (worldX - taperStartX) / Math.max(1, clearStartX - taperStartX);
    return 0.5 * (1 + Math.cos(Math.PI * u));
  }

  /** 将最大化/贴顶窗口右端控制按钮区的槽位平滑清零，确保物理雪深与视觉渲染严格一致 */
  private applyCaptionSafeTaperToSlots(rect: ObstacleRect, slots: Float32Array): void {
    const clearW = this.getWindowCaptionClearWidth(rect);
    if (clearW <= 0) return;
    const clearStartX = rect.x + rect.width - clearW;
    const taperStartX = clearStartX - this.maximizedCaptionTaperWidth;
    for (let i = 0; i < slots.length; i++) {
      const wx = rect.x + i * this.slotWidth;
      if (wx >= clearStartX) {
        slots[i] = 0;
      } else if (wx > taperStartX) {
        const taper = this.getCaptionSafeTaperFactor(rect, wx);
        slots[i] = Math.min(slots[i], this.maxWindowCapHeight * taper);
        if (slots[i] > 0) {
          slots[i] *= Math.min(1, taper + 0.12 * (1 - taper) * taper);
        }
      }
    }
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
  }

  public getActiveObstacles(): ObstacleRect[] {
    return this.activeObstacles;
  }

  /** 获取单个软件窗口的实时速度与加速度（供 WindowDecorSystem / SnowmanSystem 联动） */
  public getWindowKinematics(obstacleId: string): WindowKinematics | null {
    const cap = this.caps.get(obstacleId);
    return cap ? { ...cap.kinematics } : null;
  }

  /** 获取所有活跃窗口的运动学状态只读视图 */
  public getAllWindowKinematics(): ReadonlyMap<string, WindowKinematics> {
    this.kinematicsCache.clear();
    for (const [id, cap] of this.caps.entries()) {
      this.kinematicsCache.set(id, cap.kinematics);
    }
    return this.kinematicsCache;
  }

  public getCapDepthAt(obstacleId: string): number {
    const cap = this.caps.get(obstacleId);
    if (!cap || cap.slots.length === 0) return 0;
    let total = 0;
    for (let i = 0; i < cap.slots.length; i++) total += cap.slots[i];
    return total / cap.slots.length;
  }

  /** 获取指定障碍物顶雪全宽平均厚度（px），与 getCapDepthAt 一致，供伙伴/雪人系统统一查询 */
  public getAverageCapDepth(obstacleId: string): number {
    return this.getCapDepthAt(obstacleId);
  }

  /**
   * 获取指定软件窗口顶边在 screenX 处（或全宽平均）的真实积雪厚度（px；无积雪或位于最大化窗控按钮区返回 0）。
   * 供 SnowmanSystem / ChristmasCompanionSystem / SceneManager 精准判断软件窗口顶雪层。
   */
  public getWindowSnowDepth(windowId: string, screenX?: number): number {
    const cap = this.caps.get(windowId);
    if (!cap || cap.slots.length === 0) return 0;
    if (screenX === undefined || !Number.isFinite(screenX)) {
      return this.getCapDepthAt(windowId);
    }
    if (screenX < cap.rect.x - 4 || screenX > cap.rect.x + cap.rect.width + 4) {
      return 0;
    }
    const clearW = this.getWindowCaptionClearWidth(cap.rect);
    if (clearW > 0 && screenX >= cap.rect.x + cap.rect.width - clearW) {
      return 0;
    }
    if (
      isWindowObstacle(cap.rect) &&
      isPointOccludedByUpperWindow(screenX, cap.rect.y, windowId, this.activeObstacles)
    ) {
      return 0;
    }
    const exact = Math.max(0, Math.min(cap.slots.length - 1, (screenX - cap.rect.x) / this.slotWidth));
    const i0 = Math.floor(exact);
    const i1 = Math.min(cap.slots.length - 1, i0 + 1);
    const frac = exact - i0;
    const interp = cap.slots[i0] + (cap.slots[i1] - cap.slots[i0]) * frac;
    const left = cap.slots[Math.max(0, i0 - 1)];
    const right = cap.slots[Math.min(cap.slots.length - 1, i1 + 1)];
    return Math.max(interp, (left + interp + right) / 3);
  }

  /** getWindowSnowDepth 便捷别名（供外部伙伴/雪人模块查询指定窗口或指定 X 处的顶雪厚度） */
  public getWindowCapDepth(obstacleId: string, screenX?: number): number {
    return this.getWindowSnowDepth(obstacleId, screenX);
  }

  /** 返回窗口顶雪各槽高度快照（可用于分析重心偏置与测试） */
  public getCapProfile(obstacleId: string): Float32Array | null {
    const cap = this.caps.get(obstacleId);
    return cap ? new Float32Array(cap.slots) : null;
  }

  /** 获取窗口顶边某 X 处的雪堆顶部 Y（线性插值，供站在窗口雪顶上的雪人、伙伴与微粒精准贴合） */
  public getCapSurfaceY(obstacleId: string, x: number): number | null {
    const cap = this.caps.get(obstacleId);
    if (!cap || cap.slots.length === 0) return null;
    const exact = Math.max(0, Math.min(cap.slots.length - 1, (x - cap.rect.x) / this.slotWidth));
    const i0 = Math.floor(exact);
    const i1 = Math.min(cap.slots.length - 1, i0 + 1);
    const frac = exact - i0;
    const h = cap.slots[i0] + (cap.slots[i1] - cap.slots[i0]) * frac;
    if (this.isMaximizedOrTopDockedWindow(cap.rect)) {
      return Math.max(2, cap.rect.y + Math.min(10, h * 0.45));
    }
    return cap.rect.y - h * 0.78;
  }

  /** 获取窗口顶边某 X 处积雪表面的局部坡度 dy/dx（>0 向右下倾，<0 向左下倾） */
  public getCapSlopeAt(obstacleId: string, x: number): number {
    const cap = this.caps.get(obstacleId);
    if (!cap || cap.slots.length < 3) return 0;
    const idx = Math.max(0, Math.min(cap.slots.length - 1, Math.floor((x - cap.rect.x) / this.slotWidth)));
    const iL = Math.max(0, idx - 2);
    const iR = Math.min(cap.slots.length - 1, idx + 2);
    if (iL === iR) return 0;
    return (cap.slots[iL] - cap.slots[iR]) / ((iR - iL) * this.slotWidth);
  }

  public getBurstCount(): number {
    return this.bursts.length;
  }

  public getRollingGrainCount(): number {
    return this.rollingGrains.length;
  }

  public getFallingIcicleCount(): number {
    return this.fallingIcicles.length;
  }

  public getIceShardCount(): number {
    return this.iceShards.length;
  }

  public getIcicleDropCount(): number {
    return this.icicleDrops.length;
  }

  public getFallingChunkCount(): number {
    return this.fallingChunks.length;
  }

  /** 返回系统支持的经典六瓣晶莹雪花晶体款式数（6 种） */
  public getCrystalSpriteCount(): number {
    const sprites = getCrystalFlakeSprites();
    return sprites ? sprites.length : CRYSTAL_SNOWFLAKE_COUNT;
  }

  /** 返回当前飘雪池中 6 种经典晶莹雪花款式的数量分布（便于验证多样性） */
  public getCrystalFlakeDistribution(): Record<number, number> {
    const dist: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (let i = 0; i < this.flakes.length; i++) {
      const k = this.flakes[i].crystalKind;
      if (k >= 0 && k < CRYSTAL_SNOWFLAKE_COUNT) {
        dist[k]++;
      }
    }
    return dist;
  }

  public getIcicleGrowth(obstacleId: string): number {
    return this.caps.get(obstacleId)?.icicleGrowth ?? 0;
  }

  public getIcicleCooldown(obstacleId: string): number {
    return this.caps.get(obstacleId)?.icicleCooldown ?? 0;
  }

  /** 返回软件窗口左右竖直边框因风雪绕流碰撞凝结的平均挂霜厚度 */
  public getSideBorderFrost(obstacleId: string): number {
    const cap = this.caps.get(obstacleId);
    if (!cap) return 0;
    let sum = 0;
    const len = cap.leftEdgeFrost.length + cap.rightEdgeFrost.length;
    if (len === 0) return 0;
    for (let i = 0; i < cap.leftEdgeFrost.length; i++) sum += cap.leftEdgeFrost[i];
    for (let i = 0; i < cap.rightEdgeFrost.length; i++) sum += cap.rightEdgeFrost[i];
    return sum / len;
  }

  /** 一键清空所有窗口/图标积雪与冰凌，并进入自然冷却期（冷却期内冰凌保持为 0 不立即重现） */
  public clearAllSnow(): void {
    for (const cap of this.caps.values()) {
      this.shatterCap(cap, 0, -25, true);
      cap.slots.fill(0);
      cap.leftEdgeFrost.fill(0);
      cap.rightEdgeFrost.fill(0);
      cap.icicleGrowth = 0;
      cap.icicleCooldown = this.icicleClearCooldownSec;
      cap.visualShearX = 0;
      cap.visualLiftY = 0;
      for (const ic of cap.topIcicles) ic.intact = true;
      for (const ic of cap.bottomIcicles) ic.intact = true;
    }
    this.rollingGrains.length = 0;
    this.icicleDrops.length = 0;
  }

  /** 清空指定窗口（或全部窗口）积雪与冰凌，并重置冷却计时 */
  public clearWindowSnow(obstacleId?: string): void {
    if (!obstacleId) {
      this.clearAllSnow();
      return;
    }
    const cap = this.caps.get(obstacleId);
    if (!cap) return;
    this.shatterCap(cap, 0, -22, true);
    cap.slots.fill(0);
    cap.leftEdgeFrost.fill(0);
    cap.rightEdgeFrost.fill(0);
    cap.icicleGrowth = 0;
    cap.icicleCooldown = this.icicleClearCooldownSec;
    cap.visualShearX = 0;
    cap.visualLiftY = 0;
    for (const ic of cap.topIcicles) ic.intact = true;
    for (const ic of cap.bottomIcicles) ic.intact = true;
  }

  /** 主动触发某窗口晃动清雪（可由 C# 原生宿主或前端模拟窗口拖拽检测调用） */
  public triggerWindowShake(obstacleId: string, impulseX = 120): boolean {
    const cap = this.caps.get(obstacleId);
    if (!cap) return false;
    const now = performance.now();
    if (now - cap.lastShakeAt < 380) return false;

    const hasSnow = this.getCapDepthAt(obstacleId) > 0.6 || cap.icicleGrowth > 0.08;
    cap.lastShakeAt = now;
    if (hasSnow) {
      this.collapseCapToChunks(cap, impulseX, -28, true);
      cap.slots.fill(0);
      cap.leftEdgeFrost.fill(0);
      cap.rightEdgeFrost.fill(0);
      cap.icicleGrowth = 0;
      cap.icicleCooldown = this.icicleClearCooldownSec;
      cap.visualShearX = 0;
      cap.visualLiftY = 0;
      for (const ic of cap.topIcicles) ic.intact = true;
      for (const ic of cap.bottomIcicles) ic.intact = true;
    }
    // 同步清理附着在此窗口上的滚动雪粒，转为飞扬粉雪
    for (let i = this.rollingGrains.length - 1; i >= 0; i--) {
      if (this.rollingGrains[i].obstacleId === obstacleId) {
        const g = this.rollingGrains[i];
        this.spawnSnowBurst(cap.rect.x + g.localX, cap.rect.y - 4, 2, impulseX * 0.4, -40);
        this.rollingGrains.splice(i, 1);
      }
    }
    this.shakeCallback?.(obstacleId, impulseX);
    return hasSnow;
  }

  /**
   * 清理软件窗口被更上层窗口压住的顶边积雪槽位与侧边框挂霜，
   * 确保下层窗口被覆盖段物理积雪严格归零，绝不穿透顶层窗口偷偷积雪
   */
  private clearOccludedCapRegions(cap: ObstacleSnowCap, obstacles: ObstacleRect[]): void {
    const rect = cap.rect;
    if (!isWindowObstacle(rect)) return;
    const occluders = getOccludingWindows(rect.id, obstacles);
    if (occluders.length === 0) return;

    const slots = cap.slots;
    for (let i = 0; i < slots.length; i++) {
      if (slots[i] <= 0) continue;
      const wx = rect.x + (i + 0.5) * this.slotWidth;
      for (let j = 0; j < occluders.length; j++) {
        const topWin = occluders[j];
        if (
          wx >= topWin.x &&
          wx <= topWin.x + topWin.width &&
          rect.y >= topWin.y &&
          rect.y <= topWin.y + topWin.height
        ) {
          slots[i] = 0;
          break;
        }
      }
    }

    const leftX = rect.x;
    const rightX = rect.x + rect.width;
    for (let ei = 0; ei < cap.leftEdgeFrost.length; ei++) {
      const fy = rect.y + ei * 8 + 4;
      if (cap.leftEdgeFrost[ei] > 0) {
        for (let j = 0; j < occluders.length; j++) {
          const topWin = occluders[j];
          if (
            leftX >= topWin.x &&
            leftX <= topWin.x + topWin.width &&
            fy >= topWin.y &&
            fy <= topWin.y + topWin.height
          ) {
            cap.leftEdgeFrost[ei] = 0;
            break;
          }
        }
      }
      if (cap.rightEdgeFrost[ei] > 0) {
        for (let j = 0; j < occluders.length; j++) {
          const topWin = occluders[j];
          if (
            rightX >= topWin.x &&
            rightX <= topWin.x + topWin.width &&
            fy >= topWin.y &&
            fy <= topWin.y + topWin.height
          ) {
            cap.rightEdgeFrost[ei] = 0;
            break;
          }
        }
      }
    }
  }

  /** 解析坠落雪块/冰凌/水珠应被哪些更顶层的软件窗口裁剪 */
  private getDebrisOccluders(sourceWindowId?: string, sourceZ?: number): ObstacleRect[] {
    if (this.activeObstacles.length === 0) return [];
    if (sourceWindowId) {
      const hasSource = this.activeObstacles.some(
        (o) => isWindowObstacle(o) && o.id === sourceWindowId
      );
      if (hasSource) {
        return getOccludingWindows(sourceWindowId, this.activeObstacles);
      }
    }
    if (sourceZ !== undefined && Number.isFinite(sourceZ)) {
      return getWindowsAboveZ(sourceZ, this.activeObstacles);
    }
    return [];
  }

  /** 判断某点 ± 半径包围盒是否与给定上层窗口列表任一窗口重叠 */
  private overlapsAnyOccluder(
    x: number,
    y: number,
    rx: number,
    ry: number,
    occluders: ObstacleRect[]
  ): boolean {
    for (let i = 0; i < occluders.length; i++) {
      const w = occluders[i];
      if (
        x + rx >= w.x &&
        x - rx <= w.x + w.width &&
        y + ry >= w.y &&
        y - ry <= w.y + w.height
      ) {
        return true;
      }
    }
    return false;
  }

  /** 同步最新桌面文件图标与软件窗口矩形，追踪运动学速度/加速度并驱动真实惯性物理 */
  public setObstacles(obstacles: ObstacleRect[], shakeToClear = true): void {
    this.activeObstacles = obstacles;
    const seen = new Set<string>();
    const now = performance.now();
    const totalObs = obstacles.length;

    for (let obsIdx = 0; obsIdx < totalObs; obsIdx++) {
      const rect = obstacles[obsIdx];
      if (rect.width < 16 || rect.height < 12) continue;
      seen.add(rect.id);
      const isWindow = isWindowObstacle(rect);
      const effZ = isWindow ? getEffectiveWindowZ(rect, obsIdx, totalObs) : 0;
      const existing = this.caps.get(rect.id);

      if (!existing) {
        const slotCount = Math.max(4, Math.ceil(rect.width / this.slotWidth));
        const slots = new Float32Array(slotCount);
        const seedPhase = this.hashString(rect.id) * 0.017;

        // 新出现的软件窗口预设一层自然柔和波浪起伏的蓬松奶油白雪毯（左右端角圆润饱满）
        const seedHeight = isWindow ? 9.6 : 2.5;
        for (let i = 1; i < slotCount - 1; i++) {
          const t = i / (slotCount - 1);
          const edgeFade = isWindow
            ? 0.34 + 0.66 * Math.pow(Math.sin(t * Math.PI), 0.48)
            : Math.pow(Math.sin(t * Math.PI), 0.68);
          const organic =
            0.84 +
            0.13 * Math.sin(t * Math.PI * 3.1 + seedPhase) +
            0.09 * Math.cos(t * Math.PI * 6.8 + seedPhase * 1.7) +
            0.05 * Math.sin(t * Math.PI * 11.4 - seedPhase);
          slots[i] = Math.max(0.5, seedHeight * edgeFade * organic);
        }
        if (isWindow && slotCount >= 4) {
          slots[0] = Math.max(2.2, slots[1] * 0.72);
          slots[slotCount - 1] = Math.max(2.2, slots[slotCount - 2] * 0.72);
          this.applyCaptionSafeTaperToSlots(rect, slots);
        }

        // 窗口顶雪檐下方晶莹冰凌群（14~28px，长短错落成簇，与彩条交相辉映）
        const topIcicles: IcicleNode[] = [];
        if (isWindow) {
          const clusterCount = Math.min(18, Math.max(6, Math.floor(rect.width / 32)));
          for (let k = 0; k < clusterCount; k++) {
            const frac = (k + 0.3 + Math.random() * 0.42) / clusterCount;
            const nearEdge = frac < 0.24 || frac > 0.76;
            const isHero = k % 3 === 0 || nearEdge;
            const len = isHero ? 19 + Math.random() * 9 : 14 + Math.random() * 6;
            const width = isHero ? 2.6 + Math.random() * 1.2 : 1.9 + Math.random() * 0.9;
            topIcicles.push({
              offset: frac * rect.width,
              len,
              width,
              intact: true,
              phase: Math.random() * Math.PI * 2,
              dripCooldown: 2.2 + Math.random() * 3.8,
            });
          }
        } else {
          const iconCount = Math.min(4, Math.max(2, Math.floor(rect.width / 26)));
          for (let k = 0; k < iconCount; k++) {
            topIcicles.push({
              offset: ((k + 0.5 + (Math.random() - 0.5) * 0.35) / iconCount) * rect.width,
              len: 6 + Math.random() * 6,
              width: 1.6 + Math.random() * 0.6,
              intact: true,
              phase: Math.random() * Math.PI * 2,
              dripCooldown: 5 + Math.random() * 4,
            });
          }
        }

        // 窗口底边立体晶莹冰凌群（16~42px，两端密长、中部错落，多切面光学冰锥一眼可见！）
        const bottomIcicles: IcicleNode[] = [];
        if (isWindow) {
          const clusterCount = Math.min(26, Math.max(8, Math.floor(rect.width / 22)));
          for (let k = 0; k < clusterCount; k++) {
            const frac = (k + 0.25 + Math.random() * 0.5) / clusterCount;
            const nearEdge = frac < 0.28 || frac > 0.72;
            if (!nearEdge && Math.random() < 0.26) continue;
            const isHero = k % 3 === 1 || nearEdge;
            const len = nearEdge
              ? 24 + Math.random() * 18 // 24 ~ 42px
              : isHero
                ? 22 + Math.random() * 14 // 22 ~ 36px
                : 15 + Math.random() * 10; // 15 ~ 25px
            const width = Math.min(5.0, Math.max(2.2, len * 0.115 + Math.random() * 0.7));
            bottomIcicles.push({
              offset: frac * rect.width,
              len,
              width,
              intact: true,
              phase: Math.random() * Math.PI * 2,
              dripCooldown: 2.0 + Math.random() * 4.2,
            });
          }
        }

        const edgeSlotCount = Math.max(4, Math.ceil(rect.height / 8));
        const leftEdgeFrost = new Float32Array(edgeSlotCount);
        const rightEdgeFrost = new Float32Array(edgeSlotCount);

        this.caps.set(rect.id, {
          rect: { ...rect },
          slots,
          seedPhase,
          leftEdgeFrost,
          rightEdgeFrost,
          topIcicles,
          bottomIcicles,
          icicleGrowth: 0,
          icicleCooldown: 0,
          moveHistory: [{ x: rect.x, y: rect.y, t: now }],
          lastShakeAt: 0,
          edgeSpillCooldown: 0,
          tearCooldown: 0,
          kinematics: {
            vx: rect.vx ?? 0,
            vy: rect.vy ?? 0,
            ax: 0,
            ay: 0,
            speed: Math.hypot(rect.vx ?? 0, rect.vy ?? 0),
            accel: 0,
            updatedAt: now,
          },
          visualShearX: 0,
          visualLiftY: 0,
          relaxParity: 0,
          effectiveZ: effZ,
        });
      } else {
        existing.effectiveZ = effZ;
        const dx = rect.x - existing.rect.x;
        const dy = rect.y - existing.rect.y;
        const movedDist = Math.hypot(dx, dy);

        // 1. 计算实时窗口速度 (vx, vy) 与加速度 (ax, ay)
        const elapsedMs = now - existing.kinematics.updatedAt;
        // 若在极短时间内连续推送（或同步单测调用），按标准 60fps 帧步长兜底避免除零
        const dtKin = elapsedMs >= 4 && elapsedMs <= 250 ? elapsedMs / 1000 : 1 / 60;
        const rawVx =
          typeof rect.vx === 'number' && Math.abs(rect.vx) > 0.1
            ? rect.vx
            : dx / dtKin;
        const rawVy =
          typeof rect.vy === 'number' && Math.abs(rect.vy) > 0.1
            ? rect.vy
            : dy / dtKin;

        // 当位置未变动且宿主未提供速度时快速衰减归零防过冲；有位移时高响应采纳真实速度（与 4ms 单 HWND 快路径同步）
        const prevVx = existing.kinematics.vx;
        const prevVy = existing.kinematics.vy;
        const hasHostVel = typeof rect.vx === 'number' || typeof rect.vy === 'number';
        const nextVx = movedDist > 0.15 || hasHostVel ? prevVx * 0.16 + rawVx * 0.84 : prevVx * 0.35;
        const nextVy = movedDist > 0.15 || hasHostVel ? prevVy * 0.16 + rawVy * 0.84 : prevVy * 0.35;
        const clampedVx = Math.max(-2800, Math.min(2800, nextVx));
        const clampedVy = Math.max(-2800, Math.min(2800, nextVy));
        const nextAx = Math.max(-18000, Math.min(18000, (clampedVx - prevVx) / dtKin));
        const nextAy = Math.max(-18000, Math.min(18000, (clampedVy - prevVy) / dtKin));

        existing.kinematics.vx = clampedVx;
        existing.kinematics.vy = clampedVy;
        existing.kinematics.ax = nextAx;
        existing.kinematics.ay = nextAy;
        existing.kinematics.speed = Math.hypot(clampedVx, clampedVy);
        existing.kinematics.accel = Math.hypot(nextAx, nextAy);
        existing.kinematics.updatedAt = now;

        if (isWindow) {
          if (movedDist > 1.5) {
            existing.moveHistory.push({ x: rect.x, y: rect.y, t: now });
            while (existing.moveHistory.length > 0 && now - existing.moveHistory[0].t > 550) {
              existing.moveHistory.shift();
            }

            if (shakeToClear && this.detectHorizontalShake(existing.moveHistory)) {
              existing.moveHistory = [{ x: rect.x, y: rect.y, t: now }];
              existing.rect = { ...rect };
              this.triggerWindowShake(rect.id, clampedVx * 0.28 || dx * 4.5);
              continue;
            }

            // 应用窗口运动学惯性物理：反方向雪层滑移堆叠、边缘撕裂雪块、失重起飞与脆冰凌折断！
            this.applyWindowKinematicsToCap(existing, rect, dx, dy, dtKin);
          }
        } else if (movedDist > 12) {
          // 桌面文件图标拖动到新位置：原位置顶部的积雪帽瞬间抖落！
          this.shatterCap(existing, dx * 0.9, dy * 0.6, false);
          const slotCount = Math.max(4, Math.ceil(rect.width / this.slotWidth));
          existing.slots = new Float32Array(slotCount);
          existing.icicleGrowth = 0;
        }

        if (Math.abs(rect.width - existing.rect.width) > 6) {
          const slotCount = Math.max(4, Math.ceil(rect.width / this.slotWidth));
          const next = new Float32Array(slotCount);
          const oldLen = existing.slots.length;
          for (let i = 0; i < slotCount; i++) {
            const src = Math.min(oldLen - 1, Math.round((i / Math.max(1, slotCount - 1)) * (oldLen - 1)));
            next[i] = existing.slots[src];
          }
          existing.slots = next;
          const ratio = rect.width / Math.max(1, existing.rect.width);
          for (const ic of existing.topIcicles) ic.offset *= ratio;
          for (const ic of existing.bottomIcicles) ic.offset *= ratio;
        }
        if (Math.abs(rect.height - existing.rect.height) > 6) {
          const edgeCount = Math.max(4, Math.ceil(rect.height / 8));
          const nextL = new Float32Array(edgeCount);
          const nextR = new Float32Array(edgeCount);
          for (let i = 0; i < Math.min(edgeCount, existing.leftEdgeFrost.length); i++) {
            nextL[i] = existing.leftEdgeFrost[i];
            nextR[i] = existing.rightEdgeFrost[i];
          }
          existing.leftEdgeFrost = nextL;
          existing.rightEdgeFrost = nextR;
        }
        existing.rect = { ...rect };
        if (isWindow && this.getWindowCaptionClearWidth(rect) > 0) {
          this.applyCaptionSafeTaperToSlots(rect, existing.slots);
        }
      }
    }

    // 移除已关闭/最小化的窗口或图标：将窗口顶部整条积雪化作多尺度雪块与冰凌级联坠落！
    for (const [id, cap] of this.caps.entries()) {
      if (!seen.has(id)) {
        const isWin = isWindowObstacle(cap.rect);
        if (isWin) {
          this.collapseCapToChunks(cap, cap.kinematics.vx * 0.16, 12, true);
          this.windowClosedCallback?.(id, cap.rect);
        } else {
          this.shatterCap(cap, 0, -15, true);
        }
        // 将附着在该窗口上的滚动雪粒释放为自由雪粉
        for (let i = this.rollingGrains.length - 1; i >= 0; i--) {
          if (this.rollingGrains[i].obstacleId === id) {
            const g = this.rollingGrains[i];
            this.spawnSnowBurst(cap.rect.x + g.localX, cap.rect.y - 3, 2, g.vx * 0.5, 10);
            this.rollingGrains.splice(i, 1);
          }
        }
        this.caps.delete(id);
      }
    }

    // 多软件窗口堆叠遮挡同步：将所有被更上层窗口压住的下层窗雪槽与侧霜即时清零
    for (const cap of this.caps.values()) {
      if (isWindowObstacle(cap.rect)) {
        this.clearOccludedCapRegions(cap, obstacles);
      }
    }
  }

  /**
   * 窗口运动学惯性物理核心：
   * 1. 横向速度/加速度驱动窗顶松雪向反方向偏移堆叠（Inertial Sloshing）
   * 2. 超出静摩擦与剪切阈值时，边缘雪檐与雪脊峰顶撕裂为带旋转角速度的不规则雪块与雪雾
   * 3. 快速下拉产生失重剥离，急甩时部分脆弱冰凌断裂旋转坠落
   */
  private applyWindowKinematicsToCap(
    cap: ObstacleSnowCap,
    nextRect: ObstacleRect,
    dx: number,
    dy: number,
    dtKin: number
  ): void {
    const { slots, kinematics } = cap;
    const len = slots.length;
    if (len < 4) return;

    // 视觉弹性迟滞（窗口向右拖，雪帽视觉略微向左后仰；向下拖，雪帽微微滞空）
    cap.visualShearX = Math.max(-7, Math.min(7, cap.visualShearX - dx * 0.18));
    cap.visualLiftY = Math.max(-5, Math.min(4, cap.visualLiftY - dy * 0.14));

    // A. 惯性横向偏移堆叠（向右移动 dx > 0 -> 惯性力向左，雪量向左槽位迁移堆高！）
    const inertialDrive = -kinematics.ax * 0.00055 - dx * 0.045;
    if (Math.abs(inertialDrive) > 0.08) {
      const dir = inertialDrive > 0 ? 1 : -1; // 雪在槽位数组中的搬运方向
      const transferFraction = Math.min(0.42, Math.abs(inertialDrive) * 0.19);
      const passes = Math.min(3, Math.max(1, Math.ceil(Math.abs(dx) / 14)));

      for (let p = 0; p < passes; p++) {
        if (dir < 0) {
          // 向左挤压堆叠（从左向右扫描避免单步串联过冲）
          for (let i = 1; i < len; i++) {
            const movable = Math.max(0, slots[i] - 0.5) * transferFraction;
            if (movable > 0.02) {
              slots[i] -= movable;
              slots[i - 1] = Math.min(this.maxWindowCapHeight * 1.15, slots[i - 1] + movable);
            }
          }
        } else {
          // 向右挤压堆叠
          for (let i = len - 2; i >= 0; i--) {
            const movable = Math.max(0, slots[i] - 0.5) * transferFraction;
            if (movable > 0.02) {
              slots[i] -= movable;
              slots[i + 1] = Math.min(this.maxWindowCapHeight * 1.15, slots[i + 1] + movable);
            }
          }
        }
      }

      // 若雪量被惯性挤到端角溢出，直接撕裂边缘雪檐飞出！
      const spillSideIdx = dir < 0 ? 0 : len - 1;
      const innerSideIdx = dir < 0 ? 1 : len - 2;
      const edgeStack = (slots[spillSideIdx] + slots[innerSideIdx]) * 0.5;
      if (edgeStack > 5.5 && cap.tearCooldown <= 0 && this.fallingChunks.length < 180) {
        const shearTake = Math.min(edgeStack * 0.55, 7.5);
        slots[spillSideIdx] = Math.max(0, slots[spillSideIdx] - shearTake);
        slots[innerSideIdx] = Math.max(0, slots[innerSideIdx] - shearTake * 0.45);
        const edgeX = dir < 0 ? nextRect.x - 3 : nextRect.x + nextRect.width + 3;
        const edgeY = nextRect.y - edgeStack * 0.45;
        const throwVx = dir * (42 + Math.min(180, Math.abs(kinematics.vx) * 0.24));
        this.spawnSingleChunk(
          edgeX,
          edgeY,
          throwVx,
          -14 - Math.random() * 26 + dy * 1.2,
          10 + shearTake * 1.6,
          6 + shearTake * 0.9,
          dir * (2.6 + Math.random() * 3.8),
          Math.max(2.2, shearTake * 0.65),
          0,
          0,
          nextRect.id,
          cap.effectiveZ
        );
        this.spawnSnowBurst(edgeX, edgeY, 4, throwVx * 0.65, -28);
        cap.tearCooldown = 0.14;
      }
    }

    // B. 拖动速度 / 加速度剪切撕裂（中高速拖动窗口时，窗顶松雪碎裂成大小不一雪块与飘扬雪雾！）
    const speed = kinematics.speed;
    const accel = kinematics.accel;
    const movedFast = Math.hypot(dx, dy) > 14 || speed > 290 || accel > 1400;
    if (movedFast && cap.tearCooldown <= 0) {
      const severity = Math.min(
        1,
        Math.max((speed - 240) / 850, (accel - 1100) / 5500, (Math.hypot(dx, dy) - 12) / 55)
      );
      if (severity > 0.08) {
        const shedCount = Math.min(5, Math.max(1, Math.round(1 + severity * 4)));
        const lagDirX = dx !== 0 ? -Math.sign(dx) : -Math.sign(kinematics.vx || 1);
        let shedAny = false;

        for (let k = 0; k < shedCount; k++) {
          const pickIdx = Math.floor(Math.random() * len);
          const h = slots[pickIdx];
          if (h < 2.2) continue;
          const take = Math.min(h * (0.28 + severity * 0.34), 6.8);
          slots[pickIdx] -= take;
          if (pickIdx > 0) slots[pickIdx - 1] = Math.max(0, slots[pickIdx - 1] - take * 0.35);
          if (pickIdx < len - 1) slots[pickIdx + 1] = Math.max(0, slots[pickIdx + 1] - take * 0.35);

          const cx = nextRect.x + pickIdx * this.slotWidth;
          const cy = nextRect.y - h * 0.55;
          const vx = lagDirX * (26 + Math.min(150, speed * 0.22)) + (Math.random() - 0.5) * 44;
          const vy = -18 - Math.random() * 38 + Math.min(30, dy * 1.4);

          if (take > 2.0 && this.fallingChunks.length < 180) {
            this.spawnSingleChunk(
              cx,
              cy,
              vx,
              vy,
              8 + take * 2.1,
              5 + take * 1.15,
              (Math.random() - 0.5) * 7.2 + lagDirX * 2.2,
              Math.max(1.8, take * 0.58),
              0,
              0,
              nextRect.id,
              cap.effectiveZ
            );
          }
          this.spawnSnowBurst(cx, cy, 3 + Math.round(severity * 4), vx * 0.7, vy - 10);
          shedAny = true;
        }

        // C. 剧烈惯性剪切导致部分较长底边冰凌断裂旋转坠落
        if ((accel > 2200 || speed > 520 || Math.hypot(dx, dy) > 28) && cap.icicleGrowth > 0.2) {
          this.snapRandomIcicles(cap, nextRect, lagDirX * Math.min(140, speed * 0.25), severity > 0.6 ? 2 : 1);
        }

        if (shedAny) {
          cap.tearCooldown = Math.max(0.08, 0.24 - severity * 0.14);
          this.emitSnowShatter(0.32 + severity * 0.45, nextRect.x + nextRect.width * 0.5, nextRect.y);
        }
      }
    }

    // D. 急剧向下拖动窗口：顶部雪层瞬间失重剥离出一排小雪团滞空飞散！
    if (dy > 20 || (kinematics.vy > 480 && kinematics.ay > 1600)) {
      const stripStep = Math.max(5, Math.floor(len / 5));
      for (let i = 2; i < len - 2; i += stripStep) {
        const h = slots[i];
        if (h < 3.2) continue;
        const peel = h * 0.34;
        slots[i] -= peel;
        const cx = nextRect.x + i * this.slotWidth;
        const cy = nextRect.y - dy * 0.55 - h * 0.5;
        if (this.fallingChunks.length < 180) {
          this.spawnSingleChunk(
            cx,
            cy,
            -dx * 0.6 + (Math.random() - 0.5) * 35,
            -12 - Math.random() * 22,
            10 + peel * 1.6,
            6 + peel * 0.9,
            (Math.random() - 0.5) * 5.2,
            Math.max(1.8, peel * 0.55),
            0,
            0,
            nextRect.id,
            cap.effectiveZ
          );
        }
      }
    }

    // E. 窗口移动同时扰动附着在其顶面的滚动雪粒
    for (let i = 0; i < this.rollingGrains.length; i++) {
      const g = this.rollingGrains[i];
      if (g.obstacleId !== nextRect.id) continue;
      g.vx -= dx / Math.max(0.012, dtKin) * 0.22;
      if (dy > 8) g.offsetY += dy * 0.35;
    }

    // F. 窗口快速横移时清扫空气中的雪花，避免雪花僵硬穿模进入窗口内部
    if (Math.hypot(dx, dy) > 4) {
      for (let i = 0; i < this.flakes.length; i++) {
        const f = this.flakes[i];
        if (f.layer < 1) continue;
        if (
          f.x > nextRect.x + 1 &&
          f.x < nextRect.x + nextRect.width - 1 &&
          f.y > nextRect.y + 2 &&
          f.y < nextRect.y + nextRect.height - 2
        ) {
          // 顺着窗口移动方向推离外框并给予真实气流扰动速度
          if (dx > 1) {
            f.x = nextRect.x + nextRect.width + 3;
            f.vx = Math.max(f.vx, Math.min(220, kinematics.vx * 0.45 + 32));
          } else if (dx < -1) {
            f.x = nextRect.x - 3;
            f.vx = Math.min(f.vx, Math.max(-220, kinematics.vx * 0.45 - 32));
          } else if (dy < -1) {
            f.y = nextRect.y - 6;
            f.vy = Math.min(f.vy, -25);
          } else {
            const distL = f.x - nextRect.x;
            const distR = nextRect.x + nextRect.width - f.x;
            if (distL < distR) {
              f.x = nextRect.x - 3;
              f.vx = -Math.max(24, Math.abs(f.vx) * 0.5);
            } else {
              f.x = nextRect.x + nextRect.width + 3;
              f.vx = Math.max(24, Math.abs(f.vx) * 0.5);
            }
          }
        }
      }
    }
  }

  /** 随机折断若干根完好的底边与顶雪檐冰凌，带惯性速度与旋转角速度下坠 */
  private snapRandomIcicles(
    cap: ObstacleSnowCap,
    rect: ObstacleRect,
    impulseVx: number,
    maxSnap: number
  ): void {
    let snapped = 0;
    for (const ic of cap.bottomIcicles) {
      if (snapped >= maxSnap || this.fallingIcicles.length > 96) break;
      if (!ic.intact || Math.random() > 0.48) continue;
      ic.intact = false;
      snapped++;
      this.fallingIcicles.push({
        x: rect.x + ic.offset,
        y: rect.y + rect.height + 1,
        vx: impulseVx + (Math.random() - 0.5) * 48,
        vy: 14 + Math.random() * 28,
        len: Math.max(6, ic.len * cap.icicleGrowth),
        width: ic.width,
        angle: (Math.random() - 0.5) * 0.25,
        spin: (Math.random() - 0.5) * 8.5 + Math.sign(impulseVx || 1) * 2.4,
        life: 0,
        maxLife: 1.6 + Math.random() * 0.5,
        sourceWindowId: rect.id,
        sourceZ: cap.effectiveZ,
      });
    }
    if (snapped < maxSnap) {
      const clearW = this.getWindowCaptionClearWidth(rect);
      const topSafeRight = clearW > 0 ? rect.x + rect.width - clearW - 6 : Infinity;
      for (const ic of cap.topIcicles) {
        if (snapped >= maxSnap || this.fallingIcicles.length > 96) break;
        if (!ic.intact || rect.x + ic.offset >= topSafeRight || Math.random() > 0.42) continue;
        ic.intact = false;
        snapped++;
        this.fallingIcicles.push({
          x: rect.x + ic.offset,
          y: rect.y + 3,
          vx: impulseVx * 0.9 + (Math.random() - 0.5) * 52,
          vy: -4 + Math.random() * 22,
          len: Math.max(6, ic.len * cap.icicleGrowth),
          width: ic.width,
          angle: (Math.random() - 0.5) * 0.25,
          spin: (Math.random() - 0.5) * 9.0 + Math.sign(impulseVx || 1) * 2.2,
          life: 0,
          maxLife: 1.5 + Math.random() * 0.5,
          sourceWindowId: rect.id,
          sourceZ: cap.effectiveZ,
        });
      }
    }
    if (snapped > 0) {
      this.emitIcicleBreak(rect.x + rect.width * 0.5, rect.y + rect.height);
    }
  }

  /** 冰凌撞击下层窗口或地面时碎裂爆出一簇晶莹冰屑 */
  private spawnIceShards(x: number, y: number, baseVx: number, count = 6): void {
    for (let i = 0; i < count; i++) {
      if (this.iceShards.length >= 160) break;
      const ang = -Math.PI * (0.12 + Math.random() * 0.76);
      const spd = 42 + Math.random() * 110;
      this.iceShards.push({
        x: x + (Math.random() - 0.5) * 6,
        y: y - 1,
        vx: baseVx * 0.22 + Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 12,
        size: 2.0 + Math.random() * 2.8,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 16,
        life: 0,
        maxLife: 0.48 + Math.random() * 0.42,
        alpha: 0.85 + Math.random() * 0.15,
      });
    }
  }

  /** 检测窗口在 550ms 内是否出现 >= 2 次明显左右方向反转（Shake Window 手势） */
  private detectHorizontalShake(history: WindowMoveSample[]): boolean {
    if (history.length < 4) return false;
    let lastDir = 0;
    let reversals = 0;
    let totalTravel = 0;

    for (let i = 1; i < history.length; i++) {
      const dx = history[i].x - history[i - 1].x;
      if (Math.abs(dx) < 8) continue;
      totalTravel += Math.abs(dx);
      const dir = dx > 0 ? 1 : -1;
      if (lastDir !== 0 && dir !== lastDir) {
        reversals++;
      }
      lastDir = dir;
    }

    return reversals >= 2 && totalTravel >= 72;
  }

  /** 在指定位置爆发一簇轻盈粉雪与微晶粒子 */
  public spawnSnowBurst(x: number, y: number, count: number, baseVx = 0, baseVy = -40): void {
    for (let i = 0; i < count; i++) {
      if (this.bursts.length > 560) break;
      const angle = Math.random() * Math.PI * 2;
      const isPowder = Math.random() < 0.52;
      const speed = isPowder ? 10 + Math.random() * 44 : 18 + Math.random() * 76;
      this.bursts.push({
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 6,
        vx: baseVx + Math.cos(angle) * speed,
        vy: baseVy + Math.sin(angle) * speed * 0.62,
        r: isPowder ? 2.2 + Math.random() * 2.8 : 1.1 + Math.random() * 1.9,
        alpha: isPowder ? 0.45 + Math.random() * 0.3 : 0.78 + Math.random() * 0.2,
        life: 0,
        maxLife: isPowder ? 0.55 + Math.random() * 0.65 : 0.75 + Math.random() * 0.95,
        kind: isPowder ? 'powder' : 'crystal',
      });
    }
  }

  private spawnSingleChunk(
    x: number,
    y: number,
    vx: number,
    vy: number,
    w: number,
    h: number,
    spin: number,
    volume: number,
    releaseDelay: number,
    generation: number,
    sourceWindowId?: string,
    sourceZ?: number
  ): void {
    if (this.fallingChunks.length >= 210) return;
    this.fallingChunks.push({
      x,
      y,
      vx,
      vy,
      w: Math.max(6, Math.min(34, w)),
      h: Math.max(4.5, Math.min(20, h)),
      angle: (Math.random() - 0.5) * 0.35,
      spin,
      volume,
      seed: Math.random() * 1000,
      releaseDelay,
      generation,
      sourceWindowId,
      sourceZ,
    });
  }

  /**
   * 窗口关闭/最小化或剧烈晃动时，将整条窗顶积雪崩解为多尺度不规则雪块 + 次级碎块 + 飘扬粉雪 + 折断冰凌
   * 呈现富有层次感的真实雪崩级联！
   */
  private collapseCapToChunks(
    cap: ObstacleSnowCap,
    impulseX: number,
    baseVy: number,
    cascade = true
  ): void {
    const { rect, slots } = cap;
    let i = 0;
    const midIdx = slots.length * 0.5;

    let totalSpawnedChunks = 0;
    let maxAvgH = 0;

    while (i < slots.length) {
      // 多尺度动态切块：有时 3 槽小块，有时 6~7 槽蓬松大块，彻底打破机械等宽感
      const spanSlots = 3 + Math.floor(Math.random() * 5);
      const end = Math.min(slots.length, i + spanSlots);
      let avgH = 0;
      let maxLocalH = 0;
      for (let k = i; k < end; k++) {
        avgH += slots[k];
        if (slots[k] > maxLocalH) maxLocalH = slots[k];
      }
      const count = Math.max(1, end - i);
      avgH /= count;
      if (avgH >= 1.0) {
        totalSpawnedChunks++;
        if (avgH > maxAvgH) maxAvgH = avgH;
        const chunkW = Math.min(32, Math.max(10, count * this.slotWidth + 3 + Math.random() * 4));
        const chunkH = Math.min(19, Math.max(5.5, avgH * (0.95 + Math.random() * 0.25)));
        const cx = rect.x + (i + count * 0.5) * this.slotWidth;
        const cy = rect.y - avgH * 0.4;
        // 距离窗口中心的比例决定极短级联延迟（两端先松脱，中心紧随崩塌，总延迟 <= 0.085s）
        const edgeFrac = Math.abs(i + count * 0.5 - midIdx) / Math.max(1, midIdx);
        const delay = cascade ? (1 - edgeFrac) * 0.075 : 0;

        const outwardVx = (cx - (rect.x + rect.width * 0.5)) * 0.14;
        this.spawnSingleChunk(
          cx,
          cy,
          impulseX * 0.28 + outwardVx + (Math.random() - 0.5) * 46,
          baseVy + Math.random() * 38,
          chunkW,
          chunkH,
          (Math.random() - 0.5) * 5.2 + Math.sign(outwardVx || 1) * 1.4,
          Math.max(2.4, avgH * 0.7),
          delay,
          0,
          rect.id,
          cap.effectiveZ
        );

        // 厚雪段额外剥落 1 枚伴随小碎雪团，丰富尺度层次
        if (maxLocalH > 6.5 && Math.random() < 0.65) {
          this.spawnSingleChunk(
            cx + (Math.random() - 0.5) * chunkW * 0.6,
            cy - 3,
            impulseX * 0.34 + outwardVx * 1.3 + (Math.random() - 0.5) * 65,
            baseVy - 16 + Math.random() * 30,
            7 + Math.random() * 5,
            5 + Math.random() * 4,
            (Math.random() - 0.5) * 7.8,
            Math.max(1.2, avgH * 0.24),
            delay * 0.5,
            1,
            rect.id,
            cap.effectiveZ
          );
        }
      }
      i = end;
    }

    if (totalSpawnedChunks > 0) {
      this.emitSnowShatter(Math.min(1.0, 0.45 + maxAvgH / 22), rect.x + rect.width * 0.5, rect.y);
    }

    this.shatterCap(cap, impulseX, -14, true);
  }

  private shatterCap(
    cap: ObstacleSnowCap,
    impulseX: number,
    impulseY: number,
    dropIcicles: boolean
  ): void {
    const { rect, slots, bottomIcicles, topIcicles, icicleGrowth } = cap;

    // 1. 顶部积雪碎裂成轻盈飘散的雪粉烟雾与明亮雪晶
    for (let i = 0; i < slots.length; i += 2) {
      const h = slots[i];
      if (h > 0.9) {
        const px = rect.x + i * this.slotWidth;
        const py = rect.y - h * 0.5;
        const count = Math.min(3, Math.ceil(h / 4.0));
        for (let k = 0; k < count; k++) {
          if (this.bursts.length > 560) break;
          const isPowder = k === 0;
          this.bursts.push({
            x: px + (Math.random() - 0.5) * 6,
            y: py,
            vx: impulseX * 0.34 + (Math.random() - 0.5) * 92,
            vy: impulseY * 0.35 - 14 - Math.random() * 58,
            r: isPowder ? 2.4 + Math.random() * 2.6 : 1.4 + Math.random() * 2.2,
            alpha: isPowder ? 0.52 : 0.92,
            life: 0,
            maxLife: isPowder ? 0.72 + Math.random() * 0.7 : 0.95 + Math.random() * 0.95,
            kind: isPowder ? 'powder' : 'crystal',
          });
        }
      }
    }

    // 2. 折断所有仍完好的底边与顶边冰凌，带重力与旋转下坠！
    if (dropIcicles && icicleGrowth > 0.14) {
      let droppedCount = 0;
      const clampedVx = Math.max(-200, Math.min(200, impulseX * 0.42));
      for (const ic of bottomIcicles) {
        if (!ic.intact) continue;
        if (this.fallingIcicles.length > 90) break;
        droppedCount++;
        this.fallingIcicles.push({
          x: rect.x + ic.offset,
          y: rect.y + rect.height + 2,
          vx: clampedVx + (Math.random() - 0.5) * 58,
          vy: 10 + Math.random() * 34,
          len: ic.len * icicleGrowth,
          width: ic.width,
          angle: (Math.random() - 0.5) * 0.3,
          spin: (Math.random() - 0.5) * 7.8,
          life: 0,
          maxLife: 1.6 + Math.random() * 0.6,
          sourceWindowId: rect.id,
          sourceZ: cap.effectiveZ,
        });
      }
      const clearW = this.getWindowCaptionClearWidth(rect);
      const topSafeRight = clearW > 0 ? rect.x + rect.width - clearW - 6 : Infinity;
      for (const ic of topIcicles) {
        if (!ic.intact || rect.x + ic.offset >= topSafeRight) continue;
        if (this.fallingIcicles.length > 96) break;
        droppedCount++;
        this.fallingIcicles.push({
          x: rect.x + ic.offset,
          y: rect.y + 3,
          vx: clampedVx + (Math.random() - 0.5) * 65,
          vy: -10 + Math.random() * 26,
          len: ic.len * icicleGrowth,
          width: ic.width,
          angle: 0,
          spin: (Math.random() - 0.5) * 8.2,
          life: 0,
          maxLife: 1.4 + Math.random() * 0.5,
          sourceWindowId: rect.id,
          sourceZ: cap.effectiveZ,
        });
      }
      if (droppedCount > 0) {
        this.emitIcicleBreak(rect.x + rect.width * 0.5, rect.y + rect.height * 0.5);
      }
    }
  }

  /**
   * 向单个障碍物顶边槽位沉积雪花（含 5 槽平滑高斯核、冰凌再生与动态饱和上限）
   * @param allowOverflow 窗口上方大雪块砸落时允许短暂超载隆起，随后由休止角物理摊平
   */
  public depositOnCap(obstacleId: string, hitX: number, amount: number, allowOverflow = false): boolean {
    const cap = this.caps.get(obstacleId);
    if (!cap) return false;
    const isWindow = isWindowObstacle(cap.rect);
    const maxCap = isWindow ? this.maxWindowCapHeight : this.maxIconCapHeight;

    // 被更上层软件窗口压住的顶边区域严格禁止沉积积雪
    if (
      isWindow &&
      isPointOccludedByUpperWindow(hitX, cap.rect.y, obstacleId, this.activeObstacles)
    ) {
      return false;
    }

    const localX = hitX - cap.rect.x;
    const idx = Math.floor(localX / this.slotWidth);
    if (idx < 0 || idx >= cap.slots.length) return false;

    // 最大化/贴顶窗口右端 172px 控制按钮区严格不沉积积雪，过渡带按余弦平滑收薄
    const captionTaper = isWindow ? this.getCaptionSafeTaperFactor(cap.rect, hitX) : 1;
    if (captionTaper <= 0.01) return false;

    const frac = (idx + 0.5) / cap.slots.length;
    const edgeFactor = Math.sin(frac * Math.PI);
    // 叠加温和的确定性起伏，让雪丘在自然生长时拥有柔和波浪形态而非一条扁平直线
    const waveMod = 0.88 + 0.14 * Math.sin(frac * Math.PI * 5.2 + cap.seedPhase);
    const pillowShape = isWindow
      ? (0.46 + 0.54 * Math.pow(edgeFactor, 0.52)) * waveMod
      : 0.45 + 0.55 * edgeFactor;
    const localMax = maxCap * pillowShape * captionTaper * (allowOverflow ? 1.24 : 1.0);

    if (!allowOverflow && cap.slots[idx] >= localMax) {
      return false;
    }

    const kernel = [0.16, 0.46, 1.0, 0.46, 0.16];
    for (let k = -2; k <= 2; k++) {
      const target = idx + k;
      if (target < 0 || target >= cap.slots.length) continue;
      const targetWorldX = cap.rect.x + (target + 0.5) * this.slotWidth;
      if (
        isWindow &&
        isPointOccludedByUpperWindow(targetWorldX, cap.rect.y, obstacleId, this.activeObstacles)
      ) {
        continue;
      }
      const targetTaper = isWindow
        ? this.getCaptionSafeTaperFactor(cap.rect, cap.rect.x + target * this.slotWidth)
        : 1;
      if (targetTaper <= 0.01) continue;
      const capLimit = (allowOverflow ? maxCap * 1.25 : localMax) * targetTaper;
      cap.slots[target] = Math.min(capLimit, cap.slots[target] + amount * kernel[k + 2] * targetTaper);
    }
    // 冰凌生长严格遵守冷却期与最低雪厚门槛，不再因单颗落雪瞬间暴涨
    if (cap.icicleCooldown <= 0 && this.getCapDepthAt(obstacleId) >= this.icicleMinSnowDepth) {
      cap.icicleGrowth = Math.min(1, cap.icicleGrowth + 0.0004);
      if (cap.icicleGrowth > 0.35 && Math.random() < 0.03) {
        for (const ic of cap.bottomIcicles) {
          if (!ic.intact) {
            ic.intact = true;
            break;
          }
        }
      }
    }
    return true;
  }

  /** 鼠标快速划过障碍物顶边时将积雪扫落飞扬 */
  public brushObstacles(mouseX: number, mouseY: number, mouseVx: number, mouseVy: number): number {
    const speed = Math.hypot(mouseVx, mouseVy);
    if (speed < 95) return 0;

    let swept = 0;
    for (const cap of this.caps.values()) {
      const { rect, slots } = cap;
      if (
        isWindowObstacle(rect) &&
        isPointOccludedByUpperWindow(mouseX, mouseY, rect.id, this.activeObstacles)
      ) {
        continue;
      }
      if (
        mouseX >= rect.x - 16 &&
        mouseX <= rect.x + rect.width + 16 &&
        mouseY >= rect.y - this.maxWindowCapHeight - 16 &&
        mouseY <= rect.y + 18
      ) {
        const centerIdx = Math.floor((mouseX - rect.x) / this.slotWidth);
        const radiusSlots = 6;
        for (let k = -radiusSlots; k <= radiusSlots; k++) {
          const i = centerIdx + k;
          if (i >= 0 && i < slots.length && slots[i] > 0.6) {
            const take = Math.min(slots[i], 4.2);
            slots[i] -= take;
            swept += take;
            if (Math.random() < 0.58 && this.bursts.length < 560) {
              this.bursts.push({
                x: rect.x + i * this.slotWidth,
                y: rect.y - slots[i],
                vx: mouseVx * 0.28 + (Math.random() - 0.5) * 60,
                vy: mouseVy * 0.18 - 35 - Math.random() * 45,
                r: 1.6 + Math.random() * 2.4,
                alpha: 0.9,
                life: 0,
                maxLife: 0.78 + Math.random() * 0.7,
                kind: Math.random() < 0.45 ? 'powder' : 'crystal',
              });
            }
          }
        }
      }
    }
    return swept;
  }

  private syncFlakeCount(densityPercent: number, snowing: boolean): void {
    if (!snowing) return;
    const areaFactor = Math.min(1.6, Math.max(0.65, (this.width * this.height) / (1600 * 900)));
    const target = Math.round(280 * areaFactor * (densityPercent / 100));
    while (this.flakes.length < target) {
      this.flakes.push(this.createFlake(true));
    }
    if (this.flakes.length > target) {
      this.flakes.length = target;
    }
  }

  private createFlake(randomY: boolean): Snowflake {
    const roll = Math.random();
    const layer: 0 | 1 | 2 = roll < 0.34 ? 0 : roll < 0.74 ? 1 : 2;
    const isBokeh = layer === 2 && Math.random() < 0.30;
    // 中/近景非大散景雪花中约 42% 呈现 6 款经典六瓣对称晶莹雪花晶体，其余为柔焦/奶油散景雪片，层次丰富绝不单一
    const isCrystal =
      (layer === 1 && Math.random() < 0.38) || (layer === 2 && !isBokeh && Math.random() < 0.52);
    const crystalKind = isCrystal ? Math.floor(Math.random() * CRYSTAL_SNOWFLAKE_COUNT) : -1;

    const r =
      layer === 0
        ? 0.9 + Math.random() * 1.1
        : layer === 1
          ? isCrystal
            ? 3.8 + Math.random() * 2.4
            : 1.9 + Math.random() * 1.6
          : isBokeh
            ? 6.5 + Math.random() * 8.5
            : isCrystal
              ? 5.4 + Math.random() * 3.4
              : 2.8 + Math.random() * 2.2;
    const vy =
      layer === 0
        ? 18 + Math.random() * 16
        : layer === 1
          ? isCrystal
            ? 30 + Math.random() * 20
            : 38 + Math.random() * 26
          : isBokeh
            ? 74 + Math.random() * 46
            : isCrystal
              ? 44 + Math.random() * 28
              : 58 + Math.random() * 36;
    return {
      x: Math.random() * this.width,
      y: randomY ? Math.random() * this.height : -12 - Math.random() * 40,
      vx: (Math.random() - 0.5) * 14,
      vy,
      r,
      layer,
      isBokeh,
      crystalKind,
      goldenRank: Math.random(),
      alpha:
        layer === 0
          ? 0.28 + Math.random() * 0.22
          : layer === 1
            ? isCrystal
              ? 0.74 + Math.random() * 0.22
              : 0.62 + Math.random() * 0.24
            : isBokeh
              ? 0.34 + Math.random() * 0.28
              : isCrystal
                ? 0.84 + Math.random() * 0.16
                : 0.78 + Math.random() * 0.18,
      phase: Math.random() * Math.PI * 2,
      spin: isCrystal ? (Math.random() > 0.5 ? 1 : -1) * (0.45 + Math.random() * 0.95) : (Math.random() - 0.5) * 2.4,
      angle: Math.random() * Math.PI * 2,
    };
  }

  private resetFlakeToTop(f: Snowflake, windStrength: number): void {
    f.y = -8 - Math.random() * 24;
    const windBias = -windStrength * 1.6;
    f.x = Math.random() * (this.width + Math.abs(windBias)) + Math.min(0, windBias);
    if (f.x < -30) f.x += this.width + 60;
    if (f.x > this.width + 30) f.x -= this.width + 60;
    f.vx = (Math.random() - 0.5) * 16;
  }

  private hashString(str: string): number {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) % 10000;
  }

  public update(
    dt: number,
    timeSec: number,
    settings: WallpaperSettings,
    heightmap: SnowHeightmap,
    mouseX: number,
    mouseY: number,
    mouseVx: number,
    mouseVy: number,
    mouseActive: boolean,
    sound?: SnowPhysicsSoundLike
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.lastRenderTimeSec = timeSec;
    this.snowShatterAudioCooldown = Math.max(0, this.snowShatterAudioCooldown - safeDt);
    this.icicleBreakAudioCooldown = Math.max(0, this.icicleBreakAudioCooldown - safeDt);
    this.syncFlakeCount(settings.snowDensity, settings.snowing);

    const windVx = settings.windStrength * 1.05;
    const mouseSpeed = Math.hypot(mouseVx, mouseVy);
    const interactRadius = 148;
    const nowMs = performance.now();

    // 0. 衰减静止窗口的运动学速度/加速度与视觉迟滞弹簧回弹
    for (const cap of this.caps.values()) {
      cap.tearCooldown = Math.max(0, cap.tearCooldown - safeDt);
      cap.visualShearX *= Math.pow(0.0015, safeDt);
      cap.visualLiftY *= Math.pow(0.0012, safeDt);
      if (nowMs - cap.kinematics.updatedAt > 40) {
        const decay = Math.pow(0.002, safeDt);
        cap.kinematics.vx *= decay;
        cap.kinematics.vy *= decay;
        cap.kinematics.ax *= decay * 0.6;
        cap.kinematics.ay *= decay * 0.6;
        cap.kinematics.speed = Math.hypot(cap.kinematics.vx, cap.kinematics.vy);
        cap.kinematics.accel = Math.hypot(cap.kinematics.ax, cap.kinematics.ay);
      }

      // 0b. 窗口冰凌自然慢生长（40~60 秒完整长成）+ 严格清后冷却期（22 秒内严格为 0）+ 长冰凌周期滴水
      const isWin = isWindowObstacle(cap.rect);
      if (cap.icicleCooldown > 0) {
        cap.icicleCooldown = Math.max(0, cap.icicleCooldown - safeDt);
        cap.icicleGrowth = 0;
      } else if (isWin && settings.windowIciclesEnabled) {
        let sumSnow = 0;
        for (let s = 0; s < cap.slots.length; s++) sumSnow += cap.slots[s];
        const avgSnowDepth = cap.slots.length > 0 ? sumSnow / cap.slots.length : 0;

        if (avgSnowDepth >= this.icicleMinSnowDepth) {
          // 按雪厚微调结冰速率：约 50~68 秒从微小冰芽逐步长成 16~38px 完整冰簇（约 0.4~0.7 px/s）
          const snowFactor = Math.min(1.25, 0.85 + (avgSnowDepth - this.icicleMinSnowDepth) / 22);
          cap.icicleGrowth = Math.min(1, cap.icicleGrowth + safeDt * (1 / 58) * snowFactor);
        }

        if (cap.icicleGrowth > 0.55) {
          const clearW = this.getWindowCaptionClearWidth(cap.rect);
          const topClearStartX = clearW > 0 ? cap.rect.x + cap.rect.width - clearW - 6 : Infinity;
          const tickDrip = (list: IcicleNode[], baseY: number, maxAllowedX: number) => {
            for (let k = 0; k < list.length; k++) {
              const ic = list[k];
              if (!ic.intact) continue;
              const wx = cap.rect.x + ic.offset;
              if (wx >= maxAllowedX) continue;
              if (isPointOccludedByUpperWindow(wx, baseY, cap.rect.id, this.activeObstacles)) {
                continue;
              }
              const effLen = ic.len * cap.icicleGrowth;
              if (effLen < 21) continue;
              ic.dripCooldown -= safeDt;
              if (ic.dripCooldown <= 0) {
                ic.dripCooldown = 2.6 + Math.random() * 4.4;
                if (this.icicleDrops.length < 48) {
                  this.icicleDrops.push({
                    x: wx,
                    y: baseY + effLen + 1.5,
                    vx: cap.kinematics.vx * 0.12 + windVx * 0.1,
                    vy: 18,
                    r: 1.65 + Math.random() * 0.55,
                    life: 0,
                    maxLife: 2.2,
                    sourceWindowId: cap.rect.id,
                    sourceZ: cap.effectiveZ,
                  });
                }
              }
            }
          };
          const isTop = this.isMaximizedOrTopDockedWindow(cap.rect);
          const topBaseY = isTop ? Math.max(0, cap.rect.y) + 6 : cap.rect.y + 3;
          tickDrip(cap.topIcicles, topBaseY, topClearStartX);
          // 窗口底边紧贴屏幕底部/任务栏时跳过底边不可见冰凌滴水
          if (cap.rect.y + cap.rect.height < this.height - 16) {
            tickDrip(cap.bottomIcicles, cap.rect.y + cap.rect.height - 1, Infinity);
          }
        }
      }
    }

    // 1. 鼠标快速划过扫落桌面图标/窗口积雪
    if (settings.mouseWindEnabled && mouseActive && mouseSpeed > 95) {
      this.brushObstacles(mouseX, mouseY, mouseVx, mouseVy);
    }

    // 1b. 每个打开软件窗口顶雪的双向休止角滑坡松弛 + 边角雪檐过载小雪崩 + 侧边霜晶微升华
    this.relaxObstacleCaps(safeDt, settings.windStrength);

    // 1c. 更新窗口雪坡上正在弹跳翻滚的着陆雪粒（RollingGrain）
    this.updateRollingGrains(safeDt, windVx);

    // 预构建按 Z-order 从顶到底排列的软件窗口 cap 列表（顶层窗优先承接落雪与碰撞，随后再检图标）
    const topToBottomWindowCaps: ObstacleSnowCap[] = [];
    const orderedCollisionCaps: ObstacleSnowCap[] = [];
    if (this.caps.size > 0) {
      const sortedWindows = sortWindowsBackToFront(this.activeObstacles);
      const seenOrdered = new Set<string>();
      for (let wi = sortedWindows.length - 1; wi >= 0; wi--) {
        const cap = this.caps.get(sortedWindows[wi].id);
        if (cap) {
          topToBottomWindowCaps.push(cap);
          orderedCollisionCaps.push(cap);
          seenOrdered.add(cap.rect.id);
        }
      }
      for (const cap of this.caps.values()) {
        if (!seenOrdered.has(cap.rect.id)) {
          if (isWindowObstacle(cap.rect)) {
            topToBottomWindowCaps.push(cap);
          }
          orderedCollisionCaps.push(cap);
        }
      }
    }

    // 2. 更新三层雪花物理（含窗口空气动力学绕流场 + 着陆微溅射与顺坡翻滚 + 自然侧边霜晶）
    for (let i = this.flakes.length - 1; i >= 0; i--) {
      const f = this.flakes[i];
      const layerScale = settings.multiDepthSnow
        ? f.layer === 0
          ? 0.45
          : f.layer === 1
            ? 0.78
            : 1.0
        : 0.82;

      const sway = Math.sin(timeSec * 1.45 + f.phase) * 24 * layerScale;
      const targetVx = windVx * layerScale + sway;
      f.vx += (targetVx - f.vx) * Math.min(1, safeDt * 2.6);

      if (settings.mouseWindEnabled && mouseActive && f.layer >= 1) {
        const dx = f.x - mouseX;
        const dy = f.y - mouseY;
        const distSq = dx * dx + dy * dy;
        if (distSq < interactRadius * interactRadius && distSq > 4) {
          const dist = Math.sqrt(distSq);
          const falloff = 1 - dist / interactRadius;
          const nx = dx / dist;
          const ny = dy / dist;

          const push = (55 + Math.min(260, mouseSpeed * 0.42)) * falloff * layerScale;
          const swirlSign = mouseVx >= 0 ? 1 : -1;
          const swirl = Math.min(180, mouseSpeed * 0.34) * falloff * swirlSign;

          f.vx += (nx * push + mouseVx * 0.16 * falloff - ny * swirl) * safeDt * 4.5;
          f.y += (ny * push * 0.55 + mouseVy * 0.08 * falloff + nx * swirl * 0.35) * safeDt * 2.2;
        }
      }

      // 2b. 软件窗口空气动力学软绕流场（在窗口外围 16px 边界层内柔顺偏转气流，告别生硬直撞与穿模）
      if (f.layer >= 1 && topToBottomWindowCaps.length > 0) {
        for (let wi = 0; wi < topToBottomWindowCaps.length; wi++) {
          const cap = topToBottomWindowCaps[wi];
          const r = cap.rect;
          const pad = 16;
          if (
            f.x < r.x - pad ||
            f.x > r.x + r.width + pad ||
            f.y < r.y - 36 ||
            f.y > r.y + r.height + 10
          ) {
            continue;
          }
          if (isPointOccludedByUpperWindow(f.x, f.y, r.id, this.activeObstacles)) {
            continue;
          }

          // 窗口左右外侧气动绕流边界层：切向滑顺向下，靠近迎风侧时保留轻微擦碰以形成自然风霜
          if (f.y > r.y + 4 && f.y < r.y + r.height) {
            const dLeft = r.x - f.x;
            if (dLeft > 0 && dLeft < pad) {
              const s = 1 - dLeft / pad;
              // 仅轻微排斥并顺墙导流（允许大风时仍有一部分雪花擦碰边框挂霜）
              f.vx -= s * 28 * safeDt * 6;
              f.vy = Math.min(118, f.vy + s * 18 * safeDt * 5);
            } else {
              const dRight = f.x - (r.x + r.width);
              if (dRight > 0 && dRight < pad) {
                const s = 1 - dRight / pad;
                f.vx += s * 28 * safeDt * 6;
                f.vy = Math.min(118, f.vy + s * 18 * safeDt * 5);
              }
            }
          }

          // 窗口左右上角轻微气动抬升绕流（形成逼真风檐涡流）
          if (f.y > r.y - 26 && f.y < r.y + 6) {
            const nearLeftCorner = Math.abs(f.x - r.x) < 18;
            const nearRightCorner = Math.abs(f.x - (r.x + r.width)) < 18;
            if (nearLeftCorner && f.vx > 18) {
              f.vy -= 14 * safeDt * 4;
            } else if (nearRightCorner && f.vx < -18) {
              f.vy -= 14 * safeDt * 4;
            }
          }
        }
      }

      const prevX = f.x;
      const prevY = f.y;
      f.x += f.vx * safeDt;
      f.y += f.vy * safeDt;
      f.angle += f.spin * safeDt;

      if (f.x < -36) f.x = this.width + 32;
      if (f.x > this.width + 36) f.x = -32;

      // 3. 真实软件窗口 / 桌面图标四边物理交互（着陆微溅射 + 弹性滚动 + 迎风角薄霜 + 防穿模）
      if (f.layer >= 1 && orderedCollisionCaps.length > 0) {
        let hitObstacle = false;
        for (let ci = 0; ci < orderedCollisionCaps.length; ci++) {
          const cap = orderedCollisionCaps[ci];
          const r = cap.rect;
          const id = r.id;
          const isWin = isWindowObstacle(r);

          // 3A. 顶边动态雪面碰撞（同时兼容贴顶/最大化窗口，且自动避开右端 172px 控制按钮区与上层遮挡窗口）
          if (f.x >= r.x - 4 && f.x <= r.x + r.width + 4) {
            const clearW = isWin ? this.getWindowCaptionClearWidth(r) : 0;
            if (clearW > 0 && f.x >= r.x + r.width - clearW) {
              continue;
            }
            if (isWin && isPointOccludedByUpperWindow(f.x, r.y, id, this.activeObstacles)) {
              continue;
            }
            const slotIdx = Math.max(
              0,
              Math.min(cap.slots.length - 1, Math.floor((f.x - r.x) / this.slotWidth))
            );
            const isTopDocked = isWin && this.isMaximizedOrTopDockedWindow(r);
            const surfaceY = isTopDocked
              ? Math.max(0, r.y) + 4 + Math.min(8, cap.slots[slotIdx] * 0.45)
              : r.y - cap.slots[slotIdx];
            if (prevY <= surfaceY + 5 && f.y >= surfaceY - 2 && f.y <= Math.max(0, r.y) + 18) {
              const hL = cap.slots[Math.max(0, slotIdx - 1)];
              const hR = cap.slots[Math.min(cap.slots.length - 1, slotIdx + 1)];
              const slope = hL - hR; // >0 向右滑，<0 向左滑
              const relVx = f.vx - cap.kinematics.vx * 0.4;
              const depositAmount = f.layer === 2 ? 1.05 : 0.68;

              // 着陆微雪粉飞溅（让落雪触碰积雪层呈现柔和蓬松反馈！）
              if (isWin && Math.random() < (f.layer === 2 ? 0.34 : 0.16) && this.bursts.length < 520) {
                const splashCount = f.layer === 2 ? 2 : 1;
                for (let sp = 0; sp < splashCount; sp++) {
                  this.bursts.push({
                    x: f.x + (Math.random() - 0.5) * 3,
                    y: surfaceY - 1,
                    vx: relVx * 0.25 + Math.sign(slope || (Math.random() - 0.5)) * (12 + Math.random() * 22),
                    vy: -16 - Math.random() * 24,
                    r: 1.0 + Math.random() * 1.4,
                    alpha: 0.62,
                    life: 0,
                    maxLife: 0.24 + Math.random() * 0.22,
                    kind: 'powder',
                  });
                }
              }

              // 若坡度较明显或风速偏大，转化为沿雪面弹性跳动与翻滚的 RollingGrain！
              const shouldRoll =
                isWin &&
                this.rollingGrains.length < 180 &&
                (Math.abs(slope) > 0.72 || Math.abs(relVx) > 34) &&
                Math.random() < 0.56;

              if (shouldRoll) {
                const rollDir = Math.abs(slope) > 0.45 ? Math.sign(slope) : Math.sign(relVx || (Math.random() - 0.5));
                this.rollingGrains.push({
                  obstacleId: id,
                  localX: Math.max(1, Math.min(r.width - 1, f.x - r.x)),
                  offsetY: 1.6,
                  vx: relVx * 0.42 + rollDir * (20 + Math.abs(slope) * 11),
                  vy: -Math.min(34, 10 + f.vy * 0.22),
                  r: Math.max(1.2, Math.min(2.6, f.r * 0.78)),
                  amount: depositAmount,
                  life: 0,
                  maxLife: 0.28 + Math.random() * 0.36,
                  bounces: 0,
                });
                if (settings.snowing) {
                  this.resetFlakeToTop(f, settings.windStrength);
                } else {
                  this.flakes.splice(i, 1);
                }
                hitObstacle = true;
                break;
              }

              // 直接柔和沉积
              const deposited = this.depositOnCap(id, f.x, depositAmount);
              if (deposited) {
                if (settings.snowing) {
                  this.resetFlakeToTop(f, settings.windStrength);
                } else {
                  this.flakes.splice(i, 1);
                }
                hitObstacle = true;
                break;
              } else {
                // 雪堆已满：转化为滚落雪粒顺坡滑向窗口边角飘落
                const dir = slope !== 0 ? Math.sign(slope) : f.x < r.x + r.width * 0.5 ? -1 : 1;
                f.vx += dir * (44 + Math.random() * 26);
                f.y = surfaceY - 2;
              }
            }
          }

          // 3B. 左右竖直边框擦碰（迎风侧形成自然薄霜与微粒滑落，不僵硬吸附）
          if (isWin && f.y >= r.y - 1 && f.y <= r.y + r.height + 2) {
            const edgeIdx = Math.max(
              0,
              Math.min(cap.leftEdgeFrost.length - 1, Math.floor((f.y - r.y) / 8))
            );
            // 迎风上部更易凝结薄霜，下半段更薄更自然
            const heightFrac = Math.max(0, Math.min(1, (f.y - r.y) / Math.max(1, r.height)));
            const frostBias = 1.15 - heightFrac * 0.55;

            if (prevX <= r.x + 2 && f.x >= r.x - 2) {
              if (isPointOccludedByUpperWindow(r.x, f.y, id, this.activeObstacles)) {
                continue;
              }
              f.x = r.x - 2.6;
              f.vx = -Math.abs(f.vx) * 0.28 - 8;
              f.vy = Math.min(126, f.vy + 18);
              const gain = 0.36 * frostBias;
              cap.leftEdgeFrost[edgeIdx] = Math.min(4.8, cap.leftEdgeFrost[edgeIdx] + gain);
              if (edgeIdx > 0) {
                cap.leftEdgeFrost[edgeIdx - 1] = Math.min(4.8, cap.leftEdgeFrost[edgeIdx - 1] + gain * 0.45);
              }
              if (Math.random() < 0.26 && this.bursts.length < 560) {
                this.bursts.push({
                  x: r.x - 1,
                  y: f.y,
                  vx: -14 - Math.random() * 18,
                  vy: 4 + Math.random() * 24,
                  r: 1.1 + Math.random() * 1.1,
                  alpha: 0.62,
                  life: 0,
                  maxLife: 0.28 + Math.random() * 0.24,
                  kind: 'powder',
                });
              }
              continue;
            }
            if (prevX >= r.x + r.width - 2 && f.x <= r.x + r.width + 2) {
              if (isPointOccludedByUpperWindow(r.x + r.width, f.y, id, this.activeObstacles)) {
                continue;
              }
              f.x = r.x + r.width + 2.6;
              f.vx = Math.abs(f.vx) * 0.28 + 8;
              f.vy = Math.min(126, f.vy + 18);
              const gain = 0.36 * frostBias;
              cap.rightEdgeFrost[edgeIdx] = Math.min(4.8, cap.rightEdgeFrost[edgeIdx] + gain);
              if (edgeIdx > 0) {
                cap.rightEdgeFrost[edgeIdx - 1] = Math.min(4.8, cap.rightEdgeFrost[edgeIdx - 1] + gain * 0.45);
              }
              if (Math.random() < 0.26 && this.bursts.length < 560) {
                this.bursts.push({
                  x: r.x + r.width + 1,
                  y: f.y,
                  vx: 14 + Math.random() * 18,
                  vy: 4 + Math.random() * 24,
                  r: 1.1 + Math.random() * 1.1,
                  alpha: 0.62,
                  life: 0,
                  maxLife: 0.28 + Math.random() * 0.24,
                  kind: 'powder',
                });
              }
              continue;
            }
            // 3C. 窗口主体内部兜底防穿模（温和加速引导至较近外侧，避免雪花穿过窗口正文区）
            if (f.x > r.x + 2 && f.x < r.x + r.width - 2 && f.y > r.y + 4) {
              if (isPointOccludedByUpperWindow(f.x, f.y, id, this.activeObstacles)) {
                continue;
              }
              const distL = f.x - r.x;
              const distR = r.x + r.width - f.x;
              const distTop = f.y - r.y;
              if (distTop < 14) {
                f.y = r.y - 2;
              } else if (distL < distR) {
                f.x = r.x - 2.5;
                f.vx = -Math.max(20, Math.abs(f.vx) * 0.48);
              } else {
                f.x = r.x + r.width + 2.5;
                f.vx = Math.max(20, Math.abs(f.vx) * 0.48);
              }
            }
          }
        }
        if (hitObstacle) continue;
      }

      // 4. 落地堆积到底部动态积雪高度场
      const groundY = settings.bottomSnowEnabled ? heightmap.getSurfaceY(f.x) : this.height + 10;
      if (f.y >= groundY) {
        if (settings.bottomSnowEnabled && f.layer >= 1) {
          heightmap.deposit(f.x, f.layer === 2 ? 0.42 : 0.22);
        }
        if (settings.snowing) {
          this.resetFlakeToTop(f, settings.windStrength);
        } else {
          this.flakes.splice(i, 1);
        }
      }
    }

    // 5. 更新抖落/飞溅/扫飞的雪粉与微晶粒子（粉雪受更大空气阻力更轻盈）
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life += safeDt;
      const drag = b.kind === 'powder' ? 3.2 : 1.35;
      const grav = b.kind === 'powder' ? 115 : 235;
      b.vx += (windVx * 0.55 - b.vx) * Math.min(1, safeDt * drag);
      b.vy += grav * safeDt;
      b.x += b.vx * safeDt;
      b.y += b.vy * safeDt;

      const groundY = settings.bottomSnowEnabled ? heightmap.getSurfaceY(b.x) : this.height + 10;
      if (b.y >= groundY) {
        if (settings.bottomSnowEnabled) heightmap.deposit(b.x, b.kind === 'powder' ? 0.14 : 0.25);
        this.bursts.splice(i, 1);
        continue;
      }
      if (b.life >= b.maxLife) {
        this.bursts.splice(i, 1);
      }
    }

    // 6. 更新折断下坠的晶莹冰凌碎片（支持撞击下层软件窗口或地面碎裂为闪烁冰屑！）
    for (let i = this.fallingIcicles.length - 1; i >= 0; i--) {
      const ic = this.fallingIcicles[i];
      const prevIy = ic.y;
      ic.life += safeDt;
      ic.vy += 490 * safeDt;
      ic.x += ic.vx * safeDt;
      ic.y += ic.vy * safeDt;
      ic.angle += ic.spin * safeDt;

      // 6A. 检测是否撞击下方打开的软件窗口顶面（按 Z-order 从顶到底优先命中可见顶层窗口）
      let hitLowerWin = false;
      if (ic.vy > 40 && topToBottomWindowCaps.length > 0) {
        for (let wi = 0; wi < topToBottomWindowCaps.length; wi++) {
          const cap = topToBottomWindowCaps[wi];
          const r = cap.rect;
          if (ic.x >= r.x + 2 && ic.x <= r.x + r.width - 2) {
            if (isPointOccludedByUpperWindow(ic.x, r.y, r.id, this.activeObstacles)) {
              continue;
            }
            const slotIdx = Math.max(
              0,
              Math.min(cap.slots.length - 1, Math.floor((ic.x - r.x) / this.slotWidth))
            );
            const surfY = r.y - cap.slots[slotIdx];
            if (prevIy <= surfY + 6 && ic.y >= surfY - 2 && ic.y < r.y + 18) {
              this.spawnIceShards(ic.x, surfY, ic.vx, 6);
              this.spawnSnowBurst(ic.x, surfY - 2, 3, ic.vx * 0.2, -36);
              this.emitIcicleBreak(ic.x, surfY, sound);
              this.fallingIcicles.splice(i, 1);
              hitLowerWin = true;
              break;
            }
          }
        }
      }
      if (hitLowerWin) continue;

      const groundY = settings.bottomSnowEnabled ? heightmap.getSurfaceY(ic.x) : this.height + 20;
      if (ic.y >= groundY) {
        this.spawnIceShards(ic.x, groundY - 1, ic.vx, 7);
        this.spawnSnowBurst(ic.x, groundY - 2, 4, ic.vx * 0.15, -35);
        this.emitIcicleBreak(ic.x, groundY - 1, sound);
        this.fallingIcicles.splice(i, 1);
        continue;
      }
      if (ic.life >= ic.maxLife || ic.y > this.height + 30) {
        this.fallingIcicles.splice(i, 1);
      }
    }

    // 6b. 更新冰凌碎裂飞溅的晶莹冰屑粒子
    for (let i = this.iceShards.length - 1; i >= 0; i--) {
      const sh = this.iceShards[i];
      sh.life += safeDt;
      sh.vy += 420 * safeDt;
      sh.vx *= Math.pow(0.45, safeDt);
      sh.x += sh.vx * safeDt;
      sh.y += sh.vy * safeDt;
      sh.angle += sh.spin * safeDt;
      if (sh.life >= sh.maxLife || sh.y > this.height + 24) {
        this.iceShards.splice(i, 1);
      }
    }

    // 6c. 更新冰凌尖端周期滴落的晶莹小水珠
    for (let i = this.icicleDrops.length - 1; i >= 0; i--) {
      const dr = this.icicleDrops[i];
      dr.life += safeDt;
      dr.vy += 520 * safeDt;
      dr.x += dr.vx * safeDt;
      dr.y += dr.vy * safeDt;
      const groundY = settings.bottomSnowEnabled ? heightmap.getSurfaceY(dr.x) : this.height + 16;
      if (dr.y >= groundY || dr.life >= dr.maxLife || dr.y > this.height + 20) {
        if (dr.y >= groundY && this.iceShards.length < 150) {
          this.spawnIceShards(dr.x, groundY - 1, dr.vx, 2);
        }
        this.icicleDrops.splice(i, 1);
      }
    }

    // 7. 更新多尺度坠落雪块（级联延迟 + 空气曳力 + 尾迹雪雾 + 多窗口层叠砸落与二次飞溅！）
    for (let i = this.fallingChunks.length - 1; i >= 0; i--) {
      const c = this.fallingChunks[i];
      if (c.releaseDelay > 0) {
        c.releaseDelay -= safeDt;
        continue;
      }

      const prevCy = c.y;
      const sizeDrag = c.w < 12 ? 1.15 : 0.55;
      c.vx += (windVx * 0.28 - c.vx) * Math.min(1, safeDt * sizeDrag);
      c.vy += (c.w < 12 ? 460 : 560) * safeDt;
      c.x += c.vx * safeDt;
      c.y += c.vy * safeDt;
      c.angle += c.spin * safeDt;

      // 下落途中持续逸出轻柔粉雪尾迹
      if (Math.random() < 0.32 && this.bursts.length < 560) {
        this.bursts.push({
          x: c.x + (Math.random() - 0.5) * c.w * 0.55,
          y: c.y,
          vx: c.vx * 0.28 + (Math.random() - 0.5) * 28,
          vy: c.vy * 0.1 - 10,
          r: 1.4 + Math.random() * 2.0,
          alpha: 0.64,
          life: 0,
          maxLife: 0.48 + Math.random() * 0.35,
          kind: 'powder',
        });
      }

      // 7A. 检测是否砸中下方另一个打开的软件窗口顶面（按 Z-order 从顶到底优先命中可见顶层窗口，级联砸落 + 冲击飞溅！）
      let landedOnLowerWin = false;
      if (c.vy > 25 && topToBottomWindowCaps.length > 0) {
        for (let wi = 0; wi < topToBottomWindowCaps.length; wi++) {
          const cap = topToBottomWindowCaps[wi];
          const r = cap.rect;
          const id = r.id;
          if (c.x >= r.x + 2 && c.x <= r.x + r.width - 2) {
            if (isPointOccludedByUpperWindow(c.x, r.y, id, this.activeObstacles)) {
              continue;
            }
            const slotIdx = Math.max(
              0,
              Math.min(cap.slots.length - 1, Math.floor((c.x - r.x) / this.slotWidth))
            );
            const surfY = r.y - cap.slots[slotIdx];
            if (prevCy + c.h * 0.3 <= surfY + 8 && c.y + c.h * 0.38 >= surfY - 3 && c.y < r.y + 22) {
              // 砸中下层窗口：允许临时过载隆起，随后由休止角自然松弛摊平
              this.depositOnCap(id, c.x, Math.min(6.2, c.volume * 0.68), true);
              this.depositOnCap(id, c.x - 7, Math.min(3.8, c.volume * 0.38), true);
              this.depositOnCap(id, c.x + 7, Math.min(3.8, c.volume * 0.38), true);
              this.spawnSnowBurst(c.x, surfY - 2, 8, c.vx * 0.32, -68 - Math.random() * 34);
              if (c.volume >= 2.0) {
                this.emitSnowShatter(Math.min(0.95, 0.3 + c.volume * 0.08), c.x, surfY, sound);
              }

              // 大雪块砸中下层窗口时，溅出 1~2 枚更小的次级碎雪块弹跳滑落
              if (c.generation === 0 && c.volume > 4.2 && this.fallingChunks.length < 180) {
                const side = Math.random() > 0.5 ? 1 : -1;
                this.spawnSingleChunk(
                  c.x + side * 8,
                  surfY - 6,
                  c.vx * 0.35 + side * (55 + Math.random() * 45),
                  -65 - Math.random() * 40,
                  8 + Math.random() * 4,
                  5 + Math.random() * 3,
                  side * (4 + Math.random() * 4),
                  1.4,
                  0,
                  1,
                  id,
                  cap.effectiveZ
                );
              }
              this.fallingChunks.splice(i, 1);
              landedOnLowerWin = true;
              break;
            }
          }
        }
      }
      if (landedOnLowerWin) continue;

      const groundY = settings.bottomSnowEnabled ? heightmap.getSurfaceY(c.x) : this.height + 24;
      if (c.y + c.h * 0.35 >= groundY) {
        if (settings.bottomSnowEnabled) {
          heightmap.depositChunk(c.x, c.volume, c.vx);
        }
        this.spawnSnowBurst(c.x, groundY - 3, 6, c.vx * 0.25, -55 - Math.random() * 38);
        if (c.volume >= 2.0) {
          this.emitSnowShatter(Math.min(0.95, 0.28 + c.volume * 0.08), c.x, groundY - 2, sound);
        }
        this.fallingChunks.splice(i, 1);
        continue;
      }
      if (c.y > this.height + 50) {
        this.fallingChunks.splice(i, 1);
      }
    }
  }

  /** 更新在窗口顶雪斜坡上弹跳翻滚的微观雪粒 */
  private updateRollingGrains(dt: number, windVx: number): void {
    for (let i = this.rollingGrains.length - 1; i >= 0; i--) {
      const g = this.rollingGrains[i];
      const cap = this.caps.get(g.obstacleId);
      if (!cap) {
        this.rollingGrains.splice(i, 1);
        continue;
      }

      g.life += dt;
      const r = cap.rect;
      if (
        isWindowObstacle(r) &&
        isPointOccludedByUpperWindow(r.x + g.localX, r.y, g.obstacleId, this.activeObstacles)
      ) {
        this.rollingGrains.splice(i, 1);
        continue;
      }
      const slotIdx = Math.max(0, Math.min(cap.slots.length - 1, Math.floor(g.localX / this.slotWidth)));
      const hL = cap.slots[Math.max(0, slotIdx - 1)];
      const hR = cap.slots[Math.min(cap.slots.length - 1, slotIdx + 1)];
      const slope = (hL - hR) / (2 * this.slotWidth); // >0 向右下倾斜

      // 沿坡面切向重力 + 轻微风力 + 窗口反方向惯性 + 雪面滚动摩擦
      const tangAccel = slope * 210 + windVx * 0.35 - cap.kinematics.ax * 0.08;
      g.vx += tangAccel * dt;
      g.vx *= Math.pow(0.18, dt);
      g.localX += g.vx * dt;

      // 垂直微弹跳物理
      g.vy += 260 * dt;
      g.offsetY -= g.vy * dt;
      if (g.offsetY <= 0) {
        g.offsetY = 0;
        if (Math.abs(g.vy) > 18 && g.bounces < 2) {
          g.vy = -Math.abs(g.vy) * 0.36;
          g.bounces++;
        } else {
          g.vy = 0;
        }
      }

      // 滚出窗口左右雪檐边缘：脱离窗口成为空中飘散微粒！
      if (g.localX < -3 || g.localX > r.width + 3) {
        const worldX = r.x + g.localX;
        const worldY = r.y - cap.slots[slotIdx] - g.offsetY;
        if (this.bursts.length < 560) {
          this.bursts.push({
            x: worldX,
            y: worldY,
            vx: g.vx * 0.85 + (g.localX < 0 ? -14 : 14),
            vy: Math.max(-10, g.vy * 0.5),
            r: g.r,
            alpha: 0.86,
            life: 0,
            maxLife: 0.9,
            kind: 'crystal',
          });
        }
        this.rollingGrains.splice(i, 1);
        continue;
      }

      // 动能耗尽或寿命到达：在停落处自然沉积融入雪堆！
      if (g.life >= g.maxLife || (Math.abs(g.vx) < 6 && g.offsetY <= 0.1 && g.life > 0.1)) {
        this.depositOnCap(g.obstacleId, r.x + g.localX, g.amount);
        this.rollingGrains.splice(i, 1);
      }
    }
  }

  /**
   * 软件窗口顶雪的双向休止角滑坡松弛 + 边角雪檐过载小雪崩 + 侧边薄霜自然升华：
   * - 交替正反向扫描消除单向偏置，形成柔和立体的休止角自然雪丘
   * - 端角积雪过载时形成悬挑雪檐崩落
   */
  private relaxObstacleCaps(dt: number, windStrength: number): void {
    const relaxRate = Math.min(0.42, dt * 7.2);
    const maxSlope = 1.62;
    const windShift = Math.max(-0.35, Math.min(0.35, windStrength / 145)) * dt;

    for (const cap of this.caps.values()) {
      const slots = cap.slots;
      const len = slots.length;
      if (len < 4) continue;
      const isWin = isWindowObstacle(cap.rect);

      const forward = (cap.relaxParity & 1) === 0;
      cap.relaxParity = (cap.relaxParity + 1) & 1;
      const start = forward ? 1 : len - 2;
      const end = forward ? len - 1 : 0;
      const step = forward ? 1 : -1;

      for (let i = start; i !== end; i += step) {
        const diffL = slots[i] - slots[i - 1];
        if (diffL > maxSlope) {
          const move = (diffL - maxSlope) * relaxRate * 0.48;
          slots[i] -= move;
          slots[i - 1] += move;
        }
        const diffR = slots[i] - slots[i + 1];
        if (diffR > maxSlope) {
          const move = (diffR - maxSlope) * relaxRate * 0.48;
          slots[i] -= move;
          slots[i + 1] += move;
        }
        // 强风轻轻将表层新雪推向背风侧，塑造风吹雪脊
        if (Math.abs(windShift) > 0.002 && slots[i] > 2.2) {
          const targetIdx = windShift > 0 ? i + 1 : i - 1;
          const drift = Math.min(slots[i] * 0.075, Math.abs(windShift) * 2.1);
          slots[i] -= drift;
          slots[targetIdx] += drift;
        }
      }

      if (!isWin) continue;

      // 最大化/贴顶窗口右端 172px 控制按钮区严禁因风吹滑坡漂入积雪
      if (this.getWindowCaptionClearWidth(cap.rect) > 0) {
        this.applyCaptionSafeTaperToSlots(cap.rect, slots);
      }

      // 被更上层窗口覆盖的槽位与侧霜禁止因风吹或休止角滑坡渗入积雪
      this.clearOccludedCapRegions(cap, this.activeObstacles);

      // 侧边迎风薄霜极其缓慢自然升华，保持纤薄轻盈不结硬壳
      const sublimate = 0.035 * dt;
      for (let ei = 0; ei < cap.leftEdgeFrost.length; ei++) {
        if (cap.leftEdgeFrost[ei] > 0) {
          cap.leftEdgeFrost[ei] = Math.max(0, cap.leftEdgeFrost[ei] - sublimate);
        }
        if (cap.rightEdgeFrost[ei] > 0) {
          cap.rightEdgeFrost[ei] = Math.max(0, cap.rightEdgeFrost[ei] - sublimate);
        }
      }

      cap.edgeSpillCooldown = Math.max(0, cap.edgeSpillCooldown - dt);

      // 窗口左/右端角积雪过厚时，触发真实的悬挑雪檐小雪崩滑落！
      if (cap.edgeSpillCooldown <= 0 && this.fallingChunks.length < 180) {
        const leftEdgeH = (slots[0] + slots[1]) * 0.5;
        const rightEdgeH = (slots[len - 1] + slots[len - 2]) * 0.5;
        if (leftEdgeH > 12.2) {
          slots[0] *= 0.5;
          slots[1] *= 0.72;
          cap.edgeSpillCooldown = 1.3 + Math.random() * 1.1;
          this.spawnSingleChunk(
            cap.rect.x - 3,
            cap.rect.y - leftEdgeH * 0.42,
            -18 - Math.random() * 20,
            12,
            13,
            8.5,
            -2.8,
            3.3,
            0,
            0,
            cap.rect.id,
            cap.effectiveZ
          );
          this.spawnSnowBurst(cap.rect.x - 2, cap.rect.y - leftEdgeH * 0.3, 4, -22, -16);
        } else if (rightEdgeH > 12.2) {
          slots[len - 1] *= 0.5;
          slots[len - 2] *= 0.72;
          cap.edgeSpillCooldown = 1.3 + Math.random() * 1.1;
          this.spawnSingleChunk(
            cap.rect.x + cap.rect.width + 3,
            cap.rect.y - rightEdgeH * 0.42,
            18 + Math.random() * 20,
            12,
            13,
            8.5,
            2.8,
            3.3,
            0,
            0,
            cap.rect.id,
            cap.effectiveZ
          );
          this.spawnSnowBurst(cap.rect.x + cap.rect.width + 2, cap.rect.y - rightEdgeH * 0.3, 4, 22, -16);
        }
      }
    }
  }

  /** L1：绘制远景极细雪雾（视差倍率 0.42x） */
  public renderFarSnow(ctx: CanvasRenderingContext2D, sizeScale = 1, parallaxX = 0, parallaxY = 0): void {
    const ox = parallaxX * 0.42;
    const oy = parallaxY * 0.28;
    ctx.save();
    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i];
      if (f.layer !== 0) continue;
      const rad = f.r * sizeScale;
      const fx = (((f.x + ox) % (this.width + 64)) + (this.width + 64)) % (this.width + 64) - 32;
      const fy = f.y + oy;
      ctx.globalAlpha = f.alpha;
      ctx.fillStyle = '#dcebfa';
      ctx.beginPath();
      ctx.arc(fx, fy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 绘制一片旋转闪烁的经典六瓣晶莹雪花（优先使用 64×64 预绘离屏晶体精灵，非 DOM 环境下安全矢量降级） */
  private drawCrystalFlake(
    ctx: CanvasRenderingContext2D,
    fx: number,
    fy: number,
    rad: number,
    angle: number,
    alpha: number,
    kind: number,
    phase: number,
    sprites: HTMLCanvasElement[] | null
  ): void {
    const twinkle = 0.8 + 0.2 * Math.sin(this.lastRenderTimeSec * 3.1 + phase);
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(angle);
    ctx.globalAlpha = Math.min(1, alpha * twinkle);

    if (sprites && kind >= 0 && kind < sprites.length) {
      const d = rad * 3.1;
      ctx.drawImage(sprites[kind], -d * 0.5, -d * 0.5, d, d);
    } else {
      // 矢量安全回退
      ctx.strokeStyle = 'rgba(220, 244, 255, 0.92)';
      ctx.lineWidth = Math.max(0.8, rad * 0.16);
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(-Math.cos(a) * rad, -Math.sin(a) * rad);
        ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** L3：绘制中景柔焦飘雪、经典六瓣晶莹雪花与梦幻暖金星尘光点（视差倍率 0.98x） */
  public renderMidSnow(
    ctx: CanvasRenderingContext2D,
    sizeScale = 1,
    parallaxX = 0,
    parallaxY = 0,
    goldenStardust = 0
  ): void {
    const softSprite = getSoftFlakeSprite();
    const crystalSprites = getCrystalFlakeSprites();
    const lighting = getSharedSceneLighting();
    const isWarmTown = lighting.mode === 'photoreal-warm-town';
    const ox = parallaxX * 0.98;
    const oy = parallaxY * 0.52;
    const goldThreshold = goldenStardust * 0.34;
    ctx.save();
    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i];
      if (f.layer !== 1) continue;
      const rad = f.r * sizeScale;
      const fx = (((f.x + ox) % (this.width + 64)) + (this.width + 64)) % (this.width + 64) - 32;
      const fy = f.y + oy;
      // 样例一写实雪街光影联动：飘经右侧商铺暖灯区与左侧挂灯区的雪花自然承接一丝暖金灯火反光！
      const inWarmSpill =
        isWarmTown &&
        ((fx > this.width * 0.48 && fy > this.height * 0.28) ||
          (fx < this.width * 0.20 && fy > this.height * 0.42 && fy < this.height * 0.85));
      if (f.crystalKind >= 0) {
        this.drawCrystalFlake(ctx, fx, fy, rad, f.angle, f.alpha, f.crystalKind, f.phase, crystalSprites);
        if (inWarmSpill) {
          drawOpticalGlow(ctx, fx, fy, rad * 3.1, '#ffd994', f.alpha * 0.26 * lighting.warmLightIntensity, false);
        }
      } else if (goldThreshold > 0.02 && f.goldenRank < goldThreshold) {
        drawOpticalGlow(ctx, fx, fy, rad * 4.4, '#ffeaad', f.alpha * 0.72, false);
        ctx.globalAlpha = Math.min(1, f.alpha * 1.1);
        ctx.fillStyle = '#fff9e6';
        ctx.beginPath();
        ctx.arc(fx, fy, Math.max(1.0, rad * 0.65), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.globalAlpha = f.alpha;
        if (softSprite) {
          const d = rad * 2.8;
          ctx.drawImage(softSprite, fx - d * 0.5, fy - d * 0.5, d, d);
          if (inWarmSpill) {
            drawOpticalGlow(ctx, fx, fy, rad * 2.8, '#ffd48a', f.alpha * 0.24 * lighting.warmLightIntensity, false);
          }
        } else {
          ctx.fillStyle = inWarmSpill ? '#ffeed4' : '#e8f3ff';
          ctx.beginPath();
          ctx.arc(fx, fy, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  /** 兼容方法：绘制远景与中景飘雪 */
  public renderBackSnow(ctx: CanvasRenderingContext2D, sizeScale = 1, parallaxX = 0, parallaxY = 0): void {
    this.renderFarSnow(ctx, sizeScale, parallaxX, parallaxY);
    this.renderMidSnow(ctx, sizeScale, parallaxX, parallaxY);
  }

  /**
   * 绘制单根多切面透光晶莹冰凌（冰桥底座 + 冰蓝半透明内核 + 纯白镜面高光脊线 + 暖金折射边 + 凝聚水珠 + 十字星芒）
   * 兼顾暗色背景与纯透明顶层/白色软件窗口上的清晰可读性
   */
  private drawCrystalIcicle(
    ctx: CanvasRenderingContext2D,
    ix: number,
    iy: number,
    len: number,
    w: number,
    timeSec: number,
    phase: number,
    dripProgress = 0
  ): void {
    if (len < 3 || w < 0.8) return;
    ctx.save();

    // 1. 柔和顶部冰桥底座，让冰凌自然融合进窗口边缘/雪檐下缘
    const rootGrad = ctx.createRadialGradient(ix, iy, 0.2, ix, iy, w * 1.9);
    rootGrad.addColorStop(0, 'rgba(246, 252, 255, 0.88)');
    rootGrad.addColorStop(0.6, 'rgba(190, 228, 252, 0.45)');
    rootGrad.addColorStop(1, 'rgba(170, 218, 250, 0)');
    ctx.fillStyle = rootGrad;
    ctx.beginPath();
    ctx.ellipse(ix, iy + 0.5, w * 1.85, Math.min(4.2, w * 0.95), 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. 冰锥主体轮廓路径（略带自然微弧，非生硬直三角）
    const traceBody = () => {
      ctx.beginPath();
      ctx.moveTo(ix - w * 1.08, iy);
      ctx.bezierCurveTo(
        ix - w * 0.86,
        iy + len * 0.34,
        ix - w * 0.34,
        iy + len * 0.72,
        ix,
        iy + len
      );
      ctx.bezierCurveTo(
        ix + w * 0.34,
        iy + len * 0.72,
        ix + w * 0.86,
        iy + len * 0.34,
        ix + w * 1.08,
        iy
      );
      ctx.closePath();
    };

    // 2A. 冰蓝半透明内核填充
    traceBody();
    const coreGrad = ctx.createLinearGradient(ix - w, iy, ix + w, iy + len);
    coreGrad.addColorStop(0.0, 'rgba(244, 252, 255, 0.94)');
    coreGrad.addColorStop(0.28, 'rgba(196, 234, 255, 0.82)');
    coreGrad.addColorStop(0.68, 'rgba(134, 198, 242, 0.64)');
    coreGrad.addColorStop(1.0, 'rgba(196, 236, 255, 0.42)');
    ctx.fillStyle = coreGrad;
    ctx.fill();

    // 2B. 左受光亮白晶体切面
    ctx.beginPath();
    ctx.moveTo(ix - w * 1.02, iy);
    ctx.quadraticCurveTo(ix - w * 0.52, iy + len * 0.48, ix, iy + len);
    ctx.lineTo(ix - w * 0.08, iy + len * 0.42);
    ctx.lineTo(ix - w * 0.14, iy);
    ctx.closePath();
    const leftFacet = ctx.createLinearGradient(ix, iy, ix, iy + len);
    leftFacet.addColorStop(0, 'rgba(255, 255, 255, 0.86)');
    leftFacet.addColorStop(0.6, 'rgba(222, 246, 255, 0.52)');
    leftFacet.addColorStop(1, 'rgba(255, 255, 255, 0.18)');
    ctx.fillStyle = leftFacet;
    ctx.fill();

    // 2C. 右背光深冰青切面，拉出立体棱感
    ctx.beginPath();
    ctx.moveTo(ix + w * 0.04, iy);
    ctx.lineTo(ix + w * 1.02, iy);
    ctx.quadraticCurveTo(ix + w * 0.54, iy + len * 0.48, ix, iy + len);
    ctx.lineTo(ix + w * 0.02, iy + len * 0.45);
    ctx.closePath();
    const rightFacet = ctx.createLinearGradient(ix, iy, ix, iy + len);
    rightFacet.addColorStop(0, 'rgba(116, 178, 224, 0.52)');
    rightFacet.addColorStop(0.7, 'rgba(72, 138, 198, 0.36)');
    rightFacet.addColorStop(1, 'rgba(112, 176, 224, 0.12)');
    ctx.fillStyle = rightFacet;
    ctx.fill();

    // 2D. 极细暗冰青外轮廓，确保在纯透明顶层/浅色软件窗口上依然晶莹锐利
    traceBody();
    ctx.strokeStyle = 'rgba(46, 102, 152, 0.34)';
    ctx.lineWidth = 0.65;
    ctx.stroke();

    // 3. 明亮纯白镜面高光脊线 + 右缘微弱暖金环境光折射边
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.lineWidth = Math.max(0.8, w * 0.24);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ix - w * 0.34, iy + 1.5);
    ctx.quadraticCurveTo(ix - w * 0.2, iy + len * 0.46, ix - w * 0.04, iy + len * 0.86);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 232, 178, 0.44)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(ix + w * 0.68, iy + 2);
    ctx.quadraticCurveTo(ix + w * 0.36, iy + len * 0.48, ix + w * 0.08, iy + len * 0.84);
    ctx.stroke();

    // 4. 较长冰凌尖端周期凝聚的晶莹水珠
    if (dripProgress > 0.05) {
      const dropR = 1.0 + dripProgress * 1.45;
      const dy = iy + len + dropR * 0.65;
      const dg = ctx.createRadialGradient(ix - dropR * 0.3, dy - dropR * 0.3, 0.2, ix, dy, dropR);
      dg.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
      dg.addColorStop(0.55, 'rgba(196, 236, 255, 0.82)');
      dg.addColorStop(1, 'rgba(110, 182, 236, 0.45)');
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.arc(ix, dy, dropR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. 偶发晶体十字星芒微闪
    const glint = 0.5 + 0.5 * Math.sin(timeSec * 3.1 + phase);
    if (glint > 0.8) {
      const intensity = (glint - 0.8) / 0.2;
      const gx = ix - w * 0.14;
      const gy = iy + len * (0.28 + ((Math.abs(Math.floor(phase * 10)) % 5) * 0.12));
      const arm = (2.6 + w * 0.55) * intensity;
      ctx.strokeStyle = `rgba(255, 252, 240, ${intensity * 0.88})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(gx - arm, gy);
      ctx.lineTo(gx + arm, gy);
      ctx.moveTo(gx, gy - arm);
      ctx.lineTo(gx, gy + arm);
      ctx.stroke();
      ctx.fillStyle = `rgba(255, 255, 255, ${intensity})`;
      ctx.beginPath();
      ctx.arc(gx, gy, 1.15, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /**
   * 顶层全穿透透明窗口特效层专用渲染（?windowFxOverlay=1）：
   * 仅绘制所有软件窗口的立体雪檐、侧边薄霜、顶/底多切面晶莹冰凌、冰尖滴落水珠、
   * 窗顶滚动雪粒，以及窗口掉落的多尺度雪块、折断冰凌与撞击碎裂冰屑（绝不绘制背景雪花）
   */
  public renderWindowOverlayOnly(
    ctx: CanvasRenderingContext2D,
    editMode = false,
    showIcicles = true,
    timeSec?: number
  ): void {
    const t = timeSec ?? this.lastRenderTimeSec;
    ctx.save();

    // 1. 按 Z-order 画家算法从底到顶绘制所有软件窗口的雪檐、侧霜与顶/底晶莹冰凌，并用 evenodd 裁剪精确挖空更上层窗口
    const sortedWindows = sortWindowsBackToFront(this.activeObstacles);
    const renderedIds = new Set<string>();
    for (let i = 0; i < sortedWindows.length; i++) {
      const win = sortedWindows[i];
      const cap = this.caps.get(win.id);
      if (!cap || !isWindowObstacle(cap.rect)) continue;
      renderedIds.add(win.id);
      withWindowOcclusionClip(ctx, this.width, this.height, win.id, this.activeObstacles, () => {
        this.renderSingleCap(ctx, cap, editMode, showIcicles, t);
      });
    }
    for (const cap of this.caps.values()) {
      if (!isWindowObstacle(cap.rect) || renderedIds.has(cap.rect.id)) continue;
      withWindowOcclusionClip(ctx, this.width, this.height, cap.rect.id, this.activeObstacles, () => {
        this.renderSingleCap(ctx, cap, editMode, showIcicles, t);
      });
    }

    // 2. 窗口雪坡上的弹性滚动雪粒
    this.renderRollingGrains(ctx, true);

    // 3. 窗口掉落的多尺度雪块、折断冰凌、碎裂冰屑、冰尖滴落水珠与雪粉
    this.renderBurstParticles(ctx);
    this.renderWindowFallingDebris(ctx);

    ctx.restore();
  }

  /**
   * 绘制软件窗口/桌面图标顶部立体蓬松雪檐、顶/底晶莹冰凌、自然侧边薄霜与坡面滚动雪粒
   * @param skipWindowOverlays 当宿主启用置顶透明特效层（hostFxOverlayActive）时传 true，跳过窗口雪檐与冰凌避免重影
   */
  public renderObstacleCaps(
    ctx: CanvasRenderingContext2D,
    editMode: boolean,
    showIcicles = true,
    timeSec?: number,
    skipWindowOverlays = false
  ): void {
    if (this.caps.size === 0) return;
    const t = timeSec ?? this.lastRenderTimeSec;
    ctx.save();

    // 1. 先绘制桌面文件图标顶部积雪（位于桌面最底层）
    for (const cap of this.caps.values()) {
      if (isWindowObstacle(cap.rect)) continue;
      this.renderSingleCap(ctx, cap, editMode, showIcicles, t);
    }

    // 2. 再按 Z-order 画家算法从底到顶绘制软件窗口，并对每窗包裹上层软件窗口 evenodd 反向裁剪防穿模
    if (!skipWindowOverlays) {
      const sortedWindows = sortWindowsBackToFront(this.activeObstacles);
      const renderedIds = new Set<string>();
      for (let i = 0; i < sortedWindows.length; i++) {
        const win = sortedWindows[i];
        const cap = this.caps.get(win.id);
        if (!cap || !isWindowObstacle(cap.rect)) continue;
        renderedIds.add(win.id);
        withWindowOcclusionClip(ctx, this.width, this.height, win.id, this.activeObstacles, () => {
          this.renderSingleCap(ctx, cap, editMode, showIcicles, t);
        });
      }
      for (const cap of this.caps.values()) {
        if (!isWindowObstacle(cap.rect) || renderedIds.has(cap.rect.id)) continue;
        withWindowOcclusionClip(ctx, this.width, this.height, cap.rect.id, this.activeObstacles, () => {
          this.renderSingleCap(ctx, cap, editMode, showIcicles, t);
        });
      }
      this.renderRollingGrains(ctx, false);
    }

    ctx.restore();
  }

  private renderRollingGrains(ctx: CanvasRenderingContext2D, windowsOnly: boolean): void {
    if (this.rollingGrains.length === 0) return;
    ctx.save();
    for (let i = 0; i < this.rollingGrains.length; i++) {
      const g = this.rollingGrains[i];
      const cap = this.caps.get(g.obstacleId);
      if (!cap) continue;
      const isWin = isWindowObstacle(cap.rect);
      if (windowsOnly && !isWin) continue;
      const slotIdx = Math.max(
        0,
        Math.min(cap.slots.length - 1, Math.floor(g.localX / this.slotWidth))
      );
      const wx = cap.rect.x + g.localX;
      const wy = cap.rect.y - cap.slots[slotIdx] - g.offsetY - g.r * 0.5;
      if (isWin && isPointOccludedByUpperWindow(wx, wy, g.obstacleId, this.activeObstacles, g.r)) {
        continue;
      }
      ctx.globalAlpha = 0.94;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(wx, wy, g.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private renderSingleCap(
    ctx: CanvasRenderingContext2D,
    cap: ObstacleSnowCap,
    editMode: boolean,
    showIcicles: boolean,
    t: number
  ): void {
    const { rect, slots, topIcicles, bottomIcicles, icicleGrowth, icicleCooldown, seedPhase } = cap;
    const isWindow = isWindowObstacle(rect);
    const isMaximizedWin =
      isWindow &&
      (Boolean((rect as ObstacleRect & { isMaximized?: boolean }).isMaximized) ||
        (rect.y <= 16 && rect.width >= this.width * 0.75));
    const isTopDocked = isWindow && this.isMaximizedOrTopDockedWindow(rect);
    const captionClearWidth = isWindow ? this.getWindowCaptionClearWidth(rect) : 0;
    const captionClearStartX =
      captionClearWidth > 0 ? rect.x + rect.width - captionClearWidth : rect.x + rect.width;
    const isBottomDocked = isWindow && rect.y + rect.height >= this.height - 16;

    // 在装扮编辑态下，绘制真实桌面图标与真实软件窗口的半透明对齐虚线框
    if (editMode) {
      ctx.save();
      ctx.strokeStyle =
        rect.kind === 'window' ? 'rgba(130, 212, 255, 0.5)' : 'rgba(255, 224, 146, 0.52)';
      ctx.fillStyle =
        rect.kind === 'window' ? 'rgba(120, 195, 255, 0.05)' : 'rgba(255, 224, 146, 0.08)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 10);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      if (rect.label) {
        ctx.font = '11px "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = 'rgba(255, 246, 220, 0.9)';
        ctx.textAlign = 'center';
        ctx.fillText(rect.label, rect.x + rect.width * 0.5, rect.y + 18, rect.width - 14);
      }
      ctx.restore();
    }

    let maxH = 0;
    for (let i = 0; i < slots.length; i++) {
      if (slots[i] > maxH) maxH = slots[i];
    }

    // 1. 窗口底边立体多切面晶莹冰凌群（16~42px；仅在冷却结束、底边未紧贴屏幕底部/任务栏时平滑萌发拉长）
    if (
      showIcicles &&
      isWindow &&
      !isBottomDocked &&
      icicleCooldown <= 0 &&
      icicleGrowth > 0.06 &&
      bottomIcicles.length > 0
    ) {
      const scale = Math.min(1, icicleGrowth);
      for (let k = 0; k < bottomIcicles.length; k++) {
        const ic = bottomIcicles[k];
        if (!ic.intact) continue;
        const ix = rect.x + ic.offset;
        const iy = rect.y + rect.height - 1;
        if (isPointOccludedByUpperWindow(ix, iy, rect.id, this.activeObstacles)) continue;
        const len = ic.len * scale;
        const w = ic.width * (0.45 + 0.55 * scale);
        const dripProgress = len >= 21 && ic.dripCooldown < 0.75 ? 1 - ic.dripCooldown / 0.75 : 0;
        this.drawCrystalIcicle(ctx, ix, iy, len, w, t, ic.phase + seedPhase, dripProgress);
      }
    }

    // 1b. 左右竖直边框迎风绕流凝结的不规则自然薄霜（上厚下淡的羽化霜雾，绝非规则珠串）
    if (isWindow) {
      const drawNaturalEdgeFrost = (frostArr: Float32Array, edgeX: number, outwardDir: -1 | 1) => {
        let maxFrost = 0;
        for (let ei = 0; ei < frostArr.length; ei++) {
          if (frostArr[ei] > maxFrost) maxFrost = frostArr[ei];
        }
        if (maxFrost < 0.65) return;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(edgeX, Math.max(0, rect.y) + 6);
        for (let ei = 0; ei < frostArr.length; ei++) {
          const frac = ei / Math.max(1, frostArr.length - 1);
          const endTaper = Math.pow(Math.sin(frac * Math.PI), 0.75);
          const organic = 0.42 + 0.58 * Math.abs(Math.sin(ei * 2.17 + seedPhase));
          const thick = Math.min(3.6, frostArr[ei] * 0.62) * endTaper * organic;
          const fy = rect.y + ei * 8 + 4;
          ctx.lineTo(edgeX + outwardDir * thick, fy);
        }
        ctx.lineTo(edgeX, rect.y + rect.height - 6);
        ctx.closePath();

        const fg = ctx.createLinearGradient(edgeX, rect.y, edgeX + outwardDir * 4.2, rect.y);
        fg.addColorStop(0, 'rgba(255, 255, 255, 0.88)');
        fg.addColorStop(0.55, 'rgba(226, 240, 255, 0.44)');
        fg.addColorStop(1, 'rgba(207, 227, 248, 0.04)');
        ctx.fillStyle = fg;
        ctx.fill();
        ctx.restore();
      };

      if (rect.x > 4) {
        drawNaturalEdgeFrost(cap.leftEdgeFrost, rect.x, -1);
      }
      if (rect.x + rect.width < this.width - 4) {
        drawNaturalEdgeFrost(cap.rightEdgeFrost, rect.x + rect.width, 1);
      }
    }

    if (maxH < 0.65) return;

    const shearX = cap.visualShearX;
    const liftY = cap.visualLiftY;
    const topAnchorY = isTopDocked ? Math.max(0, rect.y) : rect.y;

    // 2. 窗顶雪檐下方垂挂的多切面晶莹冰凌（14~28px；最大化/贴顶窗右端 172px 按钮区彻底不画垂帘冰凌！）
    if (
      showIcicles &&
      icicleCooldown <= 0 &&
      icicleGrowth > 0.04 &&
      topIcicles.length > 0 &&
      (isWindow ? maxH > 1.8 : maxH > 4.5)
    ) {
      const scale = Math.min(1, icicleGrowth);
      // 最大化/贴顶窗口严格避开右端 172px 控制按钮区（— □ ×），过渡带内同步平滑收短
      const rightSafeLimit =
        captionClearWidth > 0 ? Math.min(this.width - 4, captionClearStartX - 6) : this.width - 4;
      const maxLenMul = isMaximizedWin ? 0.74 : 1.0;
      for (let k = 0; k < topIcicles.length; k++) {
        const ic = topIcicles[k];
        if (!ic.intact) continue;
        const ix = rect.x + ic.offset + shearX * 0.25;
        if (ix < 4 || ix > rightSafeLimit) continue;
        const taper = captionClearWidth > 0 ? this.getCaptionSafeTaperFactor(rect, ix) : 1;
        if (taper <= 0.12) continue;
        const iy = isTopDocked ? topAnchorY + 5.5 * taper : rect.y + (isWindow ? 3.0 : 1.5) + liftY * 0.25;
        if (isWindow && isPointOccludedByUpperWindow(ix, iy, rect.id, this.activeObstacles)) {
          continue;
        }
        const len = ic.len * scale * maxLenMul * taper;
        if (len < 3.5) continue;
        const w = ic.width * (0.45 + 0.55 * scale) * (0.55 + 0.45 * taper);
        const dripProgress =
          isWindow && len >= 21 && taper > 0.7 && ic.dripCooldown < 0.75 ? 1 - ic.dripCooldown / 0.75 : 0;
        this.drawCrystalIcicle(ctx, ix, iy, len, w, t, ic.phase + seedPhase, dripProgress);
      }
    }

    // 3. 贴顶/最大化窗口专属：在屏幕最上缘 y >= 0 可见区域内绘制洁白奶油蓬松雪檐，并在右端 172px 按钮区前平滑渐变收薄至 0
    if (isTopDocked) {
      const visLeft = Math.max(0, rect.x);
      const visRight = Math.min(this.width, captionClearStartX);
      if (visRight - visLeft < 24) return;
      const maxLip = isMaximizedWin ? 4.6 + Math.min(5.8, maxH * 0.34) : 5.5 + Math.min(11, maxH * 0.52);

      // 柔和淡冷蓝下方接触投影（随雪檐轮廓裁剪，绝不侵入右端 172px 控制按钮区）
      const aoRight = Math.max(visLeft, visRight - 6);
      if (aoRight > visLeft + 8) {
        const aoGrad = ctx.createLinearGradient(0, topAnchorY, 0, topAnchorY + maxLip + 8);
        aoGrad.addColorStop(0, 'rgba(18, 40, 74, 0.26)');
        aoGrad.addColorStop(0.62, 'rgba(28, 56, 98, 0.09)');
        aoGrad.addColorStop(1, 'rgba(28, 56, 98, 0)');
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(visLeft, topAnchorY);
        ctx.lineTo(aoRight, topAnchorY);
        ctx.lineTo(Math.max(visLeft, aoRight - this.maximizedCaptionTaperWidth), topAnchorY + maxLip + 8);
        ctx.lineTo(visLeft, topAnchorY + maxLip + 8);
        ctx.closePath();
        ctx.fillStyle = aoGrad;
        ctx.fill();
        ctx.restore();
      }

      const maxSlotIdx = Math.max(
        1,
        Math.min(slots.length - 1, Math.ceil((visRight - rect.x) / this.slotWidth))
      );

      const sampleTopLipY = (slotIdx: number, hx: number): number => {
        const taper = this.getCaptionSafeTaperFactor(rect, hx);
        if (taper <= 0.005) return topAnchorY;
        const wave =
          Math.sin(slotIdx * 0.34 + seedPhase) * 1.65 +
          Math.cos(slotIdx * 0.76 - seedPhase * 1.3) * 0.95;
        const rawLipH = Math.max(2.6, 4.2 + Math.min(10.5, slots[slotIdx] * 0.48) + wave);
        return topAnchorY + rawLipH * taper;
      };

      const traceTopDockedPath = () => {
        ctx.beginPath();
        ctx.moveTo(visLeft, topAnchorY);
        ctx.lineTo(visRight, topAnchorY);

        const step = Math.max(2, Math.floor(maxSlotIdx / 26));
        let prevX = visRight;
        let prevY = topAnchorY;
        for (let i = maxSlotIdx; i >= 0; i -= step) {
          const hx = Math.max(visLeft, Math.min(visRight, rect.x + i * this.slotWidth + shearX * 0.25));
          const hy = sampleTopLipY(i, hx);
          if (i === maxSlotIdx) {
            ctx.quadraticCurveTo((prevX + hx) * 0.5, (prevY + hy) * 0.5, hx, hy);
          } else {
            ctx.quadraticCurveTo((prevX + hx) * 0.5, (prevY + hy) * 0.5 + 0.55, hx, hy);
          }
          prevX = hx;
          prevY = hy;
        }
        ctx.lineTo(visLeft, sampleTopLipY(0, visLeft));
        ctx.closePath();
      };

      ctx.save();
      ctx.shadowColor = 'rgba(20, 46, 86, 0.24)';
      ctx.shadowBlur = 6.5;
      ctx.shadowOffsetY = 2.0;

      traceTopDockedPath();

      const lipGrad = ctx.createLinearGradient(0, topAnchorY, 0, topAnchorY + maxLip + 3);
      lipGrad.addColorStop(0.0, '#ffffff');   // 纯白高明度受光顶沿
      lipGrad.addColorStop(0.36, '#f6faff');  // 洁白蓬松奶油白雪体
      lipGrad.addColorStop(0.76, '#d6e8fa');  // 柔和淡冰蓝过渡
      lipGrad.addColorStop(1.0, '#b7d3f2');   // 清澈浅冰蓝底缘阴影
      ctx.fillStyle = lipGrad;
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.clip();

      const grain = getSnowGrainCanvas();
      if (grain && typeof ctx.createPattern === 'function') {
        const pat = ctx.createPattern(grain, 'repeat');
        if (pat) {
          ctx.globalAlpha = 0.16;
          ctx.fillStyle = pat;
          ctx.fillRect(visLeft, topAnchorY, visRight - visLeft, maxLip + 4);
        }
      }
      ctx.restore();

      // 柔和冰蓝外轮廓（保证在白色标题栏上同样清晰立体）
      ctx.save();
      traceTopDockedPath();
      ctx.strokeStyle = 'rgba(164, 200, 236, 0.36)';
      ctx.lineWidth = 0.75;
      ctx.stroke();
      ctx.restore();

      // 贴顶雪檐轻盈晶莹微闪（严禁延伸至右端 172px 控制按钮区）
      if (maxH > 3.2) {
        ctx.save();
        for (let i = 4; i < maxSlotIdx - 4; i += 9) {
          if (slots[i] < 2.6) continue;
          const shimmer = 0.5 + 0.5 * Math.sin(t * 2.9 + i * 1.91 + seedPhase);
          if (shimmer > 0.78) {
            const intensity = (shimmer - 0.78) / 0.22;
            const gx = rect.x + i * this.slotWidth;
            const taper = this.getCaptionSafeTaperFactor(rect, gx);
            if (gx < visLeft + 4 || gx > visRight - 14 || taper < 0.45) continue;
            const gy = topAnchorY + (2.4 + Math.min(5.2, slots[i] * 0.24)) * taper;
            ctx.fillStyle = `rgba(255, 255, 255, ${(0.55 + intensity * 0.45).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(gx, gy, 1.05, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
      return;
    }

    // 3. 常规浮动窗口：视频同款洁白蓬松立体奶油白雪毯 + 圆润包覆左右顶角的小垂檐
    const padLeft = isWindow ? 5.6 + Math.min(4.6, slots[0] * 0.36) : 1.8;
    const padRight = isWindow ? 5.6 + Math.min(4.6, slots[slots.length - 1] * 0.36) : 1.8;
    const baseDropY = isWindow ? 3.8 : 1.8;
    const leftCornerDropY = isWindow
      ? rect.y + baseDropY + 2.4 + Math.min(4.4, slots[0] * 0.28) + liftY * 0.38
      : rect.y + baseDropY + liftY * 0.38;
    const rightCornerDropY = isWindow
      ? rect.y + baseDropY + 2.4 + Math.min(4.4, slots[slots.length - 1] * 0.28) + liftY * 0.38
      : rect.y + baseDropY + liftY * 0.38;

    // 3A. 窗口顶框柔和接触阴影（Contact AO），让洁白雪毯在深色/浅色窗口标题栏上均清晰浮凸
    if (isWindow) {
      const aoH = Math.min(9.5, 4.0 + maxH * 0.24);
      const aoGrad = ctx.createLinearGradient(0, rect.y + 1, 0, rect.y + 1 + aoH);
      aoGrad.addColorStop(0.0, 'rgba(16, 36, 68, 0.28)');
      aoGrad.addColorStop(0.58, 'rgba(26, 52, 92, 0.10)');
      aoGrad.addColorStop(1.0, 'rgba(26, 52, 92, 0)');
      ctx.fillStyle = aoGrad;
      ctx.fillRect(rect.x - 3, rect.y + 1, rect.width + 6, aoH);
    }

    // 构建视频同款洁白蓬松雪毯封闭轮廓（上沿：真实物理 slots 柔软波浪丘陵；左右端：圆润包角小垂檐；下沿：柔和贴合彩灯上方）
    const traceCornicePath = () => {
      ctx.beginPath();
      const leftEdgeX = rect.x - padLeft + shearX * 0.55;
      const rightEdgeX = rect.x + rect.width + padRight + shearX * 0.55;
      const leftWrapY = leftCornerDropY - (isWindow ? 1.8 : 0.4);
      const rightWrapY = rightCornerDropY - (isWindow ? 1.8 : 0.4);

      ctx.moveTo(leftEdgeX, leftWrapY);
      // 左顶角圆润蓬松雪肩（平滑包覆窗口左上角）
      ctx.bezierCurveTo(
        leftEdgeX - (isWindow ? 1.4 : 0.6),
        rect.y - slots[0] * 0.52 + liftY,
        rect.x - padLeft * 0.32 + shearX * 0.85,
        rect.y - slots[0] * 1.04 + liftY,
        rect.x + shearX,
        rect.y - slots[0] + liftY
      );

      for (let i = 1; i < slots.length; i++) {
        const prevX = rect.x + (i - 1) * this.slotWidth + shearX;
        const prevY = rect.y - slots[i - 1] + liftY;
        const sx = rect.x + i * this.slotWidth + shearX;
        const sy = rect.y - slots[i] + liftY;
        ctx.quadraticCurveTo(prevX, prevY, (prevX + sx) * 0.5, (prevY + sy) * 0.5);
      }

      const lastX = rect.x + (slots.length - 1) * this.slotWidth + shearX;
      const lastY = rect.y - slots[slots.length - 1] + liftY;
      ctx.lineTo(lastX, lastY);

      // 右顶角圆润蓬松雪肩（平滑包覆窗口右上角）
      ctx.bezierCurveTo(
        rect.x + rect.width + padRight * 0.32 + shearX * 0.85,
        rect.y - slots[slots.length - 1] * 1.04 + liftY,
        rightEdgeX + (isWindow ? 1.4 : 0.6),
        rect.y - slots[slots.length - 1] * 0.52 + liftY,
        rightEdgeX,
        rightWrapY
      );

      if (isWindow) {
        // 右端圆润小垂檐底弧
        ctx.quadraticCurveTo(
          rightEdgeX - 0.8,
          rightCornerDropY + 1.4,
          rect.x + rect.width - 3 + shearX * 0.35,
          rect.y + baseDropY + 1.2 + liftY * 0.35
        );

        const overhangStep = Math.max(3, Math.floor(slots.length / 12));
        for (let i = slots.length - 2; i >= 1; i -= overhangStep) {
          const hx = rect.x + i * this.slotWidth + shearX * 0.35;
          const localH = slots[i];
          const wave =
            Math.sin(i * 0.36 + seedPhase) * 1.15 +
            Math.cos(i * 0.78 - seedPhase * 1.2) * 0.65;
          const dip = baseDropY + Math.min(2.8, localH * 0.13) + wave;
          const hy = rect.y + Math.max(1.6, dip) + liftY * 0.35;
          const nextI = Math.min(slots.length - 1, i + overhangStep);
          const nx = rect.x + nextI * this.slotWidth + shearX * 0.35;
          const nLocalH = slots[nextI];
          const nWave =
            Math.sin(nextI * 0.36 + seedPhase) * 1.15 +
            Math.cos(nextI * 0.78 - seedPhase * 1.2) * 0.65;
          const ny =
            rect.y + Math.max(1.6, baseDropY + Math.min(2.8, nLocalH * 0.13) + nWave) + liftY * 0.35;
          ctx.quadraticCurveTo((nx + hx) * 0.5, (ny + hy) * 0.5 + 0.5, hx, hy);
        }

        // 左端圆润小垂檐底弧
        ctx.quadraticCurveTo(
          rect.x + 3 + shearX * 0.35,
          rect.y + baseDropY + 1.2 + liftY * 0.35,
          leftEdgeX + 0.8,
          leftCornerDropY + 1.2
        );
        ctx.quadraticCurveTo(leftEdgeX - 0.6, leftCornerDropY + 0.4, leftEdgeX, leftWrapY);
      } else {
        ctx.quadraticCurveTo(rect.x + rect.width * 0.5 + shearX * 0.4, leftCornerDropY + 0.8, leftEdgeX, leftWrapY);
      }
      ctx.closePath();
    };

    // 3B. 高明度纯白受光面（#ffffff → #f4f9ff）+ 柔和淡冰蓝底缘阴影（#cfe3f8 / #b7d3f2）
    ctx.save();
    ctx.shadowColor = 'rgba(20, 46, 86, 0.24)';
    ctx.shadowBlur = isWindow ? 7.5 : 3.5;
    ctx.shadowOffsetY = 2.2;
    traceCornicePath();

    const gradBottomY = Math.max(leftCornerDropY, rightCornerDropY) + 2;
    const capGrad = ctx.createLinearGradient(0, rect.y - maxH - 2, 0, Math.max(rect.y + 4, gradBottomY));
    capGrad.addColorStop(0.0, '#ffffff');     // 高明度纯白受光面
    capGrad.addColorStop(0.32, '#fbfdff');    // 洁白蓬松雪顶
    capGrad.addColorStop(0.64, '#f2f8ff');    // 奶油白立体雪体
    capGrad.addColorStop(0.86, '#d3e6fa');    // 柔和淡冰蓝次表层（#cfe3f8 过渡）
    capGrad.addColorStop(1.0, '#b7d3f2');     // 清透淡冰蓝底缘阴影
    ctx.fillStyle = capGrad;
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.clip();

    // 顶部蓬松纯白软垫受光带（让雪毯呈现饱满厚实的奶油立体圆润感）
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(rect.x + shearX, rect.y - slots[0] + 2.2 + liftY);
    for (let i = 1; i < slots.length; i++) {
      const prevX = rect.x + (i - 1) * this.slotWidth + shearX;
      const prevY = rect.y - slots[i - 1] + 2.2 + liftY;
      const sx = rect.x + i * this.slotWidth + shearX;
      const sy = rect.y - slots[i] + 2.2 + liftY;
      ctx.quadraticCurveTo(prevX, prevY, (prevX + sx) * 0.5, (prevY + sy) * 0.5);
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.lineWidth = isWindow ? 4.8 : 2.4;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    if (isWindow && slots.length >= 6) {
      // 轻柔波浪丘陵体积塑造（清透淡冰蓝背光 + 纯白受光面，彻底告别灰暗浑浊色感）
      for (let i = 2; i < slots.length - 2; i += 2) {
        const slope = (slots[i - 2] - slots[i + 2]) / (4 * this.slotWidth);
        if (Math.abs(slope) < 0.045) continue;
        const sx = rect.x + i * this.slotWidth + shearX;
        const sy = rect.y - slots[i] + liftY;
        const mag = Math.min(0.34, Math.abs(slope) * 0.54);
        const shadeH = Math.max(7, slots[i] + baseDropY + 3);
        const sg = ctx.createLinearGradient(sx, sy, sx, sy + shadeH);
        if (slope > 0) {
          sg.addColorStop(0, `rgba(170, 204, 240, ${(mag * 0.54).toFixed(3)})`);
          sg.addColorStop(1, 'rgba(170, 204, 240, 0)');
        } else {
          sg.addColorStop(0, `rgba(255, 255, 255, ${(mag * 0.78).toFixed(3)})`);
          sg.addColorStop(1, 'rgba(255, 255, 255, 0)');
        }
        ctx.fillStyle = sg;
        ctx.fillRect(sx - 5, sy - 1, 10, shadeH);
      }

      // 雪檐底缘柔和淡冰蓝圆润倒影（#cfe3f8 → #b7d3f2）
      const underGrad = ctx.createLinearGradient(0, rect.y - 0.5, 0, Math.max(rect.y + 4, gradBottomY));
      underGrad.addColorStop(0.0, 'rgba(207, 227, 248, 0)');
      underGrad.addColorStop(0.55, 'rgba(183, 211, 242, 0.24)');
      underGrad.addColorStop(1.0, 'rgba(156, 194, 236, 0.44)');
      ctx.fillStyle = underGrad;
      ctx.fillRect(
        rect.x - padLeft - 4,
        rect.y - 0.5,
        rect.width + padLeft + padRight + 8,
        Math.max(8, gradBottomY - rect.y + 4)
      );
    }

    // 极轻盈细雪粉微质感（克制低透明度，保持纯白通透同时不失真实雪粉触感）
    const grain = getSnowGrainCanvas();
    if (grain && typeof ctx.createPattern === 'function') {
      const pat = ctx.createPattern(grain, 'repeat');
      if (pat) {
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = pat;
        ctx.fillRect(
          rect.x - padLeft - 4,
          rect.y - maxH - 4,
          rect.width + padLeft + padRight + 8,
          maxH + Math.max(baseDropY + 12, gradBottomY - rect.y + 8)
        );
      }
    }
    ctx.restore();

    // 3C. 柔和冰蓝底缘收口描边 + 高亮纯白顶沿丝带与柔软雪绒边
    ctx.save();
    if (isWindow) {
      traceCornicePath();
      ctx.strokeStyle = 'rgba(162, 198, 236, 0.36)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(rect.x + shearX, rect.y - slots[0] + liftY);
    for (let i = 1; i < slots.length; i++) {
      const prevX = rect.x + (i - 1) * this.slotWidth + shearX;
      const prevY = rect.y - slots[i - 1] + liftY;
      const sx = rect.x + i * this.slotWidth + shearX;
      const sy = rect.y - slots[i] + liftY;
      ctx.quadraticCurveTo(prevX, prevY, (prevX + sx) * 0.5, (prevY + sy) * 0.5);
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.lineWidth = isWindow ? 1.8 : 1.0;
    ctx.lineCap = 'round';
    ctx.stroke();

    // 沿雪脊点缀柔软纯白蓬松绒边（自然柔和丘陵质感）
    if (isWindow && maxH > 2.2) {
      for (let i = 2; i < slots.length - 2; i += 3) {
        if (slots[i] < 1.8) continue;
        const px = rect.x + i * this.slotWidth + shearX;
        const py = rect.y - slots[i] + liftY + 0.4;
        const hHash = Math.sin(i * 12.9898 + seedPhase * 17.3) * 43758.5453;
        const frac = hHash - Math.floor(hHash);
        const puffR = 1.4 + frac * 1.6;
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.8 + frac * 0.18).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(px, py, puffR * 1.45, puffR * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3D. 窗顶雪毯轻盈晶莹微闪（纯白晶点 + 淡冰蓝星芒）
    if (isWindow && maxH > 3.2) {
      for (let i = 3; i < slots.length - 3; i += 7) {
        if (slots[i] < 2.6) continue;
        const shimmer = 0.5 + 0.5 * Math.sin(t * 2.9 + i * 1.91 + seedPhase);
        if (shimmer > 0.76) {
          const intensity = (shimmer - 0.76) / 0.24;
          const gx = rect.x + i * this.slotWidth + shearX;
          const gy = rect.y - slots[i] * (0.34 + ((i * 37) % 10) * 0.05) + liftY;
          ctx.fillStyle = `rgba(255, 255, 255, ${(0.55 + intensity * 0.45).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(gx, gy, 1.05 + intensity * 0.3, 0, Math.PI * 2);
          ctx.fill();
          if (intensity > 0.6) {
            const arm = 2.4 + intensity * 1.6;
            ctx.strokeStyle = `rgba(226, 244, 255, ${(intensity * 0.78).toFixed(3)})`;
            ctx.lineWidth = 0.7;
            ctx.beginPath();
            ctx.moveTo(gx - arm, gy);
            ctx.lineTo(gx + arm, gy);
            ctx.moveTo(gx, gy - arm);
            ctx.lineTo(gx, gy + arm);
            ctx.stroke();
          }
        }
      }
    }
    ctx.restore();
  }

  private renderBurstParticles(ctx: CanvasRenderingContext2D): void {
    const softSprite = getSoftFlakeSprite();
    for (let i = 0; i < this.bursts.length; i++) {
      const b = this.bursts[i];
      const fade = Math.max(0, 1 - b.life / b.maxLife);
      ctx.globalAlpha = b.alpha * fade;
      if (b.kind === 'powder' && softSprite) {
        const d = b.r * 3.4 * (1 + (1 - fade) * 0.45);
        ctx.drawImage(softSprite, b.x - d * 0.5, b.y - d * 0.5, d, d);
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  /** 绘制窗口掉落的多切面折断冰凌、撞击碎裂冰屑、冰尖滴落水珠与多尺度不规则雪块（自动对更上层窗口挖空防穿模） */
  private renderWindowFallingDebris(ctx: CanvasRenderingContext2D): void {
    const drawWithDebrisOcclusion = (
      x: number,
      y: number,
      rx: number,
      ry: number,
      sourceWindowId: string | undefined,
      sourceZ: number | undefined,
      drawFn: () => void
    ) => {
      const occluders = this.getDebrisOccluders(sourceWindowId, sourceZ);
      if (occluders.length > 0 && this.overlapsAnyOccluder(x, y, rx, ry, occluders)) {
        withUpperWindowsClip(ctx, this.width, this.height, occluders, drawFn);
      } else {
        drawFn();
      }
    };

    // 1. 冰尖滴落的晶莹小水珠
    for (let i = 0; i < this.icicleDrops.length; i++) {
      const dr = this.icicleDrops[i];
      drawWithDebrisOcclusion(dr.x, dr.y, dr.r * 1.5, dr.r * 1.6, dr.sourceWindowId, dr.sourceZ, () => {
        ctx.save();
        ctx.globalAlpha = 0.9;
        const g = ctx.createRadialGradient(dr.x - 0.5, dr.y - 0.5, 0.2, dr.x, dr.y, dr.r * 1.4);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.55, '#bde6ff');
        g.addColorStop(1, 'rgba(110, 182, 236, 0.2)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(dr.x, dr.y, dr.r * 0.85, dr.r * 1.35, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }

    // 2. 折断旋转下坠的多切面晶莹冰凌
    for (let i = 0; i < this.fallingIcicles.length; i++) {
      const ic = this.fallingIcicles[i];
      const fade = Math.max(0, 1 - ic.life / ic.maxLife);
      const bound = Math.max(ic.len, ic.width) + 2;
      drawWithDebrisOcclusion(ic.x, ic.y, bound, bound, ic.sourceWindowId, ic.sourceZ, () => {
        ctx.save();
        ctx.globalAlpha = fade * 0.94;
        ctx.translate(ic.x, ic.y);
        ctx.rotate(ic.angle);
        const ig = ctx.createLinearGradient(-ic.width, 0, ic.width, ic.len);
        ig.addColorStop(0, '#f8fdff');
        ig.addColorStop(0.45, '#bfe6ff');
        ig.addColorStop(1, '#78bce8');
        ctx.fillStyle = ig;
        ctx.beginPath();
        ctx.moveTo(-ic.width, 0);
        ctx.lineTo(ic.width, 0);
        ctx.lineTo(0, ic.len);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(-ic.width * 0.3, 1);
        ctx.lineTo(0, ic.len * 0.84);
        ctx.stroke();
        ctx.restore();
      });
    }

    // 3. 撞击下层窗口或地面飞溅的多面体晶莹冰屑
    for (let i = 0; i < this.iceShards.length; i++) {
      const sh = this.iceShards[i];
      const fade = Math.max(0, 1 - sh.life / sh.maxLife);
      ctx.save();
      ctx.globalAlpha = sh.alpha * fade;
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.angle);
      ctx.fillStyle = '#d8f2ff';
      ctx.beginPath();
      ctx.moveTo(0, -sh.size);
      ctx.lineTo(sh.size * 0.72, 0);
      ctx.lineTo(0, sh.size * 0.85);
      ctx.lineTo(-sh.size * 0.62, sh.size * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 0.65;
      ctx.stroke();
      ctx.restore();
    }

    // 4. 多尺度不规则蓬松雪块
    for (let i = 0; i < this.fallingChunks.length; i++) {
      const c = this.fallingChunks[i];
      if (c.releaseDelay > 0) continue;
      const bound = Math.max(c.w, c.h) * 0.75 + 4;
      drawWithDebrisOcclusion(c.x, c.y, bound, bound, c.sourceWindowId, c.sourceZ, () => {
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.angle);
        ctx.shadowColor = 'rgba(24, 54, 96, 0.22)';
        ctx.shadowBlur = 5.5;

        const g = ctx.createLinearGradient(0, -c.h * 0.6, 0, c.h * 0.6);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.58, '#f2f8ff');
        g.addColorStop(1, '#c3ddf6');
        ctx.fillStyle = g;

        const rx = c.w * 0.48;
        const ry = c.h * 0.48;
        const j1 = Math.sin(c.seed) * rx * 0.28;
        const j2 = Math.cos(c.seed * 1.7) * ry * 0.24;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.ellipse(-rx * 0.45, j2 * 0.5, rx * 0.54, ry * 0.72, -0.2, 0, Math.PI * 2);
        ctx.ellipse(rx * 0.44, -j2 * 0.45, rx * 0.52, ry * 0.68, 0.22, 0, Math.PI * 2);
        if (c.w > 14) {
          ctx.ellipse(j1 * 0.4, -ry * 0.34, rx * 0.45, ry * 0.58, 0.1, 0, Math.PI * 2);
        }
        ctx.fill();

        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.76)';
        ctx.beginPath();
        ctx.ellipse(-rx * 0.12, -ry * 0.28, rx * 0.46, ry * 0.26, -0.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }
  }

  /**
   * 绘制前景柔焦雪片、大光圈散景雪花、轻盈粉雪雾、折断冰凌、碎裂冰屑与多尺度不规则雪块
   * @param skipWindowOverlays 当宿主启用置顶透明特效层时传 true，跳过窗口掉落碎块与冰凌避免重影
   */
  public renderFrontSnow(
    ctx: CanvasRenderingContext2D,
    sizeScale = 1,
    parallaxX = 0,
    parallaxY = 0,
    goldenStardust = 0,
    skipWindowOverlays = false
  ): void {
    const bokehSprite = getBokehSnowSprite();
    const softSprite = getSoftFlakeSprite();
    const crystalSprites = getCrystalFlakeSprites();
    const wrapW = this.width + 96;
    const goldThreshold = goldenStardust * 0.28;

    ctx.save();
    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i];
      if (f.layer !== 2) continue;
      const rad = f.r * sizeScale;
      const pMul = f.isBokeh ? 1.96 : 1.28;
      const fx = (((f.x + parallaxX * pMul) % wrapW) + wrapW) % wrapW - 48;
      const fy = f.y + parallaxY * (f.isBokeh ? 0.85 : 0.45);

      if (f.crystalKind >= 0 && !f.isBokeh) {
        this.drawCrystalFlake(ctx, fx, fy, rad, f.angle, f.alpha, f.crystalKind, f.phase, crystalSprites);
        continue;
      }

      if (goldThreshold > 0.02 && f.goldenRank < goldThreshold) {
        const glowR = f.isBokeh ? rad * 2.5 : rad * 4.0;
        drawOpticalGlow(ctx, fx, fy, glowR, '#ffe599', f.alpha * (f.isBokeh ? 0.42 : 0.68), false);
        if (!f.isBokeh) {
          ctx.globalAlpha = Math.min(1, f.alpha);
          ctx.fillStyle = '#fff9e6';
          ctx.beginPath();
          ctx.arc(fx, fy, Math.max(1.2, rad * 0.55), 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }

      ctx.globalAlpha = f.alpha;
      if (f.isBokeh) {
        // 电影级柔和奶油景深散景大雪花（Creamy Bokeh：轻微冷暮蓝/暖琥珀双层镜头柔雾光斑）
        const d = rad * 2.55;
        const softHalo = ctx.createRadialGradient(fx, fy, 0.2, fx, fy, d * 0.58);
        const isWarmTinted = f.goldenRank < 0.45;
        softHalo.addColorStop(0, isWarmTinted ? 'rgba(255, 246, 228, 0.42)' : 'rgba(232, 244, 255, 0.40)');
        softHalo.addColorStop(0.55, isWarmTinted ? 'rgba(255, 224, 178, 0.20)' : 'rgba(186, 214, 248, 0.22)');
        softHalo.addColorStop(0.82, 'rgba(255, 252, 244, 0.14)');
        softHalo.addColorStop(1, 'rgba(200, 224, 252, 0)');
        ctx.fillStyle = softHalo;
        ctx.beginPath();
        ctx.arc(fx, fy, d * 0.58, 0, Math.PI * 2);
        ctx.fill();
        if (bokehSprite) {
          ctx.globalAlpha = f.alpha * 0.72;
          ctx.drawImage(bokehSprite, fx - d * 0.46, fy - d * 0.46, d * 0.92, d * 0.92);
        }
      } else if (softSprite) {
        const d = rad * 2.6;
        ctx.drawImage(softSprite, fx - d * 0.5, fy - d * 0.5, d, d);
      } else {
        const g = ctx.createRadialGradient(fx, fy, 0.2, fx, fy, rad);
        g.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
        g.addColorStop(1, 'rgba(225, 240, 255, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(fx, fy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 抖落/飞溅的粉雪烟雾与微晶粒子
    this.renderBurstParticles(ctx);

    // 窗口折断冰凌、冰屑、滴水与坠落雪块（若已由顶层透明特效窗渲染则跳过）
    if (!skipWindowOverlays) {
      this.renderWindowFallingDebris(ctx);
    }

    ctx.restore();
  }
}
