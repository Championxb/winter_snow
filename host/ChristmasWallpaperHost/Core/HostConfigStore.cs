using System.Text.Json;

namespace ChristmasWallpaperHost.Core;

internal sealed class HostConfig
{
    /// <summary>运行模式：wallpaper = 桌面原生动态壁纸（默认即展完整 8 层视差圣诞原画 + 真实软件窗口积雪与全鼠标交互）；overlay = 透明置顶伴侣</summary>
    public string RunMode { get; set; } = "wallpaper";
    public bool AllMonitors { get; set; } = true;
    public bool PauseOnFullscreen { get; set; } = true;
    public bool IconSnowEnabled { get; set; } = true;
    public bool WindowSnowEnabled { get; set; } = true;
    public bool WindowDecorEnabled { get; set; } = true;
    public bool CompanionEnabled { get; set; } = true;
    public bool SoundEnabled { get; set; } = true;
    public bool IdleScreenSaverEnabled { get; set; } = false;
    public int IdleMinutes { get; set; } = 3;

    /// <summary>独立浮动控制面板记忆位置（物理屏幕坐标，null 时默认停靠主屏右侧工作区）</summary>
    public int? ControlPanelX { get; set; }
    public int? ControlPanelY { get; set; }
    /// <summary>独立浮动控制面板是否默认置顶悬浮</summary>
    public bool ControlPanelTopMost { get; set; } = true;
    /// <summary>是否显示桌面右下角极简快捷条</summary>
    public bool ShowDockPill { get; set; } = true;
}

/// <summary>
/// 持久化存储宿主配置与前端场景装扮 JSON（保存于 %AppData%\WinterGlowChristmasWallpaper）
/// 全部数据纯本地保存，零联网、零遥测
/// </summary>
internal sealed class HostConfigStore
{
    public string ConfigDir { get; }
    public string WebViewDataDir { get; }
    private readonly string _hostConfigPath;
    private readonly string _sceneStatePath;

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true,
    };

    public HostConfig Config { get; private set; }

    public HostConfigStore()
    {
        string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        ConfigDir = Path.Combine(appData, "WinterGlowChristmasWallpaper");
        WebViewDataDir = Path.Combine(localAppData, "WinterGlowChristmasWallpaper", "WebView2Data");
        Directory.CreateDirectory(ConfigDir);
        Directory.CreateDirectory(WebViewDataDir);

        _hostConfigPath = Path.Combine(ConfigDir, "host-config.json");
        _sceneStatePath = Path.Combine(ConfigDir, "scene-state.json");
        Config = LoadHostConfig();
    }

    private HostConfig LoadHostConfig()
    {
        try
        {
            if (File.Exists(_hostConfigPath))
            {
                string json = File.ReadAllText(_hostConfigPath);
                var cfg = JsonSerializer.Deserialize<HostConfig>(json, JsonOpts);
                if (cfg != null)
                {
                    cfg.RunMode = cfg.RunMode is "wallpaper" ? "wallpaper" : "overlay";
                    cfg.IdleMinutes = Math.Clamp(cfg.IdleMinutes, 1, 60);
                    return cfg;
                }
            }
        }
        catch
        {
            // 配置损坏时回退默认配置
        }
        return new HostConfig();
    }

    public void SaveHostConfig()
    {
        try
        {
            File.WriteAllText(_hostConfigPath, JsonSerializer.Serialize(Config, JsonOpts));
        }
        catch
        {
            // 忽略磁盘写入异常
        }
    }

    public JsonElement? LoadSceneState()
    {
        try
        {
            if (File.Exists(_sceneStatePath))
            {
                string json = File.ReadAllText(_sceneStatePath);
                using var doc = JsonDocument.Parse(json);
                return doc.RootElement.Clone();
            }
        }
        catch
        {
            // 忽略损坏状态文件
        }
        return null;
    }

    public void SaveSceneState(JsonElement stateElement)
    {
        try
        {
            string formatted = JsonSerializer.Serialize(stateElement, JsonOpts);
            File.WriteAllText(_sceneStatePath, formatted);
        }
        catch
        {
            // 忽略写入异常
        }
    }
}
