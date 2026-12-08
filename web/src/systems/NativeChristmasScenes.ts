import type { ParallaxWingPair, SceneAuroraConfig, SceneSnowTint } from '../engine/Wallpapers';
import type { TreeLightMode } from '../types';
import {
  drawOpticalGlow,
  getForegroundSnowflakeSprite,
  getMistCloudSprite,
  getWarmCloudSprite,
} from '../utils/OpticalLights';
import { renderVolumetric3DChristmasTree } from './ChristmasTreeSystem';

export type NativeSceneThemeId =
  | 'native-ab-glass-valley'
  | 'native-golden-valley'
  | 'native-twilight-meadow'
  | 'native-chapel-plaza'
  | 'native-alpine-starlight';

/** 独立深度图层视差规格（确保 6~7 个真实空间分离平面，视差系数拉开明显！） */
export interface DepthPlaneSpec {
  id: 'L0-sky' | 'L1-mountains' | 'L2-ridge' | 'L3-village' | 'L4-ground' | 'L6-foreground';
  label: string;
  parallaxX: number;
  parallaxY: number;
  assetUrl?: string;
}

interface HouseWindowGlow {
  rx: number;
  ry: number;
  r: number;
  color: string;
  intensity: number;
  flare?: boolean;
}

interface InteractiveHouseZone {
  id: string;
  /** 归一化点击包围盒 [rx0, ry0, rx1, ry1]（严格随 Layer 3 0.45x 位移！） */
  rx0: number;
  ry0: number;
  rx1: number;
  ry1: number;
  /** 建筑向雪面投射暖光池中心与半径 */
  poolRx: number;
  poolRy: number;
  poolR: number;
  windows: HouseWindowGlow[];
}

interface SkyStyleConfig {
  /** 天穹 4 段垂直渐变色（由天顶到山谷地平线） */
  gradient: [string, string, string, string];
  /** 暖金/极夜体积云风格 */
  warmClouds: boolean;
  cloudOpacity: number;
  cloudCount: number;
  /** 是否在 L0 夜空渲染皎洁圆月 */
  moon?: { rx: number; ry: number; radiusRatio: number };
  /** 山谷地平线柔和辉光色（在远山主峰后方自然透出） */
  horizonGlow?: { rx: number; ry: number; color: string; intensity: number };
  /** 远山(L1)与松林山脊(L2)之间的空气透视山谷薄雾浓度 */
  valleyMistAlpha: number;
  valleyMistColor: string;
}

/** A×B 电影级单底图 + 独立绿幕中景玻璃暖房 + 独立左右非对称前景框景（冰松 + 木廊琉璃风铃）专属配置 */
interface AbCinemaConfig {
  /** L1 (0.12×) 高精远景冬暮山城底图 */
  backdropUrl: string;
  backdropParallaxX: number;
  backdropParallaxY: number;
  /** L1 上左侧石阶木屋的呼吸暖窗与烟囱（随 0.12× 同步位移） */
  bgWarmLights: Array<{ rx: number; ry: number; r: number; color: string; intensity: number; flare?: boolean }>;
  bgChimneys: Array<{ rx: number; ry: number }>;
  /** L3 (0.48×) 独立中景 UE5 极夜玻璃壁炉暖房 */
  conservatory: {
    url: string;
    parallaxX: number;
    parallaxY: number;
    centerRx: number;
    baseRy: number;
    widthRatio: number;
    chimneyLocalRx: number;
    chimneyLocalRy: number;
    fireplaceLocalRx: number;
    fireplaceLocalRy: number;
    windowLocalGlows: Array<{ lx: number; ly: number; r: number; color: string; intensity: number; flare?: boolean }>;
  };
  /** L6 (1.60×) 独立前景左侧落雪冰松与暖金微灯 */
  fgPineLeft: {
    url: string;
    parallaxX: number;
    parallaxY: number;
    widthRatio: number;
    lights: Array<{ lx: number; ly: number; r: number; color: string; intensity: number; flare?: boolean }>;
  };
  /** L6 (1.60×) 独立前景右侧新海诚木廊屋檐与吹制琉璃风铃 */
  fgVerandaRight: {
    url: string;
    parallaxX: number;
    parallaxY: number;
    widthRatio: number;
    chimeSparkles: Array<{ lx: number; ly: number; r: number; color: string; intensity: number }>;
  };
}

interface NativeSceneConfig {
  id: NativeSceneThemeId;
  /** 可选 A×B 旗舰电影级非对称分层架构（开启时接管 L0~L6 专属渲染） */
  abCinema?: AbCinemaConfig;
  /** 兜底整图（仅在独立深度层 PNG 首帧尚未解码完成时过渡显示，绝非最终呈现！） */
  fallbackBackdropUrl: string;
  /** 真正物理分离的 4 张透明 PNG 深度图层（含左右 138px 出血边，统一 1652x768！） */
  layers: {
    mountainsL1: string; // 0.09x 锐利远方雪山主峰
    ridgeL2: string;     // 0.22x 中远景松林山脊与远村灯火
    villageL3: string;   // 0.45x 中景童话圣诞木屋/教堂建筑群
    groundL4: string;    // 0.76x 近中景起伏雪地广场、蜿蜒暖灯雪路与路灯
  };
  /** 极前景厚涂覆雪大松树翼（1.64x~1.70x 最高层间差速位移） */
  fgWings: ParallaxWingPair;
  /** Layer 0 动态星空/极光/体积云天穹配置 */
  sky: SkyStyleConfig;
  /** 3D 体积主角圣诞树在 Layer 4 (0.76x) 雪地广场的精确锚点 */
  treePos: { rx: number; ry: number; scale: number };
  /** 归属 Layer 2 (0.22x) 的远方村落星点微灯 */
  farVillageLights: Array<{ rx: number; ry: number; r: number; color: string; intensity: number }>;
  /** 归属 Layer 3 (0.45x) 的可交互中景木屋/教堂暖窗与雪面暖光池 */
  houseZones: InteractiveHouseZone[];
  /** 归属 Layer 3 (0.45x) 的木屋烟囱口坐标（随 0.45x 建筑精确同步飘升炊烟！） */
  chimneys: Array<{ rx: number; ry: number }>;
  /** 归属 Layer 4 (0.76x) 的近中景路灯与蜿蜒雪路暖光呼吸 */
  groundLights: Array<{ rx: number; ry: number; r: number; color: string; intensity: number; flare?: boolean }>;
  /** 归属 Layer 4 (0.76x) 远处发光雪道上缓缓滑行的圣诞红雪橇 */
  sleighPath?: { x0: number; y0: number; x1: number; y1: number; scale0: number; scale1: number };
  aurora: SceneAuroraConfig;
  snowTint: SceneSnowTint;
  goldenStardust: number;
  warmBoost: number;
}

interface NativeSmokePuff {
  rx: number;
  ry: number;
  vx: number;
  vy: number;
  r: number;
  curlPhase: number;
  age: number;
  maxAge: number;
}

interface SkyStar {
  rx: number;
  ry: number;
  r: number;
  phase: number;
  speed: number;
  color: string;
  sparkle: boolean;
}

interface FgSnowflake {
  rx: number;
  ry: number;
  size: number;
  speedY: number;
  driftPhase: number;
  driftAmp: number;
  rot: number;
  rotSpeed: number;
  alpha: number;
}

/** 深度分层 PNG 的统一原始基准尺寸与左右出血像素（与 decompose_scenes.py 严格一致） */
const ORIG_W = 1376;
const ORIG_H = 768;
const BLEED_X = 138;

/** 7 层空间深度平面统一视差倍率（鼠标移动时每层产生肉眼清晰可辨的错位遮挡！） */
export const DEPTH_PARALLAX = {
  L0_SKY_X: 0.02,
  L0_SKY_Y: 0.01,
  L1_MOUNTAINS_X: 0.09,
  L1_MOUNTAINS_Y: 0.035,
  L2_RIDGE_X: 0.22,
  L2_RIDGE_Y: 0.08,
  L3_VILLAGE_X: 0.45,
  L3_VILLAGE_Y: 0.15,
  L4_GROUND_X: 0.76,
  L4_GROUND_Y: 0.24,
  L6_FOREGROUND_X: 1.66,
  L6_FOREGROUND_Y: 0.50,
} as const;

const FG_WARM_PINES: ParallaxWingPair = {
  leftUrl: 'layers/game-fg-warm-left.png',
  rightUrl: 'layers/game-fg-warm-right.png',
  parallaxX: 1.66,
  parallaxY: 0.50,
  scale: 1.12,
  outwardPushRatio: 0.155,
  verticalOffsetRatio: 0.015,
  blurPx: 0,
  opacity: 0.98,
  windSwayAmp: 2.8,
  leftLights: [
    { rx: 0.24, ry: 0.12, r: 22, color: '#ff4252', intensity: 0.82, flare: true },
    { rx: 0.19, ry: 0.34, r: 24, color: '#ffc254', intensity: 0.86, flare: true },
    { rx: 0.36, ry: 0.52, r: 22, color: '#ff4252', intensity: 0.80, flare: true },
    { rx: 0.58, ry: 0.46, r: 19, color: '#ffd875', intensity: 0.74 },
  ],
  rightLights: [
    { rx: 0.78, ry: 0.12, r: 22, color: '#ff4252', intensity: 0.82, flare: true },
    { rx: 0.86, ry: 0.34, r: 24, color: '#ffc254', intensity: 0.86, flare: true },
    { rx: 0.74, ry: 0.50, r: 22, color: '#ff4252', intensity: 0.82, flare: true },
    { rx: 0.44, ry: 0.56, r: 19, color: '#ffd875', intensity: 0.74 },
  ],
};

const FG_TWILIGHT_PINES: ParallaxWingPair = {
  ...FG_WARM_PINES,
  leftUrl: 'layers/game-fg-twilight-left.png',
  rightUrl: 'layers/game-fg-twilight-right.png',
  parallaxX: 1.68,
  outwardPushRatio: 0.165,
};

const FG_SAPPHIRE_PINES: ParallaxWingPair = {
  ...FG_WARM_PINES,
  leftUrl: 'layers/game-fg-sapphire-left.png',
  rightUrl: 'layers/game-fg-sapphire-right.png',
  parallaxX: 1.70,
  outwardPushRatio: 0.16,
};

/** 5 套真多层空间深度分离 3A 暖冬圣诞场景配置（含全新 #1 默认旗舰：A×B 极夜琉璃山城） */
export const NATIVE_SCENE_CONFIGS: Record<NativeSceneThemeId, NativeSceneConfig> = {
  'native-ab-glass-valley': {
    id: 'native-ab-glass-valley',
    fallbackBackdropUrl: 'wallpapers/ab-fusion-valley.jpg',
    layers: {
      mountainsL1: 'wallpapers/ab-fusion-valley.jpg',
      ridgeL2: 'wallpapers/ab-fusion-valley.jpg',
      villageL3: 'layers/ab-mid-conservatory.png',
      groundL4: 'layers/ab-fg-veranda-right.png',
    },
    fgWings: FG_WARM_PINES,
    abCinema: {
      backdropUrl: 'wallpapers/ab-fusion-valley.jpg',
      backdropParallaxX: 0.12,
      backdropParallaxY: 0.045,
      bgWarmLights: [
        { rx: 0.150, ry: 0.506, r: 0.034, color: '#ffbe55', intensity: 0.44 },
        { rx: 0.112, ry: 0.508, r: 0.028, color: '#ffb84d', intensity: 0.36 },
        { rx: 0.160, ry: 0.426, r: 0.024, color: '#ffc862', intensity: 0.36 },
        { rx: 0.134, ry: 0.630, r: 0.040, color: '#ffc966', intensity: 0.52, flare: true },
        { rx: 0.272, ry: 0.504, r: 0.032, color: '#ffbe55', intensity: 0.42, flare: true },
        { rx: 0.312, ry: 0.504, r: 0.026, color: '#ffba4c', intensity: 0.34 },
        { rx: 0.228, ry: 0.412, r: 0.024, color: '#ffc258', intensity: 0.32 },
        { rx: 0.432, ry: 0.548, r: 0.024, color: '#ffcf74', intensity: 0.26 },
        { rx: 0.485, ry: 0.562, r: 0.022, color: '#ffcf74', intensity: 0.24 },
      ],
      bgChimneys: [
        { rx: 0.090, ry: 0.312 },
        { rx: 0.318, ry: 0.402 },
      ],
      conservatory: {
        url: 'layers/ab-mid-conservatory.png',
        parallaxX: 0.48,
        parallaxY: 0.16,
        centerRx: 0.715,
        baseRy: 0.790,
        widthRatio: 0.335,
        chimneyLocalRx: 0.620,
        chimneyLocalRy: 0.055,
        fireplaceLocalRx: 0.585,
        fireplaceLocalRy: 0.655,
        windowLocalGlows: [
          { lx: 0.585, ly: 0.655, r: 0.175, color: '#ffad38', intensity: 0.62, flare: true },
          { lx: 0.405, ly: 0.555, r: 0.135, color: '#ffc866', intensity: 0.42 },
          { lx: 0.285, ly: 0.565, r: 0.125, color: '#ffbe52', intensity: 0.38 },
          { lx: 0.705, ly: 0.575, r: 0.125, color: '#ffb84a', intensity: 0.40 },
          { lx: 0.305, ly: 0.285, r: 0.110, color: '#ffd078', intensity: 0.34 },
        ],
      },
      fgPineLeft: {
        url: 'layers/ab-fg-pine-left.png',
        parallaxX: 1.60,
        parallaxY: 0.48,
        widthRatio: 0.285,
        lights: [
          { lx: 0.195, ly: 0.215, r: 22, color: '#ffd984', intensity: 0.78, flare: true },
          { lx: 0.255, ly: 0.445, r: 24, color: '#ffcf70', intensity: 0.82, flare: true },
          { lx: 0.185, ly: 0.530, r: 20, color: '#ffe6a8', intensity: 0.74 },
          { lx: 0.095, ly: 0.605, r: 22, color: '#ffd478', intensity: 0.76, flare: true },
          { lx: 0.072, ly: 0.765, r: 20, color: '#ffdf92', intensity: 0.72 },
        ],
      },
      fgVerandaRight: {
        url: 'layers/ab-fg-veranda-right.png',
        parallaxX: 1.60,
        parallaxY: 0.48,
        widthRatio: 0.385,
        chimeSparkles: [
          { lx: 0.545, ly: 0.505, r: 28, color: '#ffd884', intensity: 0.62 },
          { lx: 0.785, ly: 0.495, r: 30, color: '#ffce70', intensity: 0.66 },
          { lx: 0.790, ly: 0.740, r: 34, color: '#d8ecff', intensity: 0.52 },
          { lx: 0.545, ly: 0.815, r: 18, color: '#fff3d4', intensity: 0.58 },
        ],
      },
    },
    sky: {
      gradient: ['#050e24', '#0b1e44', '#163566', '#2e4e7c'],
      warmClouds: false,
      cloudOpacity: 0.26,
      cloudCount: 4,
      valleyMistAlpha: 0.14,
      valleyMistColor: 'rgba(130, 166, 224, 0.20)',
    },
    // 主角 3D 圣诞树稳健优雅立于玻璃暖房左前侧开阔雪原（绝不挡住暖房壁炉与冰河！）
    treePos: { rx: 0.495, ry: 0.885, scale: 0.88 },
    farVillageLights: [],
    houseZones: [],
    chimneys: [],
    groundLights: [],
    aurora: {
      colors: ['rgba(68, 242, 188, 0.34)', 'rgba(66, 198, 240, 0.24)', 'rgba(156, 118, 255, 0.18)'],
      maxHeightRatio: 0.40,
      opacity: 0.82,
    },
    snowTint: {
      highlight: 'rgba(246, 242, 240, 0.94)',
      mid: 'rgba(176, 198, 232, 0.90)',
      shadow: 'rgba(72, 98, 148, 0.94)',
      deep: 'rgba(26, 40, 74, 0.97)',
      rim: 'rgba(255, 226, 168, 0.86)',
    },
    goldenStardust: 0.76,
    warmBoost: 0.14,
  },

  'native-golden-valley': {
    id: 'native-golden-valley',
    fallbackBackdropUrl: 'wallpapers/orig-golden-valley.jpg',
    layers: {
      mountainsL1: 'layers/scenes/golden-valley-L1-mountains.png',
      ridgeL2: 'layers/scenes/golden-valley-L2-ridge.png',
      villageL3: 'layers/scenes/golden-valley-L3-village.png',
      groundL4: 'layers/scenes/golden-valley-L4-ground.png',
    },
    fgWings: FG_WARM_PINES,
    sky: {
      gradient: ['#050e20', '#0c1f3c', '#1d3756', '#7b624e'],
      warmClouds: true,
      cloudOpacity: 0.52,
      cloudCount: 5,
      horizonGlow: { rx: 0.60, ry: 0.52, color: '#ffbe66', intensity: 0.48 },
      valleyMistAlpha: 0.24,
      valleyMistColor: 'rgba(154, 184, 224, 0.26)',
    },
    treePos: { rx: 0.675, ry: 0.818, scale: 1.15 },
    farVillageLights: [
      { rx: 0.11, ry: 0.555, r: 0.022, color: '#ffcf70', intensity: 0.42 },
      { rx: 0.23, ry: 0.545, r: 0.020, color: '#ffc860', intensity: 0.36 },
      { rx: 0.768, ry: 0.658, r: 0.018, color: '#ffd278', intensity: 0.34 },
      { rx: 0.815, ry: 0.662, r: 0.020, color: '#ffc860', intensity: 0.36 },
    ],
    houseZones: [
      {
        id: 'gv-left-chalet',
        rx0: 0.08,
        ry0: 0.54,
        rx1: 0.35,
        ry1: 0.86,
        poolRx: 0.21,
        poolRy: 0.84,
        poolR: 0.13,
        windows: [
          { rx: 0.132, ry: 0.692, r: 0.036, color: '#ffbe4f', intensity: 0.52, flare: true },
          { rx: 0.132, ry: 0.790, r: 0.044, color: '#ffb544', intensity: 0.56 },
          { rx: 0.198, ry: 0.785, r: 0.038, color: '#ffbe4f', intensity: 0.48 },
          { rx: 0.242, ry: 0.780, r: 0.040, color: '#ffc458', intensity: 0.52 },
          { rx: 0.288, ry: 0.676, r: 0.034, color: '#ffc458', intensity: 0.48 },
          { rx: 0.338, ry: 0.758, r: 0.028, color: '#ffd070', intensity: 0.55, flare: true },
        ],
      },
      {
        id: 'gv-right-chalets',
        rx0: 0.82,
        ry0: 0.58,
        rx1: 0.99,
        ry1: 0.74,
        poolRx: 0.91,
        poolRy: 0.73,
        poolR: 0.095,
        windows: [
          { rx: 0.858, ry: 0.672, r: 0.028, color: '#ffbe52', intensity: 0.44 },
          { rx: 0.918, ry: 0.680, r: 0.032, color: '#ffbc4d', intensity: 0.48 },
          { rx: 0.962, ry: 0.685, r: 0.030, color: '#ffc458', intensity: 0.46 },
        ],
      },
    ],
    chimneys: [
      { rx: 0.188, ry: 0.548 },
      { rx: 0.883, ry: 0.580 },
    ],
    groundLights: [
      { rx: 0.545, ry: 0.692, r: 0.036, color: '#ffd272', intensity: 0.38 },
      { rx: 0.495, ry: 0.660, r: 0.030, color: '#ffcb66', intensity: 0.32 },
      { rx: 0.562, ry: 0.625, r: 0.024, color: '#ffda88', intensity: 0.26 },
      { rx: 0.371, ry: 0.778, r: 0.044, color: '#ffb84d', intensity: 0.50, flare: true },
      { rx: 0.396, ry: 0.892, r: 0.036, color: '#ffbe55', intensity: 0.44, flare: true },
      { rx: 0.542, ry: 0.860, r: 0.040, color: '#ffb84d', intensity: 0.44, flare: true },
      { rx: 0.658, ry: 0.942, r: 0.042, color: '#ffbe55', intensity: 0.44, flare: true },
    ],
    sleighPath: { x0: 0.54, y0: 0.69, x1: 0.46, y1: 0.88, scale0: 0.50, scale1: 0.92 },
    aurora: {
      colors: ['rgba(78, 240, 198, 0.36)', 'rgba(84, 198, 232, 0.24)', 'rgba(255, 194, 122, 0.16)'],
      maxHeightRatio: 0.44,
      opacity: 0.86,
    },
    snowTint: {
      highlight: 'rgba(255, 244, 222, 0.94)',
      mid: 'rgba(222, 200, 180, 0.88)',
      shadow: 'rgba(116, 110, 118, 0.92)',
      deep: 'rgba(40, 44, 58, 0.96)',
      rim: 'rgba(255, 228, 166, 0.86)',
    },
    goldenStardust: 0.70,
    warmBoost: 0.18,
  },

  'native-chapel-plaza': {
    id: 'native-chapel-plaza',
    fallbackBackdropUrl: 'wallpapers/orig-chapel-plaza.jpg',
    layers: {
      mountainsL1: 'layers/scenes/chapel-plaza-L1-mountains.png',
      ridgeL2: 'layers/scenes/chapel-plaza-L2-ridge.png',
      villageL3: 'layers/scenes/chapel-plaza-L3-village.png',
      groundL4: 'layers/scenes/chapel-plaza-L4-ground.png',
    },
    fgWings: FG_SAPPHIRE_PINES,
    sky: {
      gradient: ['#05102b', '#0b2254', '#163a7c', '#25539e'],
      warmClouds: false,
      cloudOpacity: 0.38,
      cloudCount: 4,
      horizonGlow: { rx: 0.50, ry: 0.50, color: '#64a2f0', intensity: 0.26 },
      valleyMistAlpha: 0.26,
      valleyMistColor: 'rgba(118, 162, 232, 0.28)',
    },
    treePos: { rx: 0.496, ry: 0.785, scale: 1.20 },
    farVillageLights: [
      { rx: 0.352, ry: 0.530, r: 0.015, color: '#ffd27a', intensity: 0.38 },
      { rx: 0.388, ry: 0.525, r: 0.015, color: '#ffc966', intensity: 0.36 },
      { rx: 0.422, ry: 0.535, r: 0.015, color: '#ffd47e', intensity: 0.36 },
      { rx: 0.438, ry: 0.576, r: 0.018, color: '#ffbe55', intensity: 0.40 },
      { rx: 0.032, ry: 0.445, r: 0.020, color: '#ffbe55', intensity: 0.38 },
      { rx: 0.102, ry: 0.468, r: 0.020, color: '#ffbe55', intensity: 0.36 },
    ],
    houseZones: [
      {
        id: 'cp-left-chalets',
        rx0: 0.00,
        ry0: 0.49,
        rx1: 0.37,
        ry1: 0.75,
        poolRx: 0.145,
        poolRy: 0.745,
        poolR: 0.125,
        windows: [
          { rx: 0.135, ry: 0.618, r: 0.034, color: '#ffc052', intensity: 0.50 },
          { rx: 0.178, ry: 0.618, r: 0.032, color: '#ffc052', intensity: 0.48 },
          { rx: 0.122, ry: 0.700, r: 0.038, color: '#ffb848', intensity: 0.54 },
          { rx: 0.180, ry: 0.698, r: 0.036, color: '#ffb848', intensity: 0.52 },
          { rx: 0.075, ry: 0.695, r: 0.034, color: '#ffc052', intensity: 0.48 },
          { rx: 0.258, ry: 0.612, r: 0.028, color: '#ffbe52', intensity: 0.42 },
          { rx: 0.335, ry: 0.665, r: 0.032, color: '#ffba4c', intensity: 0.46 },
        ],
      },
      {
        id: 'cp-right-chapel',
        rx0: 0.70,
        ry0: 0.08,
        rx1: 0.96,
        ry1: 0.61,
        poolRx: 0.825,
        poolRy: 0.595,
        poolR: 0.135,
        windows: [
          { rx: 0.764, ry: 0.360, r: 0.044, color: '#ffde86', intensity: 0.56, flare: true },
          { rx: 0.793, ry: 0.448, r: 0.052, color: '#ffc255', intensity: 0.60, flare: true },
          { rx: 0.822, ry: 0.532, r: 0.034, color: '#ffba48', intensity: 0.48 },
          { rx: 0.862, ry: 0.530, r: 0.034, color: '#ffba48', intensity: 0.48 },
          { rx: 0.886, ry: 0.530, r: 0.032, color: '#ffba48', intensity: 0.46 },
        ],
      },
    ],
    chimneys: [
      { rx: 0.082, ry: 0.502 },
      { rx: 0.218, ry: 0.538 },
    ],
    groundLights: [
      { rx: 0.312, ry: 0.666, r: 0.048, color: '#ffc255', intensity: 0.56, flare: true },
      { rx: 0.417, ry: 0.624, r: 0.042, color: '#ffc255', intensity: 0.50, flare: true },
      { rx: 0.597, ry: 0.618, r: 0.042, color: '#ffc255', intensity: 0.50, flare: true },
      { rx: 0.720, ry: 0.688, r: 0.048, color: '#ffc255', intensity: 0.56, flare: true },
    ],
    aurora: {
      colors: ['rgba(86, 240, 212, 0.36)', 'rgba(98, 174, 255, 0.26)', 'rgba(186, 134, 255, 0.18)'],
      maxHeightRatio: 0.46,
      opacity: 0.86,
    },
    snowTint: {
      highlight: 'rgba(255, 245, 228, 0.94)',
      mid: 'rgba(196, 206, 228, 0.88)',
      shadow: 'rgba(90, 110, 152, 0.92)',
      deep: 'rgba(32, 44, 76, 0.96)',
      rim: 'rgba(255, 232, 176, 0.84)',
    },
    goldenStardust: 0.64,
    warmBoost: 0.16,
  },

  'native-twilight-meadow': {
    id: 'native-twilight-meadow',
    fallbackBackdropUrl: 'wallpapers/orig-twilight-meadow.jpg',
    layers: {
      mountainsL1: 'layers/scenes/twilight-meadow-L1-mountains.png',
      ridgeL2: 'layers/scenes/twilight-meadow-L2-ridge.png',
      villageL3: 'layers/scenes/twilight-meadow-L3-village.png',
      groundL4: 'layers/scenes/twilight-meadow-L4-ground.png',
    },
    fgWings: FG_TWILIGHT_PINES,
    sky: {
      gradient: ['#0d203e', '#264466', '#ba7e5a', '#ffcf76'],
      warmClouds: true,
      cloudOpacity: 0.88,
      cloudCount: 7,
      horizonGlow: { rx: 0.47, ry: 0.38, color: '#ffd87e', intensity: 0.68 },
      valleyMistAlpha: 0.22,
      valleyMistColor: 'rgba(255, 212, 152, 0.24)',
    },
    treePos: { rx: 0.465, ry: 0.800, scale: 1.16 },
    farVillageLights: [
      { rx: 0.370, ry: 0.688, r: 0.018, color: '#ffcb62', intensity: 0.36 },
      { rx: 0.405, ry: 0.690, r: 0.016, color: '#ffcb62', intensity: 0.34 },
      { rx: 0.553, ry: 0.652, r: 0.022, color: '#ffc252', intensity: 0.40 },
    ],
    houseZones: [
      {
        id: 'tm-left-village',
        rx0: 0.01,
        ry0: 0.51,
        rx1: 0.35,
        ry1: 0.81,
        poolRx: 0.14,
        poolRy: 0.77,
        poolR: 0.125,
        windows: [
          { rx: 0.066, ry: 0.642, r: 0.044, color: '#ffc255', intensity: 0.54, flare: true },
          { rx: 0.138, ry: 0.630, r: 0.032, color: '#ffb848', intensity: 0.46 },
          { rx: 0.205, ry: 0.672, r: 0.034, color: '#ffc255', intensity: 0.46 },
          { rx: 0.305, ry: 0.688, r: 0.030, color: '#ffbe52', intensity: 0.42 },
        ],
      },
      {
        id: 'tm-right-village',
        rx0: 0.57,
        ry0: 0.32,
        rx1: 0.99,
        ry1: 0.85,
        poolRx: 0.82,
        poolRy: 0.80,
        poolR: 0.14,
        windows: [
          { rx: 0.628, ry: 0.646, r: 0.038, color: '#ffbe52', intensity: 0.48 },
          { rx: 0.688, ry: 0.580, r: 0.034, color: '#ffbc4d', intensity: 0.46 },
          { rx: 0.758, ry: 0.600, r: 0.046, color: '#ffc458', intensity: 0.54, flare: true },
          { rx: 0.815, ry: 0.658, r: 0.050, color: '#ffc458', intensity: 0.58, flare: true },
          { rx: 0.908, ry: 0.578, r: 0.036, color: '#ffbe4f', intensity: 0.50 },
          { rx: 0.892, ry: 0.720, r: 0.042, color: '#ffb846', intensity: 0.54 },
          { rx: 0.935, ry: 0.722, r: 0.042, color: '#ffb846', intensity: 0.54 },
        ],
      },
    ],
    chimneys: [
      { rx: 0.086, ry: 0.520 },
      { rx: 0.288, ry: 0.614 },
      { rx: 0.736, ry: 0.486 },
      { rx: 0.840, ry: 0.390 },
    ],
    groundLights: [
      { rx: 0.465, ry: 0.815, r: 0.12, color: '#ffd984', intensity: 0.20 },
    ],
    aurora: {
      colors: ['rgba(124, 238, 198, 0.24)', 'rgba(174, 222, 198, 0.16)', 'rgba(255, 208, 132, 0.16)'],
      maxHeightRatio: 0.34,
      opacity: 0.58,
    },
    snowTint: {
      highlight: 'rgba(255, 246, 220, 0.94)',
      mid: 'rgba(228, 208, 186, 0.88)',
      shadow: 'rgba(124, 122, 132, 0.92)',
      deep: 'rgba(54, 58, 74, 0.96)',
      rim: 'rgba(255, 230, 158, 0.88)',
    },
    goldenStardust: 0.86,
    warmBoost: 0.18,
  },

  'native-alpine-starlight': {
    id: 'native-alpine-starlight',
    fallbackBackdropUrl: 'wallpapers/game-alpine-valley.jpg',
    layers: {
      mountainsL1: 'layers/scenes/alpine-starlight-L1-mountains.png',
      ridgeL2: 'layers/scenes/alpine-starlight-L2-ridge.png',
      villageL3: 'layers/scenes/alpine-starlight-L3-village.png',
      groundL4: 'layers/scenes/alpine-starlight-L4-ground.png',
    },
    fgWings: { ...FG_WARM_PINES, parallaxX: 1.66, outwardPushRatio: 0.14 },
    sky: {
      gradient: ['#04131c', '#0b2736', '#164252', '#2b616e'],
      warmClouds: false,
      cloudOpacity: 0.42,
      cloudCount: 5,
      moon: { rx: 0.665, ry: 0.185, radiusRatio: 0.026 },
      horizonGlow: { rx: 0.56, ry: 0.48, color: '#84d8de', intensity: 0.28 },
      valleyMistAlpha: 0.32,
      valleyMistColor: 'rgba(136, 196, 206, 0.30)',
    },
    treePos: { rx: 0.585, ry: 0.818, scale: 1.08 },
    farVillageLights: [
      { rx: 0.478, ry: 0.585, r: 0.018, color: '#ffd478', intensity: 0.36 },
      { rx: 0.528, ry: 0.602, r: 0.020, color: '#ffcb62', intensity: 0.38 },
      { rx: 0.578, ry: 0.556, r: 0.018, color: '#ffd478', intensity: 0.34 },
      { rx: 0.632, ry: 0.548, r: 0.018, color: '#ffd478', intensity: 0.34 },
    ],
    houseZones: [
      {
        id: 'as-left-chalets',
        rx0: 0.09,
        ry0: 0.48,
        rx1: 0.44,
        ry1: 0.75,
        poolRx: 0.26,
        poolRy: 0.73,
        poolR: 0.12,
        windows: [
          { rx: 0.158, ry: 0.592, r: 0.032, color: '#ffbe52', intensity: 0.48 },
          { rx: 0.222, ry: 0.680, r: 0.036, color: '#ffb848', intensity: 0.50 },
          { rx: 0.388, ry: 0.665, r: 0.034, color: '#ffc052', intensity: 0.48 },
          { rx: 0.442, ry: 0.648, r: 0.036, color: '#ffd070', intensity: 0.52, flare: true },
        ],
      },
      {
        id: 'as-right-chalets',
        rx0: 0.66,
        ry0: 0.42,
        rx1: 0.99,
        ry1: 0.76,
        poolRx: 0.84,
        poolRy: 0.73,
        poolR: 0.12,
        windows: [
          { rx: 0.773, ry: 0.648, r: 0.038, color: '#ffc255', intensity: 0.54, flare: true },
          { rx: 0.860, ry: 0.570, r: 0.034, color: '#ffbe50', intensity: 0.50 },
          { rx: 0.872, ry: 0.678, r: 0.042, color: '#ffb848', intensity: 0.54 },
          { rx: 0.968, ry: 0.676, r: 0.032, color: '#ffbc4c', intensity: 0.46 },
        ],
      },
    ],
    chimneys: [
      { rx: 0.258, ry: 0.485 },
      { rx: 0.955, ry: 0.422 },
    ],
    groundLights: [
      { rx: 0.585, ry: 0.82, r: 0.10, color: '#ffe4a2', intensity: 0.18 },
    ],
    sleighPath: { x0: 0.57, y0: 0.66, x1: 0.48, y1: 0.86, scale0: 0.46, scale1: 0.86 },
    aurora: {
      colors: ['rgba(78, 242, 204, 0.36)', 'rgba(76, 188, 238, 0.24)', 'rgba(255, 194, 122, 0.14)'],
      maxHeightRatio: 0.46,
      opacity: 0.86,
    },
    snowTint: {
      highlight: 'rgba(255, 246, 228, 0.94)',
      mid: 'rgba(196, 212, 224, 0.88)',
      shadow: 'rgba(84, 114, 134, 0.92)',
      deep: 'rgba(26, 46, 66, 0.96)',
      rim: 'rgba(255, 236, 188, 0.80)',
    },
    goldenStardust: 0.66,
    warmBoost: 0.18,
  },
};

export function isNativeSceneId(id: string): id is NativeSceneThemeId {
  return id in NATIVE_SCENE_CONFIGS;
}

function createSeededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * 真 7 层空间深度分离 3A 圣诞立体场景渲染引擎
 * - Layer 0 (0.02×)：实时动态星空 + 流动垂直极光幕帘 + 体积暖光/极夜云层 + 圆月 + 偶发流星
 * - Layer 1 (0.09×)：独立透明通道锐利远方雪山主峰层（边缘干净无糊，真实遮挡后方极光与云层）
 * - Layer 2 (0.22×)：独立中远景松林山脊与远村星点灯火层 + 山谷空气透视薄雾
 * - Layer 3 (0.45×)：独立中景童话圣诞木屋/教堂建筑群（实时壁炉闪烁暖窗 + 卷曲飘升烟囱炊烟 + 雪面暖光池 + 点击开关灯！）
 * - Layer 4 (0.76×)：独立近中景起伏雪地广场、蜿蜒暖灯雪路（带远行红雪橇）与真 3D 体积投影立体主角圣诞树
 * - Layer 6 (1.66×~1.70×)：独立前景暖光厚涂大松树翼 + 近镜头柔和景深大雪花
 */
export class NativeChristmasScenes {
  private width = 1280;
  private height = 720;
  private imgCache = new Map<string, HTMLImageElement>();
  private loadingUrls = new Set<string>();
  /** 基准原始画幅覆盖矩形（用于把 1376x768 归一化坐标精确映射到任意屏幕比例！） */
  private baseRect = { x: 0, y: 0, w: 1280, h: 720 };

  private skyStars: SkyStar[] = [];
  private fgFlakes: FgSnowflake[] = [];
  private smokePuffs: NativeSmokePuff[] = [];
  private smokeAccum = 0;
  private activeSmokeTheme = '';

  /** 记录每栋中景木屋/教堂的独立亮灯状态覆盖（用户点击可交互开关！） */
  private houseLightOverrides = new Map<string, boolean>();
  private globalHouseLightsOn = true;

  private heroShakeAngle = 0;
  private heroShakeVel = 0;
  private heroTreeModeIdx = 0;
  private heroGustForce = 0.45;
  private heroGustTarget = 0.55;
  private heroGustTimer = 2.0;
  private heroPresentBounce = 0;
  private distantSleighPhase = 0.22;

  constructor(width: number, height: number) {
    this.initSkyStars();
    this.initForegroundSnowflakes();
    this.resize(width, height);
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(320, Math.round(width));
    this.height = Math.max(240, Math.round(height));
    this.recomputeBaseRect();
  }

  private recomputeBaseRect(): void {
    const imgRatio = ORIG_W / ORIG_H;
    const viewRatio = this.width / Math.max(1, this.height);
    // 略放大 1.06 以留出最高 150% 垂直视差余量（左右已有 138px 独立出血边，150% 拉满也 0 露黑边！）
    const safeZoom = 1.06;
    let drawW: number;
    let drawH: number;
    if (viewRatio > imgRatio) {
      drawW = this.width * safeZoom;
      drawH = drawW / imgRatio;
    } else {
      drawH = this.height * safeZoom;
      drawW = drawH * imgRatio;
    }
    this.baseRect = {
      x: (this.width - drawW) * 0.5,
      y: (this.height - drawH) * 0.5,
      w: drawW,
      h: drawH,
    };
  }

  private initSkyStars(): void {
    const rand = createSeededRand(20261224);
    const palette = ['#ffffff', '#fff2cc', '#cfe8ff', '#ffe2a8', '#d8f0ff'];
    this.skyStars = [];
    for (let i = 0; i < 165; i++) {
      this.skyStars.push({
        rx: rand(),
        ry: Math.pow(rand(), 1.15) * 0.56,
        r: 0.65 + rand() * 1.65,
        phase: rand() * Math.PI * 2,
        speed: 0.9 + rand() * 2.2,
        color: palette[Math.floor(rand() * palette.length)],
        sparkle: i % 11 === 0,
      });
    }
  }

  private initForegroundSnowflakes(): void {
    const rand = createSeededRand(887766);
    this.fgFlakes = [];
    for (let i = 0; i < 14; i++) {
      this.fgFlakes.push({
        rx: rand(),
        ry: rand(),
        size: 26 + rand() * 34,
        speedY: 0.032 + rand() * 0.036,
        driftPhase: rand() * Math.PI * 2,
        driftAmp: 0.015 + rand() * 0.022,
        rot: rand() * Math.PI * 2,
        rotSpeed: (rand() - 0.5) * 0.55,
        alpha: 0.24 + rand() * 0.24,
      });
    }
  }

  private getOrLoadImg(url: string): HTMLImageElement | null {
    const cached = this.imgCache.get(url);
    if (cached && cached.complete && cached.naturalWidth > 0) return cached;
    if (!this.loadingUrls.has(url) && typeof Image !== 'undefined') {
      this.loadingUrls.add(url);
      const img = new Image();
      img.onload = () => {
        this.imgCache.set(url, img);
      };
      img.src = url;
    }
    return null;
  }

  /** 返回指定主题的 6~7 层空间深度平面配置（供单测与工具核验多平面视差拉开度） */
  public getDepthPlaneSpecs(themeId: NativeSceneThemeId): DepthPlaneSpec[] {
    const cfg = NATIVE_SCENE_CONFIGS[themeId];
    if (cfg.abCinema) {
      const ab = cfg.abCinema;
      return [
        { id: 'L0-sky', label: '暮夜星空与WebGL体积极光', parallaxX: 0.03, parallaxY: 0.015 },
        { id: 'L1-mountains', label: '远景冬暮山城雪谷', parallaxX: ab.backdropParallaxX, parallaxY: ab.backdropParallaxY, assetUrl: ab.backdropUrl },
        { id: 'L2-ridge', label: '中远雪雾与冰河光韵', parallaxX: 0.24, parallaxY: 0.08 },
        { id: 'L3-village', label: '中景UE5极夜玻璃壁炉暖房', parallaxX: ab.conservatory.parallaxX, parallaxY: ab.conservatory.parallaxY, assetUrl: ab.conservatory.url },
        { id: 'L4-ground', label: '近中景雪原与3D电影圣诞树', parallaxX: 0.74, parallaxY: 0.22 },
        { id: 'L6-foreground', label: '前景落雪冰松与木廊琉璃风铃', parallaxX: ab.fgVerandaRight.parallaxX, parallaxY: ab.fgVerandaRight.parallaxY, assetUrl: ab.fgVerandaRight.url },
      ];
    }
    return [
      { id: 'L0-sky', label: '动态星空极光云层', parallaxX: DEPTH_PARALLAX.L0_SKY_X, parallaxY: DEPTH_PARALLAX.L0_SKY_Y },
      { id: 'L1-mountains', label: '远方雪山主峰', parallaxX: DEPTH_PARALLAX.L1_MOUNTAINS_X, parallaxY: DEPTH_PARALLAX.L1_MOUNTAINS_Y, assetUrl: cfg.layers.mountainsL1 },
      { id: 'L2-ridge', label: '中远景松林山脊与远村', parallaxX: DEPTH_PARALLAX.L2_RIDGE_X, parallaxY: DEPTH_PARALLAX.L2_RIDGE_Y, assetUrl: cfg.layers.ridgeL2 },
      { id: 'L3-village', label: '中景童话木屋与教堂', parallaxX: DEPTH_PARALLAX.L3_VILLAGE_X, parallaxY: DEPTH_PARALLAX.L3_VILLAGE_Y, assetUrl: cfg.layers.villageL3 },
      { id: 'L4-ground', label: '近中景雪广场与3D主树', parallaxX: DEPTH_PARALLAX.L4_GROUND_X, parallaxY: DEPTH_PARALLAX.L4_GROUND_Y, assetUrl: cfg.layers.groundL4 },
      { id: 'L6-foreground', label: '前景暖光大松树与景深雪花', parallaxX: cfg.fgWings.parallaxX, parallaxY: cfg.fgWings.parallaxY, assetUrl: cfg.fgWings.leftUrl },
    ];
  }

  /** 计算各深度平面在给定视差基准位移下的精确像素偏移（供单测验证层间相对错位） */
  public getLayerOffsets(themeId: NativeSceneThemeId, parallaxX: number, parallaxY: number): Record<string, { dx: number; dy: number }> {
    const specs = this.getDepthPlaneSpecs(themeId);
    const result: Record<string, { dx: number; dy: number }> = {};
    for (const s of specs) {
      result[s.id] = { dx: parallaxX * s.parallaxX, dy: parallaxY * s.parallaxY };
    }
    return result;
  }

  /** 绘制一张带左右 138px 统一出血边的独立透明 PNG 深度图层 */
  private drawBleedLayer(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    parallaxX: number,
    parallaxY: number,
    multX: number,
    multY: number
  ): { originX: number; originY: number; w: number; h: number } {
    const r = this.baseRect;
    const scaleX = r.w / ORIG_W;
    const bleedDrawW = BLEED_X * scaleX;
    const originX = r.x + parallaxX * multX;
    const originY = r.y + parallaxY * multY;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, originX - bleedDrawW, originY, r.w + bleedDrawW * 2, r.h);
    ctx.restore();

    return { originX, originY, w: r.w, h: r.h };
  }

  public update(dt: number, themeId: NativeSceneThemeId, windStrength: number, houseLightsOn: boolean): void {
    this.globalHouseLightsOn = houseLightsOn;

    // 1. 3D 主角圣诞树点击回弹与自然阵风起伏
    const acc = -34 * this.heroShakeAngle - 3.8 * this.heroShakeVel;
    this.heroShakeVel += acc * dt;
    this.heroShakeAngle += this.heroShakeVel * dt;

    this.heroGustTimer -= dt;
    if (this.heroGustTimer <= 0) {
      this.heroGustTimer = 2.0 + Math.random() * 3.5;
      this.heroGustTarget = 0.25 + Math.random() * 0.95;
    }
    this.heroGustForce += (this.heroGustTarget - this.heroGustForce) * Math.min(1, dt * 1.4);
    if (this.heroPresentBounce > 0) {
      this.heroPresentBounce = Math.max(0, this.heroPresentBounce - dt * 2.5);
    }

    // 2. 远道红雪橇循环滑行
    this.distantSleighPhase = (this.distantSleighPhase + dt * 0.026) % 1;

    // 3. Layer 6 近镜头柔和景深大雪花飘落
    const windRatio = windStrength * 0.00055;
    for (const fl of this.fgFlakes) {
      fl.ry += fl.speedY * dt;
      fl.rx += (windRatio + Math.sin(fl.driftPhase) * fl.driftAmp * 0.25) * dt;
      fl.driftPhase += dt * 0.9;
      fl.rot += fl.rotSpeed * dt;
      if (fl.ry > 1.12) {
        fl.ry = -0.10;
        fl.rx = Math.random();
      }
      if (fl.rx < -0.12) fl.rx = 1.12;
      if (fl.rx > 1.12) fl.rx = -0.12;
    }

    // 4. Layer 3 独立中景木屋烟囱实时卷曲炊烟（严格绑定 0.45x / 0.48x 归一化坐标！）
    const cfg = NATIVE_SCENE_CONFIGS[themeId];
    if (this.activeSmokeTheme !== themeId) {
      this.activeSmokeTheme = themeId;
      this.smokePuffs = [];
    }
    const activeChimneys = cfg.abCinema
      ? [
          ...cfg.abCinema.bgChimneys,
          {
            rx: cfg.abCinema.conservatory.centerRx + (cfg.abCinema.conservatory.chimneyLocalRx - 0.5) * cfg.abCinema.conservatory.widthRatio,
            ry: cfg.abCinema.conservatory.baseRy - cfg.abCinema.conservatory.widthRatio * (721 / 1086) * (1 - cfg.abCinema.conservatory.chimneyLocalRy) * (ORIG_W / ORIG_H),
          },
        ]
      : cfg.chimneys;
    if (houseLightsOn && activeChimneys.length > 0) {
      this.smokeAccum += dt;
      if (this.smokeAccum >= 0.19) {
        this.smokeAccum = 0;
        for (const ch of activeChimneys) {
          if (Math.random() > 0.68 || this.smokePuffs.length > 56) continue;
          this.smokePuffs.push({
            rx: ch.rx + (Math.random() - 0.5) * 0.003,
            ry: ch.ry,
            vx: windStrength * 0.00034 + (Math.random() - 0.5) * 0.0025,
            vy: -(0.024 + Math.random() * 0.014),
            r: 5 + Math.random() * 3.5,
            curlPhase: Math.random() * Math.PI * 2,
            age: 0,
            maxAge: 3.1 + Math.random() * 1.4,
          });
        }
      }
    }
    for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
      const sp = this.smokePuffs[i];
      sp.age += dt;
      sp.curlPhase += dt * 2.4;
      sp.vx += (windStrength * 0.00040 - sp.vx) * dt * 0.85;
      sp.rx += (sp.vx + Math.sin(sp.curlPhase) * 0.0032) * dt;
      sp.ry += sp.vy * dt;
      sp.r += dt * 7.2;
      if (sp.age >= sp.maxAge) {
        this.smokePuffs.splice(i, 1);
      }
    }
  }

  /** 计算 3D 主角圣诞树在 Layer 4 (0.76x) 发光雪地广场上的精确包围盒 */
  public getHeroTreeBounds(
    themeId: NativeSceneThemeId,
    parallaxX: number,
    parallaxY: number
  ): { cx: number; baseY: number; topY: number; w: number; h: number } {
    const cfg = NATIVE_SCENE_CONFIGS[themeId];
    const r = this.baseRect;
    const scaleK = Math.min(1.26, Math.max(0.66, r.h / 760)) * cfg.treePos.scale;
    const w = 242 * scaleK;
    const h = 328 * scaleK;
    // 严格锁定在 Layer 4 (0.76x / 0.24x) 雪地广场平面上，与广场/路灯同步错位且绝不滑脚！
    const cx = r.x + parallaxX * DEPTH_PARALLAX.L4_GROUND_X + cfg.treePos.rx * r.w;
    const baseY = r.y + parallaxY * DEPTH_PARALLAX.L4_GROUND_Y + cfg.treePos.ry * r.h;
    return { cx, baseY, topY: baseY - h, w, h };
  }

  public hitTestHeroTree(
    px: number,
    py: number,
    themeId: NativeSceneThemeId,
    parallaxX: number,
    parallaxY: number
  ): { hit: boolean; cx: number; midY: number; topY: number; w: number } {
    const g = this.getHeroTreeBounds(themeId, parallaxX, parallaxY);
    if (py < g.topY - 14 || py > g.baseY + 8) {
      return { hit: false, cx: g.cx, midY: g.baseY - g.h * 0.5, topY: g.topY, w: g.w };
    }
    const progress = Math.max(0, Math.min(1, (py - g.topY) / Math.max(1, g.h)));
    const halfW = (0.12 + progress * 0.45) * g.w;
    return {
      hit: Math.abs(px - g.cx) <= halfW,
      cx: g.cx,
      midY: g.baseY - g.h * 0.5,
      topY: g.topY,
      w: g.w,
    };
  }

  public triggerHeroTreeClick(): void {
    this.heroShakeVel = (Math.random() > 0.5 ? 1 : -1) * 1.18;
    this.heroPresentBounce = 1;
    this.heroTreeModeIdx = (this.heroTreeModeIdx + 1) % 3;
  }

  /** 计算 A×B 中景 UE5 玻璃壁炉暖房的精确屏幕绘制矩形（供渲染与点击开关灯严格对齐） */
  private getAbConservatoryRect(
    ab: AbCinemaConfig,
    parallaxX: number,
    parallaxY: number
  ): { x: number; y: number; w: number; h: number } {
    const r = this.baseRect;
    const c = ab.conservatory;
    const img = this.getOrLoadImg(c.url);
    const aspect = img ? img.naturalHeight / Math.max(1, img.naturalWidth) : 721 / 1086;
    const w = r.w * c.widthRatio;
    const h = w * aspect;
    const cx = r.x + parallaxX * c.parallaxX + c.centerRx * r.w;
    const baseY = r.y + parallaxY * c.parallaxY + c.baseRy * r.h;
    return { x: cx - w * 0.5, y: baseY - h, w, h };
  }

  /** 计算 A×B 前景右侧木廊琉璃风铃的精确屏幕绘制矩形（增设充足右侧出血并严格钳制右缘永不脱边！） */
  private getAbVerandaRect(
    ab: AbCinemaConfig,
    parallaxX: number,
    parallaxY: number,
    timeSec = 0
  ): { x: number; y: number; w: number; h: number } {
    const v = ab.fgVerandaRight;
    const img = this.getOrLoadImg(v.url);
    const aspect = img ? img.naturalHeight / Math.max(1, img.naturalWidth) : 768 / 731;
    const w = this.width * v.widthRatio;
    const h = w * aspect;
    // 保证出血大于 150% 极限单侧视差位移 + 风摆，并硬钳制 drawX + w >= width 永不脱边露直切口！
    const maxShift = Math.min(160, this.width * 0.112) * 0.75 * v.parallaxX;
    const bleedR = Math.max(maxShift + 28, this.width * 0.11);
    const sway = Math.sin(timeSec * 1.05 + 1.4) * 2.2;
    const rawX = this.width - w + bleedR + parallaxX * v.parallaxX + sway;
    const x = Math.max(this.width - w + 2, rawX);
    const y = Math.min(-2, -10 + parallaxY * v.parallaxY * 0.5);
    return { x, y, w, h };
  }

  /** 命中测试：鼠标是否位于右上角新海诚吹制琉璃风铃区域（供 SceneManager 扫过触发轻脆风铃声！） */
  public hitTestVerandaChimes(
    px: number,
    py: number,
    themeId: NativeSceneThemeId,
    parallaxX: number,
    parallaxY: number
  ): boolean {
    const cfg = NATIVE_SCENE_CONFIGS[themeId];
    if (!cfg.abCinema) return false;
    const vr = this.getAbVerandaRect(cfg.abCinema, parallaxX, parallaxY);
    const x0 = vr.x + vr.w * 0.42;
    const x1 = vr.x + vr.w * 0.94;
    const y0 = vr.y + vr.h * 0.36;
    const y1 = vr.y + vr.h * 0.92;
    return px >= x0 && px <= x1 && py >= y0 && py <= y1;
  }

  /** 点击 Layer 3 (0.45x / 0.48x) 中景童话木屋/教堂/玻璃暖房，实时切换该建筑的暖窗火光与雪面暖光池！ */
  public tryToggleHouseAt(
    px?: number,
    py?: number,
    themeId?: NativeSceneThemeId,
    parallaxX = 0,
    parallaxY = 0,
    defaultLit = true
  ): boolean {
    if (px === undefined || py === undefined || !themeId) return false;
    const cfg = NATIVE_SCENE_CONFIGS[themeId];

    // A×B 旗舰场景：支持点击右侧中景 UE5 玻璃暖房柔和切换壁炉与暖金串灯亮暗！
    if (cfg.abCinema) {
      const cr = this.getAbConservatoryRect(cfg.abCinema, parallaxX, parallaxY);
      if (px >= cr.x + cr.w * 0.06 && px <= cr.x + cr.w * 0.94 && py >= cr.y + cr.h * 0.14 && py <= cr.y + cr.h * 0.92) {
        const current = this.houseLightOverrides.get('ab-conservatory') ?? defaultLit;
        this.houseLightOverrides.set('ab-conservatory', !current);
        return true;
      }
      return false;
    }

    const r = this.baseRect;
    const ox = r.x + parallaxX * DEPTH_PARALLAX.L3_VILLAGE_X;
    const oy = r.y + parallaxY * DEPTH_PARALLAX.L3_VILLAGE_Y;
    for (const hz of cfg.houseZones) {
      const x0 = ox + hz.rx0 * r.w;
      const x1 = ox + hz.rx1 * r.w;
      const y0 = oy + hz.ry0 * r.h;
      const y1 = oy + hz.ry1 * r.h;
      if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        const current = this.houseLightOverrides.get(hz.id) ?? defaultLit;
        this.houseLightOverrides.set(hz.id, !current);
        return true;
      }
    }
    return false;
  }

  private areAllDepthLayersReady(cfg: NativeSceneConfig): {
    ready: boolean;
    l1: HTMLImageElement | null;
    l2: HTMLImageElement | null;
    l3: HTMLImageElement | null;
    l4: HTMLImageElement | null;
  } {
    const l1 = this.getOrLoadImg(cfg.layers.mountainsL1);
    const l2 = this.getOrLoadImg(cfg.layers.ridgeL2);
    const l3 = this.getOrLoadImg(cfg.layers.villageL3);
    const l4 = this.getOrLoadImg(cfg.layers.groundL4);
    this.getOrLoadImg(cfg.fgWings.leftUrl);
    this.getOrLoadImg(cfg.fgWings.rightUrl);
    return { ready: Boolean(l1 && l2 && l3 && l4), l1, l2, l3, l4 };
  }

  /**
   * 渲染 Layer 0 (0.02× 动态星空 + 流动极光 + 体积暖光云层 + 圆月 + 流星)
   *    -> Layer 1 (0.09× 独立透明锐利远方雪山主峰)
   *    -> 山谷空气透视薄雾 (0.15×)
   *    -> Layer 2 (0.22× 独立中远景松林山脊与远村星点灯火)
   */
  public renderBackdropLayers(
    ctx: CanvasRenderingContext2D,
    themeId: NativeSceneThemeId,
    timeSec: number,
    parallaxX: number,
    parallaxY: number,
    auroraIntensity: number,
    renderAuroraFn: (cfg: SceneAuroraConfig, intensity: number) => void,
    renderShootingStarsFn: () => void
  ): void {
    const cfg = NATIVE_SCENE_CONFIGS[themeId];

    // ---------- A×B 旗舰电影场景专属 L0 (星空/WebGL极光/双尾彗星) + L1 (0.12× 冬暮山城雪谷与暖窗呼吸) ----------
    if (cfg.abCinema) {
      const ab = cfg.abCinema;
      // 预加载全部 A×B 独立透明图层
      const bgImg = this.getOrLoadImg(ab.backdropUrl);
      this.getOrLoadImg(ab.conservatory.url);
      this.getOrLoadImg(ab.fgPineLeft.url);
      this.getOrLoadImg(ab.fgVerandaRight.url);

      if (bgImg) {
        const r = this.baseRect;
        const pad = Math.max(40, Math.round(this.width * 0.036));
        const drawW = r.w + pad * 2;
        const drawH = drawW / (bgImg.naturalWidth / Math.max(1, bgImg.naturalHeight));
        const dx = (this.width - drawW) * 0.5 + parallaxX * ab.backdropParallaxX;
        const dy = (this.height - drawH) * 0.5 + parallaxY * ab.backdropParallaxY;

        ctx.save();
        ctx.imageSmoothingEnabled = true;
        if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bgImg, dx, dy, drawW, drawH);
        ctx.restore();

        // 在上方深蓝清澈夜空叠加 WebGL 体积北极光（严格收敛在雪峰上方夜空，通透自然！）
        if (auroraIntensity > 2) {
          renderAuroraFn(cfg.aurora, auroraIntensity / 100);
        }

        // 偶发细腻新海诚式双尾彗星流星
        renderShootingStarsFn();

        // 左侧石阶木屋暖窗微光呼吸 + 街灯光学星芒（严格绑定 L1 0.12× 位移！）
        for (let i = 0; i < ab.bgWarmLights.length; i++) {
          const l = ab.bgWarmLights[i];
          const flick = 0.80 + 0.20 * Math.sin(timeSec * (2.1 + (i % 4) * 0.52) + i * 1.85);
          drawOpticalGlow(
            ctx,
            dx + l.rx * drawW,
            dy + l.ry * drawH,
            l.r * drawW,
            l.color,
            l.intensity * flick,
            Boolean(l.flare)
          );
        }

        // 左侧山城石阶木屋烟囱袅袅炊烟（随 L1 0.12× 同步！）
        if (this.smokePuffs.length > 0) {
          ctx.save();
          for (const sp of this.smokePuffs) {
            if (sp.rx > 0.45) continue; // 右侧玻璃暖房炊烟归 L3 0.48× 绘制
            const life = Math.min(1, sp.age / sp.maxAge);
            const alpha = Math.sin(life * Math.PI) * 0.24;
            if (alpha <= 0.01) continue;
            const sx = dx + sp.rx * drawW;
            const sy = dy + sp.ry * drawH;
            const sg = ctx.createRadialGradient(sx, sy, 1, sx, sy, sp.r);
            sg.addColorStop(0, `rgba(246, 248, 255, ${alpha})`);
            sg.addColorStop(0.55, `rgba(196, 212, 238, ${alpha * 0.44})`);
            sg.addColorStop(1, 'rgba(166, 188, 224, 0)');
            ctx.fillStyle = sg;
            ctx.beginPath();
            ctx.arc(sx, sy, sp.r, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      } else {
        this.renderLayer0DynamicSky(ctx, cfg, timeSec, parallaxX, parallaxY, auroraIntensity, renderAuroraFn, renderShootingStarsFn);
      }
      return;
    }

    const { ready, l1, l2 } = this.areAllDepthLayersReady(cfg);

    // ---------- Layer 0 (0.02×)：深邃动态夜空 + 闪烁繁星 + 流动极光 + 体积暖云 + 圆月 + 流星 ----------
    this.renderLayer0DynamicSky(
      ctx,
      cfg,
      timeSec,
      parallaxX,
      parallaxY,
      auroraIntensity,
      renderAuroraFn,
      renderShootingStarsFn
    );

    if (!ready || !l1 || !l2) {
      // 首帧解码兜底过渡
      const fb = this.getOrLoadImg(cfg.fallbackBackdropUrl);
      if (fb) {
        ctx.drawImage(fb, this.baseRect.x + parallaxX * 0.12, this.baseRect.y + parallaxY * 0.06, this.baseRect.w, this.baseRect.h);
      }
      return;
    }

    // ---------- Layer 1 (0.09×)：独立透明通道锐利远方雪山主峰层（真实遮挡后方动态极光与体积云！） ----------
    this.drawBleedLayer(ctx, l1, parallaxX, parallaxY, DEPTH_PARALLAX.L1_MOUNTAINS_X, DEPTH_PARALLAX.L1_MOUNTAINS_Y);

    // ---------- 远山与松林山脊之间的空气透视山谷流动薄雾 (0.15×) ----------
    this.renderValleyMistBand(ctx, cfg, timeSec, parallaxX, parallaxY);

    // ---------- Layer 2 (0.22×)：独立中远景松林山脊与远方错落星点村落灯火层 ----------
    const l2Rect = this.drawBleedLayer(
      ctx,
      l2,
      parallaxX,
      parallaxY,
      DEPTH_PARALLAX.L2_RIDGE_X,
      DEPTH_PARALLAX.L2_RIDGE_Y
    );

    // 远村微灯实时呼吸闪烁（严格绑定 Layer 2 0.22× 坐标！）
    for (let i = 0; i < cfg.farVillageLights.length; i++) {
      const fl = cfg.farVillageLights[i];
      const flick = 0.72 + 0.28 * Math.sin(timeSec * (1.8 + (i % 3) * 0.5) + i * 2.1);
      drawOpticalGlow(
        ctx,
        l2Rect.originX + fl.rx * l2Rect.w,
        l2Rect.originY + fl.ry * l2Rect.h,
        fl.r * l2Rect.w,
        fl.color,
        fl.intensity * flick,
        false
      );
    }
  }

  /**
   * 渲染 Layer 3 (0.45×)：独立中景童话圣诞木屋/教堂建筑群
   * - 随 0.45× 独立滑过远山(0.09×)与松林远村(0.22×)前方，产生震撼的 2.5D 遮挡错位！
   * - 实时飘升卷曲烟囱炊烟（在屋顶烟囱上方自然升腾）
   * - 实时壁炉摇曳暖黄窗格光 + 建筑向雪面投射的真实暖光池（支持点击木屋开关灯！）
   */
  public renderMidVillageLayer(
    ctx: CanvasRenderingContext2D,
    themeId: NativeSceneThemeId,
    timeSec: number,
    parallaxX: number,
    parallaxY: number
  ): void {
    const cfg = NATIVE_SCENE_CONFIGS[themeId];

    // ---------- A×B 旗舰场景 L3 (0.48×)：独立中景 UE5 极夜玻璃壁炉暖房（壁炉火光呼吸 + 烟囱炊烟 + 雪面暖光池 + 点击熄灯无黑框！） ----------
    if (cfg.abCinema) {
      const ab = cfg.abCinema;
      const cImg = this.getOrLoadImg(ab.conservatory.url);
      if (!cImg) return;

      const cr = this.getAbConservatoryRect(ab, parallaxX, parallaxY);
      const lit = this.houseLightOverrides.get('ab-conservatory') ?? this.globalHouseLightsOn;

      // 1. 暖房烟囱柔和卷曲炊烟（在屋顶烟囱后方飘升，严格锁定 0.48× 坐标！）
      if (lit && this.smokePuffs.length > 0) {
        const r = this.baseRect;
        const ox = r.x + parallaxX * ab.conservatory.parallaxX;
        const oy = r.y + parallaxY * ab.conservatory.parallaxY;
        ctx.save();
        for (const sp of this.smokePuffs) {
          if (sp.rx <= 0.45) continue;
          const life = Math.min(1, sp.age / sp.maxAge);
          const alpha = Math.sin(life * Math.PI) * 0.26;
          if (alpha <= 0.01) continue;
          const sx = ox + sp.rx * r.w;
          const sy = oy + sp.ry * r.h;
          const sg = ctx.createRadialGradient(sx, sy, 1, sx, sy, sp.r * 1.05);
          sg.addColorStop(0, `rgba(255, 248, 238, ${alpha})`);
          sg.addColorStop(0.55, `rgba(208, 220, 240, ${alpha * 0.45})`);
          sg.addColorStop(1, 'rgba(170, 192, 226, 0)');
          ctx.fillStyle = sg;
          ctx.beginPath();
          ctx.arc(sx, sy, sp.r * 1.05, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 2. 贴合右侧暮蓝雪坡的柔和接触环境阴影 AO + 落地玻璃向雪地漫射的暖琥珀光池
      ctx.save();
      const baseAo = ctx.createRadialGradient(
        cr.x + cr.w * 0.50,
        cr.y + cr.h * 0.92,
        cr.w * 0.08,
        cr.x + cr.w * 0.50,
        cr.y + cr.h * 0.94,
        cr.w * 0.56
      );
      baseAo.addColorStop(0, 'rgba(16, 28, 56, 0.52)');
      baseAo.addColorStop(0.58, 'rgba(24, 40, 78, 0.24)');
      baseAo.addColorStop(1, 'rgba(24, 40, 78, 0)');
      ctx.fillStyle = baseAo;
      ctx.beginPath();
      ctx.ellipse(cr.x + cr.w * 0.50, cr.y + cr.h * 0.93, cr.w * 0.55, cr.h * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (lit) {
        const hearthPulse = 0.86 + 0.14 * Math.sin(timeSec * 3.4) + 0.06 * Math.sin(timeSec * 7.8);
        // 暖房前方雪坡暖琥珀漫射光池（柔和融入冷蓝雪地，营造真实 UE5 全局光照！）
        drawOpticalGlow(
          ctx,
          cr.x + cr.w * 0.48,
          cr.y + cr.h * 0.96,
          cr.w * 0.62,
          '#ffaa44',
          0.32 * hearthPulse,
          false
        );
      }

      // 3. 绘制零绿边 UE5 极夜玻璃壁炉暖房主体
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(cImg, cr.x, cr.y, cr.w, cr.h);
      ctx.restore();

      // 4. 壁炉跳动火光与玻璃串灯呼吸 / 或无黑框柔和冷蓝熄灯态
      if (lit) {
        const glows = ab.conservatory.windowLocalGlows;
        for (let i = 0; i < glows.length; i++) {
          const gl = glows[i];
          const flick =
            i === 0
              ? 0.78 + 0.14 * Math.sin(timeSec * 4.2) + 0.08 * Math.sin(timeSec * 9.5)
              : 0.82 + 0.18 * Math.sin(timeSec * (2.3 + i * 0.45) + i * 1.9);
          drawOpticalGlow(
            ctx,
            cr.x + gl.lx * cr.w,
            cr.y + gl.ly * cr.h,
            gl.r * cr.w,
            gl.color,
            gl.intensity * flick,
            Boolean(gl.flare)
          );
        }
      } else {
        // 点击暖房关灯：仅在各落地玻璃窗区域叠加无描边柔和径向羽化午夜冷蓝遮罩 + 月光微霜反光，零黑框！
        ctx.save();
        for (const gl of ab.conservatory.windowLocalGlows) {
          const wx = cr.x + gl.lx * cr.w;
          const wy = cr.y + gl.ly * cr.h;
          const wr = gl.r * cr.w * 1.18;
          const dim = ctx.createRadialGradient(wx, wy, wr * 0.15, wx, wy, wr);
          dim.addColorStop(0.0, 'rgba(10, 18, 40, 0.86)');
          dim.addColorStop(0.55, 'rgba(14, 24, 50, 0.62)');
          dim.addColorStop(0.85, 'rgba(18, 30, 58, 0.18)');
          dim.addColorStop(1.0, 'rgba(18, 30, 58, 0)');
          ctx.fillStyle = dim;
          ctx.beginPath();
          ctx.ellipse(wx, wy, wr * 0.92, wr * 1.08, 0, 0, Math.PI * 2);
          ctx.fill();

          const moonRefl = ctx.createRadialGradient(wx - wr * 0.18, wy - wr * 0.22, 1, wx, wy, wr * 0.52);
          moonRefl.addColorStop(0, 'rgba(168, 208, 250, 0.18)');
          moonRefl.addColorStop(1, 'rgba(128, 174, 232, 0)');
          ctx.fillStyle = moonRefl;
          ctx.beginPath();
          ctx.arc(wx, wy, wr * 0.52, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      return;
    }

    const { ready, l3 } = this.areAllDepthLayersReady(cfg);
    if (!ready || !l3) return;

    const r = this.baseRect;
    const ox = r.x + parallaxX * DEPTH_PARALLAX.L3_VILLAGE_X;
    const oy = r.y + parallaxY * DEPTH_PARALLAX.L3_VILLAGE_Y;

    // 1. 先在木屋烟囱后方/上方绘制实时飘升卷曲炊烟（严格锁定 0.45× 坐标！）
    if (this.smokePuffs.length > 0) {
      ctx.save();
      for (const sp of this.smokePuffs) {
        const life = Math.min(1, sp.age / sp.maxAge);
        const alpha = Math.sin(life * Math.PI) * 0.30;
        if (alpha <= 0.01) continue;
        const sx = ox + sp.rx * r.w;
        const sy = oy + sp.ry * r.h;
        const sg = ctx.createRadialGradient(sx, sy, 1, sx, sy, sp.r);
        sg.addColorStop(0, `rgba(255, 246, 234, ${alpha})`);
        sg.addColorStop(0.52, `rgba(216, 218, 226, ${alpha * 0.46})`);
        sg.addColorStop(1, 'rgba(180, 192, 214, 0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(sx, sy, sp.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 2. 绘制独立中景童话圣诞木屋/教堂透明 PNG 层 (0.45×)
    this.drawBleedLayer(ctx, l3, parallaxX, parallaxY, DEPTH_PARALLAX.L3_VILLAGE_X, DEPTH_PARALLAX.L3_VILLAGE_Y);

    // 3. 实时闪烁暖黄窗格火光 + 建筑向雪面投射的真实暖光池（支持点击木屋开关灯，熄灯零黑框！）
    for (let zIdx = 0; zIdx < cfg.houseZones.length; zIdx++) {
      const hz = cfg.houseZones[zIdx];
      const lit = this.houseLightOverrides.get(hz.id) ?? this.globalHouseLightsOn;
      if (!lit) {
        // 关灯态：绝不在整个木屋上画生硬矩形黑框！
        // 仅在每扇实际发光窗格位置叠加无描边、柔和径向羽化的午夜冷蓝熄灯遮罩 + 细腻月光玻璃微反光
        ctx.save();
        for (let wi = 0; wi < hz.windows.length; wi++) {
          const wGlow = hz.windows[wi];
          const wx = ox + wGlow.rx * r.w;
          const wy = oy + wGlow.ry * r.h;
          const wr = Math.max(10, wGlow.r * r.w * 0.62);

          // 柔边午夜冷蓝压暗遮罩（消除暖黄窗灯同时与木窗框无缝融合，零黑框硬边！）
          const dimGrad = ctx.createRadialGradient(wx, wy, wr * 0.12, wx, wy, wr);
          dimGrad.addColorStop(0.0, 'rgba(11, 20, 42, 0.88)');
          dimGrad.addColorStop(0.52, 'rgba(14, 24, 48, 0.66)');
          dimGrad.addColorStop(0.82, 'rgba(18, 30, 56, 0.22)');
          dimGrad.addColorStop(1.0, 'rgba(18, 30, 56, 0)');
          ctx.fillStyle = dimGrad;
          ctx.beginPath();
          ctx.ellipse(wx, wy, wr * 0.88, wr * 1.04, 0, 0, Math.PI * 2);
          ctx.fill();

          // 极细腻的冷月光玻璃斜角微反光，让熄灯后的窗户依然具备真实玻璃质感
          const moonRefl = ctx.createRadialGradient(
            wx - wr * 0.18,
            wy - wr * 0.22,
            0.5,
            wx,
            wy,
            wr * 0.55
          );
          moonRefl.addColorStop(0, 'rgba(164, 204, 248, 0.20)');
          moonRefl.addColorStop(0.6, 'rgba(122, 168, 224, 0.06)');
          moonRefl.addColorStop(1, 'rgba(122, 168, 224, 0)');
          ctx.fillStyle = moonRefl;
          ctx.beginPath();
          ctx.arc(wx, wy, wr * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }

      // 建筑向周围雪面投射的温暖壁炉光池
      const poolFlick = 0.86 + 0.14 * Math.sin(timeSec * 2.1 + zIdx * 1.8);
      drawOpticalGlow(
        ctx,
        ox + hz.poolRx * r.w,
        oy + hz.poolRy * r.h,
        hz.poolR * r.w,
        '#ffa83d',
        0.26 * poolFlick,
        false
      );

      // 每扇窗格独立微弱壁炉摇曳光晕
      for (let wi = 0; wi < hz.windows.length; wi++) {
        const wGlow = hz.windows[wi];
        const hearthFlick =
          0.78 +
          0.14 * Math.sin(timeSec * (2.6 + (wi % 4) * 0.65) + wi * 1.9 + zIdx * 2.3) +
          0.08 * Math.sin(timeSec * 6.3 + wi * 3.1);
        drawOpticalGlow(
          ctx,
          ox + wGlow.rx * r.w,
          oy + wGlow.ry * r.h,
          wGlow.r * r.w,
          wGlow.color,
          wGlow.intensity * hearthFlick,
          Boolean(wGlow.flare)
        );
      }
    }
  }

  /**
   * 渲染 Layer 4 (0.76×)：独立近中景起伏雪地广场、蜿蜒暖灯雪路（含红雪橇与路灯辉光）+ 真 3D 体积主角圣诞树！
   * 穿插在中景飘雪之后、前景松树翼之前，立体景深无懈可击！
   */
  public renderGroundPlazaAndHeroTree(
    ctx: CanvasRenderingContext2D,
    themeId: NativeSceneThemeId,
    timeSec: number,
    parallaxX: number,
    parallaxY: number,
    windStrength: number
  ): void {
    const cfg = NATIVE_SCENE_CONFIGS[themeId];

    // A×B 旗舰场景：L4 (0.74×) 直接在右侧暮蓝雪坡开阔处渲染主角 3D 电影圣诞树（不叠旧版 groundL4）
    if (cfg.abCinema) {
      this.drawNative3DHeroTree(ctx, themeId, timeSec, parallaxX, parallaxY, windStrength);
      return;
    }

    const { ready, l4 } = this.areAllDepthLayersReady(cfg);
    const r = this.baseRect;
    const ox = r.x + parallaxX * DEPTH_PARALLAX.L4_GROUND_X;
    const oy = r.y + parallaxY * DEPTH_PARALLAX.L4_GROUND_Y;

    // 1. 独立近中景雪地广场与蜿蜒发光雪路层 (0.76×)
    if (ready && l4) {
      this.drawBleedLayer(ctx, l4, parallaxX, parallaxY, DEPTH_PARALLAX.L4_GROUND_X, DEPTH_PARALLAX.L4_GROUND_Y);
    }

    // 2. 温暖圣诞氛围漫射补光（聚焦广场中心，柔和不发灰）
    if (cfg.warmBoost > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const wg = ctx.createRadialGradient(
        ox + cfg.treePos.rx * r.w,
        oy + cfg.treePos.ry * r.h,
        18,
        ox + cfg.treePos.rx * r.w,
        oy + cfg.treePos.ry * r.h,
        r.w * 0.40
      );
      wg.addColorStop(0, `rgba(255, 186, 82, ${cfg.warmBoost * 0.36})`);
      wg.addColorStop(0.55, `rgba(255, 148, 56, ${cfg.warmBoost * 0.14})`);
      wg.addColorStop(1, 'rgba(255, 120, 40, 0)');
      ctx.fillStyle = wg;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.restore();
    }

    // 3. 沿近中景雪路与广场的木柱路灯呼吸光学辉光（严格绑定 0.76× 坐标！）
    for (let i = 0; i < cfg.groundLights.length; i++) {
      const l = cfg.groundLights[i];
      const flick = 0.80 + 0.20 * Math.sin(timeSec * (2.2 + (i % 4) * 0.55) + i * 1.7);
      drawOpticalGlow(
        ctx,
        ox + l.rx * r.w,
        oy + l.ry * r.h,
        l.r * r.w,
        l.color,
        l.intensity * flick,
        Boolean(l.flare)
      );
    }

    // 4. 远方蜿蜒发光雪道缓缓穿行的圣诞红雪橇（严格绑定 0.76× 坐标！）
    if (cfg.sleighPath) {
      this.renderDistantSleigh(ctx, cfg.sleighPath, ox, oy, r.w, r.h, timeSec);
    }

    // 5. 稳立发光雪广场中央的真 3D 体积投影立体主角圣诞树！（共享 3D 立体树引擎，带真实鼠标 3D 视角偏航转动！）
    this.drawNative3DHeroTree(ctx, themeId, timeSec, parallaxX, parallaxY, windStrength);
  }

  /** 向后兼容旧接口名（如有测试直接调用） */
  public renderMidVillageAndHeroTree(
    ctx: CanvasRenderingContext2D,
    themeId: NativeSceneThemeId,
    timeSec: number,
    parallaxX: number,
    parallaxY: number,
    windStrength: number
  ): void {
    this.renderMidVillageLayer(ctx, themeId, timeSec, parallaxX, parallaxY);
    this.renderGroundPlazaAndHeroTree(ctx, themeId, timeSec, parallaxX, parallaxY, windStrength);
  }

  /**
   * 渲染 Layer 6 (1.66×~1.70×)：独立前景厚涂暖光大松树翼 + 近镜头柔和景深大雪花！
   */
  public renderForegroundPineFrames(
    ctx: CanvasRenderingContext2D,
    themeId: NativeSceneThemeId,
    timeSec: number,
    parallaxX: number,
    parallaxY: number,
    windStrength: number,
    drawWingFn: (wing: ParallaxWingPair) => void
  ): void {
    const cfg = NATIVE_SCENE_CONFIGS[themeId];

    // ---------- A×B 旗舰场景 L6 (1.60×)：非对称电影前景框景（左侧落雪冰松微灯 + 右上新海诚木廊与吹制琉璃风铃！） ----------
    if (cfg.abCinema) {
      const ab = cfg.abCinema;
      const pineImg = this.getOrLoadImg(ab.fgPineLeft.url);
      const verandaImg = this.getOrLoadImg(ab.fgVerandaRight.url);
      const windExtra = Math.abs(windStrength) * 0.04;

      // 1. 前景左侧落雪冰松（增设充足左侧出血并严格钳制 px <= -2 永不脱离屏幕左缘露直切边！）
      if (pineImg) {
        const pl = ab.fgPineLeft;
        const pw = this.width * pl.widthRatio;
        const ph = pw * (pineImg.naturalHeight / Math.max(1, pineImg.naturalWidth));
        const maxShift = Math.min(148, this.width * 0.105) * 0.5 * pl.parallaxX;
        const bleedL = Math.max(maxShift + 26, this.width * 0.09);
        const swayL = Math.sin(timeSec * 1.15 + 0.5) * (2.2 + windExtra);
        const px = Math.min(-2, -bleedL + parallaxX * pl.parallaxX + swayL);
        const py = Math.min(-2, -10 + parallaxY * pl.parallaxY * 0.5);

        ctx.save();
        ctx.imageSmoothingEnabled = true;
        if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(pineImg, px, py, pw, ph);
        ctx.restore();

        // 冰松枝间奶油光学散景暖金微灯呼吸
        const scaleK = this.height / 768;
        for (let i = 0; i < pl.lights.length; i++) {
          const lt = pl.lights[i];
          const flick = 0.72 + 0.28 * Math.sin(timeSec * (2.4 + (i % 3) * 0.7) + i * 2.1);
          drawOpticalGlow(
            ctx,
            px + lt.lx * pw,
            py + lt.ly * ph,
            lt.r * scaleK * (0.9 + 0.16 * flick),
            lt.color,
            lt.intensity * flick,
            Boolean(lt.flare)
          );
        }
      }

      // 2. 前景右侧新海诚木廊屋檐与吹制琉璃风铃（贴靠右上缘 ~33.5% 宽，轻柔微风摇曳 + 琉璃星芒闪烁！）
      if (verandaImg) {
        const vr = this.getAbVerandaRect(ab, parallaxX, parallaxY, timeSec);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(verandaImg, vr.x, vr.y, vr.w, vr.h);
        ctx.restore();

        // 吹制琉璃风铃与水晶坠的暮金/冰晶微星芒呼吸
        const scaleK = this.height / 768;
        for (let i = 0; i < ab.fgVerandaRight.chimeSparkles.length; i++) {
          const sp = ab.fgVerandaRight.chimeSparkles[i];
          const shimmer = 0.55 + 0.45 * Math.pow(0.5 + 0.5 * Math.sin(timeSec * (1.8 + i * 0.55) + i * 1.7), 1.8);
          drawOpticalGlow(
            ctx,
            vr.x + sp.lx * vr.w,
            vr.y + sp.ly * vr.h,
            sp.r * scaleK * (0.88 + 0.2 * shimmer),
            sp.color,
            sp.intensity * shimmer,
            i === 0 || i === 1 || i === 3
          );
        }
      }
    } else {
      const wing = cfg.fgWings;
      const adjustedWing: ParallaxWingPair = {
        ...wing,
        windSwayAmp: (wing.windSwayAmp ?? 2.6) + Math.abs(windStrength) * 0.045,
      };
      drawWingFn(adjustedWing);
    }

    // 近镜头柔和景深大雪花（1.72× 高视差缓慢滑过前景松枝，增强 3D 镜头临场感！）
    const flakeSprite = getForegroundSnowflakeSprite();
    if (flakeSprite) {
      const pShiftX = parallaxX * 1.72;
      const pShiftY = parallaxY * 0.56;
      ctx.save();
      for (const fl of this.fgFlakes) {
        const x = ((fl.rx * this.width + pShiftX + Math.sin(fl.driftPhase) * 24) % (this.width + 120) + (this.width + 120)) % (this.width + 120) - 60;
        const y = fl.ry * this.height + pShiftY;
        const sz = fl.size * (0.85 + 0.15 * Math.sin(timeSec * 0.8 + fl.driftPhase));
        ctx.save();
        ctx.globalAlpha = fl.alpha;
        ctx.translate(x, y);
        ctx.rotate(fl.rot);
        ctx.drawImage(flakeSprite, -sz * 0.5, -sz * 0.5, sz, sz);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  /**
   * Layer 0 (0.02×)：深邃动态星空 + 流动垂直极光幕帘 + 缓慢飘移体积暖光/极夜云层 + 圆月 + 流星
   */
  private renderLayer0DynamicSky(
    ctx: CanvasRenderingContext2D,
    cfg: NativeSceneConfig,
    timeSec: number,
    parallaxX: number,
    parallaxY: number,
    auroraIntensity: number,
    renderAuroraFn: (cfg: SceneAuroraConfig, intensity: number) => void,
    renderShootingStarsFn: () => void
  ): void {
    const sky = cfg.sky;
    const skyPx = parallaxX * DEPTH_PARALLAX.L0_SKY_X;
    const skyPy = parallaxY * DEPTH_PARALLAX.L0_SKY_Y;

    // 1. 四段深邃冬夜/暮金天穹背景渐变
    const grad = ctx.createLinearGradient(0, 0, 0, this.height * 0.72);
    grad.addColorStop(0.0, sky.gradient[0]);
    grad.addColorStop(0.32, sky.gradient[1]);
    grad.addColorStop(0.68, sky.gradient[2]);
    grad.addColorStop(1.0, sky.gradient[3]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. 山谷远方地平线柔暖/幽蓝天光晕（透过远方雪山垭口自然散射出来！）
    if (sky.horizonGlow) {
      const hg = sky.horizonGlow;
      const hx = this.width * hg.rx + skyPx * 2.5;
      const hy = this.height * hg.ry + skyPy * 2.0;
      drawOpticalGlow(ctx, hx, hy, this.width * 0.44, hg.color, hg.intensity, false);
    }

    // 3. 165 颗冷暖色温实时闪烁星空（0.02× 极慢视差！）
    ctx.save();
    for (let i = 0; i < this.skyStars.length; i++) {
      const st = this.skyStars[i];
      const sx = st.rx * this.width + skyPx;
      const sy = st.ry * this.height + skyPy;
      const tw = 0.34 + 0.66 * (0.5 + 0.5 * Math.sin(timeSec * st.speed + st.phase));
      ctx.globalAlpha = tw * 0.92;
      ctx.fillStyle = st.color;
      ctx.beginPath();
      ctx.arc(sx, sy, st.r, 0, Math.PI * 2);
      ctx.fill();

      // 稀疏亮星附带极细十字微星芒
      if (st.sparkle && tw > 0.65) {
        ctx.strokeStyle = st.color;
        ctx.globalAlpha = (tw - 0.5) * 0.55;
        ctx.lineWidth = 0.85;
        const arm = st.r * 3.8;
        ctx.beginPath();
        ctx.moveTo(sx - arm, sy);
        ctx.lineTo(sx + arm, sy);
        ctx.moveTo(sx, sy - arm);
        ctx.lineTo(sx, sy + arm);
        ctx.stroke();
      }
    }
    ctx.restore();

    // 4. 实时流动垂直极光幕帘（位于远山主峰之后！峰棱会锐利地遮挡住流动极光！）
    if (auroraIntensity > 2) {
      renderAuroraFn(cfg.aurora, auroraIntensity / 100);
    }

    // 5. 缓慢飘移的体积暖光/极夜云层（0.04× 略快于星辰、慢于远山！）
    const cloudSprite = getWarmCloudSprite(sky.warmClouds);
    if (cloudSprite && sky.cloudOpacity > 0.02) {
      ctx.save();
      const span = this.width * 1.48;
      for (let c = 0; c < sky.cloudCount; c++) {
        const speed = 4.2 + (c % 3) * 2.1;
        const pos = ((timeSec * speed + c * (span / sky.cloudCount)) % span) - this.width * 0.24;
        const cx = pos + parallaxX * 0.045;
        const cy = this.height * (0.19 + (c % 3) * 0.095) + parallaxY * 0.02;
        const cw = this.width * (0.30 + (c % 2) * 0.14);
        const ch = cw * 0.42;
        ctx.globalAlpha = sky.cloudOpacity * (0.65 + 0.35 * Math.sin(timeSec * 0.25 + c));
        ctx.drawImage(cloudSprite, cx - cw * 0.5, cy - ch * 0.5, cw, ch);
      }
      ctx.restore();
    }

    // 6. 可选皎洁冬夜圆月（星月空谷场景：真实悬在雪山主峰之后！）
    if (sky.moon) {
      const mx = this.width * sky.moon.rx + parallaxX * 0.035;
      const my = this.height * sky.moon.ry + parallaxY * 0.02;
      const mr = Math.max(20, this.width * sky.moon.radiusRatio);
      drawOpticalGlow(ctx, mx, my, mr * 5.2, '#b8ecff', 0.42, false);
      ctx.save();
      const mg = ctx.createRadialGradient(mx - mr * 0.25, my - mr * 0.25, mr * 0.1, mx, my, mr);
      mg.addColorStop(0, '#ffffff');
      mg.addColorStop(0.68, '#e8f5ff');
      mg.addColorStop(1, '#bdd6e6');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(mx, my, mr, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 7. 偶发炽亮星芒流星（掠过远山之后的高空）
    renderShootingStarsFn();
  }

  /** 在远方雪山主峰(L1 0.09×)与中远松林山脊(L2 0.22×)之间铺设极轻柔流动山谷雾，凸显空气透视纵深！ */
  private renderValleyMistBand(
    ctx: CanvasRenderingContext2D,
    cfg: NativeSceneConfig,
    timeSec: number,
    parallaxX: number,
    parallaxY: number
  ): void {
    const mist = getMistCloudSprite();
    if (!mist || cfg.sky.valleyMistAlpha <= 0.01) return;
    ctx.save();
    const span = this.width * 1.4;
    for (let i = 0; i < 4; i++) {
      const x = ((timeSec * (5.5 + i * 1.4) + i * (span * 0.28)) % span) - this.width * 0.2 + parallaxX * 0.15;
      const y = this.height * (0.48 + (i % 2) * 0.065) + parallaxY * 0.055;
      const w = this.width * (0.42 + (i % 2) * 0.12);
      const h = w * 0.34;
      ctx.globalAlpha = cfg.sky.valleyMistAlpha * (0.72 + 0.28 * Math.sin(timeSec * 0.4 + i));
      ctx.drawImage(mist, x - w * 0.5, y - h * 0.5, w, h);
    }
    ctx.restore();
  }

  /**
   * 远景蜿蜒发光雪道上的复古暖灯雪橇马车剪影（严格遵循空气透视与暖金环境光照，告别突兀色块！）
   */
  private renderDistantSleigh(
    ctx: CanvasRenderingContext2D,
    path: NonNullable<NativeSceneConfig['sleighPath']>,
    ox: number,
    oy: number,
    drawW: number,
    drawH: number,
    timeSec: number
  ): void {
    const t = this.distantSleighPhase;
    // 沿 S 型雪路平滑行进并计算切线倾角
    const evalPos = (u: number) => ({
      x: ox + (path.x0 + (path.x1 - path.x0) * u + Math.sin(u * Math.PI) * -0.045) * drawW,
      y: oy + (path.y0 + (path.y1 - path.y0) * u) * drawH,
    });
    const cur = evalPos(t);
    const ahead = evalPos(Math.min(1, t + 0.015));
    const dirX = ahead.x - cur.x;
    const dirY = ahead.y - cur.y;
    const facingLeft = dirX < 0;
    const slopeTilt = Math.max(-0.22, Math.min(0.22, Math.atan2(dirY, Math.abs(dirX) + 1) * 0.32));

    // 两端自然渐入渐出，并随距离服从空气透视缩放与柔和透明度
    const edgeFade = Math.sin(Math.min(1, Math.max(0, t)) * Math.PI);
    const perspAlpha = Math.min(1, edgeFade * 2.2) * (0.58 + 0.38 * t);
    if (perspAlpha <= 0.03) return;

    const sc = (path.scale0 + (path.scale1 - path.scale0) * t) * (drawH / 760) * 0.88;
    const bob = Math.sin(timeSec * 4.4) * 0.85;
    const lanternFlick = 0.84 + 0.16 * Math.sin(timeSec * 6.2);

    ctx.save();
    ctx.globalAlpha = perspAlpha;
    ctx.translate(cur.x, cur.y + bob);
    if (facingLeft) ctx.scale(-1, 1);
    ctx.rotate(slopeTilt);
    ctx.scale(sc, sc);

    // 1. 滑刃后方淡淡的暖光雪辙痕迹（柔和消散）
    const trailGrad = ctx.createLinearGradient(-56, 4, -14, 4);
    trailGrad.addColorStop(0, 'rgba(130, 148, 178, 0)');
    trailGrad.addColorStop(1, 'rgba(130, 148, 178, 0.28)');
    ctx.strokeStyle = trailGrad;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-54, 4.5);
    ctx.lineTo(-14, 4.5);
    ctx.moveTo(-48, 6.2);
    ctx.lineTo(-10, 6.2);
    ctx.stroke();

    // 2. 贴合雪坡的柔和冷蓝接触阴影（雪橇 + 前方拉车驯鹿/骏马一体投影）
    const shGrad = ctx.createRadialGradient(6, 6, 3, 6, 6, 38);
    shGrad.addColorStop(0, 'rgba(22, 32, 58, 0.42)');
    shGrad.addColorStop(0.65, 'rgba(28, 40, 68, 0.18)');
    shGrad.addColorStop(1, 'rgba(28, 40, 68, 0)');
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.ellipse(6, 6.5, 36, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3. 车头暖金提灯投射在前方雪路上的柔和光池（融入发光雪路！）
    drawOpticalGlow(ctx, 18, 2, 34 * lanternFlick, '#ffc868', 0.42 * lanternFlick, false);

    // 4. 雕花弯曲古铜金滑刃与支架
    ctx.strokeStyle = '#c89b4b';
    ctx.lineWidth = 1.9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-22, 4.5);
    ctx.lineTo(13, 4.5);
    ctx.quadraticCurveTo(22, 4.0, 21, -3.5);
    ctx.quadraticCurveTo(20, -6.5, 16.5, -5.5);
    ctx.stroke();
    // 滑刃立柱
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-14, 4.2);
    ctx.lineTo(-12, 0);
    ctx.moveTo(6, 4.2);
    ctx.lineTo(7, 0);
    ctx.stroke();

    // 5. 精致暗红深褐复古天鹅绒雪橇车厢剪影（融入夜色暖调，绝非刺眼纯红块！）
    const bodyGrad = ctx.createLinearGradient(-20, -14, 14, 2);
    bodyGrad.addColorStop(0, '#5a1822');
    bodyGrad.addColorStop(0.55, '#7e222e');
    bodyGrad.addColorStop(1, '#3a1118');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(-19, 0.5);
    ctx.quadraticCurveTo(-22, -10, -16, -13);
    ctx.quadraticCurveTo(-8, -11, -3, -7);
    ctx.quadraticCurveTo(5, -7.5, 13, -10);
    ctx.quadraticCurveTo(15, -4, 11, 0.5);
    ctx.closePath();
    ctx.fill();

    // 车厢顶缘暖金描边（受车头提灯与雪路漫反光照亮）
    ctx.strokeStyle = 'rgba(242, 198, 114, 0.72)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-16, -13);
    ctx.quadraticCurveTo(-8, -11, -3, -7);
    ctx.quadraticCurveTo(5, -7.5, 13, -10);
    ctx.stroke();

    // 6. 礼袋与车夫剪影轮廓（柔和自然，不画生硬圆球头）
    ctx.fillStyle = '#33161c';
    ctx.beginPath();
    ctx.ellipse(-11, -11, 5.5, 4.2, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4a1b24';
    ctx.beginPath();
    ctx.moveTo(-5, -7);
    ctx.quadraticCurveTo(-5, -15, -1, -16.5);
    ctx.quadraticCurveTo(2.5, -15, 3, -7);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-0.5, -18.5, 2.7, 0, Math.PI * 2);
    ctx.fill();

    // 7. 车头悬挂的暖金提灯（炽热微芯 + 柔暖灯晕）
    drawOpticalGlow(ctx, 15.5, -9, 14 * lanternFlick, '#ffd87e', 0.78 * lanternFlick, true);
    ctx.fillStyle = '#fff8dc';
    ctx.beginPath();
    ctx.arc(15.5, -9, 1.4, 0, Math.PI * 2);
    ctx.fill();

    // 8. 前方牵引的优雅深褐拉车驯鹿剪影 + 细金缰绳
    const stride = Math.sin(timeSec * 8.5);
    ctx.strokeStyle = 'rgba(222, 184, 116, 0.58)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(2, -13);
    ctx.quadraticCurveTo(18, -8, 33, -11);
    ctx.stroke();

    ctx.save();
    ctx.translate(31, -4 + Math.abs(stride) * -0.9);
    ctx.fillStyle = '#2d1c1a';
    // 流线躯干与拱颈
    ctx.beginPath();
    ctx.ellipse(0, 0, 8.2, 3.6, -0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(4.5, -1.5);
    ctx.quadraticCurveTo(8, -7, 10.5, -9.5);
    ctx.lineTo(13.5, -8.5);
    ctx.quadraticCurveTo(10, -4, 7.5, 1.5);
    ctx.closePath();
    ctx.fill();
    // 步态四蹄
    ctx.strokeStyle = '#2d1c1a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-5, 2.5);
    ctx.lineTo(-7 - stride * 2.5, 9.2);
    ctx.moveTo(-2.5, 2.5);
    ctx.lineTo(-3 + stride * 2.2, 9.2);
    ctx.moveTo(4.5, 2.2);
    ctx.lineTo(6.5 + stride * 2.5, 9.2);
    ctx.moveTo(2.5, 2.2);
    ctx.lineTo(3 - stride * 2.0, 9.2);
    ctx.stroke();
    // 纤细鹿角
    ctx.strokeStyle = '#4c322c';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(9.8, -9.8);
    ctx.lineTo(8.5, -14.8);
    ctx.moveTo(9.1, -12.4);
    ctx.lineTo(11.6, -14.2);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  /**
   * 渲染场景发光雪广场中央的真 3D 体积感立体主角圣诞树（与 ChristmasTreeSystem 共用 3D 立体渲染内核！）
   * - 鼠标左右移动时，除跟随 Layer 4 (0.76×) 平移外，树自身同步产生真 3D 偏航转动（前枝位移 > 树心 > 后枝）！
   * - 树根自然融入广场雪地色温，彻底告别僵硬发白椭圆底盘！
   */
  private drawNative3DHeroTree(
    ctx: CanvasRenderingContext2D,
    themeId: NativeSceneThemeId,
    timeSec: number,
    parallaxX: number,
    parallaxY: number,
    windStrength: number
  ): void {
    const cfg = NATIVE_SCENE_CONFIGS[themeId];
    const g = this.getHeroTreeBounds(themeId, parallaxX, parallaxY);
    const heroModes: TreeLightMode[] = ['festive', 'warm', 'aurora'];
    const mode = heroModes[this.heroTreeModeIdx % heroModes.length];

    // 将当前平滑视差位移归一化转换为真 3D 偏航转动角（约 ±15°）与轻微俯仰角！
    const maxParallaxX = Math.max(40, Math.min(136, this.width * 0.095) * 0.5);
    const maxParallaxY = Math.max(12, Math.min(34, this.height * 0.042) * 0.5);
    const yawRad = Math.max(-0.28, Math.min(0.28, (-parallaxX / maxParallaxX) * 0.25));
    const pitchRad = Math.max(-0.10, Math.min(0.10, (-parallaxY / maxParallaxY) * 0.08));

    const themeSeeds: Record<NativeSceneThemeId, number> = {
      'native-ab-glass-valley': 20261224,
      'native-golden-valley': 20261225,
      'native-chapel-plaza': 20261226,
      'native-twilight-meadow': 20261227,
      'native-alpine-starlight': 20261228,
    };

    renderVolumetric3DChristmasTree(ctx, {
      cx: g.cx,
      baseY: g.baseY,
      w: g.w,
      h: g.h,
      seed: themeSeeds[themeId],
      timeSec,
      windStrength,
      windPhase: 0.7,
      gustForce: this.heroGustForce,
      shakeAngle: this.heroShakeAngle,
      yawRad,
      pitchRad,
      lightMode: mode,
      showOrnaments: true,
      showBows: true,
      showCanes: false,
      showGingerbread: false,
      showBells: true,
      showPresents: true,
      showStar: true,
      presentBounce: this.heroPresentBounce,
      isHero: true,
      groundYAt: () => g.baseY + 2,
      snowTint: {
        highlight: cfg.snowTint.highlight,
        mid: cfg.snowTint.mid,
        shadow: cfg.snowTint.shadow,
      },
    });
  }
}
