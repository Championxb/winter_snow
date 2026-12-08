import {
  getWallpaperById,
  type HeroTreeConfig,
  type ParallaxWingPair,
  type SceneAuroraConfig,
  type SceneDepthConfig,
  type StreetGarlandSpan,
} from '../engine/Wallpapers';
import type { TreeLightMode, WallpaperSettings } from '../types';
import {
  drawOpticalGlow,
  getMistCloudSprite,
  setSharedSceneLighting,
  setSharedSceneParallax,
} from '../utils/OpticalLights';
import { AuroraRenderer } from './AuroraRenderer';
import { isNativeSceneId, NativeChristmasScenes, type DepthPlaneSpec } from './NativeChristmasScenes';
import {
  isPhotorealTownId,
  PhotorealTownScene,
  type PhotorealClickResult,
  type TownOccluderLayer,
} from './PhotorealTownScene';
import { ThreeWorldEngine, type ThreeClickResult, type ThreePlaceTreeResult } from './ThreeWorldEngine';

interface SceneSmokePuff {
  /** 相对底图的归一化坐标 */
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  r: number;
  age: number;
  maxAge: number;
}

interface HeroTreeTwinkle {
  /** 相对树体锥形的坐标 [0, 1] */
  row: number;
  colOffset: number; // [-1, 1]
  colorIdx: number;
  phase: number;
  speed: number;
  size: number;
  flare: boolean;
}

interface Star {
  x: number;
  y: number;
  r: number;
  phase: number;
  speed: number;
  color: string;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

interface SmokePuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  age: number;
  maxAge: number;
}

interface TreeBulb {
  relX: number; // 相对树中心 [-1, 1]
  relY: number; // 相对树高 [0, 1]（0=顶，1=底）
  colorIdx: number;
  phase: number;
}

export interface SnapPoint {
  x: number;
  y: number;
  type: 'tree' | 'house' | 'top-edge';
  label?: string;
}

const FESTIVE_COLORS = ['#ff595e', '#ffca3a', '#8ac926', '#4cc9f0', '#ffd6a5'];
const AURORA_COLORS = ['#64dfdf', '#80ffdb', '#72efdd', '#b8f2e6', '#a0c4ff'];

/**
 * 2.5D 温暖插画风圣诞雪夜小镇背景渲染器
 * 特性：流动极光夜空、闪烁星空与流星、视差远山松林、可互动暖光木屋与烟囱炊烟、可切换灯效的发光圣诞树、可选圣诞倒计时与时钟
 */
export class BackgroundRenderer {
  private width = 1280;
  private height = 720;

  private stars: Star[] = [];
  private shootingStars: ShootingStar[] = [];
  /** 开场 1.8 秒先优雅划过第一颗流星，此后每隔 5~10 秒偶发 */
  private nextShootingTimer = 1.8;
  /** 记录上一帧原画底图绘制矩形，供点击原画主树掉树枝精准命中测试 */
  private lastBackdropDrawRect = { x: 0, y: 0, w: 1280, h: 720 };

  private smokePuffs: SmokePuff[] = [];
  private smokeEmitAccum = 0;

  private treeBulbs: TreeBulb[] = [];
  private treeShakeVel = 0;
  private treeShakeAngle = 0;

  private parallaxX = 0;
  private parallaxY = 0;
  private idleDriftSec = 0;

  private staticSkyCanvas: HTMLCanvasElement | null = null;
  private imageCache = new Map<string, HTMLImageElement>();
  private loadingImages = new Set<string>();
  /** 离屏缓存：原画主圣诞树的柔和羽化抠图（用于无撕裂实时水平条带微风摇曳！） */
  private heroTreeCanvasCache = new Map<string, HTMLCanvasElement>();
  /** 确定性的原画主圣诞树星灯分布点 */
  private heroTreeTwinkles = new Map<string, HeroTreeTwinkle[]>();
  /** 原画木屋多烟囱实时炊烟粒子 */
  private sceneSmokePuffs: SceneSmokePuff[] = [];
  private sceneSmokeAccum = 0;
  private activeChimneySceneId = '';
  /** 100% 原生高精 8 层视差圣诞动效引擎（零静态参考贴图！） */
  private nativeScenes: NativeChristmasScenes;
  /** 样例一「中世纪老城圣诞雪街」写实动态循环光影引擎 */
  private photorealTown: PhotorealTownScene;
  /** WebGL 体积光线步进北极光渲染引擎（无 WebGL 时自动无缝降级至高斯柔雾离屏合成） */
  private auroraRenderer = new AuroraRenderer();
  /** 100% 真 3D 实体冬夜圣诞世界实时引擎（基于开源 Three.js，按需懒初始化） */
  private threeWorld: ThreeWorldEngine | null = null;
  private elapsedSec = 0;

  constructor(width: number, height: number) {
    this.nativeScenes = new NativeChristmasScenes(width, height);
    this.photorealTown = new PhotorealTownScene(width, height);
    this.resize(width, height);
    this.initTreeBulbs();
  }

  private getOrLoadImage(url: string): HTMLImageElement | null {
    const cached = this.imageCache.get(url);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      return cached;
    }
    if (!this.loadingImages.has(url) && typeof Image !== 'undefined') {
      this.loadingImages.add(url);
      const img = new Image();
      img.onload = () => {
        this.imageCache.set(url, img);
      };
      img.src = url;
    }
    return null;
  }

  public isProceduralInteractiveMode(wallpaperId: string): boolean {
    return wallpaperId === 'procedural-winterglow';
  }

  /** 判断指定壁纸 ID 是否为写实动态循环老城/雪山广场场景 */
  public isPhotorealTownActive(wallpaperId: string): boolean {
    return isPhotorealTownId(wallpaperId);
  }

  /** 判断指定壁纸 ID 是否为 Three.js 100% 真 3D 实体冬夜世界 */
  public isThree3DWorldActive(wallpaperId: string): boolean {
    return wallpaperId === 'native-3d-world';
  }

  public setUserWarmthCount(count: number): void {
    this.photorealTown.setUserWarmthCount(count);
  }

  public tryClickPhotorealTown(px: number, py: number, wallpaperId: string): PhotorealClickResult {
    if (!isPhotorealTownId(wallpaperId)) {
      return { handled: false, kind: 'none' };
    }
    this.photorealTown.setVariant(wallpaperId);
    return this.photorealTown.tryClickAt(px, py);
  }

  public getPhotorealSnapPoints(wallpaperId: string): SnapPoint[] {
    if (!isPhotorealTownId(wallpaperId)) return [];
    this.photorealTown.setVariant(wallpaperId);
    return this.photorealTown.getSnapPoints();
  }

  public hasPhotorealDepthOccluders(wallpaperId: string): boolean {
    if (!isPhotorealTownId(wallpaperId)) return false;
    this.photorealTown.setVariant(wallpaperId);
    return this.photorealTown.hasDepthOccluders();
  }

  public renderPhotorealDepthOccluder(
    ctx: CanvasRenderingContext2D,
    wallpaperId: string,
    layer: TownOccluderLayer
  ): boolean {
    if (!isPhotorealTownId(wallpaperId)) return false;
    this.photorealTown.setVariant(wallpaperId);
    return this.photorealTown.renderDepthOccluder(ctx, layer);
  }

  public getPhotorealBuildingLightStates(): Record<string, boolean> {
    return this.photorealTown.getBuildingLightStates();
  }

  public getPhotorealDrawRect(): Readonly<{ x: number; y: number; w: number; h: number }> {
    return this.photorealTown.getDrawRect();
  }

  private getOrCreateThreeWorld(): ThreeWorldEngine {
    if (!this.threeWorld) {
      this.threeWorld = new ThreeWorldEngine(this.width, this.height);
    }
    return this.threeWorld;
  }

  public resize(width: number, height: number, dpr?: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
    this.nativeScenes?.resize(this.width, this.height);
    this.photorealTown?.resize(this.width, this.height, dpr);
    this.threeWorld?.resize(this.width, this.height);
    this.initStars();
    this.rebuildStaticSkyCache();
  }

  private initStars(): void {
    const count = Math.min(180, Math.max(70, Math.floor((this.width * this.height) / 14000)));
    const palette = ['#ffffff', '#fff2cc', '#cfe8ff', '#ffe5b4'];
    this.stars = [];
    for (let i = 0; i < count; i++) {
      this.stars.push({
        x: Math.random() * this.width,
        y: Math.random() * this.height * 0.62,
        r: 0.6 + Math.random() * 1.7,
        phase: Math.random() * Math.PI * 2,
        speed: 0.8 + Math.random() * 2.1,
        color: palette[Math.floor(Math.random() * palette.length)],
      });
    }
  }

  private initTreeBulbs(): void {
    this.treeBulbs = [];
    const tiers = 6;
    for (let t = 0; t < tiers; t++) {
      const rowY = 0.14 + (t / (tiers - 1)) * 0.74;
      const halfSpan = 0.16 + rowY * 0.78;
      const bulbsInRow = 4 + t * 2;
      for (let i = 0; i < bulbsInRow; i++) {
        const frac = bulbsInRow === 1 ? 0.5 : i / (bulbsInRow - 1);
        const relX = (frac * 2 - 1) * halfSpan;
        const wave = Math.sin(frac * Math.PI) * 0.035;
        this.treeBulbs.push({
          relX,
          relY: rowY + wave,
          colorIdx: (t * 3 + i) % FESTIVE_COLORS.length,
          phase: t * 0.7 + i * 0.6,
        });
      }
    }
  }

  private rebuildStaticSkyCache(): void {
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.width = this.width;
    canvas.height = this.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const skyGrad = ctx.createLinearGradient(0, 0, 0, this.height);
    skyGrad.addColorStop(0, '#050b1c');
    skyGrad.addColorStop(0.35, '#0c1b3b');
    skyGrad.addColorStop(0.7, '#192d57');
    skyGrad.addColorStop(0.92, '#2a3d66');
    skyGrad.addColorStop(1, '#1d2d4f');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    // 柔和冬夜水平微光雾霭
    const mist = ctx.createRadialGradient(
      this.width * 0.52,
      this.height * 0.78,
      20,
      this.width * 0.52,
      this.height * 0.78,
      this.width * 0.65
    );
    mist.addColorStop(0, 'rgba(130, 175, 235, 0.14)');
    mist.addColorStop(1, 'rgba(10, 20, 45, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, this.width, this.height);

    this.staticSkyCanvas = canvas;
  }

  public getGroundBaseY(): number {
    return this.height - Math.max(82, this.height * 0.125);
  }

  public getHouseGeometry(): { cx: number; baseY: number; w: number; h: number } {
    const scale = Math.min(1.15, Math.max(0.68, this.width / 1500));
    const w = 195 * scale;
    const h = 135 * scale;
    const px = this.parallaxX * 0.62;
    const py = this.parallaxY * 0.35;
    return {
      cx: this.width * 0.21 + px,
      baseY: this.getGroundBaseY() + 14 + py,
      w,
      h,
    };
  }

  public getTreeGeometry(): { cx: number; baseY: number; w: number; h: number } {
    const scale = Math.min(1.18, Math.max(0.7, this.width / 1480));
    const w = 225 * scale;
    const h = 325 * scale;
    const px = this.parallaxX * 0.66;
    const py = this.parallaxY * 0.36;
    return {
      cx: this.width * 0.78 + px,
      baseY: this.getGroundBaseY() + 18 + py,
      w,
      h,
    };
  }

  /** 返回场景关键磁吸挂点（圣诞树枝梢、木屋屋檐）供挂彩条和铃铛使用 */
  public getSnapPoints(): SnapPoint[] {
    const house = this.getHouseGeometry();
    const tree = this.getTreeGeometry();
    const roofTopY = house.baseY - house.h - house.h * 0.52;
    const eaveY = house.baseY - house.h * 0.94;

    return [
      { x: house.cx - house.w * 0.54, y: eaveY, type: 'house', label: '木屋左檐' },
      { x: house.cx, y: roofTopY + 4, type: 'house', label: '木屋顶脊' },
      { x: house.cx + house.w * 0.54, y: eaveY, type: 'house', label: '木屋右檐' },
      { x: tree.cx, y: tree.baseY - tree.h + 10, type: 'tree', label: '圣诞树梢' },
      { x: tree.cx - tree.w * 0.28, y: tree.baseY - tree.h * 0.62, type: 'tree', label: '树枝左上' },
      { x: tree.cx + tree.w * 0.28, y: tree.baseY - tree.h * 0.62, type: 'tree', label: '树枝右上' },
      { x: tree.cx - tree.w * 0.42, y: tree.baseY - tree.h * 0.34, type: 'tree', label: '树枝左下' },
      { x: tree.cx + tree.w * 0.42, y: tree.baseY - tree.h * 0.34, type: 'tree', label: '树枝右下' },
    ];
  }

  public hitTestHouse(x: number, y: number): boolean {
    const h = this.getHouseGeometry();
    return (
      x >= h.cx - h.w * 0.54 &&
      x <= h.cx + h.w * 0.54 &&
      y >= h.baseY - h.h * 1.48 &&
      y <= h.baseY
    );
  }

  public hitTestTree(x: number, y: number): boolean {
    const t = this.getTreeGeometry();
    const topY = t.baseY - t.h;
    if (y < topY || y > t.baseY) return false;
    const progress = (y - topY) / t.h;
    const halfWidth = (0.12 + progress * 0.48) * t.w;
    return Math.abs(x - t.cx) <= halfWidth;
  }

  public triggerTreeShake(): void {
    this.treeShakeVel = (Math.random() > 0.5 ? 1 : -1) * 0.48;
  }

  /** 返回当前基准视差像素位移（供分层飘雪等系统严格对齐哔站式多层差速位移） */
  public getParallaxOffset(): { x: number; y: number } {
    return { x: this.parallaxX, y: this.parallaxY };
  }

  /** 返回原生 7 层场景的深度平面配置（供单测与诊断验证多平面独立视差系数） */
  public getNativeDepthPlaneSpecs(wallpaperId: string): DepthPlaneSpec[] {
    if (!isNativeSceneId(wallpaperId)) return [];
    return this.nativeScenes.getDepthPlaneSpecs(wallpaperId);
  }

  /** 返回原生 7 层场景各平面在当前平滑视差下的实时位移（供单测验证层间错位） */
  public getNativeLayerOffsets(wallpaperId: string): Record<string, { dx: number; dy: number }> {
    if (!isNativeSceneId(wallpaperId)) return {};
    return this.nativeScenes.getLayerOffsets(wallpaperId, this.parallaxX, this.parallaxY);
  }

  public update(
    dt: number,
    mouseNormX: number,
    mouseNormY: number,
    settings: WallpaperSettings,
    mouseActive = true
  ): void {
    // 1. 哔站式平滑弹簧多平面视差：支持 0%（完全静止）~ 150%（强烈沉浸立体视差）实时无级调节
    this.idleDriftSec += dt;
    const rawStrength = Number.isFinite(settings.parallaxStrength) ? settings.parallaxStrength : 95;
    const strengthFactor = Math.max(0, Math.min(1.5, rawStrength / 100));
    const effNormX =
      strengthFactor <= 0.001
        ? 0.5
        : mouseActive
          ? mouseNormX
          : 0.5 + Math.sin(this.idleDriftSec * 0.42) * 0.16;
    const effNormY =
      strengthFactor <= 0.001
        ? 0.5
        : mouseActive
          ? mouseNormY
          : 0.5 + Math.cos(this.idleDriftSec * 0.31) * 0.08;

    if (strengthFactor <= 0.001) {
      // 0% 视差：立刻完全归零静止（0px 偏移，零残余漂移）
      this.parallaxX = 0;
      this.parallaxY = 0;
      setSharedSceneParallax(0, 0, 0, 0);
    } else {
      const maxAmpX = Math.min(160, this.width * 0.112) * strengthFactor;
      const maxAmpY = Math.min(38, this.height * 0.046) * strengthFactor;

      const targetPx = (effNormX - 0.5) * -maxAmpX;
      const targetPy = (effNormY - 0.5) * -maxAmpY;
      const lerp = Math.min(1, dt * (mouseActive ? 5.6 : 2.4));
      this.parallaxX += (targetPx - this.parallaxX) * lerp;
      this.parallaxY += (targetPy - this.parallaxY) * lerp;

      // 同步全局平滑 3D 视差角给所有 3D 立体圣诞树（前枝/树心/后枝差异化立体转动）
      const normYaw = maxAmpX > 1 ? (-this.parallaxX / (maxAmpX * 0.5)) * Math.min(1.35, strengthFactor) : 0;
      const normPitch = maxAmpY > 1 ? (-this.parallaxY / (maxAmpY * 0.5)) * Math.min(1.35, strengthFactor) : 0;
      setSharedSceneParallax(this.parallaxX, this.parallaxY, normYaw, normPitch);
    }

    // 2. 圣诞树摇晃阻尼弹簧
    const springK = 38;
    const damping = 4.2;
    const acc = -springK * this.treeShakeAngle - damping * this.treeShakeVel;
    this.treeShakeVel += acc * dt;
    this.treeShakeAngle += this.treeShakeVel * dt;

    // 3. 偶发璀璨流星（仅掠过远处高空，所有游戏原画夜空均可见！）
    this.nextShootingTimer -= dt;
    if (this.nextShootingTimer <= 0) {
      this.nextShootingTimer = 4.8 + Math.random() * 6.5;
      const fromLeft = Math.random() > 0.42;
      this.shootingStars.push({
        x: fromLeft ? this.width * (0.08 + Math.random() * 0.44) : this.width * (0.50 + Math.random() * 0.42),
        y: this.height * (0.04 + Math.random() * 0.18),
        vx: (fromLeft ? 1 : -1) * (460 + Math.random() * 240),
        vy: 130 + Math.random() * 105,
        life: 0,
        maxLife: 0.78 + Math.random() * 0.42,
      });
    }
    for (let i = this.shootingStars.length - 1; i >= 0; i--) {
      const s = this.shootingStars[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.shootingStars.splice(i, 1);
      }
    }

    // 4. 木屋烟囱温暖炊烟粒子
    if (settings.houseLightsOn) {
      this.smokeEmitAccum += dt;
      if (this.smokeEmitAccum >= 0.26) {
        this.smokeEmitAccum = 0;
        const house = this.getHouseGeometry();
        const chimX = house.cx + house.w * 0.27;
        const chimY = house.baseY - house.h * 1.44;
        this.smokePuffs.push({
          x: chimX + (Math.random() - 0.5) * 4,
          y: chimY,
          vx: settings.windStrength * 0.32 + (Math.random() - 0.5) * 8,
          vy: -(24 + Math.random() * 14),
          r: 6 + Math.random() * 4,
          alpha: 0.36,
          age: 0,
          maxAge: 3.4 + Math.random() * 1.2,
        });
      }
    }
    for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
      const p = this.smokePuffs[i];
      p.age += dt;
      p.vx += (settings.windStrength * 0.4 - p.vx) * dt * 0.6;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += dt * 7.5;
      p.alpha = 0.34 * (1 - p.age / p.maxAge);
      if (p.age >= p.maxAge) {
        this.smokePuffs.splice(i, 1);
      }
    }

    // 5. 写实老城/雪山广场动态循环引擎 / Three.js 真 3D 世界 / 原生 7 层动效壁纸更新
    this.elapsedSec += dt;
    const activeWp = getWallpaperById(settings.wallpaperId);
    if (isPhotorealTownId(activeWp.id)) {
      this.photorealTown.setVariant(activeWp.id);
      this.photorealTown.update(
        dt,
        this.parallaxX,
        this.parallaxY,
        settings.windStrength,
        settings.houseLightsOn
      );
    } else {
      setSharedSceneLighting({
        mode: 'cool-aurora-valley',
        keyLightDirX: -0.45,
        warmLightIntensity: settings.houseLightsOn ? 0.9 : 0.45,
        liveFlicker: 1.0,
        shadowTintRgb: [58, 88, 132],
        warmTintRgb: [255, 226, 176],
      });
      if (this.isThree3DWorldActive(activeWp.id)) {
        const world = this.getOrCreateThreeWorld();
        world.update(
          dt,
          this.elapsedSec,
          effNormX,
          effNormY,
          settings.windStrength,
          settings.auroraIntensity,
          settings.houseLightsOn,
          settings.parallaxStrength
        );
      } else if (activeWp.nativeThemeId) {
        this.nativeScenes.update(dt, activeWp.nativeThemeId, settings.windStrength, settings.houseLightsOn);
      }
    }

    // 6. 可选插画木屋烟囱实时轻柔炊烟粒子
    const chimneys = activeWp.depthConfig?.chimneys;
    if (activeWp.id !== this.activeChimneySceneId) {
      this.activeChimneySceneId = activeWp.id;
      this.sceneSmokePuffs = [];
    }
    if (chimneys && chimneys.length > 0 && settings.houseLightsOn) {
      this.sceneSmokeAccum += dt;
      if (this.sceneSmokeAccum >= 0.24) {
        this.sceneSmokeAccum = 0;
        for (let c = 0; c < chimneys.length; c++) {
          if (Math.random() > 0.68) continue;
          if (this.sceneSmokePuffs.length > 48) break;
          const ch = chimneys[c];
          this.sceneSmokePuffs.push({
            nx: ch.x + (Math.random() - 0.5) * 0.003,
            ny: ch.y,
            vx: settings.windStrength * 0.00028 + (Math.random() - 0.5) * 0.003,
            vy: -(0.022 + Math.random() * 0.014),
            r: 5 + Math.random() * 4,
            age: 0,
            maxAge: 2.8 + Math.random() * 1.4,
          });
        }
      }
    }
    for (let i = this.sceneSmokePuffs.length - 1; i >= 0; i--) {
      const sp = this.sceneSmokePuffs[i];
      sp.age += dt;
      sp.vx += (settings.windStrength * 0.00038 - sp.vx) * dt * 0.9;
      sp.nx += sp.vx * dt;
      sp.ny += sp.vy * dt;
      sp.r += dt * 7.2;
      if (sp.age >= sp.maxAge) {
        this.sceneSmokePuffs.splice(i, 1);
      }
    }
  }

  /** 绘制背景层：支持透明伴侣覆盖层、摄影级纵深中世纪小镇（含透视渐暗跨街灯串与雾气）、多套程序化冬夜绘本 */
  public renderBackdrop(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    settings: WallpaperSettings,
    forceTransparent = false,
    overrideWallpaperId?: string
  ): void {
    const activeId = overrideWallpaperId ?? settings.wallpaperId;

    // 1. 透明桌面伴侣覆盖层：完全透明以透出用户真实 Windows 壁纸与所有正在运行的软件窗口！
    if (forceTransparent || activeId === 'transparent') {
      ctx.clearRect(0, 0, this.width, this.height);
      return;
    }

    const item = getWallpaperById(activeId);

    // 1.1 写实动态循环光影小镇（新参考 3 阿尔卑斯城堡圣诞广场 & 样例一中世纪老城雪街）
    if (isPhotorealTownId(item.id)) {
      this.photorealTown.setVariant(item.id);
      this.photorealTown.renderBackdrop(
        ctx,
        timeSec,
        settings.auroraIntensity,
        settings.windStrength,
        (auroraCfg, intensity) => this.renderScenicAurora(ctx, timeSec, auroraCfg, intensity),
        () => this.renderScenicShootingStars(ctx)
      );
      this.lastBackdropDrawRect = { ...this.photorealTown.getDrawRect() };
      return;
    }

    // 1.2 Three.js 100% 真 3D 实体冬夜圣诞世界（锐利雪峰、冰河、6座可真实开关灯3D建筑、真3D圣诞树与3D驯鹿雪橇！）
    if (this.isThree3DWorldActive(item.id)) {
      const world = this.getOrCreateThreeWorld();
      world.renderToCanvas(ctx, this.width, this.height);
      this.renderScenicShootingStars(ctx);
      return;
    }

    // 1.5 纯原生 8 层视差高精圣诞动效壁纸（L0~L2：星空、极光、流星、刀削雪峰与发光蜿蜒雪路）
    if (item.category === 'native' && item.nativeThemeId) {
      this.nativeScenes.renderBackdropLayers(
        ctx,
        item.nativeThemeId,
        timeSec,
        this.parallaxX,
        this.parallaxY,
        settings.auroraIntensity,
        (auroraCfg, intensity) => this.renderScenicAurora(ctx, timeSec, auroraCfg, intensity),
        () => this.renderScenicShootingStars(ctx)
      );
      return;
    }

    // 2. 高清摄影/写实远景底图（兼容保留）
    if (item.category === 'illustrated' && item.imageUrl) {
      const img = this.getOrLoadImage(item.imageUrl);
      if (img) {
        const dc = item.depthConfig;
        const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
        const viewRatio = this.width / Math.max(1, this.height);
        const pad = Math.max(36, Math.round(this.width * 0.032));
        let drawW = this.width;
        let drawH = this.height;
        let dx = 0;
        let dy = 0;
        const farFactorX = dc?.farParallaxX ?? (dc?.midWings || dc?.fgWings ? 0.22 : 0.42);
        const farFactorY = dc?.farParallaxY ?? (dc?.midWings || dc?.fgWings ? 0.14 : 0.28);
        if (viewRatio > imgRatio) {
          drawW = this.width + pad * 2;
          drawH = drawW / imgRatio;
          dx = -pad + this.parallaxX * farFactorX;
          dy = (this.height - drawH) * 0.5 + this.parallaxY * farFactorY;
        } else {
          drawH = this.height + pad * 2;
          drawW = drawH * imgRatio;
          dx = (this.width - drawW) * 0.5 + this.parallaxX * farFactorX;
          dy = -pad + this.parallaxY * farFactorY;
        }

        ctx.save();
        ctx.imageSmoothingEnabled = true;
        if ('imageSmoothingQuality' in ctx) {
          ctx.imageSmoothingQuality = 'high';
        }
        if (dc?.colorFilter && 'filter' in ctx) {
          ctx.filter = dc.colorFilter;
        }
        ctx.drawImage(img, dx, dy, drawW, drawH);
        ctx.restore();
        this.lastBackdropDrawRect = { x: dx, y: dy, w: drawW, h: drawH };

        if (dc) {
          // 预加载中近景与极前景透明 PNG 侧翼，避免首帧闪烁
          if (dc.midWings) {
            this.getOrLoadImage(dc.midWings.leftUrl);
            this.getOrLoadImage(dc.midWings.rightUrl);
          }
          if (dc.fgWings) {
            this.getOrLoadImage(dc.fgWings.leftUrl);
            this.getOrLoadImage(dc.fgWings.rightUrl);
          }

          // 2.0 远处高空流动丝绸极光（丝滑渐变于雪山上方夜空，绝不模糊远景建筑与山脊！）
          if (dc.aurora && settings.auroraIntensity > 2) {
            this.renderScenicAurora(ctx, timeSec, dc.aurora, settings.auroraIntensity / 100);
          }

          // 2.1 偶尔划过远空的璀璨星芒流星
          this.renderScenicShootingStars(ctx);

          // 2a. 温暖琥珀圣诞氛围调色（强化圣诞节红金暖意，同时保持远景清晰通透）
          this.renderCinemaGrading(ctx, dc);

          // 2b. 游戏原画木屋烟囱实时炊烟（严格对齐底图绘制矩形与视差！）
          if (this.sceneSmokePuffs.length > 0 && dc.chimneys && dc.chimneys.length > 0) {
            this.renderSceneChimneySmoke(ctx, dx, dy, drawW, drawH);
          }

          // 2c. 原画中宏伟主圣诞树的实时微风摇曳变形 + 立体闪烁光学彩灯 + 顶星 4 芒星辉！
          if (dc.heroTree) {
            this.renderHeroTreeAlive(
              ctx,
              img,
              item.id,
              dc.heroTree,
              dx,
              dy,
              drawW,
              drawH,
              timeSec,
              settings.windStrength
            );
          }

          // 2d. 蜿蜒金路与山谷远村灯火的柔和呼吸光晕（严格对齐底图矩形）
          this.renderAmbientSceneGlows(ctx, timeSec, dc, dx, dy, drawW, drawH);

          // 2e. 远处山谷极轻薄流动冷雾（营造空气透视纵深，绝不脏化原画）
          if (dc.mistIntensity > 0.05) {
            this.renderStreetMist(ctx, timeSec, settings.windStrength, dc);
          }

          // 2f. 仅绘制远景昏暗跨街灯串（若当前场景配置了街灯）
          const farGarlands = dc.streetGarlands.filter((g) => g.depth <= 0.45);
          if (farGarlands.length > 0) {
            this.renderStreetGarlandSubset(ctx, farGarlands, timeSec, settings.windStrength);
          }
        } else {
          ctx.fillStyle = 'rgba(6, 14, 30, 0.14)';
          ctx.fillRect(0, 0, this.width, this.height);
        }
        return;
      }
    }

    // 3. 程序化风格冬季壁纸
    if (item.proceduralPreset && item.proceduralPreset !== 'winterglow-live') {
      this.renderProceduralThemeBackdrop(ctx, timeSec, settings, item.proceduralPreset);
      return;
    }

    // 4. 经典 WinterGlow 动态极光雪夜底图
    if (this.staticSkyCanvas) {
      ctx.drawImage(this.staticSkyCanvas, 0, 0);
    } else {
      ctx.fillStyle = '#091630';
      ctx.fillRect(0, 0, this.width, this.height);
    }

    if (settings.auroraIntensity > 2) {
      this.renderAurora(ctx, timeSec, settings.auroraIntensity / 100);
    }

    this.renderStars(ctx, timeSec);
    this.renderShootingStars(ctx);
    this.renderMoon(ctx);
    this.renderMountains(ctx);
    this.renderMidForest(ctx, timeSec);
  }

  /**
   * L3 独立中景层：童话圣诞木屋/教堂建筑群（0.45×，穿插在远雪与中雪之间，滑过远山与远村前方产生清晰错位遮挡！）
   */
  public renderMidParallaxLayer(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    settings: WallpaperSettings,
    forceTransparent = false,
    overrideWallpaperId?: string
  ): void {
    const activeId = overrideWallpaperId ?? settings.wallpaperId;
    if (forceTransparent || activeId === 'transparent') return;
    const item = getWallpaperById(activeId);
    if (item.category === 'native' && item.nativeThemeId) {
      this.nativeScenes.renderMidVillageLayer(
        ctx,
        item.nativeThemeId,
        timeSec,
        this.parallaxX,
        this.parallaxY
      );
      return;
    }

    const dc = item.depthConfig;
    if (!dc) return;

    if (dc.midWings) {
      this.drawParallaxWingPair(ctx, dc.midWings, timeSec, false);
    }
  }

  /**
   * 哔站式 L3/L4 层：中近景跨街张灯结彩花环（depth > 0.45） + 极前景厚涂雪松框景（1.64x 哔站级最高差速位移！）
   */
  public renderNearParallaxLayer(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    settings: WallpaperSettings,
    forceTransparent = false,
    overrideWallpaperId?: string
  ): void {
    const activeId = overrideWallpaperId ?? settings.wallpaperId;
    if (forceTransparent || activeId === 'transparent') return;
    const item = getWallpaperById(activeId);
    if (item.category === 'native' && item.nativeThemeId) {
      this.nativeScenes.renderForegroundPineFrames(
        ctx,
        item.nativeThemeId,
        timeSec,
        this.parallaxX,
        this.parallaxY,
        settings.windStrength,
        (wing) => this.drawParallaxWingPair(ctx, wing, timeSec, true)
      );
      return;
    }

    const dc = item.depthConfig;
    if (!dc) return;

    const nearGarlands = dc.streetGarlands.filter((g) => g.depth > 0.45);
    if (nearGarlands.length > 0) {
      this.renderStreetGarlandSubset(ctx, nearGarlands, timeSec, settings.windStrength);
    }

    if (dc.fgWings) {
      this.drawParallaxWingPair(ctx, dc.fgWings, timeSec, true);
    }
  }

  /**
   * 渲染哔站式左右独立透明 PNG 视差侧翼：
   * - 按 wing.parallaxX/Y 差速水平与垂直移动，配合微弱透视缩放
   * - 外侧留足画外余量，保证鼠标从最左扫到最右绝不露白边，同时中央弯道始终开阔通透
   */
  private drawParallaxWingPair(
    ctx: CanvasRenderingContext2D,
    wing: ParallaxWingPair,
    timeSec: number,
    withLanternFlare: boolean
  ): void {
    const imgL = this.getOrLoadImage(wing.leftUrl);
    const imgR = this.getOrLoadImage(wing.rightUrl);
    if (!imgL && !imgR) return;

    const shiftX = this.parallaxX * wing.parallaxX;
    const shiftY = this.parallaxY * wing.parallaxY;
    const drawH = this.height * wing.scale;
    const vOff = (wing.verticalOffsetRatio ?? 0) * this.height;
    const baseY = (this.height - drawH) * 0.5 + vOff + shiftY;
    // 确保画外余量大于最大视差位移，绝不露边
    const maxPossibleShift = Math.min(136, this.width * 0.095) * 0.5 * wing.parallaxX;

    // 前景雪松可叠加柔和独立随风轻晃，让静态框景树冠也“活”起来！
    const windSwayL = wing.windSwayAmp ? Math.sin(timeSec * 1.18 + 0.4) * wing.windSwayAmp : 0;
    const windSwayR = wing.windSwayAmp ? Math.sin(timeSec * 1.12 + 2.3) * wing.windSwayAmp : 0;

    ctx.save();
    if (wing.opacity !== undefined && wing.opacity < 1) {
      ctx.globalAlpha = wing.opacity;
    }
    if (wing.blurPx && wing.blurPx > 0.1 && 'filter' in ctx) {
      ctx.filter = `blur(${wing.blurPx}px)`;
    }

    let leftDrawRect: { x: number; y: number; w: number; h: number } | null = null;
    let rightDrawRect: { x: number; y: number; w: number; h: number } | null = null;

    if (imgL) {
      const drawW = drawH * (imgL.naturalWidth / Math.max(1, imgL.naturalHeight));
      const bleed = Math.max(maxPossibleShift + 14, this.width * wing.outwardPushRatio);
      const x = -bleed + shiftX + windSwayL;
      ctx.drawImage(imgL, x, baseY, drawW, drawH);
      leftDrawRect = { x, y: baseY, w: drawW, h: drawH };
    }

    if (imgR) {
      const drawW = drawH * (imgR.naturalWidth / Math.max(1, imgR.naturalHeight));
      const bleed = Math.max(maxPossibleShift + 14, this.width * wing.outwardPushRatio);
      const x = this.width - drawW + bleed + shiftX + windSwayR;
      ctx.drawImage(imgR, x, baseY, drawW, drawH);
      rightDrawRect = { x, y: baseY, w: drawW, h: drawH };
    }

    ctx.restore();

    // 在清晰层叠加前景红金彩灯 / 铁艺灯笼 / 暖窗的实时闪烁光学辉光！
    const scaleK = this.height / 768;
    if (leftDrawRect && wing.leftLights) {
      for (let i = 0; i < wing.leftLights.length; i++) {
        const l = wing.leftLights[i];
        const flick = 0.72 + 0.28 * Math.sin(timeSec * (2.6 + (i % 3) * 0.85) + i * 1.9);
        drawOpticalGlow(
          ctx,
          leftDrawRect.x + leftDrawRect.w * l.rx,
          leftDrawRect.y + leftDrawRect.h * l.ry,
          l.r * scaleK * (0.9 + 0.16 * flick),
          l.color,
          l.intensity * flick,
          Boolean(l.flare && withLanternFlare)
        );
      }
    }
    if (rightDrawRect && wing.rightLights) {
      for (let i = 0; i < wing.rightLights.length; i++) {
        const l = wing.rightLights[i];
        const flick = 0.72 + 0.28 * Math.sin(timeSec * (2.5 + (i % 3) * 0.9) + i * 2.3 + 1.2);
        drawOpticalGlow(
          ctx,
          rightDrawRect.x + rightDrawRect.w * l.rx,
          rightDrawRect.y + rightDrawRect.h * l.ry,
          l.r * scaleK * (0.9 + 0.16 * flick),
          l.color,
          l.intensity * flick,
          Boolean(l.flare && withLanternFlare)
        );
      }
    }
  }

  /** 绘制前景微暗角与可选极角松枝（位于最前端，聚焦街道纵深灭点） */
  public renderForegroundAtmosphere(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    settings: WallpaperSettings,
    forceTransparent = false,
    overrideWallpaperId?: string
  ): void {
    const activeId = overrideWallpaperId ?? settings.wallpaperId;
    if (forceTransparent || activeId === 'transparent') return;
    const item = getWallpaperById(activeId);
    const dc = item.depthConfig;
    if (!dc) return;

    // 0. 写实小镇前置暖金散景光尘与广角微暖漫射
    if (isPhotorealTownId(item.id)) {
      this.photorealTown.setVariant(item.id);
      this.photorealTown.renderForegroundWarmth(ctx, timeSec);
    }

    // 1. 屏幕边缘极轻电影镜头暗角（不遮挡内容，聚焦街道纵深灭点）
    ctx.save();
    const vx = this.width * dc.vanishX + this.parallaxX * 0.25;
    const vy = this.height * dc.vanishY + this.parallaxY * 0.2;
    const maxR = Math.hypot(this.width, this.height) * 0.72;
    const vig = ctx.createRadialGradient(vx, vy, maxR * 0.36, vx, vy, maxR);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(0.72, 'rgba(6, 12, 26, 0.08)');
    vig.addColorStop(1, 'rgba(4, 8, 18, 0.36)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.restore();

    // 2. 顶部左右极角近镜头微虚化覆雪松枝（仅在未启用石拱前景翼板的场景下使用）
    if (dc.foregroundBoughs) {
      const sway = Math.sin(timeSec * 1.15) * (3 + Math.abs(settings.windStrength) * 0.08);
      const fgPx = this.parallaxX * 1.48;
      const fgPy = this.parallaxY * 1.1;
      this.drawForegroundCornerBough(ctx, -18 + fgPx, -12 + fgPy, 1, sway);
      this.drawForegroundCornerBough(ctx, this.width + 18 + fgPx, -10 + fgPy, -1, -sway * 0.85);
    }
  }

  /** 命中测试：检测点击是否命中原生或插画主圣诞树（用于弹性摇树并摇落小树枝给雪人做手臂！） */
  public hitTestHeroTree(
    px: number,
    py: number,
    wallpaperId: string
  ): { hit: boolean; cx: number; midY: number; topY: number; w: number } {
    if (this.isThree3DWorldActive(wallpaperId)) {
      const res = this.getOrCreateThreeWorld().handleClickAtScreen(px, py);
      if (res.kind === 'tree') {
        const cx = res.screenX ?? px;
        const midY = res.screenY ?? py;
        return { hit: true, cx, midY, topY: midY - 90, w: 120 };
      }
      return { hit: false, cx: 0, midY: 0, topY: 0, w: 0 };
    }
    if (isNativeSceneId(wallpaperId)) {
      const res = this.nativeScenes.hitTestHeroTree(px, py, wallpaperId, this.parallaxX, this.parallaxY);
      if (res.hit) {
        this.nativeScenes.triggerHeroTreeClick();
      }
      return res;
    }
    const dc = getWallpaperById(wallpaperId).depthConfig;
    const cfg = dc?.heroTree;
    if (!cfg) return { hit: false, cx: 0, midY: 0, topY: 0, w: 0 };
    const r = this.lastBackdropDrawRect;
    const x0 = r.x + cfg.left * r.w;
    const x1 = r.x + cfg.right * r.w;
    const y0 = r.y + cfg.top * r.h;
    const y1 = r.y + cfg.bottom * r.h;
    const cx = r.x + cfg.starX * r.w;
    const hit = px >= x0 && px <= x1 && py >= y0 && py <= y1;
    return { hit, cx, midY: (y0 + y1) * 0.5, topY: y0, w: x1 - x0 };
  }

  /** 命中测试并切换原生场景 Layer 3 中景木屋/教堂/玻璃暖房或 Three.js 真 3D 建筑真实光源开关 */
  public tryClickNativeHouse(px: number, py: number, wallpaperId: string, defaultLit: boolean): boolean {
    if (this.isThree3DWorldActive(wallpaperId)) {
      const res = this.getOrCreateThreeWorld().handleClickAtScreen(px, py);
      return res.kind === 'building';
    }
    if (!isNativeSceneId(wallpaperId)) return false;
    return this.nativeScenes.tryToggleHouseAt(px, py, wallpaperId, this.parallaxX, this.parallaxY, defaultLit);
  }

  /** Three.js 真 3D 世界射线点击统一入口（近/中/远景任意建筑真实开关灯或任意 3D 圣诞树摇晃切灯） */
  public handle3DWorldClick(px: number, py: number, wallpaperId: string): ThreeClickResult {
    if (!this.isThree3DWorldActive(wallpaperId)) return { kind: 'none' };
    return this.getOrCreateThreeWorld().handleClickAtScreen(px, py);
  }

  /** 在真 3D 地形任意远/中/近雪坡位置种下一棵真 3D 立体圣诞树 */
  public place3DTreeAtScreen(
    px: number,
    py: number,
    wallpaperId: string,
    lightMode: TreeLightMode = 'festive'
  ): ThreePlaceTreeResult {
    if (!this.isThree3DWorldActive(wallpaperId)) return { placed: false };
    return this.getOrCreateThreeWorld().place3DTreeAtScreen(px, py, lightMode);
  }

  /** 右键射线删除用户种下的某棵 3D 圣诞树 */
  public remove3DTreeAtScreen(px: number, py: number, wallpaperId: string): boolean {
    if (!this.isThree3DWorldActive(wallpaperId)) return false;
    return this.getOrCreateThreeWorld().remove3DTreeAtScreen(px, py);
  }

  public clearPlaced3DTrees(): number {
    return this.threeWorld ? this.threeWorld.clearPlaced3DTrees() : 0;
  }

  public getPlaced3DTreeCount(): number {
    return this.threeWorld ? this.threeWorld.getPlaced3DTreeCount() : 0;
  }

  /** 触发真 3D 精细立体圣诞老人与 4 匹奔跑驯鹿雪橇飞越 3D 山谷 */
  public trigger3DSleigh(wallpaperId: string): boolean {
    if (!this.isThree3DWorldActive(wallpaperId)) return false;
    this.getOrCreateThreeWorld().triggerSleigh();
    return true;
  }

  public get3DBuildingLightStates(): Record<string, boolean> {
    return this.getOrCreateThreeWorld().getBuildingLightStates();
  }

  public is3DWebGLActive(): boolean {
    return this.threeWorld ? this.threeWorld.isWebGLActive() : false;
  }

  /** 命中测试：鼠标是否扫过 A×B 旗舰场景右上角新海诚吹制琉璃风铃（供 SceneManager 触发风铃音效） */
  public hitTestVerandaChimes(px: number, py: number, wallpaperId: string): boolean {
    if (!isNativeSceneId(wallpaperId)) return false;
    return this.nativeScenes.hitTestVerandaChimes(px, py, wallpaperId, this.parallaxX, this.parallaxY);
  }

  /**
   * 真实自然的多重丝带状北极光幕帘（WebGL 体积光线步进着色器 + 无接缝高斯柔雾降级）：
   * 渲染在 Layer 0 星空层与 Layer 1 锐利远山层之间，彻底告别多边形切片接缝与竖向网格线！
   */
  private renderScenicAurora(
    ctx: CanvasRenderingContext2D,
    t: number,
    cfg: SceneAuroraConfig,
    userIntensity: number
  ): void {
    this.auroraRenderer.render(
      ctx,
      this.width,
      this.height,
      t,
      cfg,
      userIntensity,
      this.parallaxX,
      this.parallaxY
    );
  }

  /** 璀璨星芒偶发流星（炽亮流星核 + 渐变光尾 + 微弱星尘碎芒） */
  private renderScenicShootingStars(ctx: CanvasRenderingContext2D): void {
    if (this.shootingStars.length === 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.shootingStars.length; i++) {
      const s = this.shootingStars[i];
      const progress = s.life / s.maxLife;
      const alpha = Math.sin(progress * Math.PI);
      if (alpha <= 0.02) continue;
      const tailX = s.x - s.vx * 0.22;
      const tailY = s.y - s.vy * 0.22;

      // 新海诚式双尾彗星流星：柔和冷青蓝离子副尾（微微偏角）+ 暖金白主尘埃光尾
      const ionTailX = s.x - s.vx * 0.28 + s.vy * 0.025;
      const ionTailY = s.y - s.vy * 0.28 - s.vx * 0.025;
      const ionGrad = ctx.createLinearGradient(s.x, s.y, ionTailX, ionTailY);
      ionGrad.addColorStop(0, `rgba(148, 224, 255, ${alpha * 0.48})`);
      ionGrad.addColorStop(0.45, `rgba(116, 188, 255, ${alpha * 0.22})`);
      ionGrad.addColorStop(1, 'rgba(92, 152, 240, 0)');
      ctx.strokeStyle = ionGrad;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(ionTailX, ionTailY);
      ctx.stroke();

      // 柔和外光尾
      const outerGrad = ctx.createLinearGradient(s.x, s.y, tailX, tailY);
      outerGrad.addColorStop(0, `rgba(255, 245, 210, ${alpha * 0.65})`);
      outerGrad.addColorStop(0.35, `rgba(175, 232, 255, ${alpha * 0.34})`);
      outerGrad.addColorStop(1, 'rgba(120, 195, 255, 0)');
      ctx.strokeStyle = outerGrad;
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(tailX, tailY);
      ctx.stroke();

      // 炽白细锐主光尾
      const coreGrad = ctx.createLinearGradient(s.x, s.y, tailX * 0.65 + s.x * 0.35, tailY * 0.65 + s.y * 0.35);
      coreGrad.addColorStop(0, `rgba(255, 254, 245, ${alpha})`);
      coreGrad.addColorStop(1, 'rgba(255, 235, 190, 0)');
      ctx.strokeStyle = coreGrad;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(tailX * 0.65 + s.x * 0.35, tailY * 0.65 + s.y * 0.35);
      ctx.stroke();

      // 流星头璀璨星芒核
      drawOpticalGlow(ctx, s.x, s.y, 20 * (0.7 + 0.3 * alpha), '#fff0bf', alpha * 0.92, true);
    }
    ctx.restore();
  }

  private renderCinemaGrading(ctx: CanvasRenderingContext2D, dc: SceneDepthConfig): void {
    // 温暖琥珀金圣诞节氛围漫射（不发灰不糊远景，聚焦中下部圣诞村与红金暖光！）
    if (dc.warmthBoost <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // 1. 底部圣诞村暖金琥珀壁炉辉光
    const villageWarm = ctx.createRadialGradient(
      this.width * 0.52,
      this.height * 0.78,
      20,
      this.width * 0.52,
      this.height * 0.78,
      this.width * 0.56
    );
    villageWarm.addColorStop(0, `rgba(255, 178, 72, ${dc.warmthBoost * 0.42})`);
    villageWarm.addColorStop(0.55, `rgba(255, 146, 56, ${dc.warmthBoost * 0.18})`);
    villageWarm.addColorStop(1, 'rgba(255, 120, 40, 0)');
    ctx.fillStyle = villageWarm;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. 左右两侧柔和暖橙红节庆边缘补光
    const warmL = ctx.createRadialGradient(
      this.width * 0.06,
      this.height * 0.64,
      10,
      this.width * 0.06,
      this.height * 0.64,
      this.width * 0.32
    );
    warmL.addColorStop(0, `rgba(255, 152, 62, ${dc.warmthBoost * 0.34})`);
    warmL.addColorStop(1, 'rgba(255, 120, 40, 0)');
    ctx.fillStyle = warmL;
    ctx.fillRect(0, 0, this.width, this.height);

    const warmR = ctx.createRadialGradient(
      this.width * 0.94,
      this.height * 0.62,
      10,
      this.width * 0.94,
      this.height * 0.62,
      this.width * 0.32
    );
    warmR.addColorStop(0, `rgba(255, 148, 58, ${dc.warmthBoost * 0.34})`);
    warmR.addColorStop(1, 'rgba(255, 120, 40, 0)');
    ctx.fillStyle = warmR;
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.restore();
  }

  /** 游戏原画木屋烟囱实时轻柔炊烟 */
  private renderSceneChimneySmoke(
    ctx: CanvasRenderingContext2D,
    dx: number,
    dy: number,
    drawW: number,
    drawH: number
  ): void {
    ctx.save();
    for (let i = 0; i < this.sceneSmokePuffs.length; i++) {
      const p = this.sceneSmokePuffs[i];
      const lifeRatio = p.age / p.maxAge;
      const alpha = Math.sin(Math.min(1, lifeRatio) * Math.PI) * 0.28;
      if (alpha <= 0.01) continue;
      const sx = dx + p.nx * drawW;
      const sy = dy + p.ny * drawH;
      const g = ctx.createRadialGradient(sx, sy, 1, sx, sy, p.r);
      g.addColorStop(0, `rgba(232, 240, 248, ${alpha})`);
      g.addColorStop(0.55, `rgba(195, 212, 228, ${alpha * 0.48})`);
      g.addColorStop(1, 'rgba(170, 195, 220, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 构建原画主圣诞树的离屏柔和锥形羽化抠图（底部牢固、左右与顶部柔和羽化，用于自然风摇变形） */
  private getOrBuildHeroTreeSprite(
    sceneId: string,
    img: HTMLImageElement,
    cfg: HeroTreeConfig
  ): HTMLCanvasElement | null {
    const cached = this.heroTreeCanvasCache.get(sceneId);
    if (cached) return cached;
    if (typeof document === 'undefined') return null;

    const sx = Math.max(0, Math.floor(cfg.left * img.naturalWidth));
    const sy = Math.max(0, Math.floor(cfg.top * img.naturalHeight));
    const sw = Math.max(16, Math.ceil((cfg.right - cfg.left) * img.naturalWidth));
    const sh = Math.max(16, Math.ceil((cfg.bottom - cfg.top) * img.naturalHeight));

    const off = document.createElement('canvas');
    off.width = sw;
    off.height = sh;
    const octx = off.getContext('2d');
    if (!octx) return null;

    octx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

    // 用柔和锥形蒙版裁切，使主圣诞树边缘羽化无缝融入原画，避免矩形硬边
    const mask = document.createElement('canvas');
    mask.width = sw;
    mask.height = sh;
    const mctx = mask.getContext('2d');
    if (mctx) {
      mctx.clearRect(0, 0, sw, sh);
      // 逐行绘制柔边水平锥形条，形成平滑高斯羽化的圣诞树轮廓蒙版
      const starLocalX = ((cfg.starX - cfg.left) / Math.max(0.01, cfg.right - cfg.left)) * sw;
      for (let y = 0; y < sh; y++) {
        const t = y / Math.max(1, sh - 1); // 0=顶星, 1=树底
        const halfW = sw * (0.09 + Math.pow(t, 0.82) * 0.41);
        // 底部 22% 平滑淡出至 0，使树根牢牢随原画雪地自然融合、绝无切割接缝！
        const edgeFade = t < 0.06 ? t / 0.06 : t > 0.78 ? Math.max(0, (1 - t) / 0.22) : 1;
        const grad = mctx.createLinearGradient(starLocalX - halfW, 0, starLocalX + halfW, 0);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.22, `rgba(0,0,0,${(0.92 * edgeFade).toFixed(3)})`);
        grad.addColorStop(0.5, `rgba(0,0,0,${(0.98 * edgeFade).toFixed(3)})`);
        grad.addColorStop(0.78, `rgba(0,0,0,${(0.92 * edgeFade).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        mctx.fillStyle = grad;
        mctx.fillRect(Math.max(0, starLocalX - halfW), y, Math.min(sw, halfW * 2), 1.5);
      }
      octx.globalCompositeOperation = 'destination-in';
      octx.drawImage(mask, 0, 0);
      octx.globalCompositeOperation = 'source-over';
    }

    this.heroTreeCanvasCache.set(sceneId, off);
    return off;
  }

  /** 为每张原画主圣诞树生成确定性、沿螺旋枝叶错落分布的闪烁光学星灯 */
  private getOrBuildHeroTreeTwinkles(sceneId: string, cfg: HeroTreeConfig): HeroTreeTwinkle[] {
    const cached = this.heroTreeTwinkles.get(sceneId);
    if (cached) return cached;
    const list: HeroTreeTwinkle[] = [];
    const n = cfg.twinkleCount;
    for (let i = 0; i < n; i++) {
      // 黄金角伪随机分布，自然均匀不死板
      const frac = (i + 0.5) / n;
      const row = 0.14 + Math.pow(frac, 0.85) * 0.78;
      const angle = i * 2.39996;
      const colOffset = Math.sin(angle) * (0.3 + 0.65 * Math.abs(Math.cos(i * 1.37)));
      list.push({
        row,
        colOffset,
        colorIdx: i % cfg.bulbColors.length,
        phase: (i * 1.73) % (Math.PI * 2),
        speed: 1.8 + (i % 5) * 0.52,
        size: 11 + (i % 4) * 3.5,
        flare: i % 4 === 0,
      });
    }
    this.heroTreeTwinkles.set(sceneId, list);
    return list;
  }

  /**
   * 活化游戏原画中的手绘主圣诞树：
   * 1. 按 24 条水平切片沿悬臂梁曲线随风轻柔摇曳（树底纹丝不动，树冠优雅微晃）
   * 2. 树体叠加错落呼吸闪烁的暖金/红宝石光学彩灯
   * 3. 树顶星星绽放随风微晃的 4 芒镜头光学辉光
   */
  private renderHeroTreeAlive(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    sceneId: string,
    cfg: HeroTreeConfig,
    dx: number,
    dy: number,
    drawW: number,
    drawH: number,
    timeSec: number,
    windStrength: number
  ): void {
    const sprite = this.getOrBuildHeroTreeSprite(sceneId, img, cfg);
    const dstX = dx + cfg.left * drawW;
    const dstY = dy + cfg.top * drawH;
    const dstW = (cfg.right - cfg.left) * drawW;
    const dstH = (cfg.bottom - cfg.top) * drawH;

    // 随风自然阵风摆动（结合风力设置与多频正弦柔和阵风）
    const windBoost = 0.72 + Math.min(1.1, Math.abs(windStrength) / 55);
    const windBias = (windStrength / 100) * cfg.swayPx * 0.45;
    const gustWave =
      Math.sin(timeSec * 1.25) * 0.68 +
      Math.sin(timeSec * 2.15 + 1.1) * 0.22 +
      Math.sin(timeSec * 0.52) * 0.1;
    const tipSwayPx = (gustWave * cfg.swayPx * windBoost + windBias) * (drawH / 768);

    // 1. 水平切片弹性弯曲绘制（24 片，树底 0 偏移，树顶平滑弯曲）
    if (sprite) {
      const slices = 24;
      const srcSliceH = sprite.height / slices;
      const dstSliceH = dstH / slices;
      ctx.save();
      for (let i = 0; i < slices; i++) {
        const rowTop = i / slices;
        // 底座 22% 纹丝不动牢牢扎根原画雪地，仅中上部随微风柔韧摇曳！
        const activeRow = Math.max(0, 1 - rowTop / 0.78);
        const bend = Math.pow(activeRow, 1.85);
        const shiftX = tipSwayPx * bend;
        ctx.drawImage(
          sprite,
          0,
          i * srcSliceH,
          sprite.width,
          srcSliceH + 1,
          dstX + shiftX,
          dstY + i * dstSliceH,
          dstW,
          dstSliceH + 0.9
        );
      }
      ctx.restore();
    }

    // 2. 树体立体呼吸闪烁光学星灯（跟随对应高度的摇曳偏移！）
    const twinkles = this.getOrBuildHeroTreeTwinkles(sceneId, cfg);
    const starBaseX = dx + cfg.starX * drawW;
    const starBaseY = dy + cfg.starY * drawH;
    const scaleK = drawH / 768;

    for (let i = 0; i < twinkles.length; i++) {
      const tw = twinkles[i];
      const bend = Math.pow(1 - tw.row, 1.85);
      const coneHalfW = dstW * (0.07 + Math.pow(tw.row, 0.92) * 0.37);
      const bx = starBaseX + tw.colOffset * coneHalfW + tipSwayPx * bend;
      const by = dstY + tw.row * dstH;
      const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(timeSec * tw.speed + tw.phase));
      const color = cfg.bulbColors[tw.colorIdx];
      drawOpticalGlow(
        ctx,
        bx,
        by,
        tw.size * scaleK * (0.85 + 0.25 * pulse),
        color,
        0.58 * pulse,
        tw.flare && pulse > 0.72
      );
    }

    // 3. 树顶耀眼 4 芒星辉（与树冠顶端同步摇摆呼吸！）
    const starPulse = 0.82 + 0.18 * Math.sin(timeSec * 2.4);
    const sx = starBaseX + tipSwayPx * 0.96;
    const sy = starBaseY;
    drawOpticalGlow(ctx, sx, sy, cfg.starGlowRadius * scaleK * starPulse, '#ffebb0', 0.88 * starPulse, true);
    drawOpticalGlow(ctx, sx, sy, cfg.starGlowRadius * 0.42 * scaleK, '#ffffff', 0.65 * starPulse, false);
  }

  private renderAmbientSceneGlows(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    dc: SceneDepthConfig,
    dx: number,
    dy: number,
    drawW: number,
    drawH: number
  ): void {
    for (let i = 0; i < dc.ambientGlows.length; i++) {
      const g = dc.ambientGlows[i];
      const flicker = 0.84 + 0.16 * Math.sin(timeSec * (2.1 + i * 0.65) + i * 2.1);
      const gx = dx + g.x * drawW;
      const gy = dy + g.y * drawH;
      const gr = g.r * drawW;
      drawOpticalGlow(ctx, gx, gy, gr, g.color, g.intensity * flicker, Boolean(g.flare));
    }
  }

  /** 蜿蜒街道深处的流动夜雾：位于远景灭点附近，柔和吞没远方灯火形成真实空间纵深 */
  private renderStreetMist(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    windStrength: number,
    dc: SceneDepthConfig
  ): void {
    const sprite = getMistCloudSprite();
    const vx = this.width * dc.vanishX + this.parallaxX * 0.32;
    const vy = this.height * dc.vanishY + this.parallaxY * 0.24;

    ctx.save();
    // 1. 远景灭点固定柔雾基座（让远路灯光自然朦胧昏暗）
    const baseMistR = Math.max(this.width * 0.28, 280);
    const baseGrad = ctx.createRadialGradient(vx, vy - this.height * 0.04, 14, vx, vy, baseMistR);
    baseGrad.addColorStop(0, `rgba(145, 174, 214, ${0.26 * dc.mistIntensity})`);
    baseGrad.addColorStop(0.45, `rgba(92, 124, 168, ${0.15 * dc.mistIntensity})`);
    baseGrad.addColorStop(1, 'rgba(40, 62, 102, 0)');
    ctx.fillStyle = baseGrad;
    ctx.beginPath();
    ctx.arc(vx, vy, baseMistR, 0, Math.PI * 2);
    ctx.fill();

    // 2. 缓缓横向飘移的多层山谷薄雾云团
    if (sprite) {
      const windDir = windStrength >= 0 ? 1 : -1;
      const driftSpd = 6 + Math.abs(windStrength) * 0.14;
      for (let i = 0; i < 4; i++) {
        const span = this.width * 0.56;
        const cycle = (((timeSec * driftSpd * (0.65 + i * 0.22) * windDir + i * 190) % span) + span) % span;
        const mx = vx - span * 0.5 + cycle + this.parallaxX * (0.36 + i * 0.08);
        const my = vy - this.height * (0.09 - i * 0.032) + Math.sin(timeSec * 0.5 + i) * 7;
        const mw = this.width * (0.28 + i * 0.06);
        const mh = mw * 0.44;
        const edgeFade = Math.sin((cycle / span) * Math.PI);
        ctx.globalAlpha = dc.mistIntensity * edgeFade * (0.48 - i * 0.06);
        ctx.drawImage(sprite, mx - mw * 0.5, my - mh * 0.5, mw, mh);
      }
    }
    ctx.restore();
  }

  /**
   * 透视纵深跨街中世纪张灯结彩系统（支持按远/近景分层穿插绘制）：
   * - 按 depth 由远及近分层，视差位移随 depth 呈指数递增（0.34x -> 1.18x），立现 3D 立体空间！
   * - 近处：浓郁深绿松枝花环 + 绯红丝绒蝴蝶结 + 中世纪暖金铁艺吊灯 + 炽热星芒光学彩灯
   * - 远处：线径渐细、光晕渐柔、亮度呈指数衰减渐暗，缓缓没入冷蓝夜雾
   */
  private renderStreetGarlandSubset(
    ctx: CanvasRenderingContext2D,
    spans: StreetGarlandSpan[],
    timeSec: number,
    windStrength: number
  ): void {
    const sorted = [...spans].sort((a, b) => a.depth - b.depth);
    const bulbPalette = ['#ffd275', '#ffab40', '#fff0c2', '#ff6454', '#ffcf6b'];

    for (let sIdx = 0; sIdx < sorted.length; sIdx++) {
      const span = sorted[sIdx];
      this.drawSingleStreetGarland(ctx, span, sIdx, timeSec, windStrength, bulbPalette);
    }
  }

  private drawSingleStreetGarland(
    ctx: CanvasRenderingContext2D,
    span: StreetGarlandSpan,
    sIdx: number,
    timeSec: number,
    windStrength: number,
    palette: string[]
  ): void {
    const d = span.depth;
    // 哔站式指数差速视差：近景花环显著快于远景花环，鼠标移动时层层错开！
    const pFactor = 0.28 + Math.pow(d, 1.15) * 0.94;
    const px = this.parallaxX * pFactor;
    const py = this.parallaxY * (pFactor * 0.56);

    const x0 = span.x0 * this.width + px;
    const y0 = span.y0 * this.height + py;
    const x1 = span.x1 * this.width + px;
    const y1 = span.y1 * this.height + py;
    const sagPx = span.sag * this.height;

    // 真实随风微摆（前景摆幅清晰可见，远景柔和收敛）
    const windSwayX =
      (Math.sin(timeSec * (1.35 + sIdx * 0.25) + sIdx * 1.9) * (6 + Math.abs(windStrength) * 0.14) +
        windStrength * 0.12) *
      d;
    const windSwayY = Math.cos(timeSec * 1.8 + sIdx * 1.3) * 2.5 * d;

    const midX = (x0 + x1) * 0.5 + windSwayX;
    const midY = (y0 + y1) * 0.5 + sagPx + windSwayY;

    const sample = (t: number) => {
      const inv = 1 - t;
      return {
        x: inv * inv * x0 + 2 * inv * t * midX + t * t * x1,
        y: inv * inv * y0 + 2 * inv * t * midY + t * t * y1,
      };
    };

    // 随距离指数衰减亮度（实现「灯光由近及远逐渐昏暗」的空气透视）
    const depthAlpha = Math.pow(d, 1.38);

    ctx.save();

    // 1. 悬链缆线 / 纤细有机松枝主干
    if (span.withPineAndRibbon) {
      // 深暗云杉绳芯（纤细自然不显得笨重）
      ctx.strokeStyle = `rgba(10, 32, 20, ${0.46 + d * 0.46})`;
      ctx.lineWidth = Math.max(1.8, 5.2 * d);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(midX, midY, x1, y1);
      ctx.stroke();

      // 细密层次分明的写实常青松针小枝簇 + 薄霜高光
      const clusters = Math.max(22, Math.round(52 * d));
      for (let i = 1; i < clusters; i++) {
        const t = i / clusters;
        const pt = sample(t);
        const ptNext = sample(Math.min(1, t + 0.015));
        const ang = Math.atan2(ptNext.y - pt.y, ptNext.x - pt.x);
        const twigLen = (7 + ((i * 7) % 5)) * d;

        ctx.strokeStyle =
          i % 3 === 0
            ? `rgba(12, 42, 26, ${0.48 + d * 0.45})`
            : i % 3 === 1
              ? `rgba(22, 68, 40, ${0.46 + d * 0.48})`
              : `rgba(34, 88, 52, ${0.42 + d * 0.45})`;
        ctx.lineWidth = Math.max(0.85, 1.55 * d);
        for (const side of [-1, 1]) {
          const a1 = ang + side * (0.62 + (i % 3) * 0.18);
          const a2 = ang + side * (1.05 + (i % 2) * 0.22);
          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y);
          ctx.lineTo(pt.x + Math.cos(a1) * twigLen, pt.y + Math.sin(a1) * twigLen);
          ctx.moveTo(pt.x, pt.y);
          ctx.lineTo(pt.x + Math.cos(a2) * (twigLen * 0.76), pt.y + Math.sin(a2) * (twigLen * 0.76));
          ctx.stroke();
        }
        // 松枝顶细腻微雪点缀
        if (i % 4 === 0 && d > 0.5) {
          ctx.fillStyle = `rgba(226, 240, 255, ${0.34 * d})`;
          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y - 2.2 * d, 4.2 * d, 1.5 * d, ang, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 鲜明绯红丝绒蝴蝶结 + 飘逸红缎带（强化中世纪节庆色彩鲜明度！）
      const bowTs = d > 0.8 ? [0.22, 0.5, 0.78] : [0.32, 0.68];
      for (const bt of bowTs) {
        const bp = sample(bt);
        const bs = 11 * d;
        ctx.save();
        ctx.translate(bp.x, bp.y + 2 * d);
        ctx.rotate(windSwayX * 0.008);
        // 丝带垂尾
        ctx.fillStyle = `rgba(168, 22, 36, ${0.55 + d * 0.42})`;
        ctx.beginPath();
        ctx.moveTo(-bs * 0.25, 0);
        ctx.lineTo(-bs * 0.75, bs * 1.65);
        ctx.lineTo(-bs * 0.12, bs * 1.35);
        ctx.moveTo(bs * 0.25, 0);
        ctx.lineTo(bs * 0.75, bs * 1.65);
        ctx.lineTo(bs * 0.12, bs * 1.35);
        ctx.fill();
        // 丝绒双结
        ctx.fillStyle = `rgba(208, 32, 48, ${0.65 + d * 0.35})`;
        ctx.beginPath();
        ctx.ellipse(-bs * 0.68, 0, bs * 0.72, bs * 0.42, -0.25, 0, Math.PI * 2);
        ctx.ellipse(bs * 0.68, 0, bs * 0.72, bs * 0.42, 0.25, 0, Math.PI * 2);
        ctx.fill();
        // 金线扣心
        ctx.fillStyle = `rgba(246, 200, 92, ${0.7 + d * 0.3})`;
        ctx.beginPath();
        ctx.arc(0, 0, bs * 0.26, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else {
      // 中远景纤细铁丝缆线（渐隐入雾）
      ctx.strokeStyle = `rgba(24, 34, 52, ${0.22 + d * 0.48})`;
      ctx.lineWidth = Math.max(0.8, 1.8 * d);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(midX, midY, x1, y1);
      ctx.stroke();
    }

    // 2. 悬吊中世纪铁艺暖光六角宫灯（仅在近景/近中景跨街花环中央出现）
    if (span.withLantern) {
      const lanternTs = d > 0.85 ? [0.35, 0.65] : [0.5];
      for (let li = 0; li < lanternTs.length; li++) {
        const lp = sample(lanternTs[li]);
        const lScale = d * 1.05;
        const swing = Math.sin(timeSec * 1.7 + sIdx + li * 2.1) * 0.08 + windStrength * 0.0018;
        const flicker = 0.86 + 0.14 * Math.sin(timeSec * 5.2 + li * 3.1 + sIdx);

        ctx.save();
        ctx.translate(lp.x, lp.y + 4 * lScale);
        ctx.rotate(swing);

        // 铁链
        ctx.strokeStyle = '#1b1d24';
        ctx.lineWidth = Math.max(1.2, 2 * lScale);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 12 * lScale);
        ctx.stroke();

        // 暖烛大光晕（物理加色叠加）
        drawOpticalGlow(ctx, 0, 24 * lScale, 46 * lScale, '#ffb142', 0.68 * depthAlpha * flicker, d > 0.8);

        // 锻铁六角中世纪灯顶与灯笼骨架
        ctx.fillStyle = '#1a1b22';
        ctx.beginPath();
        ctx.moveTo(-10 * lScale, 15 * lScale);
        ctx.lineTo(0, 9 * lScale);
        ctx.lineTo(10 * lScale, 15 * lScale);
        ctx.closePath();
        ctx.fill();

        // 暖黄玻璃窗芯
        const glassGrad = ctx.createRadialGradient(0, 23 * lScale, 1, 0, 23 * lScale, 10 * lScale);
        glassGrad.addColorStop(0, '#fff9df');
        glassGrad.addColorStop(0.55, '#ffc857');
        glassGrad.addColorStop(1, '#c96f18');
        ctx.fillStyle = glassGrad;
        ctx.beginPath();
        ctx.moveTo(-7 * lScale, 16 * lScale);
        ctx.lineTo(7 * lScale, 16 * lScale);
        ctx.lineTo(5 * lScale, 32 * lScale);
        ctx.lineTo(-5 * lScale, 32 * lScale);
        ctx.closePath();
        ctx.fill();

        // 黑色铁框筋条
        ctx.strokeStyle = '#14161c';
        ctx.lineWidth = Math.max(1, 1.5 * lScale);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, 16 * lScale);
        ctx.lineTo(0, 32 * lScale);
        ctx.stroke();

        // 底部铁尖饰
        ctx.fillStyle = '#171920';
        ctx.beginPath();
        ctx.moveTo(-5 * lScale, 32 * lScale);
        ctx.lineTo(5 * lScale, 32 * lScale);
        ctx.lineTo(0, 37 * lScale);
        ctx.closePath();
        ctx.fill();

        ctx.restore();
      }
    }

    // 3. 沿悬链垂挂的物理光学暖金/绯红彩灯珠（近处星芒璀璨，越远越小越柔和昏暗！）
    const bulbCount = Math.max(8, Math.round(24 * (0.45 + d * 0.55)));
    for (let i = 1; i < bulbCount; i++) {
      const t = i / bulbCount;
      const pt = sample(t);
      const drop = (span.withPineAndRibbon ? 5.5 : 2.5) * d;
      const bx = pt.x;
      const by = pt.y + drop;

      // 柔和自然闪烁，远灯更柔和朦胧
      const twinkle = 0.68 + 0.32 * Math.sin(timeSec * (2.6 + (i % 4) * 0.65) + i * 1.7 + sIdx * 2.3);
      const color = d < 0.45 ? '#ffc470' : palette[(i + sIdx * 2) % palette.length];
      const glowR = (10 + 18 * d) * (0.9 + 0.14 * twinkle);
      const alpha = depthAlpha * (0.52 + 0.44 * twinkle);

      // 近景高光灯带微弱镜头十字衍射星芒，远景无星芒只留柔和雾光
      const withFlare = d >= 0.72 && i % 3 === 0;
      drawOpticalGlow(ctx, bx, by, glowR, color, alpha, withFlare);

      // 灯丝亮芯
      ctx.fillStyle = `rgba(255, 250, 232, ${Math.min(1, alpha * 1.15)})`;
      ctx.beginPath();
      ctx.arc(bx, by, Math.max(0.85, 2.1 * d), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /** 前景屏幕极角的失焦覆雪松枝（模拟站在冬夜檐下/树梢后向外望去的立体纵深构图） */
  private drawForegroundCornerBough(
    ctx: CanvasRenderingContext2D,
    originX: number,
    originY: number,
    side: 1 | -1,
    sway: number
  ): void {
    ctx.save();
    ctx.translate(originX, originY);
    ctx.scale(side, 1);
    ctx.rotate(sway * 0.005);

    const len = Math.min(220, this.width * 0.15);
    // 轻微失焦暗绿剪影主枝
    ctx.strokeStyle = 'rgba(7, 22, 18, 0.86)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 12);
    ctx.quadraticCurveTo(len * 0.45, 28, len, 46);
    ctx.stroke();

    // 放射状前景失焦松针簇
    for (let i = 0; i < 18; i++) {
      const f = i / 17;
      const bx = f * len;
      const by = 12 + f * 34 + Math.sin(f * Math.PI) * 5;
      const nLen = (34 - f * 18) * (0.85 + (i % 3) * 0.12);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(9, 28, 22, 0.72)' : 'rgba(15, 42, 30, 0.62)';
      ctx.lineWidth = 3.2 - f * 1.2;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + nLen * 0.55, by + nLen * 0.82);
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - nLen * 0.28, by + nLen * 0.9);
      ctx.stroke();

      // 枝顶冷白微雪高光
      if (i % 2 === 0) {
        ctx.fillStyle = 'rgba(195, 218, 245, 0.24)';
        ctx.beginPath();
        ctx.ellipse(bx + 4, by - 2, 11 - f * 5, 3.2, 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private renderProceduralThemeBackdrop(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    settings: WallpaperSettings,
    preset: string
  ): void {
    const palettes: Record<string, [string, string, string, string]> = {
      'frozen-river': ['#060d20', '#11254d', '#244575', '#172a4a'],
      'fireside-chalet': ['#150c1d', '#3a1b24', '#7a3c29', '#2b1922'],
      'alpine-twilight': ['#101530', '#2a2752', '#5c4b75', '#252645'],
      'frosty-pine-dawn': ['#1f3652', '#476d91', '#8cb0cf', '#5a7ea1'],
    };
    const [c0, c1, c2, c3] = palettes[preset] ?? palettes['frozen-river'];
    const grad = ctx.createLinearGradient(0, 0, 0, this.height);
    grad.addColorStop(0, c0);
    grad.addColorStop(0.42, c1);
    grad.addColorStop(0.8, c2);
    grad.addColorStop(1, c3);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    if (preset === 'frozen-river' && settings.auroraIntensity > 5) {
      this.renderAurora(ctx, timeSec, (settings.auroraIntensity / 100) * 0.65);
    }
    if (preset !== 'frosty-pine-dawn') {
      this.renderStars(ctx, timeSec);
      this.renderMoon(ctx);
    }
    this.renderMountains(ctx);
    this.renderMidForest(ctx, timeSec);
  }

  /**
   * 绘制近中景地标层：
   * - 原生 7 层场景：Layer 4 (0.76×) 起伏雪地广场、蜿蜒暖灯雪路（带远行红雪橇）与真 3D 体积投影立体主角圣诞树
   *   （穿插在中景飘雪之后、前景松树翼之前，形成极强前后穿插景深！）
   * - 程序化绘本模式：固定木屋与背景树
   * - 可选极简右上角时钟
   */
  public renderLandmarks(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    settings: WallpaperSettings,
    forceTransparent = false,
    overrideWallpaperId?: string
  ): void {
    const activeId = overrideWallpaperId ?? settings.wallpaperId;
    if (!forceTransparent && activeId !== 'transparent') {
      const item = getWallpaperById(activeId);
      if (item.category === 'native' && item.nativeThemeId) {
        this.nativeScenes.renderGroundPlazaAndHeroTree(
          ctx,
          item.nativeThemeId,
          timeSec,
          this.parallaxX,
          this.parallaxY,
          settings.windStrength
        );
      } else if (activeId === 'procedural-winterglow') {
        this.renderHouse(ctx, timeSec, settings.houseLightsOn);
        this.renderChristmasTree(ctx, timeSec, settings.treeLightMode);
      }
    }
    if (settings.showCountdown) {
      this.renderCountdownWidget(ctx, timeSec);
    }
  }

  private renderAurora(ctx: CanvasRenderingContext2D, t: number, intensity: number): void {
    this.auroraRenderer.render(
      ctx,
      this.width,
      this.height,
      t,
      {
        colors: ['rgba(70, 238, 185, 0.34)', 'rgba(65, 175, 255, 0.24)', 'rgba(155, 118, 255, 0.16)'],
        maxHeightRatio: 0.44,
        opacity: 0.88,
      },
      intensity,
      this.parallaxX,
      this.parallaxY
    );
  }

  private renderStars(ctx: CanvasRenderingContext2D, t: number): void {
    const px = this.parallaxX * 0.06;
    const py = this.parallaxY * 0.06;
    ctx.save();
    for (const s of this.stars) {
      const alpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x + px, s.y + py, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private renderShootingStars(ctx: CanvasRenderingContext2D): void {
    if (this.shootingStars.length === 0) return;
    ctx.save();
    for (const s of this.shootingStars) {
      const progress = s.life / s.maxLife;
      const alpha = Math.sin(progress * Math.PI);
      const tailX = s.x - s.vx * 0.14;
      const tailY = s.y - s.vy * 0.14;
      const grad = ctx.createLinearGradient(s.x, s.y, tailX, tailY);
      grad.addColorStop(0, `rgba(255, 250, 232, ${alpha})`);
      grad.addColorStop(1, 'rgba(180, 225, 255, 0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(tailX, tailY);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderMoon(ctx: CanvasRenderingContext2D): void {
    const mx = this.width * 0.56 + this.parallaxX * 0.1;
    const my = this.height * 0.19 + this.parallaxY * 0.1;
    const r = Math.min(44, Math.max(26, this.width * 0.025));

    ctx.save();
    const halo = ctx.createRadialGradient(mx, my, r * 0.5, mx, my, r * 5.2);
    halo.addColorStop(0, 'rgba(255, 244, 210, 0.42)');
    halo.addColorStop(0.35, 'rgba(195, 220, 255, 0.14)');
    halo.addColorStop(1, 'rgba(120, 165, 235, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(mx, my, r * 5.2, 0, Math.PI * 2);
    ctx.fill();

    const moonGrad = ctx.createRadialGradient(mx - r * 0.25, my - r * 0.25, r * 0.15, mx, my, r);
    moonGrad.addColorStop(0, '#fffdf5');
    moonGrad.addColorStop(0.7, '#faecc8');
    moonGrad.addColorStop(1, '#e6d2a4');
    ctx.fillStyle = moonGrad;
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private renderMountains(ctx: CanvasRenderingContext2D): void {
    const baseY = this.getGroundBaseY();
    const px = this.parallaxX * 0.16;
    const py = this.parallaxY * 0.1;

    ctx.save();
    // 远层雪山
    ctx.beginPath();
    ctx.moveTo(-80, this.height);
    const farPeaks = [
      [-0.05, 0.56],
      [0.12, 0.43],
      [0.27, 0.54],
      [0.44, 0.39],
      [0.61, 0.51],
      [0.77, 0.41],
      [0.94, 0.52],
      [1.08, 0.46],
    ];
    for (const [rx, ry] of farPeaks) {
      ctx.lineTo(rx * this.width + px, ry * this.height + py);
    }
    ctx.lineTo(this.width + 80, this.height);
    ctx.closePath();

    const farGrad = ctx.createLinearGradient(0, this.height * 0.38, 0, baseY);
    farGrad.addColorStop(0, '#2a416b');
    farGrad.addColorStop(0.6, '#1a2c50');
    farGrad.addColorStop(1, '#13213e');
    ctx.fillStyle = farGrad;
    ctx.fill();

    // 近层柔和雪丘
    const px2 = this.parallaxX * 0.28;
    ctx.beginPath();
    ctx.moveTo(-80, this.height);
    ctx.quadraticCurveTo(this.width * 0.18 + px2, baseY - 125, this.width * 0.42 + px2, baseY - 48);
    ctx.quadraticCurveTo(this.width * 0.68 + px2, baseY - 135, this.width * 1.08 + px2, baseY - 38);
    ctx.lineTo(this.width + 80, this.height);
    ctx.closePath();

    const hillGrad = ctx.createLinearGradient(0, baseY - 135, 0, baseY + 20);
    hillGrad.addColorStop(0, '#233b63');
    hillGrad.addColorStop(1, '#142442');
    ctx.fillStyle = hillGrad;
    ctx.fill();
    ctx.restore();
  }

  private renderMidForest(ctx: CanvasRenderingContext2D, timeSec: number): void {
    const baseY = this.getGroundBaseY() + 8;
    const px = this.parallaxX * 0.38;
    const treeSpecs = [
      { rx: 0.04, h: 115, w: 46 },
      { rx: 0.09, h: 86, w: 36 },
      { rx: 0.34, h: 92, w: 38 },
      { rx: 0.39, h: 70, w: 30 },
      { rx: 0.51, h: 82, w: 34 },
      { rx: 0.57, h: 105, w: 42 },
      { rx: 0.63, h: 74, w: 32 },
      { rx: 0.91, h: 112, w: 46 },
      { rx: 0.96, h: 88, w: 36 },
    ];

    ctx.save();
    for (const sp of treeSpecs) {
      const tx = sp.rx * this.width + px;
      const ty = baseY - 22;
      this.drawSilhouettePine(ctx, tx, ty, sp.w, sp.h);
    }

    // 远景雪地暖灯点缀（小镇远方炉火感）
    const distantLights = [0.45, 0.47, 0.66, 0.675];
    for (let i = 0; i < distantLights.length; i++) {
      const lx = distantLights[i] * this.width + px;
      const ly = baseY - 34 - (i % 2) * 6;
      const flicker = 0.65 + 0.35 * Math.sin(timeSec * 2.5 + i * 1.9);
      const glow = ctx.createRadialGradient(lx, ly, 1, lx, ly, 14);
      glow.addColorStop(0, `rgba(255, 212, 128, ${0.8 * flicker})`);
      glow.addColorStop(1, 'rgba(255, 180, 90, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lx, ly, 14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawSilhouettePine(ctx: CanvasRenderingContext2D, cx: number, baseY: number, w: number, h: number): void {
    const layers = 3;
    for (let i = 0; i < layers; i++) {
      const topY = baseY - h + i * (h * 0.25);
      const botY = topY + h * 0.44;
      const halfW = (w * (0.45 + i * 0.32)) * 0.5;

      ctx.fillStyle = '#152946';
      ctx.beginPath();
      ctx.moveTo(cx, topY);
      ctx.lineTo(cx - halfW, botY);
      ctx.lineTo(cx + halfW, botY);
      ctx.closePath();
      ctx.fill();

      // 树梢轻雪高光
      ctx.fillStyle = 'rgba(220, 238, 255, 0.28)';
      ctx.beginPath();
      ctx.moveTo(cx, topY);
      ctx.lineTo(cx - halfW * 0.55, topY + (botY - topY) * 0.42);
      ctx.quadraticCurveTo(cx, topY + (botY - topY) * 0.34, cx + halfW * 0.55, topY + (botY - topY) * 0.42);
      ctx.closePath();
      ctx.fill();
    }
  }

  private renderHouse(ctx: CanvasRenderingContext2D, timeSec: number, lightsOn: boolean): void {
    const { cx, baseY, w, h } = this.getHouseGeometry();
    const left = cx - w * 0.46;
    const top = baseY - h;
    const bodyW = w * 0.92;

    ctx.save();

    // 1. 烟囱炊烟粒子（在屋顶后方）
    for (const p of this.smokePuffs) {
      const grad = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.r);
      grad.addColorStop(0, `rgba(235, 242, 255, ${p.alpha})`);
      grad.addColorStop(1, 'rgba(210, 225, 250, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. 窗灯投射在雪地上的暖橘色光斑
    if (lightsOn) {
      const pulse = 0.92 + 0.08 * Math.sin(timeSec * 3.2);
      const groundGlow = ctx.createRadialGradient(cx, baseY + 4, 10, cx, baseY + 12, w * 0.92);
      groundGlow.addColorStop(0, `rgba(255, 196, 105, ${0.34 * pulse})`);
      groundGlow.addColorStop(0.55, `rgba(255, 165, 80, ${0.12 * pulse})`);
      groundGlow.addColorStop(1, 'rgba(255, 150, 60, 0)');
      ctx.fillStyle = groundGlow;
      ctx.beginPath();
      ctx.ellipse(cx, baseY + 8, w * 0.92, 42, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. 石头烟囱
    const chimW = w * 0.13;
    const chimH = h * 0.5;
    const chimX = cx + w * 0.21;
    const chimY = top - h * 0.44;
    ctx.fillStyle = '#4e4249';
    ctx.fillRect(chimX, chimY, chimW, chimH);
    ctx.fillStyle = '#edf5ff';
    ctx.beginPath();
    ctx.roundRect(chimX - 3, chimY - 4, chimW + 6, 8, 4);
    ctx.fill();

    // 4. 木屋主体墙面
    const wallGrad = ctx.createLinearGradient(left, top, left, baseY);
    wallGrad.addColorStop(0, '#5d372c');
    wallGrad.addColorStop(1, '#3d221c');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(left, top, bodyW, h);

    // 水平木纹线条
    ctx.strokeStyle = 'rgba(25, 12, 10, 0.35)';
    ctx.lineWidth = 1.2;
    for (let y = top + 14; y < baseY; y += 14) {
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(left + bodyW, y);
      ctx.stroke();
    }

    // 5. 拱顶木门
    const doorW = bodyW * 0.22;
    const doorH = h * 0.46;
    const doorX = cx - doorW * 0.5;
    const doorY = baseY - doorH;
    ctx.fillStyle = '#331a14';
    ctx.beginPath();
    ctx.roundRect(doorX, doorY, doorW, doorH, [doorW * 0.5, doorW * 0.5, 0, 0]);
    ctx.fill();

    // 门上的迷你圣诞花环
    ctx.strokeStyle = '#2d7a47';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, doorY + doorH * 0.36, doorW * 0.26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#e63946';
    ctx.beginPath();
    ctx.arc(cx, doorY + doorH * 0.36 - doorW * 0.26, 3, 0, Math.PI * 2);
    ctx.fill();

    // 6. 左右温暖格栅窗
    const winW = bodyW * 0.22;
    const winH = h * 0.32;
    const winPositions = [
      [left + bodyW * 0.11, top + h * 0.36],
      [left + bodyW * 0.67, top + h * 0.36],
    ];
    for (const [wx, wy] of winPositions) {
      if (lightsOn) {
        const wGlow = ctx.createRadialGradient(wx + winW / 2, wy + winH / 2, 4, wx + winW / 2, wy + winH / 2, winW * 1.45);
        wGlow.addColorStop(0, 'rgba(255, 214, 118, 0.55)');
        wGlow.addColorStop(1, 'rgba(255, 180, 80, 0)');
        ctx.fillStyle = wGlow;
        ctx.beginPath();
        ctx.arc(wx + winW / 2, wy + winH / 2, winW * 1.45, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = lightsOn ? '#ffd778' : '#1b2c49';
      ctx.fillRect(wx, wy, winW, winH);

      // 窗框木格
      ctx.strokeStyle = '#3a1f18';
      ctx.lineWidth = 2.6;
      ctx.strokeRect(wx, wy, winW, winH);
      ctx.beginPath();
      ctx.moveTo(wx + winW / 2, wy);
      ctx.lineTo(wx + winW / 2, wy + winH);
      ctx.moveTo(wx, wy + winH / 2);
      ctx.lineTo(wx + winW, wy + winH / 2);
      ctx.stroke();

      // 窗台小积雪
      ctx.fillStyle = '#edf5ff';
      ctx.beginPath();
      ctx.roundRect(wx - 3, wy + winH - 2, winW + 6, 6, 3);
      ctx.fill();
    }

    // 7. 阁楼圆形小窗
    const atticR = w * 0.065;
    const atticY = top - h * 0.16;
    ctx.fillStyle = lightsOn ? '#ffde8a' : '#1a2a47';
    ctx.beginPath();
    ctx.arc(cx, atticY, atticR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3a1f18';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 8. 积雪坡屋顶
    const roofPeakY = top - h * 0.52;
    ctx.fillStyle = '#4a2923';
    ctx.beginPath();
    ctx.moveTo(cx, roofPeakY);
    ctx.lineTo(cx - w * 0.56, top + 8);
    ctx.lineTo(cx + w * 0.56, top + 8);
    ctx.closePath();
    ctx.fill();

    // 蓬松厚雪顶覆盖
    const roofSnowGrad = ctx.createLinearGradient(0, roofPeakY - 6, 0, top + 12);
    roofSnowGrad.addColorStop(0, '#ffffff');
    roofSnowGrad.addColorStop(1, '#cfe2f8');
    ctx.fillStyle = roofSnowGrad;
    ctx.beginPath();
    ctx.moveTo(cx, roofPeakY - 6);
    ctx.lineTo(cx - w * 0.59, top + 6);
    ctx.quadraticCurveTo(cx - w * 0.52, top + 18, cx - w * 0.42, top + 9);
    ctx.lineTo(cx, roofPeakY + 12);
    ctx.lineTo(cx + w * 0.42, top + 9);
    ctx.quadraticCurveTo(cx + w * 0.52, top + 18, cx + w * 0.59, top + 6);
    ctx.closePath();
    ctx.fill();

    // 屋檐垂挂暖色迷你彩灯
    if (lightsOn) {
      const eaveCount = 9;
      for (let i = 0; i < eaveCount; i++) {
        const frac = i / (eaveCount - 1);
        const ex = cx - w * 0.48 + frac * w * 0.96;
        const ey = top + 10 + Math.sin(frac * Math.PI * 3) * 2.5;
        const glowAlpha = 0.65 + 0.35 * Math.sin(timeSec * 3.5 + i * 0.8);
        ctx.fillStyle = i % 2 === 0 ? `rgba(255, 224, 130, ${glowAlpha})` : `rgba(255, 118, 108, ${glowAlpha})`;
        ctx.beginPath();
        ctx.arc(ex, ey, 2.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private renderChristmasTree(ctx: CanvasRenderingContext2D, timeSec: number, mode: TreeLightMode): void {
    const { cx, baseY, w, h } = this.getTreeGeometry();
    const topY = baseY - h;

    ctx.save();
    // 以树底为中心做轻微弹簧摇晃
    ctx.translate(cx, baseY);
    ctx.rotate(this.treeShakeAngle);
    ctx.translate(-cx, -baseY);

    // 1. 树身散发在雪地与周围的暖光晕
    const auraColor = mode === 'aurora' ? 'rgba(92, 220, 235, 0.22)' : 'rgba(255, 206, 110, 0.22)';
    const aura = ctx.createRadialGradient(cx, baseY - h * 0.45, 20, cx, baseY - h * 0.45, w * 0.92);
    aura.addColorStop(0, auraColor);
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, baseY - h * 0.45, w * 0.92, 0, Math.PI * 2);
    ctx.fill();

    // 2. 树干
    const trunkW = w * 0.14;
    const trunkH = h * 0.14;
    ctx.fillStyle = '#4a2b1c';
    ctx.fillRect(cx - trunkW / 2, baseY - trunkH, trunkW, trunkH);

    // 3. 五层松枝与边缘柔和积雪
    const layers = 5;
    for (let i = layers - 1; i >= 0; i--) {
      const frac = i / (layers - 1);
      const tierTop = topY + h * (0.04 + frac * 0.56);
      const tierBot = tierTop + h * (0.28 + frac * 0.08);
      const halfW = w * (0.16 + frac * 0.34);

      const pineGrad = ctx.createLinearGradient(cx, tierTop, cx, tierBot);
      pineGrad.addColorStop(0, '#1e5b42');
      pineGrad.addColorStop(0.65, '#134231');
      pineGrad.addColorStop(1, '#0b2b20');

      ctx.fillStyle = pineGrad;
      ctx.beginPath();
      ctx.moveTo(cx, tierTop);
      ctx.quadraticCurveTo(cx - halfW * 0.45, (tierTop + tierBot) * 0.58, cx - halfW, tierBot);
      ctx.quadraticCurveTo(cx, tierBot + 14, cx + halfW, tierBot);
      ctx.quadraticCurveTo(cx + halfW * 0.45, (tierTop + tierBot) * 0.58, cx, tierTop);
      ctx.closePath();
      ctx.fill();

      // 树枝边缘柔白积雪
      ctx.strokeStyle = 'rgba(232, 245, 255, 0.62)';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - halfW * 0.92, tierBot - 1);
      ctx.quadraticCurveTo(cx - halfW * 0.42, tierBot + 7, cx, tierBot + 3);
      ctx.quadraticCurveTo(cx + halfW * 0.42, tierBot + 7, cx + halfW * 0.92, tierBot - 1);
      ctx.stroke();
    }

    // 4. 树下彩色圣诞礼盒
    this.drawGiftBox(ctx, cx - w * 0.24, baseY - 2, 26, 20, '#d93848', '#ffd166');
    this.drawGiftBox(ctx, cx + w * 0.14, baseY - 1, 22, 18, '#2b8a6e', '#ffe49e');
    this.drawGiftBox(ctx, cx + w * 0.29, baseY, 18, 14, '#457b9d', '#ff6b6b');

    // 5. 缠绕彩灯点阵
    for (let i = 0; i < this.treeBulbs.length; i++) {
      const b = this.treeBulbs[i];
      const bx = cx + b.relX * (w * 0.47);
      const by = topY + h * (0.08 + b.relY * 0.78);

      let color = '#ffe082';
      let glow = 0.75;
      if (mode === 'warm') {
        glow = 0.55 + 0.45 * Math.sin(timeSec * 2.4 + b.phase);
        color = b.colorIdx % 2 === 0 ? '#ffe082' : '#ffb86c';
      } else if (mode === 'festive') {
        const activeIdx = Math.floor(timeSec * 3.5 + i) % FESTIVE_COLORS.length;
        color = FESTIVE_COLORS[b.colorIdx];
        glow = activeIdx === b.colorIdx ? 1.0 : 0.48;
      } else if (mode === 'aurora') {
        color = AURORA_COLORS[b.colorIdx];
        glow = 0.55 + 0.45 * Math.sin(timeSec * 2.8 - b.relY * 6 + b.phase);
      } else {
        // twinkle
        color = i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? '#ffe89c' : '#a8dcff';
        glow = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(timeSec * 5.2 + b.phase * 2.1), 2);
      }

      const lg = ctx.createRadialGradient(bx, by, 0.5, bx, by, 10);
      lg.addColorStop(0, color);
      lg.addColorStop(1, 'rgba(255, 220, 130, 0)');
      ctx.globalAlpha = glow;
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(bx, by, 10, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = Math.min(1, glow + 0.25);
      ctx.fillStyle = '#fffdf5';
      ctx.beginPath();
      ctx.arc(bx, by, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 6. 树顶璀璨五角星
    const starY = topY + h * 0.03;
    const starPulse = 0.85 + 0.15 * Math.sin(timeSec * 3.2);
    const starHalo = ctx.createRadialGradient(cx, starY, 2, cx, starY, 34 * starPulse);
    starHalo.addColorStop(0, 'rgba(255, 244, 175, 0.92)');
    starHalo.addColorStop(0.45, 'rgba(255, 206, 95, 0.36)');
    starHalo.addColorStop(1, 'rgba(255, 190, 70, 0)');
    ctx.fillStyle = starHalo;
    ctx.beginPath();
    ctx.arc(cx, starY, 34 * starPulse, 0, Math.PI * 2);
    ctx.fill();

    this.drawFivePointStar(ctx, cx, starY, 13, 5.5, '#ffe680');

    ctx.restore();
  }

  private drawGiftBox(
    ctx: CanvasRenderingContext2D,
    x: number,
    baseY: number,
    w: number,
    h: number,
    boxColor: string,
    ribbonColor: string
  ): void {
    const top = baseY - h;
    ctx.fillStyle = boxColor;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, top, w, h, 3);
    ctx.fill();
    ctx.fillStyle = ribbonColor;
    ctx.fillRect(x - 2.2, top, 4.4, h);
    ctx.fillRect(x - w / 2, top + h * 0.42, w, 4);
  }

  private drawFivePointStar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    outerR: number,
    innerR: number,
    color: string
  ): void {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  private renderCountdownWidget(ctx: CanvasRenderingContext2D, _timeSec: number): void {
    const now = new Date();
    const year = now.getFullYear();
    const isChristmasDay = now.getMonth() === 11 && now.getDate() === 25;
    let target = new Date(year, 11, 25, 0, 0, 0);
    if (now.getTime() > target.getTime() && !isChristmasDay) {
      target = new Date(year + 1, 11, 25, 0, 0, 0);
    }

    const diffMs = Math.max(0, target.getTime() - now.getTime());
    const days = Math.floor(diffMs / 86400000);
    const hours = Math.floor((diffMs % 86400000) / 3600000);
    const mins = Math.floor((diffMs % 3600000) / 60000);
    const secs = Math.floor((diffMs % 60000) / 1000);

    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const dateStr = `${now.getMonth() + 1}月${now.getDate()}日 · ${weekDays[now.getDay()]}`;

    const rightX = this.width - 36;
    const topY = 44;

    ctx.save();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(5, 12, 28, 0.72)';
    ctx.shadowBlur = 12;

    // 实时时间
    ctx.font = '300 46px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 250, 238, 0.92)';
    ctx.fillText(`${hh}:${mm}`, rightX, topY);

    // 日期
    ctx.font = '400 13px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = 'rgba(220, 234, 255, 0.8)';
    ctx.fillText(dateStr, rightX, topY + 52);

    // 圣诞节倒计时
    ctx.font = '500 13px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#ffe194';
    const countdownText = isChristmasDay
      ? '✨ Merry Christmas! 圣诞快乐 ✨'
      : `🎄 距圣诞节还有 ${days} 天 ${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    ctx.fillText(countdownText, rightX, topY + 74);

    ctx.restore();
  }
}
