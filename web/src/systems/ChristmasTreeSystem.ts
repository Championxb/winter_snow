import type { SoundEngine } from '../audio/SoundEngine';
import type { ChristmasTreeData, TreeLightMode, TreeScalePreset } from '../types';
import {
  drawOpticalGlow,
  getBokehSnowSprite,
  getSharedSceneLighting,
  getSharedSceneParallax,
} from '../utils/OpticalLights';
import type { SnapPoint } from './BackgroundRenderer';
import {
  getSharedPhotoPineBank,
  type PhotoPineShade,
  type PhotoPineToneMode,
} from './PhotoPineBoughs';
import type { SnowHeightmap } from './SnowHeightmap';

interface TreeRuntime {
  data: ChristmasTreeData;
  seed: number;
  shakeAngle: number;
  shakeVel: number;
  presentBounce: number;
  windPhase: number;
  gustForce: number;
  gustTarget: number;
  gustTimer: number;
}

const SCALE_MULT: Record<TreeScalePreset, number> = {
  sm: 0.74,
  md: 0.96,
  lg: 1.24,
};

// 高级中世纪暖金与宝石色调光学灯泡色板
const FESTIVE_LIGHT_COLORS = ['#ffd87a', '#ff5454', '#ffb648', '#52d68a', '#ffebb0'];
const WARM_LIGHT_COLORS = ['#ffd478', '#ffba52', '#ffebc0', '#ffaa3d'];
const AURORA_LIGHT_COLORS = ['#72efdd', '#80ffdb', '#8ecae6', '#b8f2e6', '#c77dff'];
const TREE_MODES: TreeLightMode[] = ['warm', 'festive', 'aurora', 'twinkle'];

function createSeededRand(seed: number): () => number {
  let s = Math.floor(Math.abs(seed)) % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hashStringSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % 999983 + 101;
}

// ============================================================================
// 一、离屏预烘焙「3A 厚涂覆雪立体云杉枝扇」精灵库（彻底告别平面噪点细线贴图！）
//     3 种深度明暗层级（back 背面深寒影 / side 侧面过渡 / front 正面暖冷受光）× 4 种有机分叉形态
// ============================================================================

type BoughShade = 'back' | 'side' | 'front';

interface BoughSpriteEntry {
  canvas: HTMLCanvasElement;
  pivotX: number; // 枝根锚点 X（归一化 0..1）
  pivotY: number; // 枝根锚点 Y（归一化 0..1）
}

const boughSpriteBank = new Map<string, BoughSpriteEntry>();
const BOUGH_SPRITE_W = 220;
const BOUGH_SPRITE_H = 148;

/**
 * 预绘单片 3A 暖冬厚涂风立体云杉枝扇：
 * - 底层冷深投影阴影托底（自带 Self-Shadowing，叠压在下方松枝上立体层次极强）
 * - 厚涂羽毛状饱满针叶簇块面（暗部深墨绿 -> 主体松翠绿 -> 梢缘微暖金高光）
 * - 顺枝放射的立体针叶簇笔触（与前景 3A 厚涂大松树画风完全统一！）
 * - 仅在枝掌朝上凸面堆叠圆润立体的厚雪枕（冷蓝灰底影 + 暖冬奶油白受光凸面）
 */
function getPaintedBoughSprite(shade: BoughShade, variant: number, withSnow: boolean): BoughSpriteEntry | null {
  if (typeof document === 'undefined') return null;
  const key = `${shade}|${variant}|${withSnow ? 1 : 0}`;
  const cached = boughSpriteBank.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = BOUGH_SPRITE_W;
  canvas.height = BOUGH_SPRITE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rand = createSeededRand(91037 + variant * 1337 + (shade === 'front' ? 31 : shade === 'side' ? 17 : 7));
  // 枝根位于左侧偏中，枝梢向右下方优雅舒展下垂（绘制左侧枝时水平镜像即可！）
  const ox = 28;
  const oy = 56;
  const mainLen = 152 + (variant % 2) * 12;

  // 按深度明暗层级定义写实欧洲云杉深松绿 + 暖冬老城微雪色阶（告别青绿卡通感！）
  const palette =
    shade === 'back'
      ? {
          ao: 'rgba(6, 10, 14, 0.56)',
          deep: '#07140d',
          mid: '#0d2215',
          light: '#14301e',
          rim: '#1f4229',
          snowShadow: 'rgba(78, 82, 112, 0.58)',
          snowMid: 'rgba(156, 158, 178, 0.64)',
          snowTop: 'rgba(216, 206, 198, 0.72)',
        }
      : shade === 'side'
        ? {
            ao: 'rgba(8, 12, 16, 0.48)',
            deep: '#0a1b11',
            mid: '#14301e',
            light: '#1f452a',
            rim: '#325d39',
            snowShadow: 'rgba(104, 106, 136, 0.72)',
            snowMid: 'rgba(218, 210, 208, 0.88)',
            snowTop: 'rgba(255, 241, 220, 0.94)',
          }
        : {
            ao: 'rgba(8, 12, 18, 0.44)',
            deep: '#0d2215',
            mid: '#183a23',
            light: '#245232',
            rim: '#3d6e43',
            snowShadow: 'rgba(116, 116, 144, 0.74)',
            snowMid: 'rgba(232, 222, 214, 0.93)',
            snowTop: 'rgba(255, 244, 224, 0.98)',
          };

  // 主枝自然下垂贝塞尔骨架
  const ex = ox + mainLen;
  const ey = oy + 26 + (variant % 3) * 5;
  const cx1 = ox + mainLen * 0.46;
  const cy1 = oy - 6 + (variant % 2) * 4;

  const sampleSpine = (t: number) => {
    const inv = 1 - t;
    return {
      x: inv * inv * ox + 2 * inv * t * cx1 + t * t * ex,
      y: inv * inv * oy + 2 * inv * t * cy1 + t * t * ey,
    };
  };

  // 绘制单个厚涂云杉子枝叶瓣（饱满锯齿树冠簇，而非 1px 细丝！）
  const drawSubFrond = (
    fx: number,
    fy: number,
    angle: number,
    len: number,
    thick: number,
    fillGradStart: string,
    fillGradEnd: string
  ) => {
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(angle);

    const g = ctx.createLinearGradient(0, -thick, len, thick);
    g.addColorStop(0, fillGradStart);
    g.addColorStop(0.75, fillGradEnd);
    g.addColorStop(1, palette.rim);

    // 厚涂羽状松叶瓣外轮廓（带有有机波浪尖梢）
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.quadraticCurveTo(len * 0.25, -thick * 1.15, len * 0.56, -thick * 0.85);
    ctx.quadraticCurveTo(len * 0.82, -thick * 0.45, len, 0);
    ctx.quadraticCurveTo(len * 0.78, thick * 0.62, len * 0.52, thick * 0.96);
    ctx.quadraticCurveTo(len * 0.22, thick * 1.12, -4, 0);
    ctx.closePath();
    ctx.fill();

    // 顺向厚涂针叶小簇笔触（增强松枝质感同时保持块面干净）
    const tufts = Math.max(5, Math.round(len / 9));
    ctx.lineCap = 'round';
    for (let k = 0; k < tufts; k++) {
      const f = 0.16 + (k / tufts) * 0.78;
      const bx = f * len;
      const span = thick * (1.08 - f * 0.42);
      ctx.strokeStyle = f > 0.62 ? palette.rim : k % 2 === 0 ? palette.light : palette.deep;
      ctx.lineWidth = 2.0 + (1 - f) * 1.3;
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx + span * 0.55, -span * 0.95);
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx + span * 0.48, span * 1.02);
      ctx.stroke();
    }

    ctx.restore();
  };

  // Pass A：柔和自遮挡投影底托（Self-Shadowing Cushion）——使每根松枝稳稳投射阴影到下层松枝！
  ctx.save();
  const aoGrad = ctx.createRadialGradient(ox + mainLen * 0.48, oy + 28, 12, ox + mainLen * 0.52, oy + 32, mainLen * 0.62);
  aoGrad.addColorStop(0, palette.ao);
  aoGrad.addColorStop(0.65, 'rgba(4, 12, 15, 0.18)');
  aoGrad.addColorStop(1, 'rgba(4, 12, 15, 0)');
  ctx.fillStyle = aoGrad;
  ctx.beginPath();
  ctx.ellipse(ox + mainLen * 0.52, oy + 30, mainLen * 0.58, 34, 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Pass B：下垂深暗底叶簇（塑造枝扇厚度与底部暗影）
  const subCount = 6;
  for (let i = 0; i < subCount; i++) {
    const t = 0.12 + (i / (subCount - 1)) * 0.78;
    const pt = sampleSpine(t);
    const taper = 1.0 - t * 0.36;
    const fLen = (48 + rand() * 16) * taper;
    const fThick = (14 + rand() * 4) * taper;
    const downAngle = 0.55 + t * 0.36 + (rand() - 0.5) * 0.2;
    drawSubFrond(pt.x, pt.y + 4, downAngle, fLen, fThick, palette.deep, palette.mid);
  }

  // Pass C：中层饱满主枝簇 + 暖褐木质枝骨微露
  ctx.strokeStyle = shade === 'back' ? '#1a110c' : '#3a2216';
  ctx.lineWidth = 4.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(ox - 6, oy);
  ctx.quadraticCurveTo(cx1, cy1 + 4, ex - 22, ey - 2);
  ctx.stroke();

  for (let i = 0; i < subCount + 1; i++) {
    const t = 0.08 + (i / subCount) * 0.86;
    const pt = sampleSpine(t);
    const taper = 1.05 - t * 0.42;
    const fLen = (52 + rand() * 14) * taper;
    const fThick = (15 + rand() * 4) * taper;
    // 上半排微扬，梢端顺沿主枝舒展
    const ang = t > 0.78 ? 0.22 + (rand() - 0.5) * 0.18 : -0.12 + t * 0.45 + (rand() - 0.5) * 0.22;
    drawSubFrond(pt.x, pt.y, ang, fLen, fThick, palette.mid, palette.light);
  }

  // 枝梢蓬松翘起收尾小簇
  drawSubFrond(ex - 30, ey - 4, 0.24 + (rand() - 0.5) * 0.14, 42, 13, palette.mid, palette.rim);

  // Pass D：3A 厚涂风立体厚雪枕（只在朝上的受雪面饱满堆积，下冷蓝影、上暖奶油白，比例精致通透！）
  if (withSnow) {
    const snowClusters = shade === 'back' ? 2 : 4;
    for (let s = 0; s < snowClusters; s++) {
      const t = 0.22 + (s / Math.max(1, snowClusters - 1)) * 0.70;
      const pt = sampleSpine(t);
      const scale = (0.94 - t * 0.34) * (0.86 + rand() * 0.24);
      const sw = (20 + rand() * 8) * scale;
      const sh = (8.2 + rand() * 3.2) * scale;
      const sx = pt.x + (rand() - 0.5) * 6;
      const sy = pt.y - 5.5 * scale + t * 4;
      const tilt = 0.14 + t * 0.22;

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(tilt);

      // 1. 雪枕下方冷蓝环境阴影厚度层
      ctx.fillStyle = palette.snowShadow;
      ctx.beginPath();
      ctx.moveTo(-sw * 0.92, sh * 0.2);
      ctx.quadraticCurveTo(-sw * 0.35, -sh * 0.72, sw * 0.22, -sh * 0.52);
      ctx.quadraticCurveTo(sw * 0.85, -sh * 0.15, sw * 0.96, sh * 0.45);
      ctx.quadraticCurveTo(sw * 0.25, sh * 0.96, -sw * 0.28, sh * 0.82);
      ctx.quadraticCurveTo(-sw * 0.78, sh * 0.72, -sw * 0.92, sh * 0.2);
      ctx.closePath();
      ctx.fill();

      // 2. 雪枕饱满立体本体（顶受暖金天光、底沉冷蓝雪影）
      const sg = ctx.createLinearGradient(0, -sh, 0, sh * 0.85);
      sg.addColorStop(0, palette.snowTop);
      sg.addColorStop(0.58, palette.snowMid);
      sg.addColorStop(1, palette.snowShadow);
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(-sw * 0.88, sh * 0.05);
      ctx.quadraticCurveTo(-sw * 0.38, -sh * 1.05, sw * 0.18, -sh * 0.78);
      ctx.quadraticCurveTo(sw * 0.78, -sh * 0.42, sw * 0.92, sh * 0.22);
      ctx.quadraticCurveTo(sw * 0.32, sh * 0.56, -sw * 0.16, sh * 0.42);
      ctx.quadraticCurveTo(-sw * 0.65, sh * 0.45, -sw * 0.88, sh * 0.05);
      ctx.closePath();
      ctx.fill();

      // 3. 顶部柔暖高光脊线
      if (shade !== 'back') {
        ctx.fillStyle = 'rgba(255, 252, 240, 0.75)';
        ctx.beginPath();
        ctx.ellipse(-sw * 0.12, -sh * 0.42, sw * 0.45, sh * 0.24, -0.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  const entry: BoughSpriteEntry = {
    canvas,
    pivotX: ox / BOUGH_SPRITE_W,
    pivotY: oy / BOUGH_SPRITE_H,
  };
  boughSpriteBank.set(key, entry);
  return entry;
}

// ============================================================================
// 二、真 3D 圆柱/锥面圣诞树骨架蓝图缓存（每棵树按 seed 生成自然差异化 3D 空间节点）
// ============================================================================

interface Bough3DNode {
  h: number;          // 归一化高度 [0.08, 0.96]（0=根部，1=树梢）
  theta: number;      // 3D 柱面方位角 [0, 2π]
  lengthFrac: number; // 相对树宽的径向长度
  scale: number;      // 枝扇尺寸缩放
  droop: number;      // 下垂倾角增量
  variant: number;    // 枝扇造型变体 0..3
  hasSnow: boolean;
}

interface Garland3DNode {
  h: number;
  theta: number;
  radiusFrac: number;
}

interface Bulb3DNode {
  h: number;
  theta: number;
  radiusFrac: number;
  colorIdx: number;
  phase: number;
  speed: number;
  size: number;
  flare: boolean;
}

interface Bauble3DNode {
  h: number;
  theta: number;
  radiusFrac: number;
  midCol: string;
  darkCol: string;
  rimCol: string;
  r: number;
}

interface Decor3DNode {
  h: number;
  theta: number;
  radiusFrac: number;
  rot: number;
}

interface Tree3DBlueprint {
  boughs: Bough3DNode[];
  garlandStrings: Garland3DNode[][];
  bulbs: Bulb3DNode[];
  baubles: Bauble3DNode[];
  bows: Decor3DNode[];
  canes: Decor3DNode[];
  gingerbreads: Decor3DNode[];
  bells: Decor3DNode[];
}

const blueprintCache = new Map<number, Tree3DBlueprint>();

/** 自然优雅的欧洲挪威云杉树冠外轮廓半径曲线（底部圆润饱满、中段修长收腰、上部连续顺滑收尖至主梢！） */
export function spruceConeRadiusFrac(h: number): number {
  const fromTop = Math.max(0.0, Math.min(1, 1 - h));
  // 连续平滑的微凹欧洲云杉锥形轮廓（exponent > 1 消除中上部“鼓肩/方平”感，顶部自然收拢至 0）
  const skirt = h < 0.18 ? 0.90 + ((h - 0.10) / 0.08) * 0.10 : 1.0;
  return Math.pow(fromTop, 1.15) * 0.478 * Math.max(0.86, Math.min(1, skirt));
}

function getOrBuildTree3DBlueprint(seed: number, isHero: boolean): Tree3DBlueprint {
  const key = seed * 2 + (isHero ? 1 : 0);
  const existing = blueprintCache.get(key);
  if (existing) return existing;

  const rand = createSeededRand(seed);
  const boughs: Bough3DNode[] = [];

  // 1. 生成 18~20 轮真 3D 放射状照片级实拍云杉枝轮（底部饱满贴地、中上部连续收尖并渐次上扬衔接入实拍主梢！）
  const whorls = isHero ? 20 : 18;
  const goldenAngle = 2.3999632;
  for (let w = 0; w < whorls; w++) {
    const frac = w / (whorls - 1); // 0=底轮, 1=顶轮
    // 最高枝轮收束至 hBase ≈ 0.905，将顶部 ~10% 空间完整留给纤秀实拍树顶主梢（leader-spire）自然耸立！
    const hBase = 0.132 + frac * 0.773;
    const coneR = spruceConeRadiusFrac(hBase);
    // 底层枝轮饱满层叠，顶层精巧稀疏收束，绝不堆叠成平顶厚块
    const branchCount = Math.max(4, Math.round((isHero ? 10.6 : 9.4) - frac * 5.2));
    const whorlPhase = w * goldenAngle + rand() * 0.55;
    // 上部 (frac > 0.62) 连续平滑缩放枝扇厚度，与锥面半径同频收尖，确保 sm/md/lg 均无方平感
    const tipScaleFactor = frac > 0.62 ? Math.pow(Math.max(0.14, 1 - ((frac - 0.62) / 0.38) * 0.80), 0.92) : 1.0;
    const upperTipBias = Math.max(0, (frac - 0.66) / 0.34);

    for (let b = 0; b < branchCount; b++) {
      const theta = whorlPhase + (b / branchCount) * Math.PI * 2 + (rand() - 0.5) * 0.24;
      const h = Math.max(0.125, Math.min(0.916, hBase + (rand() - 0.5) * (0.020 * (1 - upperTipBias * 0.45))));
      const lenJitter = 0.89 + rand() * 0.20;
      // 下层枝条自然微垂，中上层逐渐过渡为优雅上扬（真实欧洲云杉顶部嫩梢朝主梢聚拢！）
      const baseDroop = 0.16 - frac * 0.22 - upperTipBias * upperTipBias * 0.66;
      // 顶部枝轮优先选用修长纤细的实拍枝形（variant 0 / 3），避免宽厚裙枝出现在树梢
      const variant = upperTipBias > 0.35 ? (rand() < 0.65 ? 3 : 0) : Math.floor(rand() * 4);
      boughs.push({
        h,
        theta,
        lengthFrac: Math.max(0.014, coneR * lenJitter),
        scale: (0.26 + (1 - frac) * 0.70) * tipScaleFactor * (0.9 + rand() * 0.18),
        droop: baseDroop + (rand() - 0.5) * (0.08 * (1 - upperTipBias * 0.5)),
        variant,
        hasSnow: rand() > 0.16 && frac < 0.92,
      });
    }
  }

  // 2. 生成纤细 3D 螺旋环绕复古细金珠链（错相位绕树 3.4 圈，严格收束在枝冠范围 [0.17, 0.845] 内）
  const garlandStrings: Garland3DNode[][] = [];
  const strandCount = isHero ? 2 : 1;
  for (let st = 0; st < strandCount; st++) {
    const nodes: Garland3DNode[] = [];
    const steps = 112;
    const turns = isHero ? 3.5 : 3.1;
    const startTheta = st * Math.PI + rand() * 0.6;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps; // 0=高处 -> 1=低处
      const theta = startTheta + f * turns * Math.PI * 2;
      const sag = Math.sin(f * turns * Math.PI * 6) * 0.007;
      const h = 0.845 - f * 0.675 - sag;
      const radiusFrac = spruceConeRadiusFrac(h) * (0.99 + st * 0.02);
      nodes.push({ h, theta, radiusFrac });
    }
    garlandStrings.push(nodes);
  }

  // 3. 3D 环绕微米级欧洲圣诞市集发光白炽树灯（数量密而精、光斑清澈不洗白针叶！）
  const bulbs: Bulb3DNode[] = [];
  const bulbTotal = isHero ? 92 : 70;
  for (let i = 0; i < bulbTotal; i++) {
    const f = (i + 0.45) / bulbTotal;
    const h = 0.145 + (1 - Math.pow(f, 0.88)) * 0.745;
    const theta = i * goldenAngle * 1.35 + rand() * 0.35;
    const radiusFrac = spruceConeRadiusFrac(h) * (0.86 + rand() * 0.19);
    bulbs.push({
      h,
      theta,
      radiusFrac,
      colorIdx: i % 5,
      phase: rand() * Math.PI * 2,
      speed: 2.1 + (i % 5) * 0.52,
      size: (isHero ? 9.6 : 8.4) + (i % 3) * 2.6,
      flare: i % 5 === 0,
    });
  }

  // 4. 3D 欧式复古吹制玻璃彩球（深勃艮第酒红 / 香槟古铜金 / 古董铜 / 深松翡翠绿 / 霜银）
  const baubleStyles: Array<[string, string, string]> = [
    ['#9c1826', '#38050b', '#e88e96'],
    ['#d4a246', '#543508', '#ffebb0'],
    ['#871320', '#2d0409', '#de7c86'],
    ['#b36a34', '#4a250c', '#f5c798'],
    ['#18593c', '#062115', '#8ad6b4'],
    ['#bfc6d2', '#444b5c', '#f6f9ff'],
  ];
  const baubles: Bauble3DNode[] = [];
  const baubleTotal = isHero ? 26 : 20;
  for (let i = 0; i < baubleTotal; i++) {
    const f = (i + 0.5) / baubleTotal;
    const h = 0.175 + (1 - Math.pow(f, 0.9)) * 0.655;
    const theta = i * goldenAngle + 0.8 + (rand() - 0.5) * 0.28;
    const radiusFrac = spruceConeRadiusFrac(h) * (0.93 + rand() * 0.10);
    const [midCol, darkCol, rimCol] = baubleStyles[i % baubleStyles.length];
    baubles.push({
      h,
      theta,
      radiusFrac,
      midCol,
      darkCol,
      rimCol,
      r: (isHero ? 5.6 : 4.9) + (1 - h) * 1.9,
    });
  }

  // 5. 3D 酒红丝绒蝴蝶结、釉面拐杖糖、烘焙姜饼人、复古黄铜铃铛
  const makeDecors = (count: number, minH: number, maxH: number, phaseOff: number): Decor3DNode[] => {
    const arr: Decor3DNode[] = [];
    for (let i = 0; i < count; i++) {
      const f = (i + 0.5) / count;
      const h = minH + (1 - f) * (maxH - minH);
      arr.push({
        h,
        theta: i * goldenAngle + phaseOff,
        radiusFrac: spruceConeRadiusFrac(h) * 0.95,
        rot: (rand() - 0.5) * 0.42,
      });
    }
    return arr;
  };

  const bp: Tree3DBlueprint = {
    boughs,
    garlandStrings,
    bulbs,
    baubles,
    bows: makeDecors(isHero ? 10 : 7, 0.22, 0.79, 0.4),
    canes: makeDecors(5, 0.22, 0.72, 1.3),
    gingerbreads: makeDecors(4, 0.28, 0.70, 2.2),
    bells: makeDecors(isHero ? 7 : 5, 0.20, 0.76, 2.9),
  };

  if (blueprintCache.size > 32) {
    const first = blueprintCache.keys().next().value;
    if (first !== undefined) blueprintCache.delete(first);
  }
  blueprintCache.set(key, bp);
  return bp;
}

// ============================================================================
// 三、统一真 3D 体积投影立体圣诞树核心渲染器（主角树与所有可放置树共用！）
// ============================================================================

export interface VolumetricTreeRenderParams {
  cx: number;
  baseY: number;
  w: number;
  h: number;
  seed: number;
  timeSec: number;
  windStrength: number;
  windPhase: number;
  gustForce: number;
  shakeAngle: number;
  /** 实时 3D 视角偏航角（弧度）：随鼠标左右视差驱动树的前后枝差异化立体转动！ */
  yawRad: number;
  /** 实时 3D 视角俯仰角（弧度）：随鼠标上下微调纵深俯仰 */
  pitchRad: number;
  lightMode: TreeLightMode;
  showOrnaments: boolean;
  showBows: boolean;
  showCanes: boolean;
  showGingerbread: boolean;
  showBells: boolean;
  showPresents: boolean;
  showStar: boolean;
  presentBounce?: number;
  isHero?: boolean;
  groundYAt?: (x: number) => number;
  snowTint?: { highlight: string; mid: string; shadow: string };
}

/**
 * 纯函数：计算单根 3D 云杉枝条在屏幕上的真实透视缩放（含顶部锥形收尖与底枝贴地安全约束）
 * 抽离为纯函数便于精确验证 sm/md/lg 各种尺寸树梢绝不被过高最小缩放下限钳制为平顶方块。
 */
export function computeBoughDrawScale(params: {
  treeWidth: number;
  treeScaleRef: number;
  boughH: number;
  lengthFrac: number;
  boughScale: number;
  absCos: number;
  absSin: number;
  persp: number;
  sprW: number;
  sprH: number;
  isPhotoSprite: boolean;
  availBelowRootY: number;
}): { scaleX: number; scaleY: number; effectiveSprW: number; upperCrownFactor: number } {
  const {
    treeWidth,
    treeScaleRef,
    boughH,
    lengthFrac,
    boughScale,
    absCos,
    absSin,
    persp,
    sprW,
    sprH,
    isPhotoSprite,
    availBelowRootY,
  } = params;
  // 正确 3D 透视短缩：侧向枝(|cosT|→1)完全舒展，正前向枝(|cosT|→0)自然前缩为饱满立体短枝团
  const foreshorten = 0.46 + 0.54 * Math.pow(absCos, 0.72);
  const lenGain = isPhotoSprite ? 1.30 : 1.24;
  const desiredLen = treeWidth * lengthFrac * lenGain * foreshorten;
  const effectiveSprW = sprW * (isPhotoSprite ? 0.80 : 0.74);
  const rawScaleX = (desiredLen / Math.max(1, effectiveSprW)) * persp;
  // 移除过高的 0.14 硬下限钳制，使 sm/md/lg 顶梢枝条均可按真实云杉锥面自然缩细至纤俏嫩梢
  const minScaleX = 0.026;
  const minScaleY = 0.030;
  const scaleX = Math.max(minScaleX, rawScaleX);

  // 保持真实针叶饱满枝厚；同时限制上梢纵横比与底枝最大垂深（绝不越过 baseY 地面）
  const rawScaleY =
    boughScale * treeScaleRef * (isPhotoSprite ? 0.64 + absSin * 0.24 : 0.66 + absSin * 0.24) * persp;
  const maxSafeScaleY = Math.max(minScaleY, availBelowRootY / Math.max(1, sprH * 0.66));
  const upperCrownFactor = Math.max(0, Math.min(1, (boughH - 0.65) / 0.26));
  const aspectCapScaleY = upperCrownFactor > 0 ? scaleX * (1.85 - upperCrownFactor * 0.60) : Infinity;
  const scaleY = Math.max(minScaleY, Math.min(rawScaleY, maxSafeScaleY, aspectCapScaleY));

  return { scaleX, scaleY, effectiveSprW, upperCrownFactor };
}

/** 计算指定树高 h ∈ [0, 1] 处的非线性悬臂梁弹性风场横向偏移 */
function computeWindBendPx(
  h: number,
  treeH: number,
  timeSec: number,
  windStrength: number,
  windPhase: number,
  gustForce: number,
  shakeAngle: number
): number {
  const hc = Math.max(0, Math.min(1, h));
  const active = Math.max(0, (hc - 0.12) / 0.88);
  const bend = Math.pow(active, 1.82);
  const steadyBias = windStrength * 0.20 * (0.45 + 0.55 * gustForce);
  const baseAmp = 4.6 + Math.abs(windStrength) * 0.18;
  const primaryWave = Math.sin(timeSec * 1.32 - hc * 2.4 + windPhase) * baseAmp;
  const gustRipple = Math.sin(timeSec * 2.75 - hc * 4.9 + windPhase * 1.6) * (baseAmp * 0.28);
  const tipFlutter = Math.sin(timeSec * 5.2 - hc * 7.6 + windPhase) * (baseAmp * 0.08);
  const clickImpulse = shakeAngle * (treeH * 0.26);
  return bend * (steadyBias + primaryWave + gustRipple + tipFlutter + clickImpulse);
}

/**
 * 渲染一棵真 3D 体积感立体云杉圣诞树：
 * 1. 贴合地形的有机软边环境光遮蔽投影 + 暖金雪面光池（彻底移除生硬发白椭圆底盘！）
 * 2. Pass 1（z < -0.14）：背面深寒色松枝层 + 背面半圈 3D 环绕彩带与彩球灯珠（真实被树身遮挡）
 * 3. Pass 2：立体圆柱受光粗糙树干 + 树冠内部暖光次表面散射体积光（由内而外透亮！）
 * 4. Pass 3（z >= -0.14）：严格 Back-to-Front Painter's Algorithm 深度排序绘制中侧/前向立体厚涂松枝扇、
 *    正面半圈 3D 螺旋彩带、菲涅尔高光玻璃彩球、丝绒蝴蝶结、铃铛与光学星灯
 * 5. Pass 4：自然融雪的树根小雪簇 + 真透视三面受光 3D 立方体礼盒 + 10 刻面浮雕立体金顶星
 */
export function renderVolumetric3DChristmasTree(
  ctx: CanvasRenderingContext2D,
  p: VolumetricTreeRenderParams
): void {
  const {
    cx,
    baseY,
    w,
    h,
    seed,
    timeSec,
    windStrength,
    windPhase,
    gustForce,
    shakeAngle,
    yawRad,
    pitchRad,
    lightMode,
    isHero = false,
  } = p;

  const bp = getOrBuildTree3DBlueprint(seed, isHero);
  const groundYAt = p.groundYAt ?? (() => baseY);
  const scaleRef = w / 235;
  const lighting = getSharedSceneLighting();
  const isWarmTown = lighting.mode === 'photoreal-warm-town';
  const toneMode: PhotoPineToneMode = isWarmTown ? 'warm-town' : 'cool-aurora';
  const photoBank = getSharedPhotoPineBank();
  const auraColor = lightMode === 'aurora' ? '#64dfdf' : '#ffb84d';
  const bulbPalette =
    lightMode === 'aurora'
      ? AURORA_LIGHT_COLORS
      : lightMode === 'warm'
        ? WARM_LIGHT_COLORS
        : FESTIVE_LIGHT_COLORS;

  // 透视深度压缩常数：越靠近镜头的枝条（zNorm > 0）不仅水平视差转动更快，还有轻微近大远小透视放大！
  const perspStrength = 0.14;
  // 克制垂直倾角，防止正前向底枝在透视下垂穿 baseY 地面！
  const verticalDepthTilt = 0.11 + pitchRad * 0.26;

  // 将 3D 柱面坐标 (radiusFrac, theta, hNorm) 投影到 2D 屏幕坐标与归一化 Z 深度
  const project3D = (radiusFrac: number, theta: number, hNorm: number) => {
    const effTheta = theta + yawRad;
    const cosT = Math.cos(effTheta);
    const sinT = Math.sin(effTheta); // >0 朝向镜头（前枝），<0 背向镜头（后枝）
    const rPx = radiusFrac * w;
    const zNorm = sinT * radiusFrac * 2.1; // 约 [-1, 1]
    const persp = 1 / Math.max(0.72, 1 - zNorm * perspStrength);

    const swayX = computeWindBendPx(hNorm, h, timeSec, windStrength, windPhase, gustForce, shakeAngle);
    const localFlutter = Math.sin(timeSec * 3.1 + theta * 2.0 + hNorm * 6.0 + windPhase) * (1.2 + Math.abs(windStrength) * 0.03) * radiusFrac;

    const sx = cx + cosT * rPx * persp + swayX + localFlutter;
    // 严格保证前枝底部在透视下自然收束于 baseY 上方，不戳穿雪地与礼盒下方
    const rawSy = baseY - hNorm * h + sinT * rPx * verticalDepthTilt;
    const sy = Math.min(baseY - 6, rawSy);

    return { sx, sy, zNorm, sinT, cosT, persp, swayX };
  };

  ctx.save();

  // ==========================================================================
  // Pass 0：物理定向落地暗影（老城右侧商铺暖灯照耀 -> 向左侧拖出冷紫灰夜雪软长影！）
  // ==========================================================================
  const spanW = w * 0.56;
  const leftGroundY = groundYAt(cx - spanW * 0.65);
  const rightGroundY = groundYAt(cx + spanW * 0.65);
  const slopeAngle = Math.atan2(rightGroundY - leftGroundY, spanW * 1.3);

  ctx.save();
  ctx.translate(cx, baseY + 2);
  ctx.rotate(slopeAngle);

  const castDir = isWarmTown ? -1 : 0;
  const shadowBlobs: Array<[number, number, number, number, number]> = isWarmTown
    ? [
        // 树底主接触 AO（紧贴树根与树裙正下方）
        [-spanW * 0.06, 0.5, spanW * 0.90, Math.max(9, w * 0.082), 0.52],
        // 背向右侧暖商铺、向左侧雪街拖出的写实冷紫灰长投影
        [castDir * spanW * 0.44, 2.2, spanW * 0.78, Math.max(8, w * 0.072), 0.34],
        [spanW * 0.28, 1.2, spanW * 0.42, Math.max(6.5, w * 0.058), 0.24],
      ]
    : [
        [0, 0, spanW * 0.92, Math.max(9, w * 0.088), 0.44],
        [-spanW * 0.34, 1.5, spanW * 0.48, Math.max(7, w * 0.068), 0.28],
        [spanW * 0.36, 1.0, spanW * 0.46, Math.max(7, w * 0.066), 0.26],
      ];
  for (const [ox, oy, rx, ry, alpha] of shadowBlobs) {
    const sg = ctx.createRadialGradient(ox, oy, rx * 0.08, ox, oy, rx);
    if (isWarmTown) {
      sg.addColorStop(0, `rgba(18, 17, 30, ${alpha})`);
      sg.addColorStop(0.56, `rgba(32, 30, 50, ${(alpha * 0.44).toFixed(3)})`);
      sg.addColorStop(1, 'rgba(32, 30, 50, 0)');
    } else {
      sg.addColorStop(0, `rgba(18, 24, 42, ${alpha})`);
      sg.addColorStop(0.58, `rgba(26, 34, 56, ${alpha * 0.42})`);
      sg.addColorStop(1, 'rgba(26, 34, 56, 0)');
    }
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 树底暖灯洒在雪街上的克制琥珀漫反射柔辉（与老城实景闪烁实时同频！）
  const treeWarmFloorAlpha = (isHero ? 0.26 : 0.20) * (0.85 + 0.15 * lighting.liveFlicker);
  drawOpticalGlow(ctx, cx + (isWarmTown ? w * 0.06 : 0), baseY + 2, w * 0.68, auraColor, treeWarmFloorAlpha, false);

  // 绘制单根照片级实拍 3D 立体覆雪云杉枝扇（优先使用实拍高清重调色云杉枝，无图时无缝回退程序化枝扇！）
  const drawSingleBough3D = (b: Bough3DNode, shade: BoughShade) => {
    const effTheta = b.theta + yawRad;
    const cosT = Math.cos(effTheta);
    const sinT = Math.sin(effTheta);
    const absCos = Math.abs(cosT);
    const absSin = Math.abs(sinT);
    // 树梢附近枝根自然收紧至树干中轴，杜绝小尺寸树顶部枝根横向鼓出
    const rootRadius = Math.min(0.025, b.lengthFrac * 0.28);
    const rootPt = project3D(rootRadius, b.theta, b.h);
    const tipPt = project3D(b.lengthFrac, b.theta, Math.max(0.06, b.h - Math.max(0, b.droop) * 0.04));

    // 根据 3D 方位角精准匹配右暖商铺光 / 左冷夜空光 / 正面中调 / 背面暗影！
    const photoShade: PhotoPineShade =
      shade === 'back'
        ? 'back'
        : cosT > 0.16 && sinT > -0.22
          ? 'warm-right'
          : cosT < -0.20
            ? 'cool-left'
            : 'front';
    const photoSprite = photoBank.getBoughSprite(toneMode, photoShade, b.variant);
    const fallbackSprite = photoSprite ? null : getPaintedBoughSprite(shade, b.variant, b.hasSnow);
    if (!photoSprite && !fallbackSprite) return;

    const sprCanvas = photoSprite ? photoSprite.canvas : fallbackSprite!.canvas;
    const sprW = photoSprite ? photoSprite.width : BOUGH_SPRITE_W;
    const sprH = photoSprite ? photoSprite.height : BOUGH_SPRITE_H;
    const pivX = photoSprite ? photoSprite.pivotX : fallbackSprite!.pivotX;
    const pivY = photoSprite ? photoSprite.pivotY : fallbackSprite!.pivotY;

    const { scaleX, scaleY, effectiveSprW, upperCrownFactor } = computeBoughDrawScale({
      treeWidth: w,
      treeScaleRef: scaleRef,
      boughH: b.h,
      lengthFrac: b.lengthFrac,
      boughScale: b.scale,
      absCos,
      absSin,
      persp: tipPt.persp,
      sprW,
      sprH,
      isPhotoSprite: Boolean(photoSprite),
      availBelowRootY: baseY - rootPt.sy - 2,
    });

    const flipX = cosT < 0 ? -1 : 1;
    // 下层枝条微垂、上层枝条渐次优雅上扬（负角度）向主梢收拢，呈现纯正欧洲云杉尖锥剪影
    const baseTilt = photoSprite ? 0.05 : 0.09;
    const upperLift = upperCrownFactor * 0.14;
    const rawTilt = (baseTilt - upperLift + b.droop * 0.52) * (0.36 + 0.64 * absCos);
    const naturalDroopAngle = Math.max(-0.56, Math.min(0.22, rawTilt));
    const windBob = Math.sin(timeSec * 2.1 + b.theta + b.h * 5 + windPhase) * (0.022 + Math.abs(windStrength) * 0.0005);
    const rot = (naturalDroopAngle + windBob) * flipX;

    ctx.save();
    // 按实际绘制长度计算中轴重叠，彻底消除中分露缝同时避免小树顶梢横向溢出
    const renderedLen = scaleX * effectiveSprW;
    const centerOverlap = flipX * (0.14 + (1 - absCos) * 0.24) * renderedLen;
    const drawX = rootPt.sx - centerOverlap + cosT * w * b.lengthFrac * 0.06;
    const drawY = rootPt.sy + (sinT > 0 ? sinT * w * b.lengthFrac * 0.04 : 0);
    ctx.translate(drawX, drawY);
    ctx.rotate(rot);
    ctx.scale(flipX * scaleX, scaleY);

    if (shade === 'back') {
      ctx.globalAlpha = 0.94;
    }
    ctx.drawImage(sprCanvas, -pivX * sprW, -pivY * sprH, sprW, sprH);
    ctx.restore();
  };

  // ==========================================================================
  // Pass 1：背面深色松枝层 (sinT < -0.14) + 背面半圈 3D 环绕细链与挂饰（真实藏于树后！）
  // ==========================================================================
  const backBoughs = bp.boughs
    .map((b) => ({ b, proj: project3D(b.lengthFrac, b.theta, b.h) }))
    .filter((item) => item.proj.sinT < -0.14)
    .sort((a, b) => a.proj.zNorm - b.proj.zNorm || a.b.h - b.b.h);

  for (const item of backBoughs) {
    drawSingleBough3D(item.b, 'back');
  }

  // 背面半圈 3D 螺旋细金链（微弱暗金，随后被树干和前向实拍松枝自然遮挡）
  ctx.save();
  ctx.lineCap = 'round';
  for (const strand of bp.garlandStrings) {
    for (let i = 0; i < strand.length - 1; i++) {
      const n0 = strand[i];
      const n1 = strand[i + 1];
      const p0 = project3D(n0.radiusFrac, n0.theta, n0.h);
      const p1 = project3D(n1.radiusFrac, n1.theta, n1.h);
      const avgSin = (p0.sinT + p1.sinT) * 0.5;
      if (avgSin >= -0.05) continue;

      ctx.strokeStyle =
        lightMode === 'aurora' ? 'rgba(66, 152, 148, 0.24)' : 'rgba(156, 114, 52, 0.26)';
      ctx.lineWidth = Math.max(0.9, 1.6 * scaleRef);
      ctx.beginPath();
      ctx.moveTo(p0.sx, p0.sy);
      ctx.lineTo(p1.sx, p1.sy);
      ctx.stroke();
    }
  }
  ctx.restore();

  // 背面彩球与灯珠（微弱透出缝隙，随转动优雅隐入树后！）
  if (p.showOrnaments) {
    for (const bb of bp.baubles) {
      const pt = project3D(bb.radiusFrac, bb.theta, bb.h);
      if (pt.sinT >= -0.06) continue;
      const r = bb.r * scaleRef * pt.persp * 0.88;
      ctx.save();
      ctx.globalAlpha = 0.48;
      ctx.fillStyle = bb.darkCol;
      ctx.beginPath();
      ctx.arc(pt.sx, pt.sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  for (let i = 0; i < bp.bulbs.length; i++) {
    const bl = bp.bulbs[i];
    const pt = project3D(bl.radiusFrac, bl.theta, bl.h);
    if (pt.sinT >= -0.08) continue;
    const pulse = 0.55 + 0.45 * Math.sin(timeSec * bl.speed + bl.phase);
    const col = bulbPalette[bl.colorIdx % bulbPalette.length];
    drawOpticalGlow(ctx, pt.sx, pt.sy, bl.size * scaleRef * 0.55, col, 0.22 * pulse, false);
  }

  // ==========================================================================
  // Pass 2：立体圆柱受光树干 + 深邃有机针叶体芯（防透背景亮窗！）+ 实拍树顶主梢 + 克制内部暖辉
  // ==========================================================================
  const trunkTopY = baseY - h * 0.78;
  const trunkTopBend = computeWindBendPx(0.78, h, timeSec, windStrength, windPhase, gustForce, shakeAngle);
  const trunkMidBend = computeWindBendPx(0.36, h, timeSec, windStrength, windPhase, gustForce, shakeAngle);
  const trunkHalfBase = Math.max(7, w * 0.056);

  ctx.save();
  // 真实 3D 圆柱树干受光渐变（左冷暗夜影 -> 中深褐木皮 -> 右暖商铺微弱受光！）
  const tg = ctx.createLinearGradient(cx - trunkHalfBase * 1.4, 0, cx + trunkHalfBase * 1.4, 0);
  if (isWarmTown) {
    tg.addColorStop(0, '#120d10');
    tg.addColorStop(0.42, '#2d1a10');
    tg.addColorStop(0.76, '#4d2e1b');
    tg.addColorStop(1, '#22130b');
  } else {
    tg.addColorStop(0, '#18141c');
    tg.addColorStop(0.28, '#4e2f1d');
    tg.addColorStop(0.58, '#382014');
    tg.addColorStop(1, '#140c08');
  }
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.moveTo(cx - trunkHalfBase * 0.24 + trunkTopBend, trunkTopY);
  ctx.lineTo(cx + trunkHalfBase * 0.24 + trunkTopBend, trunkTopY);
  ctx.quadraticCurveTo(cx + trunkHalfBase * 0.78 + trunkMidBend, baseY - h * 0.34, cx + trunkHalfBase * 1.15, baseY + 3);
  ctx.quadraticCurveTo(cx, baseY + 5, cx - trunkHalfBase * 1.15, baseY + 3);
  ctx.quadraticCurveTo(cx - trunkHalfBase * 0.78 + trunkMidBend, baseY - h * 0.34, cx - trunkHalfBase * 0.24 + trunkTopBend, trunkTopY);
  ctx.closePath();
  ctx.fill();

  // 树皮纵向立体沟壑
  ctx.strokeStyle = 'rgba(10, 6, 4, 0.52)';
  ctx.lineWidth = Math.max(1, 1.3 * scaleRef);
  for (let k = -2; k <= 2; k++) {
    const off = k * trunkHalfBase * 0.34;
    ctx.beginPath();
    ctx.moveTo(cx + off * 0.55 + trunkMidBend * 0.5, baseY - h * 0.24);
    ctx.lineTo(cx + off * 0.92, baseY + 2);
    ctx.stroke();
  }

  // 树干最底缘极柔和雪窝嵌入过渡
  const rootBlendR = trunkHalfBase * 2.2;
  const rootSnowGrad = ctx.createRadialGradient(cx, baseY + 3, 1, cx, baseY + 4, rootBlendR);
  rootSnowGrad.addColorStop(0, p.snowTint?.mid ?? 'rgba(232, 218, 206, 0.44)');
  rootSnowGrad.addColorStop(0.58, 'rgba(196, 186, 188, 0.16)');
  rootSnowGrad.addColorStop(1, 'rgba(160, 154, 162, 0)');
  ctx.fillStyle = rootSnowGrad;
  ctx.beginPath();
  ctx.ellipse(cx, baseY + 3, rootBlendR, Math.max(4, trunkHalfBase * 0.42), slopeAngle * 0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 深邃有机暗绿针叶体芯（软羽化叠层：确保真实浓密树冠不透背后亮窗，且顶梢顺滑收细无钝块！）
  ctx.save();
  const coreTiers = 9;
  for (let c = 0; c < coreTiers; c++) {
    const f = c / (coreTiers - 1);
    const hc = 0.16 + f * 0.68;
    const cyCore = baseY - hc * h;
    const swayCore = computeWindBendPx(hc, h, timeSec, windStrength, windPhase, gustForce, shakeAngle);
    const rx = Math.max(2.5, spruceConeRadiusFrac(hc) * w * 0.72);
    const ry = Math.max(4, h * 0.072 * (1.12 - f * 0.58));
    const cg = ctx.createRadialGradient(cx + swayCore, cyCore, rx * 0.14, cx + swayCore, cyCore, rx);
    cg.addColorStop(0, isWarmTown ? 'rgba(6, 17, 10, 0.92)' : 'rgba(5, 18, 16, 0.90)');
    cg.addColorStop(0.66, isWarmTown ? 'rgba(10, 26, 15, 0.62)' : 'rgba(9, 28, 24, 0.60)');
    cg.addColorStop(1, 'rgba(8, 22, 13, 0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(cx + swayCore, cyCore, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 树冠内部克制暖光次表面散射（让微灯从枝缝深处透出温润暖意，而不冲淡实拍针叶的浓郁深绿！）
  const coreGlowLayers = 4;
  for (let c = 0; c < coreGlowLayers; c++) {
    const hc = 0.22 + (c / (coreGlowLayers - 1)) * 0.54;
    const swayX = computeWindBendPx(hc, h, timeSec, windStrength, windPhase, gustForce, shakeAngle);
    const coreR = w * (0.36 - c * 0.052);
    const breathe = 0.88 + 0.12 * Math.sin(timeSec * 1.8 + c * 1.1 + windPhase);
    drawOpticalGlow(
      ctx,
      cx + swayX,
      baseY - hc * h,
      coreR,
      auraColor,
      (isHero ? 0.20 : 0.16) * breathe,
      false
    );
  }

  // ==========================================================================
  // Pass 3：真 3D 深度排序队列（Painter's Algorithm）
  //   将中侧面松枝、实拍树顶主梢（leader-spire）、前向松枝、正面半圈 3D 螺旋彩带、
  //   菲涅尔玻璃彩球、丝绒蝴蝶结、拐杖糖、姜饼人、黄铜铃铛、光学灯珠统一按 3D 深度排序交错渲染！
  // ==========================================================================
  interface RenderQueueItem {
    depthKey: number;
    draw: () => void;
  }
  const frontQueue: RenderQueueItem[] = [];

  // 3-Spire. 树冠顶部尖挺实拍云杉主梢（Spruce Leader Spire）
  // 置入 3D 深度队列中轴层级（depthKey = 0.450）：底座被前侧护梢自然包裹无接缝，
  // 顶部从最高枝轮上方优雅拔起直指尖端，确保 sm/md/lg 有无顶星均呈纯正尖挺欧洲云杉轮廓！
  const spireBaseH = 0.785;
  const spireTipH = p.showStar ? 0.992 : 1.018;
  const spireBaseSway = computeWindBendPx(spireBaseH, h, timeSec, windStrength, windPhase, gustForce, shakeAngle);
  const spireTipSway = computeWindBendPx(Math.min(1, spireTipH), h, timeSec, windStrength, windPhase, gustForce, shakeAngle);
  const spireBaseY = baseY - h * spireBaseH;
  const spireTipY = baseY - h * spireTipH;
  const spireSprite = photoBank.getSpireSprite(toneMode);
  frontQueue.push({
    depthKey: 0.450,
    draw: () => {
      const spireSpanH = Math.max(18, spireBaseY - spireTipY);
      const tilt = Math.atan2(spireTipSway - spireBaseSway, spireSpanH);
      if (spireSprite) {
        const spireH = spireSpanH * 1.12;
        const spireW = Math.min(spireH * (spireSprite.width / spireSprite.height), w * 0.24);
        ctx.save();
        ctx.translate(cx + spireBaseSway, spireBaseY + spireH * 0.04);
        ctx.rotate(tilt);
        ctx.drawImage(
          spireSprite.canvas,
          -spireSprite.pivotX * spireW,
          -spireSprite.pivotY * spireH,
          spireW,
          spireH
        );
        ctx.restore();
      } else {
        // 无实拍纹理时的精致程序化尖挺云杉主梢（多层上扬针叶簇 + 覆雪微光）
        const spireHalfW = w * 0.078;
        ctx.save();
        ctx.translate(cx + spireBaseSway, spireBaseY);
        ctx.rotate(tilt);
        const spireGrad = ctx.createLinearGradient(0, -spireSpanH, 0, 4);
        spireGrad.addColorStop(0, isWarmTown ? '#35663e' : '#3a7a68');
        spireGrad.addColorStop(0.52, isWarmTown ? '#183f24' : '#184b3e');
        spireGrad.addColorStop(1, '#091d11');
        ctx.fillStyle = spireGrad;
        ctx.beginPath();
        ctx.moveTo(0, -spireSpanH);
        ctx.quadraticCurveTo(-spireHalfW * 0.34, -spireSpanH * 0.52, -spireHalfW, 2);
        ctx.quadraticCurveTo(0, 5 * scaleRef, spireHalfW, 2);
        ctx.quadraticCurveTo(spireHalfW * 0.34, -spireSpanH * 0.52, 0, -spireSpanH);
        ctx.closePath();
        ctx.fill();

        // 沿主梢两侧绘出精致上扬小针叶簇与微雪高光
        ctx.lineCap = 'round';
        for (let k = 0; k < 5; k++) {
          const tf = 0.16 + k * 0.17;
          const yy = -spireSpanH * (1 - tf);
          const span = spireHalfW * (0.28 + tf * 0.92);
          ctx.strokeStyle = k % 2 === 0 ? '#275734' : '#13321d';
          ctx.lineWidth = Math.max(1.2, 2.2 * scaleRef);
          ctx.beginPath();
          ctx.moveTo(0, yy + span * 0.25);
          ctx.lineTo(-span, yy - span * 0.45);
          ctx.moveTo(0, yy + span * 0.25);
          ctx.lineTo(span, yy - span * 0.45);
          ctx.stroke();
        }
        ctx.restore();
      }
    },
  });

  // 3A. 中侧枝与前向枝（sinT >= -0.14）
  for (const b of bp.boughs) {
    const pt = project3D(b.lengthFrac, b.theta, b.h);
    if (pt.sinT < -0.14) continue;
    const shade: BoughShade = pt.sinT > 0.24 ? 'front' : 'side';
    // 枝轮层叠规则：越靠近镜头(zNorm 大)越靠前，同时上层枝条自然压在下层枝条上方
    const depthKey = pt.zNorm * 1.35 + b.h * 0.48;
    frontQueue.push({
      depthKey,
      draw: () => drawSingleBough3D(b, shade),
    });
  }

  // 3B. 正面半圈 3D 螺旋环绕纤细古董金丝链（克制精致，衬托实拍针叶而不抢戏！）
  for (const strand of bp.garlandStrings) {
    for (let i = 0; i < strand.length - 1; i++) {
      const n0 = strand[i];
      const n1 = strand[i + 1];
      const p0 = project3D(n0.radiusFrac, n0.theta, n0.h);
      const p1 = project3D(n1.radiusFrac, n1.theta, n1.h);
      const avgSin = (p0.sinT + p1.sinT) * 0.5;
      if (avgSin < -0.05) continue;

      const avgZ = (p0.zNorm + p1.zNorm) * 0.5;
      const avgH = (n0.h + n1.h) * 0.5;
      const facing = Math.max(0.15, Math.min(1, avgSin * 1.15 + 0.12));

      frontQueue.push({
        depthKey: avgZ * 1.35 + avgH * 0.48 + 0.15,
        draw: () => {
          ctx.save();
          ctx.lineCap = 'round';
          // 极柔和暖金丝微晕
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle =
            lightMode === 'aurora'
              ? `rgba(116, 232, 214, ${(0.14 * facing).toFixed(3)})`
              : `rgba(246, 198, 108, ${(0.18 * facing).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.4, (2.6 * scaleRef) * (0.65 + 0.35 * facing));
          ctx.beginPath();
          ctx.moveTo(p0.sx, p0.sy);
          ctx.lineTo(p1.sx, p1.sy);
          ctx.stroke();

          // 芯部复古拉丝细金线（右暖亮、左微沉）
          ctx.globalCompositeOperation = 'source-over';
          ctx.strokeStyle =
            lightMode === 'aurora'
              ? `rgba(196, 242, 236, ${(0.56 * facing).toFixed(3)})`
              : `rgba(226, 188, 114, ${(0.64 * facing).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.75, 1.25 * scaleRef * (0.6 + 0.4 * facing));
          ctx.beginPath();
          ctx.moveTo(p0.sx, p0.sy);
          ctx.lineTo(p1.sx, p1.sy);
          ctx.stroke();
          ctx.restore();
        },
      });
    }
  }

  // 3C. 正面 3D 写实吹制玻璃彩球（右侧老城暖商铺反射 + 左侧冷夜空菲涅尔反光 + 松枝阴影 + 黄铜皇冠吊扣！）
  if (p.showOrnaments) {
    for (const bb of bp.baubles) {
      const pt = project3D(bb.radiusFrac, bb.theta, bb.h);
      if (pt.sinT < -0.06) continue;
      const r = bb.r * scaleRef * pt.persp;
      const facing = Math.max(0.25, Math.min(1, pt.sinT + 0.25));
      frontQueue.push({
        depthKey: pt.zNorm * 1.35 + bb.h * 0.48 + 0.22,
        draw: () => {
          ctx.save();
          const swingX = Math.sin(timeSec * 2.2 + bb.theta * 3) * 0.65;
          const bx = pt.sx + swingX;
          const by = pt.sy + r * 0.35;

          // 球体投在后方松枝上的柔和暗影（老城右暖光下影偏左下！）
          ctx.fillStyle = 'rgba(4, 9, 10, 0.46)';
          ctx.beginPath();
          ctx.arc(bx + (isWarmTown ? -r * 0.24 : r * 0.18), by + r * 0.24, r * 0.96, 0, Math.PI * 2);
          ctx.fill();

          // 拉丝古董黄铜皇冠顶扣与挂环
          const capGrad = ctx.createLinearGradient(bx - r * 0.28, 0, bx + r * 0.28, 0);
          capGrad.addColorStop(0, '#6e4e18');
          capGrad.addColorStop(0.55, '#e8c468');
          capGrad.addColorStop(1, '#986f24');
          ctx.fillStyle = capGrad;
          ctx.fillRect(bx - r * 0.27, by - r - r * 0.28, r * 0.54, r * 0.34);
          ctx.strokeStyle = '#f2da92';
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.arc(bx, by - r - r * 0.36, r * 0.16, 0, Math.PI * 2);
          ctx.stroke();

          // 真实吹制玻璃球体渐层（老城模式下高光偏向右侧暖街灯！）
          const hlX = bx + r * (isWarmTown ? 0.30 + pt.cosT * 0.10 : -0.32 + pt.cosT * 0.12);
          const hlY = by - r * 0.32;
          const bg = ctx.createRadialGradient(hlX, hlY, r * 0.06, bx, by, r);
          bg.addColorStop(0, isWarmTown ? '#fff4d8' : '#fffcf2');
          bg.addColorStop(0.24, bb.midCol);
          bg.addColorStop(0.74, bb.darkCol);
          bg.addColorStop(1, '#0e0408');
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.arc(bx, by, r, 0, Math.PI * 2);
          ctx.fill();

          // 右侧/底部老城橱窗暖金环境反射弧
          ctx.fillStyle = `rgba(255, 206, 120, ${(0.42 * facing).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(bx + r * 0.26, by + r * 0.32, r * 0.42, r * 0.22, -0.45, 0, Math.PI * 2);
          ctx.fill();

          // 左侧深蓝冬夜天光微弱菲涅尔轮廓反光
          ctx.strokeStyle = isWarmTown ? 'rgba(136, 174, 224, 0.58)' : 'rgba(176, 216, 255, 0.68)';
          ctx.globalAlpha = 0.48 * facing;
          ctx.lineWidth = Math.max(0.85, r * 0.14);
          ctx.beginPath();
          ctx.arc(bx, by, r * 0.86, Math.PI * 0.72, Math.PI * 1.38);
          ctx.stroke();

          // 吹制玻璃锐利窗格镜面高光点
          ctx.globalAlpha = 0.88;
          ctx.fillStyle = isWarmTown ? '#fff8e4' : '#ffffff';
          ctx.beginPath();
          ctx.ellipse(hlX, hlY, r * 0.22, r * 0.13, isWarmTown ? 0.52 : -0.52, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        },
      });
    }
  }

  // 3D. 勃艮第深酒红丝绒蝴蝶结（与样例一中世纪老城建筑门廊上的丝绒结完全同频！）
  if (p.showBows) {
    for (const bw of bp.bows) {
      const pt = project3D(bw.radiusFrac, bw.theta, bw.h);
      if (pt.sinT < 0.05) continue;
      const bs = Math.max(5.4, w * 0.035) * pt.persp;
      frontQueue.push({
        depthKey: pt.zNorm * 1.35 + bw.h * 0.48 + 0.24,
        draw: () => drawVelvetBow3D(ctx, pt.sx, pt.sy, bs, pt.cosT, isWarmTown),
      });
    }
  }

  // 3E. 写实釉面薄荷拐杖糖（带接触投影、复古深红白斜纹与圆柱釉面高光）
  if (p.showCanes) {
    for (const cn of bp.canes) {
      const pt = project3D(cn.radiusFrac, cn.theta, cn.h);
      if (pt.sinT < 0.08) continue;
      frontQueue.push({
        depthKey: pt.zNorm * 1.35 + cn.h * 0.48 + 0.24,
        draw: () => {
          ctx.save();
          ctx.translate(pt.sx, pt.sy);
          ctx.scale(pt.persp * scaleRef, pt.persp * scaleRef);
          ctx.rotate(cn.rot);
          // 后方投影
          ctx.strokeStyle = 'rgba(4, 10, 10, 0.44)';
          ctx.lineWidth = 3.8;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-1, 8.8);
          ctx.lineTo(-1, -4.8);
          ctx.arc(2.8, -4.8, 3.8, Math.PI, 0, false);
          ctx.stroke();

          // 奶油象牙基底糖柱
          ctx.strokeStyle = '#efe5d6';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(0, 8);
          ctx.lineTo(0, -5.5);
          ctx.arc(3.8, -5.5, 3.8, Math.PI, 0, false);
          ctx.stroke();

          // 深酒红斜向螺旋条纹
          ctx.strokeStyle = '#9c1724';
          ctx.lineWidth = 2.6;
          ctx.setLineDash([2.7, 2.7]);
          ctx.stroke();
          ctx.setLineDash([]);

          // 糖面细釉高光
          ctx.strokeStyle = 'rgba(255, 250, 238, 0.52)';
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.moveTo(0.8, 7.2);
          ctx.lineTo(0.8, -5.2);
          ctx.stroke();
          ctx.restore();
        },
      });
    }
  }

  // 3F. 手工烘焙焦糖姜饼人（带烤焦深边、柔和阴影与奶油白糖霜）
  if (p.showGingerbread) {
    for (const gb of bp.gingerbreads) {
      const pt = project3D(gb.radiusFrac, gb.theta, gb.h);
      if (pt.sinT < 0.1) continue;
      frontQueue.push({
        depthKey: pt.zNorm * 1.35 + gb.h * 0.48 + 0.24,
        draw: () => {
          ctx.save();
          ctx.translate(pt.sx, pt.sy);
          ctx.scale(pt.persp * scaleRef, pt.persp * scaleRef);
          ctx.rotate(gb.rot * 0.4);
          // 柔和投影
          ctx.fillStyle = 'rgba(5, 10, 10, 0.42)';
          ctx.beginPath();
          ctx.arc(-1, -3.7, 4.1, 0, Math.PI * 2);
          ctx.roundRect(-5.0, -0.2, 8.6, 9.0, 2.6);
          ctx.fill();

          const cookGrad = ctx.createLinearGradient(-4, -8, 5, 8);
          cookGrad.addColorStop(0, '#a66230');
          cookGrad.addColorStop(0.55, '#86491e');
          cookGrad.addColorStop(1, '#582c0e');
          ctx.fillStyle = cookGrad;
          ctx.strokeStyle = '#48220a';
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.arc(0, -4.5, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.roundRect(-4.1, -1, 8.2, 8.6, 2.6);
          ctx.fill();
          ctx.stroke();

          ctx.strokeStyle = '#7e431a';
          ctx.lineWidth = 2.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-6.2, 2);
          ctx.lineTo(6.2, 2);
          ctx.stroke();

          // 柔和奶油糖霜扣子与微笑点缀
          ctx.fillStyle = '#f5ead8';
          ctx.beginPath();
          ctx.arc(-1.2, -5.0, 0.55, 0, Math.PI * 2);
          ctx.arc(1.2, -5.0, 0.55, 0, Math.PI * 2);
          ctx.arc(0, 2.1, 0.85, 0, Math.PI * 2);
          ctx.arc(0, 5.0, 0.85, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        },
      });
    }
  }

  // 3G. 复古拉丝黄铜立体铃铛（带铃口暗腔、古董金属高光与迷你酒红丝带扣）
  if (p.showBells) {
    for (const bl of bp.bells) {
      const pt = project3D(bl.radiusFrac, bl.theta, bl.h);
      if (pt.sinT < 0.05) continue;
      frontQueue.push({
        depthKey: pt.zNorm * 1.35 + bl.h * 0.48 + 0.24,
        draw: () => {
          ctx.save();
          ctx.translate(pt.sx, pt.sy);
          ctx.scale(pt.persp * scaleRef, pt.persp * scaleRef);
          const swing = Math.sin(timeSec * 2.4 + bl.theta) * 0.07;
          ctx.rotate(swing);
          // 暗影
          ctx.fillStyle = 'rgba(4, 10, 10, 0.42)';
          ctx.beginPath();
          ctx.arc(-0.9, 0.8, 4.2, Math.PI, 0);
          ctx.lineTo(4.6, 6.2);
          ctx.lineTo(-6.2, 6.2);
          ctx.closePath();
          ctx.fill();

          // 拉丝古董黄铜钟体（右暖左暗）
          const grad = ctx.createLinearGradient(-5, 0, 5, 4);
          grad.addColorStop(0, '#623d0a');
          grad.addColorStop(0.45, '#cfa03c');
          grad.addColorStop(0.76, '#fae39c');
          grad.addColorStop(1, '#8c5e14');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, 4.0, Math.PI, 0);
          ctx.quadraticCurveTo(4.1, 3.6, 5.5, 5.6);
          ctx.lineTo(-5.5, 5.6);
          ctx.quadraticCurveTo(-4.1, 3.6, -4.0, 0);
          ctx.closePath();
          ctx.fill();

          // 铃口暗凹椭圆 + 铜铃舌
          ctx.fillStyle = '#3b2406';
          ctx.beginPath();
          ctx.ellipse(0, 5.6, 5.2, 1.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#caa042';
          ctx.beginPath();
          ctx.arc(0, 6.2, 1.3, 0, Math.PI * 2);
          ctx.fill();

          // 顶扣深酒红迷你丝带点缀
          ctx.fillStyle = '#7e101d';
          ctx.beginPath();
          ctx.ellipse(-2.0, -4.2, 2.2, 1.1, -0.25, 0, Math.PI * 2);
          ctx.ellipse(2.0, -4.2, 2.2, 1.1, 0.25, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        },
      });
    }
  }

  // 3H. 正面 3D 欧洲圣诞市集微米级暖钨丝星灯（精致通透，与样例一门廊满天星微灯同频！）
  const bokehSprite = getBokehSnowSprite();
  for (let i = 0; i < bp.bulbs.length; i++) {
    const bl = bp.bulbs[i];
    const pt = project3D(bl.radiusFrac, bl.theta, bl.h);
    if (pt.sinT < -0.08) continue;

    let pulse = 0.68 + 0.32 * Math.sin(timeSec * bl.speed + bl.phase);
    if (lightMode === 'twinkle') {
      pulse = 0.22 + 0.78 * Math.pow(0.5 + 0.5 * Math.sin(timeSec * (bl.speed * 1.9) + bl.phase), 2);
    }
    const facing = Math.max(0.30, Math.min(1, pt.sinT + 0.32));
    const col = bulbPalette[bl.colorIdx % bulbPalette.length];
    const glowR = bl.size * scaleRef * pt.persp * (0.90 + 0.20 * pulse);

    frontQueue.push({
      depthKey: pt.zNorm * 1.35 + bl.h * 0.48 + 0.28,
      draw: () => {
        if (bokehSprite && i % 3 === 0) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.16 * pulse * facing;
          const bSize = glowR * 1.24;
          ctx.drawImage(bokehSprite, pt.sx - bSize * 0.5, pt.sy - bSize * 0.5, bSize, bSize);
          ctx.restore();
        }
        drawOpticalGlow(
          ctx,
          pt.sx,
          pt.sy,
          glowR,
          col,
          0.78 * pulse * facing,
          bl.flare && pulse > 0.76 && pt.sinT > 0.22
        );
        ctx.fillStyle = `rgba(255, 250, 232, ${(0.84 + 0.16 * pulse) * facing})`;
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, Math.max(1.05, 1.48 * scaleRef * pt.persp), 0, Math.PI * 2);
        ctx.fill();
      },
    });
  }

  // 严格按 Back-to-Front Painter's Algorithm 从后向前排序绘制！
  frontQueue.sort((a, b) => a.depthKey - b.depthKey);
  for (let i = 0; i < frontQueue.length; i++) {
    frontQueue[i].draw();
  }

  // ==========================================================================
  // Pass 5：高级欧式写实树底精装礼盒堆（牛皮纸/勃艮第哑光/北欧墨绿/奶油亚麻 + 右暖左冷受光 + 完整贴稳雪面！）
  // ==========================================================================
  if (p.showPresents) {
    const hop = Math.sin((p.presentBounce ?? 0) * Math.PI) * 5.0;
    const gifts: Array<{
      dx: number;
      dy: number;
      w: number;
      h: number;
      d: number;
      yaw: number;
      hopMult: number;
      leftCol: string;
      rightCol: string;
      topCol: string;
      ribCol: string;
      snowDust: boolean;
    }> = isHero
      ? [
          // 后排左侧牛皮纸大礼盒（酒红丝缎带）
          { dx: -w * 0.29, dy: 0, w: 25 * scaleRef, h: 19 * scaleRef, d: 15 * scaleRef, yaw: -0.26 + yawRad * 0.45, hopMult: 0.9, leftCol: '#7b5839', rightCol: '#b88d62', topCol: '#cfa67b', ribCol: '#8e1524', snowDust: true },
          // 后排右侧深酒红哑光礼盒（香槟金丝缎带）
          { dx: w * 0.21, dy: 1, w: 24 * scaleRef, h: 18 * scaleRef, d: 15 * scaleRef, yaw: 0.28 + yawRad * 0.45, hopMult: 0.72, leftCol: '#520c14', rightCol: '#8f1b28', topCol: '#ab2636', ribCol: '#e4be70', snowDust: true },
          // 前排中左北欧墨绿礼盒（暖香槟丝带）
          { dx: -w * 0.11, dy: 5, w: 19 * scaleRef, h: 14 * scaleRef, d: 13 * scaleRef, yaw: 0.22 + yawRad * 0.45, hopMult: 0.45, leftCol: '#0f2b1c', rightCol: '#215237', topCol: '#316a4a', ribCol: '#e8c77a', snowDust: false },
          // 前排右侧亚麻奶油礼盒（勃艮第红丝带）
          { dx: w * 0.34, dy: 5, w: 17 * scaleRef, h: 13 * scaleRef, d: 12 * scaleRef, yaw: -0.30 + yawRad * 0.45, hopMult: 0.58, leftCol: '#8b7e72', rightCol: '#d5c7b4', topCol: '#ece0ce', ribCol: '#871422', snowDust: false },
        ]
      : [
          // 左侧手工牛皮纸礼盒 + 酒红丝缎带
          { dx: -w * 0.27, dy: 1, w: 24 * scaleRef, h: 18 * scaleRef, d: 14 * scaleRef, yaw: -0.24 + yawRad * 0.45, hopMult: 1.0, leftCol: '#785638', rightCol: '#b68a60', topCol: '#cfa57a', ribCol: '#8e1524', snowDust: true },
          // 右侧深勃艮第哑光礼盒 + 香槟金丝缎带
          { dx: w * 0.22, dy: 2, w: 23 * scaleRef, h: 17 * scaleRef, d: 14 * scaleRef, yaw: 0.28 + yawRad * 0.45, hopMult: 0.75, leftCol: '#500c14', rightCol: '#8c1a27', topCol: '#a62534', ribCol: '#e4be70', snowDust: true },
          // 前中北欧墨绿礼盒 + 暖金丝缎带
          { dx: -w * 0.08, dy: 5, w: 18 * scaleRef, h: 13.5 * scaleRef, d: 12 * scaleRef, yaw: 0.20 + yawRad * 0.45, hopMult: 0.42, leftCol: '#0f2b1c', rightCol: '#205036', topCol: '#2f6848', ribCol: '#e8c77a', snowDust: false },
          // 右前奶油棉麻小礼盒 + 深酒红丝带
          { dx: w * 0.09, dy: 6, w: 15.5 * scaleRef, h: 11.5 * scaleRef, d: 11 * scaleRef, yaw: -0.28 + yawRad * 0.45, hopMult: 0.55, leftCol: '#887c72', rightCol: '#d4c6b3', topCol: '#ebe0ce', ribCol: '#871422', snowDust: false },
        ];

    for (const g of gifts) {
      const gx = cx + g.dx;
      // 礼盒稳坐于与树根齐平的雪街面上，避免低位底雪导致礼盒下沉被屏幕底边裁断！
      const localGround = Math.min(baseY + 2, groundYAt(gx));
      const gy = localGround + g.dy - hop * g.hopMult;
      const localSlope = Math.atan2(groundYAt(gx + 14) - groundYAt(gx - 14), 28);
      // 样例一模式下主暖光在右侧老城商铺 -> 礼盒投影统一向左侧拖出冷紫灰夜雪软影！
      const lightOutDir = isWarmTown ? -0.78 : Math.max(-1, Math.min(1, g.dx / Math.max(18, w * 0.28)));
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(localSlope * 0.55);
      drawPerspective3DGiftBox(
        ctx,
        g.w,
        g.h,
        g.d,
        g.yaw,
        g.leftCol,
        g.rightCol,
        g.topCol,
        g.ribCol,
        lightOutDir,
        isWarmTown,
        g.snowDust
      );
      ctx.restore();
    }
  }

  // ==========================================================================
  // Pass 6：复古香槟金 10 刻面金属浮雕树顶星（写实不刺眼、棱面立体！）
  // ==========================================================================
  if (p.showStar) {
    const starSway = computeWindBendPx(0.99, h, timeSec, windStrength, windPhase, gustForce, shakeAngle);
    const sx = cx + starSway;
    const sy = baseY - h * 0.988;
    const pulse = 0.88 + 0.12 * Math.sin(timeSec * 2.7 + windPhase);
    const starR = (isHero ? 13.5 : 11.4) * scaleRef;

    // 柔和温润的暖金光学光环（彻底去掉过去刺眼的纯白大光团！）
    drawOpticalGlow(ctx, sx, sy, (isHero ? 42 : 30) * scaleRef * pulse, '#ffcf70', 0.62 * pulse, true);
    drawOpticalGlow(ctx, sx, sy, (isHero ? 16 : 12) * scaleRef * pulse, '#fff0c4', 0.36 * pulse, false);
    drawBeveled3DStar(ctx, sx, sy, starR, starR * 0.42, yawRad);
  }

  ctx.restore();
}

/** 绘制写实勃艮第深酒红丝绒立体蝴蝶结（含接触暗影、自然微曲燕尾下垂飘带与绒面受光褶皱！） */
function drawVelvetBow3D(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  cosT: number,
  isWarmTown = true
): void {
  const sqX = Math.max(0.56, 1 - Math.abs(cosT) * 0.30);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sqX, 1);

  // 1. 投在后方松针上的柔和暗影
  ctx.fillStyle = 'rgba(4, 10, 10, 0.44)';
  ctx.beginPath();
  ctx.ellipse(-s * 0.64, s * 0.14, s * 0.72, s * 0.42, -0.26, 0, Math.PI * 2);
  ctx.ellipse(s * 0.64, s * 0.14, s * 0.72, s * 0.42, 0.26, 0, Math.PI * 2);
  ctx.fill();

  // 2. 自然弯曲分叉下垂的燕尾丝绒长带（呼应样例一门廊丝绒结！）
  const tailGrad = ctx.createLinearGradient(0, 0, 0, s * 1.85);
  tailGrad.addColorStop(0, '#6e0d18');
  tailGrad.addColorStop(0.55, '#4c0710');
  tailGrad.addColorStop(1, '#310409');
  ctx.fillStyle = tailGrad;
  // 左飘带
  ctx.beginPath();
  ctx.moveTo(-s * 0.18, s * 0.12);
  ctx.quadraticCurveTo(-s * 0.56, s * 0.92, -s * 0.78, s * 1.72);
  ctx.lineTo(-s * 0.46, s * 1.46);
  ctx.lineTo(-s * 0.22, s * 1.78);
  ctx.quadraticCurveTo(-s * 0.12, s * 0.95, -s * 0.02, s * 0.18);
  ctx.closePath();
  ctx.fill();
  // 右飘带
  ctx.beginPath();
  ctx.moveTo(s * 0.18, s * 0.12);
  ctx.quadraticCurveTo(s * 0.58, s * 0.92, s * 0.80, s * 1.72);
  ctx.lineTo(s * 0.48, s * 1.46);
  ctx.lineTo(s * 0.24, s * 1.78);
  ctx.quadraticCurveTo(s * 0.14, s * 0.95, s * 0.02, s * 0.18);
  ctx.closePath();
  ctx.fill();

  // 3. 左右立体丝绒耳瓣（右侧略受老城暖光、内部有深暗褶皱凹谷）
  const leftLoopG = ctx.createLinearGradient(-s * 1.3, -s * 0.4, 0, s * 0.4);
  leftLoopG.addColorStop(0, '#5a0913');
  leftLoopG.addColorStop(0.55, '#8c1321');
  leftLoopG.addColorStop(1, '#46060e');
  ctx.fillStyle = leftLoopG;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-s * 0.52, -s * 0.68, -s * 1.38, -s * 0.44, -s * 1.24, s * 0.14);
  ctx.bezierCurveTo(-s * 1.12, s * 0.56, -s * 0.42, s * 0.46, 0, s * 0.14);
  ctx.closePath();
  ctx.fill();

  const rightLoopG = ctx.createLinearGradient(0, -s * 0.4, s * 1.3, s * 0.4);
  rightLoopG.addColorStop(0, '#4d0710');
  rightLoopG.addColorStop(0.50, isWarmTown ? '#a41a2a' : '#961726');
  rightLoopG.addColorStop(1, '#680c17');
  ctx.fillStyle = rightLoopG;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(s * 0.52, -s * 0.68, s * 1.38, -s * 0.44, s * 1.24, s * 0.14);
  ctx.bezierCurveTo(s * 1.12, s * 0.56, s * 0.42, s * 0.46, 0, s * 0.14);
  ctx.closePath();
  ctx.fill();

  // 耳瓣内暗褶皱 + 柔和绒面高光边
  ctx.strokeStyle = 'rgba(26, 2, 6, 0.55)';
  ctx.lineWidth = Math.max(0.8, s * 0.12);
  ctx.beginPath();
  ctx.moveTo(-s * 0.18, s * 0.04);
  ctx.lineTo(-s * 0.86, s * 0.02);
  ctx.moveTo(s * 0.18, s * 0.04);
  ctx.lineTo(s * 0.86, s * 0.02);
  ctx.stroke();

  ctx.strokeStyle = isWarmTown ? 'rgba(232, 110, 114, 0.36)' : 'rgba(220, 108, 120, 0.32)';
  ctx.lineWidth = Math.max(0.7, s * 0.09);
  ctx.beginPath();
  ctx.moveTo(s * 0.28, -s * 0.36);
  ctx.quadraticCurveTo(s * 0.88, -s * 0.42, s * 1.14, -s * 0.04);
  ctx.stroke();

  // 4. 立体绒面中心扎结
  const knotG = ctx.createRadialGradient(s * 0.08, -s * 0.08, s * 0.04, 0, s * 0.04, s * 0.34);
  knotG.addColorStop(0, '#c0283a');
  knotG.addColorStop(0.55, '#861120');
  knotG.addColorStop(1, '#44060d');
  ctx.fillStyle = knotG;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.04, s * 0.28, s * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/** 绘制真实等轴/两点透视三面受光写实 3D 礼盒（物理贴地双层阴影 + 右暖左冷受光 + 细微盒盖暗缝 + 立体丝缎结！） */
function drawPerspective3DGiftBox(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  d: number,
  yaw: number,
  leftCol: string,
  rightCol: string,
  topCol: string,
  ribCol: string,
  lightOutDir = -0.75,
  isWarmTown = true,
  snowDust = false
): void {
  // 盒底前角点为 (0, 0)，向左上延伸 w、向右上延伸 d，形成真实 3D 立方体透视
  const angle = Math.max(-0.55, Math.min(0.55, yaw));
  const leftShare = 0.56 - angle * 0.28;
  const rightShare = 1 - leftShare;
  const lx = -w * leftShare * 1.15;
  const ly = -d * 0.34;
  const rx = w * rightShare * 1.15;
  const ry = -d * 0.38;
  const bx = lx + rx;
  const by = ly + ry;

  // 1. 物理贴地双层阴影
  // 1a. 沿主暖光反向投射的柔和冷紫灰/冷蓝定向雪影
  const castDx = (lightOutDir >= 0 ? 1 : -1) * (0.48 + Math.abs(lightOutDir) * 0.72) * (h * 0.72);
  const castDy = Math.max(4.5, d * 0.36);
  ctx.save();
  const castGrad = ctx.createLinearGradient(0, 0, castDx * 1.15, castDy * 1.25);
  if (isWarmTown) {
    castGrad.addColorStop(0.0, 'rgba(20, 19, 34, 0.42)');
    castGrad.addColorStop(0.55, 'rgba(32, 30, 50, 0.18)');
    castGrad.addColorStop(1.0, 'rgba(34, 32, 54, 0)');
  } else {
    castGrad.addColorStop(0.0, 'rgba(22, 34, 62, 0.38)');
    castGrad.addColorStop(0.55, 'rgba(28, 42, 76, 0.16)');
    castGrad.addColorStop(1.0, 'rgba(32, 48, 84, 0)');
  }
  ctx.fillStyle = castGrad;
  ctx.beginPath();
  if (lightOutDir >= 0) {
    ctx.moveTo(lx, ly + 1);
    ctx.lineTo(0, 1.5);
    ctx.lineTo(castDx * 0.85, castDy);
    ctx.lineTo(rx + castDx, ry + castDy * 0.85);
    ctx.lineTo(bx + castDx * 0.75, by + castDy * 0.5);
    ctx.lineTo(bx, by);
  } else {
    ctx.moveTo(rx, ry + 1);
    ctx.lineTo(0, 1.5);
    ctx.lineTo(castDx * 0.85, castDy);
    ctx.lineTo(lx + castDx, ly + castDy * 0.85);
    ctx.lineTo(bx + castDx * 0.75, by + castDy * 0.5);
    ctx.lineTo(bx, by);
  }
  ctx.closePath();
  ctx.fill();

  // 1b. 紧贴礼盒三维底面 V 型底棱的锐利深色接触环境光遮蔽（Contact AO）
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = isWarmTown ? 'rgba(14, 13, 24, 0.36)' : 'rgba(14, 22, 42, 0.32)';
  ctx.lineWidth = Math.max(4.0, d * 0.32);
  ctx.beginPath();
  ctx.moveTo(lx * 1.03, ly + 1.2);
  ctx.lineTo(0, 1.6);
  ctx.lineTo(rx * 1.03, ry + 1.2);
  ctx.stroke();
  ctx.strokeStyle = isWarmTown ? 'rgba(10, 9, 18, 0.62)' : 'rgba(10, 14, 28, 0.58)';
  ctx.lineWidth = Math.max(1.7, d * 0.14);
  ctx.beginPath();
  ctx.moveTo(lx, ly + 0.6);
  ctx.lineTo(0, 0.9);
  ctx.lineTo(rx, ry + 0.6);
  ctx.stroke();
  ctx.restore();

  // 2. 左侧面（在老城右暖光下为背光冷暗面！）
  ctx.fillStyle = leftCol;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(lx, ly);
  ctx.lineTo(lx, ly - h);
  ctx.lineTo(0, -h);
  ctx.closePath();
  ctx.fill();

  // 3. 右侧面（在老城右暖光下为迎向暖商铺的亮暖面！）
  ctx.fillStyle = rightCol;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(rx, ry);
  ctx.lineTo(rx, ry - h);
  ctx.lineTo(0, -h);
  ctx.closePath();
  ctx.fill();

  // 右侧面叠加极柔和暖琥珀反射渐变
  if (isWarmTown) {
    const warmSide = ctx.createLinearGradient(0, -h, rx, 0);
    warmSide.addColorStop(0, 'rgba(255, 212, 136, 0.14)');
    warmSide.addColorStop(1, 'rgba(255, 198, 112, 0)');
    ctx.fillStyle = warmSide;
    ctx.fill();
  }

  // 4. 盒盖向盒身投下的 2.6px 立体缝影
  ctx.fillStyle = 'rgba(10, 6, 12, 0.36)';
  ctx.beginPath();
  ctx.moveTo(0, -h + 3.0);
  ctx.lineTo(lx, ly - h + 3.0);
  ctx.lineTo(lx, ly - h);
  ctx.lineTo(0, -h);
  ctx.lineTo(rx, ry - h);
  ctx.lineTo(rx, ry - h + 3.0);
  ctx.closePath();
  ctx.fill();

  // 5. 略宽 1.05x 的顶面盒盖（最受暖金树灯与夜空顶光！）
  const lidS = 1.05;
  const tlx = lx * lidS;
  const tly = ly * lidS - h;
  const trx = rx * lidS;
  const try_ = ry * lidS - h;
  const tbx = (lx + rx) * lidS;
  const tby = (ly + ry) * lidS - h;
  ctx.fillStyle = topCol;
  ctx.beginPath();
  ctx.moveTo(0, -h + 0.5);
  ctx.lineTo(tlx, tly);
  ctx.lineTo(tbx, tby);
  ctx.lineTo(trx, try_);
  ctx.closePath();
  ctx.fill();

  // 顶面轻微落雪薄霜（赋予露天雪街真实感！）
  if (snowDust) {
    const frostGrad = ctx.createLinearGradient(tlx, tly, trx, try_);
    frostGrad.addColorStop(0, 'rgba(232, 224, 220, 0.34)');
    frostGrad.addColorStop(0.55, 'rgba(255, 246, 232, 0.18)');
    frostGrad.addColorStop(1, 'rgba(255, 244, 224, 0.04)');
    ctx.fillStyle = frostGrad;
    ctx.fill();
  }

  // 6. 三面连续丝缎彩带（左侧微沉、右侧受暖光微亮，带细微绸缎边线！）
  const rw = Math.max(2.0, w * 0.13);
  ctx.lineCap = 'butt';
  // 左侧暗面竖带 + 顶面延续
  ctx.strokeStyle = ribCol;
  ctx.lineWidth = rw;
  ctx.globalAlpha = 0.80;
  ctx.beginPath();
  ctx.moveTo(lx * 0.5, ly * 0.5);
  ctx.lineTo(lx * 0.5, ly * 0.5 - h);
  ctx.lineTo(lx * 0.5 + rx, ly * 0.5 + ry - h);
  ctx.stroke();

  // 右侧受光面竖带 + 顶面交叉延续
  ctx.globalAlpha = 1.0;
  ctx.beginPath();
  ctx.moveTo(rx * 0.5, ry * 0.5);
  ctx.lineTo(rx * 0.5, ry * 0.5 - h);
  ctx.lineTo(rx * 0.5 + lx, ry * 0.5 + ly - h);
  ctx.stroke();

  // 丝带中心柔亮光泽丝线
  ctx.strokeStyle = 'rgba(255, 244, 214, 0.34)';
  ctx.lineWidth = Math.max(0.7, rw * 0.28);
  ctx.beginPath();
  ctx.moveTo(rx * 0.5, ry * 0.5);
  ctx.lineTo(rx * 0.5, ry * 0.5 - h);
  ctx.stroke();

  // 7. 顶面中心立体丝缎蝴蝶结 + 两条垂落小丝尾
  const bowX = (lx + rx) * 0.5;
  const bowY = (ly + ry) * 0.5 - h - 0.8;
  ctx.fillStyle = 'rgba(12, 8, 12, 0.30)';
  ctx.beginPath();
  ctx.ellipse(bowX - rw * 0.2, bowY + 0.8, rw * 2.2, rw * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = ribCol;
  ctx.beginPath();
  ctx.ellipse(bowX - rw * 1.18, bowY - 1.2, rw * 1.32, rw * 0.68, -0.34, 0, Math.PI * 2);
  ctx.ellipse(bowX + rw * 1.18, bowY - 1.2, rw * 1.32, rw * 0.68, 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 246, 222, 0.68)';
  ctx.beginPath();
  ctx.arc(bowX, bowY - 0.8, rw * 0.44, 0, Math.PI * 2);
  ctx.fill();
}

/** 绘制 10 个交替明暗三角形刻面的写实古董香槟金 3D 浮雕树顶星 */
function drawBeveled3DStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  yawRad: number
): void {
  const sqX = Math.max(0.76, Math.cos(yawRad * 0.85));
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(sqX, 1);

  const verts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const ang = -Math.PI * 0.5 + (Math.PI / 5) * i;
    verts.push([Math.cos(ang) * r, Math.sin(ang) * r]);
  }

  for (let i = 0; i < 10; i++) {
    const v0 = verts[i];
    const v1 = verts[(i + 1) % 10];
    // 古董香槟金与深古铜暗面交替，呈现真正金属冲压立体折棱！
    ctx.fillStyle = i % 2 === 0 ? '#fbe39c' : '#a86e18';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(v0[0], v0[1]);
    ctx.lineTo(v1[0], v1[1]);
    ctx.closePath();
    ctx.fill();
  }

  // 精致金属外轮廓微高光
  ctx.strokeStyle = 'rgba(255, 238, 184, 0.72)';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(verts[0][0], verts[0][1]);
  for (let i = 1; i < 10; i++) {
    ctx.lineTo(verts[i][0], verts[i][1]);
  }
  ctx.closePath();
  ctx.stroke();

  // 柔和香槟金中心凸脊高光（不过曝纯白！）
  ctx.fillStyle = '#fff5d4';
  ctx.beginPath();
  ctx.arc(0, 0, outerR * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ============================================================================
// 四、可交互摆放的真 3D 立体圣诞树管理系统（完全向后兼容原有公开 API）
// ============================================================================

/**
 * 真 3D 体积感立体云杉圣诞树系统
 * - 3D 柱面/锥面枝轮投影 + Back-to-Front Painter's Algorithm 深度排序
 * - 鼠标移动驱动真实 3D 视角偏航转动（前枝位移大于树心与后枝，彩带与彩球真实绕入树背遮挡）
 * - 树冠内部暖光次表面散射 + 厚涂立体积雪枕 + 自然融雪树根 + 真透视三面受光 3D 礼盒
 */
export class ChristmasTreeSystem {
  private width = 1280;
  private height = 720;
  private trees: TreeRuntime[] = [];
  private draggingId: string | null = null;
  private dragOffsetX = 0;
  private selectedId: string | null = null;
  private currentWindStrength = 18;
  private lastYawRad = 0;
  private lastPitchRad = 0;

  constructor(width: number, height: number, initial: ChristmasTreeData[] = []) {
    this.resize(width, height);
    this.load(initial);
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
  }

  public load(list: ChristmasTreeData[]): void {
    this.trees = list.slice(0, 6).map((t, idx) => ({
      data: { ...t },
      seed: hashStringSeed(t.id || `tree-${idx}`),
      shakeAngle: 0,
      shakeVel: 0,
      presentBounce: 0,
      windPhase: idx * 2.17 + 0.5,
      gustForce: 0,
      gustTarget: 0.4,
      gustTimer: 1.5 + idx * 0.9,
    }));
    this.selectedId = this.trees[0]?.data.id ?? null;
  }

  public serialize(): ChristmasTreeData[] {
    return this.trees.map((t) => ({ ...t.data }));
  }

  public getTrees(): ChristmasTreeData[] {
    return this.trees.map((t) => t.data);
  }

  public getSelectedTree(): ChristmasTreeData | null {
    const found = this.trees.find((t) => t.data.id === this.selectedId) ?? this.trees[0];
    return found ? found.data : null;
  }

  public setSelectedId(id: string | null): void {
    this.selectedId = id;
  }

  /** 返回最近一帧使用的 3D 视角偏航/俯仰角（供单测与调试验证 3D 立体转动） */
  public get3DViewAngles(): { yawRad: number; pitchRad: number } {
    return { yawRad: this.lastYawRad, pitchRad: this.lastPitchRad };
  }

  /**
   * 采样指定树（或第一棵树）的前向/背向树枝在当前视角下的 3D 投影 X 位移（供单测验证前枝与后枝差异化 3D 转动！）
   */
  public sampleFrontBackParallaxX(yawRad: number, treeWidth = 220): { frontX: number; backX: number; delta: number } {
    const r = treeWidth * 0.38;
    // 正前枝 theta = PI/2，正后枝 theta = -PI/2
    const frontX = r * Math.cos(Math.PI * 0.5 + yawRad);
    const backX = r * Math.cos(-Math.PI * 0.5 + yawRad);
    return { frontX, backX, delta: frontX - backX };
  }

  public addTree(
    xRatio = 0.85,
    scale: TreeScalePreset = 'md',
    template?: Partial<ChristmasTreeData>
  ): ChristmasTreeData {
    if (this.trees.length >= 6) {
      this.trees.shift();
    }
    const id = `tree-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const data: ChristmasTreeData = {
      id,
      xRatio: Math.max(0.08, Math.min(0.92, xRatio)),
      scale,
      lightMode: template?.lightMode ?? 'warm',
      showOrnaments: template?.showOrnaments ?? true,
      showBows: template?.showBows ?? true,
      showCanes: template?.showCanes ?? false,
      showGingerbread: template?.showGingerbread ?? false,
      showBells: template?.showBells ?? true,
      showPresents: template?.showPresents ?? true,
      showStar: template?.showStar ?? true,
    };
    this.trees.push({
      data,
      seed: hashStringSeed(id),
      shakeAngle: 0,
      shakeVel: 0.35,
      presentBounce: 1,
      windPhase: Math.random() * Math.PI * 2,
      gustForce: 0.2,
      gustTarget: 0.5,
      gustTimer: 2,
    });
    this.selectedId = data.id;
    return data;
  }

  public updateTree(id: string, patch: Partial<ChristmasTreeData>): boolean {
    const rt = this.trees.find((t) => t.data.id === id);
    if (!rt) return false;
    Object.assign(rt.data, patch);
    rt.shakeVel = (Math.random() > 0.5 ? 1 : -1) * 0.24;
    return true;
  }

  public removeById(id: string): boolean {
    const idx = this.trees.findIndex((t) => t.data.id === id);
    if (idx < 0) return false;
    this.trees.splice(idx, 1);
    if (this.selectedId === id) {
      this.selectedId = this.trees[0]?.data.id ?? null;
    }
    return true;
  }

  public clearAll(): void {
    this.trees = [];
    this.draggingId = null;
    this.selectedId = null;
  }

  private getGeometry(rt: TreeRuntime, heightmap: SnowHeightmap): { cx: number; baseY: number; w: number; h: number } {
    const baseScale = Math.min(1.18, Math.max(0.74, this.height / 800)) * SCALE_MULT[rt.data.scale];
    const w = 228 * baseScale;
    const h = 330 * baseScale;
    const cx = rt.data.xRatio * this.width;
    // 严格锚定在固定路面地基 getBaseY 上：积雪增厚时由前景覆雪层温柔半埋树底与礼盒，绝不把整棵树顶高或铲雪掉落！
    const groundBaseY = heightmap.getBaseY(cx);
    const safeMaxBaseY = this.height - Math.max(24, heightmap.getBottomInset() + 24);
    const baseY = Math.min(safeMaxBaseY, groundBaseY + 2);
    return { cx, baseY, w, h };
  }

  /** 返回指定圣诞树的屏幕几何包围盒（供单测验证固定地基锚定与悬停高亮） */
  public getTreeGeometry(
    id: string,
    heightmap: SnowHeightmap
  ): { id: string; cx: number; baseY: number; w: number; h: number } | null {
    const rt = this.trees.find((t) => t.data.id === id);
    if (!rt) return null;
    const g = this.getGeometry(rt, heightmap);
    return { id: rt.data.id, ...g };
  }

  /** 返回所有已摆放圣诞树的桌面交互热区（同步给 Windows 宿主确保任意树均可右键删除/点击换灯！） */
  public getInteractiveZones(
    heightmap: SnowHeightmap
  ): Array<{ x: number; y: number; width: number; height: number }> {
    return this.trees.map((rt) => {
      const g = this.getGeometry(rt, heightmap);
      return {
        x: Math.round(g.cx - g.w * 0.48),
        y: Math.round(g.baseY - g.h - 14),
        width: Math.round(g.w * 0.96),
        height: Math.round(g.h + 24),
      };
    });
  }

  /** 返回所有圣诞树梢与枝梢磁吸点供彩灯串挂接 */
  public getSnapPoints(heightmap: SnowHeightmap): SnapPoint[] {
    const snaps: SnapPoint[] = [];
    for (const rt of this.trees) {
      const g = this.getGeometry(rt, heightmap);
      snaps.push(
        { x: g.cx, y: g.baseY - g.h + 12, type: 'tree', label: '圣诞树梢' },
        { x: g.cx - g.w * 0.26, y: g.baseY - g.h * 0.56, type: 'tree', label: '树枝左' },
        { x: g.cx + g.w * 0.26, y: g.baseY - g.h * 0.56, type: 'tree', label: '树枝右' },
        { x: g.cx - g.w * 0.4, y: g.baseY - g.h * 0.28, type: 'tree', label: '下枝左' },
        { x: g.cx + g.w * 0.4, y: g.baseY - g.h * 0.28, type: 'tree', label: '下枝右' }
      );
    }
    return snaps;
  }

  public hitTest(px: number, py: number, heightmap: SnowHeightmap): string | null {
    for (let i = this.trees.length - 1; i >= 0; i--) {
      const rt = this.trees[i];
      const g = this.getGeometry(rt, heightmap);
      const topY = g.baseY - g.h - 14;
      if (py < topY || py > g.baseY + 12) continue;
      const progress = Math.max(0, Math.min(1, (py - topY) / (g.h + 14)));
      const halfW = (0.14 + progress * 0.46) * g.w;
      if (Math.abs(px - g.cx) <= halfW) {
        return rt.data.id;
      }
    }
    return null;
  }

  /**
   * 精准判断碰撞落点 (x, y) 是否命中某棵独立圣诞树的树冠或树身范围（供雪橇礼物盒砸树弹开联动）
   * 绝不移除或修改圣诞树，优先返回距离落点中心最近的匹配树。
   */
  public findTreeAt(
    x: number,
    y: number,
    heightmap: SnowHeightmap,
    radius = 42
  ): { id: string; cx: number; baseY: number; topY: number; radiusX: number } | null {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const safeRadius = Number.isFinite(radius) ? Math.max(0, radius) : 42;
    let best: {
      id: string;
      cx: number;
      baseY: number;
      topY: number;
      radiusX: number;
      distX: number;
    } | null = null;

    for (let i = this.trees.length - 1; i >= 0; i--) {
      const rt = this.trees[i];
      const g = this.getGeometry(rt, heightmap);
      const topY = g.baseY - g.h - 14;
      if (y < topY - safeRadius * 0.5 || y > g.baseY + Math.max(20, safeRadius * 0.6)) {
        continue;
      }
      const progress = Math.max(0, Math.min(1, (y - topY) / Math.max(1, g.h + 14)));
      const crownHalfW = (0.16 + progress * 0.34) * g.w;
      const hitHalfW = crownHalfW + Math.min(safeRadius, 48);
      const distX = Math.abs(x - g.cx);
      if (distX <= hitHalfW) {
        if (!best || distX < best.distX) {
          best = {
            id: rt.data.id,
            cx: g.cx,
            baseY: g.baseY,
            topY,
            radiusX: g.w * 0.46,
            distX,
          };
        }
      }
    }

    if (!best) return null;
    return {
      id: best.id,
      cx: best.cx,
      baseY: best.baseY,
      topY: best.topY,
      radiusX: best.radiusX,
    };
  }

  /**
   * 触发指定圣诞树产生生动可爱的弹性左右晃动与树底礼盒微跳（用于礼物砸中圣诞树：树完好保留绝不消失！）
   * 同步可选触发松针摇曳声，并返回树冠中点坐标供 SceneManager 撒落树冠雪雾粒子。
   */
  public bounceTreeById(
    id: string,
    impulseDir: number,
    heightmap: SnowHeightmap,
    sound?: SoundEngine
  ): { cx: number; midY: number; baseY: number; width: number } | null {
    const rt = this.trees.find((t) => t.data.id === id);
    if (!rt) return null;

    const g = this.getGeometry(rt, heightmap);
    const dir =
      typeof impulseDir === 'number' && Number.isFinite(impulseDir) && impulseDir !== 0
        ? Math.sign(impulseDir)
        : Math.random() > 0.5
          ? 1
          : -1;
    // 注入明显但柔和可控的弹性摇摆冲量 + 树底礼盒齐跳 + 枝叶微阵风抖动
    rt.shakeVel = Math.max(-2.6, Math.min(2.6, rt.shakeVel + dir * 1.55));
    rt.presentBounce = 1;
    rt.gustForce = Math.min(1.35, rt.gustForce + 0.45);

    (sound as (SoundEngine & { playTreeRustle?: (intensity?: number) => void }) | undefined)?.playTreeRustle?.(0.85);

    return {
      cx: g.cx,
      midY: g.baseY - g.h * 0.48,
      baseY: g.baseY,
      width: g.w,
    };
  }

  /** 返回指定圣诞树实时弹性摇晃状态（供单测验证砸树后树完好保留并触发晃动） */
  public getTreeShakeState(
    id: string
  ): { shakeAngle: number; shakeVel: number; presentBounce: number } | null {
    const rt = this.trees.find((t) => t.data.id === id);
    if (!rt) return null;
    return {
      shakeAngle: rt.shakeAngle,
      shakeVel: rt.shakeVel,
      presentBounce: rt.presentBounce,
    };
  }

  public tryPointerDown(px: number, py: number, heightmap: SnowHeightmap): boolean {
    const id = this.hitTest(px, py, heightmap);
    if (!id) return false;
    const rt = this.trees.find((t) => t.data.id === id);
    if (!rt) return false;
    this.draggingId = id;
    this.selectedId = id;
    this.dragOffsetX = px - rt.data.xRatio * this.width;
    return true;
  }

  public tryPointerMove(px: number): boolean {
    if (!this.draggingId) return false;
    const rt = this.trees.find((t) => t.data.id === this.draggingId);
    if (!rt) return false;
    rt.data.xRatio = Math.max(0.06, Math.min(0.94, (px - this.dragOffsetX) / this.width));
    return true;
  }

  public tryPointerUp(): boolean {
    if (!this.draggingId) return false;
    this.draggingId = null;
    return true;
  }

  public isDragging(): boolean {
    return this.draggingId !== null;
  }

  /** 获取指定圣诞树当前横向归一化位置（供右键「拖拽移动」记录原始坐标） */
  public getTreeXRatio(id: string): number | null {
    const rt = this.trees.find((t) => t.data.id === id);
    return rt ? rt.data.xRatio : null;
  }

  /** 按屏幕 X 坐标实时移动指定圣诞树（自动贴合固定路面地基） */
  public setTreePositionByScreenX(id: string, px: number): boolean {
    const rt = this.trees.find((t) => t.data.id === id);
    if (!rt) return false;
    rt.data.xRatio = Math.max(0.06, Math.min(0.94, px / Math.max(1, this.width)));
    this.selectedId = id;
    return true;
  }

  /** 取消拖拽时无损还原圣诞树原始位置 */
  public restoreTreeXRatio(id: string, xRatio: number): boolean {
    const rt = this.trees.find((t) => t.data.id === id);
    if (!rt) return false;
    rt.data.xRatio = Math.max(0.06, Math.min(0.94, xRatio));
    return true;
  }

  /** 日常点击圣诞树：阵风弹性抖落树梢雪粉 + 循环切换彩灯模式 */
  public tryAmbientClick(
    px: number,
    py: number,
    heightmap: SnowHeightmap,
    sound: SoundEngine,
    onSnowBurst?: (x: number, y: number) => void
  ): boolean {
    const id = this.hitTest(px, py, heightmap);
    if (!id) return false;
    const rt = this.trees.find((t) => t.data.id === id);
    if (!rt) return false;

    const g = this.getGeometry(rt, heightmap);
    const nextIdx = (TREE_MODES.indexOf(rt.data.lightMode) + 1) % TREE_MODES.length;
    rt.data.lightMode = TREE_MODES[nextIdx];
    rt.shakeVel = (Math.random() > 0.5 ? 1 : -1) * 1.15;
    rt.presentBounce = 1;
    this.selectedId = id;

    sound.playBell(0.75, 1.12);
    onSnowBurst?.(g.cx, g.baseY - g.h * 0.56);
    return true;
  }

  public update(dt: number, windStrength = 18): void {
    this.currentWindStrength = windStrength;
    for (const rt of this.trees) {
      const acc = -32 * rt.shakeAngle - 3.6 * rt.shakeVel;
      rt.shakeVel += acc * dt;
      rt.shakeAngle += rt.shakeVel * dt;

      rt.gustTimer -= dt;
      if (rt.gustTimer <= 0) {
        rt.gustTimer = 2.2 + Math.random() * 3.8;
        rt.gustTarget = 0.25 + Math.random() * 1.05;
      }
      rt.gustForce += (rt.gustTarget - rt.gustForce) * Math.min(1, dt * 1.4);

      if (rt.presentBounce > 0) {
        rt.presentBounce = Math.max(0, rt.presentBounce - dt * 2.6);
      }
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    heightmap: SnowHeightmap,
    editMode: boolean,
    parallaxNormX?: number,
    parallaxNormY?: number
  ): void {
    const shared = getSharedSceneParallax();
    const lighting = getSharedSceneLighting();
    const normX = parallaxNormX ?? shared.normX;
    const normY = parallaxNormY ?? shared.normY;
    this.lastYawRad = Math.max(-0.28, Math.min(0.28, normX * 0.24));
    this.lastPitchRad = Math.max(-0.12, Math.min(0.12, normY * 0.08));

    for (const rt of this.trees) {
      const g = this.getGeometry(rt, heightmap);
      // 根据树所在的屏幕横向位置附加极轻微自然透视偏航差，让左右不同位置的树都具独特立体视角！
      const posYawBias = (rt.data.xRatio - 0.5) * 0.10;
      renderVolumetric3DChristmasTree(ctx, {
        cx: g.cx,
        baseY: g.baseY,
        w: g.w,
        h: g.h,
        seed: rt.seed,
        timeSec,
        windStrength: this.currentWindStrength,
        windPhase: rt.windPhase,
        gustForce: rt.gustForce,
        shakeAngle: rt.shakeAngle,
        yawRad: this.lastYawRad + posYawBias,
        pitchRad: this.lastPitchRad,
        lightMode: rt.data.lightMode,
        showOrnaments: rt.data.showOrnaments,
        showBows: rt.data.showBows,
        showCanes: rt.data.showCanes,
        showGingerbread: rt.data.showGingerbread,
        showBells: rt.data.showBells,
        showPresents: rt.data.showPresents,
        showStar: rt.data.showStar,
        presentBounce: rt.presentBounce,
        isHero: false,
        groundYAt: (x) => Math.min(g.baseY + 2, heightmap.getBaseY(x) + 2),
        snowTint:
          lighting.mode === 'photoreal-warm-town'
            ? {
                highlight: 'rgba(255, 242, 222, 0.94)',
                mid: 'rgba(226, 214, 210, 0.65)',
                shadow: 'rgba(92, 92, 122, 0.72)',
              }
            : undefined,
      });

      if (editMode && rt.data.id === this.selectedId) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 218, 128, 0.82)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.roundRect(g.cx - g.w * 0.54, g.baseY - g.h - 10, g.w * 1.08, g.h + 18, 14);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }
  }
}
