import {
  DEFAULT_SOUND_CHANNELS,
  SOUND_CHANNEL_CATALOG,
  type SoundChannelKey,
} from '../audio/SoundEngine';
import { WALLPAPER_CATALOG } from '../engine/Wallpapers';
import { getSleepsUntilChristmas } from '../systems/AdventCalendarSystem';
import {
  COMPANION_CATALOG,
  DEFAULT_COMPANION_COUNTS,
  MAX_COMPANIONS_PER_KIND,
} from '../systems/ChristmasCompanionSystem';
import type {
  AdventCalendarData,
  ChristmasTreeData,
  CleanupCounts,
  CompanionKind,
  ControlCenterTab,
  GarlandData,
  InteractionTool,
  LightAnimationMode,
  LightBulbStyle,
  LightColorPalette,
  MultiMonitorMode,
  OrnamentData,
  OrnamentKind,
  RunMode,
  SnowmanBodyType,
  SnowmanButtonStyle,
  SnowmanData,
  SnowmanExpression,
  SnowmanHat,
  SnowmanProp,
  SnowmanScarfStyle,
  TreeLightMode,
  TreeScalePreset,
  WallpaperSettings,
  WindowDecorStyle,
  WorkAreaInsets,
} from '../types';

/** 右键全对象集成编辑小卡片的数据描述 */
export type EntityEditorCardData =
  | { kind: 'snowman'; data: SnowmanData }
  | { kind: 'tree'; data: ChristmasTreeData }
  | { kind: 'garland'; data: GarlandData }
  | { kind: 'ornament'; data: OrnamentData }
  | { kind: 'calendar'; data: AdventCalendarData }
  | { kind: 'loose-ball'; x: number; y: number; hasTwoBallStack: boolean; ballCount: number }
  | { kind: 'branch'; x: number; y: number }
  | { kind: 'tree-3d'; x: number; y: number };

/** 右键编辑小卡片的扩展回调（未提供时回退至 ControlCenterCallbacks） */
export interface EntityEditorActions {
  /** 点击「拖拽移动」按钮后关闭卡片并进入该物体的实时拖拽移动模式 */
  onStartDrag?: () => void;
  onUpdateGarland?: (
    id: string,
    patch: Partial<Pick<GarlandData, 'style' | 'palette' | 'customColor' | 'animMode'>> & {
      bulbStyle?: LightBulbStyle;
    }
  ) => GarlandData | null;
  onDeleteGarland?: (id: string) => void;
  onUpdateOrnament?: (
    id: string,
    patch: Partial<Pick<OrnamentData, 'kind' | 'color' | 'scale'>>
  ) => OrnamentData | null;
  onDeleteOrnament?: (id: string) => void;
  onDeleteLooseBallAt?: (x: number, y: number) => void;
  onDeleteBranchAt?: (x: number, y: number) => void;
  onDelete3DTreeAt?: (x: number, y: number) => void;
  onClose?: () => void;
}

export interface ControlCenterSnapshot {
  settings: WallpaperSettings;
  activeTool: InteractionTool;
  activeOrnamentKind: OrnamentKind;
  calendar: AdventCalendarData;
  selectedSnowman: SnowmanData | null;
  selectedTree: ChristmasTreeData | null;
  counts: {
    garlands: number;
    ornaments: number;
    snowmen: number;
    looseSnowballs: number;
    hasTwoBallStack: boolean;
    trees: number;
    windowsDetected: number;
    closedMockWindows: number;
    nextPlowSeconds: number;
    plowActive: boolean;
  };
  /** 分类清理实时计数（未传时自动从 counts 兜底计算） */
  cleanupCounts?: CleanupCounts;
  /** 圣诞伙伴团当前活跃总数（含 5 位伙伴 + 画布手堆活雪人） */
  companionTotal?: number;
  /** 独立原生控制面板当前是否已打开（同步右下角按钮常亮态） */
  controlPanelOpen?: boolean;
  idlePreviewActive: boolean;
}

export interface ControlCenterCallbacks {
  onPatchSettings: (patch: Partial<WallpaperSettings>) => void;
  onToggleSnowing: () => void;
  onClearSnow: () => void;
  onSelectTool: (tool: InteractionTool, minimizePanel?: boolean) => void;
  onSelectLightOptions: (
    style: LightBulbStyle,
    palette: LightColorPalette,
    customColor: string,
    animMode: LightAnimationMode,
    applyExisting: boolean
  ) => void;
  onAddTopSwagLights: () => void;
  onStringAllWindows: () => void;
  onPlaceSingleSnowball: (size: 'lg' | 'md' | 'sm', target: 'ground' | 'window' | 'stack-next') => void;
  onFinishTwoBallSnowman: () => void;
  onReopenMockWindows: () => void;
  onUpdateSnowman: (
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
  ) => void;
  onDeleteSnowman: (id: string) => void;
  onAddTree: (scale: TreeScalePreset) => void;
  onUpdateTree: (id: string, patch: Partial<ChristmasTreeData>) => void;
  onDeleteTree: (id: string) => void;
  onSelectOrnament: (kind: OrnamentKind) => void;
  onToggleCalendarPlaced: (placed: boolean) => void;
  onToggleCalendarPreviewUnlock: (enabled: boolean) => void;
  onResetCalendarDoors: () => void;
  onApplyPreset: () => void;
  onClearDecorations: () => void;
  onSwitchRunMode: (mode: RunMode) => void;
  onSetSystemWallpaper: (wallpaperId: string, relativePath: string) => void;
  onPreviewScreenSaver: () => void;
  onSummonPlow: () => void;
  onLaunchFireworks: () => void;
  onSummonSleigh: () => void;
  onRequestHostEditMode: (openPanel: boolean, tab?: ControlCenterTab) => void;
  onRequestClose: () => void;
  /** 独立原生控制面板窗体可选回调：启动 125Hz 原生屏幕拖拽 */
  onStartNativeDrag?: () => void;
  /** 独立原生控制面板窗体可选回调：切换窗口置顶图钉 */
  onTogglePanelTopMost?: (topMost?: boolean) => void;
  /** 独立原生控制面板窗体可选回调：双击标题栏快速停靠 */
  onSnapPanel?: (anchor?: 'right' | 'center') => void;
  /** 分类清理：清空全部雪人与散落雪球/树枝 */
  onClearSnowmen?: () => void;
  /** 分类清理：清空全部彩灯、挂饰、额外圣诞树与日历（保留雪人） */
  onClearDecorationsOnly?: () => void;
  /** 一键还原纯净壁纸（清雪 + 清雪人 + 清装饰） */
  onResetPureDesktop?: () => void;
  /** 多屏显示模式切换（all = 所有屏幕，primary = 仅主屏） */
  onSwitchMultiMonitorMode?: (mode: MultiMonitorMode) => void;
  /** 7 项场景感知冬夜音效开关与单项试听 */
  onToggleSoundChannel?: (key: SoundChannelKey, enabled: boolean) => void;
  onPreviewSoundChannel?: (key: SoundChannelKey) => void;
  /** 圣诞伙伴团数量增减与总开关（snowman 联动 SnowmanSystem 活雪人） */
  onCompanionAdjustCount?: (kind: CompanionKind, delta: number) => void;
  onCompanionSetEnabled?: (enabled: boolean) => void;
}

type PrimarySection = 'scene' | 'decorate' | 'settings';
type DecorSubCard = 'snowmen' | 'tree' | 'lights' | 'decorations' | 'calendar' | 'eraser';
type SnowmanEditorTab = 'hat' | 'scarf' | 'face' | 'prop' | 'body';

const SNOWMAN_EDITOR_TABS: Array<{ id: SnowmanEditorTab; label: string }> = [
  { id: 'hat', label: '帽子' },
  { id: 'scarf', label: '围巾' },
  { id: 'face', label: '表情' },
  { id: 'prop', label: '手持' },
  { id: 'body', label: '体型' },
];

const SNOWMAN_SCARF_STYLES: Array<[SnowmanScarfStyle, string]> = [
  ['plaid', '格纹围巾'],
  ['stripe', '条纹围巾'],
  ['fluffy', '绒毛围巾'],
];

const SNOWMAN_BODY_TYPES: Array<[SnowmanBodyType, string]> = [
  ['pear', '经典梨形'],
  ['tall', '高挑修长'],
  ['chubby-mini', '圆润小胖'],
  ['tilted-playful', '俏皮歪头'],
];

const SNOWMAN_BUTTON_STYLES: Array<[SnowmanButtonStyle, string]> = [
  ['coal', '黑煤纽扣'],
  ['pinecone', '松果纽扣'],
  ['wood', '木质纽扣'],
];

/** 雪人右键编辑卡片：纯彩色迷你 SVG 图形预览（零文字标签，高辨识度圆润插画风） */
function renderSnowmanHatPreviewSvg(hat: SnowmanHat): string {
  switch (hat) {
    case 'santa':
      return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
        <path d="M10 28 C12 14, 24 8, 36 14 C31 18, 33 24, 37 25" fill="#e5484d" stroke="#b92b30" stroke-width="1.4" stroke-linecap="round"/>
        <circle cx="38" cy="25" r="4.2" fill="#fffaf4" stroke="#d8dfe8" stroke-width="1"/>
        <rect x="8" y="25" width="26" height="7" rx="3.5" fill="#fffaf4" stroke="#d8dfe8" stroke-width="1.1"/>
      </svg>`;
    case 'beanie':
      return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
        <circle cx="24" cy="9" r="4.2" fill="#f7c873" stroke="#d69b3a" stroke-width="1.1"/>
        <path d="M11 26 C11 15, 37 15, 37 26 Z" fill="#4f93e6" stroke="#2f6bb5" stroke-width="1.3"/>
        <path d="M13 21 Q24 18 35 21" fill="none" stroke="#fff6e0" stroke-width="2.2" stroke-linecap="round"/>
        <rect x="9" y="24" width="30" height="7" rx="3.5" fill="#3b78c7" stroke="#285896" stroke-width="1.2"/>
      </svg>`;
    case 'earmuffs':
      return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
        <path d="M11 24 C11 10, 37 10, 37 24" fill="none" stroke="#e86f9a" stroke-width="3.6" stroke-linecap="round"/>
        <ellipse cx="11" cy="25" rx="5.5" ry="6.8" fill="#ff9ebb" stroke="#d65684" stroke-width="1.3"/>
        <ellipse cx="37" cy="25" rx="5.5" ry="6.8" fill="#ff9ebb" stroke="#d65684" stroke-width="1.3"/>
      </svg>`;
    case 'tophat':
      return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
        <rect x="15" y="9" width="18" height="19" rx="3" fill="#2c3440" stroke="#161b24" stroke-width="1.3"/>
        <rect x="15" y="22" width="18" height="4" fill="#e5484d"/>
        <rect x="9" y="26" width="30" height="4.8" rx="2.4" fill="#232a35" stroke="#12161d" stroke-width="1.2"/>
      </svg>`;
    case 'green-tophat':
      return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
        <rect x="15" y="9" width="18" height="19" rx="3" fill="#2f855a" stroke="#1e5c3d" stroke-width="1.3"/>
        <rect x="15" y="22" width="18" height="4" fill="#f6c453"/>
        <rect x="9" y="26" width="30" height="4.8" rx="2.4" fill="#276e4a" stroke="#194d33" stroke-width="1.2"/>
      </svg>`;
    case 'none':
    default:
      return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
        <circle cx="24" cy="20" r="11" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1.8" stroke-dasharray="3.5 3.5"/>
        <path d="M17 27 L31 13" stroke="rgba(255,255,255,0.55)" stroke-width="1.8" stroke-linecap="round"/>
      </svg>`;
  }
}

function renderSnowmanScarfColorSvg(color: string): string {
  return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
    <path d="M10 15 Q24 21 38 15 L36 22 Q24 28 12 22 Z" fill="${color}" stroke="rgba(0,0,0,0.18)" stroke-width="1.1"/>
    <path d="M27 21 L33 21 L35 34 L28 33 Z" fill="${color}" stroke="rgba(0,0,0,0.16)" stroke-width="1.1" stroke-linejoin="round"/>
    <path d="M15 18 Q24 22 33 18" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="1.4" stroke-linecap="round"/>
    <path d="M29 33 v3 M31.5 33.5 v3 M34 34 v3" stroke="rgba(255,248,230,0.8)" stroke-width="1.3" stroke-linecap="round"/>
  </svg>`;
}

function renderSnowmanScarfStyleSvg(style: SnowmanScarfStyle, color: string): string {
  if (style === 'plaid') {
    return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
      <rect x="8" y="13" width="32" height="14" rx="5" fill="${color}" stroke="rgba(0,0,0,0.18)" stroke-width="1.1"/>
      <path d="M15 13 v14 M24 13 v14 M33 13 v14 M8 20 h32" stroke="rgba(255,245,220,0.65)" stroke-width="2"/>
    </svg>`;
  }
  if (style === 'stripe') {
    return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
      <rect x="8" y="13" width="32" height="14" rx="5" fill="${color}" stroke="rgba(0,0,0,0.18)" stroke-width="1.1"/>
      <path d="M14 14 L18 26 M22 14 L26 26 M30 14 L34 26" stroke="rgba(255,255,255,0.78)" stroke-width="2.4" stroke-linecap="round"/>
    </svg>`;
  }
  return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
    <path d="M12 20 C12 13, 19 12, 24 14 C29 12, 36 13, 36 20 C36 26, 29 27, 24 25 C19 27, 12 26, 12 20 Z" fill="${color}" stroke="rgba(255,255,255,0.55)" stroke-width="1.6"/>
    <circle cx="15" cy="18" r="2.2" fill="rgba(255,255,255,0.35)"/>
    <circle cx="24" cy="17" r="2.5" fill="rgba(255,255,255,0.35)"/>
    <circle cx="33" cy="18" r="2.2" fill="rgba(255,255,255,0.35)"/>
  </svg>`;
}

function renderSnowmanExpressionSvg(exp: SnowmanExpression): string {
  let eyes = '<circle cx="19" cy="18" r="2" fill="#232c38"/><circle cx="29" cy="18" r="2" fill="#232c38"/>';
  let mouth = '<path d="M19 25 Q24 29 29 25" fill="none" stroke="#232c38" stroke-width="1.7" stroke-linecap="round"/>';
  let cheeks = '<circle cx="15.5" cy="22.5" r="2.3" fill="rgba(255,126,142,0.5)"/><circle cx="32.5" cy="22.5" r="2.3" fill="rgba(255,126,142,0.5)"/>';

  if (exp === 'joy') {
    eyes = '<path d="M16.5 18.5 Q19 15.5 21.5 18.5 M26.5 18.5 Q29 15.5 31.5 18.5" fill="none" stroke="#232c38" stroke-width="1.8" stroke-linecap="round"/>';
    mouth = '<path d="M18.5 24.5 Q24 30.5 29.5 24.5" fill="none" stroke="#232c38" stroke-width="1.8" stroke-linecap="round"/>';
  } else if (exp === 'wink') {
    eyes = '<circle cx="19" cy="18" r="2" fill="#232c38"/><path d="M26.5 18.2 Q29 16.2 31.5 18.2" fill="none" stroke="#232c38" stroke-width="1.8" stroke-linecap="round"/>';
  } else if (exp === 'curious') {
    eyes = '<circle cx="19" cy="17.5" r="2.3" fill="#232c38"/><circle cx="29" cy="17.5" r="2.3" fill="#232c38"/><circle cx="19.6" cy="16.8" r="0.7" fill="#fff"/><circle cx="29.6" cy="16.8" r="0.7" fill="#fff"/>';
    mouth = '<circle cx="24" cy="26" r="2" fill="none" stroke="#232c38" stroke-width="1.7"/>';
  } else if (exp === 'shy') {
    cheeks = '<ellipse cx="15" cy="22.5" rx="3.2" ry="2.1" fill="rgba(255,108,136,0.75)"/><ellipse cx="33" cy="22.5" rx="3.2" ry="2.1" fill="rgba(255,108,136,0.75)"/>';
    mouth = '<path d="M21 25.5 Q24 27.2 27 25.5" fill="none" stroke="#232c38" stroke-width="1.6" stroke-linecap="round"/>';
  }

  return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
    <circle cx="24" cy="20" r="14" fill="#f7fbff" stroke="#cbd8e8" stroke-width="1.2"/>
    ${cheeks}
    ${eyes}
    <path d="M24 20.5 L31.5 22 L24 23.2 Z" fill="#f28c38" stroke="#c96518" stroke-width="0.7" stroke-linejoin="round"/>
    ${mouth}
  </svg>`;
}

function renderSnowmanPropSvg(prop: SnowmanProp): string {
  switch (prop) {
    case 'cane':
      return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
        <path d="M28 33 V14 A6 6 0 0 0 16 14 V16" fill="none" stroke="#fff8f4" stroke-width="4.5" stroke-linecap="round"/>
        <path d="M28 33 V14 A6 6 0 0 0 16 14 V16" fill="none" stroke="#e5484d" stroke-width="4.5" stroke-dasharray="4 4" stroke-linecap="round"/>
      </svg>`;
    case 'broom':
      return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
        <path d="M31 7 L19 25" stroke="#9e6b40" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M14 23 L23 28 L19 35 L9 30 Z" fill="#e0b25c" stroke="#a67c32" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M14 23 L23 28" stroke="#d94848" stroke-width="2.2" stroke-linecap="round"/>
      </svg>`;
    case 'lantern':
      return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
        <path d="M19 12 C19 8, 29 8, 29 12" fill="none" stroke="#d4a353" stroke-width="1.8"/>
        <rect x="17" y="13" width="14" height="17" rx="4" fill="#ffe18c" stroke="#c9933b" stroke-width="1.5"/>
        <circle cx="24" cy="21.5" r="4.2" fill="#fff7d6"/>
        <rect x="15" y="12" width="18" height="3" rx="1.5" fill="#42362a"/>
        <rect x="15" y="29" width="18" height="3" rx="1.5" fill="#42362a"/>
      </svg>`;
    case 'none':
    default:
      return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
        <circle cx="24" cy="20" r="11" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1.8" stroke-dasharray="3.5 3.5"/>
        <path d="M17 27 L31 13" stroke="rgba(255,255,255,0.55)" stroke-width="1.8" stroke-linecap="round"/>
      </svg>`;
  }
}

function renderSnowmanBodySvg(body: SnowmanBodyType): string {
  if (body === 'tall') {
    return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
      <circle cx="24" cy="30" r="7.5" fill="#f7fbff" stroke="#c7d6e6" stroke-width="1.1"/>
      <circle cx="24" cy="19.5" r="5.8" fill="#f7fbff" stroke="#c7d6e6" stroke-width="1.1"/>
      <circle cx="24" cy="10.5" r="4.5" fill="#f7fbff" stroke="#c7d6e6" stroke-width="1.1"/>
    </svg>`;
  }
  if (body === 'chubby-mini') {
    return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
      <ellipse cx="24" cy="29" rx="11.5" ry="8.5" fill="#f7fbff" stroke="#c7d6e6" stroke-width="1.1"/>
      <circle cx="24" cy="16.5" r="7" fill="#f7fbff" stroke="#c7d6e6" stroke-width="1.1"/>
    </svg>`;
  }
  if (body === 'tilted-playful') {
    return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
      <g transform="rotate(-10 24 30)">
        <circle cx="24" cy="29" r="8.5" fill="#f7fbff" stroke="#c7d6e6" stroke-width="1.1"/>
        <circle cx="25" cy="19" r="6.2" fill="#f7fbff" stroke="#c7d6e6" stroke-width="1.1"/>
        <circle cx="26" cy="11" r="4.8" fill="#f7fbff" stroke="#c7d6e6" stroke-width="1.1"/>
      </g>
    </svg>`;
  }
  return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
    <circle cx="24" cy="29" r="9.5" fill="#f7fbff" stroke="#c7d6e6" stroke-width="1.1"/>
    <circle cx="24" cy="18.5" r="6.4" fill="#f7fbff" stroke="#c7d6e6" stroke-width="1.1"/>
    <circle cx="24" cy="10.5" r="4.6" fill="#f7fbff" stroke="#c7d6e6" stroke-width="1.1"/>
  </svg>`;
}

function renderSnowmanButtonSvg(btn: SnowmanButtonStyle): string {
  if (btn === 'pinecone') {
    return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
      <ellipse cx="24" cy="20" rx="7.5" ry="10" fill="#8b5a34" stroke="#5c381c" stroke-width="1.2"/>
      <path d="M18 16 Q24 20 30 16 M17 22 Q24 26 31 22" fill="none" stroke="#c89462" stroke-width="1.3"/>
    </svg>`;
  }
  if (btn === 'wood') {
    return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
      <circle cx="24" cy="20" r="9" fill="#c7955e" stroke="#8c6234" stroke-width="1.3"/>
      <circle cx="21.5" cy="18.5" r="1.3" fill="#5e3e1c"/><circle cx="26.5" cy="18.5" r="1.3" fill="#5e3e1c"/>
      <circle cx="21.5" cy="22.5" r="1.3" fill="#5e3e1c"/><circle cx="26.5" cy="22.5" r="1.3" fill="#5e3e1c"/>
    </svg>`;
  }
  return `<svg class="sm-prev-svg" viewBox="0 0 48 40" aria-hidden="true">
    <path d="M17 16 L24 11 L32 16 L30 26 L21 28 L15 22 Z" fill="#2c333d" stroke="#15191f" stroke-width="1.2" stroke-linejoin="round"/>
    <circle cx="21" cy="17" r="1.6" fill="rgba(255,255,255,0.28)"/>
  </svg>`;
}

/** 6 位圣诞伙伴高辨识度彩色迷你 SVG 头像（童话精致插画质感） */
function renderCompanionAvatarSvg(kind: CompanionKind): string {
  switch (kind) {
    case 'snowman':
      return `<svg class="cc-comp-svg" viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="24.5" r="8.2" fill="#f5fbff" stroke="#bfd6ee" stroke-width="1.2"/>
        <circle cx="18" cy="14.2" r="5.8" fill="#ffffff" stroke="#c7dcf2" stroke-width="1.2"/>
        <rect x="13" y="4.2" width="10" height="5.4" rx="1.6" fill="#262e3c"/>
        <rect x="13" y="7.5" width="10" height="1.8" fill="#e5484d"/>
        <rect x="10.5" y="9.1" width="15" height="2.2" rx="1.1" fill="#1e2532"/>
        <path d="M12.5 18.8 Q18 21.2 23.5 18.8 L22.8 21.4 Q18 23.6 13.2 21.4 Z" fill="#e5484d"/>
        <path d="M20.5 20.6 L23.5 20.8 L24.6 26.8 L21.4 26.2 Z" fill="#cf353a"/>
        <circle cx="16.1" cy="13.8" r="1.05" fill="#1f2937"/>
        <circle cx="19.9" cy="13.8" r="1.05" fill="#1f2937"/>
        <circle cx="14.3" cy="15.3" r="1.15" fill="rgba(255,124,144,0.62)"/>
        <circle cx="21.7" cy="15.3" r="1.15" fill="rgba(255,124,144,0.62)"/>
        <path d="M18 14.6 L22.4 15.6 L18 16.4 Z" fill="#f58a2c"/>
        <circle cx="18" cy="24.5" r="1.1" fill="#2b3442"/>
        <circle cx="18" cy="28" r="1.1" fill="#2b3442"/>
      </svg>`;
    case 'penguin':
      return `<svg class="cc-comp-svg" viewBox="0 0 36 36" aria-hidden="true">
        <ellipse cx="14.2" cy="30.8" rx="3.1" ry="1.6" fill="#f59e0b"/>
        <ellipse cx="21.8" cy="30.8" rx="3.1" ry="1.6" fill="#f59e0b"/>
        <ellipse cx="18" cy="20.5" rx="9.4" ry="10.8" fill="#2d4878" stroke="#1e3358" stroke-width="1.1"/>
        <ellipse cx="18" cy="22.4" rx="6.3" ry="8.1" fill="#f8fbff"/>
        <path d="M10.2 13.8 C11 6.5, 25 6.5, 25.8 13.8" fill="none" stroke="#e5484d" stroke-width="2.4" stroke-linecap="round"/>
        <ellipse cx="9.6" cy="15.2" rx="2.6" ry="3.4" fill="#ff6b78" stroke="#c83542" stroke-width="0.9"/>
        <ellipse cx="26.4" cy="15.2" rx="2.6" ry="3.4" fill="#ff6b78" stroke="#c83542" stroke-width="0.9"/>
        <circle cx="14.9" cy="15.4" r="1.3" fill="#182030"/>
        <circle cx="21.1" cy="15.4" r="1.3" fill="#182030"/>
        <circle cx="15.3" cy="14.9" r="0.45" fill="#ffffff"/>
        <circle cx="21.5" cy="14.9" r="0.45" fill="#ffffff"/>
        <circle cx="13.2" cy="17.2" r="1.2" fill="rgba(255,134,154,0.6)"/>
        <circle cx="22.8" cy="17.2" r="1.2" fill="rgba(255,134,154,0.6)"/>
        <path d="M16 17.2 L20 17.2 L18 20 Z" fill="#f59e0b" stroke="#c97706" stroke-width="0.6" stroke-linejoin="round"/>
      </svg>`;
    case 'reindeer':
      return `<svg class="cc-comp-svg" viewBox="0 0 36 36" aria-hidden="true">
        <path d="M13.5 11.5 L10 5.5 M11.6 8.2 L8.2 7.4 M12.2 6.8 L14 4.5" fill="none" stroke="#7c4a21" stroke-width="2.1" stroke-linecap="round"/>
        <path d="M22.5 11.5 L26 5.5 M24.4 8.2 L27.8 7.4 M23.8 6.8 L22 4.5" fill="none" stroke="#7c4a21" stroke-width="2.1" stroke-linecap="round"/>
        <ellipse cx="10.8" cy="14" rx="3.1" ry="1.8" transform="rotate(-18 10.8 14)" fill="#b97238"/>
        <ellipse cx="25.2" cy="14" rx="3.1" ry="1.8" transform="rotate(18 25.2 14)" fill="#b97238"/>
        <ellipse cx="18" cy="26.2" rx="6.6" ry="5.6" fill="#b97238"/>
        <ellipse cx="18" cy="17.5" rx="7.6" ry="6.8" fill="#cb8142" stroke="#965926" stroke-width="1"/>
        <ellipse cx="18" cy="20.4" rx="4.8" ry="3.2" fill="#f4d7b2"/>
        <circle cx="15" cy="16.2" r="1.25" fill="#231812"/>
        <circle cx="21" cy="16.2" r="1.25" fill="#231812"/>
        <circle cx="18" cy="19.3" r="2.35" fill="#ef4444" stroke="#b91c1c" stroke-width="0.7"/>
        <circle cx="17.3" cy="18.6" r="0.7" fill="#ffd2d2"/>
        <path d="M12.5 23.8 Q18 26.2 23.5 23.8" fill="none" stroke="#dc2626" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="18" cy="25.8" r="2.2" fill="#fbbf24" stroke="#b45309" stroke-width="0.7"/>
      </svg>`;
    case 'polar-bear':
      return `<svg class="cc-comp-svg" viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="11.5" cy="12.5" r="3.1" fill="#f6f9fd" stroke="#c8d8ea" stroke-width="1"/>
        <circle cx="24.5" cy="12.5" r="3.1" fill="#f6f9fd" stroke="#c8d8ea" stroke-width="1"/>
        <circle cx="18" cy="25.8" r="7.2" fill="#f4f8fc" stroke="#c8d8ea" stroke-width="1.1"/>
        <circle cx="18" cy="17.2" r="7.1" fill="#ffffff" stroke="#c8d8ea" stroke-width="1.1"/>
        <circle cx="18" cy="5.6" r="2.4" fill="#fbbf24"/>
        <path d="M11.6 12.8 C12.4 6.8, 23.6 6.8, 24.4 12.8 Z" fill="#22a559" stroke="#16793f" stroke-width="1"/>
        <rect x="10.8" y="11.6" width="14.4" height="2.8" rx="1.4" fill="#e5484d"/>
        <ellipse cx="18" cy="19.8" rx="3.4" ry="2.3" fill="#edf4fc"/>
        <circle cx="15.2" cy="17.1" r="1.1" fill="#1e293b"/>
        <circle cx="20.8" cy="17.1" r="1.1" fill="#1e293b"/>
        <ellipse cx="18" cy="18.9" rx="1.5" ry="1.1" fill="#2a3444"/>
        <circle cx="13.2" cy="18.8" r="1.15" fill="rgba(255,134,154,0.58)"/>
        <circle cx="22.8" cy="18.8" r="1.15" fill="rgba(255,134,154,0.58)"/>
        <path d="M12.2 23.2 Q18 25.4 23.8 23.2 L23 25.6 Q18 27.6 13 25.6 Z" fill="#e5484d"/>
      </svg>`;
    case 'elf':
      return `<svg class="cc-comp-svg" viewBox="0 0 36 36" aria-hidden="true">
        <path d="M9.6 18.2 L6.5 16.5 L10.2 15.2 Z" fill="#f7cfb0"/>
        <path d="M26.4 18.2 L29.5 16.5 L25.8 15.2 Z" fill="#f7cfb0"/>
        <path d="M12 24.5 L24 24.5 L25.5 31.8 L10.5 31.8 Z" fill="#1f9d55" stroke="#146c3a" stroke-width="1"/>
        <circle cx="18" cy="17.8" r="6.8" fill="#fde0c6" stroke="#d9a982" stroke-width="1"/>
        <path d="M10.5 14.2 L18.5 3.6 L25.8 14.2 Z" fill="#22a559" stroke="#15703c" stroke-width="1" stroke-linejoin="round"/>
        <circle cx="18.5" cy="4.2" r="2.1" fill="#fbbf24"/>
        <rect x="9.8" y="12.8" width="16.4" height="3" rx="1.5" fill="#fffaf2" stroke="#dce4ee" stroke-width="0.8"/>
        <circle cx="15.4" cy="17.8" r="1.15" fill="#1f2937"/>
        <circle cx="20.6" cy="17.8" r="1.15" fill="#1f2937"/>
        <path d="M16 20.6 Q18 22.3 20 20.6" fill="none" stroke="#9a4e32" stroke-width="1.3" stroke-linecap="round"/>
        <circle cx="13.5" cy="19.6" r="1.2" fill="rgba(255,120,140,0.58)"/>
        <circle cx="22.5" cy="19.6" r="1.2" fill="rgba(255,120,140,0.58)"/>
        <path d="M14.2 24.8 L18 26.4 L14.2 28 Z M21.8 24.8 L18 26.4 L21.8 28 Z" fill="#e5484d"/>
        <circle cx="18" cy="26.4" r="1.4" fill="#fbbf24"/>
      </svg>`;
    case 'gingerbread':
    default:
      return `<svg class="cc-comp-svg" viewBox="0 0 36 36" aria-hidden="true">
        <path d="M11 21.8 L6.2 20.2 A2.1 2.1 0 0 1 7.6 16.3 L12.4 18.2 Z" fill="#b96d34"/>
        <path d="M25 21.8 L29.8 20.2 A2.1 2.1 0 0 0 28.4 16.3 L23.6 18.2 Z" fill="#b96d34"/>
        <rect x="11.6" y="18.8" width="12.8" height="12.6" rx="5.2" fill="#c6783c" stroke="#8f4f20" stroke-width="1.1"/>
        <circle cx="18" cy="12.8" r="6.8" fill="#cc7e40" stroke="#8f4f20" stroke-width="1.1"/>
        <path d="M13 8.8 Q15.5 7 18 8.8 Q20.5 7 23 8.8" fill="none" stroke="#fff9f2" stroke-width="1.7" stroke-linecap="round"/>
        <circle cx="15.5" cy="12.4" r="1.25" fill="#ffffff"/>
        <circle cx="20.5" cy="12.4" r="1.25" fill="#ffffff"/>
        <circle cx="15.5" cy="12.4" r="0.65" fill="#2d1b10"/>
        <circle cx="20.5" cy="12.4" r="0.65" fill="#2d1b10"/>
        <path d="M15.4 15.4 Q18 17.6 20.6 15.4" fill="none" stroke="#fff9f2" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M14.5 19.6 L18 21 L14.5 22.4 Z M21.5 19.6 L18 21 L21.5 22.4 Z" fill="#e5484d"/>
        <circle cx="18" cy="24.5" r="1.45" fill="#22c55e" stroke="#ffffff" stroke-width="0.6"/>
        <circle cx="18" cy="28.3" r="1.45" fill="#ef4444" stroke="#ffffff" stroke-width="0.6"/>
      </svg>`;
  }
}

const PANEL_POS_STORAGE_KEY = 'winterglow_cc_pos_v2';

/** 统一 1.5px 细线定制 SVG 图标库（替代系统 Emoji，契合冬日木艺工坊与黄铜手账美学） */
const SVG_PATHS = {
  snowflake:
    '<path d="M10 2v16M2 10h16M4.4 4.4l11.2 11.2M15.6 4.4L4.4 15.6M8 3.6L10 5.5l2-1.9M8 16.4l2-1.9 2 1.9M3.6 8L5.5 10l-1.9 2M16.4 8l-1.9 2 1.9 2"/>',
  scene:
    '<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M2.5 13l4-3.8 3.2 3 2.8-2.6 5 4.4"/><circle cx="13.5" cy="7.2" r="1.2"/>',
  tree: '<path d="M10 2.5L5.2 9h2.6L4.2 14h11.6l-3.6-5h2.6L10 2.5z"/><path d="M10 14v3.5M7.8 17.5h4.4"/>',
  sliders:
    '<path d="M3 5.5h14M3 10h14M3 14.5h14"/><circle cx="7" cy="5.5" r="1.6" fill="currentColor"/><circle cx="13" cy="10" r="1.6" fill="currentColor"/><circle cx="8.5" cy="14.5" r="1.6" fill="currentColor"/>',
  snowman:
    '<circle cx="10" cy="6.2" r="2.7"/><circle cx="10" cy="13.4" r="4.1"/><path d="M7.6 9h4.8M4.5 11.5l1.8 1M15.5 11.5l-1.8 1M7.5 3.6h5"/>',
  lights:
    '<path d="M2.5 5.5c4 4 11 4 15 0"/><path d="M6 7.8v2.2a1.4 1.4 0 0 0 2.8 0V7.8M11.2 7.8v2.2a1.4 1.4 0 0 0 2.8 0V7.8"/>',
  ornament:
    '<circle cx="10" cy="11.2" r="5.3"/><path d="M8.4 5.9V4.3h3.2v1.6M10 2.5v1.8M7.5 11.2a2.5 2.5 0 0 1 5 0"/>',
  calendar:
    '<rect x="3" y="4.5" width="14" height="12.5" rx="2"/><path d="M3 8.5h14M6.5 2.5v3M13.5 2.5v3M7 12h2M11 12h2M7 14.5h2"/>',
  eraser:
    '<path d="M12.2 4.2l3.6 3.6-6.6 6.6H5.6L3.4 12.2l8.8-8z"/><path d="M8.5 7.9l3.6 3.6M10 14.4h6.5"/>',
  wind: '<path d="M3 7.5h9.5a2 2 0 1 0-1.9-2.6M3 10.8h12.5a1.8 1.8 0 1 1-1.7 2.4M3 14h6.8a1.6 1.6 0 1 1-1.5 2.1"/>',
  aurora:
    '<path d="M3 13.5c2.2-5 4.4-7 6.8-4.5s4.6 1.2 7.2-4.5"/><path d="M3 16c2.5-3.2 5-4 7.4-2.2s4.4.8 6.6-2.5"/>',
  layers:
    '<path d="M10 3.2L3 7l7 3.8L17 7 10 3.2z"/><path d="M3 10.5l7 3.8 7-3.8"/><path d="M3 13.8l7 3.8 7-3.8"/>',
  sound: '<path d="M4 8.2h2.8l3.7-3.2v10l-3.7-3.2H4z"/><path d="M13.5 7.4a3.6 3.6 0 0 1 0 5.2M15.8 5.4a6.4 6.4 0 0 1 0 9.2"/>',
  music: '<path d="M7.5 15V5.5l8-1.5v9.2"/><circle cx="5.8" cy="15" r="1.8"/><circle cx="13.8" cy="13.2" r="1.8"/>',
  clock: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4.2l2.8 1.6"/>',
  plow: '<path d="M3 13.5h9.5v-5H6.5L4.5 10.5H3v3z"/><path d="M12.5 13.5l4.2-2.2v3.2h-4.2"/><circle cx="5.8" cy="15.2" r="1.6"/><circle cx="10.8" cy="15.2" r="1.6"/>',
  sleigh:
    '<path d="M3.5 13.5h11.5c1.5 0 2.5-1 2.5-2.3"/><path d="M5 11.2V7.5h6.5l1.5 3.7H5zM7 11.2v2.3M12 11.2v2.3"/>',
  firework:
    '<path d="M10 2.5v3.2M10 14.3v3.2M2.5 10h3.2M14.3 10h3.2M4.7 4.7l2.3 2.3M13 13l2.3 2.3M15.3 4.7L13 7M7 13l-2.3 2.3"/>',
  window: '<rect x="3" y="3.5" width="14" height="13" rx="1.8"/><path d="M3 7.2h14M10 7.2v9.3"/>',
  bell: '<path d="M10 3.2a4.5 4.5 0 0 0-4.5 4.5v3.3L4 13.5h12l-1.5-2.5V7.7A4.5 4.5 0 0 0 10 3.2z"/><path d="M8.5 15.2a1.7 1.7 0 0 0 3 0"/>',
  icicle: '<path d="M3 4.5h14M5.5 4.5l1.2 6.5 1.3-6.5M9.5 4.5l1.4 9.5 1.4-9.5M13.8 4.5l1 5.2 1-5.2"/>',
  shake: '<path d="M5.5 5.5h9v9h-9z"/><path d="M2.5 8l1.2 2-1.2 2M17.5 8l-1.2 2 1.2 2"/>',
  folder: '<path d="M3 5.5h5l1.6 1.8H17v8.2H3z"/>',
  snowdrift: '<path d="M2.5 14.5c2.5-3.2 5.2-3.2 7.5-1.2s4.8 1.4 7.5-1.8v4.5h-15z"/>',
  monitor: '<rect x="2.5" y="3.5" width="15" height="10.5" rx="1.6"/><path d="M7 16.8h6M10 14v2.8"/>',
  overlay: '<rect x="3" y="4" width="9.5" height="8" rx="1.5"/><rect x="7.5" y="8" width="9.5" height="8" rx="1.5"/>',
  target: '<circle cx="10" cy="10" r="6.2"/><circle cx="10" cy="10" r="2.2"/>',
  moon: '<path d="M14.8 12.6A6 6 0 0 1 7.4 5.2a6.2 6.2 0 1 0 7.4 7.4z"/>',
  battery: '<rect x="3" y="6.2" width="12.5" height="7.6" rx="1.5"/><path d="M16.8 8.6v2.8M6.5 10h5"/>',
  fps: '<path d="M11 2.8L5.2 11h4.6L9 17.2 14.8 9h-4.6z"/>',
  play: '<path d="M6.5 4.5l9 5.5-9 5.5z"/>',
  stop: '<rect x="5.5" y="5.5" width="9" height="9" rx="1.4"/>',
  pin: '<path d="M7 3.5h6l-.8 4.2 2.3 2.3v1.2H5.5V10l2.3-2.3L7 3.5zM10 11.2v5.8"/>',
  close: '<path d="M5 5l10 10M15 5L5 15"/>',
  sparkle: '<path d="M10 2.5l1.6 4.9 4.9 1.6-4.9 1.6L10 15.5l-1.6-4.9L3.5 9l4.9-1.6z"/>',
  broom: '<path d="M13.5 3.5L8.2 8.8M5 10.5l4.5 4.5M4 15.5c1.5.5 3.8.2 5.4-1.2l-3.6-3.6C4.4 12.3 3.5 14 4 15.5z"/>',
  trash: '<path d="M4.5 6h11M7.5 6V4.2h5V6M6 6l.8 10.2h6.4L14 6M8.6 9v4.5M11.4 9v4.5"/>',
  move: '<path d="M10 3v14M3 10h14M7.5 5.2L10 2.8l2.5 2.4M7.5 14.8L10 17.2l2.5-2.4M5.2 7.5L2.8 10l2.4 2.5M14.8 7.5L17.2 10l-2.4 2.5"/>',
  hand: '<path d="M7.5 10.5V5.2a1 1 0 1 1 2 0V9m0-4.2a1 1 0 1 1 2 0V9m0-3.2a1 1 0 1 1 2 0V11c0 3.2-1.8 5.5-4.8 5.5-2.2 0-3.7-1.3-4.6-3.4l-1.1-2.5a1 1 0 0 1 1.7-.9l.8 1.1"/>',
  plus: '<path d="M10 4v12M4 10h12"/>',
  reset: '<path d="M4.5 10a5.5 5.5 0 1 0 1.6-3.9L4.5 7.5"/><path d="M4.5 4v3.5H8"/>',
  unlock: '<rect x="4.5" y="9" width="11" height="7.5" rx="1.6"/><path d="M7.2 9V6.6a2.8 2.8 0 0 1 5.2-1.4"/>',
  hide: '<path d="M3 10c2-3.5 4.5-5 7-5s5 1.5 7 5c-2 3.5-4.5 5-7 5s-5-1.5-7-5z"/><path d="M4 4l12 12"/>',
  check: '<path d="M4.5 10.5l3.6 3.6 7.4-7.8"/>',
  sock: '<path d="M7.5 3.5h5v6.2l2.2 1.8a2.5 2.5 0 1 1-3.2 3.8l-3.6-2.8a1.5 1.5 0 0 1-.4-1V3.5zM7 6.2h6"/>',
  cane: '<path d="M12.5 16.5V7.8a2.8 2.8 0 0 0-5.6 0v.8"/>',
  gift: '<rect x="3.8" y="8" width="12.4" height="8.5" rx="1.2"/><path d="M3 6h14v2H3zM10 6v10.5M10 6c-1.5-2.5-3.8-2.2-3.2-.5C7.2 6.3 8.8 6 10 6zm0 0c1.5-2.5 3.8-2.2 3.2-.5-.4.8-2 .5-3.2.5z"/>',
  star: '<path d="M10 2.8l2.1 4.4 4.9.7-3.5 3.4.8 4.9-4.3-2.3-4.3 2.3.8-4.9L3 7.9l4.9-.7z"/>',
  branch: '<path d="M4 15.5L15.5 4.5M9.5 10.2L7 6.2M12.2 7.6l3.5 1.2"/>',
  prev: '<path d="M5 4.8v10.4" stroke-width="1.8"/><path d="M15 5.2l-6.8 4.8 6.8 4.8z" fill="currentColor" stroke="none"/>',
  next: '<path d="M15 4.8v10.4" stroke-width="1.8"/><path d="M5 5.2l6.8 4.8-6.8 4.8z" fill="currentColor" stroke="none"/>',
  playFill: '<path d="M6.8 4.6l9 5.4-9 5.4z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="5.6" y="4.8" width="3" height="10.4" rx="1" fill="currentColor" stroke="none"/><rect x="11.4" y="4.8" width="3" height="10.4" rx="1" fill="currentColor" stroke="none"/>',
  shuffle: '<path d="M3.2 6.2h2.8l7.6 7.6h3M14.2 4.2l2.4 2-2.4 2M14.2 11.8l2.4 2-2.4 2M3.2 13.8h2.8l2.3-2.4M11.6 8.5l2-2.3h3"/>',
  volumeLow: '<path d="M4.2 8.2h2.8l3.4-3v9.6l-3.4-3H4.2z"/><path d="M13.2 8.2a2.6 2.6 0 0 1 0 3.6"/>',
  minus: '<path d="M4.5 10h11"/>',
  companions: '<circle cx="7.4" cy="7.4" r="2.5"/><circle cx="13.2" cy="8.1" r="2.1"/><path d="M3.2 15.8c.5-2.7 2.2-4 4.2-4s3.7 1.3 4.2 4M11 15.8c.4-2 1.5-3.1 2.8-3.1 1.3 0 2.4 1 2.9 3.1"/>',
} as const;

type IconName = keyof typeof SVG_PATHS;

function svgIcon(name: IconName, size = 15): string {
  return `<svg class="cc-svg" width="${size}" height="${size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG_PATHS[name]}</svg>`;
}

const SOUND_CHANNEL_ICONS: Record<SoundChannelKey, IconName> = {
  wind: 'wind',
  bells: 'bell',
  treeRustle: 'tree',
  sleighReindeer: 'sleigh',
  snowCrunch: 'snowflake',
  snowballThrow: 'snowman',
  festiveEvents: 'firework',
};

const TOOL_BANNER_META: Record<InteractionTool, { icon: IconName; label: string }> = {
  ambient: { icon: 'sparkle', label: '自由互动' },
  snowman: { icon: 'snowman', label: '堆雪人' },
  lights: { icon: 'lights', label: '挂彩灯' },
  tree: { icon: 'tree', label: '种圣诞树' },
  ornament: { icon: 'ornament', label: '放挂饰' },
  calendar: { icon: 'calendar', label: '倒数日历' },
  eraser: { icon: 'eraser', label: '点选移除' },
};

const SCARF_SWATCHES = ['#d93848', '#2a9d8f', '#f4a261', '#4ea8de', '#9b5de5', '#e9c46a'];
const ORNAMENT_SWATCHES = ['#d93848', '#f4c868', '#2a9d8f', '#5ca8ff', '#e86f9a', '#f2f6ff'];
const ORNAMENT_SCALE_PRESETS: Array<[number, string]> = [
  [0.75, '小'],
  [1, '中'],
  [1.35, '大'],
];
const LIGHT_PALETTE_OPTIONS: Array<[LightColorPalette, string]> = [
  ['classic-multi', '经典'],
  ['warm-white', '暖金'],
  ['ice-blue', '冰蓝'],
  ['candy-red', '糖果'],
  ['pastel-dream', '柔彩'],
  ['custom', '自定义'],
];
const LIGHT_ANIM_OPTIONS: Array<[LightAnimationMode, string]> = [
  ['twinkle', '闪烁'],
  ['chase', '追逐'],
  ['glow', '柔亮'],
  ['wave', '波浪'],
];
const TREE_SCALE_OPTIONS: Array<[TreeScalePreset, string]> = [
  ['sm', '小号'],
  ['md', '中号'],
  ['lg', '大号'],
];
const TREE_LIGHT_OPTIONS: Array<[TreeLightMode, string]> = [
  ['warm', '暖金'],
  ['festive', '缤纷'],
  ['aurora', '极光'],
  ['twinkle', '星闪'],
];

const WINDOW_DECOR_CARDS: Array<{ id: WindowDecorStyle; name: string; desc: string; icon: IconName }> = [
  { id: 'pine-garland', name: '松枝暖灯', desc: '松枝暖灯彩条', icon: 'tree' },
  { id: 'gold-tinsel', name: '金红彩带', desc: '金红亮片彩带', icon: 'sparkle' },
  { id: 'fairy-lights', name: '星光灯串', desc: '星光微灯串', icon: 'lights' },
  { id: 'festive-mix', name: '豪华全套', desc: '豪华节日全套', icon: 'ornament' },
];

const LIGHT_STYLE_CARDS: Array<{ id: LightBulbStyle; name: string; desc: string; icon: IconName }> = [
  { id: 'c9-vintage', name: '复古', desc: '复古 C9 彩灯', icon: 'lights' },
  { id: 'fairy-mini', name: '星光', desc: '仙女细灯串', icon: 'sparkle' },
  { id: 'icicle-drops', name: '冰柱', desc: '冰柱垂帘灯', icon: 'icicle' },
  { id: 'pine-garland', name: '松枝', desc: '松枝暖光带', icon: 'tree' },
  { id: 'globe-bistro', name: '圆球', desc: '圆球磨砂灯', icon: 'ornament' },
];

const ORNAMENT_CARDS: Array<{ id: OrnamentKind; name: string; desc: string; icon: IconName }> = [
  { id: 'wreath', name: '花环', desc: '圣诞花环', icon: 'ornament' },
  { id: 'stocking', name: '圣诞袜', desc: '红白圣诞袜', icon: 'sock' },
  { id: 'bell', name: '双铃铛', desc: '丝带双铃铛', icon: 'bell' },
  { id: 'bauble', name: '彩球', desc: '光泽彩球', icon: 'target' },
  { id: 'cane', name: '拐杖糖', desc: '条纹拐杖糖', icon: 'cane' },
  { id: 'present', name: '礼物盒', desc: '圣诞礼物盒', icon: 'gift' },
  { id: 'star', name: '雪花星', desc: '冰晶雪花星', icon: 'star' },
];

const SNOWMAN_HATS: Array<[SnowmanHat, string]> = [
  ['santa', '圣诞帽'],
  ['beanie', '毛线帽'],
  ['earmuffs', '暖冬耳罩'],
  ['tophat', '黑礼帽'],
  ['green-tophat', '绿礼帽'],
  ['none', '无帽'],
];

const SNOWMAN_EXPRESSIONS: Array<[SnowmanExpression, string]> = [
  ['smile', '微笑'],
  ['joy', '开心'],
  ['wink', '眨眼'],
  ['curious', '好奇'],
  ['shy', '害羞'],
];

const SNOWMAN_PROPS: Array<[SnowmanProp, string]> = [
  ['none', '无'],
  ['cane', '拐杖糖'],
  ['broom', '小扫帚'],
  ['lantern', '暖灯笼'],
];

function tabToSection(tab: ControlCenterTab): PrimarySection {
  switch (tab) {
    case 'wallpapers':
    case 'snowfall':
    case 'my-decorations':
      return 'scene';
    case 'lights':
    case 'snowmen':
    case 'tree':
    case 'decorations':
    case 'calendar':
      return 'decorate';
    case 'piling':
    case 'screensaver':
    default:
      return 'settings';
  }
}

function tabToDecorCard(tab: ControlCenterTab): DecorSubCard | null {
  if (tab === 'snowmen' || tab === 'tree' || tab === 'lights' || tab === 'decorations' || tab === 'calendar') {
    return tab;
  }
  return null;
}

/**
 * 现代暖金暗玻璃悬浮控制中心（彻底告别文件管理器双栏样式）
 * - 支持独立原生无边框透明浮窗模式（ControlPanelWindow，125Hz Win32 原生拖拽 + 置顶图钉 + 边缘磁吸）
 * - 浏览器/预览模式同样支持全宽顶栏 Pointer Capture 丝滑拖拽、边缘磁吸与本地位置记忆
 * - 外壳与内容区解耦：滑条拖动/状态更新绝不销毁标题栏 DOM，也不丢失列表滚动位置
 */
export class ControlCenter {
  private root: HTMLElement;
  private isWebViewHost: boolean;
  private cb: ControlCenterCallbacks;

  private panelEl: HTMLElement;
  private headerEl: HTMLElement;
  private navWrapEl: HTMLDivElement;
  private bodyEl: HTMLDivElement;
  private cleanupBarEl: HTMLDivElement;
  private footerEl: HTMLElement;
  private modeBadgeEl: HTMLSpanElement;
  private pinBtnEl: HTMLButtonElement;
  private snowToggleBtnEl: HTMLButtonElement;

  private dockPillEl: HTMLDivElement;
  private dockControlBtn: HTMLButtonElement;
  private dockSnowBtn: HTMLButtonElement;
  private dockPlowBtn: HTMLButtonElement;
  private toolBannerEl: HTMLDivElement;
  private snowmanPopoverEl: HTMLDivElement;
  private toastEl: HTMLDivElement;

  private open = false;
  private hostControlPanelOpen = false;
  private hostTrackedWindowCount: number | null = null;
  private dockPillVisible = true;
  private dockExpanded = false;
  private dockCollapseTimer: number | null = null;
  private standalonePanelMode = false;
  private panelTopMost = true;
  private activeTab: ControlCenterTab = 'wallpapers';
  private activeDecorCard: DecorSubCard = 'tree';
  private snapshot: ControlCenterSnapshot | null = null;
  private toastTimer: number | null = null;
  private safeInsets: WorkAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  private plowPulseTimer: number | null = null;
  private plowPulseActive = false;
  private hoveredDockBtn: HTMLButtonElement | null = null;
  private pressedDockBtn: HTMLButtonElement | null = null;

  // 右键全对象集成编辑小卡片状态
  private entityEditorCard: EntityEditorCardData | null = null;
  private entityEditorAnchor: { x: number; y: number } = { x: 0, y: 0 };
  private entityEditorActions: EntityEditorActions = {};
  private activeSnowmanTab: SnowmanEditorTab = 'hat';

  // 浏览器/同窗悬浮模式下的丝滑指针捕获拖拽状态
  private draggingPanel = false;
  private dragPointerId: number | null = null;
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private panelPos: { x: number; y: number } | null = null;
  private activeRangeDragging = false;

  constructor(root: HTMLElement, isWebViewHost: boolean, cb: ControlCenterCallbacks) {
    this.root = root;
    this.isWebViewHost = isWebViewHost;
    this.cb = cb;

    // 1. 顶部装扮工具状态条（选择画布工具时轻盈浮现，自动避让顶部任务栏）
    this.toolBannerEl = document.createElement('div');
    this.toolBannerEl.className = 'dtd-tool-banner hidden';
    this.root.appendChild(this.toolBannerEl);

    // 2. 现代暖金暗玻璃悬浮控制面板（单列精致浮卡，静态外壳 + 局部更新内容区）
    this.panelEl = document.createElement('section');
    this.panelEl.className = 'cc-window hidden';
    this.panelEl.setAttribute('aria-label', '冬夜圣诞控制中心');

    this.headerEl = document.createElement('header');
    this.headerEl.className = 'cc-header';
    this.headerEl.setAttribute('data-drag-handle', '1');
    this.headerEl.title = '按住拖动控制面板 · 双击快速停靠';
    this.headerEl.innerHTML = `
      <div class="cc-grip-pill" aria-hidden="true"></div>
      <div class="cc-header-row">
        <div class="cc-brand">
          <span class="cc-brand-badge">${svgIcon('snowflake', 16)}</span>
          <span class="cc-title">冬夜桌伴</span>
        </div>
        <div class="cc-header-actions">
          <span class="cc-mode-badge" data-mode-badge="1">壁纸</span>
          <button type="button" class="cc-icon-btn hidden" data-pin-panel="1" title="切换窗口置顶" aria-label="切换窗口置顶">${svgIcon('pin', 14)}</button>
          <button type="button" class="cc-icon-btn close" data-close-cc="1" title="关闭控制中心 (Esc)" aria-label="关闭控制中心">${svgIcon('close', 14)}</button>
        </div>
      </div>
    `;

    this.modeBadgeEl = this.headerEl.querySelector('[data-mode-badge]') as HTMLSpanElement;
    this.pinBtnEl = this.headerEl.querySelector('[data-pin-panel]') as HTMLButtonElement;

    this.navWrapEl = document.createElement('div');
    this.navWrapEl.className = 'cc-nav-wrap';

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'cc-body';

    this.cleanupBarEl = document.createElement('div');
    this.cleanupBarEl.className = 'cc-cleanup-bar';
    this.cleanupBarEl.innerHTML = `
      <button type="button" class="cc-cleanup-btn" data-clear-snow="1" title="清空积雪">${svgIcon('broom', 13)}<span>清雪</span></button>
      <button type="button" class="cc-cleanup-btn" data-clear-snowmen="1" title="清空雪人">${svgIcon('snowman', 13)}<span>雪人</span><span class="cc-cnt" data-cnt-snowmen="1">0</span></button>
      <button type="button" class="cc-cleanup-btn" data-clear-deco-only="1" title="清空装饰">${svgIcon('tree', 13)}<span>装饰</span><span class="cc-cnt" data-cnt-deco="1">0</span></button>
      <button type="button" class="cc-cleanup-btn accent" data-reset-pure="1" title="一键还原纯净">${svgIcon('sparkle', 13)}<span>纯净</span></button>
    `;

    this.footerEl = document.createElement('footer');
    this.footerEl.className = 'cc-footer';
    this.footerEl.innerHTML = `
      <button type="button" class="cc-snow-cta" data-toggle-snow="1">${svgIcon('snowflake', 14)}<span>暂停下雪</span></button>
      <div class="cc-footer-tools">
        <button type="button" class="cc-mini-btn" data-cmd="plow" title="派出铲雪车">${svgIcon('plow', 14)}<span>铲雪</span></button>
        <button type="button" class="cc-mini-btn" data-cmd="firework" title="燃放烟花">${svgIcon('firework', 14)}<span>烟花</span></button>
        <button type="button" class="cc-mini-btn" data-cmd="sleigh" title="召唤雪橇">${svgIcon('sleigh', 14)}<span>雪橇</span></button>
      </div>
    `;
    this.snowToggleBtnEl = this.footerEl.querySelector('[data-toggle-snow]') as HTMLButtonElement;

    this.panelEl.appendChild(this.headerEl);
    this.panelEl.appendChild(this.navWrapEl);
    this.panelEl.appendChild(this.bodyEl);
    this.panelEl.appendChild(this.cleanupBarEl);
    this.panelEl.appendChild(this.footerEl);
    this.root.appendChild(this.panelEl);

    // 3. 右下角冬日黄铜印章胶囊（默认收缩为雪花印章，移近展开清晰短标签按钮）
    this.dockPillEl = document.createElement('div');
    this.dockPillEl.className = 'dtd-dock-pill is-collapsed';
    this.dockPillEl.innerHTML = `
      <button type="button" class="dtd-pill-btn primary" data-open-cc="1" title="控制中心" aria-label="控制中心">
        <span class="dtd-status-dot" aria-hidden="true"></span>
        <span class="dtd-btn-icon" aria-hidden="true">${svgIcon('snowflake', 14)}</span>
        <span class="dtd-btn-label">控制台</span>
      </button>
      <button type="button" class="dtd-pill-btn dtd-expandable" data-quick-snow="1" title="堆雪人" aria-label="堆雪人">
        <span class="dtd-status-dot" aria-hidden="true"></span>
        <span class="dtd-btn-icon" aria-hidden="true">${svgIcon('snowman', 14)}</span>
        <span class="dtd-btn-label">堆雪人</span>
      </button>
      <button type="button" class="dtd-pill-btn dtd-expandable" data-quick-plow="1" title="铲雪车" aria-label="铲雪车">
        <span class="dtd-status-dot" aria-hidden="true"></span>
        <span class="dtd-btn-icon" aria-hidden="true">${svgIcon('plow', 14)}</span>
        <span class="dtd-btn-label">铲雪车</span>
      </button>
      ${this.isWebViewHost ? '' : `<button type="button" class="dtd-pill-btn dtd-expandable hidden" data-reopen-wins="1" title="演示窗"><span class="dtd-btn-icon" aria-hidden="true">${svgIcon('window', 14)}</span><span class="dtd-btn-label">演示窗</span></button>`}
      <button type="button" class="dtd-pill-btn dtd-expandable hide-btn" data-hide-dock="1" title="隐藏快捷条" aria-label="隐藏快捷条">${svgIcon('hide', 14)}</button>
    `;
    this.dockControlBtn = this.dockPillEl.querySelector('[data-open-cc]') as HTMLButtonElement;
    this.dockSnowBtn = this.dockPillEl.querySelector('[data-quick-snow]') as HTMLButtonElement;
    this.dockPlowBtn = this.dockPillEl.querySelector('[data-quick-plow]') as HTMLButtonElement;

    this.dockPillEl.addEventListener('pointerenter', () => {
      this.setDockExpanded(true);
    });
    this.dockPillEl.addEventListener('pointermove', (e) => {
      this.setDockExpanded(true);
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button.dtd-pill-btn');
      this.setDockHoveredButton(btn);
    });
    this.dockPillEl.addEventListener('pointerleave', () => {
      this.setDockHoveredButton(null);
      this.setDockPressedButton(null);
      this.scheduleDockCollapse();
    });
    this.dockPillEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button.dtd-pill-btn');
      if (btn) this.setDockPressedButton(btn);
    });
    this.dockPillEl.addEventListener('pointerup', () => {
      this.setDockPressedButton(null);
    });
    this.dockPillEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button.dtd-pill-btn');
      if (!btn) return;
      this.activateDockButton(btn, e.clientX, e.clientY);
    });
    this.root.appendChild(this.dockPillEl);

    // 4. 雪人快捷换装浮层
    this.snowmanPopoverEl = document.createElement('div');
    this.snowmanPopoverEl.className = 'snowman-popover hidden';
    this.root.appendChild(this.snowmanPopoverEl);

    // 5. 轻提示 Toast
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'toast-msg hidden';
    this.root.appendChild(this.toastEl);

    this.restoreSavedPanelPos();
    this.bindStaticPanelInteractions();
    this.bindHeaderDragging();
    window.addEventListener('resize', () => this.clampPanelToViewport());
  }

  /** 切入或退出独立原生控制面板窗体模式（ControlPanelWindow，100% 满窗贴合零黑边） */
  public setStandalonePanelMode(enabled: boolean, topMost = true): void {
    this.standalonePanelMode = enabled;
    this.panelTopMost = topMost;
    this.panelEl.classList.toggle('standalone-mode', enabled);
    if (typeof document !== 'undefined') {
      document.documentElement?.classList.toggle('standalone-panel-host', enabled);
      document.body?.classList.toggle('standalone-panel-host', enabled);
    }
    this.pinBtnEl.classList.toggle('hidden', !enabled);
    this.updatePinVisual();

    if (enabled) {
      this.dockPillEl.classList.add('hidden');
      this.toolBannerEl.classList.add('hidden');
      this.panelEl.style.left = '';
      this.panelEl.style.top = '';
      this.panelEl.style.right = '';
      this.panelEl.style.transform = '';
      this.setOpen(true);
    }
  }

  /** 同步独立控制面板的外部打开/关闭状态，驱动桌面右下角「✦ 控制中心」常亮状态点 */
  public setHostControlPanelOpen(open: boolean): void {
    this.hostControlPanelOpen = open;
    this.syncDockButtonStates();
  }

  /** 实时更新宿主汇总的全部屏幕软件窗口追踪总数，彻底消除「追踪 0 个窗口」滞后 */
  public setHostTrackedWindowCount(count: number): void {
    this.hostTrackedWindowCount = Math.max(0, Math.round(count));
    const badge = this.bodyEl.querySelector<HTMLElement>('[data-tracked-win-badge]');
    if (badge) {
      badge.textContent = `追踪 ${this.hostTrackedWindowCount} 个窗口`;
    }
  }

  /** 显示或隐藏右下角快捷条（支持系统托盘与一键隐藏按钮同步） */
  public setDockPillVisible(visible: boolean): void {
    this.dockPillVisible = visible;
    if (!visible) {
      this.setDockHoveredButton(null);
      this.setDockPressedButton(null);
    }
    this.syncDockAndBanner();
  }

  public isDockPillVisible(): boolean {
    return this.dockPillVisible;
  }

  /** 内嵌模式下点击画布空白处一键彻底隐藏控制面板 */
  public closeIfOpen(): boolean {
    if (this.standalonePanelMode || !this.open) return false;
    this.setOpen(false);
    this.cb.onRequestClose();
    return true;
  }

  private setDockExpanded(expanded: boolean): void {
    if (this.dockCollapseTimer !== null) {
      window.clearTimeout(this.dockCollapseTimer);
      this.dockCollapseTimer = null;
    }
    const mustStayExpanded =
      this.open ||
      this.hostControlPanelOpen ||
      this.plowPulseActive ||
      (this.snapshot?.activeTool ?? 'ambient') !== 'ambient' ||
      Boolean(this.snapshot?.counts.plowActive);

    const next = expanded || mustStayExpanded;
    if (this.dockExpanded === next) return;
    this.dockExpanded = next;
    this.dockPillEl.classList.toggle('is-expanded', next);
    this.dockPillEl.classList.toggle('is-collapsed', !next);
  }

  private scheduleDockCollapse(): void {
    if (this.dockCollapseTimer !== null) {
      window.clearTimeout(this.dockCollapseTimer);
    }
    this.dockCollapseTimer = window.setTimeout(() => {
      this.dockCollapseTimer = null;
      this.setDockExpanded(false);
    }, 420);
  }

  /** 供 SceneManager 在 Windows WorkerW 合成 mouseMove 时同步驱动右下角胶囊折叠展开与悬停高亮 */
  public handleSyntheticPointerMove(x: number, y: number): boolean {
    if (this.standalonePanelMode || !this.dockPillVisible || this.dockPillEl.classList.contains('hidden')) {
      this.setDockHoveredButton(null);
      return false;
    }
    const r = this.dockPillEl.getBoundingClientRect();
    const nearDock = x >= r.left - 24 && x <= r.right + 16 && y >= r.top - 24 && y <= r.bottom + 16;
    if (nearDock) {
      this.setDockExpanded(true);
    } else if (this.dockExpanded) {
      this.scheduleDockCollapse();
    }
    const btn = this.hitTestDockButton(x, y);
    this.setDockHoveredButton(btn);
    return btn !== null;
  }

  /** 供 SceneManager 在 Windows WorkerW 合成 mouseDown 时同步驱动按压反馈、金光涟漪并执行动作 */
  public handleSyntheticPointerDown(x: number, y: number): boolean {
    if (this.standalonePanelMode || this.dockPillEl.classList.contains('hidden')) return false;
    const btn = this.hitTestDockButton(x, y);
    if (!btn) return false;
    this.setDockHoveredButton(btn);
    this.setDockPressedButton(btn);
    this.activateDockButton(btn, x, y);
    window.setTimeout(() => {
      if (this.pressedDockBtn === btn) {
        this.setDockPressedButton(null);
      }
    }, 180);
    return true;
  }

  /** 供 SceneManager 在 Windows WorkerW 合成 mouseUp 时清除按压态 */
  public handleSyntheticPointerUp(): void {
    this.setDockPressedButton(null);
  }

  private hitTestDockButton(x: number, y: number): HTMLButtonElement | null {
    const buttons = this.dockPillEl.querySelectorAll<HTMLButtonElement>('button.dtd-pill-btn:not(.hidden)');
    for (const btn of buttons) {
      const r = btn.getBoundingClientRect();
      if (x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2) {
        return btn;
      }
    }
    return null;
  }

  private setDockHoveredButton(btn: HTMLButtonElement | null): void {
    if (this.hoveredDockBtn === btn) return;
    if (this.hoveredDockBtn) {
      this.hoveredDockBtn.classList.remove('is-hovered');
    }
    this.hoveredDockBtn = btn;
    if (btn) {
      btn.classList.add('is-hovered');
      this.dockPillEl.classList.add('is-hovered');
    } else {
      this.dockPillEl.classList.remove('is-hovered');
    }
  }

  private setDockPressedButton(btn: HTMLButtonElement | null): void {
    if (this.pressedDockBtn === btn) return;
    if (this.pressedDockBtn) {
      this.pressedDockBtn.classList.remove('is-pressed');
    }
    this.pressedDockBtn = btn;
    if (btn) {
      btn.classList.add('is-pressed');
    }
  }

  private spawnDockRipple(btn: HTMLButtonElement, clientX?: number, clientY?: number): void {
    const rect = btn.getBoundingClientRect();
    const rx = clientX !== undefined ? clientX - rect.left : rect.width * 0.5;
    const ry = clientY !== undefined ? clientY - rect.top : rect.height * 0.5;
    const size = Math.max(rect.width, rect.height) * 1.45;

    const ripple = document.createElement('span');
    ripple.className = 'cc-ripple';
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${rx - size * 0.5}px`;
    ripple.style.top = `${ry - size * 0.5}px`;
    btn.appendChild(ripple);
    window.setTimeout(() => ripple.remove(), 460);

    btn.classList.remove('is-pop');
    void btn.offsetWidth;
    btn.classList.add('is-pop');
    window.setTimeout(() => btn.classList.remove('is-pop'), 260);
  }

  private activateDockButton(btn: HTMLButtonElement, clientX?: number, clientY?: number): void {
    this.spawnDockRipple(btn, clientX, clientY);

    if (btn.dataset.openCc) {
      if (this.isWebViewHost) {
        this.cb.onRequestHostEditMode(true, this.activeTab);
      } else {
        this.setOpen(!this.open);
      }
      this.syncDockButtonStates();
    } else if (btn.dataset.quickSnow) {
      const currentlySnowman = this.snapshot?.activeTool === 'snowman';
      if (currentlySnowman) {
        this.cb.onSelectTool('ambient', false);
        if (this.isWebViewHost) {
          this.cb.onRequestClose();
        }
        this.showToast('✓ 已退出堆雪人模式', 1600);
      } else {
        this.activeTab = 'snowmen';
        if (this.isWebViewHost) {
          this.cb.onRequestHostEditMode(false, 'snowmen');
        }
        this.cb.onSelectTool('snowman', true);
        this.showToast('⛄ 堆雪人模式已开启：在雪地或软件窗口顶部按住拖动滚球/点放！', 2600);
      }
      this.syncDockButtonStates();
    } else if (btn.dataset.quickPlow) {
      this.plowPulseActive = true;
      if (this.plowPulseTimer !== null) {
        window.clearTimeout(this.plowPulseTimer);
      }
      this.plowPulseTimer = window.setTimeout(() => {
        this.plowPulseActive = false;
        this.plowPulseTimer = null;
        this.syncDockButtonStates();
      }, 2400);
      this.cb.onSummonPlow();
      this.syncDockButtonStates();
    } else if (btn.dataset.reopenWins) {
      this.cb.onReopenMockWindows();
    } else if (btn.dataset.hideDock) {
      this.setDockPillVisible(false);
      window.chrome?.webview?.postMessage({ type: 'setDockPillVisible', visible: false });
      this.showToast('🙈 已隐藏右下角快捷条，可在系统托盘随时重新显示', 2400);
    }
  }

  private syncDockButtonStates(): void {
    const tool = this.snapshot?.activeTool ?? 'ambient';
    const panelActive = this.open || this.hostControlPanelOpen || Boolean(this.snapshot?.controlPanelOpen);
    const snowmanActive = tool === 'snowman';
    const plowRunning = this.plowPulseActive || Boolean(this.snapshot?.counts.plowActive);

    this.dockControlBtn.classList.toggle('is-active', panelActive);
    const ccLabel = this.dockControlBtn.querySelector('.dtd-btn-label');
    if (ccLabel) {
      ccLabel.textContent = panelActive ? '隐藏面板' : '控制中心';
    }

    this.dockSnowBtn.classList.toggle('is-active', snowmanActive);
    const snowLabel = this.dockSnowBtn.querySelector('.dtd-btn-label');
    if (snowLabel) {
      snowLabel.textContent = snowmanActive ? '⛄ 堆雪人中' : '⛄ 堆雪人';
    }

    this.dockPlowBtn.classList.toggle('is-running', plowRunning);
    const plowLabel = this.dockPlowBtn.querySelector('.dtd-btn-label');
    if (plowLabel) {
      plowLabel.textContent = plowRunning ? '🚜 铲雪中…' : '🚜 铲雪车';
    }

    // 工具激活、控制中心打开或铲雪中自动保持展开态，空闲时回归极简圆点
    if (panelActive || snowmanActive || plowRunning) {
      this.setDockExpanded(true);
    } else if (!this.hoveredDockBtn) {
      this.setDockExpanded(false);
    }
  }

  public setPanelTopMost(topMost: boolean): void {
    this.panelTopMost = topMost;
    this.updatePinVisual();
  }

  public setWorkAreaInsets(insets: WorkAreaInsets): void {
    this.safeInsets = {
      top: Math.max(0, Number(insets.top) || 0),
      right: Math.max(0, Number(insets.right) || 0),
      bottom: Math.max(0, Number(insets.bottom) || 0),
      left: Math.max(0, Number(insets.left) || 0),
    };
    this.clampPanelToViewport();
  }

  public isOpen(): boolean {
    return this.open;
  }

  public setTab(tab: ControlCenterTab): void {
    this.activeTab = tab;
    const card = tabToDecorCard(tab);
    if (card) {
      this.activeDecorCard = card;
    }
    if (this.open && this.snapshot) {
      this.renderDynamicContent(this.snapshot, true);
    }
  }

  public setOpen(open: boolean, snapshot?: ControlCenterSnapshot): void {
    this.open = this.standalonePanelMode ? true : open;
    if (snapshot) this.snapshot = snapshot;
    this.panelEl.classList.toggle('hidden', !this.open);
    if (this.open) {
      if (!this.standalonePanelMode) {
        this.applyPanelPosition();
      }
      if (this.snapshot) {
        this.renderDynamicContent(this.snapshot, true);
      }
    }
    this.syncDockAndBanner();
  }

  public updateSnapshot(snapshot: ControlCenterSnapshot): void {
    this.snapshot = snapshot;
    if (this.open) {
      this.updateHeaderAndFooter(snapshot);
      // 滑条连续拖动期间不重刷 body DOM，保证 60fps 丝滑手感不中断焦点
      if (!this.activeRangeDragging) {
        this.renderDynamicContent(snapshot, false);
      }
    }
    this.syncDockAndBanner();
  }

  public getDockPillRect(): { x: number; y: number; width: number; height: number } | null {
    if (this.standalonePanelMode || this.dockPillEl.classList.contains('hidden')) return null;
    const r = this.dockPillEl.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) return null;
    return {
      x: Math.round(r.left - 6),
      y: Math.round(r.top - 6),
      width: Math.round(r.width + 12),
      height: Math.round(r.height + 12),
    };
  }

  public getToolBannerRect(): { x: number; y: number; width: number; height: number } | null {
    if (this.standalonePanelMode || this.toolBannerEl.classList.contains('hidden')) return null;
    const r = this.toolBannerEl.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) return null;
    return {
      x: Math.round(r.left - 4),
      y: Math.round(r.top - 4),
      width: Math.round(r.width + 8),
      height: Math.round(r.height + 8),
    };
  }

  public getSnowmanPopoverRect(): { x: number; y: number; width: number; height: number } | null {
    if (this.standalonePanelMode || this.snowmanPopoverEl.classList.contains('hidden')) return null;
    const r = this.snowmanPopoverEl.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) return null;
    return {
      x: Math.round(r.left - 4),
      y: Math.round(r.top - 4),
      width: Math.round(r.width + 8),
      height: Math.round(r.height + 8),
    };
  }

  public getPanelRect(): { x: number; y: number; width: number; height: number } | null {
    if (this.panelEl.classList.contains('hidden')) return null;
    const r = this.panelEl.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) return null;
    return {
      x: Math.round(r.left),
      y: Math.round(r.top),
      width: Math.round(r.width),
      height: Math.round(r.height),
    };
  }

  public setHostEditVisibility(editMode: boolean): void {
    if (this.standalonePanelMode) {
      this.dockPillEl.classList.add('hidden');
      return;
    }
    this.dockPillEl.classList.toggle('hidden', this.open);
    if (!editMode) {
      this.hideSnowmanPopover();
    }
    this.syncDockAndBanner();
  }

  public showToast(message: string, durationMs = 2600): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
      this.toastTimer = null;
    }, durationMs);
  }

  public showSnowmanPopover(sm: SnowmanData, x: number, y: number): void {
    const preservedActions =
      this.entityEditorCard?.kind === 'snowman' && this.entityEditorCard.data.id === sm.id
        ? { ...this.entityEditorActions }
        : {};
    this.showEntityEditorCard({ kind: 'snowman', data: { ...sm } }, x, y, preservedActions);
  }

  public hideSnowmanPopover(): void {
    this.hideEntityEditorCard();
  }

  public isEntityEditorOpen(): boolean {
    return this.entityEditorCard !== null && !this.snowmanPopoverEl.classList.contains('hidden');
  }

  /**
   * 弹出「全对象集成编辑小卡片」（右键点击画布物体触发）
   * 复用 snowmanPopoverEl 节点以确保 Windows 桌面交互热区同步与零回归
   */
  public showEntityEditorCard(
    card: EntityEditorCardData,
    x: number,
    y: number,
    actions: EntityEditorActions = {}
  ): void {
    if (this.standalonePanelMode) return;
    this.entityEditorCard = card;
    this.entityEditorAnchor = { x, y };
    this.entityEditorActions = actions;
    this.snowmanPopoverEl.classList.add('entity-editor-card');
    this.snowmanPopoverEl.classList.remove('hidden');
    this.renderEntityEditorCard();
    this.positionEntityEditorCard();
  }

  public hideEntityEditorCard(): void {
    if (!this.entityEditorCard && this.snowmanPopoverEl.classList.contains('hidden')) return;
    const onClose = this.entityEditorActions.onClose;
    this.entityEditorCard = null;
    this.entityEditorActions = {};
    this.snowmanPopoverEl.classList.add('hidden');
    this.snowmanPopoverEl.innerHTML = '';
    onClose?.();
  }

  private positionEntityEditorCard(): void {
    if (this.snowmanPopoverEl.classList.contains('hidden')) return;
    const { x, y } = this.entityEditorAnchor;
    const margin = 12;
    const rect = this.snowmanPopoverEl.getBoundingClientRect();
    const cardW = rect.width || 300;
    const cardH = rect.height || 180;

    const minLeft = this.safeInsets.left + margin;
    const maxLeft = Math.max(minLeft, window.innerWidth - this.safeInsets.right - cardW - margin);
    const minTop = this.safeInsets.top + margin;
    const maxTop = Math.max(minTop, window.innerHeight - this.safeInsets.bottom - cardH - margin);

    const desiredLeft = x - cardW * 0.5;
    // 默认展示在点击点上方 14px，若上方空间不足则自动翻转至点击点下方 14px
    const aboveTop = y - cardH - 14;
    const desiredTop = aboveTop >= minTop ? aboveTop : y + 14;

    const clampedLeft = Math.max(minLeft, Math.min(maxLeft, desiredLeft));
    const clampedTop = Math.max(minTop, Math.min(maxTop, desiredTop));
    this.snowmanPopoverEl.style.left = `${Math.round(clampedLeft)}px`;
    this.snowmanPopoverEl.style.top = `${Math.round(clampedTop)}px`;
  }

  private renderEntityEditorCard(): void {
    const card = this.entityEditorCard;
    if (!card) return;

    let titleIcon: IconName = 'sparkle';
    let titleText = '快捷编辑';
    let bodyHtml = '';
    let removeLabel = '移除';

    switch (card.kind) {
      case 'snowman': {
        const sm = card.data;
        titleIcon = 'snowman';
        titleText = '装扮雪人';
        removeLabel = '移除';
        const curScarfStyle: SnowmanScarfStyle = sm.scarfStyle ?? 'plaid';
        const curBody: SnowmanBodyType = sm.bodyType ?? 'pear';
        const curBtn: SnowmanButtonStyle = sm.buttonStyle ?? 'coal';

        const tabsHtml = `
          <div class="sm-cat-tabs" role="tablist">
            ${SNOWMAN_EDITOR_TABS.map(
              (t) =>
                `<button type="button" class="tb-pill sm-cat-tab ${this.activeSnowmanTab === t.id ? 'active' : ''}" data-act="sm-tab" data-val="${t.id}" role="tab" aria-selected="${this.activeSnowmanTab === t.id ? 'true' : 'false'}">${t.label}</button>`
            ).join('')}
          </div>
        `;

        let gridHtml = '';
        if (this.activeSnowmanTab === 'hat') {
          gridHtml = `
            <div class="sm-preview-grid cols-3">
              ${SNOWMAN_HATS.map(
                ([v, l]) =>
                  `<button type="button" class="tb-pill sm-preview-tile ${sm.hat === v ? 'active' : ''}" data-act="sm-hat" data-val="${v}" title="${l}" aria-label="${l}">
                    ${renderSnowmanHatPreviewSvg(v)}
                    ${sm.hat === v ? `<span class="sm-prev-check" aria-hidden="true">${svgIcon('check', 10)}</span>` : ''}
                  </button>`
              ).join('')}
            </div>
          `;
        } else if (this.activeSnowmanTab === 'scarf') {
          gridHtml = `
            <div class="sm-preview-grid cols-3">
              ${SCARF_SWATCHES.map(
                (c) =>
                  `<button type="button" class="tb-pill sm-preview-tile ${sm.scarfColor.toLowerCase() === c.toLowerCase() ? 'active' : ''}" data-act="sm-scarf" data-val="${c}" title="围巾配色" aria-label="围巾配色 ${c}">
                    ${renderSnowmanScarfColorSvg(c)}
                    ${sm.scarfColor.toLowerCase() === c.toLowerCase() ? `<span class="sm-prev-check" aria-hidden="true">${svgIcon('check', 10)}</span>` : ''}
                  </button>`
              ).join('')}
            </div>
            <div class="sm-preview-grid cols-3" style="margin-top:6px">
              ${SNOWMAN_SCARF_STYLES.map(
                ([v, l]) =>
                  `<button type="button" class="tb-pill sm-preview-tile ${curScarfStyle === v ? 'active' : ''}" data-act="sm-scarf-style" data-val="${v}" title="${l}" aria-label="${l}">
                    ${renderSnowmanScarfStyleSvg(v, sm.scarfColor)}
                    ${curScarfStyle === v ? `<span class="sm-prev-check" aria-hidden="true">${svgIcon('check', 10)}</span>` : ''}
                  </button>`
              ).join('')}
            </div>
          `;
        } else if (this.activeSnowmanTab === 'face') {
          gridHtml = `
            <div class="sm-preview-grid cols-3">
              ${SNOWMAN_EXPRESSIONS.map(
                ([v, l]) =>
                  `<button type="button" class="tb-pill sm-preview-tile ${sm.expression === v ? 'active' : ''}" data-act="sm-exp" data-val="${v}" title="${l}" aria-label="${l}">
                    ${renderSnowmanExpressionSvg(v)}
                    ${sm.expression === v ? `<span class="sm-prev-check" aria-hidden="true">${svgIcon('check', 10)}</span>` : ''}
                  </button>`
              ).join('')}
            </div>
          `;
        } else if (this.activeSnowmanTab === 'prop') {
          gridHtml = `
            <div class="sm-preview-grid cols-4">
              ${SNOWMAN_PROPS.map(
                ([v, l]) =>
                  `<button type="button" class="tb-pill sm-preview-tile ${sm.prop === v ? 'active' : ''}" data-act="sm-prop" data-val="${v}" title="${l}" aria-label="${l}">
                    ${renderSnowmanPropSvg(v)}
                    ${sm.prop === v ? `<span class="sm-prev-check" aria-hidden="true">${svgIcon('check', 10)}</span>` : ''}
                  </button>`
              ).join('')}
            </div>
          `;
        } else {
          gridHtml = `
            <div class="sm-preview-grid cols-4">
              ${SNOWMAN_BODY_TYPES.map(
                ([v, l]) =>
                  `<button type="button" class="tb-pill sm-preview-tile ${curBody === v ? 'active' : ''}" data-act="sm-body" data-val="${v}" title="${l}" aria-label="${l}">
                    ${renderSnowmanBodySvg(v)}
                    ${curBody === v ? `<span class="sm-prev-check" aria-hidden="true">${svgIcon('check', 10)}</span>` : ''}
                  </button>`
              ).join('')}
            </div>
            <div class="sm-preview-grid cols-3" style="margin-top:6px">
              ${SNOWMAN_BUTTON_STYLES.map(
                ([v, l]) =>
                  `<button type="button" class="tb-pill sm-preview-tile ${curBtn === v ? 'active' : ''}" data-act="sm-btn" data-val="${v}" title="${l}" aria-label="${l}">
                    ${renderSnowmanButtonSvg(v)}
                    ${curBtn === v ? `<span class="sm-prev-check" aria-hidden="true">${svgIcon('check', 10)}</span>` : ''}
                  </button>`
              ).join('')}
            </div>
          `;
        }

        bodyHtml = `${tabsHtml}${gridHtml}`;
        break;
      }
      case 'tree': {
        const tr = card.data;
        titleIcon = 'tree';
        titleText = '圣诞树';
        removeLabel = '移除';
        const toggles: Array<
          [
            keyof Pick<
              ChristmasTreeData,
              'showOrnaments' | 'showBows' | 'showCanes' | 'showGingerbread' | 'showBells' | 'showPresents' | 'showStar'
            >,
            string
          ]
        > = [
          ['showOrnaments', '彩球'],
          ['showBows', '蝴蝶结'],
          ['showCanes', '拐杖糖'],
          ['showGingerbread', '姜饼人'],
          ['showBells', '铃铛'],
          ['showPresents', '礼物'],
          ['showStar', '顶星'],
        ];
        bodyHtml = `
          <div class="popover-row">
            <span class="popover-label">尺寸</span>
            ${TREE_SCALE_OPTIONS.map(
              ([v, l]) =>
                `<button type="button" class="tb-pill ${tr.scale === v ? 'active' : ''}" data-act="tree-scale" data-val="${v}">${l}</button>`
            ).join('')}
          </div>
          <div class="popover-row">
            <span class="popover-label">灯效</span>
            ${TREE_LIGHT_OPTIONS.map(
              ([v, l]) =>
                `<button type="button" class="tb-pill ${tr.lightMode === v ? 'active' : ''}" data-act="tree-light" data-val="${v}">${l}</button>`
            ).join('')}
          </div>
          <div class="popover-row">
            <span class="popover-label">装饰</span>
            <div class="entity-check-grid">
              ${toggles
                .map(
                  ([key, lbl]) =>
                    `<button type="button" class="tb-pill entity-check-pill ${tr[key] ? 'active' : ''}" data-act="tree-toggle" data-val="${key}">${lbl}</button>`
                )
                .join('')}
            </div>
          </div>
        `;
        break;
      }
      case 'garland': {
        const g = card.data;
        titleIcon = 'lights';
        titleText = '彩灯串';
        removeLabel = '移除';
        const curStyle = g.style;
        bodyHtml = `
          <div class="popover-row">
            <span class="popover-label">灯型</span>
            ${LIGHT_STYLE_CARDS.map(
              (item) =>
                `<button type="button" class="tb-pill ${curStyle === item.id ? 'active' : ''}" data-act="garland-style" data-val="${item.id}">${item.name}</button>`
            ).join('')}
          </div>
          <div class="popover-row">
            <span class="popover-label">配色</span>
            ${LIGHT_PALETTE_OPTIONS.map(
              ([v, l]) =>
                `<button type="button" class="tb-pill ${g.palette === v ? 'active' : ''}" data-act="garland-palette" data-val="${v}">${l}</button>`
            ).join('')}
          </div>
          <div class="popover-row">
            <span class="popover-label">动效</span>
            ${LIGHT_ANIM_OPTIONS.map(
              ([v, l]) =>
                `<button type="button" class="tb-pill ${g.animMode === v ? 'active' : ''}" data-act="garland-anim" data-val="${v}">${l}</button>`
            ).join('')}
          </div>
        `;
        break;
      }
      case 'ornament': {
        const o = card.data;
        titleIcon = 'ornament';
        titleText = '挂饰';
        removeLabel = '移除';
        const curScale = o.scale ?? 1;
        bodyHtml = `
          <div class="popover-row">
            <span class="popover-label">款式</span>
            ${ORNAMENT_CARDS.map(
              (item) =>
                `<button type="button" class="tb-pill ${o.kind === item.id ? 'active' : ''}" data-act="orn-kind" data-val="${item.id}">${item.name}</button>`
            ).join('')}
          </div>
          <div class="popover-row">
            <span class="popover-label">配色</span>
            ${ORNAMENT_SWATCHES.map(
              (c) =>
                `<span class="swatch ${o.color.toLowerCase() === c.toLowerCase() ? 'active' : ''}" style="background:${c}" data-act="orn-color" data-val="${c}" title="挂饰主色"></span>`
            ).join('')}
          </div>
          <div class="popover-row">
            <span class="popover-label">大小</span>
            ${ORNAMENT_SCALE_PRESETS.map(
              ([v, l]) =>
                `<button type="button" class="tb-pill ${Math.abs(curScale - v) < 0.14 ? 'active' : ''}" data-act="orn-scale" data-val="${v}">${l}</button>`
            ).join('')}
          </div>
        `;
        break;
      }
      case 'calendar': {
        const cal = card.data;
        titleIcon = 'calendar';
        titleText = '倒数日历';
        removeLabel = '收起';
        bodyHtml = `
          <div class="popover-row">
            <span class="cc-badge-pill">已开 ${cal.openedDoors.length}/25</span>
            <span class="cc-badge-pill">距圣诞 ${getSleepsUntilChristmas()}天</span>
            <button type="button" class="tb-pill entity-check-pill ${cal.previewUnlockAll ? 'active' : ''}" data-act="cal-preview" data-val="1">全解锁</button>
            <button type="button" class="tb-pill" data-act="cal-reset" data-val="1">重置</button>
          </div>
        `;
        break;
      }
      case 'loose-ball': {
        titleIcon = 'snowman';
        titleText = '雪球';
        removeLabel = '移除';
        bodyHtml = card.hasTwoBallStack
          ? `<div class="popover-row"><button type="button" class="tb-pill active" data-act="ball-finish" data-val="1">补齐成型</button></div>`
          : '';
        break;
      }
      case 'branch': {
        titleIcon = 'branch';
        titleText = '树枝';
        removeLabel = '清理';
        bodyHtml = '';
        break;
      }
      case 'tree-3d': {
        titleIcon = 'tree';
        titleText = '圣诞树';
        removeLabel = '移除';
        bodyHtml = '';
        break;
      }
    }

    const canDrag = typeof this.entityEditorActions.onStartDrag === 'function';
    const isSnowmanCard = card.kind === 'snowman';
    const isSnowmanStationary = isSnowmanCard && Boolean(card.data.stationary);
    this.snowmanPopoverEl.innerHTML = `
      <div class="entity-card-header">
        <span class="entity-card-title"><span class="entity-card-ico">${svgIcon(titleIcon, 15)}</span>${titleText}</span>
        <button type="button" class="entity-card-close" data-act="close" title="关闭 (Esc)" aria-label="关闭">${svgIcon('close', 12)}</button>
      </div>
      ${bodyHtml ? `<div class="entity-card-body">${bodyHtml}</div>` : ''}
      <div class="entity-card-footer ${canDrag ? 'has-drag' : ''} ${isSnowmanCard ? 'has-stationary' : ''}">
        ${
          isSnowmanCard
            ? `<button type="button" class="tb-pill entity-stationary-btn ${isSnowmanStationary ? 'active' : ''}" data-act="sm-stationary" data-val="${isSnowmanStationary ? '0' : '1'}" aria-pressed="${isSnowmanStationary ? 'true' : 'false'}" title="${isSnowmanStationary ? '当前已锁定原地不动，点击恢复自由走动' : '当前自由走动，点击锁定原地不动'}">${svgIcon('pin', 12)}<span>${isSnowmanStationary ? '自由走动' : '原地不动'}</span></button>`
            : ''
        }
        ${
          canDrag
            ? `<button type="button" class="tb-pill entity-drag-btn" data-act="start-drag" data-val="1">${svgIcon('move', 13)}<span>拖拽移动</span></button>`
            : ''
        }
        <button type="button" class="tb-pill danger-pill entity-danger-btn" data-act="remove" data-val="1">${svgIcon('trash', 13)}<span>${removeLabel}</span></button>
      </div>
    `;

    this.snowmanPopoverEl.onclick = (e) => {
      e.stopPropagation();
      const target = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!target || !this.entityEditorCard) return;
      const act = target.dataset.act;
      const val = target.dataset.val ?? '';

      if (act === 'close') {
        this.hideEntityEditorCard();
        return;
      }

      if (act === 'start-drag') {
        const startDrag = this.entityEditorActions.onStartDrag;
        this.hideEntityEditorCard();
        startDrag?.();
        return;
      }

      const cur = this.entityEditorCard;
      if (act === 'remove') {
        switch (cur.kind) {
          case 'snowman':
            this.cb.onDeleteSnowman(cur.data.id);
            break;
          case 'tree':
            this.cb.onDeleteTree(cur.data.id);
            break;
          case 'garland':
            this.entityEditorActions.onDeleteGarland?.(cur.data.id);
            break;
          case 'ornament':
            this.entityEditorActions.onDeleteOrnament?.(cur.data.id);
            break;
          case 'calendar':
            this.cb.onToggleCalendarPlaced(false);
            break;
          case 'loose-ball':
            this.entityEditorActions.onDeleteLooseBallAt?.(cur.x, cur.y);
            break;
          case 'branch':
            this.entityEditorActions.onDeleteBranchAt?.(cur.x, cur.y);
            break;
          case 'tree-3d':
            this.entityEditorActions.onDelete3DTreeAt?.(cur.x, cur.y);
            break;
        }
        this.hideEntityEditorCard();
        return;
      }

      if (cur.kind === 'snowman') {
        if (act === 'sm-tab') {
          this.activeSnowmanTab = val as SnowmanEditorTab;
        } else if (act === 'sm-hat') {
          const hat = val as SnowmanHat;
          this.cb.onUpdateSnowman(cur.data.id, { hat });
          this.entityEditorCard = { kind: 'snowman', data: { ...cur.data, hat } };
        } else if (act === 'sm-scarf') {
          this.cb.onUpdateSnowman(cur.data.id, { scarfColor: val });
          this.entityEditorCard = { kind: 'snowman', data: { ...cur.data, scarfColor: val } };
        } else if (act === 'sm-scarf-style') {
          const scarfStyle = val as SnowmanScarfStyle;
          this.cb.onUpdateSnowman(cur.data.id, { scarfStyle });
          this.entityEditorCard = { kind: 'snowman', data: { ...cur.data, scarfStyle } };
        } else if (act === 'sm-exp') {
          const expression = val as SnowmanExpression;
          this.cb.onUpdateSnowman(cur.data.id, { expression });
          this.entityEditorCard = { kind: 'snowman', data: { ...cur.data, expression } };
        } else if (act === 'sm-prop') {
          const prop = val as SnowmanProp;
          this.cb.onUpdateSnowman(cur.data.id, { prop });
          this.entityEditorCard = { kind: 'snowman', data: { ...cur.data, prop } };
        } else if (act === 'sm-body') {
          const bodyType = val as SnowmanBodyType;
          this.cb.onUpdateSnowman(cur.data.id, { bodyType });
          this.entityEditorCard = { kind: 'snowman', data: { ...cur.data, bodyType } };
        } else if (act === 'sm-btn') {
          const buttonStyle = val as SnowmanButtonStyle;
          this.cb.onUpdateSnowman(cur.data.id, { buttonStyle });
          this.entityEditorCard = { kind: 'snowman', data: { ...cur.data, buttonStyle } };
        } else if (act === 'sm-stationary') {
          const stationary = !cur.data.stationary;
          this.cb.onUpdateSnowman(cur.data.id, { stationary });
          this.entityEditorCard = { kind: 'snowman', data: { ...cur.data, stationary } };
        }
        this.renderEntityEditorCard();
        this.positionEntityEditorCard();
      } else if (cur.kind === 'tree') {
        if (act === 'tree-scale') {
          const scale = val as TreeScalePreset;
          this.cb.onUpdateTree(cur.data.id, { scale });
          this.entityEditorCard = { kind: 'tree', data: { ...cur.data, scale } };
        } else if (act === 'tree-light') {
          const lightMode = val as TreeLightMode;
          this.cb.onUpdateTree(cur.data.id, { lightMode });
          this.entityEditorCard = { kind: 'tree', data: { ...cur.data, lightMode } };
        } else if (act === 'tree-toggle') {
          const key = val as keyof Pick<
            ChristmasTreeData,
            'showOrnaments' | 'showBows' | 'showCanes' | 'showGingerbread' | 'showBells' | 'showPresents' | 'showStar'
          >;
          const nextVal = !cur.data[key];
          this.cb.onUpdateTree(cur.data.id, { [key]: nextVal });
          this.entityEditorCard = { kind: 'tree', data: { ...cur.data, [key]: nextVal } };
        }
        this.renderEntityEditorCard();
        this.positionEntityEditorCard();
      } else if (cur.kind === 'garland') {
        let updated: GarlandData | null = null;
        if (act === 'garland-style') {
          const style = val as LightBulbStyle;
          updated = this.entityEditorActions.onUpdateGarland?.(cur.data.id, { style }) ?? {
            ...cur.data,
            style,
          };
        } else if (act === 'garland-palette') {
          const palette = val as LightColorPalette;
          updated = this.entityEditorActions.onUpdateGarland?.(cur.data.id, { palette }) ?? {
            ...cur.data,
            palette,
          };
        } else if (act === 'garland-anim') {
          const animMode = val as LightAnimationMode;
          updated = this.entityEditorActions.onUpdateGarland?.(cur.data.id, { animMode }) ?? {
            ...cur.data,
            animMode,
          };
        }
        if (updated) {
          this.entityEditorCard = { kind: 'garland', data: updated };
          this.renderEntityEditorCard();
          this.positionEntityEditorCard();
        }
      } else if (cur.kind === 'ornament') {
        let updated: OrnamentData | null = null;
        if (act === 'orn-kind') {
          const kind = val as OrnamentKind;
          updated = this.entityEditorActions.onUpdateOrnament?.(cur.data.id, { kind }) ?? {
            ...cur.data,
            kind,
          };
        } else if (act === 'orn-color') {
          updated = this.entityEditorActions.onUpdateOrnament?.(cur.data.id, { color: val }) ?? {
            ...cur.data,
            color: val,
          };
        } else if (act === 'orn-scale') {
          const scale = Number(val);
          if (Number.isFinite(scale)) {
            updated = this.entityEditorActions.onUpdateOrnament?.(cur.data.id, { scale }) ?? {
              ...cur.data,
              scale,
            };
          }
        }
        if (updated) {
          this.entityEditorCard = { kind: 'ornament', data: updated };
          this.renderEntityEditorCard();
          this.positionEntityEditorCard();
        }
      } else if (cur.kind === 'calendar') {
        if (act === 'cal-preview') {
          const next = !cur.data.previewUnlockAll;
          this.cb.onToggleCalendarPreviewUnlock(next);
          this.entityEditorCard = { kind: 'calendar', data: { ...cur.data, previewUnlockAll: next } };
          this.renderEntityEditorCard();
          this.positionEntityEditorCard();
        } else if (act === 'cal-reset') {
          this.cb.onResetCalendarDoors();
          this.entityEditorCard = { kind: 'calendar', data: { ...cur.data, openedDoors: [] } };
          this.renderEntityEditorCard();
          this.positionEntityEditorCard();
        }
      } else if (cur.kind === 'loose-ball') {
        if (act === 'ball-finish') {
          this.cb.onFinishTwoBallSnowman();
          this.hideEntityEditorCard();
        }
      }
    };
  }

  private updatePinVisual(): void {
    this.pinBtnEl.classList.toggle('pinned', this.panelTopMost);
    this.pinBtnEl.title = this.panelTopMost ? '已置顶悬浮（点击取消置顶）' : '未置顶（点击置顶悬浮）';
  }

  private syncDockAndBanner(): void {
    if (this.standalonePanelMode) {
      this.dockPillEl.classList.add('hidden');
      this.toolBannerEl.classList.add('hidden');
      return;
    }

    const tool = this.snapshot?.activeTool ?? 'ambient';
    const showBanner = tool !== 'ambient';
    this.toolBannerEl.classList.toggle('hidden', !showBanner);
    if (showBanner) {
      const meta = TOOL_BANNER_META[tool];
      this.toolBannerEl.innerHTML = `
        <span class="dot"></span>
        <span class="tb-tool-ico">${svgIcon(meta.icon, 14)}</span>
        <span class="tb-tool-name">${meta.label}</span>
        <button type="button" class="tb-pill" data-reopen-cc="1">控制台</button>
        <button type="button" class="tb-pill active" data-exit-tool="1">退出</button>
      `;
      this.toolBannerEl.onclick = (e) => {
        e.stopPropagation();
        const btn = (e.target as HTMLElement).closest('button');
        if (!btn) return;
        if (btn.dataset.reopenCc) {
          if (this.isWebViewHost) {
            this.cb.onRequestHostEditMode(true, this.activeTab);
          } else {
            this.setOpen(true);
          }
        } else if (btn.dataset.exitTool) {
          this.cb.onSelectTool('ambient', false);
          if (this.isWebViewHost && !this.open) {
            this.cb.onRequestClose();
          }
        }
      };
    }

    const hideDock = !this.dockPillVisible || (!this.isWebViewHost && this.open);
    this.dockPillEl.classList.toggle('hidden', hideDock);
    this.syncDockButtonStates();
    if (!this.isWebViewHost) {
      const reopenBtn = this.dockPillEl.querySelector<HTMLButtonElement>('[data-reopen-wins]');
      if (reopenBtn) {
        const closedCount = this.snapshot?.counts.closedMockWindows ?? 0;
        reopenBtn.classList.toggle('hidden', closedCount === 0);
        if (closedCount > 0) {
          reopenBtn.title = `重开演示窗口 (${closedCount})`;
        }
      }
    }
  }

  private bindHeaderDragging(): void {
    const startDragFrom = (targetEl: HTMLElement, e: PointerEvent) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement).closest('button, input, select, textarea, a')) return;

      // 1. Windows 独立无边框控制面板窗体 -> 触发 C# 125Hz 原生屏幕拖拽引擎！
      if (this.standalonePanelMode) {
        e.preventDefault();
        if (this.cb.onStartNativeDrag) {
          this.cb.onStartNativeDrag();
        } else {
          window.chrome?.webview?.postMessage({ type: 'startPanelDrag' });
        }
        return;
      }

      // 2. 浏览器 / 单窗预览模式 -> Pointer Capture 零断链自由拖拽！
      e.preventDefault();
      const rect = this.panelEl.getBoundingClientRect();
      this.draggingPanel = true;
      this.dragPointerId = e.pointerId;
      this.dragOffsetX = e.clientX - rect.left;
      this.dragOffsetY = e.clientY - rect.top;
      this.panelEl.classList.add('is-dragging');
      this.panelEl.style.left = `${rect.left}px`;
      this.panelEl.style.top = `${rect.top}px`;
      this.panelEl.style.right = 'auto';
      this.panelEl.style.transform = 'none';
      try {
        targetEl.setPointerCapture(e.pointerId);
      } catch {
        // 兼容未支持 capture 的环境
      }
    };

    const moveDrag = (e: PointerEvent) => {
      if (!this.draggingPanel || this.standalonePanelMode) return;
      if (this.dragPointerId !== null && e.pointerId !== this.dragPointerId) return;
      const w = this.panelEl.offsetWidth || 424;
      const h = this.panelEl.offsetHeight || 620;
      const minX = 8 + this.safeInsets.left;
      const maxX = Math.max(minX, window.innerWidth - w - 8 - this.safeInsets.right);
      const minY = 8 + this.safeInsets.top;
      const maxY = Math.max(minY, window.innerHeight - Math.min(h, 92) - 8 - this.safeInsets.bottom);

      const nx = Math.max(minX, Math.min(maxX, e.clientX - this.dragOffsetX));
      const ny = Math.max(minY, Math.min(maxY, e.clientY - this.dragOffsetY));
      this.panelPos = { x: Math.round(nx), y: Math.round(ny) };
      this.panelEl.style.left = `${this.panelPos.x}px`;
      this.panelEl.style.top = `${this.panelPos.y}px`;
    };

    const endDrag = (e: PointerEvent) => {
      if (!this.draggingPanel) return;
      if (this.dragPointerId !== null && e.pointerId !== this.dragPointerId) return;
      this.draggingPanel = false;
      const capturedId = this.dragPointerId;
      this.dragPointerId = null;
      this.panelEl.classList.remove('is-dragging');
      if (capturedId !== null) {
        try {
          if (this.headerEl.hasPointerCapture(capturedId)) {
            this.headerEl.releasePointerCapture(capturedId);
          }
        } catch {
          // 忽略释放异常
        }
      }
      this.snapAndSaveBrowserPanelPos();
    };

    this.headerEl.addEventListener('pointerdown', (e) => startDragFrom(this.headerEl, e));
    // 监听挂在 window 上并配合 setPointerCapture，确保快速拖动或自动化指针事件永不断链
    window.addEventListener('pointermove', moveDrag);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);

    // 独立原生控制面板窗体下支持按 Esc 快速收起；内嵌模式点击画布空白处亦可一键隐藏
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.standalonePanelMode) {
        this.cb.onRequestClose();
        window.chrome?.webview?.postMessage({ type: 'closeControlPanel' });
      }
    });
    window.addEventListener('pointerdown', (e) => {
      if (this.standalonePanelMode || !this.open || this.draggingPanel) return;
      const target = e.target as HTMLElement | null;
      if (target && target.id === 'wallpaper-canvas') {
        this.closeIfOpen();
      }
    });

    // 双击标题栏一键靠右优雅停靠
    this.headerEl.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      if (this.standalonePanelMode) {
        if (this.cb.onSnapPanel) {
          this.cb.onSnapPanel('right');
        } else {
          window.chrome?.webview?.postMessage({ type: 'snapControlPanel', anchor: 'right' });
        }
      } else {
        this.panelPos = this.computeDefaultRightDockPos();
        this.applyPanelPosition();
        this.persistPanelPos();
      }
    });
  }

  private computeDefaultRightDockPos(): { x: number; y: number } {
    const w = this.panelEl.offsetWidth || 424;
    const h = this.panelEl.offsetHeight || Math.min(636, window.innerHeight - 36);
    const x = Math.max(12 + this.safeInsets.left, window.innerWidth - w - 20 - this.safeInsets.right);
    const availH = Math.max(240, window.innerHeight - this.safeInsets.top - this.safeInsets.bottom);
    const y = Math.max(14 + this.safeInsets.top, this.safeInsets.top + Math.round((availH - h) * 0.5));
    return { x: Math.round(x), y: Math.round(y) };
  }

  private applyPanelPosition(): void {
    if (this.standalonePanelMode) return;
    if (!this.panelPos) {
      this.panelPos = this.computeDefaultRightDockPos();
    }
    this.clampPanelToViewport();
    this.panelEl.style.left = `${this.panelPos.x}px`;
    this.panelEl.style.top = `${this.panelPos.y}px`;
    this.panelEl.style.right = 'auto';
    this.panelEl.style.transform = 'none';
  }

  private clampPanelToViewport(): void {
    if (this.standalonePanelMode || !this.panelPos) return;
    const w = this.panelEl.offsetWidth || 424;
    const h = this.panelEl.offsetHeight || 620;
    const minX = 10 + this.safeInsets.left;
    const maxX = Math.max(minX, window.innerWidth - w - 10 - this.safeInsets.right);
    const minY = 10 + this.safeInsets.top;
    const maxY = Math.max(minY, window.innerHeight - Math.min(h, window.innerHeight - 24) - 10 - this.safeInsets.bottom);
    this.panelPos.x = Math.round(Math.max(minX, Math.min(maxX, this.panelPos.x)));
    this.panelPos.y = Math.round(Math.max(minY, Math.min(maxY, this.panelPos.y)));
    if (this.open) {
      this.panelEl.style.left = `${this.panelPos.x}px`;
      this.panelEl.style.top = `${this.panelPos.y}px`;
    }
  }

  private snapAndSaveBrowserPanelPos(): void {
    if (!this.panelPos || this.standalonePanelMode) return;
    const snapPx = 18;
    const w = this.panelEl.offsetWidth || 424;
    const h = this.panelEl.offsetHeight || 620;
    const leftEdge = 12 + this.safeInsets.left;
    const rightEdge = window.innerWidth - w - 12 - this.safeInsets.right;
    const topEdge = 12 + this.safeInsets.top;
    const bottomEdge = window.innerHeight - h - 12 - this.safeInsets.bottom;

    if (Math.abs(this.panelPos.x - leftEdge) <= snapPx) this.panelPos.x = Math.round(leftEdge);
    else if (Math.abs(this.panelPos.x - rightEdge) <= snapPx) this.panelPos.x = Math.round(rightEdge);

    if (Math.abs(this.panelPos.y - topEdge) <= snapPx) this.panelPos.y = Math.round(topEdge);
    else if (Math.abs(this.panelPos.y - bottomEdge) <= snapPx) this.panelPos.y = Math.round(bottomEdge);

    this.clampPanelToViewport();
    this.persistPanelPos();
  }

  private restoreSavedPanelPos(): void {
    try {
      const raw = window.localStorage.getItem(PANEL_POS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { x?: number; y?: number };
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        this.panelPos = { x: parsed.x, y: parsed.y };
      }
    } catch {
      // 忽略本地读取异常
    }
  }

  private persistPanelPos(): void {
    if (!this.panelPos) return;
    try {
      window.localStorage.setItem(PANEL_POS_STORAGE_KEY, JSON.stringify(this.panelPos));
    } catch {
      // 忽略存储限制
    }
  }

  private resolveCleanupCounts(snap: ControlCenterSnapshot): CleanupCounts {
    if (snap.cleanupCounts) {
      return snap.cleanupCounts;
    }
    const snowmenTotal = snap.counts.snowmen + snap.counts.looseSnowballs;
    const decorationsTotal =
      snap.counts.garlands + snap.counts.ornaments + snap.counts.trees + (snap.calendar.placed ? 1 : 0);
    return {
      snowmen: snap.counts.snowmen,
      looseSnowballs: snap.counts.looseSnowballs,
      branches: 0,
      trees: snap.counts.trees,
      garlands: snap.counts.garlands,
      ornaments: snap.counts.ornaments,
      calendarPlaced: snap.calendar.placed,
      decorationsTotal,
      snowmenTotal,
    };
  }

  private updateHeaderAndFooter(snap: ControlCenterSnapshot): void {
    const isOverlay = snap.settings.runMode === 'overlay';
    this.modeBadgeEl.textContent = isOverlay ? '伴侣' : '壁纸';
    this.modeBadgeEl.title = isOverlay ? '透明伴侣模式' : '动态壁纸模式';
    this.modeBadgeEl.classList.toggle('overlay', isOverlay);

    this.snowToggleBtnEl.classList.toggle('active', snap.settings.snowing);
    this.snowToggleBtnEl.innerHTML = snap.settings.snowing
      ? `${svgIcon('snowflake', 14)}<span>暂停下雪</span>`
      : `${svgIcon('play', 14)}<span>开始下雪</span>`;
    this.snowToggleBtnEl.title = snap.settings.snowing ? '暂停下雪' : '开始下雪';

    const cc = this.resolveCleanupCounts(snap);
    const smBtn = this.cleanupBarEl.querySelector<HTMLButtonElement>('[data-clear-snowmen]');
    const decoBtn = this.cleanupBarEl.querySelector<HTMLButtonElement>('[data-clear-deco-only]');
    const smCnt = this.cleanupBarEl.querySelector('[data-cnt-snowmen]');
    const decoCnt = this.cleanupBarEl.querySelector('[data-cnt-deco]');
    if (smCnt) smCnt.textContent = String(cc.snowmenTotal);
    if (decoCnt) decoCnt.textContent = String(cc.decorationsTotal);
    if (smBtn) smBtn.disabled = cc.snowmenTotal <= 0;
    if (decoBtn) decoBtn.disabled = cc.decorationsTotal <= 0;
  }

  private renderDynamicContent(snap: ControlCenterSnapshot, resetScroll: boolean): void {
    this.updateHeaderAndFooter(snap);
    const prevScroll = resetScroll ? 0 : this.bodyEl.scrollTop;
    const section = tabToSection(this.activeTab);

    // 工坊 3 栏主导航（图标 + 2 字清晰短标签）
    const primaryTabs: Array<{ id: PrimarySection; defaultTab: ControlCenterTab; label: string; icon: IconName }> = [
      { id: 'scene', defaultTab: 'wallpapers', label: '场景', icon: 'scene' },
      { id: 'decorate', defaultTab: 'tree', label: '装饰', icon: 'tree' },
      { id: 'settings', defaultTab: 'piling', label: '设置', icon: 'sliders' },
    ];

    this.navWrapEl.innerHTML = `
      <div class="cc-seg-tabs" role="tablist">
        ${primaryTabs
          .map(
            (t) => `
            <button type="button" class="cc-seg-tab ${section === t.id ? 'active' : ''}" data-tab="${t.defaultTab}" role="tab" aria-selected="${section === t.id ? 'true' : 'false'}">
              <span class="ico">${svgIcon(t.icon, 14)}</span>
              <span>${t.label}</span>
            </button>
          `
          )
          .join('')}
      </div>
    `;

    this.bodyEl.innerHTML = this.renderSectionBody(section, snap);
    this.bodyEl.scrollTop = prevScroll;
  }

  private resolveCompanionTotal(snap: ControlCenterSnapshot): number {
    if (typeof snap.companionTotal === 'number' && Number.isFinite(snap.companionTotal)) {
      return Math.max(0, Math.round(snap.companionTotal));
    }
    const counts = snap.settings.companionCounts ?? DEFAULT_COMPANION_COUNTS;
    const enabled = snap.settings.companionEnabled !== false;
    const nonSnowman = enabled
      ? (counts.penguin ?? 0) +
        (counts.reindeer ?? 0) +
        (counts['polar-bear'] ?? 0) +
        (counts.elf ?? 0) +
        (counts.gingerbread ?? 0)
      : 0;
    return Math.max(0, nonSnowman + Math.max(0, snap.counts.snowmen));
  }

  /** 高颜值暖金暗玻璃「冬夜场景音效」卡片（总开关 + 主音量 + 7 项独立场景音效与试听） */
  private renderSceneSoundCard(snap: ControlCenterSnapshot): string {
    const s = snap.settings;
    const enabled = s.soundEnabled !== false;
    const channels = { ...DEFAULT_SOUND_CHANNELS, ...(s.soundChannels ?? {}) };
    const enabledCount = SOUND_CHANNEL_CATALOG.filter((item) => channels[item.key] !== false).length;
    const volPct = Math.round(Math.max(0, Math.min(1, s.masterVolume)) * 100);

    return `
      <div class="cc-card cc-sound-card ${enabled ? '' : 'is-muted'}">
        <div class="cc-sound-head">
          <div class="cc-sound-title-group">
            <span class="cc-lbl-ico cc-sound-title">
              <span class="cc-sound-ico">${svgIcon('sound', 14)}</span>
              <span>冬夜场景音效</span>
              <span class="cc-sound-count-pill">${enabled ? `${enabledCount}/${SOUND_CHANNEL_CATALOG.length}` : '已静音'}</span>
            </span>
          </div>
          <label class="cc-toggle-switch" title="${enabled ? '关闭全部场景音效' : '开启冬夜场景音效'}">
            <input type="checkbox" data-check="soundEnabled" ${enabled ? 'checked' : ''} aria-label="开启或关闭全部冬夜场景音效" />
            <span class="cc-toggle-track"></span>
          </label>
        </div>

        <div class="cc-sound-volume">
          <span class="cc-sound-vol-ico" aria-hidden="true">${svgIcon('volumeLow', 13)}</span>
          <input
            class="cc-sound-vol-slider"
            type="range"
            min="0"
            max="1"
            step="0.05"
            value="${s.masterVolume}"
            style="--vol-pct:${volPct}%"
            data-range="masterVolume"
            aria-label="主音量"
          />
          <span class="cc-sound-vol-ico" aria-hidden="true">${svgIcon('sound', 13)}</span>
          <b class="cc-sound-vol-val">${volPct}%</b>
        </div>

        <div class="cc-sound-list" role="group" aria-label="7 项冬夜场景音效独立开关">
          ${SOUND_CHANNEL_CATALOG.map((entry) => {
            const on = channels[entry.key] !== false;
            const iconName = SOUND_CHANNEL_ICONS[entry.key];
            return `
              <div class="cc-sound-row ${on ? 'is-on' : 'is-off'}">
                <span class="cc-sound-row-ico" aria-hidden="true">${svgIcon(iconName, 13)}</span>
                <div class="cc-sound-row-text">
                  <span class="cc-sound-name">${entry.label}</span>
                  <span class="cc-sound-hint" title="${entry.hint}">${entry.hint}</span>
                </div>
                <div class="cc-sound-row-actions">
                  <button
                    type="button"
                    class="cc-sound-preview-btn"
                    data-preview-sound-channel="${entry.key}"
                    title="试听${entry.label}"
                    aria-label="试听${entry.label}"
                  >${svgIcon('playFill', 11)}</button>
                  <label class="cc-mini-switch" title="${on ? `关闭${entry.label}` : `开启${entry.label}`}">
                    <input type="checkbox" data-sound-channel="${entry.key}" ${on ? 'checked' : ''} aria-label="${entry.label}开关" />
                    <span class="cc-mini-track"></span>
                  </label>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  private renderCompanionsCard(snap: ControlCenterSnapshot): string {
    const s = snap.settings;
    const enabled = s.companionEnabled !== false;
    const counts = s.companionCounts ?? DEFAULT_COMPANION_COUNTS;
    const total = this.resolveCompanionTotal(snap);
    const liveSnowmenCount = Math.max(0, snap.counts.snowmen);

    return `
      <div class="cc-card cc-companion-card ${enabled ? '' : 'is-disabled'}">
        <div class="cc-comp-head">
          <div class="cc-comp-title-group">
            <span class="cc-lbl-ico cc-comp-title">
              <span class="cc-comp-ico">${svgIcon('companions', 15)}</span>
              <span>圣诞伙伴团</span>
              <span class="cc-comp-count-pill">（${total}位）</span>
            </span>
            <div class="cc-comp-sub">点击 -/+ 增减；手堆雪人成型自动入队，直接拖动/连点互动</div>
          </div>
          <label class="cc-toggle-switch" title="${enabled ? '关闭圣诞伙伴团' : '开启圣诞伙伴团'}">
            <input type="checkbox" data-companion-toggle="1" ${enabled ? 'checked' : ''} aria-label="开启或关闭圣诞伙伴团" />
            <span class="cc-toggle-track"></span>
          </label>
        </div>

        <div class="cc-companion-grid">
          ${COMPANION_CATALOG.map((entry) => {
            const isSnowman = entry.kind === 'snowman';
            const count = isSnowman
              ? liveSnowmenCount
              : Math.max(0, Math.min(MAX_COMPANIONS_PER_KIND, Math.round(counts[entry.kind] ?? 0)));
            const cellTitle = isSnowman ? '活雪人（与画布手堆雪人实时融合同步，不重复生成）' : entry.name;
            return `
              <div class="cc-comp-cell ${count > 0 ? 'has-active' : ''}" data-comp-kind="${entry.kind}" title="${cellTitle}">
                <div class="cc-comp-meta">
                  ${renderCompanionAvatarSvg(entry.kind)}
                  <span class="cc-comp-name">${entry.name}</span>
                </div>
                <div class="cc-comp-stepper">
                  <button
                    type="button"
                    class="cc-comp-step-btn"
                    data-comp-step="${entry.kind}"
                    data-comp-delta="-1"
                    ${count <= 0 ? 'disabled' : ''}
                    title="减少${entry.name}"
                    aria-label="减少${entry.name}"
                  >${svgIcon('minus', 11)}</button>
                  <span class="cc-comp-num">${count}</span>
                  <button
                    type="button"
                    class="cc-comp-step-btn"
                    data-comp-step="${entry.kind}"
                    data-comp-delta="1"
                    ${count >= MAX_COMPANIONS_PER_KIND ? 'disabled' : ''}
                    title="增加${entry.name}"
                    aria-label="增加${entry.name}"
                  >${svgIcon('plus', 11)}</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="cc-comp-stationary-row">
          <div class="cc-comp-stationary-text">
            <span class="cc-lbl-ico cc-comp-stationary-title">${svgIcon('pin', 13)}<span>雪人原地不走动</span></span>
            <span class="cc-comp-stationary-sub">开启后雪人留在原地站立，不自主走动</span>
          </div>
          <label class="cc-toggle-switch" title="${s.snowmanStationary ? '关闭：恢复雪人自主走动' : '开启：雪人留在原地站立'}">
            <input type="checkbox" data-check="snowmanStationary" ${s.snowmanStationary ? 'checked' : ''} aria-label="雪人原地不走动" />
            <span class="cc-toggle-track"></span>
          </label>
        </div>
      </div>
    `;
  }

  private renderSectionBody(section: PrimarySection, snap: ControlCenterSnapshot): string {
    const s = snap.settings;
    const companionTotal = this.resolveCompanionTotal(snap);
    if (section === 'scene') {
      return `
        <div class="cc-wp-grid">
          ${WALLPAPER_CATALOG.map((wp) => {
            const isSelected = s.wallpaperId === wp.id;
            const thumbStyle = wp.imageUrl
              ? `background-image:url('${wp.imageUrl}');background-size:cover;background-position:center;`
              : `background:${wp.previewGradient};`;
            return `
              <div class="cc-wp-card ${isSelected ? 'active' : ''}" data-wp-id="${wp.id}" title="${wp.name}">
                <div class="cc-wp-thumb" style="${thumbStyle}">
                  ${isSelected ? `<span class="cc-wp-badge" aria-hidden="true">${svgIcon('check', 11)}</span>` : ''}
                </div>
                <div class="cc-wp-meta compact">
                  <div class="name">${wp.name}</div>
                  ${
                    wp.canSetSystemWallpaper && this.isWebViewHost && wp.imageUrl
                      ? `<button type="button" class="tb-pill wp-pin-btn" data-set-sys-wp="${wp.id}" data-wp-path="${wp.imageUrl}" title="设为桌面壁纸">${svgIcon('monitor', 12)}</button>`
                      : ''
                  }
                </div>
              </div>
            `;
          }).join('')}
        </div>

        ${this.renderSceneSoundCard(snap)}

        <div class="cc-card">
          <div class="cc-slider-row"><span class="cc-lbl-ico">${svgIcon('snowflake', 13)}降雪</span><b>${s.snowDensity}%</b></div>
          <input class="settings-slider" type="range" min="30" max="220" step="5" value="${s.snowDensity}" data-range="snowDensity" />

          <div class="cc-slider-row"><span class="cc-lbl-ico">${svgIcon('wind', 13)}风力</span><b>${s.windStrength}</b></div>
          <input class="settings-slider" type="range" min="-100" max="100" step="5" value="${s.windStrength}" data-range="windStrength" />

          <div class="cc-slider-row"><span class="cc-lbl-ico">${svgIcon('aurora', 13)}星辉</span><b>${s.auroraIntensity}%</b></div>
          <input class="settings-slider" type="range" min="0" max="100" step="5" value="${s.auroraIntensity}" data-range="auroraIntensity" />

          <div class="cc-slider-row"><span class="cc-lbl-ico">${svgIcon('layers', 13)}视差</span><b>${Math.round(s.parallaxStrength ?? 95)}%</b></div>
          <input class="settings-slider" type="range" min="0" max="150" step="5" value="${Math.round(s.parallaxStrength ?? 95)}" data-range="parallaxStrength" />

          <div class="cc-toggle-grid" style="margin-top:8px">
            <label class="cc-switch-chip" title="圣诞伙伴团（当前 ${companionTotal} 位）">
              <span class="cc-lbl-ico">${svgIcon('companions', 13)}伙伴 <em class="cc-inline-cnt">${companionTotal}位</em></span>
              <input type="checkbox" data-companion-toggle="1" ${s.companionEnabled !== false ? 'checked' : ''} />
            </label>
            <label class="cc-switch-chip">
              <span class="cc-lbl-ico">${svgIcon('wind', 13)}风场</span>
              <input type="checkbox" data-check="mouseWindEnabled" ${s.mouseWindEnabled ? 'checked' : ''} />
            </label>
            <label class="cc-switch-chip">
              <span class="cc-lbl-ico">${svgIcon('snowflake', 13)}多景深</span>
              <input type="checkbox" data-check="multiDepthSnow" ${s.multiDepthSnow ? 'checked' : ''} />
            </label>
            <label class="cc-switch-chip">
              <span class="cc-lbl-ico">${svgIcon('clock', 13)}时钟</span>
              <input type="checkbox" data-check="showCountdown" ${s.showCountdown ? 'checked' : ''} />
            </label>
          </div>
        </div>

        <div class="cc-icon-grid cols-3">
          <button type="button" class="cc-icon-tile" data-cmd="plow">
            <span class="tile-ico">${svgIcon('plow', 18)}</span><span class="tile-lbl">铲雪车</span>
          </button>
          <button type="button" class="cc-icon-tile" data-cmd="sleigh">
            <span class="tile-ico">${svgIcon('sleigh', 18)}</span><span class="tile-lbl">雪橇</span>
          </button>
          <button type="button" class="cc-icon-tile" data-cmd="firework">
            <span class="tile-ico">${svgIcon('firework', 18)}</span><span class="tile-lbl">烟花</span>
          </button>
        </div>
      `;
    }

    if (section === 'decorate') {
      const decorItems: Array<{ id: DecorSubCard; icon: IconName; label: string; count?: number }> = [
        { id: 'tree', icon: 'tree', label: '圣诞树', count: snap.counts.trees },
        { id: 'snowmen', icon: 'snowman', label: '堆雪人', count: snap.counts.snowmen },
        { id: 'lights', icon: 'lights', label: '挂彩灯', count: snap.counts.garlands },
        { id: 'decorations', icon: 'ornament', label: '挂件', count: snap.counts.ornaments },
        { id: 'calendar', icon: 'calendar', label: '日历', count: snap.calendar.placed ? 1 : 0 },
        { id: 'eraser', icon: 'eraser', label: '移除' },
      ];

      return `
        ${this.renderCompanionsCard(snap)}

        <div class="cc-icon-grid cols-3">
          ${decorItems
            .map(
              (item) => `
            <button type="button" class="cc-icon-tile ${this.activeDecorCard === item.id ? 'active' : ''}" data-decor-card="${item.id}">
              <span class="tile-ico">${svgIcon(item.icon, 18)}</span>
              <span class="tile-lbl">${item.label}</span>
              ${item.count ? `<span class="cc-tile-count">${item.count}</span>` : ''}
            </button>
          `
            )
            .join('')}
        </div>

        ${this.renderDecorDetailCard(this.activeDecorCard, snap)}

        <div class="cc-btn-row" style="justify-content:flex-end;margin-top:8px">
          <button type="button" class="tb-pill" data-apply-preset="1">${svgIcon('sparkle', 12)}<span>一键预设</span></button>
        </div>
      `;
    }

    // section === 'settings'：窗饰、积雪与系统模式
    const effectiveWinCount =
      this.isWebViewHost && this.hostTrackedWindowCount !== null
        ? this.hostTrackedWindowCount
        : snap.counts.windowsDetected;
    const mmMode: MultiMonitorMode = s.multiMonitorMode ?? 'all';
    return `
      <div class="cc-card">
        <div class="cc-section-head compact">
          <span class="cc-lbl-ico">${svgIcon('window', 13)}窗饰</span>
          <span class="cc-badge-pill" data-tracked-win-badge="1">${effectiveWinCount} 窗口</span>
        </div>
        <div class="cc-toggle-grid">
          <label class="cc-switch-chip">
            <span class="cc-lbl-ico">${svgIcon('lights', 13)}窗顶彩条</span>
            <input type="checkbox" data-check="windowDecorEnabled" ${s.windowDecorEnabled ? 'checked' : ''} />
          </label>
          <label class="cc-switch-chip">
            <span class="cc-lbl-ico">${svgIcon('bell', 13)}窗角挂饰</span>
            <input type="checkbox" data-check="windowCornerOrnamentsEnabled" ${s.windowCornerOrnamentsEnabled ? 'checked' : ''} />
          </label>
        </div>
        <div class="cc-icon-grid cols-4" style="margin-top:8px">
          ${WINDOW_DECOR_CARDS.map(
            (c) => `
            <button type="button" class="cc-icon-tile ${s.windowDecorStyle === c.id ? 'active' : ''}" data-win-decor-style="${c.id}">
              <span class="tile-ico">${svgIcon(c.icon, 16)}</span>
              <span class="tile-lbl">${c.name}</span>
            </button>
          `
          ).join('')}
        </div>
      </div>

      <div class="cc-card">
        <div class="cc-section-head compact">
          <span class="cc-lbl-ico">${svgIcon('snowdrift', 13)}积雪</span>
        </div>
        <div class="cc-toggle-grid">
          <label class="cc-switch-chip">
            <span class="cc-lbl-ico">${svgIcon('snowflake', 13)}窗顶积雪</span>
            <input type="checkbox" data-check="windowSnowEnabled" ${s.windowSnowEnabled ? 'checked' : ''} />
          </label>
          <label class="cc-switch-chip">
            <span class="cc-lbl-ico">${svgIcon('icicle', 13)}窗沿冰凌</span>
            <input type="checkbox" data-check="windowIciclesEnabled" ${s.windowIciclesEnabled ? 'checked' : ''} />
          </label>
          <label class="cc-switch-chip">
            <span class="cc-lbl-ico">${svgIcon('shake', 13)}晃窗清雪</span>
            <input type="checkbox" data-check="shakeToClearEnabled" ${s.shakeToClearEnabled ? 'checked' : ''} />
          </label>
          <label class="cc-switch-chip">
            <span class="cc-lbl-ico">${svgIcon('folder', 13)}图标积雪</span>
            <input type="checkbox" data-check="iconSnowEnabled" ${s.iconSnowEnabled ? 'checked' : ''} />
          </label>
          <label class="cc-switch-chip">
            <span class="cc-lbl-ico">${svgIcon('snowdrift', 13)}底部厚雪</span>
            <input type="checkbox" data-check="bottomSnowEnabled" ${s.bottomSnowEnabled ? 'checked' : ''} />
          </label>
          <label class="cc-switch-chip">
            <span class="cc-lbl-ico">${svgIcon('plow', 13)}自动铲雪</span>
            <input type="checkbox" data-check="autoPlow" ${s.autoPlow ? 'checked' : ''} />
          </label>
          ${
            !this.isWebViewHost
              ? `
              <label class="cc-switch-chip">
                <span class="cc-lbl-ico">${svgIcon('window', 13)}演示窗</span>
                <input type="checkbox" data-check="showMockWindows" ${s.showMockWindows ? 'checked' : ''} />
              </label>
              <label class="cc-switch-chip">
                <span class="cc-lbl-ico">${svgIcon('folder', 13)}演示图标</span>
                <input type="checkbox" data-check="showMockIcons" ${s.showMockIcons ? 'checked' : ''} />
              </label>
            `
              : ''
          }
        </div>
        <div class="cc-form-row" style="margin-top:8px;padding-top:8px;border-top:1px solid var(--cc-hairline)">
          <span class="cc-lbl-ico">${svgIcon('clock', 13)}铲雪周期</span>
          <div class="cc-btn-row">
            ${[20, 35, 60, 90]
              .map(
                (sec) =>
                  `<button type="button" class="tb-pill ${s.plowIntervalSec === sec ? 'active' : ''}" data-plow-interval="${sec}">${sec}s</button>`
              )
              .join('')}
          </div>
        </div>
        <div class="cc-plow-speed-wrap">
          <div class="cc-slider-row">
            <span class="cc-lbl-ico">${svgIcon('plow', 13)}铲雪车速度</span>
            <b>${Math.round(s.plowSpeed ?? 100)}% (${((s.plowSpeed ?? 100) / 100).toFixed(1)}×)</b>
          </div>
          <input class="settings-slider" type="range" min="50" max="180" step="10" value="${Math.round(s.plowSpeed ?? 100)}" data-range="plowSpeed" aria-label="铲雪车速度" />
        </div>
        ${
          !this.isWebViewHost && snap.counts.closedMockWindows > 0
            ? `<div class="cc-btn-row" style="margin-top:8px"><button type="button" class="cc-btn" data-reopen-mock-wins="1">${svgIcon('window', 13)}<span>重开演示窗 (${snap.counts.closedMockWindows})</span></button></div>`
            : ''
        }
      </div>

      <div class="cc-card">
        <div class="cc-section-head compact">
          <span class="cc-lbl-ico">${svgIcon('monitor', 13)}模式</span>
        </div>
        <div class="cc-icon-grid cols-2">
          <button type="button" class="cc-icon-tile row-tile ${s.runMode === 'wallpaper' ? 'active' : ''}" data-run-mode="wallpaper">
            <span class="tile-ico">${svgIcon('monitor', 15)}</span><span class="tile-lbl">动态壁纸</span>
          </button>
          <button type="button" class="cc-icon-tile row-tile ${s.runMode === 'overlay' ? 'active' : ''}" data-run-mode="overlay">
            <span class="tile-ico">${svgIcon('overlay', 15)}</span><span class="tile-lbl">透明伴侣</span>
          </button>
          <button type="button" class="cc-icon-tile row-tile ${mmMode === 'all' ? 'active' : ''}" data-multi-monitor="all">
            <span class="tile-ico">${svgIcon('monitor', 15)}</span><span class="tile-lbl">所有屏幕</span>
          </button>
          <button type="button" class="cc-icon-tile row-tile ${mmMode === 'primary' ? 'active' : ''}" data-multi-monitor="primary">
            <span class="tile-ico">${svgIcon('target', 15)}</span><span class="tile-lbl">仅主屏</span>
          </button>
        </div>
        <div class="cc-toggle-grid" style="margin-top:8px">
          <label class="cc-switch-chip">
            <span class="cc-lbl-ico">${svgIcon('moon', 13)}空闲屏保</span>
            <input type="checkbox" data-check="idleScreenSaverEnabled" ${s.idleScreenSaverEnabled ? 'checked' : ''} />
          </label>
          <label class="cc-switch-chip">
            <span class="cc-lbl-ico">${svgIcon('battery', 13)}全屏省电</span>
            <input type="checkbox" data-check="pauseOnFullscreen" ${s.pauseOnFullscreen ? 'checked' : ''} />
          </label>
        </div>
        <div class="cc-form-row" style="margin-top:8px">
          <span class="cc-lbl-ico">${svgIcon('fps', 13)}帧率</span>
          <div class="cc-btn-row">
            <button type="button" class="tb-pill ${s.targetFps === 60 ? 'active' : ''}" data-fps="60">60</button>
            <button type="button" class="tb-pill ${s.targetFps === 30 ? 'active' : ''}" data-fps="30">30</button>
            <button type="button" class="tb-pill primary-pill" data-preview-saver="1">
              ${snap.idlePreviewActive ? `${svgIcon('stop', 11)}<span>退出</span>` : `${svgIcon('play', 11)}<span>屏保</span>`}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  /** 在「装饰」单页内就地呈现所选工具的精致短标签工坊卡 */
  private renderDecorDetailCard(card: DecorSubCard, snap: ControlCenterSnapshot): string {
    const s = snap.settings;
    switch (card) {
      case 'tree': {
        const tree = snap.selectedTree;
        return `
          <div class="cc-card">
            <div class="cc-btn-row">
              <button type="button" class="cc-btn primary" data-add-tree="md">${svgIcon('plus', 13)}<span>种圣诞树</span></button>
              <button type="button" class="cc-btn" data-pick-tool="tree">${svgIcon('hand', 13)}<span>移位</span></button>
              ${tree ? `<button type="button" class="cc-btn danger" data-del-tree="${tree.id}">${svgIcon('trash', 13)}<span>移除</span></button>` : ''}
            </div>
            ${
              tree
                ? `
              <div class="cc-form-row" style="margin-top:8px">
                <span>尺寸</span>
                <div class="cc-btn-row">
                  ${(
                    [
                      ['sm', '小号'],
                      ['md', '中号'],
                      ['lg', '大号'],
                    ] as Array<[TreeScalePreset, string]>
                  )
                    .map(
                      ([v, l]) => `<button type="button" class="tb-pill ${tree.scale === v ? 'active' : ''}" data-tree-scale="${v}">${l}</button>`
                    )
                    .join('')}
                </div>
              </div>
              <div class="cc-form-row" style="margin-top:6px">
                <span>灯效</span>
                <div class="cc-btn-row">
                  ${(
                    [
                      ['warm', '暖金'],
                      ['festive', '缤纷'],
                      ['aurora', '极光'],
                      ['twinkle', '星闪'],
                    ] as Array<[TreeLightMode, string]>
                  )
                    .map(
                      ([v, l]) => `<button type="button" class="tb-pill ${tree.lightMode === v ? 'active' : ''}" data-tree-mode="${v}">${l}</button>`
                    )
                    .join('')}
                </div>
              </div>
            `
                : ''
            }
          </div>
        `;
      }

      case 'snowmen': {
        const sm = snap.selectedSnowman;
        return `
          <div class="cc-card">
            <div class="cc-sm-quick-bar">
              <label class="cc-switch-chip cc-sm-stationary-chip" title="开启后全部雪人留在原地站立，不自主走动">
                <span class="cc-lbl-ico">${svgIcon('pin', 13)}雪人原地不走动</span>
                <input type="checkbox" data-check="snowmanStationary" ${s.snowmanStationary ? 'checked' : ''} aria-label="堆雪人工坊-雪人原地不走动" />
              </label>
            </div>
            <div class="cc-btn-row">
              <button type="button" class="cc-btn primary" data-pick-tool="snowman">${svgIcon('snowman', 13)}<span>滚雪球</span></button>
              <button type="button" class="tb-pill" data-single-ball="lg" data-ball-target="ground">大球</button>
              <button type="button" class="tb-pill" data-single-ball="md" data-ball-target="ground">中球</button>
              <button type="button" class="tb-pill" data-single-ball="sm" data-ball-target="ground">小球</button>
              <button type="button" class="tb-pill" data-single-ball="sm" data-ball-target="window">窗顶</button>
              ${
                snap.counts.looseSnowballs > 0
                  ? `<button type="button" class="tb-pill" data-single-ball="md" data-ball-target="stack-next">叠一球</button>`
                  : ''
              }
              ${
                snap.counts.hasTwoBallStack
                  ? `<button type="button" class="tb-pill active" data-finish-2ball="1">成型</button>`
                  : ''
              }
            </div>
            ${
              sm
                ? `
              <div class="cc-form-col" style="margin-top:8px;padding-top:8px;border-top:1px solid var(--cc-hairline)">
                <div class="cc-btn-row">
                  ${SNOWMAN_HATS.map(
                    ([v, l]) => `<button type="button" class="tb-pill ${sm.hat === v ? 'active' : ''}" data-sm-hat="${v}">${l}</button>`
                  ).join('')}
                </div>
                <div class="cc-btn-row" style="margin-top:6px">
                  ${SCARF_SWATCHES.map(
                    (c) => `<span class="swatch ${sm.scarfColor === c ? 'active' : ''}" style="background:${c}" data-sm-scarf="${c}" title="围巾颜色"></span>`
                  ).join('')}
                  <button type="button" class="tb-pill danger-pill" data-sm-del="${sm.id}">${svgIcon('trash', 12)}<span>移除</span></button>
                </div>
              </div>
            `
                : ''
            }
          </div>
        `;
      }

      case 'lights': {
        const palettes: Array<{ id: LightColorPalette; name: string; preview: string }> = [
          { id: 'warm-white', name: '暖金', preview: 'linear-gradient(90deg,#fff3c4,#ffd166,#ffbe55)' },
          { id: 'classic-multi', name: '缤纷', preview: 'linear-gradient(90deg,#ff4d5a,#ffd166,#4cc9f0,#52b788)' },
          { id: 'ice-blue', name: '冰蓝', preview: 'linear-gradient(90deg,#e0f7ff,#90e0ef,#48cae4)' },
          { id: 'candy-red', name: '红白', preview: 'linear-gradient(90deg,#e63946,#ffffff,#e63946)' },
          { id: 'custom', name: '自选', preview: s.activeLightCustomColor },
        ];
        return `
          <div class="cc-card">
            <div class="cc-icon-grid cols-5">
              ${LIGHT_STYLE_CARDS.map(
                (c) => `
                <button type="button" class="cc-icon-tile ${s.activeLightStyle === c.id ? 'active' : ''}" data-light-style="${c.id}">
                  <span class="tile-ico">${svgIcon(c.icon, 16)}</span>
                  <span class="tile-lbl">${c.name}</span>
                </button>
              `
              ).join('')}
            </div>
            <div class="cc-palette-row" style="margin-top:8px">
              ${palettes
                .map(
                  (p) => `
                  <button type="button" class="cc-palette-chip ${s.activeLightPalette === p.id ? 'active' : ''}" data-light-palette="${p.id}">
                    <span class="dot-bar" style="background:${p.preview}"></span>
                    <span>${p.name}</span>
                  </button>
                `
                )
                .join('')}
              <input type="color" class="cc-color-picker" value="${s.activeLightCustomColor}" data-light-custom-color="1" title="自选颜色" />
            </div>
            <div class="cc-btn-row" style="margin-top:8px">
              <button type="button" class="cc-btn primary" data-pick-tool="lights">${svgIcon('lights', 13)}<span>拉彩灯</span></button>
              <button type="button" class="cc-btn" data-add-top-lights="1">${svgIcon('sparkle', 13)}<span>挂顶边</span></button>
              <button type="button" class="cc-btn" data-string-windows="1">${svgIcon('window', 13)}<span>挂窗口</span></button>
            </div>
          </div>
        `;
      }

      case 'decorations': {
        return `
          <div class="cc-icon-grid cols-4">
            ${ORNAMENT_CARDS.map(
              (c) => `
              <button type="button" class="cc-icon-tile ${snap.activeOrnamentKind === c.id && snap.activeTool === 'ornament' ? 'active' : ''}" data-pick-orn="${c.id}">
                <span class="tile-ico">${svgIcon(c.icon, 17)}</span>
                <span class="tile-lbl">${c.name}</span>
              </button>
            `
            ).join('')}
          </div>
        `;
      }

      case 'calendar': {
        const sleeps = getSleepsUntilChristmas();
        const openedCount = snap.calendar.openedDoors.length;
        return `
          <div class="cc-card">
            <div class="cc-section-head compact">
              <span class="cc-badge-pill">已开 ${openedCount}/25</span>
              <span class="cc-badge-pill">距圣诞 ${sleeps} 天</span>
            </div>
            <div class="cc-btn-row" style="margin-top:8px">
              <button type="button" class="cc-btn primary" data-cal-toggle="${snap.calendar.placed ? '0' : '1'}">
                ${snap.calendar.placed ? `${svgIcon('hide', 13)}<span>收起</span>` : `${svgIcon('pin', 13)}<span>挂上</span>`}
              </button>
              <button type="button" class="cc-btn" data-pick-tool="calendar">${svgIcon('hand', 13)}<span>移位</span></button>
              <button type="button" class="tb-pill" data-cal-reset="1">${svgIcon('reset', 12)}<span>重置</span></button>
              <label class="cc-switch-chip" style="margin-left:auto">
                <span class="cc-lbl-ico">${svgIcon('unlock', 12)}全解锁</span>
                <input type="checkbox" data-cal-unlock-all="1" ${snap.calendar.previewUnlockAll ? 'checked' : ''} />
              </label>
            </div>
          </div>
        `;
      }

      case 'eraser': {
        return `
          <div class="cc-card">
            <div class="cc-btn-row">
              <button type="button" class="cc-btn primary" data-pick-tool="eraser">${svgIcon('eraser', 13)}<span>点选移除</span></button>
            </div>
          </div>
        `;
      }
    }
  }

  private bindStaticPanelInteractions(): void {
    // 统一在面板根部做事件代理，局部刷新 body 时无需重复绑定、零内存泄漏
    this.panelEl.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'range') {
        this.activeRangeDragging = true;
      }
    });

    const releaseRangeDrag = () => {
      if (this.activeRangeDragging) {
        this.activeRangeDragging = false;
      }
    };
    window.addEventListener('pointerup', releaseRangeDrag);
    window.addEventListener('pointercancel', releaseRangeDrag);

    this.panelEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = e.target as HTMLElement;
      const snap = this.snapshot;

      // 关闭控制中心
      if (target.closest('[data-close-cc]')) {
        if (!this.standalonePanelMode) {
          this.setOpen(false);
        }
        this.cb.onRequestClose();
        if (this.standalonePanelMode) {
          window.chrome?.webview?.postMessage({ type: 'closeControlPanel' });
        }
        return;
      }

      // 切换置顶图钉（仅独立原生浮窗模式可见）
      if (target.closest('[data-pin-panel]')) {
        const nextPin = !this.panelTopMost;
        this.setPanelTopMost(nextPin);
        if (this.cb.onTogglePanelTopMost) {
          this.cb.onTogglePanelTopMost(nextPin);
        } else {
          window.chrome?.webview?.postMessage({ type: 'togglePanelTopMost', topMost: nextPin });
        }
        return;
      }

      // 切换单层 3 栏主导航
      const navBtn = target.closest<HTMLElement>('[data-tab]');
      if (navBtn?.dataset.tab) {
        this.activeTab = navBtn.dataset.tab as ControlCenterTab;
        const card = tabToDecorCard(this.activeTab);
        if (card) this.activeDecorCard = card;
        if (snap) this.renderDynamicContent(snap, true);
        return;
      }

      // 切换「放置装饰」内就地工具卡片（点击点选移除卡片时直接进入移除工具！）
      const decorBtn = target.closest<HTMLElement>('[data-decor-card]');
      if (decorBtn?.dataset.decorCard) {
        const card = decorBtn.dataset.decorCard as DecorSubCard;
        this.activeDecorCard = card;
        if (card === 'eraser') {
          if (!this.standalonePanelMode) {
            this.setOpen(false);
          }
          this.cb.onSelectTool('eraser', true);
          return;
        }
        if (snap) this.renderDynamicContent(snap, false);
        return;
      }

      // 快捷清理条与底部快捷按钮
      if (target.closest('[data-toggle-snow]')) {
        this.cb.onToggleSnowing();
        return;
      }
      if (target.closest('[data-clear-snow]')) {
        this.cb.onClearSnow();
        return;
      }
      if (target.closest('[data-clear-snowmen]')) {
        if (this.cb.onClearSnowmen) {
          this.cb.onClearSnowmen();
        } else {
          this.cb.onClearDecorations();
        }
        return;
      }
      if (target.closest('[data-clear-deco-only]')) {
        if (this.cb.onClearDecorationsOnly) {
          this.cb.onClearDecorationsOnly();
        } else {
          this.cb.onClearDecorations();
        }
        return;
      }
      if (target.closest('[data-reset-pure]')) {
        if (this.cb.onResetPureDesktop) {
          this.cb.onResetPureDesktop();
        } else {
          this.cb.onClearSnow();
          this.cb.onClearDecorations();
        }
        return;
      }
      const cmdBtn = target.closest<HTMLElement>('[data-cmd]');
      if (cmdBtn?.dataset.cmd === 'plow') {
        this.cb.onSummonPlow();
        return;
      }
      if (cmdBtn?.dataset.cmd === 'firework') {
        this.cb.onLaunchFireworks();
        return;
      }
      if (cmdBtn?.dataset.cmd === 'sleigh') {
        this.cb.onSummonSleigh();
        return;
      }

      if (!snap) return;

      // 7 项冬夜场景音效单项试听按钮
      const previewSoundBtn = target.closest<HTMLElement>('[data-preview-sound-channel]');
      if (previewSoundBtn?.dataset.previewSoundChannel) {
        this.cb.onPreviewSoundChannel?.(previewSoundBtn.dataset.previewSoundChannel as SoundChannelKey);
        return;
      }

      // 圣诞伙伴团数量增减（-/- +）
      const compStepBtn = target.closest<HTMLButtonElement>('[data-comp-step]');
      if (compStepBtn?.dataset.compStep && compStepBtn.dataset.compDelta && !compStepBtn.disabled) {
        const kind = compStepBtn.dataset.compStep as CompanionKind;
        const delta = Number(compStepBtn.dataset.compDelta);
        if (delta === 1 || delta === -1) {
          this.cb.onCompanionAdjustCount?.(kind, delta);
        }
        return;
      }

      // 软件窗口圣诞彩条风格选择
      const winDecorBtn = target.closest<HTMLElement>('[data-win-decor-style]');
      if (winDecorBtn?.dataset.winDecorStyle) {
        this.cb.onPatchSettings({
          windowDecorEnabled: true,
          windowDecorStyle: winDecorBtn.dataset.winDecorStyle as WindowDecorStyle,
        });
        return;
      }

      // 选择画布交互工具并收起面板
      const toolBtn = target.closest<HTMLElement>('[data-pick-tool]');
      if (toolBtn?.dataset.pickTool) {
        const tool = toolBtn.dataset.pickTool as InteractionTool;
        if (!this.standalonePanelMode) {
          this.setOpen(false);
        }
        this.cb.onSelectTool(tool, true);
        return;
      }

      // 倒数日历操作
      const calToggle = target.closest<HTMLElement>('[data-cal-toggle]');
      if (calToggle?.dataset.calToggle !== undefined) {
        this.cb.onToggleCalendarPlaced(calToggle.dataset.calToggle === '1');
        return;
      }
      if (target.closest('[data-cal-reset]')) {
        this.cb.onResetCalendarDoors();
        return;
      }

      // 圣诞彩灯选项
      const lightStyleEl = target.closest<HTMLElement>('[data-light-style]');
      if (lightStyleEl?.dataset.lightStyle) {
        const s = snap.settings;
        this.cb.onSelectLightOptions(
          lightStyleEl.dataset.lightStyle as LightBulbStyle,
          s.activeLightPalette,
          s.activeLightCustomColor,
          s.activeLightAnimMode,
          true
        );
        return;
      }
      const lightPalEl = target.closest<HTMLElement>('[data-light-palette]');
      if (lightPalEl?.dataset.lightPalette) {
        const s = snap.settings;
        this.cb.onSelectLightOptions(
          s.activeLightStyle,
          lightPalEl.dataset.lightPalette as LightColorPalette,
          s.activeLightCustomColor,
          s.activeLightAnimMode,
          true
        );
        return;
      }
      const lightAnimEl = target.closest<HTMLElement>('[data-light-anim]');
      if (lightAnimEl?.dataset.lightAnim) {
        const s = snap.settings;
        this.cb.onSelectLightOptions(
          s.activeLightStyle,
          s.activeLightPalette,
          s.activeLightCustomColor,
          lightAnimEl.dataset.lightAnim as LightAnimationMode,
          true
        );
        return;
      }
      if (target.closest('[data-add-top-lights]')) {
        this.cb.onAddTopSwagLights();
        return;
      }
      if (target.closest('[data-string-windows]')) {
        this.cb.onStringAllWindows();
        return;
      }

      // 逐球雪人操作
      const singleBallEl = target.closest<HTMLElement>('[data-single-ball]');
      if (singleBallEl?.dataset.singleBall && singleBallEl.dataset.ballTarget) {
        this.cb.onPlaceSingleSnowball(
          singleBallEl.dataset.singleBall as 'lg' | 'md' | 'sm',
          singleBallEl.dataset.ballTarget as 'ground' | 'window' | 'stack-next'
        );
        return;
      }
      if (target.closest('[data-finish-2ball]')) {
        this.cb.onFinishTwoBallSnowman();
        return;
      }
      const plowIntBtn = target.closest<HTMLElement>('[data-plow-interval]');
      if (plowIntBtn?.dataset.plowInterval) {
        this.cb.onPatchSettings({ plowIntervalSec: Number(plowIntBtn.dataset.plowInterval) });
        return;
      }
      if (target.closest('[data-reopen-mock-wins]')) {
        this.cb.onReopenMockWindows();
        return;
      }
      if (snap.selectedSnowman) {
        const sid = snap.selectedSnowman.id;
        if (target.dataset.smHat) {
          this.cb.onUpdateSnowman(sid, { hat: target.dataset.smHat as SnowmanHat });
          return;
        }
        if (target.dataset.smScarf) {
          this.cb.onUpdateSnowman(sid, { scarfColor: target.dataset.smScarf });
          return;
        }
        if (target.dataset.smExp) {
          this.cb.onUpdateSnowman(sid, { expression: target.dataset.smExp as SnowmanExpression });
          return;
        }
        if (target.dataset.smProp) {
          this.cb.onUpdateSnowman(sid, { prop: target.dataset.smProp as SnowmanProp });
          return;
        }
      }
      const delSm = target.closest<HTMLElement>('[data-sm-del]');
      if (delSm?.dataset.smDel) {
        this.cb.onDeleteSnowman(delSm.dataset.smDel);
        return;
      }

      // 圣诞树操作
      const addTree = target.closest<HTMLElement>('[data-add-tree]');
      if (addTree?.dataset.addTree) {
        this.cb.onAddTree(addTree.dataset.addTree as TreeScalePreset);
        return;
      }
      const delTree = target.closest<HTMLElement>('[data-del-tree]');
      if (delTree?.dataset.delTree) {
        this.cb.onDeleteTree(delTree.dataset.delTree);
        return;
      }
      if (snap.selectedTree) {
        const tid = snap.selectedTree.id;
        if (target.dataset.treeScale) {
          this.cb.onUpdateTree(tid, { scale: target.dataset.treeScale as TreeScalePreset });
          return;
        }
        if (target.dataset.treeMode) {
          this.cb.onUpdateTree(tid, { lightMode: target.dataset.treeMode as TreeLightMode });
          return;
        }
      }

      // 节日挂饰选择
      const ornBtn = target.closest<HTMLElement>('[data-pick-orn]');
      if (ornBtn?.dataset.pickOrn) {
        this.cb.onSelectOrnament(ornBtn.dataset.pickOrn as OrnamentKind);
        if (!this.standalonePanelMode) {
          this.setOpen(false);
        }
        this.cb.onSelectTool('ornament', true);
        return;
      }

      // 屏保、运行模式与多屏模式
      const runModeBtn = target.closest<HTMLElement>('[data-run-mode]');
      if (runModeBtn?.dataset.runMode) {
        this.cb.onSwitchRunMode(runModeBtn.dataset.runMode as RunMode);
        return;
      }
      const multiMonBtn = target.closest<HTMLElement>('[data-multi-monitor]');
      if (multiMonBtn?.dataset.multiMonitor) {
        const mode = multiMonBtn.dataset.multiMonitor as MultiMonitorMode;
        if (this.cb.onSwitchMultiMonitorMode) {
          this.cb.onSwitchMultiMonitorMode(mode);
        } else {
          this.cb.onPatchSettings({ multiMonitorMode: mode });
          window.chrome?.webview?.postMessage({ type: 'setMultiMonitorMode', mode });
        }
        return;
      }
      const idleMinBtn = target.closest<HTMLElement>('[data-idle-min]');
      if (idleMinBtn?.dataset.idleMin) {
        this.cb.onPatchSettings({ idleMinutes: Number(idleMinBtn.dataset.idleMin) });
        return;
      }
      const fpsBtn = target.closest<HTMLElement>('[data-fps]');
      if (fpsBtn?.dataset.fps) {
        this.cb.onPatchSettings({ targetFps: Number(fpsBtn.dataset.fps) === 30 ? 30 : 60 });
        return;
      }
      if (target.closest('[data-preview-saver]')) {
        this.cb.onPreviewScreenSaver();
        return;
      }

      // 预设与清空
      if (target.closest('[data-apply-preset]')) {
        this.cb.onApplyPreset();
        return;
      }
      if (target.closest('[data-clear-deco]')) {
        this.cb.onClearDecorations();
        return;
      }

      // 设为 Windows 系统壁纸
      const sysWpBtn = target.closest<HTMLElement>('[data-set-sys-wp]');
      if (sysWpBtn?.dataset.setSysWp && sysWpBtn.dataset.wpPath) {
        this.cb.onSetSystemWallpaper(sysWpBtn.dataset.setSysWp, sysWpBtn.dataset.wpPath);
        return;
      }

      // 切换壁纸卡片
      const wpCard = target.closest<HTMLElement>('[data-wp-id]');
      if (wpCard?.dataset.wpId) {
        this.cb.onPatchSettings({ wallpaperId: wpCard.dataset.wpId });
      }
    });

    this.panelEl.addEventListener('input', (e) => {
      const input = e.target as HTMLInputElement;
      const snap = this.snapshot;
      if (!snap) return;
      if (input.dataset.range) {
        const key = input.dataset.range as keyof WallpaperSettings;
        const val = Number(input.value);
        this.cb.onPatchSettings({ [key]: val } as Partial<WallpaperSettings>);
        if (key === 'masterVolume') {
          const pct = Math.round(Math.max(0, Math.min(1, val)) * 100);
          input.style.setProperty('--vol-pct', `${pct}%`);
          const volVal = input.parentElement?.querySelector('.cc-sound-vol-val');
          if (volVal) {
            volVal.textContent = `${pct}%`;
          }
        }
        const b = input.previousElementSibling?.querySelector('b');
        if (b) {
          if (key === 'masterVolume') b.textContent = `${Math.round(val * 100)}%`;
          else if (key === 'windStrength') b.textContent = `${val}`;
          else if (key === 'plowSpeed') b.textContent = `${Math.round(val)}% (${(val / 100).toFixed(1)}×)`;
          else b.textContent = `${val}%`;
        }
      } else if (input.dataset.lightCustomColor) {
        const s = snap.settings;
        this.cb.onSelectLightOptions(s.activeLightStyle, 'custom', input.value, s.activeLightAnimMode, true);
      }
    });

    this.panelEl.addEventListener('change', (e) => {
      this.activeRangeDragging = false;
      const input = e.target as HTMLInputElement;
      const snap = this.snapshot;
      if (!snap) return;
      if (input.dataset.soundChannel) {
        const key = input.dataset.soundChannel as SoundChannelKey;
        if (this.cb.onToggleSoundChannel) {
          this.cb.onToggleSoundChannel(key, input.checked);
        } else {
          this.cb.onPatchSettings({
            soundChannels: { ...DEFAULT_SOUND_CHANNELS, ...(snap.settings.soundChannels ?? {}), [key]: input.checked },
          });
        }
      } else if (input.dataset.companionToggle) {
        if (this.cb.onCompanionSetEnabled) {
          this.cb.onCompanionSetEnabled(input.checked);
        } else {
          this.cb.onPatchSettings({ companionEnabled: input.checked });
        }
      } else if (input.dataset.check) {
        const key = input.dataset.check as keyof WallpaperSettings;
        this.cb.onPatchSettings({ [key]: input.checked } as Partial<WallpaperSettings>);
      } else if (input.dataset.calUnlockAll) {
        this.cb.onToggleCalendarPreviewUnlock(input.checked);
      } else if (input.dataset.treeFlag && snap.selectedTree) {
        const flag = input.dataset.treeFlag as keyof ChristmasTreeData;
        this.cb.onUpdateTree(snap.selectedTree.id, { [flag]: input.checked } as Partial<ChristmasTreeData>);
      }
    });
  }
}
