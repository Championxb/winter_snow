/**
 * 圣诞桌面伴侣 · Deck the Desktop（WinterGlow 复刻升级版）核心共享类型定义
 * 参考 https://www.cognitivedistortion.com/screensavers/christmas
 * 支持：透明置顶穿透伴侣模式 / 底层动态壁纸模式 / 空闲屏保模式 / 浏览器预览模式
 */

export type HostEnvironment = 'webview2' | 'wallpaper-engine' | 'lively' | 'browser';

/** 运行层模式：overlay = 透明置顶覆盖在真实软件窗口上（Deck the Desktop 模式）；wallpaper = 嵌入桌面底层 WorkerW */
export type RunMode = 'overlay' | 'wallpaper';

/** 多显示器支持模式：all = 所有屏幕独立渲染与交互；primary = 仅主屏 */
export type MultiMonitorMode = 'all' | 'primary';

/** 多屏联动拓扑布局信息（由宿主按空间顺序编号并下发） */
export interface MonitorLayoutInfo {
  index: number;
  count: number;
  isPrimary: boolean;
  screenBounds: { x: number; y: number; width: number; height: number };
  virtualBounds: { x: number; y: number; width: number; height: number };
}

/** 跨屏全局同步鼠标位置（nx, ny ∈ [-1, 1]，基于整个虚拟桌面归一化） */
export interface GlobalMousePayload {
  nx: number;
  ny: number;
  physX: number;
  physY: number;
}

/** 跨屏实体接力载荷（铲雪车 / 驯鹿雪橇 / 流星无缝飞越相邻屏幕） */
export interface CrossScreenRelayPayload {
  kind: 'snowplow' | 'sleigh' | 'shootingStar';
  fromIndex: number;
  direction: 1 | -1;
  yRatio?: number;
  speed?: number;
}

/** 快捷清理中心实时分类计数 */
export interface CleanupCounts {
  snowmen: number;
  looseSnowballs: number;
  branches: number;
  trees: number;
  garlands: number;
  ornaments: number;
  calendarPlaced: boolean;
  decorationsTotal: number;
  snowmenTotal: number;
}

export type TreeLightMode = 'warm' | 'festive' | 'aurora' | 'twinkle';

/** Deck the Desktop 5 种圣诞彩灯样式 */
export type LightBulbStyle =
  | 'c9-vintage'    // 经典复古 C9 彩色大灯泡
  | 'fairy-mini'    // 璀璨仙女细灯串
  | 'icicle-drops'  // 冰柱垂帘灯串
  | 'pine-garland'  // 松枝暖光彩灯带
  | 'globe-bistro'; // 暖白圆球灯串

/** 彩灯配色方案 */
export type LightColorPalette =
  | 'classic-multi' // 经典红黄蓝绿缤纷
  | 'warm-white'    // 暖白金
  | 'ice-blue'      // 冰雪蓝白
  | 'candy-red'     // 圣诞红白糖果
  | 'pastel-dream'  // 梦幻马卡龙
  | 'custom';       // 自定义主色

/** 彩灯动画效果 */
export type LightAnimationMode = 'glow' | 'twinkle' | 'chase' | 'wave';

/** 直接作用于软件窗口的圣诞彩条与灯串风格 */
export type WindowDecorStyle = 'pine-garland' | 'gold-tinsel' | 'fairy-lights' | 'festive-mix';

/** 兼容旧版彩条样式并映射到新版 5 种灯串 + 三角旗/拉花 */
export type GarlandStyle =
  | LightBulbStyle
  | 'pine-lights'
  | 'flags'
  | 'gold-tinsel';

export type InteractionTool =
  | 'ambient'   // 漫游互动（点日历门、吹雪、拨铃铛、拖拽模拟窗口、晃动清雪）
  | 'snowman'   // 逐球堆雪人（地面或真实窗口雪顶）
  | 'lights'    // 拖拽拉彩灯串（支持 5 种灯型、磁吸窗口/屏幕顶边）
  | 'tree'      // 摆放/移动可装扮圣诞树
  | 'ornament'  // 放置节日挂饰（花环/圣诞袜/丝带铃铛/礼物盒/彩球/拐杖糖）
  | 'calendar'  // 放置/移动 25 天木屋倒数日历
  | 'eraser';   // 点击移除单个装扮

export type OrnamentKind =
  | 'wreath'    // 圣诞花环（可贴窗口右上角或任意位置）
  | 'stocking'  // 圣诞袜（可沿窗口底边挂置）
  | 'bell'      // 红丝带金色双铃铛（物理钟摆可摇响）
  | 'bauble'    // 圣诞彩球
  | 'cane'      // 糖果拐杖
  | 'present'   // 圣诞礼物盒
  | 'star'      // 冰晶雪花星
  | 'sock';     // 兼容旧版命名，等价于 stocking

export type SnowmanHat = 'santa' | 'tophat' | 'green-tophat' | 'beanie' | 'earmuffs' | 'none';

export type SnowmanExpression = 'smile' | 'wink' | 'joy' | 'curious' | 'shy';

export type SnowmanProp = 'broom' | 'cane' | 'lantern' | 'none';

/** 雪人个性化体型基因 */
export type SnowmanBodyType = 'pear' | 'tall' | 'chubby-mini' | 'tilted-playful';

/** 雪人围巾花纹样式 */
export type SnowmanScarfStyle = 'plaid' | 'stripe' | 'fluffy';

/** 雪人胸口纽扣材质 */
export type SnowmanButtonStyle = 'coal' | 'pinecone' | 'wood';

/** 雪人左右手臂树枝样式（支持捡取飘落树枝亲手逐只装配！） */
export type SnowmanArmStyle = 'none' | 'twig' | 'pine-berry' | 'forked';

export type TreeScalePreset = 'sm' | 'md' | 'lg';

/** 屏幕任务栏安全区边距（CSS 逻辑像素，确保底部雪地与交互胶囊不被任务栏遮挡） */
export interface WorkAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** 桌面文件图标或软件窗口的物理阻拦矩形（CSS 逻辑像素坐标） */
export interface ObstacleRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: 'icon' | 'window' | 'mock-icon' | 'mock-window';
  label?: string;
  zIndex?: number;
  /** 窗口/图标实时速度（px/s，由宿主或前端物理运动学计算） */
  vx?: number;
  vy?: number;
  /** 是否为当前前台活动窗口 */
  isForeground?: boolean;
  /** 是否为最大化/贴顶全工作区窗口（保留顶边彩条、角饰与雪檐绘制） */
  isMaximized?: boolean;
}

/** 堆叠的雪人持久化数据（支持 2/3 球与停靠在软件窗口雪顶上！） */
export interface SnowmanData {
  id: string;
  /** 相对画面宽度比例 [0, 1]，确保多屏/缩放自适应 */
  xRatio: number;
  baseRadius: number;
  midRadius?: number;
  headRadius: number;
  /** 雪球层数（默认 3 球，复刻 Deck the Desktop 经典三球雪人） */
  balls?: 2 | 3;
  hat: SnowmanHat;
  scarfColor: string;
  expression: SnowmanExpression;
  prop: SnowmanProp;
  /** 停靠位置：底部雪堆或某个真实软件窗口顶边雪堆 */
  anchorMode?: 'ground' | 'window';
  obstacleId?: string;
  /** 在目标窗口宽度上的相对位置 [0.1, 0.9] */
  windowXRatio?: number;
  /** 每层雪球自然水平微偏移（体现手工逐球堆叠的不规则趣味感） */
  midOffsetX?: number;
  headOffsetX?: number;
  /** 左右手臂树枝样式（支持拖拽飘落树枝亲手装上！） */
  leftArm?: SnowmanArmStyle;
  rightArm?: SnowmanArmStyle;
  /** 程序化个性外观种子与基因参数（打破克隆一致性，持久化保存） */
  dnaSeed?: number;
  bodyType?: SnowmanBodyType;
  scarfStyle?: SnowmanScarfStyle;
  buttonStyle?: SnowmanButtonStyle;
  scaleFactor?: number;
  tiltAngle?: number;
  /** 单只雪人原地不走动锁定（true = 留在原地站立不自主走动） */
  stationary?: boolean;
}

/** 可拖拽摆放、可自由装扮的独立圣诞树数据 */
export interface ChristmasTreeData {
  id: string;
  xRatio: number;
  scale: TreeScalePreset;
  lightMode: TreeLightMode;
  showOrnaments: boolean;
  showBows: boolean;
  showCanes: boolean;
  showGingerbread: boolean;
  showBells: boolean;
  showPresents: boolean;
  showStar: boolean;
}

/** 25 天圣诞倒数日历（Advent Calendar）状态 */
export interface AdventCalendarData {
  placed: boolean;
  xRatio: number;
  yRatio: number;
  obstacleId?: string;
  offsetX?: number;
  offsetY?: number;
  /** 首次挂上日历的本地日期 YYYY-MM-DD */
  hungAtDate: string;
  /** 已经打开过的门编号（1~25），收起日历后依然永久记住 */
  openedDoors: number[];
  /** 体验解锁模式：允许在非 12 月立即打开全部 25 扇门体验掉落惊喜 */
  previewUnlockAll: boolean;
}

/** 彩灯/彩条或挂饰的挂载锚点引用 */
export interface AnchorRef {
  type: 'free' | 'obstacle' | 'tree' | 'house' | 'top-edge';
  /** 若附着在窗口/桌面图标上，记录其 ID 以便随窗口实时移动 */
  obstacleId?: string;
  /** 相对目标矩形左上角的偏移 */
  offsetX?: number;
  offsetY?: number;
  /** 相对目标矩形宽/高的比例偏移（窗口缩放时自动对齐） */
  relX?: number;
  relY?: number;
  /** 兜底的相对画面比例坐标 */
  xRatio: number;
  yRatio: number;
}

/** 物理悬链线圣诞彩灯/彩条数据 */
export interface GarlandData {
  id: string;
  style: GarlandStyle;
  palette?: LightColorPalette;
  customColor?: string;
  animMode?: LightAnimationMode;
  start: AnchorRef;
  end: AnchorRef;
  /** 垂坠松弛系数（越大垂得越深，通常 0.04 ~ 0.35） */
  slack: number;
  /** 若挂在窗口顶部自动铺满，记录窗口 ID */
  attachedWindowId?: string;
}

/** 物理可悬挂锚点类型（严禁凭空悬浮） */
export type OrnamentAnchorKind =
  | 'window-edge'
  | 'window-corner'
  | 'tree-bough'
  | 'garland-rope'
  | 'eave';

/** 物理可悬挂锚点（软件窗口顶框/窗角、圣诞树枝梢、彩灯绳弧线或屋檐挂钩） */
export interface OrnamentAnchor {
  id: string;
  kind: OrnamentAnchorKind;
  x: number;
  y: number;
  label?: string;
  obstacleId?: string;
  garlandId?: string;
  garlandT?: number;
  offsetX?: number;
  offsetY?: number;
  relX?: number;
  relY?: number;
  refType?: AnchorRef['type'];
}

/** 挂饰物理状态：悬挂中 / 重力自由落体 / 落地半陷雪堆 */
export type OrnamentPhysicsState = 'hanging' | 'falling' | 'grounded';

/** 钟摆物理/窗贴挂饰（花环/圣诞袜/丝带双铃铛/彩球/拐杖糖/礼物盒/冰晶星） */
export interface OrnamentData {
  id: string;
  kind: OrnamentKind;
  color: string;
  anchor: AnchorRef;
  /** 若挂在某条彩灯串上，则实时跟随该灯串对应比例位置 */
  garlandId?: string;
  garlandT?: number;
  scale?: number;
  /** 若附着在某个软件窗口上，记录窗口 ID（窗口关闭或剧烈晃动时自动脱钩坠落） */
  attachedWindowId?: string;
  /** 单摆挂绳长度（px） */
  ropeLen?: number;
}

/** 6 位自主 AI 圣诞伙伴类型 */
export type CompanionKind =
  | 'snowman'
  | 'penguin'
  | 'reindeer'
  | 'polar-bear'
  | 'elf'
  | 'gingerbread';

/** 6 类圣诞伙伴数量配置（每类 0~5） */
export type CompanionCounts = Record<CompanionKind, number>;

/** 7 项场景感知冬夜音效独立分项开关标识 */
export type SoundChannelKey =
  | 'wind'
  | 'bells'
  | 'treeRustle'
  | 'sleighReindeer'
  | 'snowCrunch'
  | 'snowballThrow'
  | 'festiveEvents';

/** 7 项场景音效独立开关状态 */
export type SoundChannelToggles = Record<SoundChannelKey, boolean>;

/** 默认 7 项场景音效开关（全部开启） */
export const DEFAULT_SOUND_CHANNELS: SoundChannelToggles = {
  wind: true,
  bells: true,
  treeRustle: true,
  sleighReindeer: true,
  snowCrunch: true,
  snowballThrow: true,
  festiveEvents: true,
};

/** @deprecated 背景八音盒音乐已取消，保留类型仅为向后兼容 */
export interface LocalMusicTrackMeta {
  id: string;
  title: string;
  subtitle?: string;
  src: string;
  fileName?: string;
}

/** @deprecated 背景八音盒音乐已取消，保留类型仅为向后兼容 */
export type MusicTrackSource = 'builtin' | 'local';

/** @deprecated 背景八音盒音乐已取消，保留类型仅为向后兼容 */
export interface MusicTrackInfo {
  id: string;
  title: string;
  subtitle: string;
  source: MusicTrackSource;
  src?: string;
  fileName?: string;
}

/** @deprecated 背景八音盒音乐已取消，保留类型仅为向后兼容 */
export interface MusicBoxState {
  playing: boolean;
  currentTrackId: string;
  shuffle: boolean;
  musicVolume: number;
  tracks: MusicTrackInfo[];
  lastError?: string | null;
}

/** 控制中心侧边栏选项卡 */
export type ControlCenterTab =
  | 'snowfall'
  | 'piling'
  | 'screensaver'
  | 'lights'
  | 'snowmen'
  | 'tree'
  | 'decorations'
  | 'calendar'
  | 'my-decorations'
  | 'wallpapers';

/** 完整可调参数 */
export interface WallpaperSettings {
  /** 是否正在下雪（对应侧边栏底部「开始下雪 / 暂停下雪」主按钮） */
  snowing: boolean;
  /** 运行模式：overlay = 透明覆盖在真实窗口上；wallpaper = 桌面底层壁纸 */
  runMode: RunMode;
  /** 多显示器显示模式：all = 所有屏幕独立显示；primary = 仅主屏 */
  multiMonitorMode?: MultiMonitorMode;
  /** 当前壁纸 ID（'transparent' / 'winterglow-village' / 'aurora-lake' / 'cozy-window' / 'nordic-minimal' / 'procedural-*'） */
  wallpaperId: string;

  // --- 飘雪 (Snowfall) ---
  snowDensity: number;        // 30 ~ 220 (%)
  snowSize: number;           // 60 ~ 160 (%)
  multiDepthSnow: boolean;    // 远中近三层景深飘雪
  windStrength: number;       // -100 ~ 100
  mouseWindEnabled: boolean;  // 鼠标吹雪与星尘

  // --- 积雪与冰凌 (Piling Up) ---
  windowSnowEnabled: boolean;     // 真实软件窗口顶边积雪（Deck the Desktop 核心！）
  windowIciclesEnabled: boolean;  // 软件窗口底边/边缘晶莹冰凌
  iconSnowEnabled: boolean;       // 桌面文件图标积雪
  bottomSnowEnabled: boolean;     // 屏幕底部雪堆
  shakeToClearEnabled: boolean;   // 左右晃动窗口抖落积雪与冰凌
  autoPlow: boolean;              // 圣诞红迷你铲雪车定时自动除雪
  plowIntervalSec: number;        // 铲雪车定时巡航周期（秒，默认 35 秒）
  plowSpeed: number;              // 迷你铲雪车行进速度倍率（50 ~ 180 %，默认 100）

  // --- 屏保模式 (Screen Saver) ---
  idleScreenSaverEnabled: boolean; // 空闲自动启动屏保模式
  idleMinutes: number;             // 空闲触发分钟数（1 / 3 / 5 / 10 / 15）
  idleWallpaperId: string;         // 屏保激活时显示的冬季背景壁纸
  pauseOnFullscreen: boolean;      // 全屏游戏/视频自动暂停省电

  // --- 彩灯默认选项 ---
  activeLightStyle: LightBulbStyle;
  activeLightPalette: LightColorPalette;
  activeLightCustomColor: string;
  activeLightAnimMode: LightAnimationMode;
  autoWindowLights: boolean;       // 自动为可见软件窗口标题栏挂上彩灯
  windowDecorEnabled: boolean;            // 直接为软件窗口挂上物理悬链线圣诞彩条/微灯串
  windowDecorStyle: WindowDecorStyle;     // 软件窗口圣诞彩条风格
  windowCornerOrnamentsEnabled: boolean;  // 软件窗口边角铃铛/蝴蝶结/冬青浆果挂饰

  // --- 圣诞伙伴团 (Christmas Companions) ---
  companionEnabled: boolean;          // 自主 AI 圣诞伙伴总开关
  companionCounts: CompanionCounts;   // 6 位伙伴各自数量（0 ~ 5；snowman 默认 0，由手堆活雪人直接融合承担）
  snowmanStationary: boolean;         // 全局雪人原地不走动开关（true = 全部雪人原地站立不自主走动）

  // --- 场景感知冬夜音效 (Scene-Aware Winter Audio) ---
  soundChannels: SoundChannelToggles; // 7 项独立场景音效开关（风声/铃铛/松树摇曳/麋鹿雪橇/雪碎冰裂/打雪仗/节日彩蛋）

  // --- 已停用的旧版背景音乐过渡兼容字段（默认空值，不播放背景音乐） ---
  musicTrackId?: string;
  musicShuffle?: boolean;
  musicVolume?: number;
  localMusicTracks: LocalMusicTrackMeta[];

  // --- 场景与视听 ---
  auroraIntensity: number;    // 0 ~ 100 (%)
  treeLightMode: TreeLightMode;
  houseLightsOn: boolean;
  showMockIcons: boolean;     // 浏览器预览下的模拟文件图标
  showMockWindows: boolean;   // 浏览器预览下的模拟可拖拽/可晃动软件窗口
  showCountdown: boolean;     // 极简右上角时钟
  showDockPill?: boolean;     // 右下角极简快捷条显示/隐藏（托盘可随时切换）
  soundEnabled: boolean;
  musicBoxEnabled: boolean;
  masterVolume: number;       // 0 ~ 1
  targetFps: 30 | 60;
  parallaxStrength: number;   // 0 ~ 150 (%)
}

/** 完整可持久化用户状态 */
export interface PersistedSceneState {
  version: number;
  settings: WallpaperSettings;
  snowmen: SnowmanData[];
  trees: ChristmasTreeData[];
  garlands: GarlandData[];
  ornaments: OrnamentData[];
  calendar: AdventCalendarData;
}

/** 获取今天的 YYYY-MM-DD */
export function getLocalDateString(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 默认配置（写实中世纪老城圣诞雪街动态光影实景 · 与顶层写实圣诞树/雪人/彩灯双向呼应） */
export const DEFAULT_SETTINGS: WallpaperSettings = {
  snowing: true,
  runMode: 'wallpaper',
  multiMonitorMode: 'all',
  wallpaperId: 'alpine-castle-square',

  snowDensity: 115,
  snowSize: 100,
  multiDepthSnow: true,
  windStrength: 16,
  mouseWindEnabled: true,

  windowSnowEnabled: true,
  windowIciclesEnabled: true,
  iconSnowEnabled: true,
  bottomSnowEnabled: true,
  shakeToClearEnabled: true,
  autoPlow: true,
  plowIntervalSec: 35,
  plowSpeed: 100,

  idleScreenSaverEnabled: false,
  idleMinutes: 3,
  idleWallpaperId: 'alpine-castle-square',
  pauseOnFullscreen: true,

  activeLightStyle: 'fairy-mini',
  activeLightPalette: 'warm-white',
  activeLightCustomColor: '#ffd166',
  activeLightAnimMode: 'twinkle',
  autoWindowLights: false,
  windowDecorEnabled: true,
  windowDecorStyle: 'pine-garland',
  windowCornerOrnamentsEnabled: true,

  companionEnabled: true,
  companionCounts: {
    snowman: 0,
    penguin: 1,
    reindeer: 1,
    'polar-bear': 1,
    elf: 1,
    gingerbread: 1,
  },
  snowmanStationary: false,

  soundChannels: { ...DEFAULT_SOUND_CHANNELS },
  localMusicTracks: [],

  auroraIntensity: 38,
  treeLightMode: 'warm',
  houseLightsOn: true,
  showMockIcons: false,
  showMockWindows: true,
  showCountdown: false,
  showDockPill: true,
  soundEnabled: true,
  musicBoxEnabled: false,
  masterVolume: 0.55,
  targetFps: 60,
  parallaxStrength: 95,
};

/** 宿主发往前端的消息联合类型 */
export type HostToWebMessage =
  | {
      type: 'init';
      screenId: string;
      editMode: boolean;
      runMode?: RunMode;
      state?: Partial<PersistedSceneState>;
      workAreaInsets?: WorkAreaInsets;
      standalonePanel?: boolean;
      panelTopMost?: boolean;
      windowFxOverlay?: boolean;
      hostFxOverlayActive?: boolean;
      monitorLayout?: MonitorLayoutInfo;
    }
  | { type: 'mouseMove'; x: number; y: number }
  | { type: 'mouseDown'; x: number; y: number; button: number }
  | { type: 'mouseUp'; x: number; y: number; button: number }
  | { type: 'mouseClick'; x: number; y: number; button: number }
  | { type: 'obstacles'; items: ObstacleRect[] }
  | { type: 'windowShake'; obstacleId: string; impulseX: number }
  | { type: 'workAreaInsets'; insets: WorkAreaInsets }
  | { type: 'monitorLayout'; layout: MonitorLayoutInfo }
  | { type: 'globalMouse'; mouse: GlobalMousePayload }
  | { type: 'crossScreenRelay'; relay: CrossScreenRelayPayload }
  | { type: 'hostFxOverlayActive'; active: boolean }
  | { type: 'trackedWindowCount'; count: number }
  | { type: 'panelSnapshot'; snapshot: unknown }
  | { type: 'panelAction'; action: string; payload?: unknown }
  | { type: 'panelState'; topMost: boolean; visible: boolean }
  | { type: 'dockPillVisibility'; visible: boolean }
  | { type: 'idleState'; active: boolean }
  | { type: 'editMode'; enabled: boolean; openControlCenter?: boolean; tab?: ControlCenterTab }
  | { type: 'visibility'; paused: boolean }
  | { type: 'settingsPatch'; patch: Partial<WallpaperSettings> }
  | { type: 'syncOverlayEntities'; snowmen?: SnowmanData[]; settings?: Partial<WallpaperSettings> }
  | { type: 'localAudioPicked'; tracks: LocalMusicTrackMeta[] }
  | {
      type: 'command';
      name:
        | 'summonPlow'
        | 'fireworksBurst'
        | 'summonSleigh'
        | 'openSettings'
        | 'openControlCenter'
        | 'toggleSnowing'
        | 'clearSnow'
        | 'previewScreenSaver'
        | 'applyPreset'
        | 'clearDecorations';
    };

/** 前端发往宿主的消息联合类型 */
export type WebToHostMessage =
  | { type: 'ready' }
  | { type: 'saveState'; state: PersistedSceneState }
  | { type: 'requestExitEditMode' }
  | { type: 'requestEnterEditMode'; openPanel?: boolean; tab?: ControlCenterTab }
  | { type: 'setPointerCapture'; active: boolean }
  | { type: 'setRunMode'; mode: RunMode }
  | { type: 'setMultiMonitorMode'; mode: MultiMonitorMode }
  | { type: 'setDockPillVisible'; visible: boolean }
  | { type: 'setIdleConfig'; enabled: boolean; minutes: number }
  | { type: 'setSystemWallpaper'; wallpaperId: string; relativePath: string }
  | { type: 'setInteractiveZones'; zones: Array<{ x: number; y: number; width: number; height: number }> }
  | { type: 'startPanelDrag' }
  | { type: 'togglePanelTopMost'; topMost?: boolean }
  | { type: 'closeControlPanel' }
  | { type: 'snapControlPanel'; anchor?: 'right' | 'center' }
  | { type: 'panelAction'; action: string; payload?: unknown }
  | { type: 'panelSnapshot'; snapshot: unknown }
  | { type: 'viewportMetrics'; cssWidth: number; cssHeight: number; dpr: number }
  | { type: 'crossScreenRelay'; relay: CrossScreenRelayPayload }
  | { type: 'pickLocalAudio' }
  | { type: 'deleteLocalAudio'; fileName: string }
  | { type: 'requestHostAction'; action: 'toggleAutoStart' | 'exportWebPack' | 'openConfigFolder' | 'previewScreenSaver' };
