/**
 * @deprecated 背景八音盒音乐演奏已在第二轮音效升级中彻底取消，
 * 现由 `SoundEngine.ts` 的「场景感知 · 纯合成冬夜音效系统」（7 项分项音效开关）取代。
 * 本文件不再被 `SoundEngine.ts` 加载或演奏，仅暂留静态数据结构导出以保证旧测试在更新前可正常通过类型检查。
 */

export type BuiltinTrackId =
  | 'we-wish'
  | 'jingle-bells'
  | 'deck-the-halls'
  | 'silent-night'
  | 'sugar-plum';

export type MusicTimbre = 'music-box' | 'celesta';

/** 单个乐步：同时承载主旋律与柔和伴奏声部 */
export interface MusicStep {
  /** 主旋律 MIDI 音高（单音、双音和弦或 null 休止） */
  melody: number | number[] | null;
  /** 拍长（以四分音符为 1 拍） */
  beats: number;
  /** 柔和低音/和弦伴奏 MIDI 音高（可选） */
  accompaniment?: number | number[];
  /** 主旋律相对力度 (0~1，默认 1.0) */
  velocity?: number;
  /** 伴奏相对力度 (0~1，默认 0.52) */
  accVelocity?: number;
  /** 是否轻点断奏（用于钢片琴精灵跳跃感） */
  staccato?: boolean;
}

export interface BuiltinMusicTrack {
  id: BuiltinTrackId;
  title: string;
  subtitle: string;
  bpm: number;
  timbre: MusicTimbre;
  /** 曲末自然留白时间（毫秒），留白后自动顺播或随机切下一首 */
  endPauseMs: number;
  steps: readonly MusicStep[];
}

export const DEFAULT_TRACK_ID: BuiltinTrackId = 'we-wish';

/** MIDI 音高转标准十二平均律频率（A4 = 69 = 440Hz） */
export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** 辅助构造乐步，保持曲谱简洁直观 */
function step(
  melody: number | number[] | null,
  beats: number,
  accompaniment?: number | number[],
  opts?: { velocity?: number; accVelocity?: number; staccato?: boolean }
): MusicStep {
  return {
    melody,
    beats,
    accompaniment,
    velocity: opts?.velocity,
    accVelocity: opts?.accVelocity,
    staccato: opts?.staccato,
  };
}

// ============================================================================
// 1. We Wish You a Merry Christmas（C 大调，3/4 拍，传统温馨八音盒编曲）
// ============================================================================
const WE_WISH_STEPS: readonly MusicStep[] = [
  // A 段：We wish you a Merry Christmas × 3 + and a Happy New Year
  step(67, 1, 60, { velocity: 0.88 }), // G4 弱起
  // 小节 1 (C)
  step(72, 1, [60, 64]),
  step(72, 0.5),
  step(74, 0.5),
  step(72, 0.5, 67),
  step(71, 0.5),
  // 小节 2 (F)
  step(69, 1, [53, 60]),
  step(69, 1, 65),
  step(69, 1, 57),
  // 小节 3 (D7)
  step(74, 1, [62, 66]),
  step(74, 0.5),
  step(76, 0.5),
  step(74, 0.5, 69),
  step(72, 0.5),
  // 小节 4 (G)
  step(71, 1, [55, 62]),
  step(67, 1, 62),
  step(67, 1, 59),
  // 小节 5 (C/E -> C7)
  step(76, 1, [60, 67]),
  step(76, 0.5),
  step(77, 0.5),
  step(76, 0.5, 67),
  step(74, 0.5),
  // 小节 6 (Am)
  step(72, 1, [57, 64]),
  step(69, 1, 64),
  step(67, 0.5, 60),
  step(67, 0.5),
  // 小节 7 (F - Dm7 - G7)
  step(69, 1, [53, 60]),
  step(74, 1, [62, 65]),
  step(71, 1, [55, 62]),
  // 小节 8 (C 终止)
  step(72, 2, [60, 64, 67]),

  // B 段：Good tidings we bring to you and your kin
  step(67, 1, 64, { velocity: 0.88 }),
  // 小节 9 (C)
  step(72, 1, [60, 64]),
  step(72, 1, 67),
  step(72, 1, 64),
  // 小节 10 (G)
  step(71, 2, [55, 62, 67]),
  step(71, 1, 62),
  // 小节 11 (Am - G - F)
  step(72, 1, [57, 64]),
  step(71, 1, [55, 62]),
  step(69, 1, [53, 60]),
  // 小节 12 (G)
  step(67, 2, [55, 59, 62]),
  step(74, 1, 67),
  // 小节 13 (C - G/B - Am)
  step(76, 1, [60, 67]),
  step(74, 1, [59, 62]),
  step(72, 1, [57, 64]),
  // 小节 14 (C - G)
  step(79, 1, [60, 64, 67]),
  step(67, 1, [55, 62]),
  step(67, 0.5),
  step(67, 0.5),
  // 小节 15 (F - Dm - G)
  step(69, 1, [53, 60]),
  step(74, 1, [62, 65]),
  step(71, 1, [55, 62]),
  // 小节 16 (C)
  step(72, 2, [60, 64, 67]),

  // 华丽尾声再现 A 段（轻快闪亮的高音八音盒质感）
  step(67, 1, 60, { velocity: 0.86 }),
  step(72, 1, [60, 64]),
  step(72, 0.5),
  step(74, 0.5),
  step(72, 0.5, 67),
  step(71, 0.5),
  step(69, 1, [53, 60]),
  step(69, 1, 65),
  step(69, 1, 60),
  step(74, 1, [62, 66]),
  step(74, 0.5),
  step(76, 0.5),
  step(74, 0.5, 69),
  step(72, 0.5),
  step(71, 1, [55, 62]),
  step(67, 1, 62),
  step(67, 1, 59),
  step(76, 1, [60, 67]),
  step(76, 0.5),
  step(77, 0.5),
  step(76, 0.5, 67),
  step(74, 0.5),
  step(72, 1, [57, 64]),
  step(69, 1, 64),
  step(67, 0.5, 60),
  step(67, 0.5),
  step(69, 1, [53, 60]),
  step(74, 1, [62, 65]),
  step(71, 1, [55, 62]),
  step([72, 84], 3, [60, 64, 67], { velocity: 0.92 }),
];

// ============================================================================
// 2. Jingle Bells · 铃儿响叮当（C 大调，4/4 拍，欢快清脆八音盒编曲）
// ============================================================================
const JINGLE_BELLS_STEPS: readonly MusicStep[] = [
  // 副歌第一段
  step(76, 1, [60, 67]),
  step(76, 1, 64),
  step(76, 2, [60, 67]),
  step(76, 1, [60, 67]),
  step(76, 1, 64),
  step(76, 2, [60, 67]),
  step(76, 1, [60, 67]),
  step(79, 1, 64),
  step(72, 1.5, [60, 64]),
  step(74, 0.5),
  step(76, 2, [60, 67]),
  step(null, 1, [64, 67], { accVelocity: 0.44 }),
  step(null, 1, 72, { accVelocity: 0.38 }),

  step(77, 1, [53, 60]),
  step(77, 1, 65),
  step(77, 1.5, [53, 60]),
  step(77, 0.5),
  step(77, 1, 65),
  step(76, 1, [60, 67]),
  step(76, 1, 64),
  step(76, 0.5),
  step(76, 0.5),
  step(76, 1, [62, 69]),
  step(74, 1, 66),
  step(74, 1, 62),
  step(76, 1, 66),
  step(74, 2, [55, 59, 62]),
  step(79, 2, [55, 62, 67]),

  // 副歌第二段
  step(76, 1, [60, 67]),
  step(76, 1, 64),
  step(76, 2, [60, 67]),
  step(76, 1, [60, 67]),
  step(76, 1, 64),
  step(76, 2, [60, 67]),
  step(76, 1, [60, 67]),
  step(79, 1, 64),
  step(72, 1.5, [60, 64]),
  step(74, 0.5),
  step(76, 2, [60, 67]),
  step(null, 1, [64, 67], { accVelocity: 0.44 }),
  step(null, 1, 72, { accVelocity: 0.38 }),

  step(77, 1, [53, 60]),
  step(77, 1, 65),
  step(77, 1.5, [53, 60]),
  step(77, 0.5),
  step(77, 1, 65),
  step(76, 1, [60, 67]),
  step(76, 1, 64),
  step(76, 0.5),
  step(76, 0.5),
  step(79, 1, [55, 62]),
  step(79, 1, 59),
  step(77, 1, [55, 62]),
  step(74, 1, 67),
  step([72, 84], 3, [60, 64, 67]),
  step(null, 1, 67, { accVelocity: 0.35 }),

  // 主歌轻快间奏（Dashing through the snow）
  step(67, 1, [60, 64]),
  step(76, 1, 67),
  step(74, 1, 64),
  step(72, 1, 67),
  step(67, 2, [60, 64]),
  step(null, 1, 67, { accVelocity: 0.4 }),
  step(67, 0.5),
  step(67, 0.5),
  step(67, 1, [60, 64]),
  step(76, 1, 67),
  step(74, 1, 64),
  step(72, 1, 67),
  step(69, 3, [53, 60, 65]),
  step(null, 1, 60, { accVelocity: 0.4 }),

  step(69, 1, [53, 60]),
  step(77, 1, 65),
  step(76, 1, 60),
  step(74, 1, 65),
  step(71, 3, [55, 62, 67]),
  step(null, 1, 62, { accVelocity: 0.4 }),
  step(79, 1, [55, 62]),
  step(79, 1, 67),
  step(77, 1, 62),
  step(74, 1, 59),
  step([72, 76], 3.5, [60, 64, 67]),
];

// ============================================================================
// 3. Deck the Halls · 装饰大厅（G 大调，4/4 拍，明快威尔士圣诞颂歌）
// ============================================================================
const DECK_THE_HALLS_STEPS: readonly MusicStep[] = [
  // A1：Deck the halls with boughs of holly, Fa la la la la, la la la la
  step(74, 1.5, [55, 59, 62]),
  step(72, 0.5),
  step(71, 1, 62),
  step(69, 1, 66),
  step(67, 1, [55, 59]),
  step(69, 1, 62),
  step(71, 1, 67),
  step(67, 1, 62),
  step(69, 0.5, [60, 64]),
  step(71, 0.5),
  step(72, 0.5),
  step(69, 0.5, 64),
  step(71, 1.5, [55, 62]),
  step(69, 0.5),
  step(67, 1, 62),
  step(66, 1, [57, 62]),
  step(67, 2, [55, 59, 62]),

  // A2：'Tis the season to be jolly, Fa la la la la, la la la la
  step(74, 1.5, [55, 62, 67]),
  step(72, 0.5),
  step(71, 1, 67),
  step(69, 1, 66),
  step(67, 1, [55, 59]),
  step(69, 1, 62),
  step(71, 1, 67),
  step(67, 1, 59),
  step(69, 0.5, [60, 64]),
  step(71, 0.5),
  step(72, 0.5),
  step(69, 0.5, 64),
  step(71, 1.5, [55, 62]),
  step(69, 0.5),
  step(67, 1, 62),
  step(66, 1, [57, 62]),
  step(67, 2, [55, 59, 62]),

  // B：Don we now our gay apparel, Fa la la, la la la, la la la
  step(69, 1.5, [62, 66]),
  step(71, 0.5),
  step(72, 1, 69),
  step(69, 1, 62),
  step(71, 1.5, [55, 62]),
  step(72, 0.5),
  step(74, 1, 67),
  step(69, 1, 62),
  step(71, 0.5, [59, 64]),
  step(73, 0.5),
  step(74, 1, [57, 64]),
  step(76, 0.5, [62, 66]),
  step(78, 0.5),
  step(79, 1, [55, 67]),
  step(78, 1, [62, 69]),
  step(76, 1, [57, 64]),
  step(74, 2, [62, 66, 69]),

  // A'：Troll the ancient Yuletide carol, Fa la la la la, la la la la!
  step(74, 1.5, [55, 59, 62]),
  step(72, 0.5),
  step(71, 1, 62),
  step(69, 1, 66),
  step(67, 1, [55, 59]),
  step(69, 1, 62),
  step(71, 1, 67),
  step(67, 1, 62),
  step(76, 0.5, [60, 64]),
  step(76, 0.5),
  step(76, 0.5, 67),
  step(76, 0.5),
  step(74, 1.5, [55, 62]),
  step(72, 0.5),
  step(71, 1, [55, 62]),
  step(69, 1, [57, 62, 66]),
  step([67, 79], 3, [55, 59, 62]),
];

// ============================================================================
// 4. Silent Night · 平安夜（F 大调，3/4 拍，温柔雪夜八音盒夜曲）
// ============================================================================
const SILENT_NIGHT_STEPS: readonly MusicStep[] = [
  // Si-lent night
  step(72, 1.5, [53, 60], { velocity: 0.9 }),
  step(74, 0.5, 65),
  step(72, 1, 69),
  step(69, 2, [53, 60]),
  step(null, 1, [57, 65], { accVelocity: 0.42 }),

  // Ho-ly night
  step(72, 1.5, [53, 60], { velocity: 0.9 }),
  step(74, 0.5, 65),
  step(72, 1, 69),
  step(69, 2, [53, 60]),
  step(null, 1, [57, 65], { accVelocity: 0.42 }),

  // All is calm
  step(79, 2, [60, 64, 70]),
  step(79, 1, 64),
  step(76, 2, [60, 67]),
  step(null, 1, 70, { accVelocity: 0.4 }),

  // All is bright
  step(77, 2, [53, 60, 69]),
  step(77, 1, 65),
  step(72, 2, [53, 57, 60]),
  step(null, 1, 65, { accVelocity: 0.42 }),

  // Round yon Vir-gin, Mo-ther and Child
  step(74, 2, [58, 65]),
  step(74, 1, 62),
  step(77, 1.5, [58, 62]),
  step(76, 0.5, 65),
  step(74, 1, 70),
  step(72, 1.5, [53, 60]),
  step(74, 0.5, 65),
  step(72, 1, 69),
  step(69, 2, [53, 60]),
  step(null, 1, 65, { accVelocity: 0.42 }),

  // Ho-ly In-fant so ten-der and mild
  step(74, 2, [58, 65]),
  step(74, 1, 62),
  step(77, 1.5, [58, 62]),
  step(76, 0.5, 65),
  step(74, 1, 70),
  step(72, 1.5, [53, 60]),
  step(74, 0.5, 65),
  step(72, 1, 69),
  step(69, 2, [53, 60]),
  step(null, 1, 65, { accVelocity: 0.42 }),

  // Sleep in hea-ven-ly peace
  step(79, 2, [60, 67]),
  step(79, 1, 64),
  step(82, 1.5, [60, 64]),
  step(79, 0.5, 67),
  step(76, 1, 70),
  step(77, 2, [53, 60, 69]),
  step(null, 1, 65, { accVelocity: 0.42 }),
  step(81, 2, [53, 60, 65]),
  step(null, 1, 69, { accVelocity: 0.4 }),

  // Sleep in hea-ven-ly peace.
  step(77, 1, [53, 60]),
  step(72, 1, 69),
  step(69, 1, 65),
  step(72, 1.5, [60, 67]),
  step(70, 0.5, 64),
  step(67, 1, 64),
  step([65, 77], 3.5, [53, 57, 60], { velocity: 0.85 }),
];

// ============================================================================
// 5. 糖梅仙子舞曲（《胡桃夹子》选段，e 小调，2/4 拍，晶莹钢片琴 + 低音拨奏）
// ============================================================================
const SUGAR_PLUM_STEPS: readonly MusicStep[] = [
  // 轻盈两拍低音拨弦引子
  step(null, 0.5, [52, 59], { accVelocity: 0.5 }),
  step(null, 0.5, 59, { accVelocity: 0.42 }),
  step(null, 0.5, [52, 55], { accVelocity: 0.5 }),
  step(null, 0.5, 59, { accVelocity: 0.42 }),

  // 乐句 1（标志性钢片琴主题）
  step(null, 0.5, 52, { accVelocity: 0.5 }),
  step(79, 0.25, undefined, { staccato: true }),
  step(76, 0.25, undefined, { staccato: true }),
  step(79, 0.5, [55, 59], { staccato: true }),
  step(78, 0.5, 59, { staccato: true }),

  step(75, 0.5, [59, 66], { staccato: true }),
  step(76, 0.5, [52, 55], { staccato: true }),
  step(74, 0.25, undefined, { staccato: true }),
  step(74, 0.25, undefined, { staccato: true }),
  step(74, 0.5, [55, 59], { staccato: true }),

  step(73, 0.25, undefined, { staccato: true }),
  step(73, 0.25, undefined, { staccato: true }),
  step(73, 0.5, [52, 55, 58], { staccato: true }),
  step(72, 0.25, undefined, { staccato: true }),
  step(72, 0.25, undefined, { staccato: true }),
  step(72, 0.5, [52, 57], { staccato: true }),

  step(71, 0.25, 52, { staccato: true }),
  step(76, 0.25, undefined, { staccato: true }),
  step(72, 0.25, undefined, { staccato: true }),
  step(76, 0.25, undefined, { staccato: true }),
  step(71, 0.5, [59, 66], { staccato: true }),
  step(null, 0.5, 59, { accVelocity: 0.44 }),

  // 乐句 2（精灵高音跳跃上行）
  step(null, 0.5, 52, { accVelocity: 0.5 }),
  step(79, 0.25, undefined, { staccato: true }),
  step(76, 0.25, undefined, { staccato: true }),
  step(79, 0.5, [55, 59], { staccato: true }),
  step(78, 0.5, 59, { staccato: true }),

  step(83, 0.5, [55, 62], { staccato: true }),
  step(79, 0.5, 59, { staccato: true }),
  step(78, 0.25, undefined, { staccato: true }),
  step(78, 0.25, undefined, { staccato: true }),
  step(78, 0.5, [57, 62], { staccato: true }),

  step(77, 0.25, undefined, { staccato: true }),
  step(77, 0.25, undefined, { staccato: true }),
  step(77, 0.5, [56, 62], { staccato: true }),
  step(76, 0.25, undefined, { staccato: true }),
  step(76, 0.25, undefined, { staccato: true }),
  step(76, 0.5, [57, 60], { staccato: true }),

  step(75, 0.25, [59, 66], { staccato: true }),
  step(78, 0.25, undefined, { staccato: true }),
  step(76, 0.25, undefined, { staccato: true }),
  step(78, 0.25, undefined, { staccato: true }),
  step(75, 0.5, 59, { staccato: true }),
  step(71, 0.5, 54, { staccato: true }),

  // 乐句 3（星尘琶音华彩回归主调）
  step(79, 0.25, [52, 59], { staccato: true }),
  step(76, 0.25, undefined, { staccato: true }),
  step(79, 0.5, 59, { staccato: true }),
  step(78, 0.5, [59, 66], { staccato: true }),
  step(75, 0.5, 59, { staccato: true }),

  step(76, 0.5, [52, 55], { staccato: true }),
  step(72, 0.25, undefined, { staccato: true }),
  step(71, 0.25, undefined, { staccato: true }),
  step(69, 0.5, [57, 64], { staccato: true }),
  step(67, 0.5, [52, 59], { staccato: true }),

  step(66, 0.25, [59, 63], { staccato: true }),
  step(71, 0.25, undefined, { staccato: true }),
  step(75, 0.25, undefined, { staccato: true }),
  step(78, 0.25, undefined, { staccato: true }),
  step(83, 0.5, 59, { staccato: true }),
  step(81, 0.25, undefined, { staccato: true }),
  step(78, 0.25, undefined, { staccato: true }),

  step(79, 0.25, [52, 59], { staccato: true }),
  step(76, 0.25, undefined, { staccato: true }),
  step(83, 0.25, undefined, { staccato: true }),
  step(79, 0.25, undefined, { staccato: true }),
  step([76, 88], 1.5, [52, 55, 59], { velocity: 0.92 }),
];

/** 内置 5 首圣诞八音盒精选曲目（按 SnowTale 经典顺序排列） */
export const BUILTIN_CHRISTMAS_TRACKS: readonly BuiltinMusicTrack[] = [
  {
    id: 'we-wish',
    title: 'We Wish You a Merry Christmas',
    subtitle: '祝你圣诞快乐 · 八音盒编曲',
    bpm: 138,
    timbre: 'music-box',
    endPauseMs: 1400,
    steps: WE_WISH_STEPS,
  },
  {
    id: 'jingle-bells',
    title: 'Jingle Bells · 铃儿响叮当',
    subtitle: '传统圣诞名曲 · 八音盒编曲',
    bpm: 134,
    timbre: 'music-box',
    endPauseMs: 1400,
    steps: JINGLE_BELLS_STEPS,
  },
  {
    id: 'deck-the-halls',
    title: 'Deck the Halls · 装饰大厅',
    subtitle: '威尔士圣诞颂歌 · 八音盒编曲',
    bpm: 128,
    timbre: 'music-box',
    endPauseMs: 1400,
    steps: DECK_THE_HALLS_STEPS,
  },
  {
    id: 'silent-night',
    title: 'Silent Night · 平安夜',
    subtitle: '舒缓夜曲 · 八音盒编曲',
    bpm: 84,
    timbre: 'music-box',
    endPauseMs: 1800,
    steps: SILENT_NIGHT_STEPS,
  },
  {
    id: 'sugar-plum',
    title: '糖梅仙子舞曲',
    subtitle: '胡桃夹子选段 · 钢片琴编曲',
    bpm: 106,
    timbre: 'celesta',
    endPauseMs: 1600,
    steps: SUGAR_PLUM_STEPS,
  },
];

export function getBuiltinTrackById(id: string): BuiltinMusicTrack | undefined {
  return BUILTIN_CHRISTMAS_TRACKS.find((t) => t.id === id);
}
