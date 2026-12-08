import { NATIVE_SCENE_CONFIGS, type NativeSceneThemeId } from '../systems/NativeChristmasScenes';

/**
 * 100% 原创 3A 游戏厚涂分层底景 + 原生实时动效圣诞壁纸库（完全不直接套用用户上传参考贴图）
 * 每套主题都针对动态壁纸做了专属分层留白：
 * - 开阔夜空承载实时流动极光柱与偶发璀璨流星
 * - 温暖雪广场承载 42 层阵风弹性摇曳原生主圣诞树（树根半埋暖雪丘、点击摇落树枝给雪人当手臂）
 * - 左右两侧承载 1.64x 哔站强视差厚涂覆雪大雪松框景
 */

export interface StreetGarlandSpan {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  sag: number;
  depth: number;
  withPineAndRibbon?: boolean;
  withLantern?: boolean;
}

export interface WingTwinkleLight {
  rx: number;
  ry: number;
  r: number;
  color: string;
  intensity: number;
  flare?: boolean;
}

export interface ParallaxWingPair {
  leftUrl: string;
  rightUrl: string;
  parallaxX: number;
  parallaxY: number;
  scale: number;
  outwardPushRatio: number;
  verticalOffsetRatio?: number;
  blurPx?: number;
  opacity?: number;
  windSwayAmp?: number;
  leftLights?: WingTwinkleLight[];
  rightLights?: WingTwinkleLight[];
}

export interface HeroTreeConfig {
  left: number;
  right: number;
  top: number;
  bottom: number;
  starX: number;
  starY: number;
  swayPx: number;
  twinkleCount: number;
  starGlowRadius: number;
  bulbColors: string[];
}

export interface SceneSnowTint {
  highlight: string;
  mid: string;
  shadow: string;
  deep: string;
  rim: string;
}

export interface SceneAuroraConfig {
  colors: [string, string, string];
  maxHeightRatio: number;
  opacity: number;
}

export interface SceneDepthConfig {
  vanishX: number;
  vanishY: number;
  mistIntensity: number;
  farParallaxX?: number;
  farParallaxY?: number;
  warmthBoost: number;
  colorFilter?: string;
  heroTree?: HeroTreeConfig;
  chimneys?: Array<{ x: number; y: number }>;
  goldenStardust?: number;
  aurora?: SceneAuroraConfig;
  snowTint?: SceneSnowTint;
  streetGarlands: StreetGarlandSpan[];
  ambientGlows: Array<{ x: number; y: number; r: number; color: string; intensity: number; flare?: boolean }>;
  midWings?: ParallaxWingPair;
  fgWings?: ParallaxWingPair;
  foregroundBoughs?: boolean;
}

export interface WallpaperCatalogItem {
  id: string;
  name: string;
  subtitle: string;
  category: 'overlay' | 'native' | 'illustrated' | 'procedural';
  nativeThemeId?: NativeSceneThemeId;
  imageUrl?: string;
  previewGradient: string;
  canSetSystemWallpaper: boolean;
  depthConfig?: SceneDepthConfig;
  proceduralPreset?:
    | 'winterglow-live'
    | 'midnight-village'
    | 'frozen-river'
    | 'fireside-chalet'
    | 'frosty-pine-dawn'
    | 'starlight-aurora'
    | 'snowy-windowpane'
    | 'alpine-twilight';
}

function makeNativeDepthConfig(themeId: NativeSceneThemeId, vanishX: number, vanishY: number): SceneDepthConfig {
  const cfg = NATIVE_SCENE_CONFIGS[themeId];
  return {
    vanishX,
    vanishY,
    mistIntensity: 0,
    warmthBoost: cfg.warmBoost,
    goldenStardust: cfg.goldenStardust,
    aurora: cfg.aurora,
    snowTint: cfg.snowTint,
    streetGarlands: [],
    ambientGlows: [],
  };
}

/** 透明伴侣模式专用虚拟场景定义（不展示在 4 选 1 圣诞场景列表中，但供 overlay 模式与旧存档查询） */
const TRANSPARENT_WALLPAPER: WallpaperCatalogItem = {
  id: 'transparent',
  name: '透明叠加',
  subtitle: '透明穿透至真实 Windows 桌面与软件窗口',
  category: 'overlay',
  previewGradient:
    'repeating-conic-gradient(#16212c 0% 25%, #203040 0% 50%) 50% / 18px 18px',
  canSetSystemWallpaper: false,
};

/** 精选 4 套核心圣诞场景（保留原 1、2、4、5） */
export const WALLPAPER_CATALOG: WallpaperCatalogItem[] = [
  {
    id: 'alpine-castle-square',
    name: '古堡雪峰广场',
    subtitle: '雪峰古堡与暖光酒馆广场',
    category: 'illustrated',
    imageUrl: 'wallpapers/alpine-castle-square.jpg',
    previewGradient: 'linear-gradient(145deg, #061834 0%, #1d3c63 38%, #c98640 78%, #ffe1a0 100%)',
    canSetSystemWallpaper: true,
    depthConfig: {
      vanishX: 0.365,
      vanishY: 0.62,
      mistIntensity: 0.11,
      warmthBoost: 0.14,
      goldenStardust: 0.90,
      aurora: {
        colors: ['rgba(68, 224, 190, 0.24)', 'rgba(72, 168, 232, 0.17)', 'rgba(130, 118, 226, 0.12)'],
        maxHeightRatio: 0.44,
        opacity: 0.48,
      },
      snowTint: {
        highlight: 'rgba(250, 245, 238, 1.0)',
        mid: 'rgba(220, 224, 236, 0.99)',
        shadow: 'rgba(148, 160, 188, 0.99)',
        deep: 'rgba(92, 108, 142, 1.0)',
        rim: 'rgba(252, 236, 212, 0.42)',
      },
      streetGarlands: [],
      ambientGlows: [],
    },
  },
  {
    id: 'medieval-snow-street',
    name: '中世纪圣诞雪街',
    subtitle: '欧洲老城暖光橱窗与钟楼',
    category: 'illustrated',
    imageUrl: 'wallpapers/medieval-snow-street.jpg',
    previewGradient: 'linear-gradient(145deg, #07162e 0%, #1c3154 38%, #c98640 78%, #ffe1a0 100%)',
    canSetSystemWallpaper: true,
    depthConfig: {
      vanishX: 0.375,
      vanishY: 0.60,
      mistIntensity: 0.14,
      warmthBoost: 0.14,
      goldenStardust: 0.92,
      aurora: {
        colors: ['rgba(74, 212, 186, 0.22)', 'rgba(84, 158, 232, 0.16)', 'rgba(138, 114, 224, 0.11)'],
        maxHeightRatio: 0.40,
        opacity: 0.44,
      },
      snowTint: {
        highlight: 'rgba(252, 244, 232, 1.0)',
        mid: 'rgba(228, 220, 220, 0.99)',
        shadow: 'rgba(156, 152, 174, 0.99)',
        deep: 'rgba(98, 98, 126, 1.0)',
        rim: 'rgba(255, 236, 204, 0.40)',
      },
      streetGarlands: [],
      ambientGlows: [],
    },
  },
  {
    id: 'native-ab-glass-valley',
    name: '极夜琉璃山城',
    subtitle: '极夜玻璃暖房与北极光山城',
    category: 'native',
    nativeThemeId: 'native-ab-glass-valley',
    imageUrl: 'wallpapers/ab-fusion-valley.jpg',
    previewGradient: 'linear-gradient(145deg, #06122c 0%, #193b70 42%, #d49656 76%, #ffe6a8 100%)',
    canSetSystemWallpaper: true,
    depthConfig: makeNativeDepthConfig('native-ab-glass-valley', 0.52, 0.56),
  },
  {
    id: 'native-golden-valley',
    name: '星月金路圣诞谷',
    subtitle: '极光星空与发光雪路山谷',
    category: 'native',
    nativeThemeId: 'native-golden-valley',
    imageUrl: 'wallpapers/orig-golden-valley.jpg',
    previewGradient: 'linear-gradient(145deg, #0b1922 0%, #244042 42%, #b87b3e 78%, #ffd882 100%)',
    canSetSystemWallpaper: true,
    depthConfig: makeNativeDepthConfig('native-golden-valley', 0.56, 0.58),
  },
];

export function getWallpaperById(id: string): WallpaperCatalogItem {
  if (id === 'transparent') return TRANSPARENT_WALLPAPER;
  return WALLPAPER_CATALOG.find((w) => w.id === id) ?? WALLPAPER_CATALOG[0];
}
