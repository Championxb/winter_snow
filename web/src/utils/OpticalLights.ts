/**
 * 物理级光学灯光（加色辉光 / 镜头十字衍射星芒 / 大光圈散景）与写实雪粒微纹理工具
 * 通过离屏缓存纹理 + Canvas `lighter` 加色混合，彻底告别生硬的扁平圆点彩灯与塑料白块雪层。
 */

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

const glowSpriteCache = new Map<string, HTMLCanvasElement>();
let bokehSpriteCache: HTMLCanvasElement | null = null;
let softFlakeSpriteCache: HTMLCanvasElement | null = null;
let mistCloudSpriteCache: HTMLCanvasElement | null = null;
let snowGrainCanvasCache: HTMLCanvasElement | null = null;

export function parseHexRgb(hex: string): RgbColor {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return { r: isNaN(r) ? 255 : r, g: isNaN(g) ? 215 : g, b: isNaN(b) ? 140 : b };
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return { r: isNaN(r) ? 255 : r, g: isNaN(g) ? 215 : g, b: isNaN(b) ? 140 : b };
  }
  return { r: 255, g: 215, b: 140 };
}

/**
 * 获取预渲染离屏光学辉光纹理（遵循平方反比光学衰减曲线 + 可选镜头微星芒）
 */
export function getOpticalGlowSprite(colorHex: string, withStarFlare = false): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = `${colorHex.toLowerCase()}|${withStarFlare ? '1' : '0'}`;
  const existing = glowSpriteCache.get(key);
  if (existing) return existing;

  const size = 128;
  const half = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const { r, g, b } = parseHexRgb(colorHex);
  // 白炽高温核心偏暖白，色相越往外越饱和柔和
  const coreR = Math.min(255, Math.round(r * 0.25 + 255 * 0.75));
  const coreG = Math.min(255, Math.round(g * 0.25 + 250 * 0.75));
  const coreB = Math.min(255, Math.round(b * 0.25 + 232 * 0.75));

  // 1. 平方反比物理径向衰减光晕（消除生硬圆形边界）
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, `rgba(${coreR}, ${coreG}, ${coreB}, 1.0)`);
  grad.addColorStop(0.09, `rgba(${coreR}, ${coreG}, ${coreB}, 0.94)`);
  grad.addColorStop(0.2, `rgba(${r}, ${g}, ${b}, 0.68)`);
  grad.addColorStop(0.38, `rgba(${r}, ${g}, ${b}, 0.28)`);
  grad.addColorStop(0.64, `rgba(${r}, ${g}, ${b}, 0.085)`);
  grad.addColorStop(0.84, `rgba(${r}, ${g}, ${b}, 0.022)`);
  grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0.0)`);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // 2. 真实相机镜头小光圈微弱十字衍射星芒
  if (withStarFlare) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(half, half);

    const drawSpike = (angle: number, len: number, width: number, alpha: number) => {
      ctx.save();
      ctx.rotate(angle);
      const sg = ctx.createLinearGradient(-len, 0, len, 0);
      sg.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
      sg.addColorStop(0.35, `rgba(${r}, ${g}, ${b}, ${alpha * 0.26})`);
      sg.addColorStop(0.5, `rgba(255, 252, 240, ${alpha})`);
      sg.addColorStop(0.65, `rgba(${r}, ${g}, ${b}, ${alpha * 0.26})`);
      sg.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.ellipse(0, 0, len, width, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    // 主十字星芒 + 极淡 45° 斜芒
    drawSpike(0, half * 0.92, 1.5, 0.55);
    drawSpike(Math.PI * 0.5, half * 0.92, 1.5, 0.55);
    drawSpike(Math.PI * 0.25, half * 0.45, 1.1, 0.22);
    drawSpike(-Math.PI * 0.25, half * 0.45, 1.1, 0.22);

    ctx.restore();
  }

  // 防止缓存无限增长
  if (glowSpriteCache.size > 96) {
    const firstKey = glowSpriteCache.keys().next().value;
    if (firstKey) glowSpriteCache.delete(firstKey);
  }
  glowSpriteCache.set(key, canvas);
  return canvas;
}

/**
 * 在画布上绘制一颗物理加色光学辉光灯珠（需在外部或内部启用 lighter 混合）
 */
export function drawOpticalGlow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  glowRadius: number,
  colorHex: string,
  intensity = 1,
  withStarFlare = false
): void {
  if (intensity <= 0.02 || glowRadius <= 0.5) return;
  const sprite = getOpticalGlowSprite(colorHex, withStarFlare);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = Math.max(0, Math.min(1, intensity));
  if (sprite) {
    const d = glowRadius * 2;
    ctx.drawImage(sprite, x - glowRadius, y - glowRadius, d, d);
  } else {
    const { r, g, b } = parseHexRgb(colorHex);
    const grad = ctx.createRadialGradient(x, y, 0, x, y, glowRadius);
    grad.addColorStop(0, `rgba(255, 250, 236, 0.95)`);
    grad.addColorStop(0.25, `rgba(${r}, ${g}, ${b}, 0.55)`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, glowRadius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 预渲染近镜头大光圈失焦散景雪花（Optical Lens Bokeh Circle）
 * 具有真实镜头散景外沿略亮、内部柔和半透的物理边缘特征
 */
export function getBokehSnowSprite(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (bokehSpriteCache) return bokehSpriteCache;

  const size = 64;
  const half = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(244, 249, 255, 0.34)');
  grad.addColorStop(0.56, 'rgba(235, 245, 255, 0.30)');
  grad.addColorStop(0.76, 'rgba(255, 255, 255, 0.44)'); // 轻微球差散景亮环
  grad.addColorStop(0.90, 'rgba(225, 240, 255, 0.14)');
  grad.addColorStop(1.0, 'rgba(215, 235, 255, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  bokehSpriteCache = canvas;
  return canvas;
}

/**
 * 预渲染自然柔焦飘雪微粒（模拟相机实拍夜雪的轻微运动柔边）
 */
export function getSoftFlakeSprite(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (softFlakeSpriteCache) return softFlakeSpriteCache;

  const size = 32;
  const half = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.32, 'rgba(242, 248, 255, 0.85)');
  grad.addColorStop(0.68, 'rgba(220, 236, 255, 0.24)');
  grad.addColorStop(1.0, 'rgba(205, 226, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  softFlakeSpriteCache = canvas;
  return canvas;
}

/**
 * 预渲染柔和山谷夜雾云团纹理（用于街道深处流动空气透视雾气）
 */
export function getMistCloudSprite(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (mistCloudSpriteCache) return mistCloudSpriteCache;

  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const blobs = [
    { x: 0.5, y: 0.52, rx: 0.44, ry: 0.42, a: 0.24 },
    { x: 0.34, y: 0.56, rx: 0.3, ry: 0.34, a: 0.18 },
    { x: 0.68, y: 0.54, rx: 0.3, ry: 0.32, a: 0.17 },
    { x: 0.52, y: 0.38, rx: 0.26, ry: 0.26, a: 0.14 },
  ];

  for (const b of blobs) {
    ctx.save();
    ctx.translate(b.x * w, b.y * h);
    ctx.scale(1, b.ry / b.rx);
    const r = b.rx * w;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, `rgba(176, 202, 236, ${b.a})`);
    g.addColorStop(0.55, `rgba(148, 178, 218, ${b.a * 0.4})`);
    g.addColorStop(1, 'rgba(130, 160, 205, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  mistCloudSpriteCache = canvas;
  return canvas;
}

/**
 * 获取可无缝平铺的真实雪粒微噪点质感画布（叠加在底雪、窗口雪帽、雪球上消除塑料感）
 */
export function getSnowGrainCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (snowGrainCanvasCache) return snowGrainCanvasCache;

  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 确定性伪随机，避免每次加载质感跳变
  let seed = 133791;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // 微弱冷蓝雪粒凹影与暖白细晶高光
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.5 + rand() * 1.3;
    const isLight = rand() > 0.56;
    ctx.fillStyle = isLight
      ? `rgba(255, 255, 255, ${0.14 + rand() * 0.22})`
      : `rgba(82, 114, 158, ${0.06 + rand() * 0.11})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  snowGrainCanvasCache = canvas;
  return canvas;
}

/** 共享的场景平滑视差状态（供 BackgroundRenderer 写入、3D 立体圣诞树系统无侵入读取实现真实 3D 视角偏航转动） */
export interface SharedSceneParallax {
  parallaxX: number;
  parallaxY: number;
  normX: number; // [-1, 1] 归一化水平视角偏航
  normY: number; // [-1, 1] 归一化垂直视角俯仰
}

const sharedParallax: SharedSceneParallax = {
  parallaxX: 0,
  parallaxY: 0,
  normX: 0,
  normY: 0,
};

export function setSharedSceneParallax(
  parallaxX: number,
  parallaxY: number,
  normX: number,
  normY: number
): void {
  sharedParallax.parallaxX = parallaxX;
  sharedParallax.parallaxY = parallaxY;
  sharedParallax.normX = Math.max(-1, Math.min(1, normX));
  sharedParallax.normY = Math.max(-1, Math.min(1, normY));
}

export function getSharedSceneParallax(): Readonly<SharedSceneParallax> {
  return sharedParallax;
}

let warmCloudSpriteCache: HTMLCanvasElement | null = null;
let nightCloudSpriteCache: HTMLCanvasElement | null = null;
let fgCrystalFlakeCache: HTMLCanvasElement | null = null;

/**
 * 预渲染体积暖冬晚霞/微光云团纹理（用于 Layer 0 远空缓慢飘移的体积暖光云层）
 */
export function getWarmCloudSprite(warmTint = true): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (warmTint && warmCloudSpriteCache) return warmCloudSpriteCache;
  if (!warmTint && nightCloudSpriteCache) return nightCloudSpriteCache;

  const w = 360;
  const h = 150;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const puffs = [
    { x: 0.24, y: 0.58, rx: 0.20, ry: 0.30, a: 0.42 },
    { x: 0.42, y: 0.46, rx: 0.26, ry: 0.38, a: 0.55 },
    { x: 0.62, y: 0.50, rx: 0.24, ry: 0.36, a: 0.50 },
    { x: 0.78, y: 0.60, rx: 0.19, ry: 0.28, a: 0.36 },
    { x: 0.52, y: 0.62, rx: 0.34, ry: 0.26, a: 0.44 },
  ];

  for (const p of puffs) {
    ctx.save();
    ctx.translate(p.x * w, p.y * h);
    ctx.scale(1, (p.ry * h) / (p.rx * w));
    const r = p.rx * w;
    const g = ctx.createRadialGradient(0, -r * 0.18, r * 0.05, 0, 0, r);
    if (warmTint) {
      g.addColorStop(0, `rgba(255, 224, 158, ${p.a})`);
      g.addColorStop(0.45, `rgba(232, 162, 108, ${p.a * 0.52})`);
      g.addColorStop(0.78, `rgba(118, 96, 134, ${p.a * 0.18})`);
      g.addColorStop(1, 'rgba(72, 68, 104, 0)');
    } else {
      g.addColorStop(0, `rgba(170, 206, 245, ${p.a * 0.55})`);
      g.addColorStop(0.5, `rgba(98, 138, 192, ${p.a * 0.28})`);
      g.addColorStop(1, 'rgba(42, 68, 114, 0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (warmTint) {
    warmCloudSpriteCache = canvas;
  } else {
    nightCloudSpriteCache = canvas;
  }
  return canvas;
}

/**
 * 预渲染近镜头柔和景深大雪花精灵（兼具柔光外晕与精致六瓣微冰晶轮廓，供 Layer 6 前景景深大雪花）
 */
export function getForegroundSnowflakeSprite(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (fgCrystalFlakeCache) return fgCrystalFlakeCache;

  const size = 96;
  const half = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 外层柔和散景光晕
  const halo = ctx.createRadialGradient(half, half, 0, half, half, half);
  halo.addColorStop(0, 'rgba(255, 252, 244, 0.52)');
  halo.addColorStop(0.42, 'rgba(224, 240, 255, 0.28)');
  halo.addColorStop(0.76, 'rgba(206, 232, 255, 0.14)');
  halo.addColorStop(1, 'rgba(190, 220, 255, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // 轻微失焦的六角星雪晶核心
  ctx.save();
  ctx.translate(half, half);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((Math.PI / 3) * i);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -half * 0.58);
    ctx.stroke();

    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -half * 0.28);
    ctx.lineTo(-half * 0.14, -half * 0.42);
    ctx.moveTo(0, -half * 0.28);
    ctx.lineTo(half * 0.14, -half * 0.42);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  fgCrystalFlakeCache = canvas;
  return canvas;
}

/**
 * 共享场景全局光照环境（用于背景实景小镇与顶层用户装饰圣诞树/雪人/彩灯/雪地双向光影呼应）
 */
export interface SceneLightingProfile {
  /** 'photoreal-warm-town' = 样例一写实暖灯中世纪雪街；'cool-aurora-valley' = 极夜冷蓝山谷 */
  mode: 'photoreal-warm-town' | 'cool-aurora-valley';
  /** 主暖光源水平方向 [-1=左, +1=右]；样例一右侧商铺灯火明亮故约 +0.72 */
  keyLightDirX: number;
  /** 暖金钨丝街灯与橱窗综合照度 [0.25..1.25] */
  warmLightIntensity: number;
  /** 实时微幅烛光/街灯脉动因子 [0.88..1.14] */
  liveFlicker: number;
  /** 用户在顶层放置的圣诞树、彩灯等带来的额外节日暖光加成 [0..1] */
  userWarmthBoost: number;
  /** 暗部雪影基调 RGB（样例一为自然微紫冷灰，非青绿卡通色） */
  shadowTintRgb: [number, number, number];
  /** 暖光高光基调 RGB */
  warmTintRgb: [number, number, number];
}

const sharedLighting: SceneLightingProfile = {
  mode: 'photoreal-warm-town',
  keyLightDirX: 0.72,
  warmLightIntensity: 1.0,
  liveFlicker: 1.0,
  userWarmthBoost: 0,
  shadowTintRgb: [72, 74, 108],
  warmTintRgb: [255, 214, 152],
};

export function setSharedSceneLighting(patch: Partial<SceneLightingProfile>): void {
  if (patch.mode !== undefined) sharedLighting.mode = patch.mode;
  if (patch.keyLightDirX !== undefined) {
    sharedLighting.keyLightDirX = Math.max(-1, Math.min(1, patch.keyLightDirX));
  }
  if (patch.warmLightIntensity !== undefined) {
    sharedLighting.warmLightIntensity = Math.max(0.2, Math.min(1.4, patch.warmLightIntensity));
  }
  if (patch.liveFlicker !== undefined) {
    sharedLighting.liveFlicker = Math.max(0.75, Math.min(1.25, patch.liveFlicker));
  }
  if (patch.userWarmthBoost !== undefined) {
    sharedLighting.userWarmthBoost = Math.max(0, Math.min(1, patch.userWarmthBoost));
  }
  if (patch.shadowTintRgb) sharedLighting.shadowTintRgb = patch.shadowTintRgb;
  if (patch.warmTintRgb) sharedLighting.warmTintRgb = patch.warmTintRgb;
}

export function getSharedSceneLighting(): Readonly<SceneLightingProfile> {
  return sharedLighting;
}
