import {
  SoundEngine,
  sanitizeSoundChannels,
  type SceneAmbientAudioContext,
  type SoundChannelKey,
} from '../audio/SoundEngine';
import type { HostBridge } from '../bridge/HostBridge';
import { AdventCalendarSystem } from '../systems/AdventCalendarSystem';
import { BackgroundRenderer } from '../systems/BackgroundRenderer';
import {
  ACTIVE_COMPANION_KINDS,
  ChristmasCompanionSystem,
  MAX_COMPANIONS_PER_KIND,
  sanitizeCompanionCounts,
  type UnifiedSnowmanBuildRequest,
} from '../systems/ChristmasCompanionSystem';
import { ChristmasTreeSystem } from '../systems/ChristmasTreeSystem';
import {
  FireworksAndSleigh,
  type GiftImpactEvent,
  type GiftImpactResult,
  type GiftOpenEvent,
  type GiftSurpriseKind,
} from '../systems/FireworksAndSleigh';
import { GarlandBellSystem } from '../systems/GarlandBellSystem';
import { SnowHeightmap } from '../systems/SnowHeightmap';
import { BRANCH_STYLE_LABEL, SnowmanSystem, type BranchStyle } from '../systems/SnowmanSystem';
import { SnowPhysicsSystem } from '../systems/SnowPhysicsSystem';
import { SnowplowSystem } from '../systems/SnowplowSystem';
import { StarTrailSystem } from '../systems/StarTrailSystem';
import { WindowDecorSystem } from '../systems/WindowDecorSystem';
import { isWindowObstacle, sortWindowsBackToFront } from '../utils/WindowOcclusion';
import {
  DEFAULT_SETTINGS,
  type CleanupCounts,
  type CompanionCounts,
  type CompanionKind,
  type CrossScreenRelayPayload,
  type HostToWebMessage,
  type InteractionTool,
  type MonitorLayoutInfo,
  type MultiMonitorMode,
  type ObstacleRect,
  type OrnamentKind,
  type PersistedSceneState,
  type RunMode,
  type TreeLightMode,
  type WallpaperSettings,
  type WorkAreaInsets,
} from '../types';
import {
  ControlCenter,
  type ControlCenterSnapshot,
  type EntityEditorActions,
} from '../ui/ControlCenter';
import {
  CURRENT_SCENE_STATE_VERSION,
  createWarmChristmasPreset,
  loadLocalState,
  normalizeState,
  PURE_GAME_STORAGE_KEY,
  saveLocalState,
} from './Persistence';
import { getWallpaperById } from './Wallpapers';

const TREE_MODES: TreeLightMode[] = ['festive', 'warm', 'aurora', 'twinkle'];
const GIFT_ORNAMENT_POOL: OrnamentKind[] = ['wreath', 'bell', 'cane', 'bauble', 'star', 'stocking'];
const GIFT_BRANCH_POOL: BranchStyle[] = ['twig', 'pine-berry', 'forked'];
const MAX_UNIFIED_SNOWMEN = 6;
const MAX_GIFT_TREES = 6;
const MAX_GIFT_COMPANION_PER_KIND = 3;

/**
 * Deck the Desktop（WinterGlow 复刻版）核心场景调度器
 * 协调：透明伴侣覆盖层 / 底层壁纸模式 / 空闲屏保、窗口积雪冰凌与晃动清雪、
 *       5 种风格圣诞彩灯、三球窗口雪人、独立圣诞树、25 天倒数日历与控制中心 UI
 */
export class SceneManager {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bridge: HostBridge;
  private sound = new SoundEngine();

  private width = window.innerWidth;
  private height = window.innerHeight;
  private dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
  private dpiMediaQuery: MediaQueryList | null = null;
  private onDpiChange = (): void => {
    this.resize();
    this.bindDpiChangeWatcher();
  };

  private settings: WallpaperSettings;
  private uiRoot: HTMLElement;
  private standalonePanel = false;
  private windowFxOverlay = false;
  private hostFxOverlayActive = false;
  private hostControlPanelOpen = false;
  private hostTrackedWindowCount: number | null = null;
  private monitorLayout: MonitorLayoutInfo | null = null;
  private globalMouseNormX = 0.5;
  private globalMouseNormY = 0.5;
  private hasGlobalMouse = false;
  private lastGlobalMouseAt = 0;
  private lastPlowActive = false;
  private lastPlowDir: 1 | -1 = 1;
  private lastPlowYRatio = 0.92;
  private lastSnowmenCount = 0;
  private directSnowballRolling = false;
  /** 右键编辑卡片「拖拽移动」单对象实时跟随状态（左键确认落地，Esc/右键无损还原） */
  private activeEntityDrag:
    | {
        kind: 'calendar';
        snapshot: ReturnType<AdventCalendarSystem['getPositionSnapshot']>;
      }
    | {
        kind: 'snowman';
        id: string;
        snapshot: NonNullable<ReturnType<SnowmanSystem['getSnowmanPosition']>>;
      }
    | {
        kind: 'loose-ball';
        id: string;
        snapshot: NonNullable<ReturnType<SnowmanSystem['getLooseStackPosition']>>;
      }
    | {
        kind: 'tree';
        id: string;
        origXRatio: number;
      }
    | {
        kind: 'ornament';
        id: string;
        snapshot: NonNullable<ReturnType<GarlandBellSystem['getOrnamentSnapshot']>>;
      }
    | {
        kind: 'garland';
        id: string;
        snapshot: NonNullable<ReturnType<GarlandBellSystem['getGarlandAnchorSnapshot']>>;
        lastX: number;
        lastY: number;
      }
    | null = null;
  private editMode = false;
  private paused = false;
  private idleActive = false;
  private idlePreviewActive = false;
  private currentTool: InteractionTool = 'ambient';

  private background: BackgroundRenderer;
  private heightmap: SnowHeightmap;
  private snow: SnowPhysicsSystem;
  private windowDecor: WindowDecorSystem;
  private plow: SnowplowSystem;
  private snowmen: SnowmanSystem;
  private companions: ChristmasCompanionSystem;
  private trees: ChristmasTreeSystem;
  private garlands: GarlandBellSystem;
  private calendar: AdventCalendarSystem;
  private fx: FireworksAndSleigh;
  private trail = new StarTrailSystem();
  private controlCenter: ControlCenter;

  /** 来自 Windows 原生宿主推送的真实桌面图标/软件窗口矩形 */
  private hostObstacles: ObstacleRect[] = [];
  /** 浏览器预览态按需开启的叠压演示软件窗口（默认空数组，保持初始桌面纯净；支持点选提顶 zIndex 与标题栏拖拽） */
  private previewMockWindows: ObstacleRect[] = [];
  private draggingPreviewWin: { id: string; offsetX: number; offsetY: number } | null = null;
  /** Windows 任务栏工作区安全留白（避免底雪与控制胶囊被遮挡） */
  private workAreaInsets: WorkAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };

  /** 鼠标状态追踪（统一兼容原生指针事件与宿主全局鼠标钩子） */
  private mouseX = 0;
  private mouseY = 0;
  private mouseVx = 0;
  private mouseVy = 0;
  private mouseActive = false;
  private lastMouseAt = 0;
  private pointerDown = false;
  private lastClickAt = 0;
  private lastChimeAt = 0;

  private rafId: number | null = null;
  private lastFrameAt = 0;
  private elapsedSec = 0;
  private saveTimer: number | null = null;
  private lastZonesHash = '';
  private zonesSyncAccum = 0;
  private lastPointerCaptureActive = false;
  private lastPanelSnapshotHash = '';

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement, bridge: HostBridge) {
    this.canvas = canvas;
    this.uiRoot = uiRoot;
    // 必须开启 alpha: true，以支持 Windows 透明覆盖层穿透显示真实软件窗口！
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) {
      throw new Error('无法初始化 2D Canvas 渲染上下文');
    }
    this.ctx = context;
    this.bridge = bridge;
    this.standalonePanel = bridge.isStandalonePanelMode();
    this.windowFxOverlay = bridge.isWindowFxOverlayMode();

    const initialState = loadLocalState();
    this.settings = initialState.settings;

    // WebView2 宿主下默认按写实老城圣诞雪街动态壁纸启动（用户可在控制中心随时一键切透明伴侣模式）
    if (bridge.isWebViewHost() && !window.localStorage.getItem(PURE_GAME_STORAGE_KEY)) {
      this.settings.runMode = 'wallpaper';
      this.settings.wallpaperId = DEFAULT_SETTINGS.wallpaperId;
    }

    if (!this.windowFxOverlay) {
      this.sound.setSettings(this.settings.soundEnabled, false, this.settings.masterVolume);
      this.sound.setChannelToggles(this.settings.soundChannels);
    }

    this.background = new BackgroundRenderer(this.width, this.height);
    this.heightmap = new SnowHeightmap(this.width, this.height);
    this.heightmap.setOverlayMode(this.windowFxOverlay || this.isTransparentOverlayActive());

    this.snow = new SnowPhysicsSystem(this.width, this.height);
    if (!this.windowFxOverlay && !this.standalonePanel) {
      this.snow.setSoundEngine(this.sound);
    }
    this.windowDecor = new WindowDecorSystem(this.width, this.height, {
      enabled: this.settings.windowDecorEnabled,
      style: this.settings.windowDecorStyle,
      cornerOrnamentsEnabled: this.settings.windowCornerOrnamentsEnabled,
    });
    this.plow = new SnowplowSystem(this.width, this.height);
    this.snowmen = new SnowmanSystem(this.width, this.height, initialState.snowmen);
    this.snowmen.setStationary(Boolean(this.settings.snowmanStationary));
    this.lastSnowmenCount = this.snowmen.getSnowmanCount();
    // 将窗口顶面积雪高度、雪厚、薄雪起球垫底、雪坡斜率与 40Hz 窗口运动学实时注入雪人物理引擎
    this.snowmen.setSurfaceProviders({
      getWindowSnowY: (id, x) => this.snow.getCapSurfaceY(id, x),
      getWindowSnowDepth: (id, x) => this.snow.getWindowSnowDepth(id, x),
      getWindowCapSlope: (id, x) => this.snow.getCapSlopeAt(id, x),
      getWindowKinematics: (id) => this.snow.getWindowKinematics(id),
      seedWindowSnow: (id, x, amount = 5) => this.snow.depositOnCap(id, x, amount),
    });
    this.companions = new ChristmasCompanionSystem(this.width, this.height, {
      enabled: this.settings.companionEnabled,
      counts: this.getCompanionCountsForEngine(),
    });
    this.companions.setSurfaceProviders({
      getWindowSnowY: (id, x) => this.snow.getCapSurfaceY(id, x),
      getWindowSnowDepth: (id, x) => this.snow.getWindowSnowDepth(id, x),
    });
    if (!this.windowFxOverlay && !this.standalonePanel) {
      this.companions.setOnBuildUnifiedSnowman((req) => this.handleCompanionBuildSnowman(req));
    }
    this.trees = new ChristmasTreeSystem(this.width, this.height, initialState.trees);
    this.garlands = new GarlandBellSystem(
      this.width,
      this.height,
      initialState.garlands,
      initialState.ornaments
    );
    this.garlands.setLightOptions(
      this.settings.activeLightStyle,
      this.settings.activeLightPalette,
      this.settings.activeLightCustomColor,
      this.settings.activeLightAnimMode
    );
    this.calendar = new AdventCalendarSystem(this.width, this.height, initialState.calendar);
    this.fx = new FireworksAndSleigh(this.width, this.height);

    // 窗口左右晃动清雪回调：同时震落站在该窗口雪顶上的小雪人、圣诞伙伴、窗上挂饰 + 播放雪碎音效！
    this.snow.setOnWindowShaken((obstacleId, impulseX) => {
      const obs = this.getEffectiveObstacles();
      const dropped = this.snowmen.handleWindowShaken(obstacleId, impulseX, obs, this.windowFxOverlay ? undefined : this.sound);
      const companionsDropped = this.companions.onWindowShake(obstacleId, impulseX);
      this.garlands.detachWindowOrnaments(obstacleId, impulseX);
      if (!this.windowFxOverlay) {
        this.sound.playSnowShatter(0.75);
        if (dropped > 0 || companionsDropped > 0) {
          this.controlCenter.showToast('👋 晃动窗口震落了积雪、冰凌，窗顶雪人与圣诞伙伴也安全落进底雪！');
          if (dropped > 0) this.scheduleSave();
        } else {
          this.controlCenter.showToast('❄️ 晃动窗口成功震落积雪与冰凌！', 1800);
        }
      }
    });

    // 软件窗口或文件资源管理器关闭时：顶面积雪化作雪块完整坠落汇入底雪，窗顶雪人/圣诞伙伴/雪球与窗上挂饰安全落下！
    this.snow.setOnWindowClosed((obstacleId, rect) => {
      const obs = this.getEffectiveObstacles();
      const dropped = this.snowmen.handleWindowShaken(obstacleId, 0, obs, this.windowFxOverlay ? undefined : this.sound, rect);
      const companionsDropped = this.companions.onWindowShake(obstacleId, 0);
      this.garlands.detachWindowOrnaments(obstacleId, 0);
      if (!this.windowFxOverlay) {
        this.sound.playSnowShatter(0.68);
        if (dropped > 0 || companionsDropped > 0) {
          this.controlCenter.showToast('❄️ 窗口已关闭：顶部积雪与窗顶伙伴一起安全落入底部雪地！');
          if (dropped > 0) this.scheduleSave();
        } else {
          this.controlCenter.showToast('❄️ 窗口已关闭：顶部积雪正整块落下汇入底部雪堆！', 2200);
        }
      }
    });

    this.controlCenter = new ControlCenter(uiRoot, bridge.isWebViewHost(), {
      onPatchSettings: (patch) =>
        this.forwardOrRun('patchSettings', patch, () => this.patchSettings(patch, true)),
      onToggleSnowing: () =>
        this.forwardOrRun('toggleSnowing', undefined, () => {
          this.patchSettings({ snowing: !this.settings.snowing }, true);
          this.controlCenter.showToast(this.settings.snowing ? '❄️ 开始下雪啦！' : '⏸ 已暂停飘雪');
        }),
      onClearSnow: () =>
        this.forwardOrRun('clearSnow', undefined, () => this.clearAllSnow()),
      onSelectTool: (tool, minimizePanel) =>
        this.forwardOrRun('selectTool', { tool, minimizePanel }, () => {
          this.currentTool = tool;
          if (minimizePanel) {
            this.controlCenter.setOpen(false);
          }
          this.updateCursor();
          this.syncInteractiveZones();
          this.refreshControlCenterSnapshot();
        }),
      onSelectLightOptions: (style, palette, customColor, animMode, applyExisting) =>
        this.forwardOrRun(
          'selectLightOptions',
          { style, palette, customColor, animMode, applyExisting },
          () => {
            if (applyExisting) {
              this.garlands.applyLightStyleToAll(style, palette, customColor, animMode);
            } else {
              this.garlands.setLightOptions(style, palette, customColor, animMode);
            }
            this.patchSettings(
              {
                activeLightStyle: style,
                activeLightPalette: palette,
                activeLightCustomColor: customColor,
                activeLightAnimMode: animMode,
              },
              true
            );
          }
        ),
      onAddTopSwagLights: () =>
        this.forwardOrRun('addTopSwagLights', undefined, () => {
          this.sound.unlock();
          this.garlands.addScreenTopSwagLights(this.getEffectiveObstacles(), this.sound);
          this.controlCenter.showToast('💡 已在屏幕顶边挂满垂坠圣诞彩灯！');
          this.scheduleSave();
          this.refreshControlCenterSnapshot();
        }),
      onStringAllWindows: () =>
        this.forwardOrRun('stringAllWindows', undefined, () => {
          this.sound.unlock();
          const added = this.garlands.stringAllWindows(this.getEffectiveObstacles(), this.sound);
          this.controlCenter.showToast(
            added > 0 ? `🪟 已为 ${added} 个软件窗口标题栏挂上物理彩灯！` : '当前可见窗口均已挂有彩灯（或暂无浮动窗口）'
          );
          this.scheduleSave();
          this.refreshControlCenterSnapshot();
        }),
      onPlaceSingleSnowball: (size, target) =>
        this.forwardOrRun('placeSingleSnowball', { size, target }, () => {
          this.sound.unlock();
          const res = this.snowmen.placeSingleBall(size, target, this.getEffectiveObstacles(), this.sound);
          if (res.action === 'completed-snowman') {
            this.controlCenter.showToast('⛄✨ 第 3 个雪球叠好，独一无二的雪人诞生啦！');
            this.scheduleSave();
          } else if (res.action === 'stacked-mid') {
            this.controlCenter.showToast('⛄ 第 2 个雪球躯干叠稳啦！再叠第 3 球成型（或点「2球成型」）');
          } else {
            this.controlCenter.showToast(
              target === 'window'
                ? '⚪ 已在窗口顶放好 1 个雪球，继续滚或拖下一个雪球叠上去吧！'
                : '⚪ 已在雪地放好 1 个雪球，继续放球或进入滚雪球模式逐层叠高！'
            );
          }
          this.syncInteractiveZones();
          this.refreshControlCenterSnapshot();
        }),
      onFinishTwoBallSnowman: () =>
        this.forwardOrRun('finishTwoBallSnowman', undefined, () => {
          this.sound.unlock();
          const sm = this.snowmen.finishTwoBallStack(undefined, this.sound);
          if (sm) {
            this.controlCenter.showToast('⛄✨ 矮胖可爱的 2 球雪人成型啦！点击可换装、拖动可换位置');
            this.scheduleSave();
            this.syncInteractiveZones();
            this.refreshControlCenterSnapshot();
          }
        }),
      onUpdateSnowman: (id, patch) =>
        this.forwardOrRun('updateSnowman', { id, patch }, () => {
          if (this.snowmen.updateStyle(id, patch)) {
            this.refreshSelectedSnowmanPopover();
            this.scheduleSave();
            this.refreshControlCenterSnapshot();
          }
        }),
      onDeleteSnowman: (id) =>
        this.forwardOrRun('deleteSnowman', { id }, () => {
          if (
            this.snowmen.removeSnowmanById(id, this.sound, (sx, sy) => {
              this.snow.spawnSnowBurst(sx, sy, 14, 0, -30);
            })
          ) {
            this.controlCenter.hideSnowmanPopover();
            this.controlCenter.showToast('⛄ 已温柔融化移除雪人', 1800);
            this.scheduleSave();
            this.syncInteractiveZones();
            this.refreshControlCenterSnapshot();
          }
        }),
      onAddTree: (scale) =>
        this.forwardOrRun('addTree', { scale }, () => {
          this.sound.unlock();
          const rx = this.pickSmartTreeXRatio();
          this.trees.addTree(rx, scale, { lightMode: this.settings.treeLightMode });
          this.sound.playGiftChime();
          this.controlCenter.showToast('🎄 已在雪街摆放一棵写实圣诞树！可勾选挂饰或拖拽移位');
          this.scheduleSave();
          this.refreshControlCenterSnapshot();
        }),
      onUpdateTree: (id, patch) =>
        this.forwardOrRun('updateTree', { id, patch }, () => {
          if (this.trees.updateTree(id, patch)) {
            this.sound.playToggleClick();
            this.scheduleSave();
            this.refreshControlCenterSnapshot();
          }
        }),
      onDeleteTree: (id) =>
        this.forwardOrRun('deleteTree', { id }, () => {
          if (this.trees.removeById(id)) {
            this.sound.playToggleClick();
            this.scheduleSave();
            this.refreshControlCenterSnapshot();
          }
        }),
      onSelectOrnament: (kind) =>
        this.forwardOrRun('selectOrnament', { kind }, () => {
          this.garlands.setActiveOrnament(kind);
          this.refreshControlCenterSnapshot();
        }),
      onToggleCalendarPlaced: (placed) =>
        this.forwardOrRun('toggleCalendarPlaced', { placed }, () => {
          this.sound.unlock();
          this.calendar.setPlaced(placed);
          this.sound.playToggleClick();
          this.controlCenter.showToast(placed ? '📅 倒数木屋日历已挂上桌面！点击发光门号开惊喜' : '📥 已收起日历（已打开的门号已记住）');
          this.scheduleSave();
          this.syncInteractiveZones();
          this.refreshControlCenterSnapshot();
        }),
      onToggleCalendarPreviewUnlock: (enabled) =>
        this.forwardOrRun('toggleCalendarPreviewUnlock', { enabled }, () => {
          this.calendar.setPreviewUnlockAll(enabled);
          this.scheduleSave();
          this.refreshControlCenterSnapshot();
          this.controlCenter.showToast(enabled ? '🎄 已开启体验模式：25 扇日历门均可点击打开！' : '📅 已恢复按真实日期逐日解锁模式');
        }),
      onResetCalendarDoors: () =>
        this.forwardOrRun('resetCalendarDoors', undefined, () => {
          this.calendar.resetOpenedDoors();
          this.sound.playToggleClick();
          this.scheduleSave();
          this.refreshControlCenterSnapshot();
          this.controlCenter.showToast('🔄 已重置倒数日历开门进度');
        }),
      onApplyPreset: () => this.forwardOrRun('applyPreset', undefined, () => this.applyPreset()),
      onClearDecorations: () => this.forwardOrRun('clearDecorations', undefined, () => this.clearDecorations()),
      onClearSnowmen: () => this.forwardOrRun('clearSnowmen', undefined, () => this.clearSnowmenOnly()),
      onClearDecorationsOnly: () =>
        this.forwardOrRun('clearDecorationsOnly', undefined, () => this.clearDecorationsOnly()),
      onResetPureDesktop: () => this.forwardOrRun('resetPureDesktop', undefined, () => this.resetPureDesktop()),
      onSwitchRunMode: (mode) => this.forwardOrRun('switchRunMode', { mode }, () => this.switchRunMode(mode)),
      onSwitchMultiMonitorMode: (mode) =>
        this.forwardOrRun('setMultiMonitorMode', { mode }, () => this.switchMultiMonitorMode(mode)),
      onToggleSoundChannel: (key, enabled) =>
        this.forwardOrRun('toggleSoundChannel', { key, enabled }, () => this.toggleSoundChannel(key, enabled)),
      onPreviewSoundChannel: (key) =>
        this.forwardOrRun('previewSoundChannel', { key }, () => this.previewSoundChannel(key)),
      onCompanionAdjustCount: (kind, delta) =>
        this.forwardOrRun('setCompanionCount', { kind, delta }, () => this.adjustCompanionCount(kind, delta)),
      onCompanionSetEnabled: (enabled) =>
        this.forwardOrRun('setCompanionEnabled', { enabled }, () =>
          this.patchSettings({ companionEnabled: enabled }, true)
        ),
      onSetSystemWallpaper: (wallpaperId, relativePath) =>
        this.forwardOrRun('setSystemWallpaper', { wallpaperId, relativePath }, () => {
          this.bridge.postToHost({ type: 'setSystemWallpaper', wallpaperId, relativePath });
          this.controlCenter.showToast('🖼️ 已将所选冬季壁纸设为 Windows 系统桌面壁纸！');
        }),
      onPreviewScreenSaver: () => this.forwardOrRun('previewScreenSaver', undefined, () => this.toggleScreenSaverPreview()),
      onSummonPlow: () =>
        this.forwardOrRun('summonPlow', undefined, () => {
          this.sound.unlock();
          this.plow.summon(this.sound);
          this.lastPlowActive = this.plow.isActive();
          this.refreshControlCenterSnapshot();
          this.controlCenter.showToast('🚜 圣诞红迷你铲雪车出动！');
        }),
      onLaunchFireworks: () =>
        this.forwardOrRun('launchFireworks', undefined, () => {
          this.sound.unlock();
          this.fx.launchBurstGroup(this.sound);
        }),
      onSummonSleigh: () =>
        this.forwardOrRun('summonSleigh', undefined, () => {
          this.sound.unlock();
          this.fx.summonSleigh(this.sound);
          this.controlCenter.showToast('🦌 圣诞老人驯鹿雪橇启程，点击飘落的发光礼盒有惊喜！');
        }),
      onRequestHostEditMode: (openPanel, tab) => {
        if (this.bridge.isWebViewHost()) {
          this.bridge.postToHost({ type: 'requestEnterEditMode', openPanel, tab });
        } else if (openPanel) {
          if (tab) this.controlCenter.setTab(tab);
          this.controlCenter.setOpen(true, this.buildSnapshot());
        }
      },
      onRequestClose: () => {
        if (this.standalonePanel) {
          this.bridge.closeControlPanel();
        } else if (this.bridge.isWebViewHost()) {
          this.setEditMode(false, true);
        }
      },
      onStartNativeDrag: () => {
        this.bridge.startPanelDrag();
      },
      onTogglePanelTopMost: (topMost) => {
        this.bridge.togglePanelTopMost(topMost);
      },
      onSnapPanel: (anchor) => {
        this.bridge.snapControlPanel(anchor);
      },
    });

    if (this.standalonePanel) {
      this.enterStandalonePanelMode(true);
    } else if (this.windowFxOverlay) {
      this.enterWindowFxOverlayMode();
    }

    this.resize();
    if (!this.standalonePanel) {
      this.syncEffectiveObstacles();
    }
    this.bindEvents();
    this.refreshControlCenterSnapshot();

    this.bridge.onMessage((msg) => this.handleHostMessage(msg));
    this.bridge.postToHost({ type: 'ready' });
  }

  private forwardOrRun(action: string, payload: unknown, localFn: () => void): void {
    if (this.standalonePanel) {
      this.bridge.postToHost({ type: 'panelAction', action, payload });
      return;
    }
    localFn();
  }

  private enterStandalonePanelMode(topMost: boolean): void {
    this.standalonePanel = true;
    this.paused = true;
    this.canvas.style.display = 'none';
    this.controlCenter.setStandalonePanelMode(true, topMost);
    // 立即灌入本地默认快照作为首帧兜底，避免独立控制面板在收到宿主首条 panelSnapshot 前出现短暂空白
    this.controlCenter.updateSnapshot(this.buildSnapshot());
  }

  /** 切入置顶 100% 穿透透明窗口特效层模式（?windowFxOverlay=1）：绘制软件窗口雪檐/冰凌/彩条、窗顶活雪人/伙伴与按需任务栏雪台 */
  private enterWindowFxOverlayMode(): void {
    this.windowFxOverlay = true;
    this.uiRoot.style.display = 'none';
    this.canvas.style.pointerEvents = 'none';
    if (typeof document !== 'undefined') {
      document.documentElement.style.background = 'transparent';
      document.body.style.background = 'transparent';
    }
    this.snow.setSoundEngine(null);
    this.sound.setSettings(false, false, 0);
    this.heightmap.setOverlayMode(true);
  }

  /** 提供给 ChristmasCompanionSystem 的计数（强制 snowman: 0，彻底与 SnowmanSystem 活雪人融合零重合） */
  private getCompanionCountsForEngine(): CompanionCounts {
    const clean = sanitizeCompanionCounts(this.settings.companionCounts);
    return { ...clean, snowman: 0 };
  }

  private toggleSoundChannel(key: SoundChannelKey, enabled: boolean): void {
    const nextChannels = sanitizeSoundChannels({ ...this.settings.soundChannels, [key]: enabled });
    this.patchSettings({ soundChannels: nextChannels }, true);
  }

  private previewSoundChannel(key: SoundChannelKey): void {
    if (this.windowFxOverlay || this.standalonePanel) return;
    this.sound.unlock();
    if (!this.settings.soundEnabled) {
      this.controlCenter.showToast('🔇 当前总音效已关闭，请先开启「冬夜场景音效」总开关后再试听', 2200);
      return;
    }
    this.sound.previewChannel(key);
  }

  private adjustCompanionCount(kind: CompanionKind, delta: number): void {
    const step = Math.round(delta);
    if (step === 0) return;

    // 「雪人」数量直接联动 SnowmanSystem 活雪人（手堆成型自动入队，+/- 直接增减 DNA 活雪人，彻底零重合！）
    if (kind === 'snowman') {
      if (!this.windowFxOverlay) {
        this.sound.unlock();
      }
      if (step > 0) {
        if (this.snowmen.getSnowmanCount() >= MAX_COMPANIONS_PER_KIND) return;
        this.snowmen.spawnLiveSnowman(
          this.heightmap,
          this.getEffectiveObstacles(),
          this.windowFxOverlay ? undefined : this.sound
        );
        this.lastSnowmenCount = this.snowmen.getSnowmanCount();
      } else {
        const removed = this.snowmen.removeLatestSnowman(
          this.windowFxOverlay ? undefined : this.sound,
          (sx, sy) => this.snow.spawnSnowBurst(sx, sy, 14, 0, -30)
        );
        if (!removed) return;
        this.lastSnowmenCount = this.snowmen.getSnowmanCount();
        if (!this.windowFxOverlay) {
          this.controlCenter.hideSnowmanPopover();
        }
      }
      if (!this.windowFxOverlay) {
        this.scheduleSave();
        this.syncInteractiveZones();
        this.refreshControlCenterSnapshot(true);
      }
      return;
    }

    const base = this.getCompanionCountsForEngine();
    const cur = base[kind] ?? 0;
    const next = Math.max(0, Math.min(MAX_COMPANIONS_PER_KIND, cur + step));
    if (next === cur) return;
    const nextCounts = { ...base, [kind]: next, snowman: 0 };
    this.patchSettings({ companionCounts: nextCounts }, true);
  }

  /** 接收来自相邻显示器的跨屏实体接力（铲雪车 / 驯鹿雪橇 / 流星无缝跨屏） */
  public handleIncomingCrossScreenRelay(relay: CrossScreenRelayPayload): void {
    if (this.standalonePanel || this.windowFxOverlay) return;
    if (relay.kind === 'snowplow') {
      this.plow.summon(this.sound, relay.direction);
      this.lastPlowActive = this.plow.isActive();
      this.lastPlowDir = relay.direction;
      this.refreshControlCenterSnapshot();
    } else if (relay.kind === 'sleigh') {
      this.fx.summonSleigh(this.sound);
    } else if (relay.kind === 'shootingStar') {
      const rx = relay.direction === 1 ? this.width * 0.16 : this.width * 0.84;
      const ry = Math.max(70, Math.min(this.height * 0.42, (relay.yRatio ?? 0.22) * this.height));
      this.fx.launchFirework(rx, ry, this.sound);
    }
  }

  private isTransparentOverlayActive(): boolean {
    if (this.idleActive || this.idlePreviewActive) return false;
    return this.bridge.isWebViewHost() && this.settings.runMode === 'overlay' && this.settings.wallpaperId === 'transparent';
  }

  private switchRunMode(mode: RunMode): void {
    const nextWallpaper =
      mode === 'overlay' && this.bridge.isWebViewHost()
        ? 'transparent'
        : this.settings.wallpaperId === 'transparent'
          ? DEFAULT_SETTINGS.wallpaperId
          : this.settings.wallpaperId;

    this.patchSettings({ runMode: mode, wallpaperId: nextWallpaper }, true);
    this.bridge.postToHost({ type: 'setRunMode', mode });
    this.controlCenter.showToast(
      mode === 'overlay'
        ? '🪟 已切换为透明桌面伴侣模式（飘雪与雪堆直接覆盖真实软件窗口）'
        : '🖥️ 已切换为桌面底层动态壁纸模式（WorkerW）'
    );
  }

  private toggleScreenSaverPreview(): void {
    this.idlePreviewActive = !this.idlePreviewActive;
    if (this.idlePreviewActive) {
      this.controlCenter.setOpen(false);
      this.currentTool = 'ambient';
      this.controlCenter.showToast('🌙 正在预览圣诞屏保模式（按 Esc 或单击屏幕退出）', 3200);
    }
    this.heightmap.setOverlayMode(this.isTransparentOverlayActive());
    this.refreshControlCenterSnapshot();
  }

  private clearAllSnow(): void {
    if (!this.windowFxOverlay) {
      this.sound.unlock();
    }
    this.snow.clearAllSnow();
    this.heightmap.clearSnow();
    this.companions.clearBuiltSnowmen();
    if (!this.windowFxOverlay) {
      this.sound.playSnowRoll();
      this.controlCenter.showToast('🧹 已清空所有窗口积雪、冰凌、底部雪堆与伙伴堆的小雪人');
      this.syncInteractiveZones();
    }
  }

  public start(): void {
    if (this.standalonePanel || this.rafId !== null) return;
    this.lastFrameAt = performance.now();
    const tick = (now: number) => {
      this.rafId = window.requestAnimationFrame(tick);
      if (this.paused || this.standalonePanel) return;

      const minInterval = this.settings.targetFps === 30 ? 32 : 0;
      const deltaMs = now - this.lastFrameAt;
      if (minInterval > 0 && deltaMs < minInterval) return;

      this.lastFrameAt = now;
      const dt = Math.min(0.05, Math.max(0.001, deltaMs / 1000));
      this.update(dt);
      this.render();
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  public setEditMode(enabled: boolean, notifyHost: boolean, openPanel = false): void {
    this.editMode = enabled;
    if (!enabled) {
      this.currentTool = 'ambient';
      this.controlCenter.setOpen(false);
      this.snowmen.setSelectedId(null);
      if (notifyHost && this.bridge.isWebViewHost()) {
        this.bridge.postToHost({ type: 'requestExitEditMode' });
      }
    } else if (openPanel) {
      this.controlCenter.setOpen(true, this.buildSnapshot());
    }
    this.controlCenter.setHostEditVisibility(enabled);
    this.updateCursor();
    this.refreshControlCenterSnapshot();
  }

  private updateCursor(): void {
    if (!this.editMode || this.currentTool === 'ambient') {
      this.canvas.style.cursor = 'default';
    } else if (this.currentTool === 'eraser') {
      this.canvas.style.cursor = 'not-allowed';
    } else if (this.currentTool === 'tree' || this.currentTool === 'calendar') {
      this.canvas.style.cursor = 'grab';
    } else {
      this.canvas.style.cursor = 'crosshair';
    }
  }

  private bindDpiChangeWatcher(): void {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    if (this.dpiMediaQuery) {
      this.dpiMediaQuery.removeEventListener?.('change', this.onDpiChange);
    }
    try {
      const curDpr = window.devicePixelRatio || 1;
      const mq = window.matchMedia(`(resolution: ${curDpr}dppx)`);
      mq.addEventListener?.('change', this.onDpiChange);
      this.dpiMediaQuery = mq;
    } catch {
      this.dpiMediaQuery = null;
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    this.bindDpiChangeWatcher();

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.standalonePanel) {
          this.bridge.closeControlPanel();
          return;
        }
        if (this.idlePreviewActive) {
          this.toggleScreenSaverPreview();
          return;
        }
        if (this.activeEntityDrag) {
          this.cancelEntityFollowDrag();
          return;
        }
        if (this.controlCenter.isEntityEditorOpen()) {
          this.controlCenter.hideEntityEditorCard();
          this.syncInteractiveZones();
          return;
        }
        if (this.controlCenter.isOpen()) {
          this.controlCenter.setOpen(false);
          if (this.bridge.isWebViewHost()) {
            this.setEditMode(false, true);
          }
          return;
        }
        if (this.currentTool !== 'ambient') {
          this.currentTool = 'ambient';
          this.snowmen.setSelectedId(null);
          this.controlCenter.hideSnowmanPopover();
          this.updateCursor();
          this.refreshControlCenterSnapshot();
          if (this.bridge.isWebViewHost()) {
            this.setEditMode(false, true);
          }
          return;
        }
        if (this.snowmen.getSelectedId()) {
          this.snowmen.setSelectedId(null);
          this.controlCenter.hideSnowmanPopover();
          return;
        }
        if (this.editMode && this.bridge.isWebViewHost()) {
          this.setEditMode(false, true);
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !this.standalonePanel) {
        const tag = (document.activeElement as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (this.deleteSelectedEntity()) {
          e.preventDefault();
        }
      } else if ((e.key === 'e' || e.key === 'E') && !this.bridge.isWebViewHost()) {
        this.controlCenter.setOpen(!this.controlCenter.isOpen(), this.buildSnapshot());
      }
    });

    // 画布右键集成编辑小卡片：右键物体不再直接删除，而是弹出对应装饰/属性编辑与安全移除浮卡
    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.standalonePanel) return;
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      this.handleRightClickInspect(x, y);
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (this.idlePreviewActive) {
        this.toggleScreenSaverPreview();
        return;
      }
      this.sound.unlock();
      this.pointerDown = true;
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      this.recordMousePosition(x, y);
      // 堆雪人模式下按住 Shift 单击任意处：根据鼠标位置自适应物理快速落放一只个性化雪人
      if (this.currentTool === 'snowman' && e.shiftKey) {
        this.placeSnowmanAt(x, y);
        return;
      }
      this.handlePointerDown(x, y);
    });

    window.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      this.recordMousePosition(x, y);
      this.handlePointerMove(x, y);
    });

    window.addEventListener('pointerup', () => {
      if (!this.pointerDown) return;
      this.pointerDown = false;
      this.handlePointerUp();
    });

    document.addEventListener('visibilitychange', () => {
      if (!this.bridge.isWebViewHost()) {
        this.setPaused(document.hidden);
      }
    });
  }

  private resize(): void {
    this.width = Math.max(320, window.innerWidth);
    this.height = Math.max(240, window.innerHeight);
    this.dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));

    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in this.ctx) {
      this.ctx.imageSmoothingQuality = 'high';
    }

    this.background.resize(this.width, this.height, this.dpr);
    this.heightmap.resize(this.width, this.height);
    this.snow.resize(this.width, this.height);
    this.windowDecor.resize(this.width, this.height);
    this.plow.resize(this.width, this.height);
    this.snowmen.resize(this.width, this.height);
    this.companions.resize(this.width, this.height);
    this.trees.resize(this.width, this.height);
    this.garlands.resize(this.width, this.height);
    this.calendar.resize(this.width, this.height);
    this.fx.resize(this.width, this.height);
    if (this.bridge.isWebViewHost() && !this.standalonePanel) {
      this.bridge.reportViewportMetrics();
    }
    this.syncInteractiveZones();
  }

  private applyWorkAreaInsets(insets: WorkAreaInsets): void {
    this.workAreaInsets = {
      top: Math.max(0, Math.round(insets.top || 0)),
      right: Math.max(0, Math.round(insets.right || 0)),
      bottom: Math.max(0, Math.round(insets.bottom || 0)),
      left: Math.max(0, Math.round(insets.left || 0)),
    };
    this.heightmap.setBottomInset(this.workAreaInsets.bottom);
    this.controlCenter.setWorkAreaInsets(this.workAreaInsets);
    this.syncInteractiveZones();
  }

  /** 根据鼠标点击位置自适应物理落放一只个性化雪人（支持半空重力下落、斜坡贴合、窗沿失衡倾倒） */
  public placeSnowmanAt(x: number, y: number): void {
    this.sound.unlock();
    const obstacles = this.getEffectiveObstacles();
    const res = this.snowmen.placeSnowmanAt(x, y, this.heightmap, obstacles, this.sound);
    if (res.state === 'tipping') {
      this.controlCenter.showToast('⛄ 哎呀！位置太靠边重心不稳，雪人滑落翻滚啦！', 2600);
    } else if (res.state === 'airborne') {
      this.controlCenter.showToast('⛄✨ 新雪人从半空自由落体着陆中~', 2200);
    } else {
      this.controlCenter.showToast('⛄✨ 已在点击处物理放置一只独一无二的新雪人！', 2200);
    }
    this.scheduleSave();
    this.syncInteractiveZones();
    this.refreshControlCenterSnapshot();
  }

  private handleHostMessage(msg: HostToWebMessage): void {
    switch (msg.type) {
      case 'init': {
        if (msg.workAreaInsets) {
          this.applyWorkAreaInsets(msg.workAreaInsets);
        }
        if (msg.monitorLayout) {
          this.monitorLayout = msg.monitorLayout;
        }
        if (typeof msg.hostFxOverlayActive === 'boolean') {
          this.hostFxOverlayActive = msg.hostFxOverlayActive;
        }
        if (msg.standalonePanel) {
          this.enterStandalonePanelMode(msg.panelTopMost ?? true);
        } else if (msg.windowFxOverlay) {
          this.enterWindowFxOverlayMode();
        }
        if (msg.state) {
          const wasLegacyState = (msg.state.version ?? 0) < CURRENT_SCENE_STATE_VERSION;
          const merged = normalizeState(msg.state);
          this.settings = merged.settings;
          if (msg.runMode) {
            this.settings.runMode = msg.runMode;
          }
          if (this.bridge.isWebViewHost()) {
            if (this.settings.runMode === 'overlay' && !msg.state.settings?.wallpaperId) {
              this.settings.wallpaperId = 'transparent';
            } else if (this.settings.runMode === 'wallpaper' && this.settings.wallpaperId === 'transparent') {
              this.settings.wallpaperId = DEFAULT_SETTINGS.wallpaperId;
            }
          }
          if (!this.windowFxOverlay) {
            this.sound.setSettings(this.settings.soundEnabled, false, this.settings.masterVolume);
            this.sound.setChannelToggles(this.settings.soundChannels);
          }
          this.heightmap.setOverlayMode(this.windowFxOverlay || this.isTransparentOverlayActive());
          this.windowDecor.setOptions({
            enabled: this.settings.windowDecorEnabled,
            style: this.settings.windowDecorStyle,
            cornerOrnamentsEnabled: this.settings.windowCornerOrnamentsEnabled,
          });
          this.companions.applyConfig({
            enabled: this.settings.companionEnabled,
            counts: this.getCompanionCountsForEngine(),
          });
          this.snowmen.load(merged.snowmen);
          this.snowmen.setStationary(Boolean(this.settings.snowmanStationary));
          this.lastSnowmenCount = this.snowmen.getSnowmanCount();
          this.trees.load(merged.trees);
          this.garlands.setLightOptions(
            this.settings.activeLightStyle,
            this.settings.activeLightPalette,
            this.settings.activeLightCustomColor,
            this.settings.activeLightAnimMode
          );
          this.garlands.load(merged.garlands, merged.ornaments, this.getEffectiveObstacles());
          this.calendar.load(merged.calendar);
          this.controlCenter.setDockPillVisible(this.settings.showDockPill !== false);
          if (!this.standalonePanel && !this.windowFxOverlay) {
            saveLocalState(merged);
            // 旧版 (< v8) 状态清理后立即回写宿主磁盘，彻底消除旧款倒数日历/多余小树/呆板雪人残留
            if (wasLegacyState && this.bridge.isWebViewHost()) {
              this.bridge.postToHost({ type: 'saveState', state: merged });
            }
          }
        } else if (msg.runMode) {
          this.settings.runMode = msg.runMode;
          if (this.bridge.isWebViewHost()) {
            if (msg.runMode === 'overlay') {
              this.settings.wallpaperId = 'transparent';
            } else if (this.settings.wallpaperId === 'transparent') {
              this.settings.wallpaperId = DEFAULT_SETTINGS.wallpaperId;
            }
          }
          this.heightmap.setOverlayMode(this.isTransparentOverlayActive());
        }
        if (this.standalonePanel) {
          this.controlCenter.updateSnapshot(this.buildSnapshot());
        } else if (!this.windowFxOverlay) {
          this.setEditMode(msg.editMode, false, msg.editMode);
          this.syncInteractiveZones();
          this.refreshControlCenterSnapshot(true);
        }
        break;
      }
      case 'workAreaInsets':
        this.applyWorkAreaInsets(msg.insets);
        break;
      case 'monitorLayout':
        this.monitorLayout = msg.layout;
        break;
      case 'globalMouse':
        this.globalMouseNormX = Math.max(0, Math.min(1, (msg.mouse.nx + 1) * 0.5));
        this.globalMouseNormY = Math.max(0, Math.min(1, (msg.mouse.ny + 1) * 0.5));
        this.hasGlobalMouse = true;
        this.lastGlobalMouseAt = performance.now();
        break;
      case 'crossScreenRelay':
        this.handleIncomingCrossScreenRelay(msg.relay);
        break;
      case 'hostFxOverlayActive':
        this.hostFxOverlayActive = Boolean(msg.active);
        break;
      case 'trackedWindowCount':
        this.hostTrackedWindowCount = Math.max(0, Math.round(msg.count || 0));
        this.controlCenter.setHostTrackedWindowCount(this.hostTrackedWindowCount);
        if (!this.standalonePanel && !this.windowFxOverlay) {
          this.refreshControlCenterSnapshot();
        }
        break;
      case 'panelSnapshot':
        if (this.standalonePanel && msg.snapshot) {
          this.controlCenter.updateSnapshot(msg.snapshot as ControlCenterSnapshot);
        }
        break;
      case 'panelState':
        if (this.standalonePanel) {
          this.controlCenter.setPanelTopMost(msg.topMost);
        } else {
          // 同步独立控制面板开关态到主壁纸右下角胶囊，驱动「✦ 控制中心 · 已开」常亮激活态
          this.hostControlPanelOpen = Boolean(msg.visible);
          this.controlCenter.setHostControlPanelOpen(this.hostControlPanelOpen);
          this.refreshControlCenterSnapshot();
        }
        break;
      case 'dockPillVisibility':
        this.settings.showDockPill = Boolean(msg.visible);
        this.controlCenter.setDockPillVisible(this.settings.showDockPill);
        this.syncInteractiveZones();
        break;
      case 'panelAction':
        if (!this.standalonePanel) {
          this.dispatchPanelAction(msg.action, msg.payload);
        }
        break;
      case 'mouseMove':
        if (this.standalonePanel) break;
        this.recordMousePosition(msg.x, msg.y);
        if (this.windowFxOverlay) {
          if (this.pointerDown && this.currentTool === 'snowman') {
            this.snowmen.moveRoll(msg.x, msg.y, this.heightmap, this.sound, this.getEffectiveObstacles());
          }
          break;
        }
        // 同步驱动右下角胶囊按钮悬停态（.is-hovered）
        this.controlCenter.handleSyntheticPointerMove(msg.x, msg.y);
        this.handlePointerMove(msg.x, msg.y);
        break;
      case 'mouseDown': {
        if (this.standalonePanel) break;
        if (this.windowFxOverlay) {
          if (msg.button === 0 && this.currentTool === 'snowman') {
            this.recordMousePosition(msg.x, msg.y);
            this.pointerDown = true;
            this.snowmen.beginRoll(msg.x, msg.y, this.heightmap, this.sound, this.getEffectiveObstacles(), {
              requireSnowSurface: true,
              allowThinWindowSnow: this.settings.windowSnowEnabled,
              getWindowSnowDepth: (id, px) => this.snow.getWindowSnowDepth(id, px),
              onSeedWindowSnow: (id, px, amt) => this.snow.depositOnCap(id, px, amt ?? 5),
            });
          }
          break;
        }
        this.sound.unlock();
        this.recordMousePosition(msg.x, msg.y);
        // 1. 右键打开全对象集成编辑小卡片（不再直接删除，可在卡片内编辑装饰或安全移除）
        if (msg.button === 2) {
          this.handleRightClickInspect(msg.x, msg.y);
          break;
        }
        // 2. WorkerW 底层壁纸模式下优先命中右下角胶囊（触发按压态 + 金光涟漪 + 明确状态反馈）
        if (msg.button === 0 && this.controlCenter.handleSyntheticPointerDown(msg.x, msg.y)) {
          break;
        }
        // 3. 命中顶部工具条按钮 / 右键集成编辑小卡片控件
        if (msg.button === 0 && typeof document !== 'undefined') {
          const hitEl = document.elementFromPoint(msg.x, msg.y) as HTMLElement | null;
          const uiCtrl = hitEl?.closest(
            'button.dtd-pill-btn, button.tb-pill, .swatch, button.entity-card-close'
          ) as HTMLElement | null;
          if (uiCtrl) {
            uiCtrl.click();
            break;
          }
          if (hitEl?.closest('.snowman-popover')) {
            break;
          }
        }
        // 4. 完整透传至统一指针按下管线（抓树枝、双击树枝飞装、拖拽雪人、点主圣诞树摇枝、点木屋开关灯、点铲雪车、滚雪球！）
        if (msg.button === 0) {
          this.pointerDown = true;
          this.handlePointerDown(msg.x, msg.y);
        }
        break;
      }
      case 'mouseUp':
        if (this.standalonePanel) break;
        if (this.windowFxOverlay) {
          if (msg.button === 0 && this.pointerDown) {
            this.pointerDown = false;
            if (this.currentTool === 'snowman') {
              this.snowmen.endRoll(
                this.sound,
                (sx, sy) => this.snow.spawnSnowBurst(sx, sy, 14, 0, -45),
                this.heightmap,
                this.getEffectiveObstacles()
              );
            }
          }
          break;
        }
        if (msg.button === 0) {
          this.controlCenter.handleSyntheticPointerUp();
        }
        if (msg.button === 0 && this.pointerDown) {
          this.pointerDown = false;
          this.handlePointerUp();
        }
        break;
      case 'mouseClick':
        if (this.standalonePanel || this.windowFxOverlay) break;
        this.sound.unlock();
        this.recordMousePosition(msg.x, msg.y);
        if (!this.editMode) {
          this.handleAmbientClick(msg.x, msg.y);
        }
        break;
      case 'obstacles':
        if (this.standalonePanel) break;
        this.hostObstacles = msg.items;
        // 零人为节流延迟：高速拖窗时立即更新物理障碍物，避免每帧同步序列化 interactiveZones 造成主线程卡顿
        this.syncEffectiveObstacles(false);
        break;
      case 'windowShake':
        if (this.standalonePanel) break;
        if (this.settings.shakeToClearEnabled) {
          this.snow.triggerWindowShake(msg.obstacleId, msg.impulseX);
          this.companions.onWindowShake(msg.obstacleId, msg.impulseX);
        }
        break;
      case 'idleState':
        this.idleActive = msg.active;
        this.heightmap.setOverlayMode(this.isTransparentOverlayActive());
        break;
      case 'editMode':
        if (msg.tab) this.controlCenter.setTab(msg.tab);
        if (!this.standalonePanel) {
          this.setEditMode(msg.enabled, false, msg.openControlCenter ?? msg.enabled);
        }
        break;
      case 'visibility':
        this.setPaused(this.standalonePanel ? true : msg.paused);
        break;
      case 'settingsPatch':
        this.patchSettings(msg.patch, false);
        break;
      case 'syncOverlayEntities':
        if (!this.standalonePanel) {
          if (Array.isArray(msg.snowmen)) {
            this.snowmen.load(msg.snowmen);
            this.snowmen.setStationary(Boolean(this.settings.snowmanStationary));
            this.lastSnowmenCount = this.snowmen.getSnowmanCount();
          }
          if (msg.settings && typeof msg.settings === 'object') {
            this.patchSettings(msg.settings, false);
          }
        }
        break;
      case 'command':
        this.handleCommand(msg.name);
        break;
    }
  }

  /** 接收独立控制面板（ControlPanelWindow）转发的操作并派发给主壁纸引擎 */
  private dispatchPanelAction(action: string, payload?: unknown): void {
    const p = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    switch (action) {
      case 'requestSnapshot':
        this.refreshControlCenterSnapshot(true);
        break;
      case 'patchSettings':
        this.patchSettings(p as Partial<WallpaperSettings>, true);
        break;
      case 'toggleSnowing':
        this.patchSettings({ snowing: !this.settings.snowing }, true);
        this.controlCenter.showToast(this.settings.snowing ? '❄️ 开始下雪啦！' : '⏸ 已暂停飘雪');
        break;
      case 'clearSnow':
        this.clearAllSnow();
        break;
      case 'selectTool': {
        const tool = (p.tool as InteractionTool) || 'ambient';
        this.currentTool = tool;
        if (p.minimizePanel) {
          this.controlCenter.setOpen(false);
        }
        this.updateCursor();
        this.syncInteractiveZones();
        this.refreshControlCenterSnapshot(true);
        break;
      }
      case 'selectLightOptions': {
        const style = p.style as WallpaperSettings['activeLightStyle'];
        const palette = p.palette as WallpaperSettings['activeLightPalette'];
        const customColor = String(p.customColor ?? this.settings.activeLightCustomColor);
        const animMode = p.animMode as WallpaperSettings['activeLightAnimMode'];
        if (p.applyExisting) {
          this.garlands.applyLightStyleToAll(style, palette, customColor, animMode);
        } else {
          this.garlands.setLightOptions(style, palette, customColor, animMode);
        }
        this.patchSettings(
          {
            activeLightStyle: style,
            activeLightPalette: palette,
            activeLightCustomColor: customColor,
            activeLightAnimMode: animMode,
          },
          true
        );
        break;
      }
      case 'addTopSwagLights':
        this.sound.unlock();
        this.garlands.addScreenTopSwagLights(this.getEffectiveObstacles(), this.sound);
        this.controlCenter.showToast('💡 已在屏幕顶边挂满垂坠圣诞彩灯！');
        this.scheduleSave();
        this.refreshControlCenterSnapshot(true);
        break;
      case 'stringAllWindows': {
        this.sound.unlock();
        const added = this.garlands.stringAllWindows(this.getEffectiveObstacles(), this.sound);
        this.controlCenter.showToast(
          added > 0 ? `🪟 已为 ${added} 个软件窗口标题栏挂上物理彩灯！` : '当前可见窗口均已挂有彩灯（或暂无浮动窗口）'
        );
        this.scheduleSave();
        this.refreshControlCenterSnapshot(true);
        break;
      }
      case 'placeSingleSnowball': {
        if (!this.windowFxOverlay) this.sound.unlock();
        const size = (p.size as 'lg' | 'md' | 'sm') || 'md';
        const target = (p.target as 'ground' | 'window' | 'stack-next') || 'ground';
        const res = this.snowmen.placeSingleBall(
          size,
          target,
          this.getEffectiveObstacles(),
          this.windowFxOverlay ? undefined : this.sound
        );
        if (!this.windowFxOverlay) {
          if (res.action === 'completed-snowman') {
            this.controlCenter.showToast('⛄✨ 第 3 个雪球叠好，独一无二的活雪人诞生啦！');
            this.scheduleSave();
          } else if (res.action === 'stacked-mid') {
            this.controlCenter.showToast('⛄ 第 2 个雪球躯干叠稳啦！再叠第 3 球成型（或点「2球成型」）');
          } else {
            this.controlCenter.showToast('⚪ 已放好 1 个雪球，继续叠高或进入堆雪人模式自由滚球！');
          }
          this.syncInteractiveZones();
          this.refreshControlCenterSnapshot(true);
        }
        break;
      }
      case 'finishTwoBallSnowman': {
        if (!this.windowFxOverlay) this.sound.unlock();
        const sm = this.snowmen.finishTwoBallStack(undefined, this.windowFxOverlay ? undefined : this.sound);
        if (sm && !this.windowFxOverlay) {
          this.controlCenter.showToast('⛄✨ 矮胖可爱的 2 球活雪人成型啦！点击可换装、拖动可换位置');
          this.scheduleSave();
          this.syncInteractiveZones();
          this.refreshControlCenterSnapshot(true);
        }
        break;
      }
      case 'updateSnowman':
        if (typeof p.id === 'string' && p.patch && typeof p.patch === 'object') {
          if (this.snowmen.updateStyle(p.id, p.patch as Parameters<SnowmanSystem['updateStyle']>[1])) {
            this.refreshSelectedSnowmanPopover();
            this.scheduleSave();
            this.refreshControlCenterSnapshot(true);
          }
        }
        break;
      case 'deleteSnowman':
        if (
          typeof p.id === 'string' &&
          this.snowmen.removeSnowmanById(p.id, this.sound, (sx, sy) => {
            this.snow.spawnSnowBurst(sx, sy, 14, 0, -30);
          })
        ) {
          this.controlCenter.hideSnowmanPopover();
          this.scheduleSave();
          this.syncInteractiveZones();
          this.refreshControlCenterSnapshot(true);
        }
        break;
      case 'addTree': {
        this.sound.unlock();
        const scale = (p.scale as 'sm' | 'md' | 'lg') || 'md';
        const rx = this.pickSmartTreeXRatio();
        this.trees.addTree(rx, scale, { lightMode: this.settings.treeLightMode });
        this.sound.playGiftChime();
        this.controlCenter.showToast('🎄 已在雪街摆放一棵写实圣诞树！');
        this.scheduleSave();
        this.refreshControlCenterSnapshot(true);
        break;
      }
      case 'updateTree':
        if (typeof p.id === 'string' && p.patch && typeof p.patch === 'object') {
          if (this.trees.updateTree(p.id, p.patch as Parameters<ChristmasTreeSystem['updateTree']>[1])) {
            this.sound.playToggleClick();
            this.scheduleSave();
            this.refreshControlCenterSnapshot(true);
          }
        }
        break;
      case 'deleteTree':
        if (typeof p.id === 'string' && this.trees.removeById(p.id)) {
          this.sound.playToggleClick();
          this.scheduleSave();
          this.refreshControlCenterSnapshot(true);
        }
        break;
      case 'selectOrnament':
        if (typeof p.kind === 'string') {
          this.garlands.setActiveOrnament(p.kind as Parameters<GarlandBellSystem['setActiveOrnament']>[0]);
          this.refreshControlCenterSnapshot(true);
        }
        break;
      case 'toggleCalendarPlaced':
        this.sound.unlock();
        this.calendar.setPlaced(Boolean(p.placed));
        this.sound.playToggleClick();
        this.scheduleSave();
        this.syncInteractiveZones();
        this.refreshControlCenterSnapshot(true);
        break;
      case 'toggleCalendarPreviewUnlock':
        this.calendar.setPreviewUnlockAll(Boolean(p.enabled));
        this.scheduleSave();
        this.refreshControlCenterSnapshot(true);
        break;
      case 'resetCalendarDoors':
        this.calendar.resetOpenedDoors();
        this.sound.playToggleClick();
        this.scheduleSave();
        this.refreshControlCenterSnapshot(true);
        break;
      case 'applyPreset':
        this.applyPreset();
        break;
      case 'clearDecorations':
        this.clearDecorations();
        break;
      case 'clearSnowmen':
        this.clearSnowmenOnly();
        break;
      case 'clearDecorationsOnly':
        this.clearDecorationsOnly();
        break;
      case 'resetPureDesktop':
        this.resetPureDesktop();
        break;
      case 'switchRunMode':
        if (p.mode === 'overlay' || p.mode === 'wallpaper') {
          this.switchRunMode(p.mode);
        }
        break;
      case 'setMultiMonitorMode':
        if (p.mode === 'all' || p.mode === 'primary') {
          this.switchMultiMonitorMode(p.mode);
        }
        break;
      case 'toggleSoundChannel':
        if (typeof p.key === 'string' && typeof p.enabled === 'boolean') {
          this.toggleSoundChannel(p.key as SoundChannelKey, p.enabled);
        }
        break;
      case 'previewSoundChannel':
        if (typeof p.key === 'string') {
          this.previewSoundChannel(p.key as SoundChannelKey);
        }
        break;
      case 'setCompanionEnabled':
        if (typeof p.enabled === 'boolean') {
          this.patchSettings({ companionEnabled: p.enabled }, true);
        }
        break;
      case 'setCompanionCount': {
        const kind = p.kind as CompanionKind | undefined;
        if (kind) {
          if (typeof p.count === 'number' && Number.isFinite(p.count)) {
            if (kind === 'snowman') {
              const target = Math.max(0, Math.min(MAX_COMPANIONS_PER_KIND, Math.round(p.count)));
              const cur = this.snowmen.getSnowmanCount();
              const diff = target - cur;
              for (let i = 0; i < Math.abs(diff); i++) {
                this.adjustCompanionCount('snowman', diff > 0 ? 1 : -1);
              }
            } else {
              const base = this.getCompanionCountsForEngine();
              const clamped = Math.max(0, Math.min(MAX_COMPANIONS_PER_KIND, Math.round(p.count)));
              this.patchSettings({ companionCounts: { ...base, [kind]: clamped, snowman: 0 } }, true);
            }
          } else if (typeof p.delta === 'number' && Number.isFinite(p.delta)) {
            this.adjustCompanionCount(kind, p.delta);
          }
        }
        break;
      }
      case 'setSystemWallpaper':
        if (typeof p.wallpaperId === 'string' && typeof p.relativePath === 'string') {
          this.bridge.postToHost({
            type: 'setSystemWallpaper',
            wallpaperId: p.wallpaperId,
            relativePath: p.relativePath,
          });
        }
        break;
      case 'previewScreenSaver':
        this.toggleScreenSaverPreview();
        break;
      case 'summonPlow':
        this.sound.unlock();
        this.plow.summon(this.sound);
        this.lastPlowActive = this.plow.isActive();
        this.refreshControlCenterSnapshot(true);
        this.controlCenter.showToast('🚜 圣诞红迷你铲雪车出动！');
        break;
      case 'launchFireworks':
        this.sound.unlock();
        this.fx.launchBurstGroup(this.sound);
        break;
      case 'summonSleigh':
        this.sound.unlock();
        this.fx.summonSleigh(this.sound);
        break;
      case 'requestClose':
        this.setEditMode(false, false);
        break;
    }
  }

  private handleCommand(name: Extract<HostToWebMessage, { type: 'command' }>['name']): void {
    this.sound.unlock();
    if (name === 'summonPlow') {
      this.plow.summon(this.sound);
    } else if (name === 'fireworksBurst') {
      this.fx.launchBurstGroup(this.sound);
    } else if (name === 'summonSleigh') {
      this.fx.summonSleigh(this.sound);
    } else if (name === 'openSettings' || name === 'openControlCenter') {
      this.setEditMode(true, false, true);
    } else if (name === 'toggleSnowing') {
      this.patchSettings({ snowing: !this.settings.snowing }, true);
    } else if (name === 'clearSnow') {
      this.clearAllSnow();
    } else if (name === 'previewScreenSaver') {
      this.toggleScreenSaverPreview();
    } else if (name === 'applyPreset') {
      this.applyPreset();
    } else if (name === 'clearDecorations') {
      this.clearDecorations();
    }
  }

  private setPaused(paused: boolean): void {
    this.paused = paused;
    this.sound.setPaused(paused);
    if (!paused) {
      this.lastFrameAt = performance.now();
    }
  }

  /** 只读诊断与测试快照（暴露当前视差强度、实时视差偏移与活跃场景 ID） */
  public getInspectState(): {
    parallaxStrength: number;
    parallaxOffset: { x: number; y: number };
    wallpaperId: string;
  } {
    return {
      parallaxStrength: this.settings.parallaxStrength,
      parallaxOffset: this.background.getParallaxOffset(),
      wallpaperId: this.settings.wallpaperId,
    };
  }

  private patchSettings(patch: Partial<WallpaperSettings>, save: boolean): void {
    const prevIdleEnabled = this.settings.idleScreenSaverEnabled;
    const prevIdleMinutes = this.settings.idleMinutes;

    this.settings = { ...this.settings, ...patch };
    if (patch.parallaxStrength !== undefined) {
      this.settings.parallaxStrength = Number.isFinite(patch.parallaxStrength)
        ? Math.max(0, Math.min(150, Math.round(patch.parallaxStrength)))
        : DEFAULT_SETTINGS.parallaxStrength;
    }
    if (patch.plowSpeed !== undefined) {
      this.settings.plowSpeed = Number.isFinite(patch.plowSpeed)
        ? Math.max(50, Math.min(180, Math.round(patch.plowSpeed)))
        : DEFAULT_SETTINGS.plowSpeed;
    }
    if (patch.companionCounts !== undefined) {
      this.settings.companionCounts = sanitizeCompanionCounts(patch.companionCounts);
    }
    if (patch.snowmanStationary !== undefined) {
      this.settings.snowmanStationary = Boolean(patch.snowmanStationary);
    }
    if (patch.soundChannels !== undefined) {
      this.settings.soundChannels = sanitizeSoundChannels(patch.soundChannels);
    }
    this.settings.musicBoxEnabled = false;

    // 在 Windows 宿主下切换原生壁纸 vs 透明叠加时，自动同步宿主运行层模式，避免选了原生壁纸却被透明层隐藏！
    if (this.bridge.isWebViewHost() && !this.windowFxOverlay && patch.wallpaperId && !patch.runMode) {
      const desiredMode: RunMode = patch.wallpaperId === 'transparent' ? 'overlay' : 'wallpaper';
      if (this.settings.runMode !== desiredMode) {
        this.settings.runMode = desiredMode;
        this.bridge.postToHost({ type: 'setRunMode', mode: desiredMode });
      }
    }
    if (!this.windowFxOverlay) {
      this.sound.setSettings(this.settings.soundEnabled, false, this.settings.masterVolume);
      this.sound.setChannelToggles(this.settings.soundChannels);
    }

    if (patch.showDockPill !== undefined && !this.windowFxOverlay) {
      this.controlCenter.setDockPillVisible(Boolean(patch.showDockPill));
      if (this.bridge.isWebViewHost() && !this.standalonePanel) {
        this.bridge.postToHost({ type: 'setDockPillVisible', visible: Boolean(patch.showDockPill) });
      }
    }

    this.heightmap.setOverlayMode(this.windowFxOverlay || this.isTransparentOverlayActive());
    this.windowDecor.setOptions({
      enabled: this.settings.windowDecorEnabled,
      style: this.settings.windowDecorStyle,
      cornerOrnamentsEnabled: this.settings.windowCornerOrnamentsEnabled,
    });
    this.companions.applyConfig({
      enabled: this.settings.companionEnabled,
      counts: this.getCompanionCountsForEngine(),
    });
    this.snowmen.setStationary(Boolean(this.settings.snowmanStationary));
    this.syncEffectiveObstacles();

    if (
      this.bridge.isWebViewHost() &&
      (this.settings.idleScreenSaverEnabled !== prevIdleEnabled ||
        this.settings.idleMinutes !== prevIdleMinutes)
    ) {
      this.bridge.postToHost({
        type: 'setIdleConfig',
        enabled: this.settings.idleScreenSaverEnabled,
        minutes: this.settings.idleMinutes,
      });
    }

    this.refreshControlCenterSnapshot();
    if (save) {
      this.scheduleSave();
    }
  }

  private applyPreset(): void {
    const preset = createWarmChristmasPreset();
    this.snowmen.load(preset.snowmen);
    this.trees.load(preset.trees);
    this.garlands.load(preset.garlands, preset.ornaments, this.getEffectiveObstacles());
    this.calendar.load(preset.calendar);
    this.controlCenter.hideSnowmanPopover();
    this.controlCenter.showToast('✨ 已加载 Deck the Desktop 全套圣诞装扮预设！');
    this.scheduleSave();
    this.syncInteractiveZones();
    this.refreshControlCenterSnapshot();
  }

  private clearDecorations(): void {
    this.snowmen.clearAll(true, true, this.sound);
    this.trees.clearAll();
    this.garlands.clearAll();
    this.calendar.setPlaced(false);
    this.controlCenter.hideSnowmanPopover();
    this.controlCenter.showToast('🧹 已清空全部彩灯、雪人、圣诞树与挂饰');
    this.scheduleSave();
    this.syncInteractiveZones();
    this.refreshControlCenterSnapshot(true);
  }

  private clearSnowmenOnly(): void {
    if (!this.windowFxOverlay) {
      this.sound.unlock();
    }
    const removed = this.snowmen.clearAll(true, true, this.sound) + this.companions.clearBuiltSnowmen();
    if (!this.windowFxOverlay) {
      this.controlCenter.hideSnowmanPopover();
      this.controlCenter.showToast(
        removed > 0 ? `⛄ 已轻柔清空 ${removed} 处雪人、雪球与落枝` : '当前画布暂无可清理的雪人或雪球',
        2200
      );
      this.scheduleSave();
      this.syncInteractiveZones();
      this.refreshControlCenterSnapshot(true);
    }
  }

  private clearDecorationsOnly(): void {
    this.sound.unlock();
    const gCounts = this.garlands.getCounts();
    const total =
      this.trees.getTrees().length +
      gCounts.garlands +
      gCounts.ornaments +
      (this.calendar.getData().placed ? 1 : 0);
    this.trees.clearAll();
    this.garlands.clearAll();
    this.calendar.setPlaced(false);
    if (total > 0) {
      this.sound.playToggleClick();
    }
    this.controlCenter.showToast(
      total > 0 ? `🎄 已清空 ${total} 处圣诞树、彩灯、挂饰与倒数日历` : '当前画布暂无额外摆放的节日装饰',
      2200
    );
    this.scheduleSave();
    this.syncInteractiveZones();
    this.refreshControlCenterSnapshot(true);
  }

  private resetPureDesktop(): void {
    if (!this.windowFxOverlay) {
      this.sound.unlock();
    }
    this.snow.clearAllSnow();
    this.heightmap.clearSnow();
    this.companions.clearBuiltSnowmen();
    this.snowmen.clearAll(true, true, this.sound);
    this.trees.clearAll();
    this.garlands.clearAll();
    this.calendar.setPlaced(false);
    this.currentTool = 'ambient';
    if (!this.windowFxOverlay) {
      this.controlCenter.hideSnowmanPopover();
      this.updateCursor();
      this.controlCenter.showToast('✨ 已一键还原纯净冬夜圣诞画布！', 2600);
      this.scheduleSave();
      this.syncInteractiveZones();
      this.refreshControlCenterSnapshot(true);
    }
  }

  private switchMultiMonitorMode(mode: MultiMonitorMode): void {
    this.patchSettings({ multiMonitorMode: mode }, true);
    this.bridge.postToHost({ type: 'setMultiMonitorMode', mode });
    this.controlCenter.showToast(
      mode === 'all' ? '🖥️ 已切换为多屏同步独立显示（所有显示器）' : '🖥️ 已切换为仅在主显示器显示',
      2400
    );
  }

  /**
   * 画布右键集成编辑入口：右键物体不再直接删除，改为弹出「全对象集成编辑小卡片」
   * 覆盖：倒数日历 / 雪人 / 散落雪球 / 掉落小树枝 / 2D 摆放圣诞树 / 节日挂饰 / 彩灯串任意段
   */
  public handleRightClickInspect(x: number, y: number): boolean {
    const obstacles = this.getEffectiveObstacles();
    const actions: EntityEditorActions = {
      onUpdateGarland: (id, patch) => {
        if (!this.garlands.updateGarland(id, patch)) return null;
        this.scheduleSave();
        this.refreshControlCenterSnapshot();
        return this.garlands.serialize().garlands.find((g) => g.id === id) ?? null;
      },
      onDeleteGarland: (id) => {
        if (this.garlands.removeGarlandById(id, this.sound)) {
          this.controlCenter.showToast('✨ 已移除 1 串彩灯', 2000);
          this.scheduleSave();
          this.syncInteractiveZones();
          this.refreshControlCenterSnapshot(true);
        }
      },
      onUpdateOrnament: (id, patch) => {
        if (!this.garlands.updateOrnament(id, patch)) return null;
        this.scheduleSave();
        this.refreshControlCenterSnapshot();
        return this.garlands.serialize().ornaments.find((o) => o.id === id) ?? null;
      },
      onDeleteOrnament: (id) => {
        if (this.garlands.removeOrnamentById(id, this.sound)) {
          this.controlCenter.showToast('🎀 已移除 1 个节日挂饰', 2000);
          this.scheduleSave();
          this.syncInteractiveZones();
          this.refreshControlCenterSnapshot(true);
        }
      },
      onDeleteLooseBallAt: (bx, by) => {
        const res = this.snowmen.removeSnowmanAt(
          bx,
          by,
          this.sound,
          this.heightmap,
          this.getEffectiveObstacles(),
          (sx, sy) => {
            this.snow.spawnSnowBurst(sx, sy, 14, 0, -32);
          }
        );
        if (res.removed) {
          this.controlCenter.showToast('⚪ 已移除 1 个未完成雪球', 2000);
          this.scheduleSave();
          this.syncInteractiveZones();
          this.refreshControlCenterSnapshot(true);
        }
      },
      onDeleteBranchAt: (bx, by) => {
        if (
          this.snowmen.removeBranchAt(bx, by, this.heightmap, this.getEffectiveObstacles(), this.sound, (sx, sy) => {
            this.snow.spawnSnowBurst(sx, sy, 10, 0, -24);
          })
        ) {
          this.controlCenter.showToast('🌿 已清理 1 根掉落小树枝', 1800);
          this.syncInteractiveZones();
          this.refreshControlCenterSnapshot(true);
        }
      },
      onClose: () => {
        this.syncInteractiveZones();
      },
    };

    // 0. 若正处于右键「拖拽移动」单对象跟随模式，再次右键直接无损取消并还原原位
    if (this.activeEntityDrag) {
      this.cancelEntityFollowDrag();
      return true;
    }

    // 1. 倒数日历
    const calData = this.calendar.getData();
    if (calData.placed) {
      const cr = this.calendar.getRect(obstacles);
      if (x >= cr.x && x <= cr.x + cr.width && y >= cr.y && y <= cr.y + cr.height) {
        this.sound.playToggleClick();
        this.controlCenter.showEntityEditorCard({ kind: 'calendar', data: { ...calData } }, x, y, {
          ...actions,
          onStartDrag: () => {
            this.startEntityFollowDrag({
              kind: 'calendar',
              snapshot: this.calendar.getPositionSnapshot(),
            });
          },
        });
        this.syncInteractiveZones();
        return true;
      }
    }

    // 2. 雪人
    const smId = this.snowmen.hitTestSnowman(x, y, this.heightmap, obstacles);
    if (smId) {
      const sm = this.snowmen.getSnowmanById(smId);
      if (sm) {
        this.snowmen.setSelectedId(smId);
        this.trees.setSelectedId(null);
        this.sound.playToggleClick();
        this.controlCenter.showEntityEditorCard({ kind: 'snowman', data: { ...sm } }, x, y, {
          ...actions,
          onStartDrag: () => {
            const snap = this.snowmen.getSnowmanPosition(smId, this.heightmap, this.getEffectiveObstacles());
            if (snap) {
              this.startEntityFollowDrag({ kind: 'snowman', id: smId, snapshot: snap });
            }
          },
        });
        this.syncInteractiveZones();
        this.refreshControlCenterSnapshot();
        return true;
      }
    }

    // 3. 散落雪球 / 掉落小树枝
    const smCue = this.snowmen.getHoverDeletable(x, y, this.heightmap, obstacles);
    if (smCue && smCue.kind === 'loose-ball') {
      const snapCounts = this.buildSnapshot().counts;
      const looseStack = this.snowmen.getLooseStackAt(x, y, this.heightmap, obstacles);
      this.sound.playToggleClick();
      this.controlCenter.showEntityEditorCard(
        {
          kind: 'loose-ball',
          x,
          y,
          hasTwoBallStack: snapCounts.hasTwoBallStack,
          ballCount: snapCounts.looseSnowballs,
        },
        x,
        y,
        {
          ...actions,
          onStartDrag: looseStack
            ? () => {
                const snap = this.snowmen.getLooseStackPosition(
                  looseStack.id,
                  this.heightmap,
                  this.getEffectiveObstacles()
                );
                if (snap) {
                  this.startEntityFollowDrag({ kind: 'loose-ball', id: looseStack.id, snapshot: snap });
                }
              }
            : undefined,
        }
      );
      this.syncInteractiveZones();
      return true;
    }
    if (smCue && smCue.kind === 'branch') {
      this.sound.playToggleClick();
      this.controlCenter.showEntityEditorCard({ kind: 'branch', x, y }, x, y, actions);
      this.syncInteractiveZones();
      return true;
    }

    // 4. 2D 摆放圣诞树
    const treeId = this.trees.hitTest(x, y, this.heightmap);
    if (treeId) {
      const tree = this.trees.getTrees().find((t) => t.id === treeId);
      if (tree) {
        this.trees.setSelectedId(treeId);
        this.snowmen.setSelectedId(null);
        this.sound.playToggleClick();
        this.controlCenter.showEntityEditorCard({ kind: 'tree', data: { ...tree } }, x, y, {
          ...actions,
          onStartDrag: () => {
            const origXRatio = this.trees.getTreeXRatio(treeId);
            if (origXRatio !== null) {
              this.startEntityFollowDrag({ kind: 'tree', id: treeId, origXRatio });
            }
          },
        });
        this.syncInteractiveZones();
        this.refreshControlCenterSnapshot();
        return true;
      }
    }

    // 5. 节日挂饰
    const ornament = this.garlands.getOrnamentAt(x, y);
    if (ornament) {
      this.sound.playToggleClick();
      this.controlCenter.showEntityEditorCard({ kind: 'ornament', data: { ...ornament } }, x, y, {
        ...actions,
        onStartDrag: () => {
          const snapshot = this.garlands.getOrnamentSnapshot(ornament.id);
          if (snapshot) {
            this.startEntityFollowDrag({
              kind: 'ornament',
              id: ornament.id,
              snapshot,
            });
          }
        },
      });
      this.syncInteractiveZones();
      return true;
    }

    // 6. 彩灯串（整段悬链线任意位置）
    const garland = this.garlands.getGarlandAt(x, y);
    if (garland) {
      this.sound.playToggleClick();
      this.controlCenter.showEntityEditorCard({ kind: 'garland', data: { ...garland } }, x, y, {
        ...actions,
        onStartDrag: () => {
          const snapshot = this.garlands.getGarlandAnchorSnapshot(garland.id);
          if (snapshot) {
            this.startEntityFollowDrag({
              kind: 'garland',
              id: garland.id,
              snapshot,
              lastX: this.mouseX || x,
              lastY: this.mouseY || y,
            });
          }
        },
      });
      this.syncInteractiveZones();
      return true;
    }

    // 右键空白处：自动收起已打开的编辑小卡片
    if (this.controlCenter.isEntityEditorOpen()) {
      this.controlCenter.hideEntityEditorCard();
      this.syncInteractiveZones();
    }
    return false;
  }

  /** 画布右键快捷删除（保留供橡皮擦模式与兼容调用） */
  public handleRightClickDelete(x: number, y: number): boolean {
    const obstacles = this.getEffectiveObstacles();
    // 1. 右键倒数日历 -> 收起并保留开门进度
    if (this.calendar.tryRightClickTakeDown(x, y, obstacles, this.sound)) {
      this.controlCenter.showToast('📥 已收起倒数日历，已开启的门号会被永久记住');
      this.scheduleSave();
      this.syncInteractiveZones();
      this.refreshControlCenterSnapshot(true);
      return true;
    }

    // 2. 右键雪人或未完成雪球 -> 雪粉消散移除
    const smRes = this.snowmen.removeSnowmanAt(x, y, this.sound, this.heightmap, obstacles, (sx, sy) => {
      this.snow.spawnSnowBurst(sx, sy, 14, 0, -32);
    });
    if (smRes.removed) {
      this.controlCenter.hideSnowmanPopover();
      this.controlCenter.showToast(
        smRes.kind === 'snowman' ? '⛄ 已右键温柔融化移除 1 只雪人' : '⚪ 已右键移除 1 个未完成雪球',
        2000
      );
      this.scheduleSave();
      this.syncInteractiveZones();
      this.refreshControlCenterSnapshot(true);
      return true;
    }

    // 3. 右键掉落小树枝 -> 移除
    if (
      this.snowmen.removeBranchAt(x, y, this.heightmap, obstacles, this.sound, (bx, by) => {
        this.snow.spawnSnowBurst(bx, by, 10, 0, -24);
      })
    ) {
      this.controlCenter.showToast('🌿 已右键移除 1 根小树枝', 1800);
      this.syncInteractiveZones();
      this.refreshControlCenterSnapshot(true);
      return true;
    }

    // 4. 右键额外摆放圣诞树 -> 移除
    const treeId = this.trees.hitTest(x, y, this.heightmap);
    if (treeId && this.trees.removeById(treeId)) {
      this.snow.spawnSnowBurst(x, y, 16, 0, -28);
      this.sound.playToggleClick();
      this.controlCenter.showToast('🎄 已右键移除 1 棵摆放圣诞树', 2000);
      this.scheduleSave();
      this.syncInteractiveZones();
      this.refreshControlCenterSnapshot(true);
      return true;
    }

    // 5. 右键手动彩灯（整段悬链线任意位置）或节日挂饰 -> 移除
    if (this.garlands.eraseAt(x, y, this.sound)) {
      this.controlCenter.showToast('✨ 已右键移除 1 处彩灯/挂饰', 2000);
      this.scheduleSave();
      this.syncInteractiveZones();
      this.refreshControlCenterSnapshot(true);
      return true;
    }

    return false;
  }

  /** 键盘 Delete / Backspace 快捷删除当前选中或光标悬停的任意已放置装饰 */
  public deleteSelectedEntity(): boolean {
    const smId = this.snowmen.getSelectedId();
    if (
      smId &&
      this.snowmen.removeSnowmanById(smId, this.sound, (sx, sy) => {
        this.snow.spawnSnowBurst(sx, sy, 14, 0, -30);
      })
    ) {
      this.controlCenter.hideSnowmanPopover();
      this.controlCenter.showToast('⛄ 已移除选中雪人', 1800);
      this.scheduleSave();
      this.syncInteractiveZones();
      this.refreshControlCenterSnapshot(true);
      return true;
    }

    // 若光标正悬停在任意可删除装饰上，按 Delete 直接移除光标处对象
    if (this.mouseActive && this.handleRightClickDelete(this.mouseX, this.mouseY)) {
      return true;
    }

    const selTree = this.trees.getSelectedTree();
    if (selTree && this.trees.removeById(selTree.id)) {
      this.sound.playToggleClick();
      this.controlCenter.showToast('🎄 已移除选中圣诞树', 1800);
      this.scheduleSave();
      this.syncInteractiveZones();
      this.refreshControlCenterSnapshot(true);
      return true;
    }

    return false;
  }

  /** 真实原生 WebView2 宿主判定（区分 Windows WebView2 与普通浏览器预览/自动化验图态） */
  private isNativeWebViewHost(): boolean {
    return typeof window !== 'undefined' && Boolean(window.chrome?.webview);
  }

  private getEffectiveObstacles(): ObstacleRect[] {
    const list: ObstacleRect[] = [];
    for (const obs of this.hostObstacles) {
      if (obs.kind === 'icon' && this.settings.iconSnowEnabled) {
        list.push(obs);
      } else if (isWindowObstacle(obs) && this.settings.windowSnowEnabled) {
        list.push(obs);
      }
    }
    if (!this.isNativeWebViewHost() && this.settings.windowSnowEnabled && this.previewMockWindows.length > 0) {
      list.push(...this.previewMockWindows);
    }
    return list;
  }

  /** 获取可供圣诞伙伴栖息行走与遮挡裁剪的全部软件窗口矩形（保留精确 zIndex；即使关闭窗雪依然追踪窗口！） */
  private getCompanionObstacles(): ObstacleRect[] {
    const list: ObstacleRect[] = [];
    for (const obs of this.hostObstacles) {
      if (isWindowObstacle(obs)) {
        list.push(obs);
      }
    }
    if (!this.isNativeWebViewHost() && this.previewMockWindows.length > 0) {
      list.push(...this.previewMockWindows);
    }
    return list;
  }

  /** 浏览器预览/验收辅助：注入自定义叠压模拟窗口（默认不开启，零侵入正常启动；支持点击提顶 zIndex 与拖窗） */
  public setPreviewMockWindows(windows: ObstacleRect[]): void {
    if (this.isNativeWebViewHost()) return;
    this.previewMockWindows = windows.map((w, idx) => ({
      ...w,
      kind: 'window',
      zIndex: typeof w.zIndex === 'number' ? w.zIndex : windows.length - idx,
    }));
    this.syncEffectiveObstacles(true);
    this.refreshControlCenterSnapshot();
  }

  /** 浏览器预览/验收辅助：一键召唤两个部分叠压的可拖拽模拟软件窗口（底层 zIndex=1、顶层 zIndex=2）验证多窗零穿模 */
  public spawnStackedPreviewWindows(): ObstacleRect[] {
    const w = this.width;
    const h = this.height;
    const backW = Math.min(440, Math.round(w * 0.34));
    const backH = Math.min(280, Math.round(h * 0.34));
    const frontW = Math.min(430, Math.round(w * 0.33));
    const frontH = Math.min(290, Math.round(h * 0.35));
    const backX = Math.max(48, Math.round(w * 0.16));
    const backY = Math.max(96, Math.round(h * 0.22));
    const frontX = Math.min(w - frontW - 48, backX + Math.round(backW * 0.46));
    const frontY = Math.max(76, backY - 26);

    const wins: ObstacleRect[] = [
      {
        id: 'preview-win-front',
        x: frontX,
        y: frontY,
        width: frontW,
        height: frontH,
        kind: 'window',
        label: 'Code Studio（顶层窗）',
        zIndex: 2,
        isForeground: true,
      },
      {
        id: 'preview-win-back',
        x: backX,
        y: backY,
        width: backW,
        height: backH,
        kind: 'window',
        label: 'Winter Notes（底层窗）',
        zIndex: 1,
        isForeground: false,
      },
    ];
    this.setPreviewMockWindows(wins);
    for (const win of wins) {
      for (let sx = win.x + 12; sx <= win.x + win.width - 12; sx += 8) {
        this.snow.depositOnCap(win.id, sx, 9);
      }
    }
    return this.previewMockWindows.map((item) => ({ ...item }));
  }

  public clearPreviewMockWindows(): void {
    this.draggingPreviewWin = null;
    this.previewMockWindows = [];
    this.syncEffectiveObstacles(true);
    this.refreshControlCenterSnapshot();
  }

  /** 将指定预览模拟窗口提到最顶层（刷新所有模拟窗的 zIndex 与 isForeground） */
  private bringPreviewWindowToFront(id: string): void {
    const idx = this.previewMockWindows.findIndex((w) => w.id === id);
    if (idx < 0) return;
    let maxZ = 0;
    for (const w of this.previewMockWindows) {
      maxZ = Math.max(maxZ, w.zIndex ?? 0);
    }
    const target = this.previewMockWindows[idx];
    const nextZ = maxZ + 1;
    this.previewMockWindows = this.previewMockWindows.map((w) => ({
      ...w,
      zIndex: w.id === target.id ? nextZ : w.zIndex ?? 1,
      isForeground: w.id === target.id,
    }));
    // 同时把顶层窗排到数组前方，保持与宿主 EnumWindows（顶层在前、zIndex 最大）契约完全一致
    this.previewMockWindows.sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0));
    this.syncEffectiveObstacles(false);
  }

  /** 浏览器预览态点击/拖动模拟软件窗口（按 zIndex 从顶到底命中，点中自动提顶，点标题栏可丝滑拖动） */
  private tryPointerDownPreviewWindow(x: number, y: number): boolean {
    if (this.isNativeWebViewHost() || this.previewMockWindows.length === 0) return false;
    const topDown = [...sortWindowsBackToFront(this.previewMockWindows)].reverse();
    for (const win of topDown) {
      if (x >= win.x && x <= win.x + win.width && y >= win.y && y <= win.y + win.height) {
        this.bringPreviewWindowToFront(win.id);
        if (y <= win.y + 36) {
          this.draggingPreviewWin = {
            id: win.id,
            offsetX: x - win.x,
            offsetY: y - win.y,
          };
          this.canvas.style.cursor = 'grabbing';
        }
        return true;
      }
    }
    return false;
  }

  private renderPreviewMockWindows(ctx: CanvasRenderingContext2D): void {
    if (this.isNativeWebViewHost() || this.previewMockWindows.length === 0) return;
    const ordered = sortWindowsBackToFront(this.previewMockWindows);
    for (const win of ordered) {
      ctx.save();
      const r = 12;
      ctx.shadowColor = win.isForeground ? 'rgba(4, 10, 24, 0.52)' : 'rgba(4, 10, 24, 0.34)';
      ctx.shadowBlur = win.isForeground ? 28 : 16;
      ctx.shadowOffsetY = win.isForeground ? 10 : 6;

      ctx.beginPath();
      ctx.roundRect(win.x, win.y, win.width, win.height, r);
      const bodyGrad = ctx.createLinearGradient(win.x, win.y, win.x, win.y + win.height);
      bodyGrad.addColorStop(0, win.isForeground ? '#1d2638' : '#172030');
      bodyGrad.addColorStop(1, win.isForeground ? '#131a28' : '#101724');
      ctx.fillStyle = bodyGrad;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      ctx.clip();
      // 标题栏
      ctx.fillStyle = win.isForeground ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.045)';
      ctx.fillRect(win.x, win.y, win.width, 34);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(win.x, win.y + 34.5);
      ctx.lineTo(win.x + win.width, win.y + 34.5);
      ctx.stroke();

      // 标题文字与模拟代码/文档占位行（便于视觉一眼确认顶层窗口内容区绝对零穿模）
      ctx.fillStyle = win.isForeground ? 'rgba(244, 248, 255, 0.92)' : 'rgba(216, 226, 242, 0.68)';
      ctx.font = '600 12px "Microsoft YaHei UI", system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(win.label ?? 'Application Window', win.x + 14, win.y + 17);

      // 右上角经典 Windows 三按钮（— □ ×）
      const btnY = win.y + 17;
      ctx.strokeStyle = 'rgba(232, 240, 255, 0.72)';
      ctx.lineWidth = 1.3;
      const closeCx = win.x + win.width - 20;
      const maxCx = win.x + win.width - 52;
      const minCx = win.x + win.width - 84;
      ctx.beginPath();
      ctx.moveTo(minCx - 5, btnY + 1);
      ctx.lineTo(minCx + 5, btnY + 1);
      ctx.strokeRect(maxCx - 4.5, btnY - 4.5, 9, 9);
      ctx.moveTo(closeCx - 4.5, btnY - 4.5);
      ctx.lineTo(closeCx + 4.5, btnY + 4.5);
      ctx.moveTo(closeCx + 4.5, btnY - 4.5);
      ctx.lineTo(closeCx - 4.5, btnY + 4.5);
      ctx.stroke();

      // 窗口正文微弱排布条，增强顶层窗口内容可读对比
      const lineCount = Math.min(7, Math.floor((win.height - 56) / 24));
      for (let i = 0; i < lineCount; i++) {
        const ly = win.y + 52 + i * 24;
        const lw = Math.max(64, (win.width - 56) * (0.42 + ((i * 37) % 52) / 100));
        ctx.fillStyle = i % 3 === 0 ? 'rgba(136, 198, 255, 0.14)' : 'rgba(255, 255, 255, 0.08)';
        ctx.beginPath();
        ctx.roundRect(win.x + 18, ly, lw, 9, 4.5);
        ctx.fill();
      }
      ctx.restore();

      // 外边框高光
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(win.x + 0.5, win.y + 0.5, win.width - 1, win.height - 1, r);
      ctx.strokeStyle = win.isForeground ? 'rgba(255, 255, 255, 0.26)' : 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
  }

  private startEntityFollowDrag(drag: NonNullable<SceneManager['activeEntityDrag']>): void {
    this.activeEntityDrag = drag;
    this.controlCenter.hideEntityEditorCard();
    this.canvas.style.cursor = 'grabbing';
    this.syncPointerCapture();
  }

  private updateEntityFollowDrag(x: number, y: number): boolean {
    const drag = this.activeEntityDrag;
    if (!drag) return false;
    const obstacles = this.getEffectiveObstacles();
    this.canvas.style.cursor = 'grabbing';
    switch (drag.kind) {
      case 'calendar':
        this.calendar.setCenterPosition(x, y);
        break;
      case 'snowman':
        this.snowmen.setSnowmanPosition(drag.id, x, y, this.heightmap, obstacles, false);
        break;
      case 'loose-ball':
        this.snowmen.setLooseStackPosition(drag.id, x, y, this.heightmap, obstacles, false);
        break;
      case 'tree':
        this.trees.setTreePositionByScreenX(drag.id, x);
        break;
      case 'ornament':
        this.garlands.setOrnamentPosition(drag.id, x, y, obstacles);
        break;
      case 'garland': {
        const dx = x - drag.lastX;
        const dy = y - drag.lastY;
        drag.lastX = x;
        drag.lastY = y;
        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
          this.garlands.moveGarlandBy(drag.id, dx, dy);
        }
        break;
      }
    }
    return true;
  }

  private commitEntityFollowDrag(x: number, y: number): boolean {
    const drag = this.activeEntityDrag;
    if (!drag) return false;
    const obstacles = this.getEffectiveObstacles();
    this.activeEntityDrag = null;
    switch (drag.kind) {
      case 'calendar':
        this.calendar.setCenterPosition(x, y);
        this.calendar.commitPosition(obstacles);
        break;
      case 'snowman':
        this.snowmen.setSnowmanPosition(drag.id, x, y, this.heightmap, obstacles, true, this.sound, (sx, sy) => {
          this.snow.spawnSnowBurst(sx, sy, 14, 0, -38);
        });
        break;
      case 'loose-ball':
        this.snowmen.setLooseStackPosition(drag.id, x, y, this.heightmap, obstacles, true, this.sound, (sx, sy) => {
          this.snow.spawnSnowBurst(sx, sy, 14, 0, -38);
        });
        break;
      case 'tree':
        this.trees.setTreePositionByScreenX(drag.id, x);
        break;
      case 'ornament':
        this.garlands.setOrnamentPosition(drag.id, x, y, obstacles);
        break;
      case 'garland': {
        const dx = x - drag.lastX;
        const dy = y - drag.lastY;
        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
          this.garlands.moveGarlandBy(drag.id, dx, dy);
        }
        break;
      }
    }
    this.sound.playToggleClick();
    this.updateCursor();
    this.scheduleSave();
    this.syncPointerCapture();
    this.syncInteractiveZones();
    this.refreshControlCenterSnapshot();
    return true;
  }

  private cancelEntityFollowDrag(): void {
    const drag = this.activeEntityDrag;
    if (!drag) return;
    const obstacles = this.getEffectiveObstacles();
    this.activeEntityDrag = null;
    switch (drag.kind) {
      case 'calendar':
        this.calendar.restorePositionSnapshot(drag.snapshot);
        break;
      case 'snowman':
        this.snowmen.restoreSnowmanPosition(drag.id, drag.snapshot, this.heightmap, obstacles);
        break;
      case 'loose-ball':
        this.snowmen.restoreLooseStackPosition(drag.id, drag.snapshot);
        break;
      case 'tree':
        this.trees.restoreTreeXRatio(drag.id, drag.origXRatio);
        break;
      case 'ornament':
        this.garlands.restoreOrnamentSnapshot(drag.id, drag.snapshot);
        break;
      case 'garland':
        this.garlands.restoreGarlandAnchorSnapshot(drag.id, drag.snapshot);
        break;
    }
    this.updateCursor();
    this.syncPointerCapture();
    this.syncInteractiveZones();
  }

  private syncEffectiveObstacles(syncZones = true): void {
    this.snow.setObstacles(this.getEffectiveObstacles(), this.settings.shakeToClearEnabled);
    if (syncZones) {
      this.syncInteractiveZones();
    }
  }

  private syncInteractiveZones(): void {
    if (this.standalonePanel || this.windowFxOverlay || !this.bridge.isWebViewHost()) return;
    const obstacles = this.getEffectiveObstacles();
    const zones: Array<{ x: number; y: number; width: number; height: number }> = [];

    // 1. 右下角控制胶囊、顶部工具状态条、雪人换装浮层与内嵌面板（如有）
    const dockRect = this.controlCenter.getDockPillRect();
    if (dockRect) zones.push(dockRect);
    const bannerRect = this.controlCenter.getToolBannerRect();
    if (bannerRect) zones.push(bannerRect);
    const popoverRect = this.controlCenter.getSnowmanPopoverRect();
    if (popoverRect) zones.push(popoverRect);
    const panelRect = this.controlCenter.getPanelRect();
    if (panelRect) zones.push(panelRect);

    // 2. 场上全部飘落待拾取的小树枝（支持在 Windows 桌面上直接抓起拖给雪人装手臂！）
    zones.push(...this.snowmen.getBranchInteractiveZones(this.heightmap, obstacles));

    // 3. 场上全部雪人与自主圣诞伙伴团（支持悬停、点击蹦跳、换装与拖拽换位！）
    zones.push(...this.companions.getInteractiveZones());
    for (const sm of this.snowmen.getSnowmenGeometry(this.heightmap, obstacles)) {
      const w = sm.radius * 2.6 + 24;
      const h = Math.max(48, sm.y - sm.topY + 16);
      zones.push({
        x: Math.round(sm.x - w * 0.5),
        y: Math.round(sm.topY - 8),
        width: Math.round(w),
        height: Math.round(h),
      });
    }

    // 4. 正在行驶的可爱迷你铲雪车（支持直接点击蹦跳鸣笛加速！）
    if (this.plow.isActive()) {
      const pp = this.plow.getPosition();
      zones.push({
        x: Math.round(pp.x - 82),
        y: Math.round(pp.y - 96),
        width: 164,
        height: 112,
      });
    }

    // 5. 已放置的 25 天倒数日历
    if (this.calendar.getData().placed) {
      zones.push(this.calendar.getRect(obstacles));
    }

    // 6. 场上全部已摆放的写实圣诞树（确保 Windows 桌面下每棵树都可点击切换灯光 & 右键删除！）
    zones.push(...this.trees.getInteractiveZones(this.heightmap));

    // 7. 场上全部彩灯串、挂饰与圣诞雪橇空投闪烁礼盒
    zones.push(...this.garlands.getInteractiveZones());
    zones.push(...this.fx.getGiftInteractiveZones());

    // 8. 真实地面雪层交互带（仅当地面有真实积雪 >= 6px 时贴合雪面高度上报，不扩大到无雪空中！）
    const avgGroundSnow = this.heightmap.getAverageDepth();
    if (avgGroundSnow >= 6) {
      let minSurfY = this.height;
      const samples = 16;
      for (let i = 0; i <= samples; i++) {
        const sx = (i / samples) * this.width;
        if (this.heightmap.getDepthAt(sx) >= 6) {
          minSurfY = Math.min(minSurfY, this.heightmap.getSurfaceY(sx));
        }
      }
      if (minSurfY < this.height) {
        const snowBandTop = Math.max(0, Math.round(minSurfY - 12));
        zones.push({
          x: 0,
          y: snowBandTop,
          width: Math.round(this.width),
          height: Math.max(16, Math.round(this.height - snowBandTop)),
        });
      }
    }

    // 9. 软件窗口顶雪条（启用窗雪时支持新窗口薄雪立即堆雪人，且避开右上角 180px 控制按钮区！）
    if (this.settings.windowSnowEnabled) {
      for (const obs of obstacles) {
        if (!isWindowObstacle(obs)) continue;
        const winSnow = this.snow.getWindowSnowDepth(obs.id);
        const padH = Math.round(Math.max(20, winSnow + 22));
        const usableW = Math.round(obs.width - 180 - 8);
        if (usableW >= 24) {
          zones.push({
            x: Math.round(obs.x + 8),
            y: Math.max(0, Math.round(obs.y - padH)),
            width: usableW,
            height: padH + 18,
          });
        }
      }
    }

    // 10. 硬裁除所有真实软件窗口右上角 180×56 控制按钮保护区（最小化/最大化/关闭永不被热区遮挡拦截！）
    const safeZones = this.subtractWindowCaptionControls(zones);

    const hash = JSON.stringify(safeZones);
    if (hash !== this.lastZonesHash) {
      this.lastZonesHash = hash;
      this.bridge.postToHost({ type: 'setInteractiveZones', zones: safeZones });
    }
  }

  /** 从交互热区列表中严格几何裁除全部软件窗口右上角 180×56 控制按钮区 */
  private subtractWindowCaptionControls(
    zones: Array<{ x: number; y: number; width: number; height: number }>
  ): Array<{ x: number; y: number; width: number; height: number }> {
    const forbidden: Array<{ x: number; y: number; width: number; height: number }> = [];
    for (const obs of this.hostObstacles) {
      if (!isWindowObstacle(obs)) continue;
      const safeW = Math.min(obs.width, 180);
      const safeH = Math.min(obs.height + 6, 56);
      if (safeW <= 0 || safeH <= 0) continue;
      const topY = Math.max(0, Math.round(obs.y - 4));
      forbidden.push({
        x: Math.round(obs.x + obs.width - safeW),
        y: topY,
        width: Math.round(safeW),
        height: Math.round(Math.max(safeH, obs.y + 56 - topY)),
      });
    }
    if (forbidden.length === 0) return zones;

    let current = zones;
    for (const cut of forbidden) {
      const cutX2 = cut.x + cut.width;
      const cutY2 = cut.y + cut.height;
      const next: Array<{ x: number; y: number; width: number; height: number }> = [];
      for (const z of current) {
        const zx2 = z.x + z.width;
        const zy2 = z.y + z.height;
        const ox1 = Math.max(z.x, cut.x);
        const oy1 = Math.max(z.y, cut.y);
        const ox2 = Math.min(zx2, cutX2);
        const oy2 = Math.min(zy2, cutY2);
        if (ox1 >= ox2 || oy1 >= oy2) {
          next.push(z);
          continue;
        }
        // 左侧保留区
        if (ox1 - z.x >= 6) {
          next.push({ x: z.x, y: z.y, width: ox1 - z.x, height: z.height });
        }
        // 右侧保留区
        if (zx2 - ox2 >= 6) {
          next.push({ x: ox2, y: z.y, width: zx2 - ox2, height: z.height });
        }
        // 中上保留区
        if (oy1 - z.y >= 6 && ox2 - ox1 >= 6) {
          next.push({ x: ox1, y: z.y, width: ox2 - ox1, height: oy1 - z.y });
        }
        // 中下保留区
        if (zy2 - oy2 >= 6 && ox2 - ox1 >= 6) {
          next.push({ x: ox1, y: oy2, width: ox2 - ox1, height: zy2 - oy2 });
        }
      }
      current = next;
    }
    return current;
  }

  private syncPointerCapture(): void {
    if (this.standalonePanel || this.windowFxOverlay || !this.bridge.isWebViewHost()) return;
    const active =
      this.activeEntityDrag !== null ||
      this.snowmen.isInteracting() ||
      this.companions.isInteracting() ||
      this.trees.isDragging() ||
      this.calendar.isDragging() ||
      (this.pointerDown && this.currentTool !== 'ambient');
    if (active !== this.lastPointerCaptureActive) {
      this.lastPointerCaptureActive = active;
      this.bridge.postToHost({ type: 'setPointerCapture', active });
    }
  }

  private recordMousePosition(x: number, y: number): void {
    const now = performance.now();
    const dt = Math.max(0.008, (now - this.lastMouseAt) / 1000);
    if (this.mouseActive && dt < 0.2) {
      const vx = (x - this.mouseX) / dt;
      const vy = (y - this.mouseY) / dt;
      this.mouseVx = this.mouseVx * 0.45 + vx * 0.55;
      this.mouseVy = this.mouseVy * 0.45 + vy * 0.55;
    } else {
      this.mouseVx = 0;
      this.mouseVy = 0;
    }
    this.mouseX = x;
    this.mouseY = y;
    this.mouseActive = true;
    this.lastMouseAt = now;
  }

  /** 依据当前老城雪街构图智能挑选圣诞树落位（优先左中开阔雪广场，避免遮挡右侧商铺大门） */
  private pickSmartTreeXRatio(): number {
    const existing = this.trees.getTrees();
    const candidates = this.background.isPhotorealTownActive(this.settings.wallpaperId)
      ? [0.25, 0.44, 0.15, 0.66, 0.35, 0.56]
      : [0.24, 0.76, 0.48, 0.16, 0.84, 0.62];
    for (const c of candidates) {
      if (existing.every((t) => Math.abs(t.xRatio - c) > 0.085)) {
        return c;
      }
    }
    return 0.16 + Math.random() * 0.64;
  }

  private getAllSceneSnapPoints() {
    const snaps = [...this.trees.getSnapPoints(this.heightmap)];
    if (this.background.isPhotorealTownActive(this.settings.wallpaperId)) {
      snaps.push(...this.background.getPhotorealSnapPoints(this.settings.wallpaperId));
    } else if (this.background.isProceduralInteractiveMode(this.settings.wallpaperId)) {
      snaps.push(...this.background.getSnapPoints());
    }
    return snaps;
  }

  private handlePointerDown(x: number, y: number): void {
    // 正在执行右键「拖拽移动」单对象跟随时，左键点击即确认落地安放！
    if (this.activeEntityDrag) {
      this.commitEntityFollowDrag(x, y);
      return;
    }

    // 内嵌控制中心打开时，点击画布空白处立即彻底隐藏控制面板
    if (!this.standalonePanel && this.controlCenter.isOpen()) {
      this.controlCenter.closeIfOpen();
      if (this.bridge.isWebViewHost()) {
        this.setEditMode(false, true);
      }
      return;
    }

    // 左键点击画布或开始拖拽时，自动收起右键编辑小卡片
    if (this.controlCenter.isEntityEditorOpen()) {
      this.controlCenter.hideEntityEditorCard();
      this.syncInteractiveZones();
    }

    const obstacles = this.getEffectiveObstacles();
    const sceneSnaps = this.getAllSceneSnapPoints();

    // 0. 任何模式下（除橡皮擦外），优先支持直接抓起雪地/窗顶的飘落小树枝拖给雪人装手臂（双击自动飞装！）
    if (this.currentTool !== 'eraser') {
      const branchHit = this.snowmen.tryPointerDownBranch(x, y, this.heightmap, obstacles, this.sound);
      if (branchHit.handled) {
        if (branchHit.autoFlying) {
          this.controlCenter.showToast('🌿 小树枝飞向雪人自动装上手臂啦！', 2200);
          this.scheduleSave();
        } else if (branchHit.noSnowmanHint) {
          this.controlCenter.showToast('⛄ 还没有雪人哦！先点右下角「⛄ 堆雪人」滚出雪人，再把树枝拖给它做手臂吧~', 3200);
        } else {
          this.canvas.style.cursor = 'grabbing';
        }
        return;
      }
    }

    if (this.currentTool === 'snowman') {
      const started = this.snowmen.beginRoll(x, y, this.heightmap, this.sound, obstacles, {
        requireSnowSurface: true,
        allowThinWindowSnow: this.settings.windowSnowEnabled,
        getWindowSnowDepth: (id, px) => this.snow.getWindowSnowDepth(id, px),
        onSeedWindowSnow: (id, px, amt) => this.snow.depositOnCap(id, px, amt ?? 5),
      });
      if (started) {
        this.refreshSelectedSnowmanPopover();
        this.refreshControlCenterSnapshot();
      }
      return;
    }

    if (this.currentTool === 'lights') {
      this.garlands.beginGarlandDrag(x, y, obstacles, sceneSnaps);
      return;
    }

    if (this.currentTool === 'ornament') {
      if (this.garlands.placeOrnament(x, y, obstacles, sceneSnaps, this.sound)) {
        this.scheduleSave();
        this.refreshControlCenterSnapshot();
      }
      return;
    }

    if (this.currentTool === 'tree') {
      if (this.trees.tryPointerDown(x, y, this.heightmap)) {
        this.refreshControlCenterSnapshot();
        return;
      }
      this.trees.addTree(x / this.width, 'md', { lightMode: this.settings.treeLightMode });
      this.sound.playGiftChime();
      this.scheduleSave();
      this.refreshControlCenterSnapshot();
      return;
    }

    if (this.currentTool === 'calendar') {
      if (!this.calendar.getData().placed) {
        this.calendar.setPlaced(true);
      }
      if (this.calendar.tryBeginDrag(x, y, obstacles, true)) {
        return;
      }
      // 直接移动到点击位置
      const d = this.calendar.getData();
      d.obstacleId = undefined;
      d.xRatio = Math.max(0.08, Math.min(0.92, x / this.width));
      d.yRatio = Math.max(0.14, Math.min(0.84, y / this.height));
      this.sound.playToggleClick();
      this.scheduleSave();
      this.syncInteractiveZones();
      return;
    }

    if (this.currentTool === 'eraser') {
      this.handleRightClickDelete(x, y);
      return;
    }

    // 漫游模式：
    // 1. 允许按住倒数日历屋顶拖拽移动
    if (this.calendar.tryBeginDrag(x, y, obstacles, false)) {
      return;
    }

    // 2. 点击倒数日历 25 扇门打开惊喜！
    const doorRes = this.calendar.tryClickDoor(x, y, obstacles, this.sound);
    if (doorRes.handled) {
      if (doorRes.message) {
        this.controlCenter.showToast(doorRes.message, 3200);
      }
      if (doorRes.specialCelebration) {
        this.fx.summonSleigh(this.sound);
        this.fx.launchBurstGroup(this.sound);
      }
      if (doorRes.status === 'opened') {
        this.scheduleSave();
        this.refreshControlCenterSnapshot();
      }
      return;
    }

    // 3. 漫游态支持直接按住任意雪人拎起物理搬移（不移动松手则为点击弹跳/换装）
    const smDown = this.snowmen.tryPointerDownSnowman(x, y, this.heightmap, obstacles, this.sound);
    if (smDown.handled) {
      this.canvas.style.cursor = 'grabbing';
      return;
    }

    // 3b. 漫游态直接点击/拖拽 6 位圣诞伙伴及伙伴自建迷你雪人（点击跳跃冒爱心，拖拽可放上软件窗口顶或地面）
    if (this.companions.handlePointerDown(x, y, this.sound)) {
      this.canvas.style.cursor = 'grabbing';
      this.syncPointerCapture();
      return;
    }

    // 4. 点击驯鹿雪橇空投的闪烁礼盒：爆开礼花并蹦出真实可互动圣诞物品（零画布/Toast 文字，优先于雪地滚球）
    if (this.fx.tryClickGift(x, y, this.sound, (ev) => this.handleGiftOpened(ev))) {
      this.syncInteractiveZones();
      return;
    }

    // 4b. 浏览器预览态若开启了叠压模拟窗口：点中窗口自动提顶 zIndex，按标题栏可拖动
    if (this.tryPointerDownPreviewWindow(x, y)) {
      return;
    }

    // 5. 雪层滚雪球：支持地面雪层（depth>=6px）及软件窗口顶雪（含新窗口薄雪起球 + 避开右上角窗控区）！
    const snowSurfaceHit = this.snowmen.findSnowBuildSurface(
      x,
      y,
      this.heightmap,
      obstacles,
      (id, px) => this.snow.getWindowSnowDepth(id, px),
      { allowThinWindowSnow: this.settings.windowSnowEnabled }
    );
    if (
      snowSurfaceHit &&
      !this.plow.hitTest(x, y) &&
      !this.trees.hitTest(x, y, this.heightmap) &&
      !this.background.hitTestHeroTree(x, y, this.settings.wallpaperId).hit
    ) {
      const started = this.snowmen.beginRoll(x, y, this.heightmap, this.sound, obstacles, {
        requireSnowSurface: true,
        allowThinWindowSnow: this.settings.windowSnowEnabled,
        getWindowSnowDepth: (id, px) => this.snow.getWindowSnowDepth(id, px),
        onSeedWindowSnow: (id, px, amt) => this.snow.depositOnCap(id, px, amt ?? 5),
      });
      if (started) {
        this.directSnowballRolling = true;
        this.canvas.style.cursor = 'grabbing';
        return;
      }
    }

    this.handleAmbientClick(x, y);
  }

  private handlePointerMove(x: number, y: number): void {
    // 右键「拖拽移动」单对象实时跟随模式（高优先级丝滑随动）
    if (this.updateEntityFollowDrag(x, y)) {
      return;
    }

    const obstacles = this.getEffectiveObstacles();
    const sceneSnaps = this.getAllSceneSnapPoints();

    this.calendar.updateHover(x, y, obstacles);

    // 鼠标轻扫右上角新海诚木廊琉璃风铃区域时，触发清脆风铃音效（带防抖冷却）
    if (
      !this.isTransparentOverlayActive() &&
      !this.standalonePanel &&
      !this.windowFxOverlay &&
      Math.hypot(this.mouseVx, this.mouseVy) > 70
    ) {
      const nowMs = performance.now();
      if (nowMs - this.lastChimeAt > 520 && this.background.hitTestVerandaChimes(x, y, this.settings.wallpaperId)) {
        this.lastChimeAt = nowMs;
        this.sound.playBell(0.32, 1.38 + Math.random() * 0.16);
      }
    }

    // 优先处理树枝拖拽与悬停高亮
    if (this.snowmen.tryPointerMoveBranch(x, y, this.heightmap, obstacles)) {
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    // 漫游态提拉拖拽雪人换位（带实时物理落点与稳固度投影环）
    if (this.snowmen.tryPointerMoveSnowman(x, y, this.heightmap, obstacles)) {
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    // 漫游态圣诞伙伴拖拽与悬停/快划逗弄互动（拖拽期间短路其他拖拽，悬停显示柔光环与抬头望向鼠标）
    if (this.currentTool === 'ambient' || this.companions.isDragging()) {
      if (this.companions.handlePointerMove(x, y, this.sound)) {
        this.canvas.style.cursor = 'grabbing';
        return;
      }
    }
    if (this.currentTool === 'ambient' || this.currentTool === 'snowman') {
      if (this.snowmen.isHoveringBranch() || (this.currentTool === 'ambient' && this.companions.isHovering())) {
        this.canvas.style.cursor = 'grab';
      } else {
        this.updateCursor();
      }
    }

    if (this.calendar.isDragging()) {
      this.calendar.tryMoveDrag(x, y);
      return;
    }

    if (this.trees.isDragging()) {
      this.trees.tryPointerMove(x);
      return;
    }

    if (this.draggingPreviewWin && !this.isNativeWebViewHost()) {
      const target = this.previewMockWindows.find((w) => w.id === this.draggingPreviewWin!.id);
      if (target) {
        const nextX = Math.max(0, Math.min(this.width - target.width, Math.round(x - this.draggingPreviewWin.offsetX)));
        const nextY = Math.max(20, Math.min(this.height - 60, Math.round(y - this.draggingPreviewWin.offsetY)));
        target.x = nextX;
        target.y = nextY;
        this.syncEffectiveObstacles(false);
      }
      return;
    }

    if (this.currentTool === 'lights') {
      this.garlands.updateHoverSnap(x, y, 'lights', obstacles, sceneSnaps);
      if (this.pointerDown) {
        this.garlands.moveGarlandDrag(x, y, obstacles, sceneSnaps);
      }
      return;
    }

    if (this.currentTool === 'ornament') {
      this.garlands.updateHoverSnap(x, y, 'ornament', obstacles, sceneSnaps);
      return;
    }

    this.garlands.updateHoverSnap(x, y, 'none', obstacles, sceneSnaps);

    if ((this.currentTool === 'snowman' || this.directSnowballRolling) && this.pointerDown) {
      this.snowmen.moveRoll(x, y, this.heightmap, this.sound, obstacles);
    }
  }

  private handlePointerUp(): void {
    const branchUp = this.snowmen.tryPointerUpBranch(
      this.heightmap,
      this.getEffectiveObstacles(),
      this.sound,
      (sx, sy) => {
        this.snow.spawnSnowBurst(sx, sy, 16, 0, -45);
      }
    );
    if (branchUp.handled) {
      this.updateCursor();
      if (branchUp.attached) {
        const sideLabel = branchUp.attached.side === 'left' ? '左' : '右';
        this.controlCenter.showToast(
          `🌿✨ 已用「${BRANCH_STYLE_LABEL[branchUp.attached.style]}」装好雪人的${sideLabel}手臂！`,
          2600
        );
        this.scheduleSave();
        this.refreshControlCenterSnapshot();
      }
      return;
    }

    const smUp = this.snowmen.tryPointerUpSnowman(
      this.heightmap,
      this.getEffectiveObstacles(),
      this.sound,
      (sx, sy) => {
        this.snow.spawnSnowBurst(sx, sy, 16, 0, -48);
      }
    );
    if (smUp.handled) {
      this.directSnowballRolling = false;
      this.updateCursor();
      if (smUp.moved || smUp.stackedMid) {
        if (smUp.state === 'tipping') {
          this.controlCenter.showToast('⛄ 哎呀！位置太靠窗沿重心悬空，雪人失衡翻滚跌落啦！', 2800);
        } else if (smUp.state === 'airborne') {
          this.controlCenter.showToast('⛄ 雪人自由落体着陆中~', 2000);
        }
        this.scheduleSave();
        this.syncInteractiveZones();
        this.refreshControlCenterSnapshot();
      } else if (smUp.snowmanId && this.editMode) {
        this.refreshSelectedSnowmanPopover();
        this.refreshControlCenterSnapshot();
      }
      return;
    }

    if (
      this.companions.handlePointerUp(
        this.mouseX,
        this.mouseY,
        this.getCompanionObstacles(),
        this.heightmap,
        this.sound
      )
    ) {
      this.updateCursor();
      this.syncPointerCapture();
      this.syncInteractiveZones();
      return;
    }

    if (this.calendar.tryEndDrag(this.getEffectiveObstacles())) {
      this.scheduleSave();
      this.syncInteractiveZones();
      return;
    }

    if (this.trees.tryPointerUp()) {
      this.scheduleSave();
      return;
    }

    if (this.draggingPreviewWin) {
      this.draggingPreviewWin = null;
      this.updateCursor();
      this.syncEffectiveObstacles(true);
      return;
    }

    if (this.currentTool === 'snowman' || this.directSnowballRolling) {
      this.directSnowballRolling = false;
      this.updateCursor();
      const res = this.snowmen.endRoll(
        this.sound,
        (sx, sy) => {
          this.snow.spawnSnowBurst(sx, sy, 18, 0, -55);
        },
        this.heightmap,
        this.getEffectiveObstacles()
      );
      if (res.createdSnowmanId) {
        this.lastSnowmenCount = this.snowmen.getSnowmanCount();
        this.snowmen.setSelectedId(null);
        this.controlCenter.hideSnowmanPopover();
        this.controlCenter.showToast('⛄✨ 活雪人堆好啦！稳住站好后它会自己溜达、和圣诞伙伴打雪仗哦~', 3600);
        this.scheduleSave();
        this.syncInteractiveZones();
        this.refreshControlCenterSnapshot(true);
      } else if (res.repositioned) {
        this.refreshSelectedSnowmanPopover();
        this.scheduleSave();
        this.syncInteractiveZones();
        this.refreshControlCenterSnapshot();
      } else if (res.stackedMid) {
        this.controlCenter.showToast('⛄ 第 2 个雪球躯干叠稳啦！再滚/拖第 3 球堆雪人头（或面板点 2 球成型）');
        this.refreshControlCenterSnapshot();
      } else if (res.placedBall) {
        this.controlCenter.showToast('⚪ 滚好了 1 个独立雪球！在它上方滚新球，或滚个小雪球直接拖上去叠高');
        this.refreshControlCenterSnapshot();
      }
      return;
    }

    if (this.currentTool === 'lights') {
      if (this.garlands.endGarlandDrag(this.getEffectiveObstacles(), this.sound)) {
        this.scheduleSave();
        this.refreshControlCenterSnapshot();
      }
    }
  }

  /** 日常挂机态或漫游模式下的单击彩蛋交互 */
  private handleAmbientClick(x: number, y: number): void {
    const obstacles = this.getEffectiveObstacles();

    // 0. 允许宿主挂机态直接点击倒数日历门！
    const doorRes = this.calendar.tryClickDoor(x, y, obstacles, this.sound);
    if (doorRes.handled) {
      if (doorRes.message) this.controlCenter.showToast(doorRes.message, 3200);
      if (doorRes.specialCelebration) {
        this.fx.summonSleigh(this.sound);
        this.fx.launchBurstGroup(this.sound);
      }
      if (doorRes.status === 'opened') {
        this.scheduleSave();
        this.refreshControlCenterSnapshot();
      }
      return;
    }

    // 1. 点击驯鹿飘落礼盒（开盒直接生成真实可互动圣诞装饰或物品，零漂浮文字）
    if (this.fx.tryClickGift(x, y, this.sound, (ev) => this.handleGiftOpened(ev))) {
      this.syncInteractiveZones();
      return;
    }

    // 2. 点击软件窗口边角圣诞挂饰或手动彩灯铃铛直接摇响
    if (this.windowDecor.tryClick(x, y, this.sound)) return;
    if (this.garlands.tryClickOrnament(x, y, this.sound)) return;

    // 3. 点击铲雪车按喇叭加速
    if (this.plow.hitTest(x, y)) {
      this.plow.onClick(this.sound);
      return;
    }

    // 4. 点击独立圣诞树：摇雪切灯 + 松针摇曳沙沙声 + 从树冠中下段真实枝干位置自然摇落 1 根小树枝
    const hitTreeId = this.trees.hitTest(x, y, this.heightmap);
    if (
      hitTreeId &&
      this.trees.tryAmbientClick(x, y, this.heightmap, this.sound, (sx, sy) => {
        this.snow.spawnSnowBurst(sx, sy, 26, 0, -35);
      })
    ) {
      this.sound.playTreeRustle(0.85);
      const tg = this.trees.getTreeGeometry(hitTreeId, this.heightmap);
      if (tg) {
        const bx = tg.cx + (Math.random() - 0.5) * tg.w * 0.28;
        const by = tg.baseY - tg.h * (0.34 + Math.random() * 0.16);
        this.snowmen.spawnFallingBranch(bx, by);
        this.syncInteractiveZones();
      }
      this.scheduleSave();
      this.refreshControlCenterSnapshot();
      return;
    }

    // 4a-0. 样例一写实老城圣诞雪街交互：点击老城商铺橱窗/钟楼切换璀璨暖光与静谧夜灯，点击门廊小松摇雪响铃并落枝
    if (!this.isTransparentOverlayActive() && this.background.isPhotorealTownActive(this.settings.wallpaperId)) {
      const townHit = this.background.tryClickPhotorealTown(x, y, this.settings.wallpaperId);
      if (townHit.handled) {
        if (townHit.kind === 'porch-pine') {
          const bx = townHit.fxX ?? x;
          const by = townHit.fxY ?? y;
          this.snow.spawnSnowBurst(bx, by, 22, this.settings.windStrength * 0.4, -34);
          this.snowmen.spawnFallingBranch(bx, by);
          this.sound.playTreeRustle(0.82);
          this.sound.playBell(0.62, 1.18);
          this.syncInteractiveZones();
          return;
        }
        if (townHit.kind === 'clock-tower') {
          this.sound.playBell(0.75, 0.86);
          return;
        }
        if (townHit.kind === 'building') {
          this.sound.playToggleClick();
          return;
        }
      }
    }

    // 4b. 点击原生或插画主圣诞树：弹性摇树、摇雪、清脆铃声与松针摇曳声并从树冠真实枝干位置摇落 1 根小树枝
    const heroTreeHit = this.background.hitTestHeroTree(x, y, this.settings.wallpaperId);
    if (heroTreeHit.hit && !this.isTransparentOverlayActive()) {
      this.snow.spawnSnowBurst(x, y, 26, this.settings.windStrength * 0.4, -38);
      this.snowmen.spawnFallingBranch(x, y);
      this.sound.playTreeRustle(0.85);
      this.sound.playBell(0.68, 1.15);
      this.syncInteractiveZones();
      return;
    }

    // 4c. 点击原生圣诞村暖光木屋/教堂：开关温暖窗灯！
    if (
      !this.isTransparentOverlayActive() &&
      this.background.tryClickNativeHouse(x, y, this.settings.wallpaperId, this.settings.houseLightsOn)
    ) {
      this.sound.playToggleClick();
      return;
    }

    // 5. 点击雪人开心弹跳（在编辑/预览态同时弹出快捷换装）
    const smHit = this.snowmen.hitTest(x, y, this.heightmap, obstacles);
    if (smHit) {
      this.snowmen.triggerHappyBounce(smHit, this.sound);
      this.snowmen.setSelectedId(smHit);
      if (this.editMode) {
        this.refreshSelectedSnowmanPopover();
        this.refreshControlCenterSnapshot();
      }
      return;
    }

    // 6. WinterGlow 程序化动态绘本模式下支持点击木屋与背景树
    if (this.background.isProceduralInteractiveMode(this.settings.wallpaperId)) {
      if (this.background.hitTestTree(x, y)) {
        const nextIdx = (TREE_MODES.indexOf(this.settings.treeLightMode) + 1) % TREE_MODES.length;
        this.patchSettings({ treeLightMode: TREE_MODES[nextIdx] }, true);
        this.background.triggerTreeShake();
        const tree = this.background.getTreeGeometry();
        this.snow.spawnSnowBurst(tree.cx, tree.baseY - tree.h * 0.55, 28, 0, -30);
        this.snowmen.spawnFallingBranch(tree.cx, tree.baseY - tree.h * 0.42);
        this.sound.playTreeRustle(0.85);
        this.sound.playBell(0.7, 1.15);
        this.syncInteractiveZones();
        return;
      }
      if (this.background.hitTestHouse(x, y)) {
        this.patchSettings({ houseLightsOn: !this.settings.houseLightsOn }, true);
        this.sound.playToggleClick();
        return;
      }
    }

    // 7. 空白夜空双击召唤驯鹿雪橇，单击绽放圣诞烟花
    this.controlCenter.hideSnowmanPopover();
    const now = performance.now();
    if (y < this.height * 0.34 && now - this.lastClickAt < 320) {
      this.fx.summonSleigh(this.sound);
    } else if (!this.isTransparentOverlayActive()) {
      this.fx.launchFirework(x, y, this.sound);
    }
    this.lastClickAt = now;
  }

  private refreshSelectedSnowmanPopover(): void {
    const id = this.snowmen.getSelectedId();
    if (!id || (!this.editMode && !this.controlCenter.isEntityEditorOpen()) || this.controlCenter.isOpen()) {
      this.controlCenter.hideSnowmanPopover();
      return;
    }
    const sm = this.snowmen.getSnowmanById(id);
    const geom = this.snowmen
      .getSnowmenGeometry(this.heightmap, this.getEffectiveObstacles())
      .find((g) => g.id === id);
    if (!sm || !geom) {
      this.controlCenter.hideSnowmanPopover();
      return;
    }
    this.controlCenter.showSnowmanPopover(sm, geom.x, geom.topY);
  }

  private buildSnapshot(): ControlCenterSnapshot {
    const gCounts = this.garlands.getCounts();
    const obstacles = this.getEffectiveObstacles();
    const localWindowsDetected = obstacles.filter((o) => o.kind === 'window').length;
    const windowsDetected =
      this.hostTrackedWindowCount !== null ? this.hostTrackedWindowCount : localWindowsDetected;
    const selectedSmId = this.snowmen.getSelectedId();
    const snowmenCount = this.snowmen.getSnowmanCount();
    const looseSnowballs = this.snowmen.getLooseStackCount();
    const branchesCount = this.snowmen.getBranchCount();
    const treesCount = this.trees.getTrees().length;
    const calendarPlaced = this.calendar.getData().placed;
    const cleanupCounts: CleanupCounts = {
      snowmen: snowmenCount,
      looseSnowballs,
      branches: branchesCount,
      trees: treesCount,
      garlands: gCounts.garlands,
      ornaments: gCounts.ornaments,
      calendarPlaced,
      decorationsTotal: treesCount + gCounts.garlands + gCounts.ornaments + (calendarPlaced ? 1 : 0),
      snowmenTotal: snowmenCount + looseSnowballs,
    };

    return {
      settings: {
        ...this.settings,
        companionCounts: { ...this.settings.companionCounts },
        soundChannels: { ...this.settings.soundChannels },
      },
      activeTool: this.currentTool,
      activeOrnamentKind: this.garlands.getActiveOrnamentKind(),
      calendar: this.calendar.serialize(),
      selectedSnowman: selectedSmId ? this.snowmen.getSnowmanById(selectedSmId) : null,
      selectedTree: this.trees.getSelectedTree(),
      counts: {
        garlands: gCounts.garlands,
        ornaments: gCounts.ornaments,
        snowmen: snowmenCount,
        looseSnowballs,
        hasTwoBallStack: this.snowmen.getLooseStacks().some((st) => st.balls.length === 2),
        trees: treesCount,
        windowsDetected,
        nextPlowSeconds: this.plow.getSecondsUntilNextPlow(this.settings.plowIntervalSec),
        plowActive: this.plow.isActive(),
      },
      cleanupCounts,
      companionTotal:
        (this.settings.companionEnabled === false ? 0 : this.companions.getTotalCount()) + snowmenCount,
      controlPanelOpen: this.hostControlPanelOpen || this.controlCenter.isOpen(),
      idlePreviewActive: this.idlePreviewActive,
    };
  }

  private refreshControlCenterSnapshot(forcePushHost = false): void {
    if (this.standalonePanel || this.windowFxOverlay) return;
    const snap = this.buildSnapshot();
    this.controlCenter.updateSnapshot(snap);
    if (this.bridge.isWebViewHost()) {
      const hash = JSON.stringify(snap);
      if (forcePushHost || hash !== this.lastPanelSnapshotHash) {
        this.lastPanelSnapshotHash = hash;
        this.bridge.postToHost({ type: 'panelSnapshot', snapshot: snap });
      }
    }
  }

  private scheduleSave(): void {
    if (this.standalonePanel || this.windowFxOverlay) return;
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      const gState = this.garlands.serialize();
      const full: PersistedSceneState = {
        version: CURRENT_SCENE_STATE_VERSION,
        settings: {
          ...this.settings,
          companionCounts: { ...this.settings.companionCounts },
          soundChannels: { ...this.settings.soundChannels },
        },
        snowmen: this.snowmen.serialize(),
        trees: this.trees.serialize(),
        garlands: gState.garlands,
        ornaments: gState.ornaments,
        calendar: this.calendar.serialize(),
      };
      saveLocalState(full);
      this.bridge.postToHost({ type: 'saveState', state: full });
    }, 320);
  }

  /** 圣诞伙伴滚雪球后自动堆雪人回调：直接交由 SnowmanSystem 堆出全桌面唯一统一材质的 DNA 活雪人 */
  private handleCompanionBuildSnowman(req: UnifiedSnowmanBuildRequest): void {
    if (this.windowFxOverlay || this.standalonePanel) return;
    if (this.snowmen.getSnowmanCount() >= MAX_UNIFIED_SNOWMEN) return;
    const obstacles = this.getEffectiveObstacles();
    const before = this.snowmen.getSnowmanCount();
    this.snowmen.spawnLiveSnowmanAt(
      req.x,
      this.heightmap,
      obstacles,
      this.sound,
      req.surface,
      req.obstacleId,
      { maxSnowmen: MAX_UNIFIED_SNOWMEN }
    );
    const after = this.snowmen.getSnowmanCount();
    if (after > before) {
      this.lastSnowmenCount = after;
      this.snow.spawnSnowBurst(req.x, req.y, 16, 0, -45);
      this.scheduleSave();
      this.syncInteractiveZones();
      this.refreshControlCenterSnapshot(true);
    }
  }

  /** 点击礼盒开盲盒：绝不弹文字，直接按权重与上限轮换生成真实可互动的桌面装饰/小树/活雪人/树枝/伙伴 */
  private handleGiftOpened(ev: GiftOpenEvent): void {
    if (this.windowFxOverlay || this.standalonePanel) return;
    const obstacles = this.getEffectiveObstacles();
    const sceneSnaps = this.getAllSceneSnapPoints();
    const x = Math.max(24, Math.min(this.width - 24, ev.x));
    const y = Math.max(24, Math.min(this.height - 24, ev.y));

    // 按上限检查与优雅降级策略确定本次实际开出的实体物品类型
    const eligibleCompanionKinds =
      this.settings.companionEnabled !== false
        ? ACTIVE_COMPANION_KINDS.filter(
            (k) => (this.settings.companionCounts[k] ?? 0) < MAX_GIFT_COMPANION_PER_KIND
          )
        : [];

    const canSpawn = (kind: GiftSurpriseKind): boolean => {
      if (kind === 'tree') return this.trees.getTrees().length < MAX_GIFT_TREES;
      if (kind === 'snowman') return this.snowmen.getSnowmanCount() < MAX_UNIFIED_SNOWMEN;
      if (kind === 'companion') return eligibleCompanionKinds.length > 0;
      return true;
    };

    let chosen: GiftSurpriseKind = ev.suggestedKind;
    if (!canSpawn(chosen)) {
      const fallbacks: GiftSurpriseKind[] = ['ornament', 'branch', 'tree', 'snowman', 'companion'];
      chosen = fallbacks.find((k) => canSpawn(k)) ?? 'ornament';
    }

    switch (chosen) {
      case 'ornament': {
        const prevKind = this.garlands.getActiveOrnamentKind();
        const ornKind = GIFT_ORNAMENT_POOL[Math.floor(Math.random() * GIFT_ORNAMENT_POOL.length)];
        const colorCandidates = [ev.ribbonColor, ev.boxColor, '#ffd166', '#e63946', '#2a9d8f', '#5ca8ff'].filter(
          Boolean
        );
        const ornColor = colorCandidates[Math.floor(Math.random() * colorCandidates.length)] || '#ffd166';
        this.garlands.setActiveOrnament(ornKind, ornColor);
        this.garlands.placeOrnament(x, Math.max(24, y - 14), obstacles, sceneSnaps, this.sound);
        this.garlands.setActiveOrnament(prevKind);
        break;
      }
      case 'tree': {
        const xRatio = Math.max(0.08, Math.min(0.92, x / Math.max(1, this.width)));
        this.trees.addTree(xRatio, 'sm', { lightMode: this.settings.treeLightMode });
        this.sound.playTreeRustle(0.76);
        break;
      }
      case 'snowman': {
        this.snowmen.spawnLiveSnowmanAt(x, this.heightmap, obstacles, this.sound, 'ground', undefined, {
          maxSnowmen: MAX_UNIFIED_SNOWMEN,
        });
        this.lastSnowmenCount = this.snowmen.getSnowmanCount();
        break;
      }
      case 'branch': {
        const styleA = GIFT_BRANCH_POOL[Math.floor(Math.random() * GIFT_BRANCH_POOL.length)];
        const styleB = GIFT_BRANCH_POOL[(GIFT_BRANCH_POOL.indexOf(styleA) + 1) % GIFT_BRANCH_POOL.length];
        const dropY = Math.max(36, y - 30);
        this.snowmen.spawnFallingBranch(Math.max(24, x - 16), dropY, styleA, -28);
        this.snowmen.spawnFallingBranch(Math.min(this.width - 24, x + 16), Math.max(32, dropY - 6), styleB, 28);
        break;
      }
      case 'companion': {
        const pickKind = eligibleCompanionKinds[Math.floor(Math.random() * eligibleCompanionKinds.length)];
        if (pickKind) {
          const base = this.getCompanionCountsForEngine();
          const nextCount = Math.min(MAX_COMPANIONS_PER_KIND, (base[pickKind] ?? 0) + 1);
          const nextCounts: CompanionCounts = { ...base, [pickKind]: nextCount, snowman: 0 };
          this.settings = { ...this.settings, companionEnabled: true, companionCounts: nextCounts };
          this.companions.applyConfig({ enabled: true, counts: nextCounts });
          this.sound.playCompanionChirp('happy');
        }
        break;
      }
    }

    this.snow.spawnSnowBurst(x, Math.max(24, y - 10), 20, 0, -68);
    this.scheduleSave();
    this.syncInteractiveZones();
    this.refreshControlCenterSnapshot(true);
  }

  /** 雪橇空投物理礼盒砸中地面/窗顶物体时触发：砸中圣诞树绝不消失而是弹性摇树弹开礼盒，其余地面物体保持砸散移除（零文字弹窗） */
  private handleGiftImpact(impact: GiftImpactEvent): GiftImpactResult {
    const obstacles = this.getEffectiveObstacles();
    const { x, y, radius } = impact;

    // 1. 优先检测 2D 独立圣诞树：礼物砸到树，树绝不消失！触发弹性摇树 + 树冠雪雾 + 松针摇曳声，礼盒弹开落至树下雪地
    if (impact.surface === 'ground') {
      const hitTree = this.trees.findTreeAt(x, y, this.heightmap, radius + 12);
      if (hitTree) {
        const impulseDir = Math.abs(impact.vx) > 12 ? Math.sign(impact.vx) : x >= hitTree.cx ? 1 : -1;
        const bounced = this.trees.bounceTreeById(hitTree.id, impulseDir, this.heightmap, this.sound);
        if (bounced) {
          this.snow.spawnSnowBurst(bounced.cx, bounced.midY, 24, impulseDir * 24, -46);
          return { hitObject: true, objectLabel: '圣诞树', bounceOff: true };
        }
      }
    }

    // 2. 手堆活雪人 / 未完成雪球 / 掉落树枝
    const smHit = this.snowmen.removeAtImpact(
      x,
      y,
      radius + 14,
      this.heightmap,
      obstacles,
      this.sound,
      (sx, sy) => this.snow.spawnSnowBurst(sx, sy, 22, impact.vx * 0.2, -64)
    );
    if (smHit.removed) {
      const label = smHit.label ?? '雪人';
      this.lastSnowmenCount = this.snowmen.getSnowmanCount();
      this.controlCenter.hideSnowmanPopover();
      this.snow.spawnSnowBurst(smHit.x ?? x, smHit.y ?? y, 22, impact.vx * 0.22, -72);
      this.sound.playGiftImpact();
      this.sound.playSnowShatter(0.8);
      this.scheduleSave();
      this.syncInteractiveZones();
      this.refreshControlCenterSnapshot(true);
      return { hitObject: true, objectLabel: label };
    }

    // 3. 落地或触碰范围内的节日挂饰
    const ornaments = this.garlands.serialize().ornaments;
    for (const orn of ornaments) {
      const pos = this.garlands.getOrnamentPosition(orn.id);
      if (!pos) continue;
      if (Math.hypot(pos.x - x, pos.y - y) <= radius + 28) {
        if (this.garlands.removeOrnamentById(orn.id, this.sound)) {
          this.snow.spawnSnowBurst(pos.x, pos.y, 18, impact.vx * 0.2, -55);
          this.sound.playGiftImpact();
          this.sound.playSnowShatter(0.6);
          this.scheduleSave();
          this.syncInteractiveZones();
          this.refreshControlCenterSnapshot(true);
          return { hitObject: true, objectLabel: '节日挂饰' };
        }
      }
    }

    // 4. 地面/窗顶自主伙伴
    const compHit = this.companions.removeGroundEntityAtImpact(x, y, radius + 16, this.sound);
    if (compHit.removed) {
      const label = compHit.label ?? '圣诞伙伴';
      if (compHit.kind && compHit.kind !== 'built-snowman') {
        this.settings = {
          ...this.settings,
          companionCounts: { ...this.companions.getConfig().counts, snowman: 0 },
        };
      }
      this.snow.spawnSnowBurst(compHit.x ?? x, compHit.y ?? y, 24, impact.vx * 0.22, -72);
      this.sound.playGiftImpact();
      this.sound.playSnowShatter(0.75);
      this.scheduleSave();
      this.syncInteractiveZones();
      this.refreshControlCenterSnapshot(true);
      return { hitObject: true, objectLabel: label };
    }

    return { hitObject: false };
  }

  private collectSceneTreeXs(): number[] {
    const xs = this.trees.getTrees().map((t) => t.xRatio * this.width);
    if (!this.isTransparentOverlayActive() && this.background.isProceduralInteractiveMode(this.settings.wallpaperId)) {
      xs.push(this.background.getTreeGeometry().cx);
    }
    return xs;
  }

  private update(dt: number): void {
    this.elapsedSec += dt;

    const nowMs = performance.now();
    const idleMs = nowMs - this.lastMouseAt;
    if (idleMs > 120) {
      this.mouseVx *= Math.pow(0.05, dt);
      this.mouseVy *= Math.pow(0.05, dt);
    }
    if (idleMs > 4000) {
      this.mouseActive = false;
    }

    const obstacles = this.getEffectiveObstacles();
    const companionObstacles = this.getCompanionObstacles();

    // 置顶 100% 穿透透明窗口特效伴生层（?windowFxOverlay=1）：更新窗雪/冰凌、彩条、窗顶活雪人与窗顶伙伴物理（保持静音）！
    if (this.windowFxOverlay) {
      if (this.settings.bottomSnowEnabled) {
        this.heightmap.accumulateOverTime(dt, this.settings.snowing, this.settings.snowDensity);
      }
      this.heightmap.update(dt, this.settings.windStrength);
      this.snow.update(
        dt,
        this.elapsedSec,
        this.settings,
        this.heightmap,
        this.mouseX,
        this.mouseY,
        this.mouseVx,
        this.mouseVy,
        this.mouseActive
      );
      this.windowDecor.update(
        dt,
        this.elapsedSec,
        obstacles,
        this.settings.windStrength,
        this.mouseX,
        this.mouseY,
        this.mouseVx,
        this.mouseVy,
        this.mouseActive,
        undefined,
        {
          getSnowDepth: (id) => this.snow.getCapDepthAt(id),
          getKinematics: (id) => this.snow.getWindowKinematics(id),
          onFrostShake: (sx, sy, vx, vy, count) => this.snow.spawnSnowBurst(sx, sy, count, vx, vy),
        }
      );
      this.companions.setPeerPositions(this.snowmen.getPeerPositions(this.heightmap, obstacles));
      this.snowmen.setPeerPositions(this.companions.getPeerPositions());
      this.snowmen.update(dt, this.heightmap, obstacles, this.settings.windStrength);
      this.companions.update(dt, this.heightmap, companionObstacles, this.settings.windStrength);
      for (const hit of this.companions.consumeExternalHits()) {
        this.snowmen.notifySnowballHit(hit.targetId, hit.x, hit.y);
      }
      for (const hit of this.snowmen.consumeExternalHits()) {
        this.companions.notifySnowballHit(hit.targetId, hit.x, hit.y);
      }
      return;
    }

    const liveDpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    if (Math.abs(liveDpr - this.dpr) > 0.01) {
      this.resize();
    }

    const useGlobalParallax = this.hasGlobalMouse && nowMs - this.lastGlobalMouseAt < 4500;
    const normX = useGlobalParallax
      ? this.globalMouseNormX
      : this.mouseActive
        ? this.mouseX / this.width
        : 0.5;
    const normY = useGlobalParallax
      ? this.globalMouseNormY
      : this.mouseActive
        ? this.mouseY / this.height
        : 0.5;
    const parallaxActive = useGlobalParallax || this.mouseActive;

    // 同步顶层用户装饰暖光源数量（写实圣诞树 + 手动彩灯 + 提灯雪人）回馈给老城雪街，形成双向光影呼应！
    const lanternSnowmen = this.snowmen
      .serialize()
      .filter((s) => s.prop === 'lantern').length;
    this.background.setUserWarmthCount(
      this.trees.getTrees().length * 1.4 + this.garlands.getCounts().garlands * 0.7 + lanternSnowmen * 0.6
    );
    this.background.update(dt, normX, normY, this.settings, parallaxActive);
    if (this.settings.bottomSnowEnabled) {
      this.heightmap.accumulateOverTime(dt, this.settings.snowing, this.settings.snowDensity);
    }
    this.heightmap.update(dt, this.settings.windStrength);
    this.snow.update(
      dt,
      this.elapsedSec,
      this.settings,
      this.heightmap,
      this.mouseX,
      this.mouseY,
      this.mouseVx,
      this.mouseVy,
      this.mouseActive
    );
    this.windowDecor.update(
      dt,
      this.elapsedSec,
      obstacles,
      this.settings.windStrength,
      this.mouseX,
      this.mouseY,
      this.mouseVx,
      this.mouseVy,
      this.mouseActive,
      this.sound,
      {
        getSnowDepth: (id) => this.snow.getCapDepthAt(id),
        getKinematics: (id) => this.snow.getWindowKinematics(id),
        onFrostShake: (sx, sy, vx, vy, count) => this.snow.spawnSnowBurst(sx, sy, count, vx, vy),
      }
    );

    // 先推进萌系可调速铲雪车，提取精确碰撞边界供活雪人与圣诞伙伴分级反应（跳起越顶 vs 被铲推滑行）
    const groundSnowmen = this.snowmen
      .getSnowmenGeometry(this.heightmap, obstacles)
      .filter((g) => !g.onWindow);
    this.plow.update(dt, this.settings, this.heightmap, groundSnowmen, this.sound);
    const plowZone = this.plow.getCollisionZone();

    // 手堆活雪人 ↔ 圣诞伙伴团双向位置同步、雪球互扔命中联动与圣诞树欣赏
    const treeXs = this.collectSceneTreeXs();
    this.companions.setPeerPositions(this.snowmen.getPeerPositions(this.heightmap, obstacles));
    this.snowmen.setPeerPositions(this.companions.getPeerPositions());
    this.snowmen.update(
      dt,
      this.heightmap,
      obstacles,
      this.settings.windStrength,
      this.sound,
      (sx, sy) => {
        this.snow.spawnSnowBurst(sx, sy, 12, 0, -36);
      },
      plowZone
    );
    this.companions.update(
      dt,
      this.heightmap,
      companionObstacles,
      this.settings.windStrength,
      this.sound,
      plowZone,
      { treeXs }
    );
    for (const hit of this.companions.consumeExternalHits()) {
      this.snowmen.notifySnowballHit(hit.targetId, hit.x, hit.y, this.sound);
    }
    for (const hit of this.snowmen.consumeExternalHits()) {
      this.companions.notifySnowballHit(hit.targetId, hit.x, hit.y, this.sound);
    }

    const curSnowmenCount = this.snowmen.getSnowmanCount();
    if (curSnowmenCount !== this.lastSnowmenCount) {
      const shatteredOrDropped = curSnowmenCount < this.lastSnowmenCount;
      this.lastSnowmenCount = curSnowmenCount;
      if (shatteredOrDropped) {
        this.scheduleSave();
        this.syncInteractiveZones();
        this.refreshControlCenterSnapshot(true);
      }
    }
    this.trees.update(dt, this.settings.windStrength);
    this.calendar.update(dt, this.heightmap);

    const plowActiveNow = this.plow.isActive();
    if (plowActiveNow) {
      const pPos = this.plow.getPosition();
      this.lastPlowDir = pPos.dir;
      this.lastPlowYRatio = pPos.y / Math.max(1, this.height);
    }
    if (plowActiveNow !== this.lastPlowActive) {
      const justFinished = this.lastPlowActive && !plowActiveNow;
      this.lastPlowActive = plowActiveNow;
      // 多屏联动：铲雪车开出本屏边界时，立刻向宿主上报跨屏接力，由相邻显示器无缝继续清雪！
      if (justFinished && this.monitorLayout && this.monitorLayout.count > 1) {
        this.bridge.sendCrossScreenRelay({
          kind: 'snowplow',
          fromIndex: this.monitorLayout.index,
          direction: this.lastPlowDir,
          yRatio: this.lastPlowYRatio,
        });
      }
      this.refreshControlCenterSnapshot();
    }

    this.garlands.update(
      dt,
      this.elapsedSec,
      this.settings,
      obstacles,
      this.mouseX,
      this.mouseY,
      this.mouseVx,
      this.mouseVy,
      this.mouseActive,
      this.sound,
      this.heightmap
    );
    this.fx.update(dt, this.elapsedSec, this.sound, companionObstacles, this.heightmap, (impact) =>
      this.handleGiftImpact(impact)
    );

    // 驱动场景感知冬夜环境音效（风声动态调制、大风松针摇曳与远景风铃微响、雪橇巡航协同）
    const sleighState = this.fx.getSleighDebugState();
    const gCounts = this.garlands.getCounts();
    const ambientTreeCount =
      (this.isTransparentOverlayActive() ? 0 : 1) +
      this.trees.getTrees().length;
    const ambientBellDecorCount =
      gCounts.garlands +
      gCounts.ornaments +
      (this.settings.windowDecorEnabled ? this.windowDecor.getDecoratedWindowIds().length : 0);
    const ambientCtx: SceneAmbientAudioContext = {
      snowing: this.settings.snowing,
      windStrength: this.settings.windStrength,
      treeCount: ambientTreeCount,
      bellDecorCount: ambientBellDecorCount,
      sleighActive: sleighState.active,
      sleighProgress: sleighState.progress,
    };
    this.sound.updateAmbient(dt, ambientCtx);

    if (this.settings.mouseWindEnabled && this.mouseActive) {
      this.trail.emit(this.mouseX, this.mouseY, this.mouseVx, this.mouseVy, dt);
    }
    this.trail.update(dt);

    // 实时同步 Windows 宿主交互热区与拖拽穿透锁，确保桌面随时可抓树枝/点雪人/点铲雪车/点控制入口！
    this.syncPointerCapture();
    this.zonesSyncAccum += dt;
    if (this.zonesSyncAccum >= 0.12) {
      this.zonesSyncAccum = 0;
      this.syncInteractiveZones();
    }
  }

  private render(): void {
    const ctx = this.ctx;
    ctx.save();
    try {
      this.renderInternal(ctx);
    } finally {
      ctx.restore();
    }
  }

  private renderInternal(ctx: CanvasRenderingContext2D): void {
    const t = this.elapsedSec;
    const obstacles = this.getEffectiveObstacles();

    // 置顶 100% 穿透透明窗口特效层（?windowFxOverlay=1）：
    // - 绘制软件窗口顶雪、晶莹冰凌、窗顶圣诞彩条与窗顶圣诞伙伴；
    // - 仅在有真实软件窗口贴近或覆盖底部任务栏区域时，按窗口水平区间按需绘制洁白任务栏雪台，
    //   避免空桌面上不透明雪台遮住底层壁纸里的铲雪车、圣诞树底与底雪圣诞伙伴，彻底杜绝穿帮与重影！
    if (this.windowFxOverlay) {
      ctx.clearRect(0, 0, this.width, this.height);
      const companionObstacles = this.getCompanionObstacles();
      const bottomCoveringWins = companionObstacles.filter(
        (o) => o.isMaximized || o.y + o.height >= this.height - 96
      );
      if (this.settings.bottomSnowEnabled && bottomCoveringWins.length > 0) {
        const hasMaximized = bottomCoveringWins.some((o) => o.isMaximized);
        if (hasMaximized) {
          this.heightmap.renderTaskbarSnowShelf(ctx, t, true, { heightScale: 0.78, drapedLip: true });
        } else {
          ctx.save();
          ctx.beginPath();
          for (const win of bottomCoveringWins) {
            const rx = Math.max(0, win.x);
            const rw = Math.max(0, Math.min(this.width, win.x + win.width) - rx);
            if (rw > 4) {
              ctx.rect(rx, 0, rw, this.height);
            }
          }
          ctx.clip();
          this.heightmap.renderTaskbarSnowShelf(ctx, t, true, { heightScale: 0.78, drapedLip: true });
          ctx.restore();
        }
      }
      this.snow.renderWindowOverlayOnly(ctx, false, this.settings.windowIciclesEnabled, t);
      this.windowDecor.render(ctx, t, obstacles);
      this.snowmen.renderWindowLayer(ctx, obstacles, t, false, this.heightmap);
      this.companions.renderWindowLayer(ctx, t, companionObstacles);
      return;
    }

    const forceTransparent = this.isTransparentOverlayActive();
    const idleWpOverride =
      this.idleActive || this.idlePreviewActive
        ? this.settings.idleWallpaperId || DEFAULT_SETTINGS.wallpaperId
        : undefined;
    const activeWpId = idleWpOverride ?? this.settings.wallpaperId;
    const activeDepthCfg = forceTransparent ? undefined : getWallpaperById(activeWpId).depthConfig;
    const goldenStardust = activeDepthCfg?.goldenStardust ?? 0;
    const flakeSizeScale = (this.settings.snowSize || 100) / 100;
    const pOff = this.background.getParallaxOffset();
    const snowPx = forceTransparent ? 0 : pOff.x;
    const snowPy = forceTransparent ? 0 : pOff.y;

    // 透明伴侣模式每帧必须清除透明缓冲，避免残留拖影
    ctx.clearRect(0, 0, this.width, this.height);

    // L0：2.7K 高清阿尔卑斯城堡广场 / 写实动态循环底图 + 极光 + 建筑灯火 + 烟囱炊烟
    this.background.renderBackdrop(ctx, t, this.settings, forceTransparent, idleWpOverride);

    // L1：写实景深穿梭圣诞老人驯鹿雪橇 + 三层远山/哥特尖塔/半木屋脊像素级真实遮挡！
    this.fx.renderSleighOnly(ctx, t);
    if (!forceTransparent) {
      const sleighOcc = this.fx.getSleighOccluderLayer();
      if (sleighOcc !== 'none' && this.background.hasPhotorealDepthOccluders(activeWpId)) {
        this.background.renderPhotorealDepthOccluder(ctx, activeWpId, sleighOcc);
      }
    }
    this.fx.renderFireworksAndBlessings(ctx, t, false);
    this.snow.renderFarSnow(ctx, flakeSizeScale, snowPx, snowPy);

    // L2：哔站式独立中景木屋侧翼 (0.76x，若场景配置了独立中景层)
    this.background.renderMidParallaxLayer(ctx, t, this.settings, forceTransparent, idleWpOverride);

    // L3：中景柔焦飘雪与梦幻暖金星尘 (0.98x，穿插在极前景雪松框景之前！)
    this.snow.renderMidSnow(ctx, flakeSizeScale, snowPx, snowPy, goldenStardust);
    this.background.renderLandmarks(ctx, t, this.settings, forceTransparent, idleWpOverride);

    // L4：极前景色调匹配雪松视差框景 (1.62x~1.66x 哔站级最高层间位移 + 红金微灯 + 随风轻摇！)
    this.background.renderNearParallaxLayer(ctx, t, this.settings, forceTransparent, idleWpOverride);

    // L5：桌面核心互动层 —— 固定路面底雪与双排车辙印（+ 浏览器按需叠压预览窗口外壳，严格按 zIndex 从底到顶绘制）
    this.heightmap.render(ctx, t, this.settings.bottomSnowEnabled, activeDepthCfg?.snowTint, true);
    if (!this.idlePreviewActive && !this.isNativeWebViewHost() && this.previewMockWindows.length > 0) {
      this.renderPreviewMockWindows(ctx);
    }

    // L6：真实/模拟软件窗口顶边立体雪檐、晶莹冰凌与物理悬链线圣诞彩条/边角挂饰（若宿主已启置顶伴生透明特效层，则底层跳过软件窗口叠加防重影！）
    const skipWinOverlay = this.hostFxOverlayActive && !forceTransparent;
    this.snow.renderObstacleCaps(
      ctx,
      this.editMode && !this.idlePreviewActive,
      this.settings.windowIciclesEnabled,
      t,
      skipWinOverlay
    );
    if (!this.idlePreviewActive && !skipWinOverlay) {
      this.windowDecor.render(ctx, t, obstacles);
    }

    // L7：固定地基的写实圣诞树与手堆活雪人 -> 前景粘滞半埋覆雪层 -> 萌系迷你铲雪车 -> 圣诞伙伴团 -> 前景物理礼盒
    this.trees.render(ctx, t, this.heightmap, this.editMode && this.currentTool === 'tree');
    if (skipWinOverlay) {
      this.snowmen.renderGroundLayer(
        ctx,
        this.heightmap,
        t,
        this.editMode && !this.idlePreviewActive,
        obstacles
      );
    } else {
      this.snowmen.render(ctx, t, this.heightmap, this.editMode && !this.idlePreviewActive, obstacles);
    }
    this.heightmap.renderForegroundBurialOverlay(
      ctx,
      t,
      this.settings.bottomSnowEnabled,
      activeDepthCfg?.snowTint
    );
    this.plow.render(ctx, t);

    // L7b：自主 AI 圣诞伙伴团（双层无重影策略：宿主伴生置顶层激活时主画布只绘底雪层，非置顶态显式传入最新 companionObstacles 确保 Z-order 零延迟对齐）
    if (!this.idlePreviewActive) {
      if (skipWinOverlay) {
        this.companions.renderGroundLayer(ctx, t);
      } else {
        this.companions.renderGroundLayer(ctx, t);
        this.companions.renderWindowLayer(ctx, t, this.getCompanionObstacles());
      }
    }

    // L7c：圣诞老人雪橇空投物理礼盒、碰撞雪雾冲击波与礼花（前景层绘制，确保不被窗雪/底雪遮挡）
    this.fx.renderGifts(ctx, t);

    // L8：可选 25 天倒数日历（默认关闭，用户主动开启后显示）
    this.calendar.render(ctx, t, obstacles, this.editMode && this.currentTool === 'calendar');

    // L9：用户手动拉设的物理光学彩灯与挂饰（默认纯净留白）
    this.garlands.render(ctx, t, this.editMode && !this.idlePreviewActive, obstacles, this.settings);

    // L10：贴镜头大光圈散景雪花与柔金星尘 (1.96x 最高视差掠过！)、碎雪雾、下坠雪块冰凌、电影微暗角与星尘拖尾
    this.snow.renderFrontSnow(ctx, flakeSizeScale, snowPx, snowPy, goldenStardust, skipWinOverlay);
    this.background.renderForegroundAtmosphere(ctx, t, this.settings, forceTransparent, idleWpOverride);
    if (!this.idlePreviewActive && !this.pointerDown && this.mouseActive && !this.controlCenter.isOpen()) {
      this.renderHoverDeleteCue(ctx, t, obstacles);
    }
    if (this.settings.mouseWindEnabled) {
      this.trail.render(ctx);
    }
  }

  /**
   * 探测鼠标悬停的任意用户可删除装饰，并绘制极克制的柔和微光环与「右键移除」徽标，
   * 让所有可删物体（雪人/雪球/小树枝/圣诞树/彩灯/挂饰/日历）交互反馈 100% 明确统一。
   */
  /**
   * 鼠标悬停交互物体时保持画面纯净：
   * 彻底移除绕物体的虚线圆环/圆弧轮廓与多余文字胶囊，仅依靠鼠标指针样式反馈。
   */
  private renderHoverDeleteCue(
    _ctx: CanvasRenderingContext2D,
    _timeSec: number,
    _obstacles: ObstacleRect[]
  ): void {
    // 故意留空：不绘制任何绕交互物体的圆弧/圆环轮廓或浮窗文字
  }
}
