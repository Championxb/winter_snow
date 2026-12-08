using ChristmasWallpaperHost.Core;

namespace ChristmasWallpaperHost;

internal static class Program
{
    private const string MutexName = "Global\\WinterGlowChristmasWallpaper_SingleInstance";

    [STAThread]
    private static void Main(string[] args)
    {
        bool previewMode = args.Any(a => a.Equals("--preview", StringComparison.OrdinalIgnoreCase));

        using var mutex = new Mutex(true, MutexName, out bool createdNew);
        if (!createdNew && !previewMode)
        {
            MessageBox.Show(
                "冬夜圣诞桌景已在后台运行，请在任务栏右下角系统托盘中查看或按 Ctrl+Alt+C 进入装扮模式。",
                "冬夜圣诞桌景",
                MessageBoxButtons.OK,
                MessageBoxIcon.Information);
            return;
        }

        ApplicationConfiguration.Initialize();

        string wwwrootPath = ResolveWwwRootPath();
        if (!File.Exists(Path.Combine(wwwrootPath, "index.html")))
        {
            MessageBox.Show(
                $"未找到壁纸前端渲染资源目录：\n{wwwrootPath}\n\n请先运行 scripts\\build-all.ps1 构建完整资源。",
                "冬夜圣诞桌景",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
            return;
        }

        var store = new HostConfigStore();
        using var manager = new WallpaperManager(store, wwwrootPath, previewMode);
        using var tray = previewMode ? null : new TrayController(manager);

        manager.Start();
        Application.Run();
    }

    private static string ResolveWwwRootPath()
    {
        string exeDir = AppContext.BaseDirectory;
        string localWwwRoot = Path.Combine(exeDir, "wwwroot");
        if (File.Exists(Path.Combine(localWwwRoot, "index.html")))
        {
            return localWwwRoot;
        }

        // 开发态回退到 web/dist
        string devDist = Path.GetFullPath(Path.Combine(exeDir, "..", "..", "..", "..", "..", "web", "dist"));
        if (File.Exists(Path.Combine(devDist, "index.html")))
        {
            return devDist;
        }

        return localWwwRoot;
    }
}
