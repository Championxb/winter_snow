using System.Diagnostics;
using System.Runtime.InteropServices;

namespace ChristmasWallpaperHost.Native;

internal readonly record struct WindowShakeEvent(string ObstacleId, double ImpulseX);

/// <summary>
/// 增强型软件窗口障碍物负载（兼容前端 ObstacleRect，附带实时速度 vx/vy、Z序与前景标识）
/// </summary>
internal sealed record TrackedWindowObstacle(
    string id,
    double x,
    double y,
    double width,
    double height,
    string kind,
    string? label,
    double vx,
    double vy,
    int zIndex,
    bool isForeground,
    bool isMaximized
);

/// <summary>
/// 真实 Windows 应用窗口实时边界与运动学追踪器
/// - 支持 Z-order 遮挡剔除、最大化/全屏过滤与任务栏原点对齐（overlay/wallpaper 双模式零偏移）
/// - 40Hz 实时计算每个软件窗口的平滑移动速度 (vx, vy)，驱动窗口落雪惯性滑落、雪崩与物理彩条摆动
/// - 监听左右晃动窗口手势（Window Shake），实时触发积雪与冰凌抖落
/// </summary>
internal sealed class WindowBoundsTracker
{
    private static readonly HashSet<string> IgnoredClasses = new(StringComparer.OrdinalIgnoreCase)
    {
        "Progman",
        "WorkerW",
        "Shell_TrayWnd",
        "Shell_SecondaryTrayWnd",
        "Windows.UI.Core.CoreWindow",
        "Shell_InputSwitchTopLevelWindow",
        "ForegroundStaging",
        "NotifyIconOverflowWindow",
        "TaskListThumbnailWnd",
        "Xaml_WindowedPopupClass",
        "EdgeUiInputTopWndClass",
        "EdgeUiInputWndClass",
        "DummyDWMListenerWindow",
        "Windows.UI.Input.InputSite.WindowClass",
        "MultitaskingViewFrame",
        "Shell_CharmWindow",
        "ApplicationManager_ImmersiveShellWindow",
    };

    private sealed class TrackState
    {
        public readonly Queue<(int X, long TickMs)> Samples = new();
        public int LastShakeSampleX;
        public long LastShakeTick;

        public int LastPhysX;
        public int LastPhysY;
        public double LastKinematicsMs;
        public double SmoothVx;
        public double SmoothVy;
    }

    private sealed record PhysicalTrackedWindow(
        IntPtr Hwnd,
        string ObstacleId,
        string ScreenDeviceName,
        Rectangle PhysRect,
        double DpiScale,
        bool IsMaximized
    );

    private static readonly double TimestampToMs = 1000.0 / Stopwatch.Frequency;
    private readonly Dictionary<string, TrackState> _trackStates = new();
    // 按屏幕缓存最近一次全量捕获的窗口列表与索引，供单 HWND 移动快路径 O(1) 原地更新（<0.05ms，免跑 EnumWindows）
    private readonly Dictionary<string, List<TrackedWindowObstacle>> _screenCache = new(StringComparer.Ordinal);
    private readonly Dictionary<string, Dictionary<string, int>> _screenIndexCache = new(StringComparer.Ordinal);
    // 按屏幕保存精确物理矩形快照（Z-order 从前到后），并发布不可变数组供 WH_MOUSE_LL 零阻塞命中检测
    private readonly Dictionary<string, List<PhysicalTrackedWindow>> _physicalScreenCache = new(StringComparer.Ordinal);
    private volatile PhysicalTrackedWindow[] _physicalSnapshot = Array.Empty<PhysicalTrackedWindow>();

    private const double CaptionControlSafeLogicalWidth = 180.0;
    private const double CaptionControlSafeLogicalHeight = 56.0;
    private const double TopSnowStripAboveLogicalPx = 40.0;
    private const double TopSnowStripBelowLogicalPx = 18.0;

    /// <summary>
    /// 判断物理屏幕点是否落在任意可见第三方软件窗口的右上角控制按钮保护区内（最小化/最大化/关闭：180×56 逻辑像素按 DPI 换算）。
    /// 先走 Z-order 物理快照零阻塞精确判断（兼容 overlay 模式非穿透态），再辅以单次 O(1) WindowFromPoint 实时兜底（捕获最新出现/未纳入积雪追踪的窗口）。
    /// </summary>
    public bool IsPointInWindowCaptionControls(Point physPt, uint selfPid)
    {
        var snapshot = _physicalSnapshot;
        for (int i = 0; i < snapshot.Length; i++)
        {
            var w = snapshot[i];
            if (IsPointInsideCaptionRect(physPt, w.PhysRect, w.DpiScale))
            {
                return true;
            }
            // 按 Z-order 前景窗口正文遮挡后续窗口：若落在更高层窗口内部非按钮区，不再向下穿透到被挡窗口
            if (w.PhysRect.Contains(physPt))
            {
                break;
            }
        }

        // O(1) 实时兜底：即便窗口刚弹出或全部积雪/伙伴追踪关闭，仍严格保护当前鼠标下第三方窗口右上角三按钮
        IntPtr hwnd = Win32Interop.WindowFromPoint(new Win32Interop.POINT { X = physPt.X, Y = physPt.Y });
        if (hwnd == IntPtr.Zero) return false;

        IntPtr root = Win32Interop.GetAncestor(hwnd, Win32Interop.GA_ROOT);
        if (root == IntPtr.Zero) root = hwnd;

        Win32Interop.GetWindowThreadProcessId(root, out uint pid);
        if (pid == 0 || pid == selfPid) return false;

        string cls = Win32Interop.GetWindowClassName(root);
        if (IgnoredClasses.Contains(cls) || cls is "SysListView32" or "SHELLDLL_DefView")
        {
            return false;
        }

        if (!Win32Interop.IsWindowVisible(root) || Win32Interop.IsIconic(root))
        {
            return false;
        }

        int hr = Win32Interop.DwmGetWindowAttribute(
            root,
            Win32Interop.DWMWA_EXTENDED_FRAME_BOUNDS,
            out Win32Interop.RECT rect,
            Marshal.SizeOf<Win32Interop.RECT>());
        if (hr != 0 && !Win32Interop.GetWindowRect(root, out rect))
        {
            return false;
        }
        if (rect.Width < 120 || rect.Height < 48) return false;

        var physRect = new Rectangle(rect.Left, rect.Top, rect.Width, rect.Height);
        var screen = Screen.FromPoint(physPt);
        bool isMax = Win32Interop.IsZoomed(root)
            || (physRect.Width >= screen.WorkingArea.Width - 6 && physRect.Height >= screen.WorkingArea.Height - 6);
        Rectangle visible = Rectangle.Intersect(isMax ? screen.WorkingArea : screen.Bounds, physRect);
        if (visible.Width < 80 || visible.Height < 40) return false;

        double dpiScale = ResolveWindowDpiScale(root, screen);
        return IsPointInsideCaptionRect(physPt, visible, dpiScale);
    }

    /// <summary>
    /// 判断物理屏幕点是否落在某个可见第三方软件窗口的「顶部雪帽交互条」内（顶边上 40px ~ 下 18px，按 DPI 换算），
    /// 并严格排除右上角 180×56 窗口控制按钮保护区，供画布工具态（堆雪人/拉彩灯）在真实软件窗口顶缘顺畅交互。
    /// </summary>
    public bool IsPointInWindowTopSnowStrip(Point physPt, out string? obstacleId)
    {
        obstacleId = null;
        var snapshot = _physicalSnapshot;
        for (int i = 0; i < snapshot.Length; i++)
        {
            var w = snapshot[i];
            // 硬保护：先判右上角控制按钮区，绝对优先放行
            if (IsPointInsideCaptionRect(physPt, w.PhysRect, w.DpiScale))
            {
                return false;
            }

            int safeW = (int)Math.Ceiling(CaptionControlSafeLogicalWidth * w.DpiScale);
            int abovePx = (int)Math.Ceiling(TopSnowStripAboveLogicalPx * w.DpiScale);
            int belowPx = (int)Math.Ceiling(TopSnowStripBelowLogicalPx * w.DpiScale);
            int leftMargin = (int)Math.Ceiling(6.0 * w.DpiScale);

            int stripLeft = w.PhysRect.Left + leftMargin;
            int stripRight = w.PhysRect.Right - safeW;
            int stripTop = w.PhysRect.Top - abovePx;
            int stripBottom = Math.Min(w.PhysRect.Bottom, w.PhysRect.Top + belowPx);

            if (stripRight > stripLeft &&
                physPt.X >= stripLeft &&
                physPt.X <= stripRight &&
                physPt.Y >= stripTop &&
                physPt.Y <= stripBottom)
            {
                obstacleId = w.ObstacleId;
                return true;
            }

            // Z-order 遮挡：若落在高层窗口正文内部（非顶条），不再穿透匹配其背后窗口的顶条
            if (w.PhysRect.Contains(physPt))
            {
                return false;
            }
        }
        return false;
    }

    private static bool IsPointInsideCaptionRect(Point physPt, Rectangle visibleWindowRect, double dpiScale)
    {
        double scale = dpiScale > 0.1 ? dpiScale : 1.0;
        int safeW = (int)Math.Ceiling(CaptionControlSafeLogicalWidth * scale);
        int safeH = (int)Math.Ceiling(CaptionControlSafeLogicalHeight * scale);

        int left = Math.Max(visibleWindowRect.Left, visibleWindowRect.Right - safeW);
        int right = visibleWindowRect.Right;
        int top = visibleWindowRect.Top - 2;
        int bottom = Math.Min(visibleWindowRect.Bottom, visibleWindowRect.Top + safeH);

        return physPt.X >= left && physPt.X <= right && physPt.Y >= top && physPt.Y <= bottom;
    }

    private static double ResolveWindowDpiScale(IntPtr hwnd, Screen screen)
    {
        try
        {
            uint dpi = Win32Interop.GetDpiForWindow(hwnd);
            if (dpi >= 72) return dpi / 96.0;
        }
        catch
        {
            // 回退显示器 DPI
        }
        double s = Win32Interop.GetScreenDpiScale(screen);
        return s > 0.1 ? s : 1.0;
    }

    private void PublishPhysicalSnapshot()
    {
        int total = 0;
        foreach (var list in _physicalScreenCache.Values)
        {
            total += list.Count;
        }
        if (total == 0)
        {
            _physicalSnapshot = Array.Empty<PhysicalTrackedWindow>();
            return;
        }

        var merged = new PhysicalTrackedWindow[total];
        int offset = 0;
        foreach (var list in _physicalScreenCache.Values)
        {
            for (int i = 0; i < list.Count; i++)
            {
                merged[offset++] = list[i];
            }
        }
        _physicalSnapshot = merged;
    }

    public void ClearScreenCache(string screenDeviceName)
    {
        bool removed = _screenCache.Remove(screenDeviceName);
        _screenIndexCache.Remove(screenDeviceName);
        if (_physicalScreenCache.Remove(screenDeviceName) || removed)
        {
            PublishPhysicalSnapshot();
        }
    }

    /// <summary>
    /// 单 HWND 极速快路径：仅对正在移动的单个已知顶层窗口执行 1 次 DwmGetWindowAttribute（<0.05ms），
    /// 直接原地更新缓存列表坐标与即时高精度速度，彻底避免拖窗每帧遍历全系统 EnumWindows！
    /// 若该窗口不在缓存中或已最小化/最大化状态突变，返回 false 交由全量 CaptureForScreen 校对。
    /// </summary>
    public bool TryFastUpdateWindowForScreen(
        IntPtr movingHwnd,
        Screen screen,
        Rectangle referenceBounds,
        double dpiScale,
        out List<TrackedWindowObstacle>? updatedList,
        out List<WindowShakeEvent> shakes)
    {
        updatedList = null;
        shakes = new List<WindowShakeEvent>();

        if (movingHwnd == IntPtr.Zero) return false;
        string id = $"win-{movingHwnd.ToInt64()}";
        if (!_screenCache.TryGetValue(screen.DeviceName, out var cachedList) ||
            !_screenIndexCache.TryGetValue(screen.DeviceName, out var idxMap) ||
            !idxMap.TryGetValue(id, out int idx) ||
            idx < 0 || idx >= cachedList.Count)
        {
            return false;
        }

        if (!Win32Interop.IsWindowVisible(movingHwnd) || Win32Interop.IsIconic(movingHwnd))
        {
            return false;
        }

        int hr = Win32Interop.DwmGetWindowAttribute(
            movingHwnd,
            Win32Interop.DWMWA_EXTENDED_FRAME_BOUNDS,
            out Win32Interop.RECT rect,
            Marshal.SizeOf<Win32Interop.RECT>());
        if (hr != 0 && !Win32Interop.GetWindowRect(movingHwnd, out rect))
        {
            return false;
        }

        int w = rect.Width;
        int h = rect.Height;
        if (w < 96 || h < 52) return false;

        var physRect = new Rectangle(rect.Left, rect.Top, w, h);
        bool isMaximized = Win32Interop.IsZoomed(movingHwnd)
            || (physRect.Width >= screen.WorkingArea.Width - 6 && physRect.Height >= screen.WorkingArea.Height - 6);
        var prev = cachedList[idx];
        // 若最大化状态发生变化，交由全量路径重算遮挡与裁剪
        if (isMaximized != prev.isMaximized) return false;

        Rectangle clipArea = isMaximized ? screen.WorkingArea : screen.Bounds;
        Rectangle visibleOnScreen = Rectangle.Intersect(clipArea, physRect);
        if (visibleOnScreen.Width < 72 || visibleOnScreen.Height < 44)
        {
            return false;
        }

        // 检查实时前景窗口：若前台已切换至本屏缓存中另一个非前景窗口，立刻回退全量路径以防 Z-order 倒挂！
        IntPtr fgHwnd = Win32Interop.GetForegroundWindow();
        bool isMovingFg = movingHwnd == fgHwnd;
        if (!isMovingFg && fgHwnd != IntPtr.Zero)
        {
            string fgId = $"win-{fgHwnd.ToInt64()}";
            if (idxMap.TryGetValue(fgId, out int fgIdx) && fgIdx >= 0 && fgIdx < cachedList.Count && !cachedList[fgIdx].isForeground)
            {
                return false;
            }
        }

        double invDpi = dpiScale > 0.1 ? 1.0 / dpiScale : 1.0;
        long nowTick = Environment.TickCount64;
        double nowPreciseMs = Stopwatch.GetTimestamp() * TimestampToMs;
        string stateKey = $"{screen.DeviceName}|{id}";

        var (vx, vy) = UpdateKinematicsAndDetectShake(
            stateKey,
            visibleOnScreen.X,
            visibleOnScreen.Y,
            invDpi,
            nowTick,
            nowPreciseMs,
            out double impulseX,
            out bool shaken);

        if (shaken)
        {
            shakes.Add(new WindowShakeEvent(id, impulseX));
        }

        double logicalX = Math.Max(0.0, Math.Round((visibleOnScreen.X - referenceBounds.X) * invDpi, 1));
        double logicalY = isMaximized
            ? Math.Max(2.0, Math.Round((screen.WorkingArea.Top - referenceBounds.Y) * invDpi, 1))
            : Math.Max(2.0, Math.Round((visibleOnScreen.Y - referenceBounds.Y) * invDpi, 1));

        cachedList[idx] = prev with
        {
            x = logicalX,
            y = logicalY,
            width = Math.Round(visibleOnScreen.Width * invDpi, 1),
            height = Math.Round(visibleOnScreen.Height * invDpi, 1),
            vx = Math.Round(vx, 1),
            vy = Math.Round(vy, 1),
            isForeground = isMovingFg,
        };

        if (_physicalScreenCache.TryGetValue(screen.DeviceName, out var physList) && idx < physList.Count)
        {
            double winDpi = ResolveWindowDpiScale(movingHwnd, screen);
            physList[idx] = physList[idx] with
            {
                PhysRect = visibleOnScreen,
                DpiScale = winDpi,
                IsMaximized = isMaximized,
            };

            // 关键防穿模：当底层窗口刚被点到前台并拖动时，快路径立即将其在缓存与物理快照中的 Z-order 提到顶层（严格尊重 WS_EX_TOPMOST 置顶窗顺序），
            // 彻底杜绝 220ms 窗口期内旧 zIndex 倒挂导致下层窗的雪穿模盖在被拖顶层窗上！
            int targetIdx = idx;
            if (isMovingFg && idx > 0 && physList.Count == cachedList.Count)
            {
                bool movingIsTopMost = (Win32Interop.GetWindowLongPtr(movingHwnd, Win32Interop.GWL_EXSTYLE).ToInt64() & Win32Interop.WS_EX_TOPMOST) != 0;
                if (movingIsTopMost)
                {
                    targetIdx = 0;
                }
                else
                {
                    targetIdx = 0;
                    while (targetIdx < idx)
                    {
                        long otherEx = Win32Interop.GetWindowLongPtr(physList[targetIdx].Hwnd, Win32Interop.GWL_EXSTYLE).ToInt64();
                        if ((otherEx & Win32Interop.WS_EX_TOPMOST) == 0)
                        {
                            break;
                        }
                        targetIdx++;
                    }
                }
            }

            if (targetIdx < idx && physList.Count == cachedList.Count)
            {
                var movedObs = cachedList[idx];
                cachedList.RemoveAt(idx);
                cachedList.Insert(targetIdx, movedObs);

                var movedPhys = physList[idx];
                physList.RemoveAt(idx);
                physList.Insert(targetIdx, movedPhys);

                int total = cachedList.Count;
                idxMap.Clear();
                for (int i = 0; i < total; i++)
                {
                    bool itemIsFg = physList[i].Hwnd == fgHwnd;
                    cachedList[i] = cachedList[i] with
                    {
                        zIndex = total - i,
                        isForeground = itemIsFg,
                    };
                    idxMap[cachedList[i].id] = i;
                }
            }
            else if (physList.Count == cachedList.Count)
            {
                for (int i = 0; i < cachedList.Count; i++)
                {
                    bool itemIsFg = physList[i].Hwnd == fgHwnd;
                    if (cachedList[i].isForeground != itemIsFg)
                    {
                        cachedList[i] = cachedList[i] with { isForeground = itemIsFg };
                    }
                }
            }

            PublishPhysicalSnapshot();
        }

        updatedList = cachedList;
        return true;
    }

    public List<TrackedWindowObstacle> CaptureForScreen(
        Screen screen,
        Rectangle referenceBounds,
        double dpiScale,
        uint selfPid,
        out List<WindowShakeEvent> shakes)
    {
        var rawMatches = new List<(IntPtr Hwnd, string Id, Rectangle PhysRect, double WinDpi, string Title, double Vx, double Vy, bool IsFg, bool IsMax)>();
        var detectedShakes = new List<WindowShakeEvent>();
        var occluders = new List<Rectangle>();
        var seenIds = new HashSet<string>();

        double invDpi = dpiScale > 0.1 ? 1.0 / dpiScale : 1.0;
        long nowTick = Environment.TickCount64;
        double nowPreciseMs = Stopwatch.GetTimestamp() * TimestampToMs;
        IntPtr fgHwnd = Win32Interop.GetForegroundWindow();

        Win32Interop.EnumWindows((hwnd, _) =>
        {
            if (!Win32Interop.IsWindowVisible(hwnd) || Win32Interop.IsIconic(hwnd))
            {
                return true;
            }

            Win32Interop.GetWindowThreadProcessId(hwnd, out uint pid);
            if (pid == selfPid)
            {
                return true;
            }

            long style = Win32Interop.GetWindowLongPtr(hwnd, Win32Interop.GWL_STYLE).ToInt64();
            long exStyle = Win32Interop.GetWindowLongPtr(hwnd, Win32Interop.GWL_EXSTYLE).ToInt64();
            bool isToolWindow = (exStyle & Win32Interop.WS_EX_TOOLWINDOW) != 0;
            bool isClickThroughGhost = (exStyle & Win32Interop.WS_EX_TRANSPARENT) != 0;
            bool isNoActivate = (exStyle & Win32Interop.WS_EX_NOACTIVATE) != 0;

            if (isClickThroughGhost)
            {
                return true;
            }

            if (Win32Interop.DwmGetWindowAttribute(hwnd, Win32Interop.DWMWA_CLOAKED, out int cloaked, sizeof(int)) == 0 && cloaked != 0)
            {
                return true;
            }

            // 过滤 0 透明度幽灵分层窗，避免产生不可见的幽灵遮挡矩形
            if ((exStyle & Win32Interop.WS_EX_LAYERED) != 0 &&
                Win32Interop.GetLayeredWindowAttributes(hwnd, out uint _, out byte alpha, out uint lwaFlags) &&
                (lwaFlags & Win32Interop.LWA_ALPHA) != 0 &&
                alpha == 0)
            {
                return true;
            }

            string cls = Win32Interop.GetWindowClassName(hwnd);
            if (IgnoredClasses.Contains(cls))
            {
                return true;
            }

            Win32Interop.RECT rect;
            int hr = Win32Interop.DwmGetWindowAttribute(
                hwnd,
                Win32Interop.DWMWA_EXTENDED_FRAME_BOUNDS,
                out rect,
                Marshal.SizeOf<Win32Interop.RECT>());

            if (hr != 0 && !Win32Interop.GetWindowRect(hwnd, out rect))
            {
                return true;
            }

            int w = rect.Width;
            int h = rect.Height;
            if (w < 96 || h < 52)
            {
                return true;
            }

            string title = Win32Interop.GetWindowTitle(hwnd);
            bool hasTitle = !string.IsNullOrWhiteSpace(title);
            bool hasVisibleFrame = (style & (Win32Interop.WS_CAPTION | Win32Interop.WS_THICKFRAME | Win32Interop.WS_DLGFRAME)) != 0;
            bool isOwnedDialog = Win32Interop.GetWindow(hwnd, Win32Interop.GW_OWNER) != IntPtr.Zero;

            if (isToolWindow)
            {
                // 仅放行有标题且具标准边框的可见浮动工具/对话框（如查找替换、属性窗），过滤系统/托盘隐藏辅助窗
                if (!hasTitle || !hasVisibleFrame || isNoActivate || w < 140 || h < 72)
                {
                    return true;
                }
            }
            else if (!hasTitle)
            {
                // 无标题顶层窗（如无边框现代应用/弹窗/模态框）：仅在非 no-activate 且为前台、子对话框或具标准边框时纳入，防止隐形辅助窗误入
                if (isNoActivate || (hwnd != fgHwnd && !isOwnedDialog && !hasVisibleFrame))
                {
                    return true;
                }
            }

            var physRect = new Rectangle(rect.Left, rect.Top, w, h);
            bool isMaximized = Win32Interop.IsZoomed(hwnd)
                || (physRect.Width >= screen.WorkingArea.Width - 6 && physRect.Height >= screen.WorkingArea.Height - 6);

            // 最大化窗口精确裁剪到本屏 WorkingArea（剔除 -7px 不可见系统阴影边），普通窗口裁剪到 screen.Bounds
            Rectangle clipArea = isMaximized ? screen.WorkingArea : screen.Bounds;
            Rectangle visibleOnScreen = Rectangle.Intersect(clipArea, physRect);
            if (visibleOnScreen.Width < 72 || visibleOnScreen.Height < 44)
            {
                return true;
            }

            // 仅当整窗在可见工作区内 100% 被某个更高层窗口完全遮住时跳过；部分堆叠重叠的窗口必须全部保留并按精确 Z-order 上报，
            // 供前端 WindowOcclusion 反向裁剪遮罩（clip('evenodd')）实现零像素穿模，并同时遮挡其下方更底层窗口！
            Rectangle visibleInWorkArea = Rectangle.Intersect(screen.WorkingArea, visibleOnScreen);
            if (visibleInWorkArea.Width < 40 || visibleInWorkArea.Height < 24)
            {
                return true;
            }
            if (occluders.Any(o => o.Contains(visibleInWorkArea)))
            {
                return true;
            }
            occluders.Add(visibleOnScreen);

            string displayLabel = hasTitle ? title : (string.IsNullOrWhiteSpace(cls) ? "窗口" : cls);
            string id = $"win-{hwnd.ToInt64()}";
            // 按每块屏幕独立键追踪运动学状态，避免多屏轮询同一跨屏窗口互相清零速度
            string stateKey = $"{screen.DeviceName}|{id}";
            seenIds.Add(stateKey);

            // 更新运动学实时速度 (vx, vy) 并检测左右快速晃动清雪手势
            var (vx, vy) = UpdateKinematicsAndDetectShake(stateKey, visibleOnScreen.X, visibleOnScreen.Y, invDpi, nowTick, nowPreciseMs, out double impulseX, out bool shaken);
            if (shaken)
            {
                detectedShakes.Add(new WindowShakeEvent(id, impulseX));
            }

            double winDpi = ResolveWindowDpiScale(hwnd, screen);
            rawMatches.Add((hwnd, id, visibleOnScreen, winDpi, displayLabel.Length > 20 ? displayLabel[..20] : displayLabel, vx, vy, hwnd == fgHwnd, isMaximized));
            return rawMatches.Count < 24;
        }, IntPtr.Zero);

        // 仅清理本屏已关闭窗口的状态缓存（保留其他显示器的追踪状态）
        string screenPrefix = $"{screen.DeviceName}|";
        if (_trackStates.Count > 32)
        {
            var stale = _trackStates.Keys.Where(k => k.StartsWith(screenPrefix, StringComparison.Ordinal) && !seenIds.Contains(k)).ToList();
            foreach (var k in stale) _trackStates.Remove(k);
        }

        // EnumWindows 从顶到底遍历，翻转赋予 zIndex（前景窗口 zIndex 最大）
        var results = new List<TrackedWindowObstacle>(rawMatches.Count);
        int total = rawMatches.Count;
        for (int i = 0; i < total; i++)
        {
            var m = rawMatches[i];
            double logicalX = Math.Max(0.0, Math.Round((m.PhysRect.X - referenceBounds.X) * invDpi, 1));
            double logicalY = m.IsMax
                ? Math.Max(2.0, Math.Round((screen.WorkingArea.Top - referenceBounds.Y) * invDpi, 1))
                : Math.Max(2.0, Math.Round((m.PhysRect.Y - referenceBounds.Y) * invDpi, 1));
            results.Add(new TrackedWindowObstacle(
                m.Id,
                logicalX,
                logicalY,
                Math.Round(m.PhysRect.Width * invDpi, 1),
                Math.Round(m.PhysRect.Height * invDpi, 1),
                "window",
                m.Title,
                Math.Round(m.Vx, 1),
                Math.Round(m.Vy, 1),
                total - i,
                m.IsFg,
                m.IsMax));
        }

        // 更新本屏缓存与 O(1) 索引表，供单 HWND 移动快路径复用，并同步发布物理窗口快照供 WH_MOUSE_LL 零阻塞查询
        var idxMap = new Dictionary<string, int>(results.Count, StringComparer.Ordinal);
        var physList = new List<PhysicalTrackedWindow>(rawMatches.Count);
        for (int i = 0; i < results.Count; i++)
        {
            idxMap[results[i].id] = i;
            var rm = rawMatches[i];
            physList.Add(new PhysicalTrackedWindow(rm.Hwnd, rm.Id, screen.DeviceName, rm.PhysRect, rm.WinDpi, rm.IsMax));
        }
        _screenCache[screen.DeviceName] = results;
        _screenIndexCache[screen.DeviceName] = idxMap;
        _physicalScreenCache[screen.DeviceName] = physList;
        PublishPhysicalSnapshot();

        shakes = detectedShakes;
        return results;
    }

    private (double Vx, double Vy) UpdateKinematicsAndDetectShake(
        string id,
        int currentX,
        int currentY,
        double invDpi,
        long nowTick,
        double nowPreciseMs,
        out double impulseX,
        out bool shaken)
    {
        impulseX = 0;
        shaken = false;

        if (!_trackStates.TryGetValue(id, out var st))
        {
            st = new TrackState
            {
                LastShakeSampleX = currentX,
                LastPhysX = currentX,
                LastPhysY = currentY,
                LastKinematicsMs = nowPreciseMs,
            };
            st.Samples.Enqueue((currentX, nowTick));
            _trackStates[id] = st;
            return (0, 0);
        }

        // 1. 高精度实时平滑速度估算（支持 60~120Hz WinEventHook 实时推送，彻底消除 15.6ms 粗粒度抖动）
        double dtMs = Math.Max(0.5, nowPreciseMs - st.LastKinematicsMs);
        int moveDx = currentX - st.LastPhysX;
        int moveDy = currentY - st.LastPhysY;

        if (moveDx != 0 || moveDy != 0)
        {
            double dtSec = Math.Clamp(dtMs / 1000.0, 0.004, 0.35);
            double instVx = Math.Clamp((moveDx * invDpi) / dtSec, -2600.0, 2600.0);
            double instVy = Math.Clamp((moveDy * invDpi) / dtSec, -2600.0, 2600.0);
            // 拖窗起手首帧零重滞后：82% 即时速度权重，保证前馈预测敏捷响应
            st.SmoothVx = Math.Abs(st.SmoothVx) < 8.0 ? instVx : (st.SmoothVx * 0.18 + instVx * 0.82);
            st.SmoothVy = Math.Abs(st.SmoothVy) < 8.0 ? instVy : (st.SmoothVy * 0.18 + instVy * 0.82);
            st.LastPhysX = currentX;
            st.LastPhysY = currentY;
            st.LastKinematicsMs = nowPreciseMs;
        }
        else
        {
            // 停手 >25ms 快速衰减归零，彻底杜绝前端前馈预测过冲回弹
            double decay = dtMs > 55.0 ? 0.0 : Math.Pow(0.12, dtMs / 24.0);
            st.SmoothVx *= decay;
            st.SmoothVy *= decay;
            if (Math.Abs(st.SmoothVx) < 8.0) st.SmoothVx = 0;
            if (Math.Abs(st.SmoothVy) < 8.0) st.SmoothVy = 0;
            st.LastKinematicsMs = nowPreciseMs;
        }

        // 2. 检测左右晃动窗口清雪手势
        if (Math.Abs(currentX - st.LastShakeSampleX) >= 4)
        {
            st.LastShakeSampleX = currentX;
            st.Samples.Enqueue((currentX, nowTick));
        }

        while (st.Samples.Count > 0 && nowTick - st.Samples.Peek().TickMs > 560)
        {
            st.Samples.Dequeue();
        }

        if (st.Samples.Count >= 4 && nowTick - st.LastShakeTick >= 420)
        {
            int lastDir = 0;
            int reversals = 0;
            int totalTravel = 0;
            int prevX = 0;
            bool hasPrev = false;
            int lastDx = 0;

            foreach (var (sx, _) in st.Samples)
            {
                if (!hasPrev)
                {
                    prevX = sx;
                    hasPrev = true;
                    continue;
                }
                int dx = sx - prevX;
                prevX = sx;
                if (Math.Abs(dx) < 10) continue;
                totalTravel += Math.Abs(dx);
                lastDx = dx;
                int dir = dx > 0 ? 1 : -1;
                if (lastDir != 0 && dir != lastDir)
                {
                    reversals++;
                }
                lastDir = dir;
            }

            if (reversals >= 2 && totalTravel >= 76)
            {
                st.LastShakeTick = nowTick;
                st.Samples.Clear();
                st.Samples.Enqueue((currentX, nowTick));
                impulseX = Math.Clamp(lastDx * 4.5, -240, 240);
                shaken = true;
            }
        }

        return (st.SmoothVx, st.SmoothVy);
    }
}
