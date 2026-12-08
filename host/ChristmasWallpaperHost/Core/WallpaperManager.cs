using System.Diagnostics;
using System.Text.Json;
using ChristmasWallpaperHost.Native;
using Microsoft.Win32;

namespace ChristmasWallpaperHost.Core;

/// <summary>
/// 隐藏消息窗口：监听全局快捷键 Ctrl + Alt + C 一键打开/关闭独立暖金控制中心
/// </summary>
internal sealed class HotkeyMessageWindow : NativeWindow, IDisposable
{
    private const int HotkeyId = 0x5747; // "WG"
    private const uint VkC = 0x43;

    public event Action? HotkeyPressed;

    public HotkeyMessageWindow()
    {
        CreateHandle(new CreateParams());
        Win32Interop.RegisterHotKey(
            Handle,
            HotkeyId,
            Win32Interop.MOD_CONTROL | Win32Interop.MOD_ALT | Win32Interop.MOD_NOREPEAT,
            VkC);
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == Win32Interop.WM_HOTKEY && m.WParam.ToInt32() == HotkeyId)
        {
            HotkeyPressed?.Invoke();
        }
        base.WndProc(ref m);
    }

    public void Dispose()
    {
        if (Handle != IntPtr.Zero)
        {
            Win32Interop.UnregisterHotKey(Handle, HotkeyId);
            DestroyHandle();
        }
    }
}

/// <summary>
/// 多显示器圣诞桌面伴侣总控器
/// - 协调底层 WorkerW 壁纸层 / 透明置顶穿透伴侣层 / 独立无边框可拖拽控制面板窗体（ControlPanelWindow）
/// - 40Hz 实时窗口位置与速度 (vx, vy) 追踪 + Z-order 遮挡剔除 + 左右晃动清雪 + 任务栏安全边距同步
/// - 全链路零阻塞全局鼠标拖拽透传与智能防蓝框拦截（绝不干扰桌面文件图标、任务栏与真实软件窗口）
/// </summary>
internal sealed class WallpaperManager : IDisposable
{
    private readonly HostConfigStore _store;
    private readonly string _wwwrootPath;
    private readonly bool _previewMode;
    private readonly uint _selfPid = (uint)Process.GetCurrentProcess().Id;

    private readonly List<WallpaperWindow> _windows = new();
    private readonly Dictionary<string, WindowFxOverlayWindow> _fxOverlays = new();
    private readonly DesktopIconTracker _iconTracker = new();
    private readonly WindowBoundsTracker _windowTracker = new();
    private readonly WindowEventHook _windowEventHook = new();
    private readonly GlobalMouseHook _mouseHook = new();
    private readonly FullscreenWatcher _fullscreenWatcher = new();
    private readonly HotkeyMessageWindow _hotkeyWindow = new();

    private readonly System.Windows.Forms.Timer _mouseDispatchTimer;
    private readonly System.Windows.Forms.Timer _windowSyncTimer;
    private readonly System.Windows.Forms.Timer _iconSyncTimer;
    private readonly System.Windows.Forms.Timer _systemStateTimer;
    private readonly System.Windows.Forms.Timer _displayChangeDebounceTimer;

    private ControlPanelWindow? _controlPanel;
    private string? _latestPanelSnapshotJson;

    private bool _autoPaused;
    private bool _inEditMode;
    private volatile bool _inCanvasToolMode;
    private volatile bool _isPickingLocalAudio;
    private bool _idleScreenSaverActive;

    /// <summary>
    /// 同步设置至置顶全穿透伴生层（WindowFxOverlayWindow）时需剔除的宿主/音频专用字段：
    /// 确保伴生层始终保持静音且维持透明覆盖模式，绝不与主壁纸层重复播音或误切壁纸背景。
    /// </summary>
    private static readonly HashSet<string> FxOverlayExcludedSettingKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "runMode",
        "wallpaperId",
        "idleWallpaperId",
        "showDockPill",
        "multiMonitorMode",
        "soundEnabled",
        "musicBoxEnabled",
        "masterVolume",
        "musicVolume",
        "musicTrackId",
        "musicShuffle",
        "localMusicTracks",
    };
    private WallpaperWindow? _wallpaperPointerCaptureWin;
    private WindowFxOverlayWindow? _fxOverlayPointerCapture;
    private static readonly JsonElement AmbientToolPayload = JsonSerializer.SerializeToElement(new { tool = "ambient", minimizePanel = false });
    private long _lastOverlayOverZoneTick;
    private int _lastTotalTrackedWindows = -1;
    // 窗口拖拽/位置变化高帧率追踪状态：单 HWND 移动快路径 4ms（120~240Hz），全量 EnumWindows 仅每 220ms 或起止事件校对，静止 80ms 省电
    private bool _isExternalWindowMoving;
    private long _lastWindowEventTick;
    private long _lastObstacleSyncTimestamp;
    private long _lastFullEnumTimestamp;
    private static readonly double StopwatchMsPerTick = 1000.0 / Stopwatch.Frequency;
    private const int WindowSyncIntervalActiveMs = 12;
    private const int WindowSyncIntervalIdleMs = 80;
    private const double MinEventPushIntervalMs = 4.0;
    private const double FullEnumRefreshIntervalMs = 220.0;

    public HostConfig Config => _store.Config;
    public string ConfigDir => _store.ConfigDir;
    public bool IsControlPanelOpen => _previewMode ? _inEditMode : (_controlPanel?.IsPanelVisible == true);
    public bool IsEditMode => IsControlPanelOpen || _inCanvasToolMode;

    public event Action? StateChanged;

    public WallpaperManager(HostConfigStore store, string wwwrootPath, bool previewMode)
    {
        _store = store;
        _wwwrootPath = wwwrootPath;
        _previewMode = previewMode;

        _hotkeyWindow.HotkeyPressed += ToggleEditMode;
        _mouseHook.ShouldSwallowMouseDown = ShouldSwallowGlobalMouseDown;
        _mouseHook.GlobalMouseDown += OnGlobalMouseDown;
        _mouseHook.GlobalMouseUp += OnGlobalMouseUp;
        _mouseHook.DesktopClickCandidate += OnGlobalClickCandidate;

        // 12ms (~83Hz) 响应鼠标移动、视差与透明层热区智能解除穿透
        _mouseDispatchTimer = new System.Windows.Forms.Timer { Interval = 12 };
        _mouseDispatchTimer.Tick += (_, _) => DispatchMouseMoveTick();

        // 自适应窗口位置追踪定时器：静止时 80ms 零负担省电，窗口移动/缩放时自动升频至 12ms (~83Hz) 兜底 + WinEventHook 8ms 即时驱动
        _windowSyncTimer = new System.Windows.Forms.Timer { Interval = WindowSyncIntervalIdleMs };
        _windowSyncTimer.Tick += (_, _) => OnWindowSyncTimerTick();
        _windowEventHook.WindowChanged += OnExternalWindowEvent;

        // 桌面图标每 650ms 刷新一次
        _iconSyncTimer = new System.Windows.Forms.Timer { Interval = 650 };
        _iconSyncTimer.Tick += (_, _) => SyncObstaclesAllScreens(false, includeIconsRefresh: true);

        // 每 1 秒检测全屏省电、空闲屏保与任务栏工作区边距变化
        _systemStateTimer = new System.Windows.Forms.Timer { Interval = 1000 };
        _systemStateTimer.Tick += (_, _) => CheckSystemStateTick();

        // 显示器热插拔/分辨率/主屏切换防抖重建（350ms 合并 Windows 连续广播）
        _displayChangeDebounceTimer = new System.Windows.Forms.Timer { Interval = 350 };
        _displayChangeDebounceTimer.Tick += (_, _) =>
        {
            _displayChangeDebounceTimer.Stop();
            RebuildWindows();
        };

        SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged;
    }

    public void Start()
    {
        RebuildWindows();
        if (!_previewMode)
        {
            EnsureControlPanelCreated();
            _mouseHook.Start();
            _windowEventHook.Start();
            _mouseDispatchTimer.Start();
            _windowSyncTimer.Start();
            _iconSyncTimer.Start();
            _systemStateTimer.Start();
        }
    }

    private ControlPanelWindow EnsureControlPanelCreated()
    {
        if (_controlPanel != null && !_controlPanel.IsDisposed)
        {
            return _controlPanel;
        }

        _controlPanel = new ControlPanelWindow(
            _wwwrootPath,
            _store.WebViewDataDir,
            _store.UserAudioDir,
            Config.ControlPanelX,
            Config.ControlPanelY,
            Config.ControlPanelTopMost);

        _controlPanel.PanelActionReceived += OnControlPanelAction;
        _controlPanel.PickLocalAudioRequested += () => RequestPickLocalAudio(preferControlPanelOwner: true, sourceWindow: null);
        _controlPanel.DeleteLocalAudioRequested += OnDeleteLocalAudioRequested;
        _controlPanel.PositionSaved += (x, y) =>
        {
            Config.ControlPanelX = x;
            Config.ControlPanelY = y;
            _store.SaveHostConfig();
        };
        _controlPanel.TopMostChanged += topMost =>
        {
            Config.ControlPanelTopMost = topMost;
            _store.SaveHostConfig();
        };
        _controlPanel.VisibilityChanged += visible =>
        {
            bool topMost = _controlPanel?.IsTopMostPinned ?? Config.ControlPanelTopMost;
            foreach (var win in _windows)
            {
                if (!win.IsDisposed)
                {
                    win.PushPanelState(topMost, visible);
                }
            }
            StateChanged?.Invoke();
        };
        _controlPanel.PanelReady += () =>
        {
            if (!string.IsNullOrWhiteSpace(_latestPanelSnapshotJson))
            {
                _controlPanel.PushSnapshotJson(_latestPanelSnapshotJson);
            }
            else
            {
                PrimaryWindow?.PushPanelAction("requestSnapshot", null);
            }
            if (_lastTotalTrackedWindows >= 0)
            {
                _controlPanel.PushTrackedWindowCount(_lastTotalTrackedWindows);
            }
        };

        return _controlPanel;
    }

    private WallpaperWindow? PrimaryWindow =>
        _windows.FirstOrDefault(w => !w.IsDisposed && w.TargetScreen.Primary)
        ?? _windows.FirstOrDefault(w => !w.IsDisposed);

    private IntPtr ControlPanelHwnd =>
        _controlPanel != null && !_controlPanel.IsDisposed && _controlPanel.IsHandleCreated && _controlPanel.IsPanelVisible
            ? _controlPanel.Handle
            : IntPtr.Zero;

    public void RebuildWindows()
    {
        DisposeWindows();
        _inEditMode = false;
        _inCanvasToolMode = false;
        _idleScreenSaverActive = false;
        _lastTotalTrackedWindows = -1;

        Screen[] rawTargets = _previewMode || !Config.AllMonitors
            ? new[] { Screen.PrimaryScreen ?? Screen.AllScreens[0] }
            : Screen.AllScreens;

        // 按物理空间从左到右、从上到下编号，供跨屏铲雪车/雪橇/流星接力与全局视差联动
        Screen[] targets = rawTargets
            .OrderBy(s => s.Bounds.X)
            .ThenBy(s => s.Bounds.Y)
            .ToArray();

        Rectangle vScreen = SystemInformation.VirtualScreen;
        var vDto = new BoundsRectDto(vScreen.X, vScreen.Y, vScreen.Width, vScreen.Height);

        for (int idx = 0; idx < targets.Length; idx++)
        {
            var screen = targets[idx];
            var layout = new MonitorLayoutDto(
                idx,
                targets.Length,
                screen.Primary,
                new BoundsRectDto(screen.Bounds.X, screen.Bounds.Y, screen.Bounds.Width, screen.Bounds.Height),
                vDto);

            var win = new WallpaperWindow(screen, _wwwrootPath, _store.WebViewDataDir, _store.UserAudioDir, _previewMode, Config.RunMode)
            {
                MonitorIndex = idx,
                MonitorLayout = layout,
            };
            win.WebReady += OnWindowWebReady;
            win.SceneStateSaved += OnSceneStateSaved;
            win.PickLocalAudioRequested += src => RequestPickLocalAudio(preferControlPanelOwner: false, sourceWindow: src);
            win.DeleteLocalAudioRequested += OnDeleteLocalAudioRequested;
            win.ExitEditModeRequested += () => SetCanvasToolMode(false);
            win.EnterEditModeRequested += (openPanel, tab) =>
            {
                if (openPanel)
                {
                    // 再次点击右下角「控制中心」按钮时切换隐藏，彻底解决控制台点不掉的问题！
                    if (IsControlPanelOpen)
                    {
                        CloseControlPanel();
                    }
                    else
                    {
                        OpenControlCenter(tab);
                    }
                }
                else
                {
                    EnterCanvasToolMode(tab);
                }
            };
            win.RunModeChangeRequested += SetRunMode;
            win.MultiMonitorModeChangeRequested += m => SetAllMonitors(m == "all");
            win.DockPillVisibilityChangeRequested += SetDockPillVisible;
            win.IdleConfigChangeRequested += SetIdleConfig;
            win.SystemWallpaperRequested += ApplySystemWallpaper;
            win.PanelSnapshotReceived += OnPrimaryPanelSnapshot;
            win.CrossScreenRelayRequested += OnCrossScreenRelay;
            if (_previewMode)
            {
                win.FormClosed += (_, _) => Application.Exit();
            }
            _windows.Add(win);
            win.Show();

            // 非预览模式下伴生顶层全穿透透明窗口特效窗（wallpaper 模式下悬浮于所有真实软件窗口前方绘制雪檐/冰凌/彩条）
            if (!_previewMode)
            {
                var fxOverlay = new WindowFxOverlayWindow(screen, _wwwrootPath, _store.WebViewDataDir);
                fxOverlay.OverlayReady += ov => OnFxOverlayReady(ov, layout);
                _fxOverlays[screen.DeviceName] = fxOverlay;
                if (Config.RunMode == "wallpaper")
                {
                    fxOverlay.Show();
                }
            }
        }

        StateChanged?.Invoke();
    }

    private bool ShouldHostFxOverlayBeActive =>
        !_previewMode &&
        Config.RunMode == "wallpaper" &&
        !_autoPaused &&
        !_idleScreenSaverActive;

    private void OnFxOverlayReady(WindowFxOverlayWindow overlay, MonitorLayoutDto layout)
    {
        var saved = _store.LoadSceneState();
        overlay.SendInit(saved, layout);
        overlay.PushWorkAreaInsets(true);
        overlay.PushSettingsPatch(new
        {
            windowSnowEnabled = Config.WindowSnowEnabled,
            windowDecorEnabled = Config.WindowDecorEnabled,
            soundEnabled = false,
            musicBoxEnabled = false,
        });
        JsonElement? initFxPatch = null;
        JsonElement? initSnowmen = null;
        if (saved.HasValue)
        {
            if (saved.Value.TryGetProperty("settings", out var savedSettings) &&
                TryBuildFxOverlaySettingsPatch(savedSettings, out var builtPatch))
            {
                initFxPatch = builtPatch;
                overlay.SeedSyncedSettingsHash(builtPatch);
            }
            if (saved.Value.TryGetProperty("snowmen", out var savedSnowmen) &&
                savedSnowmen.ValueKind == JsonValueKind.Array)
            {
                initSnowmen = savedSnowmen;
            }
            if (initSnowmen.HasValue || initFxPatch.HasValue)
            {
                overlay.SeedSyncedEntitiesHash(initSnowmen, initFxPatch);
            }
        }
        overlay.SetOverlayActive(ShouldHostFxOverlayBeActive, !ShouldHostFxOverlayBeActive);

        var hostWin = _windows.FirstOrDefault(w => !w.IsDisposed && w.ScreenId == overlay.ScreenId);
        if (hostWin != null)
        {
            SyncObstaclesForWindow(hostWin, force: true);
        }
    }

    private void OnCrossScreenRelay(WallpaperWindow source, JsonElement relay)
    {
        if (_windows.Count <= 1) return;
        int fromIdx = relay.TryGetProperty("fromIndex", out var fEl) ? fEl.GetInt32() : source.MonitorIndex;
        int dir = relay.TryGetProperty("direction", out var dEl) ? dEl.GetInt32() : 1;
        int step = dir < 0 ? -1 : 1;
        int targetIdx = fromIdx + step;
        if (targetIdx >= 0 && targetIdx < _windows.Count)
        {
            var target = _windows[targetIdx];
            if (!target.IsDisposed)
            {
                target.PushCrossScreenRelay(relay);
            }
        }
    }

    private void OnPrimaryPanelSnapshot(string snapshotJson)
    {
        _latestPanelSnapshotJson = snapshotJson;
        if (!_previewMode && _controlPanel != null && !_controlPanel.IsDisposed)
        {
            _controlPanel.PushSnapshotJson(snapshotJson);
        }
    }

    private void OnWindowWebReady(WallpaperWindow win)
    {
        var saved = _store.LoadSceneState();
        win.SendInitState(saved, _previewMode, hostFxOverlayActive: ShouldHostFxOverlayBeActive);
        win.PushSettingsPatch(new
        {
            runMode = Config.RunMode,
            multiMonitorMode = Config.AllMonitors ? "all" : "primary",
            showDockPill = Config.ShowDockPill,
            iconSnowEnabled = Config.IconSnowEnabled,
            windowSnowEnabled = Config.WindowSnowEnabled,
            windowDecorEnabled = Config.WindowDecorEnabled,
            soundEnabled = Config.SoundEnabled,
            idleScreenSaverEnabled = Config.IdleScreenSaverEnabled,
            idleMinutes = Config.IdleMinutes,
            pauseOnFullscreen = Config.PauseOnFullscreen,
        });
        win.PushDockPillVisibility(Config.ShowDockPill);
        win.PushPanelState(Config.ControlPanelTopMost, IsControlPanelOpen);
        win.PushWorkAreaInsets(true);
        if (_lastTotalTrackedWindows >= 0)
        {
            win.PushTrackedWindowCount(_lastTotalTrackedWindows);
        }
        if (!_previewMode)
        {
            if (Config.IconSnowEnabled) _iconTracker.CaptureIcons();
            SyncObstaclesForWindow(win, true);
        }
        ApplyPauseAndIdleVisibility();
    }

    private void OnSceneStateSaved(JsonElement state)
    {
        _store.SaveSceneState(state);

        JsonElement? savedSnowmen =
            state.TryGetProperty("snowmen", out var smProp) && smProp.ValueKind == JsonValueKind.Array
                ? smProp
                : null;
        JsonElement? sanitizedSettings = null;

        if (state.TryGetProperty("settings", out var settingsEl))
        {
            bool prevIcon = Config.IconSnowEnabled;
            bool prevWinSnow = Config.WindowSnowEnabled;
            bool prevWinDecor = Config.WindowDecorEnabled;
            bool prevCompanion = Config.CompanionEnabled;

            if (settingsEl.TryGetProperty("iconSnowEnabled", out var ic))
                Config.IconSnowEnabled = ic.GetBoolean();
            if (settingsEl.TryGetProperty("windowSnowEnabled", out var wn))
                Config.WindowSnowEnabled = wn.GetBoolean();
            if (settingsEl.TryGetProperty("windowDecorEnabled", out var wd))
                Config.WindowDecorEnabled = wd.GetBoolean();
            if (settingsEl.TryGetProperty("companionEnabled", out var ce))
                Config.CompanionEnabled = ce.GetBoolean();
            if (settingsEl.TryGetProperty("soundEnabled", out var snd))
                Config.SoundEnabled = snd.GetBoolean();
            if (settingsEl.TryGetProperty("pauseOnFullscreen", out var pf))
            {
                Config.PauseOnFullscreen = pf.GetBoolean();
                if (!Config.PauseOnFullscreen && _autoPaused)
                {
                    _autoPaused = false;
                    ApplyPauseAndIdleVisibility();
                }
            }
            if (settingsEl.TryGetProperty("idleScreenSaverEnabled", out var idl))
                Config.IdleScreenSaverEnabled = idl.GetBoolean();
            if (settingsEl.TryGetProperty("idleMinutes", out var im))
                Config.IdleMinutes = Math.Clamp(im.GetInt32(), 1, 60);
            _store.SaveHostConfig();

            // 将持久化后的设置快照（含 companionEnabled / companionCounts / plowSpeed / soundChannels / 积雪与窗饰参数）实时同步至全部置顶透明伴生层
            if (TryBuildFxOverlaySettingsPatch(settingsEl, out var fxPatch))
            {
                sanitizedSettings = fxPatch;
                foreach (var ov in _fxOverlays.Values)
                {
                    if (!ov.IsDisposed && ov.IsReady)
                    {
                        ov.PushSyncedSettingsPatch(fxPatch, force: false);
                    }
                }
            }

            bool iconChanged = Config.IconSnowEnabled != prevIcon;
            bool windowTrackChanged =
                Config.WindowSnowEnabled != prevWinSnow ||
                Config.WindowDecorEnabled != prevWinDecor ||
                Config.CompanionEnabled != prevCompanion;
            if (iconChanged || windowTrackChanged)
            {
                SyncObstaclesAllScreens(true, includeIconsRefresh: iconChanged);
            }

            StateChanged?.Invoke();
        }

        // 同步最新雪人列表（含窗顶手堆雪人）与净化后的设置快照给全部置顶伴生层，保证窗顶雪人实时悬浮在真实软件窗口前方
        if (savedSnowmen.HasValue || sanitizedSettings.HasValue)
        {
            foreach (var ov in _fxOverlays.Values)
            {
                if (!ov.IsDisposed && ov.IsReady)
                {
                    ov.PushSyncOverlayEntities(savedSnowmen, sanitizedSettings, force: false);
                }
            }
        }
    }

    /// <summary>切换独立控制面板的显示与隐藏（绝不遮挡桌面或拔出 WorkerW 壁纸）</summary>
    public void ToggleEditMode()
    {
        if (_previewMode)
        {
            SetEditMode(!_inEditMode);
            return;
        }

        if (IsControlPanelOpen)
        {
            CloseControlPanel();
        }
        else
        {
            OpenControlCenter(null);
        }
    }

    public void OpenControlCenter(string? tab = null)
    {
        if (_previewMode)
        {
            SetEditMode(true, tab, openControlCenter: true);
            return;
        }

        if (_idleScreenSaverActive)
        {
            _idleScreenSaverActive = false;
            ApplyPauseAndIdleVisibility();
        }

        // 打开独立控制面板时释放全屏画布工具态，确保用户背后所有真实软件窗口照常可拖动与交互
        if (_inCanvasToolMode)
        {
            SetCanvasToolMode(false);
        }

        var panel = EnsureControlPanelCreated();
        var saved = _store.LoadSceneState();
        bool hasSavedPos = Config.ControlPanelX.HasValue && Config.ControlPanelY.HasValue;
        panel.ShowPanel(tab, Config.RunMode, saved, _latestPanelSnapshotJson, hasSavedPos);
        PrimaryWindow?.PushPanelAction("requestSnapshot", null);
        StateChanged?.Invoke();
    }

    public void CloseControlPanel()
    {
        if (_previewMode)
        {
            SetEditMode(false);
            return;
        }

        _controlPanel?.HidePanel();
        StateChanged?.Invoke();
    }

    private void EnterCanvasToolMode(string? tab)
    {
        if (_previewMode)
        {
            SetEditMode(true, tab, openControlCenter: false);
            return;
        }

        _controlPanel?.HidePanel();
        SetCanvasToolMode(true);
    }

    private void SetCanvasToolMode(bool enabled)
    {
        if (_previewMode)
        {
            SetEditMode(enabled);
            return;
        }

        _inCanvasToolMode = enabled;
        var primary = PrimaryWindow;
        if (primary != null)
        {
            if (enabled && Config.RunMode == "overlay" && !primary.Visible)
            {
                primary.Visible = true;
            }
            primary.SetCanvasToolMode(enabled);
        }

        if (!enabled)
        {
            _fxOverlayPointerCapture = null;
            foreach (var win in _windows)
            {
                win.SetCanvasToolMode(false);
            }
            foreach (var ov in _fxOverlays.Values)
            {
                if (!ov.IsDisposed) ov.PushPanelAction("selectTool", AmbientToolPayload);
            }
            ApplyPauseAndIdleVisibility();
        }
        else if (Config.RunMode == "overlay")
        {
            // 进入画布工具态时立即刷新一次窗口边界快照，保证右上角窗口控制按钮保护区零滞后
            SyncObstaclesAllScreens(false, includeIconsRefresh: false);
        }

        StateChanged?.Invoke();
    }

    public void SetEditMode(bool enabled, string? tab = null, bool openControlCenter = true)
    {
        if (!_previewMode)
        {
            if (enabled && openControlCenter)
            {
                OpenControlCenter(tab);
            }
            else if (enabled)
            {
                EnterCanvasToolMode(tab);
            }
            else
            {
                CloseControlPanel();
                SetCanvasToolMode(false);
            }
            return;
        }

        if (_windows.Count == 0) return;
        _inEditMode = enabled;
        var target = PrimaryWindow ?? _windows[0];
        if (enabled)
        {
            target.EnterEditOverlay(openControlCenter, tab);
        }
        else
        {
            foreach (var win in _windows)
            {
                win.ExitEditOverlay();
            }
        }
        StateChanged?.Invoke();
    }

    /// <summary>接收独立控制面板发来的全部操作，转发给壁纸主窗体并协调工具态切换</summary>
    private void OnControlPanelAction(string action, JsonElement? payload)
    {
        if (action == "requestClose")
        {
            CloseControlPanel();
            SetCanvasToolMode(false);
            return;
        }

        if (action == "selectTool" && payload.HasValue)
        {
            string tool = payload.Value.TryGetProperty("tool", out var tEl) ? (tEl.GetString() ?? "ambient") : "ambient";
            bool minimize = !payload.Value.TryGetProperty("minimizePanel", out var mEl) || mEl.GetBoolean();
            if (tool != "ambient")
            {
                if (minimize) _controlPanel?.HidePanel();
                SetCanvasToolMode(true);
            }
            else
            {
                SetCanvasToolMode(false);
            }
            foreach (var win in _windows)
            {
                if (!win.IsDisposed) win.PushPanelAction(action, payload);
            }
            foreach (var ov in _fxOverlays.Values)
            {
                if (!ov.IsDisposed) ov.PushPanelAction(action, payload);
            }
            return;
        }

        if (action == "previewSoundChannel")
        {
            // 音效试听仅在主壁纸窗执行，严禁广播给副屏或静音置顶伴生层，彻底杜绝双倍重音
            PrimaryWindow?.PushPanelAction(action, payload);
            return;
        }

        if (action == "switchRunMode" && payload.HasValue && payload.Value.TryGetProperty("mode", out var modeEl))
        {
            string? m = modeEl.GetString();
            if (m is "overlay" or "wallpaper")
            {
                SetRunMode(m);
            }
            PrimaryWindow?.PushPanelAction(action, payload);
            return;
        }

        if (action == "setMultiMonitorMode" && payload.HasValue && payload.Value.TryGetProperty("mode", out var mmEl))
        {
            string? m = mmEl.GetString();
            if (m is "all" or "primary")
            {
                SetAllMonitors(m == "all");
            }
            return;
        }

        if (action == "pickLocalAudio")
        {
            RequestPickLocalAudio(preferControlPanelOwner: true, sourceWindow: null);
            return;
        }

        if (action == "deleteLocalAudio")
        {
            string? fn = payload.HasValue && payload.Value.TryGetProperty("fileName", out var delFnEl)
                ? delFnEl.GetString()
                : null;
            if (!string.IsNullOrWhiteSpace(fn))
            {
                OnDeleteLocalAudioRequested(fn);
            }
            return;
        }

        // 需要多屏同步的纯参数与指令操作，广播到全部屏幕；其余装扮实体操作由主屏执行并持久化
        bool isCompanionAction = action.Contains("Companion", StringComparison.OrdinalIgnoreCase);
        bool broadcastAll = isCompanionAction || action is "patchSettings" or "toggleSnowing" or "clearSnow"
            or "clearSnowmen" or "clearDecorationsOnly" or "resetPureDesktop" or "clearDecorations"
            or "summonPlow" or "launchFireworks" or "summonSleigh" or "previewScreenSaver";

        if (action == "patchSettings" && payload.HasValue && payload.Value.ValueKind == JsonValueKind.Object)
        {
            bool prevIcon = Config.IconSnowEnabled;
            bool prevWinSnow = Config.WindowSnowEnabled;
            bool prevWinDecor = Config.WindowDecorEnabled;
            bool prevCompanion = Config.CompanionEnabled;
            if (payload.Value.TryGetProperty("iconSnowEnabled", out var icEl) && icEl.ValueKind is JsonValueKind.True or JsonValueKind.False)
                Config.IconSnowEnabled = icEl.GetBoolean();
            if (payload.Value.TryGetProperty("windowSnowEnabled", out var wnEl) && wnEl.ValueKind is JsonValueKind.True or JsonValueKind.False)
                Config.WindowSnowEnabled = wnEl.GetBoolean();
            if (payload.Value.TryGetProperty("windowDecorEnabled", out var wdEl) && wdEl.ValueKind is JsonValueKind.True or JsonValueKind.False)
                Config.WindowDecorEnabled = wdEl.GetBoolean();
            if (payload.Value.TryGetProperty("companionEnabled", out var ceEl) && ceEl.ValueKind is JsonValueKind.True or JsonValueKind.False)
                Config.CompanionEnabled = ceEl.GetBoolean();

            bool iconChanged = Config.IconSnowEnabled != prevIcon;
            bool windowTrackChanged =
                Config.WindowSnowEnabled != prevWinSnow ||
                Config.WindowDecorEnabled != prevWinDecor ||
                Config.CompanionEnabled != prevCompanion;
            if (iconChanged || windowTrackChanged)
            {
                SyncObstaclesAllScreens(true, includeIconsRefresh: iconChanged);
            }
        }

        if (broadcastAll)
        {
            foreach (var win in _windows)
            {
                win.PushPanelAction(action, payload);
            }
            // 同步关键参数与清雪/伙伴操作至顶层透明特效伴生层（窗饰风格、冰凌开关、圣诞伙伴数量与清雪零延迟生效！）
            if (action == "patchSettings")
            {
                if (payload.HasValue && TryBuildFxOverlaySettingsPatch(payload.Value, out var fxPatch))
                {
                    foreach (var ov in _fxOverlays.Values)
                    {
                        if (!ov.IsDisposed) ov.PushSettingsPatch(fxPatch);
                    }
                }
            }
            else if (isCompanionAction || action is "toggleSnowing" or "clearSnow" or "clearSnowmen" or "clearDecorations" or "clearDecorationsOnly" or "resetPureDesktop")
            {
                foreach (var ov in _fxOverlays.Values)
                {
                    if (!ov.IsDisposed) ov.PushPanelAction(action, payload);
                }
            }
        }
        else
        {
            PrimaryWindow?.PushPanelAction(action, payload);
            // 窗顶堆雪球/成型/编辑/删除操作同步推送给置顶伴生层，保证未成型散雪球与窗顶雪人实时立现
            if (action is "placeSingleSnowball" or "finishTwoBallSnowman" or "updateSnowman" or "deleteSnowman")
            {
                foreach (var ov in _fxOverlays.Values)
                {
                    if (!ov.IsDisposed) ov.PushPanelAction(action, payload);
                }
            }
        }
    }

    public void SetRunMode(string mode)
    {
        string normalized = mode == "wallpaper" ? "wallpaper" : "overlay";
        if (Config.RunMode == normalized) return;
        Config.RunMode = normalized;
        _store.SaveHostConfig();

        foreach (var win in _windows)
        {
            win.ApplySurfaceMode(normalized, _inCanvasToolMode && win.TargetScreen.Primary);
            win.PushSettingsPatch(new { runMode = normalized });
        }
        SyncObstaclesAllScreens(true, includeIconsRefresh: true);
        ApplyPauseAndIdleVisibility();
        StateChanged?.Invoke();
    }

    public void SetIdleConfig(bool enabled, int minutes)
    {
        Config.IdleScreenSaverEnabled = enabled;
        Config.IdleMinutes = Math.Clamp(minutes, 1, 60);
        _store.SaveHostConfig();
        if (!enabled && _idleScreenSaverActive)
        {
            _idleScreenSaverActive = false;
        }
        ApplyPauseAndIdleVisibility();
        StateChanged?.Invoke();
    }

    public void ApplySystemWallpaper(string relativePath)
    {
        try
        {
            string safeRel = relativePath.Replace('/', Path.DirectorySeparatorChar).TrimStart(Path.DirectorySeparatorChar);
            string fullPath = Path.GetFullPath(Path.Combine(_wwwrootPath, safeRel));
            if (fullPath.StartsWith(Path.GetFullPath(_wwwrootPath), StringComparison.OrdinalIgnoreCase) && File.Exists(fullPath))
            {
                Win32Interop.SystemParametersInfo(
                    Win32Interop.SPI_SETDESKWALLPAPER,
                    0,
                    fullPath,
                    Win32Interop.SPIF_UPDATEINIFILE | Win32Interop.SPIF_SENDWININICHANGE);
            }
        }
        catch
        {
            // 忽略壁纸应用失败
        }
    }

    public void BroadcastCommand(string commandName)
    {
        foreach (var win in _windows)
        {
            win.PushCommand(commandName);
        }
        if (commandName is "toggleSnowing" or "clearSnow" or "clearDecorations")
        {
            foreach (var ov in _fxOverlays.Values)
            {
                if (!ov.IsDisposed) ov.PushCommand(commandName);
            }
        }
    }

    private static bool TryBuildFxOverlaySettingsPatch(JsonElement sourceObj, out JsonElement sanitizedPatch)
    {
        sanitizedPatch = default;
        if (sourceObj.ValueKind != JsonValueKind.Object) return false;

        var dict = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        foreach (var prop in sourceObj.EnumerateObject())
        {
            if (!FxOverlayExcludedSettingKeys.Contains(prop.Name))
            {
                dict[prop.Name] = prop.Value.Clone();
            }
        }

        if (dict.Count == 0) return false;
        sanitizedPatch = JsonSerializer.SerializeToElement(dict);
        return true;
    }

    private void RequestPickLocalAudio(bool preferControlPanelOwner, WallpaperWindow? sourceWindow)
    {
        if (_isPickingLocalAudio) return;

        Control? invokeHost = null;
        if (preferControlPanelOwner && _controlPanel != null && !_controlPanel.IsDisposed && _controlPanel.IsHandleCreated)
        {
            invokeHost = _controlPanel;
        }
        else if (sourceWindow != null && !sourceWindow.IsDisposed && sourceWindow.IsHandleCreated)
        {
            invokeHost = sourceWindow;
        }
        else if (_controlPanel != null && !_controlPanel.IsDisposed && _controlPanel.IsHandleCreated)
        {
            invokeHost = _controlPanel;
        }
        else if (PrimaryWindow is { IsDisposed: false, IsHandleCreated: true } primary)
        {
            invokeHost = primary;
        }

        if (invokeHost == null) return;

        // 严禁在 WebView2 WebMessageReceived 同步回调栈内直接调用模态 OpenFileDialog.ShowDialog（防止重入死锁），
        // 统一通过 BeginInvoke 延后到主 STA UI 线程下一消息片安全弹出。
        invokeHost.BeginInvoke(() => ShowPickLocalAudioDialog(preferControlPanelOwner, sourceWindow));
    }

    private void ShowPickLocalAudioDialog(bool preferControlPanelOwner, WallpaperWindow? sourceWindow)
    {
        if (_isPickingLocalAudio) return;
        _isPickingLocalAudio = true;

        try
        {
            IWin32Window? owner = ResolveDialogOwner(preferControlPanelOwner, sourceWindow);

            using var dialog = new OpenFileDialog
            {
                Title = "选择本地圣诞音乐（支持多选）",
                Filter = "音频文件 (*.mp3;*.wav;*.ogg;*.m4a;*.flac;*.aac)|*.mp3;*.wav;*.ogg;*.m4a;*.flac;*.aac|所有文件 (*.*)|*.*",
                FilterIndex = 1,
                Multiselect = true,
                CheckFileExists = true,
                RestoreDirectory = true,
                DereferenceLinks = true,
            };

            DialogResult result = owner != null ? dialog.ShowDialog(owner) : dialog.ShowDialog();
            if (result != DialogResult.OK || dialog.FileNames.Length == 0)
            {
                return;
            }

            var imported = new List<LocalAudioTrackDto>(dialog.FileNames.Length);
            foreach (string filePath in dialog.FileNames)
            {
                var track = _store.ImportLocalAudioFile(filePath);
                if (track != null)
                {
                    imported.Add(track);
                }
            }

            if (imported.Count == 0) return;

            var target = PrimaryWindow ?? sourceWindow;
            if (target != null && !target.IsDisposed)
            {
                target.PushLocalAudioPicked(imported);
            }
        }
        catch
        {
            // 忽略文件选择框异常，确保宿主进程稳定运行
        }
        finally
        {
            _isPickingLocalAudio = false;
        }
    }

    private IWin32Window? ResolveDialogOwner(bool preferControlPanelOwner, WallpaperWindow? sourceWindow)
    {
        if (_controlPanel != null && !_controlPanel.IsDisposed && _controlPanel.IsHandleCreated && _controlPanel.Visible)
        {
            if (preferControlPanelOwner || !_previewMode)
            {
                return _controlPanel;
            }
        }

        var win = sourceWindow is { IsDisposed: false } ? sourceWindow : PrimaryWindow;
        if (win != null && !win.IsDisposed && win.IsHandleCreated && win.Visible)
        {
            // 预览窗口或独立顶层透明窗可直接作为 Owner；嵌入 WorkerW 的壁纸子窗避免作为模态框 Owner 以防对话框被压在底层
            if (_previewMode || win.RunMode == "overlay")
            {
                return win;
            }
        }

        if (_controlPanel != null && !_controlPanel.IsDisposed && _controlPanel.IsHandleCreated && _controlPanel.Visible)
        {
            return _controlPanel;
        }

        return null;
    }

    private void OnDeleteLocalAudioRequested(string fileName)
    {
        _store.DeleteLocalAudioFile(fileName);
    }

    public void SetDockPillVisible(bool visible)
    {
        if (Config.ShowDockPill == visible) return;
        Config.ShowDockPill = visible;
        _store.SaveHostConfig();
        foreach (var win in _windows)
        {
            if (!win.IsDisposed)
            {
                win.PushDockPillVisibility(visible);
                win.PushSettingsPatch(new { showDockPill = visible });
            }
        }
        StateChanged?.Invoke();
    }

    public void SetSoundEnabled(bool enabled)
    {
        Config.SoundEnabled = enabled;
        _store.SaveHostConfig();
        foreach (var win in _windows)
        {
            win.PushSettingsPatch(new { soundEnabled = enabled });
        }
        StateChanged?.Invoke();
    }

    public void SetIconSnowEnabled(bool enabled)
    {
        Config.IconSnowEnabled = enabled;
        _store.SaveHostConfig();
        foreach (var win in _windows)
        {
            win.PushSettingsPatch(new { iconSnowEnabled = enabled });
        }
        SyncObstaclesAllScreens(true, includeIconsRefresh: true);
        StateChanged?.Invoke();
    }

    public void SetWindowSnowEnabled(bool enabled)
    {
        Config.WindowSnowEnabled = enabled;
        _store.SaveHostConfig();
        foreach (var win in _windows)
        {
            win.PushSettingsPatch(new { windowSnowEnabled = enabled });
        }
        foreach (var ov in _fxOverlays.Values)
        {
            if (!ov.IsDisposed) ov.PushSettingsPatch(new { windowSnowEnabled = enabled });
        }
        SyncObstaclesAllScreens(true, includeIconsRefresh: false);
        StateChanged?.Invoke();
    }

    public void SetWindowDecorEnabled(bool enabled)
    {
        Config.WindowDecorEnabled = enabled;
        _store.SaveHostConfig();
        foreach (var win in _windows)
        {
            win.PushSettingsPatch(new { windowDecorEnabled = enabled });
        }
        foreach (var ov in _fxOverlays.Values)
        {
            if (!ov.IsDisposed) ov.PushSettingsPatch(new { windowDecorEnabled = enabled });
        }
        SyncObstaclesAllScreens(true, includeIconsRefresh: false);
        StateChanged?.Invoke();
    }

    public void SetPauseOnFullscreen(bool enabled)
    {
        Config.PauseOnFullscreen = enabled;
        _store.SaveHostConfig();
        if (!enabled && _autoPaused)
        {
            _autoPaused = false;
            ApplyPauseAndIdleVisibility();
        }
        StateChanged?.Invoke();
    }

    public void SetAllMonitors(bool allMonitors)
    {
        if (Config.AllMonitors == allMonitors) return;
        Config.AllMonitors = allMonitors;
        _store.SaveHostConfig();
        RebuildWindows();
    }

    private void ApplyPauseAndIdleVisibility()
    {
        // 空闲屏保模式下：用户活跃且不在画布工具态时静默隐藏覆盖层，离开空闲达标后自动唤醒
        bool hiddenForIdleStandby =
            !_previewMode &&
            Config.RunMode == "overlay" &&
            Config.IdleScreenSaverEnabled &&
            !_idleScreenSaverActive &&
            !_inCanvasToolMode;

        bool effectivePaused = (_autoPaused && !_inCanvasToolMode) || hiddenForIdleStandby;

        bool fxActive = ShouldHostFxOverlayBeActive;

        foreach (var win in _windows)
        {
            if (!_previewMode && Config.RunMode == "overlay")
            {
                bool shouldShow = !hiddenForIdleStandby && !(_autoPaused && !_inCanvasToolMode);
                if (win.Visible != shouldShow)
                {
                    win.Visible = shouldShow;
                }
                if (shouldShow && _idleScreenSaverActive)
                {
                    win.ApplySurfaceMode("overlay", false, fullScreenIdle: true);
                }
                else if (shouldShow && !_inCanvasToolMode)
                {
                    win.ApplySurfaceMode("overlay", false, fullScreenIdle: false);
                }
            }
            win.PushHostFxOverlayActive(fxActive);
            win.PushIdleState(_idleScreenSaverActive);
            win.PushVisibility(effectivePaused);
        }

        foreach (var ov in _fxOverlays.Values)
        {
            if (!ov.IsDisposed)
            {
                ov.SetOverlayActive(fxActive, effectivePaused || !fxActive);
            }
        }
    }

    /// <summary>
    /// 统一判定物理坐标是否位于任意可见第三方软件窗口的右上角控制按钮（最小化/最大化/关闭）保护区内。
    /// 命中此区域时，wallpaper 钩子与 overlay 覆盖层必须无条件放行，绝不遮挡或拦截点击。
    /// </summary>
    public bool IsPointInWindowCaptionControls(Point physPt)
    {
        return _windowTracker.IsPointInWindowCaptionControls(physPt, _selfPid);
    }

    /// <summary>
    /// 同步零阻塞判定：在 WorkerW 壁纸模式下命中交互热区（或画布工具态桌面/窗顶积雪条）时吞掉桌面蓝框或标题栏误拖，
    /// 严禁拦截独立控制面板、桌面文件图标、任务栏或任何第三方软件窗口右上角控制按钮保护区！
    /// </summary>
    private bool ShouldSwallowGlobalMouseDown(int px, int py, int button)
    {
        if (_autoPaused || _isPickingLocalAudio) return false;
        if (Config.RunMode != "wallpaper") return false;
        if (_controlPanel != null && _controlPanel.ContainsScreenPoint(px, py)) return false;

        // 硬保护 1：命中任何第三方软件窗口右上角控制按钮保护区（180×56 * DPI），永远放行！
        var physPt = new Point(px, py);
        if (IsPointInWindowCaptionControls(physPt)) return false;

        // 硬保护 2：绝不拦截 Windows 任务栏
        if (GlobalMouseHook.IsTaskbarAtPoint(px, py)) return false;

        // 工具态窗顶积雪交互条放行捕获（例如选「堆雪人」工具直接在真实软件窗口顶缘按住滚球堆雪人）
        bool onWindowTopToolStrip = button == 0
            && _inCanvasToolMode
            && _windowTracker.IsPointInWindowTopSnowStrip(physPt, out _);

        bool onDesktop = GlobalMouseHook.IsDesktopSurfaceAtPoint(px, py, _selfPid, ControlPanelHwnd)
            && !_iconTracker.IsPointOnAnyIcon(px, py);

        if (!onDesktop && !onWindowTopToolStrip)
        {
            return false;
        }

        for (int i = 0; i < _windows.Count; i++)
        {
            var win = _windows[i];
            if (win.IsDisposed || !win.TargetScreen.Bounds.Contains(px, py)) continue;

            if (button == 0)
            {
                if (onWindowTopToolStrip) return true;
                // 画布工具态或命中交互元素（控制胶囊/树枝/雪人/铲雪车/日历/工具条/换装气泡）时吞掉桌面蓝框
                return _inCanvasToolMode || win.IsPointInInteractiveZoneFast(px, py);
            }
            if (button == 2)
            {
                // 仅在右键点击热区（如右键收起倒数日历）时拦截桌面右键菜单，空白处照常弹出系统菜单
                return onDesktop && win.IsPointInInteractiveZoneFast(px, py);
            }
            break;
        }

        return false;
    }

    private void DispatchMouseMoveTick()
    {
        if (_autoPaused || _isPickingLocalAudio) return;
        if (!_mouseHook.TryConsumeLatestMove(out int mx, out int my)) return;

        // 鼠标位于独立控制面板上时，完全由控制面板自身处理交互，绝不向桌面壁纸透传误触
        if (_controlPanel != null && _controlPanel.ContainsScreenPoint(mx, my))
        {
            return;
        }

        var physPt = new Point(mx, my);
        bool overCaptionControls = IsPointInWindowCaptionControls(physPt);

        // 0. 跨屏全局视差联动：基于整个虚拟桌面坐标归一化 [-1, 1] 广播给全部屏幕同步呼吸！
        Rectangle vScreen = SystemInformation.VirtualScreen;
        if (vScreen.Width > 0 && vScreen.Height > 0)
        {
            double nx = Math.Clamp(((mx - vScreen.X) / (double)vScreen.Width) * 2.0 - 1.0, -1.0, 1.0);
            double ny = Math.Clamp(((my - vScreen.Y) / (double)vScreen.Height) * 2.0 - 1.0, -1.0, 1.0);
            foreach (var wAll in _windows)
            {
                if (!wAll.IsDisposed)
                {
                    wAll.PushGlobalMouse(Math.Round(nx, 4), Math.Round(ny, 4), mx, my);
                }
            }
        }

        // 同时向鼠标所在屏幕的伴生透明窗饰层投递本地坐标，驱动鼠标划过软件窗口彩条/铃铛及窗顶实时滚雪球预览
        if (ShouldHostFxOverlayBeActive)
        {
            WindowFxOverlayWindow? pushedOv = null;
            foreach (var ov in _fxOverlays.Values)
            {
                if (!ov.IsDisposed && ov.TargetScreen.Bounds.Contains(mx, my))
                {
                    ov.PushMouseMove(mx, my);
                    pushedOv = ov;
                    break;
                }
            }
            if (_fxOverlayPointerCapture != null &&
                !_fxOverlayPointerCapture.IsDisposed &&
                _fxOverlayPointerCapture != pushedOv)
            {
                _fxOverlayPointerCapture.PushMouseMove(mx, my);
            }
        }

        bool leftBtnDown = _mouseHook.IsLeftButtonDown || ((Win32Interop.GetAsyncKeyState(Win32Interop.VK_LBUTTON) & 0x8000) != 0);

        // 1. 底层壁纸模式下若正按住鼠标拖拽（如拖树枝、滚雪球、窗顶堆雪人、拖雪人、拉彩灯），持续透传完整坐标流！
        if (Config.RunMode == "wallpaper" && _wallpaperPointerCaptureWin != null && !_wallpaperPointerCaptureWin.IsDisposed)
        {
            _wallpaperPointerCaptureWin.PushMouseMove(mx, my);
            return;
        }

        // 2. 透明伴侣模式（全屏随动）或壁纸模式（桌面表面 + 画布工具态窗顶积雪条）响应视差、滚球预览与风雪互动
        bool allowOverWindows = Config.RunMode == "overlay";
        bool onWindowTopToolStrip = !allowOverWindows
            && _inCanvasToolMode
            && !overCaptionControls
            && !GlobalMouseHook.IsTaskbarAtPoint(mx, my)
            && _windowTracker.IsPointInWindowTopSnowStrip(physPt, out _);
        bool isDesktop = allowOverWindows || onWindowTopToolStrip || GlobalMouseHook.IsDesktopSurfaceAtPoint(mx, my, _selfPid, ControlPanelHwnd);
        if (!isDesktop) return;

        long nowTick = Environment.TickCount64;

        foreach (var win in _windows)
        {
            if (win.IsDisposed) continue;
            bool inThisScreen = win.TargetScreen.Bounds.Contains(mx, my);
            if (!inThisScreen)
            {
                // 多屏切换时自动恢复其他未锁定屏幕的透明穿透，防止非当前屏残留非穿透态
                if (Config.RunMode == "overlay" && !_idleScreenSaverActive && !_inCanvasToolMode && !win.IsPointerLocked && !win.IsClickThrough)
                {
                    win.SetOverlayClickThrough(true);
                }
                continue;
            }

            // 透明伴侣模式智能穿透接管：
            // 无论是否处于画布工具态，光标进入任何第三方窗口右上角控制按钮保护区时（非拖拽中）立即 0ms 强制穿透放行！
            if (Config.RunMode == "overlay" && !_idleScreenSaverActive && win.Visible)
            {
                if (overCaptionControls && !leftBtnDown)
                {
                    if (!win.IsClickThrough)
                    {
                        win.SetOverlayClickThrough(true);
                    }
                }
                else if (_inCanvasToolMode)
                {
                    if (win.IsClickThrough)
                    {
                        win.SetOverlayClickThrough(false);
                    }
                }
                else if (win.IsPointerLocked)
                {
                    if (win.IsClickThrough) win.SetOverlayClickThrough(false);
                    _lastOverlayOverZoneTick = nowTick;
                }
                else
                {
                    bool overZone = !leftBtnDown && !overCaptionControls && win.IsPointInInteractiveZoneFast(mx, my);
                    if (overZone)
                    {
                        _lastOverlayOverZoneTick = nowTick;
                        if (win.IsClickThrough)
                        {
                            win.SetOverlayClickThrough(false);
                        }
                    }
                    else if (!win.IsClickThrough && nowTick - _lastOverlayOverZoneTick >= 120)
                    {
                        win.SetOverlayClickThrough(true);
                    }
                }
            }

            win.PushMouseMove(mx, my);
        }
    }

    private void OnGlobalMouseDown(int px, int py, int button)
    {
        if (_autoPaused || _isPickingLocalAudio) return;
        if (_controlPanel != null && _controlPanel.ContainsScreenPoint(px, py)) return;
        if (_windows.Count == 0) return;

        var primary = PrimaryWindow;
        if (primary == null || primary.IsDisposed) return;

        primary.BeginInvoke(() =>
        {
            if (_autoPaused || _isPickingLocalAudio) return;
            if (_controlPanel != null && _controlPanel.ContainsScreenPoint(px, py)) return;

            var physPt = new Point(px, py);
            bool overCaptionControls = IsPointInWindowCaptionControls(physPt);

            foreach (var win in _windows)
            {
                if (win.IsDisposed || !win.TargetScreen.Bounds.Contains(px, py)) continue;

                // 情况 A：透明伴侣模式
                if (Config.RunMode == "overlay")
                {
                    // 双重硬保护：点击第三方窗口右上角三按钮时，无条件恢复穿透并绝不抢占点击
                    if (overCaptionControls)
                    {
                        win.SetHostDragLock(false);
                        if (!win.IsClickThrough) win.SetOverlayClickThrough(true);
                        break;
                    }
                    if (_inCanvasToolMode) break;
                    if (button == 0 && win.IsPointInInteractiveZoneFast(px, py))
                    {
                        bool wasClickThrough = win.IsClickThrough;
                        win.SetHostDragLock(true);
                        if (wasClickThrough)
                        {
                            // 若用户移动极快在定时切穿透前就按下，立刻解锁并补发一次 mouseDown 保证必中！
                            win.SetOverlayClickThrough(false);
                            win.PushMouseDown(px, py, button);
                        }
                    }
                    break;
                }

                // 情况 B：WorkerW 底层动态壁纸模式 —— 桌面空白面或画布工具态下的真实窗口顶雪交互条，透传完整 mouseDown！
                if (Config.RunMode == "wallpaper")
                {
                    if (overCaptionControls) break;
                    if (GlobalMouseHook.IsTaskbarAtPoint(px, py)) break;

                    bool onDesktop = GlobalMouseHook.IsDesktopSurfaceAtPoint(px, py, _selfPid, ControlPanelHwnd)
                        && !_iconTracker.IsPointOnAnyIcon(px, py);
                    bool onWindowTopToolStrip = button == 0
                        && _inCanvasToolMode
                        && _windowTracker.IsPointInWindowTopSnowStrip(physPt, out _);

                    if (!onDesktop && !onWindowTopToolStrip) break;

                    if (button == 0 || button == 2)
                    {
                        _wallpaperPointerCaptureWin = win;
                        win.PushMouseDown(px, py, button);

                        // 画布工具态（如窗顶堆雪人）同步转发按下给置顶伴生层，让用户实时看到滚雪球过程悬浮在软件窗口前方！
                        if (button == 0 &&
                            _inCanvasToolMode &&
                            ShouldHostFxOverlayBeActive &&
                            _fxOverlays.TryGetValue(win.ScreenId, out var fxOv) &&
                            !fxOv.IsDisposed &&
                            fxOv.IsReady &&
                            fxOv.Visible)
                        {
                            _fxOverlayPointerCapture = fxOv;
                            fxOv.PushMouseDown(px, py, button);
                        }
                    }
                    break;
                }
            }
        });
    }

    private void OnGlobalMouseUp(int px, int py, int button)
    {
        if (_isPickingLocalAudio) return;
        if (_windows.Count == 0) return;
        var primary = PrimaryWindow;
        if (primary == null || primary.IsDisposed) return;

        primary.BeginInvoke(() =>
        {
            // 1. 透明伴侣模式松开左键：释放拖拽锁，若光标已移出热区或位于窗口右上角控制按钮区即刻恢复穿透！
            if (Config.RunMode == "overlay")
            {
                bool overCaptionControls = IsPointInWindowCaptionControls(new Point(px, py));
                foreach (var win in _windows)
                {
                    if (win.IsDisposed) continue;
                    if (button == 0)
                    {
                        bool wasLocked = win.IsPointerLocked;
                        win.SetHostDragLock(false);
                        if (wasLocked && !_inCanvasToolMode)
                        {
                            win.PushMouseUp(px, py, button);
                        }
                        if (overCaptionControls || (!_inCanvasToolMode && !_idleScreenSaverActive && !win.IsPointerLocked && !win.IsPointInInteractiveZoneFast(px, py)))
                        {
                            win.SetOverlayClickThrough(true);
                        }
                    }
                }
                return;
            }

            // 2. WorkerW 底层壁纸模式：向正捕获拖拽的窗体与置顶伴生层完整派发 mouseUp，结束树枝装配/窗顶滚雪球/拖雪人/点击！
            if (_wallpaperPointerCaptureWin != null && !_wallpaperPointerCaptureWin.IsDisposed)
            {
                var capWin = _wallpaperPointerCaptureWin;
                _wallpaperPointerCaptureWin = null;
                capWin.PushMouseUp(px, py, button);
            }
            if (_fxOverlayPointerCapture != null)
            {
                var capOv = _fxOverlayPointerCapture;
                _fxOverlayPointerCapture = null;
                if (!capOv.IsDisposed)
                {
                    capOv.PushMouseUp(px, py, button);
                }
            }
        });
    }

    private void OnGlobalClickCandidate(int px, int py)
    {
        if (_autoPaused || _isPickingLocalAudio) return;
        if (_controlPanel != null && _controlPanel.ContainsScreenPoint(px, py)) return;
        if (IsPointInWindowCaptionControls(new Point(px, py))) return;
        if (_windows.Count == 0) return;

        var primary = PrimaryWindow;
        if (primary == null || primary.IsDisposed) return;

        primary.BeginInvoke(() =>
        {
            if (_autoPaused) return;
            if (_controlPanel != null && _controlPanel.ContainsScreenPoint(px, py)) return;
            if (!GlobalMouseHook.IsDesktopSurfaceAtPoint(px, py, _selfPid, ControlPanelHwnd)) return;

            if (_iconTracker.IsPointOnAnyIcon(px, py))
            {
                SyncObstaclesAllScreens(false, includeIconsRefresh: true);
                return;
            }

            // 透明伴侣模式点空白桌面时仍转发轻量单击（如点雪人/铲雪车/日历）
            if (Config.RunMode == "overlay" && !_inCanvasToolMode)
            {
                foreach (var win in _windows)
                {
                    if (!win.IsDisposed && win.TargetScreen.Bounds.Contains(px, py) && win.IsClickThrough)
                    {
                        win.PushMouseClick(px, py);
                        break;
                    }
                }
            }
        });
    }

    private void OnExternalWindowEvent(uint eventType, IntPtr hwnd)
    {
        if (_autoPaused && !_inCanvasToolMode) return;
        if (!Config.WindowSnowEnabled && !Config.WindowDecorEnabled && !Config.CompanionEnabled) return;

        long nowTick = Environment.TickCount64;
        _lastWindowEventTick = nowTick;

        if (eventType == Win32Interop.EVENT_SYSTEM_MOVESIZESTART)
        {
            _isExternalWindowMoving = true;
            if (_windowSyncTimer.Interval != WindowSyncIntervalActiveMs)
            {
                _windowSyncTimer.Interval = WindowSyncIntervalActiveMs;
            }
        }
        else if (eventType == Win32Interop.EVENT_SYSTEM_MOVESIZEEND)
        {
            _isExternalWindowMoving = false;
        }
        else if (eventType == Win32Interop.EVENT_OBJECT_LOCATIONCHANGE)
        {
            if (_windowSyncTimer.Interval != WindowSyncIntervalActiveMs)
            {
                _windowSyncTimer.Interval = WindowSyncIntervalActiveMs;
            }
        }

        // 4ms 最小合并间隔（原生贴合 120~240Hz 显示器）即时推送至 WebView2；
        // 移动事件优先走单 HWND 极速快路径（<0.05ms，免跑 EnumWindows），仅在起止/前景切换或 >=220ms 时全量校对 Z 序！
        long nowTs = Stopwatch.GetTimestamp();
        double elapsedMs = (nowTs - _lastObstacleSyncTimestamp) * StopwatchMsPerTick;
        double sinceFullEnumMs = (nowTs - _lastFullEnumTimestamp) * StopwatchMsPerTick;
        bool isCriticalEvent =
            eventType == Win32Interop.EVENT_SYSTEM_MOVESIZEEND ||
            eventType == Win32Interop.EVENT_SYSTEM_FOREGROUND ||
            eventType == Win32Interop.EVENT_SYSTEM_MINIMIZESTART ||
            eventType == Win32Interop.EVENT_SYSTEM_MINIMIZEEND;

        if (isCriticalEvent)
        {
            SyncObstaclesAllScreens(false, includeIconsRefresh: false);
        }
        else if (elapsedMs >= MinEventPushIntervalMs)
        {
            if (eventType == Win32Interop.EVENT_OBJECT_LOCATIONCHANGE && sinceFullEnumMs < FullEnumRefreshIntervalMs)
            {
                FastSyncMovingWindowAllScreens(hwnd);
            }
            else
            {
                SyncObstaclesAllScreens(false, includeIconsRefresh: false);
            }
        }
    }

    private void OnWindowSyncTimerTick()
    {
        // 窗口停止移动超过 350ms 后自动切回 80ms 省电巡检
        if (!_isExternalWindowMoving &&
            _windowSyncTimer.Interval != WindowSyncIntervalIdleMs &&
            Environment.TickCount64 - _lastWindowEventTick > 350)
        {
            _windowSyncTimer.Interval = WindowSyncIntervalIdleMs;
        }

        SyncObstaclesAllScreens(false, includeIconsRefresh: false);
    }

    /// <summary>单 HWND 移动极速快路径：零 EnumWindows 遍历，优先第一时间推送至置顶 WindowFxOverlayWindow！</summary>
    private void FastSyncMovingWindowAllScreens(IntPtr movingHwnd)
    {
        if (_autoPaused && !_inCanvasToolMode) return;
        _lastObstacleSyncTimestamp = Stopwatch.GetTimestamp();

        bool anyFastHit = false;
        foreach (var win in _windows)
        {
            if (win.IsDisposed) continue;
            Rectangle refBounds = win.GetEffectivePhysicalBounds();
            double effectiveScale = win.GetEffectiveDpiScale();
            if (!_windowTracker.TryFastUpdateWindowForScreen(movingHwnd, win.TargetScreen, refBounds, effectiveScale, out var trackedWindows, out var shakes) ||
                trackedWindows == null)
            {
                continue;
            }

            anyFastHit = true;

            // 1. 优先第一时间推送给置顶全穿透透明特效层（肉眼直接看到的窗顶彩条/雪檐层，延迟压至最低！）
            PushTrackedWindowsToFxOverlay(win, refBounds, effectiveScale, trackedWindows, shakes, force: false);

            // 2. 再同步给主壁纸层（含图标 + 窗口列表）
            var list = new List<object>(trackedWindows.Count + 16);
            if (Config.IconSnowEnabled)
            {
                double invScale = effectiveScale > 0.1 ? 1.0 / effectiveScale : 1.0;
                double dx = (win.TargetScreen.Bounds.X - refBounds.X) * invScale;
                double dy = (win.TargetScreen.Bounds.Y - refBounds.Y) * invScale;
                foreach (var ic in _iconTracker.ProjectToScreen(win.TargetScreen, effectiveScale))
                {
                    list.Add((Math.Abs(dx) > 0.5 || Math.Abs(dy) > 0.5)
                        ? ic with { x = Math.Round(ic.x + dx, 1), y = Math.Round(ic.y + dy, 1) }
                        : ic);
                }
            }
            list.AddRange(trackedWindows);
            win.PushObstacles(list, force: false);
            if (shakes != null && shakes.Count > 0)
            {
                foreach (var sh in shakes)
                {
                    win.PushWindowShake(sh.ObstacleId, sh.ImpulseX);
                }
            }
        }

        if (!anyFastHit)
        {
            // 若移动窗口是刚出现的新窗或跨屏窗，回退全量扫描一次建立缓存
            SyncObstaclesAllScreens(false, includeIconsRefresh: false);
        }
    }

    private void PushTrackedWindowsToFxOverlay(
        WallpaperWindow win,
        Rectangle refBounds,
        double effectiveScale,
        List<TrackedWindowObstacle>? trackedWindows,
        List<WindowShakeEvent>? shakes,
        bool force)
    {
        if (!_fxOverlays.TryGetValue(win.ScreenId, out var fxOverlay) || fxOverlay.IsDisposed || !fxOverlay.IsReady)
        {
            return;
        }

        var fxList = new List<object>();
        if (trackedWindows != null && trackedWindows.Count > 0)
        {
            Rectangle fxRef = fxOverlay.GetEffectivePhysicalBounds();
            double fxScale = fxOverlay.GetEffectiveDpiScale();
            if (fxRef == refBounds && Math.Abs(fxScale - effectiveScale) < 0.01)
            {
                fxList.AddRange(trackedWindows);
            }
            else
            {
                double fxInv = fxScale > 0.1 ? 1.0 / fxScale : 1.0;
                double ox = (refBounds.X - fxRef.X) * fxInv;
                double oy = (refBounds.Y - fxRef.Y) * fxInv;
                double scaleRatio = effectiveScale / (fxScale > 0.1 ? fxScale : 1.0);
                foreach (var tw in trackedWindows)
                {
                    fxList.Add(tw with
                    {
                        x = Math.Max(0.0, Math.Round(tw.x * scaleRatio + ox, 1)),
                        y = Math.Max(tw.isMaximized ? 2.0 : 0.0, Math.Round(tw.y * scaleRatio + oy, 1)),
                        width = Math.Round(tw.width * scaleRatio, 1),
                        height = Math.Round(tw.height * scaleRatio, 1),
                    });
                }
            }
        }
        fxOverlay.PushObstacles(fxList, force);
        if (shakes != null && shakes.Count > 0)
        {
            foreach (var sh in shakes)
            {
                fxOverlay.PushWindowShake(sh.ObstacleId, sh.ImpulseX);
            }
        }
    }

    private void SyncObstaclesAllScreens(bool force, bool includeIconsRefresh)
    {
        if (_autoPaused && !_inCanvasToolMode) return;
        long nowTs = Stopwatch.GetTimestamp();
        _lastObstacleSyncTimestamp = nowTs;
        _lastFullEnumTimestamp = nowTs;

        if (includeIconsRefresh && Config.IconSnowEnabled)
        {
            _iconTracker.CaptureIcons();
        }

        var uniqueTrackedWindows = new HashSet<string>(StringComparer.Ordinal);
        foreach (var win in _windows)
        {
            if (!win.IsDisposed)
            {
                SyncObstaclesForWindow(win, force, uniqueTrackedWindows);
            }
        }

        int totalCount = uniqueTrackedWindows.Count;
        if (force || totalCount != _lastTotalTrackedWindows)
        {
            _lastTotalTrackedWindows = totalCount;
            foreach (var win in _windows)
            {
                if (!win.IsDisposed) win.PushTrackedWindowCount(totalCount);
            }
            _controlPanel?.PushTrackedWindowCount(totalCount);
        }
    }

    private void SyncObstaclesForWindow(WallpaperWindow win, bool force, HashSet<string>? uniqueWindowCollector = null)
    {
        var list = new List<object>();
        Rectangle refBounds = win.GetEffectivePhysicalBounds();
        double effectiveScale = win.GetEffectiveDpiScale();
        double invScale = effectiveScale > 0.1 ? 1.0 / effectiveScale : 1.0;

        if (Config.IconSnowEnabled)
        {
            double dx = (win.TargetScreen.Bounds.X - refBounds.X) * invScale;
            double dy = (win.TargetScreen.Bounds.Y - refBounds.Y) * invScale;
            foreach (var ic in _iconTracker.ProjectToScreen(win.TargetScreen, effectiveScale))
            {
                if (Math.Abs(dx) > 0.5 || Math.Abs(dy) > 0.5)
                {
                    list.Add(ic with { x = Math.Round(ic.x + dx, 1), y = Math.Round(ic.y + dy, 1) });
                }
                else
                {
                    list.Add(ic);
                }
            }
        }

        List<WindowShakeEvent>? shakes = null;
        List<TrackedWindowObstacle>? trackedWindows = null;
        // 只要启用了“窗口积雪”、“窗口圣诞彩条装饰”或“圣诞伙伴团”，均持续追踪真实软件窗口位置与速度；
        // 即便全部关闭，在 overlay 模式画布工具态仍刷新窗口物理边界快照以保障右上角控制按钮保护区始终精准！
        if (Config.WindowSnowEnabled || Config.WindowDecorEnabled || Config.CompanionEnabled)
        {
            trackedWindows = _windowTracker.CaptureForScreen(win.TargetScreen, refBounds, effectiveScale, _selfPid, out shakes);
            list.AddRange(trackedWindows);
            if (uniqueWindowCollector != null)
            {
                foreach (var tw in trackedWindows)
                {
                    uniqueWindowCollector.Add(tw.id);
                }
            }
        }
        else if (Config.RunMode == "overlay" && _inCanvasToolMode)
        {
            _ = _windowTracker.CaptureForScreen(win.TargetScreen, refBounds, effectiveScale, _selfPid, out _);
        }
        else
        {
            _windowTracker.ClearScreenCache(win.TargetScreen.DeviceName);
        }

        win.PushObstacles(list, force);

        // 同步软件窗口坐标与晃动事件到本屏伴生顶层全穿透透明特效窗（按伴生窗自身物理原点精准对齐！）
        if (_fxOverlays.TryGetValue(win.ScreenId, out var fxOverlay) && !fxOverlay.IsDisposed && fxOverlay.IsReady)
        {
            var fxList = new List<object>();
            if (trackedWindows != null && trackedWindows.Count > 0)
            {
                Rectangle fxRef = fxOverlay.GetEffectivePhysicalBounds();
                double fxScale = fxOverlay.GetEffectiveDpiScale();
                if (fxRef == refBounds && Math.Abs(fxScale - effectiveScale) < 0.01)
                {
                    fxList.AddRange(trackedWindows);
                }
                else
                {
                    double fxInv = fxScale > 0.1 ? 1.0 / fxScale : 1.0;
                    double ox = (refBounds.X - fxRef.X) * fxInv;
                    double oy = (refBounds.Y - fxRef.Y) * fxInv;
                    double scaleRatio = effectiveScale / (fxScale > 0.1 ? fxScale : 1.0);
                    foreach (var tw in trackedWindows)
                    {
                        fxList.Add(tw with
                        {
                            x = Math.Max(0.0, Math.Round(tw.x * scaleRatio + ox, 1)),
                            y = Math.Max(tw.isMaximized ? 2.0 : 0.0, Math.Round(tw.y * scaleRatio + oy, 1)),
                            width = Math.Round(tw.width * scaleRatio, 1),
                            height = Math.Round(tw.height * scaleRatio, 1),
                        });
                    }
                }
            }
            fxOverlay.PushObstacles(fxList, force);
            if (shakes != null && shakes.Count > 0)
            {
                foreach (var sh in shakes)
                {
                    fxOverlay.PushWindowShake(sh.ObstacleId, sh.ImpulseX);
                }
            }
        }

        if (shakes != null && shakes.Count > 0)
        {
            foreach (var sh in shakes)
            {
                win.PushWindowShake(sh.ObstacleId, sh.ImpulseX);
            }
        }
    }

    private void CheckSystemStateTick()
    {
        bool changed = false;

        // 1. 周期检查任务栏工作区安全边距是否变化（如切换任务栏自动隐藏/拖动任务栏位置）
        foreach (var win in _windows)
        {
            if (!win.IsDisposed)
            {
                win.PushWorkAreaInsets(false);
            }
        }
        foreach (var ov in _fxOverlays.Values)
        {
            if (!ov.IsDisposed)
            {
                ov.SyncWorkAreaBoundsAndInsets(false);
            }
        }

        // 2. 检测全屏游戏/视频省电暂停
        if (Config.PauseOnFullscreen && !_inCanvasToolMode)
        {
            bool shouldPause = _fullscreenWatcher.ShouldPauseForBatterySaving(_selfPid);
            if (shouldPause != _autoPaused)
            {
                _autoPaused = shouldPause;
                changed = true;
            }
        }

        // 3. 检测系统空闲时间（Idle Screen Saver 模式）
        if (Config.IdleScreenSaverEnabled && !_inCanvasToolMode && !_autoPaused)
        {
            uint idleMs = Win32Interop.GetSystemIdleMilliseconds();
            uint thresholdMs = (uint)Math.Max(1, Config.IdleMinutes) * 60_000u;
            bool shouldIdleActive = idleMs >= thresholdMs;
            if (shouldIdleActive != _idleScreenSaverActive)
            {
                _idleScreenSaverActive = shouldIdleActive;
                changed = true;
            }
        }
        else if (_idleScreenSaverActive && !Config.IdleScreenSaverEnabled)
        {
            _idleScreenSaverActive = false;
            changed = true;
        }

        if (changed)
        {
            ApplyPauseAndIdleVisibility();
        }
    }

    private void OnDisplaySettingsChanged(object? sender, EventArgs e)
    {
        var anchor = PrimaryWindow;
        if (anchor != null && !anchor.IsDisposed)
        {
            anchor.BeginInvoke(() =>
            {
                _displayChangeDebounceTimer.Stop();
                _displayChangeDebounceTimer.Start();
            });
        }
    }

    private void DisposeWindows()
    {
        _wallpaperPointerCaptureWin = null;
        _fxOverlayPointerCapture = null;

        foreach (var ov in _fxOverlays.Values)
        {
            if (!ov.IsDisposed)
            {
                ov.Close();
                ov.Dispose();
            }
        }
        _fxOverlays.Clear();

        foreach (var win in _windows)
        {
            if (!win.IsDisposed)
            {
                win.Close();
                win.Dispose();
            }
        }
        _windows.Clear();
    }

    public void Dispose()
    {
        SystemEvents.DisplaySettingsChanged -= OnDisplaySettingsChanged;
        _mouseDispatchTimer.Stop();
        _windowSyncTimer.Stop();
        _iconSyncTimer.Stop();
        _systemStateTimer.Stop();
        _displayChangeDebounceTimer.Stop();
        _mouseDispatchTimer.Dispose();
        _windowSyncTimer.Dispose();
        _iconSyncTimer.Dispose();
        _systemStateTimer.Dispose();
        _displayChangeDebounceTimer.Dispose();

        _mouseHook.Dispose();
        _windowEventHook.Dispose();
        _hotkeyWindow.Dispose();
        _fullscreenWatcher.Dispose();
        _iconTracker.Dispose();

        if (_controlPanel != null && !_controlPanel.IsDisposed)
        {
            _controlPanel.CloseForShutdown();
            _controlPanel.Dispose();
        }
        _controlPanel = null;

        DisposeWindows();
        if (!_previewMode && Config.RunMode == "wallpaper")
        {
            WorkerWAttach.RestoreSystemWallpaper();
        }
    }
}
