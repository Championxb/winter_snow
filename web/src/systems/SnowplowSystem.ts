import type { SoundEngine } from '../audio/SoundEngine';
import type { WallpaperSettings } from '../types';
import { getBrushedBrassPattern, getPackedSnowGrainPattern } from '../utils/MaterialTextures';
import { drawOpticalGlow, getSharedSceneLighting, getSoftFlakeSprite } from '../utils/OpticalLights';
import type { SnowHeightmap } from './SnowHeightmap';

interface PlowSprayParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
  isMist: boolean;
  isClump?: boolean;
  angle?: number;
  spin?: number;
  aspect?: number;
}

interface ExhaustPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
  seed: number;
}

export interface WheelDebugState {
  angleRad: number;
  radiusPx: number;
  speed: number;
  dir: 1 | -1;
}

/** 铲雪车实时世界坐标碰撞边界（供伙伴团与活雪人决定被推滑行或提前高跳越顶躲避） */
export interface PlowCollisionZone {
  active: boolean;
  x: number;
  y: number;
  dir: 1 | -1;
  speed: number;
  /** 本帧精确水平位移（带方向符号），供被推滑角色与铲斗零抖动丝滑同步 */
  deltaX: number;
  bladeFrontX: number;
  bladeBackX: number;
  bodyLeftX: number;
  bodyRightX: number;
  bodyTopY: number;
  bodyWidth: number;
}

/**
 * Q 萌童话圣诞迷你铲雪车（约原版 72% 精致缩小尺寸 + 可调行进速度 + 无滑移雪地圆轮胎）
 * - 圆润可爱的糖果红/奶油白复古迷你车身 + 蓬松雪白车顶积雪帽 + 车顶精致暖金小星星萌灯
 * - 圆溜溜发暖光的萌系大车灯（带可爱眨眼与暖粉小腮红）+ 车头迷你红丝带圣诞花环
 * - 暖琥珀弧形大驾驶窗内：圆脸微笑戴圣诞帽小司机 + 小方向盘
 * - 温润核桃木护栏后车斗：满载蓬松白雪堆 + 随车轻晃迷你圣诞树 + 蝴蝶结小礼盒
 * - Q 弹短萌防滑链大圆轮胎，严格按 Δθ = Δs / R 无滑移物理滚转 + 蓬松小云朵蒸汽尾迹
 * - 速度支持 settings.plowSpeed（50~180%，对应 0.5×~1.8×）与 setSpeedMultiplier 动态调节
 * - 暴露 getCollisionZone() 供圣诞伙伴与活雪人自由互动（推雪滑行 / 高跳越顶），顺畅行进不卡顿
 */
export class SnowplowSystem {
  /** 物理轮胎外半径（逻辑像素，缩小版 Q 萌圆轮胎），驱动 Δθ = Δs / R 无滑移滚转 */
  public static readonly WHEEL_RADIUS = 10.6;

  private static readonly MIN_SPEED_MULT = 0.5;
  private static readonly MAX_SPEED_MULT = 1.8;

  private static readonly REAR_WHEEL_X = -26;
  private static readonly FRONT_WHEEL_X = 22;
  private static readonly BODY_REAR_X = -45;
  private static readonly BODY_FRONT_X = 43;
  private static readonly BODY_TOP_HEIGHT = 56;
  private static readonly BLADE_INNER_X = 46;
  private static readonly BLADE_OFFSET_X = 52;
  private static readonly BLADE_TIP_X = 58;

  private width = 1280;
  private height = 720;

  private active = false;
  private x = -120;
  private y = 660;
  private dir: 1 | -1 = 1;
  private speed = 96;
  private currentSpeed = 0;
  private lastDeltaX = 0;
  private yInitialized = false;
  private speedMultiplier = 1.0;
  private manualSpeedOverride = false;
  private lastSettingsPlowSpeed: number | undefined = undefined;
  private boostTimer = 0;
  /** 严格无滑移物理滚转角（弧度），每帧增量 = curSpeed * dt / WHEEL_RADIUS */
  private wheelAngle = 0;
  private snowWave = 0;
  private frontSnowDepth = 0;
  private bladeLift = 0;
  private pitchAngle = 0;
  private hopY = 0;
  private hopVel = 0;
  private blinkTimer = 2.4;
  private blinkAmount = 0;
  private idleTimer = 0;
  private exhaustAccum = 0;
  private warnedSnowmen = new Set<string>();

  private sprays: PlowSprayParticle[] = [];
  private exhausts: ExhaustPuff[] = [];

  constructor(width: number, height: number) {
    this.resize(width, height);
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
  }

  public isActive(): boolean {
    return this.active;
  }

  public getPosition(): { x: number; y: number; dir: 1 | -1 } {
    return { x: this.x, y: this.y, dir: this.dir };
  }

  /** 动态调节铲雪车行进速度倍率（0.5 ~ 1.8，默认 1.0） */
  public setSpeedMultiplier(mult: number): void {
    if (typeof mult !== 'number' || !Number.isFinite(mult)) return;
    this.speedMultiplier = Math.max(
      SnowplowSystem.MIN_SPEED_MULT,
      Math.min(SnowplowSystem.MAX_SPEED_MULT, mult)
    );
    this.manualSpeedOverride = true;
  }

  public getSpeedMultiplier(): number {
    return this.speedMultiplier;
  }

  /** 返回铲雪车精确世界坐标碰撞边界（非活跃时返回 null） */
  public getCollisionZone(): PlowCollisionZone | null {
    if (!this.active) return null;
    const rearWorldX = this.x + this.dir * SnowplowSystem.BODY_REAR_X;
    const frontWorldX = this.x + this.dir * SnowplowSystem.BODY_FRONT_X;
    const bodyLeftX = Math.min(rearWorldX, frontWorldX);
    const bodyRightX = Math.max(rearWorldX, frontWorldX);
    return {
      active: true,
      x: this.x,
      y: this.y,
      dir: this.dir,
      speed: this.currentSpeed,
      deltaX: this.lastDeltaX,
      bladeFrontX: this.x + this.dir * SnowplowSystem.BLADE_TIP_X,
      bladeBackX: this.x + this.dir * SnowplowSystem.BLADE_INNER_X,
      bodyLeftX,
      bodyRightX,
      bodyTopY: this.y + this.hopY - SnowplowSystem.BODY_TOP_HEIGHT,
      bodyWidth: bodyRightX - bodyLeftX,
    };
  }

  /** 返回轮胎实时物理滚动状态，便于单测严格断言无滑移角速度 Δθ = Δs / R */
  public getWheelDebugState(): WheelDebugState {
    return {
      angleRad: this.wheelAngle,
      radiusPx: SnowplowSystem.WHEEL_RADIUS,
      speed: this.active ? this.currentSpeed : 0,
      dir: this.dir,
    };
  }

  /** 返回距离下一次定时自动铲雪的剩余秒数（供控制中心显示） */
  public getSecondsUntilNextPlow(intervalSec: number): number {
    if (this.active) return 0;
    return Math.max(0, Math.ceil(Math.max(10, intervalSec) - this.idleTimer));
  }

  /** 手动或自动召唤 Q 萌圣诞迷你铲雪车上场作业 */
  public summon(sound?: SoundEngine, preferredDir?: 1 | -1): void {
    if (this.active) {
      this.boostTimer = 1.8;
      this.hopVel = -148;
      this.blinkAmount = 1;
      sound?.playPlowHorn();
      return;
    }
    this.dir = preferredDir ?? (Math.random() > 0.5 ? 1 : -1);
    this.x = this.dir === 1 ? -96 : this.width + 96;
    this.active = true;
    this.currentSpeed = this.speed * this.speedMultiplier;
    this.lastDeltaX = 0;
    this.yInitialized = false;
    this.wheelAngle = 0;
    this.snowWave = 0;
    this.frontSnowDepth = 0;
    this.bladeLift = 0;
    this.pitchAngle = 0;
    this.hopY = 0;
    this.hopVel = 0;
    this.boostTimer = 0;
    this.idleTimer = 0;
    this.warnedSnowmen.clear();
    sound?.playPlowHorn();
  }

  public hitTest(px: number, py: number): boolean {
    if (!this.active) return false;
    return Math.abs(px - this.x) <= 62 && py >= this.y - 68 && py <= this.y + 14;
  }

  public onClick(sound: SoundEngine): void {
    if (!this.active) return;
    this.boostTimer = 1.9;
    this.hopVel = -162;
    this.blinkAmount = 1;
    sound.playPlowHorn();
  }

  private syncSpeedMultiplierFromSettings(settings: WallpaperSettings): void {
    const rawPlowSpeed = (settings as { plowSpeed?: number } | undefined)?.plowSpeed;
    if (typeof rawPlowSpeed === 'number' && Number.isFinite(rawPlowSpeed)) {
      const clampedPct = Math.max(50, Math.min(180, rawPlowSpeed));
      if (
        !this.manualSpeedOverride ||
        (this.lastSettingsPlowSpeed !== undefined && clampedPct !== this.lastSettingsPlowSpeed)
      ) {
        this.speedMultiplier = clampedPct / 100;
        this.manualSpeedOverride = false;
      }
      this.lastSettingsPlowSpeed = clampedPct;
    }
  }

  public update(
    dt: number,
    settings: WallpaperSettings,
    heightmap: SnowHeightmap,
    snowmenPositions: Array<{ id: string; x: number; radius: number }>,
    sound: SoundEngine
  ): void {
    this.syncSpeedMultiplierFromSettings(settings);

    // 1. 更新抛雪湿雪团块、碎雪与车尾蓬松小云朵蒸汽
    for (let i = this.sprays.length - 1; i >= 0; i--) {
      const p = this.sprays[i];
      p.life += dt;
      if (p.isMist) {
        p.vx *= Math.pow(0.28, dt);
        p.vy += 38 * dt;
        p.r += dt * 11.5;
      } else if (p.isClump) {
        p.vx *= Math.pow(0.76, dt);
        p.vy += 450 * dt;
        p.angle = (p.angle ?? 0) + (p.spin ?? 0) * dt;
      } else {
        p.vy += 305 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.life >= p.maxLife || p.y > this.height + 12) {
        this.sprays.splice(i, 1);
      }
    }
    for (let i = this.exhausts.length - 1; i >= 0; i--) {
      const e = this.exhausts[i];
      e.life += dt;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.r += dt * 6.8;
      if (e.life >= e.maxLife) {
        this.exhausts.splice(i, 1);
      }
    }

    // 2. 定时自动巡航铲雪
    if (!this.active) {
      this.currentSpeed = 0;
      this.lastDeltaX = 0;
      if (settings.autoPlow && settings.bottomSnowEnabled) {
        this.idleTimer += dt;
        const interval = Math.max(10, settings.plowIntervalSec || 35);
        const avgSnow = heightmap.getAverageDepth();
        if ((this.idleTimer >= interval && avgSnow >= 6.5) || avgSnow >= 24) {
          this.summon(sound);
        }
      }
      return;
    }

    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;

    // 3. 俏皮眨眼动画 & 点击开心 Q 弹跳跃弹簧
    this.blinkTimer -= safeDt;
    if (this.blinkTimer <= 0) {
      this.blinkAmount = 1;
      this.blinkTimer = 2.6 + Math.random() * 2.6;
    }
    if (this.blinkAmount > 0) {
      this.blinkAmount = Math.max(0, this.blinkAmount - safeDt * 5.2);
    }

    if (this.hopY < 0 || this.hopVel < 0) {
      this.hopVel += 640 * safeDt;
      this.hopY += this.hopVel * safeDt;
      if (this.hopY >= 0) {
        this.hopY = 0;
        this.hopVel = 0;
      }
    }

    // 4. 接近雪人时俏皮眨眼、轻柔鸣笛并用指数阻尼极其平缓地微降车速，彻底消除急刹/微顿引起的推滑卡顿
    let nearSnowman = false;
    for (const sm of snowmenPositions) {
      const dist = Math.abs(sm.x - this.x);
      if (dist < sm.radius + 46) {
        nearSnowman = true;
        if (!this.warnedSnowmen.has(sm.id)) {
          this.warnedSnowmen.add(sm.id);
          this.blinkAmount = 1;
          this.hopVel = -54;
          sound.playPlowHorn();
        }
        break;
      }
    }

    const targetLift = nearSnowman ? 0.24 : 0;
    const liftAlpha = 1 - Math.exp(-6.2 * safeDt);
    this.bladeLift += (targetLift - this.bladeLift) * liftAlpha;

    if (this.boostTimer > 0) {
      this.boostTimer = Math.max(0, this.boostTimer - safeDt);
    }

    // 5. 严格单调连续平滑物理推进 + 无滑移滚动运动学：Δθ = Δs / R（杜绝速度阶跃跳变）
    const speedMult = this.speedMultiplier;
    const targetBaseSpeed = nearSnowman ? 80 : this.speed;
    const targetSpeed = targetBaseSpeed * speedMult * (this.boostTimer > 0 ? 1.48 : 1.0);
    const speedSmoothRate = this.boostTimer > 0 ? 11.0 : 6.8;
    const speedAlpha = 1 - Math.exp(-speedSmoothRate * safeDt);
    if (this.currentSpeed <= 0) {
      this.currentSpeed = targetSpeed;
    } else {
      this.currentSpeed += (targetSpeed - this.currentSpeed) * speedAlpha;
    }

    const ds = this.currentSpeed * safeDt;
    const dx = this.dir * ds;
    this.lastDeltaX = dx;
    this.x += dx;
    this.wheelAngle += ds / SnowplowSystem.WHEEL_RADIUS;

    // 根据前后轮胎着地点雪面坡度平滑贴地微倾，纵坐标同步指数平滑过渡零抖动
    const groundBaseY = heightmap.getBaseY(this.x);
    const frontY = heightmap.getBaseY(this.x + this.dir * SnowplowSystem.FRONT_WHEEL_X);
    const backY = heightmap.getBaseY(this.x + this.dir * SnowplowSystem.REAR_WHEEL_X);
    const wheelBase = SnowplowSystem.FRONT_WHEEL_X - SnowplowSystem.REAR_WHEEL_X;
    const targetPitch = Math.max(-0.14, Math.min(0.14, Math.atan2(frontY - backY, wheelBase)));
    this.pitchAngle += (targetPitch - this.pitchAngle) * (1 - Math.exp(-8.5 * safeDt));
    const targetY = groundBaseY + 2.0 - this.bladeLift * 1.1;
    if (!this.yInitialized) {
      this.y = targetY;
      this.yInitialized = true;
    } else {
      this.y += (targetY - this.y) * (1 - Math.exp(-15 * safeDt));
    }

    // 6. 精准对齐迷你弧形雪铲刃口的粘滞切削 + 前后轮防滑链车辙压印（高速也保证零漏铲）
    const bladeX = this.x + this.dir * SnowplowSystem.BLADE_OFFSET_X;
    let cutAmount = 0;
    if (this.x > -76 && this.x < this.width + 76) {
      const dynamicBladeWidth = Math.max(38, ds + 18);
      cutAmount = heightmap.plowCut(bladeX, dynamicBladeWidth, this.dir, 2.0);
      const sampleFrontX = Math.max(0, Math.min(this.width, bladeX + this.dir * 12));
      this.frontSnowDepth += (heightmap.getDepthAt(sampleFrontX) - this.frontSnowDepth) * Math.min(1, dt * 12);

      const rearWheelX = this.x + this.dir * SnowplowSystem.REAR_WHEEL_X;
      const frontWheelX = this.x + this.dir * SnowplowSystem.FRONT_WHEEL_X;
      const trackSpan = Math.max(18, ds * 0.85 + 14);
      if (rearWheelX >= 0 && rearWheelX <= this.width) {
        heightmap.stampTireTracks(rearWheelX, trackSpan, 0.9);
      }
      if (frontWheelX >= 0 && frontWheelX <= this.width) {
        heightmap.stampTireTracks(frontWheelX, trackSpan * 0.92, 0.78);
      }
    } else {
      this.frontSnowDepth *= Math.max(0, 1 - dt * 6);
    }

    const targetWave = Math.min(24, cutAmount * 1.9 + Math.max(0, this.frontSnowDepth - 2.6) * 0.46);
    this.snowWave += (targetWave - this.snowWave) * Math.min(1, dt * 8.5);

    // 抛雪力度随铲雪车速度倍率动态增强
    const throwPower = 0.74 + 0.36 * speedMult + (this.boostTimer > 0 ? 0.25 : 0);
    if (cutAmount > 0.16 || this.snowWave > 1.8) {
      const spawnCount = Math.min(6, Math.max(2, Math.round(cutAmount * 0.48 * Math.sqrt(speedMult))));
      for (let k = 0; k < spawnCount; k++) {
        if (this.sprays.length > 220) break;
        const roll = Math.random();
        const isClump = roll < 0.44;
        const isMist = !isClump && roll > 0.75;
        this.sprays.push({
          x: bladeX + this.dir * (isClump ? 2 + Math.random() * 10 : 3 + Math.random() * 12),
          y: this.y - (isClump ? 6 + Math.random() * Math.min(18, 7 + this.snowWave * 0.62) : 8 + Math.random() * 13),
          vx:
            this.dir *
            (isClump ? 30 + Math.random() * 62 : isMist ? 18 + Math.random() * 34 : 42 + Math.random() * 78) *
            throwPower,
          vy:
            -(isClump ? 56 + Math.random() * 74 : isMist ? 28 + Math.random() * 32 : 72 + Math.random() * 78) *
            throwPower,
          r: isClump ? 2.4 + Math.random() * 2.8 : isMist ? 4.8 + Math.random() * 4.8 : 1.4 + Math.random() * 1.7,
          life: 0,
          maxLife: isClump ? 0.52 + Math.random() * 0.36 : isMist ? 0.54 + Math.random() * 0.34 : 0.42 + Math.random() * 0.36,
          isMist,
          isClump,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 9.5,
          aspect: 0.64 + Math.random() * 0.32,
        });
      }
    }

    // 7. 车尾小烟囱冒出 Q 萌蓬松小云朵蒸汽尾迹（随车速调整噗噗节奏）
    this.exhaustAccum += dt;
    const exhaustInterval = Math.max(0.09, 0.16 / Math.sqrt(speedMult));
    if (this.exhaustAccum >= exhaustInterval) {
      this.exhaustAccum = 0;
      if (this.exhausts.length < 36) {
        this.exhausts.push({
          x: this.x - this.dir * 48,
          y: this.y - 14.5 + this.hopY,
          vx: -this.dir * (16 + Math.random() * 12) * Math.sqrt(speedMult) + settings.windStrength * 0.14,
          vy: -(15 + Math.random() * 11),
          r: 3.6 + Math.random() * 1.7,
          life: 0,
          maxLife: 1.05 + Math.random() * 0.25,
          seed: Math.random() * Math.PI * 2,
        });
      }
    }

    if ((this.dir === 1 && this.x > this.width + 135) || (this.dir === -1 && this.x < -135)) {
      this.active = false;
      this.currentSpeed = 0;
      this.lastDeltaX = 0;
      this.idleTimer = 0;
    }
  }

  public render(ctx: CanvasRenderingContext2D, timeSec: number): void {
    const flakeSprite = getSoftFlakeSprite();
    const lighting = getSharedSceneLighting();
    const isWarmTown = lighting.mode === 'photoreal-warm-town';

    // 1. 蓬松小云朵蒸汽尾迹 + 翻飞湿雪团块与洁白粉雪
    ctx.save();
    for (const e of this.exhausts) {
      const progress = e.life / e.maxLife;
      const fade = Math.max(0, (1 - progress) * Math.min(1, progress * 5));
      const r = e.r;
      // 三团融合 Q 萌小云朵剪影
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.globalAlpha = 0.62 * fade;
      const cg = ctx.createRadialGradient(0, -r * 0.25, r * 0.15, 0, 0, r * 1.65);
      cg.addColorStop(0, 'rgba(255, 253, 250, 0.96)');
      cg.addColorStop(0.6, 'rgba(238, 245, 255, 0.65)');
      cg.addColorStop(1, 'rgba(216, 232, 250, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.arc(-r * 0.68, r * 0.16, r * 0.72, 0, Math.PI * 2);
      ctx.arc(r * 0.66, r * 0.12, r * 0.68, 0, Math.PI * 2);
      ctx.arc(Math.cos(e.seed) * r * 0.2, -r * 0.48, r * 0.66, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const p of this.sprays) {
      const fade = Math.max(0, 1 - p.life / p.maxLife);
      if (p.isMist) {
        const g = ctx.createRadialGradient(p.x, p.y, 0.8, p.x, p.y, p.r);
        g.addColorStop(0, `rgba(255, 255, 255, ${0.42 * fade})`);
        g.addColorStop(0.55, `rgba(226, 238, 252, ${0.18 * fade})`);
        g.addColorStop(1, 'rgba(195, 215, 240, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.isClump) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle ?? 0);
        ctx.globalAlpha = Math.min(1, fade * 1.45);
        const rx = p.r;
        const ry = p.r * (p.aspect ?? 0.74);
        const cg = ctx.createLinearGradient(0, -ry, 0, ry);
        cg.addColorStop(0, '#ffffff');
        cg.addColorStop(0.55, isWarmTown ? '#eef3fa' : '#e4f0fc');
        cg.addColorStop(1, isWarmTown ? '#a6bdd8' : '#96b4d6');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.moveTo(-rx, -ry * 0.25);
        ctx.lineTo(-rx * 0.4, -ry);
        ctx.lineTo(rx * 0.55, -ry * 0.85);
        ctx.lineTo(rx, ry * 0.15);
        ctx.lineTo(rx * 0.35, ry);
        ctx.lineTo(-rx * 0.65, ry * 0.82);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (flakeSprite) {
        ctx.globalAlpha = 0.9 * fade;
        const d = p.r * 2.2;
        ctx.drawImage(flakeSprite, p.x - d * 0.5, p.y - d * 0.5, d, d);
      } else {
        ctx.globalAlpha = 0.9 * fade;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    if (!this.active) return;

    this.renderCuteMiniSnowplow(ctx, timeSec, isWarmTown);
  }

  /**
   * 精绘「Q 萌缩小版童话圣诞迷你铲雪车」（约原尺寸 72%）：
   * 糖果红/奶油白双色圆润车身 + 洁白蓬松车顶积雪帽 + 暖金小星星车顶萌灯 + 微笑戴圣诞帽小司机
   * + 萌系眨眼圆大灯与车头红丝带花环 + 满载白雪/小圣诞树/礼盒后斗 + 无滑移 Q 弹防滑链大圆轮胎
   */
  private renderCuteMiniSnowplow(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    isWarmTown: boolean
  ): void {
    const R = SnowplowSystem.WHEEL_RADIUS;
    const rearX = SnowplowSystem.REAR_WHEEL_X;
    const frontX = SnowplowSystem.FRONT_WHEEL_X;
    const wheelCy = -R;

    // 随轮胎物理滚转驱动 Q 弹柔和悬挂微颠（轮子牢牢贴地零漂浮，车身活泼轻晃）
    const suspRear = Math.sin(this.wheelAngle * 1.8) * 0.95;
    const suspFront = Math.sin(this.wheelAngle * 1.8 + 1.35) * 0.95;
    const bodyBob = (suspRear + suspFront) * 0.55;
    const blinkScaleY = Math.max(0.16, 1 - Math.sin(this.blinkAmount * Math.PI) * 0.84);
    const brassPat = getBrushedBrassPattern(ctx);

    ctx.save();
    ctx.translate(this.x, this.y + this.hopY);
    ctx.scale(this.dir, 1);
    ctx.rotate(this.pitchAngle - this.bladeLift * 0.028);

    // 1. 柔和贴地底盘接触阴影
    const shadowGrad = ctx.createRadialGradient(-2, 2.0, 8, -2, 2.0, 62);
    shadowGrad.addColorStop(0, 'rgba(18, 28, 48, 0.56)');
    shadowGrad.addColorStop(0.62, 'rgba(24, 38, 62, 0.24)');
    shadowGrad.addColorStop(1, 'rgba(24, 38, 62, 0)');
    ctx.fillStyle = shadowGrad;
    ctx.beginPath();
    ctx.ellipse(-2, 2.0, 60, 7.6, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. 温暖大灯柔光束（与大灯眨眼同步柔闪）
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const headX = 39;
    const headY = -23.5 + bodyBob;
    const beamAlpha = 0.46 * (0.45 + 0.55 * blinkScaleY);
    const beam = ctx.createLinearGradient(headX, headY, headX + 165, headY + 14);
    beam.addColorStop(0, `rgba(255, 238, 178, ${beamAlpha})`);
    beam.addColorStop(0.35, `rgba(255, 214, 130, ${beamAlpha * 0.42})`);
    beam.addColorStop(0.72, `rgba(255, 196, 110, ${beamAlpha * 0.1})`);
    beam.addColorStop(1, 'rgba(255, 184, 98, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(headX, headY - 4);
    ctx.lineTo(headX + 168, headY - 26);
    ctx.lineTo(headX + 158, headY + 29);
    ctx.lineTo(headX, headY + 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 3. 车身整体（随悬挂轻快微颠）
    ctx.save();
    ctx.translate(0, bodyBob);

    // 3a. 车尾迷你圆润黄铜排气管
    ctx.save();
    const pipeGrad = ctx.createLinearGradient(-49, -17, -38, -11);
    pipeGrad.addColorStop(0, '#deb262');
    pipeGrad.addColorStop(0.55, '#9d6c30');
    pipeGrad.addColorStop(1, '#5a3816');
    ctx.fillStyle = pipeGrad;
    ctx.beginPath();
    ctx.roundRect(-48.5, -16, 10.5, 4.2, 2.1);
    ctx.fill();
    ctx.fillStyle = '#332014';
    ctx.beginPath();
    ctx.ellipse(-48, -13.9, 1.1, 1.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3b. 紧凑车底大梁 + Q 弹小螺旋弹簧
    ctx.fillStyle = '#2c2530';
    ctx.beginPath();
    ctx.roundRect(-41, -16.5, 78, 5.8, 2.6);
    ctx.fill();
    this.drawSuspensionSpring(ctx, rearX, -16.5, -11 - bodyBob * 0.35);
    this.drawSuspensionSpring(ctx, frontX, -16.5, -11 - bodyBob * 0.35);

    // 3c. 后车斗满载内容物（蓬松纯白雪堆 + 迷你覆雪圣诞树 + 蝴蝶结双礼盒）
    this.drawCargoBedContents(ctx, timeSec, isWarmTown);

    // 3d. 温润木质护栏后车斗外壳（核桃木栏杆 + 糖果红下裙 + 黄铜小铆钉）
    this.drawWoodenCargoBed(ctx, brassPat);

    // 3e. 圆润 Q 萌糖果红/奶油白复古迷你驾驶室与饱满小车头
    const bodyGrad = ctx.createLinearGradient(0, -50, 0, -11);
    bodyGrad.addColorStop(0.0, '#ff5260');
    bodyGrad.addColorStop(0.36, '#e12b3d');
    bodyGrad.addColorStop(0.76, '#b11b2a');
    bodyGrad.addColorStop(1.0, '#72101a');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(-12.5, -13.5);
    ctx.lineTo(-12.5, -39.5);
    ctx.quadraticCurveTo(-12.5, -49.5, -1.5, -49.5);
    ctx.lineTo(15.5, -49.5);
    ctx.quadraticCurveTo(25.5, -49.5, 27.5, -32.0);
    ctx.lineTo(35.0, -30.5);
    ctx.quadraticCurveTo(42.0, -29.0, 42.0, -19.0);
    ctx.quadraticCurveTo(42.0, -13.2, 35.5, -13.2);
    ctx.closePath();
    ctx.fill();

    // 奶油白复古双拼腰带饰面（糖果红 + 奶油白童话圣诞配色！）
    const creamGrad = ctx.createLinearGradient(-12, -28, 41, -21);
    creamGrad.addColorStop(0, '#fffaf0');
    creamGrad.addColorStop(0.55, '#f6e8d2');
    creamGrad.addColorStop(1, '#e8d4b4');
    ctx.fillStyle = creamGrad;
    ctx.beginPath();
    ctx.roundRect(-12, -27.2, 52.8, 5.2, [1.8, 2.8, 2.2, 1.8]);
    ctx.fill();
    // 细亮暖金腰线描边
    ctx.strokeStyle = '#e8ba5e';
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(-11.5, -27.2);
    ctx.lineTo(39.8, -27.2);
    ctx.moveTo(-11.5, -22.0);
    ctx.lineTo(40.2, -22.0);
    ctx.stroke();

    // 烤漆圆润顶面高光弧
    ctx.strokeStyle = 'rgba(255, 236, 224, 0.52)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-6, -47.5);
    ctx.lineTo(18, -47.5);
    ctx.moveTo(27.5, -30.0);
    ctx.quadraticCurveTo(35, -29.4, 39.5, -25.8);
    ctx.stroke();

    // 车门圆弧门缝与暖金小门把
    ctx.strokeStyle = 'rgba(92, 14, 22, 0.45)';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(19, -31);
    ctx.lineTo(19, -15);
    ctx.stroke();
    ctx.fillStyle = '#ffe08a';
    ctx.beginPath();
    ctx.roundRect(10.5, -29.4, 4.8, 1.9, 0.95);
    ctx.fill();

    // 奶油白与糖果红双层可爱弧形轮眉
    for (const wx of [rearX, frontX]) {
      ctx.beginPath();
      ctx.arc(wx, -11.5 - bodyBob * 0.3, R + 3.6, Math.PI * 1.06, Math.PI * 1.94);
      ctx.lineWidth = 3.8;
      ctx.strokeStyle = '#c42032';
      ctx.stroke();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = '#fff3dc';
      ctx.stroke();
    }

    // 3f. 暖意大弧形驾驶窗 + 圆脸微笑戴圣诞帽小司机 + 小方向盘
    const winGrad = ctx.createRadialGradient(8.5, -38.5, 1.5, 8.5, -38, 18);
    winGrad.addColorStop(0.0, '#fff9e4');
    winGrad.addColorStop(0.52, '#ffd074');
    winGrad.addColorStop(1.0, '#d87628');
    ctx.fillStyle = winGrad;
    ctx.beginPath();
    ctx.roundRect(-8.5, -45.5, 31.5, 16.0, [7.5, 9, 3.5, 3.5]);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(-8.5, -45.5, 31.5, 16.0, [7.5, 9, 3.5, 3.5]);
    ctx.clip();
    // 软垫座椅背
    ctx.fillStyle = 'rgba(104, 46, 22, 0.42)';
    ctx.beginPath();
    ctx.roundRect(-4.5, -36.5, 6.2, 9.5, 2.5);
    ctx.fill();
    // 小司机红棉袄圆肩
    ctx.fillStyle = '#c82636';
    ctx.beginPath();
    ctx.ellipse(6.2, -29.8, 6.8, 5.2, 0, Math.PI, 0);
    ctx.fill();
    // 小司机白绒衣领
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(6.4, -33.2, 4.6, 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
    // 圆溜溜可爱小脸蛋
    ctx.fillStyle = '#ffe0c6';
    ctx.beginPath();
    ctx.arc(7.0, -37.2, 4.7, 0, Math.PI * 2);
    ctx.fill();
    // 开心月牙笑眼 + 粉嫩小腮红 + 温暖小微笑
    ctx.strokeStyle = '#5a2818';
    ctx.lineWidth = 1.05;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(8.8, -37.7, 1.15, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(9.0, -36.1, 1.4, 0.15, Math.PI * 0.85);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 116, 122, 0.56)';
    ctx.beginPath();
    ctx.arc(8.1, -36.4, 1.25, 0, Math.PI * 2);
    ctx.fill();
    // 俏皮红白圣诞尖帽 + 蓬松白绒球
    ctx.fillStyle = '#d82436';
    ctx.beginPath();
    ctx.moveTo(2.4, -39.5);
    ctx.quadraticCurveTo(5.8, -46.0, 11.4, -39.8);
    ctx.quadraticCurveTo(6.6, -42.6, 2.4, -39.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(2.0, -40.7, 9.8, 2.3, 1.15);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(3.0, -43.0, 1.85, 0, Math.PI * 2);
    ctx.fill();
    // 迷你复古方向盘
    ctx.strokeStyle = '#63351a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(15.2, -30.0);
    ctx.lineTo(18.2, -35.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(18.4, -35.8, 1.35, 3.4, -0.35, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 奶油白细边 + 深红棕窗框 + 斜向清透玻璃反光
    ctx.strokeStyle = '#6e2022';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-8.5, -45.5, 31.5, 16.0, [7.5, 9, 3.5, 3.5]);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 250, 0.56)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-2.5, -44.0);
    ctx.lineTo(-6.2, -34.0);
    ctx.moveTo(2.2, -44.0);
    ctx.lineTo(-0.4, -37.8);
    ctx.stroke();

    // 3g. 蓬松雪白车顶积雪帽（纯白奶油立体雪枕，与 SnowTale 洁白雪层高度契合）
    const roofSnowGrad = ctx.createLinearGradient(0, -54.5, 0, -47);
    roofSnowGrad.addColorStop(0.0, '#ffffff');
    roofSnowGrad.addColorStop(0.62, '#eef6fe');
    roofSnowGrad.addColorStop(1.0, '#c6dcf4');
    ctx.fillStyle = roofSnowGrad;
    ctx.beginPath();
    ctx.moveTo(-11.5, -48.6);
    ctx.quadraticCurveTo(-7.5, -54.8, 1.5, -53.6);
    ctx.quadraticCurveTo(10.5, -55.4, 21.2, -50.6);
    ctx.quadraticCurveTo(23.8, -48.2, 19.5, -47.6);
    ctx.quadraticCurveTo(13.0, -46.8, 8.0, -47.8);
    ctx.quadraticCurveTo(1.0, -46.8, -8.5, -47.8);
    ctx.quadraticCurveTo(-13.2, -47.6, -11.5, -48.6);
    ctx.closePath();
    ctx.fill();
    // 顶部纯净雪绒高光点
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.beginPath();
    ctx.ellipse(-2.5, -51.5, 4.5, 1.6, -0.1, 0, Math.PI * 2);
    ctx.ellipse(10.5, -51.8, 4.2, 1.5, 0.12, 0, Math.PI * 2);
    ctx.fill();

    // 3h. 车顶精致暖金小星星萌灯（温柔脉冲微光 + 立体五角星灯罩）
    const starPulse = 0.65 + 0.35 * Math.pow(0.5 + 0.5 * Math.sin(timeSec * 5.2), 2);
    const starTilt = Math.sin(timeSec * 3.8 + this.wheelAngle * 0.4) * 0.12;
    ctx.fillStyle = '#cf983c';
    ctx.beginPath();
    ctx.roundRect(7.5, -54.8, 7.2, 2.4, 1.2);
    ctx.fill();
    ctx.strokeStyle = '#b47d28';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(11.1, -54.8);
    ctx.lineTo(11.1, -57.2);
    ctx.stroke();

    ctx.save();
    ctx.translate(11.1, -59.5);
    ctx.rotate(starTilt);
    const starGrad = ctx.createRadialGradient(-0.8, -1.0, 0.5, 0, 0, 5.2);
    starGrad.addColorStop(0.0, '#fffef0');
    starGrad.addColorStop(0.55, '#ffd966');
    starGrad.addColorStop(1.0, '#e09624');
    ctx.fillStyle = starGrad;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const rad = i % 2 === 0 ? 5.0 : 2.3;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fff5cc';
    ctx.lineWidth = 0.7;
    ctx.stroke();
    ctx.restore();
    drawOpticalGlow(ctx, 11.1, -59.5, 20 * (0.85 + 0.22 * starPulse), '#ffd266', 0.74 * starPulse, starPulse > 0.85);

    // 3i. 奶油黄铜小保险杠 + 车头迷你红丝带圣诞花环
    ctx.fillStyle = '#e2b054';
    ctx.beginPath();
    ctx.roundRect(35.5, -17.5, 8.2, 4.2, 2.1);
    ctx.fill();
    ctx.strokeStyle = '#7d521a';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    ctx.fillStyle = '#7d4e1e';
    ctx.beginPath();
    ctx.roundRect(38.6, -26.8, 3.2, 8.8, 1.2);
    ctx.fill();
    this.drawMiniFrontWreath(ctx, 41.2, -21.8);

    // 3j. 圆溜溜发暖光的萌系大车灯（带可爱眨眼感 + 星星高光 + 暖粉小腮红）
    ctx.fillStyle = 'rgba(255, 124, 134, 0.42)';
    ctx.beginPath();
    ctx.ellipse(34.5, -19.2, 3.0, 1.8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(38.2, -25.8);
    ctx.scale(1, blinkScaleY);
    ctx.fillStyle = '#e4af4e';
    ctx.beginPath();
    ctx.ellipse(0, 0, 4.9, 5.4, 0, 0, Math.PI * 2);
    ctx.fill();
    const lampGrad = ctx.createRadialGradient(0.8, -1.0, 0.6, 0, 0, 4.2);
    lampGrad.addColorStop(0.0, '#ffffff');
    lampGrad.addColorStop(0.55, '#ffeca8');
    lampGrad.addColorStop(1.0, '#f5a538');
    ctx.fillStyle = lampGrad;
    ctx.beginPath();
    ctx.ellipse(0.5, 0, 3.8, 4.3, 0, 0, Math.PI * 2);
    ctx.fill();
    // 萌系大眼睛高光小星点
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(1.5, -1.5, 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawOpticalGlow(ctx, 39.5, -25.8, 22 * (0.72 + 0.28 * blinkScaleY), '#ffdd82', 0.84 * blinkScaleY, true);

    // 驾驶室暖光微晕
    drawOpticalGlow(ctx, 7.5, -37.5, 25, '#ffbe58', 0.26, false);

    ctx.restore(); // 结束车身 bodyBob 平移

    // 4. Q 弹短萌防滑链大圆轮胎（贴地无滑移滚动，严格遵循 wheelAngle += ds / WHEEL_RADIUS！）
    this.drawSnowTire(ctx, rearX, wheelCy + suspRear * 0.2, R, this.wheelAngle);
    this.drawSnowTire(ctx, frontX, wheelCy + suspFront * 0.2, R, this.wheelAngle);

    // 5. 圆润可爱糖果红金弧形推雪铲
    this.drawCurvedCozyBlade(ctx, bodyBob);

    // 6. 零缝隙紧咬弧形铲面的洁白蓬松推雪波脊
    this.drawBladeWetSnowWave(ctx, timeSec, isWarmTown);

    ctx.restore();
  }

  /** 绘制车身与轮轴之间的迷你螺旋减震弹簧 */
  private drawSuspensionSpring(ctx: CanvasRenderingContext2D, x: number, topY: number, bottomY: number): void {
    ctx.save();
    ctx.strokeStyle = '#c4984e';
    ctx.lineWidth = 1.35;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const coils = 3;
    for (let i = 0; i <= coils; i++) {
      const t = i / coils;
      const py = topY + (bottomY - topY) * t;
      const px = x + (i % 2 === 0 ? -2.4 : 2.4);
      if (i === 0) ctx.moveTo(x, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  /** 绘制后车斗满载白雪堆 + 随车轻晃可爱迷你圣诞树 + 蝴蝶结小礼盒 */
  private drawCargoBedContents(ctx: CanvasRenderingContext2D, timeSec: number, _isWarmTown: boolean): void {
    ctx.save();

    // 1. 随车摇晃的可爱迷你覆雪圣诞树
    const treeSway = Math.sin(timeSec * 4.6 + this.wheelAngle * 0.5) * 0.09;
    ctx.save();
    ctx.translate(-37.5, -24.5);
    ctx.rotate(treeSway);
    ctx.fillStyle = '#683f22';
    ctx.fillRect(-1.4, -3.5, 2.8, 4.5);
    const tiers = [
      { y: -3.0, w: 9.2, h: 8.2 },
      { y: -8.6, w: 7.4, h: 7.6 },
      { y: -14.2, w: 5.2, h: 6.8 },
    ];
    for (const t of tiers) {
      ctx.fillStyle = '#1f6c42';
      ctx.beginPath();
      ctx.moveTo(0, t.y - t.h);
      ctx.lineTo(-t.w, t.y);
      ctx.lineTo(t.w, t.y);
      ctx.closePath();
      ctx.fill();
      // 洁白松枝覆雪帽
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.beginPath();
      ctx.moveTo(0, t.y - t.h);
      ctx.lineTo(-t.w * 0.56, t.y - t.h * 0.42);
      ctx.quadraticCurveTo(0, t.y - t.h * 0.25, t.w * 0.56, t.y - t.h * 0.42);
      ctx.closePath();
      ctx.fill();
    }
    // 迷你彩灯小圆点
    const miniLights: Array<[number, number, string]> = [
      [-3.5, -5.0, '#ff595e'],
      [3.2, -5.4, '#ffd166'],
      [-2.0, -10.8, '#80ffdb'],
      [2.2, -11.4, '#ff70a6'],
    ];
    for (const [lx, ly, col] of miniLights) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(lx, ly, 1.05, 0, Math.PI * 2);
      ctx.fill();
    }
    // 树顶暖金小星星
    ctx.fillStyle = '#ffe588';
    ctx.beginPath();
    ctx.arc(0, -21.5, 1.8, 0, Math.PI * 2);
    ctx.fill();
    drawOpticalGlow(ctx, 0, -21.5, 9, '#ffd466', 0.65, false);
    ctx.restore();

    // 2. 两个可爱蝴蝶结小礼盒（森林绿金带 + 糖果红奶油金带）
    ctx.fillStyle = '#257c52';
    ctx.beginPath();
    ctx.roundRect(-30.5, -33.5, 10.0, 9.5, 1.8);
    ctx.fill();
    ctx.fillStyle = '#ffd666';
    ctx.fillRect(-26.4, -33.5, 1.8, 9.5);
    ctx.fillRect(-30.5, -29.6, 10.0, 1.8);
    ctx.beginPath();
    ctx.ellipse(-27.2, -34.2, 2.2, 1.2, -0.35, 0, Math.PI * 2);
    ctx.ellipse(-23.8, -34.2, 2.2, 1.2, 0.35, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e03142';
    ctx.beginPath();
    ctx.roundRect(-21.2, -36.0, 9.4, 11.8, 1.8);
    ctx.fill();
    ctx.fillStyle = '#fff0a6';
    ctx.fillRect(-17.4, -36.0, 1.8, 11.8);
    ctx.fillRect(-21.2, -31.0, 9.4, 1.8);
    ctx.beginPath();
    ctx.ellipse(-18.2, -36.8, 2.4, 1.3, -0.35, 0, Math.PI * 2);
    ctx.ellipse(-14.8, -36.8, 2.4, 1.3, 0.35, 0, Math.PI * 2);
    ctx.fill();

    // 3. 车斗内溢出蓬松洁白积雪堆
    const cargoSnowGrad = ctx.createLinearGradient(0, -31, 0, -22);
    cargoSnowGrad.addColorStop(0, '#ffffff');
    cargoSnowGrad.addColorStop(0.65, '#eef6fe');
    cargoSnowGrad.addColorStop(1, '#c8dff6');
    ctx.fillStyle = cargoSnowGrad;
    ctx.beginPath();
    ctx.ellipse(-28, -24.2, 16.5, 5.4, 0, Math.PI, 0);
    ctx.ellipse(-36, -24.0, 7.5, 4.2, 0, Math.PI, 0);
    ctx.ellipse(-19, -24.2, 6.8, 3.8, 0, Math.PI, 0);
    ctx.fill();

    ctx.restore();
  }

  /** 绘制温润核桃木护栏迷你后车斗 */
  private drawWoodenCargoBed(ctx: CanvasRenderingContext2D, brassPat: CanvasPattern | null): void {
    ctx.save();

    // 车斗下裙板（与车头呼应的糖果红烤漆）
    const skirtGrad = ctx.createLinearGradient(0, -25, 0, -13);
    skirtGrad.addColorStop(0, '#d8283a');
    skirtGrad.addColorStop(1, '#82121f');
    ctx.fillStyle = skirtGrad;
    ctx.beginPath();
    ctx.roundRect(-45, -24, 33.5, 10.8, [3, 2, 2, 3.5]);
    ctx.fill();

    // 木质竖支柱
    ctx.fillStyle = '#754826';
    for (const px of [-42.8, -33.2, -23.5, -14.2]) {
      ctx.beginPath();
      ctx.roundRect(px, -32.2, 2.8, 10.6, 1);
      ctx.fill();
    }

    // 两条温润核桃木横向护栏
    const woodGrad = ctx.createLinearGradient(0, -32, 0, -23);
    woodGrad.addColorStop(0, '#c68a50');
    woodGrad.addColorStop(0.5, '#996030');
    woodGrad.addColorStop(1, '#683d1b');
    ctx.fillStyle = woodGrad;
    ctx.beginPath();
    ctx.roundRect(-45, -31.8, 33.5, 3.1, 1.4);
    ctx.roundRect(-45, -27.2, 33.5, 2.9, 1.4);
    ctx.fill();

    // 亮金黄铜小角钉
    ctx.fillStyle = '#ffe082';
    for (const px of [-41.4, -31.8, -22.1, -12.8]) {
      ctx.beginPath();
      ctx.arc(px, -30.2, 0.9, 0, Math.PI * 2);
      ctx.arc(px, -25.8, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }

    // 奶油金底沿饰条
    ctx.fillStyle = '#f2cf78';
    ctx.fillRect(-44, -18.2, 31.8, 2.0);
    if (brassPat) {
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = brassPat;
      ctx.fillRect(-44, -18.2, 31.8, 2.0);
    }
    ctx.restore();
  }

  /** 绘制车头迷你红丝带圣诞花环 */
  private drawMiniFrontWreath(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#1b6d3f';
    ctx.lineWidth = 2.7;
    ctx.beginPath();
    ctx.arc(0, 0, 4.1, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#33995e';
    ctx.lineWidth = 1.15;
    ctx.setLineDash([1.8, 1.8]);
    ctx.beginPath();
    ctx.arc(0, 0, 4.1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 3 颗鲜亮小红果
    ctx.fillStyle = '#ff3848';
    for (const [bx, by] of [
      [-3.3, 1.8],
      [3.3, 1.8],
      [0, 4.1],
    ]) {
      ctx.beginPath();
      ctx.arc(bx, by, 1.0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 顶部俏皮红丝带蝴蝶结 + 两条飘带尾
    ctx.strokeStyle = '#e02438';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(-0.6, -3.8);
    ctx.lineTo(-2.1, -1.4);
    ctx.moveTo(0.6, -3.8);
    ctx.lineTo(2.1, -1.4);
    ctx.stroke();
    ctx.fillStyle = '#f0283c';
    ctx.beginPath();
    ctx.ellipse(-2.0, -4.1, 2.1, 1.15, -0.3, 0, Math.PI * 2);
    ctx.ellipse(2.0, -4.1, 2.1, 1.15, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd666';
    ctx.beginPath();
    ctx.arc(0, -4.1, 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /**
   * 精绘严格无滑移滚转的 Q 弹短萌防滑链大圆轮胎（R = 10.6px）：
   * - 饱满圆润深灰厚胎壁 + 10 枚圆角胎纹 + 6 组银金防滑链节
   * - 奶油白复古轮辋 + 暖金 6 辐轮毂 + 糖果红中心盖，滚转清晰生动
   */
  private drawSnowTire(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    angleRad: number
  ): void {
    ctx.save();
    ctx.translate(cx, cy);

    // 1. 轮胎静态接地暗影
    ctx.fillStyle = 'rgba(14, 20, 36, 0.48)';
    ctx.beginPath();
    ctx.ellipse(0, r - 0.3, r * 0.94, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. 随物理角 angleRad 精确旋转的轮胎整体
    ctx.save();
    ctx.rotate(angleRad);

    // 10 枚 Q 弹圆角橡胶胎纹
    const lugCount = 10;
    ctx.fillStyle = '#222736';
    for (let i = 0; i < lugCount; i++) {
      const a = (i / lugCount) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.roundRect(-1.7, -r - 0.75, 3.4, 2.4, 0.9);
      ctx.fill();
      ctx.restore();
    }

    // 饱满厚橡胶胎壁
    const rubberGrad = ctx.createRadialGradient(-1.6, -1.6, r * 0.4, 0, 0, r);
    rubberGrad.addColorStop(0.0, '#444b5e');
    rubberGrad.addColorStop(0.68, '#2b303e');
    rubberGrad.addColorStop(1.0, '#191d28');
    ctx.fillStyle = rubberGrad;
    ctx.beginPath();
    ctx.arc(0, 0, r - 0.3, 0, Math.PI * 2);
    ctx.fill();

    // 6 组银金雪地防滑链节
    const chainCount = 6;
    for (let i = 0; i < chainCount; i++) {
      const a = (i / chainCount) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.strokeStyle = 'rgba(226, 236, 248, 0.84)';
      ctx.lineWidth = 1.65;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-1.1, -(r - 3.6));
      ctx.lineTo(1.1, -(r - 0.6));
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 236, 182, 0.6)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(0, -(r - 3.4));
      ctx.lineTo(0.9, -(r - 1.0));
      ctx.stroke();
      ctx.restore();
    }

    // 奶油白可爱圆轮辋
    const rimR = r * 0.58;
    ctx.fillStyle = '#fff8ea';
    ctx.beginPath();
    ctx.arc(0, 0, rimR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#b48238';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // 暖金 6 辐轮毂 + 转动螺栓点
    const hubGrad = ctx.createRadialGradient(-1.0, -1.0, 0.5, 0, 0, rimR * 0.84);
    hubGrad.addColorStop(0, '#fff6cc');
    hubGrad.addColorStop(0.58, '#e2ac4e');
    hubGrad.addColorStop(1, '#945f1e');
    ctx.fillStyle = hubGrad;
    ctx.beginPath();
    ctx.arc(0, 0, rimR * 0.82, 0, Math.PI * 2);
    ctx.fill();

    const spokes = 6;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      ctx.strokeStyle = 'rgba(104, 62, 18, 0.62)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 1.9, Math.sin(a) * 1.9);
      ctx.lineTo(Math.cos(a) * (rimR - 0.9), Math.sin(a) * (rimR - 0.9));
      ctx.stroke();

      ctx.fillStyle = '#fff8dc';
      ctx.beginPath();
      ctx.arc(Math.cos(a + Math.PI / 6) * (rimR * 0.54), Math.sin(a + Math.PI / 6) * (rimR * 0.54), 1.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 中心糖果红小圆盖
    ctx.fillStyle = '#d82638';
    ctx.beginPath();
    ctx.arc(0, 0, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffecaa';
    ctx.beginPath();
    ctx.arc(-0.4, -0.4, 0.85, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // 3. 顶部柔光橡胶高光弧
    ctx.strokeStyle = 'rgba(255, 250, 240, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, r - 1.2, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();

    ctx.restore();
  }

  /** 绘制圆润可爱的糖果红金弧形推雪铲 */
  private drawCurvedCozyBlade(ctx: CanvasRenderingContext2D, bodyBob: number): void {
    ctx.save();
    ctx.translate(0, bodyBob - this.bladeLift * 5.2);
    ctx.rotate(-this.bladeLift * 0.12);

    // 暖黄铜双连杆支撑臂
    ctx.strokeStyle = '#c6923c';
    ctx.lineWidth = 3.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(33, -12.5);
    ctx.lineTo(46, -10.5);
    ctx.moveTo(35, -16.8);
    ctx.lineTo(45.5, -18.2);
    ctx.stroke();

    // 圆角曲面糖果红金推雪铲（紧贴 x = 46..58 与湿雪波脊零缝隙咬合）
    const bladeGrad = ctx.createLinearGradient(44, -25, 59, 2);
    bladeGrad.addColorStop(0.0, '#ff5462');
    bladeGrad.addColorStop(0.45, '#d62839');
    bladeGrad.addColorStop(0.8, '#e8ae46');
    bladeGrad.addColorStop(1.0, '#9c661c');
    ctx.fillStyle = bladeGrad;
    ctx.beginPath();
    ctx.moveTo(45.5, -24.5);
    ctx.quadraticCurveTo(52.2, -25.2, 53.0, -20.0);
    ctx.quadraticCurveTo(51.4, -9.5, 58.2, 0.4);
    ctx.quadraticCurveTo(58.6, 2.6, 53.8, 2.4);
    ctx.lineTo(47.8, 2.0);
    ctx.quadraticCurveTo(43.5, -8.8, 43.2, -21.2);
    ctx.quadraticCurveTo(43.2, -24.5, 45.5, -24.5);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#682e14';
    ctx.lineWidth = 1.05;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 242, 194, 0.78)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(48.5, -21.4);
    ctx.quadraticCurveTo(48.4, -10.2, 55.4, -0.4);
    ctx.stroke();

    ctx.restore();
  }

  /** 绘制零缝隙紧咬迷你雪铲弧面的洁白蓬松湿雪推卷波脊 */
  private drawBladeWetSnowWave(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    isWarmTown: boolean
  ): void {
    const effWave = Math.max(this.snowWave, Math.max(0, this.frontSnowDepth - 1.8) * 0.64);
    if (effWave <= 0.35) return;

    const bladeInnerX = SnowplowSystem.BLADE_INNER_X;
    const bladeTipX = SnowplowSystem.BLADE_TIP_X;
    const waveH = Math.min(20, Math.max(5.5, 4.6 + effWave * 0.56));
    const frontMeetH = Math.min(waveH * 0.62, Math.max(2.8, this.frontSnowDepth * 0.62));
    const curlForward = 10.5 + waveH * 0.65;
    const churn = Math.sin(timeSec * 12.0) * 0.85;

    ctx.save();

    // 1. 铲刃与雪堆底部的柔和压实接触阴影
    const contactGrad = ctx.createRadialGradient(
      bladeTipX + 3,
      2.4,
      1.5,
      bladeTipX + 6,
      2.4,
      curlForward + 12
    );
    contactGrad.addColorStop(0, 'rgba(24, 42, 72, 0.45)');
    contactGrad.addColorStop(0.55, 'rgba(38, 62, 102, 0.18)');
    contactGrad.addColorStop(1, 'rgba(38, 62, 102, 0)');
    ctx.fillStyle = contactGrad;
    ctx.beginPath();
    ctx.ellipse(bladeTipX + 4.5, 2.6, curlForward + 8, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. 洁白蓬松多峰推雪波脊（与 SnowTale 纯白雪层无缝融合）
    const wg = ctx.createLinearGradient(bladeInnerX, -waveH, bladeTipX + curlForward, 3.2);
    wg.addColorStop(0.0, '#ffffff');
    wg.addColorStop(0.36, isWarmTown ? '#f6f9ff' : '#f2f8ff');
    wg.addColorStop(0.74, '#d3e5f8');
    wg.addColorStop(1.0, '#a6c6e8');

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(bladeInnerX, 2.6);
    ctx.quadraticCurveTo(bladeInnerX + 3.6, -waveH * 0.44, bladeInnerX + 1.8, -waveH * 0.88 + churn * 0.4);
    ctx.lineTo(bladeInnerX + 6.5, -waveH * 1.02 + churn * 0.55);
    ctx.quadraticCurveTo(bladeTipX + 1.5, -waveH * 0.96 - churn * 0.35, bladeTipX + curlForward * 0.34, -waveH * 0.74);
    ctx.lineTo(bladeTipX + curlForward * 0.56, -waveH * 0.52 + churn * 0.3);
    ctx.quadraticCurveTo(
      bladeTipX + curlForward * 0.86,
      -frontMeetH * 0.92,
      bladeTipX + curlForward + 10.5,
      -Math.max(1.2, frontMeetH * 0.25)
    );
    ctx.lineTo(bladeTipX + curlForward + 14.5, 2.9);
    ctx.lineTo(bladeInnerX, 2.9);
    ctx.closePath();
    ctx.fillStyle = wg;
    ctx.fill();

    ctx.clip();
    const snowPat = getPackedSnowGrainPattern(ctx);
    if (snowPat) {
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = snowPat;
      ctx.fillRect(bladeInnerX - 4, -waveH * 1.2, curlForward + 28, waveH * 1.5 + 8);
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = 'rgba(130, 168, 212, 0.30)';
    ctx.beginPath();
    ctx.moveTo(bladeInnerX + 4, 2.6);
    ctx.quadraticCurveTo(bladeTipX + 1, -waveH * 0.42, bladeTipX + curlForward * 0.52, -waveH * 0.28);
    ctx.quadraticCurveTo(bladeTipX + curlForward * 0.28, -waveH * 0.04, bladeTipX + curlForward * 0.72, 2.8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 3. 雪脊外缘蓬松碎雪团
    const clodSpecs = [
      { fx: 0.08, fy: 0.84, r: 2.8 },
      { fx: 0.28, fy: 0.72, r: 3.1 },
      { fx: 0.50, fy: 0.48, r: 2.6 },
      { fx: 0.74, fy: 0.26, r: 2.3 },
    ];
    for (let c = 0; c < clodSpecs.length; c++) {
      const sp = clodSpecs[c];
      const cx = bladeInnerX + 3.8 + sp.fx * curlForward + Math.sin(timeSec * 8.5 + c * 2.3) * 0.7;
      const cy = -waveH * sp.fy + Math.cos(timeSec * 9.5 + c * 1.9) * 0.55;
      const cr = sp.r * Math.max(0.72, Math.min(1.12, waveH / 16));
      ctx.fillStyle = 'rgba(146, 180, 220, 0.48)';
      ctx.beginPath();
      ctx.ellipse(cx + 0.6, cy + 0.8, cr * 1.18, cr * 0.78, 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = c % 2 === 0 ? 'rgba(255, 255, 255, 0.96)' : 'rgba(238, 247, 255, 0.94)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, cr * 1.12, cr * 0.74, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. 铲底刃贴地碎雪沫
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    ctx.ellipse(bladeTipX + 1.5, 1.6, 5.6, 1.9, 0.06, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}
