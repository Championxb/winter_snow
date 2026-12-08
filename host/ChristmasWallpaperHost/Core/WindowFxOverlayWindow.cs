using System.Diagnostics;
using System.Text.Json;
using ChristmasWallpaperHost.Native;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ChristmasWallpaperHost.Core;

/// <summary>
/// 置顶 100% 鼠标穿透透明窗口特效伴生层（专用于 WorkerW 动态壁纸模式）
/// - 始终悬浮于真实软件窗口前方，仅绘制窗口立体雪檐、晶莹冰凌、窗顶雪崩碎块与圣诞彩条/角饰
/// - 永不拦截任何鼠标/键盘输入（WS_EX_TRANSPARENT | WS_EX_NOACTIVATE），不占任务栏，不抢焦点
/// - 全屏游戏/视频自动隐藏暂停，与主壁纸层零重影协同工作
/// </summary>
internal sealed class WindowFxOverlayWindow : Form
{
    public Screen TargetScreen { get; }
    public string ScreenId { get; }
    public double DpiScale { get; private set; }
    public bool IsReady { get; private set; }

    private readonly WebView2 _webView;
    private readonly string _wwwrootPath;
    private readonly string _userDataDir;
    private Rectangle _cachedPhysRect;
    private double _viewportCssWidth;
    private double _viewportCssHeight;
    private string _lastObstaclesHash = string.Empty;
    private string _lastInsetsHash = string.Empty;
    private string _lastSyncedSettingsJson = string.Empty;
    private string _lastSyncedEntitiesJson = string.Empty;
    private bool _layeredInitialized;

    public event Action<WindowFxOverlayWindow>? OverlayReady;

    public WindowFxOverlayWindow(Screen screen, string wwwrootPath, string userDataDir)
    {
        TargetScreen = screen;
        ScreenId = screen.DeviceName;
        DpiScale = Win32Interop.GetScreenDpiScale(screen);
        _wwwrootPath = wwwrootPath;
        _userDataDir = userDataDir;

        Environment.SetEnvironmentVariable("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "00000000");

        Text = "WinterGlow Window FX Overlay";
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = Color.Black;
        TopMost = true;

        Bounds = screen.WorkingArea;
        _cachedPhysRect = Bounds;

        _webView = new WebView2
        {
            Dock = DockStyle.Fill,
            DefaultBackgroundColor = Color.Transparent,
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

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            // 始终保持 100% 鼠标穿透与永不抢占前景焦点
            cp.ExStyle |= (int)(
                Win32Interop.WS_EX_TOOLWINDOW |
                Win32Interop.WS_EX_LAYERED |
                Win32Interop.WS_EX_TRANSPARENT |
                Win32Interop.WS_EX_NOACTIVATE);
            return cp;
        }
    }

    protected override void OnPaintBackground(PaintEventArgs e)
    {
        // DWM 透明合成下纯黑 RGB(0,0,0) 呈现为全透明像素
        e.Graphics.Clear(Color.Black);
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        ApplyTransparentTopMostChrome();
    }

    private void ApplyTransparentTopMostChrome()
    {
        if (!IsHandleCreated) return;
        IntPtr hwnd = Handle;
        // 强制确保置顶伴生层始终保持 100% 鼠标穿透与永不抢占前景焦点
        long exStyle = Win32Interop.GetWindowLongPtr(hwnd, Win32Interop.GWL_EXSTYLE).ToInt64();
        long requiredEx = Win32Interop.WS_EX_TOOLWINDOW
            | Win32Interop.WS_EX_LAYERED
            | Win32Interop.WS_EX_TRANSPARENT
            | Win32Interop.WS_EX_NOACTIVATE;
        if ((exStyle & requiredEx) != requiredEx)
        {
            Win32Interop.SetWindowLongPtr(hwnd, Win32Interop.GWL_EXSTYLE, new IntPtr(exStyle | requiredEx));
        }
        if (!_layeredInitialized)
        {
            Win32Interop.SetLayeredWindowAttributes(hwnd, 0, 255, Win32Interop.LWA_ALPHA);
            _layeredInitialized = true;
        }
        var margins = new Win32Interop.MARGINS { LeftWidth = -1, RightWidth = -1, TopHeight = -1, BottomHeight = -1 };
        Win32Interop.DwmExtendFrameIntoClientArea(hwnd, ref margins);

        Rectangle area = TargetScreen.WorkingArea;
        Win32Interop.SetWindowPos(
            hwnd,
            Win32Interop.HWND_TOPMOST,
            area.X,
            area.Y,
            area.Width,
            area.Height,
            Win32Interop.SWP_NOACTIVATE | Win32Interop.SWP_FRAMECHANGED | Win32Interop.SWP_SHOWWINDOW);
        RefreshPhysicalRectCache();
    }

    private async Task InitializeAsync()
    {
        try
        {
            ApplyTransparentTopMostChrome();

            var env = await CoreWebView2Environment.CreateAsync(null, _userDataDir);
            await _webView.EnsureCoreWebView2Async(env);
            _webView.DefaultBackgroundColor = Color.Transparent;

            var core = _webView.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;

            await core.AddScriptToExecuteOnDocumentCreatedAsync("window.__WINTERGLOW_FX_OVERLAY__ = true;");

            core.SetVirtualHostNameToFolderMapping(
                "wallpaper.local",
                _wwwrootPath,
                CoreWebView2HostResourceAccessKind.Allow);

            core.WebMessageReceived += OnWebMessageReceived;
            core.Navigate("https://wallpaper.local/index.html?windowFxOverlay=1");
        }
        catch
        {
            // 伴生特效层初始化失败时不阻断主壁纸正常运行
        }
    }

    public Rectangle GetEffectivePhysicalBounds()
    {
        if (IsHandleCreated && !InvokeRequired && Win32Interop.GetWindowRect(Handle, out var rect) && rect.Width > 0 && rect.Height > 0)
        {
            _cachedPhysRect = new Rectangle(rect.Left, rect.Top, rect.Width, rect.Height);
            return _cachedPhysRect;
        }
        return _cachedPhysRect.Width > 0 ? _cachedPhysRect : TargetScreen.WorkingArea;
    }

    public double GetEffectiveDpiScale()
    {
        Rectangle r = _cachedPhysRect;
        double cssW = Volatile.Read(ref _viewportCssWidth);
        if (r.Width > 100 && cssW > 100)
        {
            double ratio = r.Width / cssW;
            if (ratio >= 0.5 && ratio <= 4.0) return ratio;
        }
        if (IsHandleCreated)
        {
            try
            {
                uint winDpi = Win32Interop.GetDpiForWindow(Handle);
                if (winDpi >= 72) return winDpi / 96.0;
            }
            catch
            {
                // 忽略回退
            }
        }
        return DpiScale > 0.1 ? DpiScale : 1.0;
    }

    /// <summary>计算相对本置顶窗体四边的任务栏工作区安全留白（CSS 逻辑像素）</summary>
    public WorkAreaInsetsDto ComputeWorkAreaInsets()
    {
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

    /// <summary>实时对齐 Windows 任务栏变化后的工作区边界并同步下发 workAreaInsets</summary>
    public void SyncWorkAreaBoundsAndInsets(bool force = false)
    {
        if (IsDisposed) return;
        if (IsHandleCreated && Visible)
        {
            Rectangle area = TargetScreen.WorkingArea;
            Rectangle current = GetEffectivePhysicalBounds();
            if (current != area)
            {
                DpiScale = Win32Interop.GetScreenDpiScale(TargetScreen);
                Win32Interop.SetWindowPos(
                    Handle,
                    Win32Interop.HWND_TOPMOST,
                    area.X,
                    area.Y,
                    area.Width,
                    area.Height,
                    Win32Interop.SWP_NOACTIVATE | Win32Interop.SWP_FRAMECHANGED);
                RefreshPhysicalRectCache();
                force = true;
            }
        }
        PushWorkAreaInsets(force);
    }

    private void RefreshPhysicalRectCache()
    {
        if (IsHandleCreated && Win32Interop.GetWindowRect(Handle, out var rect) && rect.Width > 0 && rect.Height > 0)
        {
            _cachedPhysRect = new Rectangle(rect.Left, rect.Top, rect.Width, rect.Height);
        }
        else
        {
            _cachedPhysRect = TargetScreen.WorkingArea;
        }
    }

    public void SetOverlayActive(bool visible, bool paused)
    {
        if (IsDisposed) return;
        bool becameVisible = visible && !Visible;
        if (Visible != visible)
        {
            Visible = visible;
            if (visible && IsHandleCreated)
            {
                ApplyTransparentTopMostChrome();
            }
        }
        if (visible && IsReady)
        {
            SyncWorkAreaBoundsAndInsets(force: becameVisible);
        }
        PushVisibility(paused || !visible);
    }

    public void SendInit(JsonElement? savedState, MonitorLayoutDto layout)
    {
        var insets = ComputeWorkAreaInsets();
        _lastInsetsHash = JsonSerializer.Serialize(new { type = "workAreaInsets", insets });

        if (savedState.HasValue)
        {
            PostMessage(new
            {
                type = "init",
                screenId = $"{ScreenId}#fx",
                editMode = false,
                runMode = "overlay",
                windowFxOverlay = true,
                workAreaInsets = insets,
                monitorLayout = layout,
                state = savedState.Value,
            });
        }
        else
        {
            PostMessage(new
            {
                type = "init",
                screenId = $"{ScreenId}#fx",
                editMode = false,
                runMode = "overlay",
                windowFxOverlay = true,
                workAreaInsets = insets,
                monitorLayout = layout,
            });
        }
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

    private (double lx, double ly) PhysicalToLogical(int physicalX, int physicalY)
    {
        Rectangle rect = _cachedPhysRect;
        if (rect.Width <= 0 || rect.Height <= 0) rect = TargetScreen.WorkingArea;
        double cssW = Volatile.Read(ref _viewportCssWidth);
        double cssH = Volatile.Read(ref _viewportCssHeight);
        if (cssW > 100 && cssH > 100 && rect.Width > 100 && rect.Height > 100)
        {
            double lx = Math.Round((physicalX - rect.Left) * (cssW / rect.Width), 1);
            double ly = Math.Round((physicalY - rect.Top) * (cssH / rect.Height), 1);
            return (lx, ly);
        }
        double inv = DpiScale > 0.1 ? 1.0 / DpiScale : 1.0;
        return (Math.Round((physicalX - rect.Left) * inv, 1), Math.Round((physicalY - rect.Top) * inv, 1));
    }

    public void PushMouseMove(int physicalX, int physicalY)
    {
        if (!IsReady || !Visible) return;
        var (lx, ly) = PhysicalToLogical(physicalX, physicalY);
        PostMessage(new { type = "mouseMove", x = lx, y = ly });
    }

    public void PushMouseDown(int physicalX, int physicalY, int button)
    {
        if (!IsReady || !Visible) return;
        var (lx, ly) = PhysicalToLogical(physicalX, physicalY);
        PostMessage(new { type = "mouseDown", x = lx, y = ly, button });
    }

    public void PushMouseUp(int physicalX, int physicalY, int button)
    {
        if (!IsReady || !Visible) return;
        var (lx, ly) = PhysicalToLogical(physicalX, physicalY);
        PostMessage(new { type = "mouseUp", x = lx, y = ly, button });
    }

    public void PushSettingsPatch(object patch)
    {
        if (!IsReady) return;
        PostMessage(new { type = "settingsPatch", patch });
    }

    /// <summary>同步已持久化的全量净化设置快照（按内容去重，避免未改设置时的重复投递）</summary>
    public void PushSyncedSettingsPatch(JsonElement sanitizedPatch, bool force = false)
    {
        if (!IsReady) return;
        string raw = sanitizedPatch.GetRawText();
        if (!force && raw == _lastSyncedSettingsJson) return;
        _lastSyncedSettingsJson = raw;
        PostMessage(new { type = "settingsPatch", patch = sanitizedPatch });
    }

    /// <summary>记录初始化阶段已灌入的净化设置快照哈希，减少首次多余补发</summary>
    public void SeedSyncedSettingsHash(JsonElement sanitizedPatch)
    {
        _lastSyncedSettingsJson = sanitizedPatch.GetRawText();
    }

    /// <summary>
    /// 同步最新雪人实体（含窗顶手堆雪人）与净化后的设置快照至置顶伴生层，
    /// 确保 wallpaper 模式下堆在真实软件窗口顶上的雪人实时悬浮显示在软件窗口前方且与主窗 100% 同步。
    /// </summary>
    public void PushSyncOverlayEntities(JsonElement? snowmen, JsonElement? sanitizedSettings, bool force = false)
    {
        if (!IsReady) return;
        string key = BuildEntitiesHashKey(snowmen, sanitizedSettings);
        if (!force && key == _lastSyncedEntitiesJson) return;
        _lastSyncedEntitiesJson = key;

        if (snowmen.HasValue && sanitizedSettings.HasValue)
        {
            PostMessage(new { type = "syncOverlayEntities", snowmen = snowmen.Value, settings = sanitizedSettings.Value });
        }
        else if (snowmen.HasValue)
        {
            PostMessage(new { type = "syncOverlayEntities", snowmen = snowmen.Value });
        }
        else if (sanitizedSettings.HasValue)
        {
            PostMessage(new { type = "syncOverlayEntities", settings = sanitizedSettings.Value });
        }
    }

    /// <summary>记录初始化阶段已下发的实体快照哈希，避免首帧冗余补发</summary>
    public void SeedSyncedEntitiesHash(JsonElement? snowmen, JsonElement? sanitizedSettings)
    {
        _lastSyncedEntitiesJson = BuildEntitiesHashKey(snowmen, sanitizedSettings);
    }

    private static string BuildEntitiesHashKey(JsonElement? snowmen, JsonElement? sanitizedSettings)
    {
        string smPart = snowmen.HasValue ? snowmen.Value.GetRawText() : "null";
        string stPart = sanitizedSettings.HasValue ? sanitizedSettings.Value.GetRawText() : "null";
        return $"{smPart}|{stPart}";
    }

    public void PushVisibility(bool paused)
    {
        if (!IsReady) return;
        PostMessage(new { type = "visibility", paused });
    }

    public void PushCommand(string commandName)
    {
        if (!IsReady) return;
        PostMessage(new { type = "command", name = commandName });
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
                OverlayReady?.Invoke(this);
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
        }
        catch
        {
            // 忽略异常消息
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
            // 忽略窗体销毁期间投递异常
        }
    }
}
