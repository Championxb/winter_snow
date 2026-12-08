import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

export type ModelKey =
  | 'alpine_chalet'
  | 'christmas_cabin'
  | 'log_cabin'
  | 'church_village'
  | 'church_cathedral'
  | 'street_lamp'
  | 'brass_lantern'
  | 'christmas_presents'
  | 'ribbon_gifts'
  | 'spruce_tree'
  | 'pine_snow'
  | 'elk_realistic'
  | 'stag_reindeer';

export interface PBRTextureSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

export interface Loaded3DAssetPack {
  models: Partial<Record<ModelKey, THREE.Group>>;
  snowPBR: PBRTextureSet | null;
  icePBR: PBRTextureSet | null;
  rockPBR: PBRTextureSet | null;
  nightHdri: THREE.DataTexture | null;
  loadedModelCount: number;
  ready: boolean;
}

const MODEL_PATHS: Record<ModelKey, string> = {
  alpine_chalet: './models/alpine_chalet.glb',
  christmas_cabin: './models/christmas_cabin.glb',
  log_cabin: './models/log_cabin.glb',
  church_village: './models/church_village.glb',
  church_cathedral: './models/church_cathedral.glb',
  street_lamp: './models/street_lamp.glb',
  brass_lantern: './models/brass_lantern.glb',
  christmas_presents: './models/christmas_presents.glb',
  ribbon_gifts: './models/ribbon_gifts.glb',
  spruce_tree: './models/spruce_tree.glb',
  pine_snow: './models/pine_snow.glb',
  elk_realistic: './models/elk_realistic.glb',
  stag_reindeer: './models/stag_reindeer.glb',
};

export interface NormalizeModelOptions {
  /** 模型底座微微沉入雪面的距离，彻底防止斜坡悬空 */
  sinkY?: number;
  /** 绕 Y 轴初始朝向修正（弧度） */
  rotYOffset?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  envMapIntensity?: number;
  /** 针叶树透明贴图专用 alphaTest 与双面渲染 */
  foliageAlphaTest?: number;
  /** 是否克隆材质（需要独立调整自发光的建筑建议开启） */
  cloneMaterials?: boolean;
}

/**
 * 克隆并精确归一化 GLB 模型：
 * - 按目标高度 targetHeight 等比缩放
 * - XZ 轴居中，底面 min.y 精确对齐 y = -sinkY（贴合地形绝不悬空！）
 * - 自动配置阴影投射/接收与 HDRI 环境反射强度
 */
export function cloneNormalizedModel(
  template: THREE.Group,
  targetHeight: number,
  options: NormalizeModelOptions = {}
): THREE.Group {
  const {
    sinkY = 0.08,
    rotYOffset = 0,
    castShadow = true,
    receiveShadow = true,
    envMapIntensity = 0.9,
    foliageAlphaTest = 0,
    cloneMaterials = false,
  } = options;

  const wrapper = new THREE.Group();
  const cloned = template.clone(true);

  if (rotYOffset !== 0) {
    cloned.rotation.y += rotYOffset;
  }

  cloned.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(cloned);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  rawBox.getSize(size);
  rawBox.getCenter(center);

  const safeH = Math.max(0.001, size.y);
  const scale = targetHeight / safeH;

  cloned.scale.multiplyScalar(scale);
  cloned.updateMatrixWorld(true);

  // 重新计算缩放后的精确包围盒，确保底座严丝合缝贴地
  const scaledBox = new THREE.Box3().setFromObject(cloned);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  cloned.position.x -= scaledCenter.x;
  cloned.position.z -= scaledCenter.z;
  cloned.position.y -= scaledBox.min.y + sinkY;

  cloned.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = castShadow;
      obj.receiveShadow = receiveShadow;

      const applyMat = (m: THREE.Material): THREE.Material => {
        const mat = cloneMaterials ? m.clone() : m;
        if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial) {
          mat.envMapIntensity = envMapIntensity;
          if (foliageAlphaTest > 0) {
            mat.alphaTest = foliageAlphaTest;
            mat.side = THREE.DoubleSide;
          }
          mat.needsUpdate = true;
        }
        return mat;
      };

      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map(applyMat);
      } else if (obj.material) {
        obj.material = applyMat(obj.material);
      }
    }
  });

  wrapper.add(cloned);
  return wrapper;
}

function loadTextureSafe(
  loader: THREE.TextureLoader,
  url: string,
  isSRGB: boolean,
  repeatX: number,
  repeatY: number
): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    loader.load(
      url,
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => resolve(null)
    );
  });
}

async function loadPBRSet(
  loader: THREE.TextureLoader,
  diffUrl: string,
  normUrl: string,
  roughUrl: string,
  repeatX: number,
  repeatY: number
): Promise<PBRTextureSet | null> {
  const [map, normalMap, roughnessMap] = await Promise.all([
    loadTextureSafe(loader, diffUrl, true, repeatX, repeatY),
    loadTextureSafe(loader, normUrl, false, repeatX, repeatY),
    loadTextureSafe(loader, roughUrl, false, repeatX, repeatY),
  ]);
  if (!map || !normalMap || !roughnessMap) return null;
  return { map, normalMap, roughnessMap };
}

/**
 * 并行异步加载全部已过审开源 GLB 模型 + 1K PBR 材质 + 冬夜 HDRI。
 * 在无 DOM / Vitest jsdom 环境中自动安全降级并返回空资产包。
 */
export async function loadThreeWorldAssets(): Promise<Loaded3DAssetPack> {
  const empty: Loaded3DAssetPack = {
    models: {},
    snowPBR: null,
    icePBR: null,
    rockPBR: null,
    nightHdri: null,
    loadedModelCount: 0,
    ready: true,
  };

  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return empty;
  }

  const gltfLoader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();
  const rgbeLoader = new RGBELoader();

  const modelKeys = Object.keys(MODEL_PATHS) as ModelKey[];

  const modelPromises = modelKeys.map(
    (key) =>
      new Promise<[ModelKey, THREE.Group | null]>((resolve) => {
        gltfLoader.load(
          MODEL_PATHS[key],
          (gltf) => resolve([key, gltf.scene]),
          undefined,
          () => resolve([key, null])
        );
      })
  );

  const hdriPromise = new Promise<THREE.DataTexture | null>((resolve) => {
    rgbeLoader.load(
      './textures/hdri/blaubeuren_church_square_1k.hdr',
      (hdr) => {
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        resolve(hdr);
      },
      undefined,
      () => resolve(null)
    );
  });

  const [modelEntries, snowPBR, icePBR, rockPBR, nightHdri] = await Promise.all([
    Promise.all(modelPromises),
    loadPBRSet(
      texLoader,
      './textures/snow_02/diff.jpg',
      './textures/snow_02/nor_gl.jpg',
      './textures/snow_02/rough.jpg',
      18,
      14
    ),
    loadPBRSet(
      texLoader,
      './textures/ice_002/Ice002_1K-JPG_Color.jpg',
      './textures/ice_002/Ice002_1K-JPG_NormalGL.jpg',
      './textures/ice_002/Ice002_1K-JPG_Roughness.jpg',
      1.6,
      9
    ),
    loadPBRSet(
      texLoader,
      './textures/rocks_ground_04/diff.jpg',
      './textures/rocks_ground_04/nor_gl.jpg',
      './textures/rocks_ground_04/rough.jpg',
      14,
      12
    ),
    hdriPromise,
  ]);

  const models: Partial<Record<ModelKey, THREE.Group>> = {};
  let loadedModelCount = 0;
  for (const [k, scene] of modelEntries) {
    if (scene) {
      models[k] = scene;
      loadedModelCount++;
    }
  }

  return {
    models,
    snowPBR,
    icePBR,
    rockPBR,
    nightHdri,
    loadedModelCount,
    ready: true,
  };
}
