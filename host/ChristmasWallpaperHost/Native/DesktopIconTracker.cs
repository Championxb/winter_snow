using System.Runtime.InteropServices;
using System.Text;

namespace ChristmasWallpaperHost.Native;

public sealed record ObstacleDto(
    string id,
    double x,
    double y,
    double width,
    double height,
    string kind,
    string? label
);

/// <summary>
/// 真实 Windows 桌面文件图标坐标追踪器
/// 通过标准用户态跨进程 LVM_GETITEMRECT 读取 explorer.exe 中 SysListView32 图标物理坐标，
/// 并精确映射至各显示器 WebView2 CSS 逻辑像素坐标系，支持文件边框物理阻拦积雪与彩条吸附
/// </summary>
internal sealed class DesktopIconTracker : IDisposable
{
    public readonly record struct RawDesktopIcon(string Id, Rectangle PhysicalRect, string Label);

    private IntPtr _listViewHwnd = IntPtr.Zero;
    private IntPtr _processHandle = IntPtr.Zero;
    private IntPtr _remoteRectBuf = IntPtr.Zero;
    private IntPtr _remoteLvItemBuf = IntPtr.Zero;
    private IntPtr _remoteTextBuf = IntPtr.Zero;
    private uint _explorerPid;

    private const int MaxIcons = 240;
    private const int TextBufferChars = 128;

    private IReadOnlyList<RawDesktopIcon> _lastRawIcons = Array.Empty<RawDesktopIcon>();

    public IReadOnlyList<RawDesktopIcon> LastRawIcons => _lastRawIcons;

    /// <summary>刷新并返回全部当前可见桌面文件图标的全局物理屏幕矩形</summary>
    public IReadOnlyList<RawDesktopIcon> CaptureIcons()
    {
        try
        {
            if (!EnsureAttached())
            {
                _lastRawIcons = Array.Empty<RawDesktopIcon>();
                return _lastRawIcons;
            }

            // 如果用户在桌面右键隐藏了“显示桌面图标”，则直接返回空集合
            if (!Win32Interop.IsWindowVisible(_listViewHwnd))
            {
                _lastRawIcons = Array.Empty<RawDesktopIcon>();
                return _lastRawIcons;
            }

            int count = (int)Win32Interop.SendMessage(_listViewHwnd, Win32Interop.LVM_GETITEMCOUNT, IntPtr.Zero, IntPtr.Zero);
            if (count <= 0)
            {
                _lastRawIcons = Array.Empty<RawDesktopIcon>();
                return _lastRawIcons;
            }

            count = Math.Min(count, MaxIcons);
            var list = new List<RawDesktopIcon>(count);
            byte[] rectBytes = new byte[Marshal.SizeOf<Win32Interop.RECT>()];
            byte[] textBytes = new byte[TextBufferChars * 2];

            for (int i = 0; i < count; i++)
            {
                if (!TryReadItemRect(i, Win32Interop.LVIR_BOUNDS, rectBytes, out var boundsRect))
                {
                    continue;
                }

                // 图标可视化区域优先取 LVIR_ICON 顶边，确保积雪帽严丝合缝贴在图标顶部
                var iconTop = boundsRect.Top;
                if (TryReadItemRect(i, Win32Interop.LVIR_ICON, rectBytes, out var iconRect) && iconRect.Width > 8)
                {
                    iconTop = Math.Min(boundsRect.Top, iconRect.Top);
                }

                int w = boundsRect.Right - boundsRect.Left;
                int h = boundsRect.Bottom - iconTop;
                if (w < 16 || h < 16 || w > 500 || h > 500)
                {
                    continue;
                }

                var topLeft = new Win32Interop.POINT { X = boundsRect.Left, Y = iconTop };
                Win32Interop.ClientToScreen(_listViewHwnd, ref topLeft);

                string label = TryReadItemText(i, textBytes);
                string stableId = string.IsNullOrEmpty(label) ? $"icon-slot-{i}" : $"icon-{label}-{i}";
                list.Add(new RawDesktopIcon(stableId, new Rectangle(topLeft.X, topLeft.Y, w, h), label));
            }

            _lastRawIcons = list;
            return list;
        }
        catch
        {
            ReleaseRemoteHandles();
            _lastRawIcons = Array.Empty<RawDesktopIcon>();
            return _lastRawIcons;
        }
    }

    /// <summary>判断全局物理屏幕坐标是否落在任意桌面文件图标上（用于区分单击图标还是单击空白桌面）</summary>
    public bool IsPointOnAnyIcon(int physicalX, int physicalY)
    {
        foreach (var icon in _lastRawIcons)
        {
            if (icon.PhysicalRect.Contains(physicalX, physicalY))
            {
                return true;
            }
        }
        return false;
    }

    /// <summary>将全局物理图标坐标筛选并映射为指定显示器的 WebView2 CSS 逻辑像素数组</summary>
    public List<ObstacleDto> ProjectToScreen(Screen screen, double dpiScale)
    {
        var result = new List<ObstacleDto>();
        double invDpi = dpiScale > 0.1 ? 1.0 / dpiScale : 1.0;

        foreach (var icon in _lastRawIcons)
        {
            if (!screen.Bounds.IntersectsWith(icon.PhysicalRect))
            {
                continue;
            }

            double localX = (icon.PhysicalRect.X - screen.Bounds.X) * invDpi;
            double localY = (icon.PhysicalRect.Y - screen.Bounds.Y) * invDpi;
            double localW = icon.PhysicalRect.Width * invDpi;
            double localH = icon.PhysicalRect.Height * invDpi;

            result.Add(new ObstacleDto(
                icon.Id,
                Math.Round(localX, 1),
                Math.Round(localY, 1),
                Math.Round(localW, 1),
                Math.Round(localH, 1),
                "icon",
                icon.Label));
        }

        return result;
    }

    private bool EnsureAttached()
    {
        var host = WorkerWAttach.ResolveDesktopHost();
        if (host.SysListViewHwnd == IntPtr.Zero)
        {
            ReleaseRemoteHandles();
            return false;
        }

        Win32Interop.GetWindowThreadProcessId(host.SysListViewHwnd, out uint pid);
        if (pid == 0)
        {
            ReleaseRemoteHandles();
            return false;
        }

        if (_listViewHwnd == host.SysListViewHwnd && _explorerPid == pid && _processHandle != IntPtr.Zero)
        {
            return true;
        }

        ReleaseRemoteHandles();

        IntPtr hProc = Win32Interop.OpenProcess(
            Win32Interop.PROCESS_VM_OPERATION | Win32Interop.PROCESS_VM_READ | Win32Interop.PROCESS_VM_WRITE,
            false,
            pid);

        if (hProc == IntPtr.Zero)
        {
            return false;
        }

        IntPtr rectBuf = Win32Interop.VirtualAllocEx(
            hProc,
            IntPtr.Zero,
            (nuint)Marshal.SizeOf<Win32Interop.RECT>(),
            Win32Interop.MEM_COMMIT | Win32Interop.MEM_RESERVE,
            Win32Interop.PAGE_READWRITE);

        IntPtr lvItemBuf = Win32Interop.VirtualAllocEx(
            hProc,
            IntPtr.Zero,
            (nuint)Marshal.SizeOf<Win32Interop.LVITEMW>(),
            Win32Interop.MEM_COMMIT | Win32Interop.MEM_RESERVE,
            Win32Interop.PAGE_READWRITE);

        IntPtr textBuf = Win32Interop.VirtualAllocEx(
            hProc,
            IntPtr.Zero,
            (nuint)(TextBufferChars * 2),
            Win32Interop.MEM_COMMIT | Win32Interop.MEM_RESERVE,
            Win32Interop.PAGE_READWRITE);

        if (rectBuf == IntPtr.Zero || lvItemBuf == IntPtr.Zero || textBuf == IntPtr.Zero)
        {
            if (rectBuf != IntPtr.Zero) Win32Interop.VirtualFreeEx(hProc, rectBuf, 0, Win32Interop.MEM_RELEASE);
            if (lvItemBuf != IntPtr.Zero) Win32Interop.VirtualFreeEx(hProc, lvItemBuf, 0, Win32Interop.MEM_RELEASE);
            if (textBuf != IntPtr.Zero) Win32Interop.VirtualFreeEx(hProc, textBuf, 0, Win32Interop.MEM_RELEASE);
            Win32Interop.CloseHandle(hProc);
            return false;
        }

        _listViewHwnd = host.SysListViewHwnd;
        _explorerPid = pid;
        _processHandle = hProc;
        _remoteRectBuf = rectBuf;
        _remoteLvItemBuf = lvItemBuf;
        _remoteTextBuf = textBuf;
        return true;
    }

    private bool TryReadItemRect(int index, int code, byte[] buffer, out Win32Interop.RECT rect)
    {
        rect = new Win32Interop.RECT { Left = code };
        StructToBytes(rect, buffer);

        if (!Win32Interop.WriteProcessMemory(_processHandle, _remoteRectBuf, buffer, (nuint)buffer.Length, out _))
        {
            return false;
        }

        IntPtr ok = Win32Interop.SendMessage(_listViewHwnd, Win32Interop.LVM_GETITEMRECT, new IntPtr(index), _remoteRectBuf);
        if (ok == IntPtr.Zero)
        {
            return false;
        }

        if (!Win32Interop.ReadProcessMemory(_processHandle, _remoteRectBuf, buffer, (nuint)buffer.Length, out _))
        {
            return false;
        }

        rect = BytesToStruct<Win32Interop.RECT>(buffer);
        return true;
    }

    private string TryReadItemText(int index, byte[] textBuffer)
    {
        var item = new Win32Interop.LVITEMW
        {
            iSubItem = 0,
            pszText = _remoteTextBuf,
            cchTextMax = TextBufferChars,
        };

        byte[] itemBytes = new byte[Marshal.SizeOf<Win32Interop.LVITEMW>()];
        StructToBytes(item, itemBytes);

        if (!Win32Interop.WriteProcessMemory(_processHandle, _remoteLvItemBuf, itemBytes, (nuint)itemBytes.Length, out _))
        {
            return string.Empty;
        }

        int chars = (int)Win32Interop.SendMessage(_listViewHwnd, Win32Interop.LVM_GETITEMTEXTW, new IntPtr(index), _remoteLvItemBuf);
        if (chars <= 0)
        {
            return string.Empty;
        }

        int bytesToRead = Math.Min(textBuffer.Length, chars * 2);
        if (!Win32Interop.ReadProcessMemory(_processHandle, _remoteTextBuf, textBuffer, (nuint)bytesToRead, out _))
        {
            return string.Empty;
        }

        return Encoding.Unicode.GetString(textBuffer, 0, bytesToRead).TrimEnd('\0');
    }

    private static void StructToBytes<T>(T value, byte[] dest) where T : struct
    {
        IntPtr ptr = Marshal.AllocHGlobal(dest.Length);
        try
        {
            Marshal.StructureToPtr(value, ptr, false);
            Marshal.Copy(ptr, dest, 0, dest.Length);
        }
        finally
        {
            Marshal.FreeHGlobal(ptr);
        }
    }

    private static T BytesToStruct<T>(byte[] src) where T : struct
    {
        IntPtr ptr = Marshal.AllocHGlobal(src.Length);
        try
        {
            Marshal.Copy(src, 0, ptr, src.Length);
            return Marshal.PtrToStructure<T>(ptr);
        }
        finally
        {
            Marshal.FreeHGlobal(ptr);
        }
    }

    private void ReleaseRemoteHandles()
    {
        if (_processHandle != IntPtr.Zero)
        {
            if (_remoteRectBuf != IntPtr.Zero) Win32Interop.VirtualFreeEx(_processHandle, _remoteRectBuf, 0, Win32Interop.MEM_RELEASE);
            if (_remoteLvItemBuf != IntPtr.Zero) Win32Interop.VirtualFreeEx(_processHandle, _remoteLvItemBuf, 0, Win32Interop.MEM_RELEASE);
            if (_remoteTextBuf != IntPtr.Zero) Win32Interop.VirtualFreeEx(_processHandle, _remoteTextBuf, 0, Win32Interop.MEM_RELEASE);
            Win32Interop.CloseHandle(_processHandle);
        }
        _processHandle = IntPtr.Zero;
        _remoteRectBuf = IntPtr.Zero;
        _remoteLvItemBuf = IntPtr.Zero;
        _remoteTextBuf = IntPtr.Zero;
        _listViewHwnd = IntPtr.Zero;
        _explorerPid = 0;
    }

    public void Dispose()
    {
        ReleaseRemoteHandles();
    }
}
