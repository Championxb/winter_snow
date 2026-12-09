import type { ObstacleRect } from '../types';
import { getBrushedBrassPattern, getKnitWoolPattern } from '../utils/MaterialTextures';
import { drawOpticalGlow, getSharedSceneLighting } from '../utils/OpticalLights';
import {
  getEffectiveWindowZ,
  isPointOccludedByUpperWindow,
  isWindowObstacle,
  sortWindowsBackToFront,
  withWindowOcclusionClip,
} from '../utils/WindowOcclusion';
import type { SnowHeightmap } from './SnowHeightmap';

/** 6 位自主 AI 圣诞伙伴类型 */
export type CompanionKind =
  | 'snowman'
  | 'penguin'
  | 'reindeer'
  | 'polar-bear'
  | 'elf'
  | 'gingerbread';

/** 6 类圣诞伙伴数量映射 */
export type CompanionCounts = Record<CompanionKind, number>;

/** 圣诞伙伴团完整配置 */
export interface CompanionConfig {
  enabled: boolean;
  counts: CompanionCounts;
}

/** 圣诞伙伴目录项元数据（供控制中心面板与展示使用） */
export interface CompanionCatalogEntry {
  kind: CompanionKind;
  name: string;
  shortName: string;
  themeColor: string;
  accentColor: string;
  order: number;
}

/** 圣诞伙伴自主 AI 状态机状态 */
export type CompanionState =
  | 'idle'
  | 'walk'
  | 'climb-ladder'
  | 'roll-snowball'
  | 'snowball-fight'
  | 'build-snowman'
  | 'celebrate'
  | 'dragged'
  | 'falling'
  | 'greet'
  | 'dance'
  | 'share-gift'
  | 'cheer'
  | 'admire-tree'
  | 'nap'
  | 'plow-jump'
  | 'plow-pushed';

/** 伙伴当前栖息表面（ground=底部雪面，window=用户拖拽放置的软件窗口顶雪，window-bottom=低窗底雪搭梯爬上的软件窗口底边，air=空中） */
export type CompanionSurface = 'ground' | 'window' | 'window-bottom' | 'air';

/** 兼容保留类型定义（第 3 轮已全面取消所有人物头顶情绪气泡渲染与生成） */
export type EmotionBubbleKind =
  | 'candy-cane'
  | 'snowball'
  | 'heart'
  | 'gift'
  | 'music'
  | 'alert'
  | 'zzz'
  | 'sweat'
  | 'dizzy'
  | 'wave';

/** 伙伴滚雪球完成时请求生成唯一统一雪人的回调载荷 */
export interface UnifiedSnowmanBuildRequest {
  x: number;
  y: number;
  surface: 'ground' | 'window';
  obstacleId?: string;
}

/** 宿主透明穿透交互热区矩形 */
export interface CompanionInteractiveZone {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 窗口积雪高度外部注入接口（可选，与 SnowPhysicsSystem 无缝衔接） */
export interface CompanionSurfaceProviders {
  getWindowSnowY?: (obstacleId: string, x: number) => number | null;
  getWindowSnowDepth?: (obstacleId: string, x?: number) => number;
}

/** 铲雪车碰撞边界结构兼容类型（与 SnowplowSystem.PlowCollisionZone 完全同构） */
export interface PlowCollisionZoneLike {
  active: boolean;
  x: number;
  y: number;
  dir: 1 | -1;
  speed: number;
  /** 本帧铲雪车实际水平位移（可选，存在时直接用于零抖动速度耦合） */
  deltaX?: number;
  bladeFrontX: number;
  bladeBackX: number;
  bodyLeftX: number;
  bodyRightX: number;
  bodyTopY: number;
  bodyWidth: number;
}

/** 跨系统伙伴/活雪人感知信息（用于 SnowmanSystem 与 ChristmasCompanionSystem 双向融合互动） */
export interface CompanionPeerInfo {
  id: string;
  x: number;
  y: number;
  surface: CompanionSurface;
  obstacleId?: string | null;
  kind: CompanionKind;
  state?: string;
}

/** 跨系统抛物雪球命中外部目标事件（用于通知对方系统播放受击动画与雪爆） */
export interface ExternalSnowballHitEvent {
  targetId: string;
  x: number;
  y: number;
  layer: 'ground' | 'window';
}

/** 帧更新可选外部环境上下文 */
export interface CompanionUpdateEnv {
  treeXs?: number[];
  peerPositions?: CompanionPeerInfo[];
  onBuildUnifiedSnowman?: (req: UnifiedSnowmanBuildRequest) => void;
}

/** 轻量音效兼容接口（兼容 SoundEngine 全版本与新版冬夜拟音通道） */
export interface CompanionSoundLike {
  playCompanionChirp?: (mood?: 'happy' | 'throw' | 'land' | 'build') => void;
  playSnowballThrow?: () => void;
  playSnowballHit?: () => void;
  playSnowShatter?: (intensity?: number) => void;
  playSnowmanPop?: () => void;
  playSnowRoll?: () => void;
  playBell?: (intensity?: number, pitchScale?: number) => void;
  playGiftChime?: () => void;
  playToggleClick?: () => void;
}

/** 雪橇礼盒砸中地面伙伴或自建迷你雪人的移除反馈 */
export interface GroundImpactRemoveResult {
  removed: boolean;
  kind?: 'built-snowman' | CompanionKind;
  label?: string;
  x?: number;
  y?: number;
}

/** 单元测试与调试快照结构 */
export interface CompanionDebugSnapshot {
  enabled: boolean;
  totalCount: number;
  countsByKind: CompanionCounts;
  states: CompanionState[];
  statesByKind: Record<CompanionKind, CompanionState[]>;
  windowCompanionCount: number;
  windowBottomCompanionCount: number;
  groundCompanionCount: number;
  airCompanionCount: number;
  activeLadderCount: number;
  rollingSnowballCount: number;
  flyingSnowballCount: number;
  builtSnowmanCount: number;
  activeBubbleCount: number;
  draggingId: string | null;
  hoveredId: string | null;
  companions: Array<{
    id: string;
    kind: CompanionKind;
    x: number;
    y: number;
    surface: CompanionSurface;
    obstacleId: string | null;
    state: CompanionState;
    facing: 1 | -1;
    bellySliding: boolean;
    ladder: {
      target: 'window-bottom' | 'ground';
      direction: 'up' | 'down';
      obstacleId: string | null;
      bottomX: number;
      bottomY: number;
      topX: number;
      topY: number;
      progress: number;
    } | null;
  }>;
}

export const MAX_COMPANIONS_PER_KIND = 5;
export const MIN_COMPANION_WINDOW_WIDTH = 140;
const MAXIMIZED_CAPTION_SAFE_W = 172;
const LOW_WINDOW_MIN_GAP = 10;
const LOW_WINDOW_MAX_GAP = 170;
const WINDOW_BOTTOM_DETACH_GAP = 200;

/** 6 位圣诞伙伴顺序（其中 snowman 已彻底交由 SnowmanSystem 统一承担，伙伴系统内部强制忽略） */
export const COMPANION_KINDS: readonly CompanionKind[] = [
  'snowman',
  'penguin',
  'reindeer',
  'polar-bear',
  'elf',
  'gingerbread',
] as const;

/** 伙伴系统内部实际管理的 5 位非雪人圣诞伙伴类型 */
export const ACTIVE_COMPANION_KINDS: readonly Exclude<CompanionKind, 'snowman'>[] = [
  'penguin',
  'reindeer',
  'polar-bear',
  'elf',
  'gingerbread',
] as const;

/**
 * 默认伙伴数量配置：
 * - `snowman` 默认为 `0`（由 SnowmanSystem 手堆活雪人直接承担自主雪人角色，彻底消除重合！）
 * - 其余 5 位伙伴（企鹅、驯鹿、北极熊、圣诞小精灵、姜饼人）各 1 只，共 5 只
 */
export const DEFAULT_COMPANION_COUNTS: CompanionCounts = {
  snowman: 0,
  penguin: 1,
  reindeer: 1,
  'polar-bear': 1,
  elf: 1,
  gingerbread: 1,
};

/** 6 位圣诞伙伴目录信息（中文名、简称、主题色、顺序） */
export const COMPANION_CATALOG: readonly CompanionCatalogEntry[] = [
  {
    kind: 'snowman',
    name: '雪人',
    shortName: '雪人',
    themeColor: '#e8f4ff',
    accentColor: '#e5484d',
    order: 0,
  },
  {
    kind: 'penguin',
    name: '企鹅',
    shortName: '企鹅',
    themeColor: '#36558f',
    accentColor: '#ef4444',
    order: 1,
  },
  {
    kind: 'reindeer',
    name: '驯鹿',
    shortName: '驯鹿',
    themeColor: '#c47b3b',
    accentColor: '#ef4444',
    order: 2,
  },
  {
    kind: 'polar-bear',
    name: '北极熊',
    shortName: '小白熊',
    themeColor: '#f5f8fc',
    accentColor: '#22c55e',
    order: 3,
  },
  {
    kind: 'elf',
    name: '圣诞小精灵',
    shortName: '小精灵',
    themeColor: '#22a06b',
    accentColor: '#ef4444',
    order: 4,
  },
  {
    kind: 'gingerbread',
    name: '姜饼人',
    shortName: '姜饼人',
    themeColor: '#c97e3d',
    accentColor: '#fef3c7',
    order: 5,
  },
] as const;

/** 规范化伙伴数量配置（每类整数限幅 0~5；旧版 AI snowman 强制归零，彻底保留全桌面唯一雪人体系） */
export function sanitizeCompanionCounts(
  raw?: Partial<Record<CompanionKind, number>> | null
): CompanionCounts {
  const result: CompanionCounts = { ...DEFAULT_COMPANION_COUNTS, snowman: 0 };
  if (!raw || typeof raw !== 'object') return result;
  for (const kind of ACTIVE_COMPANION_KINDS) {
    const val = raw[kind];
    if (typeof val === 'number' && Number.isFinite(val)) {
      result[kind] = Math.max(0, Math.min(MAX_COMPANIONS_PER_KIND, Math.round(val)));
    }
  }
  result.snowman = 0;
  return result;
}

/** 计算伙伴配置总数量（仅统计 5 位非雪人伙伴，snowman 始终计 0） */
export function getTotalCompanionCount(counts: CompanionCounts): number {
  let sum = 0;
  for (const kind of ACTIVE_COMPANION_KINDS) {
    sum += Math.max(0, Math.min(MAX_COMPANIONS_PER_KIND, Math.round(counts[kind] ?? 0)));
  }
  return sum;
}

interface LadderClimbData {
  target: 'window-bottom' | 'ground';
  direction: 'up' | 'down';
  targetObstacleId: string | null;
  bottomX: number;
  bottomY: number;
  topX: number;
  topY: number;
  targetOffsetX: number;
  leanOffsetX: number;
  progress: number;
  duration: number;
}

interface RollingSnowballData {
  radius: number;
  targetRadius: number;
  angle: number;
  dustAccum: number;
}

interface CompanionEntity {
  id: string;
  kind: Exclude<CompanionKind, 'snowman'>;
  x: number;
  y: number;
  xRatio: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  surface: CompanionSurface;
  obstacleId: string | null;
  windowOffsetX: number;
  windowStayAge: number;
  ignoredObstacleId: string | null;
  ignoreObstacleTimer: number;
  /** 仅当由用户鼠标主动拖拽松手下落时才允许落到软件窗口顶雪（严禁自主 AI 落上高处窗顶） */
  allowWindowTopLanding: boolean;
  needsGroundSnap: boolean;

  state: CompanionState;
  stateTimer: number;
  stateElapsed: number;

  walkSpeed: number;
  walkPhase: number;
  bellySliding: boolean;
  bellySlideTimer: number;
  reindeerPranceTimer: number;
  hopOffset: number;
  hopVelocity: number;
  breathPhase: number;
  blinkTimer: number;
  blinkDuration: number;
  squashX: number;
  squashY: number;
  landingSquashTimer: number;
  popScale: number;
  hoverAmount: number;
  lookX: number;
  lookY: number;
  dragTilt: number;
  spinAngle: number;
  hitReactTimer: number;
  shyBlushTimer: number;

  fightCooldown: number;
  socialCooldown: number;
  buildCooldown: number;
  climbCooldown: number;
  admireCooldown: number;
  napCooldown: number;
  plowCooldown: number;
  fightCheckAccum: number;

  // 低窗走向目标（绝不瞬移，必须真实走到低窗水平范围内再从底雪架起梯子！）
  climbApproachObstacleId: string | null;
  climbApproachX: number | null;

  // 鼠标趣味逗弄（连点/快速划过）
  clickStreak: number;
  lastClickAt: number;
  swipeCooldown: number;

  // 铲雪车分级反应（60fps 连续物理推滑 + 无缝抛物线脱身）
  plowJumpAngle: number;
  plowJumpSpin: number;
  plowPushPhase: 'riding' | 'arc';
  plowPushDir: 1 | -1;
  plowPushVelocityX: number;
  plowPushLiftY: number;
  plowPushTargetLiftY: number;
  plowPushTilt: number;
  plowPushOffset: number;
  plowPushIdealOffset: number;
  plowPushBaseGroundY: number;
  plowPushDuration: number;
  plowPushElapsed: number;
  plowPushEdgeCurve: boolean;

  // 圣诞树欣赏状态
  admireTreeX: number;
  admireOrbitPhase: number;

  // 社交互动（挥手/共舞/递礼物）
  socialPartnerId: string | null;
  socialExternalX: number | null;
  socialProp: 'gift' | 'candy-cane';
  socialExchanged: boolean;

  // 滚动雪球 & 叠堆唯一统一雪人预览
  rollingBall: RollingSnowballData | null;
  buildProgress: number;
  buildX: number;
  buildBaseRadius: number;

  // 打雪仗（支持内部伙伴与外部手堆活雪人目标！）
  fightPartnerId: string | null;
  fightExternalPeerId: string | null;
  fightThrowCooldown: number;
  fightThrowsLeft: number;
  fightWindup: number;

  ladder: LadderClimbData | null;
}

interface FlyingSnowball {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  throwerId: string;
  targetId: string;
  targetExternal: boolean;
  layer: 'ground' | 'window';
  obstacleId: string | null;
  age: number;
  maxAge: number;
  trail: Array<{ x: number; y: number }>;
}

interface CompanionParticle {
  kind: 'snow' | 'star';
  layer: 'ground' | 'window';
  obstacleId?: string | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  maxAge: number;
  color: string;
  rotation: number;
  vr: number;
}

interface DragPressState {
  id: string;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  offsetX: number;
  offsetY: number;
  dragVx: number;
  moved: boolean;
}

const MAX_PARTICLES = 210;
const GRAVITY_SNOWBALL = 460;
const GRAVITY_FALL = 520;
const GRAVITY_PLOW_JUMP = 560;
const GRAVITY_PLOW_ESCAPE = 680;
const DRAG_MOVE_THRESHOLD = 6;
const WINDOW_EDGE_MARGIN = 24;
const LADDER_BULB_COLORS = ['#ff5252', '#ffd740', '#40c4ff', '#69f0ae', '#ff80ab'];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function isJumperKind(kind: CompanionKind): boolean {
  return kind === 'reindeer' || kind === 'elf' || kind === 'gingerbread';
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * 自主 AI 圣诞伙伴团核心子系统（第 3 轮精细打磨版）
 * - 严格只管理 5 位非雪人圣诞伙伴（企鹅、驯鹿、北极熊、圣诞小精灵、姜饼人），彻底移除旧版 AI 雪人与简陋迷你雪人，
 *   伙伴滚雪球完成时通过 `onBuildUnifiedSnowman` 回调由 `SnowmanSystem` 生成全桌面唯一统一纯白 DNA 活雪人；
 * - 低窗底雪搭梯攀爬至「软件窗口底边」（`surface: 'window-bottom'`），彻底禁止自动瞬移或凭空出现在高处软件窗口顶部；
 * - 60fps 丝滑连续铲雪车推滑物理（指数阻尼速度耦合 + 柔和雪浪托举 + 后仰倾角 + 连续抛物线脱身 + 0.24s Q 弹回弹）；
 * - 全面取消所有人物头顶情绪气泡（`activeBubbleCount === 0`），以纯生动肢体动画与细腻雪花/微光粒呈现清爽高级质感。
 */
export class ChristmasCompanionSystem {
  private width: number;
  private height: number;
  private enabled = true;
  private counts: CompanionCounts = { ...DEFAULT_COMPANION_COUNTS };

  private companions: CompanionEntity[] = [];
  private flyingSnowballs: FlyingSnowball[] = [];
  private particles: CompanionParticle[] = [];

  private surfaceProviders: CompanionSurfaceProviders = {};
  private lastObstacles: ObstacleRect[] = [];
  private externalPeers: CompanionPeerInfo[] = [];
  private treeXs: number[] = [];
  private pendingExternalHits: ExternalSnowballHitEvent[] = [];
  private nextIdSeq = 1;

  /** 伙伴自主堆出雪人时的外部统一回调（交由 SceneManager 调用 SnowmanSystem.spawnLiveSnowmanAt 生成唯一雪人） */
  public onBuildUnifiedSnowman?: (req: UnifiedSnowmanBuildRequest) => void;

  private pointerX = 0;
  private pointerY = 0;
  private prevPointerX = 0;
  private prevPointerY = 0;
  private prevPointerAt = 0;
  private pointerActive = false;
  private hoveredId: string | null = null;
  private dragPress: DragPressState | null = null;

  constructor(width: number, height: number, initialConfig?: Partial<CompanionConfig>) {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
    const enabled = initialConfig?.enabled ?? true;
    const counts = sanitizeCompanionCounts(initialConfig?.counts);
    this.applyConfig({ enabled, counts });
  }

  /** 注册伙伴滚雪球完成时生成唯一统一雪人的回调 */
  public setOnBuildUnifiedSnowman(cb?: (req: UnifiedSnowmanBuildRequest) => void): void {
    this.onBuildUnifiedSnowman = cb;
  }

  /** 注入窗口顶面雪高查询函数（与 SnowPhysicsSystem 协同贴合窗口雪檐） */
  public setSurfaceProviders(providers: CompanionSurfaceProviders): void {
    this.surfaceProviders = { ...providers };
  }

  /** 注入外部活雪人/伙伴位置列表（与 SnowmanSystem 双向互动：打雪仗/打招呼/围观庆祝） */
  public setPeerPositions(peers: CompanionPeerInfo[]): void {
    this.externalPeers = peers;
  }

  /** 注入场景中圣诞树的水平 X 坐标列表（支持伙伴靠近圣诞树仰头欣赏转圈） */
  public setTreePositions(treeXs: number[]): void {
    this.treeXs = treeXs.filter((x) => Number.isFinite(x));
  }

  /** 导出当前伙伴位置供 SnowmanSystem 感知互动 */
  public getPeerPositions(): CompanionPeerInfo[] {
    if (!this.enabled) return [];
    const out: CompanionPeerInfo[] = [];
    for (const c of this.companions) {
      if (c.state === 'dragged' || c.state === 'falling' || c.state === 'plow-jump' || c.state === 'plow-pushed') {
        continue;
      }
      out.push({
        id: c.id,
        x: c.x,
        y: c.y,
        surface: c.surface,
        obstacleId: c.obstacleId,
        kind: c.kind,
        state: c.state,
      });
    }
    return out;
  }

  /** 消费抛物雪球命中外部活雪人的事件队列（由 SceneManager 转发给 SnowmanSystem.notifySnowballHit） */
  public consumeExternalHits(): ExternalSnowballHitEvent[] {
    if (this.pendingExternalHits.length === 0) return [];
    const out = this.pendingExternalHits.slice();
    this.pendingExternalHits.length = 0;
    return out;
  }

  /** 接收来自外部活雪人扔来的雪球命中反应 */
  public notifySnowballHit(
    companionId: string,
    hitX: number,
    hitY: number,
    sound?: CompanionSoundLike
  ): boolean {
    const comp = this.findCompanionById(companionId);
    if (!comp || !this.enabled) return false;
    const layer = this.isWindowLayerCompanion(comp) ? 'window' : 'ground';
    comp.hitReactTimer = 0.62;
    comp.hopVelocity = Math.max(comp.hopVelocity, 138);
    comp.squashX = 1.24;
    comp.squashY = 0.78;
    if (comp.state === 'nap') {
      comp.state = 'idle';
      comp.stateTimer = 1.2;
    }
    const winId = this.getCompanionWindowId(comp);
    this.spawnParticles('snow', layer, hitX, hitY, 12, winId);
    this.spawnParticles('star', layer, comp.x, comp.y - 26, 3, winId);
    this.playSnowballHitSound(sound);
    return true;
  }

  /** 画布尺寸变化时按比例保持伙伴水平位置 */
  public resize(width: number, height: number): void {
    const newW = Math.max(320, width);
    const newH = Math.max(240, height);
    this.width = newW;
    this.height = newH;

    for (const c of this.companions) {
      if (c.surface === 'ground') {
        c.x = clamp(c.xRatio * newW, 32, newW - 32);
        c.needsGroundSnap = true;
      } else if (c.surface === 'air') {
        c.x = clamp(c.x, 32, newW - 32);
        c.y = clamp(c.y, 24, newH - 12);
      }
    }
  }

  /** 平滑同步启用开关与 5 类非雪人伙伴数量（限幅 0~5，旧版 snowman 始终强制忽略为 0），不重置未变化伙伴的位置与状态 */
  public applyConfig(config: CompanionConfig): void {
    this.enabled = Boolean(config.enabled);
    const nextCounts = sanitizeCompanionCounts(config.counts);
    nextCounts.snowman = 0;
    this.counts = nextCounts;

    if (!this.enabled) {
      this.hoveredId = null;
      if (this.dragPress) {
        const dragged = this.findCompanionById(this.dragPress.id);
        if (dragged && dragged.state === 'dragged') {
          dragged.state = 'idle';
          dragged.surface = 'ground';
          dragged.needsGroundSnap = true;
        }
        this.dragPress = null;
      }
    }

    for (const kind of ACTIVE_COMPANION_KINDS) {
      const target = nextCounts[kind];
      const existing = this.companions.filter((c) => c.kind === kind);
      const diff = target - existing.length;

      if (diff > 0) {
        for (let i = 0; i < diff; i++) {
          const spawned = this.createCompanion(kind, existing.length + i);
          this.companions.push(spawned);
        }
      } else if (diff < 0) {
        let toRemove = -diff;
        for (let i = this.companions.length - 1; i >= 0 && toRemove > 0; i--) {
          const c = this.companions[i];
          if (c.kind !== kind) continue;
          if (this.dragPress?.id === c.id && toRemove < existing.length) continue;
          if (this.dragPress?.id === c.id) {
            this.dragPress = null;
          }
          if (this.hoveredId === c.id) {
            this.hoveredId = null;
          }
          this.releaseAllPartners(c);
          this.spawnParticles('snow', this.isWindowLayerCompanion(c) ? 'window' : 'ground', c.x, c.y - 16, 6);
          this.companions.splice(i, 1);
          toRemove--;
        }
      }
    }
  }

  /** 获取当前配置副本 */
  public getConfig(): CompanionConfig {
    return {
      enabled: this.enabled,
      counts: { ...this.counts },
    };
  }

  /** 当前伙伴总数（若关闭则返回 0） */
  public getTotalCount(): number {
    return this.enabled ? this.companions.length : 0;
  }

  /** 是否正在拖拽某位伙伴 */
  public isDragging(): boolean {
    return Boolean(this.enabled && this.dragPress && this.dragPress.moved);
  }

  /** 是否正悬停在某位伙伴上 */
  public isHovering(): boolean {
    return Boolean(this.enabled && this.hoveredId);
  }

  /** 是否正处于鼠标交互（按住或拖拽中） */
  public isInteracting(): boolean {
    return Boolean(this.enabled && this.dragPress !== null);
  }

  /** 命中测试：返回位于 (x, y) 处的伙伴 ID（优先最上层可见/最近者，跳过被上层软件窗口遮挡的下层伙伴） */
  public hitTest(x: number, y: number): string | null {
    if (!this.enabled) return null;
    let bestId: string | null = null;
    let bestZ = -Infinity;
    let bestDist = Infinity;

    const totalObs = this.lastObstacles.length;
    const winZMap = new Map<string, number>();
    for (let i = 0; i < totalObs; i++) {
      const o = this.lastObstacles[i];
      if (isWindowObstacle(o)) {
        winZMap.set(o.id, getEffectiveWindowZ(o, i, totalObs));
      }
    }

    for (let i = this.companions.length - 1; i >= 0; i--) {
      const c = this.companions[i];
      const cx = c.x;
      const cy = c.y - c.hopOffset - this.getCompanionHalfHeight(c.kind);
      const dx = x - cx;
      const dy = y - cy;
      const hitRadius = 26;
      const dist = Math.hypot(dx, dy);
      if (dist > hitRadius) continue;

      const winId = this.getCompanionWindowId(c);
      if (winId && isPointOccludedByUpperWindow(x, y, winId, this.lastObstacles)) {
        continue;
      }

      const z =
        c.state === 'dragged'
          ? Infinity
          : winId
            ? (winZMap.get(winId) ?? 0) + 1000
            : -1000;
      if (z > bestZ || (z === bestZ && dist < bestDist)) {
        bestZ = z;
        bestDist = dist;
        bestId = c.id;
      }
    }
    return bestId;
  }

  /**
   * 鼠标移动：
   * - 未拖拽时更新悬停光环与伙伴抬头望向光标；快速划过伙伴触发害羞/晕眩转圈萌态！
   * - 拖拽期间实时跟随光标并附带悬空晃脚与摆动倾角；
   * - 返回 true 表示当前正在拖拽伙伴。
   */
  public handlePointerMove(x: number, y: number, sound?: CompanionSoundLike): boolean {
    const now = performance.now();
    const dtMs = Math.max(8, now - this.prevPointerAt);
    const swipeSpeed = this.pointerActive
      ? (Math.hypot(x - this.prevPointerX, y - this.prevPointerY) / dtMs) * 1000
      : 0;
    this.prevPointerX = x;
    this.prevPointerY = y;
    this.prevPointerAt = now;

    this.pointerX = x;
    this.pointerY = y;
    this.pointerActive = true;

    if (!this.enabled) {
      this.hoveredId = null;
      return false;
    }

    if (this.dragPress) {
      const comp = this.findCompanionById(this.dragPress.id);
      if (!comp) {
        this.dragPress = null;
        return false;
      }

      const distFromStart = Math.hypot(x - this.dragPress.startX, y - this.dragPress.startY);
      if (!this.dragPress.moved && distFromStart >= DRAG_MOVE_THRESHOLD) {
        this.dragPress.moved = true;
        this.enterDraggedState(comp);
      }

      if (this.dragPress.moved) {
        const dx = x - this.dragPress.lastX;
        this.dragPress.dragVx = lerp(this.dragPress.dragVx, clamp(dx * 42, -480, 480), 0.35);
        this.dragPress.lastX = x;
        this.dragPress.lastY = y;

        comp.x = clamp(x - this.dragPress.offsetX, 20, this.width - 20);
        comp.y = clamp(y - this.dragPress.offsetY, 34, this.height - 8);
        comp.xRatio = comp.x / Math.max(1, this.width);
        comp.dragTilt = clamp(-this.dragPress.dragVx * 0.00095, -0.36, 0.36);
        if (Math.abs(dx) > 1.2) {
          comp.facing = dx > 0 ? 1 : -1;
        }
        this.hoveredId = comp.id;
        return true;
      }
    }

    const hitId = this.hitTest(x, y);
    this.hoveredId = hitId;

    // 鼠标快速划过伙伴 -> 触发可爱转圈逗弄 + 害羞微红 + 星芒！
    if (hitId && swipeSpeed > 520) {
      const comp = this.findCompanionById(hitId);
      if (
        comp &&
        comp.swipeCooldown <= 0 &&
        comp.state !== 'dragged' &&
        comp.state !== 'falling' &&
        comp.state !== 'climb-ladder' &&
        comp.state !== 'plow-jump' &&
        comp.state !== 'plow-pushed'
      ) {
        comp.swipeCooldown = 1.4;
        comp.shyBlushTimer = 1.6;
        comp.spinAngle = Math.PI * 2 * (x >= comp.x ? 1 : -1);
        comp.hopVelocity = Math.max(comp.hopVelocity, 130);
        comp.squashX = 0.88;
        comp.squashY = 1.15;
        if (comp.state === 'nap') {
          comp.state = 'idle';
          comp.stateTimer = 1.2;
        }
        const layer = this.isWindowLayerCompanion(comp) ? 'window' : 'ground';
        this.spawnParticles('star', layer, comp.x, comp.y - 26, 4);
        this.playChirpOrPop(sound, 'happy');
      }
    }

    return false;
  }

  /**
   * 鼠标按下：点选伙伴准备拖拽或点击互动。
   */
  public handlePointerDown(x: number, y: number, sound?: CompanionSoundLike): boolean {
    void sound;
    this.pointerX = x;
    this.pointerY = y;
    this.pointerActive = true;
    if (!this.enabled) return false;

    const hitId = this.hitTest(x, y);
    if (hitId) {
      const comp = this.findCompanionById(hitId);
      if (comp) {
        this.hoveredId = hitId;
        comp.squashX = 1.14;
        comp.squashY = 0.88;
        this.dragPress = {
          id: hitId,
          startX: x,
          startY: y,
          lastX: x,
          lastY: y,
          offsetX: x - comp.x,
          offsetY: clamp(y - (comp.y - comp.hopOffset), -36, -6),
          dragVx: 0,
          moved: false,
        };
        return true;
      }
    }

    return false;
  }

  /**
   * 鼠标抬起：
   * - 若未明显移动（单击），触发跳跃、挥手、星芒与轻快音效；连续点击触发害羞转圈、连跳撒星甚至俏皮朝鼠标扔小彩蛋雪球！
   * - 若为拖拽放下，下方存在软件窗口顶边（含吸附距离，且自动避让最大化窗右上角 172px 控制按钮）则稳稳落上窗顶，否则自然落回底雪。
   */
  public handlePointerUp(
    x: number,
    y: number,
    obstacles: ObstacleRect[],
    heightmap: SnowHeightmap,
    sound?: CompanionSoundLike
  ): boolean {
    if (!this.dragPress) return false;
    this.lastObstacles = obstacles;

    const press = this.dragPress;
    this.dragPress = null;
    const comp = this.findCompanionById(press.id);
    if (!comp || !this.enabled) return false;

    if (!press.moved) {
      this.triggerClickCelebration(comp, x, y, sound);
      return true;
    }

    const dropX = clamp(x - press.offsetX, 24, this.width - 24);
    const dropFootY = clamp(y - press.offsetY, 34, this.height - 8);
    comp.x = dropX;
    comp.y = dropFootY;
    comp.xRatio = comp.x / Math.max(1, this.width);
    comp.dragTilt = 0;
    comp.ignoredObstacleId = null;
    comp.ignoreObstacleTimer = 0;
    comp.climbApproachObstacleId = null;
    comp.climbApproachX = null;

    const snapWin = this.findDropTargetWindow(dropX, dropFootY, obstacles);
    if (snapWin) {
      const maxOffset = this.getWindowMaxOffsetX(snapWin);
      const offsetX = clamp(dropX - snapWin.x, WINDOW_EDGE_MARGIN, maxOffset);
      const landX = snapWin.x + offsetX;
      const landY = this.getWindowSurfaceY(snapWin, landX);

      comp.surface = 'window';
      comp.obstacleId = snapWin.id;
      comp.windowOffsetX = offsetX;
      comp.windowStayAge = 0;
      comp.allowWindowTopLanding = false;
      comp.x = landX;
      comp.y = landY;
      comp.vx = 0;
      comp.vy = 0;
      comp.hopOffset = 0;
      comp.hopVelocity = 0;
      comp.squashX = 1.2;
      comp.squashY = 0.82;
      comp.state = 'celebrate';
      comp.stateTimer = 1.0;
      comp.stateElapsed = 0;
      this.spawnParticles('snow', 'window', landX, landY - 3, 10, snapWin.id);
      this.spawnParticles('star', 'window', landX, landY - 30, 4, snapWin.id);
      this.playChirpOrPop(sound, 'land');
      return true;
    }

    const groundY = this.getGroundSurfaceY(heightmap, dropX);
    if (dropFootY >= groundY - 22) {
      comp.allowWindowTopLanding = false;
      this.landOnGround(comp, groundY, sound);
    } else {
      comp.surface = 'air';
      comp.obstacleId = null;
      comp.allowWindowTopLanding = true;
      comp.state = 'falling';
      comp.stateTimer = 4.0;
      comp.stateElapsed = 0;
      comp.vx = clamp(press.dragVx * 0.22, -135, 135);
      comp.vy = -36;
      comp.hopOffset = 0;
      comp.hopVelocity = 0;
    }

    return true;
  }

  /** 软件窗口剧烈晃动时，让站在该窗顶或窗底、以及正沿梯子攀爬该窗的伙伴安全跳落回底雪 */
  public onWindowShake(obstacleId: string, impulseX: number): number {
    let shakenCount = 0;
    const clampedImpulse = clamp(impulseX * 0.22, -170, 170);

    for (const comp of this.companions) {
      const onTargetWin =
        ((comp.surface === 'window' || comp.surface === 'window-bottom') &&
          comp.obstacleId === obstacleId) ||
        (comp.state === 'climb-ladder' && comp.ladder?.targetObstacleId === obstacleId);
      if (!onTargetWin) continue;

      this.releaseAllPartners(comp);
      comp.rollingBall = null;
      comp.ladder = null;
      comp.climbApproachObstacleId = null;
      comp.climbApproachX = null;
      comp.surface = 'air';
      comp.obstacleId = null;
      comp.allowWindowTopLanding = false;
      comp.ignoredObstacleId = obstacleId;
      comp.ignoreObstacleTimer = 1.25;
      comp.state = 'falling';
      comp.stateTimer = 4.0;
      comp.stateElapsed = 0;
      comp.vx = clampedImpulse + randRange(-42, 42);
      comp.vy = -125 - Math.random() * 55;
      comp.hopOffset = 0;
      comp.hopVelocity = 0;
      comp.squashX = 0.88;
      comp.squashY = 1.15;
      this.spawnParticles('snow', 'ground', comp.x, comp.y - 6, 9);
      shakenCount++;
    }

    return shakenCount;
  }

  /**
   * 圣诞老人雪橇礼盒砸中地面活跃伙伴时，使其在绚丽雪雾中优雅消失并同步递减数量。
   */
  public removeGroundEntityAtImpact(
    x: number,
    y: number,
    radius: number,
    sound?: CompanionSoundLike
  ): GroundImpactRemoveResult {
    if (!this.enabled) return { removed: false };
    const hitPad = Math.max(12, radius);

    // 命中地面活跃伙伴（排除空中拖拽中的伙伴）
    for (let i = this.companions.length - 1; i >= 0; i--) {
      const c = this.companions[i];
      if (c.surface !== 'ground' || c.state === 'dragged') continue;
      const cx = c.x;
      const cy = c.y - c.hopOffset - this.getCompanionHalfHeight(c.kind);
      if (Math.hypot(x - cx, y - cy) <= hitPad + 24) {
        this.releaseAllPartners(c);
        if (this.hoveredId === c.id) this.hoveredId = null;
        if (this.dragPress?.id === c.id) this.dragPress = null;
        this.companions.splice(i, 1);
        this.counts[c.kind] = Math.max(0, (this.counts[c.kind] ?? 1) - 1);
        this.spawnParticles('snow', 'ground', cx, cy, 20);
        this.spawnParticles('star', 'ground', cx, cy - 8, 7);
        this.playSnowShatterOrPop(sound);
        const cat = COMPANION_CATALOG.find((item) => item.kind === c.kind);
        return {
          removed: true,
          kind: c.kind,
          label: cat?.name ?? '圣诞伙伴',
          x: cx,
          y: cy,
        };
      }
    }

    return { removed: false };
  }

  /** 清空所有进行中的滚动雪球与抛物飞行雪球（清雪联动调用；所有成品雪人由 SnowmanSystem 统一管理） */
  public clearBuiltSnowmen(): number {
    let removed = 0;
    for (const c of this.companions) {
      if (c.rollingBall || c.state === 'roll-snowball' || c.state === 'build-snowman') {
        const layer = this.isWindowLayerCompanion(c) ? 'window' : 'ground';
        this.spawnParticles('snow', layer, c.x + c.facing * 14, c.y - 10, 8);
        c.rollingBall = null;
        if (c.state === 'roll-snowball' || c.state === 'build-snowman') {
          c.state = 'walk';
          c.stateTimer = randRange(2.4, 4.4);
          c.stateElapsed = 0;
          removed++;
        }
      }
    }

    this.flyingSnowballs.length = 0;
    return removed;
  }

  /** 返回所有未被上层软件窗口遮挡的伙伴点击交互热区数组（供宿主透明穿透层动态开窗） */
  public getInteractiveZones(): CompanionInteractiveZone[] {
    if (!this.enabled) return [];
    const zones: CompanionInteractiveZone[] = [];

    for (const c of this.companions) {
      const h = 52;
      const w = 52;
      const winId = this.getCompanionWindowId(c);
      const centerY = c.y - c.hopOffset - this.getCompanionHalfHeight(c.kind);
      if (winId && isPointOccludedByUpperWindow(c.x, centerY, winId, this.lastObstacles)) {
        continue;
      }
      zones.push({
        x: Math.round(c.x - w * 0.5),
        y: Math.round(c.y - c.hopOffset - h + 6),
        width: w,
        height: h,
      });
    }

    return zones;
  }

  /** 返回详细调试与测试快照 */
  public getDebugSnapshot(): CompanionDebugSnapshot {
    const countsByKind: CompanionCounts = {
      snowman: 0,
      penguin: 0,
      reindeer: 0,
      'polar-bear': 0,
      elf: 0,
      gingerbread: 0,
    };
    const statesByKind: Record<CompanionKind, CompanionState[]> = {
      snowman: [],
      penguin: [],
      reindeer: [],
      'polar-bear': [],
      elf: [],
      gingerbread: [],
    };

    let windowCompanionCount = 0;
    let windowBottomCompanionCount = 0;
    let groundCompanionCount = 0;
    let airCompanionCount = 0;
    let activeLadderCount = 0;
    let rollingSnowballCount = 0;

    for (const c of this.companions) {
      countsByKind[c.kind]++;
      statesByKind[c.kind].push(c.state);
      if (c.surface === 'window') windowCompanionCount++;
      else if (c.surface === 'window-bottom') windowBottomCompanionCount++;
      else if (c.surface === 'ground') groundCompanionCount++;
      else airCompanionCount++;
      if (c.state === 'climb-ladder' && c.ladder) activeLadderCount++;
      if (c.rollingBall) rollingSnowballCount++;
    }

    return {
      enabled: this.enabled,
      totalCount: this.companions.length,
      countsByKind,
      states: this.companions.map((c) => c.state),
      statesByKind,
      windowCompanionCount,
      windowBottomCompanionCount,
      groundCompanionCount,
      airCompanionCount,
      activeLadderCount,
      rollingSnowballCount,
      flyingSnowballCount: this.flyingSnowballs.length,
      builtSnowmanCount: 0,
      activeBubbleCount: 0,
      draggingId: this.isDragging() ? (this.dragPress?.id ?? null) : null,
      hoveredId: this.hoveredId,
      companions: this.companions.map((c) => ({
        id: c.id,
        kind: c.kind,
        x: c.x,
        y: c.y,
        surface: c.surface,
        obstacleId: c.obstacleId,
        state: c.state,
        facing: c.facing,
        bellySliding: c.bellySliding,
        ladder: c.ladder
          ? {
              target: c.ladder.target,
              direction: c.ladder.direction,
              obstacleId: c.ladder.targetObstacleId,
              bottomX: c.ladder.bottomX,
              bottomY: c.ladder.bottomY,
              topX: c.ladder.topX,
              topY: c.ladder.topY,
              progress: c.ladder.progress,
            }
          : null,
      })),
    };
  }

  /**
   * 主物理与自主 AI 逐帧更新：
   * - 向后兼容旧 4/5 参调用；
   * - 可选传入 `plowZone`（铲雪车实时碰撞区，驱动敏捷跃顶 vs 60fps 丝滑连续推滑脱身）与 `env`（圣诞树坐标、活雪人位置、统一建雪人回调）。
   */
  public update(
    dt: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    windStrength = 0,
    sound?: CompanionSoundLike,
    plowZone?: PlowCollisionZoneLike | null,
    env?: CompanionUpdateEnv
  ): void {
    if (env?.treeXs) {
      this.setTreePositions(env.treeXs);
    }
    if (env?.peerPositions) {
      this.setPeerPositions(env.peerPositions);
    }
    this.lastObstacles = obstacles;
    if (!this.enabled) return;

    const safeDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0.001, 0.08);
    const validWindows = this.getValidWindows(obstacles);
    const windowMap = new Map<string, ObstacleRect>();
    for (const w of validWindows) {
      windowMap.set(w.id, w);
    }
    const lowClimbWindows = this.getEligibleLowWindows(validWindows, heightmap);

    const activePlow = plowZone && plowZone.active ? plowZone : null;
    const buildCallback = env?.onBuildUnifiedSnowman ?? this.onBuildUnifiedSnowman;
    for (const comp of this.companions) {
      this.updateCompanion(
        comp,
        safeDt,
        heightmap,
        validWindows,
        lowClimbWindows,
        windowMap,
        windStrength,
        sound,
        activePlow,
        buildCallback
      );
    }

    this.updateFlyingSnowballs(safeDt, heightmap, windowMap, windStrength, sound);
    this.updateParticles(safeDt, windStrength);
  }

  /** 分层渲染：仅绘制底部雪面与空中飘落层的伙伴、滚动雪球、抛物雪球与微粒（跳过窗顶、窗底及低窗梯子防重影） */
  public renderGroundLayer(ctx: CanvasRenderingContext2D, timeSec: number): void {
    if (!this.enabled) return;
    this.renderLayer(ctx, timeSec, 'ground');
  }

  /** 分层渲染：仅绘制软件窗口顶部/底部边缘的伙伴、低窗彩灯攀爬梯子、窗顶雪球与微粒（供置顶透明伴生层使用，按窗口 Z-order 反向挖空裁剪防穿模与重影） */
  public renderWindowLayer(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    obstacles?: ObstacleRect[]
  ): void {
    if (!this.enabled) return;
    if (obstacles) {
      this.lastObstacles = obstacles;
    }
    this.renderLayer(ctx, timeSec, 'window');
  }

  /** 一次性绘制底雪层与窗顶层（供浏览器预览与单窗 overlay 模式使用） */
  public render(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    obstacles?: ObstacleRect[]
  ): void {
    if (!this.enabled) return;
    this.renderGroundLayer(ctx, timeSec);
    this.renderWindowLayer(ctx, timeSec, obstacles);
  }

  // ==================== 实体创建与配置辅助 ====================

  private createCompanion(
    kind: Exclude<CompanionKind, 'snowman'>,
    indexOfKind: number
  ): CompanionEntity {
    const id = `comp-${kind}-${this.nextIdSeq++}`;
    const orderIdx = ACTIVE_COMPANION_KINDS.indexOf(kind);
    const slotBase = 0.14 + (orderIdx / Math.max(1, ACTIVE_COMPANION_KINDS.length - 1)) * 0.72;
    const xRatio = clamp(
      slotBase + (indexOfKind > 0 ? randRange(-0.18, 0.18) : randRange(-0.025, 0.025)),
      0.08,
      0.92
    );
    const x = clamp(xRatio * this.width, 36, this.width - 36);
    const y = this.height - 20;

    const baseSpeedMap: Record<Exclude<CompanionKind, 'snowman'>, number> = {
      penguin: 27,
      reindeer: 41,
      'polar-bear': 31,
      elf: 42,
      gingerbread: 36,
    };

    const initialTimer = 0.9 + orderIdx * 0.42 + Math.random() * 0.55;
    const facing: 1 | -1 = orderIdx % 2 === 0 ? 1 : -1;

    return {
      id,
      kind,
      x,
      y,
      xRatio: x / Math.max(1, this.width),
      vx: 0,
      vy: 0,
      facing,
      surface: 'ground',
      obstacleId: null,
      windowOffsetX: 0,
      windowStayAge: 0,
      ignoredObstacleId: null,
      ignoreObstacleTimer: 0,
      allowWindowTopLanding: false,
      needsGroundSnap: true,

      state: 'walk',
      stateTimer: initialTimer,
      stateElapsed: 0,

      walkSpeed: baseSpeedMap[kind] * randRange(0.92, 1.08),
      walkPhase: Math.random() * Math.PI * 2,
      bellySliding: false,
      bellySlideTimer: 0,
      reindeerPranceTimer: 0,
      hopOffset: 0,
      hopVelocity: 0,
      breathPhase: Math.random() * Math.PI * 2,
      blinkTimer: randRange(1.4, 4.2),
      blinkDuration: 0,
      squashX: 1,
      squashY: 1,
      landingSquashTimer: 0,
      popScale: 0.25,
      hoverAmount: 0,
      lookX: 0,
      lookY: 0,
      dragTilt: 0,
      spinAngle: 0,
      hitReactTimer: 0,
      shyBlushTimer: 0,

      fightCooldown: randRange(1.4, 4.0),
      socialCooldown: randRange(2.0, 5.2),
      buildCooldown: kind === 'polar-bear' ? randRange(0.8, 2.2) : randRange(3.2, 6.2),
      climbCooldown: kind === 'elf' ? randRange(0.4, 1.2) : randRange(2.2, 5.2),
      admireCooldown: randRange(2.5, 6.0),
      napCooldown: randRange(7.0, 14.0),
      plowCooldown: 0,
      fightCheckAccum: Math.random() * 0.6,

      climbApproachObstacleId: null,
      climbApproachX: null,

      clickStreak: 0,
      lastClickAt: 0,
      swipeCooldown: 0,

      plowJumpAngle: 0,
      plowJumpSpin: 0,
      plowPushPhase: 'riding',
      plowPushDir: 1,
      plowPushVelocityX: 0,
      plowPushLiftY: 0,
      plowPushTargetLiftY: randRange(7.0, 10.5),
      plowPushTilt: 0,
      plowPushOffset: 13,
      plowPushIdealOffset: randRange(11, 16),
      plowPushBaseGroundY: y,
      plowPushDuration: randRange(0.75, 1.25),
      plowPushElapsed: 0,
      plowPushEdgeCurve: false,

      admireTreeX: x,
      admireOrbitPhase: 0,

      socialPartnerId: null,
      socialExternalX: null,
      socialProp: 'gift',
      socialExchanged: false,

      rollingBall: null,
      buildProgress: 0,
      buildX: x,
      buildBaseRadius: 11,

      fightPartnerId: null,
      fightExternalPeerId: null,
      fightThrowCooldown: 0,
      fightThrowsLeft: 0,
      fightWindup: 0,

      ladder: null,
    };
  }

  private findCompanionById(id: string | null): CompanionEntity | undefined {
    if (!id) return undefined;
    for (let i = 0; i < this.companions.length; i++) {
      if (this.companions[i].id === id) return this.companions[i];
    }
    return undefined;
  }

  private isWindowLayerCompanion(comp: CompanionEntity): boolean {
    return (
      comp.surface === 'window' ||
      comp.surface === 'window-bottom' ||
      (comp.state === 'climb-ladder' && comp.ladder?.target === 'window-bottom')
    );
  }

  /** 返回窗口层伙伴当前附着/攀爬的目标软件窗口 ID */
  private getCompanionWindowId(comp: CompanionEntity): string | null {
    if (comp.surface === 'window' || comp.surface === 'window-bottom') {
      return comp.obstacleId;
    }
    if (comp.state === 'climb-ladder' && comp.ladder?.target === 'window-bottom') {
      return comp.ladder.targetObstacleId;
    }
    return null;
  }

  private getCompanionHalfHeight(kind: CompanionKind): number {
    if (kind === 'reindeer' || kind === 'elf') return 20;
    return 18;
  }

  private isMaximizedOrTopPinned(obs: ObstacleRect): boolean {
    return Boolean(obs.isMaximized) || (obs.y <= 16 && obs.width >= this.width * 0.75);
  }

  private getWindowMaxOffsetX(obs: ObstacleRect): number {
    const rightReserve = this.isMaximizedOrTopPinned(obs) ? MAXIMIZED_CAPTION_SAFE_W + 14 : WINDOW_EDGE_MARGIN;
    return Math.max(WINDOW_EDGE_MARGIN + 8, obs.width - rightReserve);
  }

  private getWindowBottomBoundsX(obs: ObstacleRect): { minX: number; maxX: number } {
    const minX = Math.max(30, obs.x + WINDOW_EDGE_MARGIN);
    const maxX = Math.min(this.width - 30, obs.x + obs.width - WINDOW_EDGE_MARGIN);
    return { minX, maxX };
  }

  private getValidWindows(obstacles: ObstacleRect[]): ObstacleRect[] {
    const indexed: Array<{ o: ObstacleRect; z: number; idx: number }> = [];
    const total = obstacles.length;
    for (let i = 0; i < total; i++) {
      const o = obstacles[i];
      if (!isWindowObstacle(o)) continue;
      if (o.width < MIN_COMPANION_WINDOW_WIDTH) continue;
      if (o.y < 0 || o.y > this.height - 28) continue;
      if (o.x + o.width <= 32 || o.x >= this.width - 32) continue;
      indexed.push({ o, z: getEffectiveWindowZ(o, i, total), idx: i });
    }
    indexed.sort((a, b) => (a.z !== b.z ? b.z - a.z : a.idx - b.idx));
    return indexed.map((entry) => entry.o);
  }

  /**
   * 筛选满足“低窗底雪搭梯攀爬至窗口底边”条件的非最大化可见软件窗口：
   * - 宽 >= 140、非最大化/贴顶、水平与画面有足够重叠
   * - 窗口底边 windowBottomY = rect.y + rect.height 到下方底雪雪面 groundY 的距离 gap ∈ [10, 170] px
   */
  private getEligibleLowWindows(
    validWindows: ObstacleRect[],
    heightmap: SnowHeightmap
  ): ObstacleRect[] {
    const out: ObstacleRect[] = [];
    for (const obs of validWindows) {
      if (this.isMaximizedOrTopPinned(obs)) continue;
      const span = this.getWindowBottomBoundsX(obs);
      if (span.maxX - span.minX < 36) continue;
      const sampleX = (span.minX + span.maxX) * 0.5;
      const windowBottomY = obs.y + obs.height;
      const groundY = heightmap.getSurfaceY(clamp(sampleX, 0, this.width));
      const gap = groundY - windowBottomY;
      if (gap >= LOW_WINDOW_MIN_GAP && gap <= LOW_WINDOW_MAX_GAP) {
        out.push(obs);
      }
    }
    return out;
  }

  private getLowWindowGapAtX(obs: ObstacleRect, x: number, heightmap: SnowHeightmap): number {
    const windowBottomY = obs.y + obs.height;
    const groundY = heightmap.getSurfaceY(clamp(x, 0, this.width));
    return groundY - windowBottomY;
  }

  private getGroundSurfaceY(heightmap: SnowHeightmap, x: number): number {
    return heightmap.getSurfaceY(clamp(x, 0, this.width)) + 1.5;
  }

  private getWindowSurfaceY(obs: ObstacleRect, x: number): number {
    const provided = this.surfaceProviders.getWindowSnowY?.(obs.id, x);
    if (typeof provided === 'number' && Number.isFinite(provided)) {
      return provided + 1.5;
    }
    return obs.y - 3;
  }

  private findDropTargetWindow(
    dropX: number,
    dropFootY: number,
    obstacles: ObstacleRect[]
  ): ObstacleRect | null {
    const valid = this.getValidWindows(obstacles);
    let best: ObstacleRect | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < valid.length; i++) {
      const obs = valid[i];
      const maxX = obs.x + this.getWindowMaxOffsetX(obs) + 8;
      if (dropX < obs.x + 12 || dropX > maxX) continue;
      const topY = this.getWindowSurfaceY(obs, dropX);
      // 跳过已被更高层软件窗口压住的窗顶区域，杜绝落入上层窗背后
      if (isPointOccludedByUpperWindow(dropX, topY, obs.id, obstacles)) continue;
      if (isPointOccludedByUpperWindow(dropX, obs.y + 4, obs.id, obstacles)) continue;
      const dy = topY - dropFootY;
      if (dy >= -38 && dy <= 78) {
        // valid 已按顶层优先排序，垂直距离相近时优先最靠顶层的可见窗口
        const score = Math.abs(dy) + i * 2.5;
        if (score < bestScore) {
          bestScore = score;
          best = obs;
        }
      }
    }
    return best;
  }

  // ==================== 交互与状态切换辅助 ====================

  private enterDraggedState(comp: CompanionEntity): void {
    this.releaseAllPartners(comp);
    comp.rollingBall = null;
    comp.ladder = null;
    comp.climbApproachObstacleId = null;
    comp.climbApproachX = null;
    comp.bellySliding = false;
    comp.reindeerPranceTimer = 0;
    comp.surface = 'air';
    comp.obstacleId = null;
    comp.allowWindowTopLanding = false;
    comp.state = 'dragged';
    comp.stateElapsed = 0;
    comp.stateTimer = 0;
    comp.hopOffset = 0;
    comp.hopVelocity = 0;
    comp.vx = 0;
    comp.vy = 0;
    comp.squashX = 0.92;
    comp.squashY = 1.1;
  }

  private triggerClickCelebration(
    comp: CompanionEntity,
    clickX: number,
    clickY: number,
    sound?: CompanionSoundLike
  ): void {
    this.releaseAllPartners(comp);
    const now = performance.now();
    if (now - comp.lastClickAt <= 1150) {
      comp.clickStreak = Math.min(6, comp.clickStreak + 1);
    } else {
      comp.clickStreak = 1;
    }
    comp.lastClickAt = now;

    if (
      comp.state !== 'climb-ladder' &&
      comp.state !== 'falling' &&
      comp.state !== 'dragged' &&
      comp.state !== 'plow-jump' &&
      comp.state !== 'plow-pushed'
    ) {
      comp.rollingBall = null;
      comp.bellySliding = false;
      comp.climbApproachObstacleId = null;
      comp.climbApproachX = null;
      comp.state = 'celebrate';
      comp.stateTimer = 1.25;
      comp.stateElapsed = 0;
    }

    const layer = this.isWindowLayerCompanion(comp) ? 'window' : 'ground';
    const winId = this.getCompanionWindowId(comp);
    comp.hopVelocity = comp.clickStreak >= 2 ? 190 : 160;
    comp.squashX = 0.85;
    comp.squashY = 1.22;

    if (comp.clickStreak === 2) {
      // 连点 2 次：害羞转圈 + 细腻微光星芒！
      comp.shyBlushTimer = 2.0;
      comp.spinAngle = Math.PI * 2 * comp.facing;
      this.spawnParticles('star', layer, comp.x, comp.y - 26, 7, winId);
      this.spawnParticles('snow', layer, comp.x, comp.y - 18, 5, winId);
      this.playChirpOrPop(sound, 'happy');
    } else if (comp.clickStreak >= 3) {
      // 连点 3 次+：俏皮朝鼠标方向丢一颗小彩蛋雪球！
      comp.shyBlushTimer = 1.6;
      comp.facing = clickX >= comp.x ? 1 : -1;
      this.throwEasterEggSnowballAt(comp, clickX, Math.min(clickY, comp.y - 48), sound);
      this.spawnParticles('star', layer, comp.x, comp.y - 26, 5, winId);
      comp.clickStreak = 0;
    } else {
      this.spawnParticles('star', layer, comp.x, comp.y - 26, 4, winId);
      this.spawnParticles('snow', layer, comp.x, comp.y - 12, 4, winId);
      this.playChirpOrPop(sound, 'happy');
    }
  }

  private throwEasterEggSnowballAt(
    thrower: CompanionEntity,
    targetX: number,
    targetY: number,
    sound?: CompanionSoundLike
  ): void {
    const startX = thrower.x + thrower.facing * 12;
    const startY = thrower.y - 22;
    const aimX = clamp(targetX + randRange(-26, 26), 24, this.width - 24);
    const aimY = clamp(targetY - 24, 24, this.height - 24);
    const dx = aimX - startX;
    const dy = aimY - startY;
    const flightTime = clamp(Math.hypot(dx, dy) / 260, 0.34, 0.72);
    const vx = dx / flightTime;
    const vy = (dy - 0.5 * GRAVITY_SNOWBALL * flightTime * flightTime) / flightTime;

    const layer = this.isWindowLayerCompanion(thrower) ? 'window' : 'ground';
    this.flyingSnowballs.push({
      id: `sb-egg-${this.nextIdSeq++}`,
      x: startX,
      y: startY,
      vx,
      vy,
      radius: 4.5,
      throwerId: thrower.id,
      targetId: '__cursor__',
      targetExternal: false,
      layer,
      obstacleId: thrower.obstacleId,
      age: 0,
      maxAge: flightTime + 0.45,
      trail: [{ x: startX, y: startY }],
    });

    this.playSnowballThrowSound(sound);
  }

  private landOnGround(
    comp: CompanionEntity,
    groundY: number,
    sound?: CompanionSoundLike,
    afterPlowJump = false
  ): void {
    comp.surface = 'ground';
    comp.obstacleId = null;
    comp.allowWindowTopLanding = false;
    comp.y = groundY;
    comp.xRatio = comp.x / Math.max(1, this.width);
    comp.vx = 0;
    comp.vy = 0;
    comp.hopOffset = 0;
    comp.hopVelocity = 0;
    comp.dragTilt = 0;
    comp.plowJumpAngle = 0;
    comp.plowJumpSpin = 0;
    comp.plowPushLiftY = 0;
    comp.plowPushTilt = 0;
    comp.squashX = 1.22;
    comp.squashY = 0.8;
    comp.state = afterPlowJump ? 'celebrate' : 'idle';
    comp.stateTimer = afterPlowJump ? 1.0 : randRange(0.9, 1.8);
    comp.stateElapsed = 0;
    if (afterPlowJump) {
      comp.plowCooldown = 3.6;
      this.spawnParticles('star', 'ground', comp.x, groundY - 24, 4);
    }
    this.spawnParticles('snow', 'ground', comp.x, groundY - 3, 10);
    this.playChirpOrPop(sound, 'land');
  }

  private releaseAllPartners(comp: CompanionEntity): void {
    if (comp.fightPartnerId) {
      const partner = this.findCompanionById(comp.fightPartnerId);
      comp.fightPartnerId = null;
      if (partner && partner.fightPartnerId === comp.id) {
        partner.fightPartnerId = null;
        if (partner.state === 'snowball-fight') {
          partner.state = 'walk';
          partner.stateTimer = randRange(2.2, 4.0);
          partner.stateElapsed = 0;
        }
      }
    }
    comp.fightExternalPeerId = null;

    if (comp.socialPartnerId) {
      const sp = this.findCompanionById(comp.socialPartnerId);
      comp.socialPartnerId = null;
      if (sp && sp.socialPartnerId === comp.id) {
        sp.socialPartnerId = null;
        if (sp.state === 'greet' || sp.state === 'dance' || sp.state === 'share-gift') {
          sp.state = 'walk';
          sp.stateTimer = randRange(2.0, 3.8);
          sp.stateElapsed = 0;
        }
      }
    }
    comp.socialExternalX = null;
  }

  private playChirpOrPop(
    sound?: CompanionSoundLike,
    mood: 'happy' | 'throw' | 'land' | 'build' = 'happy'
  ): void {
    if (!sound) return;
    if (typeof sound.playCompanionChirp === 'function') {
      sound.playCompanionChirp(mood);
    } else if (typeof sound.playSnowmanPop === 'function') {
      sound.playSnowmanPop();
    }
  }

  private playSnowballThrowSound(sound?: CompanionSoundLike): void {
    if (!sound) return;
    if (typeof sound.playSnowballThrow === 'function') {
      sound.playSnowballThrow();
    } else if (typeof sound.playCompanionChirp === 'function') {
      sound.playCompanionChirp('throw');
    } else {
      sound.playSnowRoll?.();
    }
  }

  private playSnowballHitSound(sound?: CompanionSoundLike): void {
    if (!sound) return;
    if (typeof sound.playSnowballHit === 'function') {
      sound.playSnowballHit();
    } else if (typeof sound.playSnowmanPop === 'function') {
      sound.playSnowmanPop();
    }
  }

  private playSnowShatterOrPop(sound?: CompanionSoundLike): void {
    if (!sound) return;
    if (typeof sound.playSnowShatter === 'function') {
      sound.playSnowShatter(0.75);
    } else {
      sound.playSnowmanPop?.();
    }
  }

  // ==================== 逐帧物理与 AI 更新 ====================

  private updateCompanion(
    comp: CompanionEntity,
    dt: number,
    heightmap: SnowHeightmap,
    validWindows: ObstacleRect[],
    lowClimbWindows: ObstacleRect[],
    windowMap: Map<string, ObstacleRect>,
    windStrength: number,
    sound?: CompanionSoundLike,
    activePlow?: PlowCollisionZoneLike | null,
    onBuildUnifiedSnowman?: (req: UnifiedSnowmanBuildRequest) => void
  ): void {
    comp.stateElapsed += dt;
    comp.breathPhase += dt * 3.1;
    comp.popScale = lerp(comp.popScale, 1, Math.min(1, dt * 9));

    if (comp.landingSquashTimer > 0) {
      comp.landingSquashTimer = Math.max(0, comp.landingSquashTimer - dt);
      const t = 1 - comp.landingSquashTimer / 0.24;
      const damp = Math.exp(-4.2 * t);
      const wave = Math.cos(t * Math.PI * 2.4) * 0.22 * damp;
      comp.squashX = 1 + wave;
      comp.squashY = 1 - wave * 0.85;
      if (comp.landingSquashTimer === 0) {
        comp.squashX = 1;
        comp.squashY = 1;
      }
    } else {
      const sqAlpha = 1 - Math.exp(-11 * dt);
      comp.squashX = lerp(comp.squashX, 1, sqAlpha);
      comp.squashY = lerp(comp.squashY, 1, sqAlpha);
    }

    comp.spinAngle = lerp(comp.spinAngle, 0, Math.min(1, dt * 8.5));
    if (Math.abs(comp.spinAngle) < 0.01) comp.spinAngle = 0;

    if (comp.fightCooldown > 0) comp.fightCooldown = Math.max(0, comp.fightCooldown - dt);
    if (comp.socialCooldown > 0) comp.socialCooldown = Math.max(0, comp.socialCooldown - dt);
    if (comp.buildCooldown > 0) comp.buildCooldown = Math.max(0, comp.buildCooldown - dt);
    if (comp.climbCooldown > 0) comp.climbCooldown = Math.max(0, comp.climbCooldown - dt);
    if (comp.admireCooldown > 0) comp.admireCooldown = Math.max(0, comp.admireCooldown - dt);
    if (comp.napCooldown > 0) comp.napCooldown = Math.max(0, comp.napCooldown - dt);
    if (comp.plowCooldown > 0) comp.plowCooldown = Math.max(0, comp.plowCooldown - dt);
    if (comp.hitReactTimer > 0) comp.hitReactTimer = Math.max(0, comp.hitReactTimer - dt);
    if (comp.shyBlushTimer > 0) comp.shyBlushTimer = Math.max(0, comp.shyBlushTimer - dt);
    if (comp.swipeCooldown > 0) comp.swipeCooldown = Math.max(0, comp.swipeCooldown - dt);
    if (comp.reindeerPranceTimer > 0) comp.reindeerPranceTimer = Math.max(0, comp.reindeerPranceTimer - dt);
    if (comp.ignoreObstacleTimer > 0) {
      comp.ignoreObstacleTimer = Math.max(0, comp.ignoreObstacleTimer - dt);
      if (comp.ignoreObstacleTimer === 0) {
        comp.ignoredObstacleId = null;
      }
    }

    // 自然眨眼
    if (comp.blinkDuration > 0) {
      comp.blinkDuration = Math.max(0, comp.blinkDuration - dt);
    } else {
      comp.blinkTimer -= dt;
      if (comp.blinkTimer <= 0) {
        comp.blinkDuration = 0.13;
        comp.blinkTimer = randRange(2.6, 5.4);
      }
    }

    // 悬停柔光与望向鼠标视线（窗底发呆时左右可爱张望）
    const isHovered = this.hoveredId === comp.id || (this.dragPress?.id === comp.id && this.dragPress.moved);
    comp.hoverAmount = lerp(comp.hoverAmount, isHovered ? 1 : 0, Math.min(1, dt * 10));
    if (comp.state === 'admire-tree') {
      comp.lookX = lerp(comp.lookX, comp.facing * 0.4, Math.min(1, dt * 6));
      comp.lookY = lerp(comp.lookY, -0.92, Math.min(1, dt * 6));
    } else if (
      this.pointerActive &&
      (isHovered || Math.hypot(this.pointerX - comp.x, this.pointerY - (comp.y - 20)) < 160)
    ) {
      const dx = this.pointerX - comp.x;
      const dy = this.pointerY - (comp.y - 24);
      const len = Math.max(1, Math.hypot(dx, dy));
      comp.lookX = lerp(comp.lookX, clamp(dx / len, -1, 1), Math.min(1, dt * 8));
      comp.lookY = lerp(comp.lookY, clamp(dy / len, -1, 0.6), Math.min(1, dt * 8));
      if (isHovered && (comp.state === 'idle' || comp.state === 'celebrate') && Math.abs(dx) > 6) {
        comp.facing = dx >= 0 ? 1 : -1;
      }
    } else if (comp.surface === 'window-bottom' && comp.state === 'idle') {
      comp.lookX = lerp(comp.lookX, Math.sin(comp.breathPhase * 0.65) * 0.78, Math.min(1, dt * 5));
      comp.lookY = lerp(comp.lookY, 0.25, Math.min(1, dt * 5));
    } else {
      comp.lookX = lerp(comp.lookX, 0, Math.min(1, dt * 4));
      comp.lookY = lerp(comp.lookY, 0, Math.min(1, dt * 4));
    }

    // 装饰性弹跳物理（hopOffset）
    if (comp.hopOffset > 0 || comp.hopVelocity > 0) {
      comp.hopOffset += comp.hopVelocity * dt;
      comp.hopVelocity -= 520 * dt;
      if (comp.hopOffset <= 0) {
        comp.hopOffset = 0;
        comp.hopVelocity = 0;
        comp.squashX = 1.12;
        comp.squashY = 0.9;
      }
    }

    // 拖拽中完全由鼠标驱动
    if (comp.state === 'dragged') {
      comp.walkPhase += dt * 15;
      return;
    }

    // 铲雪车逼近检测：底雪伙伴按个性分化为「高跃空翻躲避派」与「60fps 丝滑雪浪推滑脱身派」！
    if (
      activePlow &&
      comp.surface === 'ground' &&
      comp.plowCooldown <= 0 &&
      comp.state !== 'climb-ladder' &&
      comp.state !== 'plow-jump' &&
      comp.state !== 'plow-pushed'
    ) {
      const aheadDist = (comp.x - activePlow.bladeFrontX) * activePlow.dir;
      if (isJumperKind(comp.kind)) {
        if (aheadDist >= 12 && aheadDist <= 112) {
          this.triggerPlowJump(comp, activePlow, sound);
          return;
        }
      } else {
        if (aheadDist >= -14 && aheadDist <= 26) {
          this.triggerPlowPushed(comp, activePlow, heightmap, sound);
          return;
        }
      }
    }

    // 敏捷派：越过铲雪车顶的高跃小空翻物理
    if (comp.state === 'plow-jump') {
      comp.walkPhase += dt * 16;
      comp.vy = Math.min(340, comp.vy + GRAVITY_PLOW_JUMP * dt);
      comp.x = clamp(comp.x + comp.vx * dt, 26, this.width - 26);
      comp.y += comp.vy * dt;
      comp.plowJumpAngle += comp.plowJumpSpin * dt;
      const groundY = this.getGroundSurfaceY(heightmap, comp.x);
      if (comp.vy > 0 && comp.y >= groundY) {
        this.landOnGround(comp, groundY, sound, true);
      }
      return;
    }

    // 呆萌派：60fps 连续物理雪浪推滑（指数阻尼速度耦合 + 轻柔托举后仰 + 零瞬移连续抛物线脱身 + 0.24s Q 弹回弹！）
    if (comp.state === 'plow-pushed') {
      this.updatePlowPushedPhysics(comp, dt, heightmap, activePlow, sound);
      return;
    }

    // 同步当前栖息表面（窗顶同步 / 低窗底边同步 / 窗口移高或关闭安全飘落 / 底雪贴合）
    let activeWindow: ObstacleRect | null = null;
    if (comp.surface === 'window') {
      const obs = comp.obstacleId ? windowMap.get(comp.obstacleId) : undefined;
      if (!obs) {
        this.detachWindowToFall(comp, -85);
      } else {
        activeWindow = obs;
        comp.windowStayAge += dt;
        comp.windowOffsetX = clamp(comp.windowOffsetX, WINDOW_EDGE_MARGIN, this.getWindowMaxOffsetX(obs));
        comp.x = obs.x + comp.windowOffsetX;
        comp.y = this.getWindowSurfaceY(obs, comp.x);
      }
    } else if (comp.surface === 'window-bottom') {
      const obs = comp.obstacleId ? windowMap.get(comp.obstacleId) : undefined;
      if (!obs || this.isMaximizedOrTopPinned(obs)) {
        this.detachWindowToFall(comp, -75);
      } else {
        const span = this.getWindowBottomBoundsX(obs);
        const clampedX = clamp(obs.x + comp.windowOffsetX, span.minX, span.maxX);
        const gap = this.getLowWindowGapAtX(obs, clampedX, heightmap);
        if (gap > WINDOW_BOTTOM_DETACH_GAP) {
          // 窗口抬高超过 200px -> 安全小跳落回底雪
          comp.ignoredObstacleId = obs.id;
          comp.ignoreObstacleTimer = 1.2;
          this.detachWindowToFall(comp, -80);
        } else if (gap < 4) {
          // 窗口压近底部雪层 -> 顺势踏回底雪
          comp.x = clampedX;
          this.landOnGround(comp, this.getGroundSurfaceY(heightmap, clampedX), sound);
        } else {
          activeWindow = obs;
          comp.windowStayAge += dt;
          comp.windowOffsetX = clamp(clampedX - obs.x, WINDOW_EDGE_MARGIN, Math.max(WINDOW_EDGE_MARGIN + 8, obs.width - WINDOW_EDGE_MARGIN));
          comp.x = obs.x + comp.windowOffsetX;
          comp.y = obs.y + obs.height;
        }
      }
    } else if (comp.surface === 'ground' && comp.state !== 'climb-ladder') {
      comp.x = clamp(comp.x, 30, this.width - 30);
      comp.xRatio = comp.x / Math.max(1, this.width);
      comp.y = this.getGroundSurfaceY(heightmap, comp.x);
      comp.needsGroundSnap = false;
    }

    // 自由飘落态处理（仅用户鼠标主动拖拽放手才允许落到软件窗口顶雪，严禁自主 AI 落上窗顶！）
    if (comp.state === 'falling') {
      comp.walkPhase += dt * 13;
      comp.vx += clamp(windStrength * 0.35, -30, 30) * dt;
      comp.vx *= Math.pow(0.45, dt);
      comp.vy = Math.min(245, comp.vy + GRAVITY_FALL * dt);
      const prevY = comp.y;
      comp.x = clamp(comp.x + comp.vx * dt, 24, this.width - 24);
      comp.y += comp.vy * dt;
      comp.dragTilt = clamp(comp.vx * 0.0022, -0.25, 0.25);

      if (comp.vy > 0 && comp.allowWindowTopLanding) {
        for (const win of validWindows) {
          if (win.id === comp.ignoredObstacleId) continue;
          const maxX = win.x + this.getWindowMaxOffsetX(win);
          if (comp.x < win.x + WINDOW_EDGE_MARGIN || comp.x > maxX) continue;
          const winTop = this.getWindowSurfaceY(win, comp.x);
          if (
            isPointOccludedByUpperWindow(comp.x, winTop, win.id, this.lastObstacles) ||
            isPointOccludedByUpperWindow(comp.x, win.y + 4, win.id, this.lastObstacles)
          ) {
            continue;
          }
          if (prevY <= winTop + 6 && comp.y >= winTop - 4) {
            comp.surface = 'window';
            comp.obstacleId = win.id;
            comp.windowOffsetX = clamp(comp.x - win.x, WINDOW_EDGE_MARGIN, this.getWindowMaxOffsetX(win));
            comp.windowStayAge = 0;
            comp.allowWindowTopLanding = false;
            comp.x = win.x + comp.windowOffsetX;
            comp.y = winTop;
            comp.vx = 0;
            comp.vy = 0;
            comp.dragTilt = 0;
            comp.squashX = 1.2;
            comp.squashY = 0.82;
            comp.state = 'idle';
            comp.stateTimer = randRange(0.9, 1.8);
            comp.stateElapsed = 0;
            this.spawnParticles('snow', 'window', comp.x, winTop - 3, 10, win.id);
            this.playChirpOrPop(sound, 'land');
            return;
          }
        }
      }

      const groundY = this.getGroundSurfaceY(heightmap, comp.x);
      if (comp.y >= groundY) {
        this.landOnGround(comp, groundY, sound);
      }
      return;
    }

    // 彩灯梯子攀爬态（底雪 <-> 低窗底边）
    if (comp.state === 'climb-ladder') {
      this.updateClimbLadder(comp, dt, heightmap, windowMap, sound);
      return;
    }

    const bounds = this.getWalkBounds(comp, activeWindow);

    switch (comp.state) {
      case 'idle': {
        comp.stateTimer -= dt;
        // 驯鹿偶发原地亮红鼻蹦跳萌态！
        if (comp.kind === 'reindeer' && comp.reindeerPranceTimer <= 0 && Math.random() < dt * 0.55) {
          comp.reindeerPranceTimer = 1.2;
          comp.hopVelocity = 128;
          const layer = this.isWindowLayerCompanion(comp) ? 'window' : 'ground';
          this.spawnParticles('star', layer, comp.x + comp.facing * 12, comp.y - 26, 2, this.getCompanionWindowId(comp));
        }
        if (comp.stateTimer <= 0) {
          this.chooseNextBehavior(comp, heightmap, lowClimbWindows, activeWindow);
        }
        break;
      }

      case 'nap': {
        comp.stateTimer -= dt;
        if (comp.stateTimer <= 0) {
          comp.napCooldown = randRange(16, 26);
          comp.squashX = 0.92;
          comp.squashY = 1.1;
          comp.state = 'idle';
          comp.stateTimer = randRange(0.8, 1.5);
          comp.stateElapsed = 0;
        }
        break;
      }

      case 'admire-tree': {
        comp.stateTimer -= dt;
        comp.admireOrbitPhase += dt * 2.2;
        comp.walkPhase += dt * 7.5;
        const targetX = clamp(comp.admireTreeX + Math.sin(comp.admireOrbitPhase) * 28, bounds.minX, bounds.maxX);
        const dx = targetX - comp.x;
        this.moveAlongSurface(comp, clamp(dx, -42 * dt, 42 * dt), bounds, activeWindow, heightmap);
        comp.facing = comp.admireTreeX >= comp.x ? 1 : -1;
        if (comp.hopOffset === 0 && Math.random() < dt * 1.6) {
          comp.hopVelocity = 105;
        }
        if (Math.random() < dt * 2.0) {
          this.spawnParticles('star', 'ground', comp.x, comp.y - 36, 1);
        }
        if (comp.stateTimer <= 0) {
          comp.admireCooldown = randRange(14, 22);
          comp.state = 'walk';
          comp.stateTimer = randRange(2.4, 4.6);
          comp.stateElapsed = 0;
        }
        break;
      }

      case 'greet': {
        comp.stateTimer -= dt;
        comp.walkPhase += dt * 10.5;
        const partner = this.findCompanionById(comp.socialPartnerId);
        const targetX = partner ? partner.x : comp.socialExternalX;
        if (targetX !== null) {
          comp.facing = targetX >= comp.x ? 1 : -1;
        }
        // 贴贴击掌瞬间爆发微光星芒与欢快微跳
        if (!comp.socialExchanged && comp.stateElapsed >= 0.55) {
          comp.socialExchanged = true;
          comp.hopVelocity = 128;
          comp.squashX = 0.88;
          comp.squashY = 1.16;
          const layer = this.isWindowLayerCompanion(comp) ? 'window' : 'ground';
          const midX = targetX !== null ? (comp.x + targetX) * 0.5 : comp.x + comp.facing * 16;
          this.spawnParticles('star', layer, midX, comp.y - 26, 5, this.getCompanionWindowId(comp));
          this.playChirpOrPop(sound, 'happy');
        }
        if (comp.stateTimer <= 0) {
          comp.socialPartnerId = null;
          comp.socialExternalX = null;
          comp.socialCooldown = randRange(8, 15);
          comp.state = 'walk';
          comp.stateTimer = randRange(2.4, 4.6);
          comp.stateElapsed = 0;
        }
        break;
      }

      case 'dance': {
        comp.stateTimer -= dt;
        comp.walkPhase += dt * 12.5;
        // 同步转圈跳跃共舞
        if (Math.floor(comp.stateElapsed * 2.6) !== Math.floor((comp.stateElapsed - dt) * 2.6)) {
          comp.facing = comp.facing === 1 ? -1 : 1;
          comp.hopVelocity = 118;
          const layer = this.isWindowLayerCompanion(comp) ? 'window' : 'ground';
          this.spawnParticles('star', layer, comp.x, comp.y - 34, 1, this.getCompanionWindowId(comp));
        }
        if (comp.stateTimer <= 0) {
          comp.socialPartnerId = null;
          comp.socialExternalX = null;
          comp.socialCooldown = randRange(10, 18);
          comp.state = 'celebrate';
          comp.stateTimer = 0.7;
          comp.stateElapsed = 0;
        }
        break;
      }

      case 'share-gift': {
        comp.stateTimer -= dt;
        comp.walkPhase += dt * 7;
        const partner = this.findCompanionById(comp.socialPartnerId);
        const targetX = partner ? partner.x : comp.socialExternalX;
        if (targetX !== null) {
          comp.facing = targetX >= comp.x ? 1 : -1;
        }
        if (!comp.socialExchanged && comp.stateElapsed >= 0.95) {
          comp.socialExchanged = true;
          comp.hopVelocity = 122;
          const layer = this.isWindowLayerCompanion(comp) ? 'window' : 'ground';
          const midX = targetX !== null ? (comp.x + targetX) * 0.5 : comp.x + comp.facing * 14;
          this.spawnParticles('star', layer, midX, comp.y - 24, 6, this.getCompanionWindowId(comp));
          sound?.playBell?.(0.24, 1.45);
        }
        if (comp.stateTimer <= 0) {
          comp.socialPartnerId = null;
          comp.socialExternalX = null;
          comp.socialCooldown = randRange(10, 18);
          comp.state = 'walk';
          comp.stateTimer = randRange(2.4, 4.6);
          comp.stateElapsed = 0;
        }
        break;
      }

      case 'cheer': {
        comp.stateTimer -= dt;
        comp.walkPhase += dt * 13;
        if (comp.hopOffset === 0 && Math.random() < dt * 3.4) {
          comp.hopVelocity = 115;
        }
        if (Math.random() < dt * 1.8) {
          const layer = this.isWindowLayerCompanion(comp) ? 'window' : 'ground';
          this.spawnParticles('star', layer, comp.x, comp.y - 34, 1, this.getCompanionWindowId(comp));
        }
        if (comp.stateTimer <= 0) {
          comp.state = 'walk';
          comp.stateTimer = randRange(2.2, 4.4);
          comp.stateElapsed = 0;
        }
        break;
      }

      case 'walk': {
        comp.stateTimer -= dt;

        // 若正走向某低窗准备搭梯攀爬：稳步走到其水平范围内再实地从底雪架起梯子（绝不瞬移！）
        if (comp.surface === 'ground' && comp.climbApproachObstacleId) {
          const targetWin = lowClimbWindows.find((w) => w.id === comp.climbApproachObstacleId);
          if (!targetWin || this.getLowWindowOccupancy(targetWin.id) >= 2) {
            comp.climbApproachObstacleId = null;
            comp.climbApproachX = null;
          } else {
            const span = this.getWindowBottomBoundsX(targetWin);
            const goalX = clamp(
              comp.climbApproachX ?? (span.minX + span.maxX) * 0.5,
              span.minX + 6,
              Math.max(span.minX + 6, span.maxX - 6)
            );
            comp.climbApproachX = goalX;
            const dxToGoal = goalX - comp.x;
            if (Math.abs(dxToGoal) <= 10 && comp.x >= span.minX && comp.x <= span.maxX) {
              comp.climbApproachObstacleId = null;
              comp.climbApproachX = null;
              if (this.startLowWindowLadderClimb(comp, targetWin, heightmap)) {
                return;
              }
            } else {
              comp.facing = dxToGoal >= 0 ? 1 : -1;
              const step = Math.sign(dxToGoal) * Math.min(Math.abs(dxToGoal), comp.walkSpeed * 1.18 * dt);
              this.moveAlongSurface(comp, step, bounds, activeWindow, heightmap);
              comp.walkPhase += dt * 9.8;
              return;
            }
          }
        }

        // 企鹅专属：行走中偶发欢快趴地滑雪冲刺（仅在地面与窗顶雪面）
        if (comp.kind === 'penguin' && comp.surface !== 'window-bottom') {
          if (comp.bellySliding) {
            comp.bellySlideTimer -= dt;
            if (Math.random() < dt * 13) {
              this.spawnParticles(
                'snow',
                this.isWindowLayerCompanion(comp) ? 'window' : 'ground',
                comp.x - comp.facing * 12,
                comp.y - 3,
                1,
                this.getCompanionWindowId(comp)
              );
            }
            if (comp.bellySlideTimer <= 0) {
              comp.bellySliding = false;
              comp.squashX = 0.9;
              comp.squashY = 1.12;
            }
          } else if (comp.stateElapsed > 0.6 && comp.stateTimer > 1.4 && Math.random() < dt * 0.30) {
            comp.bellySliding = true;
            comp.bellySlideTimer = randRange(1.3, 2.4);
          }
        } else {
          comp.bellySliding = false;
        }

        // 驯鹿专属：行进中偶发红鼻闪亮欢跳！
        if (comp.kind === 'reindeer' && comp.hopOffset === 0 && Math.random() < dt * 0.42) {
          comp.reindeerPranceTimer = 0.9;
          comp.hopVelocity = 132;
        }

        const speed = comp.bellySliding ? comp.walkSpeed * 2.25 : comp.walkSpeed;
        const stepX = comp.facing * speed * dt;
        this.moveAlongSurface(comp, stepX, bounds, activeWindow, heightmap);
        comp.walkPhase += dt * (comp.bellySliding ? 6 : 9.2);

        if (!comp.bellySliding && comp.hopOffset === 0 && Math.random() < dt * 0.24) {
          comp.hopVelocity = 110;
        }

        if (comp.x <= bounds.minX + 2 && comp.facing === -1) {
          comp.facing = 1;
          comp.bellySliding = false;
        } else if (comp.x >= bounds.maxX - 2 && comp.facing === 1) {
          comp.facing = -1;
          comp.bellySliding = false;
        }

        // 行走中周期性检测低窗搭梯攀爬与附近伙伴/手堆活雪人/圣诞树触发互动
        comp.fightCheckAccum += dt;
        if (comp.fightCheckAccum >= 0.65) {
          comp.fightCheckAccum = 0;
          if (comp.surface === 'ground' && comp.climbCooldown <= 0 && lowClimbWindows.length > 0) {
            const winBelow = this.findLowWindowDirectlyAbove(comp.x, lowClimbWindows, heightmap);
            if (winBelow && this.getLowWindowOccupancy(winBelow.id) < 2) {
              const chance = comp.kind === 'elf' ? 0.72 : 0.36;
              if (Math.random() < chance && this.startLowWindowLadderClimb(comp, winBelow, heightmap)) {
                return;
              }
            }
          }
          if (this.tryStartTreeAdmire(comp, 0.36)) return;
          if (this.tryStartSocialInteraction(comp, 0.32)) return;
          if (comp.surface !== 'window-bottom' && this.tryStartSnowballFight(comp, 0.34)) return;
        }

        if (comp.stateTimer <= 0) {
          comp.bellySliding = false;
          this.chooseNextBehavior(comp, heightmap, lowClimbWindows, activeWindow);
        }
        break;
      }

      case 'roll-snowball': {
        if (!comp.rollingBall) {
          comp.rollingBall = {
            radius: 5.5,
            targetRadius: randRange(15.2, 18.2),
            angle: 0,
            dustAccum: 0,
          };
        }
        const ball = comp.rollingBall;
        const rollSpeed = 32;
        const stepX = comp.facing * rollSpeed * dt;
        const margin = ball.radius + 18;
        const minX = bounds.minX + margin * 0.5;
        const maxX = bounds.maxX - margin * 0.5;

        this.moveAlongSurface(comp, stepX, { minX, maxX }, activeWindow, heightmap);
        if (comp.x <= minX + 2 && comp.facing === -1) comp.facing = 1;
        if (comp.x >= maxX - 2 && comp.facing === 1) comp.facing = -1;

        comp.walkPhase += dt * 8.4;
        ball.radius += 2.75 * dt;
        ball.angle += (comp.facing * (rollSpeed * dt)) / Math.max(4, ball.radius);
        ball.dustAccum += dt;

        if (ball.dustAccum >= 0.13) {
          ball.dustAccum = 0;
          const bx = comp.x + comp.facing * (14 + ball.radius);
          const layer = this.isWindowLayerCompanion(comp) ? 'window' : 'ground';
          this.spawnParticles('snow', layer, bx - comp.facing * ball.radius * 0.5, comp.y - 3, 2, this.getCompanionWindowId(comp));
        }

        if (ball.radius >= ball.targetRadius) {
          const buildX = clamp(comp.x + comp.facing * (15 + ball.radius * 0.75), bounds.minX + 10, bounds.maxX - 10);
          comp.buildBaseRadius = clamp(ball.radius * 0.66, 9.5, 12.2);
          comp.buildX = buildX;
          comp.buildProgress = 0;
          comp.rollingBall = null;
          comp.state = 'build-snowman';
          comp.stateTimer = 1.9;
          comp.stateElapsed = 0;
        }
        break;
      }

      case 'build-snowman': {
        comp.buildProgress = Math.min(1, comp.buildProgress + dt / 1.75);
        comp.walkPhase += dt * 7;
        if (comp.hopOffset === 0 && comp.buildProgress > 0.35 && comp.buildProgress < 0.75 && Math.random() < dt * 2.5) {
          comp.hopVelocity = 115;
        }
        if (comp.buildProgress >= 1) {
          this.commitUnifiedSnowman(comp, activeWindow, heightmap, sound, onBuildUnifiedSnowman);
          comp.buildCooldown = randRange(12, 20);
          comp.state = 'celebrate';
          comp.stateTimer = 1.35;
          comp.stateElapsed = 0;
          comp.hopVelocity = 150;
          const layer = this.isWindowLayerCompanion(comp) ? 'window' : 'ground';
          const winId = this.getCompanionWindowId(comp);
          this.spawnParticles('star', layer, comp.buildX, comp.y - 26, 7, winId);
          this.spawnParticles('snow', layer, comp.buildX, comp.y - 10, 10, winId);
          this.inviteNearbyCheerers(comp, comp.buildX);
        }
        break;
      }

      case 'snowball-fight': {
        const partner = this.findCompanionById(comp.fightPartnerId);
        const extPeer = comp.fightExternalPeerId
          ? this.externalPeers.find((p) => p.id === comp.fightExternalPeerId)
          : undefined;

        let targetX: number | null = null;
        let targetY: number | null = null;
        let targetId = '';
        let targetExternal = false;

        if (
          partner &&
          partner.surface === comp.surface &&
          partner.obstacleId === comp.obstacleId &&
          partner.state !== 'dragged' &&
          partner.state !== 'falling' &&
          partner.state !== 'plow-jump' &&
          partner.state !== 'plow-pushed'
        ) {
          targetX = partner.x;
          targetY = partner.y;
          targetId = partner.id;
        } else if (
          extPeer &&
          extPeer.surface === comp.surface &&
          (extPeer.obstacleId ?? null) === comp.obstacleId
        ) {
          targetX = extPeer.x;
          targetY = extPeer.y;
          targetId = extPeer.id;
          targetExternal = true;
        }

        if (targetX === null || targetY === null) {
          this.releaseAllPartners(comp);
          comp.state = 'walk';
          comp.stateTimer = randRange(2.0, 4.0);
          comp.stateElapsed = 0;
          break;
        }

        comp.facing = targetX >= comp.x ? 1 : -1;
        comp.stateTimer -= dt;
        comp.fightThrowCooldown -= dt;

        if (comp.fightThrowsLeft > 0) {
          if (comp.fightThrowCooldown <= 0.45 && comp.fightThrowCooldown > 0) {
            comp.fightWindup = clamp(1 - comp.fightThrowCooldown / 0.45, 0, 1);
          } else if (comp.fightThrowCooldown <= 0) {
            this.throwSnowballAtTarget(comp, targetId, targetX, targetY, targetExternal, sound);
            comp.fightThrowsLeft--;
            comp.fightThrowCooldown = randRange(1.05, 1.5);
            comp.fightWindup = 0;
            comp.squashX = 1.14;
            comp.squashY = 0.9;
          }
        } else {
          comp.fightWindup = 0;
        }

        if (comp.stateTimer <= 0 || (comp.fightThrowsLeft <= 0 && comp.fightThrowCooldown <= 0.35)) {
          comp.fightCooldown = randRange(9, 15);
          comp.fightPartnerId = null;
          comp.fightExternalPeerId = null;
          comp.state = 'celebrate';
          comp.stateTimer = 0.85;
          comp.stateElapsed = 0;
          comp.hopVelocity = 125;
        }
        break;
      }

      case 'celebrate': {
        comp.stateTimer -= dt;
        comp.walkPhase += dt * 11;
        if (comp.hopOffset === 0 && Math.random() < dt * 3.0) {
          comp.hopVelocity = 125;
        }
        if (comp.stateTimer <= 0) {
          comp.state = 'walk';
          comp.stateTimer = randRange(2.8, 5.2);
          comp.stateElapsed = 0;
        }
        break;
      }
    }
  }

  private detachWindowToFall(comp: CompanionEntity, initialVy: number): void {
    this.releaseAllPartners(comp);
    comp.rollingBall = null;
    comp.ladder = null;
    comp.climbApproachObstacleId = null;
    comp.climbApproachX = null;
    comp.surface = 'air';
    comp.obstacleId = null;
    comp.allowWindowTopLanding = false;
    comp.state = 'falling';
    comp.stateTimer = 4.0;
    comp.stateElapsed = 0;
    comp.vx = randRange(-36, 36);
    comp.vy = initialVy;
  }

  private triggerPlowJump(
    comp: CompanionEntity,
    plow: PlowCollisionZoneLike,
    sound?: CompanionSoundLike
  ): void {
    this.releaseAllPartners(comp);
    comp.rollingBall = null;
    comp.climbApproachObstacleId = null;
    comp.climbApproachX = null;
    comp.bellySliding = false;
    comp.surface = 'air';
    comp.obstacleId = null;
    comp.allowWindowTopLanding = false;
    comp.state = 'plow-jump';
    comp.stateElapsed = 0;
    comp.stateTimer = 2.0;
    comp.hopOffset = 0;
    comp.hopVelocity = 0;
    comp.plowPushBaseGroundY = comp.y;

    const clearHeight = Math.max(92, comp.y - (plow.bodyTopY - 36));
    comp.vy = -clamp(Math.sqrt(2 * GRAVITY_PLOW_JUMP * clearHeight), 315, 435);
    // 朝铲雪车相反方向轻盈跃过车顶落到车后
    comp.vx = -plow.dir * clamp(80 + plow.speed * 0.36, 98, 178);
    comp.facing = plow.dir === 1 ? -1 : 1;
    comp.plowJumpAngle = 0;
    comp.plowJumpSpin = -plow.dir * Math.PI * 2.15;
    comp.squashX = 0.84;
    comp.squashY = 1.24;
    this.spawnParticles('snow', 'ground', comp.x, comp.y - 4, 10);
    this.playChirpOrPop(sound, 'happy');
  }

  private triggerPlowPushed(
    comp: CompanionEntity,
    plow: PlowCollisionZoneLike,
    heightmap: SnowHeightmap,
    sound?: CompanionSoundLike
  ): void {
    this.releaseAllPartners(comp);
    const prevWalkVx = comp.state === 'walk' ? comp.facing * comp.walkSpeed : 0;
    comp.rollingBall = null;
    comp.climbApproachObstacleId = null;
    comp.climbApproachX = null;
    comp.bellySliding = false;
    comp.state = 'plow-pushed';
    comp.stateElapsed = 0;
    comp.stateTimer = 2.4;

    // 接触瞬间完全保留当前位置与自然初速，绝不锁死拉扯或向后回弹！
    const contactOffset = clamp((comp.x - plow.bladeFrontX) * plow.dir, 8, 22);
    comp.plowPushPhase = 'riding';
    comp.plowPushDir = plow.dir;
    comp.plowPushVelocityX = prevWalkVx;
    comp.plowPushLiftY = 0;
    comp.plowPushTargetLiftY = randRange(6.8, 10.6);
    comp.plowPushTilt = comp.dragTilt;
    comp.plowPushOffset = contactOffset;
    comp.plowPushIdealOffset = randRange(11, 16);
    comp.plowPushBaseGroundY = this.getGroundSurfaceY(heightmap, comp.x);
    comp.plowPushDuration = randRange(0.75, 1.25);
    comp.plowPushElapsed = 0;
    comp.plowPushEdgeCurve = false;

    comp.hopOffset = 0;
    comp.hopVelocity = 0;
    comp.vx = prevWalkVx;
    comp.vy = 0;
    comp.facing = plow.dir === 1 ? -1 : 1;
    comp.squashX = 1.12;
    comp.squashY = 0.9;
    this.spawnParticles('snow', 'ground', comp.x, comp.y - 4, 8);
    this.playChirpOrPop(sound, 'land');
  }

  /**
   * 60fps 零卡顿连续雪浪推滑物理：
   * 1. riding 阶段：通过指数阻尼 alpha = 1 - exp(-18 * dt) 丝滑耦合到铲斗前沿速度，
   *    附带 6~11px 软雪浪托举微扬、平滑后仰 -dir * 0.24 rad 与轻柔脚部摆动，持续抛洒细白雪雾；
   * 2. arc 阶段：推滑 0.75~1.25s 或逼近左右屏幕边 70px 时绝不重置坐标，而是无缝衔接抛物线脱身
   *    （平滑水平初速 + vy ∈ [-260, -210] px/s，重力 680 px/s² 连续积分），落地后给 0.24s Q 弹回弹再恢复行走！
   */
  private updatePlowPushedPhysics(
    comp: CompanionEntity,
    dt: number,
    heightmap: SnowHeightmap,
    activePlow: PlowCollisionZoneLike | null | undefined,
    sound?: CompanionSoundLike
  ): void {
    comp.plowPushElapsed += dt;

    if (comp.plowPushPhase === 'riding') {
      comp.walkPhase += dt * 7.8;

      if (!activePlow) {
        this.launchPlowPushEscapeArc(comp, comp.plowPushDir, Math.abs(comp.plowPushVelocityX), false, sound);
        return;
      }

      const dir = activePlow.dir;
      comp.plowPushDir = dir;
      const alpha = 1 - Math.exp(-18 * dt);
      const softAlpha = 1 - Math.exp(-10 * dt);
      const offsetAlpha = 1 - Math.exp(-6 * dt);

      const instPlowSpeed =
        typeof activePlow.deltaX === 'number' && Number.isFinite(activePlow.deltaX) && dt > 0
          ? Math.max(20, Math.abs(activePlow.deltaX) / dt)
          : Math.max(20, activePlow.speed);
      const plowVx = dir * instPlowSpeed;

      comp.plowPushOffset += (comp.plowPushIdealOffset - comp.plowPushOffset) * offsetAlpha;
      const desiredX = clamp(activePlow.bladeFrontX + dir * comp.plowPushOffset, 30, this.width - 30);
      const posErr = desiredX - comp.x;
      const targetVx = plowVx + clamp(posErr * 7.5, -85, 85);

      comp.plowPushVelocityX += (targetVx - comp.plowPushVelocityX) * alpha;
      comp.x = clamp(comp.x + comp.plowPushVelocityX * dt, 28, this.width - 28);
      comp.xRatio = comp.x / Math.max(1, this.width);
      comp.vx = comp.plowPushVelocityX;

      // 柔和连贯雪浪托举微扬（6~11px）与平滑后仰倾角（-dir * 0.24 rad）
      const waveSwell = Math.sin(comp.plowPushElapsed * 5.0) * 1.05;
      const targetLift = clamp(comp.plowPushTargetLiftY + waveSwell, 6.0, 11.0);
      comp.plowPushLiftY += (targetLift - comp.plowPushLiftY) * softAlpha;

      const rawGroundY = this.getGroundSurfaceY(heightmap, comp.x);
      comp.plowPushBaseGroundY += (rawGroundY - comp.plowPushBaseGroundY) * (1 - Math.exp(-14 * dt));
      comp.y = comp.plowPushBaseGroundY - comp.plowPushLiftY;

      const targetTilt = -dir * 0.24;
      comp.plowPushTilt += (targetTilt - comp.plowPushTilt) * softAlpha;
      comp.dragTilt = comp.plowPushTilt;
      comp.facing = dir === 1 ? -1 : 1;

      if (Math.random() < dt * 18) {
        this.spawnParticles('snow', 'ground', comp.x + dir * 7, comp.plowPushBaseGroundY - 3, 2);
      }

      const nearEdge =
        (dir === 1 && comp.x >= this.width - 70) ||
        (dir === -1 && comp.x <= 70);

      if (comp.plowPushElapsed >= comp.plowPushDuration || nearEdge) {
        this.launchPlowPushEscapeArc(comp, dir, instPlowSpeed, nearEdge, sound);
      }
      return;
    }

    // arc 阶段：连续重力抛物线优雅脱身落回底雪（全程零跳变！）
    comp.walkPhase += dt * 9.2;
    if (comp.plowPushEdgeCurve) {
      comp.vx = clamp(comp.vx - comp.plowPushDir * 240 * dt, -175, 175);
    } else {
      comp.vx *= Math.exp(-0.75 * dt);
    }
    comp.vy = Math.min(460, comp.vy + GRAVITY_PLOW_ESCAPE * dt);
    comp.x = clamp(comp.x + comp.vx * dt, 32, this.width - 32);
    comp.xRatio = comp.x / Math.max(1, this.width);
    comp.y += comp.vy * dt;

    comp.plowPushTilt *= Math.exp(-5.5 * dt);
    comp.dragTilt = comp.plowPushTilt;

    const groundY = this.getGroundSurfaceY(heightmap, comp.x);
    comp.plowPushBaseGroundY = groundY;
    comp.plowPushLiftY = Math.max(0, groundY - comp.y);

    if (comp.vy > 0 && comp.y >= groundY) {
      comp.surface = 'ground';
      comp.obstacleId = null;
      comp.y = groundY;
      comp.vx = 0;
      comp.vy = 0;
      comp.plowPushLiftY = 0;
      comp.plowPushTilt = 0;
      comp.dragTilt = 0;
      comp.hopOffset = 0;
      comp.hopVelocity = 0;
      comp.landingSquashTimer = 0.24;
      comp.squashX = 1.22;
      comp.squashY = 0.81;
      comp.plowCooldown = 4.2;
      comp.state = 'idle';
      comp.stateTimer = 0.24;
      comp.stateElapsed = 0;
      this.spawnParticles('snow', 'ground', comp.x, groundY - 3, 10);
      this.spawnParticles('star', 'ground', comp.x, groundY - 24, 3);
      this.playChirpOrPop(sound, 'land');
    }
  }

  private launchPlowPushEscapeArc(
    comp: CompanionEntity,
    plowDir: 1 | -1,
    plowSpeed: number,
    nearEdge: boolean,
    sound?: CompanionSoundLike
  ): void {
    comp.plowPushPhase = 'arc';
    comp.plowPushEdgeCurve = nearEdge;
    if (nearEdge) {
      // 临近屏幕边沿时从当前推滑速度平滑衰减并内弯弧线返回画面安全区内，绝不瞬间掉头跳变！
      comp.vx = comp.plowPushVelocityX * 0.45;
    } else {
      const targetEscapeVx = plowDir * (plowSpeed * 0.55 + 45);
      comp.vx = lerp(comp.plowPushVelocityX, targetEscapeVx, 0.5);
    }
    comp.vy = -randRange(215, 255);
    comp.squashX = 0.9;
    comp.squashY = 1.14;
    this.spawnParticles('snow', 'ground', comp.x, comp.y, 7);
    this.playChirpOrPop(sound, 'happy');
  }

  private getWalkBounds(
    comp: CompanionEntity,
    activeWindow: ObstacleRect | null
  ): { minX: number; maxX: number } {
    if (comp.surface === 'window' && activeWindow) {
      return {
        minX: activeWindow.x + WINDOW_EDGE_MARGIN,
        maxX: activeWindow.x + this.getWindowMaxOffsetX(activeWindow),
      };
    }
    if (comp.surface === 'window-bottom' && activeWindow) {
      return this.getWindowBottomBoundsX(activeWindow);
    }
    return { minX: 34, maxX: this.width - 34 };
  }

  private moveAlongSurface(
    comp: CompanionEntity,
    dx: number,
    bounds: { minX: number; maxX: number },
    activeWindow: ObstacleRect | null,
    heightmap: SnowHeightmap
  ): void {
    const nextX = clamp(comp.x + dx, bounds.minX, bounds.maxX);
    comp.x = nextX;
    if (comp.surface === 'window' && activeWindow) {
      comp.windowOffsetX = clamp(nextX - activeWindow.x, WINDOW_EDGE_MARGIN, this.getWindowMaxOffsetX(activeWindow));
      comp.y = this.getWindowSurfaceY(activeWindow, nextX);
    } else if (comp.surface === 'window-bottom' && activeWindow) {
      comp.windowOffsetX = clamp(
        nextX - activeWindow.x,
        WINDOW_EDGE_MARGIN,
        Math.max(WINDOW_EDGE_MARGIN + 8, activeWindow.width - WINDOW_EDGE_MARGIN)
      );
      comp.y = activeWindow.y + activeWindow.height;
    } else {
      comp.xRatio = nextX / Math.max(1, this.width);
      comp.y = this.getGroundSurfaceY(heightmap, nextX);
    }
  }

  private chooseNextBehavior(
    comp: CompanionEntity,
    heightmap: SnowHeightmap,
    lowClimbWindows: ObstacleRect[],
    activeWindow: ObstacleRect | null
  ): void {
    comp.stateElapsed = 0;
    comp.bellySliding = false;

    // 1. 窗顶伙伴（仅用户拖拽放置上去的）待久了欢快跳回底雪
    if (comp.surface === 'window' && activeWindow && comp.windowStayAge > 24 && Math.random() < 0.25) {
      comp.surface = 'air';
      comp.ignoredObstacleId = activeWindow.id;
      comp.ignoreObstacleTimer = 1.2;
      comp.obstacleId = null;
      comp.allowWindowTopLanding = false;
      comp.state = 'falling';
      comp.stateTimer = 4.0;
      comp.vx = comp.facing * randRange(45, 85);
      comp.vy = -105;
      return;
    }

    // 2. 低窗底边伙伴：可沿窗底漫步、扒边张望、同边互动，待久后沿彩梯滑下或小跳回底雪
    if (comp.surface === 'window-bottom' && activeWindow) {
      if (comp.windowStayAge > 11 && Math.random() < 0.34) {
        const gap = this.getLowWindowGapAtX(activeWindow, comp.x, heightmap);
        if (gap >= LOW_WINDOW_MIN_GAP && gap <= 185 && Math.random() < 0.62) {
          this.startLowWindowLadderDescend(comp, activeWindow, heightmap);
          return;
        }
        comp.ignoredObstacleId = activeWindow.id;
        comp.ignoreObstacleTimer = 1.2;
        this.detachWindowToFall(comp, -75);
        return;
      }
      if (this.tryStartSocialInteraction(comp, 0.42)) {
        return;
      }
      if (Math.random() < 0.65) {
        comp.state = 'walk';
        comp.stateTimer = randRange(2.2, 4.2);
        if (Math.random() < 0.45) {
          comp.facing = comp.facing === 1 ? -1 : 1;
        }
      } else {
        comp.state = 'idle';
        comp.stateTimer = randRange(1.5, 2.8);
      }
      return;
    }

    // 3. 地面伙伴低窗搭梯攀爬（仅针对离底雪 10~170px 的低距离非最大化窗口，走到其下方后从底雪架梯爬到窗口底边！）
    if (comp.surface === 'ground' && lowClimbWindows.length > 0 && comp.climbCooldown <= 0) {
      const currentLowCount = this.companions.filter(
        (c) =>
          c.surface === 'window-bottom' ||
          (c.state === 'climb-ladder' && c.ladder?.target === 'window-bottom') ||
          c.climbApproachObstacleId !== null
      ).length;
      const desiredLowCount = Math.min(
        Math.max(1, Math.floor(this.companions.length / 2)),
        lowClimbWindows.length * 2
      );
      const climbChance = comp.kind === 'elf' ? 0.78 : currentLowCount === 0 ? 0.55 : 0.32;
      if (currentLowCount < desiredLowCount && Math.random() < climbChance) {
        if (this.planOrStartLowWindowClimb(comp, lowClimbWindows, heightmap)) {
          return;
        }
      }
    }

    // 4. 附近有圣诞树时仰头欣赏转圈
    if (this.tryStartTreeAdmire(comp, 0.42)) {
      return;
    }

    // 5. 附近有伙伴或手堆活雪人时：挥手贴贴 / 共舞 / 互递礼物 或 打雪仗！
    if (this.tryStartSocialInteraction(comp, 0.44)) {
      return;
    }
    if (this.tryStartSnowballFight(comp, 0.46)) {
      return;
    }

    // 6. 自主推滚雪球并触发唯一统一雪人生成回调
    const bounds = this.getWalkBounds(comp, activeWindow);
    const span = bounds.maxX - bounds.minX;
    const rollChance = comp.kind === 'polar-bear' ? 0.42 : 0.28;
    if (comp.buildCooldown <= 0 && span >= 92 && Math.random() < rollChance) {
      const spaceLeft = comp.x - bounds.minX;
      const spaceRight = bounds.maxX - comp.x;
      comp.facing = spaceRight >= spaceLeft ? 1 : -1;
      comp.state = 'roll-snowball';
      comp.stateTimer = 8.0;
      comp.rollingBall = {
        radius: 5.5,
        targetRadius: randRange(15.2, 18.0),
        angle: 0,
        dustAccum: 0,
      };
      return;
    }

    // 7. 悠闲坐下闭眼歇脚打盹（无头顶气泡与文字）
    if (comp.napCooldown <= 0 && Math.random() < 0.16) {
      comp.state = 'nap';
      comp.stateTimer = randRange(3.2, 5.2);
      return;
    }

    // 8. 漫步或短暂卖萌休息
    if (Math.random() < 0.72) {
      comp.state = 'walk';
      comp.stateTimer = randRange(2.8, 5.2);
      if (Math.random() < 0.38) {
        comp.facing = comp.facing === 1 ? -1 : 1;
      }
    } else {
      comp.state = 'idle';
      comp.stateTimer = randRange(1.4, 2.6);
    }
  }

  private getLowWindowOccupancy(obstacleId: string): number {
    let count = 0;
    for (const c of this.companions) {
      if (
        (c.surface === 'window-bottom' && c.obstacleId === obstacleId) ||
        (c.state === 'climb-ladder' && c.ladder?.targetObstacleId === obstacleId) ||
        c.climbApproachObstacleId === obstacleId
      ) {
        count++;
      }
    }
    return count;
  }

  private isLowWindowClimbPointOccluded(obs: ObstacleRect, x: number): boolean {
    const bottomY = obs.y + obs.height;
    return (
      isPointOccludedByUpperWindow(x, bottomY, obs.id, this.lastObstacles) ||
      isPointOccludedByUpperWindow(x, bottomY - 6, obs.id, this.lastObstacles)
    );
  }

  private findLowWindowDirectlyAbove(
    x: number,
    lowClimbWindows: ObstacleRect[],
    heightmap: SnowHeightmap
  ): ObstacleRect | null {
    for (const w of lowClimbWindows) {
      const span = this.getWindowBottomBoundsX(w);
      if (x < span.minX || x > span.maxX) continue;
      if (this.isLowWindowClimbPointOccluded(w, x)) continue;
      const gap = this.getLowWindowGapAtX(w, x, heightmap);
      if (gap >= LOW_WINDOW_MIN_GAP && gap <= LOW_WINDOW_MAX_GAP) {
        return w;
      }
    }
    return null;
  }

  /**
   * 计划或直接启动低窗攀爬：
   * - 若伙伴当前已在该低窗水平范围内 -> 立刻从当前底雪脚下架起梯子爬到窗口底边；
   * - 若伙伴尚在水平范围外 -> 设定 `climbApproachObstacleId`，先真实走过去再架梯（绝不瞬移！）。
   */
  private planOrStartLowWindowClimb(
    comp: CompanionEntity,
    lowClimbWindows: ObstacleRect[],
    heightmap: SnowHeightmap
  ): boolean {
    const direct = this.findLowWindowDirectlyAbove(comp.x, lowClimbWindows, heightmap);
    if (direct && this.getLowWindowOccupancy(direct.id) < 2) {
      return this.startLowWindowLadderClimb(comp, direct, heightmap);
    }

    let chosen: ObstacleRect | null = null;
    let chosenApproachX = comp.x;
    let bestScore = Infinity;
    for (const w of lowClimbWindows) {
      const occ = this.getLowWindowOccupancy(w.id);
      if (occ >= 2) continue;
      const span = this.getWindowBottomBoundsX(w);
      const minX = span.minX + 6;
      const maxX = Math.max(minX, span.maxX - 6);
      const preferredX = clamp(comp.x, minX, maxX);
      // 若最近点被上层窗口挡住，则尝试在底边扫描寻找未遮挡的攀爬点
      let validX: number | null = null;
      if (!this.isLowWindowClimbPointOccluded(w, preferredX)) {
        validX = preferredX;
      } else {
        const samples = 5;
        let bestSampleDist = Infinity;
        for (let s = 0; s < samples; s++) {
          const sx = lerp(minX, maxX, s / (samples - 1));
          if (this.isLowWindowClimbPointOccluded(w, sx)) continue;
          const d = Math.abs(sx - comp.x);
          if (d < bestSampleDist) {
            bestSampleDist = d;
            validX = sx;
          }
        }
      }
      if (validX === null) continue;
      const score = occ * 300 + Math.abs(validX - comp.x);
      if (score < bestScore) {
        bestScore = score;
        chosen = w;
        chosenApproachX = validX;
      }
    }
    if (!chosen) return false;

    comp.climbApproachObstacleId = chosen.id;
    comp.climbApproachX = chosenApproachX;
    comp.state = 'walk';
    comp.stateTimer = 8.0;
    comp.stateElapsed = 0;
    comp.facing = chosenApproachX >= comp.x ? 1 : -1;
    return true;
  }

  private tryStartTreeAdmire(comp: CompanionEntity, probability: number): boolean {
    if (comp.surface !== 'ground' || comp.admireCooldown > 0 || this.treeXs.length === 0) {
      return false;
    }
    let nearestX: number | null = null;
    let bestDist = Infinity;
    for (const tx of this.treeXs) {
      const d = Math.abs(comp.x - tx);
      if (d <= 85 && d < bestDist) {
        bestDist = d;
        nearestX = tx;
      }
    }
    if (nearestX === null || Math.random() > probability) return false;

    comp.bellySliding = false;
    comp.state = 'admire-tree';
    comp.stateElapsed = 0;
    comp.stateTimer = randRange(2.8, 4.2);
    comp.admireTreeX = nearestX;
    comp.admireOrbitPhase = comp.x >= nearestX ? 0.5 : -0.5;
    comp.facing = nearestX >= comp.x ? 1 : -1;
    return true;
  }

  /** 触发伙伴间（或与手堆活雪人间）的治愈社交：挥手贴贴 / 双人共舞 / 互递小礼物！ */
  private tryStartSocialInteraction(comp: CompanionEntity, probability: number): boolean {
    if (comp.socialCooldown > 0) return false;

    // 1. 先找附近同表面的伙伴
    let partner: CompanionEntity | null = null;
    let bestDist = Infinity;
    for (const other of this.companions) {
      if (other.id === comp.id) continue;
      if (other.surface !== comp.surface || other.obstacleId !== comp.obstacleId) continue;
      if (other.state !== 'walk' && other.state !== 'idle') continue;
      if (other.socialCooldown > 0 || other.socialPartnerId) continue;
      const dist = Math.abs(other.x - comp.x);
      if (dist >= 32 && dist <= 110 && dist < bestDist) {
        bestDist = dist;
        partner = other;
      }
    }

    if (partner && Math.random() <= probability) {
      const roll = Math.random();
      const mode: 'greet' | 'dance' | 'share-gift' =
        roll < 0.36 ? 'greet' : roll < 0.70 ? 'dance' : 'share-gift';
      const dur = mode === 'dance' ? randRange(2.8, 3.8) : randRange(2.1, 2.9);
      const prop: 'gift' | 'candy-cane' = Math.random() < 0.5 ? 'gift' : 'candy-cane';

      for (const p of [comp, partner]) {
        p.bellySliding = false;
        p.rollingBall = null;
        p.climbApproachObstacleId = null;
        p.climbApproachX = null;
        p.state = mode;
        p.stateElapsed = 0;
        p.stateTimer = dur;
        p.socialExchanged = false;
        p.socialProp = prop;
      }
      comp.socialPartnerId = partner.id;
      partner.socialPartnerId = comp.id;
      comp.facing = partner.x >= comp.x ? 1 : -1;
      partner.facing = comp.x >= partner.x ? 1 : -1;

      if (mode === 'dance') {
        this.inviteNearbyCheerers(comp, (comp.x + partner.x) * 0.5, partner.id);
      }
      return true;
    }

    // 2. 若附近有用户手堆的活雪人，主动上前挥手贴贴或递小礼物！
    let bestPeer: CompanionPeerInfo | null = null;
    let bestPeerDist = Infinity;
    for (const peer of this.externalPeers) {
      if (peer.surface !== comp.surface || (peer.obstacleId ?? null) !== comp.obstacleId) continue;
      const d = Math.abs(peer.x - comp.x);
      if (d >= 36 && d <= 105 && d < bestPeerDist) {
        bestPeerDist = d;
        bestPeer = peer;
      }
    }
    if (bestPeer && Math.random() <= probability * 0.85) {
      const mode: 'greet' | 'share-gift' = Math.random() < 0.55 ? 'greet' : 'share-gift';
      comp.bellySliding = false;
      comp.rollingBall = null;
      comp.state = mode;
      comp.stateElapsed = 0;
      comp.stateTimer = randRange(2.1, 2.8);
      comp.socialPartnerId = null;
      comp.socialExternalX = bestPeer.x;
      comp.socialExchanged = false;
      comp.socialProp = Math.random() < 0.5 ? 'gift' : 'candy-cane';
      comp.facing = bestPeer.x >= comp.x ? 1 : -1;
      return true;
    }

    return false;
  }

  private inviteNearbyCheerers(source: CompanionEntity, focusX: number, excludeId?: string): void {
    let invited = 0;
    for (const other of this.companions) {
      if (invited >= 2) break;
      if (other.id === source.id || other.id === excludeId) continue;
      if (other.surface !== source.surface || other.obstacleId !== source.obstacleId) continue;
      if (other.state !== 'walk' && other.state !== 'idle') continue;
      if (Math.abs(other.x - focusX) <= 190) {
        other.bellySliding = false;
        other.state = 'cheer';
        other.stateElapsed = 0;
        other.stateTimer = randRange(1.6, 2.4);
        other.facing = focusX >= other.x ? 1 : -1;
        invited++;
      }
    }
  }

  /** 从底部雪层架起一根真实连接 groundY → windowBottomY 的彩灯小梯子，稳步爬上软件窗口底边！ */
  private startLowWindowLadderClimb(
    comp: CompanionEntity,
    chosen: ObstacleRect,
    heightmap: SnowHeightmap
  ): boolean {
    const span = this.getWindowBottomBoundsX(chosen);
    if (span.maxX - span.minX < 28) return false;

    const bottomX = clamp(comp.x, span.minX, span.maxX);
    if (this.isLowWindowClimbPointOccluded(chosen, bottomX)) return false;
    const gap = this.getLowWindowGapAtX(chosen, bottomX, heightmap);
    if (gap < LOW_WINDOW_MIN_GAP || gap > LOW_WINDOW_MAX_GAP) return false;

    const bottomY = this.getGroundSurfaceY(heightmap, bottomX);
    const topY = chosen.y + chosen.height;
    const tiltDir: 1 | -1 = bottomX < chosen.x + chosen.width * 0.5 ? 1 : -1;
    const topX = clamp(bottomX + tiltDir * 8, span.minX, span.maxX);
    const targetOffsetX = clamp(topX - chosen.x, WINDOW_EDGE_MARGIN, Math.max(WINDOW_EDGE_MARGIN + 8, chosen.width - WINDOW_EDGE_MARGIN));
    const leanOffsetX = topX - bottomX;
    const duration = clamp(0.85 + gap / 68, 0.95, 2.85);

    this.releaseAllPartners(comp);
    comp.rollingBall = null;
    comp.bellySliding = false;
    comp.climbApproachObstacleId = null;
    comp.climbApproachX = null;
    comp.state = 'climb-ladder';
    comp.stateElapsed = 0;
    comp.stateTimer = duration + 0.5;
    comp.climbCooldown = randRange(12, 20);
    comp.facing = tiltDir;
    comp.ladder = {
      target: 'window-bottom',
      direction: 'up',
      targetObstacleId: chosen.id,
      bottomX,
      bottomY,
      topX,
      topY,
      targetOffsetX,
      leanOffsetX,
      progress: 0,
      duration,
    };
    comp.x = bottomX;
    comp.y = bottomY;
    return true;
  }

  /** 从低窗底边架梯滑回/爬回底部雪层 */
  private startLowWindowLadderDescend(
    comp: CompanionEntity,
    obs: ObstacleRect,
    heightmap: SnowHeightmap
  ): void {
    const span = this.getWindowBottomBoundsX(obs);
    const topX = clamp(comp.x, span.minX, span.maxX);
    const topY = obs.y + obs.height;
    const tiltDir: 1 | -1 = topX < obs.x + obs.width * 0.5 ? 1 : -1;
    const bottomX = clamp(topX - tiltDir * 8, span.minX, span.maxX);
    const bottomY = this.getGroundSurfaceY(heightmap, bottomX);
    const gap = Math.max(10, bottomY - topY);
    const targetOffsetX = clamp(topX - obs.x, WINDOW_EDGE_MARGIN, Math.max(WINDOW_EDGE_MARGIN + 8, obs.width - WINDOW_EDGE_MARGIN));
    const duration = clamp(0.75 + gap / 82, 0.85, 2.3);

    this.releaseAllPartners(comp);
    comp.state = 'climb-ladder';
    comp.stateElapsed = 0;
    comp.stateTimer = duration + 0.5;
    comp.climbCooldown = randRange(12, 20);
    comp.facing = tiltDir;
    comp.ladder = {
      target: 'window-bottom',
      direction: 'down',
      targetObstacleId: obs.id,
      bottomX,
      bottomY,
      topX,
      topY,
      targetOffsetX,
      leanOffsetX: topX - bottomX,
      progress: 0,
      duration,
    };
    comp.x = topX;
    comp.y = topY;
  }

  private updateClimbLadder(
    comp: CompanionEntity,
    dt: number,
    heightmap: SnowHeightmap,
    windowMap: Map<string, ObstacleRect>,
    sound?: CompanionSoundLike
  ): void {
    const lad = comp.ladder;
    if (!lad) {
      comp.state = 'walk';
      comp.stateTimer = 2.5;
      return;
    }

    const obs = lad.targetObstacleId ? windowMap.get(lad.targetObstacleId) : undefined;
    if (!obs || this.isMaximizedOrTopPinned(obs)) {
      this.detachWindowToFall(comp, -70);
      return;
    }

    const span = this.getWindowBottomBoundsX(obs);
    lad.targetOffsetX = clamp(
      lad.targetOffsetX,
      WINDOW_EDGE_MARGIN,
      Math.max(WINDOW_EDGE_MARGIN + 8, obs.width - WINDOW_EDGE_MARGIN)
    );
    lad.topX = clamp(obs.x + lad.targetOffsetX, span.minX, span.maxX);
    lad.topY = obs.y + obs.height;
    lad.bottomX = clamp(lad.topX - lad.leanOffsetX, 24, this.width - 24);
    lad.bottomY = this.getGroundSurfaceY(heightmap, lad.bottomX);

    const liveGap = heightmap.getSurfaceY(clamp(lad.bottomX, 0, this.width)) - lad.topY;
    if (liveGap > WINDOW_BOTTOM_DETACH_GAP) {
      // 攀爬中途窗口被大幅拖高超过 200px -> 安全跳落回底雪
      comp.ignoredObstacleId = obs.id;
      comp.ignoreObstacleTimer = 1.2;
      this.detachWindowToFall(comp, -70);
      return;
    }

    lad.progress = Math.min(1, lad.progress + dt / lad.duration);
    comp.walkPhase += dt * 11.5;

    if (lad.direction === 'up') {
      comp.x = lerp(lad.bottomX, lad.topX, lad.progress);
      comp.y = lerp(lad.bottomY, lad.topY, lad.progress);
    } else {
      comp.x = lerp(lad.topX, lad.bottomX, lad.progress);
      comp.y = lerp(lad.topY, lad.bottomY, lad.progress);
    }

    if (lad.progress >= 1) {
      if (lad.direction === 'up' && lad.targetObstacleId) {
        comp.surface = 'window-bottom';
        comp.obstacleId = lad.targetObstacleId;
        comp.windowOffsetX = lad.targetOffsetX;
        comp.windowStayAge = 0;
        comp.x = lad.topX;
        comp.y = lad.topY;
      } else {
        comp.surface = 'ground';
        comp.obstacleId = null;
        comp.x = lad.bottomX;
        comp.y = lad.bottomY;
        comp.xRatio = comp.x / Math.max(1, this.width);
      }
      comp.ladder = null;
      comp.state = 'celebrate';
      comp.stateTimer = 0.95;
      comp.stateElapsed = 0;
      comp.hopVelocity = 132;
      comp.squashX = 0.88;
      comp.squashY = 1.16;
      const layer = this.isWindowLayerCompanion(comp) ? 'window' : 'ground';
      this.spawnParticles('star', layer, comp.x, comp.y - 26, 4);
      this.spawnParticles('snow', layer, comp.x, comp.y - 2, 6);
      sound?.playBell?.(0.28, 1.35);
    }
  }

  private tryStartSnowballFight(comp: CompanionEntity, probability: number): boolean {
    if (comp.fightCooldown > 0) return false;
    const activeFighters = this.companions.filter((c) => c.state === 'snowball-fight').length;
    if (activeFighters >= 4) return false;

    // 1. 优先寻找同表面附近伙伴
    let candidate: CompanionEntity | null = null;
    let bestDist = Infinity;
    for (const other of this.companions) {
      if (other.id === comp.id) continue;
      if (other.surface !== comp.surface || other.obstacleId !== comp.obstacleId) continue;
      if (other.state !== 'walk' && other.state !== 'idle') continue;
      if (other.fightCooldown > 0 || other.fightPartnerId) continue;

      const dist = Math.abs(other.x - comp.x);
      if (dist >= 72 && dist <= 260 && dist < bestDist) {
        bestDist = dist;
        candidate = other;
      }
    }

    if (candidate && Math.random() <= probability) {
      comp.bellySliding = false;
      candidate.bellySliding = false;
      comp.rollingBall = null;
      candidate.rollingBall = null;

      comp.state = 'snowball-fight';
      comp.stateElapsed = 0;
      comp.stateTimer = randRange(2.8, 4.0);
      comp.fightPartnerId = candidate.id;
      comp.fightExternalPeerId = null;
      comp.fightThrowsLeft = 2;
      comp.fightThrowCooldown = 0.55;
      comp.fightWindup = 0;
      comp.facing = candidate.x >= comp.x ? 1 : -1;

      candidate.state = 'snowball-fight';
      candidate.stateElapsed = 0;
      candidate.stateTimer = comp.stateTimer + 0.25;
      candidate.fightPartnerId = comp.id;
      candidate.fightExternalPeerId = null;
      candidate.fightThrowsLeft = 2;
      candidate.fightThrowCooldown = 1.05;
      candidate.fightWindup = 0;
      candidate.facing = comp.x >= candidate.x ? 1 : -1;

      return true;
    }

    // 2. 跨系统打雪仗：向附近的用户手堆活雪人扔雪球！
    let bestExt: CompanionPeerInfo | null = null;
    let bestExtDist = Infinity;
    for (const peer of this.externalPeers) {
      if (peer.surface !== comp.surface || (peer.obstacleId ?? null) !== comp.obstacleId) continue;
      const d = Math.abs(peer.x - comp.x);
      if (d >= 72 && d <= 265 && d < bestExtDist) {
        bestExtDist = d;
        bestExt = peer;
      }
    }

    if (bestExt && Math.random() <= probability) {
      comp.bellySliding = false;
      comp.rollingBall = null;
      comp.state = 'snowball-fight';
      comp.stateElapsed = 0;
      comp.stateTimer = randRange(2.6, 3.6);
      comp.fightPartnerId = null;
      comp.fightExternalPeerId = bestExt.id;
      comp.fightThrowsLeft = 2;
      comp.fightThrowCooldown = 0.55;
      comp.fightWindup = 0;
      comp.facing = bestExt.x >= comp.x ? 1 : -1;
      return true;
    }

    return false;
  }

  private throwSnowballAtTarget(
    thrower: CompanionEntity,
    targetId: string,
    targetFootX: number,
    targetFootY: number,
    targetExternal: boolean,
    sound?: CompanionSoundLike
  ): void {
    const startX = thrower.x + thrower.facing * 12;
    const startY = thrower.y - 22;
    const targetX = targetFootX + randRange(-8, 8);
    const targetY = targetFootY - 20;

    const dx = targetX - startX;
    const dy = targetY - startY;
    const flightTime = clamp(Math.abs(dx) / 210, 0.42, 0.88);
    const vx = dx / flightTime;
    const vy = (dy - 0.5 * GRAVITY_SNOWBALL * flightTime * flightTime) / flightTime;

    const layer = this.isWindowLayerCompanion(thrower) ? 'window' : 'ground';
    this.flyingSnowballs.push({
      id: `sb-${this.nextIdSeq++}`,
      x: startX,
      y: startY,
      vx,
      vy,
      radius: 4.8,
      throwerId: thrower.id,
      targetId,
      targetExternal,
      layer,
      obstacleId: thrower.obstacleId,
      age: 0,
      maxAge: flightTime + 0.55,
      trail: [{ x: startX, y: startY }],
    });

    this.playSnowballThrowSound(sound);
  }

  /**
   * 伙伴滚雪球并叠雪人完成：彻底取消第二套简陋迷你雪人，
   * 统一触发 `onBuildUnifiedSnowman` 回调交由 `SnowmanSystem.spawnLiveSnowmanAt` 生成全桌面唯一材质雪人！
   */
  private commitUnifiedSnowman(
    comp: CompanionEntity,
    activeWindow: ObstacleRect | null,
    heightmap: SnowHeightmap,
    sound?: CompanionSoundLike,
    onBuildUnifiedSnowman?: (req: UnifiedSnowmanBuildRequest) => void
  ): void {
    const surface: 'ground' | 'window' = comp.surface === 'window' && activeWindow ? 'window' : 'ground';
    const bx = comp.buildX;
    const by =
      surface === 'window' && activeWindow
        ? this.getWindowSurfaceY(activeWindow, bx)
        : this.getGroundSurfaceY(heightmap, bx);

    const cb = onBuildUnifiedSnowman ?? this.onBuildUnifiedSnowman;
    cb?.({
      x: bx,
      y: by,
      surface,
      obstacleId: surface === 'window' && activeWindow ? activeWindow.id : undefined,
    });

    this.playChirpOrPop(sound, 'build');
  }

  private updateFlyingSnowballs(
    dt: number,
    heightmap: SnowHeightmap,
    windowMap: Map<string, ObstacleRect>,
    windStrength: number,
    sound?: CompanionSoundLike
  ): void {
    for (let i = this.flyingSnowballs.length - 1; i >= 0; i--) {
      const sb = this.flyingSnowballs[i];
      sb.age += dt;
      sb.vx += clamp(windStrength * 0.2, -24, 24) * dt;
      sb.vy += GRAVITY_SNOWBALL * dt;
      sb.x += sb.vx * dt;
      sb.y += sb.vy * dt;

      sb.trail.push({ x: sb.x, y: sb.y });
      if (sb.trail.length > 7) {
        sb.trail.shift();
      }

      let hit = false;

      // 1. 检测命中外部活雪人
      if (sb.targetExternal) {
        for (const peer of this.externalPeers) {
          const peerLayer = peer.surface === 'window' ? 'window' : 'ground';
          if (peerLayer !== sb.layer) continue;
          const cx = peer.x;
          const cy = peer.y - 24;
          if (Math.hypot(sb.x - cx, sb.y - cy) <= 24) {
            hit = true;
            this.spawnParticles('snow', sb.layer, sb.x, sb.y, 12, sb.obstacleId);
            this.spawnParticles('star', sb.layer, cx, cy - 12, 3, sb.obstacleId);
            this.pendingExternalHits.push({ targetId: peer.id, x: sb.x, y: sb.y, layer: sb.layer });
            this.playSnowballHitSound(sound);
            break;
          }
        }
      }

      // 2. 检测命中内部伙伴
      if (!hit) {
        for (const comp of this.companions) {
          if (comp.id === sb.throwerId && sb.age < 0.25) continue;
          const compLayer = this.isWindowLayerCompanion(comp) ? 'window' : 'ground';
          if (compLayer !== sb.layer) continue;
          const cx = comp.x;
          const cy = comp.y - comp.hopOffset - 18;
          if (Math.hypot(sb.x - cx, sb.y - cy) <= 18) {
            hit = true;
            comp.hitReactTimer = 0.58;
            comp.hopVelocity = Math.max(comp.hopVelocity, 130);
            comp.squashX = 1.22;
            comp.squashY = 0.8;
            this.spawnParticles('snow', sb.layer, sb.x, sb.y, 12, sb.obstacleId);
            this.spawnParticles('star', sb.layer, cx, cy - 12, 4, sb.obstacleId);
            this.playSnowballHitSound(sound);
            break;
          }
        }
      }

      if (hit) {
        this.flyingSnowballs.splice(i, 1);
        continue;
      }

      let floorY = this.getGroundSurfaceY(heightmap, sb.x);
      if (sb.layer === 'window' && sb.obstacleId) {
        const obs = windowMap.get(sb.obstacleId);
        if (obs) {
          floorY = this.getWindowSurfaceY(obs, sb.x);
        }
      }

      if (sb.y >= floorY || sb.age >= sb.maxAge || sb.x < -30 || sb.x > this.width + 30) {
        this.spawnParticles('snow', sb.layer, sb.x, Math.min(sb.y, floorY), 8, sb.obstacleId);
        this.flyingSnowballs.splice(i, 1);
      }
    }
  }

  private spawnParticles(
    kind: 'snow' | 'star',
    layer: 'ground' | 'window',
    x: number,
    y: number,
    count: number,
    obstacleId?: string | null
  ): void {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) {
        this.particles.shift();
      }
      if (kind === 'snow') {
        const angle = randRange(-Math.PI * 0.92, -Math.PI * 0.08);
        const speed = randRange(26, 98);
        this.particles.push({
          kind: 'snow',
          layer,
          obstacleId: layer === 'window' ? (obstacleId ?? null) : null,
          x: x + randRange(-5, 5),
          y: y + randRange(-4, 4),
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: randRange(1.8, 3.6),
          age: 0,
          maxAge: randRange(0.45, 0.85),
          color: '#ffffff',
          rotation: 0,
          vr: 0,
        });
      } else {
        const angle = randRange(0, Math.PI * 2);
        const speed = randRange(20, 62);
        this.particles.push({
          kind: 'star',
          layer,
          obstacleId: layer === 'window' ? (obstacleId ?? null) : null,
          x: x + randRange(-6, 6),
          y: y + randRange(-6, 6),
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 18,
          size: randRange(3.6, 5.8),
          age: 0,
          maxAge: randRange(0.65, 1.1),
          color: Math.random() < 0.5 ? '#ffe066' : '#fff3b0',
          rotation: randRange(0, Math.PI),
          vr: randRange(-3, 3),
        });
      }
    }
  }

  private updateParticles(dt: number, windStrength: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.particles.splice(i, 1);
        continue;
      }
      if (p.kind === 'snow') {
        p.vx += clamp(windStrength * 0.25, -24, 24) * dt;
        p.vy += 240 * dt;
      } else {
        p.vy += 60 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.vr * dt;
    }
  }

  // ==================== 分层矢量渲染管线 ====================

  private renderLayer(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    layer: 'ground' | 'window'
  ): void {
    ctx.save();

    if (layer === 'window') {
      // 多软件窗口堆叠防穿模：严格按有效 Z-order 从底到顶分组，并逐窗用 evenodd 挖空所有上层软件窗口！
      const obsList = this.lastObstacles;
      const orderedWins = sortWindowsBackToFront(obsList);
      const winIdSet = new Set(orderedWins.map((w) => w.id));

      let draggedToDraw: CompanionEntity | null = null;
      const drawnLadders = new Set<string>();
      const drawnPreviews = new Set<string>();
      const drawnCompanions = new Set<string>();
      const drawnSnowballs = new Set<string>();
      const drawnParticles = new Set<CompanionParticle>();

      for (const win of orderedWins) {
        const winId = win.id;
        const winLadders: CompanionEntity[] = [];
        const winPreviews: CompanionEntity[] = [];
        const winCompanions: CompanionEntity[] = [];
        const winBalls: FlyingSnowball[] = [];
        const winParts: CompanionParticle[] = [];

        for (const c of this.companions) {
          if (c.state === 'climb-ladder' && c.ladder && c.ladder.target === 'window-bottom') {
            if (c.ladder.targetObstacleId === winId) {
              winLadders.push(c);
            }
          }
          if (!this.isWindowLayerCompanion(c)) continue;
          const cWinId = this.getCompanionWindowId(c);
          if (cWinId !== winId) continue;
          if (c.state === 'build-snowman') {
            winPreviews.push(c);
          }
          if (c.state === 'dragged') {
            draggedToDraw = c;
          } else {
            winCompanions.push(c);
          }
        }
        for (const sb of this.flyingSnowballs) {
          if (sb.layer === 'window' && sb.obstacleId === winId) {
            winBalls.push(sb);
          }
        }
        for (const p of this.particles) {
          if (p.layer === 'window' && p.obstacleId === winId) {
            winParts.push(p);
          }
        }

        if (
          winLadders.length === 0 &&
          winPreviews.length === 0 &&
          winCompanions.length === 0 &&
          winBalls.length === 0 &&
          winParts.length === 0
        ) {
          continue;
        }

        withWindowOcclusionClip(ctx, this.width, this.height, winId, obsList, () => {
          for (const c of winLadders) {
            if (c.ladder) this.drawFestiveLadder(ctx, c.ladder, timeSec);
            drawnLadders.add(c.id);
          }
          for (const c of winPreviews) {
            this.drawBuildingSnowmanPreview(ctx, c);
            drawnPreviews.add(c.id);
          }
          for (const c of winCompanions) {
            this.drawCompanionWithAccessories(ctx, c, timeSec);
            drawnCompanions.add(c.id);
          }
          for (const sb of winBalls) {
            this.drawFlyingSnowball(ctx, sb);
            drawnSnowballs.add(sb.id);
          }
          for (const p of winParts) {
            this.drawSingleParticle(ctx, p);
            drawnParticles.add(p);
          }
        });
      }

      // 兜底绘制无有效窗口归属的过渡帧窗口层元素（如刚关闭窗口瞬间未散尽的粒子）
      for (const c of this.companions) {
        if (
          c.state === 'climb-ladder' &&
          c.ladder &&
          c.ladder.target === 'window-bottom' &&
          !drawnLadders.has(c.id)
        ) {
          this.drawFestiveLadder(ctx, c.ladder, timeSec);
        }
        if (!this.isWindowLayerCompanion(c)) continue;
        if (c.state === 'build-snowman' && !drawnPreviews.has(c.id)) {
          this.drawBuildingSnowmanPreview(ctx, c);
        }
        if (c.state === 'dragged') {
          draggedToDraw = c;
          continue;
        }
        if (!drawnCompanions.has(c.id)) {
          const cWinId = this.getCompanionWindowId(c);
          if (!cWinId || !winIdSet.has(cWinId)) {
            this.drawCompanionWithAccessories(ctx, c, timeSec);
          }
        }
      }
      if (draggedToDraw) {
        this.drawCompanionWithAccessories(ctx, draggedToDraw, timeSec);
      }
      for (const sb of this.flyingSnowballs) {
        if (sb.layer === 'window' && !drawnSnowballs.has(sb.id)) {
          this.drawFlyingSnowball(ctx, sb);
        }
      }
      for (const p of this.particles) {
        if (p.layer === 'window' && !drawnParticles.has(p)) {
          this.drawSingleParticle(ctx, p);
        }
      }

      ctx.restore();
      return;
    }

    // 1. 地面层梯子（预留）
    for (const c of this.companions) {
      if (c.state !== 'climb-ladder' || !c.ladder) continue;
      const ladLayer: 'ground' | 'window' = c.ladder.target === 'window-bottom' ? 'window' : 'ground';
      if (ladLayer !== layer) continue;
      this.drawFestiveLadder(ctx, c.ladder, timeSec);
    }

    // 2. 正在叠堆中的纯白三球雪人过程预览（完成后交由 SnowmanSystem 生成唯一统一活雪人）
    for (const c of this.companions) {
      if (c.state !== 'build-snowman') continue;
      const cLayer = this.isWindowLayerCompanion(c) ? 'window' : 'ground';
      if (cLayer !== layer) continue;
      this.drawBuildingSnowmanPreview(ctx, c);
    }

    // 3. 5 位非雪人圣诞伙伴主体与推滚雪球（拖拽中的伙伴置顶渲染；严禁绘制任何头顶情绪气泡！）
    let draggedToDraw: CompanionEntity | null = null;
    for (const c of this.companions) {
      const cLayer = this.isWindowLayerCompanion(c) ? 'window' : 'ground';
      if (cLayer !== layer) continue;
      if (c.state === 'dragged') {
        draggedToDraw = c;
        continue;
      }
      this.drawCompanionWithAccessories(ctx, c, timeSec);
    }
    if (draggedToDraw) {
      this.drawCompanionWithAccessories(ctx, draggedToDraw, timeSec);
    }

    // 4. 抛物线飞行雪球
    for (const sb of this.flyingSnowballs) {
      if (sb.layer !== layer) continue;
      this.drawFlyingSnowball(ctx, sb);
    }

    // 5. 细腻雪花与庆祝微光星芒粒子
    this.drawParticles(ctx, layer);

    ctx.restore();
  }

  private drawCompanionWithAccessories(
    ctx: CanvasRenderingContext2D,
    comp: CompanionEntity,
    timeSec: number
  ): void {
    const drawY = comp.y - comp.hopOffset;
    const lighting = getSharedSceneLighting();
    const localKeyDir = clamp(lighting.keyLightDirX * comp.facing, -0.85, 0.85);
    const warmStrength = clamp(
      lighting.warmLightIntensity * lighting.liveFlicker * 0.36 + lighting.userWarmthBoost * 0.22,
      0.16,
      0.56
    );

    // 悬停/拖拽柔和光学暖金光环
    if (comp.hoverAmount > 0.02) {
      const glowY = drawY - this.getCompanionHalfHeight(comp.kind) * 1.06;
      drawOpticalGlow(ctx, comp.x, glowY, 34 + comp.hoverAmount * 8, '#ffe08a', 0.42 * comp.hoverAmount, false);
    }

    // 2.5D 双层真实雪面接触阴影（外层冰蓝环境影 + 紧贴脚底的深色接触 AO 核，随离地高度自然缩小淡出！）
    if (comp.state !== 'climb-ladder' && comp.state !== 'dragged') {
      const isAirJump = comp.state === 'plow-jump';
      const shadowY =
        comp.state === 'plow-pushed' || isAirJump
          ? comp.plowPushBaseGroundY + 1.2
          : comp.y + 1.2;
      const liftHeight =
        comp.state === 'plow-pushed' || isAirJump
          ? Math.max(0, shadowY - drawY)
          : comp.surface === 'air'
            ? 38
            : comp.hopOffset;
      const hopFade = clamp(1 - liftHeight / 62, 0.14, 1);
      const baseRx = (comp.bellySliding ? 20 : comp.state === 'nap' ? 16.5 : 14.2) * hopFade * comp.popScale;
      const baseRy = 4.2 * hopFade * comp.popScale;
      const [sr, sg, sb] = lighting.shadowTintRgb;

      if (comp.surface !== 'air' || isAirJump) {
        ctx.save();
        // 外层柔和环境闭塞影
        const outerRx = baseRx * 1.38;
        const outerGrad = ctx.createRadialGradient(comp.x, shadowY, 1, comp.x, shadowY, outerRx);
        outerGrad.addColorStop(
          0,
          comp.surface === 'window-bottom'
            ? `rgba(42, 68, 112, ${(0.34 * hopFade * comp.popScale).toFixed(3)})`
            : `rgba(${sr}, ${Math.min(126, sg + 22)}, ${Math.min(176, sb + 46)}, ${(0.34 * hopFade * comp.popScale).toFixed(3)})`
        );
        outerGrad.addColorStop(0.58, `rgba(108, 146, 196, ${(0.14 * hopFade * comp.popScale).toFixed(3)})`);
        outerGrad.addColorStop(1, 'rgba(108, 146, 196, 0)');
        ctx.fillStyle = outerGrad;
        ctx.beginPath();
        ctx.ellipse(comp.x, shadowY + 0.5, outerRx, baseRy * 1.32, 0, 0, Math.PI * 2);
        ctx.fill();

        // 紧贴脚底的高密度接触 AO 核心影（彻底消除贴纸浮空感！）
        const coreRx = baseRx * 0.8;
        const coreGrad = ctx.createRadialGradient(comp.x, shadowY - 0.3, 0.5, comp.x, shadowY - 0.3, coreRx);
        coreGrad.addColorStop(0, `rgba(22, 38, 70, ${(0.44 * hopFade * comp.popScale).toFixed(3)})`);
        coreGrad.addColorStop(0.65, `rgba(46, 72, 114, ${(0.18 * hopFade * comp.popScale).toFixed(3)})`);
        coreGrad.addColorStop(1, 'rgba(46, 72, 114, 0)');
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.ellipse(comp.x, shadowY - 0.2, coreRx, baseRy * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 主角色 2.5D 微缩手办矢量帧动画
    ctx.save();
    const isNapping = comp.state === 'nap';
    const breathAmp = isNapping ? 0.044 : 0.026;
    const breathScaleY = (isNapping ? 0.88 : 1) + Math.sin(comp.breathPhase) * breathAmp;
    const breathScaleX = (isNapping ? 1.12 : 1) - Math.sin(comp.breathPhase) * (breathAmp * 0.65);
    const isWalking = (comp.state === 'walk' && !comp.bellySliding) || comp.state === 'admire-tree';
    const walkSin = Math.abs(Math.sin(comp.walkPhase));
    const walkBob = isWalking
      ? walkSin * 2.4
      : comp.state === 'roll-snowball'
        ? walkSin * 1.5
        : 0;
    // 走路/弹跳细腻软体 squash & stretch 形变
    const strideStretchY = isWalking ? 1 + (walkSin - 0.5) * 0.055 : 1;
    const strideStretchX = isWalking ? 1 - (walkSin - 0.5) * 0.045 : 1;

    const waddleTilt =
      comp.state === 'walk' && !comp.bellySliding
        ? Math.sin(comp.walkPhase) * (comp.kind === 'penguin' ? 0.098 : 0.058)
        : comp.state === 'celebrate' || comp.state === 'dance' || comp.state === 'cheer'
          ? Math.sin(comp.walkPhase * 1.2) * 0.115
          : comp.state === 'greet'
            ? Math.sin(comp.stateElapsed * 6) * 0.095
            : comp.hitReactTimer > 0
              ? Math.sin(comp.hitReactTimer * 32) * 0.14
              : 0;

    const lookUpTilt =
      comp.state === 'admire-tree'
        ? -0.14 * comp.facing
        : comp.hoverAmount * clamp(comp.lookY * 0.14, -0.14, 0.08) * comp.facing;

    // 遇铲雪车高跃空翻时绕角色重心旋转！
    if (comp.state === 'plow-jump') {
      const halfH = this.getCompanionHalfHeight(comp.kind) * 1.08;
      ctx.translate(comp.x, drawY - halfH);
      ctx.rotate(comp.plowJumpAngle);
      ctx.translate(0, halfH);
    } else {
      ctx.translate(comp.x, drawY - walkBob);
      ctx.rotate(comp.dragTilt + waddleTilt + lookUpTilt + comp.spinAngle * 0.12);
    }

    const figurineScale = 1.08;
    const spinFlipScale = comp.spinAngle !== 0 ? Math.cos(comp.spinAngle) : 1;
    const facingScale =
      comp.facing *
      (Math.abs(spinFlipScale) < 0.25 ? (spinFlipScale >= 0 ? 0.25 : -0.25) : spinFlipScale);
    ctx.scale(
      facingScale * comp.squashX * breathScaleX * strideStretchX * comp.popScale * figurineScale,
      comp.squashY * breathScaleY * strideStretchY * comp.popScale * figurineScale
    );

    switch (comp.kind) {
      case 'penguin':
        this.drawPenguinCompanion(ctx, comp, timeSec, localKeyDir, warmStrength);
        break;
      case 'reindeer':
        this.drawReindeerCompanion(ctx, comp, timeSec, localKeyDir, warmStrength);
        break;
      case 'polar-bear':
        this.drawPolarBearCompanion(ctx, comp, timeSec, localKeyDir, warmStrength);
        break;
      case 'elf':
        this.drawElfCompanion(ctx, comp, timeSec, localKeyDir, warmStrength);
        break;
      case 'gingerbread':
        this.drawGingerbreadCompanion(ctx, comp, timeSec, localKeyDir, warmStrength);
        break;
    }

    // 打雪仗蓄力时手里捧着一颗 2.5D 立体纯白小雪球
    if (comp.state === 'snowball-fight' && comp.fightWindup > 0.05) {
      const holdX = 10 - comp.fightWindup * 6;
      const holdY = -18 - comp.fightWindup * 6;
      this.drawShadedSnowball(ctx, holdX, holdY, 4.6);
    }

    // 互相递小礼物 / 分享拐杖糖时手里捧着的 2.5D 立体微缩道具！
    if (comp.state === 'share-gift') {
      const reach = Math.sin(clamp(comp.stateElapsed / 1.4, 0, 1) * Math.PI) * 4.5;
      const propX = 11.8 + reach;
      const propY = -17.5;
      if (comp.socialProp === 'gift') {
        ctx.save();
        ctx.translate(propX, propY);
        const boxG = ctx.createLinearGradient(-4.6, -4.4, 4.8, 4.2);
        boxG.addColorStop(0, '#ff6464');
        boxG.addColorStop(0.55, '#dc2626');
        boxG.addColorStop(1, '#8c141c');
        ctx.fillStyle = boxG;
        traceRoundedRect(ctx, -4.6, -4.4, 9.2, 8.4, 1.8);
        ctx.fill();
        const ribG = ctx.createLinearGradient(-4.6, -4.4, 4.6, 4.4);
        ribG.addColorStop(0, '#fff3b0');
        ribG.addColorStop(0.5, '#fbbf24');
        ribG.addColorStop(1, '#b45309');
        ctx.fillStyle = ribG;
        ctx.fillRect(-1.05, -4.4, 2.1, 8.4);
        ctx.fillRect(-4.6, -0.9, 9.2, 1.9);
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.ellipse(-1.8, -5.3, 2.0, 1.15, -0.35, 0, Math.PI * 2);
        ctx.ellipse(1.8, -5.3, 2.0, 1.15, 0.35, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.save();
        ctx.translate(propX, propY);
        ctx.strokeStyle = '#991b1b';
        ctx.lineWidth = 3.0;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0.4, 5.8);
        ctx.lineTo(0.4, -2.2);
        ctx.arc(-2.1, -2.2, 2.5, 0, Math.PI, true);
        ctx.stroke();
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(0, 5.5);
        ctx.lineTo(0, -2.5);
        ctx.arc(-2.5, -2.5, 2.5, 0, Math.PI, true);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(-1, 2.6);
        ctx.lineTo(1, 1.6);
        ctx.moveTo(-1, -0.4);
        ctx.lineTo(1, -1.4);
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();

    // 自主推滚中的 2.5D 立体渐变大雪球（带双层雪面接触影）
    if (comp.state === 'roll-snowball' && comp.rollingBall) {
      const b = comp.rollingBall;
      const bx = comp.x + comp.facing * (14 + b.radius);
      const by = comp.y - b.radius + 1.5;

      ctx.save();
      const sOuter = ctx.createRadialGradient(bx, comp.y + 1.2, 1, bx, comp.y + 1.2, b.radius * 1.22);
      sOuter.addColorStop(0, 'rgba(66, 102, 152, 0.34)');
      sOuter.addColorStop(0.65, 'rgba(116, 156, 202, 0.14)');
      sOuter.addColorStop(1, 'rgba(116, 156, 202, 0)');
      ctx.fillStyle = sOuter;
      ctx.beginPath();
      ctx.ellipse(bx, comp.y + 1.2, b.radius * 1.22, 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(28, 48, 82, 0.34)';
      ctx.beginPath();
      ctx.ellipse(bx, comp.y + 0.8, b.radius * 0.68, 2.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      this.drawShadedSnowball(ctx, bx, by, b.radius, b.angle);
    }
  }

  // ==================== 5 位 2.5D 电影微缩手办 / 软萌厚涂立体角色绘制 ====================

  /** 1. 2.5D 软绒立领围巾暖耳罩企鹅（远近肢体分层 + 球面绒光 + 织纹围巾 + 立体珊瑚喙） */
  private drawPenguinCompanion(
    ctx: CanvasRenderingContext2D,
    comp: CompanionEntity,
    _timeSec: number,
    keyDir: number,
    warmStrength: number
  ): void {
    const stride = Math.sin(comp.walkPhase);
    const isBlinking = comp.blinkDuration > 0 || comp.state === 'nap';
    const isSliding = comp.bellySliding && comp.state === 'walk';
    const knitPat = getKnitWoolPattern(ctx);
    const kx = keyDir * 3.8;

    ctx.save();
    if (isSliding) {
      ctx.translate(-10, -3.5);
      ctx.rotate(1.22);
    }

    const footL =
      comp.state === 'dragged' || comp.state === 'plow-pushed' || comp.state === 'climb-ladder'
        ? Math.sin(comp.walkPhase * 1.15) * 3.2
        : stride * 2.8;
    const footR = -footL;
    const flap =
      comp.state === 'dragged' ||
      comp.state === 'celebrate' ||
      comp.state === 'greet' ||
      comp.state === 'cheer' ||
      comp.state === 'dance' ||
      comp.state === 'plow-pushed' ||
      comp.state === 'climb-ladder'
        ? Math.sin(comp.walkPhase * 1.2) * 0.52 - 0.32
        : isSliding
          ? -0.75
          : stride * 0.25;

    // 1. 远侧脚蹼（压暗退后，营造 2.5D 空间纵深）
    this.draw3DPenguinFoot(ctx, -4.4 + footL * 0.5, -2.0 + Math.max(0, -footL * 0.3), 0.1, true);

    // 2. 远侧小翅膀（略暗退后）
    ctx.save();
    ctx.translate(-9.4, -18.5);
    ctx.rotate(0.32 + flap);
    const farWingG = ctx.createLinearGradient(-3, -2, 3, 9);
    farWingG.addColorStop(0, '#273a5e');
    farWingG.addColorStop(0.6, '#17253e');
    farWingG.addColorStop(1, '#0d1628');
    ctx.fillStyle = farWingG;
    ctx.beginPath();
    ctx.ellipse(0, 4.2, 3.3, 7.3, 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3. 近侧立体珊瑚橘圆脚蹼（带暖顶高光与暗底面）
    this.draw3DPenguinFoot(ctx, 4.8 + footR * 0.5, -1.9 + Math.max(0, -footR * 0.3), -0.08, false);

    // 4. 3D 球面绒黑蓝圆润企鹅身体（暖金受光 + 冷蓝夜空背光 Rim Light）
    const bodyGrad = ctx.createRadialGradient(kx - 1.5, -24.5, 1.8, 0, -16.5, 16.5);
    bodyGrad.addColorStop(0.0, '#4f6fa6');
    bodyGrad.addColorStop(0.35, '#334b76');
    bodyGrad.addColorStop(0.72, '#1c2c4a');
    bodyGrad.addColorStop(1.0, '#0f182c');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(0, -16.8, 12.4, 14.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 背光冷冰蓝柔和边缘光（Rim Light）
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, -16.8, 12.4, 14.8, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = 'rgba(176, 214, 255, 0.34)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.ellipse(-keyDir * 1.4, -17.8, 11.8, 14.0, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 暖金主光柔和侧受光层
    const warmWash = ctx.createRadialGradient(kx * 1.3 + 2, -25, 1, kx + 1, -21, 13);
    warmWash.addColorStop(0, `rgba(255, 224, 170, ${(warmStrength * 0.32).toFixed(3)})`);
    warmWash.addColorStop(1, 'rgba(255, 224, 170, 0)');
    ctx.fillStyle = warmWash;
    ctx.fillRect(-14, -34, 28, 34);
    ctx.restore();

    // 5. 立体奶油白凸肚皮（饱满球面渐变 + 顶部柔和暖光 + 底部冷蓝次表面过渡）
    const bellyGrad = ctx.createRadialGradient(2.2 + kx * 0.5, -17.8, 1.2, 2.2, -13.5, 11.4);
    bellyGrad.addColorStop(0.0, '#ffffff');
    bellyGrad.addColorStop(0.45, '#fdfeff');
    bellyGrad.addColorStop(0.78, '#e3effc');
    bellyGrad.addColorStop(1.0, '#b9d2ee');
    ctx.fillStyle = bellyGrad;
    ctx.beginPath();
    ctx.ellipse(2.2, -14.2, 8.5, 10.7, 0, 0, Math.PI * 2);
    ctx.fill();

    // 软绒心形白脸罩（细腻立体过渡，非平白圆块）
    const faceGrad = ctx.createRadialGradient(2.8 + kx * 0.3, -25.4, 1.0, 2.6, -24.0, 7.6);
    faceGrad.addColorStop(0.0, '#ffffff');
    faceGrad.addColorStop(0.68, '#f5faff');
    faceGrad.addColorStop(1.0, '#d2e4f8');
    ctx.fillStyle = faceGrad;
    ctx.beginPath();
    ctx.arc(0.4, -24.4, 5.3, 0, Math.PI * 2);
    ctx.arc(4.9, -24.4, 4.9, 0, Math.PI * 2);
    ctx.fill();

    // 6. 3D 织纹立体红围巾（含颈部/胸口 AO 投影 + 针织毛绒肌理 + 飘尾）
    this.draw3DPlushScarf(ctx, -19.2, 9.2, 3.8, '#e03131', '#8a1620', '#ff7a7a', '#fcd34d', stride, knitPat);

    // 7. 近侧立体翅膀（带肩窝接触投影 + 暖亮受光棱）
    ctx.save();
    ctx.fillStyle = 'rgba(12, 20, 38, 0.28)';
    ctx.beginPath();
    ctx.ellipse(9.2, -14.8, 3.2, 6.2, -0.22 - flap * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.translate(9.6, -18.2);
    ctx.rotate(-0.28 - flap);
    const nearWingG = ctx.createRadialGradient(-0.8, 1.5, 0.8, 0, 4.2, 7.6);
    nearWingG.addColorStop(0, '#49689c');
    nearWingG.addColorStop(0.55, '#273b60');
    nearWingG.addColorStop(1, '#142038');
    ctx.fillStyle = nearWingG;
    ctx.beginPath();
    ctx.ellipse(0, 3.9, 3.0, 6.7, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(202, 228, 255, 0.35)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.arc(0.4, 3.8, 5.2, -0.8, 0.8);
    ctx.stroke();
    ctx.restore();

    // 8. 双高光灵动黑宝石眼 + 柔光径向腮红
    const eyeOffX = comp.lookX * 0.9 * comp.facing;
    const eyeOffY = comp.lookY * 0.7;
    this.drawGlossyEyes(ctx, 0.3 + eyeOffX, -24.8 + eyeOffY, 5.6 + eyeOffX, -24.8 + eyeOffY, isBlinking, 1.65, keyDir);
    const blushA = comp.shyBlushTimer > 0 ? 0.72 : 0.44;
    this.drawSoftBlush(ctx, -1.6, -22.5, 2.5, 1.5, blushA);
    this.drawSoftBlush(ctx, 7.4, -22.5, 2.3, 1.4, blushA);

    // 9. 立体光泽珊瑚橘圆锥小嘴（带脸颊投影 + 上脊高光 + 下唇暗面）
    ctx.fillStyle = 'rgba(104, 72, 62, 0.24)';
    ctx.beginPath();
    ctx.ellipse(4.6, -20.8, 2.9, 1.25, 0.08, 0, Math.PI * 2);
    ctx.fill();
    const beakG = ctx.createLinearGradient(2.4, -24.0, 6.2, -20.4);
    beakG.addColorStop(0.0, '#ffd480');
    beakG.addColorStop(0.35, '#ff942e');
    beakG.addColorStop(0.8, '#e05818');
    beakG.addColorStop(1.0, '#a6380a');
    ctx.fillStyle = beakG;
    ctx.beginPath();
    ctx.moveTo(2.1, -23.7);
    ctx.quadraticCurveTo(5.8, -23.4, 8.3, -22.1);
    ctx.quadraticCurveTo(5.6, -20.4, 2.4, -20.7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 248, 224, 0.76)';
    ctx.beginPath();
    ctx.ellipse(4.3, -22.8, 1.45, 0.55, 0.16, 0, Math.PI * 2);
    ctx.fill();

    // 10. 立体毛绒双耳罩（头顶接触投影 + 高光红漆头箍 + 多簇蓬松毛绒耳包）
    ctx.strokeStyle = 'rgba(18, 24, 42, 0.34)';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.arc(0.4, -23.9, 10.6, Math.PI * 1.1, Math.PI * 1.92);
    ctx.stroke();

    const bandG = ctx.createLinearGradient(-10, -35, 10, -25);
    bandG.addColorStop(0, '#ff6b6b');
    bandG.addColorStop(0.5, '#dc2626');
    bandG.addColorStop(1, '#88131d');
    ctx.strokeStyle = bandG;
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0.4, -24.6, 10.8, Math.PI * 1.07, Math.PI * 1.94);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 232, 220, 0.55)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(0.4, -25.1, 11.0, Math.PI * 1.24, Math.PI * 1.72);
    ctx.stroke();

    for (const [mx, isFar] of [
      [-9.6, true],
      [9.9, false],
    ] as const) {
      // 耳包压在头侧的 AO 投影
      ctx.fillStyle = 'rgba(16, 24, 44, 0.28)';
      ctx.beginPath();
      ctx.arc(mx + (isFar ? 1.2 : -1.1), -24.1, 4.1, 0, Math.PI * 2);
      ctx.fill();
      // 外圈奶油白绒毛边
      ctx.fillStyle = isFar ? '#d4e2f2' : '#fff6ee';
      for (let k = 0; k < 5; k++) {
        const ang = (k / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(mx + Math.cos(ang) * 1.6, -24.6 + Math.sin(ang) * 1.8, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // 立体球面红绒耳罩芯
      const muffG = ctx.createRadialGradient(mx - 1.2, -26.0, 0.5, mx, -24.6, 4.2);
      muffG.addColorStop(0, isFar ? '#f87171' : '#ff9ca0');
      muffG.addColorStop(0.45, isFar ? '#c81e2b' : '#ef3842');
      muffG.addColorStop(1, '#78101c');
      ctx.fillStyle = muffG;
      ctx.beginPath();
      ctx.arc(mx, -24.6, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private draw3DPenguinFoot(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rot: number,
    isFar: boolean
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    const fg = ctx.createLinearGradient(0, -2.5, 0, 2.5);
    if (isFar) {
      fg.addColorStop(0, '#eb8624');
      fg.addColorStop(0.65, '#c45b12');
      fg.addColorStop(1, '#7d3206');
    } else {
      fg.addColorStop(0, '#ffbe66');
      fg.addColorStop(0.45, '#ff8920');
      fg.addColorStop(1, '#b8480a');
    }
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.ellipse(0, 0, 4.8, 2.35, 0, 0, Math.PI * 2);
    ctx.fill();
    if (!isFar) {
      ctx.fillStyle = 'rgba(255, 244, 214, 0.52)';
      ctx.beginPath();
      ctx.ellipse(-0.6, -0.8, 2.2, 0.75, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 2. 2.5D 毛绒自发光红鼻子驯鹿（立体分叉木角 + 金属拉丝金铃 + 真实光学红鼻光晕！） */
  private drawReindeerCompanion(
    ctx: CanvasRenderingContext2D,
    comp: CompanionEntity,
    timeSec: number,
    keyDir: number,
    warmStrength: number
  ): void {
    const stride = Math.sin(comp.walkPhase);
    const isBlinking = comp.blinkDuration > 0 || comp.state === 'nap';
    const legSwing =
      comp.state === 'walk' ||
      comp.state === 'roll-snowball' ||
      comp.state === 'dragged' ||
      comp.state === 'dance' ||
      comp.state === 'admire-tree' ||
      comp.state === 'climb-ladder'
        ? stride * 3.4
        : 0;
    const brassPat = getBrushedBrassPattern(ctx);
    const kx = keyDir * 3.4;

    // 1. 蓬松立体奶油小尾巴
    const tailY = -13.6 + Math.sin(timeSec * 8 + comp.breathPhase) * 1.0;
    const tailG = ctx.createRadialGradient(-11.8, tailY - 1.0, 0.5, -11.2, tailY, 3.8);
    tailG.addColorStop(0, '#fff9ee');
    tailG.addColorStop(0.65, '#f0d8b6');
    tailG.addColorStop(1, '#ba9062');
    ctx.fillStyle = tailG;
    ctx.beginPath();
    ctx.ellipse(-11.2, tailY, 3.6, 2.5, -0.45, 0, Math.PI * 2);
    ctx.fill();

    // 2. 远侧双腿（深暖棕退后）+ 远侧小鹿角（纵深分离）
    const drawLeg = (lx: number, off: number, isFar: boolean) => {
      const fx = lx + off * 0.75;
      const lg = ctx.createLinearGradient(lx - 2, -11, fx + 2, -2);
      if (isFar) {
        lg.addColorStop(0, '#80471e');
        lg.addColorStop(1, '#572d10');
      } else {
        lg.addColorStop(0, '#d88e4c');
        lg.addColorStop(0.55, '#b6692e');
        lg.addColorStop(1, '#7c4118');
      }
      ctx.strokeStyle = lg;
      ctx.lineWidth = isFar ? 3.1 : 3.45;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(lx, -10.6);
      ctx.lineTo(fx, -2.1);
      ctx.stroke();
      // 立体圆润光泽小蹄
      const hoofG = ctx.createRadialGradient(fx - 0.5, -2.2, 0.3, fx, -1.5, 2.2);
      hoofG.addColorStop(0, isFar ? '#5a3a22' : '#734a2c');
      hoofG.addColorStop(1, '#261409');
      ctx.fillStyle = hoofG;
      ctx.beginPath();
      ctx.ellipse(fx + 0.3, -1.5, 2.15, 1.65, 0, 0, Math.PI * 2);
      ctx.fill();
    };

    drawLeg(-6.9, -legSwing, true);
    drawLeg(3.3, legSwing, true);

    // 远侧立体分叉木角
    this.draw3DAntler(ctx, 1.2, -31.0, -1, true);

    // 3. 饱满焦糖毛绒球面身躯（受光暖焦糖 → 饱和暗面 → 背光冷蓝缘）
    const bodyGrad = ctx.createRadialGradient(kx - 1.2, -16.8, 1.8, -0.5, -13.0, 12.6);
    bodyGrad.addColorStop(0.0, '#e8a463');
    bodyGrad.addColorStop(0.45, '#c4793c');
    bodyGrad.addColorStop(0.82, '#8d4d1f');
    bodyGrad.addColorStop(1.0, '#623010');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(-0.5, -13.4, 10.8, 7.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 柔白奶油绒胸毛（带上方项圈投影）
    const chestG = ctx.createRadialGradient(2.8, -12.6, 0.8, 2.4, -11.4, 6.2);
    chestG.addColorStop(0, '#fff7e8');
    chestG.addColorStop(0.65, '#f0d4ae');
    chestG.addColorStop(1, '#c69a6b');
    ctx.fillStyle = chestG;
    ctx.beginPath();
    ctx.ellipse(2.4, -11.4, 5.7, 3.8, 0.1, 0, Math.PI * 2);
    ctx.fill();

    // 4. 近侧双腿（带腿根投影）
    drawLeg(-4.1, legSwing, false);
    drawLeg(6.1, -legSwing, false);

    // 5. 立体皮质红项圈（含下缘投影 + 金属拉丝 3D 金铃铛）
    ctx.strokeStyle = 'rgba(48, 20, 10, 0.35)';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(2.1, -17.9);
    ctx.lineTo(9.4, -14.8);
    ctx.stroke();

    const colG = ctx.createLinearGradient(2, -19, 9.5, -15);
    colG.addColorStop(0, '#ff5c5c');
    colG.addColorStop(0.5, '#d6242b');
    colG.addColorStop(1, '#82101a');
    ctx.strokeStyle = colG;
    ctx.lineWidth = 3.3;
    ctx.beginPath();
    ctx.moveTo(2.0, -18.6);
    ctx.lineTo(9.4, -15.4);
    ctx.stroke();

    const bellSwing = Math.sin(comp.walkPhase) * 1.4;
    const bellX = 9.5 + bellSwing * 0.4;
    const bellY = -12.8;
    // 金铃铛球面金属渐变 + 暗槽 + 拉丝黄铜高光
    ctx.fillStyle = 'rgba(54, 28, 12, 0.32)';
    ctx.beginPath();
    ctx.arc(bellX + 0.3, bellY + 1.0, 3.3, 0, Math.PI * 2);
    ctx.fill();
    const bellG = ctx.createRadialGradient(bellX - 1.2, bellY - 1.3, 0.4, bellX, bellY, 3.6);
    bellG.addColorStop(0.0, '#fffce6');
    bellG.addColorStop(0.32, '#ffd859');
    bellG.addColorStop(0.75, '#d9911e');
    bellG.addColorStop(1.0, '#854d0c');
    ctx.fillStyle = bellG;
    ctx.beginPath();
    ctx.arc(bellX, bellY, 3.35, 0, Math.PI * 2);
    ctx.fill();
    if (brassPat) {
      ctx.save();
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = brassPat;
      ctx.beginPath();
      ctx.arc(bellX, bellY, 3.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.strokeStyle = '#693908';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(bellX - 1.8, bellY + 1.1);
    ctx.quadraticCurveTo(bellX, bellY + 2.0, bellX + 1.8, bellY + 1.1);
    ctx.stroke();
    ctx.fillStyle = '#fffef2';
    ctx.beginPath();
    ctx.arc(bellX - 1.1, bellY - 1.2, 0.9, 0, Math.PI * 2);
    ctx.fill();

    // 6. 近侧立体分叉木角 + 立体毛绒垂耳
    this.draw3DAntler(ctx, 6.2, -31.0, 1, false);

    ctx.save();
    ctx.translate(-2.0, -28.4);
    ctx.rotate(-0.4);
    const earG = ctx.createRadialGradient(-0.5, -0.8, 0.5, 0, 0, 4.2);
    earG.addColorStop(0, '#d48a48');
    earG.addColorStop(1, '#7c4119');
    ctx.fillStyle = earG;
    ctx.beginPath();
    ctx.ellipse(0, 0, 4.1, 2.35, 0, 0, Math.PI * 2);
    ctx.fill();
    const earInnerG = ctx.createRadialGradient(0.4, 0, 0.3, 0.2, 0, 2.4);
    earInnerG.addColorStop(0, '#ffd8c4');
    earInnerG.addColorStop(1, '#d18e76');
    ctx.fillStyle = earInnerG;
    ctx.beginPath();
    ctx.ellipse(0.2, 0.1, 2.25, 1.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 7. 3D 球面焦糖毛绒小头 + 颈部接触影 + 鼓嘟嘟立体奶油嘴吻
    ctx.fillStyle = 'rgba(54, 24, 10, 0.25)';
    ctx.beginPath();
    ctx.ellipse(4.5, -18.4, 5.5, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    const headGrad = ctx.createRadialGradient(3.2 + kx * 0.5, -28.2, 1.4, 4.5, -24.8, 9.6);
    headGrad.addColorStop(0.0, '#eda968');
    headGrad.addColorStop(0.48, '#c77c3e');
    headGrad.addColorStop(0.85, '#925122');
    headGrad.addColorStop(1.0, '#693412');
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(4.5, -25.4, 8.4, 7.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 嘴吻下微暗影 + 立体浅奶油鼓嘴吻
    ctx.fillStyle = 'rgba(72, 36, 14, 0.24)';
    ctx.beginPath();
    ctx.ellipse(9.8, -21.9, 4.3, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    const muzzleG = ctx.createRadialGradient(9.5, -24.2, 0.8, 9.8, -23.0, 4.9);
    muzzleG.addColorStop(0, '#fffaf0');
    muzzleG.addColorStop(0.62, '#f4d9b5');
    muzzleG.addColorStop(1, '#c89b6e');
    ctx.fillStyle = muzzleG;
    ctx.beginPath();
    ctx.ellipse(9.8, -23.1, 4.4, 3.35, 0, 0, Math.PI * 2);
    ctx.fill();

    // 双高光大眼 + 径向柔腮红
    const eyeOffX = comp.lookX * 0.9 * comp.facing;
    const eyeOffY = comp.lookY * 0.7;
    this.drawGlossyEyes(ctx, 2.7 + eyeOffX, -26.7 + eyeOffY, 7.9 + eyeOffX, -26.7 + eyeOffY, isBlinking, 1.6, keyDir);
    this.drawSoftBlush(ctx, 1.6, -24.0, 2.2, 1.35, comp.shyBlushTimer > 0 ? 0.68 : 0.4);

    // 8. 真实自发光琉璃红鼻子（光学加色暖红辉光照亮周围奶油绒毛 + 琉璃高光珠！）
    const pranceBoost = comp.reindeerPranceTimer > 0 ? 1.42 : 1.0;
    const glowPulse = (0.76 + 0.24 * Math.sin(timeSec * 5.2 + comp.breathPhase)) * pranceBoost;
    const glowR = (10.5 + warmStrength * 4) * pranceBoost;
    // 红鼻洒在嘴吻奶油绒毛上的暖红次表面微光
    const bounceLight = ctx.createRadialGradient(12.2, -23.4, 0.5, 11.4, -23.2, 6.8);
    bounceLight.addColorStop(0, `rgba(255, 72, 92, ${(0.42 * Math.min(1.2, glowPulse)).toFixed(3)})`);
    bounceLight.addColorStop(1, 'rgba(255, 72, 92, 0)');
    ctx.fillStyle = bounceLight;
    ctx.beginPath();
    ctx.arc(11.4, -23.2, 6.8, 0, Math.PI * 2);
    ctx.fill();

    drawOpticalGlow(ctx, 13.0, -23.6, glowR, '#ff334b', Math.min(0.95, 0.72 * glowPulse), comp.reindeerPranceTimer > 0);

    const noseG = ctx.createRadialGradient(12.1, -24.6, 0.35, 13.0, -23.6, 3.2);
    noseG.addColorStop(0.0, '#ffc4cc');
    noseG.addColorStop(0.28, '#ff2e45');
    noseG.addColorStop(0.78, '#c80c24');
    noseG.addColorStop(1.0, '#780412');
    ctx.fillStyle = noseG;
    ctx.beginPath();
    ctx.arc(13.0, -23.6, 2.95, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff5f7';
    ctx.beginPath();
    ctx.ellipse(12.0, -24.6, 1.05, 0.72, -0.45, 0, Math.PI * 2);
    ctx.fill();
  }

  private draw3DAntler(
    ctx: CanvasRenderingContext2D,
    baseX: number,
    baseY: number,
    side: -1 | 1,
    isFar: boolean
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const x1 = baseX + side * 3.4;
    const y1 = baseY - 8.8;
    const m1x = baseX + side * 1.7;
    const m1y = baseY - 4.2;
    const t1x = baseX + side * 6.2;
    const t1y = baseY - 5.4;
    const m2x = baseX + side * 2.5;
    const m2y = baseY - 6.3;
    const t2x = baseX + side * 0.2;
    const t2y = baseY - 9.4;

    const strokeBranches = () => {
      ctx.beginPath();
      ctx.moveTo(baseX, baseY);
      ctx.lineTo(x1, y1);
      ctx.moveTo(m1x, m1y);
      ctx.lineTo(t1x, t1y);
      ctx.moveTo(m2x, m2y);
      ctx.lineTo(t2x, t2y);
      ctx.stroke();
    };

    // 暗面木质体积底
    ctx.strokeStyle = isFar ? '#4f2c12' : '#5e3518';
    ctx.lineWidth = isFar ? 2.4 : 2.75;
    strokeBranches();

    // 受光浅栗木顶棱高光
    ctx.save();
    ctx.translate(-0.4, -0.45);
    ctx.strokeStyle = isFar ? '#8a572c' : '#b57842';
    ctx.lineWidth = isFar ? 0.95 : 1.15;
    strokeBranches();
    ctx.restore();
    ctx.restore();
  }

  /** 3. 2.5D 蓬松柔白球面北极熊（凹陷粉嫩圆耳 + 立体凸吻 + 粗棒针彩球毛线帽与红围巾！） */
  private drawPolarBearCompanion(
    ctx: CanvasRenderingContext2D,
    comp: CompanionEntity,
    _timeSec: number,
    keyDir: number,
    warmStrength: number
  ): void {
    const stride = Math.sin(comp.walkPhase);
    const isBlinking = comp.blinkDuration > 0 || comp.state === 'nap';
    const armWave =
      comp.state === 'celebrate' ||
      comp.state === 'dragged' ||
      comp.state === 'greet' ||
      comp.state === 'cheer' ||
      comp.state === 'dance' ||
      comp.state === 'plow-pushed' ||
      comp.state === 'climb-ladder'
        ? Math.sin(comp.walkPhase * 1.15) * 0.54
        : stride * 0.28;
    const knitPat = getKnitWoolPattern(ctx);
    const kx = keyDir * 3.2;

    const makeFurGrad = (cx: number, cy: number, r: number, isFar = false) => {
      const g = ctx.createRadialGradient(cx + kx * 0.65, cy - r * 0.36, r * 0.08, cx, cy + r * 0.1, r * 1.12);
      if (isFar) {
        g.addColorStop(0.0, '#f4f9ff');
        g.addColorStop(0.65, '#d5e6f8');
        g.addColorStop(1.0, '#a8c6e6');
      } else {
        g.addColorStop(0.0, '#ffffff');
        g.addColorStop(0.42, '#fbfdff');
        g.addColorStop(0.76, '#e2effc');
        g.addColorStop(1.0, '#bad4f0');
      }
      return g;
    };

    const legOff = stride * 2.5;
    // 1. 远侧熊腿 + 远侧熊臂（退后冷蓝阴影）
    ctx.fillStyle = makeFurGrad(-4.2 + legOff * 0.45, -3.5, 4.4, true);
    ctx.beginPath();
    ctx.ellipse(-4.2 + legOff * 0.45, -3.5 + Math.max(0, -legOff * 0.25), 3.8, 4.3, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(-8.8, -15.5);
    ctx.rotate(0.45 + armWave);
    ctx.fillStyle = makeFurGrad(0, 3.2, 5.4, true);
    ctx.beginPath();
    ctx.ellipse(0, 3.2, 3.1, 5.4, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. 近侧圆润小熊腿
    ctx.fillStyle = makeFurGrad(4.4 - legOff * 0.45, -3.5, 4.4, false);
    ctx.beginPath();
    ctx.ellipse(4.4 - legOff * 0.45, -3.5 + Math.max(0, legOff * 0.25), 3.9, 4.3, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3. 蓬松柔白球面熊身（暖微光受光 + 淡冰蓝暗面 + 极柔和同色轮廓）
    ctx.fillStyle = makeFurGrad(0, -13.6, 11.8, false);
    ctx.beginPath();
    ctx.ellipse(0, -13.6, 11.1, 9.9, 0, 0, Math.PI * 2);
    ctx.fill();
    // 柔暖顶光轻抚白毛
    const furWarm = ctx.createRadialGradient(kx * 1.1, -18.5, 1, kx * 0.6, -15, 11);
    furWarm.addColorStop(0, `rgba(255, 246, 224, ${(warmStrength * 0.36).toFixed(3)})`);
    furWarm.addColorStop(1, 'rgba(255, 246, 224, 0)');
    ctx.fillStyle = furWarm;
    ctx.beginPath();
    ctx.ellipse(0, -13.6, 11.0, 9.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(164, 198, 232, 0.52)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // 4. 近侧小熊掌（带身体接触投影与嫩粉掌心微光）
    ctx.save();
    ctx.fillStyle = 'rgba(98, 134, 178, 0.22)';
    ctx.beginPath();
    ctx.ellipse(8.2, -12.6, 3.2, 5.0, -0.35 - armWave * 0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.translate(8.8, -15.2);
    ctx.rotate(-0.45 - armWave);
    ctx.fillStyle = makeFurGrad(0, 3.0, 5.4, false);
    ctx.beginPath();
    ctx.ellipse(0, 3.0, 3.2, 5.4, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(164, 198, 232, 0.52)';
    ctx.lineWidth = 0.85;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 184, 202, 0.55)';
    ctx.beginPath();
    ctx.ellipse(0.4, 5.8, 1.35, 1.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 5. 3D 粗棒针织纹红围巾（压在胸口产生真实投影）
    this.draw3DPlushScarf(ctx, -20.0, 9.0, 4.1, '#e03131', '#8a1620', '#ff8080', '#fde68a', stride, knitPat);

    // 6. 粉嫩凹陷立体小圆耳窝
    for (const [ex, isFar] of [
      [-6.8, true],
      [7.0, false],
    ] as const) {
      ctx.fillStyle = makeFurGrad(ex, -31.8, 3.7, isFar);
      ctx.beginPath();
      ctx.arc(ex, -31.8, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(164, 198, 232, 0.5)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      const earHole = ctx.createRadialGradient(ex, -31.4, 0.3, ex, -31.8, 2.2);
      earHole.addColorStop(0, '#f48fa8');
      earHole.addColorStop(0.65, '#ffbfd0');
      earHole.addColorStop(1, '#e8a2b4');
      ctx.fillStyle = earHole;
      ctx.beginPath();
      ctx.arc(ex, -31.7, 1.85, 0, Math.PI * 2);
      ctx.fill();
    }

    // 7. 3D 球面小白熊圆头
    ctx.fillStyle = makeFurGrad(0.5, -26.8, 9.8, false);
    ctx.beginPath();
    ctx.ellipse(0.5, -26.8, 9.4, 8.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(164, 198, 232, 0.52)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // 凸起 3D 小嘴吻 + 嘴下微阴影 + 亮面黑鼻头
    ctx.fillStyle = 'rgba(126, 162, 204, 0.28)';
    ctx.beginPath();
    ctx.ellipse(1.5, -23.4, 4.1, 2.7, 0, 0, Math.PI * 2);
    ctx.fill();
    const snoutG = ctx.createRadialGradient(1.1, -25.6, 0.5, 1.5, -24.4, 4.2);
    snoutG.addColorStop(0, '#ffffff');
    snoutG.addColorStop(0.75, '#f2f8ff');
    snoutG.addColorStop(1, '#cde0f5');
    ctx.fillStyle = snoutG;
    ctx.beginPath();
    ctx.ellipse(1.5, -24.5, 4.0, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 双高光黑眼 + 柔和腮红
    const eyeOffX = comp.lookX * 0.9 * comp.facing;
    const eyeOffY = comp.lookY * 0.7;
    this.drawGlossyEyes(ctx, -2.1 + eyeOffX, -27.7 + eyeOffY, 4.1 + eyeOffX, -27.7 + eyeOffY, isBlinking, 1.48, keyDir);
    this.drawSoftBlush(ctx, -4.6, -25.4, 2.3, 1.35, comp.shyBlushTimer > 0 ? 0.68 : 0.42);
    this.drawSoftBlush(ctx, 6.2, -25.4, 2.3, 1.35, comp.shyBlushTimer > 0 ? 0.68 : 0.42);

    const noseG = ctx.createRadialGradient(0.9, -26.2, 0.3, 1.5, -25.4, 2.3);
    noseG.addColorStop(0, '#5a6882');
    noseG.addColorStop(0.45, '#222b3b');
    noseG.addColorStop(1, '#0e131d');
    ctx.fillStyle = noseG;
    ctx.beginPath();
    ctx.ellipse(1.5, -25.5, 2.1, 1.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.ellipse(0.85, -26.0, 0.68, 0.4, -0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#39465c';
    ctx.lineWidth = 1.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0.4, -23.7, 1.25, 0.05, Math.PI * 0.92);
    ctx.moveTo(1.5, -24.1);
    ctx.arc(2.6, -23.7, 1.25, Math.PI * 0.08, Math.PI * 0.95);
    ctx.stroke();

    // 8. 3D 粗棒针立体彩球条纹针织帽（含压在额头上的 AO 投影 + 毛线纹理 + 多簇绒球！）
    ctx.fillStyle = 'rgba(72, 108, 152, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0.5, -31.8, 8.2, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(0.5, -33.2);
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, 7.9, Math.PI, 0);
    ctx.closePath();
    const hatG = ctx.createRadialGradient(-2.2, -5.2, 0.8, 0, -2, 9.2);
    hatG.addColorStop(0, '#3bc97f');
    hatG.addColorStop(0.55, '#1e8e56');
    hatG.addColorStop(1, '#0f5432');
    ctx.fillStyle = hatG;
    ctx.fill();
    ctx.clip();
    // 暖金针织条纹
    const stripeG = ctx.createLinearGradient(-7, -3.8, 7, -1.2);
    stripeG.addColorStop(0, '#fde68a');
    stripeG.addColorStop(0.5, '#f59e0b');
    stripeG.addColorStop(1, '#b45309');
    ctx.fillStyle = stripeG;
    ctx.fillRect(-8, -3.9, 16, 2.4);
    if (knitPat) {
      ctx.globalAlpha = 0.65;
      ctx.fillStyle = knitPat;
      ctx.fillRect(-9, -9, 18, 10);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // 蓬松白毛线翻边罗纹
    const cuffG = ctx.createLinearGradient(0, -2.0, 0, 2.2);
    cuffG.addColorStop(0, '#ffffff');
    cuffG.addColorStop(0.6, '#eaf3fc');
    cuffG.addColorStop(1, '#b9d1ea');
    ctx.fillStyle = cuffG;
    traceRoundedRect(ctx, -8.5, -1.8, 17.0, 3.6, 1.8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(130, 164, 204, 0.45)';
    ctx.lineWidth = 0.85;
    for (let rx = -6.0; rx <= 6.0; rx += 3.0) {
      ctx.beginPath();
      ctx.moveTo(rx, -1.4);
      ctx.lineTo(rx, 1.4);
      ctx.stroke();
    }

    // 蓬松多簇大毛线绒球
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const px = Math.cos(a) * 1.45;
      const py = -9.1 + Math.sin(a) * 1.35;
      const pg = ctx.createRadialGradient(px - 0.6, py - 0.8, 0.3, px, py, 2.5);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(0.7, '#e8f1fb');
      pg.addColorStop(1, '#b5cde8');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(px, py, 2.35, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 4. 2.5D 丝绒尖帽圣诞小精灵（立体绿丝绒袍 + 金扣皮带 + 卷翘红靴 + 苹果肌大眼！） */
  private drawElfCompanion(
    ctx: CanvasRenderingContext2D,
    comp: CompanionEntity,
    _timeSec: number,
    keyDir: number,
    _warmStrength: number
  ): void {
    const stride = Math.sin(comp.walkPhase);
    const isClimbing = comp.state === 'climb-ladder';
    const isBlinking = comp.blinkDuration > 0 || comp.state === 'nap';
    const armPhase = isClimbing
      ? Math.sin(comp.walkPhase) * 0.85
      : comp.state === 'celebrate' ||
          comp.state === 'dragged' ||
          comp.state === 'greet' ||
          comp.state === 'cheer' ||
          comp.state === 'dance'
        ? Math.sin(comp.walkPhase * 1.5) * 0.68
        : stride * 0.35;
    const kx = keyDir * 2.8;

    const legA = stride * (isClimbing ? 3.8 : 2.8);
    const legB = -legA;

    // 1. 远侧手臂（退后压暗）
    this.drawElfArm(ctx, -1, isClimbing, armPhase, true);

    // 2. 双腿与 3D 卷翘红丝绒小尖头靴（远腿先画、近腿后画）
    for (const [lx, off, isFar] of [
      [-3.3, legA, true],
      [3.5, legB, false],
    ] as const) {
      const footX = lx + (isClimbing ? 0 : off * 0.55);
      const footY = -1.9 + (isClimbing ? off * 0.7 : Math.max(0, -off * 0.4));
      ctx.strokeStyle = isFar ? '#14663c' : '#209658';
      ctx.lineWidth = 3.3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(lx, -10.5);
      ctx.lineTo(footX, footY - 1.2);
      ctx.stroke();

      // 糖果条纹袜
      ctx.strokeStyle = isFar ? '#d4e2f0' : '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(lx - 1.1 + (footX - lx) * 0.4, -7.2);
      ctx.lineTo(lx + 1.3 + (footX - lx) * 0.4, -7.2);
      ctx.moveTo(lx - 1.1 + (footX - lx) * 0.72, -4.6);
      ctx.lineTo(lx + 1.3 + (footX - lx) * 0.72, -4.6);
      ctx.stroke();

      // 立体卷翘小尖头红靴
      const bootG = ctx.createRadialGradient(footX + 1.0, footY - 1.4, 0.5, footX + 1.5, footY, 5.2);
      bootG.addColorStop(0, isFar ? '#e04848' : '#ff6b6b');
      bootG.addColorStop(0.55, isFar ? '#a61c24' : '#dc2626');
      bootG.addColorStop(1, '#6b0c14');
      ctx.fillStyle = bootG;
      ctx.beginPath();
      ctx.ellipse(footX + 1.5, footY, 4.2, 2.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(footX + 5.2, footY - 1.1, 1.45, 0, Math.PI * 2);
      ctx.fill();
      // 靴尖迷你小金铃
      ctx.fillStyle = isFar ? '#d99a1c' : '#fde047';
      ctx.beginPath();
      ctx.arc(footX + 5.9, footY - 2.0, 1.05, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. 3D 绿丝绒立领圣诞袍（柱面体积渐变 + 金色裙摆镶边 + 褶皱暗面）
    const tunicG = ctx.createLinearGradient(-9.0 + kx * 0.5, -16, 9.0, -14);
    tunicG.addColorStop(0.0, '#105732');
    tunicG.addColorStop(0.32, '#22a65f');
    tunicG.addColorStop(0.62, '#34c477');
    tunicG.addColorStop(1.0, '#125c36');
    ctx.fillStyle = tunicG;
    ctx.beginPath();
    ctx.moveTo(-6.4, -21.8);
    ctx.lineTo(6.4, -21.8);
    ctx.lineTo(9.2, -9.6);
    ctx.quadraticCurveTo(0, -8.2, -9.2, -9.6);
    ctx.closePath();
    ctx.fill();

    // 袍摆暖金装饰线
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.72)';
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(-8.8, -10.2);
    ctx.quadraticCurveTo(0, -9.0, 8.8, -10.2);
    ctx.stroke();

    // 4. 光泽黑皮腰带 + 3D 倒角金属金腰带扣
    ctx.fillStyle = 'rgba(8, 22, 16, 0.34)';
    ctx.fillRect(-7.8, -14.2, 15.6, 3.0);
    const beltG = ctx.createLinearGradient(0, -15.2, 0, -12.0);
    beltG.addColorStop(0, '#454e60');
    beltG.addColorStop(0.5, '#1d222c');
    beltG.addColorStop(1, '#0d1017');
    ctx.fillStyle = beltG;
    ctx.fillRect(-7.7, -15.0, 15.4, 3.0);

    const buckleG = ctx.createLinearGradient(-2.4, -15.6, 2.4, -11.4);
    buckleG.addColorStop(0, '#fff7c2');
    buckleG.addColorStop(0.45, '#fbbf24');
    buckleG.addColorStop(1, '#a16207');
    ctx.fillStyle = buckleG;
    traceRoundedRect(ctx, -2.5, -15.5, 5.0, 4.0, 1.0);
    ctx.fill();
    ctx.fillStyle = '#1e2430';
    traceRoundedRect(ctx, -1.2, -14.4, 2.4, 1.8, 0.4);
    ctx.fill();

    // 5. 3D 红丝绒花瓣披领（压在绿袍上产生柔影）+ 立体蝴蝶结
    ctx.fillStyle = 'rgba(10, 34, 20, 0.28)';
    ctx.beginPath();
    ctx.moveTo(-6.8, -21.0);
    ctx.lineTo(-3.2, -16.4);
    ctx.lineTo(0, -19.2);
    ctx.lineTo(3.2, -16.4);
    ctx.lineTo(6.8, -21.0);
    ctx.closePath();
    ctx.fill();

    const collarG = ctx.createLinearGradient(0, -22, 0, -17);
    collarG.addColorStop(0, '#ff6464');
    collarG.addColorStop(0.55, '#dc2626');
    collarG.addColorStop(1, '#8c141c');
    ctx.fillStyle = collarG;
    ctx.beginPath();
    ctx.moveTo(-6.8, -21.7);
    ctx.lineTo(-3.2, -17.1);
    ctx.lineTo(0, -19.8);
    ctx.lineTo(3.2, -17.1);
    ctx.lineTo(6.8, -21.7);
    ctx.closePath();
    ctx.fill();

    // 立体红领结 + 金珠结心
    ctx.fillStyle = '#ef3444';
    ctx.beginPath();
    ctx.moveTo(0, -21.2);
    ctx.lineTo(-4.5, -23.1);
    ctx.lineTo(-4.5, -19.2);
    ctx.closePath();
    ctx.moveTo(0, -21.2);
    ctx.lineTo(4.5, -23.1);
    ctx.lineTo(4.5, -19.2);
    ctx.closePath();
    ctx.fill();
    const knotG = ctx.createRadialGradient(-0.4, -21.6, 0.2, 0, -21.2, 1.6);
    knotG.addColorStop(0, '#fff7c2');
    knotG.addColorStop(0.6, '#fbbf24');
    knotG.addColorStop(1, '#a16207');
    ctx.fillStyle = knotG;
    ctx.beginPath();
    ctx.arc(0, -21.2, 1.45, 0, Math.PI * 2);
    ctx.fill();

    // 6. 近侧立体手臂
    this.drawElfArm(ctx, 1, isClimbing, armPhase, false);

    // 7. 立体尖耳朵（带耳廓暗影）
    for (const side of [-1, 1] as const) {
      const earG = ctx.createLinearGradient(side * 6.5, -29.5, side * 11.8, -25.5);
      earG.addColorStop(0, side === -1 ? '#e8b38c' : '#ffe3c9');
      earG.addColorStop(1, side === -1 ? '#cc8e68' : '#f2b890');
      ctx.fillStyle = earG;
      ctx.beginPath();
      ctx.moveTo(side * 6.8, -28.2);
      ctx.lineTo(side * 12.0, -30.0);
      ctx.lineTo(side * 6.6, -25.2);
      ctx.closePath();
      ctx.fill();
    }

    // 8. 红润立体苹果肌球面圆脸（带下巴微投影与柔润肤色体积渐变）
    const faceG = ctx.createRadialGradient(kx * 0.5 - 1.2, -29.8, 1.2, 0, -27.4, 8.8);
    faceG.addColorStop(0.0, '#fff0e0');
    faceG.addColorStop(0.58, '#fed9bc');
    faceG.addColorStop(1.0, '#e3a580');
    ctx.fillStyle = faceG;
    ctx.beginPath();
    ctx.ellipse(0, -27.7, 7.8, 7.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // 柔软栗色刘海发卷
    const hairG = ctx.createRadialGradient(-1, -33.5, 1, 0, -30.5, 8.2);
    hairG.addColorStop(0, '#a66838');
    hairG.addColorStop(0.65, '#784420');
    hairG.addColorStop(1, '#4c2810');
    ctx.fillStyle = hairG;
    ctx.beginPath();
    ctx.arc(0, -30.5, 7.6, Math.PI * 1.04, Math.PI * 1.96);
    ctx.fill();

    // 双高光大眼睛 + 苹果肌柔腮红 + 灵动微笑
    const eyeOffX = comp.lookX * 0.85 * comp.facing;
    const eyeOffY = comp.lookY * 0.65;
    this.drawGlossyEyes(ctx, -2.3 + eyeOffX, -28.0 + eyeOffY, 3.3 + eyeOffX, -28.0 + eyeOffY, isBlinking, 1.5, keyDir);
    this.drawSoftBlush(ctx, -4.5, -25.9, 2.2, 1.35, comp.shyBlushTimer > 0 ? 0.72 : 0.45);
    this.drawSoftBlush(ctx, 5.2, -25.9, 2.2, 1.35, comp.shyBlushTimer > 0 ? 0.72 : 0.45);

    ctx.strokeStyle = '#9c4c38';
    ctx.lineWidth = 1.25;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0.5, -25.7, 2.4, 0.14 * Math.PI, 0.86 * Math.PI);
    ctx.stroke();

    // 9. 3D 绿丝绒圣诞尖帽（额头帽檐投影 + 丝绒圆锥渐变 + 多簇蓬松毛绒白边 + 金属金铃帽尖！）
    ctx.fillStyle = 'rgba(72, 36, 22, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, -32.0, 8.4, 2.1, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(0, -33.2);
    const tipBob = Math.sin(comp.walkPhase) * 1.5;
    const hatG = ctx.createLinearGradient(-8, -12, 8, 1);
    hatG.addColorStop(0.0, '#105430');
    hatG.addColorStop(0.45, '#22a65f');
    hatG.addColorStop(0.8, '#34c477');
    hatG.addColorStop(1.0, '#115c34');
    ctx.fillStyle = hatG;
    ctx.beginPath();
    ctx.moveTo(-8.6, 0.8);
    ctx.quadraticCurveTo(-2, -13.8, -8.8 + tipBob, -12.8);
    ctx.quadraticCurveTo(4.8, -13.8, 8.6, 0.8);
    ctx.closePath();
    ctx.fill();

    // 立体毛绒红白拼接帽檐（白绒簇 + 红缎带滚边）
    const trimG = ctx.createLinearGradient(0, -2.4, 0, 1.8);
    trimG.addColorStop(0, '#ff6868');
    trimG.addColorStop(0.55, '#dc2626');
    trimG.addColorStop(1, '#8c141c');
    ctx.fillStyle = trimG;
    traceRoundedRect(ctx, -8.8, -2.2, 17.6, 2.4, 1.2);
    ctx.fill();

    for (let i = 0; i < 6; i++) {
      const px = -7.8 + (i / 5) * 15.6;
      const pg = ctx.createRadialGradient(px - 0.5, -0.4, 0.3, px, 0.4, 2.4);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(0.7, '#eaf3fc');
      pg.addColorStop(1, '#b9d1ea');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(px, 0.5, 2.15, 0, Math.PI * 2);
      ctx.fill();
    }

    // 金属 3D 金铃铛帽尖
    const bx = -9.0 + tipBob;
    const by = -12.6;
    const tipBellG = ctx.createRadialGradient(bx - 0.9, by - 1.0, 0.3, bx, by, 3.1);
    tipBellG.addColorStop(0, '#fffce6');
    tipBellG.addColorStop(0.35, '#ffd859');
    tipBellG.addColorStop(0.8, '#d9911e');
    tipBellG.addColorStop(1, '#854d0c');
    ctx.fillStyle = tipBellG;
    ctx.beginPath();
    ctx.arc(bx, by, 2.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fffef2';
    ctx.beginPath();
    ctx.arc(bx - 0.9, by - 1.0, 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawElfArm(
    ctx: CanvasRenderingContext2D,
    side: -1 | 1,
    isClimbing: boolean,
    armPhase: number,
    isFar: boolean
  ): void {
    ctx.save();
    ctx.translate(side * 6.5, -19.5);
    const rot = isClimbing
      ? side === 1
        ? -1.45 + armPhase * 0.45
        : 1.45 - armPhase * 0.45
      : side * (-0.35 + armPhase);
    ctx.rotate(rot);
    ctx.strokeStyle = isFar ? '#126438' : '#22a65f';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(side * 6.0, 4.5);
    ctx.stroke();
    // 小白绒袖口
    ctx.fillStyle = isFar ? '#d4e2f2' : '#ffffff';
    ctx.beginPath();
    ctx.arc(side * 5.0, 3.8, 2.0, 0, Math.PI * 2);
    ctx.fill();
    // 立体圆润小手
    const handG = ctx.createRadialGradient(side * 6.2, 4.2, 0.3, side * 6.6, 4.8, 2.4);
    handG.addColorStop(0, isFar ? '#f5caa8' : '#fff0e0');
    handG.addColorStop(1, isFar ? '#c48660' : '#df9f78');
    ctx.fillStyle = handG;
    ctx.beginPath();
    ctx.arc(side * 6.6, 4.8, 2.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** 5. 2.5D 烘焙厚饼干糖霜浮雕姜饼人（真实焦糖厚烤边 + 3D 挤花糖霜 + 晶莹水果硬糖纽扣！） */
  private drawGingerbreadCompanion(
    ctx: CanvasRenderingContext2D,
    comp: CompanionEntity,
    _timeSec: number,
    keyDir: number,
    _warmStrength: number
  ): void {
    const stride = Math.sin(comp.walkPhase);
    const isBlinking = comp.blinkDuration > 0 || comp.state === 'nap';
    const armWave =
      comp.state === 'celebrate' ||
      comp.state === 'dragged' ||
      comp.state === 'greet' ||
      comp.state === 'cheer' ||
      comp.state === 'dance' ||
      comp.state === 'climb-ladder'
        ? Math.sin(comp.walkPhase * 1.3) * 0.56
        : stride * 0.25;
    const kx = keyDir * 2.5;

    const makeCookieGrad = (cx: number, cy: number, r: number, isFar = false) => {
      const g = ctx.createRadialGradient(cx + kx * 0.5 - r * 0.2, cy - r * 0.32, r * 0.1, cx, cy, r * 1.15);
      if (isFar) {
        g.addColorStop(0.0, '#c47b3b');
        g.addColorStop(0.68, '#9b531d');
        g.addColorStop(1.0, '#6e350d');
      } else {
        g.addColorStop(0.0, '#e8a25b');
        g.addColorStop(0.48, '#cb7c38');
        g.addColorStop(0.84, '#9e531d');
        g.addColorStop(1.0, '#72370f');
      }
      return g;
    };

    /** 绘制带 3D 底部暗影与顶部高光脊的挤花白糖霜浮雕 */
    const drawPipedIcing = (tracePath: () => void, width: number) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // 1. 糖霜下边缘落在饼干上的柔和暗影
      ctx.save();
      ctx.translate(0.35, 0.95);
      ctx.strokeStyle = 'rgba(72, 32, 8, 0.42)';
      ctx.lineWidth = width + 0.3;
      tracePath();
      ctx.stroke();
      ctx.restore();
      // 2. 饱满奶油白挤花主体
      ctx.strokeStyle = '#f5f2eb';
      ctx.lineWidth = width;
      tracePath();
      ctx.stroke();
      // 3. 顶部纯白糖霜反光脊
      ctx.save();
      ctx.translate(-0.2, -0.35);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.75, width * 0.42);
      tracePath();
      ctx.stroke();
      ctx.restore();
      ctx.restore();
    };

    const bevelOx = -keyDir * 1.65;
    const bevelOy = 1.55;

    // 1. 烘焙厚饼干双腿（每条腿都有 3D 焦糖烤边厚度层 + 3D 挤花糖霜脚环）
    const legA = stride * 2.5;
    for (const [lx, off, isFar] of [
      [-4.2, legA, true],
      [4.2, -legA, false],
    ] as const) {
      const fx = lx + off * 0.45;
      const fy = -5.2 + Math.max(0, -off * 0.3);
      // 饼干厚度焦糖斜边
      ctx.fillStyle = '#68300c';
      ctx.beginPath();
      ctx.ellipse(fx + bevelOx, fy + bevelOy, 3.7, 5.2, off * 0.04, 0, Math.PI * 2);
      ctx.fill();
      // 饼干正面
      ctx.fillStyle = makeCookieGrad(fx, fy, 5.2, isFar);
      ctx.beginPath();
      ctx.ellipse(fx, fy, 3.65, 5.2, off * 0.04, 0, Math.PI * 2);
      ctx.fill();
      drawPipedIcing(() => {
        ctx.beginPath();
        ctx.moveTo(fx - 2.6, fy + 1.3);
        ctx.quadraticCurveTo(fx, fy + 2.9, fx + 2.6, fy + 1.3);
      }, 1.75);
    }

    // 2. 远侧饼干手臂（先画，带厚度边）
    ctx.save();
    ctx.translate(-8.2, -17.8);
    ctx.rotate(-(-0.35 + armWave));
    ctx.fillStyle = '#68300c';
    ctx.beginPath();
    ctx.ellipse(-3.2 + bevelOx * 0.7, 1.2 + bevelOy * 0.7, 5.1, 3.2, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = makeCookieGrad(-3.2, 1.2, 5.0, true);
    ctx.beginPath();
    ctx.ellipse(-3.2, 1.2, 5.0, 3.1, -0.2, 0, Math.PI * 2);
    ctx.fill();
    drawPipedIcing(() => {
      ctx.beginPath();
      ctx.moveTo(-4.2, -1.2);
      ctx.quadraticCurveTo(-5.6, 1.2, -4.2, 3.6);
    }, 1.6);
    ctx.restore();

    // 3. 烘焙厚饼干躯干（3D 焦糖烤厚边 + 暖棕焦边饼体 + 细腻烘烤微斑）
    ctx.fillStyle = '#6a310d';
    ctx.beginPath();
    ctx.ellipse(bevelOx, -15.0 + bevelOy, 9.4, 8.9, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = makeCookieGrad(0, -15.0, 9.5, false);
    ctx.beginPath();
    ctx.ellipse(0, -15.0, 9.3, 8.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(110, 50, 14, 0.55)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // 4. 近侧饼干手臂（带躯干接触影 + 3D 厚度 + 挤花糖霜袖边）
    ctx.save();
    ctx.translate(8.2, -17.8);
    ctx.rotate(-0.35 + armWave);
    ctx.fillStyle = '#68300c';
    ctx.beginPath();
    ctx.ellipse(3.2 + bevelOx * 0.7, 1.2 + bevelOy * 0.7, 5.1, 3.2, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = makeCookieGrad(3.2, 1.2, 5.0, false);
    ctx.beginPath();
    ctx.ellipse(3.2, 1.2, 5.0, 3.1, 0.2, 0, Math.PI * 2);
    ctx.fill();
    drawPipedIcing(() => {
      ctx.beginPath();
      ctx.moveTo(4.2, -1.2);
      ctx.quadraticCurveTo(5.6, 1.2, 4.2, 3.6);
    }, 1.65);
    ctx.restore();

    // 5. 晶莹亮面水果硬糖纽扣（投影 + 宝石径向渐变 + 内部透光弧 + 玻璃高光点！）
    const buttons: Array<{ y: number; hi: string; mid: string; dark: string; caustic: string }> = [
      { y: -17.1, hi: '#ff9ea6', mid: '#ef2838', dark: '#850a18', caustic: 'rgba(255, 196, 180, 0.55)' },
      { y: -12.2, hi: '#9ef5c0', mid: '#1cb85c', dark: '#0b5c2d', caustic: 'rgba(190, 255, 214, 0.55)' },
    ];
    for (const btn of buttons) {
      ctx.fillStyle = 'rgba(66, 28, 6, 0.42)';
      ctx.beginPath();
      ctx.arc(1.1, btn.y + 0.85, 2.45, 0, Math.PI * 2);
      ctx.fill();
      const bg = ctx.createRadialGradient(0.1, btn.y - 0.9, 0.3, 0.8, btn.y, 2.55);
      bg.addColorStop(0, btn.hi);
      bg.addColorStop(0.45, btn.mid);
      bg.addColorStop(1, btn.dark);
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(0.8, btn.y, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = btn.caustic;
      ctx.beginPath();
      ctx.arc(1.2, btn.y + 0.9, 1.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(0.0, btn.y - 0.9, 0.82, 0.52, -0.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. 3D 立体红丝带蝴蝶结（含胸口投影 + 缎面渐变 + 翡翠结心）
    ctx.fillStyle = 'rgba(66, 28, 6, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0.7, -20.8, 4.4, 1.8, 0, 0, Math.PI * 2);
    ctx.fill();
    const bowG = ctx.createLinearGradient(-3.5, -23.5, 4.5, -19.8);
    bowG.addColorStop(0, '#ff6b72');
    bowG.addColorStop(0.5, '#dc2626');
    bowG.addColorStop(1, '#85101c');
    ctx.fillStyle = bowG;
    ctx.beginPath();
    ctx.moveTo(0.6, -21.6);
    ctx.lineTo(-3.6, -23.5);
    ctx.lineTo(-3.6, -19.8);
    ctx.closePath();
    ctx.moveTo(0.6, -21.6);
    ctx.lineTo(4.8, -23.5);
    ctx.lineTo(4.8, -19.8);
    ctx.closePath();
    ctx.fill();
    const bowKnotG = ctx.createRadialGradient(0.2, -22.0, 0.2, 0.6, -21.6, 1.5);
    bowKnotG.addColorStop(0, '#86efac');
    bowKnotG.addColorStop(0.55, '#16a34a');
    bowKnotG.addColorStop(1, '#0d572a');
    ctx.fillStyle = bowKnotG;
    ctx.beginPath();
    ctx.arc(0.6, -21.6, 1.35, 0, Math.PI * 2);
    ctx.fill();

    // 7. 烘焙厚饼干圆头（3D 焦糖烤厚边 + 暖棕受光饼面）
    ctx.fillStyle = '#6a310d';
    ctx.beginPath();
    ctx.arc(0.3 + bevelOx, -28.2 + bevelOy, 8.75, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = makeCookieGrad(0.3, -28.2, 8.8, false);
    ctx.beginPath();
    ctx.arc(0.3, -28.2, 8.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(110, 50, 14, 0.55)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // 3D 挤花糖霜波浪头饰
    drawPipedIcing(() => {
      ctx.beginPath();
      ctx.moveTo(-6.2, -32.6);
      ctx.quadraticCurveTo(-3.2, -36.0, 0.2, -33.2);
      ctx.quadraticCurveTo(3.4, -36.2, 6.4, -32.6);
    }, 2.35);

    // 巧克力豆双高光大眼 + 柔光腮红 + 3D 挤花微笑嘴
    const eyeOffX = comp.lookX * 0.85 * comp.facing;
    const eyeOffY = comp.lookY * 0.65;
    this.drawGlossyEyes(ctx, -2.0 + eyeOffX, -29.0 + eyeOffY, 3.6 + eyeOffX, -29.0 + eyeOffY, isBlinking, 1.55, keyDir);
    this.drawSoftBlush(ctx, -4.3, -26.8, 2.3, 1.35, comp.shyBlushTimer > 0 ? 0.72 : 0.48);
    this.drawSoftBlush(ctx, 5.6, -26.8, 2.3, 1.35, comp.shyBlushTimer > 0 ? 0.72 : 0.48);

    drawPipedIcing(() => {
      ctx.beginPath();
      ctx.arc(0.8, -26.8, 3.3, 0.14 * Math.PI, 0.86 * Math.PI);
    }, 1.85);
  }

  /** 3D 立体织纹围巾（柱面受光渐变 + 胸口 AO 投影 + 毛线编织肌理 + 随风飘尾） */
  private draw3DPlushScarf(
    ctx: CanvasRenderingContext2D,
    y: number,
    halfW: number,
    height: number,
    mainColor: string,
    darkColor: string,
    hiColor: string,
    stripeColor: string,
    stride: number,
    knitPat: CanvasPattern | null
  ): void {
    ctx.save();
    // 围巾压在胸口的 AO 投影
    ctx.fillStyle = 'rgba(18, 28, 52, 0.28)';
    traceRoundedRect(ctx, -halfW * 0.96, y - height * 0.15, halfW * 1.92, height * 1.15, height * 0.5);
    ctx.fill();

    // 飘动围巾尾（先绘制尾投影，再绘立体条纹尾）
    ctx.fillStyle = 'rgba(18, 28, 52, 0.24)';
    ctx.beginPath();
    ctx.moveTo(3.2, y + 1.2);
    ctx.quadraticCurveTo(9.4 + stride * 1.4, y + 3.2, 9.2 + stride * 1.8, y + 9.2);
    ctx.lineTo(5.6 + stride * 1.4, y + 9.0);
    ctx.quadraticCurveTo(5.5, y + 4.4, 1.6, y + 2.2);
    ctx.closePath();
    ctx.fill();

    const tailG = ctx.createLinearGradient(2, y, 10, y + 9);
    tailG.addColorStop(0, hiColor);
    tailG.addColorStop(0.5, mainColor);
    tailG.addColorStop(1, darkColor);
    ctx.fillStyle = tailG;
    ctx.beginPath();
    ctx.moveTo(2.8, y + 0.5);
    ctx.quadraticCurveTo(9.0 + stride * 1.4, y + 2.5, 8.8 + stride * 1.8, y + 8.6);
    ctx.lineTo(5.2 + stride * 1.4, y + 8.4);
    ctx.quadraticCurveTo(5.2, y + 3.8, 1.4, y + 1.6);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = stripeColor;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(5.8 + stride * 1.4, y + 6.4);
    ctx.lineTo(8.5 + stride * 1.7, y + 6.7);
    ctx.stroke();

    // 围巾主颈圈（带圆润立体渐变与毛线编织纹理）
    ctx.save();
    traceRoundedRect(ctx, -halfW, y - height * 0.5, halfW * 2, height, height * 0.48);
    const wrapG = ctx.createLinearGradient(0, y - height * 0.55, 0, y + height * 0.6);
    wrapG.addColorStop(0, hiColor);
    wrapG.addColorStop(0.45, mainColor);
    wrapG.addColorStop(1, darkColor);
    ctx.fillStyle = wrapG;
    ctx.fill();
    ctx.clip();
    if (knitPat) {
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = knitPat;
      ctx.fillRect(-halfW - 1, y - height, halfW * 2 + 2, height * 2);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = stripeColor;
    ctx.globalAlpha = 0.72;
    ctx.fillRect(-halfW, y + height * 0.14, halfW * 2, 0.95);
    ctx.restore();
    ctx.restore();
  }

  /** 柔光径向渐变腮红（告别生硬粉色色块） */
  private drawSoftBlush(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rx: number,
    ry: number,
    alpha: number
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / Math.max(0.5, rx));
    const g = ctx.createRadialGradient(0, 0, 0.2, 0, 0, rx);
    g.addColorStop(0, `rgba(255, 118, 144, ${alpha.toFixed(3)})`);
    g.addColorStop(0.58, `rgba(255, 134, 158, ${(alpha * 0.45).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255, 134, 158, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** 双高光灵动黑宝石眼（主暖白高光点 + 对角冷冰蓝微反光点 + 微眼窝阴影） */
  private drawGlossyEyes(
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    blinking: boolean,
    radius: number,
    keyDir: number
  ): void {
    if (blinking) {
      ctx.strokeStyle = '#1b2233';
      ctx.lineWidth = 1.45;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1 - radius, y1);
      ctx.quadraticCurveTo(x1, y1 + 1.25, x1 + radius, y1);
      ctx.moveTo(x2 - radius, y2);
      ctx.quadraticCurveTo(x2, y2 + 1.25, x2 + radius, y2);
      ctx.stroke();
      return;
    }

    const hiSign = keyDir >= 0 ? 1 : -1;
    for (const [ex, ey] of [
      [x1, y1],
      [x2, y2],
    ] as const) {
      // 极微眼窝软影
      ctx.fillStyle = 'rgba(32, 42, 68, 0.18)';
      ctx.beginPath();
      ctx.arc(ex, ey + radius * 0.22, radius * 1.12, 0, Math.PI * 2);
      ctx.fill();

      // 深宝石瞳球渐变
      const eyeG = ctx.createRadialGradient(
        ex - radius * 0.25,
        ey - radius * 0.3,
        radius * 0.1,
        ex,
        ey,
        radius * 1.08
      );
      eyeG.addColorStop(0.0, '#364564');
      eyeG.addColorStop(0.42, '#161c2c');
      eyeG.addColorStop(1.0, '#090c14');
      ctx.fillStyle = eyeG;
      ctx.beginPath();
      ctx.arc(ex, ey, radius, 0, Math.PI * 2);
      ctx.fill();

      // 主暖白高光点
      ctx.fillStyle = '#fffef8';
      ctx.beginPath();
      ctx.arc(ex + hiSign * radius * 0.28, ey - radius * 0.34, radius * 0.39, 0, Math.PI * 2);
      ctx.fill();

      // 次冷冰蓝对角反光微点
      ctx.fillStyle = 'rgba(186, 226, 255, 0.72)';
      ctx.beginPath();
      ctx.arc(ex - hiSign * radius * 0.28, ey + radius * 0.34, radius * 0.19, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ==================== 2.5D 立体道具、3D 彩灯木梯与纯白立体雪球绘制 ====================

  /** 与 SnowHeightmap / SnowmanSystem 100% 统一的 2.5D 纯白奶油立体雪球着色 */
  private drawShadedSnowball(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    rollAngle = 0
  ): void {
    const r = Math.max(2, radius);
    const lighting = getSharedSceneLighting();
    const lx = clamp(lighting.keyLightDirX, -0.6, 0.6) * r * 0.36;
    const grad = ctx.createRadialGradient(x + lx - r * 0.18, y - r * 0.38, r * 0.06, x, y + r * 0.08, r * 1.12);
    grad.addColorStop(0.0, '#ffffff');
    grad.addColorStop(0.45, '#fbfdff');
    grad.addColorStop(0.74, '#e2effc');
    grad.addColorStop(0.92, '#c0daf4');
    grad.addColorStop(1.0, '#b2cef0');

    ctx.save();
    ctx.fillStyle = grad;
    ctx.strokeStyle = 'rgba(150, 186, 224, 0.52)';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 柔暖受光微晕 + 纯白晶点高光
    if (r >= 4.5) {
      const topHi = ctx.createRadialGradient(
        x + lx * 0.85,
        y - r * 0.34,
        0.3,
        x + lx * 0.65,
        y - r * 0.28,
        r * 0.62
      );
      topHi.addColorStop(0, 'rgba(255, 253, 245, 0.88)');
      topHi.addColorStop(1, 'rgba(255, 253, 245, 0)');
      ctx.fillStyle = topHi;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.96, 0, Math.PI * 2);
      ctx.fill();
    }

    if (rollAngle !== 0 && r >= 6) {
      ctx.fillStyle = 'rgba(168, 200, 236, 0.48)';
      for (let k = 0; k < 3; k++) {
        const a = rollAngle + (k * Math.PI * 2) / 3;
        const sx = x + Math.cos(a) * r * 0.48;
        const sy = y + Math.sin(a) * r * 0.48;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(1.0, r * 0.11), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /** 3D 暖木圆柱彩灯圣诞梯（带立体木杆高光 + 榫卯接触影 + 真实光学辉光彩灯珠！） */
  private drawFestiveLadder(
    ctx: CanvasRenderingContext2D,
    lad: LadderClimbData,
    timeSec: number
  ): void {
    const dx = lad.topX - lad.bottomX;
    const dy = lad.topY - lad.bottomY;
    const len = Math.max(24, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;
    const halfW = 8.0;

    ctx.save();
    ctx.lineCap = 'round';

    // 梯脚雪窝接触影
    ctx.fillStyle = 'rgba(42, 68, 112, 0.32)';
    ctx.beginPath();
    ctx.ellipse(lad.bottomX, lad.bottomY + 1, halfW + 4.5, 3.0, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3D 圆柱横档（先于立杆绘制以自然嵌套入两侧立杆中，带木质受光棱与榫头暗影）
    const rungCount = Math.max(2, Math.min(12, Math.round(len / 14)));
    for (let i = 1; i < rungCount; i++) {
      const t = i / rungCount;
      const cx = lerp(lad.bottomX, lad.topX, t);
      const cy = lerp(lad.bottomY, lad.topY, t);
      const x0 = cx - nx * halfW;
      const y0 = cy - ny * halfW;
      const x1 = cx + nx * halfW;
      const y1 = cy + ny * halfW;

      // 横档下方微投影
      ctx.strokeStyle = 'rgba(42, 22, 8, 0.36)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(x0, y0 + 1.0);
      ctx.lineTo(x1, y1 + 1.0);
      ctx.stroke();

      // 暖胡桃圆木横档主体
      ctx.strokeStyle = '#9c5b24';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      // 圆木受光顶棱高光
      ctx.strokeStyle = '#f2be7a';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(x0, y0 - 0.75);
      ctx.lineTo(x1, y1 - 0.75);
      ctx.stroke();
    }

    // 3D 圣诞松木双侧立杆（深底影 + 暖棕木柱 + 顶侧亮木高光）
    for (const side of [-1, 1] as const) {
      const ox = nx * halfW * side;
      const oy = ny * halfW * side;
      ctx.strokeStyle = 'rgba(34, 18, 6, 0.42)';
      ctx.lineWidth = 4.4;
      ctx.beginPath();
      ctx.moveTo(lad.bottomX + ox + 0.7, lad.bottomY + oy + 0.8);
      ctx.lineTo(lad.topX + ox + 0.7, lad.topY + oy + 0.8);
      ctx.stroke();

      ctx.strokeStyle = '#7c4318';
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(lad.bottomX + ox, lad.bottomY + oy);
      ctx.lineTo(lad.topX + ox, lad.topY + oy);
      ctx.stroke();

      ctx.strokeStyle = '#d9934c';
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      ctx.moveTo(lad.bottomX + ox - 0.55, lad.bottomY + oy);
      ctx.lineTo(lad.topX + ox - 0.55, lad.topY + oy);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 232, 192, 0.58)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(lad.bottomX + ox - 1.05, lad.bottomY + oy);
      ctx.lineTo(lad.topX + ox - 1.05, lad.topY + oy);
      ctx.stroke();
    }

    // 缠绕在木梯两侧的真实光学辉光节日彩灯珠（灯座 + drawOpticalGlow + 玻璃亮芯！）
    for (let i = 1; i < rungCount; i++) {
      const t = i / rungCount;
      const cx = lerp(lad.bottomX, lad.topX, t);
      const cy = lerp(lad.bottomY, lad.topY, t);
      const side = i % 2 === 0 ? 1 : -1;
      const bx = cx + nx * (halfW + 1.8) * side;
      const by = cy + ny * (halfW + 1.8) * side;
      const color = LADDER_BULB_COLORS[i % LADDER_BULB_COLORS.length];
      const twinkle = 0.68 + 0.32 * Math.sin(timeSec * 6.2 + i * 1.45);

      // 迷你暗铜灯座
      ctx.fillStyle = '#3b2814';
      ctx.beginPath();
      ctx.arc(bx - nx * 1.2 * side, by - ny * 1.2 * side, 1.3, 0, Math.PI * 2);
      ctx.fill();

      drawOpticalGlow(ctx, bx, by, 7.2, color, 0.72 * twinkle, false);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(bx, by, 2.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 248, 0.9)';
      ctx.beginPath();
      ctx.arc(bx - 0.55, by - 0.55, 0.75, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawBuildingSnowmanPreview(ctx: CanvasRenderingContext2D, comp: CompanionEntity): void {
    const p = comp.buildProgress;
    const r0 = comp.buildBaseRadius;
    const r1 = r0 * 0.72;
    const r2 = r0 * 0.56;
    const bx = comp.buildX;
    const by = comp.y;

    ctx.save();
    ctx.translate(bx, by);
    const s0 = clamp(p / 0.32, 0.2, 1);
    this.drawShadedSnowball(ctx, 0, -r0 * s0 + 1, r0 * s0);

    if (p > 0.28) {
      const s1 = clamp((p - 0.28) / 0.32, 0, 1);
      const y1 = -r0 * 1.75 - r1 * 0.55 - (1 - s1) * 8;
      this.drawShadedSnowball(ctx, 0, y1, r1 * Math.max(0.25, s1));
    }
    if (p > 0.62) {
      const s2 = clamp((p - 0.62) / 0.34, 0, 1);
      const y2 = -r0 * 1.75 - r1 * 1.4 - r2 * 0.6 - (1 - s2) * 8;
      this.drawShadedSnowball(ctx, 0, y2, r2 * Math.max(0.25, s2));
    }
    ctx.restore();
  }

  private drawFlyingSnowball(ctx: CanvasRenderingContext2D, sb: FlyingSnowball): void {
    ctx.save();
    for (let i = 0; i < sb.trail.length - 1; i++) {
      const pt = sb.trail[i];
      const frac = (i + 1) / sb.trail.length;
      ctx.fillStyle = `rgba(255, 255, 255, ${(frac * 0.42).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, sb.radius * frac * 0.68, 0, Math.PI * 2);
      ctx.fill();
    }
    this.drawShadedSnowball(ctx, sb.x, sb.y, sb.radius);
    ctx.restore();
  }

  private drawSingleParticle(ctx: CanvasRenderingContext2D, p: CompanionParticle): void {
    const alpha = clamp(1 - p.age / p.maxAge, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rotation);

    if (p.kind === 'snow') {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();
    } else {
      this.drawFourPointStar(ctx, 0, 0, p.size, p.color);
    }
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, layer: 'ground' | 'window'): void {
    for (const p of this.particles) {
      if (p.layer !== layer) continue;
      this.drawSingleParticle(ctx, p);
    }
  }

  private drawFourPointStar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    color: string
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.beginPath();
    const inner = size * 0.34;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const rad = i % 2 === 0 ? size : inner;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
