import type { ObstacleRect } from '../types';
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
    this.spawnParticles('snow', layer, hitX, hitY, 12);
    this.spawnParticles('star', layer, comp.x, comp.y - 26, 3);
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

  /** 命中测试：返回位于 (x, y) 处的伙伴 ID（优先最上层/最近者） */
  public hitTest(x: number, y: number): string | null {
    if (!this.enabled) return null;
    let bestId: string | null = null;
    let bestDist = Infinity;

    for (let i = this.companions.length - 1; i >= 0; i--) {
      const c = this.companions[i];
      const cx = c.x;
      const cy = c.y - c.hopOffset - this.getCompanionHalfHeight(c.kind);
      const dx = x - cx;
      const dy = y - cy;
      const hitRadius = 26;
      const dist = Math.hypot(dx, dy);
      if (dist <= hitRadius && dist < bestDist) {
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
      this.spawnParticles('snow', 'window', landX, landY - 3, 10);
      this.spawnParticles('star', 'window', landX, landY - 30, 4);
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

  /** 返回所有伙伴的点击交互热区数组（供宿主透明穿透层动态开窗） */
  public getInteractiveZones(): CompanionInteractiveZone[] {
    if (!this.enabled) return [];
    const zones: CompanionInteractiveZone[] = [];

    for (const c of this.companions) {
      const h = 52;
      const w = 52;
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

  /** 分层渲染：仅绘制软件窗口顶部/底部边缘的伙伴、低窗彩灯攀爬梯子、窗顶雪球与微粒（供置顶透明伴生层使用，杜绝遮挡与重影） */
  public renderWindowLayer(ctx: CanvasRenderingContext2D, timeSec: number): void {
    if (!this.enabled) return;
    this.renderLayer(ctx, timeSec, 'window');
  }

  /** 一次性绘制底雪层与窗顶层（供浏览器预览与单窗 overlay 模式使用） */
  public render(ctx: CanvasRenderingContext2D, timeSec: number): void {
    if (!this.enabled) return;
    this.renderGroundLayer(ctx, timeSec);
    this.renderWindowLayer(ctx, timeSec);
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
    const out: ObstacleRect[] = [];
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (o.kind !== 'window' && o.kind !== 'mock-window') continue;
      if (o.width < MIN_COMPANION_WINDOW_WIDTH) continue;
      if (o.y < 0 || o.y > this.height - 28) continue;
      if (o.x + o.width <= 32 || o.x >= this.width - 32) continue;
      out.push(o);
    }
    out.sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0));
    return out;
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

    for (const obs of valid) {
      const maxX = obs.x + this.getWindowMaxOffsetX(obs) + 8;
      if (dropX < obs.x + 12 || dropX > maxX) continue;
      const topY = this.getWindowSurfaceY(obs, dropX);
      const dy = topY - dropFootY;
      if (dy >= -38 && dy <= 78) {
        const score = Math.abs(dy);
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
    comp.hopVelocity = comp.clickStreak >= 2 ? 190 : 160;
    comp.squashX = 0.85;
    comp.squashY = 1.22;

    if (comp.clickStreak === 2) {
      // 连点 2 次：害羞转圈 + 细腻微光星芒！
      comp.shyBlushTimer = 2.0;
      comp.spinAngle = Math.PI * 2 * comp.facing;
      this.spawnParticles('star', layer, comp.x, comp.y - 26, 7);
      this.spawnParticles('snow', layer, comp.x, comp.y - 18, 5);
      this.playChirpOrPop(sound, 'happy');
    } else if (comp.clickStreak >= 3) {
      // 连点 3 次+：俏皮朝鼠标方向丢一颗小彩蛋雪球！
      comp.shyBlushTimer = 1.6;
      comp.facing = clickX >= comp.x ? 1 : -1;
      this.throwEasterEggSnowballAt(comp, clickX, Math.min(clickY, comp.y - 48), sound);
      this.spawnParticles('star', layer, comp.x, comp.y - 26, 5);
      comp.clickStreak = 0;
    } else {
      this.spawnParticles('star', layer, comp.x, comp.y - 26, 4);
      this.spawnParticles('snow', layer, comp.x, comp.y - 12, 4);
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
            this.spawnParticles('snow', 'window', comp.x, winTop - 3, 10);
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
          this.spawnParticles('star', layer, comp.x + comp.facing * 12, comp.y - 26, 2);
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
          this.spawnParticles('star', layer, midX, comp.y - 26, 5);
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
          this.spawnParticles('star', layer, comp.x, comp.y - 34, 1);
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
          this.spawnParticles('star', layer, midX, comp.y - 24, 6);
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
          this.spawnParticles('star', layer, comp.x, comp.y - 34, 1);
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
                1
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
          this.spawnParticles('snow', layer, bx - comp.facing * ball.radius * 0.5, comp.y - 3, 2);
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
          this.spawnParticles('star', layer, comp.buildX, comp.y - 26, 7);
          this.spawnParticles('snow', layer, comp.buildX, comp.y - 10, 10);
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

  private findLowWindowDirectlyAbove(
    x: number,
    lowClimbWindows: ObstacleRect[],
    heightmap: SnowHeightmap
  ): ObstacleRect | null {
    for (const w of lowClimbWindows) {
      const span = this.getWindowBottomBoundsX(w);
      if (x < span.minX || x > span.maxX) continue;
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
    let bestScore = Infinity;
    for (const w of lowClimbWindows) {
      const occ = this.getLowWindowOccupancy(w.id);
      if (occ >= 2) continue;
      const span = this.getWindowBottomBoundsX(w);
      const nearestX = clamp(comp.x, span.minX + 6, Math.max(span.minX + 6, span.maxX - 6));
      const score = occ * 300 + Math.abs(nearestX - comp.x);
      if (score < bestScore) {
        bestScore = score;
        chosen = w;
      }
    }
    if (!chosen) return false;

    const span = this.getWindowBottomBoundsX(chosen);
    const approachX = clamp(comp.x, span.minX + 10, Math.max(span.minX + 10, span.maxX - 10));
    comp.climbApproachObstacleId = chosen.id;
    comp.climbApproachX = approachX;
    comp.state = 'walk';
    comp.stateTimer = 8.0;
    comp.stateElapsed = 0;
    comp.facing = approachX >= comp.x ? 1 : -1;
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
            this.spawnParticles('snow', sb.layer, sb.x, sb.y, 12);
            this.spawnParticles('star', sb.layer, cx, cy - 12, 3);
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
            this.spawnParticles('snow', sb.layer, sb.x, sb.y, 12);
            this.spawnParticles('star', sb.layer, cx, cy - 12, 4);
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
        this.spawnParticles('snow', sb.layer, sb.x, Math.min(sb.y, floorY), 8);
        this.flyingSnowballs.splice(i, 1);
      }
    }
  }

  private spawnParticles(
    kind: 'snow' | 'star',
    layer: 'ground' | 'window',
    x: number,
    y: number,
    count: number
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

    // 1. 低窗底雪攀爬彩灯小梯子（归属 window 层，供 windowFxOverlay 置顶层渲染防窗口遮挡）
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

    // 悬停/拖拽柔和暖金光环
    if (comp.hoverAmount > 0.02) {
      ctx.save();
      const glowY = drawY - this.getCompanionHalfHeight(comp.kind);
      const glowR = 28 + comp.hoverAmount * 6;
      const halo = ctx.createRadialGradient(comp.x, glowY, 4, comp.x, glowY, glowR);
      halo.addColorStop(0, `rgba(255, 244, 196, ${(0.34 * comp.hoverAmount).toFixed(3)})`);
      halo.addColorStop(0.55, `rgba(255, 224, 138, ${(0.18 * comp.hoverAmount).toFixed(3)})`);
      halo.addColorStop(1, 'rgba(255, 224, 138, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(comp.x, glowY, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 柔和冰蓝雪地/窗底接触微阴影（被推滑或抛物脱身时贴于下方底雪随离地高度柔淡）
    if (comp.surface !== 'air' && comp.state !== 'climb-ladder') {
      const shadowY = comp.state === 'plow-pushed' ? comp.plowPushBaseGroundY + 1 : comp.y + 1;
      const liftHeight = comp.state === 'plow-pushed' ? Math.max(0, comp.plowPushLiftY) : comp.hopOffset;
      const hopFade = clamp(1 - liftHeight / 48, 0.2, 1);
      ctx.save();
      ctx.fillStyle =
        comp.surface === 'window-bottom'
          ? `rgba(74, 114, 166, ${(0.24 * hopFade * comp.popScale).toFixed(3)})`
          : `rgba(116, 156, 202, ${(0.26 * hopFade * comp.popScale).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(
        comp.x,
        shadowY,
        (comp.bellySliding ? 18 : comp.state === 'nap' ? 15 : 13) * hopFade * comp.popScale,
        3.6 * hopFade * comp.popScale,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();
    }

    // 主角色矢量帧动画
    ctx.save();
    const isNapping = comp.state === 'nap';
    const breathAmp = isNapping ? 0.042 : 0.024;
    const breathScaleY = (isNapping ? 0.88 : 1) + Math.sin(comp.breathPhase) * breathAmp;
    const breathScaleX = (isNapping ? 1.12 : 1) - Math.sin(comp.breathPhase) * (breathAmp * 0.6);
    const walkBob =
      (comp.state === 'walk' && !comp.bellySliding) || comp.state === 'admire-tree'
        ? Math.abs(Math.sin(comp.walkPhase)) * 2.2
        : comp.state === 'roll-snowball'
          ? Math.abs(Math.sin(comp.walkPhase)) * 1.4
          : 0;
    const waddleTilt =
      comp.state === 'walk' && !comp.bellySliding
        ? Math.sin(comp.walkPhase) * (comp.kind === 'penguin' ? 0.095 : 0.055)
        : comp.state === 'celebrate' || comp.state === 'dance' || comp.state === 'cheer'
          ? Math.sin(comp.walkPhase * 1.2) * 0.11
          : comp.state === 'greet'
            ? Math.sin(comp.stateElapsed * 6) * 0.09
            : comp.hitReactTimer > 0
              ? Math.sin(comp.hitReactTimer * 32) * 0.14
              : 0;

    const lookUpTilt =
      comp.state === 'admire-tree'
        ? -0.14 * comp.facing
        : comp.hoverAmount * clamp(comp.lookY * 0.14, -0.14, 0.08) * comp.facing;

    // 遇铲雪车高跃空翻时绕角色重心旋转！
    if (comp.state === 'plow-jump') {
      const halfH = this.getCompanionHalfHeight(comp.kind);
      ctx.translate(comp.x, drawY - halfH);
      ctx.rotate(comp.plowJumpAngle);
      ctx.translate(0, halfH);
    } else {
      ctx.translate(comp.x, drawY - walkBob);
      ctx.rotate(comp.dragTilt + waddleTilt + lookUpTilt + comp.spinAngle * 0.12);
    }

    const spinFlipScale = comp.spinAngle !== 0 ? Math.cos(comp.spinAngle) : 1;
    const facingScale = comp.facing * (Math.abs(spinFlipScale) < 0.25 ? (spinFlipScale >= 0 ? 0.25 : -0.25) : spinFlipScale);
    ctx.scale(
      facingScale * comp.squashX * breathScaleX * comp.popScale,
      comp.squashY * breathScaleY * comp.popScale
    );

    switch (comp.kind) {
      case 'penguin':
        this.drawPenguinCompanion(ctx, comp, timeSec);
        break;
      case 'reindeer':
        this.drawReindeerCompanion(ctx, comp, timeSec);
        break;
      case 'polar-bear':
        this.drawPolarBearCompanion(ctx, comp, timeSec);
        break;
      case 'elf':
        this.drawElfCompanion(ctx, comp, timeSec);
        break;
      case 'gingerbread':
        this.drawGingerbreadCompanion(ctx, comp, timeSec);
        break;
    }

    // 打雪仗蓄力时手里捧着一颗纯白小雪球
    if (comp.state === 'snowball-fight' && comp.fightWindup > 0.05) {
      const holdX = 10 - comp.fightWindup * 6;
      const holdY = -18 - comp.fightWindup * 6;
      this.drawShadedSnowball(ctx, holdX, holdY, 4.4);
    }

    // 互相递小礼物 / 分享拐杖糖时手里捧着的精致道具！
    if (comp.state === 'share-gift') {
      const reach = Math.sin(clamp(comp.stateElapsed / 1.4, 0, 1) * Math.PI) * 4.5;
      const propX = 11.5 + reach;
      const propY = -17.5;
      if (comp.socialProp === 'gift') {
        ctx.save();
        ctx.translate(propX, propY);
        ctx.fillStyle = '#ef4444';
        traceRoundedRect(ctx, -4.5, -4.2, 9.0, 8.0, 1.5);
        ctx.fill();
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(-1.0, -4.2, 2.0, 8.0);
        ctx.fillRect(-4.5, -0.8, 9.0, 1.8);
        ctx.restore();
      } else {
        ctx.save();
        ctx.translate(propX, propY);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, 5.5);
        ctx.lineTo(0, -2.5);
        ctx.arc(-2.5, -2.5, 2.5, 0, Math.PI, true);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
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

    // 自主推滚中的渐变大雪球
    if (comp.state === 'roll-snowball' && comp.rollingBall) {
      const b = comp.rollingBall;
      const bx = comp.x + comp.facing * (13 + b.radius);
      const by = comp.y - b.radius + 1.5;

      ctx.save();
      ctx.fillStyle = 'rgba(116, 156, 202, 0.24)';
      ctx.beginPath();
      ctx.ellipse(bx, comp.y + 1, b.radius * 0.9, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      this.drawShadedSnowball(ctx, bx, by, b.radius, b.angle);
    }
  }

  // ==================== 5 位非雪人童话质感矢量角色绘制 ====================

  /** 1. 戴暖耳罩企鹅（摇摆走路 + 滑肚皮冲刺 + 爬低窗梯） */
  private drawPenguinCompanion(
    ctx: CanvasRenderingContext2D,
    comp: CompanionEntity,
    _timeSec: number
  ): void {
    const stride = Math.sin(comp.walkPhase);
    const isBlinking = comp.blinkDuration > 0 || comp.state === 'nap';
    const isSliding = comp.bellySliding && comp.state === 'walk';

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
    ctx.fillStyle = '#ff8c24';
    ctx.beginPath();
    ctx.ellipse(-4.2 + footL * 0.5, -2.0 + Math.max(0, -footL * 0.3), 4.6, 2.3, 0.08, 0, Math.PI * 2);
    ctx.ellipse(4.8 + footR * 0.5, -2.0 + Math.max(0, -footR * 0.3), 4.6, 2.3, -0.08, 0, Math.PI * 2);
    ctx.fill();

    const bodyGrad = ctx.createRadialGradient(-3, -24, 2, 0, -17, 17);
    bodyGrad.addColorStop(0, '#3a5078');
    bodyGrad.addColorStop(0.6, '#243554');
    bodyGrad.addColorStop(1, '#18243b');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(0, -16.5, 12.2, 14.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const bellyGrad = ctx.createRadialGradient(2, -16, 1, 2, -14, 11);
    bellyGrad.addColorStop(0, '#ffffff');
    bellyGrad.addColorStop(0.75, '#f6faff');
    bellyGrad.addColorStop(1, '#d3e6fa');
    ctx.fillStyle = bellyGrad;
    ctx.beginPath();
    ctx.ellipse(2.2, -14.2, 8.2, 10.6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0.5, -24.2, 5.2, 0, Math.PI * 2);
    ctx.arc(4.8, -24.2, 4.8, 0, Math.PI * 2);
    ctx.fill();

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
    ctx.save();
    ctx.translate(-9.5, -18.5);
    ctx.rotate(0.32 + flap);
    ctx.fillStyle = '#20304d';
    ctx.beginPath();
    ctx.ellipse(0, 4.2, 3.2, 7.2, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(9.6, -18.0);
    ctx.rotate(-0.28 - flap);
    ctx.fillStyle = '#263859';
    ctx.beginPath();
    ctx.ellipse(0, 3.8, 2.8, 6.4, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const eyeOffX = comp.lookX * 0.9 * comp.facing;
    const eyeOffY = comp.lookY * 0.7;
    this.drawCuteEyes(ctx, 0.4 + eyeOffX, -24.8 + eyeOffY, 5.6 + eyeOffX, -24.8 + eyeOffY, isBlinking, 1.6);

    const blushA = comp.shyBlushTimer > 0 ? 0.82 : 0.58;
    ctx.fillStyle = `rgba(255, 130, 152, ${blushA})`;
    ctx.beginPath();
    ctx.ellipse(-1.4, -22.5, 2.0, 1.2, 0, 0, Math.PI * 2);
    ctx.ellipse(7.2, -22.5, 1.8, 1.1, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ff9224';
    ctx.beginPath();
    ctx.moveTo(2.4, -23.6);
    ctx.lineTo(7.8, -22.2);
    ctx.lineTo(2.6, -20.8);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0.4, -24.5, 10.6, Math.PI * 1.08, Math.PI * 1.94);
    ctx.stroke();

    for (const mx of [-9.4, 9.8]) {
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(mx, -24.6, 3.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fca5a5';
      ctx.beginPath();
      ctx.arc(mx - 1.0, -25.8, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /** 3. 发光红鼻子鹿角铃铛驯鹿（支持红鼻高光欢跳！） */
  private drawReindeerCompanion(
    ctx: CanvasRenderingContext2D,
    comp: CompanionEntity,
    timeSec: number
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

    ctx.fillStyle = '#f8e6ce';
    ctx.beginPath();
    ctx.ellipse(-11.2, -13.5 + Math.sin(timeSec * 8 + comp.breathPhase) * 1.0, 3.4, 2.3, -0.5, 0, Math.PI * 2);
    ctx.fill();

    const legs: Array<{ x: number; off: number; color: string }> = [
      { x: -6.8, off: -legSwing, color: '#8f5226' },
      { x: 3.4, off: legSwing, color: '#8f5226' },
      { x: -4.2, off: legSwing, color: '#b87139' },
      { x: 6.2, off: -legSwing, color: '#b87139' },
    ];
    for (const lg of legs) {
      ctx.strokeStyle = lg.color;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(lg.x, -10.5);
      ctx.lineTo(lg.x + lg.off * 0.75, -2.0);
      ctx.stroke();
      ctx.fillStyle = '#4a2a14';
      ctx.beginPath();
      ctx.arc(lg.x + lg.off * 0.75, -1.6, 1.85, 0, Math.PI * 2);
      ctx.fill();
    }

    const bodyGrad = ctx.createRadialGradient(0, -16, 2, -1, -13, 13);
    bodyGrad.addColorStop(0, '#cf884a');
    bodyGrad.addColorStop(0.7, '#b26b32');
    bodyGrad.addColorStop(1, '#8c4f21');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(-0.5, -13.2, 10.6, 7.6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f4dcb8';
    ctx.beginPath();
    ctx.ellipse(2.2, -11.4, 5.5, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(2.0, -18.6);
    ctx.lineTo(9.4, -15.4);
    ctx.stroke();

    const bellSwing = Math.sin(comp.walkPhase) * 1.4;
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(9.4 + bellSwing * 0.4, -13.0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(8.5 + bellSwing * 0.4, -14.0, 1.0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#6f411e';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(1.2, -31.0);
    ctx.lineTo(-2.4, -39.5);
    ctx.moveTo(-0.5, -35.0);
    ctx.lineTo(-5.2, -36.5);
    ctx.moveTo(-1.5, -37.2);
    ctx.lineTo(1.2, -40.2);
    ctx.moveTo(6.2, -31.0);
    ctx.lineTo(9.5, -39.8);
    ctx.moveTo(7.8, -35.2);
    ctx.lineTo(12.2, -36.2);
    ctx.moveTo(8.6, -37.2);
    ctx.lineTo(6.2, -40.5);
    ctx.stroke();

    ctx.fillStyle = '#a8622b';
    ctx.beginPath();
    ctx.ellipse(-2.0, -28.2, 3.8, 2.2, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f3cba4';
    ctx.beginPath();
    ctx.ellipse(-1.8, -28.2, 2.1, 1.1, -0.4, 0, Math.PI * 2);
    ctx.fill();

    const headGrad = ctx.createRadialGradient(3, -27, 2, 4.5, -24.5, 9.5);
    headGrad.addColorStop(0, '#d68f50');
    headGrad.addColorStop(0.75, '#b66e34');
    headGrad.addColorStop(1, '#915223');
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(4.5, -25.2, 8.2, 7.6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f5dec0';
    ctx.beginPath();
    ctx.ellipse(9.8, -23.0, 4.2, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();

    const eyeOffX = comp.lookX * 0.9 * comp.facing;
    const eyeOffY = comp.lookY * 0.7;
    this.drawCuteEyes(ctx, 2.8 + eyeOffX, -26.5 + eyeOffY, 7.8 + eyeOffX, -26.5 + eyeOffY, isBlinking, 1.55);

    ctx.fillStyle = `rgba(255, 130, 148, ${comp.shyBlushTimer > 0 ? 0.78 : 0.5})`;
    ctx.beginPath();
    ctx.ellipse(1.6, -24.0, 1.8, 1.1, 0, 0, Math.PI * 2);
    ctx.fill();

    // 发光鲁道夫红鼻子（欢跳时额外璀璨增亮！）
    const pranceBoost = comp.reindeerPranceTimer > 0 ? 1.38 : 1.0;
    const glowPulse = (0.72 + 0.28 * Math.sin(timeSec * 5.2 + comp.breathPhase)) * pranceBoost;
    const glowR = 8.8 * pranceBoost;
    const noseGlow = ctx.createRadialGradient(13.0, -23.6, 0.8, 13.0, -23.6, glowR);
    noseGlow.addColorStop(0, `rgba(255, 68, 88, ${Math.min(0.95, 0.72 * glowPulse).toFixed(3)})`);
    noseGlow.addColorStop(0.5, `rgba(255, 42, 68, ${Math.min(0.45, 0.28 * glowPulse).toFixed(3)})`);
    noseGlow.addColorStop(1, 'rgba(255, 42, 68, 0)');
    ctx.fillStyle = noseGlow;
    ctx.beginPath();
    ctx.arc(13.0, -23.6, glowR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ff2638';
    ctx.beginPath();
    ctx.arc(12.8, -23.6, 2.75, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd1d6';
    ctx.beginPath();
    ctx.arc(12.0, -24.5, 0.95, 0, Math.PI * 2);
    ctx.fill();
  }

  /** 4. 戴彩球针织帽与红围巾小白熊（纯白奶油高明度色阶） */
  private drawPolarBearCompanion(
    ctx: CanvasRenderingContext2D,
    comp: CompanionEntity,
    _timeSec: number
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

    const legOff = stride * 2.5;
    for (const [lx, off] of [
      [-4.2, legOff],
      [4.4, -legOff],
    ] as const) {
      ctx.fillStyle = '#f4f9ff';
      ctx.strokeStyle = 'rgba(150, 186, 224, 0.7)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(lx + off * 0.45, -3.5 + Math.max(0, -off * 0.25), 3.7, 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const bodyGrad = ctx.createRadialGradient(-2, -16, 2, 0, -13, 12.5);
    bodyGrad.addColorStop(0, '#ffffff');
    bodyGrad.addColorStop(0.7, '#f6faff');
    bodyGrad.addColorStop(1, '#d3e6fa');
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = 'rgba(150, 186, 224, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, -13.5, 10.8, 9.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.translate(-8.8, -15.5);
    ctx.rotate(0.45 + armWave);
    ctx.fillStyle = '#f6faff';
    ctx.beginPath();
    ctx.ellipse(0, 3.2, 3.0, 5.2, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(8.8, -15.2);
    ctx.rotate(-0.45 - armWave);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(0, 3.0, 3.0, 5.2, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#e53935';
    traceRoundedRect(ctx, -8.5, -21.8, 17.0, 4.2, 2.1);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(3.5, -19.5);
    ctx.quadraticCurveTo(9.2, -17.5, 8.8, -12.0);
    ctx.lineTo(5.2, -12.2);
    ctx.quadraticCurveTo(5.2, -16.5, 1.5, -18.5);
    ctx.closePath();
    ctx.fill();

    for (const ex of [-6.8, 6.8]) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = 'rgba(150, 186, 224, 0.7)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(ex, -31.8, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffc4d4';
      ctx.beginPath();
      ctx.arc(ex, -31.8, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }

    const headGrad = ctx.createRadialGradient(-2, -29, 2, 0, -27, 10.5);
    headGrad.addColorStop(0, '#ffffff');
    headGrad.addColorStop(0.72, '#f6faff');
    headGrad.addColorStop(1, '#d3e6fa');
    ctx.fillStyle = headGrad;
    ctx.strokeStyle = 'rgba(150, 186, 224, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0.5, -26.8, 9.2, 8.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const eyeOffX = comp.lookX * 0.9 * comp.facing;
    const eyeOffY = comp.lookY * 0.7;
    this.drawCuteEyes(ctx, -2.0 + eyeOffX, -27.4 + eyeOffY, 4.0 + eyeOffX, -27.4 + eyeOffY, isBlinking, 1.45);

    ctx.fillStyle = `rgba(255, 140, 165, ${comp.shyBlushTimer > 0 ? 0.82 : 0.55})`;
    ctx.beginPath();
    ctx.ellipse(-4.4, -25.2, 2.0, 1.2, 0, 0, Math.PI * 2);
    ctx.ellipse(6.0, -25.2, 2.0, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#2c3648';
    ctx.beginPath();
    ctx.ellipse(1.5, -25.4, 2.0, 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3b475c';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0.4, -23.7, 1.3, 0, Math.PI * 0.9);
    ctx.moveTo(1.5, -24.1);
    ctx.arc(2.6, -23.7, 1.3, Math.PI * 0.1, Math.PI);
    ctx.stroke();

    ctx.save();
    ctx.translate(0.5, -33.2);
    ctx.fillStyle = '#22a06b';
    ctx.beginPath();
    ctx.arc(0, 0, 7.6, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(-6.8, -3.5, 13.6, 2.3);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(150, 186, 224, 0.6)';
    ctx.lineWidth = 0.9;
    traceRoundedRect(ctx, -8.2, -1.6, 16.4, 3.2, 1.6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, -8.8, 3.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  /** 5. 绿尖帽红领结圣诞小精灵（支持搭彩灯梯子攀爬肢体动画） */
  private drawElfCompanion(
    ctx: CanvasRenderingContext2D,
    comp: CompanionEntity,
    _timeSec: number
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

    const legA = stride * (isClimbing ? 3.8 : 2.8);
    const legB = -legA;
    for (const [lx, off] of [
      [-3.2, legA],
      [3.4, legB],
    ] as const) {
      const footY = -1.8 + (isClimbing ? off * 0.7 : Math.max(0, -off * 0.4));
      ctx.strokeStyle = '#1d8a52';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(lx, -10.5);
      ctx.lineTo(lx + (isClimbing ? 0 : off * 0.55), footY - 1.2);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(lx - 1.2, -6.4);
      ctx.lineTo(lx + 1.4, -6.4);
      ctx.stroke();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.ellipse(lx + 1.5 + (isClimbing ? 0 : off * 0.55), footY, 4.0, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(lx + 5.2 + (isClimbing ? 0 : off * 0.55), footY - 1.0, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#1e9e5a';
    ctx.beginPath();
    ctx.moveTo(-6.2, -21.5);
    ctx.lineTo(6.2, -21.5);
    ctx.lineTo(8.8, -9.8);
    ctx.lineTo(-8.8, -9.8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#252a34';
    ctx.fillRect(-7.4, -14.8, 14.8, 2.8);
    ctx.fillStyle = '#fbbf24';
    traceRoundedRect(ctx, -2.2, -15.3, 4.4, 3.8, 0.9);
    ctx.fill();

    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(-6.6, -21.6);
    ctx.lineTo(-3.2, -17.4);
    ctx.lineTo(0, -20.0);
    ctx.lineTo(3.2, -17.4);
    ctx.lineTo(6.6, -21.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ff3b4e';
    ctx.beginPath();
    ctx.moveTo(0, -21.2);
    ctx.lineTo(-4.4, -23.0);
    ctx.lineTo(-4.4, -19.2);
    ctx.closePath();
    ctx.moveTo(0, -21.2);
    ctx.lineTo(4.4, -23.0);
    ctx.lineTo(4.4, -19.2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(0, -21.2, 1.35, 0, Math.PI * 2);
    ctx.fill();

    for (const side of [-1, 1] as const) {
      ctx.save();
      ctx.translate(side * 6.5, -19.5);
      const rot = isClimbing
        ? side === 1
          ? -1.45 + armPhase * 0.45
          : 1.45 - armPhase * 0.45
        : side * (-0.35 + armPhase);
      ctx.rotate(rot);
      ctx.strokeStyle = '#1e9e5a';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(side * 6.0, 4.5);
      ctx.stroke();
      ctx.fillStyle = '#ffe0c4';
      ctx.beginPath();
      ctx.arc(side * 6.5, 4.8, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = '#ffd6b4';
    ctx.beginPath();
    ctx.moveTo(-6.8, -28.0);
    ctx.lineTo(-11.6, -29.8);
    ctx.lineTo(-6.6, -25.4);
    ctx.closePath();
    ctx.moveTo(6.8, -28.0);
    ctx.lineTo(11.6, -29.8);
    ctx.lineTo(6.6, -25.4);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffe2c7';
    ctx.beginPath();
    ctx.ellipse(0, -27.6, 7.6, 7.0, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#7c4a24';
    ctx.beginPath();
    ctx.arc(0, -30.5, 7.4, Math.PI * 1.05, Math.PI * 1.95);
    ctx.fill();

    const eyeOffX = comp.lookX * 0.85 * comp.facing;
    const eyeOffY = comp.lookY * 0.65;
    this.drawCuteEyes(ctx, -2.2 + eyeOffX, -28.0 + eyeOffY, 3.2 + eyeOffX, -28.0 + eyeOffY, isBlinking, 1.4);

    ctx.fillStyle = `rgba(255, 130, 146, ${comp.shyBlushTimer > 0 ? 0.82 : 0.55})`;
    ctx.beginPath();
    ctx.ellipse(-4.4, -26.0, 1.7, 1.1, 0, 0, Math.PI * 2);
    ctx.ellipse(5.2, -26.0, 1.7, 1.1, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#9c4c38';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(0.5, -25.6, 2.4, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    ctx.save();
    ctx.translate(0, -33.2);
    const tipBob = Math.sin(comp.walkPhase) * 1.5;
    ctx.fillStyle = '#1a9454';
    ctx.beginPath();
    ctx.moveTo(-8.4, 0.8);
    ctx.quadraticCurveTo(-2, -13.5, -8.5 + tipBob, -12.5);
    ctx.quadraticCurveTo(4.5, -13.5, 8.4, 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    traceRoundedRect(ctx, -8.8, -1.6, 17.6, 3.4, 1.7);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(-8.8 + tipBob, -12.4, 2.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** 6. 糖霜笑脸彩扣姜饼人 */
  private drawGingerbreadCompanion(
    ctx: CanvasRenderingContext2D,
    comp: CompanionEntity,
    _timeSec: number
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

    const cookieGrad = ctx.createRadialGradient(-2, -20, 2, 0, -16, 18);
    cookieGrad.addColorStop(0, '#d98f4a');
    cookieGrad.addColorStop(0.7, '#be7030');
    cookieGrad.addColorStop(1, '#99531d');

    ctx.strokeStyle = '#753c13';
    ctx.lineWidth = 1.25;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const legA = stride * 2.5;
    for (const [lx, off] of [
      [-4.2, legA],
      [4.2, -legA],
    ] as const) {
      ctx.fillStyle = cookieGrad;
      ctx.beginPath();
      ctx.ellipse(lx + off * 0.45, -5.2 + Math.max(0, -off * 0.3), 3.6, 5.2, off * 0.04, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(lx - 2.6 + off * 0.45, -3.8);
      ctx.quadraticCurveTo(lx + off * 0.45, -2.2, lx + 2.6 + off * 0.45, -3.8);
      ctx.stroke();
      ctx.strokeStyle = '#753c13';
      ctx.lineWidth = 1.25;
    }

    ctx.fillStyle = cookieGrad;
    ctx.beginPath();
    ctx.ellipse(0, -15.0, 9.2, 8.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    for (const side of [-1, 1] as const) {
      ctx.save();
      ctx.translate(side * 8.2, -17.8);
      ctx.rotate(side * (-0.35 + armWave));
      ctx.fillStyle = cookieGrad;
      ctx.beginPath();
      ctx.ellipse(side * 3.2, 1.2, 5.0, 3.1, side * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(side * 4.2, -1.2);
      ctx.quadraticCurveTo(side * 5.6, 1.2, side * 4.2, 3.6);
      ctx.stroke();
      ctx.restore();
    }

    const buttons: Array<{ y: number; color: string }> = [
      { y: -17.2, color: '#ef4444' },
      { y: -12.4, color: '#22c55e' },
    ];
    for (const btn of buttons) {
      ctx.fillStyle = btn.color;
      ctx.beginPath();
      ctx.arc(0.8, btn.y, 2.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.beginPath();
      ctx.arc(0.1, btn.y - 0.8, 0.75, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(0.6, -21.6);
    ctx.lineTo(-3.4, -23.3);
    ctx.lineTo(-3.4, -19.9);
    ctx.closePath();
    ctx.moveTo(0.6, -21.6);
    ctx.lineTo(4.6, -23.3);
    ctx.lineTo(4.6, -19.9);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(0.6, -21.6, 1.25, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = cookieGrad;
    ctx.strokeStyle = '#753c13';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(0.3, -28.2, 8.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-6.2, -32.6);
    ctx.quadraticCurveTo(-3.2, -36.0, 0.2, -33.2);
    ctx.quadraticCurveTo(3.4, -36.2, 6.4, -32.6);
    ctx.stroke();

    const eyeOffX = comp.lookX * 0.85 * comp.facing;
    const eyeOffY = comp.lookY * 0.65;
    this.drawCuteEyes(ctx, -2.0 + eyeOffX, -29.0 + eyeOffY, 3.6 + eyeOffX, -29.0 + eyeOffY, isBlinking, 1.5);

    ctx.fillStyle = `rgba(255, 138, 152, ${comp.shyBlushTimer > 0 ? 0.85 : 0.65})`;
    ctx.beginPath();
    ctx.ellipse(-4.2, -26.8, 1.9, 1.2, 0, 0, Math.PI * 2);
    ctx.ellipse(5.5, -26.8, 1.9, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.85;
    ctx.beginPath();
    ctx.arc(0.8, -26.8, 3.3, 0.14 * Math.PI, 0.86 * Math.PI);
    ctx.stroke();
  }

  private drawCuteEyes(
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    blinking: boolean,
    radius: number
  ): void {
    if (blinking) {
      ctx.strokeStyle = '#1e2433';
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1 - radius, y1);
      ctx.quadraticCurveTo(x1, y1 + 1.1, x1 + radius, y1);
      ctx.moveTo(x2 - radius, y2);
      ctx.quadraticCurveTo(x2, y2 + 1.1, x2 + radius, y2);
      ctx.stroke();
      return;
    }

    ctx.fillStyle = '#1e2433';
    ctx.beginPath();
    ctx.arc(x1, y1, radius, 0, Math.PI * 2);
    ctx.arc(x2, y2, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x1 - radius * 0.3, y1 - radius * 0.35, radius * 0.38, 0, Math.PI * 2);
    ctx.arc(x2 - radius * 0.3, y2 - radius * 0.35, radius * 0.38, 0, Math.PI * 2);
    ctx.fill();
  }

  // ==================== 道具、梯子、雪球、气泡与粒子绘制 ====================

  /** 与 SnowHeightmap / SnowPhysicsSystem 100% 统一的纯白奶油雪球着色 */
  private drawShadedSnowball(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    rollAngle = 0
  ): void {
    const r = Math.max(2, radius);
    const grad = ctx.createRadialGradient(x - r * 0.34, y - r * 0.36, r * 0.08, x, y, r * 1.05);
    grad.addColorStop(0.0, '#ffffff');
    grad.addColorStop(0.55, '#f6faff');
    grad.addColorStop(0.84, '#d3e6fa');
    grad.addColorStop(1.0, '#b7d3f2');

    ctx.save();
    ctx.fillStyle = grad;
    ctx.strokeStyle = 'rgba(150, 186, 224, 0.58)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 左上纯白微光晶点
    if (r >= 5) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.arc(x - r * 0.32, y - r * 0.34, Math.max(1.1, r * 0.16), 0, Math.PI * 2);
      ctx.fill();
    }

    if (rollAngle !== 0 && r >= 6) {
      ctx.fillStyle = 'rgba(183, 211, 242, 0.52)';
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
    const halfW = 7.5;

    ctx.save();
    ctx.lineCap = 'round';

    for (const side of [-1, 1] as const) {
      const ox = nx * halfW * side;
      const oy = ny * halfW * side;
      ctx.strokeStyle = '#1f7a47';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(lad.bottomX + ox, lad.bottomY + oy);
      ctx.lineTo(lad.topX + ox, lad.topY + oy);
      ctx.stroke();

      ctx.strokeStyle = '#3cc174';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(lad.bottomX + ox - 0.6, lad.bottomY + oy);
      ctx.lineTo(lad.topX + ox - 0.6, lad.topY + oy);
      ctx.stroke();
    }

    const rungCount = Math.max(2, Math.min(12, Math.round(len / 14)));
    for (let i = 1; i < rungCount; i++) {
      const t = i / rungCount;
      const cx = lerp(lad.bottomX, lad.topX, t);
      const cy = lerp(lad.bottomY, lad.topY, t);

      ctx.strokeStyle = '#d98a42';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx - nx * halfW, cy - ny * halfW);
      ctx.lineTo(cx + nx * halfW, cy + ny * halfW);
      ctx.stroke();

      const side = i % 2 === 0 ? 1 : -1;
      const bx = cx + nx * (halfW + 1.4) * side;
      const by = cy + ny * (halfW + 1.4) * side;
      const color = LADDER_BULB_COLORS[i % LADDER_BULB_COLORS.length];
      const twinkle = 0.65 + 0.35 * Math.sin(timeSec * 6.5 + i * 1.4);

      ctx.save();
      ctx.globalAlpha = twinkle * 0.45;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(bx, by, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(bx, by, 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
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

  private drawParticles(ctx: CanvasRenderingContext2D, layer: 'ground' | 'window'): void {
    for (const p of this.particles) {
      if (p.layer !== layer) continue;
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
