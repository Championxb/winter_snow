using System.Diagnostics;
using System.Text.Json;
using ChristmasWallpaperHost.Native;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ChristmasWallpaperHost.Core;

internal readonly record struct InteractiveZone(double X, double Y, double Width, double Height);

internal readonly record struct WorkAreaInsetsDto(double top, double right, double bottom, double left);

internal readonly record struct BoundsRectDto(int x, int y, int width, int height);

internal readonly record struct MonitorLayoutDto(
    int index,
    int count,
    bool isPrimary,
    BoundsRectDto screenBounds,
    BoundsRectDto virtualBounds
);

/// <summary>
/// 单显示器 WebView2 桌面承载窗体（支持透明置顶穿透伴侣模式 + WorkerW 桌面底层壁纸模式）
/// - 透明桌面伴侣模式（overlay）：HWND_TOPMOST + DWM 透明玻璃 + WS_EX_TRANSPARENT 智能鼠标穿透
/// - 桌面底层壁纸模式（wallpaper）：经典 WorkerW 嵌入桌面图标下方，零拔出全链路精准鼠标交互
/// - 自动校准 PerMonitorV2 / WorkerW 逻辑视口比例，并实时下发任务栏工作区安全边距（workAreaInsets）
/// </summary>
internal sealed class WallpaperWindow : Form
{
    public Screen TargetScreen { get; }
    public string ScreenId { get; }
    public int MonitorIndex { get; set; }
    public MonitorLayoutDto MonitorLayout { get; set; }
    public double DpiScale { get; private set; }
    public bool IsReady { get; private set; }
    public bool IsEditOverlay { get; private set; }
    public bool IsCanvasToolMode { get; private set; }
    public string RunMode { get; private set; }
    public bool IsClickThrough { get; private set; }
    /** 是否正被拖拽/交互锁定（防止按住左键拖拽树枝或滚雪球中途被切回穿透态！） */
    public bool IsPointerLocked => _webPointerCapture || _hostDragLock;

    private readonly WebView2 _webView;
    private readonly string _wwwrootPath;
    private readonly string _userDataDir;
    private readonly string _userAudioDir;
    private readonly bool _previewWindowMode;

    private string _lastObstaclesHash = string.Empty;
    private string _lastInsetsHash = string.Empty;
    private volatile IReadOnlyList<InteractiveZone> _interactiveZones = Array.Empty<InteractiveZone>();
    private volatile bool _webPointerCapture;
    private volatile bool _hostDragLock;
    private bool _layeredAlphaInitialized;

    // 线程安全物理窗口边界与前端实测 CSS 逻辑尺寸缓存（彻底根治 125%/150% DPI 缩放屏鼠标漂移！）
    private Rectangle _cachedPhysRect;
    private double _viewportCssWidth;
    private double _viewportCssHeight;

    public event Action<WallpaperWindow>? WebReady;
    public event Action<JsonElement>? SceneStateSaved;
    public event Action? ExitEditModeRequested;
    public event Action<bool, string?>? EnterEditModeRequested;
    public event Action<string>? RunModeChangeRequested;
    public event Action<string>? MultiMonitorModeChangeRequested;
    public event Action<bool>? DockPillVisibilityChangeRequested;
    public event Action<bool, int>? IdleConfigChangeRequested;
    public event Action<string>? SystemWallpaperRequested;
    public event Action<string>? PanelSnapshotReceived;
    public event Action<WallpaperWindow, JsonElement>? CrossScreenRelayRequested;
    public event Action<WallpaperWindow>? PickLocalAudioRequested;
    public event Action<string>? DeleteLocalAudioRequested;

    public WallpaperWindow(
        Screen screen,
        string wwwrootPath,
        string userDataDir,
        string userAudioDir,
        bool previewWindowMode,
        string initialRunMode)
    {
        TargetScreen = screen;
        ScreenId = screen.DeviceName;
        DpiScale = Win32Interop.GetScreenDpiScale(screen);
        _wwwrootPath = wwwrootPath;
        _userDataDir = userDataDir;
        _userAudioDir = userAudioDir;
        _previewWindowMode = previewWindowMode;
        RunMode = initialRunMode == "wallpaper" ? "wallpaper" : "overlay";

        // 必须在创建 WebView2 前配置环境变量，彻底避免初始化白屏/黑屏闪烁并启用真 Alpha 透明
        Environment.SetEnvironmentVariable("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "00000000");

        Text = "Deck the Desktop · 冬夜圣诞桌伴";
        BackColor = previewWindowMode ? Color.FromArgb(7, 16, 36) : Color.Black;
        ShowInTaskbar = previewWindowMode;
        FormBorderStyle = previewWindowMode ? FormBorderStyle.Sizable : FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;

        if (previewWindowMode)
        {
            Bounds = new Rectangle(
                screen.WorkingArea.X + 70,
                screen.WorkingArea.Y + 40,
                Math.Min(1400, screen.WorkingArea.Width - 140),
                Math.Min(860, screen.WorkingArea.Height - 80));
        }
        else
        {
            Bounds = RunMode == "overlay" ? screen.WorkingArea : screen.Bounds;
        }
        _cachedPhysRect = Bounds;

        _webView = new WebView2
        {
            Dock = DockStyle.Fill,
            DefaultBackgroundColor = previewWindowMode ? Color.FromArgb(7, 16, 36) : Color.Transparent,
        };
        Controls.Add(_webView);

        LocationChanged += (_, _) => RefreshPhysicalRectCache();
        SizeChanged += (_, _) =>
        {
            RefreshPhysicalRectCache();
            if (IsReady) PushWorkAreaInsets(false);
        };
        Load += async (_, _) => await InitializeAsync();
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            if (!_previewWindowMode)
            {
                cp.ExStyle |= (int)Win32Interop.WS_EX_TOOLWINDOW;
                if (RunMode == "overlay")
                {
                    cp.ExStyle |= (int)(Win32Interop.WS_EX_LAYERED | Win32Interop.WS_EX_TRANSPARENT | Win32Interop.WS_EX_NOACTIVATE);
                }
            }
            return cp;
        }
    }

    protected override void OnPaintBackground(PaintEventArgs e)
    {
        if (!_previewWindowMode && RunMode == "overlay")
        {
            // DWM 透明玻璃合成下，纯黑 RGB(0,0,0) 作为全透明背景
            e.Graphics.Clear(Color.Black);
            return;
        }
        base.OnPaintBackground(e);
    }

    private async Task InitializeAsync()
    {
        try
        {
            if (!_previewWindowMode)
            {
                ApplySurfaceMode(RunMode, false);
            }

            var env = await CoreWebView2Environment.CreateAsync(null, _userDataDir);
            await _webView.EnsureCoreWebView2Async(env);

            if (!_previewWindowMode)
            {
                _webView.DefaultBackgroundColor = Color.Transparent;
            }

            var core = _webView.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = _previewWindowMode;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = _previewWindowMode;

            core.SetVirtualHostNameToFolderMapping(
                "wallpaper.local",
                _wwwrootPath,
                CoreWebView2HostResourceAccessKind.Allow);

            Directory.CreateDirectory(_userAudioDir);
            core.SetVirtualHostNameToFolderMapping(
                "useraudio.local",
                _userAudioDir,
                CoreWebView2HostResourceAccessKind.Allow);

            core.WebMessageReceived += OnWebMessageReceived;
            core.Navigate("https://wallpaper.local/index.html");
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                $"初始化 WebView2 渲染引擎失败：{ex.Message}\n请确认已安装 Microsoft Edge WebView2 Runtime。",
                "Deck the Desktop · 冬夜圣诞桌伴",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }
    }

    /// <summary>获取窗体当前真实物理矩形（供窗口坐标对齐、安全边距计算与线程安全命中检测）</summary>
    public Rectangle GetEffectivePhysicalBounds()
    {
        if (IsHandleCreated && !InvokeRequired && Win32Interop.GetWindowRect(Handle, out var rect) && rect.Width > 0 && rect.Height > 0)
        {
            _cachedPhysRect = new Rectangle(rect.Left, rect.Top, rect.Width, rect.Height);
            return _cachedPhysRect;
        }
        if (_cachedPhysRect.Width > 0 && _cachedPhysRect.Height > 0)
        {
            return _cachedPhysRect;
        }
        return RunMode == "overlay" ? TargetScreen.WorkingArea : TargetScreen.Bounds;
    }

    /// <summary>获取与前端 CSS 像素 1:1 对齐的精确有效 DPI 缩放系数</summary>
    public double GetEffectiveDpiScale()
    {
        Rectangle r = _cachedPhysRect;
        double cssW = Volatile.Read(ref _viewportCssWidth);
        if (r.Width > 100 && cssW > 100)
        {
            double ratio = r.Width / cssW;
            if (ratio >= 0.5 && ratio <= 4.0)
            {
                return ratio;
            }
        }
        if (IsHandleCreated && RunMode != "wallpaper")
        {
            try
            {
                uint winDpi = Win32Interop.GetDpiForWindow(Handle);
                if (winDpi >= 72)
                {
                    return winDpi / 96.0;
                }
            }
            catch
            {
                // 忽略回退
            }
        }
        return DpiScale > 0.1 ? DpiScale : 1.0;
    }

    private void RefreshPhysicalRectCache()
    {
        if (IsHandleCreated && Win32Interop.GetWindowRect(Handle, out var rect) && rect.Width > 0 && rect.Height > 0)
        {
            _cachedPhysRect = new Rectangle(rect.Left, rect.Top, rect.Width, rect.Height);
        }
        else
        {
            _cachedPhysRect = RunMode == "overlay" ? TargetScreen.WorkingArea : TargetScreen.Bounds;
        }
    }

    /// <summary>计算当前窗体四边被 Windows 任务栏占用的安全留白（CSS 逻辑像素）</summary>
    public WorkAreaInsetsDto ComputeWorkAreaInsets()
    {
        if (_previewWindowMode)
        {
            return new WorkAreaInsetsDto(0, 0, 0, 0);
        }

        Rectangle winRect = GetEffectivePhysicalBounds();
        Rectangle work = TargetScreen.WorkingArea;
        double scale = GetEffectiveDpiScale();
        double inv = scale > 0.1 ? 1.0 / scale : 1.0;

        double top = Math.Max(0, Math.Round((work.Top - winRect.Top) * inv, 1));
        double bottom = Math.Max(0, Math.Round((winRect.Bottom - work.Bottom) * inv, 1));
        double left = Math.Max(0, Math.Round((work.Left - winRect.Left) * inv, 1));
        double right = Math.Max(0, Math.Round((winRect.Right - work.Right) * inv, 1));
        return new WorkAreaInsetsDto(top, right, bottom, left);
    }

    public void PushWorkAreaInsets(bool force = false)
    {
        if (!IsReady) return;
        var insets = ComputeWorkAreaInsets();
        string json = JsonSerializer.Serialize(new { type = "workAreaInsets", insets });
        if (!force && json == _lastInsetsHash) return;
        _lastInsetsHash = json;
        PostRawJson(json);
    }

    /// <summary>切换底层 WorkerW 壁纸模式 vs 透明置顶伴侣覆盖模式</summary>
    public void ApplySurfaceMode(string runMode, bool interactive, bool fullScreenIdle = false)
    {
        if (_previewWindowMode) return;
        RunMode = runMode == "wallpaper" ? "wallpaper" : "overlay";
        IsEditOverlay = interactive;
        DpiScale = Win32Interop.GetScreenDpiScale(TargetScreen);

        if (RunMode == "wallpaper")
        {
            IsClickThrough = false;
            if (interactive)
            {
                WorkerWAttach.DetachToInteractiveOverlay(this, TargetScreen);
            }
            else
            {
                WorkerWAttach.AttachFormToMonitor(this, TargetScreen, out _);
            }
            RefreshPhysicalRectCache();
            if (IsReady) PushWorkAreaInsets(true);
            return;
        }

        // === 透明置顶伴侣模式 ===
        IntPtr hwnd = Handle;
        Win32Interop.SetParent(hwnd, IntPtr.Zero);

        long style = Win32Interop.GetWindowLongPtr(hwnd, Win32Interop.GWL_STYLE).ToInt64();
        style &= ~(Win32Interop.WS_CHILD | Win32Interop.WS_CAPTION | Win32Interop.WS_THICKFRAME);
        style |= Win32Interop.WS_POPUP;
        Win32Interop.SetWindowLongPtr(hwnd, Win32Interop.GWL_STYLE, new IntPtr(style));

        _layeredAlphaInitialized = false;
        SetOverlayClickThrough(!interactive && !fullScreenIdle, forceApply: true);

        // 启用整窗 DWM 真 Alpha 玻璃透明，使 WebView2 透明像素直接透出真实应用窗口
        var margins = new Win32Interop.MARGINS { LeftWidth = -1, RightWidth = -1, TopHeight = -1, BottomHeight = -1 };
        Win32Interop.DwmExtendFrameIntoClientArea(hwnd, ref margins);

        Rectangle area = fullScreenIdle ? TargetScreen.Bounds : TargetScreen.WorkingArea;
        uint flags = Win32Interop.SWP_FRAMECHANGED | Win32Interop.SWP_SHOWWINDOW;
        if (!interactive)
        {
            flags |= Win32Interop.SWP_NOACTIVATE;
        }

        Win32Interop.SetWindowPos(
            hwnd,
            Win32Interop.HWND_TOPMOST,
            area.X,
            area.Y,
            area.Width,
            area.Height,
            flags);

        RefreshPhysicalRectCache();
        if (IsReady) PushWorkAreaInsets(true);

        if (interactive)
        {
            Activate();
        }
    }

    /// <summary>
    /// 切换画布交互工具态（如滚雪球 / 拉彩灯 / 放挂饰）：
    /// - overlay 模式：短暂解锁全屏穿透，允许在真实窗口顶面直接绘制彩灯/堆雪人，完成后即刻恢复穿透
    /// - wallpaper 模式：不暴力拔出 WorkerW 盖住桌面图标，而是保持桌面图标可见并靠全局钩子无缝转发拖拽！
    /// </summary>
    public void SetCanvasToolMode(bool enabled)
    {
        IsCanvasToolMode = enabled;
        if (_previewWindowMode) return;

        if (RunMode == "overlay")
        {
            IsEditOverlay = enabled;
            SetOverlayClickThrough(!enabled, forceApply: false);
            if (enabled)
            {
                Win32Interop.ForceForegroundWindow(Handle);
                Activate();
            }
        }
    }

    public void SetHostDragLock(bool locked)
    {
        _hostDragLock = locked;
    }

    /// <summary>动态开关透明覆盖层的鼠标穿透属性（悬停树枝/雪人/铲雪车/控制胶囊或拖拽时无缝接管，绝不闪烁断链）</summary>
    public void SetOverlayClickThrough(bool clickThrough, bool forceApply = false)
    {
        if (_previewWindowMode || RunMode != "overlay") return;
        if (!forceApply && IsClickThrough == clickThrough && _layeredAlphaInitialized) return;

        IntPtr hwnd = Handle;
        long exStyle = Win32Interop.GetWindowLongPtr(hwnd, Win32Interop.GWL_EXSTYLE).ToInt64();
        exStyle |= Win32Interop.WS_EX_TOOLWINDOW | Win32Interop.WS_EX_LAYERED;

        if (clickThrough)
        {
            exStyle |= Win32Interop.WS_EX_TRANSPARENT | Win32Interop.WS_EX_NOACTIVATE;
        }
        else
        {
            exStyle &= ~(Win32Interop.WS_EX_TRANSPARENT | Win32Interop.WS_EX_NOACTIVATE);
        }

        Win32Interop.SetWindowLongPtr(hwnd, Win32Interop.GWL_EXSTYLE, new IntPtr(exStyle));
        if (!_layeredAlphaInitialized)
        {
            Win32Interop.SetLayeredWindowAttributes(hwnd, 0, 255, Win32Interop.LWA_ALPHA);
            _layeredAlphaInitialized = true;
        }
        Win32Interop.SetWindowPos(
            hwnd,
            IntPtr.Zero,
            0,
            0,
            0,
            0,
            Win32Interop.SWP_NOMOVE | Win32Interop.SWP_NOSIZE | Win32Interop.SWP_NOZORDER | Win32Interop.SWP_NOACTIVATE | Win32Interop.SWP_FRAMECHANGED);
        IsClickThrough = clickThrough;
    }

    /// <summary>
    /// 线程安全的物理坐标 -> WebView2 CSS 逻辑像素换算（零跨线程 Win32 阻塞、抗 DPI 漂移）
    /// </summary>
    private (double lx, double ly) PhysicalToLogicalFast(int physicalX, int physicalY)
    {
        Rectangle rect = _cachedPhysRect;
        if (rect.Width <= 0 || rect.Height <= 0)
        {
            rect = RunMode == "overlay" ? TargetScreen.WorkingArea : TargetScreen.Bounds;
        }

        double cssW = Volatile.Read(ref _viewportCssWidth);
        double cssH = Volatile.Read(ref _viewportCssHeight);
        if (cssW > 100 && cssH > 100 && rect.Width > 100 && rect.Height > 100)
        {
            double lx = (physicalX - rect.Left) * (cssW / rect.Width);
            double ly = (physicalY - rect.Top) * (cssH / rect.Height);
            return (Math.Round(lx, 1), Math.Round(ly, 1));
        }

        double scale = DpiScale > 0.1 ? DpiScale : 1.0;
        double inv = 1.0 / scale;
        return (Math.Round((physicalX - rect.Left) * inv, 1), Math.Round((physicalY - rect.Top) * inv, 1));
    }

    /// <summary>线程安全、零阻塞的热区命中检测（可直接被 GlobalMouseHook 低级钩子回调安全调用）</summary>
    public bool IsPointInInteractiveZoneFast(int physicalX, int physicalY)
    {
        var zones = _interactiveZones;
        if (zones.Count == 0) return false;
        var (lx, ly) = PhysicalToLogicalFast(physicalX, physicalY);

        for (int i = 0; i < zones.Count; i++)
        {
            var z = zones[i];
            if (lx >= z.X && lx <= z.X + z.Width && ly >= z.Y && ly <= z.Y + z.Height)
            {
                return true;
            }
        }
        return false;
    }

    public bool IsPointInInteractiveZone(int physicalX, int physicalY)
    {
        return IsPointInInteractiveZoneFast(physicalX, physicalY);
    }

    public void EnterEditOverlay(bool openControlCenter = true, string? tab = null)
    {
        if (_previewWindowMode)
        {
            Activate();
            PostMessage(new { type = "editMode", enabled = true, openControlCenter, tab });
            return;
        }
        SetCanvasToolMode(true);
        PostMessage(new { type = "editMode", enabled = true, openControlCenter, tab });
    }

    public void ExitEditOverlay()
    {
        if (_previewWindowMode)
        {
            PostMessage(new { type = "editMode", enabled = false });
            return;
        }
        if (!IsEditOverlay && !IsCanvasToolMode) return;
        PostMessage(new { type = "editMode", enabled = false });
        SetCanvasToolMode(false);
    }

    public void SendInitState(JsonElement? savedState, bool editMode, bool hostFxOverlayActive = false)
    {
        var insets = ComputeWorkAreaInsets();
        _lastInsetsHash = JsonSerializer.Serialize(new { type = "workAreaInsets", insets });

        if (savedState.HasValue)
        {
            PostMessage(new
            {
                type = "init",
                screenId = ScreenId,
                editMode,
                runMode = RunMode,
                workAreaInsets = insets,
                standalonePanel = false,
                windowFxOverlay = false,
                hostFxOverlayActive,
                monitorLayout = MonitorLayout,
                state = savedState.Value,
            });
        }
        else
        {
            PostMessage(new
            {
                type = "init",
                screenId = ScreenId,
                editMode,
                runMode = RunMode,
                workAreaInsets = insets,
                standalonePanel = false,
                windowFxOverlay = false,
                hostFxOverlayActive,
                monitorLayout = MonitorLayout,
            });
        }
    }

    public void PushMouseMove(int physicalX, int physicalY)
    {
        if (!IsReady) return;
        // Overlay 模式下非穿透态 WebView2 已直接接收原生 Win32 鼠标移动，严禁重复注入导致速度计算抖动
        if (RunMode == "overlay" && (!IsClickThrough || IsEditOverlay)) return;
        var (lx, ly) = PhysicalToLogicalFast(physicalX, physicalY);
        PostMessage(new { type = "mouseMove", x = lx, y = ly });
    }

    public void PushMouseDown(int physicalX, int physicalY, int button)
    {
        if (!IsReady) return;
        if (RunMode == "overlay" && IsEditOverlay) return;
        var (lx, ly) = PhysicalToLogicalFast(physicalX, physicalY);
        PostMessage(new { type = "mouseDown", x = lx, y = ly, button });
    }

    public void PushMouseUp(int physicalX, int physicalY, int button)
    {
        if (!IsReady) return;
        if (RunMode == "overlay" && IsEditOverlay) return;
        var (lx, ly) = PhysicalToLogicalFast(physicalX, physicalY);
        PostMessage(new { type = "mouseUp", x = lx, y = ly, button });
    }

    public void PushMouseClick(int physicalX, int physicalY)
    {
        if (!IsReady) return;
        if (RunMode == "overlay" && IsEditOverlay) return;
        var (lx, ly) = PhysicalToLogicalFast(physicalX, physicalY);
        PostMessage(new { type = "mouseClick", x = lx, y = ly, button = 0 });
    }

    public void PushObstacles(IReadOnlyList<object> obstacles, bool force = false)
    {
        if (!IsReady) return;
        string itemsJson = JsonSerializer.Serialize(obstacles);
        if (!force && itemsJson == _lastObstaclesHash) return;
        _lastObstaclesHash = itemsJson;
        double hostTsMs = Math.Round(Stopwatch.GetTimestamp() * (1000.0 / Stopwatch.Frequency), 2);
        string payload = $"{{\"type\":\"obstacles\",\"hostTsMs\":{hostTsMs.ToString(System.Globalization.CultureInfo.InvariantCulture)},\"items\":{itemsJson}}}";
        PostRawJson(payload);
    }

    public void PushWindowShake(string obstacleId, double impulseX)
    {
        if (!IsReady) return;
        PostMessage(new { type = "windowShake", obstacleId, impulseX });
    }

    public void PushIdleState(bool active)
    {
        if (!IsReady) return;
        PostMessage(new { type = "idleState", active });
    }

    public void PushVisibility(bool paused)
    {
        if (!IsReady) return;
        PostMessage(new { type = "visibility", paused });
    }

    public void PushSettingsPatch(object patch)
    {
        if (!IsReady) return;
        PostMessage(new { type = "settingsPatch", patch });
    }

    public void PushCommand(string commandName)
    {
        if (!IsReady) return;
        PostMessage(new { type = "command", name = commandName });
    }

    public void PushPanelState(bool topMost, bool visible)
    {
        if (!IsReady) return;
        PostMessage(new { type = "panelState", topMost, visible });
    }

    public void PushMonitorLayout(MonitorLayoutDto layout)
    {
        MonitorLayout = layout;
        MonitorIndex = layout.index;
        if (!IsReady) return;
        PostMessage(new { type = "monitorLayout", layout });
    }

    public void PushGlobalMouse(double nx, double ny, int physX, int physY)
    {
        if (!IsReady) return;
        PostMessage(new { type = "globalMouse", mouse = new { nx, ny, physX, physY } });
    }

    public void PushCrossScreenRelay(JsonElement relay)
    {
        if (!IsReady) return;
        PostMessage(new { type = "crossScreenRelay", relay });
    }

    public void PushHostFxOverlayActive(bool active)
    {
        if (!IsReady) return;
        PostMessage(new { type = "hostFxOverlayActive", active });
    }

    public void PushTrackedWindowCount(int count)
    {
        if (!IsReady) return;
        PostMessage(new { type = "trackedWindowCount", count });
    }

    public void PushDockPillVisibility(bool visible)
    {
        if (!IsReady) return;
        PostMessage(new { type = "dockPillVisibility", visible });
    }

    public void PushPanelAction(string action, JsonElement? payload)
    {
        if (!IsReady) return;
        if (payload.HasValue)
        {
            PostMessage(new { type = "panelAction", action, payload = payload.Value });
        }
        else
        {
            PostMessage(new { type = "panelAction", action });
        }
    }

    public void PushLocalAudioPicked(IReadOnlyList<LocalAudioTrackDto> tracks)
    {
        if (!IsReady) return;
        PostMessage(new { type = "localAudioPicked", tracks });
    }

    private void PostMessage(object payload)
    {
        PostRawJson(JsonSerializer.Serialize(payload));
    }

    private void PostRawJson(string json)
    {
        if (IsDisposed || _webView.CoreWebView2 == null) return;
        try
        {
            if (InvokeRequired)
            {
                BeginInvoke(() =>
                {
                    if (!IsDisposed && _webView.CoreWebView2 != null)
                    {
                        _webView.CoreWebView2.PostWebMessageAsJson(json);
                    }
                });
            }
            else
            {
                _webView.CoreWebView2.PostWebMessageAsJson(json);
            }
        }
        catch
        {
            // 忽略窗体销毁期间的消息投递异常
        }
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            if (!doc.RootElement.TryGetProperty("type", out var typeProp)) return;
            string? msgType = typeProp.GetString();

            if (msgType == "ready")
            {
                IsReady = true;
                RefreshPhysicalRectCache();
                WebReady?.Invoke(this);
            }
            else if (msgType == "viewportMetrics")
            {
                if (doc.RootElement.TryGetProperty("cssWidth", out var cwEl) &&
                    doc.RootElement.TryGetProperty("cssHeight", out var chEl))
                {
                    double cw = cwEl.GetDouble();
                    double ch = chEl.GetDouble();
                    if (cw > 100 && ch > 100)
                    {
                        Volatile.Write(ref _viewportCssWidth, cw);
                        Volatile.Write(ref _viewportCssHeight, ch);
                        RefreshPhysicalRectCache();
                        PushWorkAreaInsets(false);
                    }
                }
            }
            else if (msgType == "panelSnapshot")
            {
                // 直接透传包含最新快照的 JSON 给独立控制面板，避免额外反序列化损耗
                PanelSnapshotReceived?.Invoke(e.WebMessageAsJson);
            }
            else if (msgType == "crossScreenRelay" && doc.RootElement.TryGetProperty("relay", out var relayEl))
            {
                CrossScreenRelayRequested?.Invoke(this, relayEl.Clone());
            }
            else if (msgType == "saveState" && doc.RootElement.TryGetProperty("state", out var stateEl))
            {
                SceneStateSaved?.Invoke(stateEl.Clone());
            }
            else if (msgType == "requestExitEditMode")
            {
                ExitEditModeRequested?.Invoke();
            }
            else if (msgType == "setRunMode" && doc.RootElement.TryGetProperty("mode", out var modeEl))
            {
                string? m = modeEl.GetString();
                if (m is "overlay" or "wallpaper")
                {
                    RunModeChangeRequested?.Invoke(m);
                }
            }
            else if (msgType == "setMultiMonitorMode" && doc.RootElement.TryGetProperty("mode", out var mmEl))
            {
                string? m = mmEl.GetString();
                if (m is "all" or "primary")
                {
                    MultiMonitorModeChangeRequested?.Invoke(m);
                }
            }
            else if (msgType == "setDockPillVisible" && doc.RootElement.TryGetProperty("visible", out var dpEl))
            {
                DockPillVisibilityChangeRequested?.Invoke(dpEl.GetBoolean());
            }
            else if (msgType == "setIdleConfig")
            {
                bool enabled = doc.RootElement.TryGetProperty("enabled", out var en) && en.GetBoolean();
                int mins = doc.RootElement.TryGetProperty("minutes", out var mn) ? mn.GetInt32() : 3;
                IdleConfigChangeRequested?.Invoke(enabled, Math.Clamp(mins, 1, 60));
            }
            else if (msgType == "setSystemWallpaper" && doc.RootElement.TryGetProperty("relativePath", out var pathEl))
            {
                string? rel = pathEl.GetString();
                if (!string.IsNullOrWhiteSpace(rel))
                {
                    SystemWallpaperRequested?.Invoke(rel);
                }
            }
            else if (msgType == "setInteractiveZones" && doc.RootElement.TryGetProperty("zones", out var zonesEl))
            {
                var next = new List<InteractiveZone>();
                foreach (var z in zonesEl.EnumerateArray())
                {
                    double zx = z.TryGetProperty("x", out var xEl) ? xEl.GetDouble() : 0;
                    double zy = z.TryGetProperty("y", out var yEl) ? yEl.GetDouble() : 0;
                    double zw = z.TryGetProperty("width", out var wEl) ? wEl.GetDouble() : 0;
                    double zh = z.TryGetProperty("height", out var hEl) ? hEl.GetDouble() : 0;
                    if (zw > 4 && zh > 4)
                    {
                        next.Add(new InteractiveZone(zx, zy, zw, zh));
                    }
                }
                _interactiveZones = next;
            }
            else if (msgType == "setPointerCapture" && doc.RootElement.TryGetProperty("active", out var capEl))
            {
                _webPointerCapture = capEl.GetBoolean();
                if (RunMode == "overlay" && !IsEditOverlay && _webPointerCapture && IsClickThrough)
                {
                    SetOverlayClickThrough(false);
                }
            }
            else if (msgType == "requestEnterEditMode")
            {
                bool openPanel = !doc.RootElement.TryGetProperty("openPanel", out var op) || op.GetBoolean();
                string? tab = doc.RootElement.TryGetProperty("tab", out var tb) ? tb.GetString() : null;
                EnterEditModeRequested?.Invoke(openPanel, tab);
            }
            else if (msgType == "pickLocalAudio")
            {
                PickLocalAudioRequested?.Invoke(this);
            }
            else if (msgType == "deleteLocalAudio" && doc.RootElement.TryGetProperty("fileName", out var fnEl))
            {
                string? fileName = fnEl.GetString();
                if (!string.IsNullOrWhiteSpace(fileName))
                {
                    DeleteLocalAudioRequested?.Invoke(fileName);
                }
            }
        }
        catch
        {
            // 忽略异常消息结构
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!_previewWindowMode && RunMode == "wallpaper")
        {
            Win32Interop.SetParent(Handle, IntPtr.Zero);
        }
        base.OnFormClosing(e);
    }
}
