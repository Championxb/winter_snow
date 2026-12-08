using Microsoft.Win32;

namespace ChristmasWallpaperHost.Native;

/// <summary>
/// 全屏应用/游戏与锁屏自动省电暂停监测器
/// </summary>
internal sealed class FullscreenWatcher : IDisposable
{
    private bool _sessionLocked;

    public FullscreenWatcher()
    {
        SystemEvents.SessionSwitch += OnSessionSwitch;
    }

    private void OnSessionSwitch(object? sender, SessionSwitchEventArgs e)
    {
        if (e.Reason == SessionSwitchReason.SessionLock)
        {
            _sessionLocked = true;
        }
        else if (e.Reason == SessionSwitchReason.SessionUnlock)
        {
            _sessionLocked = false;
        }
    }

    /// <summary>判断当前是否处于全屏游戏/视频/演示模式或系统已锁屏</summary>
    public bool ShouldPauseForBatterySaving(uint selfPid)
    {
        if (_sessionLocked)
        {
            return true;
        }

        // 1. Shell 通知状态（仅识别真正的 Direct3D 独占全屏游戏或演示模式，避免 QUNS_BUSY 误伤普通最大化软件）
        if (Win32Interop.SHQueryUserNotificationState(out var state) == 0)
        {
            if (state is Win32Interop.QUERY_USER_NOTIFICATION_STATE.QUNS_RUNNING_D3D_FULL_SCREEN
                or Win32Interop.QUERY_USER_NOTIFICATION_STATE.QUNS_PRESENTATION_MODE)
            {
                return true;
            }
        }

        // 2. 严格区分「普通最大化桌面窗口」与「真正独占全屏应用（盖住任务栏的整屏无边框窗口）」
        IntPtr fg = Win32Interop.GetForegroundWindow();
        if (fg == IntPtr.Zero) return false;

        Win32Interop.GetWindowThreadProcessId(fg, out uint fgPid);
        if (fgPid == selfPid) return false;

        // 普通最大化窗口（浏览器/IDE/资源管理器）保留任务栏，绝不触发全屏暂停或隐藏边框装饰！
        if (Win32Interop.IsZoomed(fg))
        {
            return false;
        }

        string cls = Win32Interop.GetWindowClassName(fg);
        if (cls is "Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd")
        {
            return false;
        }

        Win32Interop.RECT rect;
        int hr = Win32Interop.DwmGetWindowAttribute(
            fg,
            Win32Interop.DWMWA_EXTENDED_FRAME_BOUNDS,
            out rect,
            System.Runtime.InteropServices.Marshal.SizeOf<Win32Interop.RECT>());
        if (hr != 0 && !Win32Interop.GetWindowRect(fg, out rect))
        {
            return false;
        }

        var screen = Screen.FromHandle(fg);
        // 必须真正覆盖包含任务栏在内的整块屏幕物理边界（四边贴齐 screen.Bounds）才视为独占全屏
        return rect.Left <= screen.Bounds.Left + 2
            && rect.Top <= screen.Bounds.Top + 2
            && rect.Right >= screen.Bounds.Right - 2
            && rect.Bottom >= screen.Bounds.Bottom - 2;
    }

    public void Dispose()
    {
        SystemEvents.SessionSwitch -= OnSessionSwitch;
    }
}

/// <summary>
/// Windows 当前用户开机自启注册表管理器（无需管理员权限）
/// </summary>
internal static class AutoStartManager
{
    private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string AppValueName = "WinterGlowChristmasWallpaper";

    public static bool IsEnabled()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, false);
            var val = key?.GetValue(AppValueName) as string;
            return !string.IsNullOrWhiteSpace(val);
        }
        catch
        {
            return false;
        }
    }

    public static void SetEnabled(bool enabled)
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, true)
                ?? Registry.CurrentUser.CreateSubKey(RunKeyPath);

            if (enabled)
            {
                string exePath = Application.ExecutablePath;
                key.SetValue(AppValueName, $"\"{exePath}\"");
            }
            else
            {
                key.DeleteValue(AppValueName, false);
            }
        }
        catch
        {
            // 忽略注册表策略受限异常
        }
    }
}
