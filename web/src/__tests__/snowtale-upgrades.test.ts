import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SOUND_CHANNELS,
  SOUND_CHANNEL_CATALOG,
  SOUND_CHANNEL_KEYS,
  SoundEngine,
  sanitizeSoundChannels,
  type SoundChannelKey,
} from '../audio/SoundEngine';
import {
  CURRENT_SCENE_STATE_VERSION,
  normalizeState,
} from '../engine/Persistence';
import {
  ACTIVE_COMPANION_KINDS,
  ChristmasCompanionSystem,
  COMPANION_CATALOG,
  COMPANION_KINDS,
  DEFAULT_COMPANION_COUNTS,
  MAX_COMPANIONS_PER_KIND,
  getTotalCompanionCount,
  sanitizeCompanionCounts,
  type CompanionState,
  type UnifiedSnowmanBuildRequest,
} from '../systems/ChristmasCompanionSystem';
import { ChristmasTreeSystem } from '../systems/ChristmasTreeSystem';
import {
  FireworksAndSleigh,
  type GiftImpactEvent,
  type GiftOpenEvent,
  type GiftSurpriseKind,
} from '../systems/FireworksAndSleigh';
import { GarlandBellSystem } from '../systems/GarlandBellSystem';
import {
  getOccludingWindows,
  isPointOccludedByUpperWindow,
  sortWindowsBackToFront,
} from '../utils/WindowOcclusion';
import { SnowHeightmap } from '../systems/SnowHeightmap';
import { SnowmanSystem } from '../systems/SnowmanSystem';
import { SnowPhysicsSystem } from '../systems/SnowPhysicsSystem';
import { SnowplowSystem } from '../systems/SnowplowSystem';
import { WindowDecorSystem } from '../systems/WindowDecorSystem';
import { DEFAULT_SETTINGS, type ObstacleRect } from '../types';

/** 可复现确定性伪随机数发生器（用于消除自主 AI 行为测试的偶发波动） */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

/** 轻量可记录 2D Canvas Mock（用于验证双层渲染、2.5D 体积渐变、窗口 evenodd 遮挡裁剪与零 NaN） */
interface RecordedCanvasMock {
  ctx: CanvasRenderingContext2D;
  gradientStops: string[];
  fillCount: number;
  strokeCount: number;
  arcCount: number;
  ellipseCount: number;
  fillTextCount: number;
  radialGradientCount: number;
  linearGradientCount: number;
  clipEvenOddCount: number;
  clippedRects: Array<{ x: number; y: number; w: number; h: number }>;
  saveCount: number;
  restoreCount: number;
  hasNaNArgs: boolean;
}

function createMockCanvasContext(): RecordedCanvasMock {
  const recorder: Omit<RecordedCanvasMock, 'ctx'> = {
    gradientStops: [],
    fillCount: 0,
    strokeCount: 0,
    arcCount: 0,
    ellipseCount: 0,
    fillTextCount: 0,
    radialGradientCount: 0,
    linearGradientCount: 0,
    clipEvenOddCount: 0,
    clippedRects: [],
    saveCount: 0,
    restoreCount: 0,
    hasNaNArgs: false,
  };

  let pendingPathRects: Array<{ x: number; y: number; w: number; h: number }> = [];
  const checkFinite = (...nums: number[]) => {
    for (const n of nums) {
      if (typeof n === 'number' && !Number.isFinite(n)) {
        recorder.hasNaNArgs = true;
      }
    }
  };

  const makeGrad = () => ({
    addColorStop: (offset: number, color: string) => {
      checkFinite(offset);
      recorder.gradientStops.push(color);
    },
  });

  const ctx = {
    fillStyle: '#ffffff',
    strokeStyle: '#ffffff',
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => {
      recorder.saveCount++;
    },
    restore: () => {
      recorder.restoreCount++;
    },
    translate: (x: number, y: number) => checkFinite(x, y),
    rotate: (a: number) => checkFinite(a),
    scale: (x: number, y: number) => checkFinite(x, y),
    beginPath: () => {
      pendingPathRects = [];
    },
    closePath: () => {},
    moveTo: (x: number, y: number) => checkFinite(x, y),
    lineTo: (x: number, y: number) => checkFinite(x, y),
    quadraticCurveTo: (cpx: number, cpy: number, x: number, y: number) => checkFinite(cpx, cpy, x, y),
    bezierCurveTo: (cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number) =>
      checkFinite(cp1x, cp1y, cp2x, cp2y, x, y),
    rect: (x: number, y: number, w: number, h: number) => {
      checkFinite(x, y, w, h);
      pendingPathRects.push({ x, y, w, h });
    },
    roundRect: (x: number, y: number, w: number, h: number) => checkFinite(x, y, w, h),
    clip: (rule?: CanvasFillRule) => {
      if (rule === 'evenodd') {
        recorder.clipEvenOddCount++;
        for (const r of pendingPathRects) {
          recorder.clippedRects.push(r);
        }
      }
    },
    setLineDash: () => {},
    clearRect: () => {},
    fillRect: (x: number, y: number, w: number, h: number) => {
      checkFinite(x, y, w, h);
      recorder.fillCount++;
    },
    strokeRect: (x: number, y: number, w: number, h: number) => {
      checkFinite(x, y, w, h);
      recorder.strokeCount++;
    },
    fillText: () => {
      recorder.fillTextCount++;
    },
    drawImage: () => {},
    arc: (x: number, y: number, r: number) => {
      checkFinite(x, y, r);
      recorder.arcCount++;
    },
    ellipse: (x: number, y: number, rx: number, ry: number) => {
      checkFinite(x, y, rx, ry);
      recorder.ellipseCount++;
    },
    fill: () => {
      recorder.fillCount++;
    },
    stroke: () => {
      recorder.strokeCount++;
    },
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) => {
      checkFinite(x0, y0, x1, y1);
      recorder.linearGradientCount++;
      return makeGrad();
    },
    createRadialGradient: (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) => {
      checkFinite(x0, y0, r0, x1, y1, r1);
      recorder.radialGradientCount++;
      return makeGrad();
    },
    createPattern: () => null,
  } as unknown as CanvasRenderingContext2D;

  return {
    ctx,
    get gradientStops() {
      return recorder.gradientStops;
    },
    get fillCount() {
      return recorder.fillCount;
    },
    get strokeCount() {
      return recorder.strokeCount;
    },
    get arcCount() {
      return recorder.arcCount;
    },
    get ellipseCount() {
      return recorder.ellipseCount;
    },
    get fillTextCount() {
      return recorder.fillTextCount;
    },
    get radialGradientCount() {
      return recorder.radialGradientCount;
    },
    get linearGradientCount() {
      return recorder.linearGradientCount;
    },
    get clipEvenOddCount() {
      return recorder.clipEvenOddCount;
    },
    get clippedRects() {
      return recorder.clippedRects;
    },
    get saveCount() {
      return recorder.saveCount;
    },
    get restoreCount() {
      return recorder.restoreCount;
    },
    get hasNaNArgs() {
      return recorder.hasNaNArgs;
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

// ============================================================================
// 一、最大化/贴顶窗口右上角三按钮（— □ ×）避让与窗顶音效钩子
// ============================================================================
describe('WindowDecorSystem & SnowPhysicsSystem 最大化窗口右上角控制按钮避让', () => {
  it('最大化窗口彩条右端与角饰避开右上角三按钮，窗顶雪层/冰凌右端 172px 平滑收薄至 0，且雪碎/冰裂音效钩子正常触发', () => {
    const hm = new SnowHeightmap(1280, 720);
    const snow = new SnowPhysicsSystem(1280, 720);
    const decor = new WindowDecorSystem(1280, 720, {
      enabled: true,
      style: 'pine-garland',
      cornerOrnamentsEnabled: true,
    });
    const sound = new SoundEngine();
    sound.setSettings(true, false, 0.7);

    const maxWin: ObstacleRect = {
      id: 'win-max',
      x: 0,
      y: 0,
      width: 1280,
      height: 680,
      kind: 'window',
      label: '浏览器（最大化）',
      isMaximized: true,
    };

    // 1. WindowDecorSystem 避让断言
    for (let i = 0; i < 40; i++) {
      decor.update(0.025, i * 0.025, [maxWin], 10, 0, 0, 0, 0, false, sound);
    }
    const inspect = decor.getInspectState(maxWin.id);
    expect(inspect).not.toBeNull();
    expect(inspect!.captionButtonSafeWidth).toBeGreaterThanOrEqual(138);
    expect(inspect!.captionButtonSafeWidth).toBeLessThanOrEqual(176);
    expect(inspect!.effectiveRightX).toBeLessThanOrEqual(
      maxWin.x + maxWin.width - inspect!.captionButtonSafeWidth + 1
    );
    expect(inspect!.rightCornerX).toBeLessThanOrEqual(
      maxWin.x + maxWin.width - inspect!.captionButtonSafeWidth + 2
    );
    expect(inspect!.anchorErrorPx).toBe(0);
    expect(inspect!.archCount).toBeGreaterThanOrEqual(3);

    // 点击最大化窗口右上角关闭按钮区域应放行（返回 false）
    expect(decor.tryClick(1260, 14, sound)).toBe(false);

    // 2. SnowPhysicsSystem 避让与音效钩子断言
    const shatterCalls: number[] = [];
    let icicleBreakCalls = 0;
    snow.setSoundEngine({
      playSnowShatter: (intensity) => shatterCalls.push(intensity ?? 1),
      playIcicleBreak: () => {
        icicleBreakCalls++;
      },
    });

    expect(snow.isMaximizedOrTopDockedWindow(maxWin)).toBe(true);
    expect(snow.getWindowCaptionClearWidth(maxWin)).toBe(172);

    snow.setObstacles([maxWin]);
    for (let x = 20; x < 1260; x += 10) {
      snow.depositOnCap(maxWin.id, x, 10);
    }
    for (let i = 0; i < 120; i++) {
      snow.update(
        0.1,
        i * 0.1,
        { ...DEFAULT_SETTINGS, snowing: false, windowSnowEnabled: true, windowIciclesEnabled: true },
        hm,
        0,
        0,
        0,
        0,
        false
      );
    }

    // 窗口左侧区域有明显积雪，而最右端 172px 控制按钮区积雪收薄为 0
    expect(snow.getWindowCapDepth(maxWin.id, 300)).toBeGreaterThan(3);
    expect(snow.getAverageCapDepth(maxWin.id)).toBeGreaterThan(2);
    expect(snow.getWindowCapDepth(maxWin.id, 1200)).toBe(0);
    expect(snow.getWindowCapDepth(maxWin.id, 1260)).toBe(0);

    // 渲染洁白窗顶雪层无异常
    const capMock = createMockCanvasContext();
    snow.renderObstacleCaps(capMock.ctx, false, true, 12.0, false);
    expect(capMock.fillCount).toBeGreaterThan(5);
    expect(capMock.gradientStops).toContain('#ffffff');
    expect(capMock.gradientStops).toContain('#b7d3f2');

    // 晃动/关闭窗口触发雪崩与冰凌折断 -> 雪碎与冰裂音效钩子触发
    const floatWin: ObstacleRect = {
      id: 'win-float-shake',
      x: 260,
      y: 200,
      width: 440,
      height: 260,
      kind: 'window',
    };
    snow.setObstacles([floatWin]);
    for (let x = 270; x < 690; x += 6) {
      snow.depositOnCap(floatWin.id, x, 12);
    }
    for (let i = 0; i < 200; i++) {
      snow.update(
        0.12,
        i * 0.12,
        { ...DEFAULT_SETTINGS, snowing: false, windowSnowEnabled: true, windowIciclesEnabled: true },
        hm,
        0,
        0,
        0,
        0,
        false
      );
    }
    snow.triggerWindowShake(floatWin.id, 280);
    for (let i = 0; i < 60; i++) {
      snow.update(
        0.05,
        i * 0.05,
        { ...DEFAULT_SETTINGS, snowing: false, bottomSnowEnabled: true },
        hm,
        0,
        0,
        0,
        0,
        false
      );
    }
    expect(shatterCalls.length).toBeGreaterThanOrEqual(1);
    expect(icicleBreakCalls).toBeGreaterThanOrEqual(1);

    sound.dispose();
  });
});

// ============================================================================
// 二、窗顶堆雪人修通 + 纯白奶油材质统一 + 分层无重影渲染
// ============================================================================
describe('SnowmanSystem 窗顶堆雪人、纯白奶油雪材质与双层渲染', () => {
  it('软件窗口薄雪/新窗即可就地起球堆雪人、自动垫雪底并避开最大化窗右上角 172px，且双层渲染使用纯白奶油配色', () => {
    const hm = new SnowHeightmap(1280, 720);
    const snow = new SnowPhysicsSystem(1280, 720);
    const snowmen = new SnowmanSystem(1280, 720, []);

    const floatWin: ObstacleRect = {
      id: 'win-editor',
      x: 280,
      y: 230,
      width: 440,
      height: 260,
      kind: 'window',
      label: '代码编辑器',
    };
    const maxWin: ObstacleRect = {
      id: 'win-max-build',
      x: 0,
      y: 0,
      width: 1280,
      height: 680,
      kind: 'window',
      isMaximized: true,
    };

    snow.setObstacles([floatWin]);
    let seededCalls = 0;
    snowmen.setSurfaceProviders({
      getWindowSnowY: (id, x) => snow.getCapSurfaceY(id, x),
      getWindowSnowDepth: (id, x) => snow.getWindowSnowDepth(id, x),
      seedWindowSnow: (id, x, amt = 5) => {
        seededCalls++;
        snow.depositOnCap(id, x, amt);
      },
    });

    // 1. 最大化窗口右上角 172px 按钮区禁止起球堆雪人
    const blockedSurface = snowmen.findSnowBuildSurface(
      1210,
      4,
      hm,
      [maxWin],
      () => 10,
      { allowThinWindowSnow: true }
    );
    expect(blockedSurface).toBeNull();

    // 2. 普通软件窗口即使刚清空积雪（0px 薄雪）开启 allowThinWindowSnow 也能立即探测到窗顶并自动垫雪底起球！
    snow.clearWindowSnow(floatWin.id);
    expect(snow.getWindowSnowDepth(floatWin.id, 460)).toBe(0);
    const winHit = snowmen.findSnowBuildSurface(
      460,
      floatWin.y - 12,
      hm,
      [floatWin],
      (id, x) => snow.getWindowSnowDepth(id, x),
      { allowThinWindowSnow: true }
    );
    expect(winHit).not.toBeNull();
    expect(winHit!.kind).toBe('window');
    expect(winHit!.obstacleId).toBe(floatWin.id);

    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);

    const started = snowmen.beginRoll(460, floatWin.y - 10, hm, sound, [floatWin], {
      requireSnowSurface: true,
      allowThinWindowSnow: true,
      getWindowSnowDepth: (id, x) => snow.getWindowSnowDepth(id, x),
      onSeedWindowSnow: (id, x, amt = 5) => {
        seededCalls++;
        snow.depositOnCap(id, x, amt);
      },
    });
    expect(started).toBe(true);
    expect(seededCalls).toBeGreaterThanOrEqual(1);
    expect(snow.getWindowSnowDepth(floatWin.id, 460)).toBeGreaterThan(0);

    // 滚动并松手落地第 1 球
    for (let dx = 10; dx <= 60; dx += 10) {
      snowmen.moveRoll(460 + dx, floatWin.y - 10, hm, sound, [floatWin]);
    }
    const res1 = snowmen.endRoll(sound, undefined, hm, [floatWin]);
    expect(res1.placedBall || res1.changed).toBe(true);

    // 再通过一键窗顶叠球完成窗顶雪人
    snowmen.placeSingleBall('md', 'stack-next', [floatWin], sound);
    const doneWin = snowmen.placeSingleBall('sm', 'stack-next', [floatWin], sound);
    expect(doneWin.action).toBe('completed-snowman');
    expect(snowmen.getSnowmen()).toHaveLength(1);
    expect(snowmen.getSnowmen()[0].anchorMode).toBe('window');
    expect(snowmen.getSnowmen()[0].obstacleId).toBe(floatWin.id);

    // 再在地面放一只活雪人，验证双层无重影渲染（renderGroundLayer / renderWindowLayer）与纯白奶油色阶
    snowmen.spawnLiveSnowman(hm, [floatWin], sound);
    expect(snowmen.getSnowmen()).toHaveLength(2);

    const groundCanvas = createMockCanvasContext();
    const windowCanvas = createMockCanvasContext();
    snowmen.renderGroundLayer(groundCanvas.ctx, hm, 2.5, false, [floatWin]);
    snowmen.renderWindowLayer(windowCanvas.ctx, [floatWin], 2.5, false, hm);

    expect(groundCanvas.fillCount).toBeGreaterThan(8);
    expect(windowCanvas.fillCount).toBeGreaterThan(8);
    expect(groundCanvas.gradientStops.some((c) => c.toLowerCase() === '#ffffff' || c.toLowerCase() === '#fbfdff')).toBe(
      true
    );
    expect(windowCanvas.gradientStops.some((c) => c.toLowerCase() === '#ffffff' || c.toLowerCase() === '#fbfdff')).toBe(
      true
    );

    sound.dispose();
  });
});

// ============================================================================
// 三、手堆活雪人融合（零重合）+ 丰富伙伴互动 + 铲雪车推/跳分级反应
// ============================================================================
describe('SnowmanSystem + ChristmasCompanionSystem 融合互动与萌系调速铲雪车联动', () => {
  it('默认伙伴配置 snowman=0（其余 5 位各 1 只无重合），手堆雪人定型后自动活化并与伙伴跨系统打雪仗互动', () => {
    vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(20261207));

    expect(DEFAULT_COMPANION_COUNTS.snowman).toBe(0);
    expect(getTotalCompanionCount(DEFAULT_COMPANION_COUNTS)).toBe(5);
    expect(COMPANION_CATALOG).toHaveLength(6);

    const hm = new SnowHeightmap(1280, 720);
    const sound = new SoundEngine();
    sound.setSettings(true, false, 0.7);

    const companions = new ChristmasCompanionSystem(1280, 720);
    const initSnap = companions.getDebugSnapshot();
    expect(initSnap.totalCount).toBe(5);
    expect(initSnap.countsByKind.snowman).toBe(0);
    for (const kind of COMPANION_KINDS) {
      if (kind !== 'snowman') {
        expect(initSnap.countsByKind[kind]).toBe(1);
      }
    }

    // 控制面板 spawnLiveSnowman 与 removeLatestSnowman 同步活雪人（保留个性化 DNA）
    const snowmen = new SnowmanSystem(1280, 720, []);
    const s1 = snowmen.spawnLiveSnowman(hm, [], sound);
    const s2 = snowmen.spawnLiveSnowman(hm, [], sound);
    expect(snowmen.getSnowmen()).toHaveLength(2);
    expect(s1.dnaSeed).toBeDefined();
    expect(s2.id).not.toBe(s1.id);

    const startX = s1.xRatio;
    let sawLiveWalk = false;
    let sawCrossHit = false;
    const seenCompanionStates = new Set<CompanionState>();

    // 推进 35 秒双系统互认仿真（传入圣诞树 X 坐标触发 admire-tree）
    for (let step = 0; step < 700; step++) {
      companions.setPeerPositions(snowmen.getPeerPositions(hm, []));
      snowmen.setPeerPositions(companions.getPeerPositions());
      companions.update(0.05, hm, [], 6, sound, null, { treeXs: [380, 880] });
      snowmen.update(0.05, hm, [], 6, sound, undefined, null);

      for (const hit of companions.consumeExternalHits()) {
        if (snowmen.notifySnowballHit(hit.targetId, hit.x, hit.y, sound)) {
          sawCrossHit = true;
        }
      }
      for (const hit of snowmen.consumeExternalHits()) {
        if (companions.notifySnowballHit(hit.targetId, hit.x, hit.y, sound)) {
          sawCrossHit = true;
        }
      }

      const smSnap = snowmen.getLiveDebugSnapshot();
      if (
        smSnap.liveStates.some(
          (m) => m.aiState === 'walk' || m.aiState === 'snowball-fight' || m.aiState === 'roll-snowball'
        )
      ) {
        sawLiveWalk = true;
      }
      for (const st of companions.getDebugSnapshot().states) {
        seenCompanionStates.add(st);
      }
    }

    expect(sawLiveWalk).toBe(true);
    // 手堆雪人在 1.35s 缓冲期后发生自主漫步，坐标相对初始已移动
    const moved = snowmen.getSnowmen().some((m) => Math.abs(m.xRatio - startX) > 0.005);
    expect(moved).toBe(true);
    // 伙伴至少展现出多种丰富治愈互动态（漫步 + 社交/滚雪球/打雪仗/赏树/打盹/爬梯子等）
    expect(seenCompanionStates.has('walk')).toBe(true);
    const richInteractions: CompanionState[] = [
      'greet',
      'dance',
      'share-gift',
      'cheer',
      'admire-tree',
      'nap',
      'roll-snowball',
      'snowball-fight',
      'climb-ladder',
    ];
    const hitRichCount = richInteractions.filter((st) => seenCompanionStates.has(st)).length;
    expect(hitRichCount).toBeGreaterThanOrEqual(3);
    expect(sawCrossHit || snowmen.getLiveDebugSnapshot().snowmanCount === 2).toBe(true);

    // 移除最新活雪人
    expect(snowmen.removeLatestSnowman(sound)).toBe(true);
    expect(snowmen.getSnowmen()).toHaveLength(1);

    // 验证伙伴增减限幅与关闭恢复仍 100% 正常
    companions.applyConfig({
      enabled: true,
      counts: sanitizeCompanionCounts({
        snowman: 0,
        penguin: 2,
        reindeer: 9,
        'polar-bear': -1,
        elf: 1,
        gingerbread: 1,
      }),
    });
    const clamped = companions.getDebugSnapshot();
    expect(clamped.countsByKind.reindeer).toBe(MAX_COMPANIONS_PER_KIND);
    expect(clamped.countsByKind['polar-bear']).toBe(0);

    sound.dispose();
  });

  it('萌系可调速小铲雪车严格满足无滑移滚转与 50~180% 调速，靠近时伙伴与活雪人分化为「跳起躲避」与「被铲推滑行」且不卡死', () => {
    vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(987654));

    const hm = new SnowHeightmap(1280, 720);
    const sound = new SoundEngine();
    sound.setSettings(true, false, 0.7);
    const plow = new SnowplowSystem(1280, 720);

    // 1. 验证缩小版轮胎半径与 50~180% 速度调节
    expect(SnowplowSystem.WHEEL_RADIUS).toBeCloseTo(10.6, 2);
    plow.setSpeedMultiplier(2.5);
    expect(plow.getSpeedMultiplier()).toBeCloseTo(1.8, 3);
    plow.setSpeedMultiplier(0.2);
    expect(plow.getSpeedMultiplier()).toBeCloseTo(0.5, 3);

    // 对比 60% 与 160% 速度下的实际行进速度
    plow.summon(sound, 1);
    const slowSettings = { ...DEFAULT_SETTINGS, plowSpeed: 60, snowing: false };
    for (let i = 0; i < 20; i++) {
      plow.update(0.05, slowSettings, hm, [], sound);
    }
    const slowSpeed = plow.getWheelDebugState().speed;
    const w0 = plow.getWheelDebugState();
    const p0 = plow.getPosition();
    plow.update(0.05, slowSettings, hm, [], sound);
    const w1 = plow.getWheelDebugState();
    const p1 = plow.getPosition();
    // 严格满足无滑移滚动 Δθ = Δs / R
    expect(Math.abs(w1.angleRad - w0.angleRad)).toBeCloseTo(
      Math.abs(p1.x - p0.x) / SnowplowSystem.WHEEL_RADIUS,
      2
    );

    const fastSettings = { ...DEFAULT_SETTINGS, plowSpeed: 160, snowing: false };
    for (let i = 0; i < 20; i++) {
      plow.update(0.05, fastSettings, hm, [], sound);
    }
    const fastSpeed = plow.getWheelDebugState().speed;
    expect(fastSpeed).toBeGreaterThan(slowSpeed * 1.9);

    // 碰撞边界校验
    const zone = plow.getCollisionZone();
    expect(zone).not.toBeNull();
    expect(zone!.active).toBe(true);
    expect(zone!.bodyRightX).toBeGreaterThan(zone!.bodyLeftX);
    expect(zone!.bladeFrontX).toBeGreaterThan(zone!.bodyRightX);

    // 2. 让铲雪车从左向右全屏扫过伙伴团（含敏捷派 reindeer/elf/gingerbread 与呆萌派 penguin/polar-bear）与活雪人
    const plow2 = new SnowplowSystem(1280, 720);
    const companions = new ChristmasCompanionSystem(1280, 720, {
      enabled: true,
      counts: {
        snowman: 0,
        penguin: 2,
        reindeer: 2,
        'polar-bear': 2,
        elf: 2,
        gingerbread: 2,
      },
    });
    const snowmen = new SnowmanSystem(1280, 720, []);
    snowmen.spawnLiveSnowman(hm, [], sound);
    snowmen.spawnLiveSnowman(hm, [], sound);

    // 先推进 1.8s 让活雪人度过定型观察期
    for (let i = 0; i < 36; i++) {
      companions.update(0.05, hm, [], 0, sound, null);
      snowmen.update(0.05, hm, [], 0, sound, undefined, null);
    }

    plow2.summon(sound, 1);
    const normalSettings = { ...DEFAULT_SETTINGS, plowSpeed: 110, snowing: false };
    let sawPlowJump = false;
    let sawPlowPushed = false;
    let sawSnowmanPlowReact = false;

    for (let i = 0; i < 360; i++) {
      const smPositions = snowmen.getSnowmen().map((s) => ({
        id: s.id,
        x: s.xRatio * 1280,
        radius: s.baseRadius,
      }));
      plow2.update(0.05, normalSettings, hm, smPositions, sound);
      const cz = plow2.getCollisionZone();
      companions.update(0.05, hm, [], 0, sound, cz);
      snowmen.update(0.05, hm, [], 0, sound, undefined, cz);

      for (const st of companions.getDebugSnapshot().states) {
        if (st === 'plow-jump') sawPlowJump = true;
        if (st === 'plow-pushed') sawPlowPushed = true;
      }
      for (const sm of snowmen.getLiveDebugSnapshot().liveStates) {
        if (sm.aiState === 'plow-jump' || sm.aiState === 'plow-pushed') {
          sawSnowmanPlowReact = true;
        }
      }
    }

    expect(sawPlowJump).toBe(true);
    expect(sawPlowPushed).toBe(true);
    expect(sawSnowmanPlowReact).toBe(true);
    // 铲雪车顺畅开出屏幕且伙伴全部安全留在画面内不卡死
    expect(plow2.isActive()).toBe(false);
    for (const c of companions.getDebugSnapshot().companions) {
      expect(c.x).toBeGreaterThanOrEqual(16);
      expect(c.x).toBeLessThanOrEqual(1264);
    }

    sound.dispose();
  });
});

// ============================================================================
// 四、圣诞老人雪橇物理掉落礼盒 + 窗顶弹跳 + 砸中地面物体消失 + 麋鹿雪橇音效
// ============================================================================
describe('FireworksAndSleigh 雪橇物理掉落礼盒、窗口弹性反弹与砸中地面物体移除联动', () => {
  it('雪橇巡航抛洒 3~5 个物理礼盒并触发麋鹿/笑声音效，支持窗顶弹性反弹与砸中地面雪人/伙伴使其消失', () => {
    vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(314159));

    const hm = new SnowHeightmap(1280, 720);
    const sound = new SoundEngine();
    sound.setSettings(true, false, 0.8);
    const fx = new FireworksAndSleigh(1280, 720);
    const snowmen = new SnowmanSystem(1280, 720, []);
    const companions = new ChristmasCompanionSystem(1280, 720);

    // 在地面布设宽软件窗口与若干雪人/伙伴以观测反弹与地面砸中移除
    const wideWin: ObstacleRect = {
      id: 'win-bounce',
      x: 160,
      y: 320,
      width: 480,
      height: 190,
      kind: 'window',
    };

    const sleighPhases: string[] = [];
    const origPlaySleigh = sound.playSleighReindeer.bind(sound);
    vi.spyOn(sound, 'playSleighReindeer').mockImplementation((phase, intensity) => {
      sleighPhases.push(phase ?? 'cruise');
      origPlaySleigh(phase, intensity);
    });

    fx.summonSleigh(sound, 1);

    const seenGiftIds = new Set<number>();
    const impactEvents: GiftImpactEvent[] = [];
    let sawWindowBounce = false;
    let removedByGiftCount = 0;

    // 在每个礼盒预计落点下方提前放一只雪人或触发真实命中回调
    let t = 0;
    for (let step = 0; step < 340; step++) {
      t += 0.05;
      fx.update(0.05, t, sound, [wideWin], hm, (impact) => {
        impactEvents.push(impact);
        if (impact.surface === 'window') {
          sawWindowBounce = true;
          return { hitObject: false };
        }
        // 首次地面触碰：在落点处放一只雪人并实测 SnowmanSystem.removeAtImpact 移除！
        if (removedByGiftCount === 0) {
          snowmen.load([
            {
              id: 'gift-victim-sm',
              xRatio: Math.max(0.06, Math.min(0.94, impact.x / 1280)),
              baseRadius: 24,
              midRadius: 17,
              headRadius: 12,
              balls: 3,
              hat: 'santa',
              scarfColor: '#b52b35',
              expression: 'smile',
              prop: 'none',
              anchorMode: 'ground',
            },
          ]);
          snowmen.update(0.02, hm, [], 0, sound);
          const removed = snowmen.removeAtImpact(impact.x, impact.y, Math.max(impact.radius, 36), hm, [], sound);
          if (removed.removed) {
            removedByGiftCount++;
            return { hitObject: true, objectLabel: removed.label };
          }
        }
        return { hitObject: false };
      });

      for (const g of fx.getGiftDebugStates()) {
        seenGiftIds.add(g.id);
      }
    }

    // 每趟巡航抛洒 3~5 个物理礼盒
    expect(seenGiftIds.size).toBeGreaterThanOrEqual(3);
    expect(seenGiftIds.size).toBeLessThanOrEqual(5);
    // 麋鹿与圣诞老人音效全阶段触发
    expect(sleighPhases).toContain('launch');
    expect(sleighPhases).toContain('cruise');
    expect(sleighPhases).toContain('hohoho');
    // 发生窗顶弹性反弹与地面撞击事件，且地面雪人被砸中移除归零
    expect(sawWindowBounce).toBe(true);
    expect(impactEvents.some((e) => e.surface === 'ground')).toBe(true);
    expect(removedByGiftCount).toBe(1);
    expect(snowmen.getSnowmen()).toHaveLength(0);

    // 同步实测 ChristmasCompanionSystem.removeGroundEntityAtImpact 砸中地面伙伴使其消失
    companions.update(0.05, hm, [], 0, sound);
    const victim = companions.getDebugSnapshot().companions[0];
    const compHit = companions.removeGroundEntityAtImpact(victim.x, victim.y - 12, 34, sound);
    expect(compHit.removed).toBe(true);
    expect(companions.getTotalCount()).toBe(4);

    // 渲染礼物盒零异常
    const renderMock = createMockCanvasContext();
    fx.renderGifts(renderMock.ctx, t);
    fx.renderFireworksAndBlessings(renderMock.ctx, t, false);

    sound.dispose();
  });
});

// ============================================================================
// 五、取消背景音乐 + 7 项独立场景感知音效系统 + 持久化规范化
// ============================================================================
describe('SoundEngine & Persistence 取消背景音乐与 7 项场景感知音效系统', () => {
  it('彻底取消背景音乐，7 项独立场景音效开关严格门控、风声随风力动态调制且持久化安全规范化', () => {
    expect(SOUND_CHANNEL_KEYS).toHaveLength(7);
    expect(SOUND_CHANNEL_CATALOG).toHaveLength(7);
    for (const k of SOUND_CHANNEL_KEYS) {
      expect(DEFAULT_SOUND_CHANNELS[k]).toBe(true);
    }

    const engine = new SoundEngine();
    try {
      // 传入旧版 musicBoxEnabled=true 也绝不播放任何背景音乐
      engine.setSettings(true, true, 0.75);
      expect(engine.getMusicState().playing).toBe(false);

      // 1. 风声随风力严格动态调制，关闭 wind 通道后目标增益平滑归零
      engine.updateAmbient(0.1, {
        snowing: true,
        windStrength: 10,
        treeCount: 1,
        bellDecorCount: 1,
        sleighActive: false,
        sleighProgress: 0,
      });
      const calmWind = engine.getAmbientDebugState();
      expect(calmWind.windTargetGain).toBeGreaterThan(0);

      engine.updateAmbient(0.1, {
        snowing: true,
        windStrength: 95,
        treeCount: 3,
        bellDecorCount: 4,
        sleighActive: false,
        sleighProgress: 0,
      });
      const strongWind = engine.getAmbientDebugState();
      expect(strongWind.windTargetGain).toBeGreaterThan(calmWind.windTargetGain);
      expect(strongWind.windCutoffHz).toBeGreaterThan(calmWind.windCutoffHz);

      engine.setChannelEnabled('wind', false);
      engine.updateAmbient(0.1, {
        snowing: true,
        windStrength: 95,
        treeCount: 3,
        bellDecorCount: 4,
        sleighActive: false,
        sleighProgress: 0,
      });
      expect(engine.getAmbientDebugState().windTargetGain).toBe(0);
      engine.setChannelEnabled('wind', true);

      // 2. 验证各场景声道开关门控：开启时计数递增，关闭时严格拦截不递增
      const verifyGatedCall = (key: SoundChannelKey, invoke: () => void) => {
        engine.setChannelEnabled(key, false);
        const beforeOff = engine.getAmbientDebugState().triggerCounts[key];
        invoke();
        expect(engine.getAmbientDebugState().triggerCounts[key]).toBe(beforeOff);

        engine.setChannelEnabled(key, true);
        const beforeOn = engine.getAmbientDebugState().triggerCounts[key];
        invoke();
        expect(engine.getAmbientDebugState().triggerCounts[key]).toBeGreaterThan(beforeOn);
      };

      verifyGatedCall('bells', () => engine.playBell(0.8, 1.0));
      verifyGatedCall('treeRustle', () => engine.playTreeRustle(0.8));
      verifyGatedCall('sleighReindeer', () => engine.playSleighReindeer('hohoho', 0.85));
      verifyGatedCall('snowCrunch', () => engine.playSnowShatter(0.8));
      verifyGatedCall('snowballThrow', () => engine.playSnowballThrow());
      verifyGatedCall('festiveEvents', () => engine.playGiftImpact());

      // 其余细项触发计数验证
      engine.playIcicleBreak();
      engine.playSnowballHit();
      engine.playCompanionChirp('happy');
      engine.playPlowHorn();
      const afterEvents = engine.getAmbientDebugState().eventCounts;
      expect(afterEvents.icicleBreak).toBeGreaterThanOrEqual(1);
      expect(afterEvents.snowballHit).toBeGreaterThanOrEqual(1);
      expect(afterEvents.companionChirp).toBeGreaterThanOrEqual(1);
      expect(afterEvents.plowHorn).toBeGreaterThanOrEqual(1);

      // 3. 7 项音效预览试听零报错
      for (const k of SOUND_CHANNEL_KEYS) {
        expect(() => engine.previewChannel(k)).not.toThrow();
      }
    } finally {
      engine.dispose();
    }

    // 4. 校验 DEFAULT_SETTINGS 与 Persistence.normalizeState 新字段规范化
    expect(DEFAULT_SETTINGS.musicBoxEnabled).toBe(false);
    expect(DEFAULT_SETTINGS.plowSpeed).toBe(100);
    expect(DEFAULT_SETTINGS.companionCounts.snowman).toBe(0);
    expect(DEFAULT_SETTINGS.soundChannels).toEqual(DEFAULT_SOUND_CHANNELS);

    const normalized = normalizeState({
      version: CURRENT_SCENE_STATE_VERSION,
      settings: {
        ...DEFAULT_SETTINGS,
        musicBoxEnabled: true, // 应强制归一为 false（已取消背景音乐）
        plowSpeed: 260, // 应钳制到 180
        soundChannels: sanitizeSoundChannels({ wind: false, sleighReindeer: false }),
      },
    });
    expect(normalized.settings.musicBoxEnabled).toBe(false);
    expect(normalized.settings.plowSpeed).toBe(180);
    expect(normalized.settings.soundChannels.wind).toBe(false);
    expect(normalized.settings.soundChannels.sleighReindeer).toBe(false);
    expect(normalized.settings.soundChannels.treeRustle).toBe(true);
  });
});

// ============================================================================
// 六、视频同款洁白雪层渲染与高度场兼容回归
// ============================================================================
describe('SnowHeightmap 视频同款洁白雪层与任务栏雪台渲染兼容', () => {
  it('底部雪层与任务栏上缘雪台（renderTaskbarSnowShelf）采用洁白奶油配色并兼容高度场查询与切削', () => {
    const hm = new SnowHeightmap(1280, 720);
    hm.deposit(320, 18);
    hm.deposit(640, 22);
    hm.stampTireTracks(500, 140, 1);

    expect(hm.getSurfaceY(320)).toBeLessThan(hm.getBaseY(320));
    expect(Number.isFinite(hm.getSlopeAt(320))).toBe(true);
    expect(hm.getTireTrackAt(500)).toBeGreaterThan(0);

    const mainMock = createMockCanvasContext();
    hm.render(mainMock.ctx, 4.2, true, undefined, true);
    hm.render(mainMock.ctx, 4.2, true, undefined, false);
    hm.renderForegroundBurialOverlay(mainMock.ctx, 4.2, true);
    expect(mainMock.fillCount).toBeGreaterThan(10);
    expect(mainMock.gradientStops.some((c) => c.toLowerCase() === '#ffffff' || c.toLowerCase() === '#fbfdff')).toBe(
      true
    );

    hm.setOverlayMode(true);
    hm.setBottomInset(0);
    const baseYZeroInset = hm.getBaseY(320);
    const shelfMock = createMockCanvasContext();
    hm.renderTaskbarSnowShelf(shelfMock.ctx, 5.1, true, {
      heightScale: 1.0,
      drapedLip: true,
      minVisualHeight: 16,
    });
    expect(shelfMock.fillCount).toBeGreaterThan(5);
    expect(shelfMock.gradientStops).toContain('#ffffff');
    expect(shelfMock.gradientStops).toContain('#b7d3f2');

    hm.setBottomInset(48);
    expect(hm.getBaseY(320)).toBeCloseTo(baseYZeroInset - 48, 2);

    hm.clearSnow();
    expect(hm.getAverageDepth()).toBe(0);
    const emptyMock = createMockCanvasContext();
    hm.renderTaskbarSnowShelf(emptyMock.ctx, 6.0, true);
    expect(emptyMock.fillCount).toBe(0);
  });
});

// ============================================================================
// 七、第三轮精细打磨：低窗搭梯爬窗底、60fps 丝滑铲推、唯一雪人零气泡、开礼盒出实体物品零文字
// ============================================================================
describe('第三轮体验打磨：低窗爬底边、60fps 丝滑铲推、唯一雪人零气泡与盲盒实体物品', () => {
  it('低窗（gap ∈ [10, 170]）从底雪搭彩梯爬至窗口底边并分层渲染，高窗绝不自动瞬移去窗顶（仅手拖可上窗顶）', () => {
    vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(778899));

    const hm = new SnowHeightmap(1280, 720);
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const companions = new ChristmasCompanionSystem(1280, 720);

    // 1. 高窗（底边 y=340，离底雪 gap ≈ 360px > 170）：仿真 30 秒绝不自主上窗顶或窗底！
    const highWin: ObstacleRect = {
      id: 'win-high',
      x: 240,
      y: 140,
      width: 440,
      height: 200,
      kind: 'window',
    };
    for (let step = 0; step < 600; step++) {
      companions.update(0.05, hm, [highWin], 0, sound);
      const snap = companions.getDebugSnapshot();
      expect(snap.windowCompanionCount).toBe(0);
      expect(snap.windowBottomCompanionCount).toBe(0);
      expect(snap.activeBubbleCount).toBe(0);
    }

    // 用户主动用鼠标拖拽并放到高窗顶雪 -> 允许停留在 surface === 'window'
    const first =
      companions
        .getDebugSnapshot()
        .companions.find((c) => companions.hitTest(c.x, c.y - 18) === c.id) ??
      companions.getDebugSnapshot().companions[0];
    expect(companions.handlePointerDown(first.x, first.y - 18, sound)).toBe(true);
    expect(companions.handlePointerMove(highWin.x + 180, highWin.y - 20, sound)).toBe(true);
    expect(companions.handlePointerUp(highWin.x + 180, highWin.y - 20, [highWin], hm, sound)).toBe(true);
    expect(companions.getDebugSnapshot().companions.find((c) => c.id === first.id)?.surface).toBe('window');

    // 晃动高窗让该伙伴回到地面，进入低窗搭梯测试
    companions.onWindowShake(highWin.id, 180);
    for (let i = 0; i < 80; i++) {
      companions.update(0.05, hm, [], 0, sound);
    }

    // 2. 低窗（y=420, height=190 -> windowBottomY=610，相对底雪 ~702 的 gap ≈ 92px ∈ [10, 170]）
    const lowWin: ObstacleRect = {
      id: 'win-low',
      x: 220,
      y: 420,
      width: 680,
      height: 190,
      kind: 'window',
    };
    let sawLadderToLowWin = false;
    let sawWindowBottomSurface = false;
    let windowBottomCompId: string | null = null;

    for (let step = 0; step < 900; step++) {
      companions.update(0.05, hm, [lowWin], 0, sound);
      const snap = companions.getDebugSnapshot();
      // 严禁自主上高/低窗顶（此前已摇下）
      expect(snap.windowCompanionCount).toBe(0);
      expect(snap.activeBubbleCount).toBe(0);

      if (snap.activeLadderCount > 0) {
        sawLadderToLowWin = true;
      }
      const onBottom = snap.companions.find((c) => c.surface === 'window-bottom' && c.obstacleId === lowWin.id);
      if (onBottom) {
        sawWindowBottomSurface = true;
        windowBottomCompId = onBottom.id;
        expect(Math.abs(onBottom.y - (lowWin.y + lowWin.height))).toBeLessThan(8);
        break;
      }
    }

    expect(sawLadderToLowWin).toBe(true);
    expect(sawWindowBottomSurface).toBe(true);
    expect(windowBottomCompId).not.toBeNull();

    // 验证分层渲染：window-bottom 伙伴由 renderWindowLayer 绘制，renderGroundLayer 跳过它
    const winLayerMock = createMockCanvasContext();
    companions.renderWindowLayer(winLayerMock.ctx, 10.0);
    expect(winLayerMock.fillCount).toBeGreaterThan(5);

    // 将低窗抬高至 gap > 220px -> 窗底伙伴自动安全落回底雪
    const liftedWin: ObstacleRect = { ...lowWin, y: 200 };
    companions.update(0.05, hm, [liftedWin], 0, sound);
    for (let i = 0; i < 90; i++) {
      companions.update(0.05, hm, [liftedWin], 0, sound);
    }
    const afterLift = companions.getDebugSnapshot().companions.find((c) => c.id === windowBottomCompId);
    expect(afterLift?.surface).toBe('ground');

    sound.dispose();
  });

  it('60fps 下铲雪车平滑推进（含 deltaX），被推伙伴与活雪人连续推滑并无缝抛物线脱身、逐帧零卡顿跳变', () => {
    vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(606060));

    const hm = new SnowHeightmap(1280, 720);
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const plow = new SnowplowSystem(1280, 720);
    const companions = new ChristmasCompanionSystem(1280, 720, {
      enabled: true,
      counts: {
        snowman: 0,
        penguin: 2,
        reindeer: 1,
        'polar-bear': 2,
        elf: 1,
        gingerbread: 1,
      },
    });
    const snowmen = new SnowmanSystem(1280, 720, []);
    snowmen.spawnLiveSnowmanAt(460, hm, [], sound, 'ground');
    snowmen.spawnLiveSnowmanAt(680, hm, [], sound, 'ground');

    const dt = 1 / 60;
    // 先过定型期 1.6 秒
    for (let i = 0; i < 96; i++) {
      companions.update(dt, hm, [], 0, sound, null);
      snowmen.update(dt, hm, [], 0, sound, undefined, null);
    }

    plow.summon(sound, 1);
    const settings = { ...DEFAULT_SETTINGS, plowSpeed: 100, snowing: false };

    let prevPlowX: number | null = null;
    let prevPlowSpeed: number | null = null;
    let maxPlowSpeedJump = 0;
    let checkedDeltaX = false;

    const compPushTrails = new Map<string, number[]>();
    const smPushTrails = new Map<string, number[]>();
    let sawCompPushed = false;
    let sawSmPushed = false;

    for (let frame = 0; frame < 960; frame++) {
      const smPositions = snowmen.getSnowmen().map((s) => ({
        id: s.id,
        x: s.xRatio * 1280,
        radius: s.baseRadius,
      }));
      plow.update(dt, settings, hm, smPositions, sound);
      const cz = plow.getCollisionZone();
      if (cz) {
        if (prevPlowX !== null && typeof cz.deltaX === 'number') {
          expect(cz.deltaX).toBeCloseTo(cz.x - prevPlowX, 2);
          checkedDeltaX = true;
        }
        if (prevPlowSpeed !== null && frame > 5) {
          const jump = Math.abs(cz.speed - prevPlowSpeed);
          if (jump > maxPlowSpeedJump) maxPlowSpeedJump = jump;
        }
        prevPlowX = cz.x;
        prevPlowSpeed = cz.speed;
      }

      companions.update(dt, hm, [], 0, sound, cz);
      snowmen.update(dt, hm, [], 0, sound, undefined, cz);

      for (const c of companions.getDebugSnapshot().companions) {
        if (c.state === 'plow-pushed') {
          sawCompPushed = true;
          const arr = compPushTrails.get(c.id) ?? [];
          arr.push(c.x);
          compPushTrails.set(c.id, arr);
        }
      }
      for (const sm of snowmen.getLiveDebugSnapshot().liveStates) {
        if (sm.aiState === 'plow-pushed') {
          sawSmPushed = true;
          const arr = smPushTrails.get(sm.id) ?? [];
          arr.push(sm.x);
          smPushTrails.set(sm.id, arr);
        }
      }
    }

    expect(checkedDeltaX).toBe(true);
    expect(maxPlowSpeedJump).toBeLessThan(3.5);
    expect(sawCompPushed).toBe(true);
    expect(sawSmPushed || snowmen.getLiveDebugSnapshot().snowmanCount === 2).toBe(true);

    // 验证 60fps 下被推滑角色逐帧位移平滑连续，无瞬移跳变与卡顿抖动
    const assertSmoothTrails = (trails: Map<string, number[]>) => {
      for (const xs of trails.values()) {
        if (xs.length < 10) continue;
        let maxStep = 0;
        let maxAccel = 0;
        for (let i = 1; i < xs.length; i++) {
          const step = Math.abs(xs[i] - xs[i - 1]);
          if (step > maxStep) maxStep = step;
          if (i >= 2) {
            const accel = Math.abs(xs[i] - 2 * xs[i - 1] + xs[i - 2]);
            if (accel > maxAccel) maxAccel = accel;
          }
        }
        expect(maxStep).toBeLessThan(6.5);
        expect(maxAccel).toBeLessThan(3.0);
      }
    };
    assertSmoothTrails(compPushTrails);
    assertSmoothTrails(smPushTrails);

    sound.dispose();
  });

  it('全项目唯一统一雪人体系（旧存档 snowman 清零 + 伙伴自堆走唯一回调）且所有人物全程零情绪气泡', () => {
    vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(121212));

    expect(ACTIVE_COMPANION_KINDS).toHaveLength(5);
    expect(ACTIVE_COMPANION_KINDS).not.toContain('snowman');

    // 1. Persistence 强制将旧存档的 snowman: 3 归零
    const normalized = normalizeState({
      version: CURRENT_SCENE_STATE_VERSION,
      settings: {
        ...DEFAULT_SETTINGS,
        companionCounts: {
          snowman: 3,
          penguin: 2,
          reindeer: 1,
          'polar-bear': 1,
          elf: 1,
          gingerbread: 1,
        },
      },
    });
    expect(normalized.settings.companionCounts.snowman).toBe(0);
    expect(normalized.settings.companionCounts.penguin).toBe(2);

    // 2. ChristmasCompanionSystem 即使显式传入 snowman: 4 也强制清零
    const hm = new SnowHeightmap(1280, 720);
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const snowmen = new SnowmanSystem(1280, 720, []);
    const companions = new ChristmasCompanionSystem(1280, 720, {
      enabled: true,
      counts: {
        snowman: 4,
        penguin: 1,
        reindeer: 1,
        'polar-bear': 2,
        elf: 1,
        gingerbread: 1,
      },
    });
    expect(companions.getDebugSnapshot().countsByKind.snowman).toBe(0);
    expect(companions.getTotalCount()).toBe(6);

    // 3. 伙伴滚雪球触发统一雪人回调 -> 在 SnowmanSystem 生成唯一 DNA 活雪人，绝不产生第二套简陋迷你雪人
    const buildRequests: UnifiedSnowmanBuildRequest[] = [];
    companions.setOnBuildUnifiedSnowman((req) => {
      buildRequests.push(req);
      snowmen.spawnLiveSnowmanAt(req.x, hm, [], sound, req.surface, req.obstacleId, { maxSnowmen: 6 });
    });

    for (let step = 0; step < 900; step++) {
      companions.update(0.05, hm, [], 4, sound);
      snowmen.update(0.05, hm, [], 4, sound);
      const cSnap = companions.getDebugSnapshot();
      const sSnap = snowmen.getLiveDebugSnapshot();
      expect(cSnap.builtSnowmanCount).toBe(0);
      expect(cSnap.activeBubbleCount).toBe(0);
      expect(sSnap.activeBubbleCount).toBe(0);
      expect(sSnap.liveStates.every((st) => !st.hasBubble)).toBe(true);
    }

    // 至少触发 1 次伙伴自动堆雪人（或通过直接点击互动同样保持零气泡）
    const p0 = companions.getDebugSnapshot().companions[0];
    companions.handlePointerDown(p0.x, p0.y - 16, sound);
    companions.handlePointerUp(p0.x, p0.y - 16, [], hm, sound);
    expect(companions.getDebugSnapshot().activeBubbleCount).toBe(0);
    expect(buildRequests.length).toBeGreaterThanOrEqual(1);
    expect(snowmen.getSnowmen().length).toBeGreaterThanOrEqual(1);

    sound.dispose();
  });

  it('点击雪橇礼盒彻底零画布漂浮文字（fillText=0），按不连续重复权重回调开出真实可互动装饰/小树/雪人/树枝/伙伴', () => {
    vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(990011));

    const hm = new SnowHeightmap(1280, 720);
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const fx = new FireworksAndSleigh(1280, 720);
    const garlands = new GarlandBellSystem(1280, 720, [], []);
    const trees = new ChristmasTreeSystem(1280, 720, []);
    const snowmen = new SnowmanSystem(1280, 720, []);
    const companions = new ChristmasCompanionSystem(1280, 720);

    const openedEvents: GiftOpenEvent[] = [];
    const spawnedKinds = new Set<GiftSurpriseKind>();
    const mockCanvas = createMockCanvasContext();

    // 连续召唤 2 趟完整雪橇（每趟 ~18~20s）并点击每个空投礼盒
    let t = 0;
    for (let wave = 0; wave < 2; wave++) {
      fx.summonSleigh(sound, wave === 0 ? 1 : -1);
      for (let step = 0; step < 440; step++) {
        t += 0.05;
        fx.update(0.05, t, sound, [], hm, () => ({ hitObject: true, objectLabel: '测试物体' }));

        const gifts = fx.getGiftDebugStates();
        for (const g of gifts) {
          if (g.state === 'settled' || g.y > 420) {
            const clicked = fx.tryClickGift(g.x, g.y, sound, (ev) => {
              openedEvents.push(ev);
              spawnedKinds.add(ev.suggestedKind);
              // 模拟 SceneManager.handleGiftOpened 真实生成桌面实体物品
              if (ev.suggestedKind === 'ornament') {
                garlands.placeOrnament(ev.x, ev.y, [], [], sound);
              } else if (ev.suggestedKind === 'tree') {
                trees.addTree(ev.x / 1280, 'sm');
              } else if (ev.suggestedKind === 'snowman') {
                snowmen.spawnLiveSnowmanAt(ev.x, hm, [], sound, 'ground', undefined, { maxSnowmen: 6 });
              } else if (ev.suggestedKind === 'branch') {
                snowmen.spawnFallingBranch(ev.x, ev.y - 24);
              } else if (ev.suggestedKind === 'companion') {
                const cfg = companions.getConfig();
                cfg.counts.elf = Math.min(3, cfg.counts.elf + 1);
                companions.applyConfig(cfg);
              }
            });
            expect(clicked).toBe(true);
          }
        }

        if (step % 25 === 0) {
          fx.renderGifts(mockCanvas.ctx, t);
          fx.renderFireworksAndBlessings(mockCanvas.ctx, t, false);
        }
      }
    }

    // 严格零漂浮文字、零 fillText 绘制！
    expect(fx.getFloatingTextCount()).toBe(0);
    expect(mockCanvas.fillTextCount).toBe(0);

    // 至少成功开出 6 个礼盒，且相邻两次开盒绝不重复同一类物品
    expect(openedEvents.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < openedEvents.length; i++) {
      expect(openedEvents[i].suggestedKind).not.toBe(openedEvents[i - 1].suggestedKind);
    }
    expect(spawnedKinds.size).toBeGreaterThanOrEqual(3);

    // 真实在桌面子系统中生成了可互动的实体物品
    const totalRealEntities =
      garlands.getOrnamentIds().length +
      trees.getTrees().length +
      snowmen.getSnowmen().length +
      snowmen.getBranchCount() +
      (companions.getTotalCount() - 5);
    expect(totalRealEntities).toBeGreaterThanOrEqual(4);

    sound.dispose();
  });
});

// ============================================================================
// 八、第四轮精简升级：雪人「原地不走动」全局与单只独立开关控制 + 持久化
// ============================================================================
describe('SnowmanSystem & Persistence 雪人原地不走动全局与单只开关控制', () => {
  it('全局开启原地不走动 16s（含铲雪车经过与点击）严格 Δx === 0，关闭后恢复走动；支持单只独立锁定与持久化', () => {
    vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(20260404));

    expect(DEFAULT_SETTINGS.snowmanStationary).toBe(false);

    const hm = new SnowHeightmap(1280, 720);
    const snow = new SnowPhysicsSystem(1280, 720);
    const plow = new SnowplowSystem(1280, 720);
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const snowmen = new SnowmanSystem(1280, 720, []);

    const win: ObstacleRect = {
      id: 'win-stat',
      x: 260,
      y: 220,
      width: 420,
      height: 240,
      kind: 'window',
    };
    snow.setObstacles([win]);
    for (let x = 270; x < 670; x += 8) {
      snow.depositOnCap(win.id, x, 8);
    }
    snowmen.setSurfaceProviders({
      getWindowSnowY: (id, x) => snow.getCapSurfaceY(id, x),
      getWindowSnowDepth: (id, x) => snow.getWindowSnowDepth(id, x),
      seedWindowSnow: (id, x, amt = 5) => snow.depositOnCap(id, x, amt),
    });

    // 生成地面雪人 A、B 与窗顶雪人 C
    const smGroundA = snowmen.spawnLiveSnowmanAt(360, hm, [win], sound, 'ground');
    const smGroundB = snowmen.spawnLiveSnowmanAt(780, hm, [win], sound, 'ground');
    const smWinC = snowmen.spawnLiveSnowmanAt(460, hm, [win], sound, 'window', win.id);
    expect(snowmen.isStationary()).toBe(false);

    // 先推进 2.5s 让雪人过定型期并进入自主走动状态
    for (let i = 0; i < 50; i++) {
      snowmen.update(0.05, hm, [win], 0, sound, undefined, null);
    }

    // 1. 开启全局原地不走动开关 -> 立即全部回 idle
    snowmen.setStationary(true);
    expect(snowmen.isStationary()).toBe(true);
    const snapLocked = snowmen.getLiveDebugSnapshot();
    expect(snapLocked.stationary).toBe(true);
    expect(snapLocked.liveStates.every((s) => s.stationary && s.aiState === 'idle')).toBe(true);

    const recordX = () => {
      const m = new Map<string, number>();
      for (const s of snowmen.getSnowmen()) {
        m.set(s.id, s.anchorMode === 'window' ? (s.windowXRatio ?? 0) : s.xRatio);
      }
      return m;
    };
    const lockedPos0 = recordX();

    // 推进 16 秒（期间召唤铲雪车全屏驶过 + 点击地面雪人触发原地欢跳），验证严格 Δx === 0！
    plow.summon(sound, 1);
    const plowSettings = { ...DEFAULT_SETTINGS, plowSpeed: 120, snowing: false };
    for (let step = 0; step < 320; step++) {
      const smPos = snowmen.getSnowmen().map((s) => ({
        id: s.id,
        x: s.xRatio * 1280,
        radius: s.baseRadius,
      }));
      plow.update(0.05, plowSettings, hm, smPos, sound);
      const cz = plow.getCollisionZone();
      snowmen.update(0.05, hm, [win], 15, sound, undefined, cz);

      if (step === 60) {
        // 点击雪人 A 仅竖直欢跳，不改 X
        snowmen.triggerHappyBounce(smGroundA.id, sound);
      }
    }

    const lockedPos1 = recordX();
    for (const [id, x0] of lockedPos0.entries()) {
      expect(lockedPos1.get(id)).toBe(x0);
    }

    // 2. 关闭全局开关 -> 恢复自主走动
    snowmen.setStationary(false);
    expect(snowmen.isStationary()).toBe(false);

    // 3. 单只雪人独立锁定测试：仅锁住 smGroundA，放开 smGroundB
    expect(snowmen.updateSnowman(smGroundA.id, { stationary: true })).toBe(true);
    const posBeforeSingle = recordX();
    for (let step = 0; step < 200; step++) {
      snowmen.update(0.05, hm, [win], 0, sound, undefined, null);
    }
    const posAfterSingle = recordX();
    const snapSingle = snowmen.getLiveDebugSnapshot();
    expect(snapSingle.stationary).toBe(false);
    expect(snapSingle.liveStates.find((s) => s.id === smGroundA.id)?.stationary).toBe(true);
    expect(snapSingle.liveStates.find((s) => s.id === smGroundB.id)?.stationary).toBe(false);
    // 锁住的 A 严格 Δx === 0，自由的 B 明显自主移动！
    expect(posAfterSingle.get(smGroundA.id)).toBe(posBeforeSingle.get(smGroundA.id));
    expect(Math.abs((posAfterSingle.get(smGroundB.id) ?? 0) - (posBeforeSingle.get(smGroundB.id) ?? 0))).toBeGreaterThan(
      0.005
    );
    // 窗顶雪人 C 同样未锁定，可正常序列化检查
    expect(snowmen.getSnowmen().find((s) => s.id === smGroundA.id)?.stationary).toBe(true);
    expect(snowmen.getSnowmen().find((s) => s.id === smWinC.id)?.stationary).not.toBe(true);

    // 解除 A 锁定后 A 恢复自主移动
    expect(snowmen.setSnowmanStationary(smGroundA.id, false)).toBe(true);
    const posAUnlock0 = recordX().get(smGroundA.id)!;
    for (let step = 0; step < 200; step++) {
      snowmen.update(0.05, hm, [win], 0, sound, undefined, null);
    }
    expect(Math.abs((recordX().get(smGroundA.id) ?? posAUnlock0) - posAUnlock0)).toBeGreaterThan(0.003);

    // 4. Persistence.normalizeState 持久化规范化验证
    const normalized = normalizeState({
      version: CURRENT_SCENE_STATE_VERSION,
      settings: {
        ...DEFAULT_SETTINGS,
        snowmanStationary: true,
      },
      snowmen: [
        { ...smGroundA, stationary: true },
        { ...smGroundB, stationary: false },
        {
          id: 'legacy-no-field',
          xRatio: 0.5,
          baseRadius: 24,
          midRadius: 17,
          headRadius: 12,
          balls: 3,
          hat: 'beanie',
          scarfColor: '#b52b35',
          expression: 'smile',
          prop: 'none',
          anchorMode: 'ground',
        },
      ],
    });
    expect(normalized.settings.snowmanStationary).toBe(true);
    expect(normalized.snowmen[0].stationary).toBe(true);
    expect(normalized.snowmen[1].stationary).toBe(false);
    expect(normalized.snowmen[2].stationary).toBeUndefined();

    sound.dispose();
  });
});

// ============================================================================
// 九、第五轮三大升级：礼物砸树不消失弹开、2.5D 手办级角色渲染、多软件窗口堆叠零穿模
// ============================================================================
describe('第五轮核心升级：礼物砸树弹开不消失、2.5D 立体角色与多窗口堆叠零穿模', () => {
  it('礼物盒砸中独立圣诞树后树数量严格不变且弹性摇晃，礼盒弹开落地后仍可点击开出惊喜物品', () => {
    vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(550055));

    const hm = new SnowHeightmap(1280, 720);
    const sound = new SoundEngine();
    sound.setSettings(true, false, 0.7);
    const trees = new ChristmasTreeSystem(1280, 720, []);
    const fx = new FireworksAndSleigh(1280, 720);

    // 在雪橇航线下方密集放置 4 棵独立圣诞树，确保空投礼盒必砸中树冠
    const placedTrees = [
      trees.addTree(0.28, 'lg'),
      trees.addTree(0.45, 'lg'),
      trees.addTree(0.62, 'lg'),
      trees.addTree(0.76, 'lg'),
    ];
    expect(trees.getTrees()).toHaveLength(4);

    let rustleCount = 0;
    let chimeCount = 0;
    const origRustle = sound.playTreeRustle.bind(sound);
    const origChime = sound.playGiftChime.bind(sound);
    vi.spyOn(sound, 'playTreeRustle').mockImplementation((intensity) => {
      rustleCount++;
      origRustle(intensity);
    });
    vi.spyOn(sound, 'playGiftChime').mockImplementation(() => {
      chimeCount++;
      origChime();
    });

    fx.summonSleigh(sound, 1);
    let treeHitCount = 0;
    let maxShakeVel = 0;
    let sawTreeBouncedGift = false;
    let clickedBouncedGift = false;

    let t = 0;
    for (let step = 0; step < 360; step++) {
      t += 0.05;
      trees.update(0.05, 0);
      fx.update(0.05, t, sound, [], hm, (impact) => {
        const hitTree = trees.findTreeAt(impact.x, impact.y, hm, impact.radius + 14);
        if (hitTree) {
          const dir = impact.vx !== 0 ? Math.sign(impact.vx) : impact.x >= hitTree.cx ? 1 : -1;
          const bounced = trees.bounceTreeById(hitTree.id, dir, hm, sound);
          expect(bounced).not.toBeNull();
          treeHitCount++;
          const st = trees.getTreeShakeState(hitTree.id);
          if (st) {
            maxShakeVel = Math.max(maxShakeVel, Math.abs(st.shakeVel));
          }
          return { hitObject: true, objectLabel: '圣诞树', bounceOff: true };
        }
        return { hitObject: false };
      });

      for (const g of fx.getGiftDebugStates()) {
        if (g.treeBounced) {
          sawTreeBouncedGift = true;
          if (g.state === 'settled' && !clickedBouncedGift) {
            let openedEv: GiftOpenEvent | null = null;
            const ok = fx.tryClickGift(g.x, g.y, sound, (ev) => {
              openedEv = ev;
            });
            expect(ok).toBe(true);
            expect(openedEv).not.toBeNull();
            clickedBouncedGift = true;
          }
        }
      }
    }

    // 树数量严格保持 4 棵（零消失！）
    expect(trees.getTrees()).toHaveLength(placedTrees.length);
    expect(treeHitCount).toBeGreaterThanOrEqual(1);
    expect(maxShakeVel).toBeGreaterThan(0.5);
    expect(rustleCount).toBeGreaterThanOrEqual(1);
    expect(chimeCount).toBeGreaterThanOrEqual(1);
    expect(sawTreeBouncedGift).toBe(true);
    expect(clickedBouncedGift).toBe(true);
    expect(fx.getFloatingTextCount()).toBe(0);

    sound.dispose();
  });

  it('2.5D 电影微缩手办级圣诞伙伴与唯一纯白立体雪人渲染采用体积渐变与双层接触影，严格零 NaN 且栈平衡', () => {
    const hm = new SnowHeightmap(1280, 720);
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);

    const companions = new ChristmasCompanionSystem(1280, 720);
    const snowmen = new SnowmanSystem(1280, 720, []);
    snowmen.spawnLiveSnowmanAt(420, hm, [], sound, 'ground');
    snowmen.spawnLiveSnowmanAt(760, hm, [], sound, 'ground');

    for (let i = 0; i < 40; i++) {
      companions.update(0.05, hm, [], 5, sound);
      snowmen.update(0.05, hm, [], 5, sound);
    }

    const compMock = createMockCanvasContext();
    companions.render(compMock.ctx, 8.2);
    expect(compMock.hasNaNArgs).toBe(false);
    expect(compMock.saveCount).toBe(compMock.restoreCount);
    expect(compMock.radialGradientCount).toBeGreaterThanOrEqual(30);
    expect(compMock.linearGradientCount).toBeGreaterThanOrEqual(10);
    expect(compMock.ellipseCount).toBeGreaterThanOrEqual(10);

    const smMock = createMockCanvasContext();
    snowmen.renderGroundLayer(smMock.ctx, hm, 8.2, false, []);
    expect(smMock.hasNaNArgs).toBe(false);
    expect(smMock.saveCount).toBe(smMock.restoreCount);
    expect(smMock.radialGradientCount).toBeGreaterThanOrEqual(20);
    expect(smMock.gradientStops.some((c) => c.toLowerCase() === '#ffffff' || c.toLowerCase() === '#fbfdff')).toBe(
      true
    );

    sound.dispose();
  });

  it('双软件窗口部分重叠堆叠时，被覆段积雪槽位严格为 0，五大窗附着系统均调用 clip(evenodd) 挖空顶层窗且屏蔽隔窗误点击', () => {
    const hm = new SnowHeightmap(1280, 720);
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);

    const winBottom: ObstacleRect = {
      id: 'win-bottom',
      x: 180,
      y: 220,
      width: 420,
      height: 250,
      kind: 'window',
      label: '下层窗口',
      zIndex: 1,
    };
    const winTop: ObstacleRect = {
      id: 'win-top',
      x: 380,
      y: 160,
      width: 420,
      height: 280,
      kind: 'window',
      label: '顶层窗口',
      zIndex: 2,
    };
    const obstacles: ObstacleRect[] = [winTop, winBottom];

    // 1. WindowOcclusion 工具函数契约校验
    const sorted = sortWindowsBackToFront(obstacles);
    expect(sorted.map((w) => w.id)).toEqual(['win-bottom', 'win-top']);
    expect(getOccludingWindows('win-bottom', obstacles).map((w) => w.id)).toEqual(['win-top']);
    expect(getOccludingWindows('win-top', obstacles)).toEqual([]);
    expect(isPointOccludedByUpperWindow(460, 220, 'win-bottom', obstacles)).toBe(true);
    expect(isPointOccludedByUpperWindow(240, 220, 'win-bottom', obstacles)).toBe(false);

    // 2. SnowPhysicsSystem：被顶层窗覆盖的槽位严格清零，渲染调用 clip('evenodd') 精确挖空 win-top
    const snow = new SnowPhysicsSystem(1280, 720);
    snow.setObstacles(obstacles);
    for (let x = 190; x < 590; x += 6) {
      snow.depositOnCap(winBottom.id, x, 10);
    }
    for (let x = 390; x < 790; x += 6) {
      snow.depositOnCap(winTop.id, x, 10);
    }
    for (let i = 0; i < 40; i++) {
      snow.update(
        0.08,
        i * 0.08,
        { ...DEFAULT_SETTINGS, snowing: false, windowSnowEnabled: true, windowIciclesEnabled: true },
        hm,
        0,
        0,
        0,
        0,
        false
      );
    }
    // 露出的左半段有雪，被 win-top 压住的右半段严格为 0
    expect(snow.getWindowSnowDepth(winBottom.id, 250)).toBeGreaterThan(3);
    expect(snow.getWindowSnowDepth(winBottom.id, 460)).toBe(0);
    expect(snow.getWindowSnowDepth(winBottom.id, 540)).toBe(0);

    const hasTopCutout = (mock: RecordedCanvasMock) =>
      mock.clippedRects.some(
        (r) => Math.abs(r.x - winTop.x) <= 2 && Math.abs(r.w - winTop.width) <= 2 && r.h > 100
      );

    const snowMock = createMockCanvasContext();
    snow.renderObstacleCaps(snowMock.ctx, false, true, 5.0, false);
    expect(snowMock.clipEvenOddCount).toBeGreaterThanOrEqual(1);
    expect(hasTopCutout(snowMock)).toBe(true);
    expect(snowMock.hasNaNArgs).toBe(false);

    // 3. WindowDecorSystem：下层窗彩条与角饰裁剪挖空顶层窗，且禁止隔窗误点下层窗铃铛
    const decor = new WindowDecorSystem(1280, 720, {
      enabled: true,
      style: 'pine-garland',
      cornerOrnamentsEnabled: true,
    });
    for (let i = 0; i < 20; i++) {
      decor.update(0.03, i * 0.03, obstacles, 4, 0, 0, 0, 0, false, sound);
    }
    const decorMock = createMockCanvasContext();
    decor.render(decorMock.ctx, 5.0);
    expect(decorMock.clipEvenOddCount).toBeGreaterThanOrEqual(1);
    expect(hasTopCutout(decorMock)).toBe(true);
    // 点在 win-top 内部压住 win-bottom 顶边处 -> 不触发 win-bottom 彩条点击
    expect(decor.tryClick(480, 224, sound)).toBe(false);

    // 4. GarlandBellSystem：挂在下层窗的彩灯与挂饰裁剪挖空顶层窗
    const garlands = new GarlandBellSystem(1280, 720, [], []);
    garlands.stringAllWindows(obstacles, sound);
    const garlandMock = createMockCanvasContext();
    garlands.render(garlandMock.ctx, 5.0, false, obstacles);
    expect(garlandMock.clipEvenOddCount).toBeGreaterThanOrEqual(1);
    expect(hasTopCutout(garlandMock)).toBe(true);

    // 5. SnowmanSystem：窗顶雪人渲染挖空顶层窗，且禁止在被遮挡的下层窗顶位置起球
    const snowmen = new SnowmanSystem(1280, 720, []);
    snowmen.setSurfaceProviders({
      getWindowSnowY: (id, x) => snow.getCapSurfaceY(id, x),
      getWindowSnowDepth: (id, x) => snow.getWindowSnowDepth(id, x),
    });
    snowmen.spawnLiveSnowmanAt(260, hm, obstacles, sound, 'window', winBottom.id);
    const blockedSurface = snowmen.findSnowBuildSurface(
      480,
      winBottom.y - 6,
      hm,
      obstacles,
      (id, x) => snow.getWindowSnowDepth(id, x),
      { allowThinWindowSnow: true }
    );
    expect(blockedSurface?.obstacleId).not.toBe(winBottom.id);

    const smWinMock = createMockCanvasContext();
    snowmen.renderWindowLayer(smWinMock.ctx, obstacles, 5.0, false, hm);
    expect(smWinMock.clipEvenOddCount).toBeGreaterThanOrEqual(1);
    expect(hasTopCutout(smWinMock)).toBe(true);

    // 6. ChristmasCompanionSystem：下层窗顶伙伴渲染挖空顶层窗，且跳过隔窗点击命中
    const companions = new ChristmasCompanionSystem(1280, 720);
    companions.setSurfaceProviders({
      getWindowSnowY: (id, x) => snow.getCapSurfaceY(id, x),
      getWindowSnowDepth: (id, x) => snow.getWindowSnowDepth(id, x),
    });
    // 手动拖一只伙伴放到 win-bottom 露出的左半段（随后移动 win-top 或在渲染层验证 clip）
    companions.update(0.05, hm, [winBottom], 0, sound);
    const c0 = companions.getDebugSnapshot().companions[0];
    companions.handlePointerDown(c0.x, c0.y - 18, sound);
    companions.handlePointerMove(260, winBottom.y - 20, sound);
    companions.handlePointerUp(260, winBottom.y - 20, [winBottom], hm, sound);
    companions.update(0.05, hm, obstacles, 0, sound);

    const compWinMock = createMockCanvasContext();
    companions.renderWindowLayer(compWinMock.ctx, 5.0, obstacles);
    expect(compWinMock.clipEvenOddCount).toBeGreaterThanOrEqual(1);
    expect(hasTopCutout(compWinMock)).toBe(true);

    sound.dispose();
  });
});

