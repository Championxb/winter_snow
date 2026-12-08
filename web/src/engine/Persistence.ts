import {
  DEFAULT_SETTINGS,
  DEFAULT_SOUND_CHANNELS,
  getLocalDateString,
  type AdventCalendarData,
  type ChristmasTreeData,
  type CompanionCounts,
  type CompanionKind,
  type GarlandData,
  type OrnamentData,
  type PersistedSceneState,
  type SnowmanData,
  type SoundChannelKey,
  type SoundChannelToggles,
  type WallpaperSettings,
} from '../types';

const COMPANION_KEYS: readonly CompanionKind[] = [
  'snowman',
  'penguin',
  'reindeer',
  'polar-bear',
  'elf',
  'gingerbread',
];

const SOUND_CHANNEL_KEYS: readonly SoundChannelKey[] = [
  'wind',
  'bells',
  'treeRustle',
  'sleighReindeer',
  'snowCrunch',
  'snowballThrow',
  'festiveEvents',
];

function normalizeCompanionCounts(raw?: Partial<Record<string, unknown>> | null): CompanionCounts {
  const result = { ...DEFAULT_SETTINGS.companionCounts, snowman: 0 };
  if (!raw || typeof raw !== 'object') return result;
  for (const key of COMPANION_KEYS) {
    if (key === 'snowman') {
      result.snowman = 0;
      continue;
    }
    const val = raw[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      result[key] = Math.max(0, Math.min(5, Math.round(val)));
    }
  }
  result.snowman = 0;
  return result;
}

function normalizeSoundChannels(raw?: Partial<Record<string, unknown>> | null): SoundChannelToggles {
  const result: SoundChannelToggles = { ...DEFAULT_SOUND_CHANNELS };
  if (!raw || typeof raw !== 'object') return result;
  for (const key of SOUND_CHANNEL_KEYS) {
    const val = raw[key];
    if (typeof val === 'boolean') {
      result[key] = val;
    }
  }
  return result;
}

export const CURRENT_SCENE_STATE_VERSION = 12;
export const PURE_GAME_STORAGE_KEY = 'deck_the_desktop_christmas_v12_castle_depth';

export function createDefaultCalendar(placed = false): AdventCalendarData {
  return {
    placed,
    xRatio: 0.11,
    yRatio: 0.22,
    hungAtDate: getLocalDateString(),
    openedDoors: [],
    previewUnlockAll: false,
  };
}

/** 可选圣诞装扮预设（仅当用户在控制中心主动点击「加载节日装扮预设」时启用，默认初始画布保持纯净游戏原画！） */
export function createWarmChristmasPreset(): {
  snowmen: SnowmanData[];
  trees: ChristmasTreeData[];
  garlands: GarlandData[];
  ornaments: OrnamentData[];
  calendar: AdventCalendarData;
} {
  const snowmen: SnowmanData[] = [
    {
      id: 'preset-snowman-big',
      xRatio: 0.16,
      baseRadius: 34,
      midRadius: 24,
      headRadius: 17,
      balls: 3,
      midOffsetX: -2,
      headOffsetX: 1,
      hat: 'green-tophat',
      scarfColor: '#9e2a2b',
      expression: 'smile',
      prop: 'lantern',
      anchorMode: 'ground',
      dnaSeed: 104729,
      bodyType: 'tall',
      scarfStyle: 'plaid',
      buttonStyle: 'wood',
      scaleFactor: 1.06,
      tiltAngle: -0.04,
    },
    {
      id: 'preset-snowman-chubby',
      xRatio: 0.30,
      baseRadius: 22,
      headRadius: 15,
      balls: 2,
      headOffsetX: -1,
      hat: 'earmuffs',
      scarfColor: '#2d6a6a',
      expression: 'curious',
      prop: 'none',
      anchorMode: 'ground',
      dnaSeed: 228911,
      bodyType: 'chubby-mini',
      scarfStyle: 'fluffy',
      buttonStyle: 'pinecone',
      scaleFactor: 0.92,
      tiltAngle: 0.05,
    },
    {
      id: 'preset-snowman-mid',
      xRatio: 0.74,
      baseRadius: 27,
      midRadius: 19,
      headRadius: 14,
      balls: 3,
      midOffsetX: 2,
      headOffsetX: -1,
      hat: 'santa',
      scarfColor: '#c97b36',
      expression: 'shy',
      prop: 'none',
      anchorMode: 'ground',
      dnaSeed: 389117,
      bodyType: 'pear',
      scarfStyle: 'stripe',
      buttonStyle: 'coal',
      scaleFactor: 1.0,
      tiltAngle: -0.02,
    },
    {
      id: 'preset-snowman-window',
      xRatio: 0.22,
      baseRadius: 15,
      midRadius: 11,
      headRadius: 8,
      balls: 3,
      midOffsetX: 1,
      headOffsetX: 0,
      hat: 'beanie',
      scarfColor: '#b53844',
      expression: 'wink',
      prop: 'none',
      anchorMode: 'window',
      obstacleId: 'mock-win-notes',
      windowXRatio: 0.72,
      dnaSeed: 519203,
      bodyType: 'tilted-playful',
      scarfStyle: 'plaid',
      buttonStyle: 'wood',
      scaleFactor: 0.86,
      tiltAngle: 0.06,
    },
  ];

  const trees: ChristmasTreeData[] = [
    {
      id: 'preset-tree-main',
      xRatio: 0.25,
      scale: 'lg',
      lightMode: 'warm',
      showOrnaments: true,
      showBows: true,
      showCanes: false,
      showGingerbread: false,
      showBells: true,
      showPresents: true,
      showStar: true,
    },
  ];

  return {
    snowmen,
    trees,
    garlands: [],
    ornaments: [],
    calendar: createDefaultCalendar(false),
  };
}

/**
 * 规范化用户本地状态（v8 真多层 3D 视差 + 窗口物理彩条 + 个性化物理雪人）：
 * - 全新启动与旧版（< v8）迁移时彻底清理遗留默认冗余元素（旧款倒数日历、顶部 C9/彩旗、多余平铺小树、呆板双雪人、右上角倒计时）
 * - 保留用户已打开的倒数日历门号进度（placed 重置为 false，主动开启后可继续）
 * - v8+ 状态完整保留用户亲手堆砌的个性化雪人、3D 圣诞树、彩灯与挂饰
 */
export function normalizeState(raw?: Partial<PersistedSceneState> | null): PersistedSceneState {
  const rawVersion = raw?.version ?? 0;
  const isPreV8Legacy = Boolean(raw) && rawVersion < 8;
  const isPreV9Migration = Boolean(raw) && rawVersion < CURRENT_SCENE_STATE_VERSION;

  const settings: WallpaperSettings = {
    ...DEFAULT_SETTINGS,
    ...(raw?.settings ?? {}),
  };

  // v10 升级：老存档自动迁移至全新 Three.js 真 3D 实体旗舰场景「真3D极夜琉璃山谷」（透明模式除外）
  if (isPreV9Migration) {
    if (settings.wallpaperId !== 'transparent') {
      settings.wallpaperId = DEFAULT_SETTINGS.wallpaperId;
    }
    settings.idleWallpaperId = DEFAULT_SETTINGS.idleWallpaperId;
  }

  if (isPreV8Legacy) {
    settings.autoWindowLights = false;
    settings.showCountdown = false;
    settings.windowDecorEnabled = DEFAULT_SETTINGS.windowDecorEnabled;
    settings.windowDecorStyle = DEFAULT_SETTINGS.windowDecorStyle;
    settings.windowCornerOrnamentsEnabled = DEFAULT_SETTINGS.windowCornerOrnamentsEnabled;
    settings.parallaxStrength = DEFAULT_SETTINGS.parallaxStrength;
  }

  // 安全钳制视差强度至 0 ~ 150%（0 = 完全静止，95 = 默认标准电影纵深，150 = 强烈沉浸视差）
  settings.parallaxStrength = Number.isFinite(settings.parallaxStrength)
    ? Math.max(0, Math.min(150, Math.round(settings.parallaxStrength)))
    : DEFAULT_SETTINGS.parallaxStrength;

  // 规范化迷你铲雪车速度倍率（50 ~ 180%，默认 100%）
  settings.plowSpeed =
    typeof raw?.settings?.plowSpeed === 'number' && Number.isFinite(raw.settings.plowSpeed)
      ? Math.max(50, Math.min(180, Math.round(raw.settings.plowSpeed)))
      : DEFAULT_SETTINGS.plowSpeed;

  // 规范化圣诞伙伴团配置（默认开启、snowman=0 与手堆活雪人融合、其余 5 位各 1 只，每类安全钳制至 0 ~ 5）
  settings.companionEnabled =
    typeof raw?.settings?.companionEnabled === 'boolean'
      ? raw.settings.companionEnabled
      : DEFAULT_SETTINGS.companionEnabled;
  settings.companionCounts = normalizeCompanionCounts(
    raw?.settings?.companionCounts as Partial<Record<string, unknown>> | undefined
  );
  settings.snowmanStationary =
    typeof raw?.settings?.snowmanStationary === 'boolean'
      ? raw.settings.snowmanStationary
      : DEFAULT_SETTINGS.snowmanStationary;

  // 规范化 7 项场景感知冬夜音效开关（默认全部开启，并彻底停用旧版背景八音盒音乐）
  settings.soundChannels = normalizeSoundChannels(
    raw?.settings?.soundChannels as Partial<Record<string, unknown>> | undefined
  );
  settings.musicBoxEnabled = false;
  settings.localMusicTracks = [];
  delete settings.musicTrackId;
  delete settings.musicShuffle;
  delete settings.musicVolume;

  const rawCal = raw?.calendar;
  const calendar: AdventCalendarData = rawCal
    ? {
        // 旧版 (<v8) 升级时强制收起默认遮挡教堂塔尖的倒数日历，但保留用户已开启过的门号记录
        placed: isPreV8Legacy ? false : Boolean(rawCal.placed),
        xRatio: typeof rawCal.xRatio === 'number' ? rawCal.xRatio : 0.11,
        yRatio: typeof rawCal.yRatio === 'number' ? rawCal.yRatio : 0.22,
        obstacleId: rawCal.obstacleId,
        offsetX: rawCal.offsetX,
        offsetY: rawCal.offsetY,
        hungAtDate: rawCal.hungAtDate || getLocalDateString(),
        openedDoors: Array.isArray(rawCal.openedDoors)
          ? rawCal.openedDoors.filter((d) => Number.isInteger(d) && d >= 1 && d <= 25)
          : [],
        previewUnlockAll: Boolean(rawCal.previewUnlockAll),
      }
    : createDefaultCalendar(false);

  const rawSnowmen = isPreV8Legacy ? [] : Array.isArray(raw?.snowmen) ? raw.snowmen : [];
  const snowmen: SnowmanData[] = rawSnowmen.map((s) => {
    if (s && typeof s === 'object' && 'stationary' in s && s.stationary !== undefined) {
      return { ...s, stationary: Boolean(s.stationary) };
    }
    return s;
  });

  return {
    version: CURRENT_SCENE_STATE_VERSION,
    settings,
    snowmen,
    trees: isPreV8Legacy ? [] : Array.isArray(raw?.trees) ? raw.trees : [],
    garlands: isPreV8Legacy ? [] : Array.isArray(raw?.garlands) ? raw.garlands : [],
    ornaments: isPreV8Legacy ? [] : Array.isArray(raw?.ornaments) ? raw.ornaments : [],
    calendar,
  };
}

export function loadLocalState(): PersistedSceneState {
  try {
    const str = window.localStorage.getItem(PURE_GAME_STORAGE_KEY);
    if (str) {
      return normalizeState(JSON.parse(str) as Partial<PersistedSceneState>);
    }
    return normalizeState(null);
  } catch {
    return normalizeState(null);
  }
}

export function saveLocalState(state: PersistedSceneState): void {
  try {
    window.localStorage.setItem(PURE_GAME_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 忽略无痕/受限环境存储异常
  }
}
