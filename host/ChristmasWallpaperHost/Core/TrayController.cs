using System.Drawing.Drawing2D;
using System.Drawing.Text;
using ChristmasWallpaperHost.Native;

namespace ChristmasWallpaperHost.Core;

/// <summary>
/// 大厂级现代暗夜雪雾系统托盘控制入口（Apple Liquid Frost × Win11 Fluent × OpenAI 统一视觉）
/// - 保留 4 项高频核心操作（打开/隐藏控制中心、显示/隐藏快捷条、开机自启动、退出），零冗余且无暂停动态壁纸回归
/// - 启用 Win11 原生 DWM 暗色圆角窗口 + 定制 FluentFrostMenuRenderer + 16×16 抗锯齿圆角细线矢量图标 + Apple 风格开关胶囊
/// - 升级 32×32 雪夜圆徽托盘图标并在克隆后严格调用 DestroyIcon 防止 GDI 句柄泄漏
/// </summary>
internal sealed class TrayController : IDisposable
{
    private const int MenuWidth = 244;
    private const int ItemHeight = 36;
    private const int HeaderHeight = 28;
    private const int SeparatorHeight = 11;

    private readonly WallpaperManager _manager;
    private readonly NotifyIcon _notifyIcon;
    private readonly Icon _trayIcon;
    private readonly ContextMenuStrip _menu;
    private readonly FluentFrostMenuRenderer _renderer;
    private readonly Font _headerFont;
    private readonly Font _primaryFont;
    private readonly Font _regularFont;
    private readonly Font _shortcutFont;

    private readonly ToolStripMenuItem _controlCenterItem;
    private readonly ToolStripMenuItem _dockPillItem;
    private readonly ToolStripMenuItem _autoStartItem;

    private long _lastTrayToggleTick;

    private sealed class TrayItemMeta
    {
        public required TrayGlyphKind Glyph { get; set; }
        public string? ShortcutText { get; set; }
        public bool IsToggle { get; set; }
        public bool IsDanger { get; set; }
        public bool IsHeader { get; set; }
    }

    private enum TrayGlyphKind
    {
        BrandSnowflake,
        ControlCenter,
        DockPillVisible,
        DockPillHidden,
        AutoStart,
        Exit,
    }

    public TrayController(WallpaperManager manager)
    {
        _manager = manager;
        _trayIcon = CreateChristmasTreeIcon();

        _headerFont = new Font("Microsoft YaHei UI", 8.2f, FontStyle.Regular);
        _primaryFont = new Font("Microsoft YaHei UI", 9.2f, FontStyle.Bold);
        _regularFont = new Font("Microsoft YaHei UI", 9.0f, FontStyle.Regular);
        _shortcutFont = new Font("Segoe UI", 8.0f, FontStyle.Regular);

        _renderer = new FluentFrostMenuRenderer(_headerFont, _primaryFont, _regularFont, _shortcutFont);
        _menu = new ContextMenuStrip
        {
            Renderer = _renderer,
            ShowImageMargin = false,
            ShowCheckMargin = false,
            Padding = new Padding(7, 7, 7, 7),
            BackColor = Color.FromArgb(27, 34, 48),
            ForeColor = Color.FromArgb(240, 245, 252),
            AutoSize = true,
            DropShadowEnabled = true,
        };

        _menu.HandleCreated += (_, _) => ApplyFluentMenuDwm(_menu);
        _menu.Opening += (_, _) =>
        {
            SyncMenuChecks();
            ApplyFluentMenuDwm(_menu);
        };

        // 顶部克制品牌眉标（不可点击，浅冰灰微标识）
        var brandHeader = new ToolStripMenuItem("冬夜桌伴 · WinterGlow")
        {
            Enabled = false,
            AutoSize = false,
            Size = new Size(MenuWidth, HeaderHeight),
            Tag = new TrayItemMeta { Glyph = TrayGlyphKind.BrandSnowflake, IsHeader = true },
        };

        // 1. 打开 / 隐藏控制中心
        _controlCenterItem = CreateStyledMenuItem(
            "打开控制中心",
            new TrayItemMeta { Glyph = TrayGlyphKind.ControlCenter, ShortcutText = "Ctrl+Alt+C" },
            (_, _) => _manager.ToggleEditMode());

        // 2. 显示 / 隐藏右下角快捷条
        _dockPillItem = CreateStyledMenuItem(
            "隐藏右下角快捷条",
            new TrayItemMeta { Glyph = TrayGlyphKind.DockPillVisible },
            (_, _) => _manager.SetDockPillVisible(!_manager.Config.ShowDockPill));

        // 3. 开机自启动（右侧自定义 Apple/Fluent 圆润开关胶囊）
        _autoStartItem = CreateStyledMenuItem(
            "开机自启动",
            new TrayItemMeta { Glyph = TrayGlyphKind.AutoStart, IsToggle = true },
            (_, _) =>
            {
                AutoStartManager.SetEnabled(!AutoStartManager.IsEnabled());
                SyncMenuChecks();
            });

        // 4. 退出（悬停柔和暖红高亮）
        var exitItem = CreateStyledMenuItem(
            "退出",
            new TrayItemMeta { Glyph = TrayGlyphKind.Exit, IsDanger = true },
            (_, _) => Application.Exit());

        _menu.Items.AddRange(new ToolStripItem[]
        {
            brandHeader,
            CreateStyledSeparator(),
            _controlCenterItem,
            _dockPillItem,
            CreateStyledSeparator(),
            _autoStartItem,
            exitItem,
        });

        _notifyIcon = new NotifyIcon
        {
            Icon = _trayIcon,
            Text = "冬夜圣诞桌伴 · WinterGlow\n单击或双击切换控制中心 (Ctrl+Alt+C)",
            ContextMenuStrip = _menu,
            Visible = true,
        };

        // 单击或双击托盘图标均可切换控制中心显示/隐藏（320ms 防抖避免双击触发两次闪烁）
        _notifyIcon.MouseClick += (_, e) =>
        {
            if (e.Button == MouseButtons.Left)
            {
                ToggleControlPanelDebounced();
            }
        };
        _notifyIcon.MouseDoubleClick += (_, e) =>
        {
            if (e.Button == MouseButtons.Left)
            {
                ToggleControlPanelDebounced();
            }
        };

        _manager.StateChanged += SyncMenuChecks;
        SyncMenuChecks();

        _notifyIcon.ShowBalloonTip(
            3200,
            "冬夜圣诞桌伴已启动",
            "单击或双击托盘图标可随时显示/隐藏控制中心，直接在桌面移动鼠标即可与雪景和挂饰互动。",
            ToolTipIcon.Info);
    }

    private static ToolStripMenuItem CreateStyledMenuItem(string text, TrayItemMeta meta, EventHandler onClick)
    {
        return new ToolStripMenuItem(text, null, onClick)
        {
            AutoSize = false,
            Size = new Size(MenuWidth, ItemHeight),
            Margin = new Padding(0, 1, 0, 1),
            Tag = meta,
        };
    }

    private static ToolStripSeparator CreateStyledSeparator()
    {
        return new ToolStripSeparator
        {
            AutoSize = false,
            Size = new Size(MenuWidth, SeparatorHeight),
            Margin = new Padding(0),
        };
    }

    /// <summary>启用 Win11 原生 DWM 暗色圆角、柔和边框与系统阴影</summary>
    private static void ApplyFluentMenuDwm(ContextMenuStrip menu)
    {
        if (!menu.IsHandleCreated) return;
        IntPtr hwnd = menu.Handle;
        try
        {
            int darkMode = 1;
            _ = Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_USE_IMMERSIVE_DARK_MODE, ref darkMode, sizeof(int));

            int cornerPref = Win32Interop.DWMWCP_ROUND;
            _ = Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_WINDOW_CORNER_PREFERENCE, ref cornerPref, sizeof(int));

            // 极柔和的雪雾蓝灰外边框（COLORREF 为 BGR：#38455A -> 0x005A4538）
            int borderColorBgr = 0x005A4538;
            _ = Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_BORDER_COLOR, ref borderColorBgr, sizeof(int));
        }
        catch
        {
            // Win10 及以下不支持部分 DWM 属性时静默回退至自绘圆角内边
        }
    }

    private void ToggleControlPanelDebounced()
    {
        long now = Environment.TickCount64;
        if (now - _lastTrayToggleTick < 320) return;
        _lastTrayToggleTick = now;
        _manager.ToggleEditMode();
    }

    private void SyncMenuChecks()
    {
        _controlCenterItem.Text = _manager.IsControlPanelOpen
            ? "隐藏控制中心"
            : "打开控制中心";

        bool showDock = _manager.Config.ShowDockPill;
        _dockPillItem.Text = showDock
            ? "隐藏右下角快捷条"
            : "显示右下角快捷条";
        if (_dockPillItem.Tag is TrayItemMeta dockMeta)
        {
            dockMeta.Glyph = showDock ? TrayGlyphKind.DockPillVisible : TrayGlyphKind.DockPillHidden;
        }

        _autoStartItem.Checked = AutoStartManager.IsEnabled();
        _menu.Invalidate();
    }

    /// <summary>
    /// 绘制现代圆润雪夜圆徽 32×32 系统托盘图标（在 Win11 亮/暗色任务栏均锐利清晰）
    /// 克隆后严格调用 Win32Interop.DestroyIcon 释放非托管 GDI 图标句柄
    /// </summary>
    internal static Icon CreateChristmasTreeIcon()
    {
        using var bmp = CreateChristmasTreeBitmap(32);
        IntPtr hIcon = bmp.GetHicon();
        try
        {
            using var temp = Icon.FromHandle(hIcon);
            return (Icon)temp.Clone();
        }
        finally
        {
            _ = Win32Interop.DestroyIcon(hIcon);
        }
    }

    /// <summary>生成指定尺寸的抗锯齿雪夜圆徽托盘位图（支持 32×32 托盘与高清预览）</summary>
    internal static Bitmap CreateChristmasTreeBitmap(int size)
    {
        var bmp = new Bitmap(size, size);
        using var g = Graphics.FromImage(bmp);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.Clear(Color.Transparent);

        float s = size / 32f;
        g.ScaleTransform(s, s);

        // 1. 深邃雪夜蓝圆润微光底徽（亮/暗色任务栏高对比度识别）
        using (var bgBrush = new LinearGradientBrush(
            new RectangleF(1f, 1f, 30f, 30f),
            Color.FromArgb(255, 38, 54, 82),
            Color.FromArgb(255, 19, 27, 43),
            LinearGradientMode.ForwardDiagonal))
        {
            g.FillEllipse(bgBrush, 1.2f, 1.2f, 29.6f, 29.6f);
        }

        // 顶部柔和冰雾高光弧
        using (var glossBrush = new LinearGradientBrush(
            new RectangleF(4f, 2f, 24f, 13f),
            Color.FromArgb(56, 255, 255, 255),
            Color.FromArgb(0, 255, 255, 255),
            LinearGradientMode.Vertical))
        {
            g.FillEllipse(glossBrush, 4.5f, 2.2f, 23f, 12.5f);
        }

        // 极细亮白霜边，确保在浅色与深色任务栏均干净利落
        using (var rimPen = new Pen(Color.FromArgb(205, 234, 245, 255), 1.35f))
        {
            g.DrawEllipse(rimPen, 1.6f, 1.6f, 28.8f, 28.8f);
        }

        // 2. 温暖原木小树干
        using (var trunkBrush = new SolidBrush(Color.FromArgb(255, 138, 92, 62)))
        using (var trunkPath = CreateRoundedRectPath(new RectangleF(14.1f, 22.8f, 3.8f, 4.6f), 1.2f))
        {
            g.FillPath(trunkBrush, trunkPath);
        }

        // 3. 柔和圆润三层常青雪松
        using (var treeBrush = new LinearGradientBrush(
            new RectangleF(6f, 7f, 20f, 18f),
            Color.FromArgb(255, 76, 208, 138),
            Color.FromArgb(255, 28, 126, 80),
            LinearGradientMode.Vertical))
        {
            FillSoftTreeTier(g, treeBrush, 16f, 14.2f, 18.6f, 9.8f);
            FillSoftTreeTier(g, treeBrush, 16f, 10.6f, 15.2f, 8.6f);
            FillSoftTreeTier(g, treeBrush, 16f, 7.2f, 11.4f, 7.6f);
        }

        // 4. 树顶暖金小星芒（柔和微光 + 四角暖星）
        using (var starGlow = new SolidBrush(Color.FromArgb(88, 255, 228, 132)))
        {
            g.FillEllipse(starGlow, 12.2f, 2.8f, 7.6f, 7.6f);
        }
        using (var starBrush = new SolidBrush(Color.FromArgb(255, 255, 230, 128)))
        {
            g.FillPolygon(starBrush, new[]
            {
                new PointF(16f, 3.4f),
                new PointF(17.1f, 5.5f),
                new PointF(19.2f, 6.6f),
                new PointF(17.1f, 7.7f),
                new PointF(16f, 9.8f),
                new PointF(14.9f, 7.7f),
                new PointF(12.8f, 6.6f),
                new PointF(14.9f, 5.5f),
            });
        }

        // 5. 精致点缀：两颗柔和暖金/冰白雪光点
        using var dotGold = new SolidBrush(Color.FromArgb(245, 255, 224, 138));
        using var dotSnow = new SolidBrush(Color.FromArgb(235, 240, 249, 255));
        g.FillEllipse(dotGold, 12.6f, 16.4f, 2.5f, 2.5f);
        g.FillEllipse(dotSnow, 17.5f, 19.6f, 2.4f, 2.4f);

        return bmp;
    }

    private static void FillSoftTreeTier(Graphics g, Brush brush, float cx, float topY, float width, float height)
    {
        float halfW = width * 0.5f;
        float bottomY = topY + height;
        using var path = new GraphicsPath();
        path.StartFigure();
        path.AddBezier(
            new PointF(cx, topY),
            new PointF(cx + halfW * 0.35f, topY + height * 0.35f),
            new PointF(cx + halfW * 0.92f, bottomY - height * 0.25f),
            new PointF(cx + halfW, bottomY - 1.4f));
        path.AddQuadLikeArcBottom(cx, halfW, bottomY);
        path.AddBezier(
            new PointF(cx - halfW, bottomY - 1.4f),
            new PointF(cx - halfW * 0.92f, bottomY - height * 0.25f),
            new PointF(cx - halfW * 0.35f, topY + height * 0.35f),
            new PointF(cx, topY));
        path.CloseFigure();
        g.FillPath(brush, path);
    }

    private static GraphicsPath CreateRoundedRectPath(RectangleF rect, float radius)
    {
        var path = new GraphicsPath();
        float d = Math.Min(radius * 2f, Math.Min(rect.Width, rect.Height));
        if (d <= 0.1f)
        {
            path.AddRectangle(rect);
            return path;
        }
        path.AddArc(rect.X, rect.Y, d, d, 180, 90);
        path.AddArc(rect.Right - d, rect.Y, d, d, 270, 90);
        path.AddArc(rect.Right - d, rect.Bottom - d, d, d, 0, 90);
        path.AddArc(rect.X, rect.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    /// <summary>
    /// 离线无头渲染预览图（供视觉自检排版、抗锯齿图标、圆角胶囊与开关状态）
    /// </summary>
    internal static Bitmap RenderMenuPreviewBitmap(
        bool controlPanelOpen = false,
        bool showDockPill = true,
        bool autoStartEnabled = true,
        int hoveredItemIndex = 0)
    {
        const int pad = 7;
        int w = MenuWidth + pad * 2;
        int h = pad * 2 + HeaderHeight + SeparatorHeight + ItemHeight * 4 + SeparatorHeight + 8;

        var bmp = new Bitmap(w, h);
        using var g = Graphics.FromImage(bmp);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
        g.Clear(Color.FromArgb(255, 13, 18, 28));

        using var headerFont = new Font("Microsoft YaHei UI", 8.2f, FontStyle.Regular);
        using var primaryFont = new Font("Microsoft YaHei UI", 9.2f, FontStyle.Bold);
        using var regularFont = new Font("Microsoft YaHei UI", 9.0f, FontStyle.Regular);
        using var shortcutFont = new Font("Segoe UI", 8.0f, FontStyle.Regular);
        var renderer = new FluentFrostMenuRenderer(headerFont, primaryFont, regularFont, shortcutFont);

        var outerRect = new Rectangle(0, 0, w, h);
        renderer.DrawMenuBackdrop(g, outerRect, cornerRadius: 12f);

        int y = pad;
        renderer.DrawMenuItemDirect(
            g,
            new Rectangle(pad, y, MenuWidth, HeaderHeight),
            "冬夜桌伴 · WinterGlow",
            new TrayItemMeta { Glyph = TrayGlyphKind.BrandSnowflake, IsHeader = true },
            selected: false,
            checkedState: false);
        y += HeaderHeight;

        renderer.DrawSeparatorDirect(g, new Rectangle(pad, y, MenuWidth, SeparatorHeight));
        y += SeparatorHeight;

        var rows = new (string Text, TrayItemMeta Meta, bool Checked)[]
        {
            (
                controlPanelOpen ? "隐藏控制中心" : "打开控制中心",
                new TrayItemMeta { Glyph = TrayGlyphKind.ControlCenter, ShortcutText = "Ctrl+Alt+C" },
                false
            ),
            (
                showDockPill ? "隐藏右下角快捷条" : "显示右下角快捷条",
                new TrayItemMeta { Glyph = showDockPill ? TrayGlyphKind.DockPillVisible : TrayGlyphKind.DockPillHidden },
                false
            ),
            (
                "开机自启动",
                new TrayItemMeta { Glyph = TrayGlyphKind.AutoStart, IsToggle = true },
                autoStartEnabled
            ),
            (
                "退出",
                new TrayItemMeta { Glyph = TrayGlyphKind.Exit, IsDanger = true },
                false
            ),
        };

        for (int i = 0; i < rows.Length; i++)
        {
            if (i == 2)
            {
                renderer.DrawSeparatorDirect(g, new Rectangle(pad, y, MenuWidth, SeparatorHeight));
                y += SeparatorHeight;
            }
            var row = rows[i];
            renderer.DrawMenuItemDirect(
                g,
                new Rectangle(pad, y, MenuWidth, ItemHeight),
                row.Text,
                row.Meta,
                selected: i == hoveredItemIndex,
                checkedState: row.Checked);
            y += ItemHeight + 2;
        }

        return bmp;
    }

    public void Dispose()
    {
        _manager.StateChanged -= SyncMenuChecks;
        _notifyIcon.Visible = false;
        _notifyIcon.Dispose();
        _menu.Dispose();
        _trayIcon.Dispose();
        _headerFont.Dispose();
        _primaryFont.Dispose();
        _regularFont.Dispose();
        _shortcutFont.Dispose();
    }

    /// <summary>
    /// Apple Liquid Frost × Win11 Fluent × OpenAI 风格暗夜雪雾圆角托盘菜单渲染器
    /// </summary>
    private sealed class FluentFrostMenuRenderer : ToolStripProfessionalRenderer
    {
        private readonly Font _headerFont;
        private readonly Font _primaryFont;
        private readonly Font _regularFont;
        private readonly Font _shortcutFont;

        public FluentFrostMenuRenderer(Font headerFont, Font primaryFont, Font regularFont, Font shortcutFont)
            : base(new FluentFrostColorTable())
        {
            _headerFont = headerFont;
            _primaryFont = primaryFont;
            _regularFont = regularFont;
            _shortcutFont = shortcutFont;
            RoundedEdges = false;
        }

        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            DrawMenuBackdrop(g, new Rectangle(Point.Empty, e.ToolStrip.Size), cornerRadius: 0f);
        }

        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            var rect = new RectangleF(0.5f, 0.5f, e.ToolStrip.Width - 1f, e.ToolStrip.Height - 1f);
            using var borderPen = new Pen(Color.FromArgb(38, 255, 255, 255), 1f);
            g.DrawRectangle(borderPen, rect.X, rect.Y, rect.Width, rect.Height);
        }

        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e)
        {
            DrawSeparatorDirect(e.Graphics, new Rectangle(Point.Empty, e.Item.Size));
        }

        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
        {
            if (e.Item is not ToolStripMenuItem menuItem) return;
            var meta = menuItem.Tag as TrayItemMeta ?? new TrayItemMeta { Glyph = TrayGlyphKind.ControlCenter };
            DrawMenuItemDirect(
                e.Graphics,
                new Rectangle(Point.Empty, menuItem.Size),
                menuItem.Text ?? string.Empty,
                meta,
                selected: menuItem.Selected && menuItem.Enabled,
                checkedState: menuItem.Checked);
        }

        // 所有文字与图标已由 OnRenderMenuItemBackground 统一高精度绘制，阻止系统默认双绘
        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e) { }
        protected override void OnRenderItemImage(ToolStripItemImageRenderEventArgs e) { }
        protected override void OnRenderItemCheck(ToolStripItemImageRenderEventArgs e) { }

        public void DrawMenuBackdrop(Graphics g, Rectangle bounds, float cornerRadius)
        {
            using var bgBrush = new LinearGradientBrush(
                bounds,
                Color.FromArgb(255, 32, 41, 58),
                Color.FromArgb(255, 23, 29, 42),
                LinearGradientMode.Vertical);

            if (cornerRadius > 0.5f)
            {
                using var path = CreateRoundedRectPath(new RectangleF(bounds.X, bounds.Y, bounds.Width - 1f, bounds.Height - 1f), cornerRadius);
                g.FillPath(bgBrush, path);
                using var rimPen = new Pen(Color.FromArgb(42, 255, 255, 255), 1f);
                g.DrawPath(rimPen, path);
            }
            else
            {
                g.FillRectangle(bgBrush, bounds);
            }
        }

        public void DrawSeparatorDirect(Graphics g, Rectangle bounds)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            int y = bounds.Top + bounds.Height / 2;
            using var pen = new Pen(Color.FromArgb(24, 255, 255, 255), 1f);
            g.DrawLine(pen, bounds.Left + 12, y, bounds.Right - 12, y);
        }

        public void DrawMenuItemDirect(
            Graphics g,
            Rectangle bounds,
            string text,
            TrayItemMeta meta,
            bool selected,
            bool checkedState)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;

            // 1. 顶部品牌浅冰灰眉标
            if (meta.IsHeader)
            {
                var glyphRect = new RectangleF(bounds.Left + 11f, bounds.Top + (bounds.Height - 13f) * 0.5f, 13f, 13f);
                DrawGlyph(g, glyphRect, TrayGlyphKind.BrandSnowflake, Color.FromArgb(170, 178, 212, 255));

                var textRect = new Rectangle(bounds.Left + 30, bounds.Top, bounds.Width - 38, bounds.Height);
                TextRenderer.DrawText(
                    g,
                    text,
                    _headerFont,
                    textRect,
                    Color.FromArgb(165, 216, 228, 245),
                    TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis);
                return;
            }

            // 2. 悬停圆角胶囊（普通项柔和亮雾，退出项柔和暖珊瑚红）
            var pillRect = new RectangleF(bounds.Left + 2f, bounds.Top + 1.5f, bounds.Width - 4f, bounds.Height - 3f);
            if (selected)
            {
                using var pillPath = CreateRoundedRectPath(pillRect, 8.5f);
                Color fill = meta.IsDanger
                    ? Color.FromArgb(48, 238, 88, 102)
                    : Color.FromArgb(30, 255, 255, 255);
                Color rim = meta.IsDanger
                    ? Color.FromArgb(78, 255, 132, 144)
                    : Color.FromArgb(28, 255, 255, 255);

                using var fillBrush = new SolidBrush(fill);
                using var rimPen = new Pen(rim, 1f);
                g.FillPath(fillBrush, pillPath);
                g.DrawPath(rimPen, pillPath);
            }

            // 3. 左侧 16×16 定制抗锯齿圆角线性矢量图标
            Color iconColor = meta.IsDanger
                ? (selected ? Color.FromArgb(255, 255, 146, 156) : Color.FromArgb(215, 240, 132, 144))
                : meta.Glyph == TrayGlyphKind.ControlCenter
                    ? Color.FromArgb(255, 168, 216, 255)
                    : (selected ? Color.FromArgb(255, 245, 249, 255) : Color.FromArgb(205, 218, 232, 248));

            var iconRect = new RectangleF(bounds.Left + 12f, bounds.Top + (bounds.Height - 16f) * 0.5f, 16f, 16f);
            DrawGlyph(g, iconRect, meta.Glyph, iconColor);

            // 4. 中间清爽中文标签
            Color textColor = meta.IsDanger
                ? (selected ? Color.FromArgb(255, 255, 156, 165) : Color.FromArgb(230, 242, 168, 176))
                : meta.Glyph == TrayGlyphKind.ControlCenter
                    ? Color.FromArgb(255, 247, 250, 255)
                    : Color.FromArgb(240, 236, 242, 250);

            int rightReserve = meta.IsToggle ? 44 : (!string.IsNullOrEmpty(meta.ShortcutText) ? 74 : 14);
            var labelRect = new Rectangle(bounds.Left + 36, bounds.Top, Math.Max(40, bounds.Width - 36 - rightReserve), bounds.Height);
            Font fontToUse = meta.Glyph == TrayGlyphKind.ControlCenter ? _primaryFont : _regularFont;
            TextRenderer.DrawText(
                g,
                text,
                fontToUse,
                labelRect,
                textColor,
                TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis);

            // 5. 右侧快捷键轻徽章或 Apple/Fluent 圆润开关胶囊
            if (!string.IsNullOrEmpty(meta.ShortcutText))
            {
                var scRect = new Rectangle(bounds.Right - 72, bounds.Top, 62, bounds.Height);
                TextRenderer.DrawText(
                    g,
                    meta.ShortcutText,
                    _shortcutFont,
                    scRect,
                    Color.FromArgb(148, 212, 226, 244),
                    TextFormatFlags.VerticalCenter | TextFormatFlags.Right | TextFormatFlags.NoPrefix);
            }
            else if (meta.IsToggle)
            {
                DrawFluentTogglePill(g, bounds.Right - 38f, bounds.Top + (bounds.Height - 16f) * 0.5f, 28f, 16f, checkedState);
            }
        }

        private static void DrawFluentTogglePill(Graphics g, float x, float y, float w, float h, bool isOn)
        {
            var trackRect = new RectangleF(x, y, w, h);
            using var trackPath = CreateRoundedRectPath(trackRect, h * 0.5f);

            if (isOn)
            {
                using var onBrush = new LinearGradientBrush(
                    trackRect,
                    Color.FromArgb(255, 86, 178, 255),
                    Color.FromArgb(255, 134, 208, 255),
                    LinearGradientMode.Horizontal);
                g.FillPath(onBrush, trackPath);
            }
            else
            {
                using var offBrush = new SolidBrush(Color.FromArgb(38, 255, 255, 255));
                using var offPen = new Pen(Color.FromArgb(52, 255, 255, 255), 1f);
                g.FillPath(offBrush, trackPath);
                g.DrawPath(offPen, trackPath);
            }

            float knobD = h - 4f;
            float knobX = isOn ? (x + w - knobD - 2f) : (x + 2f);
            float knobY = y + 2f;
            using var knobBrush = new SolidBrush(isOn ? Color.White : Color.FromArgb(215, 224, 236, 250));
            g.FillEllipse(knobBrush, knobX, knobY, knobD, knobD);
        }

        /// <summary>16×16 抗锯齿圆角细线矢量图标（与 Web 控制台 1.55px 圆角线性图标风格 100% 统一）</summary>
        private static void DrawGlyph(Graphics g, RectangleF r, TrayGlyphKind kind, Color color)
        {
            float cx = r.X + r.Width * 0.5f;
            float cy = r.Y + r.Height * 0.5f;
            float u = r.Width / 16f;

            using var pen = new Pen(color, 1.5f * u)
            {
                StartCap = LineCap.Round,
                EndCap = LineCap.Round,
                LineJoin = LineJoin.Round,
            };

            switch (kind)
            {
                case TrayGlyphKind.BrandSnowflake:
                case TrayGlyphKind.ControlCenter:
                {
                    // 圆润六角雪花星辉图标
                    float arm = 5.6f * u;
                    for (int i = 0; i < 3; i++)
                    {
                        double rad = i * Math.PI / 3.0;
                        float dx = (float)Math.Cos(rad) * arm;
                        float dy = (float)Math.Sin(rad) * arm;
                        g.DrawLine(pen, cx - dx, cy - dy, cx + dx, cy + dy);
                    }
                    // 中心微暖亮圆点
                    using var coreBrush = new SolidBrush(color);
                    g.FillEllipse(coreBrush, cx - 1.5f * u, cy - 1.5f * u, 3.0f * u, 3.0f * u);
                    break;
                }
                case TrayGlyphKind.DockPillVisible:
                {
                    // 柔和眼睛/胶囊可见图标
                    using var path = new GraphicsPath();
                    path.AddBezier(
                        new PointF(r.X + 1.8f * u, cy),
                        new PointF(cx - 2.6f * u, cy - 4.4f * u),
                        new PointF(cx + 2.6f * u, cy - 4.4f * u),
                        new PointF(r.Right - 1.8f * u, cy));
                    path.AddBezier(
                        new PointF(r.Right - 1.8f * u, cy),
                        new PointF(cx + 2.6f * u, cy + 4.4f * u),
                        new PointF(cx - 2.6f * u, cy + 4.4f * u),
                        new PointF(r.X + 1.8f * u, cy));
                    g.DrawPath(pen, path);
                    g.DrawEllipse(pen, cx - 2.0f * u, cy - 2.0f * u, 4.0f * u, 4.0f * u);
                    break;
                }
                case TrayGlyphKind.DockPillHidden:
                {
                    // 柔和斜杠隐藏图标
                    g.DrawArc(pen, r.X + 2.2f * u, cy - 3.4f * u, 11.6f * u, 6.8f * u, 190, 160);
                    g.DrawLine(pen, r.X + 2.6f * u, r.Bottom - 2.6f * u, r.Right - 2.6f * u, r.Y + 2.6f * u);
                    break;
                }
                case TrayGlyphKind.AutoStart:
                {
                    // 简洁电源/自启动上扬箭头圆弧图标
                    g.DrawArc(pen, r.X + 2.5f * u, r.Y + 2.5f * u, 11f * u, 11f * u, -45, 270);
                    g.DrawLine(pen, cx, r.Y + 1.8f * u, cx, cy + 0.5f * u);
                    g.DrawLine(pen, cx - 2.2f * u, r.Y + 4.0f * u, cx, r.Y + 1.8f * u);
                    g.DrawLine(pen, cx + 2.2f * u, r.Y + 4.0f * u, cx, r.Y + 1.8f * u);
                    break;
                }
                case TrayGlyphKind.Exit:
                {
                    // 现代大厂克制登出/退出线性图标
                    using var door = new GraphicsPath();
                    door.AddLine(r.X + 6.5f * u, r.Y + 2.5f * u, r.X + 3.6f * u, r.Y + 2.5f * u);
                    door.AddArc(r.X + 2.2f * u, r.Y + 2.5f * u, 2.8f * u, 2.8f * u, 270, -90);
                    door.AddLine(r.X + 2.2f * u, r.Y + 3.9f * u, r.X + 2.2f * u, r.Bottom - 3.9f * u);
                    door.AddArc(r.X + 2.2f * u, r.Bottom - 5.3f * u, 2.8f * u, 2.8f * u, 180, -90);
                    door.AddLine(r.X + 3.6f * u, r.Bottom - 2.5f * u, r.X + 6.5f * u, r.Bottom - 2.5f * u);
                    g.DrawPath(pen, door);

                    g.DrawLine(pen, cx - 0.5f * u, cy, r.Right - 2.2f * u, cy);
                    g.DrawLine(pen, r.Right - 5.0f * u, cy - 2.7f * u, r.Right - 2.2f * u, cy);
                    g.DrawLine(pen, r.Right - 5.0f * u, cy + 2.7f * u, r.Right - 2.2f * u, cy);
                    break;
                }
            }
        }
    }

    private sealed class FluentFrostColorTable : ProfessionalColorTable
    {
        private static readonly Color Bg = Color.FromArgb(255, 27, 34, 48);
        public override Color ToolStripDropDownBackground => Bg;
        public override Color ImageMarginGradientBegin => Bg;
        public override Color ImageMarginGradientMiddle => Bg;
        public override Color ImageMarginGradientEnd => Bg;
        public override Color MenuBorder => Color.FromArgb(46, 255, 255, 255);
        public override Color MenuItemBorder => Color.Transparent;
        public override Color MenuItemSelected => Color.Transparent;
    }
}

internal static class TrayGraphicsPathExtensions
{
    public static void AddQuadLikeArcBottom(this GraphicsPath path, float cx, float halfW, float bottomY)
    {
        path.AddBezier(
            new PointF(cx + halfW, bottomY - 1.4f),
            new PointF(cx + halfW * 0.45f, bottomY + 0.6f),
            new PointF(cx - halfW * 0.45f, bottomY + 0.6f),
            new PointF(cx - halfW, bottomY - 1.4f));
    }
}
