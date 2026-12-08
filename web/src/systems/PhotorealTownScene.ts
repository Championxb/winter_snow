import type { SceneAuroraConfig } from '../engine/Wallpapers';
import {
  drawOpticalGlow,
  getBokehSnowSprite,
  getMistCloudSprite,
  setSharedSceneLighting,
} from '../utils/OpticalLights';
import type { SnapPoint } from './BackgroundRenderer';

export type PhotorealTownVariant = 'alpine-castle-square' | 'medieval-snow-street';
export type TownOccluderLayer = 'skyline' | 'foreground';

export interface PhotorealClickResult {
  handled: boolean;
  kind: 'building' | 'porch-pine' | 'clock-tower' | 'none';
  id?: string;
  label?: string;
  lit?: boolean;
  fxX?: number;
  fxY?: number;
}

interface TownBuildingZone {
  id: string;
  label: string;
  kind: 'building' | 'clock-tower';
  nx0: number;
  ny0: number;
  nx1: number;
  ny1: number;
  dimPanes: Array<{ nx: number; ny: number; nw: number; nh: number }>;
  windows: Array<{
    nx: number;
    ny: number;
    rFrac: number;
    color: string;
    intensity: number;
    flare?: boolean;
    flickerSpeed: number;
  }>;
  snowSpills: Array<{ nx: number; ny: number; rxFrac: number; ryFrac: number; intensity: number }>;
  lit: boolean;
  currentGlow: number;
  bloomPulse: number;
}

interface TownFairyBulb {
  nx: number;
  ny: number;
  buildingId: string;
  r: number;
  color: string;
  phase: number;
  speed: number;
  flare: boolean;
  streetOrder: number;
}

interface TownLanternSpec {
  nx: number;
  ny: number;
  buildingId: string;
  rFrac: number;
  coneLenFrac: number;
  coneSpreadFrac: number;
  intensity: number;
  phase: number;
}

interface TownSmokePuff {
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  r: number;
  age: number;
  maxAge: number;
}

interface FloatingWarmMote {
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  speed: number;
  alpha: number;
}

interface SkyStar {
  nx: number;
  ny: number;
  r: number;
  phase: number;
  speed: number;
  color: string;
}

interface PorchPineZone {
  id: string;
  label: string;
  nx0: number;
  ny0: number;
  nx1: number;
  ny1: number;
  cx: number;
  cy: number;
}

interface TownVariantSpec {
  id: PhotorealTownVariant;
  imageUrl: string;
  skylineOccluderUrl?: string;
  fgOccluderUrl?: string;
  aspectRatio: number;
  vanishX: number;
  vanishY: number;
  mistAlpha: number;
  auroraCfg: SceneAuroraConfig;
  snapSpecs: Array<{ nx: number; ny: number; type: SnapPoint['type']; label: string }>;
  chimneys: Array<{ nx: number; ny: number }>;
  porchPines: PorchPineZone[];
  buildBuildings: () => TownBuildingZone[];
  buildLanterns: () => TownLanternSpec[];
  buildFairyBulbs: () => TownFairyBulb[];
  clipSky: (ctx: CanvasRenderingContext2D, r: { x: number; y: number; w: number; h: number }) => void;
}

interface SharpMipCache {
  key: string;
  canvas: HTMLCanvasElement;
}

function createSeededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeBulbHelper(rand: () => number, bulbs: TownFairyBulb[]) {
  const palette = ['#ffe49c', '#ffc966', '#fff2cc', '#ffba52', '#ffe08a'];
  return (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    count: number,
    sag: number,
    buildingId: string,
    baseRadius: number,
    jitter: number,
    orderStart: number,
    orderEnd: number
  ) => {
    for (let i = 0; i < count; i++) {
      const t = count <= 1 ? 0.5 : i / (count - 1);
      const nx = x0 + (x1 - x0) * t + (rand() - 0.5) * jitter;
      const ny = y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * sag + (rand() - 0.5) * jitter;
      bulbs.push({
        nx,
        ny,
        buildingId,
        r: baseRadius * (0.82 + rand() * 0.42),
        color: palette[Math.floor(rand() * palette.length)],
        phase: rand() * Math.PI * 2,
        speed: 1.9 + rand() * 2.8,
        flare: rand() > 0.72,
        streetOrder: orderStart + (orderEnd - orderStart) * t,
      });
    }
  };
}

// ============================================================================
// 变体 A：新参考 3「古堡雪峰圣诞广场」（2.7K 超清底图 + 三层雪山/尖塔/酒馆屋脊纵深遮挡）
// ============================================================================
const CASTLE_SQUARE_SPEC: TownVariantSpec = {
  id: 'alpine-castle-square',
  imageUrl: 'wallpapers/alpine-castle-square.jpg',
  skylineOccluderUrl: 'layers/castle-square-skyline-occluder.png',
  fgOccluderUrl: 'layers/castle-square-fg-occluder.png',
  aspectRatio: 2752 / 1536,
  vanishX: 0.365,
  vanishY: 0.62,
  mistAlpha: 0.11,
  auroraCfg: {
    colors: ['rgba(68, 224, 190, 0.24)', 'rgba(72, 168, 232, 0.17)', 'rgba(130, 118, 226, 0.12)'],
    maxHeightRatio: 0.44,
    opacity: 0.48,
  },
  snapSpecs: [
    { nx: 0.048, ny: 0.592, type: 'house', label: '左巷老屋花环' },
    { nx: 0.165, ny: 0.545, type: 'house', label: '左坡雪屋檐角' },
    { nx: 0.264, ny: 0.502, type: 'house', label: '左屋山墙尖顶' },
    { nx: 0.344, ny: 0.425, type: 'house', label: '哥特教堂钟塔' },
    { nx: 0.504, ny: 0.532, type: 'house', label: '中景木屋屋檐' },
    { nx: 0.594, ny: 0.580, type: 'house', label: '暖酒馆左门灯' },
    { nx: 0.688, ny: 0.542, type: 'house', label: '暖酒馆锻铁灯' },
    { nx: 0.768, ny: 0.515, type: 'house', label: '暖酒馆花环顶' },
    { nx: 0.916, ny: 0.468, type: 'house', label: '暖酒馆右窗檐' },
  ],
  chimneys: [
    { nx: 0.146, ny: 0.402 },
    { nx: 0.301, ny: 0.542 },
    { nx: 0.551, ny: 0.436 },
  ],
  porchPines: [
    {
      id: 'castle-tavern-garland',
      label: '酒馆门廊松枝花环',
      nx0: 0.71,
      ny0: 0.48,
      nx1: 0.82,
      ny1: 0.62,
      cx: 0.76,
      cy: 0.55,
    },
    {
      id: 'castle-left-garland',
      label: '左巷覆雪松花环',
      nx0: 0.015,
      ny0: 0.55,
      nx1: 0.075,
      ny1: 0.66,
      cx: 0.045,
      cy: 0.60,
    },
  ],
  buildBuildings: () => [
    {
      id: 'fg-right-tavern',
      label: '老城霜花暖酒馆',
      kind: 'building',
      nx0: 0.545,
      ny0: 0.18,
      nx1: 0.996,
      ny1: 0.90,
      dimPanes: [
        { nx: 0.626, ny: 0.618, nw: 0.088, nh: 0.142 },
        { nx: 0.794, ny: 0.560, nw: 0.156, nh: 0.218 },
        { nx: 0.800, ny: 0.228, nw: 0.056, nh: 0.132 },
        { nx: 0.702, ny: 0.304, nw: 0.042, nh: 0.108 },
      ],
      windows: [
        { nx: 0.872, ny: 0.676, rFrac: 0.158, color: '#ffbb56', intensity: 0.62, flare: false, flickerSpeed: 2.2 },
        { nx: 0.882, ny: 0.630, rFrac: 0.078, color: '#ffe6a8', intensity: 0.54, flare: true, flickerSpeed: 3.1 },
        { nx: 0.672, ny: 0.688, rFrac: 0.115, color: '#ffbc58', intensity: 0.50, flare: false, flickerSpeed: 2.6 },
        { nx: 0.828, ny: 0.296, rFrac: 0.082, color: '#ffc86a', intensity: 0.44, flare: false, flickerSpeed: 2.0 },
        { nx: 0.722, ny: 0.362, rFrac: 0.068, color: '#ffbe5c', intensity: 0.36, flare: false, flickerSpeed: 2.4 },
      ],
      snowSpills: [
        { nx: 0.785, ny: 0.895, rxFrac: 0.25, ryFrac: 0.105, intensity: 0.34 },
        { nx: 0.590, ny: 0.845, rxFrac: 0.17, ryFrac: 0.082, intensity: 0.24 },
      ],
      lit: true,
      currentGlow: 1,
      bloomPulse: 0,
    },
    {
      id: 'gothic-church-spire',
      label: '山谷哥特尖顶教堂',
      kind: 'clock-tower',
      nx0: 0.308,
      ny0: 0.17,
      nx1: 0.425,
      ny1: 0.66,
      dimPanes: [
        { nx: 0.326, ny: 0.415, nw: 0.036, nh: 0.095 },
        { nx: 0.365, ny: 0.555, nw: 0.025, nh: 0.068 },
      ],
      windows: [
        { nx: 0.344, ny: 0.468, rFrac: 0.072, color: '#ffd582', intensity: 0.52, flare: true, flickerSpeed: 1.7 },
        { nx: 0.376, ny: 0.588, rFrac: 0.056, color: '#ffc266', intensity: 0.42, flare: false, flickerSpeed: 2.2 },
      ],
      snowSpills: [
        { nx: 0.355, ny: 0.745, rxFrac: 0.10, ryFrac: 0.048, intensity: 0.18 },
      ],
      lit: true,
      currentGlow: 1,
      bloomPulse: 0,
    },
    {
      id: 'mid-left-houses',
      label: '左坡半木雪屋群',
      kind: 'building',
      nx0: 0.072,
      ny0: 0.42,
      nx1: 0.305,
      ny1: 0.78,
      dimPanes: [
        { nx: 0.222, ny: 0.678, nw: 0.068, nh: 0.072 },
        { nx: 0.190, ny: 0.592, nw: 0.026, nh: 0.036 },
      ],
      windows: [
        { nx: 0.246, ny: 0.710, rFrac: 0.088, color: '#ffbd5c', intensity: 0.46, flare: false, flickerSpeed: 2.5 },
        { nx: 0.200, ny: 0.610, rFrac: 0.044, color: '#ffc96e', intensity: 0.36, flare: false, flickerSpeed: 2.8 },
      ],
      snowSpills: [
        { nx: 0.225, ny: 0.805, rxFrac: 0.145, ryFrac: 0.065, intensity: 0.22 },
      ],
      lit: true,
      currentGlow: 1,
      bloomPulse: 0,
    },
    {
      id: 'mid-center-cottages',
      label: '中景石阶木屋',
      kind: 'building',
      nx0: 0.426,
      ny0: 0.48,
      nx1: 0.542,
      ny1: 0.76,
      dimPanes: [{ nx: 0.488, ny: 0.675, nw: 0.038, nh: 0.056 }],
      windows: [
        { nx: 0.506, ny: 0.698, rFrac: 0.062, color: '#ffc060', intensity: 0.40, flare: false, flickerSpeed: 2.4 },
        { nx: 0.436, ny: 0.708, rFrac: 0.046, color: '#ffb856', intensity: 0.34, flare: false, flickerSpeed: 3.0 },
      ],
      snowSpills: [
        { nx: 0.485, ny: 0.785, rxFrac: 0.10, ryFrac: 0.046, intensity: 0.18 },
      ],
      lit: true,
      currentGlow: 1,
      bloomPulse: 0,
    },
    {
      id: 'fg-left-eave',
      label: '左侧老巷客栈',
      kind: 'building',
      nx0: 0.0,
      ny0: 0.30,
      nx1: 0.072,
      ny1: 0.82,
      dimPanes: [{ nx: 0.048, ny: 0.708, nw: 0.022, nh: 0.048 }],
      windows: [
        { nx: 0.062, ny: 0.728, rFrac: 0.056, color: '#ffbe5a', intensity: 0.40, flare: false, flickerSpeed: 2.3 },
      ],
      snowSpills: [
        { nx: 0.062, ny: 0.835, rxFrac: 0.10, ryFrac: 0.056, intensity: 0.20 },
      ],
      lit: true,
      currentGlow: 1,
      bloomPulse: 0,
    },
  ],
  buildLanterns: () => [
    {
      nx: 0.688,
      ny: 0.556,
      buildingId: 'fg-right-tavern',
      rFrac: 0.068,
      coneLenFrac: 0.27,
      coneSpreadFrac: 0.115,
      intensity: 0.88,
      phase: 0.5,
    },
    {
      nx: 0.927,
      ny: 0.606,
      buildingId: 'fg-right-tavern',
      rFrac: 0.062,
      coneLenFrac: 0.25,
      coneSpreadFrac: 0.10,
      intensity: 0.84,
      phase: 1.9,
    },
    {
      nx: 0.596,
      ny: 0.652,
      buildingId: 'fg-right-tavern',
      rFrac: 0.046,
      coneLenFrac: 0.18,
      coneSpreadFrac: 0.072,
      intensity: 0.76,
      phase: 3.4,
    },
    {
      nx: 0.080,
      ny: 0.642,
      buildingId: 'fg-left-eave',
      rFrac: 0.042,
      coneLenFrac: 0.16,
      coneSpreadFrac: 0.062,
      intensity: 0.72,
      phase: 4.8,
    },
  ],
  buildFairyBulbs: () => {
    const rand = createSeededRand(20261202);
    const bulbs: TownFairyBulb[] = [];
    const addSpan = makeBulbHelper(rand, bulbs);

    // 1. 右侧霜花暖酒馆一楼长松枝花环与红丝带拱门
    addSpan(0.588, 0.592, 0.688, 0.578, 12, 0.014, 'fg-right-tavern', 12.8, 0.004, 0.56, 0.68);
    addSpan(0.688, 0.578, 0.778, 0.540, 12, -0.022, 'fg-right-tavern', 13.8, 0.004, 0.68, 0.79);
    addSpan(0.778, 0.540, 0.935, 0.478, 16, 0.022, 'fg-right-tavern', 14.2, 0.005, 0.79, 0.96);

    // 2. 酒馆大门两侧垂挂灯柱与门环
    addSpan(0.714, 0.568, 0.718, 0.775, 9, 0.002, 'fg-right-tavern', 12.2, 0.004, 0.71, 0.75);
    addSpan(0.782, 0.546, 0.786, 0.782, 10, 0.002, 'fg-right-tavern', 12.8, 0.004, 0.77, 0.82);

    // 3. 酒馆二楼三处覆雪窗台花箱微光
    addSpan(0.616, 0.478, 0.664, 0.458, 6, 0.005, 'fg-right-tavern', 10.2, 0.003, 0.61, 0.66);
    addSpan(0.688, 0.440, 0.746, 0.415, 7, 0.005, 'fg-right-tavern', 10.8, 0.003, 0.68, 0.75);
    addSpan(0.784, 0.398, 0.864, 0.365, 8, 0.005, 'fg-right-tavern', 11.4, 0.003, 0.78, 0.86);

    // 4. 左侧老巷与中景木屋门廊暖灯串
    addSpan(0.022, 0.585, 0.072, 0.628, 7, 0.006, 'fg-left-eave', 10.2, 0.003, 0.02, 0.08);
    addSpan(0.214, 0.678, 0.290, 0.682, 8, 0.006, 'mid-left-houses', 8.8, 0.003, 0.18, 0.28);
    addSpan(0.478, 0.685, 0.535, 0.675, 6, 0.005, 'mid-center-cottages', 8.2, 0.003, 0.44, 0.52);

    return bulbs;
  },
  clipSky: (ctx, r) => {
    // 精准贴合阿尔卑斯远山山脊 + 哥特教堂尖塔 + 右侧酒馆高耸雪顶轮廓
    ctx.beginPath();
    ctx.moveTo(r.x, r.y);
    ctx.lineTo(r.x + r.w * 0.732, r.y);
    ctx.lineTo(r.x + r.w * 0.560, r.y + r.h * 0.378);
    ctx.lineTo(r.x + r.w * 0.485, r.y + r.h * 0.442);
    ctx.lineTo(r.x + r.w * 0.435, r.y + r.h * 0.352);
    ctx.lineTo(r.x + r.w * 0.382, r.y + r.h * 0.338);
    ctx.lineTo(r.x + r.w * 0.354, r.y + r.h * 0.245);
    ctx.lineTo(r.x + r.w * 0.344, r.y + r.h * 0.168);
    ctx.lineTo(r.x + r.w * 0.332, r.y + r.h * 0.270);
    ctx.lineTo(r.x + r.w * 0.252, r.y + r.h * 0.188);
    ctx.lineTo(r.x + r.w * 0.135, r.y + r.h * 0.205);
    ctx.lineTo(r.x + r.w * 0.015, r.y + r.h * 0.180);
    ctx.lineTo(r.x, r.y + r.h * 0.210);
    ctx.closePath();
    ctx.clip();
  },
};

// ============================================================================
// 变体 B：样例一「中世纪老城圣诞雪街」（保留全部交互与光效无回归）
// ============================================================================
const MEDIEVAL_STREET_SPEC: TownVariantSpec = {
  id: 'medieval-snow-street',
  imageUrl: 'wallpapers/medieval-snow-street.jpg',
  aspectRatio: 1376 / 768,
  vanishX: 0.375,
  vanishY: 0.625,
  mistAlpha: 0.13,
  auroraCfg: {
    colors: ['rgba(74, 212, 186, 0.22)', 'rgba(84, 158, 232, 0.16)', 'rgba(138, 114, 224, 0.11)'],
    maxHeightRatio: 0.40,
    opacity: 0.44,
  },
  snapSpecs: [
    { nx: 0.079, ny: 0.486, type: 'house', label: '左街铁艺挂灯' },
    { nx: 0.264, ny: 0.526, type: 'house', label: '左屋雪檐角' },
    { nx: 0.371, ny: 0.594, type: 'house', label: '钟楼拱门顶' },
    { nx: 0.551, ny: 0.415, type: 'house', label: '尖顶屋左檐' },
    { nx: 0.616, ny: 0.432, type: 'house', label: '尖顶屋暖壁灯' },
    { nx: 0.736, ny: 0.412, type: 'house', label: '右屋二楼左花台' },
    { nx: 0.842, ny: 0.448, type: 'house', label: '右屋大门花环顶' },
    { nx: 0.916, ny: 0.302, type: 'house', label: '右屋二楼右花台' },
    { nx: 0.288, ny: 0.692, type: 'house', label: '石墙雪台角' },
  ],
  chimneys: [
    { nx: 0.145, ny: 0.432 },
    { nx: 0.506, ny: 0.256 },
    { nx: 0.612, ny: 0.072 },
  ],
  porchPines: [
    {
      id: 'left-porch-pine',
      label: '左门廊覆雪小松',
      nx0: 0.018,
      ny0: 0.545,
      nx1: 0.102,
      ny1: 0.748,
      cx: 0.056,
      cy: 0.642,
    },
    {
      id: 'street-side-pine',
      label: '街边暖灯小松',
      nx0: 0.526,
      ny0: 0.662,
      nx1: 0.566,
      ny1: 0.758,
      cx: 0.547,
      cy: 0.710,
    },
  ],
  buildBuildings: () => [
    {
      id: 'fg-right-shop',
      label: '老城拐角圣诞屋',
      kind: 'building',
      nx0: 0.695,
      ny0: 0.26,
      nx1: 0.996,
      ny1: 0.87,
      dimPanes: [
        { nx: 0.719, ny: 0.550, nw: 0.060, nh: 0.158 },
        { nx: 0.910, ny: 0.498, nw: 0.086, nh: 0.278 },
      ],
      windows: [
        { nx: 0.952, ny: 0.635, rFrac: 0.155, color: '#ffbb56', intensity: 0.64, flare: false, flickerSpeed: 2.3 },
        { nx: 0.946, ny: 0.592, rFrac: 0.072, color: '#ffe5a3', intensity: 0.56, flare: true, flickerSpeed: 3.1 },
        { nx: 0.748, ny: 0.625, rFrac: 0.105, color: '#ffbc58', intensity: 0.52, flare: false, flickerSpeed: 2.7 },
        { nx: 0.842, ny: 0.492, rFrac: 0.085, color: '#ffd584', intensity: 0.42, flare: false, flickerSpeed: 2.1 },
      ],
      snowSpills: [
        { nx: 0.845, ny: 0.875, rxFrac: 0.22, ryFrac: 0.11, intensity: 0.34 },
        { nx: 0.690, ny: 0.835, rxFrac: 0.17, ryFrac: 0.09, intensity: 0.24 },
      ],
      lit: true,
      currentGlow: 1,
      bloomPulse: 0,
    },
    {
      id: 'mid-right-gable',
      label: '尖顶木屋暖灯阁',
      kind: 'building',
      nx0: 0.545,
      ny0: 0.12,
      nx1: 0.694,
      ny1: 0.78,
      dimPanes: [
        { nx: 0.566, ny: 0.602, nw: 0.025, nh: 0.112 },
        { nx: 0.628, ny: 0.592, nw: 0.025, nh: 0.135 },
      ],
      windows: [
        { nx: 0.639, ny: 0.655, rFrac: 0.086, color: '#ffbf5e', intensity: 0.54, flare: false, flickerSpeed: 2.9 },
        { nx: 0.578, ny: 0.654, rFrac: 0.072, color: '#ffbc5a', intensity: 0.44, flare: false, flickerSpeed: 2.4 },
        { nx: 0.614, ny: 0.528, rFrac: 0.068, color: '#ffd480', intensity: 0.34, flare: false, flickerSpeed: 2.0 },
      ],
      snowSpills: [{ nx: 0.585, ny: 0.805, rxFrac: 0.15, ryFrac: 0.075, intensity: 0.26 }],
      lit: true,
      currentGlow: 1,
      bloomPulse: 0,
    },
    {
      id: 'mid-street-shops',
      label: '雪街圣诞市集铺',
      kind: 'building',
      nx0: 0.435,
      ny0: 0.38,
      nx1: 0.544,
      ny1: 0.74,
      dimPanes: [
        { nx: 0.506, ny: 0.602, nw: 0.026, nh: 0.095 },
        { nx: 0.468, ny: 0.616, nw: 0.024, nh: 0.082 },
      ],
      windows: [
        { nx: 0.515, ny: 0.642, rFrac: 0.065, color: '#ffc266', intensity: 0.42, flare: false, flickerSpeed: 2.6 },
        { nx: 0.474, ny: 0.652, rFrac: 0.056, color: '#ffb856', intensity: 0.38, flare: false, flickerSpeed: 3.0 },
      ],
      snowSpills: [{ nx: 0.475, ny: 0.765, rxFrac: 0.11, ryFrac: 0.055, intensity: 0.22 }],
      lit: true,
      currentGlow: 1,
      bloomPulse: 0,
    },
    {
      id: 'clock-tower-arch',
      label: '中世纪钟楼拱门',
      kind: 'clock-tower',
      nx0: 0.325,
      ny0: 0.35,
      nx1: 0.434,
      ny1: 0.70,
      dimPanes: [{ nx: 0.358, ny: 0.445, nw: 0.025, nh: 0.038 }],
      windows: [
        { nx: 0.371, ny: 0.464, rFrac: 0.052, color: '#ffd98e', intensity: 0.48, flare: true, flickerSpeed: 1.7 },
        { nx: 0.378, ny: 0.625, rFrac: 0.088, color: '#ffbe60', intensity: 0.46, flare: false, flickerSpeed: 2.2 },
        { nx: 0.414, ny: 0.608, rFrac: 0.065, color: '#ffc96e', intensity: 0.44, flare: false, flickerSpeed: 2.5 },
      ],
      snowSpills: [{ nx: 0.376, ny: 0.715, rxFrac: 0.085, ryFrac: 0.042, intensity: 0.24 }],
      lit: true,
      currentGlow: 1,
      bloomPulse: 0,
    },
    {
      id: 'left-tavern-lane',
      label: '左岸雪檐石屋',
      kind: 'building',
      nx0: 0.045,
      ny0: 0.42,
      nx1: 0.324,
      ny1: 0.67,
      dimPanes: [{ nx: 0.285, ny: 0.612, nw: 0.030, nh: 0.046 }],
      windows: [
        { nx: 0.298, ny: 0.634, rFrac: 0.055, color: '#ffbe5c', intensity: 0.38, flare: false, flickerSpeed: 2.4 },
      ],
      snowSpills: [{ nx: 0.118, ny: 0.785, rxFrac: 0.145, ryFrac: 0.072, intensity: 0.24 }],
      lit: true,
      currentGlow: 1,
      bloomPulse: 0,
    },
  ],
  buildLanterns: () => [
    { nx: 0.616, ny: 0.432, buildingId: 'mid-right-gable', rFrac: 0.068, coneLenFrac: 0.26, coneSpreadFrac: 0.11, intensity: 0.86, phase: 0.4 },
    { nx: 0.079, ny: 0.486, buildingId: 'left-tavern-lane', rFrac: 0.056, coneLenFrac: 0.24, coneSpreadFrac: 0.095, intensity: 0.78, phase: 2.1 },
    { nx: 0.441, ny: 0.629, buildingId: 'mid-street-shops', rFrac: 0.044, coneLenFrac: 0.14, coneSpreadFrac: 0.06, intensity: 0.74, phase: 3.9 },
    { nx: 0.013, ny: 0.604, buildingId: 'left-tavern-lane', rFrac: 0.036, coneLenFrac: 0.12, coneSpreadFrac: 0.05, intensity: 0.66, phase: 5.2 },
  ],
  buildFairyBulbs: () => {
    const rand = createSeededRand(20261225);
    const bulbs: TownFairyBulb[] = [];
    const addSpan = makeBulbHelper(rand, bulbs);
    addSpan(0.700, 0.525, 0.796, 0.492, 10, 0.008, 'fg-right-shop', 13.5, 0.004, 0.68, 0.78);
    addSpan(0.796, 0.492, 0.888, 0.468, 10, -0.044, 'fg-right-shop', 14.5, 0.005, 0.78, 0.88);
    addSpan(0.888, 0.468, 0.992, 0.420, 10, 0.010, 'fg-right-shop', 14.5, 0.005, 0.88, 0.99);
    addSpan(0.805, 0.528, 0.809, 0.818, 11, 0.003, 'fg-right-shop', 13.0, 0.004, 0.80, 0.85);
    addSpan(0.878, 0.512, 0.884, 0.848, 12, 0.003, 'fg-right-shop', 13.5, 0.004, 0.86, 0.92);
    addSpan(0.702, 0.420, 0.774, 0.396, 7, 0.008, 'fg-right-shop', 11.5, 0.004, 0.70, 0.77);
    addSpan(0.788, 0.370, 0.862, 0.340, 7, 0.008, 'fg-right-shop', 12.0, 0.004, 0.79, 0.86);
    addSpan(0.874, 0.312, 0.958, 0.276, 8, 0.008, 'fg-right-shop', 12.5, 0.004, 0.88, 0.96);
    addSpan(0.591, 0.130, 0.551, 0.412, 13, 0.002, 'mid-right-gable', 11.0, 0.002, 0.45, 0.56);
    addSpan(0.594, 0.138, 0.656, 0.340, 10, 0.002, 'mid-right-gable', 10.5, 0.002, 0.56, 0.65);
    addSpan(0.564, 0.538, 0.662, 0.514, 9, 0.006, 'mid-right-gable', 10.0, 0.003, 0.54, 0.64);
    addSpan(0.592, 0.730, 0.606, 0.576, 5, 0.002, 'mid-right-gable', 9.5, 0.003, 0.58, 0.61);
    addSpan(0.606, 0.576, 0.621, 0.745, 5, 0.002, 'mid-right-gable', 9.5, 0.003, 0.61, 0.64);
    addSpan(0.466, 0.598, 0.538, 0.586, 6, 0.005, 'mid-street-shops', 8.2, 0.003, 0.36, 0.45);
    addSpan(0.328, 0.596, 0.415, 0.595, 9, 0.015, 'clock-tower-arch', 8.0, 0.003, 0.15, 0.32);
    return bulbs;
  },
  clipSky: (ctx, r) => {
    ctx.beginPath();
    ctx.moveTo(r.x, r.y);
    ctx.lineTo(r.x + r.w * 0.71, r.y);
    ctx.lineTo(r.x + r.w * 0.665, r.y + r.h * 0.075);
    ctx.lineTo(r.x + r.w * 0.592, r.y + r.h * 0.040);
    ctx.lineTo(r.x + r.w * 0.545, r.y + r.h * 0.255);
    ctx.lineTo(r.x + r.w * 0.502, r.y + r.h * 0.252);
    ctx.lineTo(r.x + r.w * 0.482, r.y + r.h * 0.360);
    ctx.lineTo(r.x + r.w * 0.450, r.y + r.h * 0.405);
    ctx.lineTo(r.x + r.w * 0.422, r.y + r.h * 0.320);
    ctx.lineTo(r.x + r.w * 0.398, r.y + r.h * 0.330);
    ctx.lineTo(r.x + r.w * 0.371, r.y + r.h * 0.345);
    ctx.lineTo(r.x + r.w * 0.348, r.y + r.h * 0.445);
    ctx.lineTo(r.x + r.w * 0.295, r.y + r.h * 0.468);
    ctx.lineTo(r.x + r.w * 0.268, r.y + r.h * 0.435);
    ctx.lineTo(r.x + r.w * 0.048, r.y + r.h * 0.435);
    ctx.lineTo(r.x, r.y + r.h * 0.14);
    ctx.closePath();
    ctx.clip();
  },
};

const TOWN_VARIANT_SPECS: Record<PhotorealTownVariant, TownVariantSpec> = {
  'alpine-castle-square': CASTLE_SQUARE_SPEC,
  'medieval-snow-street': MEDIEVAL_STREET_SPEC,
};

export function isPhotorealTownId(wallpaperId: string): wallpaperId is PhotorealTownVariant {
  return wallpaperId === 'alpine-castle-square' || wallpaperId === 'medieval-snow-street';
}

/**
 * 写实动态循环中世纪圣诞小镇引擎（支持「新参考 3 · 古堡雪峰圣诞广场」与「样例一 · 中世纪老城雪街」）
 * - 防缩放模糊机制：2.7K 锐利源图 + 按当前窗口像素×DPR 渐进式二分降采样 Mip 缓存 + 克制呼吸微运镜（杜绝放大/缩小变糊！）
 * - 支持远山天际线与哥特尖塔/高耸半木屋脊两层像素级透明遮挡（供圣诞老人驯鹿雪橇真实景深穿梭！）
 * - ~115+ 精准锚定微星呼吸灯、锻铁街灯体积光锥、橱窗暖光与雪面漫反射池、可点击建筑开关灯、真实建筑磁吸挂点
 */
export class PhotorealTownScene {
  private width = 1280;
  private height = 720;
  private dpr = 1;
  private variant: PhotorealTownVariant = 'alpine-castle-square';

  private imageCache = new Map<string, HTMLImageElement>();
  private loadingUrls = new Set<string>();
  /** 渐进式高锐度 Mip 缓存：避免 2.7K 原图直接一步缩放到小窗口发糊或产生摩尔纹 */
  private sharpMipCache = new Map<string, SharpMipCache>();

  private buildings: TownBuildingZone[] = [];
  private lanterns: TownLanternSpec[] = [];
  private fairyBulbs: TownFairyBulb[] = [];
  private smokePuffs: TownSmokePuff[] = [];
  private smokeAccum = 0;
  private warmMotes: FloatingWarmMote[] = [];
  private skyStars: SkyStar[] = [];

  private drawRect = { x: 0, y: 0, w: 1280, h: 720 };
  private elapsedSec = 0;
  private userWarmthBoost = 0;
  private porchPineShake = 0;

  constructor(width: number, height: number, initialVariant: PhotorealTownVariant = 'alpine-castle-square') {
    this.variant = initialVariant;
    this.resetVariantEntities();
    this.resize(width, height);
    this.initAtmosphereParticles();
  }

  public getVariant(): PhotorealTownVariant {
    return this.variant;
  }

  public setVariant(variant: PhotorealTownVariant): void {
    if (this.variant === variant) return;
    this.variant = variant;
    this.resetVariantEntities();
    this.initAtmosphereParticles();
    this.computeDrawRect(0, 0, this.elapsedSec);
  }

  private getSpec(): TownVariantSpec {
    return TOWN_VARIANT_SPECS[this.variant];
  }

  private resetVariantEntities(): void {
    const spec = this.getSpec();
    this.buildings = spec.buildBuildings();
    this.lanterns = spec.buildLanterns();
    this.fairyBulbs = spec.buildFairyBulbs();
    this.smokePuffs = [];
  }

  public resize(width: number, height: number, dpr?: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
    if (typeof dpr === 'number' && Number.isFinite(dpr)) {
      this.dpr = Math.max(1, Math.min(3, dpr));
    } else if (typeof window !== 'undefined') {
      this.dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    }
    this.computeDrawRect(0, 0, this.elapsedSec);
  }

  private initAtmosphereParticles(): void {
    const rand = createSeededRand(this.variant === 'alpine-castle-square' ? 99487 : 99481);
    this.skyStars = [];
    for (let i = 0; i < 46; i++) {
      const nx = 0.02 + rand() * 0.66;
      const maxNy =
        this.variant === 'alpine-castle-square'
          ? nx < 0.52
            ? 0.24
            : Math.max(0.05, 0.24 - (nx - 0.52) * 1.1)
          : nx < 0.46
            ? 0.39
            : Math.max(0.06, 0.39 - (nx - 0.46) * 1.45);
      const ny = 0.02 + rand() * maxNy;
      this.skyStars.push({
        nx,
        ny,
        r: 0.65 + rand() * 1.25,
        phase: rand() * Math.PI * 2,
        speed: 1.1 + rand() * 2.2,
        color: i % 3 === 0 ? '#fff2cf' : i % 3 === 1 ? '#dcecff' : '#ffffff',
      });
    }

    this.warmMotes = [];
    for (let i = 0; i < 22; i++) {
      const onRight = i < 16;
      this.warmMotes.push({
        nx: onRight ? 0.50 + rand() * 0.48 : 0.04 + rand() * 0.36,
        ny: onRight ? 0.32 + rand() * 0.54 : 0.48 + rand() * 0.34,
        vx: (rand() - 0.5) * 0.007,
        vy: -(0.004 + rand() * 0.008),
        r: 6.5 + rand() * 12,
        phase: rand() * Math.PI * 2,
        speed: 1.4 + rand() * 1.8,
        alpha: 0.13 + rand() * 0.16,
      });
    }
  }

  private loadAsset(url?: string): HTMLImageElement | null {
    if (!url) return null;
    const cached = this.imageCache.get(url);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      return cached;
    }
    if (!this.loadingUrls.has(url) && typeof Image !== 'undefined') {
      this.loadingUrls.add(url);
      const img = new Image();
      img.onload = () => {
        this.imageCache.set(url, img);
        this.sharpMipCache.delete(url);
      };
      img.src = url;
    }
    return null;
  }

  /**
   * 渐进式二分高锐度 Mip 缩放：
   * - 当目标物理像素尺寸明显小于 2.7K 原图（缩放比 < 0.72）时，通过多级半步缩小消除单步双线性降采样造成的模糊与锯齿；
   * - 当目标接近或大于原图尺寸时直接使用原图配合 high 质量平滑，杜绝多余二次采样糊化。
   */
  private getCrispDrawable(url: string, img: HTMLImageElement, targetCssW: number, targetCssH: number): CanvasImageSource {
    if (typeof document === 'undefined') return img;
    // 用稳定视口尺寸（与每帧微呼吸 breathScale 解耦！）做缓存键，确保动画循环期间 100% 命中缓存、0 次重建！
    const stablePhysW = Math.max(64, Math.round(this.width * this.dpr * 1.08));
    const stablePhysH = Math.max(64, Math.round(this.height * this.dpr * 1.08));
    const physW = Math.min(img.naturalWidth, Math.max(stablePhysW, Math.round(targetCssW * this.dpr)));
    const physH = Math.min(img.naturalHeight, Math.max(stablePhysH, Math.round(targetCssH * this.dpr)));
    // 只有明显缩小时才走渐进二分降采样，避免 1:1 或放大时重复重采样变糊
    if (img.naturalWidth <= physW * 1.38 || img.naturalHeight <= physH * 1.38) {
      return img;
    }

    // 按固定视口尺寸与图像比例计算单一稳定目标桶（仅在真正 resize 或 DPR 改变时重算一次！）
    const bucketW = Math.min(img.naturalWidth, Math.ceil(stablePhysW / 64) * 64);
    const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
    const bucketH = Math.min(img.naturalHeight, Math.max(64, Math.round(bucketW / imgRatio)));
    const key = `${bucketW}x${bucketH}`;
    const existing = this.sharpMipCache.get(url);
    if (existing && existing.key === key) {
      return existing.canvas;
    }

    try {
      let curSource: CanvasImageSource = img;
      let curW = img.naturalWidth;
      let curH = img.naturalHeight;

      // 逐级半步降采样直到接近目标桶尺寸，完整保留屋瓦/窗框/雪峰高频锐度
      while (curW * 0.55 > bucketW && curH * 0.55 > bucketH) {
        const nextW = Math.max(bucketW, Math.round(curW * 0.5));
        const nextH = Math.max(bucketH, Math.round(curH * 0.5));
        const step = document.createElement('canvas');
        step.width = nextW;
        step.height = nextH;
        const sctx = step.getContext('2d');
        if (!sctx) break;
        sctx.imageSmoothingEnabled = true;
        if ('imageSmoothingQuality' in sctx) sctx.imageSmoothingQuality = 'high';
        sctx.drawImage(curSource, 0, 0, nextW, nextH);
        curSource = step;
        curW = nextW;
        curH = nextH;
      }

      const finalCanvas = document.createElement('canvas');
      finalCanvas.width = bucketW;
      finalCanvas.height = bucketH;
      const fctx = finalCanvas.getContext('2d');
      if (!fctx) return img;
      fctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in fctx) fctx.imageSmoothingQuality = 'high';
      fctx.drawImage(curSource, 0, 0, bucketW, bucketH);

      this.sharpMipCache.set(url, { key, canvas: finalCanvas });
      return finalCanvas;
    } catch {
      return img;
    }
  }

  public setUserWarmthCount(count: number): void {
    this.userWarmthBoost = Math.max(0, Math.min(1, count / 5));
  }

  /** 计算带极克制防糊微呼吸循环与鼠标视差的底图绘制矩形（任何屏幕比例下 0 露边！） */
  private computeDrawRect(parallaxX: number, parallaxY: number, timeSec: number): void {
    const spec = this.getSpec();
    const img = this.imageCache.get(spec.imageUrl);
    const imgRatio =
      img && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : spec.aspectRatio;
    const viewRatio = this.width / Math.max(1, this.height);

    // 极克制呼吸缩放与漂移：当外部视差归零（parallaxStrength === 0%）时保持完全静止（0px 偏移）
    const parallaxActive = Math.abs(parallaxX) > 0.01 || Math.abs(parallaxY) > 0.01;
    const loopRad = (timeSec * Math.PI * 2) / 32;
    const breathScale = parallaxActive ? 1.005 + Math.sin(loopRad) * 0.004 : 1.0;
    const driftX = parallaxActive ? Math.sin(loopRad) * 3.0 + Math.cos(loopRad * 1.5) * 1.5 : 0;
    const driftY = parallaxActive ? Math.cos(loopRad) * 1.8 : 0;

    // 覆盖最高 150% 视差强度的安全出血余量，确保任何屏幕比例与 150% 极限视差下 0px 露黑边！
    const maxShiftX = Math.max(36, Math.min(54, this.width * 0.042));
    const maxShiftY = Math.max(18, Math.min(28, this.height * 0.030));

    let baseW = this.width;
    let baseH = this.height;
    if (viewRatio > imgRatio) {
      baseW = (this.width + maxShiftX * 2) * breathScale;
      baseH = baseW / imgRatio;
    } else {
      baseH = (this.height + maxShiftY * 2) * breathScale;
      baseW = baseH * imgRatio;
    }

    if (baseW < this.width + maxShiftX * 2 + 6) {
      baseW = this.width + maxShiftX * 2 + 6;
      baseH = baseW / imgRatio;
    }
    if (baseH < this.height + maxShiftY * 2 + 6) {
      baseH = this.height + maxShiftY * 2 + 6;
      baseW = baseH * imgRatio;
    }

    const shiftX = Math.max(-maxShiftX, Math.min(maxShiftX, parallaxX * 0.36 + driftX));
    const shiftY = Math.max(-maxShiftY, Math.min(maxShiftY, parallaxY * 0.24 + driftY));

    const x = (this.width - baseW) * 0.5 + shiftX;
    const y = (this.height - baseH) * 0.5 + shiftY;
    this.drawRect = { x, y, w: baseW, h: baseH };
  }

  public getDrawRect(): Readonly<{ x: number; y: number; w: number; h: number }> {
    return this.drawRect;
  }

  /** 是否具备像素级屋脊/远山透明遮挡层（供圣诞老人驯鹿雪橇真实前后遮挡！） */
  public hasDepthOccluders(): boolean {
    const spec = this.getSpec();
    return Boolean(spec.skylineOccluderUrl || spec.fgOccluderUrl);
  }

  /**
   * 渲染与底图 100% 像素对齐的三层景深遮挡层：
   * - `'skyline'`：远山雪峰 + 哥特教堂尖塔 + 全部屋脊（让刚从远山后飞出的雪橇被雪山真实遮挡！）
   * - `'foreground'`：仅哥特尖塔针尖 + 右侧高耸半木酒馆屋顶与左侧屋檐（让飞入中景夜空的雪橇在远山前、屋脊后真实穿梭！）
   */
  public renderDepthOccluder(ctx: CanvasRenderingContext2D, layer: TownOccluderLayer): boolean {
    const spec = this.getSpec();
    const url = layer === 'skyline' ? spec.skylineOccluderUrl : spec.fgOccluderUrl;
    if (!url) return false;
    const img = this.loadAsset(url);
    if (!img) return false;
    const r = this.drawRect;
    const src = this.getCrispDrawable(url, img, r.w, r.h);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) {
      ctx.imageSmoothingQuality = 'high';
    }
    ctx.drawImage(src, r.x, r.y, r.w, r.h);
    ctx.restore();
    return true;
  }

  public getSnapPoints(): SnapPoint[] {
    const r = this.drawRect;
    return this.getSpec().snapSpecs.map((sp) => ({
      x: r.x + sp.nx * r.w,
      y: r.y + sp.ny * r.h,
      type: sp.type,
      label: sp.label,
    }));
  }

  public getBuildingLightStates(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const b of this.buildings) {
      out[b.id] = b.lit;
    }
    return out;
  }

  public tryClickAt(px: number, py: number): PhotorealClickResult {
    const r = this.drawRect;
    if (r.w <= 1 || r.h <= 1) return { handled: false, kind: 'none' };
    const nx = (px - r.x) / r.w;
    const ny = (py - r.y) / r.h;

    for (const pine of this.getSpec().porchPines) {
      if (nx >= pine.nx0 && nx <= pine.nx1 && ny >= pine.ny0 && ny <= pine.ny1) {
        this.porchPineShake = 1.0;
        return {
          handled: true,
          kind: 'porch-pine',
          id: pine.id,
          label: pine.label,
          fxX: r.x + pine.cx * r.w,
          fxY: r.y + pine.cy * r.h,
        };
      }
    }

    for (const b of this.buildings) {
      if (nx >= b.nx0 && nx <= b.nx1 && ny >= b.ny0 && ny <= b.ny1) {
        b.lit = !b.lit;
        b.bloomPulse = b.lit ? 1.0 : 0.0;
        return {
          handled: true,
          kind: b.kind,
          id: b.id,
          label: b.label,
          lit: b.lit,
          fxX: px,
          fxY: py,
        };
      }
    }

    return { handled: false, kind: 'none' };
  }

  public update(
    dt: number,
    parallaxX: number,
    parallaxY: number,
    windStrength: number,
    globalHouseLightsOn: boolean
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.elapsedSec += safeDt;
    this.computeDrawRect(parallaxX, parallaxY, this.elapsedSec);

    if (this.porchPineShake > 0) {
      this.porchPineShake = Math.max(0, this.porchPineShake - safeDt * 2.4);
    }

    let litSum = 0;
    for (const b of this.buildings) {
      const target = globalHouseLightsOn && b.lit ? 1.0 : 0.22;
      b.currentGlow += (target - b.currentGlow) * Math.min(1, safeDt * 4.5);
      if (b.bloomPulse > 0) {
        b.bloomPulse = Math.max(0, b.bloomPulse - safeDt * 1.8);
      }
      litSum += b.currentGlow;
    }
    const avgTownGlow = litSum / Math.max(1, this.buildings.length);
    const liveFlicker =
      0.97 +
      0.03 * Math.sin(this.elapsedSec * 2.4) +
      0.018 * Math.sin(this.elapsedSec * 5.7 + 1.1);

    setSharedSceneLighting({
      mode: 'photoreal-warm-town',
      keyLightDirX: 0.72,
      warmLightIntensity: Math.min(1.28, 0.35 + avgTownGlow * 0.72 + this.userWarmthBoost * 0.18),
      liveFlicker,
      userWarmthBoost: this.userWarmthBoost,
      shadowTintRgb: [64, 72, 108],
      warmTintRgb: [255, 214, 152],
    });

    const chimneys = this.getSpec().chimneys;
    if (globalHouseLightsOn && chimneys.length > 0) {
      this.smokeAccum += safeDt;
      if (this.smokeAccum >= 0.36) {
        this.smokeAccum = 0;
        for (let i = 0; i < chimneys.length; i++) {
          if (Math.random() > 0.62 || this.smokePuffs.length >= 34) continue;
          const ch = chimneys[i];
          this.smokePuffs.push({
            nx: ch.nx + (Math.random() - 0.5) * 0.004,
            ny: ch.ny,
            vx: windStrength * 0.00024 + (Math.random() - 0.5) * 0.0022,
            vy: -(0.017 + Math.random() * 0.010),
            r: 6 + Math.random() * 4.5,
            age: 0,
            maxAge: 3.3 + Math.random() * 1.6,
          });
        }
      }
    }
    for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
      const p = this.smokePuffs[i];
      p.age += safeDt;
      p.vx += (windStrength * 0.00034 - p.vx) * safeDt * 0.9;
      p.nx += p.vx * safeDt;
      p.ny += p.vy * safeDt;
      p.r += safeDt * 7.5;
      if (p.age >= p.maxAge) {
        this.smokePuffs.splice(i, 1);
      }
    }

    for (let i = 0; i < this.warmMotes.length; i++) {
      const m = this.warmMotes[i];
      m.nx += (m.vx + windStrength * 0.00008 + Math.sin(this.elapsedSec * 0.9 + m.phase) * 0.004) * safeDt;
      m.ny += m.vy * safeDt;
      if (m.ny < 0.24) m.ny = 0.86;
      if (m.nx < 0.02) m.nx = 0.98;
      if (m.nx > 0.98) m.nx = 0.02;
    }
  }

  public renderBackdrop(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    auroraIntensity: number,
    windStrength: number,
    renderAuroraFn: (cfg: SceneAuroraConfig, intensity: number) => void,
    renderShootingStarsFn: () => void
  ): void {
    const spec = this.getSpec();
    const img = this.loadAsset(spec.imageUrl);
    // 预热遮挡层，避免圣诞老人雪橇首次出现时才开始加载 PNG
    if (spec.skylineOccluderUrl) this.loadAsset(spec.skylineOccluderUrl);
    if (spec.fgOccluderUrl) this.loadAsset(spec.fgOccluderUrl);

    const r = this.drawRect;
    const scaleK = r.h / 768;

    if (img) {
      const crispSrc = this.getCrispDrawable(spec.imageUrl, img, r.w, r.h);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) {
        ctx.imageSmoothingQuality = 'high';
      }
      ctx.drawImage(crispSrc, r.x, r.y, r.w, r.h);
      ctx.restore();
    } else {
      const fallbackGrad = ctx.createLinearGradient(0, 0, this.width, this.height);
      fallbackGrad.addColorStop(0, '#07162c');
      fallbackGrad.addColorStop(0.55, '#192a48');
      fallbackGrad.addColorStop(1, '#543c2a');
      ctx.fillStyle = fallbackGrad;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // 2. 夜空微闪星辰 + 精准屋脊/山脊裁切的柔和极光 + 流星
    ctx.save();
    spec.clipSky(ctx, r);
    if (auroraIntensity > 6) {
      renderAuroraFn(spec.auroraCfg, auroraIntensity / 100);
    }
    for (let i = 0; i < this.skyStars.length; i++) {
      const st = this.skyStars[i];
      const tw = 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(timeSec * st.speed + st.phase));
      ctx.globalAlpha = tw * 0.72;
      ctx.fillStyle = st.color;
      ctx.beginPath();
      ctx.arc(r.x + st.nx * r.w, r.y + st.ny * r.h, st.r * scaleK, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    renderShootingStarsFn();
    ctx.restore();

    // 3. 屋顶烟囱柔和炊烟
    if (this.smokePuffs.length > 0) {
      ctx.save();
      for (let i = 0; i < this.smokePuffs.length; i++) {
        const p = this.smokePuffs[i];
        const lifeRatio = p.age / p.maxAge;
        const alpha = Math.sin(Math.min(1, lifeRatio) * Math.PI) * 0.22;
        if (alpha <= 0.01) continue;
        const sx = r.x + p.nx * r.w;
        const sy = r.y + p.ny * r.h;
        const pr = p.r * scaleK;
        const g = ctx.createRadialGradient(sx, sy, 1, sx, sy, pr);
        g.addColorStop(0, `rgba(224, 232, 246, ${alpha})`);
        g.addColorStop(0.55, `rgba(176, 194, 220, ${alpha * 0.45})`);
        g.addColorStop(1, 'rgba(148, 170, 204, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, pr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 4. 点击建筑切换静谧夜灯微光（柔边午夜蓝玻璃压暗，零生硬黑框）
    for (const b of this.buildings) {
      const dimAmount = Math.max(0, 1 - b.currentGlow);
      if (dimAmount > 0.04) {
        ctx.save();
        for (const pane of b.dimPanes) {
          const px = r.x + pane.nx * r.w;
          const py = r.y + pane.ny * r.h;
          const pw = pane.nw * r.w;
          const ph = pane.nh * r.h;
          const cx = px + pw * 0.5;
          const cy = py + ph * 0.5;
          const rad = Math.max(pw, ph) * 0.85;
          const dg = ctx.createRadialGradient(cx, cy, Math.min(pw, ph) * 0.15, cx, cy, rad);
          dg.addColorStop(0, `rgba(14, 22, 42, ${(dimAmount * 0.64).toFixed(3)})`);
          dg.addColorStop(0.75, `rgba(18, 28, 52, ${(dimAmount * 0.44).toFixed(3)})`);
          dg.addColorStop(1, 'rgba(18, 28, 52, 0)');
          ctx.fillStyle = dg;
          ctx.fillRect(px - pw * 0.15, py - ph * 0.15, pw * 1.3, ph * 1.3);
        }
        ctx.restore();
      }
    }

    // 5. 谷底纵深极轻薄暖雾空气透视
    this.renderStreetDepthMist(ctx, r, timeSec, windStrength);

    // 6. 门前雪广场动态暖金漫反射光池
    const warmthGain = 1 + this.userWarmthBoost * 0.24;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let bi = 0; bi < this.buildings.length; bi++) {
      const b = this.buildings[bi];
      const glow = b.currentGlow;
      if (glow <= 0.05) continue;
      const pulse = 0.90 + 0.10 * Math.sin(timeSec * (1.8 + bi * 0.45) + bi * 1.7) + b.bloomPulse * 0.35;
      for (const sp of b.snowSpills) {
        const sx = r.x + sp.nx * r.w;
        const sy = r.y + sp.ny * r.h;
        const rx = sp.rxFrac * r.w;
        const ry = sp.ryFrac * r.h;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.scale(1, ry / Math.max(1, rx));
        const sg = ctx.createRadialGradient(0, 0, rx * 0.06, 0, 0, rx);
        const a = Math.min(0.55, sp.intensity * glow * pulse * warmthGain);
        sg.addColorStop(0, `rgba(255, 198, 108, ${a.toFixed(3)})`);
        sg.addColorStop(0.52, `rgba(255, 166, 78, ${(a * 0.42).toFixed(3)})`);
        sg.addColorStop(1, 'rgba(255, 140, 56, 0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();

    // 7. 橱窗与教堂塔楼温暖壁炉呼吸光晕
    for (let bi = 0; bi < this.buildings.length; bi++) {
      const b = this.buildings[bi];
      const glow = b.currentGlow;
      if (glow <= 0.05) continue;
      for (let wi = 0; wi < b.windows.length; wi++) {
        const w = b.windows[wi];
        const flick =
          0.86 +
          0.14 * Math.sin(timeSec * w.flickerSpeed + bi * 2.1 + wi * 1.6) +
          b.bloomPulse * 0.38;
        const wx = r.x + w.nx * r.w;
        const wy = r.y + w.ny * r.h;
        const wr = w.rFrac * r.w * (0.95 + 0.08 * flick);
        drawOpticalGlow(ctx, wx, wy, wr, w.color, Math.min(0.95, w.intensity * glow * flick), Boolean(w.flare));
      }
    }

    // 8. 中世纪锻铁街灯体积光锥与光学星芒
    for (let i = 0; i < this.lanterns.length; i++) {
      const l = this.lanterns[i];
      const b = this.buildings.find((item) => item.id === l.buildingId);
      const bGlow = b ? b.currentGlow : 1;
      const lx = r.x + l.nx * r.w;
      const ly = r.y + l.ny * r.h;
      const candleFlick =
        0.84 +
        0.11 * Math.sin(timeSec * 3.7 + l.phase) +
        0.05 * Math.sin(timeSec * 8.9 + l.phase * 2.3);
      const eff = bGlow * candleFlick;
      if (eff <= 0.08) continue;

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const coneLen = l.coneLenFrac * r.h;
      const coneSpread = l.coneSpreadFrac * r.w;
      const cg = ctx.createLinearGradient(lx, ly, lx, ly + coneLen);
      cg.addColorStop(0, `rgba(255, 208, 124, ${(0.22 * eff).toFixed(3)})`);
      cg.addColorStop(0.45, `rgba(255, 184, 92, ${(0.10 * eff).toFixed(3)})`);
      cg.addColorStop(1, 'rgba(255, 165, 76, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(lx - coneSpread * 0.14, ly);
      ctx.lineTo(lx + coneSpread * 0.14, ly);
      ctx.lineTo(lx + coneSpread, ly + coneLen);
      ctx.lineTo(lx - coneSpread, ly + coneLen);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      drawOpticalGlow(ctx, lx, ly, l.rFrac * r.w * (0.94 + 0.1 * candleFlick), '#ffc462', l.intensity * eff, true);
      drawOpticalGlow(ctx, lx, ly, l.rFrac * r.w * 0.34, '#fff7dc', 0.72 * eff, false);
    }

    // 9. 老城花环与门廊呼吸微星灯珠 + 柔和流光波
    const sweepPos = ((timeSec * 0.14) % 1.45) - 0.2;
    for (let i = 0; i < this.fairyBulbs.length; i++) {
      const bl = this.fairyBulbs[i];
      const b = this.buildings.find((item) => item.id === bl.buildingId);
      const bGlow = b ? b.currentGlow : 1;
      if (bGlow <= 0.08) continue;

      const bx = r.x + bl.nx * r.w;
      const by = r.y + bl.ny * r.h;
      const twinkle = 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(timeSec * bl.speed + bl.phase));
      const waveDist = Math.abs(bl.streetOrder - sweepPos);
      const sweepBoost = waveDist < 0.14 ? (1 - waveDist / 0.14) * 0.42 : 0;
      const intensity = Math.min(1, (0.36 + 0.54 * twinkle + sweepBoost) * bGlow);

      drawOpticalGlow(
        ctx,
        bx,
        by,
        bl.r * scaleK * (0.85 + 0.32 * twinkle + sweepBoost * 0.45),
        bl.color,
        intensity * 0.78,
        bl.flare && intensity > 0.78
      );
    }
  }

  public renderForegroundWarmth(ctx: CanvasRenderingContext2D, timeSec: number): void {
    const r = this.drawRect;
    const scaleK = r.h / 768;
    const bokeh = getBokehSnowSprite();

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.warmMotes.length; i++) {
      const m = this.warmMotes[i];
      const pulse = 0.45 + 0.55 * Math.sin(timeSec * m.speed + m.phase);
      const mx = r.x + m.nx * r.w;
      const my = r.y + m.ny * r.h;
      const rad = m.r * scaleK * (0.88 + 0.22 * pulse);
      if (bokeh) {
        ctx.globalAlpha = m.alpha * pulse * 0.40;
        ctx.drawImage(bokeh, mx - rad, my - rad, rad * 2, rad * 2);
      }
      drawOpticalGlow(ctx, mx, my, rad * 0.85, '#ffd07a', m.alpha * pulse * 0.62, false);
    }
    ctx.restore();

    const fgShop = this.buildings[0];
    const shopGlow = fgShop ? fgShop.currentGlow : 1;
    if (shopGlow > 0.15) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const gx = r.x + r.w * 0.94;
      const gy = r.y + r.h * 0.64;
      const gr = Math.max(this.width * 0.44, 360);
      const spill = ctx.createRadialGradient(gx, gy, 10, gx, gy, gr);
      const a = 0.15 * shopGlow * (1 + this.userWarmthBoost * 0.2);
      spill.addColorStop(0, `rgba(255, 190, 96, ${a.toFixed(3)})`);
      spill.addColorStop(0.45, `rgba(255, 158, 72, ${(a * 0.42).toFixed(3)})`);
      spill.addColorStop(1, 'rgba(255, 130, 54, 0)');
      ctx.fillStyle = spill;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.restore();
    }
  }

  private renderStreetDepthMist(
    ctx: CanvasRenderingContext2D,
    r: { x: number; y: number; w: number; h: number },
    timeSec: number,
    windStrength: number
  ): void {
    const sprite = getMistCloudSprite();
    if (!sprite) return;
    const spec = this.getSpec();
    const vx = r.x + r.w * spec.vanishX;
    const vy = r.y + r.h * spec.vanishY;
    const windDir = windStrength >= 0 ? 1 : -1;
    const driftSpd = 5.0 + Math.abs(windStrength) * 0.11;

    ctx.save();
    for (let i = 0; i < 3; i++) {
      const span = r.w * 0.40;
      const cycle = (((timeSec * driftSpd * (0.65 + i * 0.2) * windDir + i * 160) % span) + span) % span;
      const mx = vx - span * 0.5 + cycle;
      const my = vy + (i - 1) * r.h * 0.025 + Math.sin(timeSec * 0.45 + i) * 5;
      const mw = r.w * (0.21 + i * 0.04);
      const mh = mw * 0.38;
      const edgeFade = Math.sin((cycle / span) * Math.PI);
      ctx.globalAlpha = spec.mistAlpha * edgeFade;
      ctx.drawImage(sprite, mx - mw * 0.5, my - mh * 0.5, mw, mh);
    }
    ctx.restore();
  }
}
