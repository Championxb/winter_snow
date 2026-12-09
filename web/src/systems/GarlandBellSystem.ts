import type { SoundEngine } from '../audio/SoundEngine';
import type {
  AnchorRef,
  GarlandData,
  GarlandStyle,
  LightAnimationMode,
  LightBulbStyle,
  LightColorPalette,
  ObstacleRect,
  OrnamentAnchor,
  OrnamentAnchorKind,
  OrnamentData,
  OrnamentKind,
  OrnamentPhysicsState,
  WallpaperSettings,
} from '../types';
import { getBrushedBrassPattern, getKnitWoolPattern } from '../utils/MaterialTextures';
import { drawOpticalGlow, getSharedSceneLighting } from '../utils/OpticalLights';
import {
  getEffectiveWindowZ,
  getOccludingWindows,
  isPointOccludedByUpperWindow,
  isWindowObstacle,
  sortWindowsBackToFront,
  withUpperWindowsClip,
  withWindowOcclusionClip,
} from '../utils/WindowOcclusion';
import type { SnapPoint } from './BackgroundRenderer';
import { getSharedPhotoPineBank } from './PhotoPineBoughs';

export type { OrnamentAnchor, OrnamentAnchorKind, OrnamentPhysicsState };

interface VerletNode {
  x: number;
  y: number;
  ox: number;
  oy: number;
}

interface GarlandRuntime {
  data: GarlandData;
  nodes: VerletNode[];
  segLen: number;
  prevMidX: number;
  prevMidY: number;
  anchorVx: number;
  anchorVy: number;
}

interface OrnamentRuntime {
  data: OrnamentData;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  anchorVx: number;
  /** 自由落体/弹跳速度 */
  vx: number;
  vy: number;
  /** 阻尼单摆角位移（rad） */
  theta: number;
  /** 阻尼单摆角速度（rad/s） */
  omega: number;
  /** 挂绳长度（px），决定真实单摆固有频率 g/L */
  ropeLen: number;
  /** 当前物理状态：悬挂 / 自由落体 / 半陷雪地或窗顶 */
  physicsState: OrnamentPhysicsState;
  /** 落地弹跳次数 */
  bounces: number;
  /** 挂在软件窗口上时记录窗口 ID（窗口关闭或剧烈晃动时自动脱钩坠落） */
  attachedWindowId?: string;
  /** 坠落停靠在下方窗口顶面时记录窗口 ID 与相对位置 */
  groundedObstacleId?: string;
  groundedOffsetX?: number;
  groundedOffsetY?: number;
  lastRingAt: number;
  lastBrushSoundAt: number;
}

interface ChimeSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  sourceWindowId?: string;
}

export interface SnapCandidate {
  x: number;
  y: number;
  anchor: AnchorRef;
  garlandId?: string;
  garlandT?: number;
  label?: string;
}

/** 右键「拖拽移动」彩灯串时的无损坐标快照（供 Esc/右键取消还原） */
export interface GarlandAnchorSnapshot {
  start: AnchorRef;
  end: AnchorRef;
  attachedWindowId?: string;
  nodes: Array<{ x: number; y: number }>;
}

/** 右键「拖拽移动」单个挂饰时的无损快照（供 Esc/右键取消还原） */
export interface OrnamentPositionSnapshot {
  x: number;
  y: number;
  anchor: AnchorRef;
  garlandId?: string;
  garlandT?: number;
  attachedWindowId?: string;
  groundedObstacleId?: string;
  groundedOffsetX?: number;
  groundedOffsetY?: number;
  physicsState: OrnamentPhysicsState;
}

const ROPE_SEGMENTS = 18;
const FLAG_COLORS = ['#d93848', '#2a9d68', '#f2be42', '#eef6ff'];

export const LIGHT_PALETTES: Record<LightColorPalette, string[]> = {
  'classic-multi': ['#ff4d5a', '#ffd166', '#4cc9f0', '#52b788', '#ff9f43'],
  'warm-white': ['#fff1c1', '#ffe082', '#ffd166', '#ffdf9e'],
  'ice-blue': ['#e0f7ff', '#90e0ef', '#48cae4', '#caf0f8'],
  'candy-red': ['#ff4d5a', '#ffffff', '#e63946', '#ffecee'],
  'pastel-dream': ['#ffadad', '#ffd6a5', '#caffbf', '#9bf6ff', '#bdb2ff'],
  custom: ['#ffd166'],
};

function getPaletteColors(palette: LightColorPalette | undefined, customColor?: string): string[] {
  if (palette === 'custom' && customColor) {
    return [customColor, '#fff6db', customColor];
  }
  return LIGHT_PALETTES[palette ?? 'classic-multi'] ?? LIGHT_PALETTES['classic-multi'];
}

function computeLightIntensity(
  animMode: LightAnimationMode | undefined,
  timeSec: number,
  index: number,
  seed: number
): number {
  const mode = animMode ?? 'twinkle';
  if (mode === 'glow') {
    return 0.84 + 0.16 * Math.sin(timeSec * 1.8 + seed * 0.7);
  }
  if (mode === 'chase') {
    const wave = Math.sin(timeSec * 6.4 - index * 0.85 + seed);
    return 0.28 + 0.72 * Math.max(0, wave);
  }
  if (mode === 'wave') {
    return 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(timeSec * 3.0 + index * 0.45 + seed));
  }
  // twinkle
  return 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(timeSec * 5.2 + index * 1.7 + seed * 2.1), 2);
}

/**
 * Deck the Desktop 圣诞彩灯（5 种灯型、任意配色、4 种灯效）+ Verlet 绳索物理 + 窗贴与钟摆挂饰系统
 * - 支持自动为可见软件窗口标题栏挂上彩灯，并实时跟随窗口移动
 * - 支持 5 种圣诞灯型：复古 C9 大灯泡 / 仙女细灯串 / 冰柱垂帘灯 / 松枝暖光灯带 / 暖白圆球灯
 * - 支持花环、圣诞袜、丝带双铃铛、礼物盒、彩球、拐杖糖、冰晶雪花挂在窗口边角/底边或灯串上
 */
export class GarlandBellSystem {
  private width = 1280;
  private height = 720;

  private garlands: GarlandRuntime[] = [];
  private ornaments: OrnamentRuntime[] = [];
  private sparks: ChimeSpark[] = [];
  private lastObstacles: ObstacleRect[] = [];
  /** 窗口有界自适应前馈预测状态（与 WindowDecorSystem 同频，抵消 WebView2+DWM 跨进程 24~38ms 滞后） */
  private winLeadStates = new Map<
    string,
    { rawX: number; rawY: number; vx: number; vy: number; sinceMoveSec: number; leadX: number; leadY: number }
  >();

  private draftStart: SnapCandidate | null = null;
  private draftCurrent: SnapCandidate | null = null;
  private activeGarlandStyle: GarlandStyle = 'c9-vintage';
  private activePalette: LightColorPalette = 'classic-multi';
  private activeCustomColor = '#ffd166';
  private activeAnimMode: LightAnimationMode = 'twinkle';

  private activeOrnamentKind: OrnamentKind = 'wreath';
  private activeOrnamentColor = '#237a46';
  private hoveredSnap: SnapCandidate | null = null;
  private hoveredAnchor: OrnamentAnchor | null = null;
  private hoverTool: 'lights' | 'ornament' | 'none' = 'none';
  private hoverPointer: { x: number; y: number } | null = null;

  private getDefaultRopeLen(kind: OrnamentKind): number {
    switch (kind) {
      case 'bell':
        return 16;
      case 'bauble':
        return 20;
      case 'stocking':
      case 'sock':
        return 18;
      case 'cane':
        return 18;
      case 'star':
        return 19;
      case 'wreath':
        return 12;
      case 'present':
      default:
        return 10;
    }
  }

  constructor(
    width: number,
    height: number,
    initialGarlands: GarlandData[] = [],
    initialOrnaments: OrnamentData[] = []
  ) {
    this.resize(width, height);
    this.load(initialGarlands, initialOrnaments, []);
  }

  /** 按跨度非线性幂律计算自然悬链松弛系数，使长跨度手动/挂窗彩带呈现真实的重力垂坠与拉扯感 */
  private computeNaturalSlack(span: number, isWindowAttached: boolean, baseSlack?: number): number {
    const safeSpan = Math.max(40, span);
    const powerSag = (isWindowAttached ? 11.8 : 14.2) * Math.pow(safeSpan / 240, 1.28);
    const minSag = isWindowAttached ? 8.0 : 10.0;
    const maxSag = isWindowAttached ? 68.0 : 128.0;
    const targetSag = Math.max(minSag, Math.min(maxSag, powerSag));
    const ratio = targetSag / safeSpan;
    const ratioSq = ratio * ratio;
    const physicalSlack = Math.max(0.016, Math.min(0.36, (8 / 3) * ratioSq - (32 / 5) * ratioSq * ratioSq));
    if (baseSlack === undefined) return physicalSlack;
    // 兼顾已有配置，同时确保长跨度不会被旧版极小 slack 绷成直线
    return Math.max(physicalSlack, Math.min(0.36, baseSlack));
  }

  /** 真实悬链线归一化剖面 y(t) ∈ [0, 1] */
  private sampleCatenaryProfile(t: number): number {
    const u = (t - 0.5) * 2;
    const k = 1.65;
    return Math.max(0, (Math.cosh(k) - Math.cosh(k * u)) / (Math.cosh(k) - 1));
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
    for (const g of this.garlands) {
      const p0 = g.nodes[0];
      const p1 = g.nodes[g.nodes.length - 1];
      const span = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const effSlack = this.computeNaturalSlack(span, Boolean(g.data.attachedWindowId), g.data.slack);
      g.segLen = Math.max(6, (span * (1 + effSlack)) / ROPE_SEGMENTS);
    }
  }

  public setActiveGarlandStyle(style: GarlandStyle): void {
    this.activeGarlandStyle = style;
  }

  public getActiveGarlandStyle(): GarlandStyle {
    return this.activeGarlandStyle;
  }

  public setLightOptions(
    style: LightBulbStyle,
    palette: LightColorPalette,
    customColor: string,
    animMode: LightAnimationMode
  ): void {
    this.activeGarlandStyle = style;
    this.activePalette = palette;
    this.activeCustomColor = customColor;
    this.activeAnimMode = animMode;
  }

  /** 将当前所选灯型/配色/动效批量应用到已有全部灯串 */
  public applyLightStyleToAll(
    style: LightBulbStyle,
    palette: LightColorPalette,
    customColor: string,
    animMode: LightAnimationMode
  ): void {
    this.setLightOptions(style, palette, customColor, animMode);
    for (const g of this.garlands) {
      if (g.data.style !== 'flags' && g.data.style !== 'gold-tinsel') {
        g.data.style = style;
        g.data.palette = palette;
        g.data.customColor = customColor;
        g.data.animMode = animMode;
      }
    }
  }

  public setActiveOrnament(kind: OrnamentKind, color?: string): void {
    this.activeOrnamentKind = kind;
    if (color) {
      this.activeOrnamentColor = color;
    } else {
      const defaultColor: Record<OrnamentKind, string> = {
        wreath: '#237a46',
        stocking: '#d93848',
        sock: '#d93848',
        bell: '#ffd65c',
        bauble: '#e63946',
        cane: '#e63946',
        present: '#d93848',
        star: '#bde8ff',
      };
      this.activeOrnamentColor = defaultColor[kind];
    }
  }

  public getActiveOrnamentKind(): OrnamentKind {
    return this.activeOrnamentKind;
  }

  public getCounts(): { garlands: number; ornaments: number } {
    return { garlands: this.garlands.length, ornaments: this.ornaments.length };
  }

  /** 一键在屏幕顶边拉出三段自然下垂的圣诞灯幕（复刻 Deck the Desktop 顶部灯串） */
  public addScreenTopSwagLights(obstacles: ObstacleRect[], sound?: SoundEngine): void {
    const style = this.activeGarlandStyle;
    const segments: Array<[number, number]> = [
      [0.01, 0.34],
      [0.34, 0.67],
      [0.67, 0.99],
    ];
    for (const [x0, x1] of segments) {
      const data: GarlandData = {
        id: `garland-top-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        style,
        palette: this.activePalette,
        customColor: this.activeCustomColor,
        animMode: this.activeAnimMode,
        start: { type: 'top-edge', xRatio: x0, yRatio: 0.008 },
        end: { type: 'top-edge', xRatio: x1, yRatio: 0.008 },
        slack: 0.14,
      };
      this.garlands.push(this.buildGarlandRuntime(data, obstacles));
    }
    sound?.playBell(0.6, 1.15);
  }

  /** 一键给所有可见软件窗口顶边挂上物理灯串（拖动窗口时自动跟随） */
  public stringAllWindows(obstacles: ObstacleRect[], sound?: SoundEngine): number {
    let added = 0;
    for (const obs of obstacles) {
      if (obs.kind !== 'window') continue;
      const already = this.garlands.some((g) => g.data.attachedWindowId === obs.id);
      if (already) continue;

      const winSpan = Math.max(40, obs.width * 0.96);
      const data: GarlandData = {
        id: `garland-win-${obs.id}-${Date.now()}`,
        style: this.activeGarlandStyle,
        palette: this.activePalette,
        customColor: this.activeCustomColor,
        animMode: this.activeAnimMode,
        attachedWindowId: obs.id,
        start: {
          type: 'obstacle',
          obstacleId: obs.id,
          relX: 0.02,
          relY: 0.04,
          xRatio: (obs.x + 8) / this.width,
          yRatio: (obs.y + 8) / this.height,
        },
        end: {
          type: 'obstacle',
          obstacleId: obs.id,
          relX: 0.98,
          relY: 0.04,
          xRatio: (obs.x + obs.width - 8) / this.width,
          yRatio: (obs.y + 8) / this.height,
        },
        slack: this.computeNaturalSlack(winSpan, true),
      };
      this.garlands.push(this.buildGarlandRuntime(data, obstacles));
      added++;
    }
    if (added > 0) {
      sound?.playGiftChime();
    }
    return added;
  }

  public load(garlands: GarlandData[], ornaments: OrnamentData[], obstacles: ObstacleRect[]): void {
    this.garlands = garlands.map((g) => this.buildGarlandRuntime(g, obstacles));
    this.ornaments = ornaments.map((o) => {
      const pos = this.resolveOrnamentAnchorPos(o, obstacles);
      const hasPhysicalMount =
        Boolean(o.garlandId) ||
        o.anchor.type === 'obstacle' ||
        o.anchor.type === 'tree' ||
        o.anchor.type === 'house' ||
        o.anchor.type === 'top-edge';
      const isNearGround = pos.y >= this.height - 72;
      const attachedWindowId =
        o.anchor.type === 'obstacle' ? o.anchor.obstacleId : undefined;
      return {
        data: { ...o, anchor: { ...o.anchor } },
        x: pos.x,
        y: pos.y,
        prevX: pos.x,
        prevY: pos.y,
        anchorVx: 0,
        vx: 0,
        vy: 0,
        theta: 0,
        omega: 0,
        ropeLen: this.getDefaultRopeLen(o.kind),
        physicsState: hasPhysicalMount ? 'hanging' : isNearGround ? 'grounded' : 'falling',
        bounces: 0,
        attachedWindowId,
        lastRingAt: 0,
        lastBrushSoundAt: 0,
      };
    });
  }

  public serialize(): { garlands: GarlandData[]; ornaments: OrnamentData[] } {
    return {
      garlands: this.garlands.map((g) => ({
        ...g.data,
        start: { ...g.data.start },
        end: { ...g.data.end },
      })),
      ornaments: this.ornaments
        .filter((o) => o.physicsState !== 'falling')
        .map((o) => ({
          ...o.data,
          anchor: {
            ...o.data.anchor,
            xRatio: o.x / Math.max(1, this.width),
            yRatio: o.y / Math.max(1, this.height),
          },
        })),
    };
  }

  public clearAll(): void {
    this.garlands = [];
    this.ornaments = [];
    this.draftStart = null;
    this.draftCurrent = null;
  }

  public clearGarlandsOnly(): void {
    this.garlands = [];
    // 挂在已移除彩灯绳上的挂饰自然脱钩坠落，不再凭空悬停
    for (const o of this.ornaments) {
      if (o.data.garlandId && o.physicsState === 'hanging') {
        o.data.garlandId = undefined;
        o.data.garlandT = undefined;
        o.physicsState = 'falling';
        o.vx = (Math.random() - 0.5) * 32;
        o.vy = 10;
        o.omega += (Math.random() - 0.5) * 4.5;
      }
    }
  }

  public clearOrnamentsOnly(): void {
    this.ornaments = [];
  }

  public getGarlandNodes(id: string): Array<{ x: number; y: number }> | null {
    const found = this.garlands.find((g) => g.data.id === id);
    return found ? found.nodes.map((n) => ({ x: n.x, y: n.y })) : null;
  }

  public getOrnamentIds(): string[] {
    return this.ornaments.map((o) => o.data.id);
  }

  public getOrnamentState(id: string): {
    theta: number;
    omega: number;
    angle: number;
    angularVel: number;
    ropeLen: number;
    physicsState: OrnamentPhysicsState;
    x: number;
    y: number;
    attachedWindowId?: string;
  } | null {
    const found = this.ornaments.find((o) => o.data.id === id);
    if (!found) return null;
    return {
      theta: found.theta,
      omega: found.omega,
      angle: found.theta,
      angularVel: found.omega,
      ropeLen: found.ropeLen,
      physicsState: found.physicsState,
      x: found.x,
      y: found.y,
      attachedWindowId: found.attachedWindowId,
    };
  }

  /** 主动使挂在指定软件窗口上的挂饰脱钩并随重力自然坠落（窗口晃动/关闭回调可直接调用） */
  public detachWindowOrnaments(obstacleId: string, impulseX = 0): number {
    let detached = 0;
    for (const o of this.ornaments) {
      const boundWin =
        o.attachedWindowId === obstacleId ||
        (o.data.anchor.type === 'obstacle' && o.data.anchor.obstacleId === obstacleId) ||
        o.groundedObstacleId === obstacleId;
      if (!boundWin || o.physicsState === 'falling') continue;

      o.physicsState = 'falling';
      o.attachedWindowId = undefined;
      o.groundedObstacleId = undefined;
      o.data.anchor = {
        type: 'free',
        xRatio: o.x / Math.max(1, this.width),
        yRatio: o.y / Math.max(1, this.height),
      };
      o.vx = Math.max(-240, Math.min(240, impulseX * 0.45 + o.anchorVx * 0.28 + (Math.random() - 0.5) * 44));
      o.vy = -18 + Math.random() * 26;
      o.omega += (Math.random() > 0.5 ? 1 : -1) * (3.2 + Math.random() * 3.5);
      o.bounces = 0;
      detached++;
    }
    return detached;
  }

  public impulseOrnament(id: string, deltaOmega: number): void {
    const found = this.ornaments.find((o) => o.data.id === id);
    if (found) {
      found.omega += deltaOmega;
    }
  }

  /** 获取彩灯串当前锚点与节点快照（供右键「拖拽移动」取消时无损还原） */
  public getGarlandAnchorSnapshot(id: string): GarlandAnchorSnapshot | null {
    const g = this.garlands.find((item) => item.data.id === id);
    if (!g) return null;
    return {
      start: { ...g.data.start },
      end: { ...g.data.end },
      attachedWindowId: g.data.attachedWindowId,
      nodes: g.nodes.map((n) => ({ x: n.x, y: n.y })),
    };
  }

  /** 将彩灯串还原至指定快照（Esc/右键取消拖拽） */
  public restoreGarlandAnchorSnapshot(id: string, snap: GarlandAnchorSnapshot): boolean {
    const g = this.garlands.find((item) => item.data.id === id);
    if (!g) return false;
    g.data.start = { ...snap.start };
    g.data.end = { ...snap.end };
    g.data.attachedWindowId = snap.attachedWindowId;
    if (snap.nodes.length === g.nodes.length) {
      for (let i = 0; i < g.nodes.length; i++) {
        g.nodes[i].x = snap.nodes[i].x;
        g.nodes[i].y = snap.nodes[i].y;
        g.nodes[i].ox = snap.nodes[i].x;
        g.nodes[i].oy = snap.nodes[i].y;
      }
      g.prevMidX = (g.nodes[0].x + g.nodes[g.nodes.length - 1].x) * 0.5;
      g.prevMidY = (g.nodes[0].y + g.nodes[g.nodes.length - 1].y) * 0.5;
    }
    return true;
  }

  /** 将整条彩灯串及其所有质点平移 (dx, dy)（自动解绑原窗口并实时 1:1 跟随鼠标拖拽） */
  public moveGarlandBy(id: string, dx: number, dy: number): boolean {
    const g = this.garlands.find((item) => item.data.id === id);
    if (!g || g.nodes.length < 2) return false;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return false;

    const first = g.nodes[0];
    const last = g.nodes[g.nodes.length - 1];
    const newStartX = Math.max(4, Math.min(this.width - 4, first.x + dx));
    const newStartY = Math.max(4, Math.min(this.height - 4, first.y + dy));
    const actualDx = newStartX - first.x;
    const actualDy = newStartY - first.y;

    for (const n of g.nodes) {
      n.x += actualDx;
      n.y += actualDy;
      n.ox += actualDx;
      n.oy += actualDy;
    }

    const safeW = Math.max(1, this.width);
    const safeH = Math.max(1, this.height);
    g.data.attachedWindowId = undefined;
    g.data.start = {
      type: 'free',
      xRatio: g.nodes[0].x / safeW,
      yRatio: g.nodes[0].y / safeH,
    };
    g.data.end = {
      type: 'free',
      xRatio: last.x / safeW,
      yRatio: last.y / safeH,
    };
    g.prevMidX = (g.nodes[0].x + last.x) * 0.5;
    g.prevMidY = (g.nodes[0].y + last.y) * 0.5;
    return true;
  }

  /** 获取单个挂饰当前位置与锚点快照 */
  public getOrnamentPosition(id: string): { x: number; y: number } | null {
    const o = this.ornaments.find((item) => item.data.id === id);
    return o ? { x: o.x, y: o.y } : null;
  }

  public getOrnamentSnapshot(id: string): OrnamentPositionSnapshot | null {
    const o = this.ornaments.find((item) => item.data.id === id);
    if (!o) return null;
    return {
      x: o.x,
      y: o.y,
      anchor: { ...o.data.anchor },
      garlandId: o.data.garlandId,
      garlandT: o.data.garlandT,
      attachedWindowId: o.attachedWindowId,
      groundedObstacleId: o.groundedObstacleId,
      groundedOffsetX: o.groundedOffsetX,
      groundedOffsetY: o.groundedOffsetY,
      physicsState: o.physicsState,
    };
  }

  public restoreOrnamentSnapshot(id: string, snap: OrnamentPositionSnapshot): boolean {
    const o = this.ornaments.find((item) => item.data.id === id);
    if (!o) return false;
    o.x = snap.x;
    o.y = snap.y;
    o.prevX = snap.x;
    o.prevY = snap.y;
    o.data.anchor = { ...snap.anchor };
    o.data.garlandId = snap.garlandId;
    o.data.garlandT = snap.garlandT;
    o.attachedWindowId = snap.attachedWindowId;
    o.groundedObstacleId = snap.groundedObstacleId;
    o.groundedOffsetX = snap.groundedOffsetX;
    o.groundedOffsetY = snap.groundedOffsetY;
    o.physicsState = snap.physicsState;
    o.vx = 0;
    o.vy = 0;
    return true;
  }

  /** 将单个挂饰实时定位至 (x, y)（供右键「拖拽移动」跟随与落地安放） */
  public setOrnamentPosition(
    id: string,
    x: number,
    y: number,
    obstacles: ObstacleRect[] = []
  ): boolean {
    const o = this.ornaments.find((item) => item.data.id === id);
    if (!o || !Number.isFinite(x) || !Number.isFinite(y)) return false;

    const cx = Math.max(8, Math.min(this.width - 8, x));
    const cy = Math.max(8, Math.min(this.height - 8, y));
    const safeW = Math.max(1, this.width);
    const safeH = Math.max(1, this.height);

    o.x = cx;
    o.y = cy;
    o.prevX = cx;
    o.prevY = cy;
    o.vx = 0;
    o.vy = 0;
    o.data.garlandId = undefined;
    o.data.garlandT = undefined;
    o.groundedObstacleId = undefined;
    o.groundedOffsetX = undefined;
    o.groundedOffsetY = undefined;

    // 若落在某可见软件窗口边框/内部附近，自动绑定该窗口随动；否则以自由锚点稳定悬挂于目标坐标
    const hitWin = obstacles.find(
      (obs) =>
        obs.kind === 'window' &&
        cx >= obs.x - 6 &&
        cx <= obs.x + obs.width + 6 &&
        cy >= obs.y - 8 &&
        cy <= obs.y + obs.height + 8
    );

    if (hitWin) {
      o.attachedWindowId = hitWin.id;
      o.data.attachedWindowId = hitWin.id;
      o.data.anchor = {
        type: 'obstacle',
        obstacleId: hitWin.id,
        offsetX: cx - hitWin.x,
        offsetY: cy - hitWin.y,
        relX: (cx - hitWin.x) / Math.max(1, hitWin.width),
        relY: (cy - hitWin.y) / Math.max(1, hitWin.height),
        xRatio: cx / safeW,
        yRatio: cy / safeH,
      };
    } else {
      o.attachedWindowId = undefined;
      o.data.attachedWindowId = undefined;
      o.data.anchor = {
        type: 'free',
        xRatio: cx / safeW,
        yRatio: cy / safeH,
      };
    }

    o.physicsState = 'hanging';
    return true;
  }

  private buildGarlandRuntime(data: GarlandData, obstacles: ObstacleRect[]): GarlandRuntime {
    const p0 = this.resolveAnchor(data.start, obstacles);
    const p1 = this.resolveAnchor(data.end, obstacles);
    const span = Math.max(40, Math.hypot(p1.x - p0.x, p1.y - p0.y));
    const effSlack = this.computeNaturalSlack(span, Boolean(data.attachedWindowId), data.slack);
    const segLen = (span * (1 + effSlack)) / ROPE_SEGMENTS;
    // 由悬链松弛系数反推近似初始垂深，确保初始形态即自然贴合重力曲线
    const initSag = Math.sqrt(Math.max(0, (3 * effSlack) / 8)) * span;

    const nodes: VerletNode[] = [];
    for (let i = 0; i <= ROPE_SEGMENTS; i++) {
      const t = i / ROPE_SEGMENTS;
      const sag = this.sampleCatenaryProfile(t) * initSag;
      const x = p0.x + (p1.x - p0.x) * t;
      const y = p0.y + (p1.y - p0.y) * t + sag;
      nodes.push({ x, y, ox: x, oy: y });
    }

    return {
      data: { ...data, slack: effSlack, start: { ...data.start }, end: { ...data.end } },
      nodes,
      segLen,
      prevMidX: (p0.x + p1.x) * 0.5,
      prevMidY: (p0.y + p1.y) * 0.5,
      anchorVx: 0,
      anchorVy: 0,
    };
  }

  public resolveAnchor(ref: AnchorRef, obstacles: ObstacleRect[]): { x: number; y: number } {
    if (ref.type === 'obstacle' && ref.obstacleId) {
      const found = obstacles.find((o) => o.id === ref.obstacleId);
      if (found) {
        const rx = ref.relX !== undefined ? found.x + found.width * ref.relX : found.x + (ref.offsetX ?? found.width * 0.5);
        const ry = ref.relY !== undefined ? found.y + found.height * ref.relY : found.y + (ref.offsetY ?? 0);
        return { x: rx, y: ry };
      }
    }
    return {
      x: ref.xRatio * this.width,
      y: ref.yRatio * this.height,
    };
  }

  private isAnchorHidden(ref: AnchorRef, obstacles: ObstacleRect[]): boolean {
    if (ref.type === 'obstacle' && ref.obstacleId) {
      return !obstacles.some((o) => o.id === ref.obstacleId);
    }
    return false;
  }

  private sampleGarlandPoint(garlandId: string, t: number): { x: number; y: number } | null {
    const g = this.garlands.find((item) => item.data.id === garlandId);
    if (!g || g.nodes.length < 2) return null;
    const clamped = Math.max(0.05, Math.min(0.95, t));
    const exact = clamped * (g.nodes.length - 1);
    const idx = Math.min(g.nodes.length - 2, Math.floor(exact));
    const frac = exact - idx;
    const a = g.nodes[idx];
    const b = g.nodes[idx + 1];
    return {
      x: a.x + (b.x - a.x) * frac,
      y: a.y + (b.y - a.y) * frac,
    };
  }

  private resolveOrnamentAnchorPos(o: OrnamentData, obstacles: ObstacleRect[]): { x: number; y: number } {
    if (o.garlandId && o.garlandT !== undefined) {
      const pt = this.sampleGarlandPoint(o.garlandId, o.garlandT);
      if (pt) return pt;
    }
    return this.resolveAnchor(o.anchor, obstacles);
  }

  /** 合并最新前馈预测窗位，保证多窗高速拖动时彩灯/挂饰遮挡裁剪边缘与窗口零缝隙对齐 */
  private buildEffectiveObstacles(obstacles: ObstacleRect[]): ObstacleRect[] {
    if (!obstacles || obstacles.length === 0) return [];
    const result: ObstacleRect[] = new Array(obstacles.length);
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (!isWindowObstacle(obs)) {
        result[i] = obs;
        continue;
      }
      const st = this.winLeadStates.get(obs.id);
      if (st && (st.leadX !== 0 || st.leadY !== 0)) {
        result[i] = { ...obs, x: obs.x + st.leadX, y: obs.y + st.leadY };
      } else {
        result[i] = obs;
      }
    }
    return result;
  }

  /** 解析彩灯串归属的软件窗口 ID（两端挂在同一窗或单端挂窗时返回该窗口 ID） */
  private getGarlandWindowId(g: GarlandRuntime, obstacles: ObstacleRect[]): string | undefined {
    const isTrackedWin = (id: string | undefined): boolean =>
      Boolean(id) && obstacles.some((o) => isWindowObstacle(o) && o.id === id);

    if (g.data.attachedWindowId && isTrackedWin(g.data.attachedWindowId)) {
      return g.data.attachedWindowId;
    }
    const startWin =
      g.data.start.type === 'obstacle' && isTrackedWin(g.data.start.obstacleId)
        ? g.data.start.obstacleId
        : undefined;
    const endWin =
      g.data.end.type === 'obstacle' && isTrackedWin(g.data.end.obstacleId)
        ? g.data.end.obstacleId
        : undefined;
    if (startWin && (!endWin || startWin === endWin)) return startWin;
    if (endWin && !startWin) return endWin;
    if (startWin && endWin) {
      // 两端跨挂在不同软件窗口上时，归属两者中更靠顶层的窗口，仅被排在两窗之上的第三窗口遮挡
      const total = obstacles.length;
      const idxA = obstacles.findIndex((o) => o.id === startWin);
      const idxB = obstacles.findIndex((o) => o.id === endWin);
      if (idxA >= 0 && idxB >= 0) {
        const zA = getEffectiveWindowZ(obstacles[idxA], idxA, total);
        const zB = getEffectiveWindowZ(obstacles[idxB], idxB, total);
        return zA > zB || (zA === zB && idxA < idxB) ? startWin : endWin;
      }
      return startWin;
    }
    return undefined;
  }

  /** 解析彩灯串需要被挖空裁剪的所有更上层软件窗口 */
  private getGarlandOccluders(g: GarlandRuntime, obstacles: ObstacleRect[]): ObstacleRect[] {
    const winId = this.getGarlandWindowId(g, obstacles);
    return winId ? getOccludingWindows(winId, obstacles) : [];
  }

  /** 解析挂饰归属的软件窗口 ID（覆盖窗角挂饰、窗顶落停挂饰及挂在窗附着彩灯上的挂饰） */
  private getOrnamentWindowId(o: OrnamentRuntime, obstacles: ObstacleRect[]): string | undefined {
    const isTrackedWin = (id: string | undefined): boolean =>
      Boolean(id) && obstacles.some((oRect) => isWindowObstacle(oRect) && oRect.id === id);

    if (o.physicsState === 'grounded') {
      return isTrackedWin(o.groundedObstacleId) ? o.groundedObstacleId : undefined;
    }
    const directId =
      o.attachedWindowId ??
      o.data.attachedWindowId ??
      (o.data.anchor.type === 'obstacle' ? o.data.anchor.obstacleId : undefined);
    if (directId && isTrackedWin(directId)) {
      return directId;
    }
    if (o.data.garlandId) {
      const parentGarland = this.garlands.find((g) => g.data.id === o.data.garlandId);
      if (parentGarland) {
        return this.getGarlandWindowId(parentGarland, obstacles);
      }
    }
    return undefined;
  }

  /** 解析挂饰需要被挖空裁剪的所有更上层软件窗口 */
  private getOrnamentOccluders(o: OrnamentRuntime, obstacles: ObstacleRect[]): ObstacleRect[] {
    const winId = this.getOrnamentWindowId(o, obstacles);
    return winId ? getOccludingWindows(winId, obstacles) : [];
  }

  /** 智能磁吸点检测（支持彩灯绳索、软件窗口顶/底/右上花环角、桌面图标边缘、圣诞树、屏幕顶边） */
  public findSnapCandidate(
    x: number,
    y: number,
    obstacles: ObstacleRect[],
    sceneSnaps: SnapPoint[],
    allowGarlandSnap: boolean
  ): SnapCandidate {
    let best: SnapCandidate | null = null;
    let bestDist = 36;

    // 1. 挂饰优先磁吸到已有彩灯绳索上（跳过被上层窗口遮挡的绳索节点）
    if (allowGarlandSnap) {
      for (const g of this.garlands) {
        if (this.isAnchorHidden(g.data.start, obstacles) || this.isAnchorHidden(g.data.end, obstacles)) continue;
        const gWinId = this.getGarlandWindowId(g, obstacles);
        for (let i = 1; i < g.nodes.length - 1; i++) {
          const n = g.nodes[i];
          if (gWinId && isPointOccludedByUpperWindow(n.x, n.y, gWinId, obstacles)) continue;
          const d = Math.hypot(x - n.x, y - n.y);
          if (d < bestDist) {
            bestDist = d;
            const t = i / (g.nodes.length - 1);
            best = {
              x: n.x,
              y: n.y,
              garlandId: g.data.id,
              garlandT: t,
              anchor: { type: 'free', xRatio: n.x / this.width, yRatio: n.y / this.height },
              label: '吸附彩灯',
            };
          }
        }
      }
    }

    // 2. 磁吸到真实/模拟软件窗口（按从顶到底序优先顶层可见窗口）或桌面图标的关键边缘点
    const orderedObs: ObstacleRect[] = [
      ...sortWindowsBackToFront(obstacles).reverse(),
      ...obstacles.filter((o) => !isWindowObstacle(o)),
    ];
    for (const obs of orderedObs) {
      const isWin = isWindowObstacle(obs);
      const pts: Array<[number, number, number, number, string]> = isWin
        ? [
            [obs.x + 8, obs.y + 4, 8 / obs.width, 4 / obs.height, '窗口左上'],
            [obs.x + obs.width * 0.5, obs.y + 4, 0.5, 4 / obs.height, '窗口顶中'],
            [obs.x + obs.width - 8, obs.y + 4, (obs.width - 8) / obs.width, 4 / obs.height, '窗口右上'],
            [obs.x + obs.width * 0.9, obs.y + obs.height * 0.22, 0.9, 0.22, '窗角花环位'],
            [obs.x + obs.width * 0.25, obs.y + obs.height - 2, 0.25, 0.99, '窗口底左'],
            [obs.x + obs.width * 0.5, obs.y + obs.height - 2, 0.5, 0.99, '窗口底中'],
            [obs.x + obs.width * 0.75, obs.y + obs.height - 2, 0.75, 0.99, '窗口底右'],
          ]
        : [
            [obs.x + 4, obs.y, 4 / obs.width, 0, '图标左上'],
            [obs.x + obs.width * 0.5, obs.y, 0.5, 0, '图标顶边'],
            [obs.x + obs.width - 4, obs.y, (obs.width - 4) / obs.width, 0, '图标右上'],
          ];

      for (const [px, py, relX, relY, tag] of pts) {
        if (isWin && isPointOccludedByUpperWindow(px, py, obs.id, obstacles)) continue;
        const d = Math.hypot(x - px, y - py);
        if (d < bestDist) {
          bestDist = d;
          best = {
            x: px,
            y: py,
            anchor: {
              type: 'obstacle',
              obstacleId: obs.id,
              offsetX: px - obs.x,
              offsetY: py - obs.y,
              relX,
              relY,
              xRatio: px / this.width,
              yRatio: py / this.height,
            },
            label: tag,
          };
        }
      }

      // 若挂饰直接点击在软件窗口内部任意位置（例如把花环贴在窗口内），优先绑定未被遮挡的最顶层窗口！
      if (allowGarlandSnap && !best && isWin) {
        if (
          x >= obs.x + 12 &&
          x <= obs.x + obs.width - 12 &&
          y >= obs.y + 12 &&
          y <= obs.y + obs.height - 12 &&
          !isPointOccludedByUpperWindow(x, y, obs.id, obstacles)
        ) {
          best = {
            x,
            y,
            anchor: {
              type: 'obstacle',
              obstacleId: obs.id,
              offsetX: x - obs.x,
              offsetY: y - obs.y,
              relX: (x - obs.x) / obs.width,
              relY: (y - obs.y) / obs.height,
              xRatio: x / this.width,
              yRatio: y / this.height,
            },
            label: '贴附到窗口',
          };
        }
      }
    }

    // 3. 磁吸到圣诞树梢与木屋屋檐
    for (const sp of sceneSnaps) {
      const d = Math.hypot(x - sp.x, y - sp.y);
      if (d < bestDist) {
        bestDist = d;
        best = {
          x: sp.x,
          y: sp.y,
          anchor: {
            type: sp.type,
            xRatio: sp.x / this.width,
            yRatio: sp.y / this.height,
          },
          label: sp.label,
        };
      }
    }

    // 4. 吸附屏幕顶边
    if (!best && y <= 28) {
      return {
        x,
        y: 8,
        anchor: { type: 'top-edge', xRatio: x / this.width, yRatio: 8 / this.height },
        label: '屏幕顶边',
      };
    }

    return (
      best ?? {
        x,
        y,
        anchor: { type: 'free', xRatio: x / this.width, yRatio: y / this.height },
      }
    );
  }

  /**
   * 汇总当前场景全部真实可悬挂物理锚点：
   * - 打开的软件窗口顶框、左右窗角、底边挂点与图标顶边
   * - 已挂好的彩灯绳弧线节点
   * - 圣诞树枝梢与木屋屋檐挂钩（sceneSnaps）及外部额外传入锚点
   */
  public collectPhysicalAnchors(
    obstacles: ObstacleRect[],
    sceneSnaps: SnapPoint[] = [],
    extraAnchors: OrnamentAnchor[] = []
  ): OrnamentAnchor[] {
    const anchors: OrnamentAnchor[] = [...extraAnchors];

    // 1. 已挂好的彩灯绳弧线挂点（过滤被更上层窗口遮挡的节点）
    for (const g of this.garlands) {
      if (this.isAnchorHidden(g.data.start, obstacles) || this.isAnchorHidden(g.data.end, obstacles)) continue;
      const gWinId = this.getGarlandWindowId(g, obstacles);
      const last = g.nodes.length - 1;
      for (let i = 1; i < last; i++) {
        const n = g.nodes[i];
        if (gWinId && isPointOccludedByUpperWindow(n.x, n.y, gWinId, obstacles)) continue;
        anchors.push({
          id: `anchor-garland-${g.data.id}-${i}`,
          kind: 'garland-rope',
          x: n.x,
          y: n.y,
          label: '彩灯挂点',
          garlandId: g.data.id,
          garlandT: i / last,
          refType: 'free',
        });
      }
    }

    // 2. 打开的软件窗口顶框/窗角/底边（过滤被上层窗口压住的锚点）与桌面图标顶边
    for (const obs of obstacles) {
      const isWin = isWindowObstacle(obs);
      const safeW = Math.max(1, obs.width);
      const safeH = Math.max(1, obs.height);
      const topY = Math.max(3, obs.y + 4);

      if (isWin) {
        const winPts: Array<[string, OrnamentAnchorKind, number, number, string]> = [
          ['tl', 'window-corner', obs.x + 8, topY, '窗左上角'],
          ['tq1', 'window-edge', obs.x + obs.width * 0.25, topY, '窗口顶框'],
          ['tm', 'window-edge', obs.x + obs.width * 0.5, topY, '窗口顶中'],
          ['tq3', 'window-edge', obs.x + obs.width * 0.75, topY, '窗口顶框'],
          ['tr', 'window-corner', obs.x + obs.width - 8, topY, '窗右上角'],
          ['wreath', 'window-corner', obs.x + obs.width * 0.9, obs.y + obs.height * 0.2, '窗角花环位'],
          ['bl', 'window-edge', obs.x + obs.width * 0.25, obs.y + obs.height - 2, '窗口底左'],
          ['bm', 'window-edge', obs.x + obs.width * 0.5, obs.y + obs.height - 2, '窗口底中'],
          ['br', 'window-edge', obs.x + obs.width * 0.75, obs.y + obs.height - 2, '窗口底右'],
        ];
        for (const [tag, kind, px, py, label] of winPts) {
          if (isPointOccludedByUpperWindow(px, py, obs.id, obstacles)) continue;
          anchors.push({
            id: `anchor-win-${obs.id}-${tag}`,
            kind,
            x: px,
            y: py,
            label,
            obstacleId: obs.id,
            offsetX: px - obs.x,
            offsetY: py - obs.y,
            relX: (px - obs.x) / safeW,
            relY: (py - obs.y) / safeH,
            refType: 'obstacle',
          });
        }
      } else {
        const iconPts: Array<[string, number, string]> = [
          ['il', obs.x + 4, '图标左上'],
          ['im', obs.x + obs.width * 0.5, '图标顶边'],
          ['ir', obs.x + obs.width - 4, '图标右上'],
        ];
        for (const [tag, px, label] of iconPts) {
          anchors.push({
            id: `anchor-icon-${obs.id}-${tag}`,
            kind: 'window-edge',
            x: px,
            y: obs.y,
            label,
            obstacleId: obs.id,
            offsetX: px - obs.x,
            offsetY: 0,
            relX: (px - obs.x) / safeW,
            relY: 0,
            refType: 'obstacle',
          });
        }
      }
    }

    // 3. 圣诞树枝梢与木屋屋檐挂钩
    for (let i = 0; i < sceneSnaps.length; i++) {
      const sp = sceneSnaps[i];
      anchors.push({
        id: `anchor-scene-${sp.type}-${i}`,
        kind: sp.type === 'tree' ? 'tree-bough' : 'eave',
        x: sp.x,
        y: sp.y,
        label: sp.label || (sp.type === 'tree' ? '圣诞树枝梢' : '屋檐挂钩'),
        refType: sp.type,
      });
    }

    return anchors;
  }

  /** 在物理锚点集合中查找吸附半径（默认 42px）内最近的有效挂钩；远离所有锚点时严格返回 null（严禁凭空悬浮） */
  public findNearestAnchor(
    x: number,
    y: number,
    anchors: OrnamentAnchor[],
    maxRadius = 42
  ): OrnamentAnchor | null {
    let best: OrnamentAnchor | null = null;
    let bestDist = maxRadius;

    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      const d = Math.hypot(x - a.x, y - a.y);
      if (d <= bestDist) {
        bestDist = d;
        best = a;
      }
    }

    // 仅当紧贴屏幕顶部极窄挂钩区（y <= 22px）且无其他更近锚点时，提供顶缘挂钩
    if (!best && y <= 22) {
      return {
        id: `anchor-top-${Math.round(x)}`,
        kind: 'eave',
        x,
        y: 6,
        label: '屏幕顶缘挂钩',
        refType: 'top-edge',
      };
    }

    return best;
  }

  public updateHoverSnap(
    x: number,
    y: number,
    tool: 'lights' | 'ornament' | 'none',
    obstacles: ObstacleRect[],
    sceneSnaps: SnapPoint[],
    extraAnchors: OrnamentAnchor[] = []
  ): void {
    this.hoverTool = tool;
    if (tool === 'none') {
      this.hoveredSnap = null;
      this.hoveredAnchor = null;
      this.hoverPointer = null;
      return;
    }
    this.hoverPointer = { x, y };
    if (tool === 'ornament') {
      const anchors = this.collectPhysicalAnchors(obstacles, sceneSnaps, extraAnchors);
      this.hoveredAnchor = this.findNearestAnchor(x, y, anchors, 42);
      this.hoveredSnap = this.hoveredAnchor
        ? {
            x: this.hoveredAnchor.x,
            y: this.hoveredAnchor.y,
            anchor: this.anchorToRef(this.hoveredAnchor),
            garlandId: this.hoveredAnchor.garlandId,
            garlandT: this.hoveredAnchor.garlandT,
            label: this.hoveredAnchor.label,
          }
        : null;
      return;
    }
    this.hoveredAnchor = null;
    this.hoveredSnap = this.findSnapCandidate(x, y, obstacles, sceneSnaps, false);
  }

  private anchorToRef(a: OrnamentAnchor): AnchorRef {
    if (a.obstacleId) {
      return {
        type: 'obstacle',
        obstacleId: a.obstacleId,
        offsetX: a.offsetX,
        offsetY: a.offsetY,
        relX: a.relX,
        relY: a.relY,
        xRatio: a.x / Math.max(1, this.width),
        yRatio: a.y / Math.max(1, this.height),
      };
    }
    return {
      type: a.refType ?? (a.kind === 'tree-bough' ? 'tree' : a.kind === 'eave' ? 'house' : 'free'),
      xRatio: a.x / Math.max(1, this.width),
      yRatio: a.y / Math.max(1, this.height),
    };
  }

  public beginGarlandDrag(x: number, y: number, obstacles: ObstacleRect[], sceneSnaps: SnapPoint[]): void {
    const snap = this.findSnapCandidate(x, y, obstacles, sceneSnaps, false);
    this.draftStart = snap;
    this.draftCurrent = snap;
  }

  public moveGarlandDrag(x: number, y: number, obstacles: ObstacleRect[], sceneSnaps: SnapPoint[]): void {
    if (!this.draftStart) return;
    this.draftCurrent = this.findSnapCandidate(x, y, obstacles, sceneSnaps, false);
  }

  public endGarlandDrag(obstacles: ObstacleRect[], sound: SoundEngine): boolean {
    if (!this.draftStart || !this.draftCurrent) {
      this.draftStart = null;
      this.draftCurrent = null;
      return false;
    }
    const dist = Math.hypot(this.draftCurrent.x - this.draftStart.x, this.draftCurrent.y - this.draftStart.y);
    const start = this.draftStart;
    const end = this.draftCurrent;
    this.draftStart = null;
    this.draftCurrent = null;

    if (dist < 40) return false;

    const isWinAttached = start.anchor.type === 'obstacle' && end.anchor.type === 'obstacle' && start.anchor.obstacleId === end.anchor.obstacleId;
    const data: GarlandData = {
      id: `garland-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      style: this.activeGarlandStyle,
      palette: this.activePalette,
      customColor: this.activeCustomColor,
      animMode: this.activeAnimMode,
      attachedWindowId: isWinAttached ? start.anchor.obstacleId : undefined,
      start: start.anchor,
      end: end.anchor,
      slack: this.computeNaturalSlack(dist, isWinAttached),
    };
    this.garlands.push(this.buildGarlandRuntime(data, obstacles));
    sound.playToggleClick();
    return true;
  }

  /**
   * 放置节日挂饰：
   * - 42px 内命中真实物理锚点（窗口顶框/窗角、圣诞树枝梢、彩灯绳弧线、屋檐挂钩）-> 牢牢挂载并随锚点同步与阻尼摆动
   * - 空无一物的半空 -> 严禁凭空悬浮！立即以重力自由落体坠向下方窗口顶面或底部雪地，弹跳半陷进雪堆！
   */
  public placeOrnament(
    x: number,
    y: number,
    obstacles: ObstacleRect[],
    sceneSnaps: SnapPoint[],
    sound: SoundEngine,
    extraAnchors: OrnamentAnchor[] = []
  ): boolean {
    const anchors = this.collectPhysicalAnchors(obstacles, sceneSnaps, extraAnchors);
    const nearest = this.findNearestAnchor(x, y, anchors, 42);
    const ropeLen = this.getDefaultRopeLen(this.activeOrnamentKind);
    const id = `orn-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    if (nearest) {
      const ref = this.anchorToRef(nearest);
      const data: OrnamentData = {
        id,
        kind: this.activeOrnamentKind,
        color: this.activeOrnamentColor,
        anchor: ref,
        garlandId: nearest.garlandId,
        garlandT: nearest.garlandT,
        attachedWindowId: nearest.obstacleId,
        ropeLen,
      };
      this.ornaments.push({
        data,
        x: nearest.x,
        y: nearest.y,
        prevX: nearest.x,
        prevY: nearest.y,
        anchorVx: 0,
        vx: 0,
        vy: 0,
        theta: data.kind === 'wreath' || data.kind === 'present' ? 0 : 0.28 * (Math.random() > 0.5 ? 1 : -1),
        omega: data.kind === 'wreath' || data.kind === 'present' ? 0 : (Math.random() > 0.5 ? 1 : -1) * 1.6,
        ropeLen,
        physicsState: 'hanging',
        bounces: 0,
        attachedWindowId: nearest.obstacleId,
        lastRingAt: 0,
        lastBrushSoundAt: 0,
      });
      if (data.kind === 'bell') {
        sound.playBell(0.78);
        this.spawnChimeSparks(nearest.x, nearest.y + 16, '#ffe285');
      } else {
        sound.playToggleClick();
        this.spawnChimeSparks(nearest.x, nearest.y + 6, '#fff2c2');
      }
      return true;
    }

    // 半空无锚点：严禁悬浮，立即以自由落体坠落！
    const data: OrnamentData = {
      id,
      kind: this.activeOrnamentKind,
      color: this.activeOrnamentColor,
      anchor: {
        type: 'free',
        xRatio: x / Math.max(1, this.width),
        yRatio: y / Math.max(1, this.height),
      },
    };
    this.ornaments.push({
      data,
      x,
      y,
      prevX: x,
      prevY: y,
      anchorVx: 0,
      vx: (Math.random() - 0.5) * 34,
      vy: 14,
      theta: (Math.random() - 0.5) * 0.4,
      omega: (Math.random() > 0.5 ? 1 : -1) * (2.8 + Math.random() * 2.8),
      ropeLen,
      physicsState: 'falling',
      bounces: 0,
      lastRingAt: 0,
      lastBrushSoundAt: 0,
    });
    sound.playToggleClick();
    return true;
  }

  private pointToSegmentDist(
    px: number,
    py: number,
    ax: number,
    ay: number,
    bx: number,
    by: number
  ): number {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-4) return Math.hypot(px - ax, py - ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  private isPointNearGarland(px: number, py: number, g: GarlandRuntime, threshold = 18): boolean {
    const nodes = g.nodes;
    if (nodes.length === 0) return false;
    if (nodes.length === 1) {
      return Math.hypot(px - nodes[0].x, py - nodes[0].y) <= threshold;
    }
    for (let k = 0; k < nodes.length - 1; k++) {
      if (
        this.pointToSegmentDist(px, py, nodes[k].x, nodes[k].y, nodes[k + 1].x, nodes[k + 1].y) <=
        threshold
      ) {
        return true;
      }
    }
    return false;
  }

  /** 探测光标下可编辑/删除的挂饰或彩灯串任意一段（自动跳过被上层软件窗口遮挡的下层装扮） */
  public hitTestDeletable(
    x: number,
    y: number
  ): { kind: 'ornament' | 'garland'; label: string; x: number; y: number; radius: number } | null {
    const effObs = this.buildEffectiveObstacles(this.lastObstacles);
    for (let i = this.ornaments.length - 1; i >= 0; i--) {
      const o = this.ornaments[i];
      const oWinId = this.getOrnamentWindowId(o, effObs);
      if (oWinId && isPointOccludedByUpperWindow(x, y, oWinId, effObs)) continue;
      const hitY = o.data.kind === 'wreath' || o.data.kind === 'present' ? o.y : o.y + 16;
      if (Math.hypot(x - o.x, y - hitY) <= 28) {
        return { kind: 'ornament', label: '节日挂饰', x: o.x, y: hitY, radius: 24 };
      }
    }
    for (let i = this.garlands.length - 1; i >= 0; i--) {
      const g = this.garlands[i];
      const gWinId = this.getGarlandWindowId(g, effObs);
      if (gWinId && isPointOccludedByUpperWindow(x, y, gWinId, effObs)) continue;
      if (this.isPointNearGarland(x, y, g, 18)) {
        return { kind: 'garland', label: '彩灯串', x, y, radius: 20 };
      }
    }
    return null;
  }

  /** 精确探测光标处的单个挂饰数据（供右键集成编辑小卡片使用，跳过被上层软件窗口遮挡的挂饰） */
  public getOrnamentAt(x: number, y: number): OrnamentData | null {
    const effObs = this.buildEffectiveObstacles(this.lastObstacles);
    for (let i = this.ornaments.length - 1; i >= 0; i--) {
      const o = this.ornaments[i];
      const oWinId = this.getOrnamentWindowId(o, effObs);
      if (oWinId && isPointOccludedByUpperWindow(x, y, oWinId, effObs)) continue;
      const hitY = o.data.kind === 'wreath' || o.data.kind === 'present' ? o.y : o.y + 16;
      if (Math.hypot(x - o.x, y - hitY) <= 28) {
        return { ...o.data, anchor: { ...o.data.anchor } };
      }
    }
    return null;
  }

  /** 按 ID 编辑单个挂饰的款式、配色或缩放比例 */
  public updateOrnament(
    id: string,
    patch: Partial<Pick<OrnamentData, 'kind' | 'color' | 'scale'>>
  ): boolean {
    const found = this.ornaments.find((o) => o.data.id === id);
    if (!found) return false;
    if (patch.kind !== undefined) {
      found.data.kind = patch.kind;
      found.ropeLen = this.getDefaultRopeLen(patch.kind);
      found.data.ropeLen = found.ropeLen;
      if (patch.color === undefined) {
        const defaultColor: Record<OrnamentKind, string> = {
          wreath: '#237a46',
          stocking: '#d93848',
          sock: '#d93848',
          bell: '#ffd65c',
          bauble: '#e63946',
          cane: '#e63946',
          present: '#d93848',
          star: '#bde8ff',
        };
        found.data.color = defaultColor[patch.kind];
      }
    }
    if (patch.color !== undefined) {
      found.data.color = patch.color;
    }
    if (patch.scale !== undefined) {
      found.data.scale = Math.max(0.5, Math.min(2.0, patch.scale));
    }
    return true;
  }

  /** 按 ID 精确移除单个挂饰 */
  public removeOrnamentById(id: string, sound?: SoundEngine): boolean {
    const idx = this.ornaments.findIndex((o) => o.data.id === id);
    if (idx < 0) return false;
    this.ornaments.splice(idx, 1);
    sound?.playToggleClick();
    return true;
  }

  /** 精确探测光标处的单条彩灯串数据（支持整段悬链线任意位置命中，跳过被上层窗口遮挡段） */
  public getGarlandAt(x: number, y: number): GarlandData | null {
    const effObs = this.buildEffectiveObstacles(this.lastObstacles);
    for (let i = this.garlands.length - 1; i >= 0; i--) {
      const g = this.garlands[i];
      const gWinId = this.getGarlandWindowId(g, effObs);
      if (gWinId && isPointOccludedByUpperWindow(x, y, gWinId, effObs)) continue;
      if (this.isPointNearGarland(x, y, g, 18)) {
        return {
          ...g.data,
          start: { ...g.data.start },
          end: { ...g.data.end },
        };
      }
    }
    return null;
  }

  /** 按 ID 编辑单条彩灯串的灯型（style/bulbStyle）、配色或律动模式 */
  public updateGarland(
    id: string,
    patch: Partial<Pick<GarlandData, 'style' | 'palette' | 'customColor' | 'animMode'>> & {
      bulbStyle?: LightBulbStyle;
    }
  ): boolean {
    const found = this.garlands.find((g) => g.data.id === id);
    if (!found) return false;
    const nextStyle = patch.bulbStyle ?? patch.style;
    if (nextStyle !== undefined) {
      found.data.style = nextStyle;
    }
    if (patch.palette !== undefined) {
      found.data.palette = patch.palette;
    }
    if (patch.customColor !== undefined) {
      found.data.customColor = patch.customColor;
    }
    if (patch.animMode !== undefined) {
      found.data.animMode = patch.animMode;
    }
    return true;
  }

  /** 按 ID 精确移除单条彩灯串（附着其上的挂饰同步清理） */
  public removeGarlandById(id: string, sound?: SoundEngine): boolean {
    const idx = this.garlands.findIndex((g) => g.data.id === id);
    if (idx < 0) return false;
    this.garlands.splice(idx, 1);
    this.ornaments = this.ornaments.filter((o) => o.data.garlandId !== id);
    sound?.playToggleClick();
    return true;
  }

  /** 上报所有已摆放挂饰与彩灯串的桌面交互热区（确保 Windows 桌面模式下任意彩灯/挂饰均可右键删除！） */
  public getInteractiveZones(): Array<{ x: number; y: number; width: number; height: number }> {
    const zones: Array<{ x: number; y: number; width: number; height: number }> = [];
    for (const o of this.ornaments) {
      const hitY = o.data.kind === 'wreath' || o.data.kind === 'present' ? o.y : o.y + 16;
      zones.push({
        x: Math.round(o.x - 28),
        y: Math.round(hitY - 28),
        width: 56,
        height: 56,
      });
    }
    for (const g of this.garlands) {
      if (g.nodes.length === 0) continue;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const n of g.nodes) {
        if (n.x < minX) minX = n.x;
        if (n.x > maxX) maxX = n.x;
        if (n.y < minY) minY = n.y;
        if (n.y > maxY) maxY = n.y;
      }
      zones.push({
        x: Math.round(minX - 18),
        y: Math.round(minY - 18),
        width: Math.max(36, Math.round(maxX - minX + 36)),
        height: Math.max(36, Math.round(maxY - minY + 36)),
      });
    }
    return zones;
  }

  public eraseAt(x: number, y: number, sound?: SoundEngine): boolean {
    const effObs = this.buildEffectiveObstacles(this.lastObstacles);
    for (let i = this.ornaments.length - 1; i >= 0; i--) {
      const o = this.ornaments[i];
      const oWinId = this.getOrnamentWindowId(o, effObs);
      if (oWinId && isPointOccludedByUpperWindow(x, y, oWinId, effObs)) continue;
      const hitY = o.data.kind === 'wreath' || o.data.kind === 'present' ? o.y : o.y + 16;
      if (Math.hypot(x - o.x, y - hitY) <= 28) {
        this.ornaments.splice(i, 1);
        sound?.playToggleClick();
        return true;
      }
    }
    for (let i = this.garlands.length - 1; i >= 0; i--) {
      const g = this.garlands[i];
      const gWinId = this.getGarlandWindowId(g, effObs);
      if (gWinId && isPointOccludedByUpperWindow(x, y, gWinId, effObs)) continue;
      if (this.isPointNearGarland(x, y, g, 18)) {
        const removedId = g.data.id;
        this.garlands.splice(i, 1);
        this.ornaments = this.ornaments.filter((o) => o.data.garlandId !== removedId);
        sound?.playToggleClick();
        return true;
      }
    }
    return false;
  }

  public tryClickOrnament(x: number, y: number, sound: SoundEngine): boolean {
    const effObs = this.buildEffectiveObstacles(this.lastObstacles);
    for (const o of this.ornaments) {
      const oWinId = this.getOrnamentWindowId(o, effObs);
      if (oWinId && isPointOccludedByUpperWindow(x, y, oWinId, effObs)) continue;
      const hitY = o.data.kind === 'wreath' || o.data.kind === 'present' ? o.y : o.y + 16;
      if (Math.hypot(x - o.x, y - hitY) <= 26) {
        o.omega += (Math.random() > 0.5 ? 1 : -1) * 7.2;
        if (o.data.kind === 'bell') {
          sound.playBell(0.95);
          this.spawnChimeSparks(o.x, o.y + 18, '#ffe285', oWinId);
        } else if (o.data.kind === 'present') {
          sound.playGiftChime();
          this.spawnChimeSparks(o.x, o.y - 6, '#ffd166', oWinId);
        } else {
          sound.playToggleClick();
        }
        return true;
      }
    }
    return false;
  }

  private spawnChimeSparks(x: number, y: number, color: string, sourceWindowId?: string): void {
    for (let i = 0; i < 8; i++) {
      if (this.sparks.length > 90) break;
      const ang = Math.random() * Math.PI * 2;
      const spd = 25 + Math.random() * 55;
      this.sparks.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 12,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.35,
        color,
        sourceWindowId,
      });
    }
  }

  public update(
    dt: number,
    timeSec: number,
    settings: WallpaperSettings,
    obstacles: ObstacleRect[],
    mouseX: number,
    mouseY: number,
    mouseVx: number,
    mouseVy: number,
    mouseActive: boolean,
    sound: SoundEngine,
    heightmap?: { getSurfaceY(x: number): number } | null
  ): void {
    const safeDt = Math.min(0.033, Math.max(0.001, dt));
    const windForce = settings.windStrength * 1.4;
    const nowMs = performance.now();
    const mouseSpeed = Math.hypot(mouseVx, mouseVy);
    this.lastObstacles = obstacles;

    // 0. 对可见软件窗口计算有界自适应运动前馈预测，使挂在窗口上的彩带与挂饰与 WindowDecorSystem 100% 同频跟手
    const effectiveObstacles: ObstacleRect[] = obstacles.map((obs) => {
      if (!isWindowObstacle(obs)) return obs;
      let st = this.winLeadStates.get(obs.id);
      if (!st) {
        st = { rawX: obs.x, rawY: obs.y, vx: 0, vy: 0, sinceMoveSec: 1, leadX: 0, leadY: 0 };
        this.winLeadStates.set(obs.id, st);
        return obs;
      }
      const rawDx = obs.x - st.rawX;
      const rawDy = obs.y - st.rawY;
      const hasMove = Math.hypot(rawDx, rawDy) > 0.05;
      st.rawX = obs.x;
      st.rawY = obs.y;
      const dtKin = Math.max(0.006, safeDt);
      if (hasMove) {
        st.sinceMoveSec = 0;
        const ivx = typeof obs.vx === 'number' && Math.abs(obs.vx) > 4 ? obs.vx : rawDx / dtKin;
        const ivy = typeof obs.vy === 'number' && Math.abs(obs.vy) > 4 ? obs.vy : rawDy / dtKin;
        st.vx = Math.max(-2600, Math.min(2600, Math.abs(st.vx) < 8 ? ivx : st.vx * 0.2 + ivx * 0.8));
        st.vy = Math.max(-2600, Math.min(2600, Math.abs(st.vy) < 8 ? ivy : st.vy * 0.2 + ivy * 0.8));
      } else {
        st.sinceMoveSec = Math.min(1, st.sinceMoveSec + safeDt);
        const vDecay = st.sinceMoveSec > 0.055 ? 0 : Math.exp(-safeDt / 0.015);
        st.vx *= vDecay;
        st.vy *= vDecay;
        if (Math.abs(st.vx) < 8) st.vx = 0;
        if (Math.abs(st.vy) < 8) st.vy = 0;
      }
      if (st.sinceMoveSec < 0.05 && Math.hypot(st.vx, st.vy) > 18) {
        const leadSec = Math.max(0, Math.min(0.038, st.sinceMoveSec + 0.024));
        const tx = Math.max(-42, Math.min(42, st.vx * leadSec));
        const ty = Math.max(-36, Math.min(36, st.vy * leadSec));
        st.leadX += (tx - st.leadX) * 0.72;
        st.leadY += (ty - st.leadY) * 0.72;
      } else {
        const decay = Math.exp(-safeDt / 0.014);
        st.leadX *= decay;
        st.leadY *= decay;
        if (Math.abs(st.leadX) < 0.15) st.leadX = 0;
        if (Math.abs(st.leadY) < 0.15) st.leadY = 0;
      }
      if (st.leadX === 0 && st.leadY === 0) return obs;
      return { ...obs, x: obs.x + st.leadX, y: obs.y + st.leadY };
    });

    // 1. 更新 Verlet 物理彩灯/彩条（含非线性跨度重力下垂、挂载挂饰负重拉扯与锚点窗口惯性传递）
    for (let gi = 0; gi < this.garlands.length; gi++) {
      const g = this.garlands[gi];
      const p0 = this.resolveAnchor(g.data.start, effectiveObstacles);
      const p1 = this.resolveAnchor(g.data.end, effectiveObstacles);
      const span = Math.max(36, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      const effSlack = this.computeNaturalSlack(span, Boolean(g.data.attachedWindowId), g.data.slack);
      g.segLen = (span * (1 + effSlack)) / ROPE_SEGMENTS;

      const midX = (p0.x + p1.x) * 0.5;
      const midY = (p0.y + p1.y) * 0.5;
      const moveX = midX - g.prevMidX;
      const moveY = midY - g.prevMidY;
      g.prevMidX = midX;
      g.prevMidY = midY;

      // 计算锚点速度与加速度，使挂载在软件窗口上的彩条随窗口拖动/急停产生逼真惯性波浪！
      const nextVx = Math.max(-2400, Math.min(2400, g.anchorVx * 0.35 + (moveX / safeDt) * 0.65));
      const nextVy = Math.max(-2400, Math.min(2400, g.anchorVy * 0.35 + (moveY / safeDt) * 0.65));
      const anchorAx = Math.max(-14000, Math.min(14000, (nextVx - g.anchorVx) / safeDt));
      const anchorAy = Math.max(-14000, Math.min(14000, (nextVy - g.anchorVy) / safeDt));
      g.anchorVx = nextVx;
      g.anchorVy = nextVy;

      const last = g.nodes.length - 1;
      g.nodes[0].x = p0.x;
      g.nodes[0].y = p0.y;
      g.nodes[0].ox = p0.x;
      g.nodes[0].oy = p0.y;
      g.nodes[last].x = p1.x;
      g.nodes[last].y = p1.y;
      g.nodes[last].ox = p1.x;
      g.nodes[last].oy = p1.y;

      // 统计挂载在当前彩带上的饰件重量分布，使挂点处呈现真实向下拉扯弧度
      const nodeMass = new Float32Array(g.nodes.length);
      nodeMass.fill(1);
      for (let i = 1; i < last; i++) {
        nodeMass[i] = 1 + 0.24 * Math.sin((i / last) * Math.PI);
      }
      for (const o of this.ornaments) {
        if (o.physicsState === 'hanging' && o.data.garlandId === g.data.id && o.data.garlandT !== undefined) {
          const exactIdx = Math.max(1, Math.min(last - 1, Math.round(o.data.garlandT * last)));
          const extra = o.data.kind === 'wreath' || o.data.kind === 'present' ? 1.1 : 0.72;
          nodeMass[exactIdx] += extra;
          if (exactIdx > 1) nodeMass[exactIdx - 1] += extra * 0.35;
          if (exactIdx < last - 1) nodeMass[exactIdx + 1] += extra * 0.35;
        }
      }

      const movedMag = Math.hypot(moveX, moveY);
      const spanFactor = Math.max(0, Math.min(1, (span - 180) / 620));
      const garlandGravity = 460 + spanFactor * 240;
      const damping = 0.93 + spanFactor * 0.025;
      const garlandWinId = this.getGarlandWindowId(g, effectiveObstacles);
      const mouseAvailableForGarland =
        mouseActive &&
        (!garlandWinId || !isPointOccludedByUpperWindow(mouseX, mouseY, garlandWinId, effectiveObstacles));

      for (let i = 1; i < last; i++) {
        const n = g.nodes[i];
        const bell = Math.sin((i / last) * Math.PI);
        const mass = nodeMass[i];

        // 1:1 刚体随动 + 极轻限幅空气阻力反冲：锚点移动当帧整条彩带 100% 紧贴平移，加速/急停自然轻晃回弹
        if (movedMag > 0.05) {
          n.x += moveX;
          n.y += moveY;
          const recoilX = Math.max(-2.2, Math.min(2.2, moveX * 0.045 * bell));
          const recoilY = Math.max(-1.6, Math.min(1.6, moveY * 0.035 * bell));
          n.ox += moveX + recoilX;
          n.oy += moveY + recoilY;
        }

        const vx = (n.x - n.ox) * damping;
        const vy = (n.y - n.oy) * damping;
        n.ox = n.x;
        n.oy = n.y;

        const waveFreq = 2.1 - spanFactor * 0.45;
        const breeze =
          Math.sin(timeSec * waveFreq + gi * 1.7 + i * 0.42) *
          (14 + Math.abs(windForce) * (0.3 + spanFactor * 0.2));
        const inertialFx = Math.max(-900, Math.min(900, -anchorAx * (0.14 + spanFactor * 0.06) * bell));
        const inertialFy = Math.max(-620, Math.min(620, -anchorAy * (0.10 + spanFactor * 0.04) * bell));
        const weightedG = garlandGravity * (0.86 + 0.32 * mass);

        n.x += vx + ((windForce * 0.26 + breeze + inertialFx) / Math.sqrt(mass)) * safeDt * safeDt;
        n.y += vy + (weightedG + inertialFy) * safeDt * safeDt;

        if (mouseAvailableForGarland) {
          const dist = Math.hypot(n.x - mouseX, n.y - mouseY);
          if (dist < 42) {
            const factor = (1 - dist / 42) * 0.017;
            n.x += Math.max(-12, Math.min(12, mouseVx * factor));
            n.y += Math.max(-12, Math.min(12, mouseVy * factor));
          }
        }
      }

      for (let iter = 0; iter < 12; iter++) {
        g.nodes[0].x = p0.x;
        g.nodes[0].y = p0.y;
        g.nodes[last].x = p1.x;
        g.nodes[last].y = p1.y;

        for (let i = 0; i < last; i++) {
          const a = g.nodes[i];
          const b = g.nodes[i + 1];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 0.0001;
          const diff = (dist - g.segLen) / dist;
          if (i === 0) {
            b.x -= dx * diff;
            b.y -= dy * diff;
          } else if (i + 1 === last) {
            a.x += dx * diff;
            a.y += dy * diff;
          } else {
            const invA = 1 / Math.max(0.5, nodeMass[i]);
            const invB = 1 / Math.max(0.5, nodeMass[i + 1]);
            const invSum = invA + invB;
            a.x += dx * diff * (invA / invSum);
            a.y += dy * diff * (invA / invSum);
            b.x -= dx * diff * (invB / invSum);
            b.y -= dy * diff * (invB / invSum);
          }
        }
      }
    }

    // 2. 更新物理挂饰（真实悬挂二阶阻尼单摆 + 锚点消失/急晃脱钩重力坠落 + 雪地/窗顶弹跳半陷 + 鼠标直觉划过拨动）
    for (let i = 0; i < this.ornaments.length; i++) {
      const o = this.ornaments[i];

      // 2A. 自由落体物理（半空放置或锚点窗口关闭/晃动脱钩）
      if (o.physicsState === 'falling') {
        const prevY = o.y;
        o.vx += (windForce * 0.2 - o.vx) * Math.min(1, safeDt * 0.45);
        o.vy += 680 * safeDt;
        o.x += o.vx * safeDt;
        o.y += o.vy * safeDt;
        o.theta += o.omega * safeDt;
        o.omega *= Math.pow(0.65, safeDt);

        // 限制水平不飞出画布
        if (o.x < 14) {
          o.x = 14;
          o.vx = Math.abs(o.vx) * 0.4;
        } else if (o.x > this.width - 14) {
          o.x = this.width - 14;
          o.vx = -Math.abs(o.vx) * 0.4;
        }

        // 检测下方最近的软件窗口顶面（按从顶到底 Z-order 优先命中可见顶层窗口）
        let landedOnWin: ObstacleRect | null = null;
        if (o.vy > 0) {
          const topToBottomWins = sortWindowsBackToFront(effectiveObstacles).reverse();
          for (let wi = 0; wi < topToBottomWins.length; wi++) {
            const obs = topToBottomWins[wi];
            if (o.x >= obs.x + 8 && o.x <= obs.x + obs.width - 8) {
              if (isPointOccludedByUpperWindow(o.x, obs.y, obs.id, effectiveObstacles)) {
                continue;
              }
              const topY = obs.y - 4;
              if (prevY <= topY + 10 && o.y >= topY && o.y <= obs.y + 24) {
                landedOnWin = obs;
                break;
              }
            }
          }
        }

        const groundY = (heightmap ? heightmap.getSurfaceY(o.x) : this.height - 26) - 4;
        const targetY = landedOnWin ? landedOnWin.y - 4 : groundY;

        if (landedOnWin || o.y >= groundY) {
          o.y = targetY;
          if (o.bounces < 2 && Math.abs(o.vy) > 95) {
            o.vy = -Math.abs(o.vy) * 0.32;
            o.vx *= 0.62;
            o.omega = (Math.random() - 0.5) * 4.2;
            o.bounces++;
            this.spawnChimeSparks(o.x, o.y, '#eef7ff');
            if (o.data.kind === 'bell') {
              sound.playBell(0.45, 1.05);
            }
          } else {
            // 动能耗尽，自然歪斜半陷在雪堆/窗顶里
            o.physicsState = 'grounded';
            o.vx = 0;
            o.vy = 0;
            o.omega = 0;
            o.theta = Math.max(-0.55, Math.min(0.55, o.theta * 0.35 + (Math.random() - 0.5) * 0.25));
            o.y = targetY + 3; // 半陷雪堆
            if (landedOnWin) {
              o.groundedObstacleId = landedOnWin.id;
              o.groundedOffsetX = o.x - landedOnWin.x;
              o.groundedOffsetY = o.y - landedOnWin.y;
            } else {
              o.groundedObstacleId = undefined;
            }
            this.spawnChimeSparks(o.x, o.y - 2, '#f2f8ff');
          }
        }
        continue;
      }

      // 2B. 已落地半陷雪地/窗顶态（若停靠在窗口上则随窗口同步，窗口关闭时再次自由落体！）
      if (o.physicsState === 'grounded') {
        if (o.groundedObstacleId) {
          const win = obstacles.find((obs) => obs.id === o.groundedObstacleId);
          if (!win) {
            o.physicsState = 'falling';
            o.groundedObstacleId = undefined;
            o.vy = 12;
            o.bounces = 0;
            continue;
          }
          o.x = win.x + (o.groundedOffsetX ?? win.width * 0.5);
          o.y = win.y + (o.groundedOffsetY ?? -2);
        } else if (heightmap) {
          o.y = heightmap.getSurfaceY(o.x) - 1;
        }
        // 鼠标划过雪地里的挂饰可轻拨微晃（被更上层窗口遮挡时不误触）
        const groundOccluded =
          Boolean(o.groundedObstacleId) &&
          isPointOccludedByUpperWindow(mouseX, mouseY, o.groundedObstacleId!, effectiveObstacles);
        if (mouseActive && !groundOccluded && mouseSpeed > 45 && Math.hypot(mouseX - o.x, mouseY - o.y) < 32) {
          o.omega += Math.max(-4.5, Math.min(4.5, mouseVx * 0.01));
          if (o.data.kind === 'bell' && nowMs - o.lastBrushSoundAt > 360) {
            o.lastBrushSoundAt = nowMs;
            sound.playBell(0.42, 1.08);
            this.spawnChimeSparks(o.x, o.y - 4, '#ffe285', o.groundedObstacleId);
          }
        }
        const alpha = -32 * o.theta - 6.0 * o.omega;
        o.omega += alpha * safeDt;
        o.theta = Math.max(-0.65, Math.min(0.65, o.theta + o.omega * safeDt));
        continue;
      }

      // 2C. 悬挂态（'hanging'）：首先检查所属物理锚点（窗口或彩灯）是否消失 -> 立即脱钩重力坠落！
      const boundWinId = o.attachedWindowId ?? (o.data.anchor.type === 'obstacle' ? o.data.anchor.obstacleId : undefined);
      if (boundWinId && !obstacles.some((obs) => obs.id === boundWinId)) {
        o.physicsState = 'falling';
        o.attachedWindowId = undefined;
        o.data.anchor = {
          type: 'free',
          xRatio: o.x / Math.max(1, this.width),
          yRatio: o.y / Math.max(1, this.height),
        };
        o.vx = Math.max(-220, Math.min(220, o.anchorVx * 0.35 + (Math.random() - 0.5) * 36));
        o.vy = 14;
        o.omega += (Math.random() - 0.5) * 4.6;
        o.bounces = 0;
        continue;
      }
      if (o.data.garlandId && !this.garlands.some((g) => g.data.id === o.data.garlandId)) {
        o.physicsState = 'falling';
        o.data.garlandId = undefined;
        o.data.garlandT = undefined;
        o.vy = 12;
        o.bounces = 0;
        continue;
      }

      const pos = this.resolveOrnamentAnchorPos(o.data, obstacles);
      const anchorMoveX = pos.x - o.prevX;
      const anchorMoveY = pos.y - o.prevY;
      o.prevX = pos.x;
      o.prevY = pos.y;
      o.x = pos.x;
      o.y = pos.y;

      const curAnchorVx = Math.max(-2400, Math.min(2400, o.anchorVx * 0.4 + (anchorMoveX / safeDt) * 0.6));
      const anchorAx = Math.max(-14000, Math.min(14000, (curAnchorVx - o.anchorVx) / safeDt));
      o.anchorVx = curAnchorVx;

      const ornWinId = this.getOrnamentWindowId(o, effectiveObstacles);
      const mouseAvailableForOrn =
        mouseActive &&
        (!ornWinId || !isPointOccludedByUpperWindow(mouseX, mouseY, ornWinId, effectiveObstacles));

      const isStaticMount = o.data.kind === 'wreath' || o.data.kind === 'present';
      if (isStaticMount) {
        const microKick = -Math.max(-3.5, Math.min(3.5, anchorMoveX * 0.08 + anchorAx * 0.0008));
        // 鼠标直接划过花环/挂件也能轻微拨动并洒雪粉
        if (mouseAvailableForOrn && mouseSpeed > 40 && Math.hypot(mouseX - o.x, mouseY - o.y) < 34) {
          o.omega += Math.max(-5, Math.min(5, mouseVx * 0.012));
        }
        const alpha = -36 * o.theta - 5.0 * o.omega + microKick;
        o.omega += alpha * safeDt;
        o.theta = Math.max(-0.42, Math.min(0.42, o.theta + o.omega * safeDt));
        continue;
      }

      // 真实阻尼单摆方程：alpha = -(g/L)*sin(theta) - damping*omega + windTorque + accelTorque
      const pendL = Math.max(10, o.ropeLen);
      const naturalFreqSq = 460 / pendL; // 挂绳越长摆动越舒缓，越短越轻快
      const accelTorque = -Math.max(-22, Math.min(22, anchorMoveX * 0.26 + anchorAx * 0.0014));
      if (Math.abs(anchorMoveY) > 6) {
        o.omega += (o.theta >= 0 ? 1 : -1) * Math.min(1.4, Math.abs(anchorMoveY) * 0.06);
      }

      // 鼠标直接划过（Mouse Brush）：根据鼠标速度切向分量直接施加真实物理冲量！
      if (mouseAvailableForOrn && mouseSpeed > 32) {
        const bobX = o.x + Math.sin(o.theta) * pendL;
        const bobY = o.y + Math.cos(o.theta) * pendL;
        const dist = Math.hypot(mouseX - bobX, mouseY - bobY);
        if (dist < 38) {
          // 切向单位向量 (cos(theta), -sin(theta))
          const tangV = mouseVx * Math.cos(o.theta) - mouseVy * Math.sin(o.theta);
          const impulse = Math.max(-9.5, Math.min(9.5, tangV * 0.018));
          if (Math.abs(impulse) > 0.25) {
            o.omega += impulse * (1 - dist / 38) * 1.45;
            if (nowMs - o.lastBrushSoundAt > 320 && Math.abs(impulse) > 1.2) {
              o.lastBrushSoundAt = nowMs;
              const vol = Math.min(0.68, Math.abs(impulse) / 10);
              sound.playBell(vol, o.data.kind === 'bell' ? 1.0 + (i % 3) * 0.07 : 1.38);
              this.spawnChimeSparks(bobX, bobY, o.data.kind === 'bell' ? '#ffe285' : '#e6f4ff', ornWinId);
            }
          }
        }
      }

      const breezeTorque =
        settings.windStrength * 0.016 +
        Math.sin(timeSec * 1.9 + i * 1.3) * (0.28 + Math.abs(settings.windStrength) * 0.006);
      const alpha = -naturalFreqSq * Math.sin(o.theta) - 2.3 * o.omega + breezeTorque + accelTorque;
      o.omega += alpha * safeDt;
      o.omega = Math.max(-14, Math.min(14, o.omega));
      o.theta += o.omega * safeDt;
      o.theta = Math.max(-1.28, Math.min(1.28, o.theta));

      if (o.data.kind === 'bell' && Math.abs(o.omega) > 2.4 && nowMs - o.lastRingAt > 280) {
        o.lastRingAt = nowMs;
        sound.playBell(Math.min(1, Math.abs(o.omega) / 7), 0.92 + (i % 4) * 0.07);
        this.spawnChimeSparks(o.x + Math.sin(o.theta) * pendL, o.y + Math.cos(o.theta) * pendL, '#ffe285');
      }
    }

    // 3. 更新铃声星光微粒
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += safeDt;
      s.x += s.vx * safeDt;
      s.y += s.vy * safeDt;
      s.vy += 45 * safeDt;
      if (s.life >= s.maxLife) {
        this.sparks.splice(i, 1);
      }
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    editMode: boolean,
    obstacles: ObstacleRect[] = [],
    settings?: WallpaperSettings
  ): void {
    const rawObstacles = obstacles.length > 0 ? obstacles : this.lastObstacles;
    if (obstacles.length > 0) {
      this.lastObstacles = obstacles;
    }
    const effectiveObstacles = this.buildEffectiveObstacles(rawObstacles);
    const sortedWindows = sortWindowsBackToFront(effectiveObstacles);
    const windowRank = new Map<string, number>();
    for (let i = 0; i < sortedWindows.length; i++) {
      windowRank.set(sortedWindows[i].id, i);
    }

    // 0. 自动为可见软件窗口标题栏渲染圣诞灯串（当新版物理 WindowDecorSystem 未启用时作为轻量灯串回退）
    if (settings?.autoWindowLights && !settings?.windowDecorEnabled) {
      this.renderAutoWindowLights(ctx, timeSec, effectiveObstacles, settings);
    }

    // 1. 按窗口 Z-order 画家算法从底到顶绘制所有用户/预设物理彩灯与彩条，并对附着于窗口的灯串精准挖空更上层软件窗口
    const orderedGarlands = this.garlands
      .map((g, idx) => {
        const winId = this.getGarlandWindowId(g, effectiveObstacles);
        return { g, idx, rank: winId !== undefined ? (windowRank.get(winId) ?? -1) : -1 };
      })
      .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx));

    for (let k = 0; k < orderedGarlands.length; k++) {
      const { g, idx } = orderedGarlands[k];
      if (this.isAnchorHidden(g.data.start, rawObstacles) || this.isAnchorHidden(g.data.end, rawObstacles)) {
        continue;
      }
      const occluders = this.getGarlandOccluders(g, effectiveObstacles);
      withUpperWindowsClip(ctx, this.width, this.height, occluders, () => {
        this.drawGarland(ctx, g, timeSec, idx);
      });
    }

    // 2. 绘制拖拽中的灯串预览虚线
    if (this.draftStart && this.draftCurrent) {
      ctx.save();
      const s = this.draftStart;
      const e = this.draftCurrent;
      const mx = (s.x + e.x) * 0.5;
      const span = Math.hypot(e.x - s.x, e.y - s.y);
      const my = (s.y + e.y) * 0.5 + span * 0.22;

      ctx.strokeStyle = 'rgba(255, 224, 140, 0.9)';
      ctx.lineWidth = 2.8;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.quadraticCurveTo(mx, my, e.x, e.y);
      ctx.stroke();
      ctx.setLineDash([]);

      for (const pt of [s, e]) {
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. 按窗口 Z-order 从底到顶绘制所有物理挂饰，并对附着于软件窗口/窗附着彩灯的挂饰精准挖空更上层软件窗口
    const orderedOrnaments = this.ornaments
      .map((o, idx) => {
        const winId = this.getOrnamentWindowId(o, effectiveObstacles);
        return { o, idx, rank: winId !== undefined ? (windowRank.get(winId) ?? -1) : -1 };
      })
      .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx));

    for (let k = 0; k < orderedOrnaments.length; k++) {
      const { o } = orderedOrnaments[k];
      if (o.physicsState === 'hanging' && !o.data.garlandId && this.isAnchorHidden(o.data.anchor, rawObstacles)) {
        continue;
      }
      const occluders = this.getOrnamentOccluders(o, effectiveObstacles);
      withUpperWindowsClip(ctx, this.width, this.height, occluders, () => {
        this.drawOrnament(ctx, o, timeSec);
      });
    }

    // 4. 绘制铃铛星光微粒（跳过被更上层软件窗口遮挡的星光）
    ctx.save();
    for (const s of this.sparks) {
      if (
        s.sourceWindowId &&
        isPointOccludedByUpperWindow(s.x, s.y, s.sourceWindowId, effectiveObstacles)
      ) {
        continue;
      }
      const alpha = 1 - s.life / s.maxLife;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 5. 装扮态显示真实物理锚点磁性吸附环（或半空重力落点提示）
    if (editMode && this.hoveredSnap && this.hoveredSnap.label) {
      ctx.save();
      const { x, y, label } = this.hoveredSnap;
      // 若鼠标位置与吸附锚点有距离，绘制柔和暖金磁吸牵引虚线
      if (this.hoverPointer && Math.hypot(this.hoverPointer.x - x, this.hoverPointer.y - y) > 6) {
        ctx.strokeStyle = 'rgba(255, 224, 140, 0.55)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(this.hoverPointer.x, this.hoverPointer.y);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const pulseR = 10 + Math.sin(timeSec * 6) * 2;
      drawOpticalGlow(ctx, x, y, pulseR * 2.1, '#ffd166', 0.45, false);
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, pulseR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(20, 28, 52, 0.86)';
      ctx.beginPath();
      ctx.roundRect(x - 38, y - 32, 76, 20, 10);
      ctx.fill();
      ctx.font = '11px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe5a3';
      ctx.fillText(label, x, y - 18);
      ctx.restore();
    } else if (editMode && this.hoverTool === 'ornament' && this.hoverPointer && !this.hoveredAnchor) {
      // 半空远离所有物理锚点：柔和提示松手后将受重力落入下方雪地/窗顶
      ctx.save();
      const { x, y } = this.hoverPointer;
      ctx.strokeStyle = 'rgba(210, 232, 255, 0.48)';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(x, y + 8);
      ctx.lineTo(x, Math.min(this.height - 20, y + 62));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(18, 28, 48, 0.78)';
      ctx.beginPath();
      ctx.roundRect(x - 42, y - 28, 84, 19, 9);
      ctx.fill();
      ctx.font = '10.5px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(220, 238, 255, 0.9)';
      ctx.fillText('半空将随重力坠落', x, y - 15);
      ctx.restore();
    }
  }

  /** 自动沿可见软件窗口顶部边缘绘制贴合标题栏的圣诞灯串（按 Z-order 从底到顶，精准挖空更上层软件窗口） */
  private renderAutoWindowLights(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    obstacles: ObstacleRect[],
    settings: WallpaperSettings
  ): void {
    const colors = getPaletteColors(settings.activeLightPalette, settings.activeLightCustomColor);
    const style = settings.activeLightStyle;
    const anim = settings.activeLightAnimMode;

    const sortedWindows = sortWindowsBackToFront(obstacles);
    let winIdx = 0;
    for (let wi = 0; wi < sortedWindows.length; wi++) {
      const obs = sortedWindows[wi];
      // 如果用户已经给该窗口手动挂了专用窗口灯串，不重复叠加
      if (this.garlands.some((g) => g.data.attachedWindowId === obs.id)) continue;

      const x0 = obs.x + 8;
      const x1 = obs.x + obs.width - 8;
      // 紧贴窗口顶部积雪下缘垂挂小彩灯，不遮挡标题栏文字
      const y0 = obs.y + 3;
      const count = Math.max(6, Math.min(28, Math.floor((x1 - x0) / 18)));
      const pts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= count; i++) {
        const f = i / count;
        const px = x0 + (x1 - x0) * f;
        const sag = Math.sin(f * Math.PI * 2) * 1.1 + Math.sin(f * Math.PI) * 2.2;
        pts.push({ x: px, y: y0 + sag });
      }
      const curWinIdx = winIdx;
      withWindowOcclusionClip(ctx, this.width, this.height, obs.id, obstacles, () => {
        this.drawLightStrandAlongPoints(ctx, pts, style, colors, anim, timeSec, curWinIdx * 3.1, true);
      });
      winIdx++;
    }
  }

  private drawGarland(ctx: CanvasRenderingContext2D, g: GarlandRuntime, timeSec: number, gIndex: number): void {
    const nodes = g.nodes;
    if (nodes.length < 2) return;

    const style = g.data.style;
    const colors = getPaletteColors(g.data.palette ?? this.activePalette, g.data.customColor ?? this.activeCustomColor);
    const anim = g.data.animMode ?? this.activeAnimMode;

    if (style === 'flags') {
      ctx.save();
      ctx.strokeStyle = '#f4d378';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(nodes[0].x, nodes[0].y);
      for (let i = 1; i < nodes.length; i++) ctx.lineTo(nodes[i].x, nodes[i].y);
      ctx.stroke();

      for (let i = 0; i < nodes.length - 1; i++) {
        const a = nodes[i];
        const b = nodes[i + 1];
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        let nx = -dy / len;
        let ny = dx / len;
        if (ny < 0) {
          nx = -nx;
          ny = -ny;
        }
        const flagH = Math.min(22, Math.max(13, len * 0.9));
        ctx.fillStyle = FLAG_COLORS[(i + gIndex) % FLAG_COLORS.length];
        ctx.beginPath();
        ctx.moveTo(a.x + dx * 0.08, a.y + dy * 0.08);
        ctx.lineTo(b.x - dx * 0.08, b.y - dy * 0.08);
        ctx.lineTo(mx + nx * flagH, my + ny * flagH);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (style === 'gold-tinsel') {
      ctx.save();
      // 柔和立体投影 + 深红丝绒内芯 + 香槟金金属螺旋亮片流苏
      ctx.strokeStyle = 'rgba(10, 14, 24, 0.35)';
      ctx.lineWidth = 7.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(nodes[0].x, nodes[0].y + 2.2);
      for (let i = 1; i < nodes.length; i++) ctx.lineTo(nodes[i].x, nodes[i].y + 2.2);
      ctx.stroke();

      ctx.strokeStyle = '#9e1c2e';
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(nodes[0].x, nodes[0].y);
      for (let i = 1; i < nodes.length; i++) ctx.lineTo(nodes[i].x, nodes[i].y);
      ctx.stroke();

      ctx.strokeStyle = '#f2c14e';
      ctx.lineWidth = 3.2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(nodes[0].x, nodes[0].y - 0.3);
      for (let i = 1; i < nodes.length; i++) ctx.lineTo(nodes[i].x, nodes[i].y - 0.3);
      ctx.stroke();
      ctx.setLineDash([]);

      for (let i = 1; i < nodes.length - 1; i++) {
        const prev = nodes[i - 1];
        const curr = nodes[i];
        const next = nodes[i + 1];
        const ang = Math.atan2(next.y - prev.y, next.x - prev.x);
        const shine = 0.45 + 0.55 * Math.sin(timeSec * 5.2 + i * 1.45 + gIndex);
        for (let k = -2; k <= 2; k++) {
          const sa = ang + (k >= 0 ? 1 : -1) * (0.7 + Math.abs(k) * 0.24);
          const len = 5.5 + ((i + k + 8) % 3) * 1.6;
          ctx.strokeStyle =
            (i + k) % 3 === 0
              ? `rgba(224, 56, 74, ${0.7 + shine * 0.25})`
              : `rgba(255, 226, 134, ${0.65 + shine * 0.32})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(curr.x, curr.y);
          ctx.lineTo(curr.x + Math.cos(sa) * len, curr.y + Math.sin(sa) * len);
          ctx.stroke();
        }
        if (i % 2 === 1) {
          drawOpticalGlow(ctx, curr.x, curr.y + 1, 14 * (0.75 + 0.25 * shine), '#ffe285', 0.72 * shine, shine > 0.75);
          ctx.fillStyle = '#fff9e6';
          ctx.beginPath();
          ctx.arc(curr.x, curr.y + 1, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
      return;
    }

    const mappedStyle: LightBulbStyle =
      style === 'pine-lights' ? 'pine-garland' : (style as LightBulbStyle);
    this.drawLightStrandAlongPoints(ctx, nodes, mappedStyle, colors, anim, timeSec, gIndex, false);
  }

  /** 绘制 5 种物理级光学圣诞彩灯样式（lighter 加色辉光 + 高温白芯 + 镜头衍射微星芒 + 邻近雪面漫射暖光） */
  private drawLightStrandAlongPoints(
    ctx: CanvasRenderingContext2D,
    pts: Array<{ x: number; y: number }>,
    style: LightBulbStyle,
    colors: string[],
    anim: LightAnimationMode,
    timeSec: number,
    seed: number,
    compactWindow: boolean
  ): void {
    if (pts.length < 2) return;
    ctx.save();

    // 1. 先绘制隐约暗色灯线 / 写实深欧洲云杉松枝主干
    if (style === 'pine-garland') {
      ctx.strokeStyle = '#0c2615';
      ctx.lineWidth = compactWindow ? 5.8 : 8.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    } else {
      ctx.strokeStyle = style === 'fairy-mini' ? 'rgba(120, 138, 162, 0.38)' : 'rgba(18, 32, 24, 0.78)';
      ctx.lineWidth = style === 'fairy-mini' ? 1.0 : 1.8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    }

    // 2. 沿线绘制真实物理光学灯珠（叠加辉光 + 镜头星芒 + 玻璃灯壳质感）
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const next = pts[i + 1];
      const ang = Math.atan2(next.y - prev.y, next.x - prev.x);
      const color = colors[(i + Math.floor(seed)) % colors.length];
      const intensity = computeLightIntensity(anim, timeSec, i, seed);

      if (style === 'c9-vintage') {
        const bx = curr.x;
        const by = curr.y + (compactWindow ? 5.5 : 8.2);
        const bulbScale = compactWindow ? 0.78 : 1.02;

        // 暗绿金属螺口灯座
        ctx.fillStyle = '#153824';
        ctx.fillRect(curr.x - 2.1 * bulbScale, curr.y - 1, 4.2 * bulbScale, 4.0 * bulbScale);

        // 真实物理加色大光晕（带微弱十字镜头衍射星芒）
        drawOpticalGlow(
          ctx,
          bx,
          by,
          (compactWindow ? 18 : 26) * bulbScale * (0.85 + 0.2 * intensity),
          color,
          0.78 * intensity,
          !compactWindow && i % 2 === 0 && intensity > 0.65
        );

        // 半透明吹制玻璃 C9 锥形灯壳
        ctx.globalAlpha = 0.68 + 0.32 * intensity;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(bx, by, 2.7 * bulbScale, 4.8 * bulbScale, 0, 0, Math.PI * 2);
        ctx.fill();

        // 高温炽白钨丝内芯
        ctx.globalAlpha = 0.95 * intensity;
        ctx.fillStyle = '#fffdf4';
        ctx.beginPath();
        ctx.ellipse(bx, by - 0.5 * bulbScale, 1.15 * bulbScale, 2.2 * bulbScale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (style === 'fairy-mini') {
        const bx = curr.x;
        const by = curr.y + (i % 2 === 0 ? 1.8 : -1.5);
        drawOpticalGlow(ctx, bx, by, (compactWindow ? 12 : 16) * (0.8 + 0.25 * intensity), color, 0.82 * intensity, i % 3 === 0);

        ctx.fillStyle = `rgba(255, 253, 244, ${0.7 + 0.3 * intensity})`;
        ctx.beginPath();
        ctx.arc(bx, by, 1.35, 0, Math.PI * 2);
        ctx.fill();
      } else if (style === 'icicle-drops') {
        const dropCount = (i % 3) + 2;
        const dropStep = compactWindow ? 6.5 : 8.5;
        ctx.strokeStyle = 'rgba(205, 228, 255, 0.32)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(curr.x, curr.y);
        ctx.lineTo(curr.x, curr.y + dropCount * dropStep);
        ctx.stroke();

        for (let d = 1; d <= dropCount; d++) {
          const dy = curr.y + d * dropStep;
          const dInt = computeLightIntensity(anim, timeSec, i * 3 + d, seed);
          const dColor = colors[(i + d) % colors.length];
          drawOpticalGlow(ctx, curr.x, dy, (compactWindow ? 11 : 14) * (0.85 + 0.2 * dInt), dColor, 0.74 * dInt, d === dropCount && dInt > 0.72);
          ctx.fillStyle = `rgba(255, 254, 248, ${0.7 + 0.3 * dInt})`;
          ctx.beginPath();
          ctx.arc(curr.x, dy, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (style === 'globe-bistro') {
        const bx = curr.x;
        const by = curr.y + (compactWindow ? 6 : 8);
        const r = compactWindow ? 3.8 : 4.8;
        drawOpticalGlow(ctx, bx, by, r * 5.2 * (0.85 + 0.18 * intensity), color, 0.72 * intensity, !compactWindow && i % 3 === 0);

        const g = ctx.createRadialGradient(bx - r * 0.25, by - r * 0.25, 0.4, bx, by, r);
        g.addColorStop(0, '#fffef6');
        g.addColorStop(0.55, color);
        g.addColorStop(1, 'rgba(90, 50, 15, 0.65)');
        ctx.globalAlpha = 0.78 + 0.22 * intensity;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        // pine-garland 写实深暗欧洲云杉松针簇 + 顶缘细腻初雪微霜 + 酒红冬青浆果 + 暖金白炽微光灯珠
        for (const side of [-1, 1]) {
          const a1 = ang + side * 0.76;
          const a2 = ang + side * 1.16;
          const a3 = ang + side * 1.48;
          const needleLen = compactWindow ? 7.5 : 11.4;
          ctx.strokeStyle = '#0c2b17';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(curr.x, curr.y);
          ctx.lineTo(curr.x + Math.cos(a1) * needleLen, curr.y + Math.sin(a1) * needleLen);
          ctx.stroke();

          ctx.strokeStyle = i % 2 === 0 ? '#1b4a2b' : '#133a21';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(curr.x, curr.y);
          ctx.lineTo(curr.x + Math.cos(a2) * (needleLen * 0.88), curr.y + Math.sin(a2) * (needleLen * 0.88));
          ctx.moveTo(curr.x, curr.y);
          ctx.lineTo(curr.x + Math.cos(a3) * (needleLen * 0.68), curr.y + Math.sin(a3) * (needleLen * 0.68));
          ctx.stroke();
        }
        // 松枝顶部柔和初雪微霜
        if (i % 2 === 0) {
          ctx.fillStyle = 'rgba(248, 240, 230, 0.56)';
          ctx.beginPath();
          ctx.ellipse(curr.x, curr.y - 2.6, compactWindow ? 3.4 : 4.8, compactWindow ? 1.3 : 1.8, ang * 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
        if (i % 3 === 0) {
          ctx.fillStyle = '#9c1424';
          ctx.beginPath();
          ctx.arc(curr.x + 2, curr.y + 3, 2.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255, 232, 224, 0.72)';
          ctx.beginPath();
          ctx.arc(curr.x + 1.3, curr.y + 2.3, 0.75, 0, Math.PI * 2);
          ctx.fill();
        }
        if (i % 2 === 1) {
          const bx = curr.x;
          const by = curr.y + 4.5;
          drawOpticalGlow(ctx, bx, by, (compactWindow ? 15 : 22) * (0.85 + 0.2 * intensity), color, 0.84 * intensity, !compactWindow && i % 4 === 1);
          ctx.fillStyle = '#fffef2';
          ctx.beginPath();
          ctx.arc(bx, by, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  private drawOrnament(ctx: CanvasRenderingContext2D, o: OrnamentRuntime, timeSec: number): void {
    const kind = o.data.kind === 'sock' ? 'stocking' : o.data.kind;
    const scale = o.data.scale ?? 1;

    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.rotate(o.theta);
    ctx.scale(scale, scale);

    if (kind === 'wreath') {
      // 写实欧式覆霜欧洲云杉圣诞花环 + 酒红丝绒蝴蝶结 + 隐藏式暖金微光灯珠（轻量偏移底影零 shadowBlur）
      const r = 21;
      ctx.strokeStyle = 'rgba(6, 10, 18, 0.34)';
      ctx.lineWidth = 12.5;
      ctx.beginPath();
      ctx.arc(0, 3, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#0a2213';
      ctx.lineWidth = 10.5;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      // 复用写实圣诞树同源「实拍覆雪欧洲云杉枝」环绕编织花环，彻底告别生硬矢量环！
      const pineBank = getSharedPhotoPineBank();
      const toneMode = getSharedSceneLighting().mode === 'photoreal-warm-town' ? 'warm-town' : 'cool-aurora';
      let drewPhotoRing = false;
      if (pineBank && pineBank.isReady()) {
        const ringSprites = 10;
        for (let i = 0; i < ringSprites; i++) {
          const a = (i / ringSprites) * Math.PI * 2;
          const bx = Math.cos(a) * r;
          const by = Math.sin(a) * r;
          const shade = i % 3 === 0 ? 'cool-left' : i % 3 === 1 ? 'front' : 'warm-right';
          const sp = pineBank.getBoughSprite(toneMode, shade, i % 4);
          if (!sp) continue;
          drewPhotoRing = true;
          ctx.save();
          ctx.translate(bx, by);
          ctx.rotate(a + Math.PI * 0.56);
          const drawW = 24;
          const drawH = drawW * (sp.height / Math.max(1, sp.width));
          ctx.drawImage(sp.canvas, -drawW * sp.pivotX, -drawH * sp.pivotY, drawW, drawH);
          ctx.restore();
        }
      }

      // 实拍枝未加载或无 DOM 时的多层交错写实深绿松针小枝簇兜底
      if (!drewPhotoRing) {
        ctx.lineCap = 'round';
        for (let i = 0; i < 36; i++) {
          const a = (i / 36) * Math.PI * 2;
          const bx = Math.cos(a) * r;
          const by = Math.sin(a) * r;
          const tang = a + Math.PI * 0.5;
          ctx.strokeStyle = i % 3 === 0 ? '#0e301a' : i % 3 === 1 ? '#194729' : '#265c36';
          ctx.lineWidth = 1.65;
          for (const s of [-1, 1]) {
            const twigA = tang + s * (0.48 + (i % 3) * 0.14);
            const len = 6.2 + (i % 3) * 1.4;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + Math.cos(twigA) * len, by + Math.sin(twigA) * len);
            ctx.stroke();
          }
          if (Math.sin(a) < 0.15 && i % 3 === 0) {
            ctx.fillStyle = 'rgba(248, 240, 228, 0.52)';
            ctx.beginPath();
            ctx.ellipse(bx, by - 1.8, 3.8, 1.6, a * 0.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      // 釉面酒红冬青果 + 嵌入松枝的暖金光学微灯珠
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.25;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i % 2 === 0) {
          ctx.fillStyle = '#961222';
          ctx.beginPath();
          ctx.arc(px, py, 2.5, 0, Math.PI * 2);
          ctx.arc(px + 2.6, py + 1.5, 2.0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255, 232, 224, 0.78)';
          ctx.beginPath();
          ctx.arc(px - 0.7, py - 0.8, 0.8, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const glow = 0.60 + 0.40 * Math.sin(timeSec * 3.1 + i * 1.4);
          drawOpticalGlow(ctx, px, py, 10.5 * (0.88 + 0.18 * glow), '#ffd37a', 0.74 * glow, false);
          ctx.fillStyle = `rgba(255, 250, 232, ${glow})`;
          ctx.beginPath();
          ctx.arc(px, py, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // 顶部立体垂坠酒红丝绒大蝴蝶结（带丝绒高光折痕与投射阴影）
      ctx.save();
      ctx.translate(0, -r + 1);
      ctx.fillStyle = 'rgba(12, 8, 14, 0.42)';
      ctx.beginPath();
      ctx.ellipse(0, 3, 12, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();

      const tailGrad = ctx.createLinearGradient(0, 0, 0, 15);
      tailGrad.addColorStop(0, '#9c1424');
      tailGrad.addColorStop(1, '#580a14');
      ctx.fillStyle = tailGrad;
      ctx.beginPath();
      ctx.moveTo(-2.5, 1);
      ctx.lineTo(-8.2, 14.5);
      ctx.lineTo(-3.5, 12.2);
      ctx.lineTo(-1, 14.5);
      ctx.closePath();
      ctx.moveTo(2.5, 1);
      ctx.lineTo(8.2, 14.5);
      ctx.lineTo(3.5, 12.2);
      ctx.lineTo(1, 14.5);
      ctx.closePath();
      ctx.fill();

      const bowGrad = ctx.createLinearGradient(-11, -5, 11, 5);
      bowGrad.addColorStop(0, '#6c0d19');
      bowGrad.addColorStop(0.32, '#b01a2c');
      bowGrad.addColorStop(0.65, '#8f1221');
      bowGrad.addColorStop(1, '#4d0811');
      ctx.fillStyle = bowGrad;
      ctx.beginPath();
      ctx.ellipse(-7.8, 0, 8.2, 4.8, -0.32, 0, Math.PI * 2);
      ctx.ellipse(7.8, 0, 8.2, 4.8, 0.32, 0, Math.PI * 2);
      ctx.fill();

      // 丝绒折痕微反光
      ctx.strokeStyle = 'rgba(255, 186, 178, 0.34)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(-11, -2);
      ctx.quadraticCurveTo(-6, -3.5, -2.5, -0.5);
      ctx.moveTo(11, -2);
      ctx.quadraticCurveTo(6, -3.5, 2.5, -0.5);
      ctx.stroke();

      ctx.fillStyle = '#ba2234';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.restore();
      return;
    }

    if (kind === 'present') {
      // 写实三面受光 3D 透视圣诞礼盒（深酒红/松绿丝绸包纸 + 香槟金丝带 + 贴地接触阴影）
      const w = 16;
      const h = 19;
      const d = 12;
      const lx = -w * 0.88;
      const ly = -d * 0.35;
      const rx = w * 0.78;
      const ry = -d * 0.38;
      const bx = lx + rx;
      const by = ly + ry;

      // 落地接触软影
      ctx.fillStyle = 'rgba(14, 16, 28, 0.44)';
      ctx.beginPath();
      ctx.ellipse(-2, 1.5, w * 1.12, d * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();

      // 左侧背光面
      ctx.fillStyle = '#5c101b';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(lx, ly);
      ctx.lineTo(lx, ly - h);
      ctx.lineTo(0, -h);
      ctx.closePath();
      ctx.fill();

      // 右侧暖灯受光面
      ctx.fillStyle = o.data.color || '#9e1c2c';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(rx, ry);
      ctx.lineTo(rx, ry - h);
      ctx.lineTo(0, -h);
      ctx.closePath();
      ctx.fill();

      // 盒盖顶面
      const lid = 1.06;
      ctx.fillStyle = '#bc2b3c';
      ctx.beginPath();
      ctx.moveTo(0, -h + 0.5);
      ctx.lineTo(lx * lid, ly * lid - h);
      ctx.lineTo(bx * lid, by * lid - h);
      ctx.lineTo(rx * lid, ry * lid - h);
      ctx.closePath();
      ctx.fill();

      // 三面连续香槟金丝缎带
      ctx.strokeStyle = '#e8c468';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(lx * 0.5, ly * 0.5);
      ctx.lineTo(lx * 0.5, ly * 0.5 - h);
      ctx.lineTo(lx * 0.5 + rx, ly * 0.5 + ry - h);
      ctx.moveTo(rx * 0.5, ry * 0.5);
      ctx.lineTo(rx * 0.5, ry * 0.5 - h);
      ctx.lineTo(rx * 0.5 + lx, ry * 0.5 + ly - h);
      ctx.stroke();

      // 顶面丝绸蝴蝶结
      const bowX = bx * 0.5;
      const bowY = by * 0.5 - h - 1;
      ctx.fillStyle = '#f2d27c';
      ctx.beginPath();
      ctx.ellipse(bowX - 4.8, bowY - 1.2, 5.2, 2.6, -0.32, 0, Math.PI * 2);
      ctx.ellipse(bowX + 4.8, bowY - 1.2, 5.2, 2.6, 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff5cf';
      ctx.beginPath();
      ctx.arc(bowX, bowY - 0.5, 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    // 落地半陷雪堆时绘制柔和底部雪地接触阴影，不再画悬空挂绳
    if (o.physicsState === 'grounded') {
      ctx.fillStyle = 'rgba(20, 38, 68, 0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 6, 11, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.translate(0, -16);
    } else if (o.physicsState === 'hanging') {
      // 悬挂细金线
      ctx.strokeStyle = 'rgba(255, 224, 146, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 10);
      ctx.stroke();
    } else {
      ctx.translate(0, -12);
    }

    if (kind === 'bell') {
      // 吹制琥珀琉璃 / 磨砂香槟金双铃铛（冷月蓝天空高光 + 暖琥珀环境反光 + 酒红丝绒结）
      const drawSingleBell = (bx: number, by: number, rot: number) => {
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(rot);
        const grad = ctx.createLinearGradient(-8, 0, 8, 16);
        grad.addColorStop(0.0, 'rgba(236, 248, 255, 0.94)');
        grad.addColorStop(0.28, 'rgba(255, 226, 156, 0.94)');
        grad.addColorStop(0.72, 'rgba(222, 152, 62, 0.9)');
        grad.addColorStop(1.0, 'rgba(116, 68, 26, 0.88)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(-4, 0);
        ctx.quadraticCurveTo(-9, 10, -10, 14);
        ctx.quadraticCurveTo(0, 17, 10, 14);
        ctx.quadraticCurveTo(9, 10, 4, 0);
        ctx.closePath();
        ctx.fill();

        const brassPat = getBrushedBrassPattern(ctx);
        if (brassPat) {
          ctx.save();
          ctx.clip();
          ctx.globalAlpha = 0.62;
          ctx.fillStyle = brassPat;
          ctx.fillRect(-12, 0, 24, 18);
          ctx.restore();
        }

        // 冷蓝玻璃菲涅尔轮廓 + 左缘冷白高光脊 + 右下暖琥珀反光
        ctx.strokeStyle = 'rgba(214, 236, 255, 0.52)';
        ctx.lineWidth = 0.8;
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 254, 248, 0.84)';
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.moveTo(-3.2, 2.2);
        ctx.quadraticCurveTo(-6.2, 8.8, -6.8, 12.2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 214, 134, 0.56)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(3.0, 3.6);
        ctx.quadraticCurveTo(5.8, 9.4, 6.4, 12.4);
        ctx.stroke();

        ctx.fillStyle = '#ffdf92';
        ctx.beginPath();
        ctx.arc(0, 15.4, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };

      drawSingleBell(-5.5, 11, 0.24);
      drawSingleBell(5.5, 11, -0.24);

      // 暮红丝绒蝴蝶结 + 暖金微光边
      ctx.fillStyle = '#a81c30';
      ctx.beginPath();
      ctx.ellipse(-5.5, 10, 5.5, 3.2, -0.35, 0, Math.PI * 2);
      ctx.ellipse(5.5, 10, 5.5, 3.2, 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 224, 168, 0.36)';
      ctx.lineWidth = 0.65;
      ctx.stroke();
      ctx.fillStyle = '#e04f62';
      ctx.beginPath();
      ctx.arc(0, 10, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'bauble') {
      // 吹制通透玻璃球（拉丝香槟金挂帽 + 冷暮蓝天空月牙高光 + 暖琥珀环境反光弧 + 菲涅尔边缘光）
      ctx.fillStyle = '#e8c16b';
      ctx.fillRect(-3.2, 8, 6.4, 4.2);
      ctx.fillStyle = 'rgba(255, 250, 232, 0.7)';
      ctx.fillRect(-2.4, 8.4, 1.6, 3.4);

      const grad = ctx.createRadialGradient(-4, 17.5, 1.6, 0, 22, 12.5);
      grad.addColorStop(0.0, 'rgba(255, 248, 248, 0.96)');
      grad.addColorStop(0.28, o.data.color || '#c82b40');
      grad.addColorStop(0.78, 'rgba(72, 18, 34, 0.92)');
      grad.addColorStop(1.0, 'rgba(28, 22, 48, 0.94)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 22, 11.5, 0, Math.PI * 2);
      ctx.fill();

      // 左上冷月蓝天空折射高光月牙
      ctx.fillStyle = 'rgba(220, 242, 255, 0.68)';
      ctx.beginPath();
      ctx.ellipse(-4.2, 17.2, 3.8, 1.8, -0.62, 0, Math.PI * 2);
      ctx.fill();

      // 右下暖琥珀壁炉环境反光弧
      ctx.strokeStyle = 'rgba(255, 214, 146, 0.52)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 22, 9.6, 0.22, 1.42);
      ctx.stroke();

      // 纤细冷白玻璃菲涅尔边缘光
      ctx.strokeStyle = 'rgba(216, 236, 255, 0.36)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.arc(0, 22, 11.2, 0, Math.PI * 2);
      ctx.stroke();
    } else if (kind === 'stocking') {
      // 写实深酒红毛呢织纹圣诞袜 + 奶油蓬松羊羔绒袜口 + 金线刺绣
      const sockGrad = ctx.createLinearGradient(-8, 12, 8, 30);
      sockGrad.addColorStop(0, '#a8192a');
      sockGrad.addColorStop(0.55, '#82101f');
      sockGrad.addColorStop(1, '#4c0913');
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(-6.5, 11, 13, 18, 4);
      ctx.ellipse(-3, 28, 10, 6, -0.15, 0, Math.PI * 2);
      ctx.fillStyle = sockGrad;
      ctx.fill();
      const sockKnit = getKnitWoolPattern(ctx);
      if (sockKnit) {
        ctx.clip();
        ctx.globalAlpha = 0.72;
        ctx.fillStyle = sockKnit;
        ctx.fillRect(-16, 10, 32, 26);
      }
      ctx.restore();
      // 奶油色蓬松羊羔绒毛球袜口（多团绒毛而非硬矩形）
      for (let i = -2; i <= 2; i++) {
        const fx = i * 3.4;
        const fg = ctx.createRadialGradient(fx - 1, 9.5, 0.5, fx, 11, 4.4);
        fg.addColorStop(0, '#fffaf0');
        fg.addColorStop(0.65, '#e8dfd4');
        fg.addColorStop(1, '#a69fa8');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(fx, 11 + (i % 2 === 0 ? 0 : 0.6), 3.9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(232, 196, 112, 0.75)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(-6, 19);
      ctx.lineTo(6, 19);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (kind === 'cane') {
      // 写实立体釉面薄荷拐杖糖（深红底柱 + 奶油螺旋条纹 + 顶部玻璃釉面高光弧）
      ctx.strokeStyle = '#9c1424';
      ctx.lineWidth = 5.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 32);
      ctx.lineTo(0, 14);
      ctx.arc(5, 14, 5, Math.PI, 0, false);
      ctx.stroke();
      ctx.strokeStyle = '#f8f0e4';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([3.8, 4.2]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-1.1, 30);
      ctx.lineTo(-1.1, 14);
      ctx.arc(5, 14, 6.0, Math.PI, -0.3, false);
      ctx.stroke();
    } else {
      // 切面透光冰晶星芒吊坠
      const pulse = 0.78 + 0.22 * Math.sin(timeSec * 3.5);
      ctx.save();
      ctx.translate(0, 21);
      drawOpticalGlow(ctx, 0, 0, 16 * pulse, '#d6ecff', 0.56 * pulse, true);
      ctx.strokeStyle = `rgba(222, 242, 255, ${pulse})`;
      ctx.lineWidth = 1.8;
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * 11, Math.sin(a) * 11);
        ctx.moveTo(Math.cos(a) * 6.5, Math.sin(a) * 6.5);
        ctx.lineTo(Math.cos(a + 0.45) * 9.2, Math.sin(a + 0.45) * 9.2);
        ctx.moveTo(Math.cos(a) * 6.5, Math.sin(a) * 6.5);
        ctx.lineTo(Math.cos(a - 0.45) * 9.2, Math.sin(a - 0.45) * 9.2);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }
}
