using System.Text.Json;
using ChristmasWallpaperHost.Native;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ChristmasWallpaperHost.Core;

/// <summary>
/// 独立原生无边框控制面板窗体（零黑边设计 + Win11 原生 DWM 圆角与暖金细边框 + 多屏自由拖拽）
/// - 彻底摒弃会导致黑边/黑三角的 WS_EX_LAYERED+LWA_ALPHA 透明外框，WebView2 100% 贴满窗体且底色与面板主色一致
/// - Win11 自动启用原生 DWM 圆角（DWMWCP_ROUND）、柔和暖金细边框（#4a3f2f）与原生柔和阴影；Win10 自动降级为干净阴影贴边
/// - 支持 125Hz 原生 Win32 屏幕拖拽、跨所有显示器（含副屏负坐标与混合 DPI）自由拖放、边缘磁吸与位置持久化
/// </summary>
internal sealed class ControlPanelWindow : Form
{
    private const int LogicalPanelWidth = 420;
    private const int LogicalPanelHeight = 620;
    private const int SnapEdgeThresholdPx = 16;

    // 与前端 styles.css 控制面板主色严格一致（#0d1422），杜绝任何白闪/黑边
    private static readonly Color PanelBgColor = Color.FromArgb(13, 20, 34);
    // Win11 DWMWA_BORDER_COLOR 使用 COLORREF (0x00BBGGRR)：#4a3f2f -> R=0x4a, G=0x3f, B=0x2f -> 0x002F3F4A
    private const int WarmGoldBorderColorRef = 0x002F3F4A;

    private readonly WebView2 _webView;
    private readonly string _wwwrootPath;
    private readonly string _userDataDir;
    private readonly string _userAudioDir;
    private readonly System.Windows.Forms.Timer _dragTimer;

    private bool _isReady;
    private bool _isInitializing;
    private bool _allowRealClose;
    private bool _isDragging;
    private Win32Interop.POINT _dragStartCursor;
    private Win32Interop.RECT _dragStartRect;
    private int _lastDragAppliedX;
    private int _lastDragAppliedY;

    private string? _pendingTab;
    private string? _pendingSnapshotJson;
    private string _currentRunMode = "wallpaper";
    private JsonElement? _initialSavedState;

    // 线程安全可见性与物理矩形缓存（供 GlobalMouseHook 低级回调零阻塞判重）
    private volatile bool _visibleSnapshot;
    private Rectangle _boundsSnapshot;

    public bool IsTopMostPinned { get; private set; }
    public bool IsPanelVisible => _visibleSnapshot;

    public event Action<string, JsonElement?>? PanelActionReceived;
    public event Action<int, int>? PositionSaved;
    public event Action<bool>? TopMostChanged;
    public event Action<bool>? VisibilityChanged;
    public event Action? PanelReady;
    public event Action? PickLocalAudioRequested;
    public event Action<string>? DeleteLocalAudioRequested;

    public ControlPanelWindow(
        string wwwrootPath,
        string userDataDir,
        string userAudioDir,
        int? savedX,
        int? savedY,
        bool initialTopMost)
    {
        _wwwrootPath = wwwrootPath;
        _userDataDir = userDataDir;
        _userAudioDir = userAudioDir;
        IsTopMostPinned = initialTopMost;

        // 设为与面板主色一致的深冬夜底色，彻底避免初始化黑屏或白屏闪烁
        Environment.SetEnvironmentVariable("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "FF0D1422");

        Text = "冬夜圣诞控制中心 · WinterGlow";
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = PanelBgColor;
        TopMost = initialTopMost;
        DoubleBuffered = true;

        var initialRect = ResolveInitialBounds(savedX, savedY);
        Bounds = initialRect;
        _boundsSnapshot = initialRect;

        _webView = new WebView2
        {
            Dock = DockStyle.Fill,
            DefaultBackgroundColor = PanelBgColor,
        };
        Controls.Add(_webView);

        _dragTimer = new System.Windows.Forms.Timer { Interval = 8 };
        _dragTimer.Tick += OnDragTimerTick;

        LocationChanged += (_, _) => RefreshBoundsSnapshot();
        SizeChanged += (_, _) => RefreshBoundsSnapshot();
        Deactivate += (_, _) =>
        {
            // 未开启置顶图钉时，点击桌面其他应用自然取消置顶不霸占前景
            if (!IsTopMostPinned && Visible && !_isDragging && IsHandleCreated)
            {
                TopMost = false;
            }
        };
        VisibleChanged += (_, _) =>
        {
            _visibleSnapshot = Visible;
            RefreshBoundsSnapshot();
            VisibilityChanged?.Invoke(Visible);
        };
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            // 不使用 WS_EX_LAYERED，彻底消除四周黑边/黑三角；附加 CS_DROPSHADOW 增强 Win10/11 悬浮阴影层次
            cp.ExStyle |= (int)Win32Interop.WS_EX_TOOLWINDOW;
            cp.ClassStyle |= Win32Interop.CS_DROPSHADOW;
            return cp;
        }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        ApplyNativeDwmChrome();
        RefreshBoundsSnapshot();
    }

    /// <summary>供全局鼠标钩子线程零阻塞判定光标是否落在控制面板区域内</summary>
    public bool ContainsScreenPoint(int physicalX, int physicalY)
    {
        if (!_visibleSnapshot) return false;
        Rectangle r = _boundsSnapshot;
        return physicalX >= r.Left && physicalX <= r.Right && physicalY >= r.Top && physicalY <= r.Bottom;
    }

    /// <summary>打开并安全聚焦独立控制面板（未保存位置时自动在鼠标所在屏居中展示）</summary>
    public void ShowPanel(string? tab, string runMode, JsonElement? savedState, string? latestSnapshotJson, bool hasSavedPos)
    {
        _currentRunMode = runMode == "overlay" ? "overlay" : "wallpaper";
        _initialSavedState = savedState;
        if (!string.IsNullOrWhiteSpace(latestSnapshotJson))
        {
            _pendingSnapshotJson = latestSnapshotJson;
        }
        if (!string.IsNullOrWhiteSpace(tab))
        {
            _pendingTab = tab;
        }

        if (!hasSavedPos)
        {
            // 首次打开时自动定位到当前鼠标所在屏幕（或主屏）工作区居中，天然适配多显示器！
            Bounds = ResolveCenteredBoundsForScreen(Screen.FromPoint(Cursor.Position));
        }
        else
        {
            EnsureOnValidScreen();
        }

        if (!IsHandleCreated)
        {
            CreateHandle();
        }
        ApplyNativeDwmChrome();

        if (!Visible)
        {
            Show();
        }

        TopMost = IsTopMostPinned;
        Win32Interop.SetWindowPos(
            Handle,
            IsTopMostPinned ? Win32Interop.HWND_TOPMOST : Win32Interop.HWND_TOP,
            Left,
            Top,
            Width,
            Height,
            Win32Interop.SWP_SHOWWINDOW | Win32Interop.SWP_FRAMECHANGED);

        Win32Interop.ForceForegroundWindow(Handle);
        Activate();
        _webView.Focus();
        RefreshBoundsSnapshot();

        if (!_isReady && !_isInitializing)
        {
            _ = InitializeWebViewAsync();
        }
        else if (_isReady)
        {
            PostPanelState();
            if (!string.IsNullOrWhiteSpace(_pendingSnapshotJson))
            {
                PostRawJson(_pendingSnapshotJson);
            }
            if (!string.IsNullOrWhiteSpace(_pendingTab))
            {
                string targetTab = _pendingTab;
                _pendingTab = null;
                PostMessage(new { type = "editMode", enabled = true, openControlCenter = true, tab = targetTab });
            }
        }
    }

    /// <summary>立刻彻底隐藏独立控制面板（保留 WebView2 实例秒开，同步向主壁纸广播 visible=false 绝不残留）</summary>
    public void HidePanel()
    {
        StopNativeDrag(savePosition: false);
        bool wasVisible = Visible || _visibleSnapshot;
        _visibleSnapshot = false;
        if (IsHandleCreated)
        {
            Win32Interop.ShowWindow(Handle, Win32Interop.SW_HIDE);
        }
        if (Visible)
        {
            Visible = false;
            Hide();
        }
        PostPanelState();
        if (wasVisible)
        {
            VisibilityChanged?.Invoke(false);
        }
    }

    /// <summary>推送主壁纸窗口最新快照到独立控制面板</summary>
    public void PushSnapshotJson(string panelSnapshotEnvelopeJson)
    {
        _pendingSnapshotJson = panelSnapshotEnvelopeJson;
        if (_isReady && Visible)
        {
            PostRawJson(panelSnapshotEnvelopeJson);
        }
    }

    /// <summary>实时同步全屏幕追踪到的真实软件窗口总数，彻底消除「追踪 0 个窗口」滞后</summary>
    public void PushTrackedWindowCount(int count)
    {
        if (_isReady)
        {
            PostMessage(new { type = "trackedWindowCount", count });
        }
    }

    public void SetTopMostPinned(bool pinned, bool notifyConfig = true)
    {
        IsTopMostPinned = pinned;
        TopMost = pinned;
        if (IsHandleCreated)
        {
            Win32Interop.SetWindowPos(
                Handle,
                pinned ? Win32Interop.HWND_TOPMOST : Win32Interop.HWND_NOTOPMOST,
                0,
                0,
                0,
                0,
                Win32Interop.SWP_NOMOVE | Win32Interop.SWP_NOSIZE | Win32Interop.SWP_NOACTIVATE);
        }
        PostPanelState();
        if (notifyConfig)
        {
            TopMostChanged?.Invoke(pinned);
        }
    }

    public void CloseForShutdown()
    {
        _allowRealClose = true;
        StopNativeDrag(savePosition: false);
        if (!IsDisposed)
        {
            Close();
        }
    }

    /// <summary>应用 Windows 11 原生 DWM 圆角、柔和暖金细边框与深色标题属性（Win10 静默安全降级，零黑边）</summary>
    private void ApplyNativeDwmChrome()
    {
        if (!IsHandleCreated) return;
        IntPtr hwnd = Handle;
        try
        {
            int dark = 1;
            Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));

            int cornerPref = Win32Interop.DWMWCP_ROUND;
            Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_WINDOW_CORNER_PREFERENCE, ref cornerPref, sizeof(int));

            int borderColor = WarmGoldBorderColorRef;
            Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_BORDER_COLOR, ref borderColor, sizeof(int));
        }
        catch
        {
            // Win10 及早期系统自动忽略不支持的 DWM 属性，保持干净零黑边贴合
        }
    }

    private async Task InitializeWebViewAsync()
    {
        if (_isInitializing || IsDisposed) return;
        _isInitializing = true;
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null, _userDataDir);
            await _webView.EnsureCoreWebView2Async(env);
            _webView.DefaultBackgroundColor = PanelBgColor;

            var core = _webView.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;

            // 在页面任何脚本执行前注入独立控制面板标识与主背景色，杜绝任何黑边或白闪
            await core.AddScriptToExecuteOnDocumentCreatedAsync(
                "window.__WINTERGLOW_PANEL_MODE__ = true;" +
                "document.documentElement && document.documentElement.classList.add('standalone-panel-host');");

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
            core.Navigate("https://wallpaper.local/index.html?standalonePanel=1");
        }
        catch (Exception ex)
        {
            _isInitializing = false;
            MessageBox.Show(
                $"初始化独立控制面板失败：{ex.Message}",
                "冬夜圣诞控制中心",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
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
                _isReady = true;
                SendInitToPanel();
                PanelReady?.Invoke();
            }
            else if (msgType == "startPanelDrag")
            {
                StartNativeDrag();
            }
            else if (msgType == "togglePanelTopMost")
            {
                bool next = doc.RootElement.TryGetProperty("topMost", out var tm)
                    ? tm.GetBoolean()
                    : !IsTopMostPinned;
                SetTopMostPinned(next, notifyConfig: true);
            }
            else if (msgType is "closeControlPanel" or "requestExitEditMode")
            {
                HidePanel();
            }
            else if (msgType == "snapControlPanel")
            {
                string anchor = doc.RootElement.TryGetProperty("anchor", out var an) ? (an.GetString() ?? "right") : "right";
                SnapToWorkArea(anchor);
            }
            else if (msgType == "panelAction" && doc.RootElement.TryGetProperty("action", out var actEl))
            {
                string? action = actEl.GetString();
                if (!string.IsNullOrWhiteSpace(action))
                {
                    JsonElement? payload = doc.RootElement.TryGetProperty("payload", out var pl) ? pl.Clone() : null;
                    PanelActionReceived?.Invoke(action, payload);
                }
            }
            else if (msgType == "pickLocalAudio")
            {
                PickLocalAudioRequested?.Invoke();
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

    private void SendInitToPanel()
    {
        // 1. 立即暂停独立面板内的 Canvas 60fps 动画，确保控制面板零渲染消耗
        PostMessage(new { type = "visibility", paused = true });

        // 2. 下发独立控制面板初始化状态
        if (_initialSavedState.HasValue)
        {
            PostMessage(new
            {
                type = "init",
                screenId = "control-panel",
                editMode = true,
                runMode = _currentRunMode,
                standalonePanel = true,
                panelTopMost = IsTopMostPinned,
                workAreaInsets = new { top = 0, right = 0, bottom = 0, left = 0 },
                state = _initialSavedState.Value,
            });
        }
        else
        {
            PostMessage(new
            {
                type = "init",
                screenId = "control-panel",
                editMode = true,
                runMode = _currentRunMode,
                standalonePanel = true,
                panelTopMost = IsTopMostPinned,
                workAreaInsets = new { top = 0, right = 0, bottom = 0, left = 0 },
            });
        }

        PostPanelState();

        if (!string.IsNullOrWhiteSpace(_pendingSnapshotJson))
        {
            PostRawJson(_pendingSnapshotJson);
        }

        if (!string.IsNullOrWhiteSpace(_pendingTab))
        {
            string tab = _pendingTab;
            _pendingTab = null;
            PostMessage(new { type = "editMode", enabled = true, openControlCenter = true, tab });
        }
    }

    private void PostPanelState()
    {
        if (!_isReady) return;
        PostMessage(new { type = "panelState", topMost = IsTopMostPinned, visible = Visible });
    }

    /// <summary>启动 125Hz 原生 Win32 跨屏屏幕拖拽（适配任意多显示器虚拟桌面与副屏负坐标）</summary>
    private void StartNativeDrag()
    {
        if (!Visible || IsDisposed) return;
        if (!Win32Interop.GetCursorPos(out var curPt)) return;
        if (!Win32Interop.GetWindowRect(Handle, out var winRect)) return;

        if ((Win32Interop.GetAsyncKeyState(Win32Interop.VK_LBUTTON) & 0x8000) == 0)
        {
            return;
        }

        _dragStartCursor = curPt;
        _dragStartRect = winRect;
        _lastDragAppliedX = winRect.Left;
        _lastDragAppliedY = winRect.Top;
        _isDragging = true;
        _dragTimer.Start();
    }

    private void OnDragTimerTick(object? sender, EventArgs e)
    {
        if (!_isDragging || !Visible || IsDisposed)
        {
            StopNativeDrag(savePosition: false);
            return;
        }

        bool leftStillDown = (Win32Interop.GetAsyncKeyState(Win32Interop.VK_LBUTTON) & 0x8000) != 0;
        if (!leftStillDown)
        {
            StopNativeDrag(savePosition: true);
            return;
        }

        if (!Win32Interop.GetCursorPos(out var cur)) return;

        int w = _dragStartRect.Width;
        int h = _dragStartRect.Height;
        int targetX = _dragStartRect.Left + (cur.X - _dragStartCursor.X);
        int targetY = _dragStartRect.Top + (cur.Y - _dragStartCursor.Y);

        // 按光标所在显示器执行边缘磁吸，并基于所有屏幕的虚拟桌面做防丢界保护（绝不限制在主屏内！）
        var screen = Screen.FromPoint(new Point(cur.X, cur.Y));
        Rectangle work = screen.WorkingArea;
        Rectangle vScreen = SystemInformation.VirtualScreen;

        if (Math.Abs(targetX - (work.Left + 10)) <= SnapEdgeThresholdPx)
            targetX = work.Left + 10;
        else if (Math.Abs((targetX + w) - (work.Right - 10)) <= SnapEdgeThresholdPx)
            targetX = work.Right - w - 10;

        if (Math.Abs(targetY - (work.Top + 10)) <= SnapEdgeThresholdPx)
            targetY = work.Top + 10;
        else if (Math.Abs((targetY + h) - (work.Bottom - 10)) <= SnapEdgeThresholdPx)
            targetY = work.Bottom - h - 10;

        // 仅防止拖出整个多屏虚拟桌面外找不回（顶部不高于当前屏工作区上沿，左右横跨任意副屏畅通无阻）
        int minX = vScreen.Left - w + 140;
        int maxX = vScreen.Right - 140;
        int minY = Math.Min(vScreen.Top, work.Top);
        int maxY = Math.Max(vScreen.Bottom, work.Bottom) - 72;
        targetX = Math.Clamp(targetX, minX, maxX);
        targetY = Math.Clamp(targetY, minY, maxY);

        if (targetX != _lastDragAppliedX || targetY != _lastDragAppliedY)
        {
            _lastDragAppliedX = targetX;
            _lastDragAppliedY = targetY;
            Win32Interop.SetWindowPos(
                Handle,
                IntPtr.Zero,
                targetX,
                targetY,
                0,
                0,
                Win32Interop.SWP_NOSIZE | Win32Interop.SWP_NOZORDER | Win32Interop.SWP_NOACTIVATE);
            _boundsSnapshot = new Rectangle(targetX, targetY, w, h);
        }
    }

    private void StopNativeDrag(bool savePosition)
    {
        if (!_isDragging) return;
        _isDragging = false;
        _dragTimer.Stop();
        EnsureOnValidScreen();
        RefreshBoundsSnapshot();
        if (savePosition && IsHandleCreated && Win32Interop.GetWindowRect(Handle, out var rect))
        {
            PositionSaved?.Invoke(rect.Left, rect.Top);
        }
    }

    /// <summary>双击标题栏一键停靠至当前显示器工作区右侧或居中</summary>
    private void SnapToWorkArea(string anchor)
    {
        var screen = Screen.FromHandle(Handle);
        Rectangle work = screen.WorkingArea;
        double scale = Win32Interop.GetScreenDpiScale(screen);
        int w = Math.Min(work.Width - 24, (int)Math.Round(LogicalPanelWidth * scale));
        int h = Math.Min(work.Height - 28, (int)Math.Round(LogicalPanelHeight * scale));

        int nx;
        int ny;
        if (anchor == "center")
        {
            nx = work.Left + Math.Max(12, (work.Width - w) / 2);
            ny = work.Top + Math.Max(12, (work.Height - h) / 2);
        }
        else
        {
            nx = Math.Max(work.Left + 12, work.Right - w - (int)Math.Round(18 * scale));
            ny = work.Top + Math.Max(14, (work.Height - h) / 2);
        }

        Win32Interop.SetWindowPos(
            Handle,
            IntPtr.Zero,
            nx,
            ny,
            w,
            h,
            Win32Interop.SWP_NOZORDER | Win32Interop.SWP_NOACTIVATE);
        RefreshBoundsSnapshot();
        PositionSaved?.Invoke(nx, ny);
    }

    private Rectangle ResolveCenteredBoundsForScreen(Screen screen)
    {
        double scale = Win32Interop.GetScreenDpiScale(screen);
        Rectangle work = screen.WorkingArea;
        int physW = Math.Min(work.Width - 24, (int)Math.Round(LogicalPanelWidth * scale));
        int physH = Math.Min(work.Height - 28, (int)Math.Round(LogicalPanelHeight * scale));
        int x = work.Left + Math.Max(12, (work.Width - physW) / 2);
        int y = work.Top + Math.Max(12, (work.Height - physH) / 2);
        return new Rectangle(x, y, physW, physH);
    }

    private Rectangle ResolveInitialBounds(int? savedX, int? savedY)
    {
        if (savedX.HasValue && savedY.HasValue)
        {
            var probe = new Point(savedX.Value + 120, savedY.Value + 40);
            var matched = Screen.AllScreens.FirstOrDefault(s => s.WorkingArea.Contains(probe));
            if (matched != null)
            {
                double scale = Win32Interop.GetScreenDpiScale(matched);
                Rectangle work = matched.WorkingArea;
                int physW = Math.Min(work.Width - 24, (int)Math.Round(LogicalPanelWidth * scale));
                int physH = Math.Min(work.Height - 28, (int)Math.Round(LogicalPanelHeight * scale));
                int x = Math.Clamp(savedX.Value, work.Left - physW + 140, work.Right - 140);
                int y = Math.Clamp(savedY.Value, work.Top, work.Bottom - 72);
                return new Rectangle(x, y, physW, physH);
            }
        }

        Screen target = Screen.FromPoint(Cursor.Position);
        return ResolveCenteredBoundsForScreen(target);
    }

    private void EnsureOnValidScreen()
    {
        var probe = new Point(Left + Math.Min(120, Width / 2), Top + 32);
        bool visibleOnAny = Screen.AllScreens.Any(s => s.WorkingArea.Contains(probe));
        if (!visibleOnAny)
        {
            Bounds = ResolveCenteredBoundsForScreen(Screen.FromPoint(Cursor.Position));
            RefreshBoundsSnapshot();
        }
    }

    private void RefreshBoundsSnapshot()
    {
        if (IsHandleCreated && Win32Interop.GetWindowRect(Handle, out var rect) && rect.Width > 0 && rect.Height > 0)
        {
            _boundsSnapshot = new Rectangle(rect.Left, rect.Top, rect.Width, rect.Height);
        }
        else
        {
            _boundsSnapshot = Bounds;
        }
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
            // 忽略窗口销毁期间消息异常
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!_allowRealClose && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            HidePanel();
            return;
        }
        StopNativeDrag(savePosition: false);
        base.OnFormClosing(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _dragTimer.Stop();
            _dragTimer.Dispose();
        }
        base.Dispose(disposing);
    }
}
