import type { ObstacleRect } from '../types';

/**
 * 通用多软件窗口堆叠防穿模遮挡工具
 *
 * 全项目统一 Z-Order 契约（与 Windows 宿主 WindowBoundsTracker.cs 对齐）：
 * - 仅将软件窗口（kind === 'window' || kind === 'mock-window'）视为窗口遮挡体；
 * - zIndex 数值越大表示越靠顶层/前景；
 * - 若缺省 zIndex（或非有限数值），则按数组顺序排在前面的更靠顶层：effectiveZ = total - index；
 * - 若两窗口有效 Z 相同，数组下标更小者视作更靠顶层，确保排序与遮挡判定满足严格全序关系。
 */

/** 判断障碍物是否为软件窗口（兼容真实窗口与前端模拟窗口） */
export function isWindowObstacle(obs: ObstacleRect): boolean {
  if (!obs) return false;
  const kind = obs.kind as string;
  return kind === 'window' || kind === 'mock-window';
}

/** 计算窗口的有效前景深度值（越大越靠顶层） */
export function getEffectiveWindowZ(
  obs: ObstacleRect,
  index: number,
  total: number,
): number {
  if (typeof obs.zIndex === 'number' && Number.isFinite(obs.zIndex)) {
    return obs.zIndex;
  }
  return total - index;
}

/** 校验窗口矩形几何参数是否有效（防 NaN 与退化零尺寸矩形进入 Canvas 裁剪路径） */
function isValidWindowRect(obs: ObstacleRect): boolean {
  return (
    Number.isFinite(obs.x) &&
    Number.isFinite(obs.y) &&
    Number.isFinite(obs.width) &&
    Number.isFinite(obs.height) &&
    obs.width > 0 &&
    obs.height > 0
  );
}

/** 统一严格前景比较：cand 是否严格排在 target 上方 */
function isStrictlyAbove(
  candZ: number,
  candIndex: number,
  targetZ: number,
  targetIndex: number,
): boolean {
  return candZ > targetZ || (candZ === targetZ && candIndex < targetIndex);
}

/**
 * 按 effectiveZ 升序返回所有软件窗口（最底层先画，最顶层最后画——标准画家算法）
 */
export function sortWindowsBackToFront(obstacles: ObstacleRect[]): ObstacleRect[] {
  if (!obstacles || obstacles.length === 0) return [];
  const total = obstacles.length;
  const indexed: Array<{ obs: ObstacleRect; z: number; index: number }> = [];

  for (let i = 0; i < total; i++) {
    const obs = obstacles[i];
    if (!isWindowObstacle(obs)) continue;
    indexed.push({
      obs,
      z: getEffectiveWindowZ(obs, i, total),
      index: i,
    });
  }

  // z 小的更靠底层先画；z 相等时 index 大的更靠底层先画
  indexed.sort((a, b) => (a.z !== b.z ? a.z - b.z : b.index - a.index));
  return indexed.map((entry) => entry.obs);
}

/**
 * 返回所有严格排在 targetId 对应窗口上方的其他软件窗口矩形列表
 * 若 targetId 不在当前软件窗口列表中，返回空数组
 */
export function getOccludingWindows(
  targetId: string,
  obstacles: ObstacleRect[],
): ObstacleRect[] {
  if (!targetId || !obstacles || obstacles.length === 0) return [];
  const total = obstacles.length;

  let targetIndex = -1;
  let targetZ = 0;
  for (let i = 0; i < total; i++) {
    const obs = obstacles[i];
    if (isWindowObstacle(obs) && obs.id === targetId) {
      targetIndex = i;
      targetZ = getEffectiveWindowZ(obs, i, total);
      break;
    }
  }
  if (targetIndex < 0) return [];

  const occluders: ObstacleRect[] = [];
  for (let i = 0; i < total; i++) {
    if (i === targetIndex) continue;
    const obs = obstacles[i];
    if (!isWindowObstacle(obs) || obs.id === targetId || !isValidWindowRect(obs)) {
      continue;
    }
    const candZ = getEffectiveWindowZ(obs, i, total);
    if (isStrictlyAbove(candZ, i, targetZ, targetIndex)) {
      occluders.push(obs);
    }
  }
  return occluders;
}

/**
 * 返回当前所有有效深度严格大于 minZExclusive 的软件窗口矩形列表
 * （供已关闭窗口遗留的坠落碎雪/断落冰凌按来源层级做防穿模裁剪）
 */
export function getWindowsAboveZ(
  minZExclusive: number,
  obstacles: ObstacleRect[],
): ObstacleRect[] {
  if (!Number.isFinite(minZExclusive) || !obstacles || obstacles.length === 0) {
    return [];
  }
  const total = obstacles.length;
  const result: ObstacleRect[] = [];
  for (let i = 0; i < total; i++) {
    const obs = obstacles[i];
    if (!isWindowObstacle(obs) || !isValidWindowRect(obs)) continue;
    if (getEffectiveWindowZ(obs, i, total) > minZExclusive) {
      result.push(obs);
    }
  }
  return result;
}

/**
 * 判断点 (x, y) 是否落入任何严格排在 targetId 上方的软件窗口矩形内
 */
export function isPointOccludedByUpperWindow(
  x: number,
  y: number,
  targetId: string,
  obstacles: ObstacleRect[],
  padPx = 0,
): boolean {
  if (
    !targetId ||
    !obstacles ||
    obstacles.length === 0 ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  ) {
    return false;
  }
  const total = obstacles.length;

  let targetIndex = -1;
  let targetZ = 0;
  for (let i = 0; i < total; i++) {
    const obs = obstacles[i];
    if (isWindowObstacle(obs) && obs.id === targetId) {
      targetIndex = i;
      targetZ = getEffectiveWindowZ(obs, i, total);
      break;
    }
  }
  if (targetIndex < 0) return false;

  const pad = Number.isFinite(padPx) ? padPx : 0;
  for (let i = 0; i < total; i++) {
    if (i === targetIndex) continue;
    const obs = obstacles[i];
    if (!isWindowObstacle(obs) || obs.id === targetId || !isValidWindowRect(obs)) {
      continue;
    }
    const candZ = getEffectiveWindowZ(obs, i, total);
    if (!isStrictlyAbove(candZ, i, targetZ, targetIndex)) continue;
    if (
      x >= obs.x - pad &&
      x <= obs.x + obs.width + pad &&
      y >= obs.y - pad &&
      y <= obs.y + obs.height + pad
    ) {
      return true;
    }
  }
  return false;
}

/**
 * 判断点 (x, y) 是否落入任意软件窗口矩形内（可排除指定窗口 ID）
 */
export function isPointInsideAnyWindow(
  x: number,
  y: number,
  obstacles: ObstacleRect[],
  excludeId?: string,
  padPx = 0,
): boolean {
  if (!obstacles || obstacles.length === 0 || !Number.isFinite(x) || !Number.isFinite(y)) {
    return false;
  }
  const pad = Number.isFinite(padPx) ? padPx : 0;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (!isWindowObstacle(obs) || !isValidWindowRect(obs)) continue;
    if (excludeId !== undefined && obs.id === excludeId) continue;
    if (
      x >= obs.x - pad &&
      x <= obs.x + obs.width + pad &&
      y >= obs.y - pad &&
      y <= obs.y + obs.height + pad
    ) {
      return true;
    }
  }
  return false;
}

/**
 * 使用指定上层窗口列表对当前绘制进行像素级反向挖空裁剪（Canvas 2D evenodd 规则）
 * - 空列表直接调用 drawFn 零开销；
 * - 多窗重叠时对每个遮挡窗依次求交集挖空，严格保证 Canvas \ (⋃ occluders)，
 *   彻底避免 3 窗重叠时单路径 evenodd 奇偶翻转导致的穿模漏绘。
 */
export function withUpperWindowsClip(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  occluders: ObstacleRect[],
  drawFn: () => void,
  insetTopPx = 0,
): void {
  if (!occluders || occluders.length === 0) {
    drawFn();
    return;
  }

  const inset = Number.isFinite(insetTopPx) ? Math.max(0, insetTopPx) : 0;
  const cw = Number.isFinite(canvasWidth) && canvasWidth > 0 ? canvasWidth : 1920;
  const ch = Number.isFinite(canvasHeight) && canvasHeight > 0 ? canvasHeight : 1080;

  let clipped = false;
  for (let i = 0; i < occluders.length; i++) {
    const topWin = occluders[i];
    if (!isValidWindowRect(topWin)) continue;
    const cutH = Math.max(0, topWin.height - inset);
    if (cutH <= 0) continue;

    if (!clipped) {
      ctx.save();
      clipped = true;
    }
    ctx.beginPath();
    ctx.rect(0, 0, cw, ch);
    ctx.rect(topWin.x, topWin.y + inset, topWin.width, cutH);
    ctx.clip('evenodd');
  }

  if (!clipped) {
    drawFn();
    return;
  }

  try {
    drawFn();
  } finally {
    ctx.restore();
  }
}

/**
 * 对附着在 targetId 对应软件窗口上的绘制操作自动挖空所有排在其上方的软件窗口矩形
 */
export function withWindowOcclusionClip(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  targetId: string,
  obstacles: ObstacleRect[],
  drawFn: () => void,
  insetTopPx = 0,
): void {
  const occluders = getOccludingWindows(targetId, obstacles);
  if (occluders.length === 0) {
    drawFn();
    return;
  }
  withUpperWindowsClip(ctx, canvasWidth, canvasHeight, occluders, drawFn, insetTopPx);
}
