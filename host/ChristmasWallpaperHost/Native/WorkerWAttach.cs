using System.Text;

namespace ChristmasWallpaperHost.Native;

/// <summary>
/// Windows 桌面底层壁纸嵌入器（兼容 Windows 10 22H2 经典 WorkerW 与 Windows 11 24H2+ Progman 分层）
/// </summary>
internal static class WorkerWAttach
{
    public readonly record struct DesktopHostInfo(IntPtr HostHwnd, IntPtr ShellDefViewHwnd, IntPtr SysListViewHwnd, bool IsFallbackProgman);

    /// <summary>
    /// 向 Progman 发送 0x052C 唤醒底层壁纸承载层，并解析 SHELLDLL_DefView 与 SysListView32 句柄
    /// </summary>
    public static DesktopHostInfo ResolveDesktopHost()
    {
        IntPtr progman = Win32Interop.FindWindow("Progman", null);
        if (progman != IntPtr.Zero)
        {
            Win32Interop.SendMessageTimeout(
                progman,
                Win32Interop.WM_SPAWN_WORKERW,
                new IntPtr(0xD),
                new IntPtr(0x1),
                Win32Interop.SMTO_NORMAL,
                1000,
                out _);

            Win32Interop.SendMessageTimeout(
                progman,
                Win32Interop.WM_SPAWN_WORKERW,
                IntPtr.Zero,
                IntPtr.Zero,
                Win32Interop.SMTO_NORMAL,
                1000,
                out _);
        }

        IntPtr workerW = IntPtr.Zero;
        IntPtr defView = IntPtr.Zero;

        Win32Interop.EnumWindows((topHandle, _) =>
        {
            IntPtr foundDefView = Win32Interop.FindWindowEx(topHandle, IntPtr.Zero, "SHELLDLL_DefView", null);
            if (foundDefView != IntPtr.Zero)
            {
                defView = foundDefView;
                // Win10 及经典 Win11：桌面图标层紧邻的下一个 WorkerW 即壁纸层
                workerW = Win32Interop.FindWindowEx(IntPtr.Zero, topHandle, "WorkerW", null);
            }
            return true;
        }, IntPtr.Zero);

        // Win11 24H2+ 兼容：SHELLDLL_DefView 可能位于 Progman 内部，且壁纸 WorkerW 为 Progman 子窗
        bool isFallback = false;
        if (workerW == IntPtr.Zero && progman != IntPtr.Zero)
        {
            IntPtr innerWorker = Win32Interop.FindWindowEx(progman, IntPtr.Zero, "WorkerW", null);
            if (innerWorker != IntPtr.Zero)
            {
                workerW = innerWorker;
            }
            else
            {
                workerW = progman;
                isFallback = true;
            }
        }

        IntPtr listView = defView != IntPtr.Zero
            ? Win32Interop.FindWindowEx(defView, IntPtr.Zero, "SysListView32", "FolderView")
            : IntPtr.Zero;

        if (listView == IntPtr.Zero && defView != IntPtr.Zero)
        {
            listView = Win32Interop.FindWindowEx(defView, IntPtr.Zero, "SysListView32", null);
        }

        return new DesktopHostInfo(workerW, defView, listView, isFallback);
    }

    /// <summary>
    /// 将指定无边框窗体精准嵌入到目标物理显示器的桌面图标下方
    /// </summary>
    public static bool AttachFormToMonitor(Form form, Screen screen, out DesktopHostInfo hostInfo)
    {
        hostInfo = ResolveDesktopHost();
        if (hostInfo.HostHwnd == IntPtr.Zero)
        {
            return false;
        }

        IntPtr hwnd = form.Handle;

        // 切换为子窗体样式，去除标题栏与弹窗属性
        long style = Win32Interop.GetWindowLongPtr(hwnd, Win32Interop.GWL_STYLE).ToInt64();
        style &= ~(Win32Interop.WS_POPUP | Win32Interop.WS_CAPTION | Win32Interop.WS_THICKFRAME);
        style |= Win32Interop.WS_CHILD;
        Win32Interop.SetWindowLongPtr(hwnd, Win32Interop.GWL_STYLE, new IntPtr(style));

        long exStyle = Win32Interop.GetWindowLongPtr(hwnd, Win32Interop.GWL_EXSTYLE).ToInt64();
        exStyle |= Win32Interop.WS_EX_TOOLWINDOW | Win32Interop.WS_EX_NOACTIVATE;
        Win32Interop.SetWindowLongPtr(hwnd, Win32Interop.GWL_EXSTYLE, new IntPtr(exStyle));

        Win32Interop.SetParent(hwnd, hostInfo.HostHwnd);

        // 优先基于 WorkerW/Progman 自身物理原点换算，完美兼容多屏负坐标（副屏在左/上方）与混合 DPI
        int originX;
        int originY;
        if (Win32Interop.GetWindowRect(hostInfo.HostHwnd, out var hostRect) && hostRect.Width > 0 && hostRect.Height > 0)
        {
            originX = hostRect.Left;
            originY = hostRect.Top;
        }
        else
        {
            Rectangle vScreen = SystemInformation.VirtualScreen;
            originX = vScreen.X;
            originY = vScreen.Y;
        }
        int relX = screen.Bounds.X - originX;
        int relY = screen.Bounds.Y - originY;

        IntPtr zOrder = hostInfo.IsFallbackProgman ? Win32Interop.HWND_BOTTOM : Win32Interop.HWND_TOP;
        Win32Interop.SetWindowPos(
            hwnd,
            zOrder,
            relX,
            relY,
            screen.Bounds.Width,
            screen.Bounds.Height,
            Win32Interop.SWP_NOACTIVATE | Win32Interop.SWP_FRAMECHANGED | Win32Interop.SWP_SHOWWINDOW);

        return true;
    }

    /// <summary>
    /// 临时将壁纸窗体从桌面底层提升为无边框桌面装扮编辑层（保留任务栏可见）
    /// </summary>
    public static void DetachToInteractiveOverlay(Form form, Screen screen)
    {
        IntPtr hwnd = form.Handle;
        Win32Interop.SetParent(hwnd, IntPtr.Zero);

        long style = Win32Interop.GetWindowLongPtr(hwnd, Win32Interop.GWL_STYLE).ToInt64();
        style &= ~Win32Interop.WS_CHILD;
        style |= Win32Interop.WS_POPUP;
        Win32Interop.SetWindowLongPtr(hwnd, Win32Interop.GWL_STYLE, new IntPtr(style));

        long exStyle = Win32Interop.GetWindowLongPtr(hwnd, Win32Interop.GWL_EXSTYLE).ToInt64();
        exStyle &= ~Win32Interop.WS_EX_NOACTIVATE;
        exStyle |= Win32Interop.WS_EX_TOOLWINDOW;
        Win32Interop.SetWindowLongPtr(hwnd, Win32Interop.GWL_EXSTYLE, new IntPtr(exStyle));

        // 覆盖整个显示器工作区（保留任务栏以便随时操作）
        Rectangle work = screen.WorkingArea;
        Win32Interop.SetWindowPos(
            hwnd,
            Win32Interop.HWND_TOP,
            work.X,
            work.Y,
            work.Width,
            work.Height,
            Win32Interop.SWP_FRAMECHANGED | Win32Interop.SWP_SHOWWINDOW);

        form.Activate();
    }

    /// <summary>
    /// 退出程序时脱离 WorkerW 并通知系统刷新原生静态壁纸，确保桌面零残留
    /// </summary>
    public static void RestoreSystemWallpaper()
    {
        try
        {
            var sb = new StringBuilder(512);
            if (Win32Interop.SystemParametersInfo(Win32Interop.SPI_GETDESKWALLPAPER, (uint)sb.Capacity, sb, 0))
            {
                string currentPath = sb.ToString();
                if (!string.IsNullOrWhiteSpace(currentPath) && File.Exists(currentPath))
                {
                    Win32Interop.SystemParametersInfo(
                        Win32Interop.SPI_SETDESKWALLPAPER,
                        0,
                        currentPath,
                        Win32Interop.SPIF_SENDWININICHANGE);
                    return;
                }
            }

            // 兜底重绘桌面窗口
            IntPtr progman = Win32Interop.FindWindow("Progman", null);
            if (progman != IntPtr.Zero)
            {
                Win32Interop.SendMessageTimeout(progman, Win32Interop.WM_SPAWN_WORKERW, IntPtr.Zero, IntPtr.Zero, Win32Interop.SMTO_NORMAL, 500, out _);
            }
        }
        catch
        {
            // 退出阶段忽略刷新异常
        }
    }
}
