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
/// 宿主导入本地音频后回传给前端的曲目描述（对应 https://useraudio.local/&lt;fileName&gt; 虚拟主机映射）
/// </summary>
internal sealed record LocalAudioTrackDto(
    string id,
    string title,
    string subtitle,
    string src,
    string fileName
);

/// <summary>
/// 持久化存储宿主配置与前端场景装扮 JSON（保存于 %AppData%\WinterGlowChristmasWallpaper）
/// 全部数据纯本地保存，零联网、零遥测
/// </summary>
internal sealed class HostConfigStore
{
    public string ConfigDir { get; }
    public string WebViewDataDir { get; }
    public string UserAudioDir { get; }
    private readonly string _hostConfigPath;
    private readonly string _sceneStatePath;

    private static readonly HashSet<string> AllowedAudioExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".mp3",
        ".wav",
        ".ogg",
        ".m4a",
        ".flac",
        ".aac",
    };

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
        UserAudioDir = Path.Combine(ConfigDir, "user-audio");
        Directory.CreateDirectory(ConfigDir);
        Directory.CreateDirectory(WebViewDataDir);
        Directory.CreateDirectory(UserAudioDir);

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

    /// <summary>
    /// 安全导入单个本地音频文件至 %AppData%\WinterGlowChristmasWallpaper\user-audio\：
    /// 使用纯 ASCII 唯一文件名（local-&lt;guid&gt;&lt;ext&gt;），规避中文路径编码与文件名冲突问题。
    /// </summary>
    public LocalAudioTrackDto? ImportLocalAudioFile(string sourcePath)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(sourcePath) || !File.Exists(sourcePath))
            {
                return null;
            }

            string ext = (Path.GetExtension(sourcePath) ?? string.Empty).ToLowerInvariant();
            if (!AllowedAudioExtensions.Contains(ext))
            {
                return null;
            }

            Directory.CreateDirectory(UserAudioDir);

            string guid = Guid.NewGuid().ToString("N");
            string trackId = $"local-{guid}";
            string safeFileName = $"{trackId}{ext}";
            string destPath = Path.Combine(UserAudioDir, safeFileName);
            File.Copy(sourcePath, destPath, overwrite: false);

            string rawTitle = (Path.GetFileNameWithoutExtension(sourcePath) ?? string.Empty).Trim();
            string title = string.IsNullOrEmpty(rawTitle) ? "本地圣诞曲目" : rawTitle;
            return new LocalAudioTrackDto(
                trackId,
                title,
                "本地导入",
                $"https://useraudio.local/{safeFileName}",
                safeFileName);
        }
        catch
        {
            return null;
        }
    }

    /// <summary>
    /// 严格校验纯文件名（防路径穿越）后删除 UserAudioDir 下对应的本地音频副本。
    /// </summary>
    public bool DeleteLocalAudioFile(string? fileName)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(fileName))
            {
                return false;
            }

            string trimmed = fileName.Trim();
            if (trimmed != Path.GetFileName(trimmed) ||
                Path.IsPathRooted(trimmed) ||
                trimmed.Contains("..", StringComparison.Ordinal) ||
                trimmed.Contains('/') ||
                trimmed.Contains('\\') ||
                trimmed.Contains(':') ||
                trimmed.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
            {
                return false;
            }

            string baseDirFull = Path.GetFullPath(UserAudioDir);
            string baseDirWithSep = baseDirFull.EndsWith(Path.DirectorySeparatorChar)
                ? baseDirFull
                : baseDirFull + Path.DirectorySeparatorChar;
            string targetFull = Path.GetFullPath(Path.Combine(baseDirFull, trimmed));
            if (!targetFull.StartsWith(baseDirWithSep, StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }

            if (File.Exists(targetFull))
            {
                File.Delete(targetFull);
                return true;
            }
        }
        catch
        {
            // 文件正被播放器短暂占用或已删除时静默忽略
        }
        return false;
    }
}
