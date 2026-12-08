import type { ObstacleRect } from '../types';

export interface MockIconItem {
  id: string;
  label: string;
  iconType: 'folder' | 'doc' | 'music' | 'gift' | 'image';
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MockWindowItem {
  id: string;
  title: string;
  kind: 'explorer' | 'notes' | 'calendar';
  x: number;
  y: number;
  width: number;
  height: number;
  closed: boolean;
  checkedItems?: boolean[];
}

/**
 * 浏览器预览模拟桌面图标 + 可关闭/可拖拽/可晃动的小屏软件与文件管理器窗口
 * - 包含「文件资源管理器」与「December 2026 迷你月历」（点击左上角红点或右上角 × 即可关闭窗口，实测顶部积雪整块坠落到底部雪堆！）
 * - 按住标题栏左右晃动可震落积雪与冰凌
 * - 在 Windows 原生 WebView2 透明伴侣宿主下自动隐藏，由真实 Windows 文件资源管理器与其他软件窗口接管
 */
export class MockDesktopIcons {
  private icons: MockIconItem[] = [];
  private windows: MockWindowItem[] = [];

  private draggingType: 'icon' | 'window' | null = null;
  private draggingId: string | null = null;
  private dragOffsetX = 0;
  private dragOffsetY = 0;

  private iconsEnabled = false;
  private windowsEnabled = true;

  private onWindowClosedCb?: (title: string) => void;

  constructor(width: number, height: number, iconsEnabled: boolean, windowsEnabled = true) {
    this.iconsEnabled = iconsEnabled;
    this.windowsEnabled = windowsEnabled;
    this.initDefaultLayout(width, height);
  }

  public setOnWindowClosed(cb: (title: string) => void): void {
    this.onWindowClosedCb = cb;
  }

  public initDefaultLayout(width: number, height: number): void {
    const startX = 34;
    const startY = 42;
    const gapY = 104;
    this.icons = [
      { id: 'mock-icon-1', label: '圣诞愿望.txt', iconType: 'doc', x: startX, y: startY, width: 74, height: 80 },
      { id: 'mock-icon-2', label: '冬夜相册', iconType: 'folder', x: startX, y: startY + gapY, width: 74, height: 80 },
      { id: 'mock-icon-3', label: '礼物清单.zip', iconType: 'gift', x: startX, y: startY + gapY * 2, width: 74, height: 80 },
      { id: 'mock-icon-4', label: '圣诞歌单.mp3', iconType: 'music', x: startX, y: startY + gapY * 3, width: 74, height: 80 },
    ];

    // 仅保留 1 个极简精致的暗青磨砂透明文件资源管理器小窗，停靠在左上偏空区域，绝不遮挡主圣诞树与蜿蜒金路！
    const w1 = Math.min(340, Math.max(268, width * 0.255));
    const h1 = Math.min(206, Math.max(176, height * 0.275));

    this.windows = [
      {
        id: 'mock-win-notes',
        title: '文件资源管理器',
        kind: 'explorer',
        x: Math.round(width * 0.068),
        y: Math.round(height * 0.145),
        width: Math.round(w1),
        height: Math.round(h1),
        closed: false,
      },
    ];
  }

  public reopenAllWindows(): number {
    let reopened = 0;
    for (const w of this.windows) {
      if (w.closed) {
        w.closed = false;
        reopened++;
      }
    }
    return reopened;
  }

  public getClosedWindowCount(): number {
    return this.windows.filter((w) => w.closed).length;
  }

  public setEnabled(iconsEnabled: boolean, windowsEnabled?: boolean): void {
    this.iconsEnabled = iconsEnabled;
    if (windowsEnabled !== undefined) {
      this.windowsEnabled = windowsEnabled;
    }
    if (!this.iconsEnabled && this.draggingType === 'icon') {
      this.draggingId = null;
      this.draggingType = null;
    }
    if (!this.windowsEnabled && this.draggingType === 'window') {
      this.draggingId = null;
      this.draggingType = null;
    }
  }

  public isEnabled(): boolean {
    return this.iconsEnabled || this.windowsEnabled;
  }

  public getObstacles(includeIcons = true, includeWindows = true): ObstacleRect[] {
    const out: ObstacleRect[] = [];
    if (includeIcons && this.iconsEnabled) {
      for (const item of this.icons) {
        out.push({
          id: item.id,
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
          kind: 'mock-icon',
          label: item.label,
        });
      }
    }
    if (includeWindows && this.windowsEnabled) {
      for (let i = 0; i < this.windows.length; i++) {
        const w = this.windows[i];
        if (w.closed) continue;
        out.push({
          id: w.id,
          x: w.x,
          y: w.y,
          width: w.width,
          height: w.height,
          kind: 'mock-window',
          label: w.title,
          zIndex: i,
        });
      }
    }
    return out;
  }

  public tryPointerDown(x: number, y: number): boolean {
    // 1. 优先判定模拟软件窗口（点红点或右上角 × 直接关闭窗口并触发积雪坠落！）
    if (this.windowsEnabled) {
      for (let i = this.windows.length - 1; i >= 0; i--) {
        const w = this.windows[i];
        if (w.closed) continue;
        if (x >= w.x && x <= w.x + w.width && y >= w.y && y <= w.y + w.height) {
          // 检测点击右上角 Windows × 关闭按钮
          const hitRightClose = x >= w.x + w.width - 34 && x <= w.x + w.width - 4 && y >= w.y + 4 && y <= w.y + 32;
          if (hitRightClose) {
            w.closed = true;
            this.onWindowClosedCb?.(w.title);
            return true;
          }

          // 置顶并开始拖动窗口
          this.windows.splice(i, 1);
          this.windows.push(w);

          this.draggingType = 'window';
          this.draggingId = w.id;
          this.dragOffsetX = x - w.x;
          this.dragOffsetY = y - w.y;
          return true;
        }
      }
    }

    // 2. 判定模拟桌面文件图标
    if (this.iconsEnabled) {
      for (let i = this.icons.length - 1; i >= 0; i--) {
        const it = this.icons[i];
        if (x >= it.x && x <= it.x + it.width && y >= it.y && y <= it.y + it.height) {
          this.draggingType = 'icon';
          this.draggingId = it.id;
          this.dragOffsetX = x - it.x;
          this.dragOffsetY = y - it.y;
          return true;
        }
      }
    }
    return false;
  }

  public tryPointerMove(x: number, y: number, viewportW: number, viewportH: number): boolean {
    if (!this.draggingId || !this.draggingType) return false;
    if (this.draggingType === 'window') {
      const w = this.windows.find((item) => item.id === this.draggingId);
      if (!w) return false;
      w.x = Math.max(8, Math.min(viewportW - w.width - 8, x - this.dragOffsetX));
      w.y = Math.max(24, Math.min(viewportH - w.height - 28, y - this.dragOffsetY));
      return true;
    }
    const it = this.icons.find((m) => m.id === this.draggingId);
    if (!it) return false;
    it.x = Math.max(8, Math.min(viewportW - it.width - 8, x - this.dragOffsetX));
    it.y = Math.max(8, Math.min(viewportH - it.height - 80, y - this.dragOffsetY));
    return true;
  }

  public tryPointerUp(): boolean {
    if (!this.draggingId) return false;
    this.draggingId = null;
    this.draggingType = null;
    return true;
  }

  public isDragging(): boolean {
    return this.draggingId !== null;
  }

  public render(ctx: CanvasRenderingContext2D): void {
    if (this.iconsEnabled) {
      ctx.save();
      for (const item of this.icons) {
        const isDrag = this.draggingType === 'icon' && item.id === this.draggingId;
        ctx.fillStyle = isDrag ? 'rgba(130, 195, 255, 0.28)' : 'rgba(255, 255, 255, 0.08)';
        ctx.strokeStyle = isDrag ? 'rgba(170, 220, 255, 0.72)' : 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 1;
        this.roundRect(ctx, item.x, item.y, item.width, item.height, 8);
        ctx.fill();
        ctx.stroke();

        const cx = item.x + item.width * 0.5;
        const cy = item.y + 30;
        this.drawIconGlyph(ctx, item.iconType, cx, cy);

        ctx.font = '11px "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
        ctx.fillText(item.label, cx + 1, item.y + 59, item.width - 6);
        ctx.fillStyle = 'rgba(250, 252, 255, 0.94)';
        ctx.fillText(item.label, cx, item.y + 58, item.width - 6);
      }
      ctx.restore();
    }

    if (this.windowsEnabled) {
      for (const w of this.windows) {
        if (!w.closed) {
          this.renderMockWindow(ctx, w);
        }
      }
    }
  }

  private renderMockWindow(ctx: CanvasRenderingContext2D, w: MockWindowItem): void {
    const isDragging = this.draggingType === 'window' && this.draggingId === w.id;
    ctx.save();

    ctx.shadowColor = 'rgba(4, 10, 18, 0.44)';
    ctx.shadowBlur = isDragging ? 26 : 18;
    ctx.shadowOffsetY = isDragging ? 12 : 8;

    // 精致暗青磨砂半透明 Windows 11 玻璃窗体，完美融入游戏原画光影
    ctx.fillStyle = 'rgba(13, 22, 31, 0.72)';
    this.roundRect(ctx, w.x, w.y, w.width, w.height, 12);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    ctx.strokeStyle = isDragging ? 'rgba(255, 220, 152, 0.65)' : 'rgba(210, 232, 245, 0.22)';
    ctx.lineWidth = 1.0;
    ctx.stroke();

    // 顶部标题栏
    ctx.fillStyle = 'rgba(22, 35, 48, 0.78)';
    ctx.beginPath();
    ctx.roundRect(w.x, w.y, w.width, 34, [12, 12, 0, 0]);
    ctx.fill();

    // 右上角极简 Windows 11 × 关闭按钮
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath();
    ctx.roundRect(w.x + w.width - 30, w.y + 8, 22, 18, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(235, 244, 252, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(w.x + w.width - 23, w.y + 13);
    ctx.lineTo(w.x + w.width - 15, w.y + 21);
    ctx.moveTo(w.x + w.width - 15, w.y + 13);
    ctx.lineTo(w.x + w.width - 23, w.y + 21);
    ctx.stroke();

    // 标题文字（左侧简洁 Windows 风格）
    ctx.fillStyle = 'rgba(238, 245, 252, 0.9)';
    ctx.font = '500 11.5px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const labelText = w.kind === 'explorer' ? `📁  ${w.title}（点 × 关闭落雪）` : `${w.title}`;
    ctx.fillText(labelText, w.x + 12, w.y + 18, w.width - 54);

    if (w.kind === 'explorer') {
      // 极简暗色磨砂文件资源管理器内容区
      const sideW = 78;
      ctx.fillStyle = 'rgba(9, 16, 24, 0.42)';
      ctx.beginPath();
      ctx.roundRect(w.x + 1, w.y + 35, sideW, w.height - 36, [0, 0, 0, 11]);
      ctx.fill();

      const navItems = ['桌面', '下载', '文档', '图片'];
      ctx.font = '11px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      navItems.forEach((n, idx) => {
        const ny = w.y + 56 + idx * 29;
        if (idx === 0) {
          ctx.fillStyle = 'rgba(255, 210, 128, 0.16)';
          ctx.beginPath();
          ctx.roundRect(w.x + 7, ny - 10, sideW - 14, 20, 5);
          ctx.fill();
        }
        ctx.fillStyle = idx === 0 ? '#fff4d8' : 'rgba(205, 220, 232, 0.72)';
        ctx.fillText(n, w.x + 16, ny);
      });

      // 地址栏条
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.beginPath();
      ctx.roundRect(w.x + sideW + 10, w.y + 42, w.width - sideW - 20, 20, 5);
      ctx.fill();
      ctx.fillStyle = 'rgba(205, 222, 236, 0.72)';
      ctx.font = '10.5px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillText('此电脑 > 桌面 > 冬夜壁纸', w.x + sideW + 18, w.y + 52, w.width - sideW - 36);

      // 紧凑优雅的文件图标卡片（仅展示 4 项，留足呼吸空间）
      const items: Array<{ name: string; type: MockIconItem['iconType'] }> = [
        { name: '原画壁纸', type: 'folder' },
        { name: '雪夜歌单', type: 'music' },
        { name: '愿望.txt', type: 'doc' },
        { name: '雪景.png', type: 'image' },
      ];
      const gridLeft = w.x + sideW + 12;
      const colW = (w.width - sideW - 24) / 2;
      items.forEach((it, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = gridLeft + (col + 0.5) * colW;
        const cy = w.y + 94 + row * 64;
        if (cy > w.y + w.height - 20) return;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(0.76, 0.76);
        this.drawIconGlyph(ctx, it.type, 0, 0);
        ctx.restore();
        ctx.fillStyle = 'rgba(235, 244, 252, 0.86)';
        ctx.font = '10.5px "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(it.name, cx, cy + 21, colW - 8);
      });
    } else {
      // December 2026 迷你月历窗
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#f5f7fa';
      ctx.font = '600 14px "Segoe UI", sans-serif';
      ctx.fillText('December 2026', w.x + 18, w.y + 48);

      const cols = 7;
      const cellW = (w.width - 28) / cols;
      const startX = w.x + 14;
      const headerY = w.y + 72;
      const weekHeaders = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
      ctx.font = '600 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(180, 192, 210, 0.65)';
      weekHeaders.forEach((d, c) => {
        ctx.fillText(d, startX + (c + 0.5) * cellW, headerY);
      });

      ctx.font = '11px "Segoe UI", sans-serif';
      for (let day = 1; day <= 31; day++) {
        const slot = day + 1;
        const c = slot % 7;
        const r = Math.floor(slot / 7);
        const cx = startX + (c + 0.5) * cellW;
        const cy = headerY + 20 + r * 24;
        if (cy > w.y + w.height - 16) break;
        if (day === 25) {
          ctx.fillStyle = '#e63946';
          ctx.beginPath();
          ctx.arc(cx, cy + 5, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 11px "Segoe UI", sans-serif';
          ctx.fillText('25', cx, cy);
          ctx.font = '11px "Segoe UI", sans-serif';
        } else {
          ctx.fillStyle = 'rgba(232, 238, 248, 0.88)';
          ctx.fillText(String(day), cx, cy);
        }
      }
    }

    ctx.restore();
  }

  private drawIconGlyph(ctx: CanvasRenderingContext2D, type: MockIconItem['iconType'], cx: number, cy: number): void {
    ctx.save();
    if (type === 'folder') {
      ctx.fillStyle = '#f6c453';
      this.roundRect(ctx, cx - 18, cy - 12, 16, 7, 2);
      ctx.fill();
      ctx.fillStyle = '#ffd978';
      this.roundRect(ctx, cx - 20, cy - 7, 40, 25, 4);
      ctx.fill();
    } else if (type === 'doc') {
      ctx.fillStyle = '#f2f7ff';
      this.roundRect(ctx, cx - 14, cy - 16, 28, 34, 4);
      ctx.fill();
      ctx.fillStyle = '#6da6e8';
      ctx.fillRect(cx - 9, cy - 7, 18, 2.6);
      ctx.fillRect(cx - 9, cy - 1, 14, 2.6);
      ctx.fillRect(cx - 9, cy + 5, 16, 2.6);
    } else if (type === 'gift') {
      ctx.fillStyle = '#d93848';
      this.roundRect(ctx, cx - 15, cy - 11, 30, 27, 4);
      ctx.fill();
      ctx.fillStyle = '#ffd257';
      ctx.fillRect(cx - 2.5, cy - 11, 5, 27);
      ctx.fillRect(cx - 15, cy - 1, 30, 5);
    } else if (type === 'music') {
      ctx.fillStyle = '#4e9af1';
      this.roundRect(ctx, cx - 15, cy - 15, 30, 30, 7);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx - 4, cy + 7);
      ctx.lineTo(cx - 4, cy - 6);
      ctx.lineTo(cx + 7, cy - 9);
      ctx.lineTo(cx + 7, cy + 4);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(cx - 6.5, cy + 7, 3.2, 0, Math.PI * 2);
      ctx.arc(cx + 4.5, cy + 4, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#3c6e9c';
      this.roundRect(ctx, cx - 16, cy - 13, 32, 26, 4);
      ctx.fill();
      ctx.fillStyle = '#a8e6cf';
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy + 9);
      ctx.lineTo(cx - 3, cy - 3);
      ctx.lineTo(cx + 3, cy + 4);
      ctx.lineTo(cx + 9, cy - 1);
      ctx.lineTo(cx + 13, cy + 9);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
