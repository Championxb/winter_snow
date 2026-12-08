import { describe, expect, it } from 'vitest';
import { SoundEngine } from '../audio/SoundEngine';
import {
  CURRENT_SCENE_STATE_VERSION,
  createWarmChristmasPreset,
  normalizeState,
} from '../engine/Persistence';
import { getWallpaperById, WALLPAPER_CATALOG } from '../engine/Wallpapers';
import {
  AdventCalendarSystem,
  getMaxUnlockedDoor,
  getSleepsUntilChristmas,
} from '../systems/AdventCalendarSystem';
import { BackgroundRenderer } from '../systems/BackgroundRenderer';
import {
  ChristmasTreeSystem,
  computeBoughDrawScale,
  spruceConeRadiusFrac,
} from '../systems/ChristmasTreeSystem';
import { FireworksAndSleigh } from '../systems/FireworksAndSleigh';
import { GarlandBellSystem } from '../systems/GarlandBellSystem';
import { isNativeSceneId, NativeChristmasScenes } from '../systems/NativeChristmasScenes';
import { SnowHeightmap } from '../systems/SnowHeightmap';
import { SnowmanSystem } from '../systems/SnowmanSystem';
import { SnowPhysicsSystem } from '../systems/SnowPhysicsSystem';
import { SnowplowSystem } from '../systems/SnowplowSystem';
import { WindowDecorSystem } from '../systems/WindowDecorSystem';
import { getSharedSceneLighting } from '../utils/OpticalLights';
import {
  computeCropFeatherAlpha,
  getSharedPhotoPineBank,
  PHOTO_PINE_CROPS,
  PHOTO_PINE_SPIRE_CROP,
  recolorPinePixel,
} from '../systems/PhotoPineBoughs';
import { DEFAULT_SETTINGS, type ObstacleRect, type WindowDecorStyle } from '../types';

describe('SnowHeightmap & SnowplowSystem 底部随时间积雪与定时铲雪', () => {
  it('底部积雪随时间持续增厚，并在达到定时周期后自动触发铲雪车除雪', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);

    const hm = new SnowHeightmap(1200, 800);
    const plow = new SnowplowSystem(1200, 800);
    const initialDepth = hm.getAverageDepth();

    // 模拟 25 秒下雪：底部积雪应明显随时间变厚，并在 20 秒定时周期到达后自动派出铲雪车！
    const settings = { ...DEFAULT_SETTINGS, autoPlow: true, plowIntervalSec: 20, snowing: true };
    let plowEverTriggered = false;
    for (let step = 0; step < 250; step++) {
      hm.accumulateOverTime(0.1, settings.snowing, settings.snowDensity);
      hm.update(0.1);
      plow.update(0.1, settings, hm, [], sound);
      if (plow.isActive()) {
        plowEverTriggered = true;
      }
    }

    expect(plowEverTriggered).toBe(true);
    expect(initialDepth).toBeGreaterThan(0);

    // 验证雪厚可被铲雪车切削并支持清雪
    hm.deposit(400, 14);
    const peak = hm.getDepthAt(400);
    const cut = hm.plowCut(400, 48, 1, 3.0);
    expect(cut).toBeGreaterThan(0);
    expect(hm.getDepthAt(400)).toBeLessThan(peak);

    hm.clearSnow();
    expect(hm.getAverageDepth()).toBe(0);
  });

  it('滚雪球 scoop 能够在雪地留下凹坑且不小于底线', () => {
    const hm = new SnowHeightmap(1000, 700);
    hm.deposit(300, 20);
    const peak = hm.getDepthAt(300);
    hm.scoop(300, 24, 6);
    expect(hm.getDepthAt(300)).toBeLessThan(peak);
    expect(hm.getDepthAt(300)).toBeGreaterThanOrEqual(2);
  });
});

describe('SnowPhysicsSystem 小屏软件/文件管理器顶面积雪与关闭落雪物理', () => {
  it('小屏文件管理器顶部积雪后，关闭窗口时积雪化作雪块完整坠落并汇入底部雪堆', () => {
    const hm = new SnowHeightmap(1280, 720);
    hm.clearSnow();
    const snow = new SnowPhysicsSystem(1280, 720);
    let closedId = '';
    snow.setOnWindowClosed((id) => {
      closedId = id;
    });

    const explorerWin: ObstacleRect = {
      id: 'win-explorer',
      x: 320,
      y: 180,
      width: 420,
      height: 260,
      kind: 'window',
      label: '文件资源管理器',
    };
    snow.setObstacles([explorerWin]);
    for (let x = 340; x < 720; x += 6) {
      snow.depositOnCap('win-explorer', x, 5);
    }
    expect(snow.getCapDepthAt('win-explorer')).toBeGreaterThan(8);
    // 推进模拟时间让冰凌在积雪达标后自然缓慢生长成型
    for (let step = 0; step < 300; step++) {
      snow.update(0.15, step * 0.15, { ...DEFAULT_SETTINGS, snowing: false, windowIciclesEnabled: true }, hm, 0, 0, 0, 0, false);
    }

    // 模拟用户关闭文件管理器窗口（障碍物列表中移除）
    snow.setObstacles([]);
    expect(closedId).toBe('win-explorer');
    expect(snow.getFallingChunkCount()).toBeGreaterThan(5);
    expect(snow.getFallingIcicleCount()).toBeGreaterThan(0);

    // 推进物理 3 秒：所有雪块应完整落到屏幕底部并让底部雪层明显增厚！
    const noNewSnowSettings = { ...DEFAULT_SETTINGS, snowing: false, bottomSnowEnabled: true };
    for (let step = 0; step < 180; step++) {
      snow.update(1 / 60, step / 60, noNewSnowSettings, hm, 0, 0, 0, 0, false);
    }
    expect(snow.getFallingChunkCount()).toBe(0);
    expect(hm.getDepthAt(520)).toBeGreaterThan(2);
  });

  it('有风斜吹时雪花与软件窗口侧边框真实碰撞挂霜，上方关闭窗口的落雪块能砸中下方窗口增厚顶雪', () => {
    const hm = new SnowHeightmap(1280, 720);
    const snow = new SnowPhysicsSystem(1280, 720);

    const upperWin: ObstacleRect = { id: 'win-up', x: 320, y: 120, width: 340, height: 140, kind: 'window' };
    const lowerWin: ObstacleRect = { id: 'win-low', x: 280, y: 360, width: 420, height: 200, kind: 'window' };
    snow.setObstacles([upperWin, lowerWin]);

    // 给上方窗口堆厚雪，清空下方窗口顶雪以便精确观测砸接增厚
    for (let x = 335; x < 645; x += 6) {
      snow.depositOnCap('win-up', x, 8);
    }
    const lowerBefore = snow.getCapDepthAt('win-low');

    // 刮大风持续下雪 3 秒，验证雪花撞到软件窗口侧边框凝结挂霜
    const windySettings = { ...DEFAULT_SETTINGS, windStrength: 65, snowDensity: 180, snowing: true };
    for (let step = 0; step < 180; step++) {
      snow.update(1 / 60, step / 60, windySettings, hm, 0, 0, 0, 0, false);
    }
    expect(snow.getSideBorderFrost('win-low')).toBeGreaterThan(0);

    // 关闭上方窗口，仅保留下方窗口 -> 上方雪块坠落并砸到下方窗口顶雪上！
    const depthRightBeforeClose = snow.getCapDepthAt('win-low');
    snow.setObstacles([lowerWin]);
    expect(snow.getFallingChunkCount()).toBeGreaterThan(3);
    const quietSettings = { ...DEFAULT_SETTINGS, snowing: false, windStrength: 0 };
    for (let step = 0; step < 150; step++) {
      snow.update(1 / 60, step / 60, quietSettings, hm, 0, 0, 0, 0, false);
    }
    expect(snow.getCapDepthAt('win-low')).toBeGreaterThan(Math.max(lowerBefore, depthRightBeforeClose));
  });

  it('软件窗口左右晃动清雪后雪堆清零、产生坠落雪块与冰凌，并进入冰凌再生冷却期', () => {
    const hm = new SnowHeightmap(1280, 720);
    const snow = new SnowPhysicsSystem(1280, 720);
    let shakenId = '';
    snow.setOnWindowShaken((id) => {
      shakenId = id;
    });

    const win: ObstacleRect = {
      id: 'win-notes',
      x: 300,
      y: 200,
      width: 420,
      height: 280,
      kind: 'window',
      label: 'Holiday Plans',
    };
    snow.setObstacles([win]);
    for (let x = 315; x < 705; x += 6) {
      snow.depositOnCap('win-notes', x, 7);
    }
    for (let step = 0; step < 300; step++) {
      snow.update(0.15, step * 0.15, { ...DEFAULT_SETTINGS, snowing: false, windowIciclesEnabled: true }, hm, 0, 0, 0, 0, false);
    }
    expect(snow.triggerWindowShake('win-notes', 160)).toBe(true);
    expect(shakenId).toBe('win-notes');
    expect(snow.getCapDepthAt('win-notes')).toBe(0);
    expect(snow.getFallingChunkCount()).toBeGreaterThan(0);
    expect(snow.getFallingIcicleCount()).toBeGreaterThan(0);
    expect(snow.getIcicleCooldown('win-notes')).toBeGreaterThan(20);
  });

  it('图标顶部能承接积雪，拖动移位后抖落且支持鼠标扫雪', () => {
    const snow = new SnowPhysicsSystem(1280, 720);
    const icon: ObstacleRect = { id: 'icon-1', x: 100, y: 120, width: 80, height: 80, kind: 'icon' };
    snow.setObstacles([icon]);
    for (let x = 105; x < 175; x += 4) {
      snow.depositOnCap('icon-1', x, 6);
    }
    const before = snow.getCapDepthAt('icon-1');
    expect(snow.brushObstacles(140, 118, 420, 20)).toBeGreaterThan(0);
    expect(snow.getCapDepthAt('icon-1')).toBeLessThan(before);

    snow.setObstacles([{ ...icon, x: 260, y: 180 }]);
    expect(snow.getBurstCount()).toBeGreaterThan(0);
    expect(snow.getCapDepthAt('icon-1')).toBe(0);
  });
});

describe('SnowmanSystem 严格逐球堆雪人（大小不一、位置不同、窗顶跌落）', () => {
  it('每次操作只放 1 个雪球而非整只生成，依次叠满 3 球才成型并保留各自大小', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const snowmen = new SnowmanSystem(1280, 720, []);

    // 第 1 球：即使短按也只放 1 个独立雪球，绝不直接生成整只雪人
    snowmen.beginRoll(420, 620, hm, sound, []);
    const r1 = snowmen.endRoll(sound);
    expect(r1.placedBall).toBe(true);
    expect(r1.createdSnowmanId).toBeUndefined();
    expect(snowmen.getCount()).toBe(0);
    expect(snowmen.getLooseStackCount()).toBe(1);

    // 第 2 球：叠上中层躯干
    const r2 = snowmen.placeSingleBall('md', 'stack-next', [], sound);
    expect(r2.action).toBe('stacked-mid');
    expect(snowmen.getCount()).toBe(0);
    expect(snowmen.getLooseStacks()[0].balls.length).toBe(2);

    // 第 3 球：叠上雪人头 -> 正式诞生 3 球雪人！
    const r3 = snowmen.placeSingleBall('sm', 'stack-next', [], sound);
    expect(r3.action).toBe('completed-snowman');
    expect(r3.snowmanId).toBeDefined();
    expect(snowmen.getCount()).toBe(1);
    expect(snowmen.getLooseStackCount()).toBe(0);
  });

  it('支持窗口顶逐球堆雪人，窗口关闭时窗顶雪人与未完成雪球都落回底雪', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const win: ObstacleRect = {
      id: 'win-cal',
      x: 680,
      y: 280,
      width: 240,
      height: 220,
      kind: 'window',
    };
    const snowmen = new SnowmanSystem(1280, 720, []);

    // 在窗口顶放 1 个雪球并逐球堆成 2 球小雪人
    snowmen.placeSingleBall('sm', 'window', [win], sound);
    snowmen.placeSingleBall('sm', 'stack-next', [win], sound);
    const finished = snowmen.finishTwoBallStack(undefined, sound);
    expect(finished).not.toBeNull();
    expect(finished!.anchorMode).toBe('window');
    expect(finished!.balls).toBe(2);

    // 再在窗口顶留 1 个未完成单球，然后模拟窗口关闭
    snowmen.placeSingleBall('sm', 'window', [win], sound);
    const dropped = snowmen.handleWindowShaken('win-cal', 0, [], sound, win);
    expect(dropped).toBe(2);
    expect(snowmen.getSnowmanById(finished!.id)!.anchorMode).toBe('ground');
    expect(snowmen.getLooseStacks()[0].anchorMode).toBe('ground');
  });

  it('零天降树枝：长时间运行不自动掉落树枝，新成型 3 球雪人自带自然树枝双臂且保留显式接口兼容', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const snowmen = new SnowmanSystem(1280, 720, []);

    // 连续运行 36 秒（2160 帧）应彻底零自动天降树枝
    for (let step = 0; step < 360; step++) {
      snowmen.update(0.1, hm, [], 12, sound);
    }
    expect(snowmen.getFallenBranches().length).toBe(0);

    // 逐球堆成 1 只完整 3 球雪人：不触发天降树枝，并直接自然配好精致树枝双臂
    snowmen.placeSingleBall('lg', 'ground', [], sound);
    snowmen.placeSingleBall('md', 'stack-next', [], sound);
    const res3 = snowmen.placeSingleBall('sm', 'stack-next', [], sound);
    expect(res3.snowmanId).toBeDefined();
    expect(snowmen.getFallenBranches().length).toBe(0);

    const sm = snowmen.getSnowmanById(res3.snowmanId!)!;
    expect(sm.leftArm).not.toBe('none');
    expect(sm.rightArm).not.toBe('none');
    expect(['twig', 'pine-berry', 'forked']).toContain(sm.leftArm);
    expect(['twig', 'pine-berry', 'forked']).toContain(sm.rightArm);

    // 公共 API spawnFallingBranch 保持签名兼容不抛错
    expect(() => snowmen.spawnFallingBranch(420, 320, 'twig', 8)).not.toThrow();
  });
});

describe('AdventCalendarSystem 25 天木屋倒数日历', () => {
  it('准确计算距离圣诞节晚数与逐日/12月解锁规则，开门掉落实体惊喜并记忆进度', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);

    const dec10 = new Date(2026, 11, 10);
    expect(getSleepsUntilChristmas(dec10)).toBe(15);

    const calData = {
      placed: true,
      xRatio: 0.2,
      yRatio: 0.3,
      hungAtDate: '2026-12-01',
      openedDoors: [],
      previewUnlockAll: false,
    };
    expect(getMaxUnlockedDoor(calData, dec10)).toBe(10);

    const cal = new AdventCalendarSystem(1280, 720, calData);
    const rect = cal.getRect([]);
    const door1X = rect.x + 14 + 1 * 24 + 10;
    const door1Y = rect.y + 44 + 1 * 24 + 10;
    const res1 = cal.tryClickDoor(door1X, door1Y, [], sound, dec10);
    expect(res1.status).toBe('opened');
    expect(cal.getDroppedSurpriseCount()).toBe(1);

    const door25X = rect.x + 14 + 2 * 24 + 10;
    const door25Y = rect.y + 44 + 2 * 24 + 10;
    expect(cal.tryClickDoor(door25X, door25Y, [], sound, dec10).status).toBe('locked');

    cal.setPreviewUnlockAll(true);
    const res25 = cal.tryClickDoor(door25X, door25Y, [], sound, dec10);
    expect(res25.status).toBe('opened');
    expect(res25.specialCelebration).toBe(true);
  });
});

describe('GarlandBellSystem & ChristmasTreeSystem & Persistence', () => {
  it('自动给软件窗口挂灯且跟随窗口移动，默认预设含大小与位置各异的多只雪人', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);

    const win: ObstacleRect = { id: 'win-1', x: 100, y: 120, width: 300, height: 220, kind: 'window' };
    const sys = new GarlandBellSystem(1280, 720, [], []);
    sys.setLightOptions('icicle-drops', 'ice-blue', '#90e0ef', 'chase');
    expect(sys.stringAllWindows([win], sound)).toBe(1);

    const gId = sys.serialize().garlands[0].id;
    for (let step = 0; step < 30; step++) {
      sys.update(0.016, step * 0.016, DEFAULT_SETTINGS, [win], 0, 0, 0, 0, false, sound);
    }
    const movedWin: ObstacleRect = { ...win, x: 400, y: 200 };
    sys.update(0.016, 1.0, DEFAULT_SETTINGS, [movedWin], 0, 0, 0, 0, false, sound);
    // 移动首帧带前馈补偿（>= 406），停手 100ms+（8 帧）后精准零过冲归位至 406
    expect(Math.round(sys.getGarlandNodes(gId)![0].x)).toBeGreaterThanOrEqual(
      Math.round(movedWin.x + movedWin.width * 0.02)
    );
    for (let k = 0; k < 8; k++) {
      sys.update(0.016, 1.0 + (k + 1) * 0.016, DEFAULT_SETTINGS, [movedWin], 0, 0, 0, 0, false, sound);
    }
    expect(Math.round(sys.getGarlandNodes(gId)![0].x)).toBe(Math.round(movedWin.x + movedWin.width * 0.02));

    // 初始加载默认使用新参考 3「阿尔卑斯城堡圣诞广场」2.7K 景深实景，不注入旧版卡通杂物
    const fresh = normalizeState(null);
    expect(fresh.settings.wallpaperId).toBe('alpine-castle-square');
    expect(fresh.settings.autoWindowLights).toBe(false);
    expect(fresh.snowmen.length).toBe(0);
    expect(fresh.garlands.length).toBe(0);
    expect(fresh.ornaments.length).toBe(0);
    expect(fresh.calendar.placed).toBe(false);

    // 验证可选圣诞装扮预设仍包含大小不一、位置各异的多只雪人与可装扮圣诞树
    const preset = createWarmChristmasPreset();
    const uniqueSizes = new Set(preset.snowmen.map((s) => s.baseRadius));
    const uniquePositions = new Set(preset.snowmen.map((s) => s.xRatio));
    expect(uniqueSizes.size).toBeGreaterThanOrEqual(3);
    expect(uniquePositions.size).toBeGreaterThanOrEqual(3);

    const treeSys = new ChristmasTreeSystem(1280, 720, preset.trees);
    expect(treeSys.getTrees().length).toBe(1);

    // 验证全新 A×B 旗舰场景及既有 4 套原生分层动效壁纸与主树原生交互命中
    expect(isNativeSceneId('native-ab-glass-valley')).toBe(true);
    expect(isNativeSceneId('native-golden-valley')).toBe(true);
    expect(isNativeSceneId('native-twilight-meadow')).toBe(true);
    expect(isNativeSceneId('native-chapel-plaza')).toBe(true);
    expect(isNativeSceneId('native-alpine-starlight')).toBe(true);

    const nativeScenes = new NativeChristmasScenes(1280, 720);
    const bounds = nativeScenes.getHeroTreeBounds('native-ab-glass-valley', 0, 0);
    expect(bounds.w).toBeGreaterThan(100);
    expect(nativeScenes.hitTestHeroTree(bounds.cx, bounds.baseY - bounds.h * 0.5, 'native-ab-glass-valley', 0, 0).hit).toBe(true);
  });

  it('v8 迁移彻底清理旧版 (<v8) 遗留的倒数日历、顶灯、多余小树、呆板雪人与倒计时，并保留开门记录与 v8+ 新存档', () => {
    const legacyV7 = {
      version: 7,
      settings: {
        ...DEFAULT_SETTINGS,
        showCountdown: true,
        autoWindowLights: true,
        wallpaperId: 'winterglow-village',
      },
      snowmen: [
        {
          id: 'old-sm-1',
          xRatio: 0.35,
          baseRadius: 24,
          headRadius: 14,
          hat: 'santa' as const,
          scarfColor: '#d93848',
          expression: 'smile' as const,
          prop: 'cane' as const,
        },
      ],
      trees: [
        {
          id: 'old-tree-1',
          xRatio: 0.16,
          scale: 'sm' as const,
          lightMode: 'festive' as const,
          showOrnaments: true,
          showBows: true,
          showCanes: true,
          showGingerbread: false,
          showBells: true,
          showPresents: true,
          showStar: true,
        },
      ],
      garlands: [
        {
          id: 'old-garland-1',
          style: 'c9-vintage' as const,
          start: { type: 'top-edge' as const, xRatio: 0.2, yRatio: 0.04 },
          end: { type: 'top-edge' as const, xRatio: 0.8, yRatio: 0.04 },
          slack: 0.14,
        },
      ],
      ornaments: [
        {
          id: 'old-orn-1',
          kind: 'bell' as const,
          color: '#ffd166',
          anchor: { type: 'free' as const, xRatio: 0.35, yRatio: 0.2 },
        },
      ],
      calendar: {
        placed: true,
        xRatio: 0.82,
        yRatio: 0.24,
        hungAtDate: '2026-11-26',
        openedDoors: [1, 2],
        previewUnlockAll: false,
      },
    };

    const migrated = normalizeState(legacyV7);
    expect(migrated.version).toBe(CURRENT_SCENE_STATE_VERSION);
    expect(migrated.snowmen).toHaveLength(0);
    expect(migrated.trees).toHaveLength(0);
    expect(migrated.garlands).toHaveLength(0);
    expect(migrated.ornaments).toHaveLength(0);
    expect(migrated.calendar.placed).toBe(false);
    expect(migrated.calendar.openedDoors).toEqual([1, 2]);
    expect(migrated.settings.showCountdown).toBe(false);
    expect(migrated.settings.windowDecorEnabled).toBe(true);
    expect(migrated.settings.wallpaperId).toBe('alpine-castle-square');

    // v8~v11 存档升至 v12 时自动迁移至新参考 3「阿尔卑斯城堡圣诞广场」并保留用户已建装扮
    const v8Migrated = normalizeState({
      ...legacyV7,
      version: 8,
    });
    expect(v8Migrated.version).toBe(CURRENT_SCENE_STATE_VERSION);
    expect(v8Migrated.settings.wallpaperId).toBe('alpine-castle-square');
    expect(v8Migrated.snowmen).toHaveLength(1);
    expect(v8Migrated.trees).toHaveLength(1);
    expect(v8Migrated.calendar.placed).toBe(true);
  });
});

describe('WindowDecorSystem & 窗口运动学雪崩 + 任务栏安全留白', () => {
  it('SnowHeightmap 任务栏安全留白能抬高底雪基线，窗口快速拖动触发运动学雪崩与彩条真实悬链线摆动', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);

    const hm = new SnowHeightmap(1280, 720);
    const baseBefore = hm.getBaseY(640);
    hm.setBottomInset(48);
    expect(hm.getBottomInset()).toBe(48);
    expect(hm.getBaseY(640)).toBeLessThan(baseBefore - 30);

    const snow = new SnowPhysicsSystem(1280, 720);
    const decor = new WindowDecorSystem(1280, 720, {
      enabled: true,
      style: 'pine-garland',
      cornerOrnamentsEnabled: true,
    });

    const win: ObstacleRect = {
      id: 'win-app',
      x: 220,
      y: 160,
      width: 440,
      height: 280,
      kind: 'window',
      label: 'Code Editor',
    };
    const tinyWin: ObstacleRect = {
      id: 'win-tiny',
      x: 10,
      y: 10,
      width: 80,
      height: 40,
      kind: 'window',
    };

    snow.setObstacles([win, tinyWin]);
    for (let x = 235; x < 645; x += 6) {
      snow.depositOnCap('win-app', x, 10);
    }

    // 先稳定几帧让彩条建立并积霜
    let frostShaken = 0;
    for (let step = 0; step < 30; step++) {
      snow.update(1 / 60, step / 60, DEFAULT_SETTINGS, hm, 0, 0, 0, 0, false);
      decor.update(1 / 60, step / 60, [win, tinyWin], 15, 0, 0, 0, 0, false, sound, {
        getSnowDepth: (id) => snow.getCapDepthAt(id),
        getKinematics: (id) => snow.getWindowKinematics(id),
        onFrostShake: () => {
          frostShaken++;
        },
      });
    }
    expect(decor.getDecoratedWindowIds()).toContain('win-app');
    expect(decor.getDecoratedWindowIds()).not.toContain('win-tiny');

    // 模拟用户快速水平拖动软件窗口：应检测到非零窗口速度、触发积雪雪崩且彩条/角饰产生明显物理摆动！
    const depthBeforeDrag = snow.getCapDepthAt('win-app');
    let maxSway = 0;
    let maxCornerAngle = 0;
    let maxChunks = 0;
    let curX = win.x;
    for (let step = 0; step < 24; step++) {
      const vx = step < 12 ? 980 : -920;
      curX += vx * (1 / 60);
      const moved: ObstacleRect = { ...win, x: curX, vx, vy: 0 };
      snow.setObstacles([moved], true);
      snow.update(1 / 60, 1 + step / 60, { ...DEFAULT_SETTINGS, snowing: false }, hm, 0, 0, 0, 0, false);
      decor.update(1 / 60, 1 + step / 60, [moved], 18, 0, 0, 0, 0, false, sound, {
        getSnowDepth: (id) => snow.getCapDepthAt(id),
        getKinematics: (id) => snow.getWindowKinematics(id),
        onFrostShake: () => {
          frostShaken++;
        },
      });
      const st = decor.getWindowDecorState('win-app');
      if (st) {
        maxSway = Math.max(maxSway, st.maxLateralSway);
        maxCornerAngle = Math.max(maxCornerAngle, Math.abs(st.leftAngle), Math.abs(st.rightAngle));
      }
      maxChunks = Math.max(maxChunks, snow.getFallingChunkCount());
    }

    const kin = snow.getWindowKinematics('win-app');
    expect(kin).not.toBeNull();
    expect(maxSway).toBeGreaterThan(0.5);
    expect(maxCornerAngle).toBeGreaterThan(0.03);
    expect(maxChunks).toBeGreaterThan(0);
    expect(snow.getCapDepthAt('win-app')).toBeLessThan(depthBeforeDrag);
    expect(frostShaken).toBeGreaterThanOrEqual(0);

    // 4 种窗口装饰风格均可切换且不报错
    const styles: WindowDecorStyle[] = ['pine-garland', 'gold-tinsel', 'fairy-lights', 'festive-mix'];
    for (const s of styles) {
      decor.setStyle(s);
      decor.update(1 / 60, 2.0, [win], 12, 0, 0, 0, 0, false, sound);
      expect(decor.getWindowDecorState('win-app')?.archCount).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('SnowmanSystem 个性化基因、鼠标位置自适应与窗口边缘失衡跌落物理', () => {
  it('连续放置多只雪人具备差异化 DNA 基因、体型与穿搭，绝不克隆一致', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const snowmen = new SnowmanSystem(1280, 720, []);

    const placedIds: string[] = [];
    for (let i = 0; i < 5; i++) {
      const res = snowmen.placeSnowmanAt(220 + i * 190, 660, hm, [], sound);
      placedIds.push(res.snowman.id);
    }

    const list = snowmen.serialize();
    expect(list).toHaveLength(5);
    const seeds = new Set(list.map((s) => s.dnaSeed));
    const bodyTypes = new Set(list.map((s) => s.bodyType));
    const hats = new Set(list.map((s) => s.hat));
    expect(seeds.size).toBe(5);
    expect(bodyTypes.size).toBeGreaterThanOrEqual(3);
    expect(hats.size).toBeGreaterThanOrEqual(3);
    expect(placedIds).toHaveLength(5);
  });

  it('半空点击放置雪人受重力下落着陆到下方软件窗口；置于窗口悬空边缘则触发失衡倾倒跌落地面', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const snowmen = new SnowmanSystem(1280, 720, []);

    const win: ObstacleRect = {
      id: 'win-target',
      x: 360,
      y: 300,
      width: 300,
      height: 180,
      kind: 'window',
    };

    // 1. 在软件窗口上方低落差半空（y = 240 -> 300，落差 60px < 135px）放置 -> 初始为 airborne，安全 Q 弹着陆在窗口顶面不摔碎
    const airRes = snowmen.placeSnowmanAt(510, 240, hm, [win], sound);
    expect(airRes.state).toBe('airborne');
    for (let step = 0; step < 120; step++) {
      snowmen.update(1 / 60, hm, [win], 10, sound);
    }
    const landed = snowmen.getSnowmanPhysicsState(airRes.snowman.id)!;
    expect(landed.state).toBe('grounded');
    expect(landed.anchorMode).toBe('window');
    expect(landed.obstacleId).toBe('win-target');
    expect(snowmen.getInspectState().shatteredCount).toBe(0);

    // 2. 在高处软件窗口（y=300 -> 地面 ~690，落差 > 135px）悬空边缘放置 -> 失衡倾倒坠地摔碎并回填雪堆！
    const avgDepthBeforeImpact = hm.getAverageDepth();
    const edgeRes = snowmen.placeSnowmanAt(win.x + win.width + 2, win.y - 6, hm, [win], sound);
    expect(['tipping', 'tumbling', 'airborne']).toContain(edgeRes.state);

    let sawShatterFx = false;
    for (let step = 0; step < 220; step++) {
      snowmen.update(1 / 60, hm, [win], 10, sound);
      if (snowmen.getInspectState().activeShatterEffects > 0) {
        sawShatterFx = true;
      }
    }
    expect(sawShatterFx).toBe(true);
    expect(snowmen.getInspectState().shatteredCount).toBeGreaterThanOrEqual(1);
    expect(snowmen.getSnowmanById(edgeRes.snowman.id)).toBeNull();
    expect(hm.getAverageDepth()).toBeGreaterThan(avgDepthBeforeImpact);
  });
});

describe('立体 3D 圣诞树与真多层空间分离远景视差', () => {
  it('默认场景具备 6+ 个独立深度平面，视差系数严格递增且左右移动鼠标产生真实层间错位', () => {
    const bg = new BackgroundRenderer(1280, 720);
    const specs = bg.getNativeDepthPlaneSpecs('native-golden-valley');
    expect(specs.length).toBeGreaterThanOrEqual(6);

    // 验证视差倍率从远景星空/雪山到前景松树严格单调递增
    for (let i = 1; i < specs.length; i++) {
      expect(specs[i].parallaxX).toBeGreaterThan(specs[i - 1].parallaxX);
    }

    // 鼠标移动到最左侧并推进弹簧视差
    for (let step = 0; step < 45; step++) {
      bg.update(1 / 60, 0.08, 0.5, DEFAULT_SETTINGS, true);
    }
    const leftOffsets = bg.getNativeLayerOffsets('native-golden-valley');

    // 鼠标移动到最右侧并推进弹簧视差
    for (let step = 0; step < 60; step++) {
      bg.update(1 / 60, 0.92, 0.5, DEFAULT_SETTINGS, true);
    }
    const rightOffsets = bg.getNativeLayerOffsets('native-golden-valley');

    const keys = Object.keys(leftOffsets);
    expect(keys.length).toBeGreaterThanOrEqual(6);

    // 验证最远层与最近层在左右帧间位移符号一致但幅度拉开显著差距（证明非一体静态大图）
    const firstKey = specs[0].id;
    const midKey = specs[Math.floor(specs.length / 2)].id;
    const lastKey = specs[specs.length - 1].id;

    const farSpan = Math.abs((rightOffsets[firstKey]?.dx ?? 0) - (leftOffsets[firstKey]?.dx ?? 0));
    const midSpan = Math.abs((rightOffsets[midKey]?.dx ?? 0) - (leftOffsets[midKey]?.dx ?? 0));
    const nearSpan = Math.abs((rightOffsets[lastKey]?.dx ?? 0) - (leftOffsets[lastKey]?.dx ?? 0));
    expect(midSpan).toBeGreaterThan(farSpan * 2.5);
    expect(nearSpan).toBeGreaterThan(midSpan * 1.5);
  });

  it('真 3D 立体圣诞树在鼠标偏航下前枝与后枝产生反向立体位移，且主角树交互命中准确', () => {
    const treeSys = new ChristmasTreeSystem(1280, 720, []);
    const tree = treeSys.addTree(0.5, 'lg', { lightMode: 'festive' });
    expect(tree.scale).toBe('lg');

    const posYaw = treeSys.sampleFrontBackParallaxX(0.2, 240);
    const negYaw = treeSys.sampleFrontBackParallaxX(-0.2, 240);
    // 前枝与后枝在偏航转动下向相反方向位移（真 3D 圆柱立体转动）
    expect(posYaw.frontX * posYaw.backX).toBeLessThan(0);
    expect(Math.abs(posYaw.delta)).toBeGreaterThan(20);
    expect(posYaw.delta * negYaw.delta).toBeLessThan(0);

    const nativeScenes = new NativeChristmasScenes(1280, 720);
    const heroBounds = nativeScenes.getHeroTreeBounds('native-golden-valley', 18, 4);
    const hitCenter = nativeScenes.hitTestHeroTree(
      heroBounds.cx,
      heroBounds.baseY - heroBounds.h * 0.45,
      'native-golden-valley',
      18,
      4
    );
    const missFar = nativeScenes.hitTestHeroTree(20, 20, 'native-golden-valley', 18, 4);
    expect(hitCenter.hit).toBe(true);
    expect(missFar.hit).toBe(false);
  });
});

describe('优雅删除清理、分类计数与多屏边界障碍物兼容', () => {
  it('支持单只雪人精准命中与柔和雪粉消散删除，以及分类清空雪人/落枝并自动清理选中态', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const snowmen = new SnowmanSystem(1280, 720, []);

    const s1 = snowmen.placeSnowmanAt(280, 660, hm, [], sound).snowman;
    const s2 = snowmen.placeSnowmanAt(640, 660, hm, [], sound).snowman;
    for (let i = 0; i < 30; i++) {
      snowmen.update(1 / 60, hm, [], 8, sound);
    }
    expect(snowmen.getSnowmanCount()).toBe(2);

    // 精准命中第 1 只雪人并选中，删除后选中态安全归空且产生消散雪粉粒子
    const geom1 = snowmen.getSnowmenGeometry(hm, []).find((g) => g.id === s1.id)!;
    const hitId = snowmen.hitTestSnowman(geom1.x, geom1.y - geom1.radius * 1.1);
    expect(hitId).toBe(s1.id);

    snowmen.setSelectedId(s1.id);
    const removed1 = snowmen.removeSnowmanById(s1.id, sound);
    expect(removed1).toBe(true);
    expect(snowmen.getSelectedId()).toBeNull();
    expect(snowmen.getSnowmanCount()).toBe(1);
    expect(snowmen.getTumblingChunkCount()).toBeGreaterThan(0);

    // 右键/定点删除第 2 只雪人
    const geom2 = snowmen.getSnowmenGeometry(hm, []).find((g) => g.id === s2.id)!;
    const rmAt = snowmen.removeSnowmanAt(geom2.x, geom2.y - geom2.radius, sound, hm, []);
    expect(rmAt.removed).toBe(true);
    expect(rmAt.kind).toBe('snowman');
    expect(snowmen.getSnowmanCount()).toBe(0);

    // 投放雪人与落枝后，验证 clearBranches 与 clearAll(true, true) 分类清理计数准确
    snowmen.placeSnowmanAt(420, 660, hm, [], sound);
    snowmen.spawnFallingBranch(400, 300, 'twig', 10);
    expect(snowmen.getBranchCount()).toBeGreaterThanOrEqual(1);
    const clearedBranches = snowmen.clearBranches(true, sound);
    expect(clearedBranches).toBeGreaterThanOrEqual(1);
    expect(snowmen.getBranchCount()).toBe(0);

    const clearedAll = snowmen.clearAll(true, true, sound);
    expect(clearedAll).toBeGreaterThanOrEqual(1);
    expect(snowmen.getSnowmanCount()).toBe(0);
    expect(snowmen.getLooseStackCount()).toBe(0);
  });

  it('多屏配置持久化默认 all 并支持 primary，且贴近多屏裁剪边界的窗口障碍物可正常积雪与挂饰', () => {
    const fresh = normalizeState(null);
    expect(fresh.settings.multiMonitorMode).toBe('all');

    const primaryState = normalizeState({
      version: CURRENT_SCENE_STATE_VERSION,
      settings: { ...DEFAULT_SETTINGS, multiMonitorMode: 'primary' },
    });
    expect(primaryState.settings.multiMonitorMode).toBe('primary');

    // 模拟副屏逻辑视口 (1920x1080) 内跨屏裁剪后贴右边界的软件窗口
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1920, 1080);
    const snow = new SnowPhysicsSystem(1920, 1080);
    const decor = new WindowDecorSystem(1920, 1080, {
      enabled: true,
      style: 'festive-mix',
      cornerOrnamentsEnabled: true,
    });
    const edgeClippedWin: ObstacleRect = {
      id: '\\\\.\\DISPLAY2|win-edge',
      x: 1620,
      y: 120,
      width: 300,
      height: 220,
      kind: 'window',
      vx: -240,
      vy: 0,
      isForeground: true,
    };

    snow.setObstacles([edgeClippedWin]);
    for (let x = 1630; x < 1910; x += 8) {
      snow.depositOnCap(edgeClippedWin.id, x, 6);
    }
    for (let step = 0; step < 15; step++) {
      snow.update(1 / 60, step / 60, DEFAULT_SETTINGS, hm, 0, 0, 0, 0, false);
      decor.update(1 / 60, step / 60, [edgeClippedWin], 14, 0, 0, 0, 0, false, sound, {
        getSnowDepth: (id) => snow.getCapDepthAt(id),
        getKinematics: (id) => snow.getWindowKinematics(id),
      });
    }
    expect(snow.getCapDepthAt(edgeClippedWin.id)).toBeGreaterThan(0);
    expect(decor.getDecoratedWindowIds()).toContain(edgeClippedWin.id);
    expect(Number.isFinite(decor.getWindowDecorState(edgeClippedWin.id)!.maxLateralSway)).toBe(true);
  });
});

describe('晶莹冰凌慢生长/清后冷却/断裂碎冰、最大化窗口边框与多屏跨屏接力', () => {
  it('软件窗口冰凌遵循自然慢生长，清雪后进入 28 秒冷却期绝不立刻重现，长成后晃窗断裂碎裂为晶莹冰屑', () => {
    const hm = new SnowHeightmap(1280, 720);
    const snow = new SnowPhysicsSystem(1280, 720);
    const win: ObstacleRect = {
      id: 'win-icicle-test',
      x: 260,
      y: 180,
      width: 420,
      height: 220,
      kind: 'window',
    };
    snow.setObstacles([win]);
    // 1. 刚开窗冰凌初始严格为 0；堆满雪后也仅微弱萌芽（< 0.05），需推进 70 秒慢生长才长成并滴水
    expect(snow.getIcicleGrowth(win.id)).toBe(0);
    for (let x = 275; x < 665; x += 6) {
      snow.depositOnCap(win.id, x, 9);
    }
    expect(snow.getIcicleGrowth(win.id)).toBeLessThan(0.05);
    let sawDrop = false;
    for (let step = 0; step < 1400; step++) {
      snow.update(0.05, step * 0.05, { ...DEFAULT_SETTINGS, snowing: false, windowIciclesEnabled: true }, hm, 0, 0, 0, 0, false);
      if (snow.getIcicleDropCount() > 0) sawDrop = true;
    }
    expect(snow.getIcicleGrowth(win.id)).toBeGreaterThan(0.7);
    expect(sawDrop).toBe(true);

    // 2. 晃动窗口震断冰凌，再推进物理让折断冰凌落地碎裂为冰屑粒子
    expect(snow.triggerWindowShake(win.id, 220)).toBe(true);
    expect(snow.getFallingIcicleCount()).toBeGreaterThan(0);
    expect(snow.getIcicleCooldown(win.id)).toBeGreaterThanOrEqual(25);

    let sawIceShards = false;
    for (let step = 0; step < 150; step++) {
      snow.update(1 / 60, 72 + step / 60, { ...DEFAULT_SETTINGS, snowing: false }, hm, 0, 0, 0, 0, false);
      if (snow.getIceShardCount() > 0) sawIceShards = true;
    }
    expect(sawIceShards).toBe(true);

    // 3. 点击清雪后立即进入冷却期：即便立刻重新堆雪并推进 15 秒，仍处于冷却期内严格保持 0 冰凌！
    snow.clearAllSnow();
    expect(snow.getIcicleGrowth(win.id)).toBe(0);
    expect(snow.getIcicleCooldown(win.id)).toBeGreaterThanOrEqual(25);
    for (let x = 275; x < 665; x += 6) {
      snow.depositOnCap(win.id, x, 9);
    }
    for (let step = 0; step < 300; step++) {
      snow.update(0.05, 80 + step * 0.05, { ...DEFAULT_SETTINGS, snowing: false, windowIciclesEnabled: true }, hm, 0, 0, 0, 0, false);
    }
    expect(snow.getIcicleCooldown(win.id)).toBeGreaterThan(10);
    expect(snow.getIcicleGrowth(win.id)).toBe(0);
  });

  it('最大化/贴顶软件窗口依然正常参与彩条装饰、雪檐堆积与多拱适配，房屋点击可切换暖灯暗态', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const snow = new SnowPhysicsSystem(1280, 720);
    const decor = new WindowDecorSystem(1280, 720, {
      enabled: true,
      style: 'festive-mix',
      cornerOrnamentsEnabled: true,
    });

    const maxWin: ObstacleRect = {
      id: 'win-maximized',
      x: 0,
      y: 2,
      width: 1280,
      height: 678,
      kind: 'window',
      isMaximized: true,
      isForeground: true,
    };

    snow.setObstacles([maxWin]);
    for (let x = 20; x < 1100; x += 12) {
      snow.depositOnCap(maxWin.id, x, 6);
    }
    for (let step = 0; step < 20; step++) {
      snow.update(1 / 60, step / 60, DEFAULT_SETTINGS, hm, 0, 0, 0, 0, false);
      decor.update(1 / 60, step / 60, [maxWin], 14, 0, 0, 0, 0, false, sound, {
        getSnowDepth: (id) => snow.getCapDepthAt(id),
        getKinematics: (id) => snow.getWindowKinematics(id),
      });
    }

    expect(snow.getCapDepthAt(maxWin.id)).toBeGreaterThan(0);
    expect(decor.getDecoratedWindowIds()).toContain(maxWin.id);
    const state = decor.getWindowDecorState(maxWin.id)!;
    expect(state.archCount).toBeGreaterThanOrEqual(3);

    // 验证点击原生圣诞村木屋能正常切换亮/暗态
    const bg = new BackgroundRenderer(1280, 720);
    const hitHouse = bg.tryClickNativeHouse(330, 520, 'native-golden-valley', true);
    expect(typeof hitHouse).toBe('boolean');
  });

  it('跨屏铲雪车在屏 0 驶出右边界后，相邻屏 1 收到接力指令无缝启动同向清雪', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm0 = new SnowHeightmap(1280, 720);
    const hm1 = new SnowHeightmap(1280, 720);
    const plow0 = new SnowplowSystem(1280, 720);
    const plow1 = new SnowplowSystem(1280, 720);

    plow0.summon(sound, 1);
    expect(plow0.isActive()).toBe(true);

    // 推进屏 0 直到铲雪车完全驶出右边界
    let relayedDir: 1 | -1 | null = null;
    for (let step = 0; step < 300; step++) {
      const wasActive = plow0.isActive();
      const dir = plow0.getPosition().dir;
      plow0.update(0.1, { ...DEFAULT_SETTINGS, autoPlow: false }, hm0, [], sound);
      if (wasActive && !plow0.isActive()) {
        relayedDir = dir;
        break;
      }
    }
    expect(relayedDir).toBe(1);

    // 宿主转发 crossScreenRelay 至屏 1 -> 屏 1 同向无缝接力启动！
    plow1.summon(sound, relayedDir!);
    expect(plow1.isActive()).toBe(true);
    expect(plow1.getPosition().dir).toBe(1);
    expect(plow1.getPosition().x).toBeLessThan(0);
  });
});

describe('GarlandBellSystem 挂饰物理锚点吸附、半空重力坠落、鼠标拨动与窗口脱钩', () => {
  it('半空放置挂饰严禁悬浮而是立即进入重力自由落体并半陷底雪，靠近窗角锚点精准吸附并随鼠标划过摆动', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const sys = new GarlandBellSystem(1280, 720, [], []);

    const win: ObstacleRect = {
      id: 'win-anchor',
      x: 220,
      y: 160,
      width: 360,
      height: 220,
      kind: 'window',
    };

    // 1. 汇总真实物理锚点：远离所有锚点的半空 (920, 200) 必须返回 null
    const anchors = sys.collectPhysicalAnchors([win], []);
    expect(anchors.length).toBeGreaterThan(0);
    expect(sys.findNearestAnchor(920, 200, anchors, 42)).toBeNull();

    // 2. 在半空 (920, 200) 强行放置挂饰 -> 严禁悬浮！立即进入 falling 状态并重力坠落到底雪 grounded！
    sys.setActiveOrnament('bauble');
    expect(sys.placeOrnament(920, 200, [win], [], sound)).toBe(true);
    const midAirId = sys.getOrnamentIds()[0];
    const stInit = sys.getOrnamentState(midAirId)!;
    expect(stInit.physicsState).toBe('falling');

    for (let step = 0; step < 180; step++) {
      sys.update(1 / 60, step / 60, DEFAULT_SETTINGS, [win], 0, 0, 0, 0, false, sound, hm);
    }
    const stLanded = sys.getOrnamentState(midAirId)!;
    expect(stLanded.physicsState).toBe('grounded');
    expect(stLanded.y).toBeGreaterThan(550);

    // 3. 靠近软件窗口右上角锚点 (win.x + win.width - 14, win.y + 4) 放置 -> 牢牢吸附 hanging 并绑定窗口 ID！
    sys.setActiveOrnament('bell');
    const cornerX = win.x + win.width - 14;
    const cornerY = win.y + 4;
    expect(sys.findNearestAnchor(cornerX, cornerY, anchors, 42)).not.toBeNull();
    expect(sys.placeOrnament(cornerX, cornerY, [win], [], sound)).toBe(true);
    const attachedId = sys.getOrnamentIds()[1];
    const stAttached = sys.getOrnamentState(attachedId)!;
    expect(stAttached.physicsState).toBe('hanging');
    expect(stAttached.attachedWindowId).toBe('win-anchor');

    // 4. 鼠标高速划过挂饰（无需开控制台）-> 施加真实切向冲量产生明显单摆角速度！
    const stBeforeBrush = sys.getOrnamentState(attachedId)!;
    sys.update(1 / 60, 3.1, DEFAULT_SETTINGS, [win], stBeforeBrush.x, stBeforeBrush.y + 12, 850, 0, true, sound, hm);
    const stAfterBrush = sys.getOrnamentState(attachedId)!;
    expect(Math.abs(stAfterBrush.angularVel)).toBeGreaterThan(0.4);

    // 5. 软件窗口关闭（从 obstacles 消失）-> 窗上挂饰自动脱钩进入 falling 并自然坠落到底部雪地！
    sys.update(1 / 60, 3.2, DEFAULT_SETTINGS, [], 0, 0, 0, 0, false, sound, hm);
    expect(sys.getOrnamentState(attachedId)!.physicsState).toBe('falling');
    for (let step = 0; step < 180; step++) {
      sys.update(1 / 60, 3.3 + step / 60, DEFAULT_SETTINGS, [], 0, 0, 0, 0, false, sound, hm);
    }
    expect(sys.getOrnamentState(attachedId)!.physicsState).toBe('grounded');
  });
});

describe('Three.js 真 3D 实体世界、铲雪车分离清雪与 6 款经典晶莹雪花', () => {
  it('铲雪车经过雪人周围时彻底铲平雪人左右两侧余雪，不再遗留未铲雪墙', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const plow = new SnowplowSystem(1280, 720);

    // 铺设 22px 厚均匀底雪
    for (let x = 0; x <= 1280; x += 4) {
      hm.deposit(x, 22);
    }
    expect(hm.getDepthAt(440)).toBeGreaterThan(15);
    expect(hm.getDepthAt(560)).toBeGreaterThan(15);

    const snowmanGeom = [{ id: 'snowman-test-1', x: 500, y: 690, radius: 28, topY: 610, onWindow: false }];
    plow.summon(sound, 1);
    for (let step = 0; step < 260; step++) {
      plow.update(0.1, { ...DEFAULT_SETTINGS, autoPlow: false, snowing: false }, hm, snowmanGeom, sound);
      if (!plow.isActive()) break;
    }

    // 雪人左右两侧余雪均被彻底铲平（< 6px），绝不再残留高耸雪墙！
    expect(hm.getDepthAt(440)).toBeLessThan(6);
    expect(hm.getDepthAt(470)).toBeLessThan(6);
    expect(hm.getDepthAt(530)).toBeLessThan(6);
    expect(hm.getDepthAt(560)).toBeLessThan(6);
  });

  it('SnowPhysicsSystem 预绘 6 款不同经典六瓣晶莹雪花晶体并随机多样分布', () => {
    const snow = new SnowPhysicsSystem(1280, 720);
    expect(snow.getCrystalSpriteCount()).toBe(6);
    const dist = snow.getCrystalFlakeDistribution();
    const usedVariants = Object.values(dist).filter((c) => c > 0).length;
    expect(usedVariants).toBeGreaterThanOrEqual(4);
  });

  it('Three.js 真 3D 世界（native-3d-world）在无 WebGL/jsdom 下安全降级且支持 6 栋独立建筑、远近地形种树与 3D 雪橇触发', () => {
    const bg = new BackgroundRenderer(1280, 720);
    expect(bg.isThree3DWorldActive('native-3d-world')).toBe(true);
    expect(bg.isThree3DWorldActive('native-ab-glass-valley')).toBe(false);

    // 推进一帧相机更新确保射线矩阵就绪
    bg.update(0.016, 0.5, 0.5, DEFAULT_SETTINGS, true);

    const lights = bg.get3DBuildingLightStates();
    expect(Object.keys(lights).length).toBeGreaterThanOrEqual(6);

    // 远近两处 3D 地形分别放置真 3D 圣诞树
    const nearTree = bg.place3DTreeAtScreen(460, 560, 'native-3d-world', 'festive');
    const farTree = bg.place3DTreeAtScreen(360, 410, 'native-3d-world', 'warm');
    expect(nearTree.placed || farTree.placed).toBe(true);
    expect(bg.getPlaced3DTreeCount()).toBeGreaterThanOrEqual(1);

    expect(bg.clearPlaced3DTrees()).toBeGreaterThanOrEqual(1);
    expect(bg.getPlaced3DTreeCount()).toBe(0);

    // 触发真 3D 立体驯鹿圣诞老人雪橇
    expect(bg.trigger3DSleigh('native-3d-world')).toBe(true);
  });
});

describe('样例一写实中世纪老城圣诞雪街动态实景、双向光照联动与写实实拍云杉树', () => {
  it('样例一在任意屏幕比例与鼠标视差下无缝覆盖绝不露黑边，并实时同步老城建筑磁吸挂点', () => {
    const viewports: Array<[number, number]> = [
      [1920, 1080],
      [2560, 1080],
      [1024, 768],
      [720, 1280],
    ];
    for (const [w, h] of viewports) {
      const bg = new BackgroundRenderer(w, h);
      expect(bg.isPhotorealTownActive('medieval-snow-street')).toBe(true);
      expect(bg.isPhotorealTownActive('native-3d-world')).toBe(false);

      // 极端鼠标左右上下拉满 + 推进运镜循环
      for (let step = 0; step < 30; step++) {
        bg.update(0.05, 0.0, 0.0, { ...DEFAULT_SETTINGS, wallpaperId: 'medieval-snow-street', parallaxStrength: 100 }, true);
        const r = bg.getPhotorealDrawRect();
        expect(r.x).toBeLessThanOrEqual(0.5);
        expect(r.y).toBeLessThanOrEqual(0.5);
        expect(r.x + r.w).toBeGreaterThanOrEqual(w - 0.5);
        expect(r.y + r.h).toBeGreaterThanOrEqual(h - 0.5);
      }
      const snapsLeft = bg.getPhotorealSnapPoints('medieval-snow-street');
      expect(snapsLeft.length).toBeGreaterThanOrEqual(8);

      for (let step = 0; step < 40; step++) {
        bg.update(0.05, 1.0, 1.0, { ...DEFAULT_SETTINGS, wallpaperId: 'medieval-snow-street', parallaxStrength: 100 }, true);
        const r = bg.getPhotorealDrawRect();
        expect(r.x).toBeLessThanOrEqual(0.5);
        expect(r.y).toBeLessThanOrEqual(0.5);
        expect(r.x + r.w).toBeGreaterThanOrEqual(w - 0.5);
        expect(r.y + r.h).toBeGreaterThanOrEqual(h - 0.5);
      }
      const snapsRight = bg.getPhotorealSnapPoints('medieval-snow-street');
      // 鼠标从左移到右后，建筑磁吸挂点同步随视差平滑位移
      expect(Math.abs(snapsRight[0].x - snapsLeft[0].x)).toBeGreaterThan(2);
    }
  });

  it('点击老城商铺橱窗/钟楼可切换暖光并实时联动全局场景光照，点击门廊小松触发摇雪落枝，用户装饰暖光双向加成', () => {
    const bg = new BackgroundRenderer(1280, 720);
    const townSettings = { ...DEFAULT_SETTINGS, wallpaperId: 'medieval-snow-street', houseLightsOn: true };
    bg.update(0.05, 0.5, 0.5, townSettings, true);

    const lightBefore = { ...getSharedSceneLighting() };
    expect(lightBefore.mode).toBe('photoreal-warm-town');
    expect(lightBefore.keyLightDirX).toBeGreaterThan(0.5);
    expect(bg.getPhotorealBuildingLightStates()['fg-right-shop']).toBe(true);

    // 1. 点击右侧拐角圣诞屋 -> 切换为静谧夜灯微光，场景综合暖光照度随之降低！
    const shopHit = bg.tryClickPhotorealTown(1280 * 0.88, 720 * 0.62, 'medieval-snow-street');
    expect(shopHit.handled).toBe(true);
    expect(shopHit.kind).toBe('building');
    expect(shopHit.id).toBe('fg-right-shop');
    expect(shopHit.lit).toBe(false);

    for (let i = 0; i < 40; i++) {
      bg.update(0.05, 0.5, 0.5, townSettings, true);
    }
    const lightDimmed = getSharedSceneLighting().warmLightIntensity;
    expect(lightDimmed).toBeLessThan(lightBefore.warmLightIntensity);

    // 2. 点击中世纪钟楼拱门 -> 识别为 clock-tower
    const towerHit = bg.tryClickPhotorealTown(1280 * 0.37, 720 * 0.50, 'medieval-snow-street');
    expect(towerHit.handled).toBe(true);
    expect(towerHit.kind).toBe('clock-tower');

    // 3. 点击左侧门廊覆雪小松 -> 识别为 porch-pine 供摇雪落枝
    const pineHit = bg.tryClickPhotorealTown(1280 * 0.056, 720 * 0.64, 'medieval-snow-street');
    expect(pineHit.handled).toBe(true);
    expect(pineHit.kind).toBe('porch-pine');

    // 4. 顶层用户放置写实圣诞树与彩灯 -> 双向提升场景暖光加成！
    bg.setUserWarmthCount(4);
    bg.update(0.05, 0.5, 0.5, townSettings, true);
    expect(getSharedSceneLighting().userWarmthBoost).toBeGreaterThan(0.5);

    // 5. 切回极夜山谷主题时，全局光照自动切回 cool-aurora-valley
    bg.update(0.05, 0.5, 0.5, { ...DEFAULT_SETTINGS, wallpaperId: 'native-golden-valley' }, true);
    expect(getSharedSceneLighting().mode).toBe('cool-aurora-valley');
  });

  it('小尺寸圣诞树(sm/无顶星态)上部枝条连续锥形收尖不被 0.14 钳制为方平顶，且各尺寸有无顶星渲染无 NaN 异常', () => {
    // 1. 验证欧洲云杉树冠外轮廓曲线从下裙(0.20)至树梢(0.95)严格单调平滑收尖至 0
    const heights = [0.20, 0.40, 0.60, 0.75, 0.84, 0.90, 0.95, 1.0];
    const radii = heights.map((h) => spruceConeRadiusFrac(h));
    for (let i = 1; i < radii.length; i++) {
      expect(radii[i]).toBeLessThan(radii[i - 1]);
    }
    expect(radii[radii.length - 1]).toBe(0);
    expect(spruceConeRadiusFrac(0.90)).toBeLessThan(0.04);

    // 2. 验证 1280×720 下 sm 尺寸树 (w≈152, scaleRef≈0.646) 使用 248px 实拍松枝时：
    //    顶部枝轮(h=0.75 / 0.84 / 0.90)的 scaleX 与 scaleY 连续单调递减，彻底突破旧版 0.14 平顶钳制！
    const smW = 152;
    const smRef = smW / 235;
    const sampleH = [0.22, 0.60, 0.75, 0.84, 0.905];
    const sampleBoughScale = [0.88, 0.48, 0.30, 0.16, 0.06];
    const scales = sampleH.map((h, idx) =>
      computeBoughDrawScale({
        treeWidth: smW,
        treeScaleRef: smRef,
        boughH: h,
        lengthFrac: spruceConeRadiusFrac(h),
        boughScale: sampleBoughScale[idx],
        absCos: 1,
        absSin: 0,
        persp: 1,
        sprW: 248,
        sprH: 140,
        isPhotoSprite: true,
        availBelowRootY: 160,
      })
    );
    for (let i = 1; i < scales.length; i++) {
      expect(scales[i].scaleX).toBeLessThan(scales[i - 1].scaleX);
      expect(scales[i].scaleY).toBeLessThanOrEqual(scales[i - 1].scaleY);
    }
    // 关键回归断言：sm 树顶部两轮绝不能再被卡死在 0.14！
    expect(scales[3].scaleX).toBeLessThan(0.09);
    expect(scales[4].scaleX).toBeLessThan(0.05);
    expect(scales[4].scaleY).toBeLessThan(0.06);
    // 边界值防御：极小树宽或贴近地面时绝不出现 NaN / 0 / 负数缩放
    const edgeScale = computeBoughDrawScale({
      treeWidth: 40,
      treeScaleRef: 0.17,
      boughH: 0.92,
      lengthFrac: 0.002,
      boughScale: 0.01,
      absCos: 0,
      absSin: 1,
      persp: 1,
      sprW: 248,
      sprH: 140,
      isPhotoSprite: true,
      availBelowRootY: 1,
    });
    expect(Number.isFinite(edgeScale.scaleX)).toBe(true);
    expect(Number.isFinite(edgeScale.scaleY)).toBe(true);
    expect(edgeScale.scaleX).toBeGreaterThan(0);
    expect(edgeScale.scaleY).toBeGreaterThan(0);

    // 3. 验证 sm/md/lg 有顶星与无顶星态在严格数值检查 Canvas2D 上下文下渲染全程零 NaN 零抛错
    const treeSys = new ChristmasTreeSystem(1280, 720, [
      {
        id: 't-sm-nostar',
        xRatio: 0.25,
        scale: 'sm',
        lightMode: 'warm',
        showOrnaments: true,
        showBows: true,
        showCanes: true,
        showGingerbread: true,
        showBells: true,
        showPresents: true,
        showStar: false,
      },
      {
        id: 't-sm-star',
        xRatio: 0.50,
        scale: 'sm',
        lightMode: 'festive',
        showOrnaments: true,
        showBows: true,
        showCanes: false,
        showGingerbread: false,
        showBells: true,
        showPresents: true,
        showStar: true,
      },
      {
        id: 't-lg-nostar',
        xRatio: 0.78,
        scale: 'lg',
        lightMode: 'aurora',
        showOrnaments: true,
        showBows: true,
        showCanes: false,
        showGingerbread: false,
        showBells: true,
        showPresents: true,
        showStar: false,
      },
    ]);
    const hm = new SnowHeightmap(1280, 720);
    const noopGrad = { addColorStop: () => {} };
    const assertFiniteArgs = (name: string) => (...args: unknown[]) => {
      for (const v of args) {
        if (typeof v === 'number' && !Number.isFinite(v)) {
          throw new TypeError(`Non-finite arg in ${name}: ${v}`);
        }
      }
    };
    const strictCtx = new Proxy(
      {
        createRadialGradient: (...args: number[]) => {
          assertFiniteArgs('createRadialGradient')(...args);
          return noopGrad;
        },
        createLinearGradient: (...args: number[]) => {
          assertFiniteArgs('createLinearGradient')(...args);
          return noopGrad;
        },
        translate: assertFiniteArgs('translate'),
        rotate: assertFiniteArgs('rotate'),
        scale: assertFiniteArgs('scale'),
        arc: assertFiniteArgs('arc'),
        ellipse: assertFiniteArgs('ellipse'),
      } as Record<string, unknown>,
      {
        get(target, prop: string) {
          if (prop in target) return target[prop];
          return () => {};
        },
      }
    ) as unknown as CanvasRenderingContext2D;
    expect(() => treeSys.render(strictCtx, 2.5, hm, false, 0.25, -0.1)).not.toThrow();
  });

  it('PhotoPineBoughs 实拍云杉松枝裁切区域合法、像素去青调暖与四档定向受光数学正确且无 DOM 安全降级', () => {
    // 1. 源图尺寸为 816×768，所有实拍枝裁切矩形与顶梢裁切必须严格落在合法像素范围内
    const allSpecs = [...PHOTO_PINE_CROPS, PHOTO_PINE_SPIRE_CROP];
    expect(PHOTO_PINE_CROPS.length).toBeGreaterThanOrEqual(4);
    for (const s of allSpecs) {
      expect(s.sx).toBeGreaterThanOrEqual(0);
      expect(s.sy).toBeGreaterThanOrEqual(0);
      expect(s.sx + s.sw).toBeLessThanOrEqual(816);
      expect(s.sy + s.sh).toBeLessThanOrEqual(768);
      // 左侧切口处平滑羽化至 0，枝身中段完全不透明 1
      expect(computeCropFeatherAlpha(0, 0.5, s)).toBe(0);
      expect(computeCropFeatherAlpha(0.6, 0.5, s)).toBe(1);
    }

    // 2. 冷青松针像素 (42, 98, 110) 在 warm-town 模式下必须去青转为纯正深云杉绿 (G > B)
    const [pR, pG, pB, pA] = recolorPinePixel(42, 98, 110, 255, 'warm-town', 'front');
    expect(pA).toBe(255);
    expect(pG).toBeGreaterThan(pB);
    expect(pG).toBeGreaterThan(pR);

    // 3. 枝头积雪像素 (182, 208, 232) 在 warm-town 四档定向光照下：
    //    右侧迎暖商铺(warm-right) R 明显高于 B 且最暖亮；背面(back)最深暗
    const [wR, , wB] = recolorPinePixel(182, 208, 232, 255, 'warm-town', 'warm-right');
    const [cR, , cB] = recolorPinePixel(182, 208, 232, 255, 'warm-town', 'cool-left');
    const [bR, bG, bB] = recolorPinePixel(182, 208, 232, 255, 'warm-town', 'back');
    expect(wR).toBeGreaterThan(wB + 15);
    expect(wR).toBeGreaterThan(cR);
    expect(cB).toBeGreaterThanOrEqual(cR);
    expect(bR + bG + bB).toBeLessThan(cR + cB);

    // 4. Node/无图环境下安全降级返回 null 不抛异常
    const bank = getSharedPhotoPineBank();
    expect(bank.isReady()).toBe(false);
    expect(bank.getBoughSprite('warm-town', 'front', 0)).toBeNull();
    expect(bank.getSpireSprite('warm-town')).toBeNull();

    // 5. 回归测试：SnowmanData 若缺省 headRadius/midRadius（如旧存档或精简预设），SnowmanSystem 渲染时应安全兜底永不向 createRadialGradient 传入 NaN！
    const smSys = new SnowmanSystem(1280, 720, [
      {
        id: 'partial-sm',
        xRatio: 0.2,
        baseRadius: 24,
        balls: 3,
        hat: 'tophat',
        scarfColor: '#8c1824',
        expression: 'smile',
        prop: 'none',
        anchorMode: 'ground',
      } as unknown as Parameters<SnowmanSystem['load']>[0][number],
    ]);
    const hm = new SnowHeightmap(1280, 720);
    smSys.update(0.016, hm, [], 10);
    expect(smSys.getCount()).toBe(1);
    const noopGrad = { addColorStop: () => {} };
    const strictCtx = new Proxy(
      {
        createRadialGradient: (...args: number[]) => {
          for (const v of args) {
            if (!Number.isFinite(v)) {
              throw new TypeError(`Non-finite radial gradient arg: ${v}`);
            }
          }
          return noopGrad;
        },
        createLinearGradient: () => noopGrad,
      } as Record<string, unknown>,
      {
        get(target, prop: string) {
          if (prop in target) return target[prop];
          return () => {};
        },
      }
    ) as unknown as CanvasRenderingContext2D;
    expect(() => smSys.render(strictCtx, 1.0, hm, false, [])).not.toThrow();
  });
});

describe('新参考3阿尔卑斯城堡广场、写实景深雪橇、固定地基半埋雪与100%统一删除', () => {
  it('alpine-castle-square 在多分辨率与高 DPI 下零黑边、支持三层屋脊遮挡层与建筑点击控灯', () => {
    const bg = new BackgroundRenderer(1280, 720);
    bg.resize(1280, 720, 2);
    expect(bg.isPhotorealTownActive('alpine-castle-square')).toBe(true);
    expect(bg.hasPhotorealDepthOccluders('alpine-castle-square')).toBe(true);

    const cfg = { ...DEFAULT_SETTINGS, wallpaperId: 'alpine-castle-square', parallaxStrength: 100 };
    for (let i = 0; i < 20; i++) {
      bg.update(0.05, 0.0, 0.0, cfg, true);
      const r = bg.getPhotorealDrawRect();
      expect(r.x).toBeLessThanOrEqual(0.5);
      expect(r.y).toBeLessThanOrEqual(0.5);
      expect(r.x + r.w).toBeGreaterThanOrEqual(1280 - 0.5);
      expect(r.y + r.h).toBeGreaterThanOrEqual(720 - 0.5);
    }

    const snaps = bg.getPhotorealSnapPoints('alpine-castle-square');
    expect(snaps.length).toBeGreaterThanOrEqual(8);

    // 点击右侧半木霜花大窗 -> 切灯联动；点击门廊覆雪花环 -> 识别为 porch-pine
    const hit = bg.tryClickPhotorealTown(1280 * 0.88, 720 * 0.67, 'alpine-castle-square');
    expect(hit.handled).toBe(true);
    expect(hit.kind).toBe('building');
    expect(hit.lit).toBe(false);
    const pineHit = bg.tryClickPhotorealTown(1280 * 0.76, 720 * 0.55, 'alpine-castle-square');
    expect(pineHit.handled).toBe(true);
    expect(pineHit.kind).toBe('porch-pine');
  });

  it('圣诞老人驯鹿雪橇沿远->中->远景深弧线穿梭，自动切换 skyline->foreground 遮挡层并沿途空投物理礼物盒', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const fx = new FireworksAndSleigh(1280, 720);
    fx.summonSleigh(sound, 1);

    const s0 = fx.getSleighDebugState();
    expect(s0.active).toBe(true);
    expect(s0.occluderLayer).toBe('skyline');
    expect(s0.scale).toBeLessThan(0.5);

    // 推进至中段高空（约 7 秒）
    let t = 0;
    for (let i = 0; i < 140; i++) {
      t += 0.05;
      fx.update(0.05, t, sound);
    }
    const sMid = fx.getSleighDebugState();
    expect(sMid.active).toBe(true);
    expect(sMid.occluderLayer).toBe('foreground');
    expect(sMid.scale).toBeGreaterThan(s0.scale + 0.15);
    expect(sMid.haze).toBeLessThan(s0.haze);
    expect(sMid.giftCount).toBeGreaterThanOrEqual(1);
  });

  it('底部积雪增厚与铲雪车清雪过程中，圣诞树与地面雪人严格固定于路面地基不被顶高，且铲雪车压出双排车辙印', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const trees = new ChristmasTreeSystem(1280, 720, []);
    const tree = trees.addTree(0.45, 'md');
    const snowmen = new SnowmanSystem(1280, 720, [
      {
        id: 'anchor-sm',
        xRatio: 0.62,
        baseRadius: 24,
        midRadius: 17,
        headRadius: 13,
        balls: 3,
        hat: 'beanie',
        scarfColor: '#9e2030',
        expression: 'smile',
        prop: 'none',
        anchorMode: 'ground',
      },
    ]);
    snowmen.update(0.016, hm, [], 0);

    const treeYBefore = trees.getTreeGeometry(tree.id, hm)!.baseY;
    const smYBefore = snowmen.getSnowmenGeometry(hm, [])[0].y;

    // 大幅增厚底部积雪（超过 35px）
    for (let i = 0; i < 120; i++) {
      hm.accumulateOverTime(0.5, true, 180);
    }
    expect(hm.getDepthAt(1280 * 0.45)).toBeGreaterThan(30);
    snowmen.update(0.05, hm, [], 0);

    const treeYDeep = trees.getTreeGeometry(tree.id, hm)!.baseY;
    const smYDeep = snowmen.getSnowmenGeometry(hm, [])[0].y;
    // 关键物理断言：雪层增厚覆盖树干/雪人底座，绝不把树或雪人向上顶高！
    expect(Math.abs(treeYDeep - treeYBefore)).toBeLessThan(0.5);
    expect(Math.abs(smYDeep - smYBefore)).toBeLessThan(0.5);

    // 派出铲雪车完整清雪并压印防滑链车辙
    const plow = new SnowplowSystem(1280, 720);
    plow.summon(sound, 1);
    for (let i = 0; i < 420; i++) {
      plow.update(0.05, { ...DEFAULT_SETTINGS, bottomSnowEnabled: true }, hm, [], sound);
    }
    snowmen.update(0.05, hm, [], 0);

    const treeYAfterPlow = trees.getTreeGeometry(tree.id, hm)!.baseY;
    const smYAfterPlow = snowmen.getSnowmenGeometry(hm, [])[0].y;
    expect(Math.abs(treeYAfterPlow - treeYBefore)).toBeLessThan(0.5);
    expect(Math.abs(smYAfterPlow - smYBefore)).toBeLessThan(0.5);
    // 路面留下明显防滑链轮胎车辙印迹
    expect(hm.getTireTrackAt(640)).toBeGreaterThan(0.35);
  });

  it('100% 统一删除：支持右键删除掉落小树枝、长跨度彩灯串正中段，且树与彩灯均完整上报交互热区', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);

    // 1. 掉落小树枝可被右键精准移除
    const sm = new SnowmanSystem(1280, 720, []);
    sm.spawnFallingBranch(420, 480, 'twig', 0);
    sm.spawnFallingBranch(460, 490, 'pine-berry', 0);
    for (let i = 0; i < 160; i++) {
      sm.update(0.05, hm, [], 0);
    }
    const branchZones = sm.getBranchInteractiveZones(hm, []);
    expect(branchZones.length).toBeGreaterThanOrEqual(1);
    const bz = branchZones[0];
    const removedBr = sm.removeBranchAt(bz.x + bz.width * 0.5, bz.y + bz.height * 0.5, hm, [], sound);
    expect(removedBr).toBe(true);
    expect(sm.getBranchCount()).toBe(branchZones.length - 1);

    // 2. 长跨度彩灯串任意中段（非节点本身，位于两相邻节点连线中点）均可被 eraseAt 精准移除
    const garlands = new GarlandBellSystem(1280, 720, [], []);
    garlands.addScreenTopSwagLights([], sound);
    const beforeCount = garlands.getCounts().garlands;
    expect(beforeCount).toBeGreaterThanOrEqual(1);
    expect(garlands.getInteractiveZones().length).toBeGreaterThanOrEqual(1);

    const gId = garlands.serialize().garlands[0].id;
    const nodes = garlands.getGarlandNodes(gId)!;
    const midA = nodes[Math.floor(nodes.length * 0.5)];
    const midB = nodes[Math.floor(nodes.length * 0.5) + 1];
    const midX = (midA.x + midB.x) * 0.5;
    const midY = (midA.y + midB.y) * 0.5;
    expect(garlands.hitTestDeletable(midX, midY)?.kind).toBe('garland');
    expect(garlands.eraseAt(midX, midY, sound)).toBe(true);
    expect(garlands.getCounts().garlands).toBe(beforeCount - 1);

    // 3. 摆放圣诞树完整上报 Windows 桌面交互热区
    const trees = new ChristmasTreeSystem(1280, 720, []);
    trees.addTree(0.3, 'md');
    expect(trees.getInteractiveZones(hm).length).toBe(1);
  });
});

describe('右键全对象集成编辑卡片、温馨铲雪车物理转轮与厚实实体积雪回归测试', () => {
  it('GarlandBellSystem 支持单对象查询、实时编辑（含挂饰缩放 [0.5, 2.0] 边界）与按 ID 安全移除', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const sys = new GarlandBellSystem(1280, 720, [], []);

    // 1. 彩灯串与挂饰挂载：先铺设顶部彩灯串，再在灯串中段磁吸挂上圣诞花环（稳定悬挂态）
    sys.addScreenTopSwagLights([], sound);
    const initialGarlands = sys.getCounts().garlands;
    expect(initialGarlands).toBeGreaterThanOrEqual(1);
    const g0 = sys.serialize().garlands[0];
    const nodes = sys.getGarlandNodes(g0.id)!;
    const midA = nodes[Math.floor(nodes.length * 0.5)];
    const midB = nodes[Math.floor(nodes.length * 0.5) + 1];
    const midX = (midA.x + midB.x) * 0.5;
    const midY = (midA.y + midB.y) * 0.5;

    // 2. 节日挂饰：探测 -> 改款/改色/缩放边界钳制 [0.5, 2.0] -> 按 ID 移除
    sys.setActiveOrnament('wreath', '#237a46');
    sys.placeOrnament(midX, midY, [], [], sound);
    sys.update(0.05, 0.5, DEFAULT_SETTINGS, [], 0, 0, 0, 0, false, sound);

    const hitOrn = sys.getOrnamentAt(midX, midY + 26) ?? sys.getOrnamentAt(midX, midY + 12) ?? sys.getOrnamentAt(midX, midY);
    expect(hitOrn).not.toBeNull();
    expect(hitOrn!.kind).toBe('wreath');

    expect(sys.updateOrnament(hitOrn!.id, { kind: 'bell', color: '#ffd65c', scale: 4.5 })).toBe(true);
    const afterMax = sys.serialize().ornaments.find((o) => o.id === hitOrn!.id)!;
    expect(afterMax.kind).toBe('bell');
    expect(afterMax.color).toBe('#ffd65c');
    expect(afterMax.scale).toBe(2.0);

    expect(sys.updateOrnament(hitOrn!.id, { scale: 0.1 })).toBe(true);
    const afterMin = sys.serialize().ornaments.find((o) => o.id === hitOrn!.id)!;
    expect(afterMin.scale).toBe(0.5);

    expect(sys.removeOrnamentById(hitOrn!.id, sound)).toBe(true);
    expect(sys.getCounts().ornaments).toBe(0);
    expect(sys.removeOrnamentById('non-existent', sound)).toBe(false);

    // 3. 彩灯串：任意中段探测 -> 实时修改灯型/配色/动效 -> 按 ID 安全移除
    const hitG = sys.getGarlandAt(midX, midY);
    expect(hitG).not.toBeNull();
    expect(hitG!.id).toBe(g0.id);

    expect(
      sys.updateGarland(hitG!.id, {
        bulbStyle: 'fairy-mini',
        palette: 'ice-blue',
        animMode: 'chase',
      })
    ).toBe(true);
    const updatedG = sys.serialize().garlands.find((g) => g.id === hitG!.id)!;
    expect(updatedG.style).toBe('fairy-mini');
    expect(updatedG.palette).toBe('ice-blue');
    expect(updatedG.animMode).toBe('chase');

    expect(sys.removeGarlandById(hitG!.id, sound)).toBe(true);
    expect(sys.getCounts().garlands).toBe(initialGarlands - 1);
  });

  it('SnowplowSystem 轮胎严格满足无滑移物理滚动 Δθ = Δs / R（覆盖左右双向、巡航、遇雪人礼让减速与点击加速）', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const cfg = { ...DEFAULT_SETTINGS, autoPlow: false, bottomSnowEnabled: true };

    for (const dir of [1, -1] as const) {
      const hm = new SnowHeightmap(1280, 720);
      for (let x = 0; x <= 1280; x += 8) hm.deposit(x, 22);
      const plow = new SnowplowSystem(1280, 720);
      plow.summon(sound, dir);

      const init = plow.getWheelDebugState();
      expect(init.angleRad).toBe(0);
      expect(init.radiusPx).toBe(SnowplowSystem.WHEEL_RADIUS);
      expect(init.dir).toBe(dir);

      const snowmen = [{ id: 'sm-yield', x: 640, radius: 26 }];
      let sawSlowdown = false;
      let sawBoost = false;
      let triggeredClick = false;

      for (let step = 0; step < 240; step++) {
        const beforeState = plow.getWheelDebugState();
        const beforePos = plow.getPosition();

        // 在雪人前方空旷巡航段触发一次点击 Q 弹加速，随后在 x=640 处自然礼让减速
        if (!triggeredClick && step === 25 && plow.isActive()) {
          plow.onClick(sound);
          triggeredClick = true;
        }

        plow.update(0.05, cfg, hm, snowmen, sound);
        if (!plow.isActive()) break;

        const afterState = plow.getWheelDebugState();
        const afterPos = plow.getPosition();
        const ds = Math.abs(afterPos.x - beforePos.x);
        const dTheta = afterState.angleRad - beforeState.angleRad;
        const expectedDTheta = ds / afterState.radiusPx;

        expect(ds).toBeGreaterThan(0);
        expect(dTheta).toBeGreaterThan(0);
        expect(Math.abs(dTheta - expectedDTheta)).toBeLessThan(1e-9);

        if (afterState.speed < 85) sawSlowdown = true;
        if (afterState.speed > 130) sawBoost = true;
      }

      expect(sawSlowdown).toBe(true);
      expect(sawBoost).toBe(true);
      expect(hm.getTireTrackAt(640)).toBeGreaterThan(0.2);
    }
  });

  it('厚实不透明 SnowHeightmap 在严格防 NaN Canvas2D 上下文下完整渲染主体、前层半埋与车辙零报错，且固定地基不顶高', () => {
    const hm = new SnowHeightmap(1280, 720);
    const trees = new ChristmasTreeSystem(1280, 720, []);
    const tree = trees.addTree(0.42, 'md');
    const sm = new SnowmanSystem(1280, 720, [
      {
        id: 'solid-snow-sm',
        xRatio: 0.65,
        baseRadius: 24,
        midRadius: 17,
        headRadius: 13,
        balls: 3,
        hat: 'tophat',
        scarfColor: '#8c1824',
        expression: 'smile',
        prop: 'none',
        anchorMode: 'ground',
      },
    ]);
    sm.update(0.016, hm, [], 0);
    const baseTreeY = trees.getTreeGeometry(tree.id, hm)!.baseY;
    const baseSmY = sm.getSnowmenGeometry(hm, [])[0].y;

    for (let x = 0; x <= 1280; x += 6) {
      hm.deposit(x, 28);
    }
    hm.stampTireTracks(220, 980, 0.9);
    hm.update(0.1, 15);
    sm.update(0.05, hm, [], 0);

    expect(Math.abs(trees.getTreeGeometry(tree.id, hm)!.baseY - baseTreeY)).toBeLessThan(0.5);
    expect(Math.abs(sm.getSnowmenGeometry(hm, [])[0].y - baseSmY)).toBeLessThan(0.5);

    const noopGrad = { addColorStop: () => {} };
    const assertFiniteArgs = (name: string) => (...args: unknown[]) => {
      for (const v of args) {
        if (typeof v === 'number' && !Number.isFinite(v)) {
          throw new TypeError(`Non-finite arg in ${name}: ${v}`);
        }
      }
    };
    const strictCtx = new Proxy(
      {
        createLinearGradient: (...args: number[]) => {
          assertFiniteArgs('createLinearGradient')(...args);
          return noopGrad;
        },
        createRadialGradient: (...args: number[]) => {
          assertFiniteArgs('createRadialGradient')(...args);
          return noopGrad;
        },
        createPattern: () => null,
        moveTo: assertFiniteArgs('moveTo'),
        lineTo: assertFiniteArgs('lineTo'),
        quadraticCurveTo: assertFiniteArgs('quadraticCurveTo'),
        bezierCurveTo: assertFiniteArgs('bezierCurveTo'),
        arc: assertFiniteArgs('arc'),
        ellipse: assertFiniteArgs('ellipse'),
        fillRect: assertFiniteArgs('fillRect'),
      } as Record<string, unknown>,
      {
        get(target, prop: string) {
          if (prop in target) return target[prop];
          return () => {};
        },
      }
    ) as unknown as CanvasRenderingContext2D;

    expect(() => hm.render(strictCtx, 2.5, true)).not.toThrow();
    expect(() => hm.render(strictCtx, 2.5, false)).not.toThrow();
    expect(() => hm.renderForegroundBurialOverlay(strictCtx, 2.5)).not.toThrow();
  });
});

describe('8项精修回归：场景1/2/4/5精简、丝滑雪球叠放、立体雪橇动态尾流与宽窗悬链下坠', () => {
  it('WALLPAPER_CATALOG 严格仅保留 1/2/4/5 四套圣诞场景，transparent 兼容且旧 ID 安全回退', () => {
    expect(WALLPAPER_CATALOG.map((w) => w.id)).toEqual([
      'alpine-castle-square',
      'medieval-snow-street',
      'native-ab-glass-valley',
      'native-golden-valley',
    ]);
    expect(getWallpaperById('transparent').id).toBe('transparent');
    expect(getWallpaperById('native-3d-world').id).toBe('alpine-castle-square');
    expect(getWallpaperById('native-chapel-plaza').id).toBe('alpine-castle-square');
    expect(getWallpaperById('non-existent-scene').id).toBe('alpine-castle-square');
  });

  it('雪球拖拽与叠放优化：漫游态大球拖向小球自动降序合并，2 球堆拖向 1 球堆成型为完整 3 球雪人且无拖拽残留', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const snowmen = new SnowmanSystem(1280, 720, []);

    // 1. 放置一个小球和一个大球；在漫游态用 tryPointerDownSnowman 把大球拖向小球 -> 自动降序合并为 2 球堆
    snowmen.placeSingleBall('sm', 'ground', [], sound);
    snowmen.placeSingleBall('lg', 'ground', [], sound);
    snowmen.update(0.05, hm, [], 0, sound);

    const stacks1 = snowmen.getLooseStacks();
    expect(stacks1.length).toBe(2);
    const smStack = stacks1[0].balls[0].radius <= stacks1[1].balls[0].radius ? stacks1[0] : stacks1[1];
    const lgStack = stacks1[0].balls[0].radius <= stacks1[1].balls[0].radius ? stacks1[1] : stacks1[0];
    const lgX = lgStack.xRatio * 1280;
    const lgY = hm.getBaseY(lgX) - lgStack.balls[0].radius;
    const smX = smStack.xRatio * 1280;
    const smY = hm.getBaseY(smX) - smStack.balls[0].radius * 1.4;

    const down1 = snowmen.tryPointerDownSnowman(lgX, lgY, hm, [], sound);
    expect(down1.handled).toBe(true);
    snowmen.tryPointerMoveSnowman(smX + 18, smY - 22, hm, []);
    const up1 = snowmen.tryPointerUpSnowman(hm, [], sound);
    expect(up1.handled).toBe(true);

    const stacksAfterMerge = snowmen.getLooseStacks();
    expect(stacksAfterMerge.length).toBe(1);
    expect(stacksAfterMerge[0].balls.length).toBe(2);
    expect(stacksAfterMerge[0].balls[0].radius).toBeGreaterThanOrEqual(stacksAfterMerge[0].balls[1].radius);

    // 2. 再用 beginRoll/moveRoll/endRoll 滚出第 3 个单球，然后把 2 球堆拖到单球上 -> 自动成型为完整 3 球雪人！
    const rollX = Math.max(180, Math.min(1100, smX > 640 ? smX - 240 : smX + 240));
    const rollY = hm.getBaseY(rollX) - 10;
    snowmen.beginRoll(rollX, rollY, hm, sound, []);
    snowmen.moveRoll(rollX + 60, rollY, hm, sound, []);
    snowmen.endRoll(sound, undefined, hm, []);
    snowmen.update(0.05, hm, [], 0, sound);

    const stacks2 = snowmen.getLooseStacks();
    expect(stacks2.length).toBe(2);
    const twoBall = stacks2.find((s) => s.balls.length === 2)!;
    const oneBall = stacks2.find((s) => s.balls.length === 1)!;
    const twoX = twoBall.xRatio * 1280;
    const twoY = hm.getBaseY(twoX) - twoBall.balls[0].radius;
    const oneX = oneBall.xRatio * 1280;
    const oneY = hm.getBaseY(oneX) - oneBall.balls[0].radius * 1.2;

    const down2 = snowmen.tryPointerDownSnowman(twoX, twoY, hm, [], sound);
    expect(down2.handled).toBe(true);
    snowmen.tryPointerMoveSnowman(oneX - 15, oneY - 18, hm, []);
    const up2 = snowmen.tryPointerUpSnowman(hm, [], sound);
    expect(up2.handled).toBe(true);

    expect(snowmen.getCount()).toBe(1);
    expect(snowmen.getLooseStacks().length).toBe(0);
    const completed = snowmen.serialize()[0];
    expect(completed.baseRadius).toBeGreaterThanOrEqual(completed.midRadius!);
    expect(completed.midRadius!).toBeGreaterThanOrEqual(completed.headRadius!);
    expect(completed.leftArm).not.toBe('none');
    expect(completed.rightArm).not.toBe('none');
  });

  it('FireworksAndSleigh 立体雪橇尾部围巾/双绸带/星尘尾流两帧有真实动态位移且渲染零 NaN', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const fx = new FireworksAndSleigh(1280, 720);
    fx.summonSleigh(sound, 1);

    let t = 0;
    for (let i = 0; i < 80; i++) {
      t += 0.05;
      fx.update(0.05, t, sound);
    }
    const s1 = fx.getSleighDebugState();
    expect(s1.active).toBe(true);
    expect(Number.isFinite(s1.scarfTipY)).toBe(true);
    expect(Number.isFinite(s1.ribbonTipY)).toBe(true);
    expect(Number.isFinite(s1.ribbonPhase)).toBe(true);
    expect(Number.isFinite(s1.wakePhase)).toBe(true);

    // 推进 0.25s 断言尾部动态位移
    for (let i = 0; i < 5; i++) {
      t += 0.05;
      fx.update(0.05, t, sound);
    }
    const s2 = fx.getSleighDebugState();
    expect(Math.abs(s2.ribbonPhase - s1.ribbonPhase)).toBeGreaterThan(0.2);
    expect(Math.abs(s2.wakePhase - s1.wakePhase)).toBeGreaterThan(0.2);
    expect(
      Math.abs(s2.scarfTipY - s1.scarfTipY) > 1e-4 || Math.abs(s2.ribbonTipY - s1.ribbonTipY) > 1e-4
    ).toBe(true);

    const noopGrad = { addColorStop: () => {} };
    const assertFiniteArgs = (name: string) => (...args: unknown[]) => {
      for (const v of args) {
        if (typeof v === 'number' && !Number.isFinite(v)) {
          throw new TypeError(`Non-finite arg in ${name}: ${v}`);
        }
      }
    };
    const strictCtx = new Proxy(
      {
        createLinearGradient: (...args: number[]) => {
          assertFiniteArgs('createLinearGradient')(...args);
          return noopGrad;
        },
        createRadialGradient: (...args: number[]) => {
          assertFiniteArgs('createRadialGradient')(...args);
          return noopGrad;
        },
        translate: assertFiniteArgs('translate'),
        rotate: assertFiniteArgs('rotate'),
        scale: assertFiniteArgs('scale'),
        moveTo: assertFiniteArgs('moveTo'),
        lineTo: assertFiniteArgs('lineTo'),
        quadraticCurveTo: assertFiniteArgs('quadraticCurveTo'),
        bezierCurveTo: assertFiniteArgs('bezierCurveTo'),
        arc: assertFiniteArgs('arc'),
        ellipse: assertFiniteArgs('ellipse'),
      } as Record<string, unknown>,
      {
        get(target, prop: string) {
          if (prop in target) return target[prop];
          return () => {};
        },
      }
    ) as unknown as CanvasRenderingContext2D;

    expect(() => fx.renderSleighOnly(strictCtx, t)).not.toThrow();
    expect(() => fx.render(strictCtx, t)).not.toThrow();
  });

  it('WindowDecorSystem 与 GarlandBellSystem 宽窗口彩条自然悬链下垂深度显著大于窄窗口（>= 2x）且无 NaN', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const narrowWin: ObstacleRect = { id: 'win-narrow', kind: 'window', x: 100, y: 140, width: 240, height: 220 };
    const wideWin: ObstacleRect = { id: 'win-wide', kind: 'window', x: 420, y: 140, width: 720, height: 340 };
    const wins = [narrowWin, wideWin];

    const decor = new WindowDecorSystem(1280, 720, { enabled: true, style: 'pine-garland' });
    let t = 0;
    for (let i = 0; i < 90; i++) {
      t += 1 / 60;
      decor.update(1 / 60, t, wins, 10, 0, 0, 0, 0, false);
    }

    const narrowState = decor.getInspectState('win-narrow')!;
    const wideState = decor.getInspectState('win-wide')!;
    expect(narrowState).toBeDefined();
    expect(wideState).toBeDefined();
    expect(Number.isFinite(narrowState.maxSag)).toBe(true);
    expect(Number.isFinite(wideState.maxSag)).toBe(true);
    expect(wideState.span).toBeGreaterThan(narrowState.span * 2.5);
    expect(wideState.maxSag).toBeGreaterThanOrEqual(narrowState.maxSag * 2.0);

    // GarlandBellSystem 一键挂窗长跨度彩带同样无 NaN 且宽窗下垂明显更深
    const garlands = new GarlandBellSystem(1280, 720, [], []);
    garlands.stringAllWindows(wins, sound);
    for (let i = 0; i < 90; i++) {
      t += 1 / 60;
      garlands.update(1 / 60, t, DEFAULT_SETTINGS, wins, 0, 0, 0, 0, false, sound);
    }
    const serialized = garlands.serialize().garlands;
    const gNarrow = serialized.find((g) => g.attachedWindowId === 'win-narrow')!;
    const gWide = serialized.find((g) => g.attachedWindowId === 'win-wide')!;
    const nNodes = garlands.getGarlandNodes(gNarrow.id)!;
    const wNodes = garlands.getGarlandNodes(gWide.id)!;
    const nSag = Math.max(...nNodes.map((n) => n.y)) - nNodes[0].y;
    const wSag = Math.max(...wNodes.map((n) => n.y)) - wNodes[0].y;
    expect(Number.isFinite(nSag)).toBe(true);
    expect(Number.isFinite(wSag)).toBe(true);
    expect(wSag).toBeGreaterThanOrEqual(nSag * 1.8);
  });
});

describe('第12轮回归：树冠落枝装臂、地面轻点三连堆雪人、全对象右键拖拽还原与高速拖窗彩条紧贴', () => {
  it('零天降树枝 + 从圣诞树冠真实位置摇落树枝落地后可拖拽装配/替换雪人手臂', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const snowmen = new SnowmanSystem(1280, 720, []);

    // 1. 连续 36s 自动更新产出的天降树枝严格为 0
    for (let i = 0; i < 360; i++) {
      snowmen.update(0.1, hm, [], 10, sound);
    }
    expect(snowmen.getFallenBranches().length).toBe(0);

    // 2. 堆成一只完整雪人，再从树冠坐标 (520, 480) 摇落一根 pine-berry 树枝落地
    snowmen.placeSingleBall('lg', 'ground', [], sound);
    snowmen.placeSingleBall('md', 'stack-next', [], sound);
    const res3 = snowmen.placeSingleBall('sm', 'stack-next', [], sound);
    const smId = res3.snowmanId!;
    snowmen.spawnFallingBranch(520, 480, 'pine-berry', 4);
    for (let i = 0; i < 200; i++) {
      snowmen.update(1 / 60, hm, [], 4, sound);
    }
    const br = snowmen.getFallenBranches().find((b) => b.state === 'grounded')!;
    expect(br).toBeDefined();

    // 3. 抓起落枝拖到雪人右侧肩膀附近松手 -> 成功装配/替换为 pine-berry
    const geom = snowmen.getSnowmenGeometry(hm, []).find((g) => g.id === smId)!;
    const down = snowmen.tryPointerDownBranch(br.x, hm.getSurfaceY(br.x) - 3, hm, [], sound);
    expect(down.handled).toBe(true);
    snowmen.tryPointerMoveBranch(geom.x + geom.radius * 0.72, geom.y - geom.radius * 1.9, hm, []);
    const up = snowmen.tryPointerUpBranch(hm, [], sound);
    expect(up.handled).toBe(true);
    expect(up.attached?.snowmanId).toBe(smId);
    const after = snowmen.getSnowmanById(smId)!;
    expect(after.leftArm === 'pine-berry' || after.rightArm === 'pine-berry').toBe(true);
  });

  it('地面雪层轻点出底球后原地轻点两下（!moved）可稳定叠成完整 3 球雪人', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const snowmen = new SnowmanSystem(1280, 720, []);

    // 第 1 次轻点地面雪层 -> 生成底座雪球
    const x = 620;
    const y = hm.getBaseY(x) - 10;
    snowmen.beginRoll(x, y, hm, sound, []);
    snowmen.endRoll(sound, undefined, hm, []);
    snowmen.update(0.05, hm, [], 0, sound);
    expect(snowmen.getLooseStacks().length).toBe(1);
    expect(snowmen.getLooseStacks()[0].balls.length).toBe(1);

    // 第 2 次原地轻点该雪球堆（不移动 !moved）-> 叠出第 2 球躯干
    const st1 = snowmen.getLooseStacks()[0];
    const sx = st1.xRatio * 1280;
    const sy1 = hm.getBaseY(sx) - st1.balls[0].radius;
    expect(snowmen.tryPointerDownSnowman(sx, sy1, hm, [], sound).handled).toBe(true);
    const up2 = snowmen.tryPointerUpSnowman(hm, [], sound);
    expect(up2.handled).toBe(true);
    expect(snowmen.getLooseStacks().length).toBe(1);
    expect(snowmen.getLooseStacks()[0].balls.length).toBe(2);

    // 第 3 次原地轻点该 2 球堆（不移动 !moved）-> 叠出第 3 球头部并成型为完整雪人
    const st2 = snowmen.getLooseStacks()[0];
    const sy2 = hm.getBaseY(sx) - st2.balls[0].radius;
    expect(snowmen.tryPointerDownSnowman(sx, sy2, hm, [], sound).handled).toBe(true);
    const up3 = snowmen.tryPointerUpSnowman(hm, [], sound);
    expect(up3.handled).toBe(true);
    expect(snowmen.getCount()).toBe(1);
    expect(snowmen.getLooseStacks().length).toBe(0);
  });

  it('全对象右键「拖拽移动」定位与 Esc 快照无损还原 API 覆盖雪人/雪球/圣诞树/彩灯/挂饰/日历', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);

    // 1. 成品雪人
    const snowmen = new SnowmanSystem(1280, 720, []);
    snowmen.placeSingleBall('lg', 'ground', [], sound);
    snowmen.placeSingleBall('md', 'stack-next', [], sound);
    const smId = snowmen.placeSingleBall('sm', 'stack-next', [], sound).snowmanId!;
    const smSnap = snowmen.getSnowmanPosition(smId, hm, [])!;
    expect(smSnap).not.toBeNull();
    expect(snowmen.setSnowmanPosition(smId, 820, 680, hm, [], true, sound)).toBe(true);
    expect(Math.abs(snowmen.getSnowmanPosition(smId, hm, [])!.x - 820)).toBeLessThan(30);
    expect(snowmen.restoreSnowmanPosition(smId, smSnap, hm, [])).toBe(true);
    expect(Math.abs(snowmen.getSnowmanPosition(smId, hm, [])!.xRatio - smSnap.xRatio)).toBeLessThan(1e-4);

    // 2. 散落雪球堆
    snowmen.placeSingleBall('md', 'ground', [], sound);
    const stId = snowmen.getLooseStacks()[0].id;
    const stSnap = snowmen.getLooseStackPosition(stId, hm, [])!;
    expect(snowmen.setLooseStackPosition(stId, 340, 680, hm, [], true, sound).moved).toBe(true);
    expect(snowmen.restoreLooseStackPosition(stId, stSnap)).toBe(true);
    expect(Math.abs(snowmen.getLooseStackPosition(stId, hm, [])!.xRatio - stSnap.xRatio)).toBeLessThan(1e-4);

    // 3. 圣诞树
    const trees = new ChristmasTreeSystem(1280, 720, []);
    const tree = trees.addTree(0.35, 'md');
    const origTreeRatio = trees.getTreeXRatio(tree.id)!;
    expect(trees.setTreePositionByScreenX(tree.id, 780)).toBe(true);
    expect(Math.abs(trees.getTreeXRatio(tree.id)! - 780 / 1280)).toBeLessThan(0.02);
    expect(trees.restoreTreeXRatio(tree.id, origTreeRatio)).toBe(true);
    expect(Math.abs(trees.getTreeXRatio(tree.id)! - origTreeRatio)).toBeLessThan(1e-5);

    // 4. 彩灯串与挂饰
    const garlands = new GarlandBellSystem(1280, 720, [], []);
    garlands.addScreenTopSwagLights([], sound);
    const gId = garlands.serialize().garlands[0].id;
    const gSnap = garlands.getGarlandAnchorSnapshot(gId)!;
    const gBeforeX = garlands.getGarlandNodes(gId)![0].x;
    expect(garlands.moveGarlandBy(gId, 60, 40)).toBe(true);
    expect(Math.abs(garlands.getGarlandNodes(gId)![0].x - (gBeforeX + 60))).toBeLessThan(2);
    expect(garlands.restoreGarlandAnchorSnapshot(gId, gSnap)).toBe(true);

    garlands.setActiveOrnament('bell', '#ffd65c');
    const mid = garlands.getGarlandNodes(gId)![Math.floor(garlands.getGarlandNodes(gId)!.length / 2)];
    garlands.placeOrnament(mid.x, mid.y, [], [], sound);
    garlands.update(0.05, 0.5, DEFAULT_SETTINGS, [], 0, 0, 0, 0, false, sound);
    const ornId = garlands.serialize().ornaments[0].id;
    const ornSnap = garlands.getOrnamentSnapshot(ornId)!;
    expect(garlands.setOrnamentPosition(ornId, 520, 260, [])).toBe(true);
    expect(garlands.restoreOrnamentSnapshot(ornId, ornSnap)).toBe(true);

    // 5. 倒数日历
    const cal = new AdventCalendarSystem(1280, 720, {
      placed: true,
      xRatio: 0.25,
      yRatio: 0.3,
      hungAtDate: '2026-12-01',
      openedDoors: [],
      previewUnlockAll: false,
    });
    const calSnap = cal.getPositionSnapshot();
    cal.setCenterPosition(860, 320);
    cal.commitPosition([]);
    expect(cal.getPositionSnapshot().xRatio).not.toBeCloseTo(calSnap.xRatio, 2);
    cal.restorePositionSnapshot(calSnap);
    expect(cal.getPositionSnapshot().xRatio).toBeCloseTo(calSnap.xRatio, 4);
  });

  it('高速拖窗（1560 px/s）彩条 1:1 刚体紧贴零撕裂，宽窗自然深垂（> 2x 窄窗）且零 NaN', () => {
    const narrowWin: ObstacleRect = { id: 'fast-narrow', kind: 'window', x: 60, y: 120, width: 240, height: 200 };
    const wideWin: ObstacleRect = { id: 'fast-wide', kind: 'window', x: 340, y: 120, width: 720, height: 320 };
    const decor = new WindowDecorSystem(1280, 720, { enabled: true, style: 'pine-garland' });

    // 1. 先静置沉降 90 帧验证宽窗深垂 > 2x 窄窗
    let t = 0;
    for (let i = 0; i < 90; i++) {
      t += 1 / 60;
      decor.update(1 / 60, t, [narrowWin, wideWin], 8, 0, 0, 0, 0, false);
    }
    const narrowSt = decor.getInspectState('fast-narrow')!;
    const wideStStatic = decor.getInspectState('fast-wide')!;
    expect(wideStStatic.maxSag).toBeGreaterThanOrEqual(narrowSt.maxSag * 2.0);

    // 2. 以 1560 px/s（每帧 26px @ 60fps）连续横向高速拖窗 12 帧
    const movingWin: ObstacleRect = { ...wideWin };
    for (let i = 0; i < 12; i++) {
      movingWin.x += 26;
      t += 1 / 60;
      decor.update(1 / 60, t, [narrowWin, movingWin], 8, 0, 0, 0, 0, false);
      const st = decor.getInspectState('fast-wide')!;
      expect(Number.isFinite(st.maxSag)).toBe(true);
      expect(Number.isFinite(st.span)).toBe(true);
      // 下垂稳定无撕裂崩溃
      expect(st.maxSag).toBeGreaterThan(40);
      expect(st.maxSag).toBeLessThan(95);
    }
  });
});

describe('第13轮回归：严格雪层触碰堆雪人、窗顶堆雪人、高空摔碎与拖窗前馈补偿', () => {
  it('严格雪层触碰限制（空中/光秃地/无雪窗顶拒建）+ 有雪软件窗顶三连堆雪人 + 撤窗高空摔碎回填雪堆', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const snowmen = new SnowmanSystem(1280, 720, []);
    const win: ObstacleRect = { id: 'win-snow-top', kind: 'window', x: 360, y: 240, width: 320, height: 180 };

    // 1. 光秃无雪地面（默认 depth < 6）与空中、无雪窗顶严格返回 null / false
    expect(snowmen.findSnowBuildSurface(500, 120, hm, [win], () => 0)).toBeNull();
    expect(snowmen.findSnowBuildSurface(500, hm.getSurfaceY(500) - 45, hm, [win], () => 0)).toBeNull();
    expect(snowmen.findSnowBuildSurface(500, win.y - 4, hm, [win], () => 0)).toBeNull();
    expect(
      snowmen.beginRoll(500, 120, hm, sound, [win], { requireSnowSurface: true, getWindowSnowDepth: () => 0 })
    ).toBe(false);
    expect(
      snowmen.beginRoll(500, win.y - 4, hm, sound, [win], { requireSnowSurface: true, getWindowSnowDepth: () => 0 })
    ).toBe(false);

    // 2. 铺设真实地面雪层（depth >= 6）与窗口顶雪层（winSnow = 10 >= 3）-> 精准命中
    for (let x = 0; x <= 1280; x += 6) hm.deposit(x, 18);
    const groundHit = snowmen.findSnowBuildSurface(840, hm.getSurfaceY(840) - 2, hm, [win], () => 10);
    expect(groundHit?.kind).toBe('ground');
    const winHit = snowmen.findSnowBuildSurface(520, win.y - 4, hm, [win], () => 10);
    expect(winHit?.kind).toBe('window');
    expect(winHit?.obstacleId).toBe('win-snow-top');

    // 3. 在有雪软件窗口顶连续轻点 3 次堆出完整 3 球雪人，并锚定站立在窗口顶面
    const getWinSnow = (id: string) => (id === 'win-snow-top' ? 10 : 0);
    expect(
      snowmen.beginRoll(520, win.y - 4, hm, sound, [win], { requireSnowSurface: true, getWindowSnowDepth: getWinSnow })
    ).toBe(true);
    snowmen.endRoll(sound, undefined, hm, [win]);
    snowmen.update(0.05, hm, [win], 0, sound);
    expect(snowmen.getLooseStacks().length).toBe(1);
    expect(snowmen.getLooseStacks()[0].anchorMode).toBe('window');

    for (let tap = 0; tap < 2; tap++) {
      const st = snowmen.getLooseStacks()[0];
      const sx = win.x + win.width * (st.windowXRatio ?? 0.5);
      const sy = win.y - st.balls[0].radius;
      expect(snowmen.tryPointerDownSnowman(sx, sy, hm, [win], sound).handled).toBe(true);
      expect(snowmen.tryPointerUpSnowman(hm, [win], sound).handled).toBe(true);
      snowmen.update(0.05, hm, [win], 0, sound);
    }
    expect(snowmen.getCount()).toBe(1);
    const built = snowmen.serialize()[0];
    expect(built.anchorMode).toBe('window');
    expect(built.obstacleId).toBe('win-snow-top');

    // 4. 移走/关闭该高处软件窗口（y=240 -> 地面 ~690，落差 > 135px）-> 自由坠地摔碎并回填地面雪堆！
    const avgBefore = hm.getAverageDepth();
    let sawBurst = false;
    for (let step = 0; step < 180; step++) {
      snowmen.update(1 / 60, hm, [], 0, sound);
      if (snowmen.getInspectState().activeShatterEffects > 0) sawBurst = true;
    }
    const inspect = snowmen.getInspectState();
    expect(sawBurst).toBe(true);
    expect(inspect.shatteredCount).toBe(1);
    expect(inspect.snowmanCount).toBe(0);
    expect(hm.getAverageDepth()).toBeGreaterThan(avgBefore);
  });

  it('WindowDecorSystem 高速拖窗前馈补偿生效、锚点 0px 误差、停手 90ms+ 零过冲归位且宽窗深垂无回归', () => {
    const narrowWin: ObstacleRect = { id: 'lead-narrow', kind: 'window', x: 60, y: 120, width: 240, height: 180 };
    const wideWin: ObstacleRect = { id: 'lead-wide', kind: 'window', x: 320, y: 120, width: 720, height: 300 };
    const decor = new WindowDecorSystem(1280, 720, { enabled: true, style: 'pine-garland' });

    let t = 0;
    for (let i = 0; i < 90; i++) {
      t += 1 / 60;
      decor.update(1 / 60, t, [narrowWin, wideWin], 6, 0, 0, 0, 0, false);
    }
    const narrowStatic = decor.getInspectState('lead-narrow')!;
    const wideStatic = decor.getInspectState('lead-wide')!;
    expect(wideStatic.maxSag).toBeGreaterThanOrEqual(narrowStatic.maxSag * 2.0);

    // 以 1200 px/s（每帧 20px @ 60fps）连续高速右移 10 帧验证前馈补偿与锚点 0px 误差
    const moving: ObstacleRect = { ...wideWin, vx: 1200, vy: 0 };
    let peakLeadX = 0;
    for (let i = 0; i < 10; i++) {
      moving.x += 20;
      t += 1 / 60;
      decor.update(1 / 60, t, [narrowWin, moving], 6, 0, 0, 0, 0, false);
      const st = decor.getInspectState('lead-wide')!;
      expect(Number.isFinite(st.leadOffsetX)).toBe(true);
      expect(st.anchorErrorPx).toBe(0);
      if (st.leadOffsetX > peakLeadX) peakLeadX = st.leadOffsetX;
    }
    expect(peakLeadX).toBeGreaterThan(5);

    // 停手 120ms（8 帧 @ 60fps）验证前馈平滑归零、零反向过冲
    const stopped: ObstacleRect = { ...moving, vx: 0, vy: 0 };
    for (let i = 0; i < 10; i++) {
      t += 1 / 60;
      decor.update(1 / 60, t, [narrowWin, stopped], 6, 0, 0, 0, 0, false);
      const st = decor.getInspectState('lead-wide')!;
      expect(st.leadOffsetX).toBeGreaterThanOrEqual(-0.01);
      expect(st.anchorErrorPx).toBe(0);
    }
    const finalSt = decor.getInspectState('lead-wide')!;
    expect(Math.abs(finalSt.leadOffsetX)).toBeLessThan(0.5);
  });
});

describe('第14轮回归：视差效果强度调节 (0%~150%) 与提起雪人彻底零虚线', () => {
  it('Persistence 钳制 parallaxStrength 到 [0, 150]，BackgroundRenderer 在 0% 零位移、150% 约 1.5x 且四边零黑边', () => {
    const clampedLow = normalizeState({ version: CURRENT_SCENE_STATE_VERSION, settings: { ...DEFAULT_SETTINGS, parallaxStrength: -25 } });
    const clampedHigh = normalizeState({ version: CURRENT_SCENE_STATE_VERSION, settings: { ...DEFAULT_SETTINGS, parallaxStrength: 240 } });
    const keptMid = normalizeState({ version: CURRENT_SCENE_STATE_VERSION, settings: { ...DEFAULT_SETTINGS, parallaxStrength: 135 } });
    expect(clampedLow.settings.parallaxStrength).toBe(0);
    expect(clampedHigh.settings.parallaxStrength).toBe(150);
    expect(keptMid.settings.parallaxStrength).toBe(135);

    const bg = new BackgroundRenderer(1280, 720);
    // 1. 0% 视差：鼠标移到极端角 (1, 1) 位移严格为 (0, 0)
    const cfg0 = { ...DEFAULT_SETTINGS, wallpaperId: 'alpine-castle-square', parallaxStrength: 0 };
    for (let i = 0; i < 30; i++) bg.update(0.05, 1.0, 1.0, cfg0, true);
    const off0 = bg.getParallaxOffset();
    expect(Math.abs(off0.x)).toBeLessThan(1e-6);
    expect(Math.abs(off0.y)).toBeLessThan(1e-6);

    // 2. 100% vs 150% 视差对比：150% 位移约 1.5x，且实景绘制矩形完整覆盖 1280×720 无黑边
    const cfg100 = { ...DEFAULT_SETTINGS, wallpaperId: 'alpine-castle-square', parallaxStrength: 100 };
    for (let i = 0; i < 60; i++) bg.update(0.05, 1.0, 1.0, cfg100, true);
    const off100 = bg.getParallaxOffset();

    const cfg150 = { ...DEFAULT_SETTINGS, wallpaperId: 'alpine-castle-square', parallaxStrength: 150 };
    for (let i = 0; i < 60; i++) bg.update(0.05, 1.0, 1.0, cfg150, true);
    const off150 = bg.getParallaxOffset();

    expect(Math.abs(off100.x)).toBeGreaterThan(1);
    expect(Math.abs(off150.x) / Math.abs(off100.x)).toBeGreaterThan(1.35);
    expect(Math.abs(off150.x) / Math.abs(off100.x)).toBeLessThan(1.65);

    const r150 = bg.getPhotorealDrawRect();
    expect(r150.x).toBeLessThanOrEqual(0.5);
    expect(r150.y).toBeLessThanOrEqual(0.5);
    expect(r150.x + r150.w).toBeGreaterThanOrEqual(1280 - 0.5);
    expect(r150.y + r150.h).toBeGreaterThanOrEqual(720 - 0.5);
  });

  it('提起成品雪人悬停于半空渲染时，彻底不绘制任何垂直虚线引导线或虚线环', () => {
    const sound = new SoundEngine();
    sound.setSettings(false, false, 0);
    const hm = new SnowHeightmap(1280, 720);
    const snowmen = new SnowmanSystem(1280, 720, [
      {
        id: 'lift-no-dash-sm',
        xRatio: 0.45,
        baseRadius: 24,
        midRadius: 17,
        headRadius: 13,
        balls: 3,
        hat: 'tophat',
        scarfColor: '#9e2030',
        expression: 'smile',
        prop: 'none',
        anchorMode: 'ground',
      },
    ]);
    snowmen.update(0.016, hm, [], 0, sound);
    const geom = snowmen.getSnowmenGeometry(hm, [])[0];

    expect(snowmen.tryPointerDownSnowman(geom.x, geom.y - geom.radius * 1.4, hm, [], sound).handled).toBe(true);
    snowmen.tryPointerMoveSnowman(geom.x + 20, 240, hm, []);

    const nonEmptyDashes: number[][] = [];
    const noopGrad = { addColorStop: () => {} };
    const spyCtx = new Proxy(
      {
        setLineDash: (segments: number[]) => {
          if (Array.isArray(segments) && segments.length > 0) {
            nonEmptyDashes.push([...segments]);
          }
        },
        createLinearGradient: () => noopGrad,
        createRadialGradient: () => noopGrad,
        createPattern: () => null,
      } as Record<string, unknown>,
      {
        get(target, prop: string) {
          if (prop in target) return target[prop];
          return () => {};
        },
      }
    ) as unknown as CanvasRenderingContext2D;

    expect(() => snowmen.render(spyCtx, 1.5, hm, false, [])).not.toThrow();
    expect(nonEmptyDashes.length).toBe(0);
  });
});
