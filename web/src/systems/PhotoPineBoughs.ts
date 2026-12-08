/**
 * 照片级实拍覆雪欧洲云杉松枝精灵库
 * - 从项目高清实拍透明素材 `layers/ab-fg-pine-left.png`（816×768）精准裁切 4 根形态各异的真实覆雪云杉枝与 1 根竖立树顶主梢
 * - 在离屏 Canvas 上一次性执行像素级去青调暖与 4 档定向光照重烘焙：
 *   - `back`：背面深暗影松枝（衬托立体厚度）
 *   - `cool-left`：左侧背向老城商铺、承接深蓝冬夜天光的清冷松枝
 *   - `front`：正面向镜头、自然深欧洲云杉绿与暖白积雪
 *   - `warm-right`：右侧迎向老城商铺与暖金街灯、针叶与积雪沐浴暖琥珀光泽的松枝
 * - 同时兼容 `'warm-town'`（样例一中世纪老城雪街）与 `'cool-aurora'`（极夜极光山谷）两套全局色温
 * - 在无 DOM / 图片加载中的状态下自动安全返回 null，由调用方无缝回退至程序化厚涂云杉枝
 */

export type PhotoPineShade = 'back' | 'cool-left' | 'front' | 'warm-right';
export type PhotoPineToneMode = 'warm-town' | 'cool-aurora';

export interface PhotoPineCropSpec {
  id: string;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** 枝根锚点（归一化 0..1，位于左侧偏中，枝梢向右自然舒展） */
  pivotX: number;
  pivotY: number;
  /** 左侧裁切口柔和羽化宽度占比 */
  leftFeather: number;
  /** 左上角连枝柔和裁切角（避免带入原图主干竖枝） */
  topLeftCut: number;
  /** 顶部羽化占比（防止裁切框切穿上方相邻雪团留下直切边） */
  topFeather: number;
  /** 右侧羽化占比 */
  rightFeather: number;
  /** 底部羽化占比 */
  bottomFeather: number;
}

export interface PhotoPineSprite {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  pivotX: number;
  pivotY: number;
}

/**
 * 经像素级 alpha/亮度热图核定的 4 根高清实拍覆雪云杉枝裁切规格（源图 816×768）
 * 严格避开源图底部 y>678 的白雾渐隐区，并对非透明接壤边施加柔和羽化，杜绝任何矩形硬切块！
 */
export const PHOTO_PINE_CROPS: readonly PhotoPineCropSpec[] = [
  // 0: 顶部横展覆雪大枝（三面纯透明背景自然包裹，雪枕饱满，枝梢精致清秀）
  {
    id: 'top-horizontal',
    sx: 336,
    sy: 16,
    sw: 416,
    sh: 192,
    pivotX: 0.10,
    pivotY: 0.36,
    leftFeather: 0.24,
    topLeftCut: 0.16,
    topFeather: 0.10,
    rightFeather: 0.04,
    bottomFeather: 0.10,
  },
  // 1: 中上斜展覆雪枝（层次丰满立体、针叶根根清晰，避开上方连枝与下方雪块）
  {
    id: 'mid-angled',
    sx: 198,
    sy: 274,
    sw: 316,
    sh: 184,
    pivotX: 0.12,
    pivotY: 0.32,
    leftFeather: 0.28,
    topLeftCut: 0.30,
    topFeather: 0.16,
    rightFeather: 0.06,
    bottomFeather: 0.20,
  },
  // 2: 右下舒展大裙枝（严格停在 y=676 远离源图底白雾！长雪枕与锐利下垂松针绝美）
  {
    id: 'lower-wide',
    sx: 392,
    sy: 518,
    sw: 422,
    sh: 158,
    pivotX: 0.10,
    pivotY: 0.38,
    leftFeather: 0.26,
    topLeftCut: 0.20,
    topFeather: 0.16,
    rightFeather: 0.04,
    bottomFeather: 0.22,
  },
  // 3: 顶部修长覆雪俏枝梢（近乎全透明背景独立枝段，适合中上层精致层叠，零方块切边！）
  {
    id: 'upper-slender',
    sx: 426,
    sy: 22,
    sw: 328,
    sh: 178,
    pivotX: 0.10,
    pivotY: 0.40,
    leftFeather: 0.26,
    topLeftCut: 0.14,
    topFeather: 0.10,
    rightFeather: 0.04,
    bottomFeather: 0.12,
  },
];

/** 树顶主梢（Leader Spire）实拍裁切规格：精准裁取最纤秀的顶枝针叶尖段（避开右侧空白与下方挂枝） */
export const PHOTO_PINE_SPIRE_CROP: PhotoPineCropSpec = {
  id: 'leader-spire',
  sx: 492,
  sy: 24,
  sw: 234,
  sh: 128,
  pivotX: 0.10,
  pivotY: 0.50,
  leftFeather: 0.26,
  topLeftCut: 0.08,
  topFeather: 0.08,
  rightFeather: 0.03,
  bottomFeather: 0.14,
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * 纯函数：对单个实拍松枝 RGBA 像素执行去青蓝与定向场景光照重调色
 * - 精准区分“针叶 / 覆雪 / 原图微暖灯点”三类像素，避免雪被染绿或松针偏黄
 */
export function recolorPinePixel(
  r: number,
  g: number,
  b: number,
  a: number,
  toneMode: PhotoPineToneMode,
  shade: PhotoPineShade
): [number, number, number, number] {
  if (a <= 2) return [0, 0, 0, 0];

  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  // 原图局部微暖灯芯（高红低蓝）
  const warmDot = clamp01((r - b - 22) / 52) * clamp01((lum - 120) / 70);
  // 积雪与白霜掩码（高亮且偏白/青白，非暖灯点）
  const snowRaw = clamp01((lum - 118) / 74) * clamp01((b - 92) / 68) * (1 - warmDot);
  const snowMask = snowRaw * snowRaw * (3 - 2 * snowRaw);

  // 1. 针叶去青蓝 -> 还原纯正深欧洲挪威云杉绿（G 主导，显著压低过盛的青蓝通道）
  const pineR = r * 0.72 + g * 0.12;
  const pineG = g * 0.94 + r * 0.08;
  const pineB = toneMode === 'warm-town' ? b * 0.42 + g * 0.12 : b * 0.64 + g * 0.14;

  // 2. 积雪基底亮度还原（去青灰，提纯雪面质感）
  const snowBase = Math.min(255, lum * 1.12 + 12);

  // 3. 按场景色温与 3D 朝向施加定向光照倍率
  let pRMult = 0.80;
  let pGMult = 0.90;
  let pBMult = 0.74;
  let sRMult = 0.92;
  let sGMult = 0.88;
  let sBMult = 0.84;
  let warmRimAddR = 0;
  let warmRimAddG = 0;

  if (toneMode === 'warm-town') {
    // 严格对齐样例一老城左侧原图实拍冷杉的冬夜深沉墨松绿影调，绝不发荧光亮绿！
    if (shade === 'back') {
      pRMult = 0.24;
      pGMult = 0.28;
      pBMult = 0.30;
      sRMult = 0.38;
      sGMult = 0.37;
      sBMult = 0.44;
    } else if (shade === 'cool-left') {
      pRMult = 0.44;
      pGMult = 0.54;
      pBMult = 0.58;
      sRMult = 0.66;
      sGMult = 0.67;
      sBMult = 0.75;
    } else if (shade === 'front') {
      pRMult = 0.60;
      pGMult = 0.68;
      pBMult = 0.54;
      sRMult = 0.84;
      sGMult = 0.80;
      sBMult = 0.74;
      warmRimAddR = 5;
      warmRimAddG = 2;
    } else {
      // warm-right：迎向样例一右侧商铺橱窗与暖金街灯（深松绿镶暖金边！）
      pRMult = 0.86;
      pGMult = 0.78;
      pBMult = 0.50;
      sRMult = 0.96;
      sGMult = 0.87;
      sBMult = 0.70;
      warmRimAddR = 14;
      warmRimAddG = 7;
    }
  } else {
    // cool-aurora：极夜琉璃山谷冷月极光受光
    if (shade === 'back') {
      pRMult = 0.28;
      pGMult = 0.38;
      pBMult = 0.48;
      sRMult = 0.40;
      sGMult = 0.48;
      sBMult = 0.60;
    } else if (shade === 'cool-left') {
      pRMult = 0.62;
      pGMult = 0.82;
      pBMult = 0.94;
      sRMult = 0.78;
      sGMult = 0.86;
      sBMult = 0.96;
    } else if (shade === 'front') {
      pRMult = 0.76;
      pGMult = 0.94;
      pBMult = 0.92;
      sRMult = 0.90;
      sGMult = 0.94;
      sBMult = 0.98;
    } else {
      pRMult = 0.92;
      pGMult = 0.98;
      pBMult = 0.86;
      sRMult = 0.98;
      sGMult = 0.96;
      sBMult = 0.92;
      warmRimAddR = 8;
      warmRimAddG = 5;
    }
  }

  let outR = pineR * pRMult * (1 - snowMask) + snowBase * sRMult * snowMask + warmRimAddR * (1 - snowMask * 0.4);
  let outG = pineG * pGMult * (1 - snowMask) + snowBase * sGMult * snowMask + warmRimAddG * (1 - snowMask * 0.4);
  let outB = pineB * pBMult * (1 - snowMask) + snowBase * sBMult * snowMask;

  // 原图携带的细微暖星灯点仅做温和压暗融合，避免在暗面显得突兀
  if (warmDot > 0.01) {
    const dotGain = shade === 'back' ? 0.45 : 0.82;
    outR = outR * (1 - warmDot) + Math.min(255, r * 1.04 * dotGain) * warmDot;
    outG = outG * (1 - warmDot) + Math.min(255, g * 0.96 * dotGain) * warmDot;
    outB = outB * (1 - warmDot) + Math.min(255, b * 0.72 * dotGain) * warmDot;
  }

  return [
    Math.max(0, Math.min(255, Math.round(outR))),
    Math.max(0, Math.min(255, Math.round(outG))),
    Math.max(0, Math.min(255, Math.round(outB))),
    a,
  ];
}

/** 计算指定裁切规格内归一化坐标 (u, v) ∈ [0,1]² 的四边平滑羽化 alpha 倍率（彻底杜绝矩形裁切硬边！） */
export function computeCropFeatherAlpha(u: number, v: number, spec: PhotoPineCropSpec): number {
  let mask = 1;
  if (spec.leftFeather > 0 && u < spec.leftFeather) {
    mask *= smoothstep(0.0, spec.leftFeather, u);
  }
  if (spec.topLeftCut > 0 && u < spec.topLeftCut * 1.55 && v < spec.topLeftCut * 1.45) {
    const diag = u / Math.max(0.01, spec.topLeftCut * 1.32) + v / Math.max(0.01, spec.topLeftCut * 1.18);
    mask *= smoothstep(0.36, 1.15, diag);
  }
  if (spec.topFeather > 0 && v < spec.topFeather) {
    mask *= smoothstep(0.0, spec.topFeather, v);
  }
  if (spec.rightFeather > 0 && u > 1 - spec.rightFeather) {
    mask *= smoothstep(1.0, 1.0 - spec.rightFeather, u);
  }
  if (spec.bottomFeather > 0 && v > 1 - spec.bottomFeather) {
    mask *= smoothstep(1.0, 1.0 - spec.bottomFeather, v);
  }
  // 额外保护左下半圆角，防止下方相邻枝条雪团切口残留白块
  if (u < 0.34 && v > 0.72) {
    const diagBL = u / 0.34 + (1 - v) / 0.28;
    mask *= smoothstep(0.32, 1.12, diagBL);
  }
  return clamp01(mask);
}

class PhotoPineBoughBank {
  private sourceImg: HTMLImageElement | null = null;
  private loading = false;
  private loadFailed = false;
  private ready = false;
  private cache = new Map<string, PhotoPineSprite>();

  private ensureSourceLoaded(): boolean {
    if (this.ready && this.sourceImg) return true;
    if (this.loadFailed || typeof Image === 'undefined' || typeof document === 'undefined') {
      return false;
    }
    if (!this.loading) {
      this.loading = true;
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          this.sourceImg = img;
          this.ready = true;
        } else {
          this.loadFailed = true;
        }
      };
      img.onerror = () => {
        this.loadFailed = true;
      };
      img.src = 'layers/ab-fg-pine-left.png';
    }
    return false;
  }

  public isReady(): boolean {
    return this.ensureSourceLoaded();
  }

  /** 获取烘焙好的高清实拍云杉枝扇（按色温模式 × 4 档朝向光照 × 4 种枝形缓存） */
  public getBoughSprite(
    toneMode: PhotoPineToneMode,
    shade: PhotoPineShade,
    variant: number
  ): PhotoPineSprite | null {
    if (!this.ensureSourceLoaded() || !this.sourceImg) return null;
    const safeVariant = ((variant % PHOTO_PINE_CROPS.length) + PHOTO_PINE_CROPS.length) % PHOTO_PINE_CROPS.length;
    const key = `bough|${toneMode}|${shade}|${safeVariant}`;
    const cached = this.cache.get(key);
    if (cached) return cached;

    const spec = PHOTO_PINE_CROPS[safeVariant];
    const sprite = this.bakeCroppedBough(this.sourceImg, spec, toneMode, shade, false);
    if (sprite) {
      this.cache.set(key, sprite);
    }
    return sprite;
  }

  /** 获取烘焙好的竖立实拍云杉顶梢（Spruce Leader Spire：左右定向受光侧梢 + 居中尖挺主针梢！） */
  public getSpireSprite(toneMode: PhotoPineToneMode): PhotoPineSprite | null {
    if (!this.ensureSourceLoaded() || !this.sourceImg) return null;
    const key = `spire|${toneMode}`;
    const cached = this.cache.get(key);
    if (cached) return cached;

    const rawFront = this.bakeCroppedBough(this.sourceImg, PHOTO_PINE_SPIRE_CROP, toneMode, 'front', true);
    const rawCool = this.bakeCroppedBough(this.sourceImg, PHOTO_PINE_SPIRE_CROP, toneMode, 'cool-left', true);
    const rawWarm = this.bakeCroppedBough(this.sourceImg, PHOTO_PINE_SPIRE_CROP, toneMode, 'warm-right', true);
    if (!rawFront || !rawCool || !rawWarm) return null;

    // 合成自然对称且带左右定向光照的真实欧洲云杉主梢（中心针尖精确落于顶中轴，底部自然收拢融入冠顶枝轮）
    const outW = 144;
    const outH = 224;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) {
      ctx.imageSmoothingQuality = 'high';
    }

    // 1. 下层一对斜上抱合副梢（左承冷夜空光、右迎老城暖商铺光）
    ctx.save();
    ctx.translate(outW * 0.5 + 3, outH * 0.88);
    ctx.scale(-1, 1);
    ctx.rotate(-Math.PI * 0.365);
    ctx.drawImage(rawCool.canvas, -10, -28, 118, 56);
    ctx.restore();

    ctx.save();
    ctx.translate(outW * 0.5 - 3, outH * 0.88);
    ctx.rotate(-Math.PI * 0.365);
    ctx.drawImage(rawWarm.canvas, -10, -28, 118, 56);
    ctx.restore();

    // 2. 中上部一对更纤细紧收的护梢嫩枝，形成流畅无台阶的尖锥过渡
    ctx.save();
    ctx.translate(outW * 0.5 + 2, outH * 0.67);
    ctx.scale(-1, 1);
    ctx.rotate(-Math.PI * 0.408);
    ctx.drawImage(rawCool.canvas, -8, -21, 90, 42);
    ctx.restore();

    ctx.save();
    ctx.translate(outW * 0.5 - 2, outH * 0.67);
    ctx.rotate(-Math.PI * 0.408);
    ctx.drawImage(rawWarm.canvas, -8, -21, 90, 42);
    ctx.restore();

    // 3. 居中竖立实拍主梢（按源枝自然上翘弧度逆时针旋转 -80.3°，让针尖笔直居中直指苍穹！）
    ctx.save();
    ctx.translate(outW * 0.5 + 1, outH * 0.82);
    ctx.rotate(-Math.PI * 0.446);
    ctx.drawImage(rawFront.canvas, -14, -27, 184, 52);
    ctx.restore();

    // 轻微叠加右侧迎暖针梢细高光，使主梢在有/无顶星状态下都立体通透
    ctx.save();
    ctx.globalAlpha = 0.42;
    ctx.translate(outW * 0.5 + 2, outH * 0.80);
    ctx.rotate(-Math.PI * 0.442);
    ctx.drawImage(rawWarm.canvas, -12, -24, 174, 46);
    ctx.restore();

    const spire: PhotoPineSprite = {
      canvas,
      width: outW,
      height: outH,
      pivotX: 0.5,
      pivotY: 0.88,
    };
    this.cache.set(key, spire);
    return spire;
  }

  private bakeCroppedBough(
    img: HTMLImageElement,
    spec: PhotoPineCropSpec,
    toneMode: PhotoPineToneMode,
    shade: PhotoPineShade,
    skipSelfShadow: boolean
  ): PhotoPineSprite | null {
    if (typeof document === 'undefined') return null;

    // 统一烘焙至适中高清分辨率（宽约 248px，既保有纤毫毕现的实拍松针锐度又极其轻量）
    const targetW = 248;
    const targetH = Math.max(96, Math.round((spec.sh / Math.max(1, spec.sw)) * targetW));

    const work = document.createElement('canvas');
    work.width = targetW;
    work.height = targetH;
    const wctx = work.getContext('2d');
    if (!wctx) return null;

    wctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in wctx) {
      wctx.imageSmoothingQuality = 'high';
    }
    wctx.drawImage(img, spec.sx, spec.sy, spec.sw, spec.sh, 0, 0, targetW, targetH);

    // 像素级去青调暖 + 定向光照 + 柔和羽化切口
    try {
      const imgData = wctx.getImageData(0, 0, targetW, targetH);
      const data = imgData.data;
      for (let y = 0; y < targetH; y++) {
        const v = y / Math.max(1, targetH - 1);
        for (let x = 0; x < targetW; x++) {
          const u = x / Math.max(1, targetW - 1);
          const idx = (y * targetW + x) * 4;
          const origA = data[idx + 3];
          if (origA <= 2) continue;

          const feather = computeCropFeatherAlpha(u, v, spec);
          const newA = Math.round(origA * feather);
          if (newA <= 2) {
            data[idx + 3] = 0;
            continue;
          }
          const [nr, ng, nb, na] = recolorPinePixel(
            data[idx],
            data[idx + 1],
            data[idx + 2],
            newA,
            toneMode,
            shade
          );
          data[idx] = nr;
          data[idx + 1] = ng;
          data[idx + 2] = nb;
          data[idx + 3] = na;
        }
      }
      wctx.putImageData(imgData, 0, 0);
    } catch {
      // 安全降级：保留原图绘制
    }

    // 最终合成画布：在实拍枝下方轻微烘入柔和自遮挡暗影托底，使层叠枝轮拥有真实纵深感！
    const padBottom = skipSelfShadow ? 0 : 14;
    const out = document.createElement('canvas');
    out.width = targetW;
    out.height = targetH + padBottom;
    const octx = out.getContext('2d');
    if (!octx) return null;

    if (!skipSelfShadow) {
      octx.save();
      const aoAlpha = shade === 'back' ? 0.34 : 0.28;
      const aoGrad = octx.createRadialGradient(
        targetW * 0.46,
        targetH * 0.62,
        targetW * 0.08,
        targetW * 0.48,
        targetH * 0.64,
        targetW * 0.48
      );
      aoGrad.addColorStop(0, `rgba(4, 10, 8, ${aoAlpha})`);
      aoGrad.addColorStop(0.65, `rgba(4, 10, 8, ${(aoAlpha * 0.38).toFixed(3)})`);
      aoGrad.addColorStop(1, 'rgba(4, 10, 8, 0)');
      octx.fillStyle = aoGrad;
      octx.beginPath();
      octx.ellipse(targetW * 0.48, targetH * 0.66, targetW * 0.46, targetH * 0.30, 0.06, 0, Math.PI * 2);
      octx.fill();
      octx.restore();
    }

    octx.drawImage(work, 0, 0);

    return {
      canvas: out,
      width: out.width,
      height: out.height,
      pivotX: spec.pivotX,
      pivotY: (spec.pivotY * targetH) / out.height,
    };
  }
}

let sharedPhotoPineBank: PhotoPineBoughBank | null = null;

export function getSharedPhotoPineBank(): PhotoPineBoughBank {
  if (!sharedPhotoPineBank) {
    sharedPhotoPineBank = new PhotoPineBoughBank();
  }
  return sharedPhotoPineBank;
}
