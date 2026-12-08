using System.Diagnostics;
using System.Runtime.InteropServices;

namespace ChristmasWallpaperHost.Native;

/// <summary>
/// 低级全局鼠标钩子 WH_MOUSE_LL（完整支持移动、按下、松开、右键与精准防蓝框拦截）
/// - 钩子回调内仅执行零阻塞内存判定与状态记录，绝不卡顿 Windows 全局鼠标流
/// - 支持在 WorkerW 模式下仅对命中壁纸可交互热区的左键按下精准吞掉桌面 SysListView32 蓝框框选，
///   同时对桌面图标、任务栏、第三方软件窗口与独立控制面板 100% 透明放行
/// </summary>
internal sealed class GlobalMouseHook : IDisposable
{
    private IntPtr _hookId = IntPtr.Zero;
    private readonly Win32Interop.LowLevelMouseProc _proc;

    private int _latestX;
    private int _latestY;
    private volatile bool _hasPendingMove;

    private int _downX;
    private int _downY;
    private volatile bool _isLeftDown;
    private volatile bool _swallowedLeftDrag;
    private volatile bool _swallowedRightClick;

    public bool IsLeftButtonDown => _isLeftDown;

    /// <summary>
    /// 同步零阻塞判定：当前鼠标按下 (physicalX, physicalY, button) 是否应由壁纸直接捕获并吞掉桌面蓝框/菜单。
    /// 返回 true 时成对吞掉 Down 与对应的 Up，绝不卡死 Windows 鼠标状态机。
    /// </summary>
    public Func<int, int, int, bool>? ShouldSwallowMouseDown { get; set; }

    public event Action<int, int, int>? GlobalMouseDown;
    public event Action<int, int, int>? GlobalMouseUp;
    public event Action<int, int>? DesktopClickCandidate;

    public GlobalMouseHook()
    {
        _proc = HookCallback;
    }

    public void Start()
    {
        if (_hookId != IntPtr.Zero) return;
        using var curProcess = Process.GetCurrentProcess();
        using var curModule = curProcess.MainModule;
        IntPtr hMod = Win32Interop.GetModuleHandle(curModule?.ModuleName);
        _hookId = Win32Interop.SetWindowsHookEx(Win32Interop.WH_MOUSE_LL, _proc, hMod, 0);
    }

    public void Stop()
    {
        _swallowedLeftDrag = false;
        _swallowedRightClick = false;
        if (_hookId != IntPtr.Zero)
        {
            Win32Interop.UnhookWindowsHookEx(_hookId);
            _hookId = IntPtr.Zero;
        }
    }

    public bool TryConsumeLatestMove(out int x, out int y)
    {
        if (!_hasPendingMove)
        {
            x = 0;
            y = 0;
            return false;
        }
        _hasPendingMove = false;
        x = Volatile.Read(ref _latestX);
        y = Volatile.Read(ref _latestY);
        return true;
    }

    public void GetLatestPosition(out int x, out int y)
    {
        x = Volatile.Read(ref _latestX);
        y = Volatile.Read(ref _latestY);
    }

    /// <summary>判定指定物理屏幕点是否落在 Windows 任务栏或托盘弹出区域内</summary>
    public static bool IsTaskbarAtPoint(int physicalX, int physicalY)
    {
        IntPtr hwnd = Win32Interop.WindowFromPoint(new Win32Interop.POINT { X = physicalX, Y = physicalY });
        if (hwnd == IntPtr.Zero) return false;
        IntPtr root = Win32Interop.GetAncestor(hwnd, Win32Interop.GA_ROOT);
        if (root == IntPtr.Zero) root = hwnd;
        string cls = Win32Interop.GetWindowClassName(root);
        return cls is "Shell_TrayWnd" or "Shell_SecondaryTrayWnd" or "NotifyIconOverflowWindow" or "TaskListThumbnailWnd";
    }

    /// <summary>
    /// 判定指定物理屏幕点下方是否直接是 Windows 桌面层（兼容 Win10 与 Win11 24H2 多层 WorkerW / Progman / Xaml 桌面结构）
    /// 自动排除系统任务栏与指定独立悬浮窗体（如 ControlPanelWindow）
    /// </summary>
    public static bool IsDesktopSurfaceAtPoint(int physicalX, int physicalY, uint selfPid = 0, IntPtr excludeHwnd = default)
    {
        IntPtr hwnd = Win32Interop.WindowFromPoint(new Win32Interop.POINT { X = physicalX, Y = physicalY });
        if (hwnd == IntPtr.Zero) return false;

        // 优先排除独立控制面板等自身顶层交互窗体，防止控制面板内拖拽或点击误穿透给桌面壁纸
        if (excludeHwnd != IntPtr.Zero)
        {
            IntPtr check = hwnd;
            for (int d = 0; d < 8 && check != IntPtr.Zero; d++)
            {
                if (check == excludeHwnd) return false;
                check = Win32Interop.GetParent(check);
            }
            IntPtr rootCheck = Win32Interop.GetAncestor(hwnd, Win32Interop.GA_ROOT);
            if (rootCheck == excludeHwnd) return false;
        }

        // 显式排除 Windows 任务栏与托盘区域
        IntPtr rootForTray = Win32Interop.GetAncestor(hwnd, Win32Interop.GA_ROOT);
        if (rootForTray != IntPtr.Zero)
        {
            string trayCls = Win32Interop.GetWindowClassName(rootForTray);
            if (trayCls is "Shell_TrayWnd" or "Shell_SecondaryTrayWnd" or "NotifyIconOverflowWindow" or "TaskListThumbnailWnd")
            {
                return false;
            }
        }

        if (selfPid != 0)
        {
            Win32Interop.GetWindowThreadProcessId(hwnd, out uint pid);
            if (pid == selfPid) return true;
        }

        // 向上最多回溯 6 层祖先句柄，兼容 Win11 24H2 内嵌子窗口结构
        IntPtr cur = hwnd;
        for (int depth = 0; depth < 6 && cur != IntPtr.Zero; depth++)
        {
            string cls = Win32Interop.GetWindowClassName(cur);
            if (cls is "SysListView32" or "SHELLDLL_DefView" or "WorkerW" or "Progman")
            {
                return true;
            }
            cur = Win32Interop.GetParent(cur);
        }

        if (rootForTray != IntPtr.Zero && rootForTray != hwnd)
        {
            string rootCls = Win32Interop.GetWindowClassName(rootForTray);
            if (rootCls is "WorkerW" or "Progman")
            {
                return true;
            }
        }

        return false;
    }

    private IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            int msg = wParam.ToInt32();
            if (msg == Win32Interop.WM_MOUSEMOVE)
            {
                var info = Marshal.PtrToStructure<Win32Interop.MSLLHOOKSTRUCT>(lParam);
                Volatile.Write(ref _latestX, info.pt.X);
                Volatile.Write(ref _latestY, info.pt.Y);
                _hasPendingMove = true;
            }
            else if (msg == Win32Interop.WM_LBUTTONDOWN)
            {
                var info = Marshal.PtrToStructure<Win32Interop.MSLLHOOKSTRUCT>(lParam);
                Volatile.Write(ref _latestX, info.pt.X);
                Volatile.Write(ref _latestY, info.pt.Y);
                _downX = info.pt.X;
                _downY = info.pt.Y;
                _isLeftDown = true;

                bool swallow = false;
                try
                {
                    swallow = ShouldSwallowMouseDown?.Invoke(info.pt.X, info.pt.Y, 0) == true;
                }
                catch
                {
                    swallow = false;
                }

                _swallowedLeftDrag = swallow;
                GlobalMouseDown?.Invoke(info.pt.X, info.pt.Y, 0);

                if (swallow)
                {
                    return new IntPtr(1);
                }
            }
            else if (msg == Win32Interop.WM_LBUTTONUP)
            {
                bool wasDown = _isLeftDown;
                bool wasSwallowed = _swallowedLeftDrag;
                _isLeftDown = false;
                _swallowedLeftDrag = false;

                var info = Marshal.PtrToStructure<Win32Interop.MSLLHOOKSTRUCT>(lParam);
                Volatile.Write(ref _latestX, info.pt.X);
                Volatile.Write(ref _latestY, info.pt.Y);
                GlobalMouseUp?.Invoke(info.pt.X, info.pt.Y, 0);

                if (wasDown)
                {
                    int dx = Math.Abs(info.pt.X - _downX);
                    int dy = Math.Abs(info.pt.Y - _downY);
                    if (dx <= 6 && dy <= 6)
                    {
                        DesktopClickCandidate?.Invoke(info.pt.X, info.pt.Y);
                    }
                }

                if (wasSwallowed)
                {
                    return new IntPtr(1);
                }
            }
            else if (msg == Win32Interop.WM_RBUTTONDOWN)
            {
                var info = Marshal.PtrToStructure<Win32Interop.MSLLHOOKSTRUCT>(lParam);
                bool swallow = false;
                try
                {
                    swallow = ShouldSwallowMouseDown?.Invoke(info.pt.X, info.pt.Y, 2) == true;
                }
                catch
                {
                    swallow = false;
                }
                _swallowedRightClick = swallow;
                GlobalMouseDown?.Invoke(info.pt.X, info.pt.Y, 2);
                if (swallow)
                {
                    return new IntPtr(1);
                }
            }
            else if (msg == Win32Interop.WM_RBUTTONUP)
            {
                bool wasSwallowed = _swallowedRightClick;
                _swallowedRightClick = false;
                var info = Marshal.PtrToStructure<Win32Interop.MSLLHOOKSTRUCT>(lParam);
                GlobalMouseUp?.Invoke(info.pt.X, info.pt.Y, 2);
                if (wasSwallowed)
                {
                    return new IntPtr(1);
                }
            }
        }

        return Win32Interop.CallNextHookEx(_hookId, nCode, wParam, lParam);
    }

    public void Dispose()
    {
        Stop();
    }
}
