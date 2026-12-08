import type {
  CrossScreenRelayPayload,
  HostEnvironment,
  HostToWebMessage,
  MultiMonitorMode,
  TreeLightMode,
  WallpaperSettings,
  WebToHostMessage,
  WorkAreaInsets,
} from '../types';

declare global {
  interface Window {
    chrome?: {
      webview?: {
        postMessage(message: unknown): void;
        addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
        removeEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
      };
    };
    wallpaperPropertyListener?: {
      applyUserProperties?: (properties: Record<string, { value?: unknown }>) => void;
      setPaused?: (isPaused: boolean) => void;
    };
    livelyPropertyListener?: (name: string, val: unknown) => void;
    __WINTERGLOW_ENV__?: HostEnvironment;
    __WINTERGLOW_PANEL_MODE__?: boolean;
    __WINTERGLOW_FX_OVERLAY__?: boolean;
  }
}

type MessageHandler = (msg: HostToWebMessage) => void;

const TREE_MODE_LIST: TreeLightMode[] = ['warm', 'festive', 'aurora', 'twinkle'];

/**
 * 统一宿主通信桥接层
 * - 自动适配 Windows 原生 WebView2 宿主 / 独立控制面板窗体 / Wallpaper Engine / Lively Wallpaper / 普通浏览器
 * - 自动同步 Windows 任务栏工作区安全边距（--safe-inset-* CSS 变量）与精确视口逻辑尺寸（抗 DPI 坐标漂移）
 */
export class HostBridge {
  public env: HostEnvironment;
  private handlers = new Set<MessageHandler>();
  private safeInsets: WorkAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  private metricsTimer: number | null = null;

  constructor() {
    this.env = this.detectEnvironment();
    if (this.isStandalonePanelMode() && typeof document !== 'undefined') {
      document.documentElement?.classList.add('standalone-panel-host');
      document.body?.classList.add('standalone-panel-host');
    }
    this.bindNativeChannels();
    this.bindViewportMetricsSync();
  }

  private detectEnvironment(): HostEnvironment {
    if (window.__WINTERGLOW_ENV__) {
      return window.__WINTERGLOW_ENV__;
    }
    if (window.chrome?.webview) {
      return 'webview2';
    }
    if (typeof (window as unknown as Record<string, unknown>).wallpaperRegisterAudioListener === 'function') {
      return 'wallpaper-engine';
    }
    return 'browser';
  }

  public isWebViewHost(): boolean {
    return this.env === 'webview2';
  }

  /** 是否正运行于独立的原生控制面板窗体（ControlPanelWindow）内 */
  public isStandalonePanelMode(): boolean {
    if (window.__WINTERGLOW_PANEL_MODE__) {
      return true;
    }
    try {
      return new URLSearchParams(window.location.search).get('standalonePanel') === '1';
    } catch {
      return false;
    }
  }

  /** 是否正运行于置顶全穿透透明窗口特效层（WindowFxOverlayWindow）内 */
  public isWindowFxOverlayMode(): boolean {
    if (window.__WINTERGLOW_FX_OVERLAY__) {
      return true;
    }
    try {
      return new URLSearchParams(window.location.search).get('windowFxOverlay') === '1';
    } catch {
      return false;
    }
  }

  public getWorkAreaInsets(): WorkAreaInsets {
    return { ...this.safeInsets };
  }

  /** 实时写入 CSS 安全边距变量，确保右下角胶囊与顶部提示条永不被 Windows 任务栏遮挡 */
  public applyWorkAreaInsets(insets: WorkAreaInsets): void {
    this.safeInsets = {
      top: Math.max(0, Number(insets.top) || 0),
      right: Math.max(0, Number(insets.right) || 0),
      bottom: Math.max(0, Number(insets.bottom) || 0),
      left: Math.max(0, Number(insets.left) || 0),
    };
    if (typeof document !== 'undefined' && document.documentElement) {
      const style = document.documentElement.style;
      style.setProperty('--safe-inset-top', `${this.safeInsets.top}px`);
      style.setProperty('--safe-inset-right', `${this.safeInsets.right}px`);
      style.setProperty('--safe-inset-bottom', `${this.safeInsets.bottom}px`);
      style.setProperty('--safe-inset-left', `${this.safeInsets.left}px`);
    }
  }

  /** 向宿主上报精确 CSS 逻辑视口宽高与 DPR，根治 125%/150% DPI 缩放屏 WorkerW 鼠标坐标漂移 */
  public reportViewportMetrics(): void {
    if (!this.isWebViewHost() || this.isStandalonePanelMode()) return;
    if (typeof window === 'undefined') return;
    const cssWidth = Math.max(1, Math.round(window.innerWidth));
    const cssHeight = Math.max(1, Math.round(window.innerHeight));
    const dpr = Math.max(0.5, Number(window.devicePixelRatio || 1));
    this.postToHost({ type: 'viewportMetrics', cssWidth, cssHeight, dpr });
  }

  public startPanelDrag(): void {
    this.postToHost({ type: 'startPanelDrag' });
  }

  public togglePanelTopMost(topMost?: boolean): void {
    this.postToHost({ type: 'togglePanelTopMost', topMost });
  }

  public closeControlPanel(): void {
    this.postToHost({ type: 'closeControlPanel' });
  }

  public snapControlPanel(anchor: 'right' | 'center' = 'right'): void {
    this.postToHost({ type: 'snapControlPanel', anchor });
  }

  public setMultiMonitorMode(mode: MultiMonitorMode): void {
    this.postToHost({ type: 'setMultiMonitorMode', mode });
  }

  public sendCrossScreenRelay(relay: CrossScreenRelayPayload): void {
    this.postToHost({ type: 'crossScreenRelay', relay });
  }

  /** 请求 Windows 宿主弹出原生文件对话框导入本地圣诞音频 */
  public pickLocalAudio(): void {
    this.postToHost({ type: 'pickLocalAudio' });
  }

  /** 请求 Windows 宿主删除已托管的本地音频副本 */
  public deleteLocalAudio(fileName: string): void {
    if (!fileName) return;
    this.postToHost({ type: 'deleteLocalAudio', fileName });
  }

  public onMessage(handler: MessageHandler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  public emitLocal(msg: HostToWebMessage): void {
    if (msg.type === 'workAreaInsets') {
      this.applyWorkAreaInsets(msg.insets);
    } else if (msg.type === 'init') {
      if (msg.workAreaInsets) {
        this.applyWorkAreaInsets(msg.workAreaInsets);
      }
      if (msg.standalonePanel) {
        window.__WINTERGLOW_PANEL_MODE__ = true;
        if (typeof document !== 'undefined') {
          document.documentElement?.classList.add('standalone-panel-host');
          document.body?.classList.add('standalone-panel-host');
        }
      } else {
        if (msg.windowFxOverlay) {
          window.__WINTERGLOW_FX_OVERLAY__ = true;
        }
        this.reportViewportMetrics();
      }
    }

    for (const handler of this.handlers) {
      handler(msg);
    }
  }

  public postToHost(msg: WebToHostMessage): void {
    if (window.chrome?.webview) {
      try {
        window.chrome.webview.postMessage(msg);
      } catch {
        // 忽略脱离宿主时的通信异常
      }
    }
  }

  private bindViewportMetricsSync(): void {
    if (typeof window === 'undefined') return;
    if (this.isWebViewHost() && !this.isStandalonePanelMode()) {
      window.addEventListener('resize', () => {
        if (this.metricsTimer !== null) {
          window.clearTimeout(this.metricsTimer);
        }
        this.metricsTimer = window.setTimeout(() => {
          this.metricsTimer = null;
          this.reportViewportMetrics();
        }, 40);
      });
      // 首次加载异步上报一次，确保未收到 init 前已校准
      window.setTimeout(() => this.reportViewportMetrics(), 120);
    }
  }

  private bindNativeChannels(): void {
    // 1. WebView2 宿主消息监听
    if (window.chrome?.webview) {
      window.chrome.webview.addEventListener('message', (event) => {
        const raw = event.data;
        let parsed: HostToWebMessage | null = null;
        if (typeof raw === 'string') {
          try {
            parsed = JSON.parse(raw) as HostToWebMessage;
          } catch {
            return;
          }
        } else if (raw && typeof raw === 'object') {
          parsed = raw as HostToWebMessage;
        }
        if (parsed) {
          this.emitLocal(parsed);
        }
      });
    }

    // 2. Wallpaper Engine 属性和暂停监听
    window.wallpaperPropertyListener = {
      applyUserProperties: (properties) => {
        if (this.env === 'browser') {
          this.env = 'wallpaper-engine';
        }
        const patch: Partial<WallpaperSettings> = {};
        if (properties.snowdensity?.value !== undefined) {
          patch.snowDensity = Number(properties.snowdensity.value);
        }
        if (properties.windstrength?.value !== undefined) {
          patch.windStrength = Number(properties.windstrength.value);
        }
        if (properties.auroraintensity?.value !== undefined) {
          patch.auroraIntensity = Number(properties.auroraintensity.value);
        }
        if (properties.treelightmode?.value !== undefined) {
          const val = String(properties.treelightmode.value) as TreeLightMode;
          if (TREE_MODE_LIST.includes(val)) {
            patch.treeLightMode = val;
          }
        }
        if (properties.autoplow?.value !== undefined) {
          patch.autoPlow = Boolean(properties.autoplow.value);
        }
        if (properties.showcountdown?.value !== undefined) {
          patch.showCountdown = Boolean(properties.showcountdown.value);
        }
        if (properties.showmockicons?.value !== undefined) {
          patch.showMockIcons = Boolean(properties.showmockicons.value);
        }
        if (properties.soundenabled?.value !== undefined) {
          patch.soundEnabled = Boolean(properties.soundenabled.value);
        }
        if (properties.musicboxenabled?.value !== undefined) {
          patch.musicBoxEnabled = Boolean(properties.musicboxenabled.value);
        }
        if (Object.keys(patch).length > 0) {
          this.emitLocal({ type: 'settingsPatch', patch });
        }
      },
      setPaused: (isPaused: boolean) => {
        this.emitLocal({ type: 'visibility', paused: Boolean(isPaused) });
      },
    };

    // 3. Lively Wallpaper 属性监听
    window.livelyPropertyListener = (name: string, val: unknown) => {
      if (this.env === 'browser') {
        this.env = 'lively';
      }
      const patch: Partial<WallpaperSettings> = {};
      switch (name) {
        case 'snowDensity':
          patch.snowDensity = Number(val);
          break;
        case 'windStrength':
          patch.windStrength = Number(val);
          break;
        case 'auroraIntensity':
          patch.auroraIntensity = Number(val);
          break;
        case 'treeLightMode': {
          const idx = Number(val);
          if (idx >= 0 && idx < TREE_MODE_LIST.length) {
            patch.treeLightMode = TREE_MODE_LIST[idx];
          }
          break;
        }
        case 'autoPlow':
          patch.autoPlow = Boolean(val);
          break;
        case 'showCountdown':
          patch.showCountdown = Boolean(val);
          break;
        case 'showMockIcons':
          patch.showMockIcons = Boolean(val);
          break;
        case 'soundEnabled':
          patch.soundEnabled = Boolean(val);
          break;
        case 'musicBoxEnabled':
          patch.musicBoxEnabled = Boolean(val);
          break;
      }
      if (Object.keys(patch).length > 0) {
        this.emitLocal({ type: 'settingsPatch', patch });
      }
    };
  }
}
