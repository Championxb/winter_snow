import * as THREE from 'three';
import type { TreeLightMode } from '../types';
import {
  buildAlpineTerrain,
  create3DChristmasTreeEntity,
  create3DSleighTeamEntity,
  createAlpineChapelEntity,
  createAlpineCottageEntity,
  createBackgroundPineForest,
  createGlassConservatoryEntity,
  createSkyAndAuroraDome,
  type ThreeBuildingEntity,
  type ThreeSleighEntity,
  type ThreeTreeEntity,
} from './ThreeEntities';
import { loadThreeWorldAssets, type Loaded3DAssetPack } from './ThreeAssetLoader';
import {
  applyTerrainAndRiverPBR,
  createGLBBackgroundForest,
  createGLBBuildingEntity,
  createGLBChristmasTreeEntity,
  createGLBSleighTeamEntity,
  createStreetLampProp,
  enhanceConservatoryWithLantern,
} from './ThreeGLBBuilders';

export interface ThreeClickResult {
  kind: 'building' | 'tree' | 'none';
  id?: string;
  label?: string;
  lit?: boolean;
  screenX?: number;
  screenY?: number;
}

export interface ThreePlaceTreeResult {
  placed: boolean;
  id?: string;
  x?: number;
  y?: number;
  z?: number;
  depthScale?: number;
}

interface ChimneySmoke3D {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  baseScale: number;
  driftPhase: number;
}

/** 生成极柔和的多层径向高斯羽化炊烟贴图（替代硬边圆球，无 DOM 环境自动安全返回 null） */
function createSoftSmokeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;

  // 多团偏心柔雾叠合，形成自然棉花云絮般的羽化边缘（零硬圈！）
  const blobs: Array<[number, number, number, number]> = [
    [0, 0, size * 0.48, 0.42],
    [-size * 0.12, size * 0.06, size * 0.34, 0.28],
    [size * 0.13, -size * 0.05, size * 0.32, 0.26],
    [size * 0.02, -size * 0.12, size * 0.30, 0.22],
  ];
  for (const [ox, oy, r, a] of blobs) {
    const g = ctx.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r);
    g.addColorStop(0.0, `rgba(240, 246, 255, ${a})`);
    g.addColorStop(0.38, `rgba(224, 236, 252, ${a * 0.55})`);
    g.addColorStop(0.72, `rgba(208, 224, 248, ${a * 0.16})`);
    g.addColorStop(1.0, 'rgba(200, 218, 245, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const TREE_MODES: TreeLightMode[] = ['festive', 'warm', 'aurora', 'twinkle'];
const MODE_COLORS: Record<TreeLightMode, THREE.Color[]> = {
  festive: [
    new THREE.Color('#ffd66e'),
    new THREE.Color('#ff5258'),
    new THREE.Color('#ffae42'),
    new THREE.Color('#4cd68a'),
    new THREE.Color('#fff0bc'),
  ],
  warm: [
    new THREE.Color('#ffd678'),
    new THREE.Color('#ffba52'),
    new THREE.Color('#ffebc0'),
    new THREE.Color('#ffaa3d'),
    new THREE.Color('#ffe49e'),
  ],
  aurora: [
    new THREE.Color('#64f0d8'),
    new THREE.Color('#58c4f6'),
    new THREE.Color('#a488ff'),
    new THREE.Color('#80ffdb'),
    new THREE.Color('#d2a8ff'),
  ],
  twinkle: [
    new THREE.Color('#ffffff'),
    new THREE.Color('#ffe89c'),
    new THREE.Color('#b6e0ff'),
    new THREE.Color('#ffd278'),
    new THREE.Color('#fff7dc'),
  ],
};

/**
 * 100% 真 3D 实体冬夜圣诞世界实时渲染与交互引擎（基于开源 Three.js）
 * - 独立离屏 WebGLRenderer（ACESFilmicToneMapping + PCFSoftShadowMap）高速合成至主 2D Canvas
 * - 真 3D 锐利阿尔卑斯雪峰、起伏雪谷与镜面微反光冰河
 * - 近景玻璃壁炉暖房 + 中/远景多座木屋与尖顶钟楼教堂（全部为独立 3D 实体，射线点击真实开关 PointLight，零黑遮罩！）
 * - 真 3D 立体圣诞树支持射线命中任意远/中/近景 3D 地形自由种植（真透视近大远小与前后遮挡）
 * - 真 3D 精细立体圣诞老人与 4 匹奔跑驯鹿雪橇沿 3D 样条曲线飞越雪峰山谷
 * - 在无 WebGL / Vitest jsdom 环境下自动安全降级，所有状态与交互接口零报错可用
 */
export class ThreeWorldEngine {
  private width = 1280;
  private height = 720;

  private canvas: HTMLCanvasElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private webglInitAttempted = false;
  private webglActive = false;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();

  private terrainMesh: THREE.Mesh;
  private riverMesh: THREE.Mesh;
  private forestGroup: THREE.Group;
  private streetLampsGroup = new THREE.Group();
  private buildings: ThreeBuildingEntity[] = [];
  private trees: ThreeTreeEntity[] = [];
  private sleigh: ThreeSleighEntity;
  private auroraUniforms: { uTime: { value: number }; uIntensity: { value: number } };
  private starsPoints: THREE.Points;

  private assets: Loaded3DAssetPack | null = null;
  private hdriApplied = false;
  private assetsLoadingStarted = false;

  private smokePuffs: ChimneySmoke3D[] = [];
  private smokeTexture: THREE.CanvasTexture | null = createSoftSmokeTexture();
  private smokeAccum = 0;

  // 平滑 3D 相机轨道视差状态
  private camX = 0;
  private camY = 6.2;
  private targetCamX = 0;
  private targetCamY = 6.2;
  private lookX = 0;
  private lookY = 3.2;

  private treeIdSeq = 1;
  private nextAutoSleighSec = 52;
  private globalHouseLights = true;

  constructor(width: number, height: number) {
    this.width = Math.max(320, Math.round(width));
    this.height = Math.max(240, Math.round(height));

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#0e1c38', 0.0078);

    this.camera = new THREE.PerspectiveCamera(44, this.width / Math.max(1, this.height), 0.3, 220);
    this.camera.position.set(0, 6.2, 23.5);
    this.camera.lookAt(0, 3.2, -14);

    // 1. 电影级三点极夜光照系统（暮蓝天穹半球光 + 暖金月霞主光投射阴影 + 冷蓝背光轮廓）
    const hemi = new THREE.HemisphereLight('#86b4f2', '#1a2848', 0.96);
    this.scene.add(hemi);

    const keyDir = new THREE.DirectionalLight('#ffd8ac', 1.55);
    keyDir.position.set(-22, 26, 18);
    keyDir.castShadow = true;
    keyDir.shadow.mapSize.set(1024, 1024);
    keyDir.shadow.camera.near = 2;
    keyDir.shadow.camera.far = 85;
    keyDir.shadow.camera.left = -28;
    keyDir.shadow.camera.right = 28;
    keyDir.shadow.camera.top = 24;
    keyDir.shadow.camera.bottom = -18;
    keyDir.shadow.bias = -0.0008;
    this.scene.add(keyDir);

    const rimDir = new THREE.DirectionalLight('#6ca0eb', 0.62);
    rimDir.position.set(24, 14, -22);
    this.scene.add(rimDir);

    // 2. 真 3D 星空穹顶 + 零接缝 WebGL 体积北极光天幕
    const skyPack = createSkyAndAuroraDome();
    this.auroraUniforms = skyPack.auroraUniforms;
    this.starsPoints = skyPack.starsPoints;
    this.scene.add(skyPack.skyGroup);

    // 3. 真 3D 锐利阿尔卑斯雪峰与起伏雪谷 + 镜面微反光冰溪（加载完成后自动热贴 1K PBR 雪地与冰川！）
    const { terrainMesh, riverMesh } = buildAlpineTerrain();
    this.terrainMesh = terrainMesh;
    this.riverMesh = riverMesh;
    this.scene.add(terrainMesh);
    this.scene.add(riverMesh);

    // 4. 远中景自然覆雪 3D 云杉林（加载完成后自动替换为 Quaternius 覆雪云杉 + 深绿云杉 GLB！）
    this.forestGroup = createBackgroundPineForest();
    this.scene.add(this.forestGroup);
    this.scene.add(this.streetLampsGroup);

    // 5. 近、中、远景 6 座独立真 3D 实体建筑（全部支持点击射线真实开关 PointLight，零黑遮罩！）
    const buildingList: ThreeBuildingEntity[] = [
      createGlassConservatoryEntity('ab-3d-conservatory', 6.8, 4.2, -0.44),
      createAlpineCottageEntity('ab-3d-cottage-near-left', '左侧石阶大木屋', -9.4, 2.4, 1.08, 0.48),
      createAlpineCottageEntity('ab-3d-cottage-mid-left', '半山坡圣诞木屋', -14.2, -7.8, 0.96, 0.36),
      createAlpineCottageEntity('ab-3d-cottage-far-left', '雪谷梯田暖木屋', -7.6, -16.5, 0.84, 0.25),
      createAlpineChapelEntity('ab-3d-chapel-far', -15.8, -24.5, 1.15, 0.42),
      createAlpineCottageEntity('ab-3d-cottage-mid-right', '右坡林间圣诞屋', 15.2, -15.2, 0.92, -0.52),
    ];
    for (const b of buildingList) {
      this.buildings.push(b);
      this.scene.add(b.group);
    }

    // 6. 主角真 3D 立体圣诞树（优雅稳扎于右侧玻璃暖房左前方开阔洁白雪坡，完全避开左前清透冰溪）
    const heroTree = create3DChristmasTreeEntity('hero-3d-tree', 1.65, 7.8, 1.04, 'festive', true, 20261225);
    this.trees.push(heroTree);
    this.scene.add(heroTree.group);

    // 7. 真 3D 精细立体圣诞老人与 4 匹奔跑驯鹿雪橇队
    this.sleigh = create3DSleighTeamEntity();
    this.scene.add(this.sleigh.group);
    this.scene.add(this.sleigh.trailParticles);

    // 8. 后台异步并行加载全部已过审开源 GLB 模型 + 1K PBR 材质 + 冬夜 HDRI（零阻塞首帧，jsdom 下安全跳过）
    this.startAsyncAssetUpgrade();
  }

  private startAsyncAssetUpgrade(): void {
    if (this.assetsLoadingStarted) return;
    this.assetsLoadingStarted = true;
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__WINTERGLOW_3D_MODELS_READY__ = false;
      (window as unknown as Record<string, unknown>).__WINTERGLOW_3D_MODELS_COUNT__ = 0;
    }
    // 仅在真实浏览器且非 jsdom 环境下发起 GLB/HDRI 网络加载
    if (typeof window === 'undefined' || typeof navigator === 'undefined' || /jsdom/i.test(navigator.userAgent)) {
      if (typeof window !== 'undefined') {
        (window as unknown as Record<string, unknown>).__WINTERGLOW_3D_MODELS_READY__ = true;
      }
      return;
    }

    loadThreeWorldAssets()
      .then((pack) => {
        this.assets = pack;
        this.applyLoadedAssets(pack);
        if (typeof window !== 'undefined') {
          (window as unknown as Record<string, unknown>).__WINTERGLOW_3D_MODELS_COUNT__ = pack.loadedModelCount;
          (window as unknown as Record<string, unknown>).__WINTERGLOW_3D_MODELS_READY__ = true;
        }
      })
      .catch(() => {
        if (typeof window !== 'undefined') {
          (window as unknown as Record<string, unknown>).__WINTERGLOW_3D_MODELS_READY__ = true;
        }
      });
  }

  private applyHdriEnvironmentIfReady(): void {
    if (this.hdriApplied || !this.renderer || !this.assets?.nightHdri) return;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      pmrem.compileEquirectangularShader();
      const envRT = pmrem.fromEquirectangular(this.assets.nightHdri);
      this.scene.environment = envRT.texture;
      this.scene.environmentIntensity = 0.68;
      pmrem.dispose();
      this.hdriApplied = true;
    } catch {
      // 忽略旧驱动不支持 PMREM 时的异常
    }
  }

  /** 将已过审开源 GLB 模型、1K PBR 贴图与冬夜 HDRI 热替换进当前 3D 场景（完整保留交互与开关灯状态！） */
  private applyLoadedAssets(pack: Loaded3DAssetPack): void {
    // 1. HDRI 冬夜环境光反射
    this.applyHdriEnvironmentIfReady();

    // 2. 1K 真实雪地（snow_02）与清透冰川（ice_002）PBR 材质
    applyTerrainAndRiverPBR(this.terrainMesh, this.riverMesh, pack.snowPBR, pack.icePBR);

    const m = pack.models;

    // 3. 建筑群全面换装过审高精 GLB（保留每栋建筑 ID 与当前开关灯状态）
    const glbBuildingSpecs: Record<
      string,
      { key: keyof typeof m; x: number; z: number; h: number; rotY: number; sinkY: number; rotOffset?: number; chimney?: boolean }
    > = {
      'ab-3d-cottage-near-left': { key: 'christmas_cabin', x: -9.4, z: 2.4, h: 4.9, rotY: 0.52, sinkY: 0.34, chimney: true },
      'ab-3d-cottage-mid-left': { key: 'alpine_chalet', x: -14.2, z: -7.8, h: 5.4, rotY: 0.38, sinkY: 0.38, chimney: true },
      'ab-3d-cottage-far-left': { key: 'log_cabin', x: -7.6, z: -16.5, h: 3.9, rotY: 0.28, sinkY: 0.32, chimney: true },
      'ab-3d-chapel-far': { key: 'church_cathedral', x: -15.8, z: -24.5, h: 10.6, rotY: 0.45, sinkY: 0.45, chimney: false },
      'ab-3d-cottage-mid-right': { key: 'church_village', x: 15.2, z: -15.2, h: 7.4, rotY: -0.55, sinkY: 0.38, chimney: false },
    };

    for (let i = 0; i < this.buildings.length; i++) {
      const oldB = this.buildings[i];
      if (oldB.id === 'ab-3d-conservatory') {
        enhanceConservatoryWithLantern(oldB, m.brass_lantern);
        continue;
      }
      const spec = glbBuildingSpecs[oldB.id];
      const tpl = spec ? m[spec.key] : undefined;
      if (!spec || !tpl) continue;

      const nextB = createGLBBuildingEntity(
        oldB.id,
        oldB.label,
        tpl,
        spec.x,
        spec.z,
        spec.h,
        spec.rotY,
        spec.sinkY,
        oldB.lit,
        spec.rotOffset ?? 0,
        spec.chimney ?? true
      );
      this.scene.remove(oldB.group);
      this.scene.add(nextB.group);
      this.buildings[i] = nextB;
    }

    // 4. 沿雪谷小路排布 Poly Haven 30,610 面电影级写实欧式复古街灯
    if (m.street_lamp) {
      this.streetLampsGroup.clear();
      const lampSpots: Array<[number, number, number]> = [
        [4.2, 8.6, -0.35],
        [-5.6, 5.8, 0.42],
        [9.8, -1.6, -0.65],
      ];
      for (const [lx, lz, lrot] of lampSpots) {
        this.streetLampsGroup.add(createStreetLampProp(m.street_lamp, lx, lz, lrot));
      }
    }

    // 5. 背景松林彻底替换为 Quaternius 覆雪云杉 + 深绿针叶云杉 GLB
    if (m.pine_snow || m.spruce_tree) {
      this.scene.remove(this.forestGroup);
      this.forestGroup = createGLBBackgroundForest(m.pine_snow, m.spruce_tree);
      this.scene.add(this.forestGroup);
    }

    // 6. 主角及所有已种 3D 圣诞树热升级为深杉绿真实云杉（spruce_tree.glb）+ HDRI 彩球 + 真实礼盒堆
    if (m.spruce_tree) {
      for (let i = 0; i < this.trees.length; i++) {
        const oldT = this.trees[i];
        const nextT = createGLBChristmasTreeEntity(
          oldT.id,
          oldT.worldPos.x,
          oldT.worldPos.z,
          oldT.scale,
          oldT.lightMode,
          oldT.isHero,
          20261225 + i * 97,
          m.spruce_tree,
          m.christmas_presents
        );
        this.scene.remove(oldT.group);
        this.scene.add(nextT.group);
        this.trees[i] = nextT;
      }
    }

    // 7. 飞越雪橇队热升级为 4 匹写实大角麋鹿 + 精雕曲面 PBR 红金大雪橇 + 黄铜提灯 + 丝带礼盒堆
    if (m.elk_realistic || m.stag_reindeer) {
      const wasActive = this.sleigh.active;
      const oldProgress = this.sleigh.progress;
      this.scene.remove(this.sleigh.group);
      this.scene.remove(this.sleigh.trailParticles);

      this.sleigh = createGLBSleighTeamEntity(
        m.elk_realistic,
        m.stag_reindeer,
        m.brass_lantern,
        m.christmas_presents
      );
      this.sleigh.active = wasActive;
      this.sleigh.progress = oldProgress;
      this.sleigh.group.visible = wasActive;
      this.scene.add(this.sleigh.group);
      this.scene.add(this.sleigh.trailParticles);
    }
  }

  private ensureRenderer(): boolean {
    if (this.webglInitAttempted) return this.webglActive;
    this.webglInitAttempted = true;
    if (typeof document === 'undefined') return false;

    try {
      const canvas = document.createElement('canvas');
      canvas.width = this.width;
      canvas.height = this.height;
      const renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
      const dpr = typeof window !== 'undefined' ? Math.min(1.5, window.devicePixelRatio || 1) : 1;
      renderer.setPixelRatio(dpr);
      renderer.setSize(this.width, this.height, false);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.16;
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      this.canvas = canvas;
      this.renderer = renderer;
      this.webglActive = true;
      this.applyHdriEnvironmentIfReady();
      if (typeof window !== 'undefined') {
        (window as unknown as Record<string, unknown>).__WINTERGLOW_3D_WORLD__ = 'three-webgl';
      }
      return true;
    } catch {
      this.webglActive = false;
      if (typeof window !== 'undefined') {
        (window as unknown as Record<string, unknown>).__WINTERGLOW_3D_WORLD__ = 'fallback';
      }
      return false;
    }
  }

  public isWebGLActive(): boolean {
    return this.webglActive;
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(320, Math.round(width));
    this.height = Math.max(240, Math.round(height));
    this.camera.aspect = this.width / Math.max(1, this.height);
    this.camera.updateProjectionMatrix();
    if (this.renderer) {
      this.renderer.setSize(this.width, this.height, false);
    }
  }

  public getBuildingLightStates(): Record<string, boolean> {
    const map: Record<string, boolean> = {};
    for (const b of this.buildings) {
      map[b.id] = b.lit;
    }
    return map;
  }

  public getPlaced3DTreeCount(): number {
    return this.trees.filter((t) => !t.isHero).length;
  }

  public clearPlaced3DTrees(): number {
    let removed = 0;
    for (let i = this.trees.length - 1; i >= 0; i--) {
      if (!this.trees[i].isHero) {
        this.scene.remove(this.trees[i].group);
        this.trees.splice(i, 1);
        removed++;
      }
    }
    return removed;
  }

  public triggerSleigh(): void {
    this.sleigh.active = true;
    this.sleigh.progress = 0;
    this.sleigh.group.visible = true;
    this.sleigh.trailPositions.fill(-999);
    const posAttr = this.sleigh.trailParticles.geometry.attributes.position as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
    this.nextAutoSleighSec = 75;
  }

  public isSleighActive(): boolean {
    return this.sleigh.active;
  }

  /** 将屏幕像素坐标转换为 NDC [-1, 1] 并准备射线 */
  private setRayFromScreen(px: number, py: number): void {
    this.ndc.set((px / Math.max(1, this.width)) * 2 - 1, -(py / Math.max(1, this.height)) * 2 + 1);
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.ndc, this.camera);
  }

  /**
   * 射线点击 3D 世界中的独立实体：
   * - 命中近景玻璃暖房或中/远景任意木屋/教堂 -> 真实开关其 PointLight 与窗自发光（零黑遮罩！）
   * - 命中任意 3D 圣诞树 -> 弹性摇晃树冠并切换灯光模式，返回屏幕坐标供掉落树枝
   */
  public handleClickAtScreen(px: number, py: number): ThreeClickResult {
    this.setRayFromScreen(px, py);

    // 收集所有可交互建筑与 3D 树的网格
    const targets: THREE.Object3D[] = [
      ...this.trees.map((t) => t.group),
      ...this.buildings.map((b) => b.group),
    ];
    const hits = this.raycaster.intersectObjects(targets, true);
    if (hits.length === 0) return { kind: 'none' };

    const hitObj = hits[0].object;
    const entityType = hitObj.userData?.entityType as string | undefined;
    const entityId = hitObj.userData?.entityId as string | undefined;

    if (entityType === 'building' && entityId) {
      const b = this.buildings.find((item) => item.id === entityId);
      if (b) {
        b.lit = !b.lit;
        return { kind: 'building', id: b.id, label: b.label, lit: b.lit };
      }
    }

    if (entityType === 'tree' && entityId) {
      const tr = this.trees.find((item) => item.id === entityId);
      if (tr) {
        const nextIdx = (TREE_MODES.indexOf(tr.lightMode) + 1) % TREE_MODES.length;
        tr.lightMode = TREE_MODES[nextIdx];
        tr.shakeVel = (Math.random() > 0.5 ? 1 : -1) * 2.2;
        const proj = tr.worldPos.clone().add(new THREE.Vector3(0, 2.5 * tr.scale, 0)).project(this.camera);
        return {
          kind: 'tree',
          id: tr.id,
          screenX: (proj.x * 0.5 + 0.5) * this.width,
          screenY: (-proj.y * 0.5 + 0.5) * this.height,
        };
      }
    }

    return { kind: 'none' };
  }

  /**
   * 射线在真 3D 地形上种植一棵真 3D 立体圣诞树（支持种在近景雪原、中景暖房旁、甚至远景山坡木屋旁！）
   */
  public place3DTreeAtScreen(
    px: number,
    py: number,
    lightMode: TreeLightMode = 'festive'
  ): ThreePlaceTreeResult {
    this.setRayFromScreen(px, py);
    const hits = this.raycaster.intersectObject(this.terrainMesh, false);
    if (hits.length === 0) return { placed: false };

    const pt = hits[0].point;
    // 限制在合理雪谷/远山坡范围，避开极近镜头穿模与太高峭壁
    if (pt.z > 15.5 || pt.z < -42 || pt.y < 0.05) {
      return { placed: false };
    }

    // 限制最多 14 棵用户种树，保持 60fps 流畅
    const userTrees = this.trees.filter((t) => !t.isHero);
    if (userTrees.length >= 14) {
      const oldest = userTrees[0];
      this.scene.remove(oldest.group);
      const idx = this.trees.indexOf(oldest);
      if (idx >= 0) this.trees.splice(idx, 1);
    }

    const id = `tree-3d-${this.treeIdSeq++}`;
    // 远景树适度放大一点点以保持饱满轮廓，透视本身会自然产生近大远小纵深感
    const scale = 0.82 + Math.random() * 0.24;
    const spruceTpl = this.assets?.models.spruce_tree;
    const entity = spruceTpl
      ? createGLBChristmasTreeEntity(
          id,
          pt.x,
          pt.z,
          scale,
          lightMode,
          false,
          Date.now() + this.treeIdSeq * 97,
          spruceTpl,
          this.assets?.models.christmas_presents
        )
      : create3DChristmasTreeEntity(id, pt.x, pt.z, scale, lightMode, false, Date.now() + this.treeIdSeq * 97);
    entity.shakeVel = 1.6;
    this.trees.push(entity);
    this.scene.add(entity.group);

    // 计算相对相机的深度缩放比（供单测验证远处放树确实更深/透视更小）
    const dist = this.camera.position.distanceTo(pt);
    const depthScale = Math.min(1.5, 16 / Math.max(4, dist));

    return {
      placed: true,
      id,
      x: pt.x,
      y: pt.y,
      z: pt.z,
      depthScale,
    };
  }

  /** 右键射线删除用户种下的某棵 3D 圣诞树（保留主角树不被误删） */
  public remove3DTreeAtScreen(px: number, py: number): boolean {
    this.setRayFromScreen(px, py);
    const userTreeGroups = this.trees.filter((t) => !t.isHero).map((t) => t.group);
    if (userTreeGroups.length === 0) return false;
    const hits = this.raycaster.intersectObjects(userTreeGroups, true);
    if (hits.length === 0) return false;
    const id = hits[0].object.userData?.entityId as string | undefined;
    const idx = this.trees.findIndex((t) => t.id === id && !t.isHero);
    if (idx < 0) return false;
    this.scene.remove(this.trees[idx].group);
    this.trees.splice(idx, 1);
    return true;
  }

  public update(
    dt: number,
    timeSec: number,
    mouseNormX: number,
    mouseNormY: number,
    windStrength: number,
    auroraIntensity: number,
    houseLightsOn: boolean,
    parallaxStrength = 95
  ): void {
    // 同步全局开关灯默认意图
    if (houseLightsOn !== this.globalHouseLights) {
      this.globalHouseLights = houseLightsOn;
      for (const b of this.buildings) {
        b.lit = houseLightsOn;
      }
    }

    // 1. 平滑 3D 相机轨道视差（鼠标移动带来震撼的真 3D 前中远空间遮挡与视角旋转！）
    const pFactor = parallaxStrength / 100;
    this.targetCamX = (mouseNormX - 0.5) * 6.4 * pFactor;
    this.targetCamY = 6.2 - (mouseNormY - 0.5) * 1.6 * pFactor;
    const lerp = Math.min(1, dt * 4.2);
    this.camX += (this.targetCamX - this.camX) * lerp;
    this.camY += (this.targetCamY - this.camY) * lerp;
    this.lookX += ((mouseNormX - 0.5) * 1.5 * pFactor - this.lookX) * lerp;
    this.lookY += (3.2 - (mouseNormY - 0.5) * 0.6 * pFactor - this.lookY) * lerp;

    this.camera.position.set(this.camX, this.camY, 23.5);
    this.camera.lookAt(this.lookX, this.lookY, -14);

    // 2. 更新 3D 极光着色器与星空微旋
    this.auroraUniforms.uTime.value = timeSec;
    this.auroraUniforms.uIntensity.value = Math.max(0, Math.min(1, auroraIntensity / 100));
    this.starsPoints.rotation.y = timeSec * 0.0025;

    // 3. 更新全部 3D 实体建筑的真实点光源平滑过渡、室内/门廊明暗对比与壁炉跳动火光
    for (const b of this.buildings) {
      const targetGlow = b.lit ? 1 : 0;
      b.currentGlow += (targetGlow - b.currentGlow) * Math.min(1, dt * 6.5);
      const flick =
        0.88 +
        0.08 * Math.sin(timeSec * 3.8 + b.flickerPhase) +
        0.04 * Math.sin(timeSec * 9.2 + b.flickerPhase * 2.1);
      const eff = b.currentGlow * flick;

      for (let i = 0; i < b.lights.length; i++) {
        b.lights[i].intensity = b.baseIntensities[i] * eff * 1.45;
      }
      for (const em of b.emissiveMaterials) {
        em.mat.emissiveIntensity = em.baseEmissive * eff * 1.35;
      }
      // 同步平滑调节建筑材质受环境光反射强度（亮灯温暖璀璨、熄灯沉静深蓝夜色，一眼可辨且零黑遮罩！）
      const envFactor = 0.26 + b.currentGlow * 0.74;
      b.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial) {
              mat.envMapIntensity = envFactor;
            }
          }
        }
      });
      if (b.flameMesh) {
        b.flameMesh.visible = b.currentGlow > 0.04;
        const sc = 0.85 + 0.25 * Math.sin(timeSec * 11.5);
        b.flameMesh.scale.set(1, sc * b.currentGlow, 1);
      }
    }

    // 4. 更新全部 3D 建筑烟囱柔边高斯羽化炊烟 Sprite（彻底告别硬边球体！）
    this.smokeAccum += dt;
    if (this.smokeAccum >= 0.22 && this.smokePuffs.length < 56) {
      this.smokeAccum = 0;
      for (const b of this.buildings) {
        if (!b.lit || !b.chimneyWorldPos || Math.random() > 0.58) continue;
        const mat = new THREE.SpriteMaterial({
          ...(this.smokeTexture ? { map: this.smokeTexture } : {}),
          color: '#e8f0fc',
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
          rotation: Math.random() * Math.PI * 2,
        });
        const sprite = new THREE.Sprite(mat);
        sprite.position.copy(b.chimneyWorldPos);
        const baseScale = 0.72 + Math.random() * 0.28;
        sprite.scale.set(baseScale, baseScale, 1);
        this.scene.add(sprite);
        this.smokePuffs.push({
          sprite,
          vel: new THREE.Vector3(
            windStrength * 0.016 + (Math.random() - 0.5) * 0.14,
            0.78 + Math.random() * 0.34,
            (Math.random() - 0.5) * 0.1
          ),
          age: 0,
          maxAge: 3.1 + Math.random() * 1.3,
          baseScale,
          driftPhase: Math.random() * Math.PI * 2,
        });
      }
    }
    for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
      const sp = this.smokePuffs[i];
      sp.age += dt;
      sp.sprite.position.addScaledVector(sp.vel, dt);
      sp.sprite.position.x += Math.sin(timeSec * 1.4 + sp.driftPhase) * 0.18 * dt;
      const life = Math.min(1, sp.age / sp.maxAge);
      const sc = sp.baseScale * (1 + Math.pow(life, 0.82) * 3.1);
      sp.sprite.scale.set(sc * 1.15, sc, 1);
      const mat = sp.sprite.material as THREE.SpriteMaterial;
      mat.rotation += dt * 0.22;
      // 丝滑淡入、缓缓消散的柔雾炊烟透明度曲线
      mat.opacity = Math.sin(life * Math.PI) * (1 - life * 0.38) * 0.42;
      if (sp.age >= sp.maxAge) {
        this.scene.remove(sp.sprite);
        mat.dispose();
        this.smokePuffs.splice(i, 1);
      }
    }

    // 5. 更新全部 3D 圣诞树随风微摆、点击回弹与 3D 彩灯呼吸
    for (const tr of this.trees) {
      const acc = -32 * tr.shakeAngle - 3.6 * tr.shakeVel;
      tr.shakeVel += acc * dt;
      tr.shakeAngle += tr.shakeVel * dt;

      const windTilt = (Math.sin(timeSec * 1.45 + tr.windPhase) * 0.022 + windStrength * 0.00055);
      tr.crownGroup.rotation.z = -(windTilt + tr.shakeAngle * 0.18);

      const pal = MODE_COLORS[tr.lightMode];
      for (const b of tr.bulbMeshes) {
        const pulse =
          tr.lightMode === 'twinkle'
            ? 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(timeSec * 5.2 + b.basePhase), 2)
            : 0.65 + 0.35 * Math.sin(timeSec * 2.6 + b.basePhase);
        b.mat.emissive.copy(pal[b.colorIdx % pal.length]);
        b.mat.emissiveIntensity = 2.4 * pulse;
      }
      tr.coreLight.color.copy(tr.lightMode === 'aurora' ? pal[0] : MODE_COLORS.warm[0]);
      tr.starMat.emissiveIntensity = 2.6 + 0.8 * Math.sin(timeSec * 3.1 + tr.windPhase);
    }

    // 6. 更新真 3D 立体圣诞老人与 4 匹奔跑驯鹿雪橇飞越
    if (!this.sleigh.active) {
      this.nextAutoSleighSec -= dt;
      if (this.nextAutoSleighSec <= 0) {
        this.triggerSleigh();
      }
    } else {
      this.sleigh.progress += dt / this.sleigh.duration;
      if (this.sleigh.progress >= 1) {
        this.sleigh.active = false;
        this.sleigh.group.visible = false;
      } else {
        const t = this.sleigh.progress;
        const pos = this.sleigh.curve.getPointAt(t);
        const ahead = this.sleigh.curve.getPointAt(Math.min(0.999, t + 0.01));
        this.sleigh.group.position.copy(pos);
        this.sleigh.group.lookAt(ahead);

        // 4 匹 3D 写实大角麋鹿凌空奔跑起伏跃动动画！
        for (const d of this.sleigh.reindeer) {
          const cyc = timeSec * 10.5 + d.phase;
          const swing = Math.sin(cyc) * 0.72;
          d.root.position.y = 0.45 + Math.cos(cyc) * 0.22;
          d.root.rotation.x = -Math.sin(cyc) * 0.16;
          d.frontLeft.rotation.x = swing;
          d.frontRight.rotation.x = Math.sin(cyc + 0.55) * 0.72;
          d.backLeft.rotation.x = -swing;
          d.backRight.rotation.x = -Math.sin(cyc + 0.55) * 0.72;
        }

        // 在雪橇滑刃尾部发射 3D 金粉星尘尾迹粒子
        const idx = this.sleigh.trailCursor % (this.sleigh.trailPositions.length / 3);
        this.sleigh.trailCursor++;
        this.sleigh.trailPositions[idx * 3] = pos.x + (Math.random() - 0.5) * 0.9;
        this.sleigh.trailPositions[idx * 3 + 1] = pos.y - 0.2 + (Math.random() - 0.5) * 0.5;
        this.sleigh.trailPositions[idx * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.9;
        const posAttr = this.sleigh.trailParticles.geometry.attributes.position as THREE.BufferAttribute;
        posAttr.needsUpdate = true;
      }
    }
  }

  /** 将 Three.js 真 3D 世界高速渲染并合成至主 2D Canvas */
  public renderToCanvas(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    if (width !== this.width || height !== this.height) {
      this.resize(width, height);
    }
    if (this.ensureRenderer() && this.renderer && this.canvas) {
      this.renderer.render(this.scene, this.camera);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.canvas, 0, 0, width, height);
      ctx.restore();
    } else {
      // 无 WebGL（如 jsdom 单元测试）安全降级渐变底色
      const g = ctx.createLinearGradient(0, 0, 0, height);
      g.addColorStop(0, '#071229');
      g.addColorStop(1, '#182b4d');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
    }
  }
}
