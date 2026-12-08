/**
 * 离屏烘焙高精写实触觉材质纹理库（零外部网络依赖、2× HiDPI 清晰、单测无 DOM 环境安全降级）
 * - PackedSnowGrain：手揉压实粗雪粒、多孔暗凹坑与微冰晶反光，彻底消除雪人“光滑塑料球”观感
 * - KnitWool：手工粗棒针 V 形毛线编织纹，赋予围巾、针织帽、圣诞长袜温暖毛绒织物触感
 * - WeatheredBark：风化枯木树皮纵裂肌理与附着微霜，赋予雪人树枝手臂真实木质感
 * - BrushedBrass：拉丝古董黄铜微纹，赋予圣诞铃铛与金属挂扣细腻质感
 */

function createSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let packedSnowCanvas: HTMLCanvasElement | null = null;
let knitWoolCanvas: HTMLCanvasElement | null = null;
let weatheredBarkCanvas: HTMLCanvasElement | null = null;
let brushedBrassCanvas: HTMLCanvasElement | null = null;

/** 生成手揉压实粗雪粒与冰晶凹凸纹理离屏瓦片 (96×96) */
export function getPackedSnowGrainCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (packedSnowCanvas) return packedSnowCanvas;

  const size = 96;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const rand = createSeededRand(202601);

  // 1. 柔和手压凹凸大颗粒雪块暗影斑（塑造手搓雪球特有的微起伏坑洼）
  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 3.2 + rand() * 5.8;
    const isShadow = rand() > 0.42;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const px = x + ox * size;
        const py = y + oy * size;
        if (px < -r || px > size + r || py < -r || py > size + r) continue;
        const g = ctx.createRadialGradient(px, py, 0.3, px, py, r);
        if (isShadow) {
          g.addColorStop(0, 'rgba(72, 92, 128, 0.24)');
          g.addColorStop(0.65, 'rgba(84, 104, 138, 0.09)');
          g.addColorStop(1, 'rgba(84, 104, 138, 0)');
        } else {
          g.addColorStop(0, 'rgba(255, 254, 248, 0.34)');
          g.addColorStop(0.6, 'rgba(255, 250, 240, 0.12)');
          g.addColorStop(1, 'rgba(255, 250, 240, 0)');
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 2. 密实粗雪渣多孔颗粒（冷灰暗坑 + 紧邻受光白雪粒形成真实浮雕凹凸感）
  for (let i = 0; i < 340; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 0.65 + rand() * 1.45;
    // 暗凹点（偏右下阴影）
    ctx.fillStyle = `rgba(68, 86, 122, ${(0.12 + rand() * 0.18).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x + 0.55, y + 0.65, rad, 0, Math.PI * 2);
    ctx.fill();
    // 紧邻左上亮粒
    ctx.fillStyle = `rgba(255, 253, 246, ${(0.22 + rand() * 0.28).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, rad * 0.78, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2b. 压实雪堆特有的极细微横向层压暗纹（增强底层积雪厚重堆叠感，无缝平铺）
  ctx.lineCap = 'round';
  for (let i = 0; i < 18; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 8 + rand() * 14;
    const dy = (rand() - 0.5) * 2.2;
    ctx.strokeStyle =
      rand() > 0.45
        ? `rgba(64, 82, 118, ${(0.09 + rand() * 0.1).toFixed(3)})`
        : `rgba(255, 252, 244, ${(0.12 + rand() * 0.12).toFixed(3)})`;
    ctx.lineWidth = 0.85 + rand() * 0.9;
    for (let ox = -1; ox <= 1; ox++) {
      ctx.beginPath();
      ctx.moveTo(x + ox * size, y);
      ctx.quadraticCurveTo(x + ox * size + len * 0.5, y + dy, x + ox * size + len, y + dy * 0.5);
      ctx.stroke();
    }
  }

  // 3. 零星克制冰晶反光微点（哑光厚雪仅在极少角度微闪，避免塑料反光）
  for (let i = 0; i < 22; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = `rgba(255, 255, 252, ${(0.42 + rand() * 0.34).toFixed(3)})`;
    ctx.fillRect(x, y, 1.1, 1.1);
  }

  packedSnowCanvas = c;
  return c;
}

/** 生成手工粗棒针 V 形羊毛织物纹理离屏瓦片 (24×24) */
export function getKnitWoolCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (knitWoolCanvas) return knitWoolCanvas;

  const size = 24;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const colW = 6;
  const rowH = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let y = -rowH; y <= size + rowH; y += rowH) {
    for (let x = -colW; x <= size + colW; x += colW) {
      // 针脚暗沟（提供立体编织深度）
      ctx.strokeStyle = 'rgba(18, 12, 16, 0.34)';
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      ctx.moveTo(x + 0.8, y + 1.0);
      ctx.lineTo(x + colW * 0.5, y + rowH - 0.6);
      ctx.lineTo(x + colW - 0.8, y + 1.0);
      ctx.stroke();

      // 毛线股凸起亮丝
      ctx.strokeStyle = 'rgba(255, 248, 236, 0.28)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x + 1.1, y + 0.4);
      ctx.lineTo(x + colW * 0.5, y + rowH - 1.5);
      ctx.lineTo(x + colW - 1.1, y + 0.4);
      ctx.stroke();
    }
  }

  // 极细绒毛微噪点
  const rand = createSeededRand(202602);
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 250, 242, 0.16)' : 'rgba(20, 12, 14, 0.16)';
    ctx.fillRect(rand() * size, rand() * size, 1, 1);
  }

  knitWoolCanvas = c;
  return c;
}

/** 生成风化枯木树皮纵裂肌理离屏瓦片 (48×48) */
export function getWeatheredBarkCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (weatheredBarkCanvas) return weatheredBarkCanvas;

  const size = 48;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const rand = createSeededRand(202603);
  ctx.lineCap = 'round';
  for (let i = 0; i < 28; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 8 + rand() * 18;
    ctx.strokeStyle = rand() > 0.35 ? 'rgba(22, 12, 6, 0.42)' : 'rgba(182, 152, 124, 0.24)';
    ctx.lineWidth = 0.8 + rand() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (rand() - 0.5) * 3, y + len * 0.5, x + (rand() - 0.5) * 2, y + len);
    ctx.stroke();
  }

  // 附着白霜微斑
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = 'rgba(236, 242, 250, 0.18)';
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, 0.7 + rand() * 1.1, 0, Math.PI * 2);
    ctx.fill();
  }

  weatheredBarkCanvas = c;
  return c;
}

/** 生成拉丝古董黄铜纹理离屏瓦片 (32×32) */
export function getBrushedBrassCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (brushedBrassCanvas) return brushedBrassCanvas;

  const size = 32;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const rand = createSeededRand(202604);
  for (let y = 0; y < size; y += 2) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 244, 206, 0.16)' : 'rgba(64, 40, 8, 0.16)';
    ctx.fillRect(0, y, size, 1);
  }
  brushedBrassCanvas = c;
  return c;
}

const packedSnowPatCache = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();
const knitWoolPatCache = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();
const weatheredBarkPatCache = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();
const brushedBrassPatCache = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();

export function getPackedSnowGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (packedSnowPatCache.has(ctx)) return packedSnowPatCache.get(ctx) ?? null;
  const c = getPackedSnowGrainCanvas();
  if (!c || typeof ctx.createPattern !== 'function') return null;
  const pat = ctx.createPattern(c, 'repeat');
  packedSnowPatCache.set(ctx, pat);
  return pat;
}

export function getKnitWoolPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (knitWoolPatCache.has(ctx)) return knitWoolPatCache.get(ctx) ?? null;
  const c = getKnitWoolCanvas();
  if (!c || typeof ctx.createPattern !== 'function') return null;
  const pat = ctx.createPattern(c, 'repeat');
  knitWoolPatCache.set(ctx, pat);
  return pat;
}

export function getWeatheredBarkPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (weatheredBarkPatCache.has(ctx)) return weatheredBarkPatCache.get(ctx) ?? null;
  const c = getWeatheredBarkCanvas();
  if (!c || typeof ctx.createPattern !== 'function') return null;
  const pat = ctx.createPattern(c, 'repeat');
  weatheredBarkPatCache.set(ctx, pat);
  return pat;
}

export function getBrushedBrassPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (brushedBrassPatCache.has(ctx)) return brushedBrassPatCache.get(ctx) ?? null;
  const c = getBrushedBrassCanvas();
  if (!c || typeof ctx.createPattern !== 'function') return null;
  const pat = ctx.createPattern(c, 'repeat');
  brushedBrassPatCache.set(ctx, pat);
  return pat;
}
