namespace ChristmasWallpaperHost.Native;

/// <summary>
/// 基于 Win32 SetWinEventHook 的零轮询窗口移动/缩放/前景切换事件监听器：
/// - 实时捕获任意外部顶层软件窗口的拖拽开始（MOVESIZESTART）、逐帧位置变化（LOCATIONCHANGE）、拖拽结束（MOVESIZEEND）与前景/最小化切换
/// - 配合 WallpaperManager 实现拖拽期间 ~8~12ms（60~120Hz）即时推送、静止期自动降频省电
/// - 采用 WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS，零跨进程注入、零 UI 线程阻塞
/// </summary>
internal sealed class WindowEventHook : IDisposable
{
    private readonly Win32Interop.WinEventDelegate _callback;
    private readonly List<IntPtr> _hooks = new();
    private bool _started;

    /// <summary>外部顶层窗口位置/尺寸变化时触发（参数：是否为拖拽起止或位置变化）</summary>
    public event Action<uint, IntPtr>? WindowChanged;

    public WindowEventHook()
    {
        // 保持委托引用防止 GC 回收
        _callback = OnWinEvent;
    }

    public void Start()
    {
        if (_started) return;
        _started = true;
        const uint flags = Win32Interop.WINEVENT_OUTOFCONTEXT | Win32Interop.WINEVENT_SKIPOWNPROCESS;

        AddHook(Win32Interop.EVENT_SYSTEM_FOREGROUND, Win32Interop.EVENT_SYSTEM_FOREGROUND, flags);
        AddHook(Win32Interop.EVENT_SYSTEM_MOVESIZESTART, Win32Interop.EVENT_SYSTEM_MOVESIZEEND, flags);
        AddHook(Win32Interop.EVENT_SYSTEM_DIALOGSTART, Win32Interop.EVENT_SYSTEM_DIALOGEND, flags);
        AddHook(Win32Interop.EVENT_SYSTEM_MINIMIZESTART, Win32Interop.EVENT_SYSTEM_MINIMIZEEND, flags);
        AddHook(Win32Interop.EVENT_OBJECT_LOCATIONCHANGE, Win32Interop.EVENT_OBJECT_LOCATIONCHANGE, flags);
    }

    private void AddHook(uint minEvt, uint maxEvt, uint flags)
    {
        IntPtr h = Win32Interop.SetWinEventHook(minEvt, maxEvt, IntPtr.Zero, _callback, 0, 0, flags);
        if (h != IntPtr.Zero)
        {
            _hooks.Add(h);
        }
    }

    private void OnWinEvent(
        IntPtr hWinEventHook,
        uint eventType,
        IntPtr hwnd,
        int idObject,
        int idChild,
        uint dwEventThread,
        uint dwmsEventTime)
    {
        if (hwnd == IntPtr.Zero) return;
        // 仅关心顶层窗口本身（过滤掉光标、滚动条、子控件高频 LOCATIONCHANGE 噪音）
        if (idObject != Win32Interop.OBJID_WINDOW || idChild != 0) return;

        if (eventType == Win32Interop.EVENT_OBJECT_LOCATIONCHANGE)
        {
            // 用 WS_CHILD 精准过滤子控件（避免 GetParent 误过滤带 Owner 的顶层弹窗/对话框）
            long style = Win32Interop.GetWindowLongPtr(hwnd, Win32Interop.GWL_STYLE).ToInt64();
            if ((style & Win32Interop.WS_CHILD) != 0) return;
        }

        WindowChanged?.Invoke(eventType, hwnd);
    }

    public void Dispose()
    {
        if (!_started) return;
        _started = false;
        foreach (var h in _hooks)
        {
            if (h != IntPtr.Zero)
            {
                Win32Interop.UnhookWinEvent(h);
            }
        }
        _hooks.Clear();
    }
}
