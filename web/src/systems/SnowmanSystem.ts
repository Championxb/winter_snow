import type { SoundEngine } from '../audio/SoundEngine';
import type {
  ObstacleRect,
  SnowmanArmStyle,
  SnowmanBodyType,
  SnowmanButtonStyle,
  SnowmanData,
  SnowmanExpression,
  SnowmanHat,
  SnowmanProp,
  SnowmanScarfStyle,
} from '../types';
import {
  getKnitWoolPattern,
  getPackedSnowGrainPattern,
  getWeatheredBarkPattern,
} from '../utils/MaterialTextures';
import { drawOpticalGlow, getSharedSceneLighting, getSnowGrainCanvas } from '../utils/OpticalLights';
import {
  getEffectiveWindowZ,
  isPointOccludedByUpperWindow,
  isWindowObstacle,
  sortWindowsBackToFront,
  withWindowOcclusionClip,
} from '../utils/WindowOcclusion';
import type {
  CompanionPeerInfo,
  ExternalSnowballHitEvent,
  PlowCollisionZoneLike,
} from './ChristmasCompanionSystem';
import type { SnowHeightmap } from './SnowHeightmap';

export type BranchStyle = Exclude<SnowmanArmStyle, 'none'>;

export type SnowmanPhysicsState = 'grounded' | 'airborne' | 'tipping' | 'tumbling' | 'dragging';
export type SnowmanStability = 'stable' | 'precarious' | 'unstable';

/** 活雪人自主行为状态（成型定型后无缝活化，完整保留个性化 DNA 装扮与物理互动） */
export type LiveSnowmanAIState =
  | 'settling'
  | 'idle'
  | 'walk'
  | 'wave'
  | 'snowball-fight'
  | 'roll-snowball'
  | 'celebrate'
  | 'plow-jump'
  | 'plow-pushed';

/** 雪橇礼盒砸中雪人/雪球/树枝时的移除反馈 */
export interface SnowmanImpactRemoveResult {
  removed: boolean;
  kind?: 'snowman' | 'loose-ball' | 'branch';
  label?: string;
  x?: number;
  y?: number;
}

/** 可选外部物理表面与运动学数据提供器（由 SceneManager 接入 SnowPhysicsSystem，缺省时内部自动计算） */
export interface SnowmanSurfaceProviders {
  getWindowSnowY?: (obstacleId: string, x: number) => number | null;
  getWindowSnowDepth?: (obstacleId: string, x: number) => number;
  getWindowCapSlope?: (obstacleId: string, x: number) => number;
  getWindowKinematics?: (
    obstacleId: string
  ) => { vx: number; vy: number; ax: number; ay: number } | null;
  /** 在刚打开、积雪尚薄的软件窗口顶起球时按需回填一层柔白雪底托住雪人 */
  seedWindowSnow?: (obstacleId: string, x: number, amount?: number) => void;
}

/** 单个雪人实时物理快照（供单测断言与 UI 状态查询） */
export interface SnowmanPhysicsSnapshot {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  tilt: number;
  state: SnowmanPhysicsState;
  stability: SnowmanStability;
  supportRatio: number;
  anchorMode: 'ground' | 'window';
  obstacleId?: string;
  bodyType: SnowmanBodyType;
  dnaSeed: number;
  scaleFactor: number;
}

export interface FallenBranch {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  length: number;
  style: BranchStyle;
  state: 'falling' | 'grounded' | 'dragging' | 'flying';
  anchorMode: 'ground' | 'window';
  obstacleId?: string;
  windowXRatio?: number;
  glowPhase: number;
  /** 双击自动飞往雪人肩膀装配的抛物线动画状态 */
  flyTarget?: {
    snowmanId: string;
    side: 'left' | 'right';
    startX: number;
    startY: number;
    progress: number;
  };
}

interface ArmSlotInfo {
  snowmanId: string;
  side: 'left' | 'right';
  x: number;
  y: number;
  hasArm: boolean;
}

/** 单个雪球的预计算手搓有机轮廓谐波参数（避免渲染期每帧随机抖动） */
interface OrganicContourDNA {
  scaleX: number;
  scaleY: number;
  /** 12 方向固定角度的归一化半径扰动倍率 */
  radii: number[];
  /** 2~3 个雪晶微闪点（相对球心归一化坐标与相位） */
  sparkles: Array<{ nx: number; ny: number; phase: number; freq: number; size: number }>;
}

/** 由 dnaSeed 确定性派生的完整雪人个体外观基因，确保每一只雪人都独一无二 */
interface SnowmanDNA {
  seed: number;
  bodyType: SnowmanBodyType;
  scarfStyle: SnowmanScarfStyle;
  buttonStyle: SnowmanButtonStyle;
  baseContour: OrganicContourDNA;
  midContour: OrganicContourDNA;
  headContour: OrganicContourDNA;
  /** 整体自然站姿轻微歪斜与俏皮歪头角（弧度） */
  naturalLean: number;
  headTilt: number;
  hatTilt: number;
  /** 胡萝卜鼻朝向（-1 左 / +1 右）、微扬角与尺寸比例 */
  noseDir: -1 | 1;
  nosePitch: number;
  noseLenRatio: number;
  noseThickRatio: number;
  /** 柔和腮红强度 [0, 1] 与表情微偏移 */
  blushAlpha: number;
  eyeScale: number;
  smileCurve: number;
  /** 纽扣数量（2 或 3 颗）与水平微错落 */
  buttonCount: 2 | 3;
  buttonJitter: number[];
  /** 左右手臂自然抬起角度差与围巾飘动相位 */
  leftArmBaseAngle: number;
  rightArmBaseAngle: number;
  scarfPhase: number;
  scarfTailLen: number;
  /** 针织帽/耳罩/格纹围巾的二级配色 */
  hatPrimaryColor: string;
  hatAccentColor: string;
  scarfAccentColor: string;
  /** 受光偏置（暖金受光方向微差异） */
  lightDirX: number;
  breatheFreq: number;
  breathePhase: number;
  /** 球间咬合紧密度（胖梨/矮萌更紧实，高挑更挺拔） */
  stackNesting: number;
}

/** 物理支撑面评估结果 */
interface SupportEvaluation {
  anchorMode: 'ground' | 'window';
  obstacleId?: string;
  windowRect?: ObstacleRect;
  surfaceY: number;
  slopeAngle: number;
  supportRatio: number;
  overhangDir: -1 | 0 | 1;
  stability: SnowmanStability;
  supportWidth: number;
  windowXRatio?: number;
}

/** 拖拽/悬空放球时的实时物理落点投影预览 */
interface LandingPreview {
  fromX: number;
  fromY: number;
  targetX: number;
  targetY: number;
  radius: number;
  anchorMode: 'ground' | 'window';
  obstacleId?: string;
  stability: SnowmanStability;
  slopeAngle: number;
  supportRatio: number;
}

/** 鼠标点击/拖拽雪层可堆砌表面的精准探测结果 */
export interface SnowBuildSurfaceHit {
  kind: 'ground' | 'window';
  surfaceY: number;
  obstacleId?: string;
  depth: number;
  windowXRatio?: number;
}

/** 雪人高处坠落摔碎后飞散的配饰残件（帽子/围巾/胡萝卜鼻/树枝手臂/手持物） */
interface ShatterAccessoryPiece {
  kind: 'hat' | 'scarf' | 'carrot' | 'branch' | 'prop';
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  life: number;
  maxLife: number;
  scale: number;
  color: string;
  accentColor: string;
  hat?: SnowmanHat;
  branchStyle?: BranchStyle;
  prop?: SnowmanProp;
}

/** 摔碎撞击瞬间的蓬松雪雾冲击云团 */
interface ShatterImpactCloud {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
}

/** 倾倒、滑落、砸地与优雅删除时崩落的立体滚动雪块/雪粉消散雾粒 */
interface TumblingSnowChunk {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  angle: number;
  spin: number;
  life: number;
  maxLife: number;
  isPowder: boolean;
  /** 删除雪人时生成的柔光雪粉消散雾（低重力慢漂 + 轻柔扩散淡出） */
  isDispersionMist?: boolean;
}

interface ObstacleKinematics {
  x: number;
  y: number;
  width: number;
  height: number;
  vx: number;
  vy: number;
  ax: number;
  ay: number;
}

interface SnowmanRuntime {
  data: SnowmanData;
  dna: SnowmanDNA;
  /** 当前真实世界脚底坐标（含空中下落、倾倒与滑落态） */
  worldX: number;
  worldY: number;
  vx: number;
  vy: number;
  physState: SnowmanPhysicsState;
  stability: SnowmanStability;
  supportRatio: number;
  /** 当前地形坡度与自然平衡倾角 */
  groundSlope: number;
  restTilt: number;
  /** 弹性蹦跳与挤压回弹（squash > 0 压扁变宽，squash < 0 拉长变窄） */
  bounceY: number;
  bounceVel: number;
  squash: number;
  squashVel: number;
  /** 摆动倾角（叠加在 restTilt 上）与角速度 */
  wobble: number;
  wobbleVel: number;
  /** 失衡倾倒与滚落状态参数 */
  tipDir: -1 | 1;
  tipAngle: number;
  tipAngularVel: number;
  tipPivotX: number;
  tipPivotY: number;
  tumbleAngle: number;
  tumbleSpin: number;
  chunkEmitAccum: number;
  /** 刚从某窗口边缘翻落时短暂忽略该窗口，避免立即卡回边角 */
  ignoreObstacleId?: string;
  ignoreObstacleTimer: number;
  /** 拖拽提拉时的柔和钟摆晃动角 */
  dragSwing: number;
  dragSwingVel: number;
  /** 围巾飘动平滑角度 */
  scarfFlutter: number;
  blinkTimer: number;
  isBlinking: boolean;
  /** 兼容旧版逻辑标志 */
  fallingFromWindow: boolean;
  fallY: number;
  fallVy: number;
  /** 自由落体/翻滚坠落起点 Y（用于高处坠落摔碎高度判定，安全站立时为 null） */
  fallStartY: number | null;
  /** 首次进入 update 时是否已完成世界坐标初始化 */
  initializedPos: boolean;

  // --- 活雪人自主行为大脑（成型定型后自动参与漫步、打雪仗、滚雪球、挥手互动与铲雪车分级反应） ---
  aiState: LiveSnowmanAIState;
  /** 刚堆好/放置/恢复位置后的短暂定型观察缓冲，确保平衡与位置稳定后再悠闲启程 */
  settleGraceTimer: number;
  aiTimer: number;
  aiElapsed: number;
  aiFacing: 1 | -1;
  aiWalkSpeed: number;
  aiWalkPhase: number;
  aiFightCooldown: number;
  aiSocialCooldown: number;
  aiRollCooldown: number;
  aiPlowCooldown: number;
  aiCheckAccum: number;
  aiTargetPeerId: string | null;
  aiTargetExternal: boolean;
  aiTargetX: number;
  aiThrowsLeft: number;
  aiThrowCooldown: number;
  aiWindup: number;
  aiRollingBall: { radius: number; targetRadius: number; angle: number } | null;
  /** 遇铲雪车个性反应：敏捷跃顶（jump） vs 呆萌被推滑行（pushed） */
  plowReaction: 'jump' | 'pushed';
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
  plowLandingSquashTimer: number;
  hitReactTimer: number;
}

interface LiveSnowmanFlyingBall {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  throwerId: string;
  targetId: string;
  targetExternal: boolean;
  layer: 'ground' | 'window';
  obstacleId?: string;
  age: number;
  maxAge: number;
  trail: Array<{ x: number; y: number }>;
}

interface LiveSnowmanParticle {
  kind: 'heart' | 'star' | 'snow';
  layer: 'ground' | 'window';
  obstacleId?: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  maxAge: number;
  color: string;
}

type ExtendedSoundLike = SoundEngine & {
  playSnowballThrow?: () => void;
  playSnowballHit?: () => void;
  playSnowShatter?: (intensity?: number) => void;
  playCompanionChirp?: (mood?: 'happy' | 'throw' | 'land' | 'build') => void;
};

export interface SnowballStackItem {
  id: string;
  xRatio: number;
  anchorMode: 'ground' | 'window';
  obstacleId?: string;
  windowXRatio?: number;
  /** 从底到顶已堆叠的 1~2 个雪球（各自保留独立大小、微偏移与有机轮廓种子） */
  balls: Array<{ radius: number; offsetX: number; seed?: number }>;
  createdAt: number;
  fallingFromWindow?: boolean;
  fallY?: number;
  fallVy?: number;
  /** 新增：支持半空下落、水平滑移、窗沿滚落与挤压回弹物理 */
  fallX?: number;
  fallVx?: number;
  squash?: number;
  squashVel?: number;
  rollAngle?: number;
  ignoreObstacleId?: string;
  ignoreObstacleTimer?: number;
}

interface RollingSnowball {
  x: number;
  y: number;
  startX: number;
  startY: number;
  radius: number;
  angle: number;
  dragDist: number;
  anchorMode: 'ground' | 'window';
  obstacleId?: string;
  windowXRatio?: number;
  /** 若在半空开始捏球，松手后受重力自由下落至下方最近支撑面 */
  airborneSpawn: boolean;
  /** 若开始时点在某个半成品雪球上方，则记录目标底座以便直观叠放 */
  targetStackId: string | null;
  seed: number;
}

interface DraggingLooseStack {
  stackId: string;
  x: number;
  y: number;
  startX: number;
  startY: number;
  lastX: number;
  vx: number;
  moved: boolean;
}

interface DraggingFinishedSnowman {
  id: string;
  x: number;
  y: number;
  startX: number;
  startY: number;
  grabOffsetX: number;
  grabOffsetY: number;
  lastX: number;
  lastMoveAt: number;
  vx: number;
  moved: boolean;
}

const MAX_SNOWMEN = 14;
const MAX_LOOSE_STACKS = 10;
const MAX_FALLEN_BRANCHES = 6;
const MAX_SNOW_CHUNKS = 120;
const GRAVITY = 940;
const STEEP_SLOPE_THRESHOLD = 0.36; // ~20.6° 极陡雪坡触发失衡滑落
const EDGE_TIP_SUPPORT_THRESHOLD = 0.58; // 底座支撑占比低于 58% 时触发边缘倾倒
const EDGE_WARN_SUPPORT_THRESHOLD = 0.82; // 低于 82% 显示橙红预警环与紧张微晃

const BRANCH_STYLES: BranchStyle[] = ['twig', 'pine-berry', 'forked'];
const BODY_TYPES: SnowmanBodyType[] = ['pear', 'tall', 'chubby-mini', 'tilted-playful'];
const HAT_POOL: SnowmanHat[] = ['beanie', 'santa', 'tophat', 'green-tophat', 'earmuffs'];
const EXPRESSION_POOL: SnowmanExpression[] = ['smile', 'wink', 'joy', 'curious', 'shy'];
const SCARF_STYLES: SnowmanScarfStyle[] = ['plaid', 'stripe', 'fluffy'];
const BUTTON_STYLES: SnowmanButtonStyle[] = ['coal', 'pinecone', 'wood'];
const SCARF_COLORS = ['#b52b35', '#2a7b6f', '#c97b36', '#3e6b94', '#7a497f', '#a63a50', '#2e6f40'];
const BEANIE_PALETTES: Array<[string, string]> = [
  ['#247158', '#f2cf66'],
  ['#a82d3c', '#f7e5c0'],
  ['#2f547e', '#e8b95b'],
  ['#7c4668', '#f5d7a1'],
  ['#b5652c', '#fff0cf'],
];
const EARMUFF_PALETTES: Array<[string, string]> = [
  ['#b83344', '#fff2dc'],
  ['#2b7a78', '#f7df9c'],
  ['#c97b36', '#fff5e4'],
  ['#6c4a82', '#f7e0c6'],
];

export const BRANCH_STYLE_LABEL: Record<BranchStyle, string> = {
  twig: '天然分叉枯枝',
  'pine-berry': '红果松针枝',
  forked: '俏皮雪霜小丫杈',
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** 32 位确定性哈希，用于为历史存档/预设雪人自动派生唯一基因种子 */
function hashStringToSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h || 1337) >>> 0;
}

/** 轻量可复现 Mulberry32 伪随机数生成器 */
function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 构建单个手搓雪球的预计算有机轮廓基因（非机械正圆，底部略受重力压平） */
function buildOrganicContour(
  rand: () => number,
  scaleX: number,
  scaleY: number,
  irregularity: number,
  flattenBottom: boolean
): OrganicContourDNA {
  const count = 12;
  const a2 = (rand() - 0.5) * 2 * irregularity * 0.72;
  const a3 = (rand() - 0.5) * 2 * irregularity * 0.85;
  const a4 = (rand() - 0.5) * 2 * irregularity * 0.45;
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const p4 = rand() * Math.PI * 2;

  const radii: number[] = [];
  for (let i = 0; i < count; i++) {
    const theta = (i / count) * Math.PI * 2;
    let r =
      1 +
      a2 * Math.cos(2 * theta + p2) +
      a3 * Math.cos(3 * theta + p3) +
      a4 * Math.cos(4 * theta + p4);
    // 底座底部受重力轻微坐平、两侧略微外膨，呈现真实手捏坐雪质感
    const sinT = Math.sin(theta);
    if (flattenBottom && sinT > 0.35) {
      const flat = (sinT - 0.35) / 0.65;
      r *= 1 - flat * 0.095;
    }
    radii.push(clamp(r, 0.87, 1.13));
  }

  const sparkleCount = 2 + Math.floor(rand() * 3);
  const sparkles: OrganicContourDNA['sparkles'] = [];
  for (let i = 0; i < sparkleCount; i++) {
    const ang = -Math.PI * 0.92 + rand() * Math.PI * 0.95;
    const dist = 0.22 + rand() * 0.52;
    sparkles.push({
      nx: Math.cos(ang) * dist,
      ny: Math.sin(ang) * dist,
      phase: rand() * Math.PI * 2,
      freq: 1.8 + rand() * 2.4,
      size: 0.75 + rand() * 0.95,
    });
  }

  return { scaleX, scaleY, radii, sparkles };
}

/** 按基因种子与可选外观覆盖构建完整雪人 DNA */
function buildSnowmanDNA(data: SnowmanData): SnowmanDNA {
  const seed =
    typeof data.dnaSeed === 'number' && Number.isFinite(data.dnaSeed)
      ? data.dnaSeed >>> 0
      : hashStringToSeed(`${data.id}|${Math.round(data.xRatio * 1000)}|${data.baseRadius}|${data.hat}`);
  const rand = createRng(seed);

  const bodyType: SnowmanBodyType =
    data.bodyType ??
    ((data.balls ?? 3) === 2 && rand() < 0.6
      ? 'chubby-mini'
      : BODY_TYPES[Math.floor(rand() * BODY_TYPES.length)]);

  const scarfStyle: SnowmanScarfStyle =
    data.scarfStyle ?? SCARF_STYLES[Math.floor(rand() * SCARF_STYLES.length)];

  const buttonStyle: SnowmanButtonStyle =
    data.buttonStyle ?? BUTTON_STYLES[Math.floor(rand() * BUTTON_STYLES.length)];

  let baseSX = 1.06;
  let baseSY = 0.94;
  let midSX = 1.03;
  let midSY = 0.96;
  let headSX = 1.04;
  let headSY = 0.97;
  let naturalLean = (rand() - 0.5) * 0.08;
  let headTilt = (rand() - 0.5) * 0.14;
  let stackNesting = 0.74;

  if (bodyType === 'pear') {
    baseSX = 1.14 + rand() * 0.1;
    baseSY = 0.86 + rand() * 0.07;
    midSX = 1.06 + rand() * 0.08;
    midSY = 0.90 + rand() * 0.06;
    headSX = 1.03 + rand() * 0.06;
    headSY = 0.95 + rand() * 0.05;
    stackNesting = 0.70;
  } else if (bodyType === 'tall') {
    baseSX = 0.95 + rand() * 0.07;
    baseSY = 1.02 + rand() * 0.07;
    midSX = 0.93 + rand() * 0.07;
    midSY = 1.02 + rand() * 0.06;
    headSX = 0.98 + rand() * 0.06;
    headSY = 1.00 + rand() * 0.06;
    stackNesting = 0.80;
  } else if (bodyType === 'chubby-mini') {
    baseSX = 1.16 + rand() * 0.1;
    baseSY = 0.82 + rand() * 0.07;
    midSX = 1.12 + rand() * 0.08;
    midSY = 0.87 + rand() * 0.06;
    headSX = 1.08 + rand() * 0.07;
    headSY = 0.94 + rand() * 0.06;
    stackNesting = 0.67;
  } else {
    // tilted-playful 歪头俏皮型
    const side = rand() > 0.5 ? 1 : -1;
    baseSX = 1.04 + rand() * 0.09;
    baseSY = 0.92 + rand() * 0.08;
    midSX = 1.01 + rand() * 0.08;
    midSY = 0.94 + rand() * 0.07;
    headSX = 1.05 + rand() * 0.07;
    headSY = 0.95 + rand() * 0.06;
    naturalLean = side * (0.045 + rand() * 0.055);
    headTilt = side * (0.11 + rand() * 0.11);
    stackNesting = 0.73;
  }

  const baseContour = buildOrganicContour(rand, baseSX, baseSY, 0.074, true);
  const midContour = buildOrganicContour(rand, midSX, midSY, 0.066, false);
  const headContour = buildOrganicContour(rand, headSX, headSY, 0.052, false);

  const noseDir: -1 | 1 = rand() > 0.44 ? 1 : -1;
  const nosePitch = (rand() - 0.58) * 0.42; // 偏微扬更显俏皮生动
  const noseLenRatio = 0.48 + rand() * 0.28;
  const noseThickRatio = 0.14 + rand() * 0.07;

  const beaniePair = BEANIE_PALETTES[Math.floor(rand() * BEANIE_PALETTES.length)];
  const earmuffPair = EARMUFF_PALETTES[Math.floor(rand() * EARMUFF_PALETTES.length)];
  const isEarmuffs = data.hat === 'earmuffs';
  const hatPrimaryColor = isEarmuffs ? earmuffPair[0] : beaniePair[0];
  const hatAccentColor = isEarmuffs ? earmuffPair[1] : beaniePair[1];

  const scarfAccents = ['#f5d78c', '#f4efe6', '#2a6f4e', '#d94848', '#ffcf70'];
  const scarfAccentColor = scarfAccents[Math.floor(rand() * scarfAccents.length)];

  const buttonCount: 2 | 3 = bodyType === 'chubby-mini' && rand() < 0.55 ? 2 : 3;
  const buttonJitter = [(rand() - 0.5) * 0.16, (rand() - 0.5) * 0.16, (rand() - 0.5) * 0.16];

  const hatTilt =
    bodyType === 'tilted-playful'
      ? headTilt * 0.75 + (rand() - 0.5) * 0.12
      : (rand() - 0.5) * 0.22;

  const blushBase =
    data.expression === 'shy'
      ? 0.48
      : data.expression === 'joy' || bodyType === 'chubby-mini'
        ? 0.32
        : 0.16 + rand() * 0.14;

  return {
    seed,
    bodyType,
    scarfStyle,
    buttonStyle,
    baseContour,
    midContour,
    headContour,
    naturalLean,
    headTilt,
    hatTilt,
    noseDir,
    nosePitch,
    noseLenRatio,
    noseThickRatio,
    blushAlpha: blushBase,
    eyeScale: data.expression === 'curious' ? 1.24 : 0.92 + rand() * 0.22,
    smileCurve: 0.85 + rand() * 0.35,
    buttonCount,
    buttonJitter,
    leftArmBaseAngle: 0.22 + rand() * 0.48,
    rightArmBaseAngle: -(0.18 + rand() * 0.52),
    scarfPhase: rand() * Math.PI * 2,
    scarfTailLen: 0.82 + rand() * 0.36,
    hatPrimaryColor,
    hatAccentColor,
    scarfAccentColor,
    lightDirX: -0.34 + (rand() - 0.5) * 0.12,
    breatheFreq: 1.75 + rand() * 0.75,
    breathePhase: rand() * Math.PI * 2,
    stackNesting,
  };
}

/** 构造平滑闭合手搓有机雪球路径（采用中点二次贝塞尔插值，柔和自然无棱角） */
function traceOrganicBallPath(
  ctx: CanvasRenderingContext2D,
  r: number,
  contour: OrganicContourDNA
): void {
  const n = contour.radii.length;
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < n; i++) {
    const theta = (i / n) * Math.PI * 2;
    const rr = r * contour.radii[i];
    pts.push({
      x: Math.cos(theta) * rr * contour.scaleX,
      y: Math.sin(theta) * rr * contour.scaleY,
    });
  }

  ctx.beginPath();
  const last = pts[n - 1];
  const first = pts[0];
  ctx.moveTo((last.x + first.x) * 0.5, (last.y + first.y) * 0.5);
  for (let i = 0; i < n; i++) {
    const cur = pts[i];
    const next = pts[(i + 1) % n];
    ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + next.x) * 0.5, (cur.y + next.y) * 0.5);
  }
  ctx.closePath();
}

/**
 * 个性化有机雪人与真实物理放置系统
 * 核心体验与物理法则：
 * 1. 彻底打破克隆人一致性：每只雪人拥有独立程序化基因 dnaSeed（4 种自然体型、手搓非正圆轮廓、暖金受光 + 冷蓝次表面阴影、
 *    5 种神态、5 种帽子/耳罩、3 种织纹围巾与飘动尾、3 种材质纽扣与自然偏转胡萝卜鼻），连连堆叠自动去重搭配；
 * 2. 鼠标点击位置与环境自适应：支持在屏幕任意位置点击/滚球/放置，自动感知底部起伏雪坡、软件窗口顶缘、窄窗口宽度与高度景深；
 * 3. 真实物理放置与失衡倾倒：半空释放受重力下落并带挤压回弹（squash & stretch），落到斜坡按重心自然微倾并嵌入积雪产柔和 AO，
 *    放在窗口边缘重心悬空超阈值或极陡雪坡时会真实晃动失衡、倾倒翻落并溅出滚动雪块落往下层表面；
 * 4. 窗口联动与提拉拖拽：随支撑窗口移动产生惯性倾角，剧烈晃动/关闭时坠落；拖拽雪人时具柔和钟摆摆动感，
 *    并实时在下方投影物理落点与稳固度环（暖金/翠绿=稳固，橙红=边缘易倒）；完整保留落枝拖拽/双击飞装雪人手臂玩法！
 */
export class SnowmanSystem {
  private width = 1280;
  private height = 720;

  private items: SnowmanRuntime[] = [];
  private looseStacks: SnowballStackItem[] = [];
  private branches: FallenBranch[] = [];
  private snowChunks: TumblingSnowChunk[] = [];
  private shatterAccessories: ShatterAccessoryPiece[] = [];
  private shatterImpactClouds: ShatterImpactCloud[] = [];
  private shatteredCount = 0;

  private rolling: RollingSnowball | null = null;
  private draggingStack: DraggingLooseStack | null = null;
  private draggingSnowman: DraggingFinishedSnowman | null = null;
  private draggingBranchId: string | null = null;
  private hoveredBranchId: string | null = null;
  private hoveredArmSlot: ArmSlotInfo | null = null;
  private hoveredSnapStackId: string | null = null;
  private selectedId: string | null = null;

  /** 实时物理落点投影预览（拖拽雪人/半成品球或半空搓球时显示） */
  private landingPreview: LandingPreview | null = null;

  /** 帧间障碍物运动学追踪（支持外部注入，缺省时内部自动差分计算窗口速度/加速度） */
  private surfaceProviders: SnowmanSurfaceProviders = {};
  private obstacleKinematics = new Map<string, ObstacleKinematics>();
  private lastHeightmap: SnowHeightmap | null = null;
  private lastObstacles: ObstacleRect[] = [];
  private lastWindStrength = 16;

  private lastBranchClickId = '';
  private lastBranchClickAt = 0;
  private armWaveBoost = new Map<string, number>();

  /** 活雪人与伙伴团跨系统互动状态 */
  private externalPeers: CompanionPeerInfo[] = [];
  private liveFlyingBalls: LiveSnowmanFlyingBall[] = [];
  private pendingExternalHits: ExternalSnowballHitEvent[] = [];
  private liveParticles: LiveSnowmanParticle[] = [];
  /** 全局「雪人原地不走动」开关（默认 false，可与单只 data.stationary 独立叠加） */
  private stationary = false;

  /** 缓存雪粒肌理 Pattern，避免每帧每个雪球重复 createPattern */
  private grainPatternCache = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();
  /** 缓存单独雪球（半成品/滚雪球）的有机轮廓 */
  private looseContourCache = new Map<number, OrganicContourDNA>();

  constructor(width: number, height: number, initial: SnowmanData[] = []) {
    this.resize(width, height);
    this.load(initial);
  }

  /** 注入外部窗口雪面与运动学提供器（如 SnowPhysicsSystem.getCapSurfaceY / getWindowKinematics） */
  public setSurfaceProviders(providers: SnowmanSurfaceProviders): void {
    this.surfaceProviders = { ...this.surfaceProviders, ...providers };
  }

  /**
   * 全局「雪人原地不走动」开关控制：
   * - 开启（true）时立即让所有处于走动/滚雪球/打雪仗/铲推中的雪人柔和停回 idle 原地站立并清除移动目标；
   * - 关闭（false）时未单独锁定 stationary 的雪人自然恢复自主漫步与互动。
   */
  public setStationary(stationary: boolean): void {
    const next = Boolean(stationary);
    this.stationary = next;
    if (next) {
      for (const it of this.items) {
        this.freezeRuntimeToIdle(it);
      }
    } else {
      for (const it of this.items) {
        if (!this.isItemStationary(it) && it.aiState === 'idle') {
          it.aiTimer = Math.min(it.aiTimer, 0.35);
        }
      }
    }
  }

  /** 查询全局「雪人原地不走动」开关状态 */
  public isStationary(): boolean {
    return this.stationary;
  }

  private isItemStationary(it: SnowmanRuntime): boolean {
    return this.stationary || Boolean((it.data as SnowmanData & { stationary?: boolean }).stationary);
  }

  private freezeRuntimeToIdle(it: SnowmanRuntime): void {
    const wasPlowMoving = it.aiState === 'plow-pushed' || it.aiState === 'plow-jump';
    if (wasPlowMoving) {
      it.vx = 0;
      it.vy = 0;
      it.plowPushVelocityX = 0;
      it.plowPushLiftY = 0;
      it.plowPushTilt = 0;
      it.plowJumpAngle = 0;
      it.plowJumpSpin = 0;
      it.wobble = 0;
      it.wobbleVel = 0;
      it.bounceY = 0;
      it.bounceVel = 0;
      it.fallStartY = null;
      if (this.lastHeightmap && it.data.anchorMode !== 'window') {
        const m = this.getSnowmanMetrics(it.data, it.dna);
        it.worldY = this.getEmbeddedGroundY(this.lastHeightmap, it.worldX, m.br);
      }
    }
    if (it.aiState !== 'settling') {
      it.aiState = 'idle';
      it.aiTimer = 1.6;
      it.aiElapsed = 0;
    }
    it.aiTargetPeerId = null;
    it.aiTargetExternal = false;
    it.aiRollingBall = null;
    it.aiThrowsLeft = 0;
    it.aiWindup = 0;
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
  }

  public load(list: SnowmanData[]): void {
    this.items = list.slice(0, MAX_SNOWMEN).map((raw) => {
      const normalized: SnowmanData = {
        balls: raw.balls ?? 3,
        anchorMode: raw.anchorMode ?? 'ground',
        ...raw,
      };
      const dna = buildSnowmanDNA(normalized);
      normalized.dnaSeed = dna.seed;
      normalized.bodyType = dna.bodyType;
      normalized.scarfStyle = dna.scarfStyle;
      normalized.buttonStyle = dna.buttonStyle;
      return this.createRuntime(normalized, dna, false);
    });
    this.looseStacks = [];
    this.snowChunks = [];
    this.rolling = null;
    this.draggingStack = null;
    this.draggingSnowman = null;
    this.landingPreview = null;
    this.selectedId = null;
  }

  private createRuntime(
    data: SnowmanData,
    dna: SnowmanDNA,
    popIn: boolean,
    initialPos?: { x: number; y: number; state?: SnowmanPhysicsState; vx?: number; vy?: number }
  ): SnowmanRuntime {
    const initX = initialPos?.x ?? data.xRatio * this.width;
    const initY = initialPos?.y ?? this.height - 20;
    const initState = initialPos?.state ?? 'grounded';
    return {
      data,
      dna,
      worldX: initX,
      worldY: initY,
      vx: initialPos?.vx ?? 0,
      vy: initialPos?.vy ?? 0,
      physState: initState,
      stability: initState === 'airborne' ? 'precarious' : 'stable',
      supportRatio: 1,
      groundSlope: 0,
      restTilt: data.tiltAngle ?? dna.naturalLean,
      bounceY: popIn && initState === 'grounded' ? -14 : 0,
      bounceVel: popIn && initState === 'grounded' ? -115 : 0,
      squash: popIn && initState === 'grounded' ? 0.18 : 0,
      squashVel: 0,
      wobble: popIn ? (Math.random() > 0.5 ? 1 : -1) * 0.14 : 0,
      wobbleVel: 0,
      tipDir: 1,
      tipAngle: 0,
      tipAngularVel: 0,
      tipPivotX: initX,
      tipPivotY: initY,
      tumbleAngle: 0,
      tumbleSpin: 0,
      chunkEmitAccum: 0,
      ignoreObstacleId: undefined,
      ignoreObstacleTimer: 0,
      dragSwing: 0,
      dragSwingVel: 0,
      scarfFlutter: 0,
      blinkTimer: 1.8 + Math.random() * 4.2,
      isBlinking: false,
      fallingFromWindow: initState === 'airborne' || initState === 'tumbling',
      fallY: initY,
      fallVy: initialPos?.vy ?? 0,
      fallStartY: initState === 'airborne' || initState === 'tumbling' ? initY : null,
      initializedPos: initialPos !== undefined,

      aiState: 'settling',
      settleGraceTimer: 1.35,
      aiTimer: 1.0 + (dna.seed % 5) * 0.35,
      aiElapsed: 0,
      aiFacing: dna.noseDir,
      aiWalkSpeed: dna.bodyType === 'tall' ? 32 : dna.bodyType === 'chubby-mini' ? 24 : 28,
      aiWalkPhase: (dna.seed % 100) * 0.06,
      aiFightCooldown: 2.2 + (dna.seed % 4) * 0.8,
      aiSocialCooldown: 2.0 + (dna.seed % 5) * 0.6,
      aiRollCooldown: 4.5 + (dna.seed % 5) * 1.1,
      aiPlowCooldown: 0,
      aiCheckAccum: (dna.seed % 10) * 0.07,
      aiTargetPeerId: null,
      aiTargetExternal: false,
      aiTargetX: initX,
      aiThrowsLeft: 0,
      aiThrowCooldown: 0,
      aiWindup: 0,
      aiRollingBall: null,
      plowReaction:
        dna.bodyType === 'tall' || dna.bodyType === 'tilted-playful'
          ? 'jump'
          : dna.bodyType === 'pear' || dna.bodyType === 'chubby-mini'
            ? 'pushed'
            : (dna.seed & 1) === 0
              ? 'jump'
              : 'pushed',
      plowJumpAngle: 0,
      plowJumpSpin: 0,
      plowPushPhase: 'riding',
      plowPushDir: 1,
      plowPushVelocityX: 0,
      plowPushLiftY: 0,
      plowPushTargetLiftY: 7.2 + (dna.seed % 4),
      plowPushTilt: 0,
      plowPushOffset: 14,
      plowPushIdealOffset: 14,
      plowPushBaseGroundY: initY,
      plowPushDuration: 0.78 + ((dna.seed % 47) / 100),
      plowPushElapsed: 0,
      plowPushEdgeCurve: false,
      plowLandingSquashTimer: 0,
      hitReactTimer: 0,
    };
  }

  public serialize(): SnowmanData[] {
    return this.items.map((it) => ({
      ...it.data,
      dnaSeed: it.dna.seed,
      bodyType: it.dna.bodyType,
      scarfStyle: it.dna.scarfStyle,
      buttonStyle: it.dna.buttonStyle,
      tiltAngle: Number(it.restTilt.toFixed(3)),
    }));
  }

  /** 返回所有当前成品活雪人数据副本（兼容持久化与控制面板同步） */
  public getSnowmen(): SnowmanData[] {
    return this.serialize();
  }

  /**
   * 在指定位置（地面雪层或软件窗口顶面）直接生成一只唯一统一材质、个性 DNA、可右键编辑且会自主活动的活雪人！
   * 供圣诞伙伴自主堆雪人回调（`onBuildUnifiedSnowman`）与礼盒开出雪人直接调用，内置数量上限保护。
   */
  public spawnLiveSnowmanAt(
    x: number,
    heightmap?: SnowHeightmap,
    obstacles: ObstacleRect[] = [],
    sound?: SoundEngine,
    surface: 'ground' | 'window' = 'ground',
    obstacleId?: string,
    options?: { maxSnowmen?: number }
  ): SnowmanData {
    const hm = heightmap ?? this.lastHeightmap;
    const obsList = obstacles.length > 0 ? obstacles : this.lastObstacles;
    const cap = clamp(Math.round(options?.maxSnowmen ?? MAX_SNOWMEN), 1, MAX_SNOWMEN);

    if (this.items.length >= cap) {
      const oldest = this.items.shift();
      if (oldest) {
        this.spawnDispersionPuff(oldest.worldX, oldest.worldY, oldest.data.baseRadius * 2.5, oldest.data.baseRadius);
      }
    }

    const clampedX = clamp(x, 36, this.width - 36);
    const diverse = this.pickDiverseTraits();
    const armStyle = BRANCH_STYLES[Math.abs(diverse.dnaSeed) % BRANCH_STYLES.length];
    const balls: 2 | 3 = diverse.bodyType === 'chubby-mini' && Math.random() < 0.45 ? 2 : 3;

    if (surface === 'window') {
      const win = obstacleId
        ? obsList.find((o) => o.id === obstacleId && o.kind === 'window')
        : obsList.find(
            (o) =>
              o.kind === 'window' &&
              clampedX >= o.x + 12 &&
              clampedX <= this.getWindowSafeRightX(o)
          );
      if (win) {
        const safeLeft = win.x + 26;
        const safeRight = Math.max(safeLeft + 8, this.getWindowSafeRightX(win) - 22);
        const wx = clamp(clampedX, safeLeft, safeRight);
        this.surfaceProviders.seedWindowSnow?.(win.id, wx, 5);
        const wy = this.getWindowSurfaceY(win, wx);
        const baseR = Math.round(clamp(win.width * 0.062, 14, 21));
        const midR = balls === 3 ? Math.round(clamp(baseR * 0.72, 10, 16)) : undefined;
        const headR = Math.round(clamp(baseR * 0.54, 8, 13));
        const rt = this.spawnSnowman(
          {
            xRatio: clamp(wx / Math.max(1, this.width), 0.04, 0.96),
            baseRadius: baseR,
            midRadius: midR,
            headRadius: headR,
            balls,
            hat: diverse.hat,
            scarfColor: diverse.scarfColor,
            scarfStyle: diverse.scarfStyle,
            buttonStyle: diverse.buttonStyle,
            expression: diverse.expression,
            prop: diverse.prop,
            bodyType: diverse.bodyType,
            dnaSeed: diverse.dnaSeed,
            leftArm: armStyle,
            rightArm: armStyle,
            anchorMode: 'window',
            obstacleId: win.id,
            windowXRatio: clamp((wx - win.x) / Math.max(1, win.width), 0.08, 0.92),
          },
          { x: wx, y: wy, state: 'grounded', vx: 0, vy: 0 }
        );
        this.spawnLiveParticles('snow', 'window', wx, wy - 4, 8, win.id);
        this.spawnLiveParticles('star', 'window', wx, wy - baseR * 2.4, 4, win.id);
        sound?.playSnowmanPop();
        return rt.data;
      }
    }

    const baseR = Math.round(clamp(22 + (diverse.dnaSeed % 7), 20, 29));
    const midR = balls === 3 ? Math.round(clamp(baseR * 0.73, 14, 22)) : undefined;
    const headR = Math.round(clamp(baseR * 0.54, 11, 16));
    const gy = hm ? this.getEmbeddedGroundY(hm, clampedX, baseR) : this.height - 24;

    const rt = this.spawnSnowman(
      {
        xRatio: clamp(clampedX / Math.max(1, this.width), 0.04, 0.96),
        baseRadius: baseR,
        midRadius: midR,
        headRadius: headR,
        balls,
        hat: diverse.hat,
        scarfColor: diverse.scarfColor,
        scarfStyle: diverse.scarfStyle,
        buttonStyle: diverse.buttonStyle,
        expression: diverse.expression,
        prop: diverse.prop,
        bodyType: diverse.bodyType,
        dnaSeed: diverse.dnaSeed,
        leftArm: armStyle,
        rightArm: armStyle,
        anchorMode: 'ground',
      },
      { x: clampedX, y: gy, state: 'grounded', vx: 0, vy: 0 }
    );
    this.spawnLiveParticles('snow', 'ground', clampedX, gy - 4, 10);
    this.spawnLiveParticles('star', 'ground', clampedX, gy - baseR * 2.6, 4);
    sound?.playSnowmanPop();
    return rt.data;
  }

  /** 一键生成一只个性化 DNA 活雪人落位到底部雪地（供控制面板伙伴团「雪人 +」直接联动使用！） */
  public spawnLiveSnowman(
    heightmap?: SnowHeightmap,
    obstacles: ObstacleRect[] = [],
    sound?: SoundEngine
  ): SnowmanData {
    const hm = heightmap ?? this.lastHeightmap;
    // 选择与现有雪人不拥挤的地面 X 位置
    const candidates = [0.24, 0.72, 0.48, 0.16, 0.82, 0.36, 0.62];
    let pickedRatio = 0.22 + Math.random() * 0.56;
    for (const c of candidates) {
      if (this.items.every((it) => Math.abs(it.data.xRatio - c) > 0.085)) {
        pickedRatio = c + (Math.random() - 0.5) * 0.03;
        break;
      }
    }
    const x = clamp(pickedRatio * this.width, 44, this.width - 44);
    return this.spawnLiveSnowmanAt(x, hm ?? undefined, obstacles, sound, 'ground');
  }

  /** 移除最新一只活雪人并绽放柔和雪粉（供控制面板伙伴团「雪人 -」联动使用） */
  public removeLatestSnowman(
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): boolean {
    if (this.items.length === 0) return false;
    const lastId = this.items[this.items.length - 1].data.id;
    return this.removeSnowmanById(lastId, sound, onSparkle);
  }

  /** 注入外部伙伴位置（来自 ChristmasCompanionSystem），让手堆雪人直接与企鹅/驯鹿/北极熊/小精灵/姜饼人互动！ */
  public setPeerPositions(peers: CompanionPeerInfo[]): void {
    this.externalPeers = peers;
  }

  /** 导出当前活雪人位置给 ChristmasCompanionSystem 感知，实现跨系统打雪仗与挥手贴贴 */
  public getPeerPositions(
    heightmap?: SnowHeightmap,
    obstacles?: ObstacleRect[]
  ): CompanionPeerInfo[] {
    const hm = heightmap ?? this.lastHeightmap;
    const obs = obstacles ?? this.lastObstacles;
    const out: CompanionPeerInfo[] = [];
    for (const it of this.items) {
      if (it.physState !== 'grounded') continue;
      const foot = hm
        ? this.resolveFootPosition(it, hm, obs)
        : { x: it.worldX || it.data.xRatio * this.width, y: it.worldY || this.height - 20, visible: true };
      if (!foot.visible) continue;
      out.push({
        id: it.data.id,
        x: foot.x,
        y: foot.y,
        surface: it.data.anchorMode === 'window' ? 'window' : 'ground',
        obstacleId: it.data.obstacleId ?? null,
        kind: 'snowman',
        state: it.aiState,
      });
    }
    return out;
  }

  /** 消费活雪人投掷雪球命中外部伙伴的事件队列 */
  public consumeExternalHits(): ExternalSnowballHitEvent[] {
    if (this.pendingExternalHits.length === 0) return [];
    const out = this.pendingExternalHits.slice();
    this.pendingExternalHits.length = 0;
    return out;
  }

  /** 接收来自伙伴团扔来的雪球命中反应：可爱受击微跳、雪雾与情绪气泡 */
  public notifySnowballHit(
    snowmanId: string,
    hitX: number,
    hitY: number,
    sound?: SoundEngine
  ): boolean {
    const rt = this.items.find((it) => it.data.id === snowmanId);
    if (!rt) return false;
    const layer: 'ground' | 'window' = rt.data.anchorMode === 'window' ? 'window' : 'ground';
    rt.hitReactTimer = 0.6;
    rt.bounceVel = Math.min(rt.bounceVel, -145);
    rt.squash = 0.2;
    rt.wobbleVel += (Math.random() > 0.5 ? 1 : -1) * 4.5;
    this.armWaveBoost.set(snowmanId, 1.4);
    this.spawnLiveParticles('snow', layer, hitX, hitY, 10, rt.data.obstacleId);
    this.spawnLiveParticles('star', layer, rt.worldX, rt.worldY - 36, 3, rt.data.obstacleId);
    const ext = sound as ExtendedSoundLike | undefined;
    if (typeof ext?.playSnowballHit === 'function') {
      ext.playSnowballHit();
    } else {
      sound?.playSnowmanPop();
    }
    return true;
  }

  /**
   * 圣诞老人雪橇礼盒砸中地面/窗顶的雪人、散落雪球或掉落树枝时移除并绽放雪爆特效！
   */
  public removeAtImpact(
    x: number,
    y: number,
    radius: number,
    heightmap?: SnowHeightmap,
    obstacles?: ObstacleRect[],
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): SnowmanImpactRemoveResult {
    const hm = heightmap ?? this.lastHeightmap;
    const obs = obstacles ?? this.lastObstacles;
    const hitPad = Math.max(12, radius);
    const extSound = sound as ExtendedSoundLike | undefined;

    // 1. 优先命中成品雪人
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (it.physState === 'dragging') continue;
      const foot = hm
        ? this.resolveFootPosition(it, hm, obs)
        : { x: it.worldX || it.data.xRatio * this.width, y: it.worldY || this.height - 24, visible: true };
      if (!foot.visible && it.physState === 'grounded') continue;
      const m = this.getSnowmanMetrics(it.data, it.dna);
      const cy = foot.y - m.totalH * 0.45;
      if (Math.hypot(x - foot.x, y - cy) <= hitPad + m.br + 14) {
        const removed = this.removeSnowmanById(it.data.id, undefined, onSparkle);
        if (removed) {
          this.spawnSnowChunks(foot.x, foot.y - m.br * 0.6, 12, 0, -90, true);
          if (typeof extSound?.playSnowShatter === 'function') {
            extSound.playSnowShatter(0.85);
          } else {
            sound?.playSnowmanPop();
          }
          return { removed: true, kind: 'snowman', label: '雪人', x: foot.x, y: cy };
        }
      }
    }

    // 2. 命中散落雪球堆
    if (hm) {
      for (let i = this.looseStacks.length - 1; i >= 0; i--) {
        const st = this.looseStacks[i];
        const foot = this.resolveStackFoot(st, hm, obs);
        if (!foot.visible) continue;
        const r = st.balls[0]?.radius ?? 16;
        if (Math.hypot(x - foot.x, y - (foot.y - r)) <= hitPad + r + 14) {
          this.removeById(st.id, undefined, onSparkle);
          if (typeof extSound?.playSnowShatter === 'function') {
            extSound.playSnowShatter(0.65);
          } else {
            sound?.playSnowmanPop();
          }
          return { removed: true, kind: 'loose-ball', label: '雪球', x: foot.x, y: foot.y - r };
        }
      }
    }

    // 3. 命中掉落树枝
    if (hm) {
      for (let i = this.branches.length - 1; i >= 0; i--) {
        const br = this.branches[i];
        const pos = this.resolveBranchPosition(br, hm, obs);
        if (Math.hypot(x - pos.x, y - pos.y) <= hitPad + 24) {
          this.branches.splice(i, 1);
          if (this.hoveredBranchId === br.id) this.hoveredBranchId = null;
          if (this.draggingBranchId === br.id) this.draggingBranchId = null;
          this.spawnDispersionPuff(pos.x, pos.y, 16, 12);
          onSparkle?.(pos.x, pos.y);
          sound?.playToggleClick();
          return { removed: true, kind: 'branch', label: '树枝', x: pos.x, y: pos.y };
        }
      }
    }

    return { removed: false };
  }

  /** 只读活雪人自主行为调试快照（供单测断言活雪人漫步、原地不走动开关、打雪仗、丝滑铲推与零情绪气泡） */
  public getLiveDebugSnapshot(): {
    snowmanCount: number;
    flyingSnowballCount: number;
    activeBubbleCount: number;
    stationary: boolean;
    liveStates: Array<{
      id: string;
      x: number;
      y: number;
      anchorMode: 'ground' | 'window';
      physState: SnowmanPhysicsState;
      aiState: LiveSnowmanAIState;
      plowReaction: 'jump' | 'pushed';
      hasBubble: boolean;
      stationary: boolean;
    }>;
  } {
    return {
      snowmanCount: this.items.length,
      flyingSnowballCount: this.liveFlyingBalls.length,
      activeBubbleCount: 0,
      stationary: this.stationary,
      liveStates: this.items.map((it) => ({
        id: it.data.id,
        x: it.worldX,
        y: it.worldY,
        anchorMode: it.data.anchorMode ?? 'ground',
        physState: it.physState,
        aiState: it.aiState,
        plowReaction: it.plowReaction,
        hasBubble: false,
        stationary: this.isItemStationary(it),
      })),
    };
  }

  public getCount(): number {
    return this.items.length;
  }

  /** 返回当前成品雪人数量（语义清晰版，供清理中心与计数同步使用） */
  public getSnowmanCount(): number {
    return this.items.length;
  }

  /** 只读系统检测快照（供单测与实机验收断言摔碎计数与特效状态） */
  public getInspectState(): {
    snowmanCount: number;
    looseStackCount: number;
    branchCount: number;
    shatteredCount: number;
    activeShatterEffects: number;
  } {
    return {
      snowmanCount: this.items.length,
      looseStackCount: this.looseStacks.length,
      branchCount: this.branches.length,
      shatteredCount: this.shatteredCount,
      activeShatterEffects:
        this.shatterAccessories.length + this.shatterImpactClouds.length + this.snowChunks.length,
    };
  }

  /** 判断窗口是否为最大化或贴顶宽窗（需要让出右上角 172px 控制按钮区） */
  private isMaximizedOrTopPinnedWindow(obs: ObstacleRect): boolean {
    return Boolean(obs.isMaximized) || (obs.y <= 16 && obs.width >= this.width * 0.75);
  }

  /** 返回该窗口可用于堆雪人/站立的安全右边界 X（最大化窗口自动避开右上角 172px 按钮区） */
  private getWindowSafeRightX(obs: ObstacleRect): number {
    if (this.isMaximizedOrTopPinnedWindow(obs)) {
      return obs.x + Math.max(40, obs.width - 172);
    }
    return obs.x + obs.width - 8;
  }

  /**
   * 精准判定鼠标位置是否触及可堆雪人的积雪表面（地面真实雪层或软件窗口顶缘）：
   * - 软件窗口顶缘：放宽纵坐标容差（`obs.y - max(44, winSnow + 24) <= y <= obs.y + 26`）、水平覆盖 `[obs.x + 8, safeRightX]`，
   *   自动避开最大化窗口右上角 172px 控制按钮区；
   *   薄雪即可起球（默认 `winSnow >= 0.5`；传入 `options.allowThinWindowSnow = true` 时即使刚打开的窗口也可立即起球并自动垫雪！）；
   * - 地面真实雪层：该列地面真实积雪厚度 >= 6px 且鼠标位于雪面及雪层内部（`y >= surfaceY - 12`）；
   * - 其余空中/无雪光秃地面返回 null。
   */
  public findSnowBuildSurface(
    x: number,
    y: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[] = [],
    getWindowSnowDepth?: (windowId: string, x: number) => number,
    options?: {
      allowThinWindowSnow?: boolean;
      minWindowSnowDepth?: number;
    }
  ): SnowBuildSurfaceHit | null {
    // 1. 优先检测软件窗口顶缘可堆雪区域（自动避开最大化窗口右上角 172px 控制按钮区，且严格跳过被上层窗口压住的区域！）
    const minWinDepth = options?.allowThinWindowSnow ? 0 : (options?.minWindowSnowDepth ?? 0.5);
    let bestWin: SnowBuildSurfaceHit | null = null;
    let bestWinZ = -Infinity;
    let bestWinDy = Infinity;
    const totalObs = obstacles.length;
    for (let i = 0; i < totalObs; i++) {
      const obs = obstacles[i];
      if (!isWindowObstacle(obs)) continue;
      const safeRightX = this.getWindowSafeRightX(obs);
      if (x < obs.x + 8 || x > safeRightX) continue;
      // 被更高层软件窗口压住的窗顶位置禁止起球/叠雪人，防止穿模到顶层窗口内
      if (
        isPointOccludedByUpperWindow(x, obs.y, obs.id, obstacles) ||
        isPointOccludedByUpperWindow(x, obs.y + 4, obs.id, obstacles)
      ) {
        continue;
      }
      const winSnow = getWindowSnowDepth
        ? getWindowSnowDepth(obs.id, x)
        : (this.surfaceProviders.getWindowSnowDepth?.(obs.id, x) ?? 0);
      if (!options?.allowThinWindowSnow && winSnow < minWinDepth) continue;
      const topTol = Math.max(44, winSnow + 24);
      if (y >= obs.y - topTol && y <= obs.y + 26) {
        const dy = Math.abs(y - (obs.y - Math.min(18, winSnow * 0.5)));
        const winZ = getEffectiveWindowZ(obs, i, totalObs);
        if (
          !bestWin ||
          winZ > bestWinZ ||
          (winZ === bestWinZ && dy < bestWinDy)
        ) {
          bestWinZ = winZ;
          bestWinDy = dy;
          bestWin = {
            kind: 'window',
            surfaceY: obs.y,
            obstacleId: obs.id,
            depth: Math.max(options?.allowThinWindowSnow ? 1.5 : 0, winSnow),
            windowXRatio: clamp((x - obs.x) / Math.max(1, obs.width), 0.04, 0.96),
          };
        }
      }
    }
    if (bestWin) return bestWin;

    // 2. 检测底部地面真实积雪层（必须有真实积雪厚度 >= 6px 且触及雪层表层或内部）
    const groundDepth = heightmap.getDepthAt(x);
    if (groundDepth >= 6) {
      const snowSurfaceY = heightmap.getSurfaceY(x);
      if (y >= snowSurfaceY - 12 && y <= this.height) {
        return {
          kind: 'ground',
          surfaceY: snowSurfaceY,
          depth: groundDepth,
        };
      }
    }

    return null;
  }

  /** 返回当前场上散落/飘落小树枝数量 */
  public getBranchCount(): number {
    return this.branches.length;
  }

  public getLooseStackCount(): number {
    return this.looseStacks.length;
  }

  public getLooseStacks(): SnowballStackItem[] {
    return this.looseStacks;
  }

  public getTumblingChunkCount(): number {
    return this.snowChunks.length;
  }

  /** 单独清理场上全部散落/飘落的小树枝（支持可选雪粉消散与音效），返回清理数量 */
  public clearBranches(withPuff = false, sound?: SoundEngine): number {
    const count = this.branches.length;
    if (count === 0) return 0;
    if (withPuff) {
      for (const br of this.branches) {
        const pos = this.lastHeightmap
          ? this.resolveBranchPosition(br, this.lastHeightmap, this.lastObstacles)
          : { x: br.x, y: br.y };
        this.spawnSnowChunks(pos.x, pos.y, 4, 0, -28, false);
      }
      sound?.playSnowmanPop();
    }
    this.branches = [];
    this.draggingBranchId = null;
    this.hoveredBranchId = null;
    this.hoveredArmSlot = null;
    return count;
  }

  /**
   * 清理全部雪人与半成品雪球堆（向后兼容无参调用）：
   * - withPuff = true 时在每只雪人原位迸发柔和雪粉消散粒子，并保留粒子平滑淡出；
   * - includeBranches = true 时连同场上散落树枝一并清理；
   * - 返回实际清理的元素总数。
   */
  public clearAll(withPuff = false, includeBranches = false, sound?: SoundEngine): number {
    const removedSnowmen = this.items.length;
    const removedLoose = this.looseStacks.length;

    if (withPuff) {
      for (const it of this.items) {
        const foot = this.lastHeightmap
          ? this.resolveFootPosition(it, this.lastHeightmap, this.lastObstacles)
          : { x: it.worldX || it.data.xRatio * this.width, y: it.worldY || this.height - 24 };
        const m = this.getSnowmanMetrics(it.data, it.dna);
        this.spawnDispersionPuff(foot.x, foot.y, m.totalH, m.br);
      }
      for (const st of this.looseStacks) {
        const foot = this.lastHeightmap
          ? this.resolveStackFoot(st, this.lastHeightmap, this.lastObstacles)
          : { x: st.xRatio * this.width, y: this.height - 24 };
        const r = st.balls[0]?.radius ?? 18;
        this.spawnDispersionPuff(foot.x, foot.y, r * 2.1, r);
      }
    } else {
      this.snowChunks = [];
    }

    this.items = [];
    this.looseStacks = [];
    this.liveFlyingBalls = [];
    this.liveParticles = [];
    this.pendingExternalHits = [];
    this.rolling = null;
    this.draggingStack = null;
    this.draggingSnowman = null;
    this.landingPreview = null;
    this.hoveredSnapStackId = null;
    this.selectedId = null;
    this.armWaveBoost.clear();

    // 若有正在飞向已清空雪人的树枝，安全回落或一并清理
    let removedBranches = 0;
    if (includeBranches) {
      removedBranches = this.clearBranches(withPuff);
    } else {
      for (const br of this.branches) {
        if (br.state === 'flying') {
          br.state = 'falling';
          br.flyTarget = undefined;
        }
      }
    }

    const totalRemoved = removedSnowmen + removedLoose + removedBranches;
    if (withPuff && totalRemoved > 0) {
      sound?.playSnowmanPop();
    }
    return totalRemoved;
  }

  /** 查找指定坐标命中的半成品雪球堆（供右键编辑与拖拽移动使用） */
  public getLooseStackAt(
    px: number,
    py: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[] = []
  ): SnowballStackItem | null {
    const hit = this.hitTestLooseStack(px, py, heightmap, obstacles);
    return hit ? hit.stack : null;
  }

  /** 获取成品雪人当前位置与锚点快照（供右键「拖拽移动」与 Esc 取消无损还原使用） */
  public getSnowmanPosition(
    id: string,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[] = []
  ): {
    x: number;
    y: number;
    anchorMode: 'ground' | 'window';
    obstacleId?: string;
    windowXRatio?: number;
    xRatio: number;
  } | null {
    const rt = this.items.find((it) => it.data.id === id);
    if (!rt) return null;
    const foot = this.resolveFootPosition(rt, heightmap, obstacles);
    return {
      x: foot.x,
      y: foot.y,
      anchorMode: rt.data.anchorMode ?? 'ground',
      obstacleId: rt.data.obstacleId,
      windowXRatio: rt.data.windowXRatio,
      xRatio: rt.data.xRatio,
    };
  }

  /** 将成品雪人实时拖拽跟随到指定坐标；commit=true 时正式落座到下方地面雪层或窗口顶面 */
  public setSnowmanPosition(
    id: string,
    x: number,
    y: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[] = [],
    commit = false,
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): boolean {
    const rt = this.items.find((it) => it.data.id === id);
    if (!rt) return false;
    this.lastHeightmap = heightmap;
    this.lastObstacles = obstacles;

    const clampedX = clamp(x, 24, this.width - 24);
    const clampedY = clamp(y, 36, this.height - 8);
    rt.worldX = clampedX;
    rt.worldY = clampedY;
    rt.initializedPos = true;
    rt.data.xRatio = clamp(clampedX / Math.max(1, this.width), 0.04, 0.96);

    const effR = rt.data.baseRadius * (rt.data.scaleFactor ?? 1);
    const evalSup = this.evaluateSupportBelow(
      clampedX,
      clampedY,
      effR,
      heightmap,
      obstacles,
      undefined,
      (rt.data.midOffsetX ?? 0) * 0.35 + (rt.data.headOffsetX ?? 0) * 0.25
    );

    if (!commit) {
      rt.physState = 'dragging';
      rt.fallingFromWindow = false;
      this.landingPreview = {
        fromX: clampedX,
        fromY: clampedY,
        targetX: clampedX,
        targetY: evalSup.surfaceY,
        radius: effR,
        anchorMode: evalSup.anchorMode,
        obstacleId: evalSup.obstacleId,
        stability: evalSup.stability,
        slopeAngle: evalSup.slopeAngle,
        supportRatio: evalSup.supportRatio,
      };
      return true;
    }

    this.landingPreview = null;
    this.releaseSnowmanWithPhysics(rt, 0, heightmap, obstacles, sound, onSparkle);
    return true;
  }

  /** 无损还原成品雪人到拖拽前的原始位置与锚点（Esc/右键取消拖拽时调用） */
  public restoreSnowmanPosition(
    id: string,
    snapshot: {
      x: number;
      y: number;
      anchorMode: 'ground' | 'window';
      obstacleId?: string;
      windowXRatio?: number;
      xRatio: number;
    },
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[] = []
  ): boolean {
    const rt = this.items.find((it) => it.data.id === id);
    if (!rt) return false;
    this.landingPreview = null;
    rt.data.anchorMode = snapshot.anchorMode;
    rt.data.obstacleId = snapshot.obstacleId;
    rt.data.windowXRatio = snapshot.windowXRatio;
    rt.data.xRatio = clamp(snapshot.xRatio, 0.04, 0.96);
    rt.physState = 'grounded';
    rt.aiState = 'settling';
    rt.settleGraceTimer = 1.35;
    rt.aiRollingBall = null;
    rt.fallingFromWindow = false;
    rt.fallStartY = null;
    rt.vx = 0;
    rt.vy = 0;
    rt.tipAngle = 0;
    rt.tipAngularVel = 0;
    rt.tumbleAngle = 0;
    rt.tumbleSpin = 0;
    const foot = this.resolveFootPosition(rt, heightmap, obstacles);
    rt.worldX = foot.visible ? foot.x : snapshot.x;
    rt.worldY = foot.visible ? foot.y : snapshot.y;
    rt.initializedPos = true;
    return true;
  }

  /** 获取半成品雪球堆当前位置与锚点快照（供右键「拖拽移动」与 Esc 取消还原使用） */
  public getLooseStackPosition(
    id: string,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[] = []
  ): {
    x: number;
    y: number;
    anchorMode: 'ground' | 'window';
    obstacleId?: string;
    windowXRatio?: number;
    xRatio: number;
  } | null {
    const st = this.looseStacks.find((s) => s.id === id);
    if (!st) return null;
    const foot = this.resolveStackFoot(st, heightmap, obstacles);
    return {
      x: foot.x,
      y: foot.y,
      anchorMode: st.anchorMode,
      obstacleId: st.obstacleId,
      windowXRatio: st.windowXRatio,
      xRatio: st.xRatio,
    };
  }

  /** 将半成品雪球堆实时跟随到指定坐标；commit=true 时优先吸附合并，否则落座地面/窗顶 */
  public setLooseStackPosition(
    id: string,
    x: number,
    y: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[] = [],
    commit = false,
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): { moved: boolean; merged?: boolean; createdSnowmanId?: string } {
    const idx = this.looseStacks.findIndex((s) => s.id === id);
    if (idx < 0) return { moved: false };
    const st = this.looseStacks[idx];
    this.lastHeightmap = heightmap;
    this.lastObstacles = obstacles;

    const clampedX = clamp(x, 24, this.width - 24);
    const clampedY = clamp(y, 32, this.height - 8);

    if (!commit) {
      this.draggingStack = {
        stackId: id,
        x: clampedX,
        y: clampedY,
        startX: clampedX,
        startY: clampedY,
        lastX: clampedX,
        vx: 0,
        moved: true,
      };
      this.updateDraggingStack(clampedX, clampedY, heightmap, obstacles);
      return { moved: true };
    }

    this.draggingStack = {
      stackId: id,
      x: clampedX,
      y: clampedY,
      startX: clampedX - 10,
      startY: clampedY - 10,
      lastX: clampedX,
      vx: 0,
      moved: true,
    };
    const res = this.finishDraggingStack(heightmap, obstacles, sound, onSparkle);
    return {
      moved: true,
      merged: Boolean(res.stackedMid || res.changed),
      createdSnowmanId: res.createdSnowmanId,
    };
  }

  /** 无损还原半成品雪球堆到拖拽前的原始位置与锚点 */
  public restoreLooseStackPosition(
    id: string,
    snapshot: {
      x: number;
      y: number;
      anchorMode: 'ground' | 'window';
      obstacleId?: string;
      windowXRatio?: number;
      xRatio: number;
    }
  ): boolean {
    const st = this.looseStacks.find((s) => s.id === id);
    if (!st) return false;
    this.draggingStack = null;
    this.hoveredSnapStackId = null;
    this.landingPreview = null;
    st.anchorMode = snapshot.anchorMode;
    st.obstacleId = snapshot.obstacleId;
    st.windowXRatio = snapshot.windowXRatio;
    st.xRatio = clamp(snapshot.xRatio, 0.04, 0.96);
    st.fallingFromWindow = false;
    st.fallX = undefined;
    st.fallY = undefined;
    st.fallVx = 0;
    st.fallVy = 0;
    return true;
  }

  public getSelectedId(): string | null {
    return this.selectedId;
  }

  public setSelectedId(id: string | null): void {
    this.selectedId = id;
  }

  public getSnowmanById(id: string): SnowmanData | null {
    const found = this.items.find((it) => it.data.id === id);
    return found ? found.data : null;
  }

  public isDraggingSnowman(): boolean {
    return this.draggingSnowman !== null && this.draggingSnowman.moved;
  }

  public isInteracting(): boolean {
    return (
      this.draggingBranchId !== null ||
      this.draggingSnowman !== null ||
      this.draggingStack !== null ||
      this.rolling !== null
    );
  }

  /** 查询指定雪人的实时物理快照（供单测与调试校验） */
  public getSnowmanPhysicsState(id: string): SnowmanPhysicsSnapshot | null {
    const it = this.items.find((s) => s.data.id === id);
    if (!it) return null;
    return {
      id: it.data.id,
      x: it.worldX,
      y: it.worldY,
      vx: it.vx,
      vy: it.vy,
      tilt:
        it.physState === 'tipping'
          ? it.tipAngle
          : it.physState === 'tumbling'
            ? it.tumbleAngle
            : it.restTilt + it.wobble,
      state: it.physState,
      stability: it.stability,
      supportRatio: it.supportRatio,
      anchorMode: it.data.anchorMode ?? 'ground',
      obstacleId: it.data.obstacleId,
      bodyType: it.dna.bodyType,
      dnaSeed: it.dna.seed,
      scaleFactor: it.data.scaleFactor ?? 1,
    };
  }

  /** 获取窗口顶面真实雪面高度（优先接入 SnowPhysicsSystem 积雪曲线，否则回退窗沿） */
  private getWindowSurfaceY(win: ObstacleRect, x: number): number {
    const custom = this.surfaceProviders.getWindowSnowY?.(win.id, x);
    if (typeof custom === 'number' && Number.isFinite(custom)) {
      return custom;
    }
    return win.y - 4;
  }

  /** 获取固定路面斜坡局地倾角（弧度，正值表示右低左高；不随浮雪增减抖动） */
  private getGroundSlope(heightmap: SnowHeightmap, x: number, span: number): number {
    const dx = Math.max(10, span);
    const yL = heightmap.getBaseY(clamp(x - dx, 0, this.width));
    const yR = heightmap.getBaseY(clamp(x + dx, 0, this.width));
    return Math.atan2(yR - yL, dx * 2);
  }

  /** 计算地面雪人的固定路面锚定脚底 Y（稳立于路面基线，积雪变厚时由前景雪层自然半埋底座而非顶飞雪人！） */
  private getEmbeddedGroundY(heightmap: SnowHeightmap, x: number, _baseRadius: number): number {
    return heightmap.getBaseY(x) + 1;
  }

  /** 计算雪人有效缩放后三球几何参数 */
  private getSnowmanMetrics(
    data: SnowmanData,
    dna: SnowmanDNA
  ): {
    scale: number;
    br: number;
    mr: number;
    hr: number;
    is3: boolean;
    baseCy: number;
    torsoCx: number;
    torsoCy: number;
    torsoR: number;
    headCx: number;
    headCy: number;
    totalH: number;
    footHalfW: number;
  } {
    const scale = clamp(Number.isFinite(data.scaleFactor) ? (data.scaleFactor as number) : 1, 0.45, 1.45);
    const safeBaseR = Number.isFinite(data.baseRadius) && data.baseRadius > 4 ? data.baseRadius : 24;
    const br = safeBaseR * scale;
    const is3 = (data.balls ?? 3) === 3;
    const safeMidR = Number.isFinite(data.midRadius) && (data.midRadius as number) > 3 ? (data.midRadius as number) : Math.round(safeBaseR * 0.72);
    const mr = is3 ? safeMidR * scale : 0;
    const safeHeadR = Number.isFinite(data.headRadius) && data.headRadius > 3 ? data.headRadius : Math.round(safeBaseR * (is3 ? 0.52 : 0.64));
    const hr = safeHeadR * scale;

    const baseHalfH = br * dna.baseContour.scaleY;
    const midHalfH = is3 ? mr * dna.midContour.scaleY : 0;
    const headHalfH = hr * dna.headContour.scaleY;

    const nest = dna.stackNesting;
    const baseCy = -baseHalfH * 0.82;
    const midOffX = is3 ? (data.midOffsetX ?? 0) * scale : 0;
    const torsoCy = is3 ? baseCy - baseHalfH * nest - midHalfH * (nest - 0.04) : baseCy;
    const torsoCx = midOffX;
    const torsoR = is3 ? mr : br;
    const headOffX = (data.headOffsetX ?? 0) * scale;
    const headCx = torsoCx * 0.6 + headOffX;
    const headCy = is3
      ? torsoCy - midHalfH * (nest + 0.02) - headHalfH * (nest + 0.02)
      : baseCy - baseHalfH * (nest + 0.06) - headHalfH * (nest + 0.02);

    const totalH = Math.abs(headCy - headHalfH) + hr * 0.7;
    const footHalfW = br * dna.baseContour.scaleX * 0.62;
    return {
      scale,
      br,
      mr,
      hr,
      is3,
      baseCy,
      torsoCx,
      torsoCy,
      torsoR,
      headCx,
      headCy,
      totalH,
      footHalfW,
    };
  }

  /** 评估某水平坐标与底座半径在指定窗口顶面上的物理支撑与重心悬空状态 */
  private evaluateWindowSupport(
    win: ObstacleRect,
    x: number,
    baseRadius: number,
    comShiftX = 0
  ): SupportEvaluation {
    const footHalfW = Math.max(8, baseRadius * 0.62);
    const leftEdge = win.x;
    const rightEdge = win.x + win.width;
    const contactL = Math.max(x - footHalfW, leftEdge);
    const contactR = Math.min(x + footHalfW, rightEdge);
    const supportedW = Math.max(0, contactR - contactL);
    const supportRatio = supportedW / (footHalfW * 2);

    const comX = x + comShiftX;
    const marginL = comX - leftEdge;
    const marginR = rightEdge - comX;
    const comOutside = marginL < footHalfW * 0.16 || marginR < footHalfW * 0.16;

    let overhangDir: -1 | 0 | 1 = 0;
    if (marginL < marginR) {
      if (marginL < footHalfW * 0.85) overhangDir = -1;
    } else if (marginR < footHalfW * 0.85) {
      overhangDir = 1;
    }

    let stability: SnowmanStability = 'stable';
    if (comOutside || supportRatio < EDGE_TIP_SUPPORT_THRESHOLD || win.width < footHalfW * 1.15) {
      stability = 'unstable';
    } else if (supportRatio < EDGE_WARN_SUPPORT_THRESHOLD || Math.min(marginL, marginR) < footHalfW * 0.45) {
      stability = 'precarious';
    }

    const slope = this.surfaceProviders.getWindowCapSlope?.(win.id, x) ?? 0;
    const surfY = this.getWindowSurfaceY(win, x);
    return {
      anchorMode: 'window',
      obstacleId: win.id,
      windowRect: win,
      surfaceY: surfY,
      slopeAngle: slope,
      supportRatio,
      overhangDir,
      stability,
      supportWidth: win.width,
      windowXRatio: (x - win.x) / Math.max(1, win.width),
    };
  }

  /** 评估某坐标正下方最近的支撑面（最高可达的软件窗口顶面 或 底部起伏雪地） */
  private evaluateSupportBelow(
    x: number,
    fromY: number,
    baseRadius: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    excludeObstacleId?: string,
    comShiftX = 0
  ): SupportEvaluation {
    const footHalfW = Math.max(8, baseRadius * 0.62);
    let bestWin: SupportEvaluation | null = null;
    let bestWinZ = -Infinity;
    const totalObs = obstacles.length;

    for (let i = 0; i < totalObs; i++) {
      const obs = obstacles[i];
      if (!isWindowObstacle(obs)) continue;
      if (excludeObstacleId && obs.id === excludeObstacleId) continue;
      // 水平方向只要雪球底座有一点与窗口顶面有接触投影就纳入评估（边缘放置才能触发真实倾倒！）
      if (x + footHalfW * 0.92 < obs.x || x - footHalfW * 0.92 > obs.x + obs.width) continue;

      const sampleX = clamp(x, obs.x + 2, obs.x + obs.width - 2);
      const surfY = this.getWindowSurfaceY(obs, sampleX);
      // 支撑面必须在当前位置下方（允许 26px 容差兼容紧贴/微嵌入点击）
      if (surfY < fromY - 26) continue;
      // 严格跳过被更高层软件窗口压住的窗顶位置，防止掉落雪人/雪球卡进上层窗口内部！
      if (
        isPointOccludedByUpperWindow(sampleX, surfY, obs.id, obstacles) ||
        isPointOccludedByUpperWindow(sampleX, obs.y + 4, obs.id, obstacles)
      ) {
        continue;
      }

      const winZ = getEffectiveWindowZ(obs, i, totalObs);
      if (
        !bestWin ||
        surfY < bestWin.surfaceY - 2 ||
        (Math.abs(surfY - bestWin.surfaceY) <= 2 && winZ > bestWinZ)
      ) {
        bestWin = this.evaluateWindowSupport(obs, x, baseRadius, comShiftX);
        bestWinZ = winZ;
      }
    }

    if (bestWin) return bestWin;

    // 回退到底部积雪表面
    const clampedX = clamp(x, 20, this.width - 20);
    const groundY = this.getEmbeddedGroundY(heightmap, clampedX, baseRadius);
    const slope = this.getGroundSlope(heightmap, clampedX, Math.max(12, baseRadius * 0.65));
    const absSlope = Math.abs(slope);
    const stability: SnowmanStability =
      absSlope > STEEP_SLOPE_THRESHOLD
        ? 'unstable'
        : absSlope > STEEP_SLOPE_THRESHOLD * 0.68
          ? 'precarious'
          : 'stable';

    return {
      anchorMode: 'ground',
      surfaceY: groundY,
      slopeAngle: slope,
      supportRatio: 1,
      overhangDir: absSlope > STEEP_SLOPE_THRESHOLD * 0.68 ? (slope > 0 ? 1 : -1) : 0,
      stability,
      supportWidth: this.width,
    };
  }

  /** 解析成品雪人脚底当前真实的屏幕坐标 */
  private resolveFootPosition(
    it: SnowmanRuntime,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[]
  ): { x: number; y: number; visible: boolean } {
    if (
      it.physState === 'dragging' ||
      it.physState === 'airborne' ||
      it.physState === 'tumbling' ||
      it.physState === 'tipping' ||
      it.aiState === 'plow-jump' ||
      it.aiState === 'plow-pushed'
    ) {
      return { x: it.worldX, y: it.worldY, visible: true };
    }

    const d = it.data;
    const effR = d.baseRadius * (d.scaleFactor ?? 1);
    if (d.anchorMode === 'window' && d.obstacleId) {
      const win = obstacles.find((o) => o.id === d.obstacleId);
      if (win) {
        const wx = win.x + win.width * (d.windowXRatio ?? 0.5);
        const wy = this.getWindowSurfaceY(win, clamp(wx, win.x + 2, win.x + win.width - 2));
        return { x: wx, y: wy, visible: true };
      }
      return {
        x: d.xRatio * this.width,
        y: this.getEmbeddedGroundY(heightmap, d.xRatio * this.width, effR),
        visible: false,
      };
    }

    const cx = d.xRatio * this.width;
    return { x: cx, y: this.getEmbeddedGroundY(heightmap, cx, effR), visible: true };
  }

  /** 解析半成品雪球堆的脚底坐标 */
  private resolveStackFoot(
    st: SnowballStackItem,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[]
  ): { x: number; y: number; visible: boolean } {
    if (st.fallingFromWindow && st.fallY !== undefined) {
      return { x: st.fallX ?? st.xRatio * this.width, y: st.fallY, visible: true };
    }
    const baseR = st.balls[0]?.radius ?? 18;
    if (st.anchorMode === 'window' && st.obstacleId) {
      const win = obstacles.find((o) => o.id === st.obstacleId);
      if (win) {
        const wx = win.x + win.width * (st.windowXRatio ?? 0.5);
        const wy = this.getWindowSurfaceY(win, clamp(wx, win.x + 2, win.x + win.width - 2));
        return { x: wx, y: wy, visible: true };
      }
      return {
        x: st.xRatio * this.width,
        y: this.getEmbeddedGroundY(heightmap, st.xRatio * this.width, baseR),
        visible: false,
      };
    }
    const cx = st.xRatio * this.width;
    return { x: cx, y: this.getEmbeddedGroundY(heightmap, cx, baseR), visible: true };
  }

  /** 计算半成品雪球堆最顶部球心坐标（供引导提示与新球磁吸判定） */
  private getStackTopInfo(
    st: SnowballStackItem,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[]
  ): { x: number; topY: number; topRadius: number; visible: boolean } {
    const foot = this.resolveStackFoot(st, heightmap, obstacles);
    const b0 = st.balls[0];
    let curY = foot.y - b0.radius * 0.8;
    let curX = foot.x;
    let curR = b0.radius;

    for (let i = 1; i < st.balls.length; i++) {
      const b = st.balls[i];
      curY -= curR * 0.74 + b.radius * 0.7;
      curX = foot.x + b.offsetX;
      curR = b.radius;
    }

    return { x: curX, topY: curY - curR, topRadius: curR, visible: foot.visible };
  }

  /** 在指定位置爆发滚动碎雪块与粉雪雾（失衡翻落、重力砸地、斜坡滑落时触发） */
  private spawnSnowChunks(
    x: number,
    y: number,
    count: number,
    baseVx = 0,
    baseVy = -50,
    includeChunks = true
  ): void {
    for (let i = 0; i < count; i++) {
      if (this.snowChunks.length >= MAX_SNOW_CHUNKS) {
        this.snowChunks.shift();
      }
      const isPowder = !includeChunks || i % 2 === 1;
      const spreadAngle = -Math.PI * 0.92 + Math.random() * Math.PI * 0.84;
      const spd = isPowder ? 24 + Math.random() * 64 : 38 + Math.random() * 82;
      this.snowChunks.push({
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 8,
        vx: baseVx + Math.cos(spreadAngle) * spd,
        vy: baseVy + Math.sin(spreadAngle) * spd * 0.75,
        r: isPowder ? 1.8 + Math.random() * 2.4 : 3.2 + Math.random() * 4.4,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 9,
        life: 0,
        maxLife: isPowder ? 0.55 + Math.random() * 0.5 : 0.95 + Math.random() * 0.7,
        isPowder,
      });
    }
  }

  /** 当承载窗口被左右晃动或关闭时，让窗口上的雪人与未完成雪球都按真实重力与惯性坠落！ */
  public handleWindowShaken(
    obstacleId: string,
    impulseX: number,
    obstacles: ObstacleRect[],
    sound?: SoundEngine,
    fallbackRect?: ObstacleRect
  ): number {
    let dropped = 0;
    const cached = this.obstacleKinematics.get(obstacleId);
    const win =
      obstacles.find((o) => o.id === obstacleId) ??
      fallbackRect ??
      (cached
        ? {
            id: obstacleId,
            x: cached.x,
            y: cached.y,
            width: cached.width,
            height: cached.height,
            kind: 'window' as const,
          }
        : undefined);

    for (const it of this.items) {
      if (it.data.anchorMode === 'window' && it.data.obstacleId === obstacleId) {
        const curX = win
          ? win.x + win.width * (it.data.windowXRatio ?? 0.5)
          : it.worldX || it.data.xRatio * this.width;
        const curY = win ? this.getWindowSurfaceY(win, curX) : it.worldY || this.height * 0.35;
        const pushDir = impulseX !== 0 ? Math.sign(impulseX) : Math.random() > 0.5 ? 1 : -1;

        it.data.anchorMode = 'ground';
        it.data.obstacleId = undefined;
        it.data.xRatio = clamp((curX + pushDir * 12) / this.width, 0.05, 0.95);
        it.worldX = curX;
        it.worldY = curY;
        it.vx = clamp(impulseX * 0.55 + pushDir * 42, -240, 240);
        it.vy = -110 - Math.random() * 45;
        it.physState = Math.abs(impulseX) > 40 ? 'tumbling' : 'airborne';
        it.tumbleAngle = it.restTilt + it.wobble;
        it.tumbleSpin = pushDir * (2.6 + Math.random() * 2.4);
        it.wobbleVel = pushDir * 6.5;
        it.ignoreObstacleId = obstacleId;
        it.ignoreObstacleTimer = 0.34;
        it.fallingFromWindow = true;
        it.fallY = curY;
        it.fallVy = it.vy;
        it.fallStartY = curY;
        this.spawnSnowChunks(curX, curY, 6, it.vx * 0.4, -55, true);
        dropped++;
      }
    }

    for (const st of this.looseStacks) {
      if (st.anchorMode === 'window' && st.obstacleId === obstacleId) {
        const curX = win ? win.x + win.width * (st.windowXRatio ?? 0.5) : st.xRatio * this.width;
        const curY = win ? this.getWindowSurfaceY(win, curX) : this.height * 0.35;
        st.anchorMode = 'ground';
        st.obstacleId = undefined;
        st.xRatio = clamp(curX / this.width, 0.05, 0.95);
        st.fallingFromWindow = true;
        st.fallX = curX;
        st.fallY = curY;
        st.fallVx = clamp(impulseX * 0.4, -180, 180);
        st.fallVy = -68;
        st.ignoreObstacleId = obstacleId;
        st.ignoreObstacleTimer = 0.3;
        this.spawnSnowChunks(curX, curY, 4, impulseX * 0.3, -40, true);
        dropped++;
      }
    }

    // 停留在窗口顶雪上的掉落树枝也会随着窗口关闭或晃动一起坠落到底部雪地！
    for (const br of this.branches) {
      if (br.state === 'grounded' && br.anchorMode === 'window' && br.obstacleId === obstacleId) {
        const curX = win ? win.x + win.width * (br.windowXRatio ?? 0.5) : br.x;
        const curY = win ? win.y - 6 : br.y;
        br.anchorMode = 'ground';
        br.obstacleId = undefined;
        br.state = 'falling';
        br.x = curX;
        br.y = curY;
        br.vx = impulseX * 0.25 + (Math.random() - 0.5) * 45;
        br.vy = -45;
        br.spin = (Math.random() - 0.5) * 4.5;
      }
    }

    if (dropped > 0) {
      sound?.playSnowmanPop();
    }
    return dropped;
  }

  /** 返回当前场上全部飘落/待拾取树枝（供 UI 或单元测试查询） */
  public getFallenBranches(): ReadonlyArray<FallenBranch> {
    return this.branches;
  }

  /** 返回所有可抓取树枝的逻辑像素热区矩形（供 Windows 宿主透明穿透动态解锁！） */
  public getBranchInteractiveZones(
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[]
  ): Array<{ x: number; y: number; width: number; height: number }> {
    const zones: Array<{ x: number; y: number; width: number; height: number }> = [];
    for (const br of this.branches) {
      if (br.state === 'flying') continue;
      const pos = this.resolveBranchPosition(br, heightmap, obstacles);
      const pad = Math.max(30, br.length * 0.8);
      zones.push({
        x: Math.round(pos.x - pad),
        y: Math.round(pos.y - pad),
        width: Math.round(pad * 2),
        height: Math.round(pad * 2),
      });
    }
    return zones;
  }

  public isDraggingBranch(): boolean {
    return this.draggingBranchId !== null;
  }

  public isHoveringBranch(): boolean {
    return this.hoveredBranchId !== null;
  }

  /** 从顶部雪松或指定树冠处飘落一根精致小树枝，落定在雪地或软件窗口顶雪上供拾取做雪人手臂 */
  public spawnFallingBranch(
    originX?: number,
    originY?: number,
    style?: BranchStyle,
    windStrength = 16
  ): FallenBranch {
    const activeCount = this.branches.filter((b) => b.state !== 'flying').length;
    if (activeCount >= MAX_FALLEN_BRANCHES) {
      const oldestIdx = this.branches.findIndex((b) => b.state === 'grounded');
      if (oldestIdx >= 0) this.branches.splice(oldestIdx, 1);
      else this.branches.shift();
    }

    const fromSide = Math.random() > 0.5 ? 1 : -1;
    const x =
      originX ??
      (fromSide < 0
        ? this.width * (0.08 + Math.random() * 0.22)
        : this.width * (0.52 + Math.random() * 0.36));
    const y = originY ?? this.height * (0.12 + Math.random() * 0.24);
    const pickedStyle = style ?? BRANCH_STYLES[Math.floor(Math.random() * BRANCH_STYLES.length)];

    const br: FallenBranch = {
      id: `branch-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      x,
      y,
      vx: windStrength * 0.55 + (Math.random() - 0.5) * 42,
      vy: 18 + Math.random() * 24,
      angle: (Math.random() - 0.5) * 0.9,
      spin: (Math.random() > 0.5 ? 1 : -1) * (1.2 + Math.random() * 1.9),
      length: 34 + Math.random() * 10,
      style: pickedStyle,
      state: 'falling',
      anchorMode: 'ground',
      glowPhase: Math.random() * Math.PI * 2,
    };
    this.branches.push(br);
    return br;
  }

  /** 计算所有成品雪人左右肩膀的手臂插槽世界坐标 */
  private getAllArmSlots(heightmap: SnowHeightmap, obstacles: ObstacleRect[]): ArmSlotInfo[] {
    const slots: ArmSlotInfo[] = [];
    for (const rt of this.items) {
      const foot = this.resolveFootPosition(rt, heightmap, obstacles);
      if (!foot.visible && rt.physState === 'grounded') continue;
      const m = this.getSnowmanMetrics(rt.data, rt.dna);
      const tilt =
        rt.physState === 'tipping'
          ? rt.tipAngle
          : rt.physState === 'tumbling'
            ? rt.tumbleAngle
            : rt.restTilt + rt.wobble;
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);

      const localShoulderY = m.torsoCy - m.torsoR * 0.14;
      const localLeftX = m.torsoCx - m.torsoR * 0.92;
      const localRightX = m.torsoCx + m.torsoR * 0.92;
      const leftArm = rt.data.leftArm ?? 'twig';
      const rightArm = rt.data.rightArm ?? 'twig';

      slots.push(
        {
          snowmanId: rt.data.id,
          side: 'left',
          x: foot.x + localLeftX * cosT - localShoulderY * sinT,
          y: foot.y + rt.bounceY + localLeftX * sinT + localShoulderY * cosT,
          hasArm: leftArm !== 'none',
        },
        {
          snowmanId: rt.data.id,
          side: 'right',
          x: foot.x + localRightX * cosT - localShoulderY * sinT,
          y: foot.y + rt.bounceY + localRightX * sinT + localShoulderY * cosT,
          hasArm: rightArm !== 'none',
        }
      );
    }
    return slots;
  }

  /** 解析单根树枝当前精确世界坐标（落定在窗口顶时随窗口移动！） */
  private resolveBranchPosition(
    br: FallenBranch,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[]
  ): { x: number; y: number } {
    if (br.state === 'grounded') {
      if (br.anchorMode === 'window' && br.obstacleId) {
        const win = obstacles.find((o) => o.id === br.obstacleId);
        if (win) {
          const wx = win.x + win.width * (br.windowXRatio ?? 0.5);
          return { x: wx, y: this.getWindowSurfaceY(win, wx) - 2 };
        }
      }
      return { x: br.x, y: heightmap.getSurfaceY(br.x) - 3 };
    }
    return { x: br.x, y: br.y };
  }

  private hitTestBranch(
    px: number,
    py: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[]
  ): FallenBranch | null {
    for (let i = this.branches.length - 1; i >= 0; i--) {
      const br = this.branches[i];
      if (br.state === 'flying') continue;
      if (
        br.state === 'grounded' &&
        br.anchorMode === 'window' &&
        br.obstacleId &&
        isPointOccludedByUpperWindow(px, py, br.obstacleId, obstacles)
      ) {
        continue;
      }
      const pos = this.resolveBranchPosition(br, heightmap, obstacles);
      if (Math.hypot(px - pos.x, py - pos.y) <= Math.max(26, br.length * 0.72)) {
        return br;
      }
    }
    return null;
  }

  private findClosestArmSlot(
    px: number,
    py: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    maxDist = 72
  ): ArmSlotInfo | null {
    const slots = this.getAllArmSlots(heightmap, obstacles);
    let best: ArmSlotInfo | null = null;
    let bestScore = Infinity;
    for (const s of slots) {
      const d = Math.hypot(px - s.x, py - s.y);
      if (d <= maxDist) {
        // 优先吸附尚未安装手臂的空肩槽
        const score = d - (s.hasArm ? 0 : 12);
        if (score < bestScore) {
          bestScore = score;
          best = s;
        }
      }
    }
    return best;
  }

  /** 将一根树枝正式安装到雪人左/右肩（若该侧原本已有树枝则把旧树枝弹落雪地！） */
  private attachBranchToSnowman(
    snowmanId: string,
    side: 'left' | 'right',
    style: BranchStyle,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): boolean {
    const rt = this.items.find((it) => it.data.id === snowmanId);
    if (!rt) return false;

    const prevArm = side === 'left' ? rt.data.leftArm : rt.data.rightArm;
    if (side === 'left') {
      rt.data.leftArm = style;
    } else {
      rt.data.rightArm = style;
    }

    const slot = this.getAllArmSlots(heightmap, obstacles).find(
      (s) => s.snowmanId === snowmanId && s.side === side
    );
    if (slot) {
      onSparkle?.(slot.x, slot.y);
      if (prevArm && prevArm !== 'none') {
        const dir = side === 'left' ? -1 : 1;
        const ejected = this.spawnFallingBranch(slot.x + dir * 18, slot.y - 8, prevArm, 0);
        ejected.vx = dir * (68 + Math.random() * 35);
        ejected.vy = -85;
      }
    }

    rt.bounceVel = -165;
    rt.squash = 0.14;
    rt.wobbleVel = (side === 'left' ? -1 : 1) * 4.8;
    this.armWaveBoost.set(snowmanId, 2.0);
    sound?.playGiftChime();
    return true;
  }

  /**
   * 尝试点击/抓起掉落树枝（在漫游模式与堆雪人模式下均可随时触发！）：
   * - 单击按住：抓起树枝拖动到任意雪人左/右肩装上手臂；
   * - 双击树枝：自动沿抛物线旋转飞向最近缺手臂的雪人自动装配！
   */
  public tryPointerDownBranch(
    px: number,
    py: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    sound?: SoundEngine
  ): { handled: boolean; autoFlying?: boolean; noSnowmanHint?: boolean } {
    const br = this.hitTestBranch(px, py, heightmap, obstacles);
    if (!br) return { handled: false };

    const now = performance.now();
    const isDoubleClick = this.lastBranchClickId === br.id && now - this.lastBranchClickAt < 380;
    this.lastBranchClickId = br.id;
    this.lastBranchClickAt = now;

    if (isDoubleClick) {
      const slots = this.getAllArmSlots(heightmap, obstacles);
      if (slots.length === 0) {
        const pos = this.resolveBranchPosition(br, heightmap, obstacles);
        br.state = 'dragging';
        br.x = pos.x;
        br.y = pos.y;
        this.draggingBranchId = br.id;
        return { handled: true, noSnowmanHint: true };
      }
      const pos = this.resolveBranchPosition(br, heightmap, obstacles);
      const missingSlots = slots.filter((s) => !s.hasArm);
      const pool = missingSlots.length > 0 ? missingSlots : slots;
      let target = pool[0];
      let bestD = Infinity;
      for (const s of pool) {
        const d = Math.hypot(s.x - pos.x, s.y - pos.y);
        if (d < bestD) {
          bestD = d;
          target = s;
        }
      }
      br.state = 'flying';
      br.anchorMode = 'ground';
      br.obstacleId = undefined;
      br.x = pos.x;
      br.y = pos.y;
      br.flyTarget = {
        snowmanId: target.snowmanId,
        side: target.side,
        startX: pos.x,
        startY: pos.y,
        progress: 0,
      };
      this.draggingBranchId = null;
      sound?.playSnowmanPop();
      return { handled: true, autoFlying: true };
    }

    const pos = this.resolveBranchPosition(br, heightmap, obstacles);
    br.state = 'dragging';
    br.anchorMode = 'ground';
    br.obstacleId = undefined;
    br.x = pos.x;
    br.y = pos.y;
    br.vx = 0;
    br.vy = 0;
    this.draggingBranchId = br.id;
    this.hoveredArmSlot = this.findClosestArmSlot(px, py, heightmap, obstacles);
    sound?.playToggleClick();
    return { handled: true };
  }

  /** 更新树枝拖拽位置或鼠标悬停高亮提示 */
  public tryPointerMoveBranch(
    px: number,
    py: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[]
  ): boolean {
    if (this.draggingBranchId) {
      const br = this.branches.find((b) => b.id === this.draggingBranchId);
      if (!br) {
        this.draggingBranchId = null;
        this.hoveredArmSlot = null;
        return false;
      }
      br.x = px;
      br.y = py;
      br.angle = clamp((px - this.width * 0.5) * 0.0005 - 0.18, -0.55, 0.55);
      this.hoveredArmSlot = this.findClosestArmSlot(px, py, heightmap, obstacles);
      return true;
    }

    const hover = this.hitTestBranch(px, py, heightmap, obstacles);
    this.hoveredBranchId = hover ? hover.id : null;
    return false;
  }

  /** 松手放下树枝：若靠近雪人左/右肩槽位则咔嚓装上手臂，否则重新落回雪地/窗顶！ */
  public tryPointerUpBranch(
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): {
    handled: boolean;
    attached?: { snowmanId: string; side: 'left' | 'right'; style: BranchStyle };
    droppedBack?: boolean;
  } {
    if (!this.draggingBranchId) return { handled: false };
    const idx = this.branches.findIndex((b) => b.id === this.draggingBranchId);
    this.draggingBranchId = null;
    let slot = this.hoveredArmSlot;
    this.hoveredArmSlot = null;

    if (idx < 0) return { handled: false };
    const br = this.branches[idx];
    if (!slot) {
      slot = this.findClosestArmSlot(br.x, br.y, heightmap, obstacles);
    }

    if (slot) {
      this.branches.splice(idx, 1);
      this.attachBranchToSnowman(slot.snowmanId, slot.side, br.style, heightmap, obstacles, sound, onSparkle);
      return {
        handled: true,
        attached: { snowmanId: slot.snowmanId, side: slot.side, style: br.style },
      };
    }

    br.state = 'falling';
    br.vx = (Math.random() - 0.5) * 24;
    br.vy = 20;
    br.spin = (Math.random() - 0.5) * 2.4;
    return { handled: true, droppedBack: true };
  }

  /** 清空所有拖拽/滚雪球临时交互状态，防止异常中断后出现残留卡死 */
  private resetTransientDragState(): void {
    this.draggingSnowman = null;
    this.draggingStack = null;
    this.rolling = null;
    this.hoveredSnapStackId = null;
    this.landingPreview = null;
  }

  /**
   * 漫游/编辑模式下通用的雪人及半成品雪球提拉拖拽入口
   * （供 SceneManager 直接绑定，让用户在漫游与堆雪人模式下都能随时拎起雪人换位或拖拽雪球叠放！）
   */
  public tryPointerDownSnowman(
    px: number,
    py: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    sound?: SoundEngine
  ): { handled: boolean; snowmanId?: string; looseStackId?: string } {
    this.lastHeightmap = heightmap;
    this.lastObstacles = obstacles;
    this.resetTransientDragState();

    // 1. 优先命中成品雪人
    const hitId = this.hitTest(px, py, heightmap, obstacles);
    if (hitId) {
      const rt = this.items.find((it) => it.data.id === hitId);
      if (rt) {
        const foot = this.resolveFootPosition(rt, heightmap, obstacles);
        this.selectedId = hitId;
        this.draggingSnowman = {
          id: hitId,
          x: px,
          y: py,
          startX: px,
          startY: py,
          grabOffsetX: px - foot.x,
          grabOffsetY: py - foot.y,
          lastX: px,
          lastMoveAt: performance.now(),
          vx: 0,
          moved: false,
        };
        rt.worldX = foot.x;
        rt.worldY = foot.y;
        this.triggerHappyBounce(hitId, sound);
        return { handled: true, snowmanId: hitId };
      }
    }

    // 2. 命中半成品雪球堆（1 球或 2 球本体）：在漫游与堆雪人模式下均可直接拎起拖拽叠放！
    const looseHit = this.hitTestLooseStack(px, py, heightmap, obstacles);
    if (looseHit && !looseHit.hitHintZone) {
      this.selectedId = null;
      this.draggingStack = {
        stackId: looseHit.stack.id,
        x: px,
        y: py,
        startX: px,
        startY: py,
        lastX: px,
        vx: 0,
        moved: false,
      };
      sound?.playSnowRoll();
      return { handled: true, looseStackId: looseHit.stack.id };
    }

    return { handled: false };
  }

  public tryPointerMoveSnowman(
    px: number,
    py: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[]
  ): boolean {
    if (this.draggingStack) {
      this.lastHeightmap = heightmap;
      this.lastObstacles = obstacles;
      return this.updateDraggingStack(px, py, heightmap, obstacles);
    }
    if (!this.draggingSnowman) return false;
    this.lastHeightmap = heightmap;
    this.lastObstacles = obstacles;

    const ds = this.draggingSnowman;
    const now = performance.now();
    const dt = Math.max(0.008, (now - ds.lastMoveAt) / 1000);
    const instantVx = clamp((px - ds.lastX) / dt, -900, 900);
    ds.vx = ds.vx * 0.55 + instantVx * 0.45;
    ds.lastX = px;
    ds.lastMoveAt = now;
    ds.x = px;
    ds.y = py;

    if (Math.hypot(px - ds.startX, py - ds.startY) > 6) {
      ds.moved = true;
    }

    if (ds.moved) {
      const rt = this.items.find((it) => it.data.id === ds.id);
      if (rt) {
        rt.physState = 'dragging';
        rt.fallingFromWindow = false;
        rt.worldX = clamp(px - ds.grabOffsetX, 24, this.width - 24);
        rt.worldY = clamp(py - ds.grabOffsetY, 36, this.height - 8);
        rt.dragSwingVel += clamp(-ds.vx * 0.006, -12, 12);

        const effR = rt.data.baseRadius * (rt.data.scaleFactor ?? 1);
        const evalSup = this.evaluateSupportBelow(
          rt.worldX,
          rt.worldY,
          effR,
          heightmap,
          obstacles,
          undefined,
          (rt.data.midOffsetX ?? 0) * 0.35 + (rt.data.headOffsetX ?? 0) * 0.25
        );
        this.landingPreview = {
          fromX: rt.worldX,
          fromY: rt.worldY,
          targetX: rt.worldX,
          targetY: evalSup.surfaceY,
          radius: effR,
          anchorMode: evalSup.anchorMode,
          obstacleId: evalSup.obstacleId,
          stability: evalSup.stability,
          slopeAngle: evalSup.slopeAngle,
          supportRatio: evalSup.supportRatio,
        };
      }
    }
    return true;
  }

  public tryPointerUpSnowman(
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): {
    handled: boolean;
    moved?: boolean;
    snowmanId?: string;
    stability?: SnowmanStability;
    state?: SnowmanPhysicsState;
    stackedMid?: boolean;
  } {
    if (this.draggingStack) {
      const res = this.finishDraggingStack(heightmap, obstacles, sound, onSparkle);
      return {
        handled: true,
        moved: Boolean(res.repositioned || res.changed || res.stackedMid),
        snowmanId: res.createdSnowmanId,
        stackedMid: res.stackedMid,
        state: res.tipping ? 'tipping' : res.airborne ? 'airborne' : 'grounded',
      };
    }

    if (!this.draggingSnowman) return { handled: false };
    const ds = this.draggingSnowman;
    this.draggingSnowman = null;
    this.landingPreview = null;

    const rt = this.items.find((it) => it.data.id === ds.id);
    if (!rt) return { handled: true, moved: false };
    if (!ds.moved) {
      return {
        handled: true,
        moved: false,
        snowmanId: rt.data.id,
        stability: rt.stability,
        state: rt.physState,
      };
    }

    const outcome = this.releaseSnowmanWithPhysics(
      rt,
      clamp(ds.vx * 0.22, -160, 160),
      heightmap,
      obstacles,
      sound,
      onSparkle
    );
    return {
      handled: true,
      moved: true,
      snowmanId: rt.data.id,
      stability: outcome.stability,
      state: outcome.state,
    };
  }

  /** 更新半成品雪球堆（1球或2球）的拖拽位置、宽容磁吸目标检测与物理落点预览 */
  private updateDraggingStack(
    x: number,
    y: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[]
  ): boolean {
    const ds = this.draggingStack;
    if (!ds) return false;
    const st = this.looseStacks.find((s) => s.id === ds.stackId);
    if (!st) {
      this.draggingStack = null;
      this.hoveredSnapStackId = null;
      this.landingPreview = null;
      return false;
    }

    ds.vx = ds.vx * 0.55 + (x - ds.lastX) * 28 * 0.45;
    ds.lastX = x;
    if (Math.hypot(x - ds.startX, y - ds.startY) > 4) {
      ds.moved = true;
    }
    ds.x = x;
    ds.y = y;

    const baseR = st.balls[0]?.radius ?? 16;
    // 允许 1 球堆或 2 球堆都磁吸叠放到任意另一半成品雪球堆上
    const snap = this.findSnapTargetStack(x, y, heightmap, obstacles, st.id, baseR);
    this.hoveredSnapStackId = snap ? snap.id : null;

    if (!snap && ds.moved) {
      const sup = this.evaluateSupportBelow(x, y + baseR * 0.72, baseR, heightmap, obstacles);
      this.landingPreview = {
        fromX: x,
        fromY: y + baseR * 0.72,
        targetX: x,
        targetY: sup.surfaceY,
        radius: baseR,
        anchorMode: sup.anchorMode,
        obstacleId: sup.obstacleId,
        stability: sup.stability,
        slopeAngle: sup.slopeAngle,
        supportRatio: sup.supportRatio,
      };
    } else {
      this.landingPreview = null;
    }
    return true;
  }

  /** 结束半成品雪球堆拖拽：优先兜底检测吸附叠放合并，否则按真实物理松手落位 */
  private finishDraggingStack(
    hm: SnowHeightmap | null,
    obs: ObstacleRect[],
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): {
    changed: boolean;
    repositioned?: boolean;
    createdSnowmanId?: string;
    stackedMid?: boolean;
    tipping?: boolean;
    airborne?: boolean;
  } {
    const ds = this.draggingStack;
    const cachedSnapId = this.hoveredSnapStackId;
    this.draggingStack = null;
    this.hoveredSnapStackId = null;
    this.landingPreview = null;

    if (!ds) return { changed: false };
    const draggedIdx = this.looseStacks.findIndex((s) => s.id === ds.stackId);
    if (draggedIdx < 0) return { changed: false };

    const draggedStack = this.looseStacks[draggedIdx];
    const draggedR = draggedStack.balls[0]?.radius ?? 16;

    // 释放瞬间兜底再检测一次附近可叠放目标堆，防止快速甩拖漏判
    let snapId = cachedSnapId && cachedSnapId !== ds.stackId ? cachedSnapId : null;
    if (!snapId && ds.moved && hm) {
      const fallbackSnap = this.findSnapTargetStack(ds.x, ds.y, hm, obs, ds.stackId, draggedR);
      if (fallbackSnap) {
        snapId = fallbackSnap.id;
      }
    }

    if (snapId && snapId !== ds.stackId) {
      const targetExists = this.looseStacks.some((s) => s.id === snapId);
      if (targetExists) {
        const [dragged] = this.looseStacks.splice(draggedIdx, 1);
        const res = this.mergeBallsOntoStack(snapId, dragged.balls, sound);
        onSparkle?.(ds.x, ds.y);
        return {
          changed: res.action === 'completed-snowman',
          repositioned: true,
          createdSnowmanId: res.snowmanId,
          stackedMid: res.action === 'stacked-mid',
        };
      }
    }

    // 若在已有 1 球或 2 球雪球堆上轻轻点击（未拖动），直接顺手在它上方堆砌下一层雪人身体（第2球躯干 / 第3球雪人头成型）！
    if (!ds.moved) {
      const st = this.looseStacks[draggedIdx];
      if (st && st.balls.length < 3) {
        const topR = st.balls[st.balls.length - 1]?.radius ?? 20;
        const nextR = Math.round(clamp(topR * (0.72 + Math.random() * 0.1), 10, 30));
        const offsetX = Math.round((Math.random() - 0.5) * 4.5);
        const topPos = hm ? this.getStackTopInfo(st, hm, obs) : { x: ds.x, topY: ds.y };
        const res = this.stackBallOnto(st.id, nextR, offsetX, sound);
        onSparkle?.(topPos.x, topPos.topY);
        return {
          changed: res.action === 'completed-snowman',
          repositioned: false,
          createdSnowmanId: res.snowmanId,
          stackedMid: res.action === 'stacked-mid',
        };
      }
      return { changed: false, repositioned: false };
    }

    if (ds.moved && hm) {
      const st = this.looseStacks[draggedIdx];
      const baseR = st.balls[0]?.radius ?? 16;
      const releaseFootY = ds.y + baseR * 0.72;
      const sup = this.evaluateSupportBelow(ds.x, releaseFootY, baseR, hm, obs);
      const dropDist = sup.surfaceY - releaseFootY;
      st.xRatio = clamp(ds.x / this.width, 0.04, 0.96);

      if (dropDist > 16 || sup.stability === 'unstable') {
        st.anchorMode = 'ground';
        st.obstacleId = undefined;
        st.fallingFromWindow = true;
        st.fallX = ds.x;
        st.fallY = releaseFootY;
        st.fallVx =
          sup.stability === 'unstable'
            ? (sup.overhangDir || 1) * 72 + clamp(ds.vx * 0.25, -90, 90)
            : clamp(ds.vx * 0.25, -110, 110);
        st.fallVy = 25;
        if (sup.stability === 'unstable' && sup.obstacleId) {
          st.ignoreObstacleId = sup.obstacleId;
          st.ignoreObstacleTimer = 0.28;
        }
        return { changed: false, repositioned: true, airborne: true, tipping: sup.stability === 'unstable' };
      }

      if (sup.anchorMode === 'window' && sup.obstacleId && sup.windowRect) {
        st.anchorMode = 'window';
        st.obstacleId = sup.obstacleId;
        st.windowXRatio = sup.windowXRatio;
      } else {
        st.anchorMode = 'ground';
        st.obstacleId = undefined;
      }
      st.fallingFromWindow = false;
      st.squash = 0.16;
    }
    return { changed: false, repositioned: ds.moved };
  }

  /** 松手释放雪人：评估落差与支撑面，紧贴面即刻着陆/检衡，半空则重力下落！ */
  private releaseSnowmanWithPhysics(
    rt: SnowmanRuntime,
    throwVx: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): { stability: SnowmanStability; state: SnowmanPhysicsState } {
    const effR = rt.data.baseRadius * (rt.data.scaleFactor ?? 1);
    const comShift = (rt.data.midOffsetX ?? 0) * 0.35 + (rt.data.headOffsetX ?? 0) * 0.25;
    const sup = this.evaluateSupportBelow(
      rt.worldX,
      rt.worldY,
      effR,
      heightmap,
      obstacles,
      undefined,
      comShift
    );

    const dropDist = sup.surfaceY - rt.worldY;
    rt.wobble = clamp(rt.dragSwing, -0.45, 0.45);
    rt.wobbleVel = clamp(rt.dragSwingVel * 0.4, -4, 4);
    rt.dragSwing = 0;
    rt.dragSwingVel = 0;

    if (dropDist > 18) {
      // 在半空释放 -> 进入重力自由下落，落地时自动判定支撑面与边缘失衡！
      rt.physState = 'airborne';
      rt.fallingFromWindow = true;
      rt.vx = throwVx;
      rt.vy = 20;
      rt.fallY = rt.worldY;
      rt.fallVy = rt.vy;
      rt.fallStartY = rt.worldY;
      rt.data.anchorMode = 'ground';
      rt.data.obstacleId = undefined;
      rt.data.xRatio = clamp(rt.worldX / this.width, 0.04, 0.96);
      rt.stability = sup.stability;
      rt.supportRatio = sup.supportRatio;
      return { stability: sup.stability, state: 'airborne' };
    }

    // 紧贴支撑面直接落位并立即进行重心平衡检验
    this.settleSnowmanOnSupport(rt, sup, Math.max(90, Math.abs(rt.vy)), heightmap, sound, onSparkle);
    return { stability: rt.stability, state: rt.physState };
  }

  /** 将雪人落定到目标支撑面，若重心越界或坡度过陡则触发真实倾倒滑落！ */
  private settleSnowmanOnSupport(
    rt: SnowmanRuntime,
    sup: SupportEvaluation,
    impactVy: number,
    heightmap: SnowHeightmap,
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): void {
    const effR = rt.data.baseRadius * (rt.data.scaleFactor ?? 1);
    rt.worldY = sup.surfaceY;
    rt.fallY = sup.surfaceY;
    rt.vx = 0;
    rt.vy = 0;
    rt.fallVy = 0;
    rt.fallingFromWindow = false;
    rt.fallStartY = null;
    rt.groundSlope = sup.slopeAngle;
    rt.supportRatio = sup.supportRatio;
    rt.stability = sup.stability;

    // 挤压回弹与落地雪粉
    const impactFactor = clamp(impactVy / 480, 0.22, 1.0);
    rt.squash = Math.min(0.34, 0.12 + impactFactor * 0.22);
    rt.squashVel = impactFactor * 2.2;
    rt.bounceVel = -Math.min(145, 55 + impactFactor * 95);

    if (sup.anchorMode === 'window' && sup.obstacleId && sup.windowRect) {
      rt.data.anchorMode = 'window';
      rt.data.obstacleId = sup.obstacleId;
      rt.data.windowXRatio = sup.windowXRatio ?? (rt.worldX - sup.windowRect.x) / sup.windowRect.width;
      rt.data.xRatio = clamp(rt.worldX / this.width, 0.04, 0.96);
    } else {
      rt.data.anchorMode = 'ground';
      rt.data.obstacleId = undefined;
      rt.data.xRatio = clamp(rt.worldX / this.width, 0.04, 0.96);
      if (impactVy > 190) {
        heightmap.scoop(rt.worldX, effR * 0.85, clamp(impactVy * 0.005, 0.5, 2.2));
      }
    }

    if (impactVy > 130) {
      this.spawnSnowChunks(rt.worldX, sup.surfaceY, Math.round(4 + impactFactor * 6), 0, -45, true);
      onSparkle?.(rt.worldX, sup.surfaceY);
      sound?.playSnowmanPop();
    }

    // 物理平衡判定：重心越界（窗口边缘悬空）或极陡雪坡 -> 触发真实晃动倾倒！
    if (sup.stability === 'unstable') {
      const dir: -1 | 1 =
        sup.overhangDir !== 0 ? sup.overhangDir : sup.slopeAngle >= 0 ? 1 : -1;
      rt.physState = 'tipping';
      rt.tipDir = dir;
      rt.tipAngle = clamp(rt.restTilt + rt.wobble + dir * 0.08, -0.5, 0.5);
      rt.tipAngularVel = dir * (1.35 + impactFactor * 1.1);
      if (sup.anchorMode === 'window' && sup.windowRect) {
        rt.tipPivotX = dir < 0 ? sup.windowRect.x : sup.windowRect.x + sup.windowRect.width;
      } else {
        rt.tipPivotX = rt.worldX + dir * effR * 0.45;
      }
      rt.tipPivotY = sup.surfaceY;
      return;
    }

    // 稳固或微悬预警态：依据坡度计算自然重心微倾角（坡面角 × 0.68 + 个体自然姿态）
    const edgeLean = sup.stability === 'precarious' ? sup.overhangDir * 0.075 : 0;
    rt.restTilt = clamp(sup.slopeAngle * 0.68 + rt.dna.naturalLean * 0.72 + edgeLean, -0.26, 0.26);
    rt.data.tiltAngle = rt.restTilt;
    rt.physState = 'grounded';
    if (sup.stability === 'precarious') {
      rt.wobbleVel += sup.overhangDir * 2.6;
    }
  }

  /**
   * 鼠标点击位置自适应物理放置一只独一无二的成品雪人：
   * - 根据点击位置所处的真实环境（雪坡 / 宽窗 / 窄窗 / 半空高度）自动适配合理尺寸比例与着陆姿态；
   * - 点击在半空时受重力下落并带挤压回弹落到下方最近的软件窗口或雪地上；
   * - 点击在窗口悬空边缘或极陡雪坡时真实晃动倾倒滑落，绝不违背物理悬空站立！
   */
  public placeSnowmanAt(
    x: number,
    y: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    sound?: SoundEngine,
    options?: {
      balls?: 2 | 3;
      leftArm?: SnowmanArmStyle;
      rightArm?: SnowmanArmStyle;
      bodyType?: SnowmanBodyType;
    }
  ): {
    snowman: SnowmanData;
    landedImmediately: boolean;
    stability: SnowmanStability;
    state: SnowmanPhysicsState;
  } {
    this.lastHeightmap = heightmap;
    this.lastObstacles = obstacles;

    const clampedX = clamp(x, 28, this.width - 28);
    const clampedY = clamp(y, 38, this.height - 8);

    // 预估点击点下方最近支撑面，用于自适应体型尺度（高处/窄窗更玲珑，底雪前景更饱满！）
    const prelimSup = this.evaluateSupportBelow(clampedX, clampedY, 24, heightmap, obstacles);
    const yRatio = clamp(clampedY / Math.max(1, this.height), 0, 1);

    let adaptiveScale = 0.84 + yRatio * 0.3; // 越高处/远景略娇小，越靠近前景色越饱满
    if (prelimSup.anchorMode === 'window' && prelimSup.windowRect) {
      const winScale = clamp(prelimSup.windowRect.width / 350, 0.54, 0.86);
      adaptiveScale = Math.min(adaptiveScale, winScale);
    }

    const diverse = this.pickDiverseTraits(options?.bodyType);
    const balls: 2 | 3 =
      options?.balls ?? (diverse.bodyType === 'chubby-mini' && Math.random() < 0.55 ? 2 : 3);

    // 按体型原型构建各具特色的三球半径比例，告别呆板同尺寸！
    let baseR = 26 + Math.random() * 8;
    let midRatio = 0.72;
    let headRatio = 0.52;
    if (diverse.bodyType === 'pear') {
      baseR = 30 + Math.random() * 7;
      midRatio = 0.69 + Math.random() * 0.06;
      headRatio = 0.47 + Math.random() * 0.06;
    } else if (diverse.bodyType === 'tall') {
      baseR = 25 + Math.random() * 6;
      midRatio = 0.77 + Math.random() * 0.06;
      headRatio = 0.56 + Math.random() * 0.05;
    } else if (diverse.bodyType === 'chubby-mini') {
      baseR = 20 + Math.random() * 6;
      midRatio = 0.78 + Math.random() * 0.06;
      headRatio = 0.64 + Math.random() * 0.07;
    } else {
      baseR = 24 + Math.random() * 7;
      midRatio = 0.73 + Math.random() * 0.07;
      headRatio = 0.54 + Math.random() * 0.07;
    }

    const fittedBaseR = Math.round(clamp(baseR * adaptiveScale, 13, 38));
    const fittedMidR = balls === 3 ? Math.round(clamp(fittedBaseR * midRatio, 10, 29)) : undefined;
    const fittedHeadR = Math.round(clamp(fittedBaseR * headRatio, 8, 22));
    const midOffX =
      diverse.bodyType === 'tilted-playful'
        ? Math.round((Math.random() > 0.5 ? 1 : -1) * (2 + Math.random() * 3))
        : Math.round((Math.random() - 0.5) * 3.5);
    const headOffX =
      diverse.bodyType === 'tilted-playful'
        ? Math.round((Math.random() > 0.5 ? 1 : -1) * (2 + Math.random() * 3.5))
        : Math.round((Math.random() - 0.5) * 3.5);

    const armPool: BranchStyle[] = ['twig', 'pine-berry', 'forked'];
    const pickedArm = armPool[Math.floor(Math.random() * armPool.length)];

    const rt = this.spawnSnowman(
      {
        xRatio: clampedX / this.width,
        baseRadius: fittedBaseR,
        midRadius: fittedMidR,
        headRadius: fittedHeadR,
        balls,
        midOffsetX: midOffX,
        headOffsetX: headOffX,
        hat: diverse.hat,
        scarfColor: diverse.scarfColor,
        scarfStyle: diverse.scarfStyle,
        buttonStyle: diverse.buttonStyle,
        expression: diverse.expression,
        prop: diverse.prop,
        bodyType: diverse.bodyType,
        dnaSeed: diverse.dnaSeed,
        scaleFactor: 1,
        leftArm: options?.leftArm ?? pickedArm,
        rightArm: options?.rightArm ?? pickedArm,
        anchorMode: prelimSup.anchorMode,
        obstacleId: prelimSup.obstacleId,
        windowXRatio: prelimSup.windowXRatio,
      },
      { x: clampedX, y: clampedY, state: 'airborne', vx: 0, vy: 0 }
    );

    const exactSup = this.evaluateSupportBelow(
      clampedX,
      clampedY,
      fittedBaseR,
      heightmap,
      obstacles,
      undefined,
      midOffX * 0.35 + headOffX * 0.25
    );
    const dropDist = exactSup.surfaceY - clampedY;

    if (dropDist <= 22) {
      this.settleSnowmanOnSupport(rt, exactSup, 145, heightmap, sound);
      return {
        snowman: rt.data,
        landedImmediately: true,
        stability: rt.stability,
        state: rt.physState,
      };
    }

    // 点击在半空 -> 从鼠标点击位置受重力自然加速下落！
    rt.worldX = clampedX;
    rt.worldY = clampedY;
    rt.physState = 'airborne';
    rt.fallingFromWindow = true;
    rt.fallY = clampedY;
    rt.vy = 24;
    rt.fallVy = 24;
    rt.data.anchorMode = 'ground';
    rt.data.obstacleId = undefined;
    rt.stability = exactSup.stability;
    rt.supportRatio = exactSup.supportRatio;
    sound?.playSnowmanPop();

    return {
      snowman: rt.data,
      landedImmediately: false,
      stability: exactSup.stability,
      state: 'airborne',
    };
  }

  /** 智能去重随机穿搭/体型选择器，杜绝相邻雪人“撞衫克隆” */
  private pickDiverseTraits(forcedBodyType?: SnowmanBodyType): {
    dnaSeed: number;
    bodyType: SnowmanBodyType;
    hat: SnowmanHat;
    scarfColor: string;
    scarfStyle: SnowmanScarfStyle;
    buttonStyle: SnowmanButtonStyle;
    expression: SnowmanExpression;
    prop: SnowmanProp;
  } {
    const recent = this.items.slice(-3);
    const recentBodies = new Set(recent.map((it) => it.dna.bodyType));
    const recentHats = new Set(recent.map((it) => it.data.hat));
    const recentScarves = new Set(recent.map((it) => it.data.scarfColor));
    const recentExps = new Set(recent.map((it) => it.data.expression));
    const recentScarfStyles = new Set(recent.map((it) => it.dna.scarfStyle));

    const pickAvoid = <T>(pool: readonly T[], avoid: Set<T>): T => {
      const fresh = pool.filter((item) => !avoid.has(item));
      const src = fresh.length > 0 ? fresh : pool;
      return src[Math.floor(Math.random() * src.length)];
    };

    const props: SnowmanProp[] = ['none', 'none', 'lantern', 'cane', 'broom'];
    return {
      dnaSeed: ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 42,
      bodyType: forcedBodyType ?? pickAvoid(BODY_TYPES, recentBodies),
      hat: pickAvoid(HAT_POOL, recentHats),
      scarfColor: pickAvoid(SCARF_COLORS, recentScarves),
      scarfStyle: pickAvoid(SCARF_STYLES, recentScarfStyles),
      buttonStyle: BUTTON_STYLES[Math.floor(Math.random() * BUTTON_STYLES.length)],
      expression: pickAvoid(EXPRESSION_POOL, recentExps),
      prop: props[Math.floor(Math.random() * props.length)],
    };
  }

  /**
   * 逐球放一个独立雪球（大/中/小），可选择放在地面随机错落位置、某窗口顶，或自动叠到当前半成品雪球上！
   * 绝不会整只生成成品雪人——始终是一球一球堆叠。
   */
  public placeSingleBall(
    sizePreset: 'lg' | 'md' | 'sm',
    target: 'ground' | 'window' | 'stack-next',
    obstacles: ObstacleRect[],
    sound?: SoundEngine
  ): { action: 'placed-ball' | 'stacked-mid' | 'completed-snowman'; snowmanId?: string } {
    this.lastObstacles = obstacles;
    const jitter = () => (Math.random() - 0.5) * 6;
    const baseRadiusMap = { lg: 31 + jitter(), md: 22 + jitter() * 0.7, sm: 14 + jitter() * 0.5 };
    const radius = Math.round(clamp(baseRadiusMap[sizePreset], 10, 39));

    if (target === 'stack-next' && this.looseStacks.length > 0) {
      const st = this.looseStacks[this.looseStacks.length - 1];
      const topR = st.balls[st.balls.length - 1].radius;
      const fittedR = Math.round(clamp(Math.min(topR * 0.88, radius), 9, 34));
      const offsetX = Math.round((Math.random() - 0.5) * 5.5);
      return this.stackBallOnto(st.id, fittedR, offsetX, sound);
    }

    let anchorMode: 'ground' | 'window' = 'ground';
    let obstacleId: string | undefined;
    let windowXRatio = 0.22 + Math.random() * 0.56;
    let xRatio = 0.1 + Math.random() * 0.78;
    let ballR = radius;

    if (target === 'window') {
      const wins = obstacles.filter((o) => o.kind === 'window');
      if (wins.length > 0) {
        const win = wins[Math.floor(Math.random() * wins.length)];
        anchorMode = 'window';
        obstacleId = win.id;
        const maxSafeRatio = clamp(
          (this.getWindowSafeRightX(win) - 18 - win.x) / Math.max(1, win.width),
          0.18,
          0.86
        );
        windowXRatio = 0.16 + Math.random() * Math.max(0.08, maxSafeRatio - 0.16);
        xRatio = (win.x + win.width * windowXRatio) / this.width;
        const maxWinR = clamp(win.width * 0.088, 11, 22);
        ballR = Math.round(clamp(radius * 0.68, 10, maxWinR));
      }
    }

    if (this.looseStacks.length >= MAX_LOOSE_STACKS) {
      this.looseStacks.shift();
    }
    this.looseStacks.push({
      id: `ball-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      xRatio: clamp(xRatio, 0.06, 0.94),
      anchorMode,
      obstacleId,
      windowXRatio,
      balls: [{ radius: ballR, offsetX: 0, seed: Math.floor(Math.random() * 0x7fffffff) }],
      createdAt: performance.now(),
      squash: 0.16,
      squashVel: 0,
    });
    sound?.playSnowmanPop();
    return { action: 'placed-ball' };
  }

  /** 将一个新雪球叠放到指定半成品雪球堆上（自动按大小排序适配，第 2 球为躯干，第 3 球正式成型！） */
  private stackBallOnto(
    stackId: string,
    radius: number,
    offsetX: number,
    sound?: SoundEngine
  ): { action: 'placed-ball' | 'stacked-mid' | 'completed-snowman'; snowmanId?: string } {
    return this.mergeBallsOntoStack(
      stackId,
      [
        {
          radius: Math.round(radius),
          offsetX: Math.round(clamp(offsetX, -7, 7)),
          seed: Math.floor(Math.random() * 0x7fffffff),
        },
      ],
      sound
    );
  }

  /** 将一颗或多颗雪球合并叠放到目标半成品堆：自动按半径从大到小排序并柔滑适配比例，绝不因大小顺序或 2 球堆拒叠 */
  private mergeBallsOntoStack(
    stackId: string,
    incomingBalls: Array<{ radius: number; offsetX: number; seed?: number }>,
    sound?: SoundEngine
  ): { action: 'placed-ball' | 'stacked-mid' | 'completed-snowman'; snowmanId?: string } {
    const idx = this.looseStacks.findIndex((s) => s.id === stackId);
    if (idx < 0 || incomingBalls.length === 0) return { action: 'placed-ball' };
    const st = this.looseStacks[idx];

    const combined = [...st.balls, ...incomingBalls].map((b) => ({
      radius: Math.max(9, Math.round(b.radius)),
      offsetX: Math.round(clamp(b.offsetX, -6, 6)),
      seed: b.seed ?? Math.floor(Math.random() * 0x7fffffff),
    }));

    // 按半径降序排列，确保下层底座 >= 中层躯干 >= 上层头部
    combined.sort((a, b) => b.radius - a.radius);

    // 若合并超过 3 球（如 2 球拖到 2 球上），取最大、中等与最小组成最自然的三层
    const selected =
      combined.length > 3
        ? [combined[0], combined[1], combined[combined.length - 1]]
        : combined;

    // 柔和适配层级比例，避免上下球大小完全一致显得呆板
    for (let i = 0; i < selected.length; i++) {
      if (i === 0) {
        selected[i].offsetX = 0;
      } else {
        const prevR = selected[i - 1].radius;
        if (selected[i].radius > prevR * 0.9) {
          selected[i].radius = Math.max(9, Math.round(prevR * 0.82));
        }
        if (selected[i].offsetX === 0) {
          selected[i].offsetX = Math.round((Math.random() - 0.5) * 5);
        }
      }
    }

    st.balls = selected;
    st.squash = 0.2;
    st.squashVel = 0;

    if (st.balls.length >= 3) {
      this.looseStacks.splice(idx, 1);
      const sm = this.finalizeStackIntoSnowman(st);
      sound?.playGiftChime();
      return { action: 'completed-snowman', snowmanId: sm.data.id };
    }

    sound?.playSnowmanPop();
    return { action: 'stacked-mid' };
  }

  /** 允许用户把当前 2 球半成品直接点亮成型为矮胖可爱的 2 球雪人 */
  public finishTwoBallStack(stackId?: string, sound?: SoundEngine): SnowmanData | null {
    const idx = stackId
      ? this.looseStacks.findIndex((s) => s.id === stackId && s.balls.length === 2)
      : this.looseStacks.findIndex((s) => s.balls.length === 2);
    if (idx < 0) return null;
    const [st] = this.looseStacks.splice(idx, 1);
    const sm = this.finalizeStackIntoSnowman(st);
    sound?.playGiftChime();
    return sm.data;
  }

  private finalizeStackIntoSnowman(st: SnowballStackItem): SnowmanRuntime {
    const is3 = st.balls.length >= 3;
    const b0 = st.balls[0];
    const b1 = st.balls[1] ?? { radius: Math.round(b0.radius * 0.7), offsetX: 0 };
    const b2 = st.balls[2];

    const preferredBody: SnowmanBodyType | undefined = !is3
      ? Math.random() < 0.65
        ? 'chubby-mini'
        : 'pear'
      : b0.radius >= 30 && b2 && b2.radius <= 16
        ? 'pear'
        : undefined;
    const diverse = this.pickDiverseTraits(preferredBody);

    const initPos =
      st.fallingFromWindow && st.fallY !== undefined
        ? {
            x: st.fallX ?? st.xRatio * this.width,
            y: st.fallY,
            state: 'airborne' as const,
            vx: st.fallVx ?? 0,
            vy: st.fallVy ?? 0,
          }
        : undefined;

    // 成型雪人直接自带自然可爱的小树枝双臂（不再触发天降树枝，仍可通过右键编辑卡片自由更换样式）
    const primaryArmStyle = BRANCH_STYLES[Math.abs(diverse.dnaSeed) % BRANCH_STYLES.length];
    const secondaryArmStyle =
      Math.abs(diverse.dnaSeed) % 4 === 0
        ? BRANCH_STYLES[(Math.abs(diverse.dnaSeed) + 1) % BRANCH_STYLES.length]
        : primaryArmStyle;

    const rt = this.spawnSnowman(
      {
        xRatio: st.xRatio,
        baseRadius: b0.radius,
        midRadius: is3 ? b1.radius : undefined,
        headRadius: is3 ? b2.radius : b1.radius,
        balls: is3 ? 3 : 2,
        midOffsetX: is3 ? b1.offsetX : 0,
        headOffsetX: is3 ? b2.offsetX : b1.offsetX,
        hat: diverse.hat,
        scarfColor: diverse.scarfColor,
        scarfStyle: diverse.scarfStyle,
        buttonStyle: diverse.buttonStyle,
        expression: diverse.expression,
        prop: diverse.prop,
        bodyType: diverse.bodyType,
        dnaSeed: diverse.dnaSeed,
        leftArm: primaryArmStyle,
        rightArm: secondaryArmStyle,
        anchorMode: st.anchorMode,
        obstacleId: st.obstacleId,
        windowXRatio: st.windowXRatio,
      },
      initPos
    );

    // 若刚成型且已有 heightmap/obstacles 上下文，立即对齐真实支撑面与坡度平衡
    if (this.lastHeightmap && !initPos) {
      const foot = this.resolveFootPosition(rt, this.lastHeightmap, this.lastObstacles);
      rt.worldX = foot.x;
      rt.worldY = foot.y;
      rt.initializedPos = true;
      const sup =
        rt.data.anchorMode === 'window' && rt.data.obstacleId
          ? (() => {
              const win = this.lastObstacles.find((o) => o.id === rt.data.obstacleId);
              return win
                ? this.evaluateWindowSupport(win, foot.x, rt.data.baseRadius)
                : this.evaluateSupportBelow(foot.x, foot.y, rt.data.baseRadius, this.lastHeightmap!, this.lastObstacles);
            })()
          : this.evaluateSupportBelow(foot.x, foot.y, rt.data.baseRadius, this.lastHeightmap, this.lastObstacles);
      this.settleSnowmanOnSupport(rt, sup, 110, this.lastHeightmap);
    }

    return rt;
  }

  public getSnowmenGeometry(
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[] = []
  ): Array<{ id: string; x: number; y: number; topY: number; radius: number; onWindow: boolean }> {
    const out: Array<{ id: string; x: number; y: number; topY: number; radius: number; onWindow: boolean }> = [];
    for (const it of this.items) {
      const foot = this.resolveFootPosition(it, heightmap, obstacles);
      if (!foot.visible && it.physState === 'grounded') continue;
      const m = this.getSnowmanMetrics(it.data, it.dna);
      out.push({
        id: it.data.id,
        x: foot.x,
        y: foot.y,
        topY: foot.y - m.totalH,
        radius: m.br,
        onWindow: it.data.anchorMode === 'window',
      });
    }
    return out;
  }

  /** 雪人优雅删除时的柔和雪粉消散特效（沿底座/躯干/头部三层绽放轻柔漂浮雪雾与微晶星点） */
  private spawnDispersionPuff(cx: number, footY: number, totalH: number, baseR: number): void {
    const layers = [
      { y: footY - baseR * 0.65, spreadX: baseR * 0.9, count: 6 },
      { y: footY - totalH * 0.52, spreadX: baseR * 0.72, count: 6 },
      { y: footY - totalH * 0.85, spreadX: baseR * 0.55, count: 5 },
    ];
    for (const layer of layers) {
      for (let i = 0; i < layer.count; i++) {
        if (this.snowChunks.length >= MAX_SNOW_CHUNKS) {
          this.snowChunks.shift();
        }
        const ang = (i / layer.count) * Math.PI * 2 + (Math.random() - 0.5) * 0.65;
        const speed = 22 + Math.random() * 68;
        const isMist = i % 3 !== 0;
        this.snowChunks.push({
          x: cx + (Math.random() - 0.5) * layer.spreadX,
          y: layer.y + (Math.random() - 0.5) * 10,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed * 0.65 - (24 + Math.random() * 34),
          r: isMist ? 4.5 + Math.random() * 5.2 : 2.0 + Math.random() * 2.4,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 5.5,
          life: 0,
          maxLife: isMist ? 0.68 + Math.random() * 0.42 : 0.78 + Math.random() * 0.45,
          isPowder: isMist,
          isDispersionMist: isMist,
        });
      }
    }
  }

  /**
   * 精准命中检测（供 SceneManager 右键快捷删除、悬浮 × 删除按钮与键盘 Delete 联动）：
   * 支持省略 heightmap / obstacles 参数（自动复用最新帧缓存或实时世界坐标）。
   */
  public hitTestSnowman(
    px: number,
    py: number,
    heightmap?: SnowHeightmap,
    obstacles?: ObstacleRect[]
  ): string | null {
    const hm = heightmap ?? this.lastHeightmap;
    const obs = obstacles ?? this.lastObstacles;
    const totalObs = obs.length;
    const winZMap = new Map<string, number>();
    for (let i = 0; i < totalObs; i++) {
      const o = obs[i];
      if (isWindowObstacle(o)) {
        winZMap.set(o.id, getEffectiveWindowZ(o, i, totalObs));
      }
    }

    let bestId: string | null = null;
    let bestZ = -Infinity;

    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      const onWin =
        (it.physState === 'grounded' || it.physState === 'tipping') &&
        it.data.anchorMode === 'window' &&
        Boolean(it.data.obstacleId);
      if (onWin && it.data.obstacleId && isPointOccludedByUpperWindow(px, py, it.data.obstacleId, obs)) {
        continue;
      }

      const foot = hm
        ? this.resolveFootPosition(it, hm, obs)
        : { x: it.worldX || it.data.xRatio * this.width, y: it.worldY || this.height - 24, visible: true };
      if (!foot.visible && it.physState === 'grounded') continue;
      const m = this.getSnowmanMetrics(it.data, it.dna);
      const cx = foot.x;
      const gy = foot.y + it.bounceY;
      const tilt =
        it.physState === 'tipping'
          ? it.tipAngle
          : it.physState === 'tumbling'
            ? it.tumbleAngle
            : it.restTilt + it.wobble;
      // 将点击坐标反旋转到雪人局地坐标系，保证倾斜/歪头雪人也能精准点中！
      const dx = px - cx;
      const dy = py - gy;
      const cosT = Math.cos(-tilt);
      const sinT = Math.sin(-tilt);
      const lx = dx * cosT - dy * sinT;
      const ly = dx * sinT + dy * cosT;

      if (
        Math.hypot(lx, ly - m.baseCy) <= m.br * it.dna.baseContour.scaleX + 10 ||
        (m.is3 && Math.hypot(lx - m.torsoCx, ly - m.torsoCy) <= m.mr * it.dna.midContour.scaleX + 10) ||
        Math.hypot(lx - m.headCx, ly - m.headCy) <= m.hr * it.dna.headContour.scaleX + 14 ||
        // 兼容点中雪人帽顶区域，右键删除更顺手
        Math.hypot(lx - m.headCx, ly - (m.headCy - m.hr * 1.15)) <= m.hr * 0.95 + 6
      ) {
        const z = onWin && it.data.obstacleId ? (winZMap.get(it.data.obstacleId) ?? 0) + 1000 : -1000;
        if (bestId === null || z > bestZ) {
          bestId = it.data.id;
          bestZ = z;
        }
      }
    }
    return bestId;
  }

  public hitTest(
    px: number,
    py: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[] = []
  ): string | null {
    return this.hitTestSnowman(px, py, heightmap, obstacles);
  }

  private hitTestLooseStack(
    px: number,
    py: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[]
  ): { stack: SnowballStackItem; hitHintZone: boolean } | null {
    // 1. 优先命中未被上层软件窗口遮挡的雪球本体（扩大命中容差 +18px），确保点在雪球上时稳稳进入拖拽！
    const totalObs = obstacles.length;
    const winZMap = new Map<string, number>();
    for (let i = 0; i < totalObs; i++) {
      const o = obstacles[i];
      if (isWindowObstacle(o)) {
        winZMap.set(o.id, getEffectiveWindowZ(o, i, totalObs));
      }
    }

    let bestStack: SnowballStackItem | null = null;
    let bestZ = -Infinity;

    for (let i = this.looseStacks.length - 1; i >= 0; i--) {
      const st = this.looseStacks[i];
      const onWin = !st.fallingFromWindow && st.anchorMode === 'window' && Boolean(st.obstacleId);
      if (onWin && st.obstacleId && isPointOccludedByUpperWindow(px, py, st.obstacleId, obstacles)) {
        continue;
      }

      const foot = this.resolveStackFoot(st, heightmap, obstacles);
      if (!foot.visible) continue;

      let curY = foot.y - st.balls[0].radius * 0.8;
      let prevR = st.balls[0].radius;
      let matched = false;
      for (let b = 0; b < st.balls.length; b++) {
        const ball = st.balls[b];
        if (b > 0) {
          curY -= prevR * 0.74 + ball.radius * 0.7;
          prevR = ball.radius;
        }
        if (Math.hypot(px - (foot.x + ball.offsetX), py - curY) <= ball.radius + 18) {
          matched = true;
          break;
        }
      }
      if (matched) {
        const z = onWin && st.obstacleId ? (winZMap.get(st.obstacleId) ?? 0) + 1000 : -1000;
        if (bestStack === null || z > bestZ) {
          bestStack = st;
          bestZ = z;
        }
      }
    }
    return bestStack ? { stack: bestStack, hitHintZone: false } : null;
  }

  public triggerHappyBounce(id: string, sound?: SoundEngine): void {
    const found = this.items.find((it) => it.data.id === id);
    if (!found) return;
    found.bounceVel = -190;
    found.squash = 0.16;
    found.wobbleVel = (Math.random() > 0.5 ? 1 : -1) * 5.2;
    this.armWaveBoost.set(id, 1.35);
    sound?.playSnowmanPop();
  }

  public updateStyle(
    id: string,
    patch: Partial<{
      hat: SnowmanHat;
      scarfColor: string;
      expression: SnowmanExpression;
      prop: SnowmanProp;
      bodyType: SnowmanBodyType;
      scarfStyle: SnowmanScarfStyle;
      buttonStyle: SnowmanButtonStyle;
      stationary: boolean;
    }>
  ): boolean {
    const found = this.items.find((it) => it.data.id === id);
    if (!found) return false;
    Object.assign(found.data, patch);
    if (patch.stationary !== undefined) {
      const nextStationary = Boolean(patch.stationary);
      (found.data as SnowmanData & { stationary?: boolean }).stationary = nextStationary;
      if (nextStationary) {
        this.freezeRuntimeToIdle(found);
      } else if (!this.stationary && found.aiState === 'idle') {
        found.aiTimer = Math.min(found.aiTimer, 0.35);
      }
    }
    if (patch.bodyType || patch.scarfStyle || patch.buttonStyle || patch.hat || patch.expression) {
      found.dna = buildSnowmanDNA(found.data);
    }
    found.bounceVel = -95;
    found.squash = 0.12;
    return true;
  }

  /** 更新单只雪人外观与行为属性（兼容 updateStyle 与单只 stationary 原地控制） */
  public updateSnowman(
    id: string,
    patch: Parameters<SnowmanSystem['updateStyle']>[1]
  ): boolean {
    return this.updateStyle(id, patch);
  }

  /** 便捷切换单只雪人的原地不走动状态 */
  public setSnowmanStationary(id: string, stationary: boolean): boolean {
    return this.updateStyle(id, { stationary });
  }

  /**
   * 优雅删除单只成品雪人：
   * - 在原位置迸发柔和雪粉消散粒子并播放轻柔音效；
   * - 若该雪人正被选中、拖拽或正有树枝飞向其肩部，安全清理关联状态避免悬挂引用。
   */
  public removeSnowmanById(
    id: string,
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): boolean {
    const idx = this.items.findIndex((it) => it.data.id === id);
    if (idx < 0) return false;

    const [removed] = this.items.splice(idx, 1);
    const foot = this.lastHeightmap
      ? this.resolveFootPosition(removed, this.lastHeightmap, this.lastObstacles)
      : { x: removed.worldX || removed.data.xRatio * this.width, y: removed.worldY || this.height - 24 };
    const m = this.getSnowmanMetrics(removed.data, removed.dna);

    this.spawnDispersionPuff(foot.x, foot.y, m.totalH, m.br);
    onSparkle?.(foot.x, foot.y - m.totalH * 0.45);
    sound?.playSnowmanPop();

    if (this.selectedId === id) this.selectedId = null;
    if (this.draggingSnowman?.id === id) {
      this.draggingSnowman = null;
      this.landingPreview = null;
    }
    this.armWaveBoost.delete(id);
    if (this.hoveredArmSlot?.snowmanId === id) {
      this.hoveredArmSlot = null;
    }
    for (const br of this.branches) {
      if (br.state === 'flying' && br.flyTarget?.snowmanId === id) {
        br.state = 'falling';
        br.flyTarget = undefined;
      }
    }
    return true;
  }

  /**
   * 在指定屏幕坐标优雅删除命中的雪人（优先成品雪人，其次半成品雪球堆）：
   * 支持省略 heightmap / obstacles（自动复用最近帧缓存），便于右键快捷删除直接调用。
   */
  public removeSnowmanAt(
    x: number,
    y: number,
    sound?: SoundEngine,
    heightmap?: SnowHeightmap,
    obstacles?: ObstacleRect[],
    onSparkle?: (x: number, y: number) => void
  ): { removed: boolean; id?: string; kind?: 'snowman' | 'loose-ball' } {
    const hm = heightmap ?? this.lastHeightmap;
    const obs = obstacles ?? this.lastObstacles;

    const hitId = this.hitTestSnowman(x, y, hm ?? undefined, obs);
    if (hitId && this.removeSnowmanById(hitId, sound, onSparkle)) {
      return { removed: true, id: hitId, kind: 'snowman' };
    }

    if (hm) {
      const looseHit = this.hitTestLooseStack(x, y, hm, obs);
      if (looseHit && this.removeById(looseHit.stack.id, sound, onSparkle)) {
        return { removed: true, id: looseHit.stack.id, kind: 'loose-ball' };
      }
    }
    return { removed: false };
  }

  public removeById(
    id: string,
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): boolean {
    if (this.removeSnowmanById(id, sound, onSparkle)) {
      return true;
    }
    const lIdx = this.looseStacks.findIndex((s) => s.id === id);
    if (lIdx >= 0) {
      const [removed] = this.looseStacks.splice(lIdx, 1);
      const foot = this.lastHeightmap
        ? this.resolveStackFoot(removed, this.lastHeightmap, this.lastObstacles)
        : { x: removed.xRatio * this.width, y: this.height - 24 };
      const r = removed.balls[0]?.radius ?? 16;
      this.spawnDispersionPuff(foot.x, foot.y, r * 2.0, r);
      onSparkle?.(foot.x, foot.y - r);
      sound?.playSnowmanPop();
      if (this.draggingStack?.stackId === id) {
        this.draggingStack = null;
        this.landingPreview = null;
      }
      if (this.hoveredSnapStackId === id) {
        this.hoveredSnapStackId = null;
      }
      if (this.rolling?.targetStackId === id) {
        this.rolling.targetStackId = null;
      }
      return true;
    }
    return false;
  }

  public removeLooseAt(
    px: number,
    py: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    sound?: SoundEngine
  ): boolean {
    const hit = this.hitTestLooseStack(px, py, heightmap, obstacles);
    if (!hit) return false;
    return this.removeById(hit.stack.id, sound);
  }

  /** 右键或橡皮擦移除飘落/停留在地面或窗顶的小树枝 */
  public removeBranchAt(
    px: number,
    py: number,
    heightmap?: SnowHeightmap,
    obstacles?: ObstacleRect[],
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): boolean {
    const hm = heightmap ?? this.lastHeightmap;
    const obs = obstacles ?? this.lastObstacles;
    if (!hm) return false;
    const br = this.hitTestBranch(px, py, hm, obs);
    if (!br) return false;
    const idx = this.branches.findIndex((b) => b.id === br.id);
    if (idx < 0) return false;
    const pos = this.resolveBranchPosition(br, hm, obs);
    this.branches.splice(idx, 1);
    if (this.hoveredBranchId === br.id) this.hoveredBranchId = null;
    if (this.draggingBranchId === br.id) this.draggingBranchId = null;
    this.spawnDispersionPuff(pos.x, pos.y, 16, 12);
    onSparkle?.(pos.x, pos.y);
    sound?.playToggleClick();
    return true;
  }

  /** 探测光标下的可删除雪人、散落雪球或掉落小树枝（供画布悬停微光环提示使用） */
  public getHoverDeletable(
    px: number,
    py: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[]
  ): { kind: 'snowman' | 'loose-ball' | 'branch'; label: string; x: number; y: number; radius: number } | null {
    const hitId = this.hitTestSnowman(px, py, heightmap, obstacles);
    if (hitId) {
      const g = this.getSnowmenGeometry(heightmap, obstacles).find((item) => item.id === hitId);
      if (g) {
        return {
          kind: 'snowman',
          label: '雪人',
          x: g.x,
          y: (g.topY + g.y) * 0.5,
          radius: Math.max(26, (g.y - g.topY) * 0.52),
        };
      }
    }
    const loose = this.hitTestLooseStack(px, py, heightmap, obstacles);
    if (loose) {
      const foot = this.resolveStackFoot(loose.stack, heightmap, obstacles);
      const r = loose.stack.balls[0]?.radius ?? 18;
      return { kind: 'loose-ball', label: '雪球', x: foot.x, y: foot.y - r, radius: Math.max(20, r + 6) };
    }
    const br = this.hitTestBranch(px, py, heightmap, obstacles);
    if (br) {
      const pos = this.resolveBranchPosition(br, heightmap, obstacles);
      return { kind: 'branch', label: '小树枝', x: pos.x, y: pos.y, radius: Math.max(20, br.length * 0.52) };
    }
    return null;
  }

  /** 检测坐标是否靠近某窗口顶边（包含窗沿外侧 16px，以真实支持边缘放置与失衡测试） */
  private findTargetWindowTop(
    x: number,
    y: number,
    obstacles: ObstacleRect[]
  ): { win: ObstacleRect; ratio: number } | null {
    let best: { win: ObstacleRect; ratio: number; dy: number } | null = null;
    for (const obs of obstacles) {
      if (obs.kind !== 'window') continue;
      if (x >= obs.x - 14 && x <= obs.x + obs.width + 14 && y >= obs.y - 68 && y <= obs.y + 36) {
        const dy = Math.abs(y - obs.y);
        if (!best || dy < best.dy) {
          best = {
            win: obs,
            ratio: (x - obs.x) / Math.max(1, obs.width),
            dy,
          };
        }
      }
    }
    return best ? { win: best.win, ratio: best.ratio } : null;
  }

  /** 查找附近可被叠放的半成品雪球（宽容水平与垂直吸附容差，兼容雪丘/窗顶高度差） */
  private findSnapTargetStack(
    x: number,
    y: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    excludeId?: string,
    draggedRadius = 18
  ): SnowballStackItem | null {
    let best: SnowballStackItem | null = null;
    let bestScore = Infinity;
    for (const st of this.looseStacks) {
      if (st.id === excludeId) continue;
      if (st.balls.length >= 3) continue;
      const foot = this.resolveStackFoot(st, heightmap, obstacles);
      if (!foot.visible) continue;
      const top = this.getStackTopInfo(st, heightmap, obstacles);
      if (!top.visible) continue;

      const targetBaseR = st.balls[0]?.radius ?? 16;
      const targetMaxR = Math.max(targetBaseR, top.topRadius);
      const maxDx = targetMaxR + draggedRadius + 44;
      const dx = Math.abs(x - top.x);
      if (dx > maxDx) continue;

      // 垂直方向允许从目标堆顶上方较高处松手叠放，也兼容拖到目标堆侧面/底座附近
      const minY = top.topY - draggedRadius * 2 - 120;
      const maxY = foot.y + 36;
      if (y < minY || y > maxY) continue;

      const dy = Math.abs(y - top.topY);
      const score = Math.hypot(dx, dy * 0.45);
      if (score < bestScore) {
        bestScore = score;
        best = st;
      }
    }
    return best;
  }

  /**
   * 开始逐球堆雪人交互：
   * - 可拖动成品雪人换位、可拖/轻点散落雪球叠放；
   * - 当 options.requireSnowSurface=true 时，严格仅在鼠标触及地面真实雪层或有积雪的软件窗口顶雪层时才起球，
   *   并在对应地面或软件窗口顶锚定生成雪球与雪人！
   */
  public beginRoll(
    x: number,
    y: number,
    heightmap: SnowHeightmap,
    sound: SoundEngine,
    obstacles: ObstacleRect[] = [],
    options?: {
      requireSnowSurface?: boolean;
      allowThinWindowSnow?: boolean;
      getWindowSnowDepth?: (windowId: string, x: number) => number;
      onSeedWindowSnow?: (windowId: string, x: number, amount?: number) => void;
    }
  ): boolean {
    this.lastHeightmap = heightmap;
    this.lastObstacles = obstacles;

    // 1. 点中已有成品雪人或散落雪球堆：支持直接提拉拖拽换位、拖拽叠放或轻点原地叠高
    const smDown = this.tryPointerDownSnowman(x, y, heightmap, obstacles, sound);
    if (smDown.handled) {
      return true;
    }

    this.selectedId = null;

    // 2. 雪层表面探测（地面真实积雪或软件窗口顶积雪层，支持薄雪/新开窗自动回填柔白雪底！）
    const surfaceHit = this.findSnowBuildSurface(
      x,
      y,
      heightmap,
      obstacles,
      options?.getWindowSnowDepth,
      { allowThinWindowSnow: options?.allowThinWindowSnow }
    );
    if (surfaceHit?.kind === 'window' && surfaceHit.obstacleId) {
      const win = obstacles.find((o) => o.id === surfaceHit.obstacleId);
      if (win) {
        if (surfaceHit.depth < 4) {
          options?.onSeedWindowSnow?.(win.id, x, 5);
          this.surfaceProviders.seedWindowSnow?.(win.id, x, 5);
        }
        const safeX = clamp(x, win.x + 8, this.getWindowSafeRightX(win));
        const startR = Math.round(clamp(win.width * 0.045, 9, 14));
        const surfY = this.getWindowSurfaceY(win, clamp(safeX, win.x + 2, win.x + win.width - 2));
        this.rolling = {
          x: safeX,
          y: surfY - startR * 0.8,
          startX: safeX,
          startY: y,
          radius: startR,
          angle: 0,
          dragDist: 0,
          anchorMode: 'window',
          obstacleId: win.id,
          windowXRatio: clamp((safeX - win.x) / Math.max(1, win.width), 0.04, 0.96),
          airborneSpawn: false,
          targetStackId: null,
          seed: Math.floor(Math.random() * 0x7fffffff),
        };
        this.updateRollingPreview(this.rolling, heightmap, obstacles);
        sound.playSnowRoll();
        return true;
      }
    }
    if (surfaceHit?.kind === 'ground') {
      const startR = 13;
      this.rolling = {
        x: clamp(x, 28, this.width - 28),
        y: surfaceHit.surfaceY - startR * 0.8,
        startX: x,
        startY: y,
        radius: startR,
        angle: 0,
        dragDist: 0,
        anchorMode: 'ground',
        airborneSpawn: false,
        targetStackId: null,
        seed: Math.floor(Math.random() * 0x7fffffff),
      };
      this.updateRollingPreview(this.rolling, heightmap, obstacles);
      sound.playSnowRoll();
      return true;
    }

    // 若调用方要求严格触及真实雪层（正常用户交互链路），空气/无雪面绝不触发滚球！
    if (options?.requireSnowSurface) {
      return false;
    }

    // 3. 兼容直接测试入口：窗口顶边或屏幕任意位置起球
    const winHit = this.findTargetWindowTop(x, y, obstacles);
    if (winHit) {
      const startR = Math.round(clamp(winHit.win.width * 0.045, 9, 14));
      const surfY = this.getWindowSurfaceY(
        winHit.win,
        clamp(x, winHit.win.x + 2, winHit.win.x + winHit.win.width - 2)
      );
      this.rolling = {
        x,
        y: surfY - startR * 0.8,
        startX: x,
        startY: y,
        radius: startR,
        angle: 0,
        dragDist: 0,
        anchorMode: 'window',
        obstacleId: winHit.win.id,
        windowXRatio: winHit.ratio,
        airborneSpawn: false,
        targetStackId: null,
        seed: Math.floor(Math.random() * 0x7fffffff),
      };
      this.updateRollingPreview(this.rolling, heightmap, obstacles);
      sound.playSnowRoll();
      return true;
    }

    // 4. 在屏幕任意位置（底雪或半空）滚出新雪球：不再屏蔽上半屏点击！
    const groundY = heightmap.getSurfaceY(clamp(x, 20, this.width - 20));
    const isNearGround = y >= groundY - 96;
    const depthScale = clamp(0.75 + (y / Math.max(1, this.height)) * 0.35, 0.72, 1.08);
    const startR = Math.round(13 * depthScale);

    this.rolling = {
      x: clamp(x, 28, this.width - 28),
      y: isNearGround ? groundY - startR * 0.8 : clamp(y, 32, groundY - startR),
      startX: x,
      startY: y,
      radius: startR,
      angle: 0,
      dragDist: 0,
      anchorMode: 'ground',
      airborneSpawn: !isNearGround,
      targetStackId: null,
      seed: Math.floor(Math.random() * 0x7fffffff),
    };
    this.updateRollingPreview(this.rolling, heightmap, obstacles);
    sound.playSnowRoll();
    return true;
  }

  private updateRollingPreview(
    roll: RollingSnowball,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[]
  ): void {
    if (roll.targetStackId) {
      this.landingPreview = null;
      return;
    }
    const sup = this.evaluateSupportBelow(
      roll.x,
      roll.y + roll.radius * 0.75,
      roll.radius,
      heightmap,
      obstacles
    );
    if (roll.airborneSpawn || sup.stability !== 'stable' || roll.anchorMode === 'window') {
      this.landingPreview = {
        fromX: roll.x,
        fromY: roll.y + roll.radius * 0.75,
        targetX: roll.x,
        targetY: sup.surfaceY,
        radius: roll.radius,
        anchorMode: sup.anchorMode,
        obstacleId: sup.obstacleId,
        stability: sup.stability,
        slopeAngle: sup.slopeAngle,
        supportRatio: sup.supportRatio,
      };
    } else {
      this.landingPreview = null;
    }
  }

  public moveRoll(
    x: number,
    y: number,
    heightmap: SnowHeightmap,
    sound: SoundEngine,
    obstacles: ObstacleRect[] = []
  ): void {
    this.lastHeightmap = heightmap;
    this.lastObstacles = obstacles;

    // A. 拖动成品雪人自由换位（提拉钟摆 + 实时落点稳固度预览环）
    if (this.draggingSnowman) {
      this.tryPointerMoveSnowman(x, y, heightmap, obstacles);
      return;
    }

    // B. 拖动已有半成品雪球堆（1球或2球均可磁吸叠放到任意另一半成品堆，或按物理松手下落）
    if (this.draggingStack) {
      this.updateDraggingStack(x, y, heightmap, obstacles);
      return;
    }

    // C. 正在滚新雪球：随拖拽距离自然滚大并适配所在支撑面宽度
    if (!this.rolling) return;
    const roll = this.rolling;
    const dx = x - roll.x;
    const step = Math.hypot(dx, y - roll.y);
    roll.dragDist += step;
    roll.angle += dx * 0.085;

    if (roll.targetStackId) {
      const st = this.looseStacks.find((s) => s.id === roll.targetStackId);
      if (st) {
        const top = this.getStackTopInfo(st, heightmap, obstacles);
        const maxR = clamp(top.topRadius * 0.92, 10, 28);
        roll.radius = Math.min(maxR, Math.max(9, top.topRadius * 0.56) + roll.dragDist * 0.055);
        roll.x = top.x + clamp((x - top.x) * 0.25, -7, 7);
        roll.y = top.topY - roll.radius * 0.72;
        this.hoveredSnapStackId = st.id;
      }
    } else {
      const snap = this.findSnapTargetStack(x, y, heightmap, obstacles, undefined, roll.radius);
      this.hoveredSnapStackId = snap ? snap.id : null;

      if (roll.anchorMode === 'window' && roll.obstacleId) {
        const win = obstacles.find((o) => o.id === roll.obstacleId);
        if (win) {
          // 最大化窗口严格避开右上角 172px 按钮区；普通浮动窗口允许拖到边缘外一小段体验边缘预警
          const maxRollX = this.isMaximizedOrTopPinnedWindow(win)
            ? this.getWindowSafeRightX(win)
            : win.x + win.width + 10;
          const clampedX = clamp(x, win.x - 10, maxRollX);
          const maxWinR = clamp(win.width * 0.092, 12, 24);
          roll.x = clampedX;
          roll.windowXRatio = (clampedX - win.x) / Math.max(1, win.width);
          roll.radius = Math.min(maxWinR, 10 + roll.dragDist * 0.055);
          const surfY = this.getWindowSurfaceY(win, clamp(clampedX, win.x + 2, win.x + win.width - 2));
          roll.y = surfY - roll.radius * 0.78;
        }
      } else if (roll.airborneSpawn) {
        roll.x = clamp(x, 28, this.width - 28);
        roll.y = clamp(y, 32, heightmap.getSurfaceY(roll.x) - roll.radius * 0.8);
        const sup = this.evaluateSupportBelow(roll.x, roll.y + roll.radius * 0.75, roll.radius, heightmap, obstacles);
        const maxR = sup.anchorMode === 'window' && sup.windowRect ? clamp(sup.windowRect.width * 0.09, 12, 24) : 36;
        roll.radius = Math.min(maxR, 12 + roll.dragDist * 0.068);
      } else {
        roll.x = clamp(x, 36, this.width - 36);
        roll.radius = Math.min(40, 13 + roll.dragDist * 0.085);
        const groundY = heightmap.getSurfaceY(roll.x);
        roll.y = snap ? y : groundY - roll.radius * 0.78;
        if (!snap && step > 2) {
          heightmap.scoop(roll.x, roll.radius * 0.85, 0.28);
        }
      }
      this.updateRollingPreview(roll, heightmap, obstacles);
    }

    if (step > 5) {
      sound.playSnowRoll();
    }
  }

  public endRoll(
    sound: SoundEngine,
    onSparkle?: (x: number, y: number) => void,
    heightmap?: SnowHeightmap,
    obstacles?: ObstacleRect[]
  ): {
    changed: boolean;
    repositioned?: boolean;
    createdSnowmanId?: string;
    placedBall?: boolean;
    stackedMid?: boolean;
    tipping?: boolean;
    airborne?: boolean;
  } {
    const hm = heightmap ?? this.lastHeightmap;
    const obs = obstacles ?? this.lastObstacles;
    const snapId = this.hoveredSnapStackId;
    this.hoveredSnapStackId = null;
    this.landingPreview = null;

    // 1. 结束成品雪人拖拽换位（带重力下落 & 边缘倾倒物理！）
    if (this.draggingSnowman) {
      if (hm) {
        const res = this.tryPointerUpSnowman(hm, obs, sound, onSparkle);
        return {
          changed: Boolean(res.moved),
          repositioned: Boolean(res.moved),
          tipping: res.state === 'tipping',
          airborne: res.state === 'airborne',
        };
      }
      const moved = this.draggingSnowman.moved;
      this.draggingSnowman = null;
      return { changed: moved, repositioned: moved };
    }

    // 2. 结束半成品雪球堆拖拽（1球或2球均支持宽容吸附合并，或在任意位置按物理松手下落/滑落！）
    if (this.draggingStack) {
      // 还原 cached snapId 供 finishDraggingStack 统一处理与兜底判定
      this.hoveredSnapStackId = snapId;
      return this.finishDraggingStack(hm, obs, sound, onSparkle);
    }

    // 3. 结束新滚雪球（严格放置单个雪球或逐层叠放，绝不一次性整只生成！）
    if (!this.rolling) return { changed: false };
    const roll = this.rolling;
    this.rolling = null;

    let targetId = roll.targetStackId ?? snapId;
    if (!targetId && hm) {
      const fallbackSnap = this.findSnapTargetStack(roll.x, roll.y, hm, obs, undefined, roll.radius);
      if (fallbackSnap) {
        targetId = fallbackSnap.id;
      }
    }
    if (targetId) {
      const st = this.looseStacks.find((s) => s.id === targetId);
      if (st) {
        const topR = st.balls[st.balls.length - 1].radius;
        const ballR =
          roll.dragDist < 10
            ? Math.round(Math.max(9, topR * (0.68 + Math.random() * 0.14)))
            : Math.round(Math.max(9, roll.radius));
        const offsetX = Math.round((Math.random() - 0.5) * 5);
        const res = this.stackBallOnto(targetId, ballR, offsetX, sound);
        onSparkle?.(roll.x, roll.y);
        return {
          changed: res.action === 'completed-snowman',
          createdSnowmanId: res.snowmanId,
          stackedMid: res.action === 'stacked-mid',
        };
      }
    }

    const finalRadius =
      roll.dragDist < 12
        ? roll.anchorMode === 'window'
          ? Math.round(11 + Math.random() * 7)
          : Math.round(18 + Math.random() * 14)
        : Math.round(roll.radius);

    if (this.looseStacks.length >= MAX_LOOSE_STACKS) {
      this.looseStacks.shift();
    }

    const newStack: SnowballStackItem = {
      id: `ball-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      xRatio: clamp(roll.x / this.width, 0.05, 0.95),
      anchorMode: roll.anchorMode,
      obstacleId: roll.obstacleId,
      windowXRatio: roll.windowXRatio,
      balls: [{ radius: finalRadius, offsetX: 0, seed: roll.seed }],
      createdAt: performance.now(),
      squash: 0.16,
      squashVel: 0,
      rollAngle: roll.angle,
    };

    let airborne = false;
    let tipping = false;
    if (hm) {
      const footY = roll.y + finalRadius * 0.8;
      const sup = this.evaluateSupportBelow(roll.x, footY, finalRadius, hm, obs);
      if (roll.airborneSpawn && sup.surfaceY - footY > 14) {
        newStack.anchorMode = 'ground';
        newStack.obstacleId = undefined;
        newStack.fallingFromWindow = true;
        newStack.fallX = roll.x;
        newStack.fallY = footY;
        newStack.fallVx = 0;
        newStack.fallVy = 20;
        airborne = true;
      } else if (roll.anchorMode === 'window' && sup.stability === 'unstable') {
        // 放在窗口边缘的雪球也会因重心悬空真实滚落！
        newStack.anchorMode = 'ground';
        newStack.obstacleId = undefined;
        newStack.fallingFromWindow = true;
        newStack.fallX = roll.x;
        newStack.fallY = sup.surfaceY;
        newStack.fallVx = (sup.overhangDir || 1) * 76;
        newStack.fallVy = -18;
        newStack.ignoreObstacleId = roll.obstacleId;
        newStack.ignoreObstacleTimer = 0.28;
        tipping = true;
        airborne = true;
        this.spawnSnowChunks(roll.x, sup.surfaceY, 4, newStack.fallVx * 0.4, -35, true);
      }
    }

    this.looseStacks.push(newStack);
    sound.playSnowmanPop();
    onSparkle?.(roll.x, roll.y);
    return { changed: false, placedBall: true, airborne, tipping };
  }

  private spawnSnowman(
    partial: Partial<SnowmanData> & { xRatio: number; baseRadius: number; headRadius: number },
    initialPos?: { x: number; y: number; state?: SnowmanPhysicsState; vx?: number; vy?: number }
  ): SnowmanRuntime {
    if (this.items.length >= MAX_SNOWMEN) {
      this.items.shift();
    }
    const diverse = this.pickDiverseTraits(partial.bodyType);

    const data: SnowmanData = {
      id: `snowman-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      xRatio: clamp(partial.xRatio, 0.04, 0.96),
      baseRadius: Math.round(partial.baseRadius),
      midRadius: partial.midRadius ? Math.round(partial.midRadius) : undefined,
      headRadius: Math.round(partial.headRadius),
      balls: partial.balls ?? 3,
      midOffsetX: partial.midOffsetX ?? 0,
      headOffsetX: partial.headOffsetX ?? 0,
      hat: partial.hat ?? diverse.hat,
      scarfColor: partial.scarfColor ?? diverse.scarfColor,
      expression: partial.expression ?? diverse.expression,
      prop: partial.prop ?? diverse.prop,
      leftArm: partial.leftArm ?? 'twig',
      rightArm: partial.rightArm ?? 'twig',
      anchorMode: partial.anchorMode ?? 'ground',
      obstacleId: partial.obstacleId,
      windowXRatio: partial.windowXRatio,
      dnaSeed: partial.dnaSeed ?? diverse.dnaSeed,
      bodyType: partial.bodyType ?? diverse.bodyType,
      scarfStyle: partial.scarfStyle ?? diverse.scarfStyle,
      buttonStyle: partial.buttonStyle ?? diverse.buttonStyle,
      scaleFactor: partial.scaleFactor ?? 1,
      tiltAngle: partial.tiltAngle,
    };

    const dna = buildSnowmanDNA(data);
    data.dnaSeed = dna.seed;
    data.bodyType = dna.bodyType;
    data.scarfStyle = dna.scarfStyle;
    data.buttonStyle = dna.buttonStyle;

    const rt = this.createRuntime(data, dna, true, initialPos);
    this.items.push(rt);
    this.selectedId = data.id;
    return rt;
  }

  /** 更新障碍物帧间速度与加速度（优先融合外部 SnowPhysicsSystem 或宿主速度） */
  private updateObstacleKinematics(dt: number, obstacles: ObstacleRect[]): void {
    const safeDt = Math.max(0.004, dt);
    const aliveIds = new Set<string>();

    for (const obs of obstacles) {
      aliveIds.add(obs.id);
      const prev = this.obstacleKinematics.get(obs.id);
      const ext = this.surfaceProviders.getWindowKinematics?.(obs.id);

      let vx = 0;
      let vy = 0;
      let ax = 0;
      let ay = 0;

      if (ext) {
        vx = ext.vx;
        vy = ext.vy;
        ax = prev ? prev.ax * 0.65 + ext.ax * 0.35 : ext.ax * 0.35;
        ay = prev ? prev.ay * 0.65 + ext.ay * 0.35 : ext.ay * 0.35;
      } else if (prev) {
        const rawVx = typeof obs.vx === 'number' ? obs.vx : (obs.x - prev.x) / safeDt;
        const rawVy = typeof obs.vy === 'number' ? obs.vy : (obs.y - prev.y) / safeDt;
        vx = prev.vx * 0.55 + rawVx * 0.45;
        vy = prev.vy * 0.55 + rawVy * 0.45;
        const rawAx = (vx - prev.vx) / safeDt;
        const rawAy = (vy - prev.vy) / safeDt;
        ax = prev.ax * 0.72 + rawAx * 0.28;
        ay = prev.ay * 0.72 + rawAy * 0.28;
      }

      this.obstacleKinematics.set(obs.id, {
        x: obs.x,
        y: obs.y,
        width: obs.width,
        height: obs.height,
        vx,
        vy,
        ax,
        ay,
      });
    }

    // 清理已消失的窗口缓存前，若仍有雪人或雪球附着在其上（即便未显式调用 handleWindowShaken），自动触发真实坠落！
    for (const [id, cached] of this.obstacleKinematics.entries()) {
      if (!aliveIds.has(id)) {
        const hasAttached =
          this.items.some((it) => it.data.anchorMode === 'window' && it.data.obstacleId === id) ||
          this.looseStacks.some((st) => st.anchorMode === 'window' && st.obstacleId === id);
        if (hasAttached) {
          this.handleWindowShaken(id, cached.vx * 0.35, obstacles, undefined, {
            id,
            x: cached.x,
            y: cached.y,
            width: cached.width,
            height: cached.height,
            kind: 'window',
          });
        }
        this.obstacleKinematics.delete(id);
      }
    }
  }

  public update(
    dt: number,
    heightmap?: SnowHeightmap,
    obstacles: ObstacleRect[] = [],
    windStrength = 16,
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void,
    plowZone?: PlowCollisionZoneLike | null
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    if (heightmap) this.lastHeightmap = heightmap;
    this.lastObstacles = obstacles;
    this.lastWindStrength = windStrength;
    const activePlow = plowZone && plowZone.active ? plowZone : null;

    this.updateObstacleKinematics(safeDt, obstacles);

    for (const [id, remain] of this.armWaveBoost.entries()) {
      const next = remain - safeDt;
      if (next <= 0) this.armWaveBoost.delete(id);
      else this.armWaveBoost.set(id, next);
    }

    // 1. 更新所有成品雪人物理（重力下落 / 窗口惯性 / 重心越界倾倒 / 斜坡滑落 / 高空摔碎 / 挤压回弹）
    for (let itemIdx = this.items.length - 1; itemIdx >= 0; itemIdx--) {
      const it = this.items[itemIdx];
      if (it.ignoreObstacleTimer > 0) {
        it.ignoreObstacleTimer = Math.max(0, it.ignoreObstacleTimer - safeDt);
        if (it.ignoreObstacleTimer === 0) it.ignoreObstacleId = undefined;
      }

      const m = this.getSnowmanMetrics(it.data, it.dna);
      const effR = m.br;

      // 首次同步真实坐标
      if (!it.initializedPos && heightmap) {
        const foot = this.resolveFootPosition(it, heightmap, obstacles);
        it.worldX = foot.x;
        it.worldY = foot.y;
        it.initializedPos = true;
      }

      if (it.physState === 'dragging') {
        // 拖拽提拉中的阻尼钟摆摆动（暂停自主漫步，放下后短暂定型再活化）
        it.aiState = 'settling';
        it.settleGraceTimer = 1.35;
        it.aiRollingBall = null;
        const swingAcc = -38 * it.dragSwing - 6.8 * it.dragSwingVel;
        it.dragSwingVel += swingAcc * safeDt;
        it.dragSwing = clamp(it.dragSwing + it.dragSwingVel * safeDt, -0.58, 0.58);
      } else if (it.physState === 'grounded' && heightmap) {
        if (it.data.anchorMode === 'window' && it.data.obstacleId) {
          const win = obstacles.find((o) => o.id === it.data.obstacleId);
          if (win) {
            const wx = win.x + win.width * (it.data.windowXRatio ?? 0.5);
            const wy = this.getWindowSurfaceY(win, clamp(wx, win.x + 2, win.x + win.width - 2));
            it.worldX = wx;
            it.worldY = wy;
            it.data.xRatio = clamp(wx / this.width, 0.04, 0.96);

            // 窗口运动学惯性响应：平滑拖动窗口时雪人产生真实惯性微倾跟随，仅在剧烈甩动/急降/过倾时失衡脱离！
            const kin = this.obstacleKinematics.get(win.id);
            if (kin) {
              const inertiaImpulse = clamp(-kin.ax * 0.00055, -5.5, 5.5);
              it.wobbleVel += inertiaImpulse * safeDt * 18;

              const violentJolt = Math.abs(kin.ax) > 11500 && Math.abs(kin.vx) > 650;
              const extremeFling = Math.abs(kin.vx) > 1550 || kin.vy > 760;
              const overTilted = Math.abs(it.restTilt + it.wobble) > 0.66;
              if (violentJolt || extremeFling || overTilted) {
                const pushDir = kin.vx !== 0 ? Math.sign(kin.vx) : it.wobble >= 0 ? 1 : -1;
                it.data.anchorMode = 'ground';
                it.data.obstacleId = undefined;
                it.physState = 'tumbling';
                it.aiState = 'settling';
                it.settleGraceTimer = 1.35;
                it.aiRollingBall = null;
                it.vx = clamp(kin.vx * 0.42, -260, 260);
                it.vy = Math.min(-65, kin.vy * 0.25);
                it.tumbleAngle = it.restTilt + it.wobble;
                it.tumbleSpin = pushDir * 3.4;
                it.ignoreObstacleId = win.id;
                it.ignoreObstacleTimer = 0.32;
                it.fallingFromWindow = true;
                it.fallY = wy;
                it.fallVy = it.vy;
                it.fallStartY = wy;
                this.spawnSnowChunks(wx, wy, 5, it.vx * 0.4, -45, true);
                continue;
              }
            }

            // 持续检测边缘悬空重心是否越界
            const comShift =
              (it.data.midOffsetX ?? 0) * 0.35 +
              (it.data.headOffsetX ?? 0) * 0.25 +
              Math.sin(it.restTilt + it.wobble) * m.totalH * 0.28;
            const sup = this.evaluateWindowSupport(win, wx, effR, comShift);
            it.supportRatio = sup.supportRatio;
            it.stability = sup.stability;
            it.groundSlope = sup.slopeAngle;

            if (sup.stability === 'unstable') {
              const dir: -1 | 1 = sup.overhangDir !== 0 ? sup.overhangDir : 1;
              it.physState = 'tipping';
              it.aiState = 'settling';
              it.settleGraceTimer = 1.35;
              it.aiRollingBall = null;
              it.tipDir = dir;
              it.tipAngle = it.restTilt + it.wobble;
              it.tipAngularVel = dir * 1.45;
              it.tipPivotX = dir < 0 ? win.x : win.x + win.width;
              it.tipPivotY = wy;
              continue;
            }
            const edgeLean = sup.stability === 'precarious' ? sup.overhangDir * 0.08 : 0;
            const targetTilt = clamp(sup.slopeAngle * 0.65 + it.dna.naturalLean * 0.65 + edgeLean, -0.24, 0.24);
            it.restTilt += (targetTilt - it.restTilt) * Math.min(1, safeDt * 7);

            // 窗顶稳固雪人活化：在窗顶安全内边距内悠闲漫步、挥手、与伙伴打雪仗！
            if (sup.stability === 'stable') {
              this.updateLiveSnowmanAI(it, safeDt, heightmap, obstacles, win, null, sound);
            }
          } else {
            // 站立的软件窗口消失/移出视野 -> 脚下悬空立即进入重力自由落体并记录 fallStartY！
            const fallY = it.worldY || this.height * 0.35;
            it.data.anchorMode = 'ground';
            it.data.obstacleId = undefined;
            it.physState = 'airborne';
            it.aiState = 'settling';
            it.settleGraceTimer = 1.35;
            it.aiRollingBall = null;
            it.fallingFromWindow = true;
            it.fallY = fallY;
            it.fallVy = 20;
            it.vy = 20;
            it.fallStartY = fallY;
            continue;
          }
        } else {
          // 停靠底部积雪：先处理活雪人遇铲雪车高跃/被推滑行，再做常规地面坡度贴合与自主活动！
          if (it.aiState === 'plow-jump' || it.aiState === 'plow-pushed') {
            this.updateLiveSnowmanAI(it, safeDt, heightmap, obstacles, null, activePlow, sound);
          } else {
            const cx = it.data.xRatio * this.width;
            const gy = this.getEmbeddedGroundY(heightmap, cx, effR);
            const slope = this.getGroundSlope(heightmap, cx, Math.max(12, effR * 0.65));
            it.worldX = cx;
            it.worldY = gy;
            it.groundSlope = slope;
            it.supportRatio = 1;

            if (Math.abs(slope) > STEEP_SLOPE_THRESHOLD && !(activePlow && this.isItemStationary(it))) {
              it.stability = 'unstable';
              it.physState = 'tipping';
              it.aiState = 'settling';
              it.settleGraceTimer = 1.35;
              it.aiRollingBall = null;
              it.tipDir = slope > 0 ? 1 : -1;
              it.tipAngle = it.restTilt + it.wobble;
              it.tipAngularVel = it.tipDir * 1.1;
              it.tipPivotX = cx;
              it.tipPivotY = gy;
              it.vx = it.tipDir * 36;
            } else {
              it.stability = Math.abs(slope) > STEEP_SLOPE_THRESHOLD * 0.68 ? 'precarious' : 'stable';
              const targetTilt = clamp(slope * 0.68 + it.dna.naturalLean * 0.72, -0.25, 0.25);
              it.restTilt += (targetTilt - it.restTilt) * Math.min(1, safeDt * 7);
              this.updateLiveSnowmanAI(it, safeDt, heightmap, obstacles, null, activePlow, sound);
            }
          }
        }
      } else if (it.physState === 'tipping' && heightmap) {
        // 重心越界倾倒物理：窗口边缘绕拐角翻转脱离，极陡雪坡沿坡面翻滚滑落！
        if (it.data.anchorMode === 'window' && it.data.obstacleId) {
          const win = obstacles.find((o) => o.id === it.data.obstacleId);
          if (!win) {
            // 窗口在倾倒途中关闭 -> 直接转为空中翻滚下落
            it.data.anchorMode = 'ground';
            it.data.obstacleId = undefined;
            it.physState = 'tumbling';
            it.tumbleAngle = it.tipAngle;
            it.tumbleSpin = it.tipDir * 3.8;
            it.vx = it.tipDir * 80;
            it.vy = 20;
            it.fallingFromWindow = true;
            it.fallY = it.worldY;
            it.fallVy = it.vy;
            it.fallStartY = it.worldY;
          } else {
            const pivotX = it.tipDir < 0 ? win.x : win.x + win.width;
            const pivotY = this.getWindowSurfaceY(win, clamp(pivotX, win.x + 2, win.x + win.width - 2));
            it.tipPivotX = pivotX;
            it.tipPivotY = pivotY;
            const torqueAcc = it.tipDir * (7.2 + 12.5 * Math.abs(Math.sin(it.tipAngle)));
            it.tipAngularVel += torqueAcc * safeDt;
            it.tipAngle += it.tipAngularVel * safeDt;
            it.worldX = pivotX + Math.sin(it.tipAngle) * (effR * 0.58) + it.tipDir * Math.abs(it.tipAngle) * 14;
            it.worldY = pivotY + (1 - Math.cos(it.tipAngle)) * (effR * 0.35);

            it.chunkEmitAccum += safeDt;
            if (it.chunkEmitAccum >= 0.09) {
              it.chunkEmitAccum = 0;
              this.spawnSnowChunks(pivotX, pivotY, 2, it.tipDir * 45, -25, true);
            }

            if (Math.abs(it.tipAngle) >= 0.72) {
              // 倾倒超临界角 -> 脱离窗口翻滚坠落到下层窗口或雪地！
              const droppedWinId = win.id;
              it.data.anchorMode = 'ground';
              it.data.obstacleId = undefined;
              it.physState = 'tumbling';
              it.ignoreObstacleId = droppedWinId;
              it.ignoreObstacleTimer = 0.34;
              it.vx = it.tipDir * (82 + Math.min(120, Math.abs(it.tipAngularVel) * 18));
              it.vy = 45;
              it.tumbleAngle = it.tipAngle;
              it.tumbleSpin = it.tipDir * clamp(Math.abs(it.tipAngularVel) * 0.85, 3.0, 6.2);
              it.fallingFromWindow = true;
              it.fallY = it.worldY;
              it.fallVy = it.vy;
              it.fallStartY = it.worldY;
              this.spawnSnowChunks(it.worldX, it.worldY, 7, it.vx * 0.5, -50, true);
              sound?.playSnowmanPop();
            }
          }
        } else {
          // 极陡雪坡顺重力滑落，直至滑到较缓雪面恢复平衡
          const slope = this.getGroundSlope(heightmap, it.worldX, Math.max(12, effR * 0.65));
          it.vx += Math.sin(slope) * 440 * safeDt;
          it.vx *= Math.pow(0.45, safeDt);
          it.worldX = clamp(it.worldX + it.vx * safeDt, 26, this.width - 26);
          it.worldY = this.getEmbeddedGroundY(heightmap, it.worldX, effR);
          it.data.xRatio = clamp(it.worldX / this.width, 0.04, 0.96);
          it.tipAngle = clamp(slope * 1.15 + it.vx * 0.0028, -0.78, 0.78);

          it.chunkEmitAccum += safeDt;
          if (it.chunkEmitAccum >= 0.08) {
            it.chunkEmitAccum = 0;
            this.spawnSnowChunks(it.worldX, it.worldY, 2, -it.vx * 0.35, -35, true);
          }

          if (Math.abs(slope) < STEEP_SLOPE_THRESHOLD * 0.62 && Math.abs(it.vx) < 42) {
            it.physState = 'grounded';
            it.stability = 'stable';
            it.wobble = it.tipAngle * 0.5;
            it.wobbleVel = -it.tipAngle * 3.5;
            it.restTilt = clamp(slope * 0.68 + it.dna.naturalLean * 0.72, -0.24, 0.24);
            it.squash = 0.16;
            it.vx = 0;
          }
        }
      } else if ((it.physState === 'airborne' || it.physState === 'tumbling') && heightmap) {
        // 重力自由下落 / 翻滚坠落（支持逐层跌落到下方软件窗口或最终雪地！）
        const prevY = it.worldY;
        it.vy = Math.min(980, it.vy + GRAVITY * safeDt);
        it.vx *= Math.pow(0.62, safeDt);
        it.worldX = clamp(it.worldX + it.vx * safeDt, 24, this.width - 24);
        it.worldY += it.vy * safeDt;
        it.fallY = it.worldY;
        it.fallVy = it.vy;
        it.data.xRatio = clamp(it.worldX / this.width, 0.04, 0.96);

        if (it.physState === 'tumbling') {
          it.tumbleAngle += it.tumbleSpin * safeDt;
          it.chunkEmitAccum += safeDt;
          if (it.chunkEmitAccum >= 0.075) {
            it.chunkEmitAccum = 0;
            this.spawnSnowChunks(it.worldX, it.worldY - effR * 0.5, 2, it.vx * 0.25, -20, true);
          }
        } else {
          // 空中微倾随水平速度与风向摆动
          const airTargetTilt = clamp(it.vx * 0.0014 + windStrength * 0.0012, -0.25, 0.25);
          it.wobble += (airTargetTilt - it.wobble) * Math.min(1, safeDt * 5);
        }

        // 扫描下落路径上是否有下方软件窗口顶面承接
        let landedOnWindow = false;
        if (it.vy >= 0) {
          const candidates = obstacles
            .filter(
              (o) =>
                o.kind === 'window' &&
                o.id !== it.ignoreObstacleId &&
                it.worldX >= o.x - effR * 0.56 &&
                it.worldX <= o.x + o.width + effR * 0.56
            )
            .sort((a, b) => a.y - b.y);

          for (const win of candidates) {
            const surfY = this.getWindowSurfaceY(win, clamp(it.worldX, win.x + 2, win.x + win.width - 2));
            if (prevY <= surfY + 14 && it.worldY >= surfY - 2) {
              const sup = this.evaluateWindowSupport(
                win,
                it.worldX,
                effR,
                (it.data.midOffsetX ?? 0) * 0.35 + (it.data.headOffsetX ?? 0) * 0.25
              );
              const hitSpeed = Math.abs(it.vy);
              const fallHeight = it.fallStartY !== null ? surfY - it.fallStartY : 0;
              if (fallHeight >= 135 || hitSpeed >= 430) {
                this.shatterSnowman(it, it.worldX, surfY, heightmap, sound, onSparkle);
                landedOnWindow = true;
                break;
              }
              this.settleSnowmanOnSupport(it, sup, hitSpeed, heightmap, sound, onSparkle);
              landedOnWindow = true;
              break;
            }
          }
        }

        // 若已在撞击窗口时摔碎移除，跳过后续回弹与接地逻辑
        if (!this.items.includes(it)) {
          continue;
        }

        // 检测底部积雪表面落地
        if (!landedOnWindow) {
          const groundY = this.getEmbeddedGroundY(heightmap, it.worldX, effR);
          if (it.worldY >= groundY) {
            const hitSpeed = Math.abs(it.vy);
            const fallHeight = it.fallStartY !== null ? groundY - it.fallStartY : 0;
            if (fallHeight >= 135 || hitSpeed >= 430) {
              this.shatterSnowman(it, it.worldX, groundY, heightmap, sound, onSparkle);
              continue;
            }
            const sup = this.evaluateSupportBelow(
              it.worldX,
              groundY - 4,
              effR,
              heightmap,
              [],
              undefined,
              0
            );
            // 若此前在翻滚，落地后保留回弹摇摆感并自然站直
            if (it.physState === 'tumbling') {
              const wrapped = Math.atan2(Math.sin(it.tumbleAngle), Math.cos(it.tumbleAngle));
              it.wobble = clamp(wrapped * 0.45, -0.52, 0.52);
              it.wobbleVel = -it.wobble * 5.2;
            }
            this.settleSnowmanOnSupport(it, sup, hitSpeed, heightmap, sound, onSparkle);
          }
        }
      }

      // 弹簧回弹（垂直蹦跳 + 挤压变形 + 摇摆角 + 围巾风动；被铲推期间跳过相互拉扯的弹簧！）
      if (it.aiState !== 'plow-pushed') {
        const accY = -195 * it.bounceY - 13 * it.bounceVel;
        it.bounceVel += accY * safeDt;
        it.bounceY += it.bounceVel * safeDt;
        if (it.bounceY > 0) {
          it.bounceY = 0;
          if (Math.abs(it.bounceVel) > 26) {
            it.bounceVel = -it.bounceVel * 0.32;
            it.squash = Math.min(0.28, it.squash + Math.abs(it.bounceVel) * 0.0012);
          } else {
            it.bounceVel = 0;
          }
        }
      } else {
        it.bounceY = 0;
        it.bounceVel = 0;
      }

      if (it.plowLandingSquashTimer > 0) {
        it.plowLandingSquashTimer = Math.max(0, it.plowLandingSquashTimer - safeDt);
        const t = 1 - it.plowLandingSquashTimer / 0.24;
        const damp = Math.exp(-4.2 * t);
        it.squash = Math.cos(t * Math.PI * 2.4) * 0.24 * damp;
        it.squashVel = 0;
        if (it.plowLandingSquashTimer === 0) {
          it.squash = 0;
        }
      } else {
        const accSq = -170 * it.squash - 12.5 * it.squashVel;
        it.squashVel += accSq * safeDt;
        it.squash = clamp(it.squash + it.squashVel * safeDt, -0.22, 0.38);
      }

      if (it.aiState !== 'plow-pushed') {
        const windWobble = windStrength * 0.00055;
        const accW = -48 * (it.wobble - windWobble) - 5.8 * it.wobbleVel;
        it.wobbleVel += accW * safeDt;
        it.wobble = clamp(it.wobble + it.wobbleVel * safeDt, -0.75, 0.75);
      } else {
        it.wobble = it.plowPushTilt;
        it.wobbleVel = 0;
      }

      const targetFlutter = clamp((windStrength - it.vx * 0.22) * 0.014, -0.85, 0.85);
      it.scarfFlutter += (targetFlutter - it.scarfFlutter) * Math.min(1, safeDt * 5.5);

      it.blinkTimer -= safeDt;
      if (it.blinkTimer <= 0) {
        if (it.isBlinking) {
          it.isBlinking = false;
          it.blinkTimer = 2.4 + Math.random() * 4.6;
        } else {
          it.isBlinking = true;
          it.blinkTimer = 0.13;
        }
      }
    }

    // 2. 更新半成品雪球堆物理（半空下落、窗口边缘滚落与挤压回弹）
    for (const st of this.looseStacks) {
      if (st.ignoreObstacleTimer && st.ignoreObstacleTimer > 0) {
        st.ignoreObstacleTimer = Math.max(0, st.ignoreObstacleTimer - safeDt);
        if (st.ignoreObstacleTimer === 0) st.ignoreObstacleId = undefined;
      }

      const sq = st.squash ?? 0;
      const sqV = st.squashVel ?? 0;
      const nextSqV = sqV + (-165 * sq - 12 * sqV) * safeDt;
      st.squashVel = nextSqV;
      st.squash = clamp(sq + nextSqV * safeDt, -0.18, 0.32);

      if (st.fallingFromWindow && st.fallY !== undefined && heightmap) {
        const prevY = st.fallY;
        const baseR = st.balls[0]?.radius ?? 16;
        st.fallVy = Math.min(920, (st.fallVy ?? 0) + GRAVITY * safeDt);
        st.fallVx = (st.fallVx ?? 0) * Math.pow(0.7, safeDt);
        st.fallX = clamp((st.fallX ?? st.xRatio * this.width) + st.fallVx * safeDt, 24, this.width - 24);
        st.fallY += st.fallVy * safeDt;
        st.rollAngle = (st.rollAngle ?? 0) + st.fallVx * safeDt * 0.05;
        st.xRatio = clamp(st.fallX / this.width, 0.04, 0.96);

        let landedWin = false;
        if (st.fallVy >= 0) {
          for (const obs of obstacles) {
            if (obs.kind !== 'window') continue;
            if (obs.id === st.ignoreObstacleId) continue;
            if (st.fallX < obs.x - baseR * 0.45 || st.fallX > obs.x + obs.width + baseR * 0.45) continue;
            const surfY = this.getWindowSurfaceY(obs, clamp(st.fallX, obs.x + 2, obs.x + obs.width - 2));
            if (prevY <= surfY + 12 && st.fallY >= surfY - 2) {
              const sup = this.evaluateWindowSupport(obs, st.fallX, baseR);
              if (sup.stability === 'unstable') {
                st.fallVx = (sup.overhangDir || 1) * 85;
                st.fallVy = -35;
                st.ignoreObstacleId = obs.id;
                st.ignoreObstacleTimer = 0.28;
                this.spawnSnowChunks(st.fallX, surfY, 4, st.fallVx * 0.4, -35, true);
              } else {
                st.anchorMode = 'window';
                st.obstacleId = obs.id;
                st.windowXRatio = sup.windowXRatio;
                st.fallingFromWindow = false;
                st.fallY = undefined;
                st.fallVy = undefined;
                st.fallX = undefined;
                st.fallVx = undefined;
                st.squash = 0.24;
                this.spawnSnowChunks(st.xRatio * this.width, surfY, 4, 0, -35, true);
                onSparkle?.(st.xRatio * this.width, surfY);
                landedWin = true;
              }
              break;
            }
          }
        }

        if (!landedWin && st.fallingFromWindow && st.fallY !== undefined) {
          const targetY = this.getEmbeddedGroundY(heightmap, st.xRatio * this.width, baseR);
          if (st.fallY >= targetY) {
            st.anchorMode = 'ground';
            st.obstacleId = undefined;
            st.fallingFromWindow = false;
            st.fallY = undefined;
            st.fallVy = undefined;
            st.fallX = undefined;
            st.fallVx = undefined;
            st.squash = 0.26;
            this.spawnSnowChunks(st.xRatio * this.width, targetY, 5, 0, -40, true);
            onSparkle?.(st.xRatio * this.width, targetY);
          }
        }
      }
    }

    // 3. 更新倾倒/砸地产生的滚动碎雪块与删除雪粉消散雾粒
    for (let i = this.snowChunks.length - 1; i >= 0; i--) {
      const c = this.snowChunks[i];
      c.life += safeDt;
      if (c.isDispersionMist) {
        c.vx *= Math.pow(0.16, safeDt);
        c.vy = c.vy * Math.pow(0.28, safeDt) + 38 * safeDt;
        c.vx += windStrength * 0.45 * safeDt;
        c.r += safeDt * 7.5;
      } else {
        c.vy += (c.isPowder ? 240 : 680) * safeDt;
        c.vx += windStrength * (c.isPowder ? 0.55 : 0.12) * safeDt;
      }
      c.x += c.vx * safeDt;
      c.y += c.vy * safeDt;
      c.angle += c.spin * safeDt;

      if (heightmap && !c.isDispersionMist) {
        const surfY = heightmap.getSurfaceY(clamp(c.x, 0, this.width));
        if (c.y >= surfY) {
          if (!c.isPowder && Math.abs(c.vy) > 95) {
            c.y = surfY;
            c.vy = -c.vy * 0.26;
            c.vx *= 0.62;
          } else {
            c.y = surfY;
            c.vy = 0;
            c.vx *= Math.pow(0.08, safeDt);
          }
        }
      }
      if (c.life >= c.maxLife) {
        this.snowChunks.splice(i, 1);
      }
    }

    // 3b. 更新雪人高空摔碎后飞散的配饰残件与蓬松雪雾冲击云团
    this.updateShatterEffects(safeDt, heightmap, obstacles);

    // 4. 已禁用自动天降树枝（正常运行与堆雪人过程绝不自动从天空生成落枝；仅保留下方已有树枝的物理更新以兼容外部显式调用）

    // 5. 更新所有已有树枝物理
    for (let i = this.branches.length - 1; i >= 0; i--) {
      const br = this.branches[i];
      br.glowPhase += safeDt * 2.4;

      if (br.state === 'flying' && br.flyTarget && heightmap) {
        br.flyTarget.progress = Math.min(1, br.flyTarget.progress + safeDt * 2.15);
        const p = br.flyTarget.progress;
        const slots = this.getAllArmSlots(heightmap, obstacles);
        const dest = slots.find(
          (s) => s.snowmanId === br.flyTarget!.snowmanId && s.side === br.flyTarget!.side
        );
        if (!dest) {
          br.state = 'falling';
          br.flyTarget = undefined;
          continue;
        }
        const ease = 1 - Math.pow(1 - p, 3);
        const arc = Math.sin(p * Math.PI) * 95;
        br.x = br.flyTarget.startX + (dest.x - br.flyTarget.startX) * ease;
        br.y = br.flyTarget.startY + (dest.y - br.flyTarget.startY) * ease - arc;
        br.angle += safeDt * 9.5;
        if (p >= 1) {
          const ft = br.flyTarget;
          this.branches.splice(i, 1);
          this.attachBranchToSnowman(ft.snowmanId, ft.side, br.style, heightmap, obstacles, sound, onSparkle);
        }
        continue;
      }

      if (br.state === 'falling' && heightmap) {
        const prevY = br.y;
        br.vx += (windStrength * 0.65 - br.vx) * safeDt * 0.85;
        br.vy = Math.min(260, br.vy + 175 * safeDt);
        br.x += (br.vx + Math.sin(br.glowPhase * 1.4) * 18) * safeDt;
        br.y += br.vy * safeDt;
        br.angle += br.spin * safeDt;
        br.x = clamp(br.x, 36, this.width - 36);

        let landedOnWin = false;
        for (const obs of obstacles) {
          if (obs.kind !== 'window') continue;
          if (
            br.x >= obs.x + 18 &&
            br.x <= obs.x + obs.width - 18 &&
            prevY <= obs.y + 4 &&
            br.y >= obs.y - 8
          ) {
            br.state = 'grounded';
            br.anchorMode = 'window';
            br.obstacleId = obs.id;
            br.windowXRatio = (br.x - obs.x) / obs.width;
            br.y = obs.y - 5;
            br.angle = (Math.random() - 0.5) * 0.32;
            br.vx = 0;
            br.vy = 0;
            landedOnWin = true;
            break;
          }
        }
        if (landedOnWin) continue;

        const surfY = heightmap.getSurfaceY(br.x) - 3;
        if (br.y >= surfY) {
          br.state = 'grounded';
          br.anchorMode = 'ground';
          br.obstacleId = undefined;
          br.y = surfY;
          br.angle = (Math.random() - 0.5) * 0.36;
          br.vx = 0;
          br.vy = 0;
          onSparkle?.(br.x, surfY);
        }
      }
    }

    // 6. 更新活雪人投掷的抛物线雪球与情绪飘升粒子
    this.updateLiveFlyingBalls(safeDt, heightmap, obstacles, windStrength, sound);
    this.updateLiveParticles(safeDt, windStrength);
  }

  // ==================== 活雪人自主行为大脑与铲雪车分级反应 ====================

  private updateLiveSnowmanAI(
    it: SnowmanRuntime,
    dt: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    activeWin: ObstacleRect | null,
    activePlow: PlowCollisionZoneLike | null,
    sound?: SoundEngine
  ): void {
    it.aiElapsed += dt;
    if (it.aiFightCooldown > 0) it.aiFightCooldown = Math.max(0, it.aiFightCooldown - dt);
    if (it.aiSocialCooldown > 0) it.aiSocialCooldown = Math.max(0, it.aiSocialCooldown - dt);
    if (it.aiRollCooldown > 0) it.aiRollCooldown = Math.max(0, it.aiRollCooldown - dt);
    if (it.aiPlowCooldown > 0) it.aiPlowCooldown = Math.max(0, it.aiPlowCooldown - dt);
    if (it.hitReactTimer > 0) it.hitReactTimer = Math.max(0, it.hitReactTimer - dt);

    // 1. 刚堆好/刚放下后的定型观察期（1.35s）：绝不移动坐标，确保单测与物理平衡判定 100% 精准！
    if (it.settleGraceTimer > 0) {
      it.settleGraceTimer = Math.max(0, it.settleGraceTimer - dt);
      if (it.settleGraceTimer === 0 && it.aiState === 'settling') {
        it.aiState = 'idle';
        it.aiTimer = 0.6 + (it.dna.seed % 4) * 0.25;
        it.aiElapsed = 0;
      }
      // 即使刚稳定不久，若铲雪车迎面驶来仍可触发安全避让！
      if (!activePlow || activeWin) return;
    }

    const m = this.getSnowmanMetrics(it.data, it.dna);
    const layer: 'ground' | 'window' = activeWin ? 'window' : 'ground';

    // 1b. 原地不走动控制（全局 stationary 或单只 data.stationary 开启）：严禁自主位移与被铲雪车推离原位（Δx === 0）
    if (this.isItemStationary(it)) {
      if (it.aiState !== 'idle' && it.aiState !== 'settling') {
        this.freezeRuntimeToIdle(it);
      }
      it.aiRollingBall = null;
      it.aiTargetPeerId = null;
      it.aiTargetExternal = false;
      it.aiThrowsLeft = 0;
      it.aiWindup = 0;
      // 铲雪车开过时保持原位纹丝不动，仅给予柔和眨眼与微光星芒（绝不挪窝！）
      if (activePlow && !activeWin && it.aiPlowCooldown <= 0) {
        const dist = Math.abs(it.worldX - activePlow.bladeFrontX);
        if (dist <= 36) {
          it.aiPlowCooldown = 2.8;
          it.isBlinking = true;
          it.blinkTimer = 0.16;
          this.spawnLiveParticles('star', 'ground', it.worldX, it.worldY - m.totalH - 4, 2);
        }
      }
      return;
    }

    // 2. 地面活雪人遇铲雪车分级反应：敏捷派高高跃起空翻越顶 vs 呆萌派 60fps 丝滑雪浪推滑脱身！
    if (
      activePlow &&
      !activeWin &&
      it.aiPlowCooldown <= 0 &&
      it.aiState !== 'plow-jump' &&
      it.aiState !== 'plow-pushed'
    ) {
      const aheadDist = (it.worldX - activePlow.bladeFrontX) * activePlow.dir;
      if (it.plowReaction === 'jump') {
        if (aheadDist >= 10 && aheadDist <= 116) {
          it.aiRollingBall = null;
          it.aiState = 'plow-jump';
          it.aiElapsed = 0;
          it.aiTimer = 2.0;
          it.fallStartY = null; // 自主跃顶安全受控，绝不触发高空摔碎！
          const clearH = Math.max(96, it.worldY - (activePlow.bodyTopY - 38));
          it.vy = -clamp(Math.sqrt(2 * 560 * clearH), 320, 445);
          it.vx = -activePlow.dir * clamp(82 + activePlow.speed * 0.35, 98, 178);
          it.plowJumpAngle = 0;
          it.plowJumpSpin = -activePlow.dir * Math.PI * 2.1;
          it.squash = -0.18;
          this.armWaveBoost.set(it.data.id, 1.3);
          this.spawnLiveParticles('snow', 'ground', it.worldX, it.worldY - 4, 10);
          const ext = sound as ExtendedSoundLike | undefined;
          ext?.playCompanionChirp?.('happy');
          return;
        }
      } else {
        if (aheadDist >= -14 && aheadDist <= 28) {
          const prevWalkVx = it.aiState === 'walk' ? it.aiFacing * it.aiWalkSpeed : 0;
          const idealOffset = Math.max(13, m.br * 0.62);
          const contactOffset = clamp(aheadDist, 10, Math.max(24, idealOffset + 8));
          it.aiRollingBall = null;
          it.aiState = 'plow-pushed';
          it.aiElapsed = 0;
          it.aiTimer = 2.4;
          it.fallStartY = null; // 受控抛物线脱身绝不触发高空摔碎！
          it.plowPushPhase = 'riding';
          it.plowPushDir = activePlow.dir;
          it.plowPushVelocityX = prevWalkVx;
          it.plowPushLiftY = 0;
          it.plowPushTargetLiftY = 6.8 + ((it.dna.seed % 38) / 10);
          it.plowPushTilt = it.wobble;
          it.plowPushOffset = contactOffset;
          it.plowPushIdealOffset = idealOffset;
          it.plowPushBaseGroundY = this.getEmbeddedGroundY(heightmap, it.worldX, m.br);
          it.plowPushDuration = 0.78 + ((it.dna.seed % 47) / 100);
          it.plowPushElapsed = 0;
          it.plowPushEdgeCurve = false;
          it.vx = prevWalkVx;
          it.vy = 0;
          it.bounceY = 0;
          it.bounceVel = 0;
          it.squash = 0.14;
          this.armWaveBoost.set(it.data.id, 2.0);
          this.spawnLiveParticles('snow', 'ground', it.worldX, it.worldY - 4, 8);
          return;
        }
      }
    }

    if (it.aiState === 'plow-jump') {
      it.vy = Math.min(350, it.vy + 560 * dt);
      it.worldX = clamp(it.worldX + it.vx * dt, 28, this.width - 28);
      it.worldY += it.vy * dt;
      it.data.xRatio = clamp(it.worldX / this.width, 0.04, 0.96);
      it.plowJumpAngle += it.plowJumpSpin * dt;
      const groundY = this.getEmbeddedGroundY(heightmap, it.worldX, m.br);
      if (it.vy > 0 && it.worldY >= groundY) {
        it.worldY = groundY;
        it.vx = 0;
        it.vy = 0;
        it.plowJumpAngle = 0;
        it.plowJumpSpin = 0;
        it.squash = 0.24;
        it.aiPlowCooldown = 3.6;
        it.aiState = 'celebrate';
        it.aiTimer = 0.95;
        it.aiElapsed = 0;
        this.spawnLiveParticles('snow', 'ground', it.worldX, groundY - 4, 10);
        this.spawnLiveParticles('star', 'ground', it.worldX, groundY - m.totalH, 4);
        sound?.playSnowmanPop();
      }
      return;
    }

    // 活雪人 60fps 零卡顿连续雪浪推滑 + 连续抛物线脱身 + 0.24s Q 弹回弹
    if (it.aiState === 'plow-pushed') {
      this.updateLiveSnowmanPlowPushed(it, dt, heightmap, m.br, m.totalH, activePlow, sound);
      return;
    }

    // 3. 计算安全水平漫步边界（窗口上严格保留内边距，绝不自己走出窗边摔碎！）
    const safeMinX = activeWin ? activeWin.x + Math.max(24, m.footHalfW + 18) : 40;
    const safeMaxX = activeWin
      ? Math.min(this.getWindowSafeRightX(activeWin) - m.footHalfW - 10, activeWin.x + activeWin.width - Math.max(24, m.footHalfW + 18))
      : this.width - 40;
    const canMove = safeMaxX - safeMinX >= 28;

    switch (it.aiState) {
      case 'idle': {
        it.aiTimer -= dt;
        if (it.aiTimer <= 0) {
          this.pickNextLiveSnowmanState(it, safeMinX, safeMaxX, canMove, activeWin);
        }
        break;
      }

      case 'walk': {
        it.aiTimer -= dt;
        if (canMove) {
          const nextX = clamp(it.worldX + it.aiFacing * it.aiWalkSpeed * dt, safeMinX, safeMaxX);
          this.applyLiveSnowmanHorizontalX(it, nextX, heightmap, activeWin);
          it.aiWalkPhase += dt * 7.8;
          if (it.bounceY === 0 && Math.random() < dt * 0.9) {
            it.bounceVel = -92;
          }
          if (nextX <= safeMinX + 2 && it.aiFacing === -1) it.aiFacing = 1;
          if (nextX >= safeMaxX - 2 && it.aiFacing === 1) it.aiFacing = -1;
        }
        it.aiCheckAccum += dt;
        if (it.aiCheckAccum >= 0.8) {
          it.aiCheckAccum = 0;
          if (this.tryLiveSnowmanInteract(it, activeWin, 0.36)) return;
        }
        if (it.aiTimer <= 0) {
          this.pickNextLiveSnowmanState(it, safeMinX, safeMaxX, canMove, activeWin);
        }
        break;
      }

      case 'roll-snowball': {
        if (!canMove) {
          it.aiRollingBall = null;
          it.aiState = 'idle';
          it.aiTimer = 1.6;
          break;
        }
        if (!it.aiRollingBall) {
          it.aiRollingBall = { radius: 5.5, targetRadius: 13.5 + Math.random() * 3.5, angle: 0 };
        }
        const b = it.aiRollingBall;
        const speed = 26;
        const nextX = clamp(it.worldX + it.aiFacing * speed * dt, safeMinX + 12, safeMaxX - 12);
        this.applyLiveSnowmanHorizontalX(it, nextX, heightmap, activeWin);
        if (nextX <= safeMinX + 14 && it.aiFacing === -1) it.aiFacing = 1;
        if (nextX >= safeMaxX - 14 && it.aiFacing === 1) it.aiFacing = -1;
        it.aiWalkPhase += dt * 7.2;
        b.radius += 2.3 * dt;
        b.angle += (it.aiFacing * speed * dt) / Math.max(4, b.radius);
        if (Math.random() < dt * 8) {
          this.spawnLiveParticles('snow', layer, it.worldX + it.aiFacing * (m.br + b.radius), it.worldY - 3, 1, activeWin?.id);
        }
        if (b.radius >= b.targetRadius) {
          this.spawnLiveParticles('snow', layer, it.worldX + it.aiFacing * (m.br + b.radius), it.worldY - 6, 8, activeWin?.id);
          this.spawnLiveParticles('star', layer, it.worldX, it.worldY - m.totalH, 3, activeWin?.id);
          it.aiRollingBall = null;
          it.aiRollCooldown = 14 + Math.random() * 10;
          it.aiState = 'celebrate';
          it.aiTimer = 1.1;
          it.aiElapsed = 0;
          it.bounceVel = -135;
        }
        break;
      }

      case 'wave': {
        it.aiTimer -= dt;
        this.armWaveBoost.set(it.data.id, 0.35);
        if (it.aiTimer <= 0) {
          it.aiSocialCooldown = 9 + Math.random() * 7;
          it.aiState = 'walk';
          it.aiTimer = 2.6 + Math.random() * 2.4;
          it.aiElapsed = 0;
        }
        break;
      }

      case 'snowball-fight': {
        it.aiTimer -= dt;
        it.aiThrowCooldown -= dt;
        // 追踪目标位置（外部伙伴或另一只活雪人）
        let tx: number | null = null;
        let ty: number | null = null;
        if (it.aiTargetPeerId) {
          if (it.aiTargetExternal) {
            const p = this.externalPeers.find((e) => e.id === it.aiTargetPeerId);
            if (p && p.surface === layer && (p.obstacleId ?? null) === (activeWin?.id ?? null)) {
              tx = p.x;
              ty = p.y;
            }
          } else {
            const other = this.items.find((o) => o.data.id === it.aiTargetPeerId && o.physState === 'grounded');
            if (other && (other.data.anchorMode ?? 'ground') === layer && other.data.obstacleId === activeWin?.id) {
              tx = other.worldX;
              ty = other.worldY;
            }
          }
        }
        if (tx === null || ty === null) {
          it.aiState = 'walk';
          it.aiTimer = 2.4;
          it.aiTargetPeerId = null;
          break;
        }
        it.aiFacing = tx >= it.worldX ? 1 : -1;
        if (it.aiThrowsLeft > 0) {
          if (it.aiThrowCooldown <= 0.4 && it.aiThrowCooldown > 0) {
            it.aiWindup = clamp(1 - it.aiThrowCooldown / 0.4, 0, 1);
          } else if (it.aiThrowCooldown <= 0) {
            this.throwLiveSnowball(it, it.aiTargetPeerId!, tx, ty, it.aiTargetExternal, layer, activeWin?.id, sound);
            it.aiThrowsLeft--;
            it.aiThrowCooldown = 1.15 + Math.random() * 0.45;
            it.aiWindup = 0;
            it.squash = 0.14;
            this.armWaveBoost.set(it.data.id, 0.7);
          }
        } else {
          it.aiWindup = 0;
        }
        if (it.aiTimer <= 0 || (it.aiThrowsLeft <= 0 && it.aiThrowCooldown <= 0.35)) {
          it.aiFightCooldown = 10 + Math.random() * 8;
          it.aiTargetPeerId = null;
          it.aiState = 'celebrate';
          it.aiTimer = 0.9;
          it.aiElapsed = 0;
          it.bounceVel = -120;
        }
        break;
      }

      case 'celebrate': {
        it.aiTimer -= dt;
        this.armWaveBoost.set(it.data.id, 0.35);
        if (it.bounceY === 0 && Math.random() < dt * 2.5) {
          it.bounceVel = -125;
        }
        if (it.aiTimer <= 0) {
          it.aiState = canMove ? 'walk' : 'idle';
          it.aiTimer = 2.4 + Math.random() * 2.6;
          it.aiElapsed = 0;
        }
        break;
      }
    }
  }

  private updateLiveSnowmanPlowPushed(
    it: SnowmanRuntime,
    dt: number,
    heightmap: SnowHeightmap,
    baseRadius: number,
    totalH: number,
    activePlow: PlowCollisionZoneLike | null,
    sound?: SoundEngine
  ): void {
    it.plowPushElapsed += dt;

    if (it.plowPushPhase === 'riding') {
      it.aiWalkPhase += dt * 7.6;
      if (!activePlow) {
        this.launchLiveSnowmanPlowArc(it, it.plowPushDir, Math.abs(it.plowPushVelocityX), false, sound);
        return;
      }

      const dir = activePlow.dir;
      it.plowPushDir = dir;
      const alpha = 1 - Math.exp(-18 * dt);
      const softAlpha = 1 - Math.exp(-10 * dt);
      const offsetAlpha = 1 - Math.exp(-6 * dt);

      const instPlowSpeed =
        typeof activePlow.deltaX === 'number' && Number.isFinite(activePlow.deltaX) && dt > 0
          ? Math.max(20, Math.abs(activePlow.deltaX) / dt)
          : Math.max(20, activePlow.speed);
      const plowVx = dir * instPlowSpeed;

      it.plowPushOffset += (it.plowPushIdealOffset - it.plowPushOffset) * offsetAlpha;
      const desiredX = clamp(activePlow.bladeFrontX + dir * it.plowPushOffset, 34, this.width - 34);
      const posErr = desiredX - it.worldX;
      const targetVx = plowVx + clamp(posErr * 7.5, -85, 85);

      it.plowPushVelocityX += (targetVx - it.plowPushVelocityX) * alpha;
      it.worldX = clamp(it.worldX + it.plowPushVelocityX * dt, 30, this.width - 30);
      it.data.xRatio = clamp(it.worldX / this.width, 0.04, 0.96);
      it.vx = it.plowPushVelocityX;

      // 柔和雪浪托举微扬（6~11px）+ 平滑后仰倾角（-dir * 0.24 rad）
      const waveSwell = Math.sin(it.plowPushElapsed * 5.0) * 1.05;
      const targetLift = clamp(it.plowPushTargetLiftY + waveSwell, 6.0, 11.0);
      it.plowPushLiftY += (targetLift - it.plowPushLiftY) * softAlpha;

      const rawGroundY = this.getEmbeddedGroundY(heightmap, it.worldX, baseRadius);
      it.plowPushBaseGroundY += (rawGroundY - it.plowPushBaseGroundY) * (1 - Math.exp(-14 * dt));
      it.worldY = it.plowPushBaseGroundY - it.plowPushLiftY;

      const targetTilt = -dir * 0.24;
      it.plowPushTilt += (targetTilt - it.plowPushTilt) * softAlpha;
      it.wobble = it.plowPushTilt;
      it.wobbleVel = 0;

      if (Math.random() < dt * 16) {
        this.spawnLiveParticles('snow', 'ground', it.worldX + dir * 8, it.plowPushBaseGroundY - 3, 2);
      }

      const nearEdge =
        (dir === 1 && it.worldX >= this.width - 70) ||
        (dir === -1 && it.worldX <= 70);

      if (it.plowPushElapsed >= it.plowPushDuration || nearEdge) {
        this.launchLiveSnowmanPlowArc(it, dir, instPlowSpeed, nearEdge, sound);
      }
      return;
    }

    // arc 阶段：连续重力（680 px/s²）抛物线优雅脱身，落地后 0.24s Q 弹压缩回弹再恢复行走
    it.aiWalkPhase += dt * 9.0;
    if (it.plowPushEdgeCurve) {
      it.vx = clamp(it.vx - it.plowPushDir * 240 * dt, -175, 175);
    } else {
      it.vx *= Math.exp(-0.75 * dt);
    }
    it.vy = Math.min(460, it.vy + 680 * dt);
    it.worldX = clamp(it.worldX + it.vx * dt, 34, this.width - 34);
    it.data.xRatio = clamp(it.worldX / this.width, 0.04, 0.96);
    it.worldY += it.vy * dt;

    it.plowPushTilt *= Math.exp(-5.5 * dt);
    it.wobble = it.plowPushTilt;
    it.wobbleVel = 0;

    const groundY = this.getEmbeddedGroundY(heightmap, it.worldX, baseRadius);
    it.plowPushBaseGroundY = groundY;
    it.plowPushLiftY = Math.max(0, groundY - it.worldY);

    if (it.vy > 0 && it.worldY >= groundY) {
      it.worldY = groundY;
      it.vx = 0;
      it.vy = 0;
      it.plowPushLiftY = 0;
      it.plowPushTilt = 0;
      it.wobble = 0;
      it.wobbleVel = 0;
      it.bounceY = 0;
      it.bounceVel = 0;
      it.plowLandingSquashTimer = 0.24;
      it.squash = 0.24;
      it.squashVel = 0;
      it.aiPlowCooldown = 4.2;
      it.aiState = 'idle';
      it.aiTimer = 0.24;
      it.aiElapsed = 0;
      this.spawnLiveParticles('snow', 'ground', it.worldX, groundY - 4, 10);
      this.spawnLiveParticles('star', 'ground', it.worldX, groundY - totalH, 3);
      sound?.playSnowmanPop();
    }
  }

  private launchLiveSnowmanPlowArc(
    it: SnowmanRuntime,
    plowDir: 1 | -1,
    plowSpeed: number,
    nearEdge: boolean,
    sound?: SoundEngine
  ): void {
    it.plowPushPhase = 'arc';
    it.plowPushEdgeCurve = nearEdge;
    if (nearEdge) {
      it.vx = it.plowPushVelocityX * 0.45;
    } else {
      const targetEscapeVx = plowDir * (plowSpeed * 0.55 + 45);
      it.vx = it.plowPushVelocityX + (targetEscapeVx - it.plowPushVelocityX) * 0.5;
    }
    it.vy = -(215 + (it.dna.seed % 42));
    it.squash = -0.14;
    this.spawnLiveParticles('snow', 'ground', it.worldX, it.worldY, 7);
    const ext = sound as ExtendedSoundLike | undefined;
    ext?.playCompanionChirp?.('happy');
  }

  private applyLiveSnowmanHorizontalX(
    it: SnowmanRuntime,
    nextX: number,
    heightmap: SnowHeightmap,
    activeWin: ObstacleRect | null
  ): void {
    const m = this.getSnowmanMetrics(it.data, it.dna);
    it.worldX = nextX;
    if (activeWin) {
      it.data.windowXRatio = clamp((nextX - activeWin.x) / Math.max(1, activeWin.width), 0.08, 0.92);
      it.data.xRatio = clamp(nextX / this.width, 0.04, 0.96);
      it.worldY = this.getWindowSurfaceY(activeWin, clamp(nextX, activeWin.x + 2, activeWin.x + activeWin.width - 2));
    } else {
      it.data.xRatio = clamp(nextX / this.width, 0.04, 0.96);
      it.worldY = this.getEmbeddedGroundY(heightmap, nextX, m.br);
    }
  }

  private pickNextLiveSnowmanState(
    it: SnowmanRuntime,
    safeMinX: number,
    safeMaxX: number,
    canMove: boolean,
    activeWin: ObstacleRect | null
  ): void {
    it.aiElapsed = 0;
    if (this.tryLiveSnowmanInteract(it, activeWin, 0.48)) {
      return;
    }
    if (canMove && it.aiRollCooldown <= 0 && safeMaxX - safeMinX >= 100 && Math.random() < 0.26) {
      it.aiFacing = safeMaxX - it.worldX >= it.worldX - safeMinX ? 1 : -1;
      it.aiState = 'roll-snowball';
      it.aiTimer = 6.5;
      it.aiRollingBall = { radius: 5.5, targetRadius: 13.5 + Math.random() * 3.5, angle: 0 };
      return;
    }
    if (canMove && Math.random() < 0.72) {
      it.aiState = 'walk';
      it.aiTimer = 2.6 + Math.random() * 2.8;
      if (Math.random() < 0.4) it.aiFacing = it.aiFacing === 1 ? -1 : 1;
    } else {
      it.aiState = 'idle';
      it.aiTimer = 1.4 + Math.random() * 1.8;
    }
  }

  private tryLiveSnowmanInteract(
    it: SnowmanRuntime,
    activeWin: ObstacleRect | null,
    probability: number
  ): boolean {
    const layer: 'ground' | 'window' = activeWin ? 'window' : 'ground';
    const winId = activeWin?.id ?? null;

    // 汇总同表面所有附近候选对象（外部圣诞伙伴 + 其他活雪人）
    const peers: Array<{ id: string; x: number; y: number; external: boolean }> = [];
    for (const p of this.externalPeers) {
      if (p.surface !== layer || (p.obstacleId ?? null) !== winId) continue;
      peers.push({ id: p.id, x: p.x, y: p.y, external: true });
    }
    for (const other of this.items) {
      if (other.data.id === it.data.id || other.physState !== 'grounded') continue;
      if ((other.data.anchorMode ?? 'ground') !== layer || (other.data.obstacleId ?? null) !== winId) continue;
      peers.push({ id: other.data.id, x: other.worldX, y: other.worldY, external: false });
    }
    if (peers.length === 0 || Math.random() > probability) return false;

    // 1. 距离 70~265px：主动扔雪球打雪仗！
    if (it.aiFightCooldown <= 0) {
      let fightTarget: { id: string; x: number; y: number; external: boolean } | null = null;
      let bestDist = Infinity;
      for (const p of peers) {
        const d = Math.abs(p.x - it.worldX);
        if (d >= 70 && d <= 265 && d < bestDist) {
          bestDist = d;
          fightTarget = p;
        }
      }
      if (fightTarget) {
        it.aiState = 'snowball-fight';
        it.aiElapsed = 0;
        it.aiTimer = 2.6 + Math.random() * 1.2;
        it.aiTargetPeerId = fightTarget.id;
        it.aiTargetExternal = fightTarget.external;
        it.aiTargetX = fightTarget.x;
        it.aiThrowsLeft = 2;
        it.aiThrowCooldown = 0.5;
        it.aiWindup = 0;
        it.aiFacing = fightTarget.x >= it.worldX ? 1 : -1;
        return true;
      }
    }

    // 2. 距离 36~115px：挥动树枝手臂热情打招呼 + 微光星芒！
    if (it.aiSocialCooldown <= 0) {
      const near = peers.find((p) => Math.abs(p.x - it.worldX) <= 115);
      if (near) {
        it.aiState = 'wave';
        it.aiElapsed = 0;
        it.aiTimer = 1.8 + Math.random() * 0.8;
        it.aiFacing = near.x >= it.worldX ? 1 : -1;
        it.bounceVel = -110;
        this.armWaveBoost.set(it.data.id, 1.8);
        this.spawnLiveParticles('star', layer, it.worldX, it.worldY - 46, 3, activeWin?.id);
        return true;
      }
    }

    return false;
  }

  private throwLiveSnowball(
    thrower: SnowmanRuntime,
    targetId: string,
    targetFootX: number,
    targetFootY: number,
    targetExternal: boolean,
    layer: 'ground' | 'window',
    obstacleId: string | undefined,
    sound?: SoundEngine
  ): void {
    const m = this.getSnowmanMetrics(thrower.data, thrower.dna);
    const startX = thrower.worldX + thrower.aiFacing * (m.torsoR * 0.95);
    const startY = thrower.worldY + m.torsoCy;
    const dx = targetFootX - startX;
    const dy = targetFootY - 22 - startY;
    const flightTime = clamp(Math.abs(dx) / 215, 0.42, 0.88);
    const vx = dx / flightTime;
    const vy = (dy - 0.5 * 460 * flightTime * flightTime) / flightTime;

    this.liveFlyingBalls.push({
      x: startX,
      y: startY,
      vx,
      vy,
      radius: 4.8,
      throwerId: thrower.data.id,
      targetId,
      targetExternal,
      layer,
      obstacleId,
      age: 0,
      maxAge: flightTime + 0.55,
      trail: [{ x: startX, y: startY }],
    });

    const ext = sound as ExtendedSoundLike | undefined;
    if (typeof ext?.playSnowballThrow === 'function') {
      ext.playSnowballThrow();
    } else if (typeof ext?.playCompanionChirp === 'function') {
      ext.playCompanionChirp('throw');
    } else {
      sound?.playSnowRoll();
    }
  }

  private updateLiveFlyingBalls(
    dt: number,
    heightmap: SnowHeightmap | undefined,
    obstacles: ObstacleRect[],
    windStrength: number,
    sound?: SoundEngine
  ): void {
    for (let i = this.liveFlyingBalls.length - 1; i >= 0; i--) {
      const sb = this.liveFlyingBalls[i];
      sb.age += dt;
      sb.vx += clamp(windStrength * 0.2, -24, 24) * dt;
      sb.vy += 460 * dt;
      sb.x += sb.vx * dt;
      sb.y += sb.vy * dt;
      sb.trail.push({ x: sb.x, y: sb.y });
      if (sb.trail.length > 7) sb.trail.shift();

      let hit = false;
      if (sb.targetExternal) {
        for (const p of this.externalPeers) {
          if (p.surface !== sb.layer) continue;
          if (Math.hypot(sb.x - p.x, sb.y - (p.y - 20)) <= 22) {
            hit = true;
            this.spawnLiveParticles('snow', sb.layer, sb.x, sb.y, 10, sb.obstacleId);
            this.pendingExternalHits.push({ targetId: p.id, x: sb.x, y: sb.y, layer: sb.layer });
            const ext = sound as ExtendedSoundLike | undefined;
            if (typeof ext?.playSnowballHit === 'function') ext.playSnowballHit();
            else sound?.playSnowmanPop();
            break;
          }
        }
      } else {
        for (const it of this.items) {
          if (it.data.id === sb.throwerId && sb.age < 0.25) continue;
          const itLayer: 'ground' | 'window' = it.data.anchorMode === 'window' ? 'window' : 'ground';
          if (itLayer !== sb.layer) continue;
          if (Math.hypot(sb.x - it.worldX, sb.y - (it.worldY - 26)) <= 24) {
            hit = true;
            this.notifySnowballHit(it.data.id, sb.x, sb.y, sound);
            break;
          }
        }
      }

      if (hit) {
        this.liveFlyingBalls.splice(i, 1);
        continue;
      }

      let floorY = heightmap ? heightmap.getSurfaceY(clamp(sb.x, 0, this.width)) : this.height - 16;
      if (sb.layer === 'window' && sb.obstacleId) {
        const win = obstacles.find((o) => o.id === sb.obstacleId);
        if (win) floorY = this.getWindowSurfaceY(win, clamp(sb.x, win.x + 2, win.x + win.width - 2));
      }

      if (sb.y >= floorY || sb.age >= sb.maxAge || sb.x < -30 || sb.x > this.width + 30) {
        this.spawnLiveParticles('snow', sb.layer, sb.x, Math.min(sb.y, floorY), 7, sb.obstacleId);
        this.liveFlyingBalls.splice(i, 1);
      }
    }
  }

  private spawnLiveParticles(
    kind: 'heart' | 'star' | 'snow',
    layer: 'ground' | 'window',
    x: number,
    y: number,
    count: number,
    obstacleId?: string
  ): void {
    for (let i = 0; i < count; i++) {
      if (this.liveParticles.length >= 90) this.liveParticles.shift();
      if (kind === 'snow') {
        const ang = -Math.PI * (0.1 + Math.random() * 0.8);
        const spd = 25 + Math.random() * 68;
        this.liveParticles.push({
          kind: 'snow',
          layer,
          obstacleId: layer === 'window' ? obstacleId : undefined,
          x: x + (Math.random() - 0.5) * 8,
          y: y + (Math.random() - 0.5) * 6,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: 1.8 + Math.random() * 2.2,
          age: 0,
          maxAge: 0.45 + Math.random() * 0.4,
          color: '#ffffff',
        });
      } else if (kind === 'heart') {
        this.liveParticles.push({
          kind: 'heart',
          layer,
          obstacleId: layer === 'window' ? obstacleId : undefined,
          x: x + (Math.random() - 0.5) * 14,
          y,
          vx: (Math.random() - 0.5) * 20,
          vy: -38 - Math.random() * 18,
          size: 5 + Math.random() * 2,
          age: 0,
          maxAge: 1.0 + Math.random() * 0.4,
          color: '#ff5c8a',
        });
      } else {
        const ang = Math.random() * Math.PI * 2;
        const spd = 18 + Math.random() * 44;
        this.liveParticles.push({
          kind: 'star',
          layer,
          obstacleId: layer === 'window' ? obstacleId : undefined,
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 14,
          size: 3.6 + Math.random() * 2,
          age: 0,
          maxAge: 0.65 + Math.random() * 0.35,
          color: '#ffe066',
        });
      }
    }
  }

  private updateLiveParticles(dt: number, windStrength: number): void {
    for (let i = this.liveParticles.length - 1; i >= 0; i--) {
      const p = this.liveParticles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.liveParticles.splice(i, 1);
        continue;
      }
      if (p.kind === 'snow') {
        p.vx += clamp(windStrength * 0.2, -20, 20) * dt;
        p.vy += 220 * dt;
      } else if (p.kind === 'star') {
        p.vy += 50 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  /** 分层渲染：仅绘制底部雪面与空中/拖拽层的雪人、未完成雪球、滚雪球、碎雪、落枝与活雪人互动特效 */
  public renderGroundLayer(
    ctx: CanvasRenderingContext2D,
    heightmap: SnowHeightmap,
    timeSec: number,
    editMode = false,
    obstacles: ObstacleRect[] = []
  ): void {
    this.renderLayerInternal(ctx, timeSec, heightmap, editMode, obstacles, 'ground');
  }

  /** 分层渲染：仅绘制停靠在真实软件窗口顶部的雪人、半成品雪球、滚雪球、落枝与窗顶活雪人互动特效（供置顶透明伴生层防遮挡无重影渲染） */
  public renderWindowLayer(
    ctx: CanvasRenderingContext2D,
    obstacles: ObstacleRect[],
    timeSec: number,
    editMode = false,
    heightmap?: SnowHeightmap
  ): void {
    const hm = heightmap ?? this.lastHeightmap;
    this.renderLayerInternal(ctx, timeSec, hm, editMode, obstacles, 'window');
  }

  /** 一次性绘制底雪层与窗顶层（100% 兼容原有调用与单测） */
  public render(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    heightmap: SnowHeightmap,
    editMode: boolean,
    obstacles: ObstacleRect[] = []
  ): void {
    this.renderGroundLayer(ctx, heightmap, timeSec, editMode, obstacles);
    this.renderWindowLayer(ctx, obstacles, timeSec, editMode, heightmap);
  }

  private renderLayerInternal(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    heightmap: SnowHeightmap | null,
    editMode: boolean,
    obstacles: ObstacleRect[],
    layer: 'ground' | 'window'
  ): void {
    if (layer === 'window') {
      // 多软件窗口堆叠零穿模：按 effectiveZ 从底到顶逐窗分组并包裹 evenodd 反向遮挡裁剪！
      const orderedWins = sortWindowsBackToFront(obstacles);
      const winIdSet = new Set(orderedWins.map((w) => w.id));
      const allArmSlots = this.draggingBranchId && heightmap ? this.getAllArmSlots(heightmap, obstacles) : [];

      const drawnBalls = new Set<LiveSnowmanFlyingBall>();
      const drawnParticles = new Set<LiveSnowmanParticle>();
      const drawnBranches = new Set<string>();

      for (const win of orderedWins) {
        const winId = win.id;
        const winPreview =
          this.landingPreview &&
          this.landingPreview.anchorMode === 'window' &&
          this.landingPreview.obstacleId === winId
            ? this.landingPreview
            : null;
        const winStacks: SnowballStackItem[] = [];
        for (const st of this.looseStacks) {
          const isDragged = this.draggingStack?.stackId === st.id && this.draggingStack.moved;
          if (!isDragged && !st.fallingFromWindow && st.anchorMode === 'window' && st.obstacleId === winId) {
            winStacks.push(st);
          }
        }
        const winItems: SnowmanRuntime[] = [];
        for (const rt of this.items) {
          const onWin =
            (rt.physState === 'grounded' || rt.physState === 'tipping') &&
            rt.data.anchorMode === 'window' &&
            rt.data.obstacleId === winId &&
            rt.aiState !== 'plow-jump' &&
            rt.aiState !== 'plow-pushed';
          if (onWin) winItems.push(rt);
        }
        const winFlying = this.liveFlyingBalls.filter(
          (sb) => sb.layer === 'window' && sb.obstacleId === winId
        );
        const winParts = this.liveParticles.filter(
          (p) => p.layer === 'window' && p.obstacleId === winId
        );
        const winSlots = allArmSlots.filter((s) => {
          const rt = this.items.find((it) => it.data.id === s.snowmanId);
          return rt?.data.anchorMode === 'window' && rt.data.obstacleId === winId;
        });
        const winBranches = heightmap
          ? this.branches.filter(
              (br) => br.state === 'grounded' && br.anchorMode === 'window' && br.obstacleId === winId
            )
          : [];
        const winRolling =
          this.rolling && this.rolling.anchorMode === 'window' && this.rolling.obstacleId === winId
            ? this.rolling
            : null;

        if (
          !winPreview &&
          winStacks.length === 0 &&
          winItems.length === 0 &&
          winFlying.length === 0 &&
          winParts.length === 0 &&
          winSlots.length === 0 &&
          winBranches.length === 0 &&
          !winRolling
        ) {
          continue;
        }

        withWindowOcclusionClip(ctx, this.width, this.height, winId, obstacles, () => {
          if (winPreview) {
            this.renderLandingPreview(ctx, winPreview, timeSec);
          }
          for (const st of winStacks) {
            this.drawLooseStackItem(ctx, st, timeSec, heightmap, obstacles);
          }
          for (const rt of winItems) {
            this.drawSnowmanRuntimeItem(ctx, rt, timeSec, heightmap, editMode, obstacles);
          }
          for (const sb of winFlying) {
            this.drawSingleLiveFlyingBall(ctx, sb);
            drawnBalls.add(sb);
          }
          for (const p of winParts) {
            this.drawSingleLiveParticle(ctx, p);
            drawnParticles.add(p);
          }
          for (const s of winSlots) {
            this.drawArmSlotHint(ctx, s, timeSec);
          }
          if (heightmap) {
            for (const br of winBranches) {
              this.drawSingleFallenBranch(ctx, br, timeSec, heightmap, obstacles);
              drawnBranches.add(br.id);
            }
          }
          if (winRolling) {
            this.drawRollingSnowballOverlay(ctx, winRolling, timeSec);
          }
        });
      }

      // 兜底绘制无有效窗口归属的过渡帧窗口层元素（如无 obstacleId 的旧预览或刚关窗瞬间残留粒子）
      if (
        this.landingPreview &&
        this.landingPreview.anchorMode === 'window' &&
        (!this.landingPreview.obstacleId || !winIdSet.has(this.landingPreview.obstacleId))
      ) {
        this.renderLandingPreview(ctx, this.landingPreview, timeSec);
      }
      for (const sb of this.liveFlyingBalls) {
        if (sb.layer === 'window' && !drawnBalls.has(sb)) {
          this.drawSingleLiveFlyingBall(ctx, sb);
        }
      }
      for (const p of this.liveParticles) {
        if (p.layer === 'window' && !drawnParticles.has(p)) {
          this.drawSingleLiveParticle(ctx, p);
        }
      }
      if (heightmap) {
        for (const br of this.branches) {
          if (br.state === 'grounded' && br.anchorMode === 'window' && !drawnBranches.has(br.id)) {
            if (!br.obstacleId || !winIdSet.has(br.obstacleId)) {
              this.drawSingleFallenBranch(ctx, br, timeSec, heightmap, obstacles);
            }
          }
        }
      }
      if (
        this.rolling &&
        this.rolling.anchorMode === 'window' &&
        (!this.rolling.obstacleId || !winIdSet.has(this.rolling.obstacleId))
      ) {
        this.drawRollingSnowballOverlay(ctx, this.rolling, timeSec);
      }
      return;
    }

    // 0. 优先绘制拖拽/悬空放球时的实时物理落点投影光影（底雪层）
    if (this.landingPreview && this.landingPreview.anchorMode === layer) {
      this.renderLandingPreview(ctx, this.landingPreview, timeSec);
    }

    // 1. 绘制半成品雪球（1 球或 2 球状态，带手搓有机轮廓与纯白奶油雪体）
    for (const st of this.looseStacks) {
      const isDragged = this.draggingStack?.stackId === st.id && this.draggingStack.moved;
      const stLayer: 'ground' | 'window' =
        !isDragged && !st.fallingFromWindow && st.anchorMode === 'window' ? 'window' : 'ground';
      if (stLayer !== layer) continue;
      this.drawLooseStackItem(ctx, st, timeSec, heightmap, obstacles);
    }

    // 2. 绘制成品活雪人（按归属层严格分流，零重影！）
    for (let idx = 0; idx < this.items.length; idx++) {
      const rt = this.items[idx];
      const rtLayer: 'ground' | 'window' =
        (rt.physState === 'grounded' || rt.physState === 'tipping') &&
        rt.data.anchorMode === 'window' &&
        rt.aiState !== 'plow-jump' &&
        rt.aiState !== 'plow-pushed'
          ? 'window'
          : 'ground';
      if (rtLayer !== layer) continue;
      this.drawSnowmanRuntimeItem(ctx, rt, timeSec, heightmap, editMode, obstacles);
    }

    // 2b. 碎雪块、高空摔碎雪雾云团与配饰残件（底雪/自由落体层）
    this.renderSnowChunks(ctx);
    this.renderShatterEffects(ctx);

    // 2c. 活雪人打雪仗抛物线雪球与欢庆粒子（严格分层）
    this.renderLiveFlyingBalls(ctx, layer);
    this.renderLiveParticles(ctx, layer);

    // 2d. 拖动树枝时的暖金肩部磁吸插槽光环
    if (this.draggingBranchId && heightmap) {
      const slots = this.getAllArmSlots(heightmap, obstacles);
      for (const s of slots) {
        const rt = this.items.find((it) => it.data.id === s.snowmanId);
        const slotLayer: 'ground' | 'window' = rt?.data.anchorMode === 'window' ? 'window' : 'ground';
        if (slotLayer !== layer) continue;
        this.drawArmSlotHint(ctx, s, timeSec);
      }
    }

    // 2e. 飘落/地面/窗顶小树枝（严格按层分流）
    if (heightmap) {
      this.renderFallenBranches(ctx, timeSec, heightmap, obstacles, layer);
    }

    // 3. 正在滚的新雪球
    if (this.rolling) {
      const rollLayer: 'ground' | 'window' = this.rolling.anchorMode === 'window' ? 'window' : 'ground';
      if (rollLayer === layer) {
        this.drawRollingSnowballOverlay(ctx, this.rolling, timeSec);
      }
    }
  }

  private drawLooseStackItem(
    ctx: CanvasRenderingContext2D,
    st: SnowballStackItem,
    timeSec: number,
    heightmap: SnowHeightmap | null,
    obstacles: ObstacleRect[]
  ): void {
    const isDragged = this.draggingStack?.stackId === st.id && this.draggingStack.moved;
    const foot = isDragged
      ? { x: this.draggingStack!.x, y: this.draggingStack!.y + st.balls[0].radius * 0.8, visible: true }
      : heightmap
        ? this.resolveStackFoot(st, heightmap, obstacles)
        : this.resolveWindowOnlyStackFoot(st, obstacles);
    if (!foot.visible) return;

    const sq = st.squash ?? 0;
    ctx.save();
    ctx.translate(foot.x, foot.y);
    ctx.scale(1 + sq * 0.65, 1 - sq * 0.55);

    let curY = -st.balls[0].radius * 0.8;
    let prevR = st.balls[0].radius;
    for (let i = 0; i < st.balls.length; i++) {
      const b = st.balls[i];
      if (i > 0) {
        curY -= prevR * 0.74 + b.radius * 0.7;
        prevR = b.radius;
      }
      const contour = this.getLooseContour(b.seed ?? i * 977 + b.radius * 31, i === 0);
      this.drawOrganicSnowball(
        ctx,
        b.offsetX,
        curY,
        b.radius,
        contour,
        i === 0 ? st.rollAngle ?? 0 : 0,
        timeSec,
        -0.34,
        i === 0 && !isDragged && !st.fallingFromWindow,
        0
      );
    }
    ctx.restore();

    if (!isDragged && !st.fallingFromWindow && this.hoveredSnapStackId === st.id && heightmap) {
      const top = this.getStackTopInfo(st, heightmap, obstacles);
      const hintR = Math.max(12, top.topRadius * 0.78);
      const glowY = top.topY - hintR * 0.35;
      const pulse = 0.86 + 0.14 * Math.sin(timeSec * 6.2);

      ctx.save();
      drawOpticalGlow(ctx, top.x, glowY, hintR * 2.15 * pulse, '#fff4dc', 0.72, true);
      drawOpticalGlow(ctx, top.x, top.topY - 2, hintR * 1.25 * pulse, '#e6f6ff', 0.56, true);
      const mistGrad = ctx.createRadialGradient(top.x, glowY, 1, top.x, glowY, hintR * 1.35);
      mistGrad.addColorStop(0, 'rgba(255, 252, 242, 0.55)');
      mistGrad.addColorStop(0.55, 'rgba(255, 238, 200, 0.22)');
      mistGrad.addColorStop(1, 'rgba(255, 240, 210, 0)');
      ctx.fillStyle = mistGrad;
      ctx.beginPath();
      ctx.ellipse(top.x, glowY, hintR * 1.35, hintR * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '600 11.5px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff5dc';
      ctx.fillText('松手叠上去 ✨', top.x, top.topY - hintR * 1.15 - 6);
      ctx.restore();
    }
  }

  private drawSnowmanRuntimeItem(
    ctx: CanvasRenderingContext2D,
    rt: SnowmanRuntime,
    timeSec: number,
    heightmap: SnowHeightmap | null,
    editMode: boolean,
    obstacles: ObstacleRect[]
  ): void {
    const foot = heightmap
      ? this.resolveFootPosition(rt, heightmap, obstacles)
      : this.resolveWindowOnlySnowmanFoot(rt, obstacles);
    if (!foot.visible && rt.physState === 'grounded') return;

    if ((rt.physState === 'airborne' || rt.physState === 'tumbling') && heightmap) {
      const m = this.getSnowmanMetrics(rt.data, rt.dna);
      const sup = this.evaluateSupportBelow(foot.x, foot.y, m.br, heightmap, obstacles, rt.ignoreObstacleId);
      const alt = Math.max(0, sup.surfaceY - foot.y);
      const fade = clamp(1 - alt / 320, 0.12, 0.85);
      ctx.save();
      ctx.translate(foot.x, sup.surfaceY);
      ctx.rotate(sup.slopeAngle);
      ctx.fillStyle = `rgba(92, 132, 182, ${(0.34 * fade).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, m.br * (0.95 - (1 - fade) * 0.35), m.br * 0.25 * fade, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const breathe = Math.sin(timeSec * rt.dna.breatheFreq + rt.dna.breathePhase) * 0.017;
    this.drawCompleteSnowman(
      ctx,
      rt,
      foot.x,
      foot.y,
      breathe,
      timeSec,
      editMode && rt.data.id === this.selectedId
    );

    // 活雪人推滚中的玩耍小雪球（已全面取消头顶情绪气泡！）
    if (rt.aiState === 'roll-snowball' && rt.aiRollingBall && rt.physState === 'grounded') {
      const m = this.getSnowmanMetrics(rt.data, rt.dna);
      const rb = rt.aiRollingBall;
      const bx = foot.x + rt.aiFacing * (m.br + rb.radius + 4);
      const by = foot.y - rb.radius + 1;
      this.drawLiveSnowballOrb(ctx, bx, by, rb.radius);
    }
  }

  private drawArmSlotHint(ctx: CanvasRenderingContext2D, s: ArmSlotInfo, timeSec: number): void {
    const isHovered =
      this.hoveredArmSlot?.snowmanId === s.snowmanId && this.hoveredArmSlot.side === s.side;
    const pulse = 0.78 + 0.22 * Math.sin(timeSec * 6.5);
    ctx.save();
    if (isHovered) {
      drawOpticalGlow(ctx, s.x, s.y, 28 * pulse, '#80ffdb', 0.85, true);
    } else if (!s.hasArm) {
      drawOpticalGlow(ctx, s.x, s.y, 20 * pulse, '#ffd670', 0.52, false);
    } else {
      drawOpticalGlow(ctx, s.x, s.y, 16 * pulse, '#ffe4a8', 0.3, false);
    }
    if (isHovered) {
      ctx.font = '600 11.5px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#c8fff2';
      ctx.fillText(`松手装上${s.side === 'left' ? '左' : '右'}手臂 🌿`, s.x, s.y - 18);
    }
    ctx.restore();
  }

  private drawRollingSnowballOverlay(
    ctx: CanvasRenderingContext2D,
    roll: RollingSnowball,
    timeSec: number
  ): void {
    const contour = this.getLooseContour(roll.seed, true);
    this.drawOrganicSnowball(
      ctx,
      roll.x,
      roll.y,
      roll.radius,
      contour,
      roll.angle,
      timeSec,
      -0.34,
      !roll.airborneSpawn,
      0
    );
    ctx.save();
    ctx.font = '12px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff3d1';
    const label = this.hoveredSnapStackId
      ? `松手叠放此球（半径 ${Math.round(roll.radius)}px）✨`
      : roll.airborneSpawn
        ? `松手自由下落落位（大小 ${Math.round(roll.radius)}）`
        : roll.anchorMode === 'window'
          ? `在窗口雪顶滚雪球（大小 ${Math.round(roll.radius)}）`
          : `左右拖动滚大雪球（大小 ${Math.round(roll.radius)}）`;
    ctx.fillText(label, roll.x, roll.y - roll.radius - 12);
    ctx.restore();
  }

  private resolveWindowOnlySnowmanFoot(
    it: SnowmanRuntime,
    obstacles: ObstacleRect[]
  ): { x: number; y: number; visible: boolean } {
    if (it.data.anchorMode === 'window' && it.data.obstacleId) {
      const win = obstacles.find((o) => o.id === it.data.obstacleId);
      if (win) {
        const wx = win.x + win.width * (it.data.windowXRatio ?? 0.5);
        const wy = this.getWindowSurfaceY(win, clamp(wx, win.x + 2, win.x + win.width - 2));
        return { x: wx, y: wy, visible: true };
      }
    }
    return { x: it.worldX, y: it.worldY, visible: false };
  }

  private resolveWindowOnlyStackFoot(
    st: SnowballStackItem,
    obstacles: ObstacleRect[]
  ): { x: number; y: number; visible: boolean } {
    if (st.anchorMode === 'window' && st.obstacleId) {
      const win = obstacles.find((o) => o.id === st.obstacleId);
      if (win) {
        const wx = win.x + win.width * (st.windowXRatio ?? 0.5);
        const wy = this.getWindowSurfaceY(win, clamp(wx, win.x + 2, win.x + win.width - 2));
        return { x: wx, y: wy, visible: true };
      }
    }
    return { x: st.xRatio * this.width, y: this.height - 24, visible: false };
  }

  private drawLiveSnowballOrb(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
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
    ctx.arc(x, y, Math.max(2, r), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawSingleLiveFlyingBall(ctx: CanvasRenderingContext2D, sb: LiveSnowmanFlyingBall): void {
    ctx.save();
    for (let i = 0; i < sb.trail.length - 1; i++) {
      const pt = sb.trail[i];
      const frac = (i + 1) / sb.trail.length;
      ctx.fillStyle = `rgba(255, 255, 255, ${(frac * 0.42).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, sb.radius * frac * 0.68, 0, Math.PI * 2);
      ctx.fill();
    }
    this.drawLiveSnowballOrb(ctx, sb.x, sb.y, sb.radius);
    ctx.restore();
  }

  private renderLiveFlyingBalls(ctx: CanvasRenderingContext2D, layer: 'ground' | 'window'): void {
    for (const sb of this.liveFlyingBalls) {
      if (sb.layer !== layer) continue;
      this.drawSingleLiveFlyingBall(ctx, sb);
    }
  }

  private drawSingleLiveParticle(ctx: CanvasRenderingContext2D, p: LiveSnowmanParticle): void {
    const alpha = clamp(1 - p.age / p.maxAge, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y);
    if (p.kind === 'snow') {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'heart') {
      const s = p.size * 0.55;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(0, s * 1.1);
      ctx.bezierCurveTo(-s * 1.6, s * 0.1, -s * 1.5, -s * 1.2, 0, -s * 0.35);
      ctx.bezierCurveTo(s * 1.5, -s * 1.2, s * 1.6, s * 0.1, 0, s * 1.1);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      const inner = p.size * 0.35;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const rad = i % 2 === 0 ? p.size : inner;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private renderLiveParticles(ctx: CanvasRenderingContext2D, layer: 'ground' | 'window'): void {
    for (const p of this.liveParticles) {
      if (p.layer !== layer) continue;
      this.drawSingleLiveParticle(ctx, p);
    }
  }

  /** 渲染拖拽/半空放置时的柔和无描边落点光影（绝不绘制任何虚线引导线、虚线圆环或虚线框） */
  private renderLandingPreview(
    ctx: CanvasRenderingContext2D,
    preview: LandingPreview,
    timeSec: number
  ): void {
    const isUnstable = preview.stability === 'unstable';
    const isPrecarious = preview.stability === 'precarious';
    const pulse = 0.88 + 0.12 * Math.sin(timeSec * (isUnstable ? 8.2 : 3.8));
    const fillColor = isUnstable
      ? 'rgba(255, 96, 68, 0.22)'
      : isPrecarious
        ? 'rgba(255, 196, 86, 0.18)'
        : 'rgba(230, 246, 255, 0.16)';

    ctx.save();
    // 仅在下方支撑面投射极轻微柔和的无描边径向落点光影（无垂直虚线与文字框）
    ctx.translate(preview.targetX, preview.targetY);
    ctx.rotate(preview.slopeAngle);
    const rx = Math.max(16, preview.radius * 1.15) * pulse;
    const ry = Math.max(5.5, rx * 0.28);

    const glowHex = isUnstable ? '#ff6b4f' : isPrecarious ? '#ffbe55' : '#cceeff';
    drawOpticalGlow(ctx, 0, 0, rx * 1.05, glowHex, isUnstable ? 0.34 : 0.2, true);
    ctx.save();
    ctx.scale(1, ry / Math.max(1, rx));
    const padGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, rx);
    padGrad.addColorStop(0, fillColor);
    padGrad.addColorStop(
      0.55,
      isUnstable
        ? 'rgba(255, 102, 74, 0.18)'
        : isPrecarious
          ? 'rgba(255, 190, 82, 0.14)'
          : 'rgba(180, 232, 255, 0.12)'
    );
    padGrad.addColorStop(1, 'rgba(255, 240, 210, 0)');
    ctx.fillStyle = padGrad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  private renderSnowChunks(ctx: CanvasRenderingContext2D): void {
    if (this.snowChunks.length === 0) return;
    ctx.save();
    for (const c of this.snowChunks) {
      const alpha = clamp(1 - c.life / c.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha * (c.isDispersionMist ? 0.62 : c.isPowder ? 0.72 : 0.94);
      ctx.translate(c.x, c.y);
      ctx.rotate(c.angle);
      if (c.isPowder) {
        const rad = c.r * (c.isDispersionMist ? 1.65 : 1.4);
        const pg = ctx.createRadialGradient(0, 0, 0, 0, 0, rad);
        pg.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
        pg.addColorStop(0.5, 'rgba(232, 244, 255, 0.56)');
        pg.addColorStop(1, 'rgba(183, 211, 242, 0)');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const cg = ctx.createRadialGradient(-c.r * 0.3, -c.r * 0.32, 0.4, 0, 0, c.r * 1.15);
        cg.addColorStop(0, '#ffffff');
        cg.addColorStop(0.52, '#f6faff');
        cg.addColorStop(0.84, '#d3e6fa');
        cg.addColorStop(1, '#b7d3f2');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.ellipse(0, 0, c.r * 1.15, c.r * 0.82, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * 雪人从高处坠落撞击地面/下层窗口时的物理崩碎特效：
   * 1. 爆发 16~22 块立体受光弹跳雪球碎块 + 蓬松雪雾冲击云团；
   * 2. 原佩戴的帽子/围巾/胡萝卜鼻/树枝手臂/手持物作为旋转飞散残件沿抛物线弹跳并平滑淡出；
   * 3. 向 heightmap 回填真实雪堆体积，并安全移除该已摔碎雪人。
   */
  private shatterSnowman(
    rt: SnowmanRuntime,
    impactX: number,
    impactY: number,
    heightmap: SnowHeightmap,
    sound?: SoundEngine,
    onSparkle?: (x: number, y: number) => void
  ): void {
    const idx = this.items.indexOf(rt);
    if (idx < 0) return;
    this.items.splice(idx, 1);
    this.shatteredCount++;

    const id = rt.data.id;
    if (this.selectedId === id) this.selectedId = null;
    if (this.draggingSnowman?.id === id) {
      this.draggingSnowman = null;
      this.landingPreview = null;
    }
    this.armWaveBoost.delete(id);
    if (this.hoveredArmSlot?.snowmanId === id) {
      this.hoveredArmSlot = null;
    }
    for (const br of this.branches) {
      if (br.state === 'flying' && br.flyTarget?.snowmanId === id) {
        br.state = 'falling';
        br.flyTarget = undefined;
      }
    }

    const m = this.getSnowmanMetrics(rt.data, rt.dna);
    const totalH = Math.max(36, m.totalH);
    const baseR = Math.max(12, m.br);

    // 1. 爆发 16~22 块大小不一、带立体受光质感的弹跳雪球碎块
    const chunkCount = 16 + Math.floor(Math.random() * 7);
    for (let i = 0; i < chunkCount; i++) {
      const ang = -Math.PI * (0.1 + Math.random() * 0.8);
      const speed = 75 + Math.random() * 195;
      const layerOffset = Math.random() * totalH * 0.65;
      const isPowder = i >= chunkCount - 5;
      this.snowChunks.push({
        x: impactX + (Math.random() - 0.5) * baseR * 1.4,
        y: impactY - 4 - layerOffset * 0.45,
        vx: Math.cos(ang) * speed + clamp(rt.vx * 0.35, -80, 80),
        vy: Math.sin(ang) * speed - 35,
        r: isPowder ? 5 + Math.random() * 5 : 3.2 + Math.random() * 6.2,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 11,
        life: 0,
        maxLife: isPowder ? 0.85 + Math.random() * 0.45 : 1.15 + Math.random() * 0.65,
        isPowder,
      });
    }
    if (this.snowChunks.length > 140) {
      this.snowChunks.splice(0, this.snowChunks.length - 140);
    }

    // 2. 蓬松雪雾冲击云团（2~3 团自撞击点向外舒展消散）
    for (let k = 0; k < 3; k++) {
      this.shatterImpactClouds.push({
        x: impactX + (k - 1) * baseR * 0.65,
        y: impactY - 4 - Math.random() * 8,
        r: baseR * 0.42,
        maxR: baseR * (1.55 + Math.random() * 0.65),
        life: 0,
        maxLife: 0.72 + Math.random() * 0.28,
      });
    }

    // 3. 雪人原配饰脱离飞散残件（帽子/围巾/胡萝卜鼻/左右树枝臂/手持物）
    const pushPiece = (piece: Omit<ShatterAccessoryPiece, 'life' | 'maxLife'>) => {
      this.shatterAccessories.push({
        ...piece,
        life: 0,
        maxLife: 1.35 + Math.random() * 0.45,
      });
    };
    const scale = clamp(baseR / 22, 0.72, 1.25);

    if (rt.data.hat && rt.data.hat !== 'none') {
      pushPiece({
        kind: 'hat',
        x: impactX + (Math.random() - 0.5) * 10,
        y: impactY - totalH * 0.72,
        vx: (Math.random() - 0.5) * 170,
        vy: -165 - Math.random() * 75,
        angle: (Math.random() - 0.5) * 0.6,
        spin: (Math.random() > 0.5 ? 1 : -1) * (4.5 + Math.random() * 4.5),
        scale,
        color: rt.dna.hatPrimaryColor,
        accentColor: rt.dna.hatAccentColor,
        hat: rt.data.hat,
      });
    }

    pushPiece({
      kind: 'scarf',
      x: impactX + (Math.random() - 0.5) * 12,
      y: impactY - totalH * 0.5,
      vx: (Math.random() - 0.5) * 190,
      vy: -125 - Math.random() * 65,
      angle: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 7.5,
      scale,
      color: rt.data.scarfColor,
      accentColor: rt.dna.scarfAccentColor,
    });

    pushPiece({
      kind: 'carrot',
      x: impactX + rt.dna.noseDir * 6,
      y: impactY - totalH * 0.64,
      vx: rt.dna.noseDir * (95 + Math.random() * 90),
      vy: -145 - Math.random() * 60,
      angle: 0,
      spin: rt.dna.noseDir * (7 + Math.random() * 5),
      scale,
      color: '#ff7a29',
      accentColor: '#d95314',
    });

    if (rt.data.leftArm && rt.data.leftArm !== 'none') {
      pushPiece({
        kind: 'branch',
        x: impactX - baseR * 0.7,
        y: impactY - totalH * 0.45,
        vx: -90 - Math.random() * 95,
        vy: -135 - Math.random() * 60,
        angle: -0.4,
        spin: -(4.5 + Math.random() * 4),
        scale,
        color: '#6b4226',
        accentColor: '#3b7a57',
        branchStyle: rt.data.leftArm,
      });
    }
    if (rt.data.rightArm && rt.data.rightArm !== 'none') {
      pushPiece({
        kind: 'branch',
        x: impactX + baseR * 0.7,
        y: impactY - totalH * 0.45,
        vx: 90 + Math.random() * 95,
        vy: -135 - Math.random() * 60,
        angle: 0.4,
        spin: 4.5 + Math.random() * 4,
        scale,
        color: '#6b4226',
        accentColor: '#3b7a57',
        branchStyle: rt.data.rightArm,
      });
    }
    if (rt.data.prop && rt.data.prop !== 'none') {
      pushPiece({
        kind: 'prop',
        x: impactX + baseR * 0.55,
        y: impactY - totalH * 0.36,
        vx: (Math.random() > 0.5 ? 1 : -1) * (85 + Math.random() * 85),
        vy: -155 - Math.random() * 60,
        angle: 0,
        spin: (Math.random() - 0.5) * 8.5,
        scale,
        color: '#e63946',
        accentColor: '#ffe082',
        prop: rt.data.prop,
      });
    }
    if (this.shatterAccessories.length > 48) {
      this.shatterAccessories.splice(0, this.shatterAccessories.length - 48);
    }

    // 4. 在撞击点向 heightmap 回填真实雪堆体积（形成可爱的摔碎雪堆）
    const refillVolume = clamp(baseR * 0.55, 8, 22);
    heightmap.depositChunk(impactX, refillVolume, rt.vx * 0.2);
    heightmap.depositChunk(impactX - baseR * 0.55, refillVolume * 0.45, -24);
    heightmap.depositChunk(impactX + baseR * 0.55, refillVolume * 0.45, 24);

    const extSound = sound as ExtendedSoundLike | undefined;
    if (typeof extSound?.playSnowShatter === 'function') {
      extSound.playSnowShatter(0.9);
    } else {
      sound?.playSnowmanPop();
    }
    onSparkle?.(impactX, impactY - 8);
  }

  private updateShatterEffects(
    safeDt: number,
    heightmap: SnowHeightmap | undefined,
    obstacles: ObstacleRect[]
  ): void {
    for (let i = this.shatterImpactClouds.length - 1; i >= 0; i--) {
      const cl = this.shatterImpactClouds[i];
      cl.life += safeDt;
      const p = clamp(cl.life / cl.maxLife, 0, 1);
      cl.r = cl.maxR * (0.28 + 0.72 * (1 - Math.pow(1 - p, 2.4)));
      cl.y -= 14 * safeDt * (1 - p);
      if (cl.life >= cl.maxLife) {
        this.shatterImpactClouds.splice(i, 1);
      }
    }

    for (let i = this.shatterAccessories.length - 1; i >= 0; i--) {
      const a = this.shatterAccessories[i];
      a.life += safeDt;
      a.vy = Math.min(720, a.vy + GRAVITY * 0.85 * safeDt);
      a.x = clamp(a.x + a.vx * safeDt, 12, this.width - 12);
      a.y += a.vy * safeDt;
      a.angle += a.spin * safeDt;

      if (heightmap) {
        let surfY = heightmap.getSurfaceY(a.x) - 2;
        for (const obs of obstacles) {
          if (obs.kind !== 'window') continue;
          if (a.x >= obs.x + 6 && a.x <= obs.x + obs.width - 6 && a.y <= obs.y + 10) {
            surfY = Math.min(surfY, obs.y - 2);
          }
        }
        if (a.y >= surfY) {
          a.y = surfY;
          if (Math.abs(a.vy) > 75) {
            a.vy = -a.vy * 0.34;
            a.vx *= 0.66;
            a.spin *= 0.62;
          } else {
            a.vy = 0;
            a.vx *= Math.pow(0.06, safeDt);
            a.spin *= Math.pow(0.06, safeDt);
          }
        }
      }

      if (a.life >= a.maxLife) {
        this.shatterAccessories.splice(i, 1);
      }
    }
  }

  private renderShatterEffects(ctx: CanvasRenderingContext2D): void {
    if (this.shatterImpactClouds.length === 0 && this.shatterAccessories.length === 0) return;

    ctx.save();
    // 1. 蓬松雪雾冲击云团
    for (const cl of this.shatterImpactClouds) {
      const p = clamp(cl.life / cl.maxLife, 0, 1);
      const alpha = (1 - p) * (1 - p) * 0.62;
      const g = ctx.createRadialGradient(cl.x, cl.y, 1, cl.x, cl.y, Math.max(4, cl.r));
      g.addColorStop(0, `rgba(255, 252, 245, ${alpha})`);
      g.addColorStop(0.55, `rgba(218, 236, 252, ${alpha * 0.58})`);
      g.addColorStop(1, 'rgba(170, 204, 238, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cl.x, cl.y, cl.r * 1.25, cl.r * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. 飞散旋转的帽子、围巾、胡萝卜鼻、树枝手臂与手持物残件
    for (const a of this.shatterAccessories) {
      const p = clamp(a.life / a.maxLife, 0, 1);
      const alpha = p > 0.65 ? clamp(1 - (p - 0.65) / 0.35, 0, 1) : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(a.x, a.y);
      ctx.rotate(a.angle);
      ctx.scale(a.scale, a.scale);

      if (a.kind === 'carrot') {
        ctx.fillStyle = a.color;
        ctx.beginPath();
        ctx.moveTo(-6, -2.6);
        ctx.lineTo(10, 0);
        ctx.lineTo(-6, 2.6);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = a.accentColor;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(-2, -1.7);
        ctx.lineTo(-2, 1.7);
        ctx.moveTo(2.5, -1.1);
        ctx.lineTo(2.5, 1.1);
        ctx.stroke();
      } else if (a.kind === 'scarf') {
        ctx.fillStyle = a.color;
        ctx.beginPath();
        ctx.roundRect(-13, -3.5, 26, 7, 3.5);
        ctx.fill();
        ctx.fillStyle = a.accentColor;
        ctx.fillRect(-7, -3.5, 3, 7);
        ctx.fillRect(4, -3.5, 3, 7);
      } else if (a.kind === 'hat') {
        ctx.fillStyle = a.color;
        ctx.beginPath();
        ctx.roundRect(-10, -8, 20, 12, 5);
        ctx.fill();
        ctx.fillStyle = a.accentColor;
        ctx.beginPath();
        ctx.roundRect(-13, 2, 26, 4.5, 2.2);
        ctx.fill();
        ctx.fillStyle = '#fff9ee';
        ctx.beginPath();
        ctx.arc(0, -10, 3.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (a.kind === 'branch') {
        ctx.strokeStyle = a.color;
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-13, 0);
        ctx.lineTo(13, 0);
        ctx.moveTo(3, 0);
        ctx.lineTo(9, -6);
        ctx.moveTo(-2, 0);
        ctx.lineTo(4, 5.5);
        ctx.stroke();
        if (a.branchStyle === 'pine-berry') {
          ctx.fillStyle = '#d62828';
          ctx.beginPath();
          ctx.arc(9, -6, 2.1, 0, Math.PI * 2);
          ctx.arc(5, -4, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (a.kind === 'prop') {
        ctx.strokeStyle = a.color;
        ctx.lineWidth = 2.8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, 9);
        ctx.lineTo(0, -6);
        ctx.arc(3.5, -6, 3.5, Math.PI, 0, false);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private getLooseContour(seed: number, isBase: boolean): OrganicContourDNA {
    const key = (seed ^ (isBase ? 0x55aa : 0)) >>> 0;
    const cached = this.looseContourCache.get(key);
    if (cached) return cached;
    const rand = createRng(key || 777);
    const contour = buildOrganicContour(
      rand,
      isBase ? 1.08 : 1.03,
      isBase ? 0.92 : 0.96,
      0.052,
      isBase
    );
    if (this.looseContourCache.size > 48) {
      const first = this.looseContourCache.keys().next().value;
      if (first !== undefined) this.looseContourCache.delete(first);
    }
    this.looseContourCache.set(key, contour);
    return contour;
  }

  private getCachedGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    if (this.grainPatternCache.has(ctx)) {
      return this.grainPatternCache.get(ctx) ?? null;
    }
    const grain = getSnowGrainCanvas();
    const pat =
      grain && typeof ctx.createPattern === 'function' ? ctx.createPattern(grain, 'repeat') : null;
    this.grainPatternCache.set(ctx, pat);
    return pat;
  }

  /**
   * SnowTale 同款高明度纯白奶油雪球着色（与 SnowHeightmap / SnowPhysicsSystem 100% 材质统一）：
   * - 纯白受光面（#ffffff → #fbfdff → #f0f7ff）+ 柔淡冰蓝底缘阴影（#d3e6fa → #b7d3f2）
   * - 彻底告别灰暗浑浊色感与重暗噪点，保留柔细轻盈晶莹微闪与柔和冰蓝接触影
   */
  private drawOrganicSnowball(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    contour: OrganicContourDNA,
    rollAngle: number,
    timeSec: number,
    lightDirX: number,
    drawBaseAO: boolean,
    slopeAngle: number
  ): void {
    const lighting = getSharedSceneLighting();
    const effLightDir = clamp(lightDirX * 0.55 + lighting.keyLightDirX * 0.45, -0.46, 0.46);
    const warmWash = clamp(
      lighting.warmLightIntensity * lighting.liveFlicker * 0.16 + lighting.userWarmthBoost * 0.08,
      0.06,
      0.22
    );

    ctx.save();
    ctx.translate(cx, cy);

    // 1. 2.5D 双层真实雪面接触阴影（外层清透冰蓝环境影 + 紧贴底部的深色雪窝接触 AO 核心，彻底消除飘浮贴纸感）
    if (drawBaseAO) {
      ctx.save();
      ctx.translate(0, r * contour.scaleY * 0.86);
      ctx.rotate(slopeAngle * 0.35);
      const aoOuterR = r * contour.scaleX * 1.32;
      const aoOuter = ctx.createRadialGradient(0, 0.6, 1, 0, 0.6, aoOuterR);
      aoOuter.addColorStop(0, 'rgba(94, 136, 188, 0.34)');
      aoOuter.addColorStop(0.55, 'rgba(138, 178, 222, 0.16)');
      aoOuter.addColorStop(1, 'rgba(183, 211, 242, 0)');
      ctx.fillStyle = aoOuter;
      ctx.beginPath();
      ctx.ellipse(0, 0.9, aoOuterR, Math.max(4.8, r * 0.3), 0, 0, Math.PI * 2);
      ctx.fill();

      // 高密度紧贴脚底的接触 AO 核（微缩手办级落地实感）
      const aoCoreR = r * contour.scaleX * 0.84;
      const aoCore = ctx.createRadialGradient(0, 0, 0.5, 0, 0, aoCoreR);
      aoCore.addColorStop(0, 'rgba(38, 62, 102, 0.42)');
      aoCore.addColorStop(0.62, 'rgba(98, 140, 190, 0.20)');
      aoCore.addColorStop(1, 'rgba(183, 211, 242, 0)');
      ctx.fillStyle = aoCore;
      ctx.beginPath();
      ctx.ellipse(0, -0.1, aoCoreR, Math.max(2.9, r * 0.17), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. 纯白蓬松奶油手搓有机雪球主体（高明度纯白受光面 + 双源微光 + 淡冰蓝柔影，与雪层 100% 色系统一）
    ctx.save();
    if (rollAngle !== 0) {
      ctx.rotate(rollAngle);
    }
    traceOrganicBallPath(ctx, r, contour);

    const lx = r * effLightDir;
    const ly = -r * 0.38;
    const grad = ctx.createRadialGradient(lx, ly, r * 0.06, -lx * 0.22, r * 0.16, r * 1.28);
    grad.addColorStop(0.0, '#ffffff');
    grad.addColorStop(0.36, '#fbfdff');
    grad.addColorStop(0.66, '#f0f7ff');
    grad.addColorStop(0.86, '#cfe3f8');
    grad.addColorStop(0.95, '#b7d3f2');
    grad.addColorStop(1.0, '#cce3fa');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.clip();

    // 顶部柔和纯白蓬松高光面（增强立体洁白奶油球质感）
    const topGlow = ctx.createRadialGradient(lx * 0.9, -r * 0.42, r * 0.04, lx * 0.7, -r * 0.32, r * 0.92);
    topGlow.addColorStop(0, 'rgba(255, 255, 255, 0.86)');
    topGlow.addColorStop(0.55, 'rgba(255, 255, 255, 0.24)');
    topGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = topGlow;
    ctx.fillRect(-r * 1.4, -r * 1.4, r * 2.8, r * 2.8);

    // 极克制的双源侧向暖金受光微晕（保留纯白洁净质感，赋予微缩手办立体温润感）
    const warmKey = ctx.createRadialGradient(
      lx * 1.15,
      -r * 0.32,
      r * 0.06,
      lx * 0.85,
      -r * 0.2,
      r * 0.95
    );
    warmKey.addColorStop(0, `rgba(255, 242, 214, ${warmWash.toFixed(3)})`);
    warmKey.addColorStop(0.6, `rgba(255, 245, 224, ${(warmWash * 0.35).toFixed(3)})`);
    warmKey.addColorStop(1, 'rgba(255, 245, 224, 0)');
    ctx.fillStyle = warmKey;
    ctx.fillRect(-r * 1.4, -r * 1.4, r * 2.8, r * 2.8);

    // 底部柔和淡冰蓝次表面过渡（保持洁白干净、零发灰发脏）
    const sssGrad = ctx.createRadialGradient(-lx * 1.2, r * 0.36, r * 0.06, -lx * 0.8, r * 0.34, r * 0.96);
    sssGrad.addColorStop(0, 'rgba(176, 206, 240, 0.32)');
    sssGrad.addColorStop(0.6, 'rgba(207, 227, 248, 0.12)');
    sssGrad.addColorStop(1, 'rgba(207, 227, 248, 0)');
    ctx.fillStyle = sssGrad;
    ctx.fillRect(-r * 1.4, -r * 1.4, r * 2.8, r * 2.8);

    // 背光侧柔和冷冰蓝 Rim Light 轮廓反光（强化球面圆润立体感）
    const rimSide = effLightDir >= 0 ? -1 : 1;
    const rimBounce = ctx.createRadialGradient(
      rimSide * r * 0.88,
      -r * 0.08,
      r * 0.05,
      rimSide * r * 0.72,
      0,
      r * 0.62
    );
    rimBounce.addColorStop(0, 'rgba(224, 243, 255, 0.44)');
    rimBounce.addColorStop(0.6, 'rgba(205, 232, 255, 0.14)');
    rimBounce.addColorStop(1, 'rgba(205, 232, 255, 0)');
    ctx.fillStyle = rimBounce;
    ctx.fillRect(-r * 1.4, -r * 1.4, r * 2.8, r * 2.8);

    // 极轻盈细腻粉雪微晶纹理（低透明度保通透，彻底去除重暗噪点！）
    const pat = this.getCachedGrainPattern(ctx) ?? getPackedSnowGrainPattern(ctx);
    if (pat) {
      ctx.save();
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = pat;
      ctx.fillRect(-r * 1.35, -r * 1.35, r * 2.7, r * 2.7);
      ctx.restore();
    }

    // 极轻微手拍粉雪小凹点（浅冰蓝+纯白微高光，干净通透）
    const dimpleCount = Math.min(5, Math.max(2, Math.round(r / 5.5)));
    for (let d = 0; d < dimpleCount; d++) {
      const dAng = (d / dimpleCount) * Math.PI * 2 + contour.radii[d % contour.radii.length] * 4.3;
      const dRad = r * (0.3 + ((d * 37) % 10) * 0.04);
      const dx = Math.cos(dAng) * dRad * contour.scaleX;
      const dy = Math.sin(dAng) * dRad * contour.scaleY;
      const dr = Math.max(1.2, r * (0.065 + ((d * 19) % 4) * 0.015));
      ctx.fillStyle = 'rgba(183, 211, 242, 0.22)';
      ctx.beginPath();
      ctx.ellipse(dx + 0.4, dy + 0.6, dr * 1.1, dr * 0.8, dAng * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.beginPath();
      ctx.ellipse(dx - 0.4, dy - 0.4, dr * 0.8, dr * 0.6, dAng * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }

    if (rollAngle !== 0) {
      ctx.fillStyle = 'rgba(176, 208, 240, 0.32)';
      ctx.beginPath();
      ctx.arc(r * 0.3, -r * 0.12, r * 0.12, 0, Math.PI * 2);
      ctx.arc(-r * 0.24, r * 0.26, r * 0.09, 0, Math.PI * 2);
      ctx.fill();
    }

    // 细腻纯白与冰蓝十字微闪星芒
    for (const sp of contour.sparkles) {
      const tw = 0.5 + 0.5 * Math.sin(timeSec * sp.freq + sp.phase);
      if (tw > 0.52) {
        const a = (tw - 0.52) / 0.48;
        const sx = sp.nx * r * contour.scaleX;
        const sy = sp.ny * r * contour.scaleY;
        const sr = sp.size * (0.9 + 0.35 * a);
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.92 * a).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
        if (a > 0.6 && r >= 13) {
          ctx.strokeStyle = `rgba(218, 238, 255, ${(0.68 * a).toFixed(3)})`;
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.moveTo(sx - sr * 2.2, sy);
          ctx.lineTo(sx + sr * 2.2, sy);
          ctx.moveTo(sx, sy - sr * 2.2);
          ctx.lineTo(sx, sy + sr * 2.2);
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // 3. 洁白蓬松微边 + 柔和浅冰蓝轮廓线（让纯白雪人站在纯白雪枕上依然清晰立体！）
    ctx.save();
    if (rollAngle !== 0) ctx.rotate(rollAngle);
    const crumbCount = contour.radii.length;
    for (let i = 0; i < crumbCount; i++) {
      const theta = (i / crumbCount) * Math.PI * 2 + 0.16;
      const rad = r * contour.radii[i];
      const ex = Math.cos(theta) * rad * contour.scaleX;
      const ey = Math.sin(theta) * rad * contour.scaleY;
      const crumbR = Math.max(0.85, r * (0.04 + (i % 3) * 0.012));
      const litSide = Math.sin(theta) < 0.25;
      ctx.fillStyle = litSide ? 'rgba(255, 255, 255, 0.88)' : 'rgba(205, 227, 248, 0.76)';
      ctx.beginPath();
      ctx.ellipse(ex, ey, crumbR * 1.28, crumbR * 0.88, theta + Math.PI * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }

    traceOrganicBallPath(ctx, r, contour);
    const rimGrad = ctx.createLinearGradient(-r, -r, r, r);
    rimGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.86)');
    rimGrad.addColorStop(0.45, 'rgba(188, 218, 246, 0.62)');
    rimGrad.addColorStop(1.0, 'rgba(150, 188, 228, 0.68)');
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = 1.05;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  /** 渲染地面/窗顶停留、空中飘落及玩家手里抓起的手绘小树枝（支持按层过滤防双绘） */
  private drawSingleFallenBranch(
    ctx: CanvasRenderingContext2D,
    br: FallenBranch,
    timeSec: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[]
  ): void {
    const pos = this.resolveBranchPosition(br, heightmap, obstacles);
    const isHovered = this.hoveredBranchId === br.id && !this.draggingBranchId;
    const isDragged = this.draggingBranchId === br.id;
    const shimmer = 0.55 + 0.45 * Math.sin(timeSec * 2.6 + br.glowPhase);

    ctx.save();
    ctx.translate(pos.x, pos.y);

    if (br.state === 'grounded') {
      ctx.fillStyle = 'rgba(20, 18, 28, 0.36)';
      ctx.beginPath();
      ctx.ellipse(0, 4, br.length * 0.48, 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
      drawOpticalGlow(
        ctx,
        0,
        0,
        isHovered ? 30 : 18,
        isHovered ? '#ffe28a' : '#ffcf70',
        isHovered ? 0.65 : 0.24 * shimmer,
        isHovered
      );
    } else if (isDragged || br.state === 'flying') {
      drawOpticalGlow(ctx, 0, 0, 26, '#ffe599', 0.48, false);
    }

    ctx.rotate(br.angle);
    if (isHovered || isDragged) {
      ctx.scale(1.16, 1.16);
    }
    this.drawBranchGlyph(ctx, br.style, br.length, 1);
    ctx.restore();

    if (isHovered) {
      ctx.save();
      ctx.font = '11px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      const tip =
        this.items.length > 0
          ? `🌿 拖给雪人做手臂（双击自动飞装）`
          : `🌿 ${BRANCH_STYLE_LABEL[br.style]}（堆好雪人后拖去装手臂）`;
      const tw = ctx.measureText(tip).width + 16;
      ctx.fillStyle = 'rgba(14, 22, 30, 0.84)';
      ctx.strokeStyle = 'rgba(255, 220, 145, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(pos.x - tw * 0.5, pos.y - 34, tw, 22, 11);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff3d4';
      ctx.fillText(tip, pos.x, pos.y - 19);
      ctx.restore();
    }
  }

  private renderFallenBranches(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    heightmap: SnowHeightmap,
    obstacles: ObstacleRect[],
    layer?: 'ground' | 'window'
  ): void {
    for (const br of this.branches) {
      if (layer) {
        const brLayer: 'ground' | 'window' =
          br.state === 'grounded' && br.anchorMode === 'window' ? 'window' : 'ground';
        if (brLayer !== layer) continue;
      }
      this.drawSingleFallenBranch(ctx, br, timeSec, heightmap, obstacles);
    }
  }

  /** 手绘游戏插画风 3 种树枝造型（可躺卧在雪地，也可装到雪人左/右肩做灵动手臂！） */
  private drawBranchGlyph(
    ctx: CanvasRenderingContext2D,
    style: BranchStyle,
    length: number,
    side: 1 | -1
  ): void {
    const half = length * 0.5;
    ctx.save();
    ctx.scale(side, 1);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 柔和体积木质渐层（去除生硬深黑描边，改用暗部暖褐影 + 顶缘冷月微霜）
    const barkGrad = ctx.createLinearGradient(0, -5, 0, 5);
    barkGrad.addColorStop(0, '#85593a');
    barkGrad.addColorStop(0.55, '#5b3923');
    barkGrad.addColorStop(1, '#3b2416');
    // 粗糙风化枯木树皮纵裂肌理与木节疙瘩（告别光滑渐变细线条！）
    const barkPat = getWeatheredBarkPattern(ctx);
    ctx.strokeStyle = barkPat || barkGrad;
    ctx.lineWidth = 3.7;
    ctx.beginPath();
    ctx.moveTo(-half, 2);
    ctx.quadraticCurveTo(0, -3.5, half, -2);
    ctx.stroke();

    // 真实树皮基础色 + 暗褐纵裂刻痕 + 突起木节
    ctx.strokeStyle = barkGrad;
    ctx.globalAlpha = 0.86;
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.strokeStyle = 'rgba(26, 14, 7, 0.58)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(-half * 0.72, 1.8);
    ctx.lineTo(-half * 0.18, -1.6);
    ctx.moveTo(-half * 0.04, -2.5);
    ctx.lineTo(half * 0.42, -1.2);
    ctx.stroke();

    ctx.fillStyle = '#472a18';
    ctx.beginPath();
    ctx.ellipse(-half * 0.22, -2.8, 2.2, 1.25, -0.2, 0, Math.PI * 2);
    ctx.ellipse(half * 0.24, -1.0, 1.9, 1.1, 0.25, 0, Math.PI * 2);
    ctx.fill();

    // 顶缘冷月附霜与微暖环境反光
    ctx.strokeStyle = 'rgba(232, 242, 255, 0.56)';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(-half * 0.65, 0.2);
    ctx.quadraticCurveTo(0, -4.5, half * 0.68, -3.1);
    ctx.stroke();

    if (style === 'twig') {
      ctx.strokeStyle = '#5c3721';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(half * 0.25, -2.5);
      ctx.lineTo(half * 0.72, -11);
      ctx.moveTo(half * 0.48, -2);
      ctx.lineTo(half * 0.96, -8.5);
      ctx.moveTo(half * 0.45, -1.8);
      ctx.lineTo(half * 0.85, 5.5);
      ctx.stroke();
    } else if (style === 'pine-berry') {
      ctx.strokeStyle = '#1e5638';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 6; i++) {
        const bx = -half * 0.1 + i * (half * 0.19);
        const by = -2.2;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + 5, by - 8.5);
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + 5.5, by + 7.5);
        ctx.stroke();
      }
      ctx.strokeStyle = '#2f7a4d';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 5; i++) {
        const bx = half * 0.05 + i * (half * 0.18);
        ctx.beginPath();
        ctx.moveTo(bx, -2.4);
        ctx.lineTo(bx + 6.5, -6.5);
        ctx.stroke();
      }
      ctx.fillStyle = '#e63946';
      ctx.beginPath();
      ctx.arc(half * 0.52, -4.5, 2.8, 0, Math.PI * 2);
      ctx.arc(half * 0.72, -1.5, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 245, 235, 0.78)';
      ctx.beginPath();
      ctx.arc(half * 0.48, -5.2, 0.9, 0, Math.PI * 2);
      ctx.arc(half * 0.68, -2.1, 0.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#633c24';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(half * 0.12, -2.5);
      ctx.quadraticCurveTo(half * 0.55, -13, half * 0.94, -10.5);
      ctx.moveTo(half * 0.36, -2);
      ctx.quadraticCurveTo(half * 0.72, 2, half * 0.95, 7.5);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 248, 238, 0.88)';
      ctx.beginPath();
      ctx.ellipse(half * 0.45, -7.8, 4.2, 2.0, -0.35, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawCompleteSnowman(
    ctx: CanvasRenderingContext2D,
    rt: SnowmanRuntime,
    cx: number,
    groundY: number,
    breathe: number,
    timeSec: number,
    selected: boolean
  ): void {
    const { hat, scarfColor, expression, prop } = rt.data;
    const dna = rt.dna;
    const m = this.getSnowmanMetrics(rt.data, dna);
    const leftArm = rt.data.leftArm ?? 'twig';
    const rightArm = rt.data.rightArm ?? 'twig';

    // 边缘濒危稳固态时加入一丝紧张俏皮的微颤
    const nervousJitter =
      rt.physState === 'grounded' && rt.stability === 'precarious'
        ? Math.sin(timeSec * 14 + dna.seed) * 0.025
        : 0;

    const walkHop =
      rt.physState === 'grounded' && (rt.aiState === 'walk' || rt.aiState === 'roll-snowball')
        ? -Math.abs(Math.sin(rt.aiWalkPhase)) * 4.5
        : 0;
    const walkSway =
      rt.physState === 'grounded' && (rt.aiState === 'walk' || rt.aiState === 'roll-snowball')
        ? Math.sin(rt.aiWalkPhase) * 0.075
        : rt.hitReactTimer > 0
          ? Math.sin(rt.hitReactTimer * 30) * 0.14
          : 0;

    let bodyAngle = rt.restTilt + rt.wobble + nervousJitter + walkSway;
    if (rt.physState === 'dragging') {
      bodyAngle = rt.dragSwing + dna.naturalLean * 0.5;
    } else if (rt.physState === 'tipping') {
      bodyAngle = rt.tipAngle;
    } else if (rt.physState === 'tumbling') {
      bodyAngle = rt.tumbleAngle;
    } else if (rt.aiState === 'plow-jump') {
      bodyAngle = rt.plowJumpAngle;
    } else if (rt.aiState === 'plow-pushed') {
      bodyAngle = rt.restTilt * 0.35 + rt.plowPushTilt;
    }

    // 被铲雪车雪浪托举/抛物线脱身时在下方底雪绘制柔和随高度淡化的接触影
    if (rt.aiState === 'plow-pushed' && rt.plowPushLiftY > 1.5) {
      const fade = clamp(1 - rt.plowPushLiftY / 56, 0.16, 0.85);
      ctx.save();
      ctx.fillStyle = `rgba(116, 156, 202, ${(0.32 * fade).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(
        cx,
        rt.plowPushBaseGroundY + 1,
        m.br * (0.92 - (1 - fade) * 0.25),
        Math.max(3.2, m.br * 0.22 * fade),
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();
    }

    const scaleX = 1 + breathe + rt.squash * 0.62;
    const scaleY = 1 - breathe - rt.squash * 0.52;

    ctx.save();
    ctx.translate(cx, groundY + rt.bounceY + walkHop);
    if (rt.physState === 'tumbling' || rt.aiState === 'plow-jump') {
      // 翻滚下落或越过铲雪车欢快小空翻时绕雪人重心旋转
      ctx.translate(0, -m.totalH * 0.42);
      ctx.rotate(bodyAngle);
      ctx.translate(0, m.totalH * 0.42);
    } else {
      ctx.rotate(bodyAngle);
    }
    ctx.scale(scaleX, scaleY);

    // 选中雪人不再绘制虚线椭圆轮廓框，保持干净纯粹的画面观感
    void selected;

    // 1. 灵动可装配的手绘树枝左右手臂（刚装上、点击弹跳或倾倒失衡时自然挥舞！）
    const boost = this.armWaveBoost.get(rt.data.id) ?? 0;
    const panicWave = rt.physState === 'tipping' || rt.physState === 'tumbling' ? 0.34 : 0;
    const waveAmp = panicWave > 0 ? panicWave : boost > 0 ? 0.28 : 0.055;
    const waveFreq = panicWave > 0 ? 15 : boost > 0 ? 11.5 : 2.2;
    const armLen = Math.max(22, m.torsoR * 1.42);

    if (leftArm !== 'none') {
      ctx.save();
      ctx.translate(m.torsoCx - m.torsoR * 0.78 * dna.midContour.scaleX, m.torsoCy - m.torsoR * 0.14);
      ctx.rotate(dna.leftArmBaseAngle + Math.sin(timeSec * waveFreq + dna.breathePhase) * waveAmp);
      ctx.translate(-armLen * 0.44, 0);
      this.drawBranchGlyph(ctx, leftArm, armLen, -1);
      ctx.restore();
    }

    if (rightArm !== 'none') {
      const rightShoulderX = m.torsoCx + m.torsoR * 0.78 * dna.midContour.scaleX;
      const rightShoulderY = m.torsoCy - m.torsoR * 0.14;
      const rightAngle =
        dna.rightArmBaseAngle - Math.sin(timeSec * waveFreq + dna.breathePhase + 0.8) * waveAmp;
      ctx.save();
      ctx.translate(rightShoulderX, rightShoulderY);
      ctx.rotate(rightAngle);
      ctx.translate(armLen * 0.44, 0);
      this.drawBranchGlyph(ctx, rightArm, armLen, 1);
      ctx.restore();

      // 道具精确握持在右手树枝末端，随雪人挥手与呼吸自然微摆！
      const handX = rightShoulderX + Math.cos(rightAngle) * (armLen * 0.84) + Math.sin(rightAngle) * 2;
      const handY = rightShoulderY + Math.sin(rightAngle) * (armLen * 0.84) - Math.cos(rightAngle) * 2;
      this.drawProp(ctx, prop, handX, handY, timeSec, m.scale);
    }

    // 2. 手搓有机雪球叠层 + 球间真实冷蓝接触阴影
    const showGroundedAO =
      rt.physState === 'grounded' && (rt.aiState !== 'plow-pushed' || rt.plowPushLiftY < 2);
    this.drawOrganicSnowball(
      ctx,
      0,
      m.baseCy,
      m.br,
      dna.baseContour,
      0,
      timeSec,
      dna.lightDirX,
      showGroundedAO,
      rt.groundSlope - bodyAngle
    );

    // 底部与纯白雪毯柔和衔接的奶油白雪窝唇缘
    if (showGroundedAO && rt.data.anchorMode === 'ground') {
      ctx.save();
      const lipW = m.br * dna.baseContour.scaleX * 0.94;
      const lipGrad = ctx.createLinearGradient(0, -m.br * 0.26, 0, 5.5);
      lipGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
      lipGrad.addColorStop(0.52, 'rgba(244, 249, 255, 0.58)');
      lipGrad.addColorStop(1, 'rgba(196, 220, 246, 0.54)');
      ctx.fillStyle = lipGrad;
      ctx.beginPath();
      ctx.ellipse(0, -0.5, lipW, Math.max(4, m.br * 0.19), 0, 0, Math.PI);
      ctx.fill();
      ctx.restore();
    }

    if (m.is3) {
      // 2.5D 双层球间雪窝咬合 AO（外层柔冰蓝 + 接缝高密度接触影，凸显雪球叠压立体厚度）
      ctx.save();
      const midAoY = m.torsoCy + m.mr * dna.midContour.scaleY * 0.72;
      const midAoRx = m.mr * dna.midContour.scaleX * 0.92;
      const midAo = ctx.createRadialGradient(m.torsoCx, midAoY, 1, m.torsoCx, midAoY, midAoRx);
      midAo.addColorStop(0, 'rgba(64, 100, 148, 0.36)');
      midAo.addColorStop(0.45, 'rgba(118, 158, 206, 0.22)');
      midAo.addColorStop(0.78, 'rgba(168, 200, 236, 0.08)');
      midAo.addColorStop(1, 'rgba(207, 227, 248, 0)');
      ctx.fillStyle = midAo;
      ctx.beginPath();
      ctx.ellipse(m.torsoCx, midAoY + 0.5, midAoRx, Math.max(4.0, m.mr * 0.27), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      this.drawOrganicSnowball(
        ctx,
        m.torsoCx,
        m.torsoCy,
        m.mr,
        dna.midContour,
        0,
        timeSec,
        dna.lightDirX,
        false,
        0
      );
    }

    // 3. 个性化胸口纽扣（煤球 / 迷你松果 / 暖木纽扣）
    this.drawButtons(ctx, dna, m.torsoCx, m.torsoCy, m.torsoR);

    // 4. 头部与躯干之间的双层立体咬合雪窝 AO + 围巾下方胸口投影
    const neckY = m.headCy + m.hr * dna.headContour.scaleY * 0.78;
    ctx.save();
    const neckAoRx = m.hr * 1.02;
    const neckAo = ctx.createRadialGradient(m.headCx, neckY + 2.5, 1, m.headCx, neckY + 2.5, neckAoRx);
    neckAo.addColorStop(0, 'rgba(54, 88, 136, 0.36)');
    neckAo.addColorStop(0.48, 'rgba(116, 156, 204, 0.20)');
    neckAo.addColorStop(1, 'rgba(207, 227, 248, 0)');
    ctx.fillStyle = neckAo;
    ctx.beginPath();
    ctx.ellipse(m.headCx, neckY + 2.8, neckAoRx, Math.max(3.6, m.hr * 0.28), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 打雪仗蓄力时手边捧起一颗洁白雪球
    if (rt.aiState === 'snowball-fight' && rt.aiWindup > 0.05) {
      const sx = m.torsoCx + rt.aiFacing * (m.torsoR * 1.1 - rt.aiWindup * 5);
      const sy = m.torsoCy - rt.aiWindup * 7;
      this.drawLiveSnowballOrb(ctx, sx, sy, 4.6);
    }

    // 5. 独立微歪头的有机雪人头部 + 五官 + 帽檐额头立体投影 + 立体帽饰
    const liveHeadTilt =
      dna.headTilt + Math.sin(timeSec * (dna.breatheFreq * 0.72) + dna.breathePhase) * 0.032;
    ctx.save();
    ctx.translate(m.headCx, m.headCy);
    ctx.rotate(liveHeadTilt);

    this.drawOrganicSnowball(ctx, 0, 0, m.hr, dna.headContour, 0, timeSec, dna.lightDirX, false, 0);

    // 帽檐/针织帽压在额头上的柔和 2.5D 立体投影（让帽子自然扣在雪球头上）
    if (hat !== 'none' && hat !== 'earmuffs') {
      ctx.save();
      const brimY = -m.hr * dna.headContour.scaleY * 0.66;
      const brimShadow = ctx.createRadialGradient(0, brimY, 1, 0, brimY + 1, m.hr * 0.92);
      brimShadow.addColorStop(0, 'rgba(52, 84, 132, 0.28)');
      brimShadow.addColorStop(0.65, 'rgba(98, 138, 188, 0.12)');
      brimShadow.addColorStop(1, 'rgba(183, 211, 242, 0)');
      ctx.fillStyle = brimShadow;
      ctx.beginPath();
      ctx.ellipse(0, brimY + 1.5, m.hr * 0.88, Math.max(2.6, m.hr * 0.24), dna.hatTilt * 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    this.drawFace(ctx, rt, m.hr);
    this.drawHat(ctx, hat, dna, 0, -m.hr * dna.headContour.scaleY * 0.82, m.hr, timeSec, rt.wobble);
    ctx.restore();

    // 围巾画在头颈衔接处最前面，包覆自然无接缝穿帮！
    this.drawScarf(ctx, scarfColor, dna, m.headCx, neckY, m.hr, m.torsoR, timeSec, rt.scarfFlutter);

    // 若持有暖灯笼，为雪人右侧雪面叠加一点柔和的暖金环境反光
    if (rightArm !== 'none' && prop === 'lantern') {
      const flicker = 0.82 + 0.18 * Math.sin(timeSec * 8.5 + dna.seed);
      drawOpticalGlow(
        ctx,
        m.torsoCx + m.torsoR * 0.55,
        m.torsoCy - m.torsoR * 0.1,
        m.torsoR * 1.4,
        '#ffbc58',
        0.22 * flicker,
        false
      );
    }

    ctx.restore();
  }

  /** 绘制 3 种风格纽扣（天然煤球 / 节日小松果 / 暖木缝线扣） */
  private drawButtons(
    ctx: CanvasRenderingContext2D,
    dna: SnowmanDNA,
    torsoCx: number,
    torsoCy: number,
    torsoR: number
  ): void {
    const count = dna.buttonCount;
    const btnR = Math.max(1.7, torsoR * 0.115);

    ctx.save();
    for (let i = 0; i < count; i++) {
      const t = count === 2 ? (i === 0 ? -0.45 : 0.48) : (i - 1) * 0.62;
      const bx = torsoCx + (dna.buttonJitter[i] ?? 0) * torsoR;
      const by = torsoCy + t * torsoR * 0.48;

      if (dna.buttonStyle === 'pinecone') {
        // 精致小松果纽扣（暖棕鳞片 + 浅金边缘）
        ctx.fillStyle = '#5c361e';
        ctx.beginPath();
        ctx.ellipse(bx, by, btnR * 1.12, btnR * 1.38, (i - 1) * 0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#c89252';
        ctx.lineWidth = Math.max(0.7, btnR * 0.28);
        ctx.beginPath();
        ctx.arc(bx, by - btnR * 0.25, btnR * 0.62, 0.2, Math.PI - 0.2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(bx, by + btnR * 0.35, btnR * 0.56, 0.2, Math.PI - 0.2);
        ctx.stroke();
      } else if (dna.buttonStyle === 'wood') {
        // 温润手工木扣（双孔十字缝线）
        const wg = ctx.createRadialGradient(bx - btnR * 0.3, by - btnR * 0.3, 0.3, bx, by, btnR * 1.18);
        wg.addColorStop(0, '#c48a52');
        wg.addColorStop(0.7, '#7c4c26');
        wg.addColorStop(1, '#472811');
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.arc(bx, by, btnR * 1.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2d180b';
        ctx.beginPath();
        ctx.arc(bx - btnR * 0.34, by, Math.max(0.55, btnR * 0.2), 0, Math.PI * 2);
        ctx.arc(bx + btnR * 0.34, by, Math.max(0.55, btnR * 0.2), 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 天然不规则多面煤球纽扣
        ctx.fillStyle = '#1f2533';
        ctx.beginPath();
        ctx.ellipse(bx, by, btnR * 1.06, btnR * 0.94, i * 0.55, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(204, 228, 248, 0.32)';
        ctx.beginPath();
        ctx.arc(bx - btnR * 0.28, by - btnR * 0.28, btnR * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /** 绘制 3 种围巾织纹（红绿/苏格兰格纹、暖金条纹、蓬松毛绒款）+ 随风飘动的小围巾尾 */
  private drawScarf(
    ctx: CanvasRenderingContext2D,
    scarfColor: string,
    dna: SnowmanDNA,
    cx: number,
    neckY: number,
    hr: number,
    torsoR: number,
    timeSec: number,
    flutter: number
  ): void {
    const scarfH = Math.max(5.5, hr * 0.46);
    const wrapW = hr * 1.96;
    const wave = Math.sin(timeSec * 3.4 + dna.scarfPhase) * 0.14 + flutter * 0.55;
    const tailLen = Math.max(12, torsoR * dna.scarfTailLen);
    const tailW = Math.max(5.5, hr * 0.44);
    const tailSide = dna.noseDir; // 围巾飘尾随脸朝向或风向自然错开
    const anchorX = cx + tailSide * hr * 0.42;

    ctx.save();
    ctx.shadowColor = 'rgba(10, 18, 36, 0.38)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 2;

    // 1. 随风柔软弯曲的飘动围巾尾
    const ctrlX = anchorX + tailSide * (tailLen * 0.22) + wave * tailLen * 0.65;
    const ctrlY = neckY + tailLen * 0.48;
    const tipX = anchorX + tailSide * (tailLen * 0.32) + wave * tailLen * 1.15;
    const tipY = neckY + tailLen * (0.94 - Math.abs(wave) * 0.18);

    ctx.lineCap = 'round';
    ctx.strokeStyle = scarfColor;
    ctx.lineWidth = tailW;
    ctx.beginPath();
    ctx.moveTo(anchorX, neckY + 1);
    ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // 飘尾装饰条纹/流苏
    if (dna.scarfStyle === 'plaid') {
      ctx.strokeStyle = 'rgba(30, 96, 62, 0.72)';
      ctx.lineWidth = Math.max(1.2, tailW * 0.28);
      ctx.beginPath();
      ctx.moveTo(anchorX, neckY + 1);
      ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 238, 194, 0.72)';
    ctx.lineWidth = 1.4;
    const midTailX = (anchorX + 2 * ctrlX + tipX) * 0.25;
    const midTailY = (neckY + 1 + 2 * ctrlY + tipY) * 0.25;
    ctx.beginPath();
    ctx.moveTo(midTailX - tailW * 0.38, midTailY);
    ctx.lineTo(midTailX + tailW * 0.38, midTailY + 1);
    ctx.stroke();

    // 末端轻盈细流苏
    ctx.strokeStyle = dna.scarfAccentColor;
    ctx.lineWidth = 1.1;
    for (let f = -1; f <= 1; f++) {
      ctx.beginPath();
      ctx.moveTo(tipX + f * (tailW * 0.24), tipY + 1);
      ctx.lineTo(tipX + f * (tailW * 0.32) + wave * 4, tipY + 4.8);
      ctx.stroke();
    }

    // 2. 围脖主环（按款式区分格纹 / 暖金条纹 / 蓬松毛绒云朵感）
    if (dna.scarfStyle === 'fluffy') {
      const puffs = 6;
      for (let i = 0; i < puffs; i++) {
        const px = cx - wrapW * 0.44 + (i / (puffs - 1)) * wrapW * 0.88;
        const py = neckY + Math.sin((i / (puffs - 1)) * Math.PI) * 1.8;
        const pr = scarfH * (0.56 + (i % 2 === 0 ? 0.1 : 0));
        ctx.fillStyle = scarfColor;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
        const fg = ctx.createRadialGradient(px - pr * 0.3, py - pr * 0.32, 0.5, px, py, pr * 1.08);
        fg.addColorStop(0, 'rgba(255, 249, 238, 0.38)');
        fg.addColorStop(0.55, 'rgba(255, 249, 238, 0)');
        fg.addColorStop(1, 'rgba(14, 22, 38, 0.36)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(cx - wrapW * 0.5, neckY - scarfH * 0.46, wrapW, scarfH, scarfH * 0.46);
      ctx.fillStyle = scarfColor;
      ctx.fill();
      ctx.clip();

      if (dna.scarfStyle === 'plaid') {
        // 红绿/圣诞格纹交织肌理
        ctx.fillStyle = 'rgba(22, 92, 58, 0.52)';
        ctx.fillRect(cx - wrapW * 0.5, neckY - scarfH * 0.12, wrapW, scarfH * 0.28);
        ctx.fillStyle = 'rgba(255, 224, 146, 0.55)';
        ctx.fillRect(cx - wrapW * 0.5, neckY - 0.5, wrapW, 1.1);
        const step = Math.max(4, hr * 0.34);
        for (let sx = -wrapW * 0.45; sx <= wrapW * 0.45; sx += step) {
          ctx.fillStyle = 'rgba(22, 92, 58, 0.52)';
          ctx.fillRect(cx + sx, neckY - scarfH * 0.5, step * 0.35, scarfH);
          ctx.fillStyle = 'rgba(255, 224, 146, 0.55)';
          ctx.fillRect(cx + sx + step * 0.14, neckY - scarfH * 0.5, 1, scarfH);
        }
      } else {
        // 暖金条纹针织款
        const step = Math.max(4, hr * 0.32);
        for (let sx = -wrapW * 0.46; sx <= wrapW * 0.46; sx += step) {
          ctx.fillStyle = dna.scarfAccentColor;
          ctx.globalAlpha = 0.68;
          ctx.beginPath();
          ctx.moveTo(cx + sx, neckY - scarfH * 0.5);
          ctx.lineTo(cx + sx + step * 0.36, neckY - scarfH * 0.5);
          ctx.lineTo(cx + sx + step * 0.16, neckY + scarfH * 0.55);
          ctx.lineTo(cx + sx - step * 0.2, neckY + scarfH * 0.55);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // 叠加手工粗棒针羊毛编织纹理（赋予围巾真实厚实毛绒织物触感！）
      const knitPat = getKnitWoolPattern(ctx);
      if (knitPat) {
        ctx.save();
        ctx.globalAlpha = 0.72;
        ctx.fillStyle = knitPat;
        ctx.fillRect(cx - wrapW * 0.55, neckY - scarfH * 0.55, wrapW * 1.1, scarfH * 1.15);
        ctx.restore();
      }

      // 织物立体明暗折痕 + 暖琥珀迎光顶边反光 + 冷暮蓝底缘投影
      ctx.strokeStyle = 'rgba(12, 22, 44, 0.24)';
      ctx.lineWidth = 1.0;
      for (const frac of [-0.26, 0.14]) {
        ctx.beginPath();
        ctx.moveTo(cx + wrapW * frac, neckY - scarfH * 0.44);
        ctx.quadraticCurveTo(
          cx + wrapW * (frac - 0.04),
          neckY + scarfH * 0.05,
          cx + wrapW * (frac + 0.05),
          neckY + scarfH * 0.46
        );
        ctx.stroke();
      }
      const shade = ctx.createLinearGradient(0, neckY - scarfH * 0.5, 0, neckY + scarfH * 0.55);
      shade.addColorStop(0, 'rgba(255, 226, 172, 0.34)');
      shade.addColorStop(0.32, 'rgba(255, 240, 214, 0.06)');
      shade.addColorStop(0.65, 'rgba(16, 32, 62, 0.14)');
      shade.addColorStop(1, 'rgba(10, 22, 46, 0.42)');
      ctx.fillStyle = shade;
      ctx.fillRect(cx - wrapW * 0.55, neckY - scarfH * 0.55, wrapW * 1.1, scarfH * 1.1);
      ctx.restore();
    }

    // 围巾结扣立体圆凸起（暖色边缘反光 + 底部阴影）
    ctx.fillStyle = scarfColor;
    ctx.beginPath();
    ctx.ellipse(anchorX, neckY + 1, tailW * 0.62, scarfH * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
    const knotGrad = ctx.createRadialGradient(
      anchorX - tailW * 0.22,
      neckY - scarfH * 0.16,
      0.5,
      anchorX,
      neckY + 1,
      tailW * 0.72
    );
    knotGrad.addColorStop(0, 'rgba(255, 232, 184, 0.38)');
    knotGrad.addColorStop(0.55, 'rgba(255, 232, 184, 0)');
    knotGrad.addColorStop(1, 'rgba(10, 20, 42, 0.38)');
    ctx.fillStyle = knotGrad;
    ctx.beginPath();
    ctx.ellipse(anchorX, neckY + 1, tailW * 0.62, scarfH * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** 绘制 5 种灵动表情（微笑、单眼眨眼、眯眼大笑、好奇大眼、害羞腮红）+ 自然偏转胡萝卜鼻 */
  private drawFace(ctx: CanvasRenderingContext2D, rt: SnowmanRuntime, hr: number): void {
    const dna = rt.dna;
    const expression = rt.data.expression;
    const eyeY = -hr * 0.14;
    const eyeDx = hr * 0.33;
    const eyeR = Math.max(1.4, hr * 0.125 * dna.eyeScale);

    // 1. 柔和自然冷风微红面颊（写实模式下极度克制，避免二次元红圆块感！）
    const isWarmTownFace = getSharedSceneLighting().mode === 'photoreal-warm-town';
    const effBlush = isWarmTownFace ? dna.blushAlpha * 0.26 : dna.blushAlpha;
    if (effBlush > 0.04) {
      const blushR = hr * (expression === 'shy' ? 0.26 : 0.20);
      const blushY = hr * 0.12;
      for (const side of [-1, 1]) {
        const bx = side * hr * 0.48;
        const bg = ctx.createRadialGradient(bx, blushY, 0.5, bx, blushY, blushR);
        bg.addColorStop(0, `rgba(226, 128, 120, ${effBlush.toFixed(3)})`);
        bg.addColorStop(0.65, `rgba(226, 144, 134, ${(effBlush * 0.36).toFixed(3)})`);
        bg.addColorStop(1, 'rgba(226, 144, 134, 0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.ellipse(bx, blushY, blushR * 1.12, blushR * 0.74, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 写实天然碎煤石/鹅卵石压入雪面的微凹暗影 + 双高光黑宝石光泽（让眼睛灵动立体的嵌进纯白雪球里！）
    const drawCoalPebble = (px: number, py: number, pr: number, tilt: number, highlight = true) => {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(tilt);
      // 雪窝微凹影
      ctx.fillStyle = 'rgba(48, 72, 112, 0.36)';
      ctx.beginPath();
      ctx.ellipse(-pr * 0.16, pr * 0.28, pr * 1.24, pr * 1.08, 0, 0, Math.PI * 2);
      ctx.fill();
      // 3D 球面微光泽黑煤石
      const coalGrad = ctx.createRadialGradient(-pr * 0.28, -pr * 0.3, pr * 0.08, 0, 0, pr * 1.15);
      coalGrad.addColorStop(0, '#363f52');
      coalGrad.addColorStop(0.55, '#191f2c');
      coalGrad.addColorStop(1, '#0d111a');
      ctx.fillStyle = coalGrad;
      ctx.beginPath();
      ctx.moveTo(-pr * 0.95, -pr * 0.2);
      ctx.quadraticCurveTo(-pr * 0.5, -pr * 1.08, pr * 0.4, -pr * 0.88);
      ctx.quadraticCurveTo(pr * 1.08, -pr * 0.2, pr * 0.85, pr * 0.65);
      ctx.quadraticCurveTo(0, pr * 1.08, -pr * 0.88, pr * 0.55);
      ctx.closePath();
      ctx.fill();
      if (highlight) {
        // 主暖白高光点
        ctx.fillStyle = isWarmTownFace ? 'rgba(255, 246, 224, 0.86)' : 'rgba(255, 255, 255, 0.88)';
        ctx.beginPath();
        ctx.arc(-pr * 0.24, -pr * 0.28, pr * 0.34, 0, Math.PI * 2);
        ctx.fill();
        // 对角冷冰蓝微反光点
        ctx.fillStyle = 'rgba(198, 232, 255, 0.52)';
        ctx.beginPath();
        ctx.arc(pr * 0.32, pr * 0.26, pr * 0.17, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    // 2. 眼睛（含自动眨眼、倾倒惊慌圆眼、以及 5 种个性神态！）
    ctx.fillStyle = '#1b2430';
    ctx.strokeStyle = '#1b2430';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.3, hr * 0.095);

    const isPanicking = rt.physState === 'tipping' || rt.physState === 'tumbling';

    if (isPanicking) {
      // 失衡翻滚时可爱惊慌大眼
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(side * eyeDx, eyeY, eyeR * 1.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 250, 240, 0.72)';
        ctx.beginPath();
        ctx.arc(side * eyeDx - eyeR * 0.25, eyeY - eyeR * 0.28, eyeR * 0.32, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1b2430';
      }
    } else if (rt.isBlinking || expression === 'joy') {
      // 眯眼开心笑弯月
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(side * eyeDx, eyeY + 1.2, eyeR * 1.18, Math.PI * 1.12, Math.PI * 1.88);
        ctx.stroke();
      }
    } else if (expression === 'wink') {
      // 单眼俏皮眨眼
      const openSide = dna.noseDir;
      const winkSide = -dna.noseDir;
      ctx.beginPath();
      ctx.arc(openSide * eyeDx, eyeY, eyeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(235, 246, 255, 0.58)';
      ctx.beginPath();
      ctx.arc(openSide * eyeDx - eyeR * 0.24, eyeY - eyeR * 0.28, eyeR * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(winkSide * eyeDx, eyeY + 1.1, eyeR * 1.16, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
    } else if (expression === 'curious') {
      // 好奇圆润大眼 + 微扬小树枝眉
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#19222e';
        ctx.beginPath();
        ctx.arc(side * eyeDx, eyeY, eyeR * 1.12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 250, 236, 0.72)';
        ctx.beginPath();
        ctx.arc(side * eyeDx - eyeR * 0.26, eyeY - eyeR * 0.3, eyeR * 0.34, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(200, 232, 255, 0.42)';
        ctx.beginPath();
        ctx.arc(side * eyeDx + eyeR * 0.28, eyeY + eyeR * 0.25, eyeR * 0.16, 0, Math.PI * 2);
        ctx.fill();
      }
      // 一高一低好奇小眉毛
      ctx.strokeStyle = '#3a2a1e';
      ctx.lineWidth = Math.max(1.0, hr * 0.068);
      ctx.beginPath();
      ctx.moveTo(-eyeDx - eyeR * 0.9, eyeY - eyeR * 1.65);
      ctx.quadraticCurveTo(-eyeDx, eyeY - eyeR * 2.15, -eyeDx + eyeR * 0.85, eyeY - eyeR * 1.55);
      ctx.moveTo(eyeDx - eyeR * 0.85, eyeY - eyeR * 1.35);
      ctx.quadraticCurveTo(eyeDx, eyeY - eyeR * 1.75, eyeDx + eyeR * 0.9, eyeY - eyeR * 1.3);
      ctx.stroke();
    } else if (expression === 'shy') {
      // 害羞温柔微垂石子眼
      const glance = dna.noseDir * eyeR * 0.22;
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#1d2633';
        ctx.beginPath();
        ctx.ellipse(side * eyeDx + glance, eyeY + 0.5, eyeR * 0.96, eyeR * 0.86, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 248, 234, 0.62)';
        ctx.beginPath();
        ctx.arc(side * eyeDx + glance - eyeR * 0.22, eyeY - eyeR * 0.2, eyeR * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // 默认写实天然哑光黑煤石微笑眼（带按入雪面的微凹阴影）
      for (const side of [-1, 1]) {
        drawCoalPebble(side * eyeDx, eyeY, eyeR, side * 0.28, true);
      }
    }

    // 3. 2.5D 立体微曲自然偏转胡萝卜鼻（入雪根窝 AO + 脸颊投影 + 3D 圆柱渐变 + 亮顶脊高光 + 植物节纹）
    ctx.save();
    ctx.translate(0, hr * 0.04);
    const noseLen = hr * dna.noseLenRatio;
    const noseThick = hr * dna.noseThickRatio;

    // 鼻根按入纯白雪球的小雪窝 AO + 鼻下柔和冷蓝投影
    ctx.fillStyle = 'rgba(54, 86, 132, 0.32)';
    ctx.beginPath();
    ctx.ellipse(-dna.noseDir * 0.6, 0.8, noseThick * 0.62, noseThick * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.rotate(dna.noseDir * dna.nosePitch + 0.16 * dna.noseDir);
    ctx.fillStyle = 'rgba(42, 72, 114, 0.30)';
    ctx.beginPath();
    ctx.ellipse(dna.noseDir * noseLen * 0.44, noseThick * 0.74, noseLen * 0.5, noseThick * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.rotate(dna.noseDir * dna.nosePitch);
    ctx.scale(dna.noseDir, 1);
    const carrotGrad = ctx.createLinearGradient(0, -noseThick * 0.85, 0, noseThick * 0.85);
    carrotGrad.addColorStop(0, '#ffba66');
    carrotGrad.addColorStop(0.28, '#f58833');
    carrotGrad.addColorStop(0.68, '#d45c1b');
    carrotGrad.addColorStop(1, '#7d2e0c');
    ctx.fillStyle = carrotGrad;
    ctx.beginPath();
    ctx.moveTo(-1, -noseThick * 0.64);
    ctx.quadraticCurveTo(noseLen * 0.55, -noseThick * 0.46, noseLen, -noseThick * 0.06);
    ctx.quadraticCurveTo(noseLen * 0.55, noseThick * 0.56, -1, noseThick * 0.64);
    ctx.closePath();
    ctx.fill();

    // 顶脊柔和亮高光弧（微缩手办立体光泽）
    ctx.strokeStyle = 'rgba(255, 232, 186, 0.72)';
    ctx.lineWidth = Math.max(0.9, noseThick * 0.24);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(noseLen * 0.08, -noseThick * 0.34);
    ctx.quadraticCurveTo(noseLen * 0.46, -noseThick * 0.26, noseLen * 0.82, -noseThick * 0.08);
    ctx.stroke();

    // 细腻胡萝卜节纹
    ctx.strokeStyle = 'rgba(92, 34, 10, 0.42)';
    ctx.lineWidth = 0.85;
    for (const frac of [0.28, 0.56]) {
      ctx.beginPath();
      ctx.moveTo(noseLen * frac, -noseThick * (0.42 - frac * 0.35));
      ctx.lineTo(noseLen * frac - 0.8, noseThick * (0.35 - frac * 0.25));
      ctx.stroke();
    }
    ctx.restore();

    // 4. 个性化煤球小嘴（微笑 / 惊慌圆嘴 / 好奇歪嘴 / 害羞小笑）
    ctx.fillStyle = '#222c3a';
    if (isPanicking) {
      ctx.beginPath();
      ctx.ellipse(0, hr * 0.35, Math.max(1.8, hr * 0.13), Math.max(2.2, hr * 0.16), 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (expression === 'curious') {
      ctx.beginPath();
      ctx.arc(dna.noseDir * hr * 0.08, hr * 0.36, Math.max(1.5, hr * 0.11), 0, Math.PI * 2);
      ctx.fill();
    } else if (expression === 'shy') {
      for (let m = -1; m <= 1; m++) {
        const mx = m * (hr * 0.13);
        const my = hr * 0.35 - Math.abs(m) * hr * 0.04;
        ctx.beginPath();
        ctx.arc(mx, my, Math.max(0.85, hr * 0.065), 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const span = expression === 'joy' ? 3 : 2;
      for (let m = -span; m <= span; m++) {
        const norm = m / span;
        const mx = m * (hr * (expression === 'joy' ? 0.115 : 0.145));
        const my = hr * 0.41 - norm * norm * hr * 0.125 * dna.smileCurve;
        const pr = Math.max(0.85, hr * (0.064 + (m === 0 ? 0.012 : 0)));
        ctx.beginPath();
        ctx.arc(mx, my, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** 绘制 5 种丰富冬日头饰（毛线球针织帽、歪戴绒球圣诞帽、绅士黑/绿礼帽、暖冬绒耳罩） */
  private drawHat(
    ctx: CanvasRenderingContext2D,
    hat: SnowmanHat,
    dna: SnowmanDNA,
    cx: number,
    topY: number,
    hr: number,
    timeSec: number,
    wobble: number
  ): void {
    if (hat === 'none') return;
    ctx.save();

    if (hat === 'earmuffs') {
      // 暖冬毛绒耳罩（跨过头顶的编织发箍 + 两侧蓬松绒耳套！）
      ctx.translate(cx, 0);
      ctx.strokeStyle = dna.hatPrimaryColor;
      ctx.lineWidth = Math.max(2.6, hr * 0.22);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, -hr * 0.04, hr * 1.03, Math.PI * 1.04, -Math.PI * 0.04);
      ctx.stroke();

      // 发箍高光缝线
      ctx.strokeStyle = 'rgba(255, 244, 220, 0.45)';
      ctx.lineWidth = Math.max(1.0, hr * 0.07);
      ctx.setLineDash([2.5, 3]);
      ctx.beginPath();
      ctx.arc(0, -hr * 0.04, hr * 1.05, Math.PI * 1.12, -Math.PI * 0.12);
      ctx.stroke();
      ctx.setLineDash([]);

      // 左右蓬松毛绒耳套
      const padR = Math.max(4.5, hr * 0.36);
      for (const side of [-1, 1]) {
        const px = side * hr * 1.02;
        const py = -hr * 0.04;
        ctx.fillStyle = dna.hatAccentColor;
        for (let k = 0; k < 5; k++) {
          const ang = (k / 5) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(px + Math.cos(ang) * padR * 0.36, py + Math.sin(ang) * padR * 0.42, padR * 0.62, 0, Math.PI * 2);
          ctx.fill();
        }
        const eg = ctx.createRadialGradient(px - padR * 0.25, py - padR * 0.25, 0.8, px, py, padR * 0.9);
        eg.addColorStop(0, '#fff7e8');
        eg.addColorStop(0.35, dna.hatPrimaryColor);
        eg.addColorStop(1, '#2c1820');
        ctx.fillStyle = eg;
        ctx.beginPath();
        ctx.ellipse(px, py, padR * 0.68, padR * 0.85, side * 0.12, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    ctx.translate(cx, topY);
    ctx.rotate(dna.hatTilt);

    if (hat === 'santa') {
      // 歪戴垂坠绒球圣诞帽（软绒折叠帽身，左右垂坠方向随基因变化 + 云朵绒边 + 随风摆动毛绒球！）
      const droopDir = dna.noseDir;
      const pomSway =
        Math.sin(timeSec * 3.1 + dna.scarfPhase) * 2.2 + wobble * 10 + this.lastWindStrength * 0.06;
      const tipX = droopDir * hr * 1.14 + pomSway;
      const tipY = -hr * 0.28 + Math.abs(pomSway) * 0.12;

      const sg = ctx.createLinearGradient(-hr, -hr * 1.1, hr, 4);
      sg.addColorStop(0, '#ba2232');
      sg.addColorStop(0.45, '#8c1423');
      sg.addColorStop(0.85, '#540b16');
      sg.addColorStop(1, '#36070f');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(-droopDir * hr * 0.96, 4);
      ctx.quadraticCurveTo(-droopDir * hr * 0.2, -hr * 1.48, tipX, tipY);
      ctx.quadraticCurveTo(droopDir * hr * 0.72, -hr * 0.72, droopDir * hr * 0.92, 4);
      ctx.closePath();
      ctx.fill();

      // 丝绒帽身柔折痕与极细暖金/冷月边缘反光
      ctx.strokeStyle = 'rgba(255, 224, 178, 0.32)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(-droopDir * hr * 0.88, 1);
      ctx.quadraticCurveTo(-droopDir * hr * 0.18, -hr * 1.38, tipX * 0.82, tipY - hr * 0.08);
      ctx.stroke();

      // 柔软多团蓬松白绒帽檐（暖光微晕 + 冷暮蓝底影）
      const puffCount = 6;
      for (let i = 0; i < puffCount; i++) {
        const px = -hr * 0.92 + (i / (puffCount - 1)) * hr * 1.84;
        const pr = Math.max(3.2, hr * (0.24 + (i % 2 === 0 ? 0.04 : 0)));
        const pg = ctx.createRadialGradient(px - pr * 0.3, -pr * 0.25, 0.5, px, 2, pr * 1.2);
        pg.addColorStop(0, '#fffaf0');
        pg.addColorStop(0.62, '#dbeaf7');
        pg.addColorStop(1, '#6f97bf');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(px, 2, pr, 0, Math.PI * 2);
        ctx.fill();
      }

      // 晃动毛绒尾球
      const pomR = Math.max(3.6, hr * 0.27);
      const pmg = ctx.createRadialGradient(tipX - pomR * 0.3, tipY - pomR * 0.3, 0.5, tipX, tipY, pomR);
      pmg.addColorStop(0, '#fffaf0');
      pmg.addColorStop(0.65, '#d8e8f6');
      pmg.addColorStop(1, '#6c95be');
      ctx.fillStyle = pmg;
      ctx.beginPath();
      ctx.arc(tipX, tipY, pomR, 0, Math.PI * 2);
      ctx.fill();
    } else if (hat === 'tophat' || hat === 'green-tophat') {
      const bodyTop = hat === 'green-tophat' ? '#245c3f' : '#2c3242';
      const bodyBot = hat === 'green-tophat' ? '#0d261a' : '#10131c';
      const bandColor = hat === 'green-tophat' ? '#d4a33c' : '#b82534';

      const hg = ctx.createLinearGradient(-hr, -hr, hr, 4);
      hg.addColorStop(0, bodyTop);
      hg.addColorStop(1, bodyBot);
      ctx.fillStyle = hg;

      // 微翘绅士帽檐
      ctx.beginPath();
      ctx.ellipse(0, 2.5, hr * 1.2, Math.max(3.5, hr * 0.2), 0, 0, Math.PI * 2);
      ctx.fill();

      // 略带弧度收腰的礼帽帽筒 + 柱面柔光高光带
      ctx.beginPath();
      ctx.moveTo(-hr * 0.72, 2);
      ctx.quadraticCurveTo(-hr * 0.66, -hr * 0.55, -hr * 0.8, -hr * 1.12);
      ctx.quadraticCurveTo(0, -hr * 1.24, hr * 0.8, -hr * 1.12);
      ctx.quadraticCurveTo(hr * 0.66, -hr * 0.55, hr * 0.72, 2);
      ctx.closePath();
      ctx.fill();

      ctx.save();
      ctx.clip();
      const cylSheen = ctx.createLinearGradient(-hr * 0.8, 0, hr * 0.8, 0);
      cylSheen.addColorStop(0, 'rgba(255, 224, 168, 0.22)');
      cylSheen.addColorStop(0.28, 'rgba(255, 240, 212, 0.08)');
      cylSheen.addColorStop(0.75, 'rgba(10, 20, 42, 0.22)');
      cylSheen.addColorStop(1, 'rgba(176, 218, 255, 0.22)');
      ctx.fillStyle = cylSheen;
      ctx.fillRect(-hr, -hr * 1.3, hr * 2, hr * 1.5);
      ctx.restore();

      // 缎带 + 冬青浆果装饰扣
      ctx.fillStyle = bandColor;
      ctx.fillRect(-hr * 0.71, -Math.max(3.6, hr * 0.27), hr * 1.42, Math.max(3.6, hr * 0.27));
      // 金色小扣或小红冬青果
      ctx.fillStyle = '#2d7d46';
      ctx.beginPath();
      ctx.ellipse(hr * 0.42, -hr * 0.2, hr * 0.16, hr * 0.08, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e63946';
      ctx.beginPath();
      ctx.arc(hr * 0.34, -hr * 0.16, Math.max(1.5, hr * 0.1), 0, Math.PI * 2);
      ctx.arc(hr * 0.48, -hr * 0.12, Math.max(1.3, hr * 0.085), 0, Math.PI * 2);
      ctx.fill();

      // 帽顶自然薄雪霜（冷暖双色过渡）
      const snowTopG = ctx.createLinearGradient(-hr * 0.7, -hr * 1.2, hr * 0.7, -hr * 1.0);
      snowTopG.addColorStop(0, 'rgba(255, 248, 232, 0.9)');
      snowTopG.addColorStop(0.65, 'rgba(214, 234, 252, 0.82)');
      snowTopG.addColorStop(1, 'rgba(128, 168, 208, 0.72)');
      ctx.fillStyle = snowTopG;
      ctx.beginPath();
      ctx.ellipse(0, -hr * 1.12, hr * 0.74, Math.max(2.4, hr * 0.15), 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (hat === 'beanie') {
      // 粗棒针织毛线球帽（立体明暗折痕 + 暖琥珀迎光边反光 + 冷月光顶缘 + 蓬松毛线球！）
      ctx.fillStyle = dna.hatPrimaryColor;
      ctx.beginPath();
      ctx.arc(0, 2, hr * 0.94, Math.PI, 0);
      ctx.closePath();
      ctx.fill();

      // 针织竖条立体明暗折痕与冷暖球面光影
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 2, hr * 0.94, Math.PI, 0);
      ctx.closePath();
      ctx.clip();
      for (let rx = -hr * 0.7; rx <= hr * 0.7; rx += Math.max(3, hr * 0.25)) {
        ctx.strokeStyle = 'rgba(12, 22, 42, 0.24)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(rx + 0.9, 2);
        ctx.quadraticCurveTo(rx * 0.8 + 0.8, -hr * 0.55, rx * 0.25 + 0.6, -hr * 0.95);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 238, 206, 0.28)';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(rx, 2);
        ctx.quadraticCurveTo(rx * 0.8, -hr * 0.55, rx * 0.25, -hr * 0.95);
        ctx.stroke();
      }
      // 叠加粗毛线针织 V 形织纹（打破光滑半圆色块，呈现真正手工毛线帽触感！）
      const beanieKnit = getKnitWoolPattern(ctx);
      if (beanieKnit) {
        ctx.save();
        ctx.globalAlpha = 0.78;
        ctx.fillStyle = beanieKnit;
        ctx.fillRect(-hr, -hr, hr * 2, hr * 1.25);
        ctx.restore();
      }

      // 暖光受光面 -> 冷蓝暗面体积渐变
      const beanieVol = ctx.createRadialGradient(-hr * 0.42, -hr * 0.58, hr * 0.08, hr * 0.2, 0, hr * 1.22);
      beanieVol.addColorStop(0, 'rgba(255, 224, 166, 0.32)');
      beanieVol.addColorStop(0.48, 'rgba(255, 224, 166, 0)');
      beanieVol.addColorStop(1, 'rgba(12, 24, 50, 0.48)');
      ctx.fillStyle = beanieVol;
      ctx.fillRect(-hr, -hr, hr * 2, hr * 1.25);
      ctx.restore();

      // 极细柔冷月光帽顶轮廓反光
      ctx.strokeStyle = 'rgba(206, 236, 255, 0.34)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.arc(0, 2, hr * 0.94, Math.PI * 1.06, -Math.PI * 0.06);
      ctx.stroke();

      // 翻边毛线罗纹（带立体明暗渐变与罗纹折痕）
      const cuffH = Math.max(5.2, hr * 0.36);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(-hr * 1.0, -2, hr * 2.0, cuffH, 4);
      ctx.fillStyle = dna.hatAccentColor;
      ctx.fill();
      ctx.clip();
      ctx.strokeStyle = 'rgba(28, 22, 18, 0.24)';
      ctx.lineWidth = 1;
      for (let cx2 = -hr * 0.82; cx2 <= hr * 0.82; cx2 += Math.max(3.2, hr * 0.24)) {
        ctx.beginPath();
        ctx.moveTo(cx2, -1.5);
        ctx.lineTo(cx2, cuffH - 2.5);
        ctx.stroke();
      }
      // 翻边叠加粗毛线针织纹
      const cuffKnit = getKnitWoolPattern(ctx);
      if (cuffKnit) {
        ctx.save();
        ctx.globalAlpha = 0.68;
        ctx.fillStyle = cuffKnit;
        ctx.fillRect(-hr * 1.05, -2.5, hr * 2.1, cuffH + 1);
        ctx.restore();
      }

      const cuffShade = ctx.createLinearGradient(-hr, -2, hr, cuffH);
      cuffShade.addColorStop(0, 'rgba(255, 236, 194, 0.32)');
      cuffShade.addColorStop(0.55, 'rgba(255, 236, 194, 0)');
      cuffShade.addColorStop(1, 'rgba(14, 24, 48, 0.36)');
      ctx.fillStyle = cuffShade;
      ctx.fillRect(-hr * 1.05, -2.5, hr * 2.1, cuffH + 1);
      ctx.restore();

      // 随摆动微微晃动的多簇毛线绒球（暖顶高光 + 冷蓝底影）
      const pomX = wobble * 6;
      const pomY = -hr * 0.98;
      const pomR = Math.max(3.8, hr * 0.29);
      for (let k = 0; k < 5; k++) {
        const ang = (k / 5) * Math.PI * 2;
        const tx = pomX + Math.cos(ang) * pomR * 0.35;
        const ty = pomY + Math.sin(ang) * pomR * 0.35;
        const tr = pomR * 0.65;
        const pfg = ctx.createRadialGradient(tx - tr * 0.3, ty - tr * 0.3, 0.4, tx, ty, tr * 1.1);
        pfg.addColorStop(0, '#fffaf0');
        pfg.addColorStop(0.68, '#e8dec8');
        pfg.addColorStop(1, '#7a97b8');
        ctx.fillStyle = pfg;
        ctx.beginPath();
        ctx.arc(tx, ty, tr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawProp(
    ctx: CanvasRenderingContext2D,
    prop: SnowmanProp,
    x: number,
    y: number,
    timeSec: number,
    scale: number
  ): void {
    if (prop === 'none') return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    if (prop === 'cane') {
      ctx.strokeStyle = '#e63946';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 14);
      ctx.lineTo(0, -14);
      ctx.arc(6, -14, 6, Math.PI, 0, false);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (prop === 'broom') {
      ctx.strokeStyle = '#5c3c24';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 22);
      ctx.lineTo(4, -18);
      ctx.stroke();
      ctx.strokeStyle = '#8d653b';
      ctx.lineWidth = 1.4;
      for (let b = -3; b <= 3; b++) {
        ctx.beginPath();
        ctx.moveTo(4, -15);
        ctx.lineTo(4 + b * 2.5, -28 - Math.abs(b % 2) * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = '#a33232';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(1, -16);
      ctx.lineTo(7, -16);
      ctx.stroke();
    } else if (prop === 'lantern') {
      // 吹制琥珀琉璃铜灯笼（柔和奶油光学散景辉光 + 暖铜细框，呼应极夜琉璃山城光影）
      const flicker = 0.86 + 0.14 * Math.sin(timeSec * 9.2);
      drawOpticalGlow(ctx, 0, 12, 42 * flicker, '#ffb854', 0.86 * flicker, true);
      ctx.strokeStyle = '#9c6e38';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 6);
      ctx.stroke();
      const lg = ctx.createRadialGradient(-1, 11, 0.8, 0, 12, 8.5);
      lg.addColorStop(0, '#fffdf0');
      lg.addColorStop(0.5, '#ffcf6b');
      lg.addColorStop(1, '#b8641c');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.roundRect(-5, 6, 10, 13, 2.8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(218, 174, 106, 0.72)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    ctx.restore();
  }
}
