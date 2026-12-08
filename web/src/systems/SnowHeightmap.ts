import type { SceneSnowTint } from '../engine/Wallpapers';
import { getPackedSnowGrainPattern } from '../utils/MaterialTextures';
import { getSharedSceneLighting } from '../utils/OpticalLights';

const DEFAULT_SNOW_TINT: SceneSnowTint = {
  highlight: 'rgba(255, 255, 255, 1.0)',
  mid: 'rgba(244, 249, 255, 0.99)',
  shadow: 'rgba(207, 227, 248, 0.99)',
  deep: 'rgba(183, 211, 242, 1.0)',
  rim: 'rgba(255, 255, 255, 0.92)',
};

export interface TaskbarSnowShelfOptions {
  /** 雪台视觉高度倍率（默认 1.0） */
  heightScale?: number;
  /** 左右两端收口留白像素（默认 0，铺满整个任务栏宽度） */
  horizontalMargin?: number;
  /** 是否在任务栏上缘绘制圆润微垂雪檐与柔和底部投影（默认 true） */
  drapedLip?: boolean;
  /** 当松雪极薄但仍需保留轻薄基础雪台时的最小展示厚度（默认 0，遵循真实积雪深度） */
  minVisualHeight?: number;
}

interface ImpactRipple {
  x: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
}

/**
 * 底部高精度 1D 动态积雪高度场
 * - 承接飘雪持续累积、窗口雪崩大雪块砸落堆丘、堆雪人搓雪凹痕以及写实铲雪车实时切削
 * - 支持双层物理绘制：固定路面底雪与车辙轮胎印（树/雪人下方）+ 前景粘滞半埋覆雪层（树干/礼盒/雪人底座前方）
 * - 支持交替双向休止角流变松弛（无方向偏置）与风蚀微塑形
 * - 支持 Windows 任务栏底部安全留白（bottomInset），避免积雪与雪地交互区被任务栏遮挡
 */
export class SnowHeightmap {
  public readonly cellSize = 4;
  public readonly maxExtraDepth = 64;

  private width = 1280;
  private height = 720;
  private cols = 321;
  private overlayMode = false;
  /** 底部安全留白（如 Windows 任务栏高度，默认 0 保持完全向后兼容） */
  private bottomInset = 0;

  /** 基础地面雪坡轮廓（相对于安全底边 floorY 的高度） */
  private baseHeight = new Float32Array(321);
  /** 动态可累积、可被铲雪车铲平的额外松雪深度 */
  private extraDepth = new Float32Array(321);
  /** 铲雪车重型防滑链压出的持久渐变双排车辙印强度 [0, 1]（随新雪降落缓慢回填淡出） */
  private tireTracks = new Float32Array(321);
  /** 交替扫描方向计数，消除单向松弛偏置 */
  private relaxParity = 0;
  /** 雪块坠落砸进底雪时的柔和表面微光波纹 */
  private impactRipples: ImpactRipple[] = [];

  constructor(width: number, height: number) {
    this.resize(width, height, true);
  }

  public setOverlayMode(isOverlay: boolean): void {
    if (this.overlayMode === isOverlay) return;
    this.overlayMode = isOverlay;
    this.rebuildBaseProfile();
  }

  public isOverlayMode(): boolean {
    return this.overlayMode;
  }

  /** 设置底部安全留白（像素），通常由 Windows 宿主传入任务栏高度 */
  public setBottomInset(insetPx: number): void {
    const clamped = Math.max(0, Math.min(Math.round(this.height * 0.25), Math.round(insetPx)));
    this.bottomInset = clamped;
  }

  public getBottomInset(): number {
    return this.bottomInset;
  }

  private getFloorY(): number {
    return Math.max(80, this.height - this.bottomInset);
  }

  private rebuildBaseProfile(): void {
    // 基础轮廓紧贴安全底边（10~18px），作为圣诞树、雪人与铲雪车的固定路面地基
    const groundBaseFromBottom = this.overlayMode
      ? Math.max(10, Math.min(16, this.height * 0.016))
      : Math.max(12, Math.min(18, this.height * 0.018));

    for (let i = 0; i < this.cols; i++) {
      const ratio = i / Math.max(1, this.cols - 1);
      const amp = this.overlayMode ? 2.5 : 4.2;
      const wave =
        Math.sin(ratio * Math.PI * 2.4 + 0.4) * amp +
        Math.cos(ratio * Math.PI * 5.2) * (amp * 0.36) +
        Math.sin(ratio * Math.PI * 9.7 + 1.2) * (amp * 0.14);
      this.baseHeight[i] = Math.max(6, groundBaseFromBottom + wave);
    }
  }

  public resize(width: number, height: number, seedInitialSnow = false): void {
    const newW = Math.max(320, width);
    const newH = Math.max(240, height);
    const newCols = Math.ceil(newW / this.cellSize) + 2;

    const oldExtra = this.extraDepth;
    const oldTracks = this.tireTracks;
    const oldCols = this.cols;

    this.width = newW;
    this.height = newH;
    this.cols = newCols;
    this.baseHeight = new Float32Array(newCols);
    this.extraDepth = new Float32Array(newCols);
    this.tireTracks = new Float32Array(newCols);

    this.rebuildBaseProfile();

    for (let i = 0; i < newCols; i++) {
      const ratio = i / Math.max(1, newCols - 1);
      if (seedInitialSnow) {
        // 初始铺一层自然薄雪（5~8px），让用户清晰看到雪随时间增厚并逐渐半埋树底与雪人脚底
        this.extraDepth[i] = 5.5 + Math.sin(ratio * Math.PI * 3.1) * 1.8;
      } else if (oldCols > 1) {
        const srcIdx = Math.min(oldCols - 1, Math.round(ratio * (oldCols - 1)));
        this.extraDepth[i] = oldExtra[srcIdx];
        this.tireTracks[i] = oldTracks[srcIdx] ?? 0;
      }
    }
  }

  /** 一键清除底部松雪（对应控制中心 Clear Snow） */
  public clearSnow(): void {
    this.extraDepth.fill(0);
    this.tireTracks.fill(0);
    this.impactRipples.length = 0;
  }

  private xToIndex(x: number): number {
    return Math.max(0, Math.min(this.cols - 1, Math.round(x / this.cellSize)));
  }

  /** 获取某 X 处不含动态额外积雪的固定硬地面 Y 坐标（圣诞树、地面雪人与铲雪车车轮严格锚定于此！） */
  public getBaseY(x: number): number {
    const exact = Math.max(0, Math.min(this.cols - 1, x / this.cellSize));
    const i0 = Math.floor(exact);
    const i1 = Math.min(this.cols - 1, i0 + 1);
    const frac = exact - i0;
    const h0 = this.baseHeight[i0];
    const h1 = this.baseHeight[i1];
    return this.getFloorY() - (h0 + (h1 - h0) * frac);
  }

  /** 获取某 X 处当前雪面总 Y 坐标（线性插值消除阶梯跳跃感） */
  public getSurfaceY(x: number): number {
    const exact = Math.max(0, Math.min(this.cols - 1, x / this.cellSize));
    const i0 = Math.floor(exact);
    const i1 = Math.min(this.cols - 1, i0 + 1);
    const frac = exact - i0;
    const h0 = this.baseHeight[i0] + this.extraDepth[i0];
    const h1 = this.baseHeight[i1] + this.extraDepth[i1];
    return this.getFloorY() - (h0 + (h1 - h0) * frac);
  }

  /** 获取某 X 处雪面的局部斜率 dy/dx（>0 表示向右下方倾斜，<0 表示向左下方倾斜） */
  public getSlopeAt(x: number): number {
    const idx = this.xToIndex(x);
    const iL = Math.max(0, idx - 2);
    const iR = Math.min(this.cols - 1, idx + 2);
    if (iL === iR) return 0;
    const hL = this.baseHeight[iL] + this.extraDepth[iL];
    const hR = this.baseHeight[iR] + this.extraDepth[iR];
    return (hL - hR) / ((iR - iL) * this.cellSize);
  }

  /** 获取某 X 处当前动态积雪厚度 */
  public getDepthAt(x: number): number {
    return this.extraDepth[this.xToIndex(x)];
  }

  /** 获取某 X 处铲雪车压实轮胎车辙印强度 [0, 1] */
  public getTireTrackAt(x: number): number {
    return this.tireTracks[this.xToIndex(x)];
  }

  /** 铲雪车轮胎经过路面时压出逼真的双排渐消防滑链车辙印 */
  public stampTireTracks(x: number, spanPx = 22, intensity = 0.92): void {
    const c = this.xToIndex(x);
    const half = Math.max(1, Math.ceil((spanPx * 0.5) / this.cellSize));
    for (let k = -half; k <= half; k++) {
      const idx = c + k;
      if (idx < 0 || idx >= this.cols) continue;
      const falloff = 1 - (Math.abs(k) / (half + 1)) * 0.45;
      this.tireTracks[idx] = Math.min(1, Math.max(this.tireTracks[idx], intensity * falloff));
    }
  }

  /** 计算全局平均动态雪厚，用于自动触发铲雪车 */
  public getAverageDepth(): number {
    let sum = 0;
    for (let i = 0; i < this.cols; i++) {
      sum += this.extraDepth[i];
    }
    return sum / Math.max(1, this.cols);
  }

  /** 雪花落地时向指定 X 附近柔和沉积积雪（顺微坡向低侧轻微滚落沉积） */
  public deposit(x: number, amount: number): void {
    const center = this.xToIndex(x);
    const maxCap = this.overlayMode ? 36 : this.maxExtraDepth;

    let targetCenter = center;
    if (center > 1 && center < this.cols - 2) {
      const hL = this.baseHeight[center - 1] + this.extraDepth[center - 1];
      const hR = this.baseHeight[center + 1] + this.extraDepth[center + 1];
      const diff = hL - hR;
      if (diff > 2.2) targetCenter = center + 1;
      else if (diff < -2.2) targetCenter = center - 1;
    }

    const kernel = [0.14, 0.34, 0.56, 0.34, 0.14];
    for (let k = -2; k <= 2; k++) {
      const idx = targetCenter + k;
      if (idx >= 0 && idx < this.cols) {
        this.extraDepth[idx] = Math.min(maxCap, this.extraDepth[idx] + amount * kernel[k + 2]);
        // 飘雪自然回填缓慢淡化车辙印
        if (this.tireTracks[idx] > 0) {
          this.tireTracks[idx] = Math.max(0, this.tireTracks[idx] - amount * 0.06);
        }
      }
    }
  }

  /** 手动滚雪球时在雪地上取雪留下轻微压痕 */
  public scoop(x: number, radius: number, amount: number): void {
    const c = this.xToIndex(x);
    const span = Math.max(1, Math.ceil(radius / this.cellSize));
    for (let k = -span; k <= span; k++) {
      const idx = c + k;
      if (idx >= 0 && idx < this.cols) {
        const falloff = 1 - Math.abs(k) / (span + 1);
        this.extraDepth[idx] = Math.max(1.5, this.extraDepth[idx] - amount * falloff);
      }
    }
  }

  /**
   * 铲雪车实时切削粘滞雪层：
   * - 紧贴铲斗钢刃前沿向下完整清雪，并在铲刃正前方 1~3 格压缩挤出紧实粘滞雪脊（零缝隙咬合！）
   * - 因雪人与圣诞树已锚定固定地基 baseY，铲雪车可顺滑清除其周边积雪让底座自然重现
   */
  public plowCut(
    x: number,
    bladeWidth: number,
    direction: 1 | -1,
    residualDepth = 2.2,
    preserveBases?: Array<{ x: number; halfWidth?: number; minDepth?: number }>
  ): number {
    const startX = direction === 1 ? x - bladeWidth * 0.68 : x - bladeWidth * 0.32;
    const endX = startX + bladeWidth;
    const i0 = this.xToIndex(startX);
    const i1 = this.xToIndex(endX);

    let removedTotal = 0;
    for (let i = i0; i <= i1; i++) {
      let localResidual = residualDepth;
      if (preserveBases && preserveBases.length > 0) {
        const cellX = i * this.cellSize;
        for (let k = 0; k < preserveBases.length; k++) {
          const base = preserveBases[k];
          const halfW = base.halfWidth ?? 6;
          if (Math.abs(cellX - base.x) <= halfW) {
            localResidual = Math.max(localResidual, base.minDepth ?? 3.6);
            break;
          }
        }
      }
      const cur = this.extraDepth[i];
      if (cur > localResidual) {
        const cut = (cur - localResidual) * 0.90;
        this.extraDepth[i] = cur - cut;
        removedTotal += cut;
      }
    }

    // 在铲刃最前沿紧贴位置压实挤出粘滞湿雪波脊，确保实体雪面紧贴钢铲弧面不脱节！
    const leadingEdgeX = direction === 1 ? endX + 2 : startX - 2;
    const frontIdx = this.xToIndex(leadingEdgeX);
    if (removedTotal > 0.15) {
      const pushBoost = Math.min(2.6, removedTotal * 0.11);
      const weights = [0.58, 0.34, 0.14];
      for (let w = 0; w < weights.length; w++) {
        const idx = frontIdx + direction * w;
        if (idx >= 0 && idx < this.cols) {
          this.extraDepth[idx] = Math.min(
            this.maxExtraDepth,
            this.extraDepth[idx] + pushBoost * weights[w]
          );
        }
      }
    }

    return removedTotal;
  }

  /** 随时间自然柔和增厚底部积雪（同时缓慢回填车辙印，确保 15~35 秒内肉眼清晰可见雪层升高半埋树底与雪人） */
  public accumulateOverTime(dt: number, snowing: boolean, densityPercent: number): void {
    if (!snowing) return;
    const maxCap = this.overlayMode ? 42 : this.maxExtraDepth;
    const rate = 0.54 * (Math.max(30, densityPercent) / 100) * dt;
    const trackFillRate = 0.022 * (Math.max(30, densityPercent) / 100) * dt;
    for (let i = 0; i < this.cols; i++) {
      const wave = 0.78 + 0.34 * Math.sin(i * 0.045) + 0.14 * Math.cos(i * 0.11 + 0.8);
      this.extraDepth[i] = Math.min(maxCap, this.extraDepth[i] + rate * wave);
      if (this.tireTracks[i] > 0) {
        this.tireTracks[i] = Math.max(0, this.tireTracks[i] - trackFillRate);
      }
    }
  }

  /**
   * 窗口积雪整块坠落砸进底雪时，在落点堆出一撮自然雪丘并向速度方向略微偏斜挤出雪浪
   */
  public depositChunk(x: number, volume: number, impactVx = 0): void {
    const center = this.xToIndex(x);
    const maxCap = this.overlayMode ? 46 : this.maxExtraDepth;
    const span = Math.max(4, Math.min(9, Math.round(4 + volume * 0.45)));
    const skew = Math.max(-0.35, Math.min(0.35, impactVx / 260));

    for (let k = -span; k <= span; k++) {
      const idx = center + k;
      if (idx >= 0 && idx < this.cols) {
        const norm = k / (span + 1);
        const shifted = Math.max(-1, Math.min(1, norm - skew * 0.45));
        const dome = Math.cos(shifted * (Math.PI * 0.5));
        const rimWave = Math.exp(-Math.pow((Math.abs(norm) - 0.62) / 0.25, 2)) * 0.18;
        const add = volume * (dome * 0.62 + rimWave);
        this.extraDepth[idx] = Math.min(maxCap, this.extraDepth[idx] + add);
        if (this.tireTracks[idx] > 0) {
          this.tireTracks[idx] = Math.max(0, this.tireTracks[idx] - 0.25);
        }
      }
    }

    if (this.impactRipples.length < 24) {
      this.impactRipples.push({
        x,
        radius: 4,
        maxRadius: Math.min(48, 16 + volume * 3.8),
        life: 0,
        maxLife: 0.48,
      });
    }
  }

  /** 交替双向粘滞湿雪休止角流变滑坡松弛 + 微风塑形（湿雪略陡休止角更有厚重粘滞感！） */
  public update(dt: number, windStrength = 0): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    // 略降低松弛速率、略提高最大稳定坡度（湿雪粘滞休止角 ~31°），让铲雪埂和雪丘更有真实塑形凝聚力
    const relaxRate = Math.min(0.38, safeDt * 6.4);
    const maxSlope = 2.35;
    const windDrift = Math.max(-0.3, Math.min(0.3, windStrength / 180)) * safeDt;

    for (let pass = 0; pass < 2; pass++) {
      const forward = ((this.relaxParity + pass) & 1) === 0;
      const start = forward ? 1 : this.cols - 2;
      const end = forward ? this.cols - 1 : 0;
      const step = forward ? 1 : -1;

      for (let i = start; i !== end; i += step) {
        const hC = this.baseHeight[i] + this.extraDepth[i];
        const hL = this.baseHeight[i - 1] + this.extraDepth[i - 1];
        const hR = this.baseHeight[i + 1] + this.extraDepth[i + 1];

        const diffL = hC - hL;
        if (diffL > maxSlope && this.extraDepth[i] > 0.2) {
          const move = Math.min(this.extraDepth[i] * 0.45, (diffL - maxSlope) * relaxRate * 0.46);
          this.extraDepth[i] -= move;
          this.extraDepth[i - 1] += move;
        }
        const diffR = hC - hR;
        if (diffR > maxSlope && this.extraDepth[i] > 0.2) {
          const move = Math.min(this.extraDepth[i] * 0.45, (diffR - maxSlope) * relaxRate * 0.46);
          this.extraDepth[i] -= move;
          this.extraDepth[i + 1] += move;
        }

        if (Math.abs(windDrift) > 0.002 && this.extraDepth[i] > 4.0) {
          const dst = windDrift > 0 ? i + 1 : i - 1;
          const amount = Math.min(this.extraDepth[i] * 0.035, Math.abs(windDrift) * 1.25);
          this.extraDepth[i] -= amount;
          this.extraDepth[dst] += amount;
        }
      }
    }
    this.relaxParity = (this.relaxParity + 1) & 1;

    for (let i = this.impactRipples.length - 1; i >= 0; i--) {
      const r = this.impactRipples[i];
      r.life += safeDt;
      const progress = Math.min(1, r.life / r.maxLife);
      r.radius = 4 + (r.maxRadius - 4) * (1 - Math.pow(1 - progress, 2));
      if (r.life >= r.maxLife) {
        this.impactRipples.splice(i, 1);
      }
    }
  }

  /** 采样指定列与横坐标的雪面 Y（统一主轮廓、端角圆润收口、雪绒与晶闪位置） */
  private sampleSurfaceY(
    idx: number,
    xPos: number,
    floorY: number,
    offsetY = 0,
    extraScale = 1,
    leftX = 0,
    rightX = this.width,
    roundEnds = false,
    heightScale = 1
  ): number {
    const spanW = Math.max(1, rightX - leftX);
    let h = (this.baseHeight[idx] + this.extraDepth[idx] * extraScale) * heightScale;
    if (roundEnds && spanW > 32) {
      const edgeDist = Math.min(xPos - leftX, rightX - xPos);
      const shoulder = Math.min(18, spanW * 0.06);
      if (edgeDist < shoulder) {
        const u = Math.max(0, edgeDist / Math.max(1, shoulder));
        // 圆润包角平滑过渡至雪台两端
        h *= 0.22 + 0.78 * Math.sin(u * Math.PI * 0.5);
      }
    }
    return floorY - h + offsetY;
  }

  /** 构建雪面平滑二次贝塞尔路径（支持可选左右边界裁剪与圆润端角收口） */
  private traceSmoothSurface(
    ctx: CanvasRenderingContext2D,
    floorY: number,
    offsetY = 0,
    extraScale = 1,
    leftX = 0,
    rightX = this.width,
    roundEnds = false,
    heightScale = 1
  ): void {
    const startCol = Math.max(0, Math.min(this.cols - 1, Math.floor(leftX / this.cellSize)));
    const endCol = Math.max(startCol, Math.min(this.cols - 1, Math.ceil(rightX / this.cellSize)));

    const firstX = Math.max(leftX, Math.min(rightX, startCol * this.cellSize));
    ctx.moveTo(
      firstX,
      this.sampleSurfaceY(startCol, firstX, floorY, offsetY, extraScale, leftX, rightX, roundEnds, heightScale)
    );
    for (let i = startCol + 1; i <= endCol; i++) {
      const prevX = Math.max(leftX, Math.min(rightX, (i - 1) * this.cellSize));
      const prevY = this.sampleSurfaceY(
        i - 1,
        prevX,
        floorY,
        offsetY,
        extraScale,
        leftX,
        rightX,
        roundEnds,
        heightScale
      );
      const x = Math.max(leftX, Math.min(rightX, i * this.cellSize));
      const y = this.sampleSurfaceY(i, x, floorY, offsetY, extraScale, leftX, rightX, roundEnds, heightScale);
      ctx.quadraticCurveTo(prevX, prevY, (prevX + x) * 0.5, (prevY + y) * 0.5);
    }
    ctx.lineTo(
      rightX,
      this.sampleSurfaceY(endCol, rightX, floorY, offsetY, extraScale, leftX, rightX, roundEnds, heightScale)
    );
  }

  /** 构建任务栏/Dock 上缘圆润微垂雪檐下沿路径（从 rightX 返回 leftX，自动适配 WorkingArea 贴底与全屏覆盖两种坐标系） */
  private traceDrapedBottomEdge(
    ctx: CanvasRenderingContext2D,
    floorY: number,
    leftX: number,
    rightX: number,
    lipDepth = 3.8
  ): void {
    const availBelow = Math.max(0, this.height - floorY);
    const flushBottom = availBelow < 6;
    const baseLineY = flushBottom ? Math.max(4, this.height - 2.4) : floorY;
    const minY = flushBottom ? Math.max(2, this.height - 4.2) : floorY - 1;
    const maxY = flushBottom ? Math.max(3, this.height - 0.6) : Math.min(this.height, floorY + Math.max(1.5, lipDepth + 2.4));
    const clampY = (y: number) => Math.min(maxY, Math.max(minY, y));
    const span = Math.max(1, rightX - leftX);
    const segments = Math.max(10, Math.min(34, Math.round(span / 46)));
    const effLip = flushBottom ? 1.5 : lipDepth;
    const cornerDip = clampY(baseLineY + effLip * 0.72);

    // 右端圆润小垂檐包角
    ctx.quadraticCurveTo(rightX + 1.2, clampY(baseLineY + effLip * 0.25), rightX - 4, cornerDip);

    for (let s = segments - 1; s >= 1; s--) {
      const t = s / segments;
      const hx = leftX + span * t;
      const col = this.xToIndex(hx);
      const localBoost = flushBottom ? Math.min(0.8, this.extraDepth[col] * 0.03) : Math.min(1.8, this.extraDepth[col] * 0.055);
      const waveScale = flushBottom ? 0.55 : 1.0;
      const wave =
        (Math.sin(t * Math.PI * 11.4 + 0.7) * 1.15 +
          Math.cos(t * Math.PI * 21.8 - 0.5) * 0.65) *
        waveScale;
      const hy = clampY(baseLineY + effLip * 0.55 + localBoost + wave);

      const nextT = (s + 1) / segments;
      const nx = leftX + span * nextT;
      const nCol = this.xToIndex(nx);
      const nBoost = flushBottom ? Math.min(0.8, this.extraDepth[nCol] * 0.03) : Math.min(1.8, this.extraDepth[nCol] * 0.055);
      const nWave =
        (Math.sin(nextT * Math.PI * 11.4 + 0.7) * 1.15 +
          Math.cos(nextT * Math.PI * 21.8 - 0.5) * 0.65) *
        waveScale;
      const ny = clampY(baseLineY + effLip * 0.55 + nBoost + nWave);
      ctx.quadraticCurveTo((nx + hx) * 0.5, clampY((ny + hy) * 0.5 + (flushBottom ? 0.25 : 0.55)), hx, hy);
    }

    // 左端圆润小垂檐包角
    ctx.quadraticCurveTo(leftX + 4, cornerDip, leftX, clampY(baseLineY + effLip * 0.25));
  }

  /** 构建远沿柔亮厚雪背脊平滑路径（在主雪线后方 3~6px 微错位隆起，塑造纯净洁白的多层纵深） */
  private traceBackDriftRidge(
    ctx: CanvasRenderingContext2D,
    floorY: number,
    leftX = 0,
    rightX = this.width,
    heightScale = 1
  ): void {
    const startCol = Math.max(0, Math.min(this.cols - 1, Math.floor(leftX / this.cellSize)));
    const endCol = Math.max(startCol, Math.min(this.cols - 1, Math.ceil(rightX / this.cellSize)));
    const sampleY = (i: number) => {
      const depthFactor = Math.min(1, this.extraDepth[i] / 6.5);
      const lift =
        (3.4 + 2.1 * Math.sin(i * 0.085 + 1.35) + 1.1 * Math.cos(i * 0.19 + 0.5)) *
        (0.35 + 0.65 * depthFactor) *
        heightScale;
      return floorY - ((this.baseHeight[i] + this.extraDepth[i] * 0.86) * heightScale + lift);
    };
    const firstX = Math.max(leftX, Math.min(rightX, startCol * this.cellSize));
    ctx.moveTo(firstX, sampleY(startCol));
    for (let i = startCol + 1; i <= endCol; i++) {
      const prevX = Math.max(leftX, Math.min(rightX, (i - 1) * this.cellSize));
      const prevY = sampleY(i - 1);
      const x = Math.max(leftX, Math.min(rightX, i * this.cellSize));
      const y = sampleY(i);
      ctx.quadraticCurveTo(prevX, prevY, (prevX + x) * 0.5, (prevY + y) * 0.5);
    }
    ctx.lineTo(rightX, sampleY(endCol));
  }

  /**
   * 绘制洁白明净、饱满厚实的基础压实雪台 + 冰蓝雪地防滑链车辙（位于圣诞树、伙伴与雪人下方）
   * - 常规壁纸模式：铺展至画面底缘，与背景高对比度呈现纯净奶油白雪台；
   * - overlayMode 且存在任务栏留白（bottomInset > 0）：沿任务栏上缘 floorY 圆润微垂收口，绝不遮挡任务栏图标！
   */
  public render(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    enabled = true,
    tint: SceneSnowTint = DEFAULT_SNOW_TINT,
    baseOnly = false
  ): void {
    if (!enabled) return;

    const avgDepth = this.getAverageDepth();
    if (this.overlayMode && avgDepth < 0.6) {
      return;
    }

    const floorY = this.getFloorY();
    const lighting = getSharedSceneLighting();
    const isWarmTown = lighting.mode === 'photoreal-warm-town';
    const useDrapedTaskbarEdge = this.overlayMode && this.bottomInset > 0;

    if (baseOnly) {
      // 固定实心洁白雪床（紧贴 baseHeight 承托树干/雪人/伙伴与防滑链车辙，保持高明度奶油白质感！）
      const basePresence = this.overlayMode ? Math.min(0.98, 0.86 + (avgDepth / 10) * 0.12) : 0.98;
      ctx.save();
      ctx.globalAlpha = basePresence;
      ctx.beginPath();
      this.traceSmoothSurface(ctx, floorY, 1, 0.22, 0, this.width, useDrapedTaskbarEdge);
      if (useDrapedTaskbarEdge) {
        this.traceDrapedBottomEdge(ctx, floorY, 0, this.width, 3.6);
      } else {
        ctx.lineTo(this.width, this.height);
        ctx.lineTo(0, this.height);
      }
      ctx.closePath();

      const gradBottom = useDrapedTaskbarEdge ? Math.min(this.height, floorY + 6) : this.height;
      const baseGrad = ctx.createLinearGradient(0, floorY - 24, 0, Math.max(floorY - 20, gradBottom));
      baseGrad.addColorStop(0.0, '#fbfdff');
      baseGrad.addColorStop(0.45, '#edf5fe');
      baseGrad.addColorStop(0.82, '#d2e5f9');
      baseGrad.addColorStop(1.0, '#b9d4f2');
      ctx.fillStyle = baseGrad;
      ctx.fill();

      ctx.clip();
      const packedPat = getPackedSnowGrainPattern(ctx);
      if (packedPat) {
        ctx.globalAlpha = basePresence * 0.14;
        ctx.fillStyle = packedPat;
        ctx.fillRect(0, floorY - 32, this.width, Math.max(40, gradBottom - floorY + 38));
      }
      ctx.restore();

      // 绘制铲雪车双排防滑链压实车辙印（洁白雪床上的清透冰蓝车辙与纯白挤雪脊）
      this.renderTireTracks(ctx, floorY, isWarmTown);
      return;
    }

    // 完整单次绘制（兼容旧调用、透明模式与单测）
    this.renderSnowProfile(ctx, timeSec, floorY, tint, isWarmTown, avgDepth, false);
    this.renderTireTracks(ctx, floorY, isWarmTown);
  }

  /**
   * 前景饱满半埋覆雪层（渲染在圣诞树与雪人之后、铲雪车之前！）：
   * - 随着底部积雪增厚，洁白蓬松的实体雪枕从地基自然隆起并温柔半埋树干下部、礼盒底边与雪人脚底；
   * - 铲雪车开过削低 extraDepth 后，树底礼盒与雪人底座立即完整重现，彻底符合真实物理逻辑！
   */
  public renderForegroundBurialOverlay(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    enabled = true,
    tint: SceneSnowTint = DEFAULT_SNOW_TINT
  ): void {
    if (!enabled) return;
    const avgDepth = this.getAverageDepth();
    if (avgDepth < 0.5) return;

    const floorY = this.getFloorY();
    const lighting = getSharedSceneLighting();
    const isWarmTown = lighting.mode === 'photoreal-warm-town';
    this.renderSnowProfile(ctx, timeSec, floorY, tint, isWarmTown, avgDepth, true);
    // 在厚实洁白雪面上叠加立体冰蓝车辙与挤起纯白雪脊
    this.renderTireTracks(ctx, floorY, isWarmTown, 0.85);
  }

  /**
   * 置顶透明特效层（WindowFxOverlayWindow）专用便捷渲染方法：
   * 紧贴 Windows 任务栏上缘（floorY = height - bottomInset）绘制视频同款 Dock 栏风格纯白蓬松雪台/雪枕：
   * - 高亮纯白顶沿（#ffffff）+ 奶油白立体雪体（#f5faff → #e8f3fd）+ 柔和浅冰蓝底部投影（#cfe3f8 / #b7d3f2）；
   * - 边缘圆润微垂，底部自带柔和接触投影且严格不向下覆盖任务栏图标区域；
   * - 保留轻微自然起伏与细腻冰晶微闪，与窗顶雪层及圣诞伙伴高度统一。
   */
  public renderTaskbarSnowShelf(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    enabled = true,
    options?: TaskbarSnowShelfOptions
  ): void {
    if (!enabled) return;

    const avgDepth = this.getAverageDepth();
    const minVisualH = Math.max(0, options?.minVisualHeight ?? 0);
    if (avgDepth < 0.35 && minVisualH <= 0) return;

    const floorY = this.getFloorY();
    const heightScale = Math.max(0.5, Math.min(1.6, options?.heightScale ?? 1.0));
    const margin = Math.max(0, Math.min(this.width * 0.25, options?.horizontalMargin ?? 0));
    const leftX = margin;
    const rightX = Math.max(leftX + 32, this.width - margin);
    const drapedLip = options?.drapedLip !== false;
    const lipDepth = drapedLip ? Math.min(4.6, Math.max(2.4, 2.8 + avgDepth * 0.08)) : 0;

    let peakH = Math.max(20, minVisualH);
    for (let i = 0; i < this.cols; i += 4) {
      const h = (this.baseHeight[i] + this.extraDepth[i]) * heightScale;
      if (h > peakH) peakH = h;
    }
    const gradTop = floorY - peakH - 6;
    const lipBottomY = Math.min(this.height, floorY + lipDepth + 2);
    const presence = avgDepth < 1.2 && minVisualH <= 0
      ? Math.max(0.45, avgDepth / 1.2)
      : Math.min(1.0, 0.94 + Math.min(1, avgDepth / 12) * 0.06);

    ctx.save();
    ctx.globalAlpha = presence;

    // 1. 任务栏上缘柔和底部接触投影（同时兼容 WorkingArea 贴底与全屏透明覆盖，让纯白雪台在深/浅色任务栏上都立体清晰）
    const availBelow = Math.max(0, this.height - floorY);
    const aoTop = availBelow < 6 ? Math.max(0, this.height - 5) : Math.max(0, floorY - 1);
    const aoH = availBelow < 6 ? Math.min(5, this.height - aoTop) : Math.min(9.5, Math.max(3, this.height - aoTop));
    if (aoH > 1) {
      const aoGrad = ctx.createLinearGradient(0, aoTop, 0, aoTop + aoH);
      if (availBelow < 6) {
        aoGrad.addColorStop(0.0, 'rgba(34, 68, 114, 0)');
        aoGrad.addColorStop(1.0, 'rgba(18, 42, 78, 0.24)');
      } else {
        aoGrad.addColorStop(0.0, 'rgba(18, 42, 78, 0.28)');
        aoGrad.addColorStop(0.55, 'rgba(34, 68, 114, 0.11)');
        aoGrad.addColorStop(1.0, 'rgba(34, 68, 114, 0)');
      }
      ctx.fillStyle = aoGrad;
      ctx.fillRect(leftX, aoTop, rightX - leftX, aoH);
    }

    // 2. 远沿柔白雪枕背景层（在主雪线后方 3~5px 轻盈隆起，增加饱满立体雪丘层次）
    if (avgDepth >= 2.0 || minVisualH >= 4) {
      ctx.save();
      ctx.beginPath();
      this.traceBackDriftRidge(ctx, floorY, leftX, rightX, heightScale);
      ctx.lineTo(rightX, floorY + 1);
      ctx.lineTo(leftX, floorY + 1);
      ctx.closePath();
      const backGrad = ctx.createLinearGradient(0, gradTop - 4, 0, Math.max(gradTop + 4, floorY + 2));
      backGrad.addColorStop(0.0, 'rgba(244, 250, 255, 0.92)');
      backGrad.addColorStop(0.65, 'rgba(214, 232, 250, 0.94)');
      backGrad.addColorStop(1.0, 'rgba(186, 214, 244, 0.96)');
      ctx.fillStyle = backGrad;
      ctx.fill();
      ctx.restore();
    }

    // 3. 主洁白奶油立体雪枕本体（高明度纯白受光面 + 柔和浅冰蓝底部过渡）
    const traceShelfPath = () => {
      ctx.beginPath();
      this.traceSmoothSurface(ctx, floorY, 0, 1, leftX, rightX, margin > 0, heightScale);
      if (drapedLip) {
        this.traceDrapedBottomEdge(ctx, floorY, leftX, rightX, lipDepth);
      } else {
        ctx.lineTo(rightX, floorY);
        ctx.lineTo(leftX, floorY);
      }
      ctx.closePath();
    };

    ctx.save();
    ctx.shadowColor = 'rgba(20, 48, 88, 0.24)';
    ctx.shadowBlur = 7.5;
    ctx.shadowOffsetY = 2.4;
    traceShelfPath();

    const shelfGrad = ctx.createLinearGradient(0, gradTop, 0, Math.max(gradTop + 8, lipBottomY));
    shelfGrad.addColorStop(0.0, '#ffffff');
    shelfGrad.addColorStop(0.28, '#fafdff');
    shelfGrad.addColorStop(0.60, '#eef6fe');
    shelfGrad.addColorStop(0.86, '#d3e6fa');
    shelfGrad.addColorStop(1.0, '#b7d3f2');
    ctx.fillStyle = shelfGrad;
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.clip();

    // 3a. 顶部纯白蓬松软垫高光带
    ctx.save();
    ctx.beginPath();
    this.traceSmoothSurface(ctx, floorY, 2.4, 1, leftX, rightX, margin > 0, heightScale);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.lineWidth = 5.4;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // 3b. 轻柔起伏坡面体积光影（清透浅冰蓝，绝不发灰）
    const stride = 5;
    for (let i = stride; i < this.cols - stride; i += stride) {
      const sx = i * this.cellSize;
      if (sx < leftX + 8 || sx > rightX - 8) continue;
      const hL = (this.baseHeight[i - stride] + this.extraDepth[i - stride]) * heightScale;
      const hR = (this.baseHeight[i + stride] + this.extraDepth[i + stride]) * heightScale;
      const slope = (hL - hR) / (stride * 2 * this.cellSize);
      if (Math.abs(slope) < 0.04) continue;
      const sy = floorY - (this.baseHeight[i] + this.extraDepth[i]) * heightScale;
      const strength = Math.min(0.32, Math.abs(slope) * 0.48);
      const bandW = stride * this.cellSize + 6;
      const bandH = Math.max(8, 12 + Math.min(18, this.extraDepth[i] * 0.45));
      const pg = ctx.createLinearGradient(sx, sy, sx, sy + bandH);
      if (slope > 0) {
        pg.addColorStop(0, `rgba(170, 204, 240, ${(strength * 0.62).toFixed(3)})`);
        pg.addColorStop(1, 'rgba(170, 204, 240, 0)');
      } else {
        pg.addColorStop(0, `rgba(255, 255, 255, ${(strength * 0.78).toFixed(3)})`);
        pg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      }
      ctx.fillStyle = pg;
      ctx.fillRect(sx - bandW * 0.5, sy - 1, bandW, bandH);
    }

    // 3c. 底部微垂雪檐柔和淡冰蓝圆角倒影（#cfe3f8 → #b7d3f2）
    const rimShadeTop = Math.max(gradTop, lipBottomY - 8);
    const rimShade = ctx.createLinearGradient(0, rimShadeTop, 0, Math.max(rimShadeTop + 4, lipBottomY));
    rimShade.addColorStop(0.0, 'rgba(207, 227, 248, 0)');
    rimShade.addColorStop(0.52, 'rgba(183, 211, 242, 0.28)');
    rimShade.addColorStop(1.0, 'rgba(154, 192, 234, 0.48)');
    ctx.fillStyle = rimShade;
    ctx.fillRect(leftX, rimShadeTop, rightX - leftX, Math.max(6, lipBottomY - rimShadeTop + 2));

    // 3d. 极轻盈细雪粉微纹理（低透明度保洁白，同时赋予真实蓬松雪感）
    const packedPat = getPackedSnowGrainPattern(ctx);
    if (packedPat) {
      ctx.globalAlpha = presence * 0.13;
      ctx.fillStyle = packedPat;
      ctx.fillRect(leftX, gradTop - 6, rightX - leftX, Math.max(24, lipBottomY - gradTop + 12));
    }
    ctx.restore();

    // 4. 极细柔和浅冰蓝底缘描边（保证在浅色任务栏上同样边界清晰立体）
    ctx.save();
    traceShelfPath();
    ctx.strokeStyle = 'rgba(158, 196, 236, 0.38)';
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // 5. 高亮纯白顶沿丝带 + 柔和蓬松雪绒边
    ctx.beginPath();
    this.traceSmoothSurface(ctx, floorY, 0.3, 1, leftX, rightX, margin > 0, heightScale);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.98)';
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    ctx.stroke();

    for (let i = 2; i < this.cols - 2; i += 3) {
      const x = i * this.cellSize;
      if (x < leftX + 6 || x > rightX - 6) continue;
      const y = this.sampleSurfaceY(i, x, floorY, 0, 1, leftX, rightX, margin > 0, heightScale);
      const hHash = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
      const frac = hHash - Math.floor(hHash);
      const puffR = 1.6 + frac * 2.0;
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.82 + frac * 0.16).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(x + (frac - 0.5) * 2.0, y + 0.5, puffR * 1.45, puffR * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. 细腻冰晶微闪与菱形星点
    this.renderSnowCrystalSparkles(ctx, timeSec, floorY, leftX, rightX, heightScale);
    ctx.restore();

    ctx.restore();
  }

  /** 绘制雪面上细腻轻盈的冰晶微闪（柔和纯白点 + 偶发极细十字晶芒） */
  private renderSnowCrystalSparkles(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    floorY: number,
    leftX = 0,
    rightX = this.width,
    heightScale = 1
  ): void {
    for (let i = 5; i < this.cols - 5; i += 17) {
      const x = i * this.cellSize;
      if (x < leftX + 8 || x > rightX - 8) continue;
      const shimmer = 0.5 + 0.5 * Math.sin(timeSec * 2.4 + i * 2.17);
      if (shimmer > 0.78) {
        const surfaceH = (this.baseHeight[i] + this.extraDepth[i]) * heightScale;
        const y = floorY - surfaceH + 3.5 + (i % 4) * Math.min(3.0, surfaceH * 0.18);
        if (y >= this.height - 2) continue;
        const intensity = (shimmer - 0.78) / 0.22;
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.5 + intensity * 0.5).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, 0.95 + intensity * 0.35, 0, Math.PI * 2);
        ctx.fill();

        if (intensity > 0.62) {
          const arm = 2.2 + intensity * 1.8;
          ctx.strokeStyle = `rgba(230, 245, 255, ${(intensity * 0.72).toFixed(3)})`;
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.moveTo(x - arm, y);
          ctx.lineTo(x + arm, y);
          ctx.moveTo(x, y - arm);
          ctx.lineTo(x, y + arm);
          ctx.stroke();
        }
      }
    }
  }

  /** 绘制洁白雪地上的立体双排防滑链压实车辙印（清透冰蓝压实沟槽 + 链节印痕 + 两侧纯白挤起雪脊） */
  private renderTireTracks(
    ctx: CanvasRenderingContext2D,
    floorY: number,
    _isWarmTown: boolean,
    alphaScale = 1
  ): void {
    let hasAny = false;
    for (let i = 0; i < this.cols; i += 2) {
      if (this.tireTracks[i] > 0.04) {
        hasAny = true;
        break;
      }
    }
    if (!hasAny) return;

    ctx.save();
    const trackOffsets = [
      { dy: 4.0, h: 3.8, a: 0.56 },
      { dy: 11.4, h: 4.5, a: 0.68 },
    ];
    for (const lane of trackOffsets) {
      for (let i = 1; i < this.cols - 1; i++) {
        const strength = this.tireTracks[i];
        if (strength < 0.04) continue;
        // 若该处已被厚雪完全覆盖，车辙自动弱化
        const snowHide = Math.max(0.14, 1 - Math.max(0, this.extraDepth[i] - 5.5) / 14);
        const eff = strength * snowHide * lane.a * alphaScale;
        if (eff < 0.02) continue;

        const x = i * this.cellSize;
        const y = floorY - this.baseHeight[i] + lane.dy;
        if (y + lane.h > this.height) continue;

        // 1. 沟槽上沿被轮胎挤起的蓬松纯白亮雪小脊
        ctx.fillStyle = `rgba(255, 255, 255, ${(eff * 0.85).toFixed(3)})`;
        ctx.fillRect(x, y - 1.5, this.cellSize + 0.6, 1.5);

        // 2. 清透淡冰蓝压实车辙底槽（洁白雪地上的真实压实阴影，绝不发黑发脏）
        ctx.fillStyle = `rgba(116, 154, 198, ${(eff * 0.66).toFixed(3)})`;
        ctx.fillRect(x, y, this.cellSize + 0.6, lane.h);

        // 沟槽上壁柔暗内影（形成自然下陷立体感）
        ctx.fillStyle = `rgba(82, 122, 170, ${(eff * 0.48).toFixed(3)})`;
        ctx.fillRect(x, y, this.cellSize + 0.6, 1.2);

        // 3. 防滑链节拍横纹印痕（交替凸凹，模拟雪地胎防滑链印）
        if ((i & 1) === 0) {
          ctx.fillStyle = `rgba(74, 114, 164, ${(eff * 0.56).toFixed(3)})`;
          ctx.fillRect(x + 0.8, y + 0.7, 1.9, lane.h - 1.3);
          ctx.fillStyle = `rgba(244, 250, 255, ${(eff * 0.48).toFixed(3)})`;
          ctx.fillRect(x + 2.7, y + 1.0, 1.0, lane.h - 1.8);
        }

        // 4. 沟槽下沿被挤出的饱满纯白亮雪脊 + 脊下淡冰蓝柔影
        ctx.fillStyle = `rgba(255, 255, 255, ${(eff * 0.88).toFixed(3)})`;
        ctx.fillRect(x, y + lane.h, this.cellSize + 0.6, 1.8);
        ctx.fillStyle = `rgba(132, 170, 212, ${(eff * 0.34).toFixed(3)})`;
        ctx.fillRect(x, y + lane.h + 1.8, this.cellSize + 0.6, 1.0);
      }
    }
    ctx.restore();
  }

  private renderSnowProfile(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    floorY: number,
    _tint: SceneSnowTint,
    isWarmTown: boolean,
    avgDepth: number,
    isForegroundOverlay: boolean
  ): void {
    const lighting = getSharedSceneLighting();
    const packedPat = getPackedSnowGrainPattern(ctx);
    const useDrapedTaskbarEdge = this.overlayMode && this.bottomInset > 0;
    const lipDepth = useDrapedTaskbarEdge ? Math.min(4.6, Math.max(2.6, 2.8 + avgDepth * 0.08)) : 0;

    // 饱满不透明奶油白雪体（绝无塑料半透明膜，极薄时平滑衰减）
    const snowPresence = this.overlayMode
      ? Math.min(1.0, 0.88 + Math.min(1, avgDepth / 10) * 0.12)
      : avgDepth < 1.5
        ? 0.64 + (avgDepth / 1.5) * 0.34
        : Math.min(1.0, 0.96 + Math.min(1, (avgDepth - 1.5) / 8) * 0.04);

    let peakH = 24;
    for (let i = 0; i < this.cols; i += 4) {
      const h = this.baseHeight[i] + this.extraDepth[i];
      if (h > peakH) peakH = h;
    }
    const gradTop = floorY - peakH - 8;
    const bodyBottomY = useDrapedTaskbarEdge
      ? Math.min(this.height, floorY + lipDepth + 2)
      : this.height;

    ctx.save();
    ctx.globalAlpha = snowPresence;

    // 0a. 透明置顶/任务栏上缘模式下的柔和底部投影（确保雪枕在任务栏上缘立体清晰且绝不遮挡任务栏图标）
    if (useDrapedTaskbarEdge) {
      const aoTop = Math.max(0, floorY - 1);
      const aoH = Math.min(9.5, Math.max(3, this.height - aoTop));
      if (aoH > 1) {
        const aoGrad = ctx.createLinearGradient(0, aoTop, 0, aoTop + aoH);
        aoGrad.addColorStop(0.0, 'rgba(18, 42, 78, 0.28)');
        aoGrad.addColorStop(0.55, 'rgba(34, 68, 114, 0.11)');
        aoGrad.addColorStop(1.0, 'rgba(34, 68, 114, 0)');
        ctx.fillStyle = aoGrad;
        ctx.fillRect(0, aoTop, this.width, aoH);
      }
    }

    // 0b. 远沿柔亮厚雪背脊（Back Drift Ridge）：纯净月白-浅冰蓝层次，绝不灰暗浑浊
    if (avgDepth >= 2.0) {
      ctx.save();
      ctx.beginPath();
      this.traceBackDriftRidge(ctx, floorY);
      ctx.lineTo(this.width, bodyBottomY);
      ctx.lineTo(0, bodyBottomY);
      ctx.closePath();

      const backGrad = ctx.createLinearGradient(0, gradTop - 6, 0, Math.max(gradTop + 6, floorY + 6));
      backGrad.addColorStop(0.0, 'rgba(244, 250, 255, 0.94)');
      backGrad.addColorStop(0.55, 'rgba(216, 234, 251, 0.96)');
      backGrad.addColorStop(1.0, 'rgba(188, 215, 244, 0.98)');
      ctx.fillStyle = backGrad;
      ctx.fill();
      ctx.restore();
    }

    // 1. 洁白蓬松奶油立体雪体（高明度纯白受光面 #ffffff → #f4f9ff → 柔和浅冰蓝底缘 #cfe3f8 / #b7d3f2）
    const traceBodyPath = () => {
      ctx.beginPath();
      this.traceSmoothSurface(ctx, floorY, 0, 1, 0, this.width, useDrapedTaskbarEdge);
      if (useDrapedTaskbarEdge) {
        this.traceDrapedBottomEdge(ctx, floorY, 0, this.width, lipDepth);
      } else {
        ctx.lineTo(this.width, this.height);
        ctx.lineTo(0, this.height);
      }
      ctx.closePath();
    };

    ctx.save();
    if (useDrapedTaskbarEdge) {
      ctx.shadowColor = 'rgba(20, 48, 88, 0.24)';
      ctx.shadowBlur = 7;
      ctx.shadowOffsetY = 2.2;
    }
    traceBodyPath();

    const snowGrad = ctx.createLinearGradient(0, gradTop, 0, Math.max(gradTop + 10, bodyBottomY));
    snowGrad.addColorStop(0.0, '#ffffff');
    snowGrad.addColorStop(0.26, '#fafdff');
    snowGrad.addColorStop(0.58, '#eff7fe');
    snowGrad.addColorStop(0.84, '#d3e6fa');
    snowGrad.addColorStop(1.0, '#b7d3f2');
    ctx.fillStyle = snowGrad;
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.clip();

    // 1a. 极克制的环境光空气感微映（始终保持纯白干净基调，仅在右侧暖灯场景轻掠一丝奶油暖白）
    const envTint = ctx.createLinearGradient(0, 0, this.width, 0);
    if (isWarmTown) {
      envTint.addColorStop(0.0, 'rgba(204, 228, 252, 0.12)');
      envTint.addColorStop(0.55, 'rgba(255, 255, 255, 0.02)');
      envTint.addColorStop(1.0, 'rgba(255, 246, 232, 0.14)');
    } else {
      envTint.addColorStop(0.0, 'rgba(198, 226, 252, 0.10)');
      envTint.addColorStop(0.55, 'rgba(255, 255, 255, 0.02)');
      envTint.addColorStop(1.0, 'rgba(240, 248, 255, 0.08)');
    }
    ctx.fillStyle = envTint;
    ctx.fillRect(0, gradTop - 10, this.width, Math.max(24, bodyBottomY - gradTop + 16));

    // 1b. 局部自然起伏坡面柔光体积塑造（纯白迎光面 + 清透浅冰蓝背光坡，彻底消除灰暗脏影）
    const keySign = lighting.keyLightDirX >= 0 ? 1 : -1;
    const stride = 5;
    for (let i = stride; i < this.cols - stride; i += stride) {
      const hL = this.baseHeight[i - stride] + this.extraDepth[i - stride];
      const hR = this.baseHeight[i + stride] + this.extraDepth[i + stride];
      const slope = (hL - hR) / (stride * 2 * this.cellSize);
      if (Math.abs(slope) < 0.042) continue;
      const sx = i * this.cellSize;
      const sy = floorY - (this.baseHeight[i] + this.extraDepth[i]);
      const strength = Math.min(0.32, Math.abs(slope) * 0.48);
      const bandW = stride * this.cellSize + 6;
      const bandH = 14 + Math.min(20, this.extraDepth[i] * 0.5);
      const pg = ctx.createLinearGradient(sx, sy, sx, sy + bandH);
      const facingKey = slope * keySign > 0;
      if (facingKey) {
        pg.addColorStop(0, `rgba(255, 255, 255, ${(strength * 0.78).toFixed(3)})`);
        pg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      } else {
        pg.addColorStop(0, `rgba(166, 202, 238, ${(strength * 0.62).toFixed(3)})`);
        pg.addColorStop(1, 'rgba(166, 202, 238, 0)');
      }
      ctx.fillStyle = pg;
      ctx.fillRect(sx - bandW * 0.5, sy - 1, bandW, bandH);
    }

    // 1c. 蓬松纯白雪枕顶沿软垫高光 + 轻柔淡冰蓝雪腹过渡弧
    ctx.save();
    ctx.beginPath();
    this.traceSmoothSurface(ctx, floorY, 2.5, 1, 0, this.width, useDrapedTaskbarEdge);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.lineWidth = 5.6;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    this.traceSmoothSurface(ctx, floorY, 8.5, 1, 0, this.width, useDrapedTaskbarEdge);
    ctx.strokeStyle = 'rgba(176, 208, 242, 0.22)';
    ctx.lineWidth = 6.0;
    ctx.stroke();
    ctx.restore();

    // 1d. 轻盈细雪粉微质感（克制低透明度 0.14，保持丝绒蓬松雪感的同时彻底保洁白明净）
    if (packedPat) {
      ctx.save();
      ctx.globalAlpha = snowPresence * 0.14;
      ctx.fillStyle = packedPat;
      ctx.fillRect(0, gradTop - 10, this.width, Math.max(24, bodyBottomY - gradTop + 16));
      ctx.restore();
    }

    // 1e. 底部柔和淡冰蓝圆润投影带（赋予厚雪枕立体圆润厚度，绝不发黑浑浊）
    const bottomAoTop = Math.max(gradTop, floorY - 12);
    const bottomAo = ctx.createLinearGradient(0, bottomAoTop, 0, Math.max(bottomAoTop + 6, bodyBottomY));
    bottomAo.addColorStop(0.0, 'rgba(207, 227, 248, 0)');
    bottomAo.addColorStop(0.55, 'rgba(176, 208, 242, 0.22)');
    bottomAo.addColorStop(1.0, 'rgba(148, 188, 232, 0.36)');
    ctx.fillStyle = bottomAo;
    ctx.fillRect(0, bottomAoTop, this.width, Math.max(8, bodyBottomY - bottomAoTop + 4));

    // 1f. 雪块砸落冲击雪雾微光波纹
    for (let i = 0; i < this.impactRipples.length; i++) {
      const rp = this.impactRipples[i];
      const alpha = (1 - rp.life / rp.maxLife) * 0.52;
      const ry = this.getSurfaceY(rp.x) + 3;
      const rg = ctx.createRadialGradient(rp.x, ry, 1, rp.x, ry, rp.radius);
      rg.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
      rg.addColorStop(0.58, `rgba(216, 236, 255, ${alpha * 0.48})`);
      rg.addColorStop(1, 'rgba(207, 227, 248, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.ellipse(rp.x, ry, rp.radius, rp.radius * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 2. 高亮纯白顶沿 + 蓬松柔白雪绒边缘（+ 透明任务栏模式下的柔和冰蓝底缘收口描边）
    ctx.save();
    if (useDrapedTaskbarEdge) {
      traceBodyPath();
      ctx.strokeStyle = 'rgba(158, 196, 236, 0.36)';
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }

    ctx.beginPath();
    this.traceSmoothSurface(ctx, floorY, 0.3, 1, 0, this.width, useDrapedTaskbarEdge);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    ctx.stroke();

    // 沿雪脊分布的确定性纯白蓬松雪绒（自然手堆雪枕轮廓，零闪烁）
    const stepCol = isForegroundOverlay ? 2 : 3;
    for (let i = 1; i < this.cols - 1; i += stepCol) {
      const x = i * this.cellSize;
      const y = this.sampleSurfaceY(i, x, floorY, 0, 1, 0, this.width, useDrapedTaskbarEdge);
      const hHash = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
      const frac = hHash - Math.floor(hHash);
      const puffR = 1.6 + frac * 2.1;
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.82 + frac * 0.16).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(x + (frac - 0.5) * 2.2, y + 0.5, puffR * 1.45, puffR * 0.70, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 3. 细腻冰晶星点微闪
    this.renderSnowCrystalSparkles(ctx, timeSec, floorY);

    ctx.restore();
  }
}
