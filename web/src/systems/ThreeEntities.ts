import * as THREE from 'three';
import type { TreeLightMode } from '../types';

/** 建筑 3D 实体运行时控制器（真实 PointLight + 窗玻璃自发光平滑开关，彻底告别丑陋黑遮罩！） */
export interface ThreeBuildingEntity {
  id: string;
  label: string;
  group: THREE.Group;
  lights: THREE.PointLight[];
  baseIntensities: number[];
  emissiveMaterials: Array<{ mat: THREE.MeshStandardMaterial; baseEmissive: number }>;
  flameMesh?: THREE.Mesh;
  chimneyWorldPos?: THREE.Vector3;
  lit: boolean;
  currentGlow: number; // [0, 1] 平滑过渡，模拟真实暖灯开关
  flickerPhase: number;
}

/** 3D 立体圣诞树实体运行时控制器（支持点击摇晃、切灯效与真实地形深度放置） */
export interface ThreeTreeEntity {
  id: string;
  isHero: boolean;
  group: THREE.Group;
  crownGroup: THREE.Group;
  bulbMeshes: Array<{ mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; basePhase: number; colorIdx: number }>;
  coreLight: THREE.PointLight;
  starMat: THREE.MeshStandardMaterial;
  lightMode: TreeLightMode;
  shakeAngle: number;
  shakeVel: number;
  windPhase: number;
  worldPos: THREE.Vector3;
  scale: number;
}

/** 真 3D 精细立体圣诞老人与 4 匹奔跑驯鹿雪橇实体 */
export interface ThreeSleighEntity {
  group: THREE.Group;
  reindeer: Array<{
    root: THREE.Group;
    frontLeft: THREE.Group;
    frontRight: THREE.Group;
    backLeft: THREE.Group;
    backRight: THREE.Group;
    phase: number;
  }>;
  rudolphLight: THREE.PointLight;
  lanternLight: THREE.PointLight;
  active: boolean;
  progress: number; // [0, 1] 沿 3D 样条曲线飞越山谷
  duration: number;
  curve: THREE.CatmullRomCurve3;
  trailParticles: THREE.Points;
  trailPositions: Float32Array;
  trailAlphas: Float32Array;
  trailCursor: number;
}

function seededRand(seed: number): () => number {
  let s = Math.floor(Math.abs(seed)) % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** 计算中央蜿蜒冰溪中心 X 坐标（从远方雪谷垭口柔婉流向左前方，避开主角圣诞树雪坡） */
export function getRiverCenterX(z: number): number {
  return -3.8 + Math.sin(z * 0.055 + 0.8) * 3.2 - Math.max(0, z) * 0.14;
}

/** 计算指定 Z 处的冰溪半宽（精致清透的阿尔卑斯山谷冰溪） */
export function getRiverHalfWidth(z: number): number {
  return THREE.MathUtils.clamp(1.65 + (z + 25) * 0.022, 1.15, 2.35);
}

/** 生成左右岸柔边透明羽化 + 冰晶微裂反光的冰溪程序化贴图（jsdom 环境自动返回 null） */
function createFrozenRiverTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, w, h);

  // 左右岸极柔和 Alpha 渐变（边缘完全羽化透明，与白雪地形自然交融无硬边！）
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, 'rgba(180, 224, 255, 0.0)');
  grad.addColorStop(0.16, 'rgba(150, 214, 252, 0.48)');
  grad.addColorStop(0.32, 'rgba(116, 198, 248, 0.88)');
  grad.addColorStop(0.5, 'rgba(98, 186, 245, 0.96)');
  grad.addColorStop(0.68, 'rgba(116, 198, 248, 0.88)');
  grad.addColorStop(0.84, 'rgba(150, 214, 252, 0.48)');
  grad.addColorStop(1.0, 'rgba(180, 224, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // 叠加精致清透冰面高光丝纹与浅冰裂纹
  const rand = seededRand(20261127);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 42; i++) {
    const x = w * (0.22 + rand() * 0.56);
    const y = rand() * h;
    const len = 28 + rand() * 75;
    const ang = (rand() - 0.5) * 0.55;
    ctx.strokeStyle = `rgba(220, 246, 255, ${(0.08 + rand() * 0.14).toFixed(2)})`;
    ctx.lineWidth = 0.8 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.sin(ang) * len, y + Math.cos(ang) * len);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 精确 3D 阿尔卑斯山谷地形高度采样（供地形网格生成 + 每栋建筑/每棵 3D 树精准扎根雪面！）
 * - 中左蜿蜒低平清透冰溪谷道（y ≈ -0.22）
 * - 右侧及中前部开阔平缓雪坡（承托主角 3D 圣诞树与现代玻璃壁炉暖房）
 * - 左侧中远景层叠梯田木屋山坡
 * - 后方（z < -26）锐利巍峨的阿尔卑斯刀削雪峰群
 */
export function sampleTerrainHeight(x: number, z: number): number {
  const riverX = getRiverCenterX(z);
  const distRiver = Math.abs(x - riverX);

  // 河床平缓浅凹槽
  const riverHalfW = getRiverHalfWidth(z);
  const bankBlend = THREE.MathUtils.smoothstep(distRiver, riverHalfW * 0.6, riverHalfW * 2.15);

  // 起伏柔缓雪谷基底
  let h = -0.22 + bankBlend * (1.2 + Math.sin(x * 0.08 + 0.4) * 0.32 + Math.cos(z * 0.075) * 0.28);

  // 右侧与中前部平缓雪原台地（承托主角 3D 圣诞树与近景玻璃暖房）
  const rightPlateau =
    Math.exp(-Math.pow((x - 5.2) / 7.8, 2) - Math.pow((z - 5.2) / 8.0, 2));
  h = THREE.MathUtils.lerp(h, 1.32, rightPlateau * 0.68);

  // 左侧梯田木屋山坡（x < -4.5 时优雅抬升）
  if (x < -4.5) {
    const leftSlope = Math.min(1, (-4.5 - x) / 24);
    h += Math.pow(leftSlope, 1.25) * 7.8 + Math.sin(x * 0.22 + z * 0.14) * 0.45;
  }

  // 右侧远缘山麓抬升（x > 13）
  if (x > 13) {
    const rightSlope = Math.min(1, (x - 13) / 26);
    h += Math.pow(rightSlope, 1.32) * 8.6 + Math.cos(x * 0.18 - z * 0.12) * 0.5;
  }

  // 后方巍峨锐利阿尔卑斯雪峰群（z < -22 开始耸起，采用 Ridged Multifractal 刀削山脊！）
  if (z < -20) {
    const farT = Math.min(1, (-20 - z) / 48);
    // 保留中央远方垭口略低以展现璀璨极光与暮金霞光，左右与深远双峰巍峨高耸
    const valleyPass = 0.42 + 0.58 * THREE.MathUtils.smoothstep(Math.abs(x - 1.5), 4.0, 26.0);
    const ridge1 = 1.0 - Math.abs(Math.sin(x * 0.075 + z * 0.042 + 0.8));
    const ridge2 = 1.0 - Math.abs(Math.cos(x * 0.145 - z * 0.085 + 1.9));
    const ridge3 = 1.0 - Math.abs(Math.sin(x * 0.27 + z * 0.19));
    const sharpPeak = Math.pow(ridge1, 1.75) * 18.5 + Math.pow(ridge2, 1.9) * 8.2 + Math.pow(ridge3, 2.0) * 2.6;
    h += Math.pow(farT, 1.18) * valleyPass * sharpPeak;
  }

  return h;
}

/**
 * 1. 构建真 3D 阿尔卑斯雪峰与起伏雪谷地形 + 镜面微反光冰河
 */
export function buildAlpineTerrain(): { terrainMesh: THREE.Mesh; riverMesh: THREE.Mesh } {
  const width = 148;
  const depth = 112;
  const segX = 128;
  const segZ = 112;

  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI * 0.5);
  // 将地形向远处平移覆盖 z ∈ [-84, +28]
  geo.translate(0, 0, -28);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, sampleTerrainHeight(x, z));
  }
  geo.computeVertexNormals();

  // 根据真实法线斜率、高度与朝向写入电影级顶点色（雪面冷白/暖暮峰脊/陡峭冷蓝花岗岩壁！）
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cSnowNear = new THREE.Color('#c6d8f2');
  const cSnowPeak = new THREE.Color('#f4efe8');
  const cWarmRidge = new THREE.Color('#ffd9b0');
  const cRockDark = new THREE.Color('#233252');
  const cRockMid = new THREE.Color('#3b5178');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = norm.getX(i);
    const ny = norm.getY(i);

    // ny 越小代表坡度越陡（岩壁裸露），ny 接近 1 代表积雪饱满
    const snowCover = THREE.MathUtils.smoothstep(ny, 0.52, 0.80);
    const farPeakBoost = THREE.MathUtils.smoothstep(y, 5.0, 18.0);
    tmp.copy(cRockDark).lerp(cRockMid, THREE.MathUtils.clamp((ny - 0.25) * 1.5, 0, 1));

    const snowCol = cSnowNear.clone().lerp(cSnowPeak, farPeakBoost * 0.72);
    // 远方雪峰迎向西方暖暮霞光的山棱泛起细腻暮金微晕（新海诚式冬暮质感！）
    const warmSunHit = THREE.MathUtils.clamp(nx * 0.65 + 0.35, 0, 1) * farPeakBoost * THREE.MathUtils.smoothstep(z, -18, -58);
    snowCol.lerp(cWarmRidge, warmSunHit * 0.55);

    tmp.lerp(snowCol, snowCover);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.05,
  });
  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.name = 'alpine-terrain';
  terrainMesh.userData = { entityType: 'terrain' };

  // 蜿蜒清透冰溪丝带网格（严格沿河道中心蜿蜒铺设，左右岸 Alpha 柔边羽化，清透反光冰川蓝！）
  const riverSegZ = 76;
  const riverSegX = 10;
  const zStart = -24;
  const zEnd = 22;
  const rPositions = new Float32Array((riverSegZ + 1) * (riverSegX + 1) * 3);
  const rUvs = new Float32Array((riverSegZ + 1) * (riverSegX + 1) * 2);
  const rIndices: number[] = [];

  for (let iz = 0; iz <= riverSegZ; iz++) {
    const vz = iz / riverSegZ;
    const z = THREE.MathUtils.lerp(zStart, zEnd, vz);
    const cx = getRiverCenterX(z);
    const halfW = getRiverHalfWidth(z) * 1.48;
    const centerY = sampleTerrainHeight(cx, z) + 0.14;

    for (let ix = 0; ix <= riverSegX; ix++) {
      const ux = ix / riverSegX;
      const x = cx + (ux - 0.5) * 2 * halfW;
      // 岸边微贴地形高度防止悬空或硬切
      const edgeT = Math.abs(ux - 0.5) * 2;
      const y = THREE.MathUtils.lerp(centerY, sampleTerrainHeight(x, z) + 0.04, Math.pow(edgeT, 2.2) * 0.65);

      const idx = iz * (riverSegX + 1) + ix;
      rPositions[idx * 3] = x;
      rPositions[idx * 3 + 1] = y;
      rPositions[idx * 3 + 2] = z;
      rUvs[idx * 2] = ux;
      rUvs[idx * 2 + 1] = vz;
    }
  }
  for (let iz = 0; iz < riverSegZ; iz++) {
    for (let ix = 0; ix < riverSegX; ix++) {
      const a = iz * (riverSegX + 1) + ix;
      const b = a + 1;
      const c = a + (riverSegX + 1);
      const d = c + 1;
      rIndices.push(a, c, b, b, c, d);
    }
  }
  const riverGeo = new THREE.BufferGeometry();
  riverGeo.setAttribute('position', new THREE.BufferAttribute(rPositions, 3));
  riverGeo.setAttribute('uv', new THREE.BufferAttribute(rUvs, 2));
  riverGeo.setIndex(rIndices);
  riverGeo.computeVertexNormals();

  const riverTex = createFrozenRiverTexture();
  const riverMat = new THREE.MeshStandardMaterial({
    color: '#88d4fa',
    emissive: '#3274b5',
    emissiveIntensity: 0.42,
    roughness: 0.14,
    metalness: 0.34,
    ...(riverTex ? { map: riverTex } : {}),
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const riverMesh = new THREE.Mesh(riverGeo, riverMat);
  riverMesh.receiveShadow = true;
  riverMesh.name = 'frozen-river';

  return { terrainMesh, riverMesh };
}

/**
 * 2. 构建真 3D 星空穹顶 + WebGL 体积北极光天幕（位于远山主峰之后，零多边形接缝！）
 */
export function createSkyAndAuroraDome(): {
  skyGroup: THREE.Group;
  auroraUniforms: { uTime: { value: number }; uIntensity: { value: number } };
  starsPoints: THREE.Points;
} {
  const skyGroup = new THREE.Group();

  // 2a. 深邃暮夜到暖琥珀地平线渐变球形天穹
  const domeGeo = new THREE.SphereGeometry(145, 32, 20);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {},
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldDir;
      void main() {
        float h = clamp(vWorldDir.y, -0.1, 1.0);
        vec3 zenith = vec3(0.018, 0.045, 0.125);
        vec3 midSky = vec3(0.055, 0.135, 0.285);
        vec3 horizonCool = vec3(0.14, 0.25, 0.44);
        vec3 horizonWarm = vec3(0.76, 0.48, 0.30);

        vec3 col = mix(horizonCool, midSky, smoothstep(0.0, 0.32, h));
        col = mix(col, zenith, smoothstep(0.28, 0.78, h));

        // 远方山谷垭口低空柔和新海诚式暮金晚霞辉光
        float azGlow = exp(-pow((vWorldDir.x + 0.04) * 2.4, 2.0)) * exp(-pow((h - 0.04) * 7.5, 2.0));
        col = mix(col, horizonWarm, clamp(azGlow * 0.72, 0.0, 0.72));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  skyGroup.add(new THREE.Mesh(domeGeo, domeMat));

  // 2b. 1200 颗冷暖色温 3D 繁星
  const rand = seededRand(20261227);
  const starCount = 1200;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  const palettes = [
    new THREE.Color('#ffffff'),
    new THREE.Color('#fff2cc'),
    new THREE.Color('#cfe8ff'),
    new THREE.Color('#ffe0a8'),
  ];
  for (let i = 0; i < starCount; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(0.08 + rand() * 0.92);
    const r = 132;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    const c = palettes[Math.floor(rand() * palettes.length)];
    const bright = 0.55 + rand() * 0.45;
    starCol[i * 3] = c.r * bright;
    starCol[i * 3 + 1] = c.g * bright;
    starCol[i * 3 + 2] = c.b * bright;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  const starMat = new THREE.PointsMaterial({
    size: 1.05,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const starsPoints = new THREE.Points(starGeo, starMat);
  skyGroup.add(starsPoints);

  // 2c. 3D 远空双层体积北极光曲面幕帘（精准落于阿尔卑斯雪峰上方黄金视野，完美被雪峰自然遮挡底部！）
  const auroraUniforms = {
    uTime: { value: 0 },
    uIntensity: { value: 0.85 },
  };
  const createAuroraLayerMat = (layerOffset: number, hueShift: number) =>
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: auroraUniforms.uTime,
        uIntensity: auroraUniforms.uIntensity,
        uLayerOffset: { value: layerOffset },
        uHueShift: { value: hueShift },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        varying vec2 vUv;
        uniform float uTime;
        uniform float uIntensity;
        uniform float uLayerOffset;
        uniform float uHueShift;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * vnoise(p);
            p = p * 2.04 + vec2(17.1, 31.7);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          float x = vUv.x;
          float y = vUv.y;
          float t = uTime * 0.22 + uLayerOffset;

          // 柔美流动的多重极光弧带折叠波浪
          float waveA = sin(x * 7.2 + t * 0.95) * 0.085 + sin(x * 14.5 - t * 0.65) * 0.038;
          float waveB = cos(x * 5.1 - t * 0.72 + 1.4) * 0.095 + sin(x * 19.0 + t * 1.15) * 0.025;

          float band1Y = y - (0.28 + waveA);
          float band2Y = y - (0.48 + waveB);

          // 极光底部锐利明亮、向上如丝绸光柱拉长淡出
          float curtain1 = smoothstep(-0.08, 0.06, band1Y) * exp(-max(0.0, band1Y) * 3.1);
          float curtain2 = smoothstep(-0.10, 0.08, band2Y) * exp(-max(0.0, band2Y) * 2.6) * 0.78;

          // 垂直磁力线光柱射线纹理（经典极光垂直光束！）
          float rays1 = 0.42 + 0.58 * fbm(vec2(x * 26.0 + t * 0.45, y * 2.4 - t * 0.12));
          float rays2 = 0.38 + 0.62 * fbm(vec2(x * 34.0 - t * 0.52 + 4.2, y * 2.8 + t * 0.1));
          float shimmer = 0.78 + 0.22 * sin(x * 42.0 + uTime * 1.6 + uLayerOffset * 3.0);

          float energy1 = curtain1 * rays1 * shimmer;
          float energy2 = curtain2 * rays2;

          // 翡翠绿下缘 -> 冰青中段 -> 梦幻极光紫罗兰上梢
          vec3 cGreen = mix(vec3(0.14, 0.98, 0.64), vec3(0.10, 0.86, 0.95), uHueShift);
          vec3 cCyan = vec3(0.12, 0.78, 0.98);
          vec3 cViolet = vec3(0.58, 0.30, 0.96);

          vec3 col1 = mix(cGreen, cCyan, smoothstep(0.04, 0.28, band1Y));
          col1 = mix(col1, cViolet, smoothstep(0.24, 0.56, band1Y));

          vec3 col2 = mix(cCyan, cViolet, smoothstep(0.02, 0.42, band2Y));

          vec3 rgb = col1 * energy1 * 1.35 + col2 * energy2 * 1.05;

          // 左右边缘与上下端平滑羽化，零硬边接缝
          float edgeMask =
            smoothstep(0.02, 0.22, x) * smoothstep(0.98, 0.78, x) *
            smoothstep(0.02, 0.16, y) * smoothstep(0.98, 0.74, y);

          rgb *= edgeMask * uIntensity * 1.18;
          float alpha = clamp(max(rgb.r, max(rgb.g, rgb.b)) * 0.92, 0.0, 0.92);
          gl_FragColor = vec4(rgb, alpha);
        }
      `,
    });

  // 主极光弧幕（紧贴远方雪峰上方夜空，正对相机 -Z 方向：theta ∈ [0.62π, 1.38π]）
  const auroraGeo1 = new THREE.CylinderGeometry(96, 96, 44, 64, 1, true, Math.PI * 0.62, Math.PI * 0.76);
  const auroraMesh1 = new THREE.Mesh(auroraGeo1, createAuroraLayerMat(0.0, 0.0));
  auroraMesh1.position.set(0, 22, 0);
  skyGroup.add(auroraMesh1);

  // 副极光远空弧幕（微微错位增厚真 3D 纵深层次感）
  const auroraGeo2 = new THREE.CylinderGeometry(108, 108, 48, 56, 1, true, Math.PI * 0.56, Math.PI * 0.88);
  const auroraMesh2 = new THREE.Mesh(auroraGeo2, createAuroraLayerMat(2.4, 0.35));
  auroraMesh2.position.set(0, 27, 0);
  skyGroup.add(auroraMesh2);

  return { skyGroup, auroraUniforms, starsPoints };
}

/** 辅助函数：把建筑组内全部 Mesh 打上统一的射线拾取标识 */
function tagBuildingMeshes(group: THREE.Group, id: string, label: string): void {
  group.traverse((obj) => {
    obj.userData.entityType = 'building';
    obj.userData.entityId = id;
    obj.userData.label = label;
  });
}

/**
 * 3. 真 3D 现代黑钢玻璃壁炉暖房实体（近景右侧雪坡核心地标，支持真实 PointLight 开关灯！）
 */
export function createGlassConservatoryEntity(
  id: string,
  x: number,
  z: number,
  rotY = -0.46
): ThreeBuildingEntity {
  const group = new THREE.Group();
  const groundY = sampleTerrainHeight(x, z);
  group.position.set(x, groundY - 0.12, z);
  group.rotation.y = rotY;

  const lights: THREE.PointLight[] = [];
  const baseIntensities: number[] = [];
  const emissiveMaterials: Array<{ mat: THREE.MeshStandardMaterial; baseEmissive: number }> = [];

  const steelMat = new THREE.MeshStandardMaterial({ color: '#1a202c', roughness: 0.42, metalness: 0.72 });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#7a4b2a', roughness: 0.76, metalness: 0.05 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#585c68', roughness: 0.92, metalness: 0.04 });
  const snowMat = new THREE.MeshStandardMaterial({ color: '#e6effa', roughness: 0.82, metalness: 0.04 });

  // 3a. 覆雪石砌基座（稳稳嵌入雪坡）
  const baseMesh = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.85, 4.4), stoneMat);
  baseMesh.position.y = 0.25;
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  group.add(baseMesh);

  const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.12, 3.9), woodMat);
  floorMesh.position.y = 0.72;
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  // 3b. 内部温馨暖木后墙、书架与石砌壁炉 + 跳动 3D 火焰
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(4.8, 2.5, 0.18), woodMat);
  backWall.position.set(0, 1.98, -1.78);
  group.add(backWall);

  // 石砌壁炉与烟道
  const fireplaceBody = new THREE.Mesh(new THREE.BoxGeometry(1.35, 2.7, 0.72), stoneMat);
  fireplaceBody.position.set(1.05, 2.05, -1.35);
  group.add(fireplaceBody);

  const hearthGlowMat = new THREE.MeshStandardMaterial({
    color: '#ff9e2c',
    emissive: '#ff7b14',
    emissiveIntensity: 3.2,
    roughness: 0.3,
  });
  emissiveMaterials.push({ mat: hearthGlowMat, baseEmissive: 3.2 });
  const flameMesh = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.65, 7), hearthGlowMat);
  flameMesh.position.set(1.05, 1.25, -0.96);
  group.add(flameMesh);

  // 室内温暖书架剪影与木椅
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.1, 0.38), new THREE.MeshStandardMaterial({ color: '#5c351c', roughness: 0.8 }));
  shelf.position.set(-1.35, 1.82, -1.52);
  group.add(shelf);

  // 3c. 黑钢落地玻璃框架立柱与横梁
  const pillarGeo = new THREE.BoxGeometry(0.14, 2.75, 0.14);
  const pillarXs = [-2.55, -0.85, 0.85, 2.55];
  const pillarZs = [-1.92, 1.92];
  for (const px of pillarXs) {
    for (const pz of pillarZs) {
      const p = new THREE.Mesh(pillarGeo, steelMat);
      p.position.set(px, 2.08, pz);
      p.castShadow = true;
      group.add(p);
    }
  }
  const beamFront = new THREE.Mesh(new THREE.BoxGeometry(5.32, 0.16, 0.18), steelMat);
  beamFront.position.set(0, 3.42, 1.92);
  group.add(beamFront);
  const beamBack = beamFront.clone();
  beamBack.position.z = -1.92;
  group.add(beamBack);

  // 3d. 半透明磨砂玻璃幕墙（开灯时折射暖琥珀壁炉辉光，关灯时自然回归清冷透明夜色玻璃，零黑框！）
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#ffe0b2',
    emissive: '#ff9d3b',
    emissiveIntensity: 0.72,
    roughness: 0.22,
    metalness: 0.15,
    transparent: true,
    opacity: 0.44,
    side: THREE.DoubleSide,
  });
  emissiveMaterials.push({ mat: glassMat, baseEmissive: 0.72 });

  const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(5.05, 2.62), glassMat);
  frontGlass.position.set(0, 2.08, 1.90);
  group.add(frontGlass);

  const leftGlass = new THREE.Mesh(new THREE.PlaneGeometry(3.75, 2.62), glassMat);
  leftGlass.rotation.y = Math.PI * 0.5;
  leftGlass.position.set(-2.53, 2.08, 0);
  group.add(leftGlass);

  const rightGlass = leftGlass.clone();
  rightGlass.position.x = 2.53;
  group.add(rightGlass);

  // 3e. 室内屋顶悬挂的暖金灯串球
  const bulbMat = new THREE.MeshStandardMaterial({
    color: '#fff2c2',
    emissive: '#ffc454',
    emissiveIntensity: 2.6,
    roughness: 0.2,
  });
  emissiveMaterials.push({ mat: bulbMat, baseEmissive: 2.6 });
  const bulbGeo = new THREE.SphereGeometry(0.085, 8, 8);
  for (let i = 0; i < 7; i++) {
    const u = i / 6;
    const b = new THREE.Mesh(bulbGeo, bulbMat);
    b.position.set(-2.1 + u * 4.2, 3.16 - Math.sin(u * Math.PI) * 0.22, 1.52);
    group.add(b);
  }

  // 3f. 覆雪双坡人字屋顶 + 晶莹 3D 冰凌 + 烟囱
  const roofSlopeW = 3.25;
  const roofLen = 4.65;
  const roofL = new THREE.Mesh(new THREE.BoxGeometry(roofSlopeW, 0.22, roofLen), steelMat);
  roofL.position.set(-1.35, 4.12, 0);
  roofL.rotation.z = 0.52;
  roofL.castShadow = true;
  group.add(roofL);

  const roofR = new THREE.Mesh(new THREE.BoxGeometry(roofSlopeW, 0.22, roofLen), steelMat);
  roofR.position.set(1.35, 4.12, 0);
  roofR.rotation.z = -0.52;
  roofR.castShadow = true;
  group.add(roofR);

  // 厚雪顶覆盖
  const snowL = new THREE.Mesh(new THREE.BoxGeometry(roofSlopeW * 1.02, 0.26, roofLen * 1.01), snowMat);
  snowL.position.set(-1.35, 4.28, 0);
  snowL.rotation.z = 0.52;
  snowL.receiveShadow = true;
  group.add(snowL);

  const snowR = new THREE.Mesh(new THREE.BoxGeometry(roofSlopeW * 1.02, 0.26, roofLen * 1.01), snowMat);
  snowR.position.set(1.35, 4.28, 0);
  snowR.rotation.z = -0.52;
  snowR.receiveShadow = true;
  group.add(snowR);

  // 屋檐垂挂 3D 晶莹冰凌
  const icicleMat = new THREE.MeshStandardMaterial({
    color: '#d8f0ff',
    emissive: '#386292',
    emissiveIntensity: 0.28,
    roughness: 0.12,
    metalness: 0.25,
    transparent: true,
    opacity: 0.84,
  });
  for (let i = 0; i < 11; i++) {
    const len = 0.24 + ((i * 7) % 5) * 0.08;
    const ic = new THREE.Mesh(new THREE.ConeGeometry(0.045, len, 5), icicleMat);
    ic.rotation.x = Math.PI;
    ic.position.set(-2.72, 3.22 - len * 0.5, -1.9 + i * 0.38);
    group.add(ic);
  }

  // 屋顶烟囱
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.45, 0.55), stoneMat);
  chimney.position.set(1.05, 4.95, -0.85);
  chimney.castShadow = true;
  group.add(chimney);

  // 3g. 真实 3D 点光源（室内壁炉主光 + 屋外雪坡暖光漫射）
  const indoorLight = new THREE.PointLight('#ffaa44', 18, 17, 1.45);
  indoorLight.position.set(0.5, 2.1, 0.4);
  group.add(indoorLight);
  lights.push(indoorLight);
  baseIntensities.push(18);

  const spillLight = new THREE.PointLight('#ffb85c', 9.5, 14, 1.6);
  spillLight.position.set(-0.2, 1.8, 3.1);
  group.add(spillLight);
  lights.push(spillLight);
  baseIntensities.push(9.5);

  tagBuildingMeshes(group, id, '极夜玻璃壁炉暖房');
  group.updateMatrixWorld(true);
  const chimneyWorldPos = new THREE.Vector3(1.05, 5.75, -0.85).applyMatrix4(group.matrixWorld);

  return {
    id,
    label: '极夜玻璃壁炉暖房',
    group,
    lights,
    baseIntensities,
    emissiveMaterials,
    flameMesh,
    chimneyWorldPos,
    lit: true,
    currentGlow: 1,
    flickerPhase: 0.3,
  };
}

/**
 * 4. 真 3D 阿尔卑斯冬夜木屋实体（可布置在中景与远景雪坡，每栋独立射线拾取与真实 PointLight 开关灯！）
 */
export function createAlpineCottageEntity(
  id: string,
  label: string,
  x: number,
  z: number,
  scale = 1.0,
  rotY = 0.35
): ThreeBuildingEntity {
  const group = new THREE.Group();
  const groundY = sampleTerrainHeight(x, z);
  group.position.set(x, groundY - 0.15 * scale, z);
  group.rotation.y = rotY;
  group.scale.setScalar(scale);

  const lights: THREE.PointLight[] = [];
  const baseIntensities: number[] = [];
  const emissiveMaterials: Array<{ mat: THREE.MeshStandardMaterial; baseEmissive: number }> = [];

  const wallMat = new THREE.MeshStandardMaterial({ color: '#5c3c28', roughness: 0.88 });
  const timberMat = new THREE.MeshStandardMaterial({ color: '#382216', roughness: 0.9 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#555d6e', roughness: 0.92 });
  const snowMat = new THREE.MeshStandardMaterial({ color: '#dde8f7', roughness: 0.84 });

  // 石基与木墙主体
  const base = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.75, 3.0), stoneMat);
  base.position.y = 0.32;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  const body = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.0, 2.8), wallMat);
  body.position.y = 1.65;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // 覆雪厚坡屋顶（三角棱柱 + 雪帽）
  const roofGeo = new THREE.ConeGeometry(2.85, 1.85, 4);
  roofGeo.rotateY(Math.PI * 0.25);
  const roof = new THREE.Mesh(roofGeo, timberMat);
  roof.scale.set(1.06, 1.0, 0.92);
  roof.position.y = 3.55;
  roof.castShadow = true;
  group.add(roof);

  const snowRoof = new THREE.Mesh(roofGeo, snowMat);
  snowRoof.scale.set(1.09, 0.96, 0.95);
  snowRoof.position.y = 3.68;
  snowRoof.receiveShadow = true;
  group.add(snowRoof);

  // 石砌烟囱
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.48, 1.35, 0.48), stoneMat);
  chimney.position.set(-0.85, 4.15, -0.35);
  group.add(chimney);

  // 真实 3D 暖光格栅窗（关灯时材质 emissiveIntensity 降至 0，变回深蓝玻璃质感，无任何黑遮罩！）
  const winMat = new THREE.MeshStandardMaterial({
    color: '#203252',
    emissive: '#ffb648',
    emissiveIntensity: 2.35,
    roughness: 0.25,
    metalness: 0.2,
  });
  emissiveMaterials.push({ mat: winMat, baseEmissive: 2.35 });

  const winPositions: Array<[number, number, number, number]> = [
    [-0.82, 1.68, 1.42, 0],
    [0.82, 1.68, 1.42, 0],
    [0, 2.95, 1.06, 0],
    [1.72, 1.68, 0.4, Math.PI * 0.5],
    [1.72, 1.68, -0.65, Math.PI * 0.5],
  ];
  for (const [wx, wy, wz, ry] of winPositions) {
    const wMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.72), winMat);
    wMesh.position.set(wx, wy, wz);
    wMesh.rotation.y = ry;
    group.add(wMesh);
  }

  // 真实点光源照亮木屋门前雪坡
  const ptLight = new THREE.PointLight('#ffb24c', 11.5 * scale, 13 * scale, 1.55);
  ptLight.position.set(0.4, 1.85, 2.35);
  group.add(ptLight);
  lights.push(ptLight);
  baseIntensities.push(11.5 * scale);

  tagBuildingMeshes(group, id, label);
  group.updateMatrixWorld(true);
  const chimneyWorldPos = new THREE.Vector3(-0.85, 4.9, -0.35).applyMatrix4(group.matrixWorld);

  return {
    id,
    label,
    group,
    lights,
    baseIntensities,
    emissiveMaterials,
    chimneyWorldPos,
    lit: true,
    currentGlow: 1,
    flickerPhase: Math.abs(x * 0.7 + z * 0.3),
  };
}

/**
 * 5. 真 3D 远景阿尔卑斯尖顶钟楼教堂实体（独立 3D 实体，可点击真实开关玫瑰窗与钟楼暖灯！）
 */
export function createAlpineChapelEntity(
  id: string,
  x: number,
  z: number,
  scale = 1.15,
  rotY = 0.42
): ThreeBuildingEntity {
  const group = new THREE.Group();
  const groundY = sampleTerrainHeight(x, z);
  group.position.set(x, groundY - 0.2 * scale, z);
  group.rotation.y = rotY;
  group.scale.setScalar(scale);

  const lights: THREE.PointLight[] = [];
  const baseIntensities: number[] = [];
  const emissiveMaterials: Array<{ mat: THREE.MeshStandardMaterial; baseEmissive: number }> = [];

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#6b646c', roughness: 0.88 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#2b3448', roughness: 0.8 });
  const snowMat = new THREE.MeshStandardMaterial({ color: '#e2ecfa', roughness: 0.82 });

  // 教堂正厅
  const nave = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.8, 5.2), stoneMat);
  nave.position.y = 1.4;
  nave.castShadow = true;
  group.add(nave);

  const naveRoof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 2.1, 4), snowMat);
  naveRoof.rotation.y = Math.PI * 0.25;
  naveRoof.scale.set(0.85, 1.0, 1.38);
  naveRoof.position.y = 3.8;
  group.add(naveRoof);

  // 高耸尖顶钟楼塔身
  const tower = new THREE.Mesh(new THREE.BoxGeometry(1.75, 5.6, 1.75), stoneMat);
  tower.position.set(0, 2.8, 2.15);
  tower.castShadow = true;
  group.add(tower);

  const spire = new THREE.Mesh(new THREE.ConeGeometry(1.35, 3.8, 4), roofMat);
  spire.rotation.y = Math.PI * 0.25;
  spire.position.set(0, 7.5, 2.15);
  group.add(spire);

  const spireSnow = new THREE.Mesh(new THREE.ConeGeometry(1.38, 3.6, 4), snowMat);
  spireSnow.rotation.y = Math.PI * 0.25;
  spireSnow.position.set(0, 7.62, 2.15);
  group.add(spireSnow);

  // 发光玫瑰花窗、钟面与侧拱窗
  const winMat = new THREE.MeshStandardMaterial({
    color: '#1b2b48',
    emissive: '#ffc458',
    emissiveIntensity: 2.6,
    roughness: 0.22,
  });
  emissiveMaterials.push({ mat: winMat, baseEmissive: 2.6 });

  const roseWin = new THREE.Mesh(new THREE.CircleGeometry(0.62, 16), winMat);
  roseWin.position.set(0, 4.35, 3.05);
  group.add(roseWin);

  const doorWin = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.45), winMat);
  doorWin.position.set(0, 1.25, 3.05);
  group.add(doorWin);

  for (let i = -1; i <= 1; i++) {
    const sideW = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 1.15), winMat);
    sideW.rotation.y = Math.PI * 0.5;
    sideW.position.set(1.92, 1.65, i * 1.35 - 0.3);
    group.add(sideW);
  }

  const ptLight = new THREE.PointLight('#ffc058', 15 * scale, 18 * scale, 1.45);
  ptLight.position.set(0.8, 3.2, 4.1);
  group.add(ptLight);
  lights.push(ptLight);
  baseIntensities.push(15 * scale);

  tagBuildingMeshes(group, id, '山谷尖顶钟楼教堂');

  return {
    id,
    label: '山谷尖顶钟楼教堂',
    group,
    lights,
    baseIntensities,
    emissiveMaterials,
    lit: true,
    currentGlow: 1,
    flickerPhase: 1.9,
  };
}

/**
 * 6. 真 3D 立体云杉圣诞树实体（多层放射 3D 针叶枝簇 + 枝面积雪 + 螺旋发光微灯 + 金属玻璃彩球 + 3D 礼盒堆）
 *    支持种在近景雪原、中景暖房旁、甚至远景山坡木屋旁，具备真实近大远小、GPU 投影与前后遮挡！
 */
export function create3DChristmasTreeEntity(
  id: string,
  x: number,
  z: number,
  scale = 1.0,
  lightMode: TreeLightMode = 'festive',
  isHero = false,
  seed = 101
): ThreeTreeEntity {
  const rand = seededRand(seed);
  const group = new THREE.Group();
  const groundY = sampleTerrainHeight(x, z);
  group.position.set(x, groundY - 0.08 * scale, z);
  group.scale.setScalar(scale);

  const crownGroup = new THREE.Group();
  group.add(crownGroup);

  // 6a. 立体树干
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#422618', roughness: 0.92 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.32, 1.65, 8), trunkMat);
  trunk.position.y = 0.8;
  trunk.castShadow = true;
  crownGroup.add(trunk);

  // 6b. 9 轮放射状真 3D 立体松枝扇 + 枝顶厚雪帽（非单一光秃圆锥！）
  const pineDarkMat = new THREE.MeshStandardMaterial({ color: '#0f3628', roughness: 0.82 });
  const pineMidMat = new THREE.MeshStandardMaterial({ color: '#1b5039', roughness: 0.78 });
  const snowCapMat = new THREE.MeshStandardMaterial({ color: '#e6effa', roughness: 0.78, metalness: 0.05 });

  const whorls = isHero ? 10 : 8;
  const totalH = 5.4;
  for (let w = 0; w < whorls; w++) {
    const frac = w / (whorls - 1); // 0=底轮, 1=顶轮
    const y = 0.92 + frac * (totalH - 1.15);
    const tierR = (1.95 - Math.pow(frac, 0.85) * 1.62) * (0.94 + rand() * 0.12);
    const boughCount = Math.max(5, Math.round(9 - frac * 4));
    const phaseOff = w * 1.18 + rand() * 0.4;

    // 内部实心树芯锥体（防止缝隙透空同时增强体积厚度）
    const coreCone = new THREE.Mesh(
      new THREE.ConeGeometry(tierR * 0.68, 1.05 - frac * 0.4, 7),
      pineDarkMat
    );
    coreCone.position.y = y + 0.12;
    coreCone.castShadow = true;
    crownGroup.add(coreCone);

    for (let b = 0; b < boughCount; b++) {
      const ang = phaseOff + (b / boughCount) * Math.PI * 2 + (rand() - 0.5) * 0.22;
      const bLen = tierR * (0.88 + rand() * 0.24);
      const bGroup = new THREE.Group();
      bGroup.position.set(0, y, 0);
      bGroup.rotation.y = ang;

      // 每根立体松枝由宽厚微扁圆锥构成，自然微垂向外舒展
      const frondGeo = new THREE.ConeGeometry(bLen * 0.34, bLen * 1.08, 6);
      frondGeo.rotateZ(-Math.PI * 0.5);
      const frond = new THREE.Mesh(frondGeo, b % 2 === 0 ? pineMidMat : pineDarkMat);
      frond.scale.set(1.0, 0.52, 0.86);
      frond.position.set(bLen * 0.52, -0.08 * (1 - frac), 0);
      frond.rotation.z = -0.22 + frac * 0.14;
      frond.castShadow = true;
      frond.receiveShadow = true;
      bGroup.add(frond);

      // 枝顶饱满立体积雪帽
      if (rand() > 0.18) {
        const snowCap = new THREE.Mesh(new THREE.SphereGeometry(bLen * 0.24, 6, 5), snowCapMat);
        snowCap.scale.set(1.35, 0.38, 0.85);
        snowCap.position.set(bLen * 0.62, 0.08 - 0.06 * (1 - frac), 0);
        snowCap.receiveShadow = true;
        bGroup.add(snowCap);
      }
      crownGroup.add(bGroup);
    }
  }

  // 尖俏树顶主梢
  const topSpire = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.95, 7), pineMidMat);
  topSpire.position.y = totalH - 0.15;
  crownGroup.add(topSpire);

  // 6c. 3D 螺旋环绕发光金丝带（TubeGeometry 沿真三维螺旋线绕树 3.5 圈！）
  const spiralPts: THREE.Vector3[] = [];
  const spiralSteps = 56;
  for (let i = 0; i <= spiralSteps; i++) {
    const f = i / spiralSteps;
    const h = 0.95 + f * (totalH - 1.45);
    const r = (1.92 - Math.pow(f, 0.86) * 1.62) * 1.02;
    const ang = f * Math.PI * 2 * 3.4;
    spiralPts.push(new THREE.Vector3(Math.cos(ang) * r, h, Math.sin(ang) * r));
  }
  const garlandCurve = new THREE.CatmullRomCurve3(spiralPts);
  const garlandGeo = new THREE.TubeGeometry(garlandCurve, 64, 0.036, 5, false);
  const garlandMat = new THREE.MeshStandardMaterial({
    color: '#ffe08a',
    emissive: '#ffbe4a',
    emissiveIntensity: 1.35,
    roughness: 0.3,
    metalness: 0.65,
  });
  crownGroup.add(new THREE.Mesh(garlandGeo, garlandMat));

  // 6d. 3D 发光暖灯珠（40 颗独立 3D 球体，支持模式切换与呼吸闪烁！）
  const bulbMeshes: ThreeTreeEntity['bulbMeshes'] = [];
  const bulbGeo = new THREE.SphereGeometry(0.065, 7, 7);
  const bulbCount = isHero ? 42 : 28;
  for (let i = 0; i < bulbCount; i++) {
    const f = (i + 0.5) / bulbCount;
    const h = 0.95 + f * (totalH - 1.35);
    const r = (1.90 - Math.pow(f, 0.86) * 1.58) * (0.94 + rand() * 0.14);
    const ang = i * 2.39996 + rand() * 0.3;
    const mat = new THREE.MeshStandardMaterial({
      color: '#fff6d8',
      emissive: '#ffd26a',
      emissiveIntensity: 2.4,
      roughness: 0.15,
    });
    const mesh = new THREE.Mesh(bulbGeo, mat);
    mesh.position.set(Math.cos(ang) * r, h, Math.sin(ang) * r);
    crownGroup.add(mesh);
    bulbMeshes.push({ mesh, mat, basePhase: rand() * Math.PI * 2, colorIdx: i % 5 });
  }

  // 6e. 高光泽金属/吹制玻璃 3D 彩球
  const baubleGeo = new THREE.SphereGeometry(0.145, 10, 10);
  const baubleMats = [
    new THREE.MeshStandardMaterial({ color: '#c82032', roughness: 0.16, metalness: 0.78 }),
    new THREE.MeshStandardMaterial({ color: '#e6b84c', roughness: 0.18, metalness: 0.85 }),
    new THREE.MeshStandardMaterial({ color: '#228258', roughness: 0.2, metalness: 0.72 }),
  ];
  const baubleCount = isHero ? 18 : 12;
  for (let i = 0; i < baubleCount; i++) {
    const f = (i + 0.4) / baubleCount;
    const h = 1.05 + f * (totalH - 1.65);
    const r = (1.88 - Math.pow(f, 0.86) * 1.54) * 0.98;
    const ang = i * 2.39996 + 1.1;
    const bb = new THREE.Mesh(baubleGeo, baubleMats[i % baubleMats.length]);
    bb.position.set(Math.cos(ang) * r, h, Math.sin(ang) * r);
    crownGroup.add(bb);
  }

  // 6f. 3D 璀璨立体五角金顶星（ExtrudeGeometry 精致斜角五角星！）
  const starShape = new THREE.Shape();
  const outerR = 0.38;
  const innerR = 0.16;
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? outerR : innerR;
    const ang = (i * Math.PI) / 5 + Math.PI * 0.5;
    const sx = Math.cos(ang) * rad;
    const sy = Math.sin(ang) * rad;
    if (i === 0) starShape.moveTo(sx, sy);
    else starShape.lineTo(sx, sy);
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
    color: '#ffe998',
    emissive: '#ffc94a',
    emissiveIntensity: 2.8,
    roughness: 0.18,
    metalness: 0.82,
  });
  const starMesh = new THREE.Mesh(starGeo, starMat);
  starMesh.position.y = totalH + 0.24;
  crownGroup.add(starMesh);

  // 6g. 树底带真实 GPU 阴影投射的 3D 礼盒堆
  const giftSpecs: Array<[number, number, number, number, number, string, string, number]> = [
    [-0.82, 0.72, 0.62, 0.48, 0.56, '#b52030', '#f4d078', 0.32],
    [0.78, 0.65, 0.54, 0.44, 0.54, '#1e6240', '#f6dc8e', -0.42],
    [0.12, 1.02, 0.44, 0.36, 0.44, '#cc8c2c', '#fff0c4', 0.18],
    [-0.42, 1.12, 0.38, 0.32, 0.38, '#a01c2c', '#f5d47e', -0.25],
  ];
  for (const [gx, gz, gw, gh, gd, bCol, rCol, rot] of giftSpecs) {
    const giftG = new THREE.Group();
    giftG.position.set(gx, gh * 0.5 + 0.04, gz);
    giftG.rotation.y = rot;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(gw, gh, gd),
      new THREE.MeshStandardMaterial({ color: bCol, roughness: 0.52, metalness: 0.12 })
    );
    box.castShadow = true;
    box.receiveShadow = true;
    giftG.add(box);

    const ribMat = new THREE.MeshStandardMaterial({ color: rCol, roughness: 0.3, metalness: 0.55 });
    giftG.add(new THREE.Mesh(new THREE.BoxGeometry(gw * 1.03, gh * 1.03, gd * 0.18), ribMat));
    giftG.add(new THREE.Mesh(new THREE.BoxGeometry(gw * 0.18, gh * 1.03, gd * 1.03), ribMat));
    group.add(giftG);
  }

  // 6h. 树芯暖光 PointLight（照亮周围雪地与礼盒！）
  const coreLight = new THREE.PointLight('#ffbc52', isHero ? 12 : 6.5, isHero ? 13 : 9, 1.5);
  coreLight.position.set(0, 2.2, 0.4);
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

/** 远中景自然覆雪 3D 雪松林（用于丰富阿尔卑斯山谷森林纵深，不参与灯光开关） */
export function createBackgroundPineForest(): THREE.Group {
  const forest = new THREE.Group();
  const rand = seededRand(808025);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#2b1b14', roughness: 0.95 });
  const pineMat = new THREE.MeshStandardMaterial({ color: '#14332d', roughness: 0.86 });
  const snowMat = new THREE.MeshStandardMaterial({ color: '#cbdcf4', roughness: 0.85 });

  const trunkGeo = new THREE.CylinderGeometry(0.1, 0.24, 1.2, 6);
  const tier1Geo = new THREE.ConeGeometry(1.35, 2.2, 7);
  const tier2Geo = new THREE.ConeGeometry(1.02, 1.85, 7);
  const tier3Geo = new THREE.ConeGeometry(0.66, 1.45, 7);
  const snowTopGeo = new THREE.ConeGeometry(0.56, 0.92, 7);

  const spots: Array<[number, number, number]> = [
    [-13.5, 5.2, 1.1], [-16.8, -1.5, 1.25], [-19.5, -9.2, 1.35], [-11.8, -12.5, 0.95],
    [-18.2, -18.5, 1.3], [-9.2, -23.5, 1.05], [-21.5, -26.5, 1.4], [-3.2, -27.0, 0.95],
    [4.5, -24.5, 1.1], [9.8, -21.0, 1.2], [13.2, -12.2, 1.05], [18.4, -8.5, 1.35],
    [15.6, -2.0, 1.15], [19.8, 2.8, 1.28], [13.8, 8.2, 1.02], [-15.2, 10.5, 1.18],
    [22.5, -18.0, 1.45], [7.2, -29.5, 1.15], [-14.0, -31.5, 1.25], [16.5, -27.5, 1.35],
    [1.8, -32.0, 0.9], [11.5, -6.2, 0.88], [-6.8, -6.5, 0.82], [-12.6, 0.6, 0.86],
  ];

  for (const [tx, tz, sc] of spots) {
    const ty = sampleTerrainHeight(tx, tz);
    if (ty < 0.2) continue;
    const t = new THREE.Group();
    t.position.set(tx, ty - 0.12, tz);
    t.scale.setScalar(sc * (0.88 + rand() * 0.24));
    t.rotation.y = rand() * Math.PI * 2;

    const tr = new THREE.Mesh(trunkGeo, trunkMat);
    tr.position.y = 0.55;
    t.add(tr);

    const m1 = new THREE.Mesh(tier1Geo, pineMat);
    m1.position.y = 1.8;
    t.add(m1);
    const m2 = new THREE.Mesh(tier2Geo, pineMat);
    m2.position.y = 2.95;
    t.add(m2);
    const m3 = new THREE.Mesh(tier3Geo, pineMat);
    m3.position.y = 3.95;
    t.add(m3);
    const sn = new THREE.Mesh(snowTopGeo, snowMat);
    sn.position.y = 4.25;
    t.add(sn);

    forest.add(t);
  }
  return forest;
}

/**
 * 7. 真 3D 精细立体圣诞老人与 4 匹奔跑驯鹿雪橇实体（沿 3D 空间样条曲线穿梭雪峰山谷！）
 */
export function create3DSleighTeamEntity(): ThreeSleighEntity {
  const group = new THREE.Group();
  group.visible = false;

  const goldMat = new THREE.MeshStandardMaterial({ color: '#f2c864', emissive: '#8c6216', emissiveIntensity: 0.4, roughness: 0.22, metalness: 0.86 });
  const redVelvetMat = new THREE.MeshStandardMaterial({ color: '#a81828', roughness: 0.52, metalness: 0.14 });
  const whiteFurMat = new THREE.MeshStandardMaterial({ color: '#f8f5ef', roughness: 0.9 });
  const brownDeerMat = new THREE.MeshStandardMaterial({ color: '#6b4228', roughness: 0.78 });
  const antlerMat = new THREE.MeshStandardMaterial({ color: '#d6bfa2', roughness: 0.72 });

  // 7a. 华丽 3D 鎏金双弯滑刃 + 雕花红绒雪橇车厢
  const sleighGroup = new THREE.Group();
  group.add(sleighGroup);

  for (const side of [-0.62, 0.62]) {
    const runnerPts = [
      new THREE.Vector3(side, 0, -1.6),
      new THREE.Vector3(side, 0, 1.3),
      new THREE.Vector3(side, 0.25, 1.95),
      new THREE.Vector3(side, 0.72, 1.85),
    ];
    const runnerCurve = new THREE.CatmullRomCurve3(runnerPts);
    sleighGroup.add(new THREE.Mesh(new THREE.TubeGeometry(runnerCurve, 20, 0.055, 6, false), goldMat));

    // 滑刃支架
    for (const sz of [-1.0, 0.0, 0.9]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.45, 6), goldMat);
      strut.position.set(side, 0.22, sz);
      sleighGroup.add(strut);
    }
  }

  // 雪橇底板与高背流线红绒车厢
  const deck = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.18, 2.65), redVelvetMat);
  deck.position.set(0, 0.46, -0.05);
  sleighGroup.add(deck);

  for (const side of [-0.64, 0.64]) {
    const sidePanel = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.68, 2.45), redVelvetMat);
    sidePanel.position.set(side, 0.82, -0.1);
    sleighGroup.add(sidePanel);
    const goldTrim = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 2.52), goldMat);
    goldTrim.position.set(side, 1.18, -0.1);
    sleighGroup.add(goldTrim);
  }
  const backRest = new THREE.Mesh(new THREE.BoxGeometry(1.36, 1.05, 0.14), redVelvetMat);
  backRest.position.set(0, 0.98, -1.32);
  backRest.rotation.x = -0.18;
  sleighGroup.add(backRest);

  // 饱满立体大礼袋
  const sack = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 10), new THREE.MeshStandardMaterial({ color: '#7a222e', roughness: 0.88 }));
  sack.scale.set(1.0, 1.12, 0.95);
  sack.position.set(0, 1.08, -0.78);
  sleighGroup.add(sack);

  // 3D 圣诞老人（红袍躯干、白绒毛领、头部、大白胡须、红尖顶圣诞帽与帽球）
  const santa = new THREE.Group();
  santa.position.set(0, 0.85, 0.22);
  const torso = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.95, 10), redVelvetMat);
  torso.position.y = 0.42;
  santa.add(torso);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.08, 8, 12), whiteFurMat);
  collar.rotation.x = Math.PI * 0.5;
  collar.position.y = 0.84;
  santa.add(collar);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), new THREE.MeshStandardMaterial({ color: '#f7d2b5', roughness: 0.7 }));
  head.position.y = 1.06;
  santa.add(head);
  const beard = new THREE.Mesh(new THREE.ConeGeometry(0.20, 0.34, 8), whiteFurMat);
  beard.rotation.x = Math.PI;
  beard.position.set(0, 0.88, 0.16);
  santa.add(beard);
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.55, 8), redVelvetMat);
  hat.position.set(0, 1.42, -0.06);
  hat.rotation.x = -0.32;
  santa.add(hat);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), whiteFurMat);
  pom.position.set(0, 1.66, -0.22);
  santa.add(pom);
  sleighGroup.add(santa);

  // 船头暖金提灯 + 真实 PointLight
  const lanternBulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 8, 8),
    new THREE.MeshStandardMaterial({ color: '#fff8dc', emissive: '#ffcf66', emissiveIntensity: 3.4 })
  );
  lanternBulb.position.set(0, 1.08, 1.42);
  sleighGroup.add(lanternBulb);
  const lanternLight = new THREE.PointLight('#ffd070', 10, 14, 1.5);
  lanternLight.position.set(0, 1.15, 1.55);
  sleighGroup.add(lanternLight);

  // 7b. 4 匹带分叉鹿角与四蹄奔跑关节动画的真 3D 驯鹿队（2×2 队列）
  const reindeer: ThreeSleighEntity['reindeer'] = [];
  let rudolphLight = new THREE.PointLight('#ff3b48', 8, 9, 1.6);

  const deerOffsets: Array<{ x: number; z: number; phase: number; isRudolph?: boolean }> = [
    { x: -0.68, z: 3.4, phase: 0.0 },
    { x: 0.68, z: 3.4, phase: 0.85 },
    { x: -0.68, z: 6.2, phase: 1.75 },
    { x: 0.68, z: 6.2, phase: 2.6, isRudolph: true },
  ];

  for (const cfg of deerOffsets) {
    const root = new THREE.Group();
    root.position.set(cfg.x, 0.65, cfg.z);

    // 流线躯干
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.72, 6, 10), brownDeerMat);
    body.rotation.x = Math.PI * 0.5;
    root.add(body);

    // 昂扬拱颈与鹿首
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.58, 8), brownDeerMat);
    neck.position.set(0, 0.34, 0.48);
    neck.rotation.x = 0.42;
    root.add(neck);

    const dHead = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.42), brownDeerMat);
    dHead.position.set(0, 0.62, 0.72);
    dHead.rotation.x = 0.12;
    root.add(dHead);

    // 左右多分叉 3D 鹿角
    for (const s of [-1, 1]) {
      const aMain = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.52, 5), antlerMat);
      aMain.position.set(s * 0.14, 0.94, 0.62);
      aMain.rotation.z = -s * 0.38;
      aMain.rotation.x = -0.35;
      root.add(aMain);

      const aFork = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.28, 5), antlerMat);
      aFork.position.set(s * 0.20, 1.02, 0.74);
      aFork.rotation.z = -s * 0.25;
      aFork.rotation.x = 0.42;
      root.add(aFork);
    }

    // 4 条独立带关节旋转轴的腿部
    const makeLeg = (lx: number, lz: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(lx, -0.14, lz);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.04, 0.66, 6), brownDeerMat);
      leg.position.y = -0.32;
      pivot.add(leg);
      root.add(pivot);
      return pivot;
    };

    const frontLeft = makeLeg(-0.14, 0.32);
    const frontRight = makeLeg(0.14, 0.32);
    const backLeft = makeLeg(-0.14, -0.34);
    const backRight = makeLeg(0.14, -0.34);

    // 鎏金缰绳连接雪橇
    const reinPts = [
      new THREE.Vector3(cfg.x * 0.55, 0.92, 0.8),
      new THREE.Vector3(cfg.x, 0.68, cfg.z * 0.55),
      new THREE.Vector3(cfg.x, 0.88, cfg.z + 0.35),
    ];
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(reinPts), 12, 0.018, 4, false), goldMat));

    // 领头鲁道夫真实红光 PointLight 鼻尖！
    if (cfg.isRudolph) {
      const nose = new THREE.Mesh(
        new THREE.SphereGeometry(0.085, 8, 8),
        new THREE.MeshStandardMaterial({ color: '#ff5258', emissive: '#ff2430', emissiveIntensity: 4.0 })
      );
      nose.position.set(0, 0.62, 0.96);
      root.add(nose);
      rudolphLight.position.set(0, 0.62, 1.06);
      root.add(rudolphLight);
    }

    group.add(root);
    reindeer.push({ root, frontLeft, frontRight, backLeft, backRight, phase: cfg.phase });
  }

  // 7c. 优雅贯穿 3D 雪峰与山谷上空的 3D 样条飞行路径
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-34, 14.5, -24),
    new THREE.Vector3(-14, 11.2, -10),
    new THREE.Vector3(2, 9.6, -4),
    new THREE.Vector3(16, 11.8, -12),
    new THREE.Vector3(36, 16.0, -26),
  ]);

  // 7d. 3D 金粉星尘尾迹粒子系统
  const trailCount = 96;
  const trailPositions = new Float32Array(trailCount * 3);
  const trailAlphas = new Float32Array(trailCount);
  trailPositions.fill(-999);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
  const trailMat = new THREE.PointsMaterial({
    color: '#ffe28a',
    size: 0.42,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const trailParticles = new THREE.Points(trailGeo, trailMat);

  return {
    group,
    reindeer,
    rudolphLight,
    lanternLight,
    active: false,
    progress: 0,
    duration: 11.5,
    curve,
    trailParticles,
    trailPositions,
    trailAlphas,
    trailCursor: 0,
  };
}
