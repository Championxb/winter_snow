import * as THREE from 'three';
import type { TreeLightMode } from '../types';
import {
  sampleTerrainHeight,
  type ThreeBuildingEntity,
  type ThreeTreeEntity,
  type ThreeSleighEntity,
} from './ThreeEntities';
import { cloneNormalizedModel, type PBRTextureSet } from './ThreeAssetLoader';

function seededRand(seed: number): () => number {
  let s = Math.floor(Math.abs(seed)) % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** 生成用于冰溪丝带网格的左右岸柔边 Alpha 渐变遮罩贴图 */
function createRiverEdgeAlphaMap(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 128;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0.0, '#000000');
  g.addColorStop(0.18, '#777777');
  g.addColorStop(0.35, '#ffffff');
  g.addColorStop(0.65, '#ffffff');
  g.addColorStop(0.82, '#777777');
  g.addColorStop(1.0, '#000000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * 1. 为 3D 雪谷地形与蜿蜒冰溪热应用 1K 真实 PBR 贴图（snow_02 + ice_002）
 */
export function applyTerrainAndRiverPBR(
  terrainMesh: THREE.Mesh,
  riverMesh: THREE.Mesh,
  snowPBR: PBRTextureSet | null,
  icePBR: PBRTextureSet | null
): void {
  if (snowPBR) {
    const tMat = terrainMesh.material as THREE.MeshStandardMaterial;
    tMat.map = snowPBR.map;
    tMat.normalMap = snowPBR.normalMap;
    tMat.normalScale = new THREE.Vector2(0.72, 0.72);
    tMat.roughnessMap = snowPBR.roughnessMap;
    tMat.roughness = 0.88;
    tMat.metalness = 0.04;
    tMat.envMapIntensity = 0.55;
    tMat.needsUpdate = true;
  }

  if (icePBR) {
    const rMat = riverMesh.material as THREE.MeshStandardMaterial;
    const alphaMap = createRiverEdgeAlphaMap();
    rMat.map = icePBR.map;
    rMat.normalMap = icePBR.normalMap;
    rMat.normalScale = new THREE.Vector2(0.85, 0.85);
    rMat.roughnessMap = icePBR.roughnessMap;
    if (alphaMap) rMat.alphaMap = alphaMap;
    rMat.color.set('#a8e2ff');
    rMat.emissive.set('#225c94');
    rMat.emissiveIntensity = 0.34;
    rMat.roughness = 0.14;
    rMat.metalness = 0.42;
    rMat.envMapIntensity = 1.35;
    rMat.transparent = true;
    rMat.opacity = 0.94;
    rMat.depthWrite = false;
    rMat.needsUpdate = true;
  }
}

/**
 * 2. 基于真实开源 GLB 构建独立可交互 3D 建筑实体（精准贴地不悬空 + 真实暖金 PointLight 开关灯，零黑遮罩！）
 */
export function createGLBBuildingEntity(
  id: string,
  label: string,
  template: THREE.Group,
  x: number,
  z: number,
  targetHeight: number,
  rotY: number,
  sinkY = 0.28,
  initialLit = true,
  rotYOffset = 0,
  hasChimney = true
): ThreeBuildingEntity {
  const group = new THREE.Group();
  const groundY = sampleTerrainHeight(x, z);
  group.position.set(x, groundY, z);
  group.rotation.y = rotY;

  const model = cloneNormalizedModel(template, targetHeight, {
    sinkY,
    rotYOffset,
    castShadow: true,
    receiveShadow: true,
    envMapIntensity: 0.78,
    cloneMaterials: true,
  });
  group.add(model);

  // 计算归一化后的局部包围盒用于精准安放门廊暖灯与屋顶烟囱炊烟坐标
  model.updateMatrixWorld(true);
  const localBox = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  localBox.getSize(size);

  const lights: THREE.PointLight[] = [];
  const baseIntensities: number[] = [];
  const emissiveMaterials: Array<{ mat: THREE.MeshStandardMaterial; baseEmissive: number }> = [];

  // 主门廊暖金点光源（真实照亮建筑正面立面与门前雪地！）
  const frontLight = new THREE.PointLight('#ffb854', targetHeight * 3.6, targetHeight * 4.2, 1.45);
  frontLight.position.set(0, targetHeight * 0.42, size.z * 0.52 + 0.65);
  group.add(frontLight);
  lights.push(frontLight);
  baseIntensities.push(targetHeight * 3.6);

  // 内部暖光芯（从窗格与屋檐缝隙散发出温暖氛围）
  const innerLight = new THREE.PointLight('#ffa038', targetHeight * 2.2, targetHeight * 3.2, 1.5);
  innerLight.position.set(0, targetHeight * 0.36, 0);
  group.add(innerLight);
  lights.push(innerLight);
  baseIntensities.push(targetHeight * 2.2);

  // 门廊暖灯发光灯珠（随开关灯真实亮灭）
  const bulbMat = new THREE.MeshStandardMaterial({
    color: '#2c3a52',
    emissive: '#ffc45a',
    emissiveIntensity: 3.2,
    roughness: 0.2,
  });
  emissiveMaterials.push({ mat: bulbMat, baseEmissive: 3.2 });

  const porchLamp = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.08, targetHeight * 0.025), 8, 8), bulbMat);
  porchLamp.position.set(0, targetHeight * 0.44, size.z * 0.48 + 0.18);
  group.add(porchLamp);

  // 统一打上射线拾取标识，确保点击建筑任意位置都能精准开关灯！
  group.traverse((obj) => {
    obj.userData.entityType = 'building';
    obj.userData.entityId = id;
    obj.userData.label = label;
  });

  group.updateMatrixWorld(true);
  const chimneyWorldPos = hasChimney
    ? new THREE.Vector3(-size.x * 0.18, localBox.max.y + 0.15, -size.z * 0.08).applyMatrix4(group.matrixWorld)
    : undefined;

  return {
    id,
    label,
    group,
    lights,
    baseIntensities,
    emissiveMaterials,
    chimneyWorldPos,
    lit: initialLit,
    currentGlow: initialLit ? 1 : 0,
    flickerPhase: Math.abs(x * 0.7 + z * 0.3),
  };
}

/**
 * 3. 沿雪谷小路排布 Poly Haven 30,610 面电影级写实欧式复古街灯（带真实暖金灯芯与 PointLight！）
 */
export function createStreetLampProp(
  lampTemplate: THREE.Group,
  x: number,
  z: number,
  rotY = 0
): THREE.Group {
  const g = new THREE.Group();
  const gy = sampleTerrainHeight(x, z);
  g.position.set(x, gy, z);
  g.rotation.y = rotY;

  const model = cloneNormalizedModel(lampTemplate, 4.35, {
    sinkY: 0.18,
    castShadow: true,
    receiveShadow: true,
    envMapIntensity: 1.15,
  });
  g.add(model);

  // 灯头暖金发光核心
  const glowBulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 10, 10),
    new THREE.MeshStandardMaterial({
      color: '#fff6d8',
      emissive: '#ffca62',
      emissiveIntensity: 3.8,
      roughness: 0.15,
    })
  );
  glowBulb.position.set(0, 3.82, 0);
  g.add(glowBulb);

  const pt = new THREE.PointLight('#ffc866', 11.5, 13.5, 1.5);
  pt.position.set(0, 3.68, 0);
  g.add(pt);

  return g;
}

/**
 * 为近景现代玻璃壁炉暖房门廊挂载 Poly Haven 写实黄铜提灯并增强 HDRI 玻璃反射
 */
export function enhanceConservatoryWithLantern(
  conservatory: ThreeBuildingEntity,
  lanternTemplate: THREE.Group | undefined
): void {
  conservatory.group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshPhysicalMaterial) {
      obj.material.envMapIntensity = 1.45;
      obj.material.reflectivity = 0.9;
      obj.material.needsUpdate = true;
    }
  });

  if (!lanternTemplate) return;
  const lantern = cloneNormalizedModel(lanternTemplate, 0.56, {
    sinkY: 0.0,
    castShadow: true,
    receiveShadow: true,
    envMapIntensity: 1.4,
  });
  lantern.position.set(-2.35, 0.72, 2.25);
  lantern.traverse((obj) => {
    obj.userData.entityType = 'building';
    obj.userData.entityId = conservatory.id;
    obj.userData.label = conservatory.label;
  });
  conservatory.group.add(lantern);
}

/**
 * 4. 方案一旗舰圣诞树：使用过审深杉绿真实云杉（spruce_tree.glb）树体 + HDRI 镜面金属/玻璃彩球 +
 *    螺旋微灯串 + 立体斜角五角金星 + 真实丝带礼盒堆（christmas_presents.glb）！
 */
export function createGLBChristmasTreeEntity(
  id: string,
  x: number,
  z: number,
  scale: number,
  lightMode: TreeLightMode,
  isHero: boolean,
  seed: number,
  spruceTemplate: THREE.Group,
  presentsTemplate?: THREE.Group
): ThreeTreeEntity {
  const rand = seededRand(seed);
  const group = new THREE.Group();
  const groundY = sampleTerrainHeight(x, z);
  group.position.set(x, groundY, z);
  group.scale.setScalar(scale);

  const crownGroup = new THREE.Group();
  group.add(crownGroup);

  const totalH = isHero ? 6.4 : 5.5;
  const treeModel = cloneNormalizedModel(spruceTemplate, totalH, {
    sinkY: 0.14,
    castShadow: true,
    receiveShadow: true,
    envMapIntensity: 0.82,
    foliageAlphaTest: 0.32,
  });
  crownGroup.add(treeModel);

  // 测量树冠实际半径并适度外扩，确保螺旋金线、暖灯珠与 HDRI 镜面彩球清晰环绕在深绿枝叶外缘不被吞没！
  treeModel.updateMatrixWorld(true);
  const treeBox = new THREE.Box3().setFromObject(treeModel);
  const treeSize = new THREE.Vector3();
  treeBox.getSize(treeSize);
  const baseRadius = Math.max(1.62, Math.min(2.55, Math.max(treeSize.x, treeSize.z) * 0.56));

  // 4a. 3D 螺旋鎏金微灯丝带
  const spiralPts: THREE.Vector3[] = [];
  const spiralSteps = 76;
  for (let i = 0; i <= spiralSteps; i++) {
    const f = i / spiralSteps;
    const h = totalH * 0.14 + f * (totalH * 0.78);
    const r = baseRadius * (1.0 - Math.pow(f, 0.80) * 0.82) * 1.04;
    const ang = f * Math.PI * 2 * 3.6;
    spiralPts.push(new THREE.Vector3(Math.cos(ang) * r, h, Math.sin(ang) * r));
  }
  const garlandGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spiralPts), 64, 0.038, 5, false);
  const garlandMat = new THREE.MeshStandardMaterial({
    color: '#ffe494',
    emissive: '#ffc04a',
    emissiveIntensity: 1.75,
    roughness: 0.22,
    metalness: 0.78,
    envMapIntensity: 1.45,
  });
  crownGroup.add(new THREE.Mesh(garlandGeo, garlandMat));

  // 4b. 发光暖灯珠（支持模式切换与呼吸闪烁）
  const bulbMeshes: ThreeTreeEntity['bulbMeshes'] = [];
  const bulbGeo = new THREE.SphereGeometry(0.075, 7, 7);
  const bulbCount = isHero ? 44 : 28;
  for (let i = 0; i < bulbCount; i++) {
    const f = (i + 0.45) / bulbCount;
    const h = totalH * 0.15 + f * (totalH * 0.77);
    const r = baseRadius * (1.0 - Math.pow(f, 0.80) * 0.82) * (1.03 + rand() * 0.08);
    const ang = i * 2.39996 + rand() * 0.25;
    const mat = new THREE.MeshStandardMaterial({
      color: '#fff6d8',
      emissive: '#ffd26a',
      emissiveIntensity: 2.8,
      roughness: 0.14,
    });
    const mesh = new THREE.Mesh(bulbGeo, mat);
    mesh.position.set(Math.cos(ang) * r, h, Math.sin(ang) * r);
    crownGroup.add(mesh);
    bulbMeshes.push({ mesh, mat, basePhase: rand() * Math.PI * 2, colorIdx: i % 5 });
  }

  // 4c. 受冬夜 HDRI 真实镜面反射的金属与吹制玻璃 3D 彩球
  const baubleGeo = new THREE.SphereGeometry(0.17, 12, 12);
  const baubleMats = [
    new THREE.MeshStandardMaterial({ color: '#cc1c2e', roughness: 0.12, metalness: 0.88, envMapIntensity: 1.7 }),
    new THREE.MeshStandardMaterial({ color: '#f0c050', roughness: 0.12, metalness: 0.92, envMapIntensity: 1.8 }),
    new THREE.MeshStandardMaterial({ color: '#1d8a5e', roughness: 0.15, metalness: 0.82, envMapIntensity: 1.6 }),
    new THREE.MeshStandardMaterial({ color: '#e6eff8', roughness: 0.10, metalness: 0.90, envMapIntensity: 1.75 }),
  ];
  const baubleCount = isHero ? 24 : 14;
  for (let i = 0; i < baubleCount; i++) {
    const f = (i + 0.35) / baubleCount;
    const h = totalH * 0.17 + f * (totalH * 0.72);
    const r = baseRadius * (1.0 - Math.pow(f, 0.80) * 0.82) * 1.06;
    const ang = i * 2.39996 + 1.15;
    const bb = new THREE.Mesh(baubleGeo, baubleMats[i % baubleMats.length]);
    bb.position.set(Math.cos(ang) * r, h, Math.sin(ang) * r);
    crownGroup.add(bb);
  }

  // 4d. 立体斜角五角金顶星
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? 0.42 : 0.17;
    const ang = (i * Math.PI) / 5 + Math.PI * 0.5;
    if (i === 0) starShape.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
    else starShape.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
  }
  starShape.closePath();
  const starGeo = new THREE.ExtrudeGeometry(starShape, {
    depth: 0.09,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  starGeo.center();
  const starMat = new THREE.MeshStandardMaterial({
    color: '#ffe894',
    emissive: '#ffc848',
    emissiveIntensity: 3.0,
    roughness: 0.14,
    metalness: 0.88,
    envMapIntensity: 1.6,
  });
  const starMesh = new THREE.Mesh(starGeo, starMat);
  starMesh.position.y = treeBox.max.y + 0.16;
  crownGroup.add(starMesh);

  // 4e. 树底真实开源 GLB 丝带礼盒堆（christmas_presents.glb）
  if (presentsTemplate) {
    const p1 = cloneNormalizedModel(presentsTemplate, isHero ? 0.92 : 0.72, {
      sinkY: 0.05,
      castShadow: true,
      receiveShadow: true,
      envMapIntensity: 0.95,
    });
    p1.position.set(-0.62, 0, 0.85);
    p1.rotation.y = 0.35;
    group.add(p1);

    if (isHero) {
      const p2 = cloneNormalizedModel(presentsTemplate, 0.78, {
        sinkY: 0.05,
        castShadow: true,
        receiveShadow: true,
        envMapIntensity: 0.95,
      });
      p2.position.set(0.75, 0, 0.72);
      p2.rotation.y = -1.1;
      group.add(p2);
    }
  }

  // 4f. 树芯暖金 PointLight 照亮周围雪地与礼盒
  const coreLight = new THREE.PointLight('#ffbc52', isHero ? 13.5 : 7.0, isHero ? 14 : 9.5, 1.5);
  coreLight.position.set(0, totalH * 0.38, 0.45);
  crownGroup.add(coreLight);

  group.traverse((obj) => {
    obj.userData.entityType = 'tree';
    obj.userData.entityId = id;
  });

  return {
    id,
    isHero,
    group,
    crownGroup,
    bulbMeshes,
    coreLight,
    starMat,
    lightMode,
    shakeAngle: 0,
    shakeVel: 0,
    windPhase: rand() * Math.PI * 2,
    worldPos: new THREE.Vector3(x, groundY, z),
    scale,
  };
}

/**
 * 5. 用过审覆雪云杉（pine_snow.glb）与深绿云杉（spruce_tree.glb）彻底替换背景松林圆锥！
 */
export function createGLBBackgroundForest(
  pineSnowTemplate?: THREE.Group,
  spruceTemplate?: THREE.Group
): THREE.Group {
  const forest = new THREE.Group();
  if (!pineSnowTemplate && !spruceTemplate) return forest;
  const rand = seededRand(808025);

  const spots: Array<[number, number, number]> = [
    [-13.5, 5.2, 5.4], [-16.8, -1.5, 6.2], [-19.5, -9.2, 6.8], [-11.8, -12.5, 4.8],
    [-18.2, -18.5, 6.4], [-9.2, -23.5, 5.2], [-21.5, -26.5, 7.0], [-3.2, -27.0, 4.8],
    [4.5, -24.5, 5.6], [9.8, -21.0, 6.0], [13.2, -12.2, 5.2], [18.4, -8.5, 6.8],
    [15.6, -2.0, 5.8], [19.8, 2.8, 6.4], [13.8, 8.2, 5.0], [-15.2, 10.5, 5.8],
    [22.5, -18.0, 7.2], [7.2, -29.5, 5.8], [-14.0, -31.5, 6.2], [16.5, -27.5, 6.8],
    [1.8, -32.0, 4.6], [11.5, -6.2, 4.5], [-6.8, -6.5, 4.3], [-12.6, 0.6, 4.6],
  ];

  for (let i = 0; i < spots.length; i++) {
    const [tx, tz, targetH] = spots[i];
    const ty = sampleTerrainHeight(tx, tz);
    if (ty < 0.2) continue;

    // 交替混搭覆雪云杉与深绿针叶云杉，呈现丰富的阿尔卑斯自然林相
    const useSpruce = Boolean(spruceTemplate) && (i % 3 === 0 || !pineSnowTemplate);
    const tpl = useSpruce ? spruceTemplate! : pineSnowTemplate!;
    const tree = cloneNormalizedModel(tpl, targetH * (0.86 + rand() * 0.28), {
      sinkY: 0.22,
      castShadow: tz > -14,
      receiveShadow: true,
      envMapIntensity: 0.65,
      foliageAlphaTest: useSpruce ? 0.32 : 0,
    });
    tree.position.set(tx, ty, tz);
    tree.rotation.y = rand() * Math.PI * 2;
    forest.add(tree);
  }
  return forest;
}

/**
 * 6. 方案一旗舰飞越雪橇队：
 *    4 匹真实大角麋鹿（elk_realistic.glb + stag_reindeer.glb）+ 领头鲁道夫红光 PointLight 鼻尖 +
 *    精雕曲面 PBR 红金漆面大雪橇（ExtrudeGeometry 卷草侧翼）+ Poly Haven 黄铜提灯 + 真实丝带礼盒堆！
 */
export function createGLBSleighTeamEntity(
  elkTemplate?: THREE.Group,
  stagTemplate?: THREE.Group,
  lanternTemplate?: THREE.Group,
  presentsTemplate?: THREE.Group
): ThreeSleighEntity {
  const group = new THREE.Group();
  group.visible = false;

  const goldMat = new THREE.MeshStandardMaterial({
    color: '#f5cc66',
    emissive: '#946616',
    emissiveIntensity: 0.45,
    roughness: 0.16,
    metalness: 0.92,
    envMapIntensity: 1.7,
  });
  const redLacquerMat = new THREE.MeshPhysicalMaterial({
    color: '#9c1222',
    roughness: 0.18,
    metalness: 0.22,
    clearcoat: 0.9,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.45,
  });
  const whiteFurMat = new THREE.MeshStandardMaterial({ color: '#f8f5ef', roughness: 0.9 });

  // 6a. 精雕曲面 PBR 红金大雪橇车厢
  const sleighGroup = new THREE.Group();
  group.add(sleighGroup);

  // 优雅卷草弯刃（双侧鎏金）
  for (const side of [-0.66, 0.66]) {
    const runnerPts = [
      new THREE.Vector3(side, 0, -1.75),
      new THREE.Vector3(side, 0, 1.35),
      new THREE.Vector3(side, 0.28, 2.08),
      new THREE.Vector3(side, 0.84, 2.02),
      new THREE.Vector3(side, 0.92, 1.72),
    ];
    sleighGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(runnerPts), 28, 0.055, 8, false), goldMat)
    );
    for (const sz of [-1.15, 0.0, 0.95]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.48, 8), goldMat);
      strut.position.set(side, 0.24, sz);
      sleighGroup.add(strut);
    }
  }

  // ExtrudeGeometry 雕琢左右流线卷草侧板（告别直愣愣方盒！）
  const sideShape = new THREE.Shape();
  sideShape.moveTo(-1.45, 0.42);
  sideShape.lineTo(1.25, 0.42);
  sideShape.quadraticCurveTo(1.52, 0.62, 1.42, 1.02);
  sideShape.quadraticCurveTo(0.85, 0.85, 0.35, 0.92);
  sideShape.quadraticCurveTo(-0.45, 1.05, -1.25, 1.52);
  sideShape.quadraticCurveTo(-1.58, 1.35, -1.45, 0.42);
  const sideGeo = new THREE.ExtrudeGeometry(sideShape, {
    depth: 0.09,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  sideGeo.rotateY(Math.PI * 0.5);
  for (const side of [-0.68, 0.59]) {
    const panel = new THREE.Mesh(sideGeo, redLacquerMat);
    panel.position.set(side, 0, 0);
    sleighGroup.add(panel);
  }

  // 底板、高背绒面靠背与鎏金顶边
  const deck = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.16, 2.7), redLacquerMat);
  deck.position.set(0, 0.46, -0.08);
  sleighGroup.add(deck);

  const backRest = new THREE.Mesh(new THREE.BoxGeometry(1.34, 1.08, 0.14), redLacquerMat);
  backRest.position.set(0, 1.02, -1.35);
  backRest.rotation.x = -0.22;
  sleighGroup.add(backRest);

  const backTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.42, 10), goldMat);
  backTrim.rotation.z = Math.PI * 0.5;
  backTrim.position.set(0, 1.52, -1.46);
  sleighGroup.add(backTrim);

  // 车厢后部满载真实开源 GLB 丝带礼盒堆
  if (presentsTemplate) {
    const cargo = cloneNormalizedModel(presentsTemplate, 0.95, {
      sinkY: 0,
      castShadow: false,
      receiveShadow: false,
      envMapIntensity: 1.1,
    });
    cargo.position.set(0, 0.54, -0.78);
    sleighGroup.add(cargo);
  }

  // 船头悬挂 Poly Haven 真实黄铜提灯 + 暖金 PointLight
  if (lanternTemplate) {
    const bowLantern = cloneNormalizedModel(lanternTemplate, 0.48, {
      sinkY: 0,
      castShadow: false,
      receiveShadow: false,
      envMapIntensity: 1.5,
    });
    bowLantern.position.set(0, 0.88, 1.52);
    sleighGroup.add(bowLantern);
  }
  const lanternBulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 8, 8),
    new THREE.MeshStandardMaterial({ color: '#fff8dc', emissive: '#ffcf66', emissiveIntensity: 3.6 })
  );
  lanternBulb.position.set(0, 1.08, 1.52);
  sleighGroup.add(lanternBulb);
  const lanternLight = new THREE.PointLight('#ffd070', 11, 15, 1.5);
  lanternLight.position.set(0, 1.15, 1.68);
  sleighGroup.add(lanternLight);

  // 饱满经典坐姿圣诞老人（红绒斗篷、白毛领、圆润白胡须、弯尖圣诞帽）
  const santa = new THREE.Group();
  santa.position.set(0, 0.72, 0.25);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 12), redLacquerMat);
  belly.scale.set(1.0, 1.15, 0.92);
  belly.position.y = 0.42;
  santa.add(belly);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.09, 8, 14), whiteFurMat);
  collar.rotation.x = Math.PI * 0.5;
  collar.position.y = 0.86;
  santa.add(collar);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 12, 12),
    new THREE.MeshStandardMaterial({ color: '#f7d2b5', roughness: 0.65 })
  );
  head.position.y = 1.08;
  santa.add(head);
  const beard = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), whiteFurMat);
  beard.scale.set(1.0, 1.25, 0.85);
  beard.position.set(0, 0.88, 0.16);
  santa.add(beard);
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.58, 10), redLacquerMat);
  hat.position.set(0, 1.44, -0.06);
  hat.rotation.x = -0.35;
  santa.add(hat);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), whiteFurMat);
  pom.position.set(0, 1.68, -0.24);
  santa.add(pom);
  sleighGroup.add(santa);

  // 6b. 4 匹过审写实大角麋鹿队（统一使用无蒙皮 elk_realistic.glb，彻底杜绝 SkinnedMesh 原点穿帮！）
  const reindeer: ThreeSleighEntity['reindeer'] = [];
  const rudolphLight = new THREE.PointLight('#ff3b48', 10, 12, 1.5);

  const deerOffsets: Array<{ x: number; z: number; phase: number; scaleH: number; isRudolph?: boolean }> = [
    { x: -0.82, z: 3.5, phase: 0.0, scaleH: 1.85 },
    { x: 0.82, z: 3.5, phase: 0.9, scaleH: 1.82 },
    { x: -0.82, z: 6.4, phase: 1.8, scaleH: 1.90 },
    { x: 0.82, z: 6.4, phase: 2.7, scaleH: 1.96, isRudolph: true },
  ];

  const elkTpl = elkTemplate ?? stagTemplate;
  for (const cfg of deerOffsets) {
    const root = new THREE.Group();
    root.position.set(cfg.x, 0.35, cfg.z);

    if (elkTpl) {
      const deerMesh = cloneNormalizedModel(elkTpl, cfg.scaleH, {
        sinkY: 0,
        castShadow: false,
        receiveShadow: false,
        envMapIntensity: 1.05,
      });
      // 检查模型包围盒朝向，确保鹿首沿 +Z 飞行方向前进
      deerMesh.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(deerMesh);
      const sz = new THREE.Vector3();
      b.getSize(sz);
      if (sz.x > sz.z * 1.15) {
        deerMesh.rotation.y = Math.PI * 0.5;
      }
      root.add(deerMesh);
    }

    // 鎏金缰绳连接雪橇与每匹麋鹿
    const reinPts = [
      new THREE.Vector3(cfg.x * 0.52, 0.92, 0.9),
      new THREE.Vector3(cfg.x, 0.72, cfg.z * 0.55),
      new THREE.Vector3(cfg.x, 1.15, cfg.z + 0.25),
    ];
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(reinPts), 14, 0.022, 4, false), goldMat));

    // 领头鲁道夫鼻尖真实红光 PointLight！
    if (cfg.isRudolph) {
      const nose = new THREE.Mesh(
        new THREE.SphereGeometry(0.095, 8, 8),
        new THREE.MeshStandardMaterial({ color: '#ff5258', emissive: '#ff2430', emissiveIntensity: 4.8 })
      );
      nose.position.set(0, 1.32, 0.92);
      root.add(nose);
      rudolphLight.position.set(0, 1.32, 1.08);
      root.add(rudolphLight);
    }

    group.add(root);
    const dummy = new THREE.Group();
    reindeer.push({
      root,
      frontLeft: dummy,
      frontRight: dummy,
      backLeft: dummy,
      backRight: dummy,
      phase: cfg.phase,
    });
  }

  // 3D 样条曲线飞行航道（下压至阿尔卑斯极光雪峰黄金视野中央，全程清晰完整展示 4 麋鹿 + 红金大雪橇！）
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-26, 8.6, -18),
    new THREE.Vector3(-11, 9.8, -12),
    new THREE.Vector3(1.5, 8.4, -8.5),
    new THREE.Vector3(13, 9.4, -12),
    new THREE.Vector3(28, 10.6, -19),
  ]);

  const trailCount = 96;
  const trailPositions = new Float32Array(trailCount * 3);
  const trailAlphas = new Float32Array(trailCount);
  trailPositions.fill(-999);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
  const trailMat = new THREE.PointsMaterial({
    color: '#ffe294',
    size: 0.44,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const trailParticles = new THREE.Points(trailGeo, trailMat);

  return {
    group,
    reindeer,
    rudolphLight,
    lanternLight,
    curve,
    progress: 0,
    active: false,
    duration: 14.5,
    trailParticles,
    trailPositions,
    trailAlphas,
    trailCursor: 0,
  };
}
