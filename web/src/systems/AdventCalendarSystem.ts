import type { SoundEngine } from '../audio/SoundEngine';
import { getLocalDateString, type AdventCalendarData, type ObstacleRect } from '../types';
import { drawOpticalGlow } from '../utils/OpticalLights';
import type { SnowHeightmap } from './SnowHeightmap';

/** 与 Deck the Desktop 实景一致的 5x5 错落门号排布（1~25） */
export const ADVENT_DOOR_ORDER = [
  15, 2, 7, 20, 11,
  13, 1, 18, 9, 22,
  4, 21, 25, 10, 16,
  19, 6, 23, 12, 3,
  14, 8, 24, 5, 17,
];

export type SurpriseKind = 'candy-cane' | 'bell' | 'sled' | 'reindeer' | 'gingerbread' | 'star-gift';

interface DroppedSurprise {
  id: string;
  door: number;
  kind: SurpriseKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  landed: boolean;
  life: number;
  maxLife: number;
}

export interface DoorClickResult {
  handled: boolean;
  status?: 'opened' | 'already-open' | 'locked';
  door?: number;
  surpriseKind?: SurpriseKind;
  specialCelebration?: boolean;
  message?: string;
}

/** 计算距离下一个圣诞节（12月25日）还有多少晚（Sleeps till Christmas） */
export function getSleepsUntilChristmas(now = new Date()): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let target = new Date(now.getFullYear(), 11, 25);
  if (today.getTime() > target.getTime()) {
    target = new Date(now.getFullYear() + 1, 11, 25);
  }
  const diffMs = target.getTime() - today.getTime();
  return Math.max(0, Math.round(diffMs / 86400000));
}

/**
 * 计算当前解锁到的最高门号（1~25）：
 * 复刻 Deck the Desktop 规则：
 * - 从挂上日历当天起，每天多解锁 1 扇门（第 1 天解锁 1 号门）
 * - 进入 12 月后，自动解锁 1 号至当日日期（最多 25 号门）
 * - 开启 previewUnlockAll 体验模式时立即解锁全部 25 扇门
 */
export function getMaxUnlockedDoor(data: AdventCalendarData, now = new Date()): number {
  if (data.previewUnlockAll) return 25;

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let fromDecember = 0;
  if (now.getMonth() === 11) {
    fromDecember = Math.min(25, now.getDate());
  }

  let fromHungDays = 1;
  if (data.hungAtDate) {
    const parts = data.hungAtDate.split('-').map(Number);
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
      const hungDate = new Date(parts[0], parts[1] - 1, parts[2]);
      const days = Math.floor((today.getTime() - hungDate.getTime()) / 86400000) + 1;
      fromHungDays = Math.max(1, Math.min(25, days));
    }
  }

  return Math.max(1, Math.min(25, Math.max(fromDecember, fromHungDays)));
}

function getSurpriseForDoor(door: number): SurpriseKind {
  if (door === 24) return 'sled';
  if (door === 25) return 'reindeer';
  const pool: SurpriseKind[] = ['candy-cane', 'bell', 'sled', 'reindeer', 'gingerbread', 'star-gift'];
  return pool[(door - 1) % pool.length];
}

function getSurpriseLabel(kind: SurpriseKind): string {
  switch (kind) {
    case 'candy-cane':
      return '圣诞拐杖糖 🍬';
    case 'bell':
      return '金色圣诞铃铛 🔔';
    case 'sled':
      return '复古红雪橇 🛷';
    case 'reindeer':
      return '跃雪小驯鹿 🦌';
    case 'gingerbread':
      return '暖香姜饼人 🍪';
    default:
      return '星光礼物盒 🎁';
  }
}

/**
 * 25 天木屋圣诞倒数日历（复刻 Deck the Desktop · Countdown Calendar）
 * - 雪顶木屋造型 + 红丝带挂环 + 5x5 共 25 扇编号木窗门
 * - 可自由拖拽挂在桌面或窗口旁，右键即可收起（已打开的门永久保留记忆）
 * - 每日开启一扇新门，从门后掉出拐杖糖、铃铛、雪橇、驯鹿等物理实体惊喜落进雪地；
 *   平安夜（24号）与圣诞节（25号）触发驯鹿雪橇 + 金色烟花特别庆典！
 */
export class AdventCalendarSystem {
  private readonly calWidth = 148;
  private readonly calHeight = 178;

  private width = 1280;
  private height = 720;
  private data: AdventCalendarData;

  private dragging = false;
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private rattleDoor: number | null = null;
  private rattleTimer = 0;
  private hoveredDoor: number | null = null;

  private surprises: DroppedSurprise[] = [];

  constructor(width: number, height: number, initial: AdventCalendarData) {
    this.resize(width, height);
    this.data = { ...initial, openedDoors: [...initial.openedDoors] };
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
  }

  public load(data: AdventCalendarData): void {
    this.data = { ...data, openedDoors: [...data.openedDoors] };
  }

  public serialize(): AdventCalendarData {
    return { ...this.data, openedDoors: [...this.data.openedDoors] };
  }

  public getData(): AdventCalendarData {
    return this.data;
  }

  public setPlaced(placed: boolean): void {
    this.data.placed = placed;
    if (placed && !this.data.hungAtDate) {
      this.data.hungAtDate = getLocalDateString();
    }
  }

  public setPreviewUnlockAll(enabled: boolean): void {
    this.data.previewUnlockAll = enabled;
  }

  public resetOpenedDoors(): void {
    this.data.openedDoors = [];
    this.surprises = [];
  }

  public getDroppedSurpriseCount(): number {
    return this.surprises.length;
  }

  /** 解析日历当前的左上角屏幕坐标（若吸附窗口则跟随窗口移动） */
  public getRect(obstacles: ObstacleRect[]): { x: number; y: number; width: number; height: number } {
    let x = this.data.xRatio * this.width - this.calWidth * 0.5;
    let y = this.data.yRatio * this.height - this.calHeight * 0.5;

    if (this.data.obstacleId) {
      const obs = obstacles.find((o) => o.id === this.data.obstacleId);
      if (obs) {
        x = obs.x + (this.data.offsetX ?? -this.calWidth - 18);
        y = obs.y + (this.data.offsetY ?? 12);
      }
    }

    x = Math.max(12, Math.min(this.width - this.calWidth - 12, x));
    y = Math.max(24, Math.min(this.height - this.calHeight - 40, y));
    return { x, y, width: this.calWidth, height: this.calHeight };
  }

  public hitTestBody(px: number, py: number, obstacles: ObstacleRect[]): boolean {
    if (!this.data.placed) return false;
    const r = this.getRect(obstacles);
    return px >= r.x && px <= r.x + r.width && py >= r.y && py <= r.y + r.height;
  }

  private getDoorRect(
    doorIndex: number,
    calRect: { x: number; y: number; width: number; height: number }
  ): { x: number; y: number; w: number; h: number } {
    const col = doorIndex % 5;
    const row = Math.floor(doorIndex / 5);
    const gridX = calRect.x + 14;
    const gridY = calRect.y + 44;
    const cellW = 24;
    const cellH = 24;
    return {
      x: gridX + col * cellW,
      y: gridY + row * cellH,
      w: cellW - 3,
      h: cellH - 3,
    };
  }

  private hitTestDoor(px: number, py: number, obstacles: ObstacleRect[]): { door: number; cx: number; cy: number } | null {
    if (!this.data.placed) return null;
    const calRect = this.getRect(obstacles);
    for (let i = 0; i < ADVENT_DOOR_ORDER.length; i++) {
      const dr = this.getDoorRect(i, calRect);
      if (px >= dr.x && px <= dr.x + dr.w && py >= dr.y && py <= dr.y + dr.h) {
        return { door: ADVENT_DOOR_ORDER[i], cx: dr.x + dr.w * 0.5, cy: dr.y + dr.h * 0.5 };
      }
    }
    return null;
  }

  public updateHover(px: number, py: number, obstacles: ObstacleRect[]): void {
    const hit = this.hitTestDoor(px, py, obstacles);
    this.hoveredDoor = hit ? hit.door : null;
  }

  /** 开始拖拽移动整个日历（仅在装扮态或点击木屋屋顶/空白边框时拖动） */
  public tryBeginDrag(px: number, py: number, obstacles: ObstacleRect[], forceBodyDrag: boolean): boolean {
    if (!this.data.placed) return false;
    const r = this.getRect(obstacles);
    if (px < r.x || px > r.x + r.width || py < r.y || py > r.y + r.height) return false;

    const isRoofArea = py <= r.y + 42;
    if (!forceBodyDrag && !isRoofArea) {
      return false;
    }

    this.dragging = true;
    this.dragOffsetX = px - r.x;
    this.dragOffsetY = py - r.y;
    // 拖拽开始先解除窗口绑定，松手后再判定是否吸附
    this.data.obstacleId = undefined;
    return true;
  }

  public tryMoveDrag(px: number, py: number): boolean {
    if (!this.dragging) return false;
    const nextX = Math.max(12, Math.min(this.width - this.calWidth - 12, px - this.dragOffsetX));
    const nextY = Math.max(24, Math.min(this.height - this.calHeight - 40, py - this.dragOffsetY));
    this.data.xRatio = (nextX + this.calWidth * 0.5) / this.width;
    this.data.yRatio = (nextY + this.calHeight * 0.5) / this.height;
    return true;
  }

  /** 获取日历当前坐标快照（供右键「拖拽移动」记录与 Esc 取消还原） */
  public getPositionSnapshot(): {
    xRatio: number;
    yRatio: number;
    obstacleId?: string;
    offsetX?: number;
    offsetY?: number;
  } {
    return {
      xRatio: this.data.xRatio,
      yRatio: this.data.yRatio,
      obstacleId: this.data.obstacleId,
      offsetX: this.data.offsetX,
      offsetY: this.data.offsetY,
    };
  }

  /** 右键「拖拽移动」实时居中跟随光标 */
  public setCenterPosition(px: number, py: number): void {
    this.data.obstacleId = undefined;
    const nextX = Math.max(12, Math.min(this.width - this.calWidth - 12, px - this.calWidth * 0.5));
    const nextY = Math.max(24, Math.min(this.height - this.calHeight - 40, py - this.calHeight * 0.5));
    this.data.xRatio = (nextX + this.calWidth * 0.5) / this.width;
    this.data.yRatio = (nextY + this.calHeight * 0.5) / this.height;
  }

  /** 确认落地安放（尝试附着跟随附近软件窗口） */
  public commitPosition(obstacles: ObstacleRect[]): void {
    const r = this.getRect([]);
    const cx = r.x + r.width * 0.5;
    const cy = r.y + r.height * 0.5;
    for (const obs of obstacles) {
      if (obs.kind !== 'window' && obs.kind !== 'mock-window') continue;
      if (
        cx >= obs.x - 40 &&
        cx <= obs.x + obs.width + 40 &&
        cy >= obs.y - 30 &&
        cy <= obs.y + obs.height + 30
      ) {
        this.data.obstacleId = obs.id;
        this.data.offsetX = r.x - obs.x;
        this.data.offsetY = r.y - obs.y;
        return;
      }
    }
    this.data.obstacleId = undefined;
  }

  /** Esc/右键取消拖拽时无损还原日历原坐标 */
  public restorePositionSnapshot(snap: {
    xRatio: number;
    yRatio: number;
    obstacleId?: string;
    offsetX?: number;
    offsetY?: number;
  }): void {
    this.data.xRatio = snap.xRatio;
    this.data.yRatio = snap.yRatio;
    this.data.obstacleId = snap.obstacleId;
    this.data.offsetX = snap.offsetX;
    this.data.offsetY = snap.offsetY;
  }

  public tryEndDrag(obstacles: ObstacleRect[]): boolean {
    if (!this.dragging) return false;
    this.dragging = false;
    const r = this.getRect([]);
    const cx = r.x + r.width * 0.5;
    const cy = r.y + r.height * 0.5;

    // 若拖放至某个软件窗口内部或紧邻外侧，自动附着跟随该窗口
    for (const obs of obstacles) {
      if (obs.kind !== 'window' && obs.kind !== 'mock-window') continue;
      if (
        cx >= obs.x - 40 &&
        cx <= obs.x + obs.width + 40 &&
        cy >= obs.y - 30 &&
        cy <= obs.y + obs.height + 30
      ) {
        this.data.obstacleId = obs.id;
        this.data.offsetX = r.x - obs.x;
        this.data.offsetY = r.y - obs.y;
        break;
      }
    }
    return true;
  }

  public isDragging(): boolean {
    return this.dragging;
  }

  /** 右键点击日历收起（已打开的门会被记住） */
  public tryRightClickTakeDown(px: number, py: number, obstacles: ObstacleRect[], sound: SoundEngine): boolean {
    if (!this.hitTestBody(px, py, obstacles)) return false;
    this.data.placed = false;
    sound.playToggleClick();
    return true;
  }

  /** 点击某扇日历门：解锁则开门掉落惊喜，未解锁则轻晃提示剩余天数 */
  public tryClickDoor(
    px: number,
    py: number,
    obstacles: ObstacleRect[],
    sound: SoundEngine,
    now = new Date()
  ): DoorClickResult {
    const hit = this.hitTestDoor(px, py, obstacles);
    if (!hit) return { handled: false };

    const { door, cx, cy } = hit;
    const maxUnlocked = getMaxUnlockedDoor(this.data, now);
    const sleeps = getSleepsUntilChristmas(now);

    if (door > maxUnlocked) {
      this.rattleDoor = door;
      this.rattleTimer = 0.42;
      sound.playToggleClick();
      const waitDays = door - maxUnlocked;
      return {
        handled: true,
        status: 'locked',
        door,
        message: `🌙 距离圣诞节还有 ${sleeps} 晚 · 第 ${door} 号门还需再等 ${waitDays} 天开启（可在倒数日历面板开启体验解锁）`,
      };
    }

    const kind = getSurpriseForDoor(door);
    const alreadyOpen = this.data.openedDoors.includes(door);
    if (!alreadyOpen) {
      this.data.openedDoors.push(door);
      this.data.openedDoors.sort((a, b) => a - b);
    }

    // 掉落物理实体惊喜进入雪地！
    this.spawnSurprise(door, kind, cx, cy);
    sound.playGiftChime();

    const special = door === 24 || door === 25;
    return {
      handled: true,
      status: alreadyOpen ? 'already-open' : 'opened',
      door,
      surpriseKind: kind,
      specialCelebration: special,
      message: special
        ? door === 25
          ? '🎄 圣诞快乐！第 25 号门特别惊喜：驯鹿雪橇与璀璨烟花降临桌面！'
          : '✨ 平安夜快乐！第 24 号门特别惊喜：圣诞雪橇与雪橇铃声启程！'
        : `🎁 打开了第 ${door} 号门，掉出了 ${getSurpriseLabel(kind)}！`,
    };
  }

  private spawnSurprise(door: number, kind: SurpriseKind, x: number, y: number): void {
    if (this.surprises.length >= 20) {
      this.surprises.shift();
    }
    this.surprises.push({
      id: `surp-${Date.now()}-${Math.random()}`,
      door,
      kind,
      x,
      y,
      vx: (Math.random() - 0.5) * 140,
      vy: -(110 + Math.random() * 80),
      angle: 0,
      spin: (Math.random() - 0.5) * 7,
      landed: false,
      life: 0,
      maxLife: 18,
    });
  }

  public update(dt: number, heightmap: SnowHeightmap): void {
    if (this.rattleTimer > 0) {
      this.rattleTimer = Math.max(0, this.rattleTimer - dt);
      if (this.rattleTimer === 0) this.rattleDoor = null;
    }

    for (let i = this.surprises.length - 1; i >= 0; i--) {
      const s = this.surprises[i];
      s.life += dt;
      if (!s.landed) {
        s.vy += 420 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.angle += s.spin * dt;

        const groundY = heightmap.getSurfaceY(s.x) - 10;
        if (s.y >= groundY) {
          s.y = groundY;
          if (Math.abs(s.vy) > 75) {
            s.vy = -s.vy * 0.34;
            s.vx *= 0.65;
            s.spin *= 0.5;
          } else {
            s.vy = 0;
            s.vx = 0;
            s.angle *= 0.25;
            s.landed = true;
          }
        }
      }
      if (s.life >= s.maxLife) {
        this.surprises.splice(i, 1);
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D, timeSec: number, obstacles: ObstacleRect[], editMode: boolean): void {
    // 1. 始终绘制已掉入雪地的惊喜小物件
    for (const s of this.surprises) {
      this.drawSurprise(ctx, s);
    }

    if (!this.data.placed) return;

    const r = this.getRect(obstacles);
    const maxUnlocked = getMaxUnlockedDoor(this.data);
    const cx = r.x + r.width * 0.5;

    ctx.save();

    // 柔和阴影
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;

    // 2. 顶部复古拉丝黄铜挂环 + 深酒红丝绒挂带
    ctx.strokeStyle = '#6c101b';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.ellipse(cx, r.y + 4, 6.5, 10, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#c89a4a';
    ctx.beginPath();
    ctx.arc(cx, r.y - 5.5, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // 3. 德式半木结构（Fachwerk）旧胡桃木框 + 细腻木纹主体（呼应样例一中世纪老城建筑！）
    const bodyGrad = ctx.createLinearGradient(r.x, r.y + 32, r.x + r.width, r.y + r.height);
    bodyGrad.addColorStop(0, '#4c2c19');
    bodyGrad.addColorStop(0.52, '#3a2112');
    bodyGrad.addColorStop(1, '#26140a');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.roundRect(r.x + 6, r.y + 34, r.width - 12, r.height - 38, 6);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // 细腻实木垂直拼板暗缝
    ctx.strokeStyle = 'rgba(16, 8, 4, 0.28)';
    ctx.lineWidth = 0.8;
    for (let lx = r.x + 24; lx < r.x + r.width - 16; lx += 22) {
      ctx.beginPath();
      ctx.moveTo(lx, r.y + 38);
      ctx.lineTo(lx, r.y + r.height - 6);
      ctx.stroke();
    }

    // 复古做旧黄铜细边框
    ctx.strokeStyle = 'rgba(186, 142, 74, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(r.x + 6, r.y + 34, r.width - 12, r.height - 38, 6);
    ctx.stroke();

    // 4. 德式半木山墙（暖米灰抹灰底 + 交叉暗橡木桁架梁）
    const gableGrad = ctx.createLinearGradient(r.x, r.y + 8, r.x + r.width, r.y + 38);
    gableGrad.addColorStop(0, '#8d7a66');
    gableGrad.addColorStop(0.55, '#a88c6c');
    gableGrad.addColorStop(1, '#7c6248');
    ctx.fillStyle = gableGrad;
    ctx.beginPath();
    ctx.moveTo(cx, r.y + 8);
    ctx.lineTo(r.x + 2, r.y + 38);
    ctx.lineTo(r.x + r.width - 2, r.y + 38);
    ctx.closePath();
    ctx.fill();

    // 山墙半木结构斜撑木梁
    ctx.strokeStyle = '#2d190e';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(r.x + 12, r.y + 37);
    ctx.lineTo(cx, r.y + 12);
    ctx.lineTo(r.x + r.width - 12, r.y + 37);
    ctx.moveTo(cx - 24, r.y + 27);
    ctx.lineTo(cx + 24, r.y + 27);
    ctx.moveTo(cx - 22, r.y + 37);
    ctx.lineTo(cx - 10, r.y + 27);
    ctx.moveTo(cx + 22, r.y + 37);
    ctx.lineTo(cx + 10, r.y + 27);
    ctx.stroke();

    // 屋顶蓬松冬夜实景积雪冠（左夜空冷紫灰、右微暖奶油高光，柔和融入深蓝夜空！）
    const roofGrad = ctx.createLinearGradient(r.x, r.y + 6, r.x + r.width, r.y + 38);
    roofGrad.addColorStop(0, '#9aa4bc');
    roofGrad.addColorStop(0.48, '#ced4e0');
    roofGrad.addColorStop(0.84, '#ece0cf');
    roofGrad.addColorStop(1, '#f7e6cb');
    ctx.fillStyle = roofGrad;
    ctx.beginPath();
    ctx.moveTo(cx, r.y + 5);
    ctx.lineTo(r.x - 4, r.y + 36);
    ctx.quadraticCurveTo(r.x + 6, r.y + 43, r.x + 14, r.y + 37);
    ctx.lineTo(cx, r.y + 18);
    ctx.lineTo(r.x + r.width - 14, r.y + 37);
    ctx.quadraticCurveTo(r.x + r.width - 6, r.y + 43, r.x + r.width + 4, r.y + 36);
    ctx.closePath();
    ctx.fill();
    // 檐底阴影线
    ctx.strokeStyle = 'rgba(26, 28, 44, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // 山墙深松针迷你花环 + 酒红丝绒结
    ctx.strokeStyle = '#143c22';
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.arc(cx, r.y + 27, 6.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#9e1424';
    ctx.beginPath();
    ctx.ellipse(cx - 2.6, r.y + 20.5, 3, 1.8, -0.3, 0, Math.PI * 2);
    ctx.ellipse(cx + 2.6, r.y + 20.5, 3, 1.8, 0.3, 0, Math.PI * 2);
    ctx.fill();

    // 5. 25 扇编号木门（5×5 网格）
    for (let i = 0; i < ADVENT_DOOR_ORDER.length; i++) {
      const doorNum = ADVENT_DOOR_ORDER[i];
      const dr = this.getDoorRect(i, r);
      const isOpened = this.data.openedDoors.includes(doorNum);
      const isUnlocked = doorNum <= maxUnlocked;
      const isHovered = this.hoveredDoor === doorNum;
      const isRattling = this.rattleDoor === doorNum && this.rattleTimer > 0;

      ctx.save();
      if (isRattling) {
        const shakeX = Math.sin(this.rattleTimer * 52) * 2.5;
        ctx.translate(shakeX, 0);
      }

      if (isOpened) {
        // 已打开：温暖壁炉琥珀光晕小窗格 + 掀开的暗木门扉
        const warmGrad = ctx.createRadialGradient(
          dr.x + dr.w * 0.5,
          dr.y + dr.h * 0.5,
          2,
          dr.x + dr.w * 0.5,
          dr.y + dr.h * 0.5,
          dr.w * 0.78
        );
        warmGrad.addColorStop(0, '#fff4cc');
        warmGrad.addColorStop(0.6, '#e69b3a');
        warmGrad.addColorStop(1, '#9e5316');
        ctx.fillStyle = warmGrad;
        ctx.beginPath();
        ctx.roundRect(dr.x, dr.y, dr.w, dr.h, 3);
        ctx.fill();
        drawOpticalGlow(ctx, dr.x + dr.w * 0.5, dr.y + dr.h * 0.5, dr.w * 0.85, '#ffc462', 0.42, false);

        // 敞开在左侧的窄门扉
        ctx.fillStyle = '#361c0e';
        ctx.fillRect(dr.x - 1, dr.y, 4, dr.h);

        // 星星微标
        ctx.fillStyle = '#fffef0';
        ctx.font = 'bold 10px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('★', dr.x + dr.w * 0.56, dr.y + dr.h * 0.52);
      } else {
        // 未打开：写实深酒红/深松绿复古木门
        const baseColor =
          doorNum === 25
            ? '#8c1624'
            : doorNum === 24
              ? '#184a2d'
              : (i + Math.floor(i / 5)) % 2 === 0
                ? '#163d26'
                : '#6e1b24';
        ctx.fillStyle = baseColor;
        ctx.beginPath();
        ctx.roundRect(dr.x, dr.y, dr.w, dr.h, 3);
        ctx.fill();

        // 已解锁待开：柔和金光呼吸边框提示可点开！
        if (isUnlocked) {
          const glowAlpha = 0.55 + 0.45 * Math.sin(timeSec * 3.8 + doorNum);
          ctx.strokeStyle = isHovered ? '#ffffff' : `rgba(255, 224, 128, ${glowAlpha})`;
          ctx.lineWidth = isHovered ? 1.8 : 1.3;
          ctx.stroke();
        } else {
          ctx.strokeStyle = 'rgba(220, 180, 120, 0.38)';
          ctx.lineWidth = 0.9;
          ctx.stroke();
        }

        // 门号数字
        ctx.fillStyle = isUnlocked ? '#fff4cc' : 'rgba(245, 232, 210, 0.72)';
        ctx.font = 'bold 10px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(doorNum), dr.x + dr.w * 0.5, dr.y + dr.h * 0.54);
      }
      ctx.restore();
    }

    // 底部刻字小铭牌
    ctx.fillStyle = 'rgba(255, 235, 195, 0.85)';
    ctx.font = '9px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`已开 ${this.data.openedDoors.length}/25 · 右键收起`, cx, r.y + r.height - 9);

    if (editMode) {
      ctx.strokeStyle = 'rgba(255, 218, 128, 0.78)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(r.x - 3, r.y - 2, r.width + 6, r.height + 4);
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  private drawSurprise(ctx: CanvasRenderingContext2D, s: DroppedSurprise): void {
    const fade = s.life > s.maxLife - 2.5 ? Math.max(0, (s.maxLife - s.life) / 2.5) : 1;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);

    if (s.kind === 'candy-cane') {
      ctx.strokeStyle = '#e63946';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 12);
      ctx.lineTo(0, -8);
      ctx.arc(6, -8, 6, Math.PI, 0, false);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (s.kind === 'bell') {
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(0, -3, 8, Math.PI, 0);
      ctx.lineTo(10, 8);
      ctx.lineTo(-10, 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#d62839';
      ctx.beginPath();
      ctx.ellipse(-4, -9, 5, 3, -0.3, 0, Math.PI * 2);
      ctx.ellipse(4, -9, 5, 3, 0.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.kind === 'sled') {
      ctx.strokeStyle = '#e6b84c';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-14, 9);
      ctx.lineTo(12, 9);
      ctx.quadraticCurveTo(18, 9, 17, 2);
      ctx.stroke();
      ctx.fillStyle = '#d62839';
      ctx.beginPath();
      ctx.roundRect(-13, -3, 24, 8, 3);
      ctx.fill();
    } else if (s.kind === 'reindeer') {
      ctx.fillStyle = '#8b5a2b';
      ctx.beginPath();
      ctx.ellipse(0, 2, 11, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(10, -5, 5, 0, Math.PI * 2);
      ctx.fill();
      // 红鼻子鲁道夫
      ctx.fillStyle = '#e63946';
      ctx.beginPath();
      ctx.arc(15, -5, 2.3, 0, Math.PI * 2);
      ctx.fill();
      // 鹿角
      ctx.strokeStyle = '#d4a359';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(9, -9);
      ctx.lineTo(7, -16);
      ctx.moveTo(11, -9);
      ctx.lineTo(14, -15);
      ctx.stroke();
    } else if (s.kind === 'gingerbread') {
      ctx.fillStyle = '#b9743c';
      ctx.beginPath();
      ctx.arc(0, -8, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(-6, -2, 12, 13, 4);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-2, -9, 1.2, 0, Math.PI * 2);
      ctx.arc(2, -9, 1.2, 0, Math.PI * 2);
      ctx.arc(0, 2, 1.5, 0, Math.PI * 2);
      ctx.arc(0, 6.5, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#e63946';
      ctx.beginPath();
      ctx.roundRect(-10, -9, 20, 18, 3);
      ctx.fill();
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(-2.5, -9, 5, 18);
      ctx.fillRect(-10, -2, 20, 4.5);
    }

    ctx.restore();
  }
}
