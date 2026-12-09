import type { SoundEngine } from '../audio/SoundEngine';
import type { ObstacleRect, WindowDecorStyle } from '../types';
import { getBrushedBrassPattern } from '../utils/MaterialTextures';
import { drawOpticalGlow, getSharedSceneLighting } from '../utils/OpticalLights';
import {
  isPointOccludedByUpperWindow,
  isWindowObstacle,
  sortWindowsBackToFront,
  withWindowOcclusionClip,
} from '../utils/WindowOcclusion';
import { getSharedPhotoPineBank } from './PhotoPineBoughs';

export type { WindowDecorStyle };

export interface WindowDecorOptions {
  enabled?: boolean;
  style?: WindowDecorStyle;
  cornerOrnamentsEnabled?: boolean;
}

export interface WindowDecorKinematicsInput {
  vx: number;
  vy: number;
  ax: number;
  ay: number;
}

export interface WindowDecorHooks {
  /** 查询指定窗口当前积雪平均厚度，用于驱动松枝挂霜 */
  getSnowDepth?: (windowId: string) => number;
  /** 可选复用 SnowPhysicsSystem 已追踪的窗口运动学状态 */
  getKinematics?: (windowId: string) => WindowDecorKinematicsInput | null;
  /** 窗口剧烈晃动或鼠标拂过导致松枝抖落轻霜时的回调 */
  onFrostShake?: (x: number, y: number, vx: number, vy: number, count: number) => void;
}

/** 单个拱段的悬链物理观测量 */
export interface WindowDecorArchInspect {
  /** 该拱段两端锚点之间的水平跨度（px） */
  span: number;
  /** 基于跨度非线性幂律计算的目标静止下垂深度（px） */
  targetSag: number;
  /** 当前 Verlet 仿真下该拱段实际最大下垂深度（px） */
  maxSag: number;
  /** 悬链线松弛比（绳长/跨度 - 1） */
  slack: number;
  /** 锚点处彩条受力切线相对水平线的下倾角（rad） */
  endSlopeRad: number;
}

/** 供单元测试与调试观测单个窗口彩条及挂饰实时物理状态 */
export interface WindowDecorInspectState {
  archCount: number;
  nodeCount: number;
  /** 彩条中间质点相对静止悬链线的横向偏移最大值（验证窗口移动/风吹产生的真实摆动） */
  maxLateralSway: number;
  leftAngle: number;
  rightAngle: number;
  avgFrost: number;
  /** 窗口彩条总有效跨度（px） */
  span: number;
  /** 单拱最大跨度（px） */
  maxArchSpan: number;
  /** 当前所有拱段中最大的自然下垂深度（px，相对顶缘锚点） */
  maxSag: number;
  /** 各拱段悬链参数明细 */
  arches: WindowDecorArchInspect[];
  /** 当前帧有界运动前馈补偿偏移量（px，高速拖窗抵消 WebView2+DWM 管线延迟，停手后平滑归零） */
  leadOffsetX: number;
  leadOffsetY: number;
  /** 首尾挂带锚点与本帧有效预测窗角之间的最大位置误差（px，严格锁死为 0） */
  anchorErrorPx: number;
  /** 右上角窗口控制按钮（— □ ×）安全避让宽度（px） */
  captionButtonSafeWidth: number;
  /** 彩条有效右端锚点 X 坐标（最大化/贴顶窗严格 <= rect.x + rect.width - captionButtonSafeWidth） */
  effectiveRightX: number;
  /** 右侧边角挂饰锚点 X 坐标 */
  rightCornerX: number;
}

interface VerletNode {
  x: number;
  y: number;
  ox: number;
  oy: number;
  /** 节点相对锚点静止横坐标，用于估算偏摆幅度 */
  restX: number;
  restY: number;
  /** 节点相对质量（中段挂有装饰球/松果/花结处更重，形成真实重力拉扯） */
  mass: number;
  /** 附着在松枝彩条上的雪霜厚度 [0, 1] */
  frost: number;
}

interface GarlandArch {
  nodes: VerletNode[];
  segLen: number;
  /** 拱段左右端点在窗口顶边上的相对比例 [0, 1] */
  startFrac: number;
  endFrac: number;
  /** 当前拱段跨度（px） */
  span: number;
  /** 当前拱段目标静止悬链下垂深度（px） */
  targetSag: number;
  /** 拱底自然下垂松弛系数 */
  slack: number;
  /** 中段垂坠挂饰的二级微摆角与角速度 */
  pendantTheta: number;
  pendantOmega: number;
}

type CornerOrnamentKind =
  | 'bow-bells'
  | 'holly-bell'
  | 'gold-bauble'
  | 'crimson-bauble'
  | 'mini-wreath'
  | 'holly-star';

interface CornerOrnamentRuntime {
  side: 'left' | 'right';
  x: number;
  y: number;
  theta: number;
  omega: number;
  /** 垂坠子件二级滞后摆角（如铃铛/彩球相对蝴蝶结的二次惯性摆动） */
  subTheta: number;
  subOmega: number;
  frost: number;
  lastRingAt: number;
}

interface DecorSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  r: number;
  sourceWindowId?: string;
}

interface WindowDecorRuntime {
  id: string;
  /** 本帧经有界前馈预测后的有效绘制窗口矩形 */
  rect: ObstacleRect;
  /** 宿主上报的最新原始窗口坐标（用于检测真实位移与停手零过冲归位） */
  rawX: number;
  rawY: number;
  rawW: number;
  rawH: number;
  /** 距离最近一次真实窗位变化的仿真时间（秒），停手 >35ms 快速平滑衰减前馈偏移 */
  sinceMoveSec: number;
  /** 当前生效的有界运动前馈补偿偏移（px） */
  leadOffsetX: number;
  leadOffsetY: number;
  /** 最近一帧锚点相对有效窗角的最大误差（px，应恒为 0） */
  anchorErrorPx: number;
  seed: number;
  arches: GarlandArch[];
  leftCorner: CornerOrnamentRuntime;
  rightCorner: CornerOrnamentRuntime;
  /** 独立窗口运动学追踪（当未传入外部 kinematics 钩子时自动生效） */
  vx: number;
  vy: number;
  ax: number;
  ay: number;
  lastUpdateMs: number;
}

const NODES_PER_ARCH = 14; // 每拱 14 段、15 个质点，宽跨度悬链曲线丝滑圆润且保持 60fps 轻量计算
const MIN_DECOR_WIDTH = 140;
const MIN_DECOR_HEIGHT = 86;
// WebView2 IPC + rAF + DWM 跨进程合成固有滞后补偿（~24ms，有界上限 38ms）
const PIPELINE_LEAD_SEC = 0.024;
const MAX_LEAD_SEC = 0.038;
const MAX_LEAD_OFFSET_X = 42;
const MAX_LEAD_OFFSET_Y = 36;

/**
 * 直接作用于每一个打开的非最大化软件窗口的圣诞物理彩条与边角挂饰系统
 * - Verlet 悬链线质点链仿真：窗口拖动、急停、晃动或大风吹过时产生柔软真实的惯性摆动、波浪起伏与回弹
 * - 4 种节日装饰风格（松枝暖灯彩条 / 金红亮片彩带 / 星光微灯串 / 豪华节日全套）
 * - 窗口左上/右上角自适应立体挂饰（红丝绒蝴蝶结+双金铃 / 冬青红果 / 光泽圣诞球 / 迷你松枝花环）
 * - 动态松枝挂霜：与窗顶积雪深度联动，松枝顶部缓慢凝霜，晃动窗口或鼠标轻拂时抖落细腻雪粉
 * - 严格避开全屏/最大化窗口与极小工具窗，垂挂深度克制在窗顶边缘，绝不遮挡窗口正文与关闭按钮
 */
export class WindowDecorSystem {
  private width = 1280;
  private height = 720;

  private enabled = true;
  private style: WindowDecorStyle = 'pine-garland';
  private cornerOrnamentsEnabled = true;

  private windows = new Map<string, WindowDecorRuntime>();
  private lastObstacles: ObstacleRect[] = [];
  private sparks: DecorSpark[] = [];

  constructor(width: number, height: number, options?: WindowDecorOptions) {
    this.resize(width, height);
    if (options) {
      this.setOptions(options);
    }
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.windows.clear();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setStyle(style: WindowDecorStyle): void {
    this.style = style;
  }

  public getStyle(): WindowDecorStyle {
    return this.style;
  }

  public setCornerOrnamentsEnabled(enabled: boolean): void {
    this.cornerOrnamentsEnabled = enabled;
  }

  public setOptions(opts: WindowDecorOptions): void {
    if (opts.enabled !== undefined) this.setEnabled(opts.enabled);
    if (opts.style !== undefined) this.style = opts.style;
    if (opts.cornerOrnamentsEnabled !== undefined) {
      this.cornerOrnamentsEnabled = opts.cornerOrnamentsEnabled;
    }
  }

  public clear(): void {
    this.windows.clear();
    this.lastObstacles = [];
    this.sparks.length = 0;
  }

  public getDecoratedWindowIds(): string[] {
    return Array.from(this.windows.keys());
  }

  /** 返回指定窗口装饰的实时物理观测量（供单测与调试验证下垂深度、摆动与挂霜） */
  public getWindowDecorState(windowId: string): WindowDecorInspectState | null {
    const rt = this.windows.get(windowId);
    if (!rt) return null;
    let nodeCount = 0;
    let maxLateralSway = 0;
    let frostSum = 0;
    let totalSpan = 0;
    let maxArchSpan = 0;
    let overallMaxSag = 0;
    const archInspects: WindowDecorArchInspect[] = [];

    for (const arch of rt.arches) {
      const first = arch.nodes[0];
      const last = arch.nodes[arch.nodes.length - 1];
      const anchorY = (first.y + last.y) * 0.5;
      const span = Math.max(0, last.x - first.x);
      totalSpan += span;
      if (span > maxArchSpan) maxArchSpan = span;

      let archMaxSag = 0;
      for (let i = 1; i < arch.nodes.length - 1; i++) {
        const n = arch.nodes[i];
        nodeCount++;
        const sway = Math.abs(n.x - n.restX);
        if (sway > maxLateralSway) maxLateralSway = sway;
        const sag = Math.max(0, n.y - anchorY);
        if (sag > archMaxSag) archMaxSag = sag;
        frostSum += n.frost;
      }
      if (archMaxSag > overallMaxSag) overallMaxSag = archMaxSag;

      const nextNode = arch.nodes[1];
      const endSlopeRad = nextNode
        ? Math.atan2(Math.max(0, nextNode.y - first.y), Math.max(1e-3, nextNode.x - first.x))
        : 0;

      archInspects.push({
        span,
        targetSag: arch.targetSag,
        maxSag: archMaxSag,
        slack: arch.slack,
        endSlopeRad,
      });
    }

    const metrics = this.computeAnchorMetrics(rt.rect);
    const lastArch = rt.arches[rt.arches.length - 1];
    const effectiveRightX = lastArch
      ? lastArch.nodes[lastArch.nodes.length - 1].x
      : metrics.visRight - metrics.padX;

    return {
      archCount: rt.arches.length,
      nodeCount,
      maxLateralSway,
      leftAngle: rt.leftCorner.theta,
      rightAngle: rt.rightCorner.theta,
      avgFrost: nodeCount > 0 ? frostSum / nodeCount : 0,
      span: totalSpan,
      maxArchSpan,
      maxSag: overallMaxSag,
      arches: archInspects,
      leadOffsetX: rt.leadOffsetX,
      leadOffsetY: rt.leadOffsetY,
      anchorErrorPx: rt.anchorErrorPx,
      captionButtonSafeWidth: metrics.captionButtonSafeWidth,
      effectiveRightX,
      rightCornerX: rt.rightCorner.x,
    };
  }

  /**
   * 统一只读物理状态检查接口：
   * - 传入 windowId 时返回该窗口的悬链跨度、最大自然下垂深度与摆动观测量
   * - 不传参时返回所有已装饰窗口的状态集合
   */
  public getInspectState(windowId: string): WindowDecorInspectState | null;
  public getInspectState(): { windows: Array<{ id: string } & WindowDecorInspectState> };
  public getInspectState(
    windowId?: string
  ): WindowDecorInspectState | null | { windows: Array<{ id: string } & WindowDecorInspectState> } {
    if (windowId !== undefined) {
      return this.getWindowDecorState(windowId);
    }
    const windows: Array<{ id: string } & WindowDecorInspectState> = [];
    for (const id of this.windows.keys()) {
      const st = this.getWindowDecorState(id);
      if (st) {
        windows.push({ id, ...st });
      }
    }
    return { windows };
  }

  /** 判断某障碍物矩形是否为适合装饰的可见软件窗口（含最大化/贴顶窗口，剔除极小工具窗与离屏窗） */
  private isEligibleWindow(obs: ObstacleRect): boolean {
    if (!isWindowObstacle(obs)) return false;
    if (obs.width < MIN_DECOR_WIDTH || obs.height < MIN_DECOR_HEIGHT) return false;
    // 若窗口顶部已完全超出可见区域，跳过以免悬空绘制
    if (obs.y > this.height - 24 || obs.y + obs.height < 24) return false;
    const visLeft = Math.max(0, obs.x);
    const visRight = Math.min(this.width, obs.x + obs.width);
    if (visRight - visLeft < MIN_DECOR_WIDTH) return false;
    return true;
  }

  /**
   * 按窗口可见宽度决定悬链线拱段数量：
   * - 常规窗口打破旧版 320px/700px 过度切碎的僵直感，500~750px 保持整段大气悬链、760~1380px 为舒展双大拱
   * - 最大化宽屏窗口（visW >= 1020）保持 3 段宏伟长拱，兼顾大跨度优雅下垂与标签栏可视性
   */
  private computeArchCount(winWidth: number, isMaximized = false): number {
    if (isMaximized && winWidth >= 1020) return 3;
    if (winWidth >= 1380) return 3;
    if (winWidth >= 760) return 2;
    return 1;
  }

  /**
   * 计算真实重力悬链线目标下垂深度与对应松弛系数：
   * - 随跨度呈非线性幂律增长（span^1.32），短跨度轻巧克制，长跨度明显沉坠舒展
   * - 最大化贴顶窗口按 0.72x 柔和收敛并设合理上限，避免遮挡浏览器标签栏与正文区
   */
  private computeCatenaryParams(
    span: number,
    isMaximized: boolean
  ): { targetSag: number; slack: number } {
    const safeSpan = Math.max(40, span);
    const powerSag = 10.6 * Math.pow(safeSpan / 240, 1.32);
    const rawSag = isMaximized ? powerSag * 0.72 : powerSag;
    const minSag = isMaximized ? 6.5 : 7.5;
    const maxSag = isMaximized ? 44.0 : 72.0;
    const targetSag = Math.max(minSag, Math.min(maxSag, rawSag));

    // 二阶悬链线弧长展开：L ≈ S + 8*d^2/(3*S) - 32*d^4/(5*S^3)
    const ratio = targetSag / safeSpan;
    const ratioSq = ratio * ratio;
    const rawSlack = (8 / 3) * ratioSq - (32 / 5) * ratioSq * ratioSq;
    const slack = Math.max(0.014, Math.min(0.36, rawSlack));
    return { targetSag, slack };
  }

  /** 计算悬链线归一化剖面 y(t) ∈ [0, 1]（比纯 sin 在两端斜率更陡、底部更沉重饱满） */
  private sampleCatenaryProfile(t: number): number {
    const u = (t - 0.5) * 2; // [-1, 1]
    const k = 1.65;
    const denom = Math.cosh(k) - 1;
    return Math.max(0, (Math.cosh(k) - Math.cosh(k * u)) / denom);
  }

  /** 计算各质点的相对重力负载：中段装饰球/松果/浆果簇更重，形成真实垂坠拉扯感 */
  private computeNodeMass(index: number, last: number): number {
    if (index <= 0 || index >= last) return 1;
    const t = index / last;
    const centerDist = Math.abs(t - 0.5);
    // 基础自重在中部略厚实（松枝编织重叠）
    let mass = 1.0 + 0.28 * Math.sin(t * Math.PI);
    // 拱底正中承重挂饰（圣诞球/松果/双浆果结）施加显著局部重力负载
    if (centerDist < 0.085) {
      mass += this.style === 'festive-mix' ? 0.85 : this.style === 'fairy-lights' ? 0.22 : 0.58;
    } else if (Math.abs(t - 0.28) < 0.06 || Math.abs(t - 0.72) < 0.06) {
      // 1/4 与 3/4 处对称冬青浆果/小饰球负载
      mass += this.style === 'fairy-lights' ? 0.1 : 0.26;
    }
    return mass;
  }

  /** 判断窗口是否为最大化或贴近屏幕顶部的宽窗（rect.isMaximized 或 rect.y <= 16 && rect.width >= 0.75 * screenW） */
  private isMaximizedOrTopWide(rect: ObstacleRect): boolean {
    return (
      Boolean((rect as ObstacleRect & { isMaximized?: boolean }).isMaximized) ||
      (rect.y <= 16 && rect.width >= this.width * 0.75)
    );
  }

  /**
   * 计算指定软件窗口右上角控制按钮（最小化 / 最大化 / 关闭）的安全避让宽度（px）：
   * - 最大化或贴顶宽窗：Math.min(176, Math.max(138, rect.width * 0.14))，彻底清空 — □ × 视野；
   * - 贴顶分屏窗（rect.y <= 16）：按窗宽比例预留安全宽度；
   * - 普通浮动窗：用于右侧角饰避让与点击保护，不破坏宽窗悬链物理跨度。
   */
  public getCaptionButtonSafeWidth(rect: ObstacleRect): number {
    if (this.isMaximizedOrTopWide(rect)) {
      return Math.min(176, Math.max(138, rect.width * 0.14));
    }
    if (rect.y <= 16) {
      const maxClear = Math.max(0, rect.width - MIN_DECOR_WIDTH);
      return Math.min(maxClear, Math.min(172, Math.max(120, rect.width * 0.24)));
    }
    return Math.min(148, Math.max(52, rect.width * 0.2));
  }

  /** 判断屏幕点是否位于某软件窗口右上角控制按钮保护区内 */
  private isPointInCaptionButtons(rect: ObstacleRect, x: number, y: number): boolean {
    const safeW = this.getCaptionButtonSafeWidth(rect);
    if (safeW <= 0) return false;
    const isTop = this.isMaximizedOrTopWide(rect) || rect.y <= 16;
    const safeH = isTop ? 52 : 42;
    const rightEdge = rect.x + rect.width;
    return x >= rightEdge - safeW && x <= rightEdge + 2 && y >= Math.max(0, rect.y - 4) && y <= rect.y + safeH;
  }

  /** 计算窗口顶边彩条与边角挂饰的安全可见锚点（最大化/贴顶窗口收束至控制按钮左侧，浮窗右角饰避开 × 按钮） */
  private computeAnchorMetrics(rect: ObstacleRect): {
    visLeft: number;
    visRight: number;
    visW: number;
    anchorY: number;
    padX: number;
    leftCornerX: number;
    rightCornerX: number;
    leftCornerY: number;
    rightCornerY: number;
    isMaximized: boolean;
    isTopDocked: boolean;
    captionButtonSafeWidth: number;
  } {
    const visLeft = Math.max(0, rect.x);
    const rawRight = Math.min(this.width, rect.x + rect.width);
    const isMaximized = this.isMaximizedOrTopWide(rect);
    const isTopDocked = rect.y <= 16 || isMaximized;
    const captionButtonSafeWidth = this.getCaptionButtonSafeWidth(rect);

    // 最大化/贴顶窗口：彩条右端点严格提前收束在 rect.x + rect.width - captionButtonSafeWidth 左侧，绝不横穿 — □ × 按钮上方！
    const buttonLeftX = rect.x + rect.width - captionButtonSafeWidth;
    const visRight = isTopDocked
      ? Math.max(visLeft + Math.min(MIN_DECOR_WIDTH, Math.max(60, rawRight - visLeft)), Math.min(rawRight, buttonLeftX))
      : rawRight;
    const visW = Math.max(40, visRight - visLeft);
    const anchorY = isTopDocked ? Math.max(2.0, rect.y + 2.5) : rect.y + 3.0;
    const padX = Math.min(18, Math.max(10, visW * 0.02));
    const usableRight = Math.max(visLeft + padX + 36, visRight - padX);

    const leftCornerX = Math.max(14, visLeft + (isTopDocked ? 14 : 5));
    const leftCornerY = isTopDocked ? Math.max(5.0, rect.y + 5.0) : rect.y + 4.5;

    let rightCornerX: number;
    let rightCornerY: number;
    if (isTopDocked) {
      // 最大化/贴顶窗口：右侧挂饰同步收束至彩条右端锚点左侧，彻底清空右上角控制按钮区域！
      rightCornerX = Math.max(leftCornerX + 40, Math.min(buttonLeftX - 10, usableRight - 4));
      rightCornerY = leftCornerY;
    } else if (rawRight <= this.width - 22) {
      // 普通浮动窗口且右侧有屏幕留白：将右侧角饰挂在窗框外缘雪檐肩部，对称美观且完全不遮挡窗内右上角 × 按钮！
      rightCornerX = Math.min(this.width - 14, rawRight + 10);
      rightCornerY = rect.y + 1.5;
    } else {
      // 浮窗贴近屏幕最右缘时：将右侧角饰左移至控制按钮保护区左侧
      rightCornerX = Math.max(leftCornerX + 48, buttonLeftX - 10);
      rightCornerY = rect.y + 3.0;
    }

    return {
      visLeft,
      visRight,
      visW,
      anchorY,
      padX,
      leftCornerX,
      rightCornerX,
      leftCornerY,
      rightCornerY,
      isMaximized,
      isTopDocked,
      captionButtonSafeWidth,
    };
  }

  private hashString(str: string): number {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) % 10000;
  }

  private buildArchesForRect(rect: ObstacleRect, initialFrost = 0.25): GarlandArch[] {
    const m = this.computeAnchorMetrics(rect);
    const count = this.computeArchCount(m.visW, m.isMaximized);
    const usableLeft = m.visLeft + m.padX;
    const usableRight = m.visRight - m.padX;
    const usableW = Math.max(40, usableRight - usableLeft);
    const safeW = Math.max(1, rect.width);
    const arches: GarlandArch[] = [];

    for (let a = 0; a < count; a++) {
      const x0 = usableLeft + (usableW * a) / count;
      const x1 = usableLeft + (usableW * (a + 1)) / count;
      const f0 = (x0 - rect.x) / safeW;
      const f1 = (x1 - rect.x) / safeW;
      const span = Math.max(36, x1 - x0);
      const { targetSag, slack } = this.computeCatenaryParams(span, m.isMaximized);
      const segLen = (span * (1 + slack)) / NODES_PER_ARCH;

      const nodes: VerletNode[] = [];
      for (let i = 0; i <= NODES_PER_ARCH; i++) {
        const t = i / NODES_PER_ARCH;
        const profile = this.sampleCatenaryProfile(t);
        const nx = x0 + (x1 - x0) * t;
        const ny = m.anchorY + profile * targetSag;
        nodes.push({
          x: nx,
          y: ny,
          ox: nx,
          oy: ny,
          restX: nx,
          restY: ny,
          mass: this.computeNodeMass(i, NODES_PER_ARCH),
          frost: initialFrost * (0.65 + 0.35 * Math.sin(t * Math.PI)),
        });
      }

      arches.push({
        nodes,
        segLen,
        startFrac: f0,
        endFrac: f1,
        span,
        targetSag,
        slack,
        pendantTheta: 0,
        pendantOmega: 0,
      });
    }
    return arches;
  }

  private createWindowRuntime(rect: ObstacleRect, nowMs: number): WindowDecorRuntime {
    const seed = this.hashString(rect.id) * 0.019;
    const m = this.computeAnchorMetrics(rect);
    return {
      id: rect.id,
      rect: { ...rect },
      rawX: rect.x,
      rawY: rect.y,
      rawW: rect.width,
      rawH: rect.height,
      sinceMoveSec: 1.0,
      leadOffsetX: 0,
      leadOffsetY: 0,
      anchorErrorPx: 0,
      seed,
      arches: this.buildArchesForRect(rect, 0.22),
      leftCorner: {
        side: 'left',
        x: m.leftCornerX,
        y: m.leftCornerY,
        theta: 0.06,
        omega: 0,
        subTheta: 0.08,
        subOmega: 0,
        frost: 0.2,
        lastRingAt: 0,
      },
      rightCorner: {
        side: 'right',
        x: m.rightCornerX,
        y: m.rightCornerY,
        theta: -0.06,
        omega: 0,
        subTheta: -0.08,
        subOmega: 0,
        frost: 0.2,
        lastRingAt: 0,
      },
      vx: rect.vx ?? 0,
      vy: rect.vy ?? 0,
      ax: 0,
      ay: 0,
      lastUpdateMs: nowMs,
    };
  }

  /**
   * 推进所有软件窗口彩条 Verlet 质点链、边角阻尼摆挂饰、松枝挂霜与星光微粒物理
   */
  public update(
    dt: number,
    timeSec: number,
    obstacles: ObstacleRect[],
    windStrength: number,
    mouseX: number,
    mouseY: number,
    mouseVx: number,
    mouseVy: number,
    mouseActive: boolean,
    sound?: SoundEngine,
    hooks?: WindowDecorHooks
  ): void {
    const safeDt = Math.min(0.033, Math.max(0.001, dt));
    const nowMs = performance.now();
    this.lastObstacles = obstacles;

    if (!this.enabled) {
      this.windows.clear();
      this.updateSparks(safeDt);
      return;
    }

    const seen = new Set<string>();
    const windForce = windStrength * 1.65;

    for (const obs of obstacles) {
      if (!this.isEligibleWindow(obs)) continue;
      seen.add(obs.id);

      let rt = this.windows.get(obs.id);
      if (!rt) {
        rt = this.createWindowRuntime(obs, nowMs);
        this.windows.set(obs.id, rt);
      }

      // 1. 追踪原始窗口真实位移与敏捷速度，计算有界自适应运动前馈预测（抵消 WebView2+DWM 跨进程 24~38ms 滞后）
      const rawDx = obs.x - rt.rawX;
      const rawDy = obs.y - rt.rawY;
      const hasRealMove = Math.hypot(rawDx, rawDy) > 0.05;
      rt.rawX = obs.x;
      rt.rawY = obs.y;
      rt.rawW = obs.width;
      rt.rawH = obs.height;

      const extKin = hooks?.getKinematics?.(obs.id);
      const prevVx = rt.vx;
      const prevVy = rt.vy;
      const dtKin = Math.max(0.006, safeDt);

      if (hasRealMove) {
        rt.sinceMoveSec = 0;
        const instVx = typeof obs.vx === 'number' && Math.abs(obs.vx) > 4 ? obs.vx : rawDx / dtKin;
        const instVy = typeof obs.vy === 'number' && Math.abs(obs.vy) > 4 ? obs.vy : rawDy / dtKin;
        // 拖窗首帧低滞后响应，确保前馈预测即时生效
        rt.vx = Math.max(-2600, Math.min(2600, Math.abs(prevVx) < 8 ? instVx : prevVx * 0.2 + instVx * 0.8));
        rt.vy = Math.max(-2600, Math.min(2600, Math.abs(prevVy) < 8 ? instVy : prevVy * 0.2 + instVy * 0.8));
      } else {
        rt.sinceMoveSec = Math.min(1.0, rt.sinceMoveSec + safeDt);
        if (extKin && (Math.abs(extKin.vx) > 8 || Math.abs(extKin.vy) > 8) && rt.sinceMoveSec < 0.055) {
          rt.vx = extKin.vx;
          rt.vy = extKin.vy;
        } else {
          // 停手快速衰减速度，杜绝过冲
          const vDecay = rt.sinceMoveSec > 0.055 ? 0 : Math.exp(-safeDt / 0.015);
          rt.vx *= vDecay;
          rt.vy *= vDecay;
          if (Math.abs(rt.vx) < 8) rt.vx = 0;
          if (Math.abs(rt.vy) < 8) rt.vy = 0;
        }
      }
      rt.ax = Math.max(-16000, Math.min(16000, (rt.vx - prevVx) / dtKin));
      rt.ay = Math.max(-16000, Math.min(16000, (rt.vy - prevVy) / dtKin));
      rt.lastUpdateMs = nowMs;

      // 有界自适应前馈偏移：连续活跃移动期间补偿 24~38ms 合成管线延迟；停手 35~55ms 后平滑指数归零防过冲！
      const speedMag = Math.hypot(rt.vx, rt.vy);
      if (rt.sinceMoveSec < 0.05 && speedMag > 18) {
        const leadSec = Math.max(0, Math.min(MAX_LEAD_SEC, rt.sinceMoveSec + PIPELINE_LEAD_SEC));
        const targetLeadX = Math.max(-MAX_LEAD_OFFSET_X, Math.min(MAX_LEAD_OFFSET_X, rt.vx * leadSec));
        const targetLeadY = Math.max(-MAX_LEAD_OFFSET_Y, Math.min(MAX_LEAD_OFFSET_Y, rt.vy * leadSec));
        rt.leadOffsetX += (targetLeadX - rt.leadOffsetX) * 0.72;
        rt.leadOffsetY += (targetLeadY - rt.leadOffsetY) * 0.72;
      } else {
        // 停手后 ~40ms 内平滑归零至精确原始窗位 (rawX, rawY)
        const leadDecay = Math.exp(-safeDt / 0.014);
        rt.leadOffsetX *= leadDecay;
        rt.leadOffsetY *= leadDecay;
        if (Math.abs(rt.leadOffsetX) < 0.15) rt.leadOffsetX = 0;
        if (Math.abs(rt.leadOffsetY) < 0.15) rt.leadOffsetY = 0;
      }

      // 构造本帧有效预测窗口矩形，使彩条首尾挂钩与角饰 100% 锁死在视觉窗口顶边
      const effObs: ObstacleRect = {
        ...obs,
        x: obs.x + rt.leadOffsetX,
        y: obs.y + rt.leadOffsetY,
      };

      const dx = effObs.x - rt.rect.x;
      const dy = effObs.y - rt.rect.y;
      const dw = Math.abs(effObs.width - rt.rect.width);

      // 仅当窗口跨越拱数档位时重建；宽度平滑缩放（dw != 0）时保持节点连续并按比例重映射，杜绝弹飞抖动！
      const prevMetrics = this.computeAnchorMetrics(rt.rect);
      const metrics = this.computeAnchorMetrics(effObs);
      const desiredArches = this.computeArchCount(metrics.visW, metrics.isMaximized);
      const dockedModeFlipped = metrics.isTopDocked !== prevMetrics.isTopDocked;
      if (rt.arches.length !== desiredArches) {
        rt.arches = this.buildArchesForRect(effObs, 0.22);
      } else if (dw > 0.5 || dockedModeFlipped) {
        const oldLeft = prevMetrics.visLeft + prevMetrics.padX;
        const oldW = Math.max(40, prevMetrics.visRight - prevMetrics.padX - oldLeft);
        const newLeft = metrics.visLeft + metrics.padX;
        const newW = Math.max(40, metrics.visRight - metrics.padX - newLeft);
        const scaleX = newW / oldW;
        // 仅做跨度比例重映射并抵消后续刚体平移 dx，避免移动+缩放同帧时产生双重平移拉伸
        const baseX = Math.hypot(dx, dy) > 0.01 ? newLeft - dx : newLeft;
        for (const arch of rt.arches) {
          for (const n of arch.nodes) {
            const mappedX = baseX + (n.x - oldLeft) * scaleX;
            const mappedOx = baseX + (n.ox - oldLeft) * scaleX;
            n.x = mappedX;
            n.ox = mappedOx;
          }
        }
      }
      rt.rect = { ...effObs };

      const snowDepth = hooks?.getSnowDepth?.(obs.id) ?? 6;
      const targetFrost = Math.min(1, Math.max(0, (snowDepth - 1.5) / 14));
      const anchorY = metrics.anchorY;
      const usableLeft = metrics.visLeft + metrics.padX;
      const usableW = Math.max(40, metrics.visRight - metrics.padX - usableLeft);
      const mouseAvailableForWin =
        mouseActive && !isPointOccludedByUpperWindow(mouseX, mouseY, obs.id, obstacles);

      // 2. 更新每段悬链线 Verlet 物理（含非线性重力垂坠、局部负载拉扯、低频弹性惯性与鼠标轻拂）
      for (let ai = 0; ai < rt.arches.length; ai++) {
        const arch = rt.arches[ai];
        const x0 = usableLeft + (usableW * ai) / rt.arches.length;
        const x1 = usableLeft + (usableW * (ai + 1)) / rt.arches.length;
        const span = Math.max(36, x1 - x0);
        const { targetSag, slack } = this.computeCatenaryParams(span, metrics.isMaximized);
        arch.span = span;
        arch.targetSag = targetSag;
        arch.slack = slack;
        arch.segLen = (span * (1 + arch.slack)) / NODES_PER_ARCH;

        const last = arch.nodes.length - 1;
        // 锁定两端锚点在窗口顶缘
        arch.nodes[0].x = x0;
        arch.nodes[0].y = anchorY;
        arch.nodes[0].ox = x0;
        arch.nodes[0].oy = anchorY;
        arch.nodes[0].restX = x0;
        arch.nodes[0].restY = anchorY;
        arch.nodes[0].mass = 1;

        arch.nodes[last].x = x1;
        arch.nodes[last].y = anchorY;
        arch.nodes[last].ox = x1;
        arch.nodes[last].oy = anchorY;
        arch.nodes[last].restX = x1;
        arch.nodes[last].restY = anchorY;
        arch.nodes[last].mass = 1;

        // 跨度越长：彩条自重越明显、低频摆动阻尼越舒缓、窗口拖动时的拉扯惯性越丰满
        const spanFactor = Math.max(0, Math.min(1, (span - 180) / 560));
        const archGravity = 460 + spanFactor * 240;
        const damping = 0.922 + spanFactor * 0.032; // 长跨度更悠扬的低频摆动回弹
        const moveMag = Math.hypot(dx, dy);
        const accelMag = Math.hypot(rt.ax, rt.ay);

        for (let i = 1; i < last; i++) {
          const n = arch.nodes[i];
          const tFrac = i / last;
          const archBell = Math.sin(tFrac * Math.PI); // 中部自由度最大、靠近锚点最紧
          const catProfile = this.sampleCatenaryProfile(tFrac);
          n.mass = this.computeNodeMass(i, last);
          n.restX = x0 + (x1 - x0) * tFrac;
          n.restY = anchorY + catProfile * targetSag;

          // 工业级「1:1 刚体随动 + 柔和限幅惯性反冲」模型：
          // 1) 当帧立刻 100% 刚体平移 (dx, dy)，彩条与挂钩零延迟、零脱节紧贴窗口顶边；
          // 2) 仅注入极轻的限幅空气阻力反冲（主要摆动由加速/急停时的 inertialFx 驱动），高速拖窗也不脱节甩飞！
          if (moveMag > 0.01) {
            n.x += dx;
            n.y += dy;
            const recoilX = Math.max(-2.2, Math.min(2.2, dx * 0.045 * archBell));
            const recoilY = Math.max(-1.6, Math.min(1.6, dy * 0.035 * archBell));
            n.ox += dx + recoilX;
            n.oy += dy + recoilY;
          }

          const vx = (n.x - n.ox) * damping;
          const vy = (n.y - n.oy) * damping;
          n.ox = n.x;
          n.oy = n.y;

          // 阵风行波（长跨度带更舒缓的低频波浪）+ 柔和限幅加速度惯性
          const waveFreq = 2.4 - spanFactor * 0.55;
          const gust =
            Math.sin(timeSec * waveFreq + rt.seed + ai * 1.8 + i * 0.48) *
              (16 + Math.abs(windForce) * (0.4 + spanFactor * 0.25)) +
            Math.cos(timeSec * (waveFreq * 1.72) + i * 0.82 - rt.seed) * (6 + spanFactor * 4);
          const inertialFx = Math.max(-900, Math.min(900, -rt.ax * (0.14 + spanFactor * 0.06) * archBell));
          const inertialFy = Math.max(-620, Math.min(620, -rt.ay * (0.10 + spanFactor * 0.04) * archBell));
          const liftWind = -Math.abs(windForce + gust) * 0.11 * archBell;
          // 节点质量越大（如中段装饰球/松果处），向下的重力垂坠拉扯越明显
          const weightedGravity = archGravity * (0.86 + 0.34 * n.mass);

          n.x += vx + ((windForce * 0.36 + gust + inertialFx) / Math.sqrt(n.mass)) * safeDt * safeDt;
          n.y += vy + (weightedGravity + liftWind + inertialFy) * safeDt * safeDt;

          // 鼠标划过窗口彩条：轻柔拂动彩条并偶发洒下一点雪霜（被更上层窗口遮挡时不误触）
          if (mouseAvailableForWin) {
            const mdx = n.x - mouseX;
            const mdy = n.y - mouseY;
            const dist = Math.hypot(mdx, mdy);
            if (dist < 42) {
              const factor = (1 - dist / 42) * 0.02 * archBell;
              const kickX = Math.max(-11, Math.min(11, mouseVx * factor));
              const kickY = Math.max(-9, Math.min(9, mouseVy * factor));
              n.x += kickX;
              n.y += kickY;
              if (n.frost > 0.2 && Math.hypot(mouseVx, mouseVy) > 150 && Math.random() < 0.28) {
                n.frost = Math.max(0, n.frost - 0.18);
                hooks?.onFrostShake?.(n.x, n.y, mouseVx * 0.25, -24, 2);
              }
            }
          }

          // 松枝挂霜：随窗顶积雪深度缓慢凝结，窗口急甩时抖落轻霜化作雪粉！
          if (n.frost < targetFrost) {
            n.frost = Math.min(targetFrost, n.frost + safeDt * 0.08 * archBell);
          } else if (targetFrost < 0.05) {
            n.frost = Math.max(0, n.frost - safeDt * 0.25);
          }

          if ((accelMag > 1600 || moveMag > 22) && n.frost > 0.15 && Math.random() < 0.22) {
            const drop = Math.min(n.frost, 0.28);
            n.frost -= drop;
            hooks?.onFrostShake?.(n.x, n.y, -rt.vx * 0.22, -18, 2);
          }
        }

        // 质量加权距离约束松弛（12 次迭代收敛至真实悬链绳长，避免被重力过度拉长变形）
        const maxBottomY = anchorY + Math.max(targetSag * 1.38 + 14, targetSag + 22);
        const minTopY = anchorY - 14;
        for (let iter = 0; iter < 12; iter++) {
          arch.nodes[0].x = x0;
          arch.nodes[0].y = anchorY;
          arch.nodes[last].x = x1;
          arch.nodes[last].y = anchorY;

          for (let i = 0; i < last; i++) {
            const a = arch.nodes[i];
            const b = arch.nodes[i + 1];
            const ndx = b.x - a.x;
            const ndy = b.y - a.y;
            const dist = Math.hypot(ndx, ndy) || 0.0001;
            const diff = (dist - arch.segLen) / dist;

            if (i === 0) {
              b.x -= ndx * diff;
              b.y -= ndy * diff;
            } else if (i + 1 === last) {
              a.x += ndx * diff;
              a.y += ndy * diff;
            } else {
              const invA = 1 / Math.max(0.5, a.mass);
              const invB = 1 / Math.max(0.5, b.mass);
              const invSum = invA + invB;
              const wA = invA / invSum;
              const wB = invB / invSum;
              a.x += ndx * diff * wA;
              a.y += ndy * diff * wA;
              b.x -= ndx * diff * wB;
              b.y -= ndy * diff * wB;
            }
          }

          for (let i = 1; i < last; i++) {
            const n = arch.nodes[i];
            if (n.y > maxBottomY) n.y = maxBottomY;
            if (n.y < minTopY) n.y = minTopY;
          }
        }

        // 更新中段垂挂小饰件的二级微延迟摆动（跟随中点节点速度与窗口加速度）
        const midIdx = Math.floor(last * 0.5);
        const midNode = arch.nodes[midIdx];
        const midVx = (midNode.x - midNode.ox) / safeDt;
        const pDrive = Math.max(-14, Math.min(14, -midVx * 0.032 - rt.ax * 0.0022 + windForce * 0.015));
        const pAlpha = -38 * Math.sin(arch.pendantTheta) - 3.2 * arch.pendantOmega + pDrive;
        arch.pendantOmega = Math.max(-10, Math.min(10, arch.pendantOmega + pAlpha * safeDt));
        arch.pendantTheta = Math.max(-0.85, Math.min(0.85, arch.pendantTheta + arch.pendantOmega * safeDt));
      }

      // 校核首尾锚点严格锁死在有效预测窗角（0px 缝隙误差）
      let maxAnchorErr = 0;
      if (rt.arches.length > 0) {
        const firstArch = rt.arches[0];
        const lastArch = rt.arches[rt.arches.length - 1];
        const leftNode = firstArch.nodes[0];
        const rightNode = lastArch.nodes[lastArch.nodes.length - 1];
        const errL = Math.hypot(leftNode.x - usableLeft, leftNode.y - anchorY);
        const errR = Math.hypot(rightNode.x - (usableLeft + usableW), rightNode.y - anchorY);
        maxAnchorErr = Math.max(errL, errR);
      }
      rt.anchorErrorPx = maxAnchorErr;

      // 3. 更新左右边角立体挂饰二阶阻尼摆（受窗口加速度惯性 + 风力 + 鼠标拨动驱动，最大化/浮窗均严格避让右上角控制按钮区）
      this.updateCornerOrnament(
        rt.leftCorner,
        metrics.leftCornerX,
        metrics.leftCornerY,
        dx,
        rt.ax,
        windStrength,
        targetFrost,
        safeDt,
        timeSec,
        rt.seed,
        mouseX,
        mouseY,
        mouseVx,
        mouseAvailableForWin,
        nowMs,
        obs.id,
        sound
      );
      this.updateCornerOrnament(
        rt.rightCorner,
        metrics.rightCornerX,
        metrics.rightCornerY,
        dx,
        rt.ax,
        windStrength,
        targetFrost,
        safeDt,
        timeSec,
        rt.seed + 2.1,
        mouseX,
        mouseY,
        mouseVx,
        mouseAvailableForWin,
        nowMs,
        obs.id,
        sound
      );
    }

    // 清理已关闭/最小化窗口的装饰状态并洒出一点节日星点
    for (const [id, rt] of this.windows.entries()) {
      if (!seen.has(id)) {
        this.spawnSparks(rt.rect.x + rt.rect.width * 0.5, rt.rect.y + 10, '#ffe285', 5);
        this.windows.delete(id);
      }
    }

    this.updateSparks(safeDt);
  }

  private updateCornerOrnament(
    c: CornerOrnamentRuntime,
    anchorX: number,
    anchorY: number,
    dx: number,
    winAx: number,
    windStrength: number,
    targetFrost: number,
    dt: number,
    timeSec: number,
    seed: number,
    mouseX: number,
    mouseY: number,
    mouseVx: number,
    mouseActive: boolean,
    nowMs: number,
    windowId: string,
    sound?: SoundEngine
  ): void {
    c.x = anchorX;
    c.y = anchorY;

    // 窗口横向移动/加速产生真实反方向摆动力矩
    const moveTorque = -Math.max(-18, Math.min(18, dx * 0.42 + winAx * 0.0055));
    const windTorque =
      windStrength * 0.018 +
      Math.sin(timeSec * 2.1 + seed) * (0.32 + Math.abs(windStrength) * 0.006);

    // 鼠标直接划过（Mouse Brush）：无需开控制台，扫过窗角铃铛/挂饰即施加切向摆动冲量并轻脆作响！
    if (mouseActive && this.cornerOrnamentsEnabled) {
      const bobX = c.x + Math.sin(c.theta) * 16;
      const bobY = c.y + Math.cos(c.theta) * 16;
      const dist = Math.hypot(mouseX - bobX, mouseY - bobY);
      if (dist < 38) {
        const impulse = Math.max(-8.5, Math.min(8.5, mouseVx * 0.02));
        if (Math.abs(impulse) > 0.25) {
          const strength = 1 - dist / 38;
          c.omega += impulse * strength * 1.45;
          c.subOmega += impulse * strength * 1.85;
          if (Math.abs(impulse) > 1.1 && nowMs - c.lastRingAt > 340) {
            c.lastRingAt = nowMs;
            sound?.playBell(Math.min(0.62, Math.abs(impulse) / 10), c.side === 'left' ? 1.06 : 1.24);
            this.spawnSparks(bobX, bobY, '#ffe599', 4, windowId);
          }
        }
      }
    }

    const alpha = -30 * Math.sin(c.theta) - 2.9 * c.omega + windTorque + moveTorque;
    c.omega = Math.max(-12, Math.min(12, c.omega + alpha * dt));
    c.theta = Math.max(-1.05, Math.min(1.05, c.theta + c.omega * dt));

    // 二级子挂坠跟随主挂饰，带轻柔延迟摆动
    const subAlpha = -42 * Math.sin(c.subTheta - c.theta * 0.55) - 3.4 * c.subOmega + moveTorque * 0.65;
    c.subOmega = Math.max(-14, Math.min(14, c.subOmega + subAlpha * dt));
    c.subTheta = Math.max(-1.25, Math.min(1.25, c.subTheta + c.subOmega * dt));

    // 挂饰轻霜同步
    if (c.frost < targetFrost) {
      c.frost = Math.min(targetFrost, c.frost + dt * 0.06);
    } else if (targetFrost < 0.05) {
      c.frost = Math.max(0, c.frost - dt * 0.2);
    }

    // 剧烈摆动时清脆响铃 + 金星闪烁
    const kind = this.getCornerKind(c.side);
    const hasBell = kind === 'bow-bells' || kind === 'holly-bell';
    if (this.cornerOrnamentsEnabled && hasBell && Math.abs(c.omega) > 3.1 && nowMs - c.lastRingAt > 360) {
      c.lastRingAt = nowMs;
      sound?.playBell(Math.min(0.85, Math.abs(c.omega) / 8), c.side === 'left' ? 1.04 : 1.18);
      this.spawnSparks(c.x + Math.sin(c.theta) * 14, c.y + 14, '#ffe599', 5, windowId);
    }
  }

  /** 点击窗口边角圣诞挂饰，手动拨动响铃并绽放金色星尘（自动忽略右上角控制按钮保护区与被上层窗口遮挡的下层角饰） */
  public tryClick(x: number, y: number, sound?: SoundEngine): boolean {
    if (!this.enabled || !this.cornerOrnamentsEnabled) return false;

    const effectiveObstacles = this.buildEffectiveObstacles(this.lastObstacles);
    const orderedRuntimes: WindowDecorRuntime[] = [];
    const seenIds = new Set<string>();
    const backToFront = sortWindowsBackToFront(effectiveObstacles);
    for (let i = backToFront.length - 1; i >= 0; i--) {
      const rt = this.windows.get(backToFront[i].id);
      if (rt) {
        orderedRuntimes.push(rt);
        seenIds.add(rt.id);
      }
    }
    for (const rt of this.windows.values()) {
      if (!seenIds.has(rt.id)) orderedRuntimes.push(rt);
    }

    for (const rt of orderedRuntimes) {
      if (isPointOccludedByUpperWindow(x, y, rt.id, effectiveObstacles)) {
        continue;
      }
      if (this.isPointInCaptionButtons(rt.rect, x, y)) {
        return false;
      }
    }

    for (const rt of orderedRuntimes) {
      if (isPointOccludedByUpperWindow(x, y, rt.id, effectiveObstacles)) {
        continue;
      }
      for (const c of [rt.leftCorner, rt.rightCorner]) {
        const hitX = c.x + Math.sin(c.theta) * 12;
        const hitY = c.y + 12;
        if (isPointOccludedByUpperWindow(hitX, hitY, rt.id, effectiveObstacles)) {
          continue;
        }
        if (Math.hypot(x - hitX, y - hitY) <= 24) {
          const dir = x < hitX ? 1 : -1;
          c.omega += dir * 7.4;
          c.subOmega += dir * 9.2;
          sound?.playBell(0.88, c.side === 'left' ? 1.0 : 1.16);
          this.spawnSparks(hitX, hitY, '#ffe285', 8, rt.id);
          return true;
        }
      }
    }
    return false;
  }

  /** 将最新前馈视觉窗位合并进障碍物数组（保留原始顺序与 zIndex），保证高速拖窗时裁剪边与窗框零缝隙对齐 */
  private buildEffectiveObstacles(obstacles: ObstacleRect[]): ObstacleRect[] {
    if (!obstacles || obstacles.length === 0) return [];
    const merged: ObstacleRect[] = new Array(obstacles.length);
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      const rt = this.windows.get(obs.id);
      if (rt) {
        merged[i] = {
          ...obs,
          x: rt.rect.x,
          y: rt.rect.y,
          width: rt.rect.width,
          height: rt.rect.height,
        };
      } else {
        merged[i] = obs;
      }
    }
    return merged;
  }

  private spawnSparks(
    x: number,
    y: number,
    color: string,
    count: number,
    sourceWindowId?: string
  ): void {
    for (let i = 0; i < count; i++) {
      if (this.sparks.length > 90) break;
      const ang = Math.random() * Math.PI * 2;
      const spd = 22 + Math.random() * 52;
      this.sparks.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 14,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.32,
        color,
        r: 1.5 + Math.random() * 1.2,
        sourceWindowId,
      });
    }
  }

  private updateSparks(dt: number): void {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 48 * dt;
      if (s.life >= s.maxLife) {
        this.sparks.splice(i, 1);
      }
    }
  }

  private getCornerKind(side: 'left' | 'right'): CornerOrnamentKind {
    switch (this.style) {
      case 'gold-tinsel':
        return side === 'left' ? 'crimson-bauble' : 'gold-bauble';
      case 'fairy-lights':
        return side === 'left' ? 'holly-star' : 'holly-bell';
      case 'festive-mix':
        return side === 'left' ? 'bow-bells' : 'mini-wreath';
      case 'pine-garland':
      default:
        return side === 'left' ? 'bow-bells' : 'holly-bell';
    }
  }

  /**
   * 渲染所有可见软件窗口的圣诞物理彩条、微灯串与边角挂饰
   * 设计层级：贴合窗口顶边雪檐下沿自然垂挂，绝不喧宾夺主也不遮挡正文操作区
   */
  public render(ctx: CanvasRenderingContext2D, timeSec: number, obstacles?: ObstacleRect[]): void {
    if (!this.enabled || this.windows.size === 0) return;

    const rawObstacles = obstacles && obstacles.length > 0 ? obstacles : this.lastObstacles;
    const effectiveObstacles = this.buildEffectiveObstacles(rawObstacles);

    // 严格按 Z-order 画家算法从底到顶排序绘制（最底层先画，最顶层最后画）
    const renderList: WindowDecorRuntime[] = [];
    const seenIds = new Set<string>();
    const backToFront = sortWindowsBackToFront(effectiveObstacles);
    for (let i = 0; i < backToFront.length; i++) {
      const rt = this.windows.get(backToFront[i].id);
      if (rt) {
        renderList.push(rt);
        seenIds.add(rt.id);
      }
    }
    for (const rt of this.windows.values()) {
      if (!seenIds.has(rt.id)) renderList.push(rt);
    }

    ctx.save();
    for (const rt of renderList) {
      withWindowOcclusionClip(ctx, this.width, this.height, rt.id, effectiveObstacles, () => {
        const isFg = Boolean(rt.rect.isForeground);
        const glowBoost = isFg ? 1.08 : 0.92;
        const cornerScale = Math.max(0.72, Math.min(1.04, rt.rect.width / 380));

        // 1. 绘制窗口顶边多段物理悬链线彩条与暖光微灯串
        for (let ai = 0; ai < rt.arches.length; ai++) {
          const arch = rt.arches[ai];
          this.renderArch(ctx, arch, timeSec, rt.seed + ai * 2.3, glowBoost);
          // 绘制两端挂点的受力拉环与切线紧绷绑丝（凸显“彩条有重量，正拉着两端挂钩自然下坠”）
          this.drawAnchorTensionPin(ctx, arch, 'left');
          this.drawAnchorTensionPin(ctx, arch, 'right');
        }

        // 2. 绘制多拱交界处的承重黄铜挂扣与小红丝绒结（2 拱/3 拱时的精致承重过渡扣）
        if (rt.arches.length > 1) {
          for (let ai = 0; ai < rt.arches.length - 1; ai++) {
            const joint = rt.arches[ai].nodes[rt.arches[ai].nodes.length - 1];
            this.drawMiniJointBow(ctx, joint.x, joint.y + 1, cornerScale * 0.84);
          }
        }

        // 3. 绘制窗口左上/右上边角立体物理挂饰
        if (this.cornerOrnamentsEnabled) {
          this.drawCornerOrnament(
            ctx,
            rt.leftCorner,
            this.getCornerKind('left'),
            cornerScale,
            timeSec,
            glowBoost
          );
          this.drawCornerOrnament(
            ctx,
            rt.rightCorner,
            this.getCornerKind('right'),
            cornerScale,
            timeSec,
            glowBoost
          );
        }
      });
    }

    // 4. 绘制拨动铃铛/关闭窗口逸出的金色星尘（自动跳过被更上层窗口遮挡的星尘）
    for (const s of this.sparks) {
      if (
        s.sourceWindowId &&
        isPointOccludedByUpperWindow(s.x, s.y, s.sourceWindowId, effectiveObstacles)
      ) {
        continue;
      }
      const fade = Math.max(0, 1 - s.life / s.maxLife);
      ctx.globalAlpha = fade;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private traceNodesCurve(ctx: CanvasRenderingContext2D, nodes: VerletNode[], offsetY = 0): void {
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y + offsetY);
    for (let i = 1; i < nodes.length; i++) {
      const prev = nodes[i - 1];
      const curr = nodes[i];
      ctx.quadraticCurveTo(prev.x, prev.y + offsetY, (prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5 + offsetY);
    }
    const last = nodes[nodes.length - 1];
    ctx.lineTo(last.x, last.y + offsetY);
  }

  /**
   * 轻量零卡顿光学柔光晕（多窗高速拖动 60fps 友好）：
   * 避免在每颗灯珠每帧重复创建高开销 RadialGradient，改用三层同心柔和光斑 + 关键节点光学星芒
   */
  private drawTransparentSafeGlow(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    colorHex: string,
    intensity: number,
    withStarFlare: boolean
  ): void {
    if (intensity <= 0.03 || radius <= 0.5) return;
    const baseR = radius * 0.86;
    ctx.fillStyle = `rgba(242, 168, 86, ${Math.min(0.24, intensity * 0.2)})`;
    ctx.beginPath();
    ctx.arc(x, y, baseR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(255, 222, 148, ${Math.min(0.46, intensity * 0.4)})`;
    ctx.beginPath();
    ctx.arc(x, y, baseR * 0.52, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(255, 249, 232, ${Math.min(0.84, intensity * 0.76)})`;
    ctx.beginPath();
    ctx.arc(x, y, baseR * 0.22, 0, Math.PI * 2);
    ctx.fill();

    if (withStarFlare) {
      drawOpticalGlow(ctx, x, y, radius * 1.02, colorHex, intensity * 0.85, true);
    }
  }

  private renderArch(
    ctx: CanvasRenderingContext2D,
    arch: GarlandArch,
    timeSec: number,
    seed: number,
    glowBoost: number
  ): void {
    const nodes = arch.nodes;
    if (nodes.length < 2) return;

    ctx.save();

    if (this.style === 'fairy-lights') {
      // A×B 电影风星光微灯串：极细拉丝暗香槟丝 + 奶油光学散景暖琥珀/月白光斑
      ctx.strokeStyle = 'rgba(18, 28, 52, 0.32)';
      ctx.lineWidth = 2.0;
      ctx.lineCap = 'round';
      this.traceNodesCurve(ctx, nodes, 1.2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(188, 158, 114, 0.72)';
      ctx.lineWidth = 1.05;
      this.traceNodesCurve(ctx, nodes, 0);
      ctx.stroke();

      const palette = ['#fff3d1', '#ffd27d', '#ffbe6b', '#dceeff'];
      for (let i = 1; i < nodes.length - 1; i++) {
        const n = nodes[i];
        const intensity =
          (0.48 + 0.52 * Math.pow(0.5 + 0.5 * Math.sin(timeSec * 3.9 + i * 1.65 + seed), 1.8)) * glowBoost;
        const color = palette[i % palette.length];
        const dropY = i % 2 === 0 ? 2.4 : -0.8;
        this.drawTransparentSafeGlow(
          ctx,
          n.x,
          n.y + dropY,
          15.5 * (0.85 + 0.2 * intensity),
          color,
          0.86 * intensity,
          i % 3 === 0
        );
        ctx.fillStyle = `rgba(255, 252, 240, ${Math.min(1, 0.8 + 0.2 * intensity)})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y + dropY, 1.65, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (this.style === 'gold-tinsel') {
      // 金红金属亮片彩带：柔和底影 + 红金双股亮片流苏 + 动态金属高光闪烁 + 暖金微灯
      ctx.save();
      ctx.strokeStyle = 'rgba(10, 14, 24, 0.44)';
      ctx.lineWidth = 7.8;
      ctx.lineCap = 'round';
      this.traceNodesCurve(ctx, nodes, 2.2);
      ctx.stroke();

      // 深酒红丝绒内芯
      ctx.strokeStyle = '#9e1c2e';
      ctx.lineWidth = 5.6;
      this.traceNodesCurve(ctx, nodes, 0);
      ctx.stroke();

      // 暖香槟金金属亮片主带
      ctx.strokeStyle = '#f2c350';
      ctx.lineWidth = 3.4;
      ctx.setLineDash([7, 5]);
      this.traceNodesCurve(ctx, nodes, -0.4);
      ctx.stroke();
      ctx.setLineDash([]);

      // 放射状金属亮片细丝流苏（带视角/摆动实时闪烁高光）
      for (let i = 1; i < nodes.length - 1; i++) {
        const prev = nodes[i - 1];
        const curr = nodes[i];
        const next = nodes[i + 1];
        const ang = Math.atan2(next.y - prev.y, next.x - prev.x);
        const glint = 0.5 + 0.5 * Math.sin(timeSec * 5.6 + i * 1.9 + seed);

        for (let strand = -2; strand <= 2; strand++) {
          const sa = ang + (strand >= 0 ? 1 : -1) * (0.72 + Math.abs(strand) * 0.22);
          const len = 5.4 + ((i + strand + 10) % 3) * 1.5;
          const isRed = (i + strand) % 3 === 0;
          ctx.strokeStyle = isRed
            ? `rgba(224, 52, 70, ${0.8 + glint * 0.18})`
            : `rgba(255, 220, 118, ${0.75 + glint * 0.24})`;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(curr.x, curr.y);
          ctx.lineTo(curr.x + Math.cos(sa) * len, curr.y + Math.sin(sa) * len);
          ctx.stroke();
        }

        // 偶发高光暖金星芒与微灯
        if (i % 2 === 1) {
          const intensity = (0.58 + 0.42 * glint) * glowBoost;
          this.drawTransparentSafeGlow(ctx, curr.x, curr.y + 1.5, 13.5 * intensity, '#ffe082', 0.78 * intensity, glint > 0.72);
          ctx.fillStyle = '#fff9e6';
          ctx.beginPath();
          ctx.arc(curr.x, curr.y + 1.5, 1.55, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
      ctx.restore();
      return;
    }

    // 'pine-garland' 与 'festive-mix'：立体丰盈松枝彩条 + 绕缠金丝带 + 冬青红浆果 + 松枝挂霜 + 暖光微灯
    const isMix = this.style === 'festive-mix';

    // 1. 柔和窗口接触投影（确保浅色与深色软件标题栏上都清晰立体）
    ctx.strokeStyle = 'rgba(8, 16, 26, 0.46)';
    ctx.lineWidth = isMix ? 10.2 : 8.8;
    ctx.lineCap = 'round';
    this.traceNodesCurve(ctx, nodes, 2.4);
    ctx.stroke();

    // 2. 写实欧洲深松绿编织松枝主干（呼应老城雪街门窗松枝花环！）
    ctx.strokeStyle = '#0b2213';
    ctx.lineWidth = isMix ? 7.0 : 5.8;
    this.traceNodesCurve(ctx, nodes, 0);
    ctx.stroke();

    // 3. 逐节立体羽状松针簇 + 顶部月白挂霜绒点
    for (let i = 1; i < nodes.length - 1; i++) {
      const prev = nodes[i - 1];
      const curr = nodes[i];
      const next = nodes[i + 1];
      const ang = Math.atan2(next.y - prev.y, next.x - prev.x);

      for (const side of [-1, 1]) {
        const lenBase = isMix ? 8.2 : 7.0;
        const a1 = ang + side * 0.78;
        const a2 = ang + side * 1.18;
        const a3 = ang + side * 1.52;

        ctx.strokeStyle = '#12331c';
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.moveTo(curr.x, curr.y);
        ctx.lineTo(curr.x + Math.cos(a1) * lenBase, curr.y + Math.sin(a1) * lenBase);
        ctx.stroke();

        ctx.strokeStyle = i % 2 === 0 ? '#1e4d2b' : '#163d22';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(curr.x, curr.y);
        ctx.lineTo(curr.x + Math.cos(a2) * (lenBase * 0.92), curr.y + Math.sin(a2) * (lenBase * 0.92));
        ctx.moveTo(curr.x, curr.y);
        ctx.lineTo(curr.x + Math.cos(a3) * (lenBase * 0.72), curr.y + Math.sin(a3) * (lenBase * 0.72));
        ctx.stroke();
      }

      // 松枝上沿动态轻霜（随雪花落雪与窗顶积雪深度自然浮现！）
      if (curr.frost > 0.08) {
        ctx.fillStyle = `rgba(244, 249, 255, ${Math.min(0.88, curr.frost * 0.9)})`;
        ctx.beginPath();
        ctx.ellipse(
          curr.x + Math.sin(i * 1.7 + seed) * 1.8,
          curr.y - 2.6,
          3.2 + curr.frost * 2.2,
          1.3 + curr.frost * 0.9,
          ang * 0.5,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }

    // 4. 螺旋缠绕细金丝带（豪华全套再加酒红亮丝）
    ctx.strokeStyle = 'rgba(250, 210, 102, 0.82)';
    ctx.lineWidth = isMix ? 1.9 : 1.35;
    ctx.setLineDash([6, 8]);
    this.traceNodesCurve(ctx, nodes, 0.4);
    ctx.stroke();
    if (isMix) {
      ctx.strokeStyle = 'rgba(222, 46, 62, 0.84)';
      ctx.lineWidth = 1.7;
      ctx.lineDashOffset = 7;
      this.traceNodesCurve(ctx, nodes, -0.4);
      ctx.stroke();
      ctx.lineDashOffset = 0;
    }
    ctx.setLineDash([]);

    // 5. 冬青红浆果簇 + 透明安全双层暖光微灯串
    const warmPalette = isMix
      ? ['#ffe49e', '#ff5964', '#ffd166', '#fff2c2']
      : ['#fff0be', '#ffd166', '#ffdf8e'];

    for (let i = 1; i < nodes.length - 1; i++) {
      const curr = nodes[i];

      // 每隔 2~3 节缀一对红冬青浆果（带高光点）
      if (i % 3 === 1) {
        for (const [ox, oy] of [
          [-2.2, 2.5],
          [1.6, 3.3],
        ]) {
          ctx.fillStyle = '#c41d2e';
          ctx.beginPath();
          ctx.arc(curr.x + ox, curr.y + oy, 2.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255, 224, 224, 0.82)';
          ctx.beginPath();
          ctx.arc(curr.x + ox - 0.65, curr.y + oy - 0.65, 0.72, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 暖光微灯珠（透明底双层发光 + 偶有柔和十字星芒）
      if (i % 2 === 0 || isMix) {
        const wave = 0.5 + 0.5 * Math.sin(timeSec * 3.8 + i * 1.45 + seed);
        const intensity = (0.52 + 0.48 * wave * wave) * glowBoost;
        const color = warmPalette[i % warmPalette.length];
        const by = curr.y + (i % 2 === 0 ? 3.4 : 1.2);
        this.drawTransparentSafeGlow(
          ctx,
          curr.x,
          by,
          (isMix ? 16 : 14) * (0.85 + 0.18 * intensity),
          color,
          0.84 * intensity,
          i % 4 === 0 && intensity > 0.7
        );
        ctx.fillStyle = '#fffef2';
        ctx.beginPath();
        ctx.arc(curr.x, by, 1.65, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. 中段承重挂饰（豪华全套恒挂光泽圣诞球；宽跨度松枝彩条中段加挂暖金松果/小彩球，随 pendantTheta 微延迟晃动）
    if (isMix || arch.span >= 320) {
      const mid = nodes[Math.floor(nodes.length * 0.5)];
      ctx.save();
      ctx.translate(mid.x, mid.y + 1.2);
      ctx.rotate(arch.pendantTheta);

      const cordLen = isMix ? 8.2 : 6.8;
      ctx.strokeStyle = 'rgba(255, 224, 146, 0.86)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, cordLen);
      ctx.stroke();

      if (isMix) {
        // 金属挂帽 + 吹制红玻璃小圣诞球
        ctx.fillStyle = '#f2c14e';
        ctx.fillRect(-1.8, cordLen - 1.2, 3.6, 2.2);
        const by = cordLen + 4.4;
        const bg = ctx.createRadialGradient(-1.6, by - 1.6, 0.5, 0, by, 5.2);
        bg.addColorStop(0, '#fff4f5');
        bg.addColorStop(0.36, '#d92b3f');
        bg.addColorStop(1, '#6b0d19');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(0, by, 4.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(225, 242, 255, 0.65)';
        ctx.beginPath();
        ctx.ellipse(-1.7, by - 1.7, 1.5, 0.75, -0.55, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 写实小冬青红果 + 暖金小铃球，呼应松枝中段重力垂坠感
        const by = cordLen + 3.6;
        const bg = ctx.createRadialGradient(-1.2, by - 1.2, 0.4, 0, by, 4.2);
        bg.addColorStop(0, '#fff7dc');
        bg.addColorStop(0.38, '#e8b54b');
        bg.addColorStop(1, '#7a4a18');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(0, by, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 240, 198, 0.55)';
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  /** 绘制拱段两端锚点的黄铜挂扣与沿绳索切线方向的受力绑丝，清晰传达悬挂重量拉扯感 */
  private drawAnchorTensionPin(
    ctx: CanvasRenderingContext2D,
    arch: GarlandArch,
    side: 'left' | 'right'
  ): void {
    const nodes = arch.nodes;
    if (nodes.length < 3) return;
    const anchor = side === 'left' ? nodes[0] : nodes[nodes.length - 1];
    const neighbor = side === 'left' ? nodes[1] : nodes[nodes.length - 2];
    const ang = Math.atan2(neighbor.y - anchor.y, neighbor.x - anchor.x);

    ctx.save();
    ctx.translate(anchor.x, anchor.y);

    // 沿实际垂坠切线方向的受力收紧金丝（直观表现斜向拉扯张力）
    ctx.strokeStyle = 'rgba(244, 202, 114, 0.88)';
    ctx.lineWidth = 1.65;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(ang) * 9.5, Math.sin(ang) * 9.5);
    ctx.stroke();

    // 古董黄铜圆环挂扣（受拉微偏切线方向）
    ctx.strokeStyle = '#d9a441';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(Math.cos(ang) * 2.2, Math.sin(ang) * 2.2, 2.7, 0, Math.PI * 2);
    ctx.stroke();

    // 顶缘固定铜钉高光
    const pinGrad = ctx.createRadialGradient(-0.7, -0.7, 0.3, 0, 0, 2.4);
    pinGrad.addColorStop(0, '#fff7da');
    pinGrad.addColorStop(0.55, '#d69f3a');
    pinGrad.addColorStop(1, '#5e3c14');
    ctx.fillStyle = pinGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  /** 绘制多拱交界处的小巧红丝绒结 */
  private drawMiniJointBow(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#c92334';
    ctx.beginPath();
    ctx.ellipse(-4.5, 0, 4.8, 2.8, -0.28, 0, Math.PI * 2);
    ctx.ellipse(4.5, 0, 4.8, 2.8, 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f25767';
    ctx.beginPath();
    ctx.arc(0, 0, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** 绘制窗口左上/右上边角的立体物理圣诞挂饰 */
  private drawCornerOrnament(
    ctx: CanvasRenderingContext2D,
    c: CornerOrnamentRuntime,
    kind: CornerOrnamentKind,
    scale: number,
    timeSec: number,
    glowBoost: number
  ): void {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(scale, scale);

    // 轻量柔和投影底圆（彻底消除昂贵的 ctx.shadowBlur，确保多窗口高速拖动 60fps 零卡顿）
    ctx.fillStyle = 'rgba(8, 14, 28, 0.26)';
    ctx.beginPath();
    ctx.ellipse(0, 7, 11, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (kind === 'mini-wreath') {
      ctx.rotate(c.theta * 0.45);
      const r = 11.5;
      // 立体深松枝花环
      ctx.strokeStyle = '#0e2f1a';
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.arc(0, 4, r, 0, Math.PI * 2);
      ctx.stroke();

      const pineBank = getSharedPhotoPineBank();
      const toneMode = getSharedSceneLighting().mode === 'photoreal-warm-town' ? 'warm-town' : 'cool-aurora';
      let drewPhotoMini = false;
      if (pineBank && pineBank.isReady()) {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const sp = pineBank.getBoughSprite(toneMode, i % 2 === 0 ? 'front' : 'warm-right', i % 4);
          if (!sp) continue;
          drewPhotoMini = true;
          ctx.save();
          ctx.translate(Math.cos(a) * r, 4 + Math.sin(a) * r);
          ctx.rotate(a + Math.PI * 0.56);
          const drawW = 14.5;
          const drawH = drawW * (sp.height / Math.max(1, sp.width));
          ctx.drawImage(sp.canvas, -drawW * sp.pivotX, -drawH * sp.pivotY, drawW, drawH);
          ctx.restore();
        }
      }
      if (!drewPhotoMini) {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          ctx.fillStyle = i % 2 === 0 ? '#1d4c2c' : '#143920';
          ctx.beginPath();
          ctx.ellipse(Math.cos(a) * r, 4 + Math.sin(a) * r, 3.4, 1.8, a + 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // 花环顶部微霜
      if (c.frost > 0.12) {
        ctx.fillStyle = `rgba(244, 250, 255, ${Math.min(0.82, c.frost * 0.85)})`;
        ctx.beginPath();
        ctx.ellipse(0, 4 - r - 0.5, 6.2, 2.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // 红果与闪烁微金灯
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const px = Math.cos(a) * r;
        const py = 4 + Math.sin(a) * r;
        if (i % 2 === 0) {
          ctx.fillStyle = '#e0313f';
          ctx.beginPath();
          ctx.arc(px, py, 1.8, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const g = (0.58 + 0.42 * Math.sin(timeSec * 4.2 + i)) * glowBoost;
          this.drawTransparentSafeGlow(ctx, px, py, 8.5 * g, '#ffe082', 0.72 * g, false);
          ctx.fillStyle = '#fffbe8';
          ctx.beginPath();
          ctx.arc(px, py, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // 顶部红丝绒蝴蝶结
      this.drawVelvetBow(ctx, 0, 4 - r, 0.88);
      ctx.restore();
      return;
    }

    // 其余摆动型挂饰以角点为枢轴真实摇摆
    ctx.rotate(c.theta);

    if (kind === 'bow-bells') {
      // 小段冬青衬叶
      this.drawHollySprig(ctx, 0, 2, c.frost);
      // 垂挂双金铃（带二级惯性滞后摆角 subTheta）
      ctx.save();
      ctx.translate(0, 5);
      ctx.rotate(c.subTheta * 0.35);
      this.drawMetallicBell(ctx, -4.5, 2, 0.24);
      this.drawMetallicBell(ctx, 4.5, 2, -0.24);
      ctx.restore();
      ctx.shadowBlur = 0;
      this.drawVelvetBow(ctx, 0, 2, 1.0);
    } else if (kind === 'holly-bell') {
      this.drawHollySprig(ctx, 0, 1.5, c.frost);
      ctx.save();
      ctx.translate(0, 5);
      ctx.rotate(c.subTheta * 0.4);
      this.drawMetallicBell(ctx, 0, 2, 0.05);
      ctx.restore();
      ctx.shadowBlur = 0;
      // 三枚立体冬青红果
      for (const [bx, by] of [
        [-2.4, 2.8],
        [2.4, 2.8],
        [0, 0.6],
      ]) {
        ctx.fillStyle = '#d62839';
        ctx.beginPath();
        ctx.arc(bx, by, 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 232, 232, 0.8)';
        ctx.beginPath();
        ctx.arc(bx - 0.7, by - 0.7, 0.75, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'crimson-bauble' || kind === 'gold-bauble') {
      const isGold = kind === 'gold-bauble';
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255, 224, 146, 0.85)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 10);
      ctx.stroke();

      ctx.save();
      ctx.translate(0, 10);
      ctx.rotate(c.subTheta * 0.42);
      // 金属挂帽
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(-2.6, -1, 5.2, 3.2);
      // 立体吹制玻璃彩球（冷暮蓝天空菲涅尔高光 + 暖琥珀环境反光）
      const r = 8.4;
      const g = ctx.createRadialGradient(-2.8, 5.5, 1.0, 0, 9.5, r);
      if (isGold) {
        g.addColorStop(0, '#fff9e6');
        g.addColorStop(0.32, '#f5c768');
        g.addColorStop(0.75, '#b87624');
        g.addColorStop(1, '#4a3118');
      } else {
        g.addColorStop(0, '#ffeef2');
        g.addColorStop(0.3, '#c82d42');
        g.addColorStop(0.76, '#6e1628');
        g.addColorStop(1, '#2b1022');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 9.5, r, 0, Math.PI * 2);
      ctx.fill();

      // 左上冷月蓝天空反射高光弧 + 右下暖琥珀环境反光弧 + 纤细菲涅尔边缘光
      ctx.fillStyle = 'rgba(220, 240, 255, 0.65)';
      ctx.beginPath();
      ctx.ellipse(-2.9, 6.0, 2.6, 1.25, -0.58, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 214, 146, 0.48)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.arc(0, 9.5, r - 1.2, 0.25, 1.35);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(210, 232, 255, 0.34)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.arc(0, 9.5, r - 0.3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      this.drawVelvetBow(ctx, 0, 2, 0.88);
    } else {
      // holly-star：冬青叶 + 垂坠晶莹八角冰星
      this.drawHollySprig(ctx, 0, 1.5, c.frost);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(220, 240, 255, 0.72)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(0, 3);
      ctx.lineTo(0, 13);
      ctx.stroke();

      ctx.save();
      ctx.translate(0, 16);
      ctx.rotate(c.subTheta * 0.45);
      const pulse = (0.76 + 0.24 * Math.sin(timeSec * 3.6)) * glowBoost;
      this.drawTransparentSafeGlow(ctx, 0, 0, 14 * pulse, '#c8eeff', 0.74 * pulse, true);
      ctx.strokeStyle = 'rgba(72, 138, 198, 0.45)';
      ctx.lineWidth = 2.4;
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(-Math.cos(a) * 6.5, -Math.sin(a) * 6.5);
        ctx.lineTo(Math.cos(a) * 6.5, Math.sin(a) * 6.5);
        ctx.stroke();
      }
      ctx.strokeStyle = '#eaf8ff';
      ctx.lineWidth = 1.5;
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(-Math.cos(a) * 6.5, -Math.sin(a) * 6.5);
        ctx.lineTo(Math.cos(a) * 6.5, Math.sin(a) * 6.5);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  private drawHollySprig(ctx: CanvasRenderingContext2D, x: number, y: number, frost: number): void {
    ctx.save();
    ctx.translate(x, y);
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.rotate(dir * 0.58);
      ctx.fillStyle = '#185242';
      ctx.beginPath();
      ctx.ellipse(dir * 6.5, 0, 6.2, 3.0, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3a826f';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(dir * 1.5, 0);
      ctx.lineTo(dir * 10.5, 0);
      ctx.stroke();
      if (frost > 0.1) {
        ctx.fillStyle = `rgba(232, 244, 255, ${Math.min(0.82, 0.25 + frost * 0.65)})`;
        ctx.beginPath();
        ctx.ellipse(dir * 7.2, -1.3, 3.4, 1.15, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private drawVelvetBow(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // 深酒红丝绒垂尾
    ctx.fillStyle = '#8f1829';
    ctx.beginPath();
    ctx.moveTo(-1.5, 2);
    ctx.lineTo(-6.5, 11.5);
    ctx.lineTo(-2.2, 9.5);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(1.5, 2);
    ctx.lineTo(6.5, 11.5);
    ctx.lineTo(2.2, 9.5);
    ctx.closePath();
    ctx.fill();

    // 暮红丝绒左右双瓣 + 暖香槟金高光折痕
    const grad = ctx.createLinearGradient(-8, -4, 8, 4);
    grad.addColorStop(0, '#c82b3f');
    grad.addColorStop(0.5, '#8f1628');
    grad.addColorStop(1, '#c82b3f');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(-5.5, 0, 5.8, 3.5, -0.3, 0, Math.PI * 2);
    ctx.ellipse(5.5, 0, 5.8, 3.5, 0.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 224, 168, 0.38)';
    ctx.lineWidth = 0.7;
    ctx.stroke();

    // 中心结扣与暖金高光
    ctx.fillStyle = '#e05263';
    ctx.beginPath();
    ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** 绘制吹制琥珀琉璃风铃 / 磨砂香槟金铃（冷蓝天空高光 + 暖金内部反光 + 半透明琉璃风铃签） */
  private drawMetallicBell(ctx: CanvasRenderingContext2D, bx: number, by: number, rot: number): void {
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(rot);

    // 吹制半透明琥珀琉璃 / 磨砂香槟金铃身
    const grad = ctx.createLinearGradient(-7, 0, 7, 14);
    grad.addColorStop(0.0, 'rgba(235, 246, 255, 0.92)');   // 左上冷月蓝玻璃高光
    grad.addColorStop(0.28, 'rgba(255, 224, 152, 0.92)');  // 磨砂香槟暖金
    grad.addColorStop(0.72, 'rgba(224, 154, 68, 0.88)');   // 吹制琥珀琉璃内核
    grad.addColorStop(1.0, 'rgba(128, 76, 32, 0.84)');     // 暖棕背光影
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-3.2, 0);
    ctx.quadraticCurveTo(-7.2, 8.2, -8.2, 11.5);
    ctx.quadraticCurveTo(0, 14.2, 8.2, 11.5);
    ctx.quadraticCurveTo(7.2, 8.2, 3.2, 0);
    ctx.closePath();
    ctx.fill();

    const brassPat = getBrushedBrassPattern(ctx);
    if (brassPat) {
      ctx.save();
      ctx.clip();
      ctx.globalAlpha = 0.58;
      ctx.fillStyle = brassPat;
      ctx.fillRect(-9, 0, 18, 15);
      ctx.restore();
    }

    // 柔和冷蓝菲涅尔玻璃边缘轮廓
    ctx.strokeStyle = 'rgba(218, 238, 255, 0.56)';
    ctx.lineWidth = 0.75;
    ctx.stroke();

    // 左缘通透冷白玻璃高光弧 + 右下暖琥珀焦散反光
    ctx.strokeStyle = 'rgba(255, 254, 248, 0.86)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-2.6, 2.0);
    ctx.quadraticCurveTo(-5.0, 7.4, -5.4, 10.2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 214, 134, 0.58)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(2.4, 3.2);
    ctx.quadraticCurveTo(4.8, 8.0, 5.4, 10.6);
    ctx.stroke();

    // 琉璃铃珠 + 纤细垂挂透明风铃短签
    ctx.fillStyle = '#ffdf96';
    ctx.beginPath();
    ctx.arc(0, 12.6, 1.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 232, 184, 0.62)';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(0, 14.2);
    ctx.lineTo(0, 18.2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 236, 198, 0.52)';
    ctx.beginPath();
    ctx.roundRect(-1.8, 17.8, 3.6, 5.2, 1.0);
    ctx.fill();
    ctx.restore();
  }
}
