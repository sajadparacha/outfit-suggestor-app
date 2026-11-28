/**
 * Alpha-mask operations for on-device garment preparation and occlusion checks.
 * Pure functions over a simple `Uint8Array` alpha plane — no DOM.
 */
import { Rect } from './contracts';

export interface AlphaMask {
  readonly width: number;
  readonly height: number;
  /** Row-major alpha values, 0 (transparent) … 255 (opaque). */
  readonly data: Uint8Array;
}

export function createMask(width: number, height: number, fill = 0): AlphaMask {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('createMask: dimensions must be positive integers');
  }
  const data = new Uint8Array(width * height);
  if (fill) data.fill(Math.max(0, Math.min(255, fill)));
  return { width, height, data };
}

export function assertMask(mask: AlphaMask): void {
  if (mask.width <= 0 || mask.height <= 0) {
    throw new Error('assertMask: invalid dimensions');
  }
  if (mask.data.length !== mask.width * mask.height) {
    throw new Error('assertMask: data length does not match dimensions');
  }
}

export function alphaAt(mask: AlphaMask, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= mask.width || y >= mask.height) return 0;
  return mask.data[y * mask.width + x];
}

/** Mean alpha in [0,1]. A fully opaque mask has coverage 1. */
export function coverage(mask: AlphaMask, threshold = 0): number {
  assertMask(mask);
  if (threshold <= 0) {
    let sum = 0;
    for (let i = 0; i < mask.data.length; i += 1) sum += mask.data[i];
    return sum / (mask.data.length * 255);
  }
  let count = 0;
  for (let i = 0; i < mask.data.length; i += 1) {
    if (mask.data[i] >= threshold) count += 1;
  }
  return count / mask.data.length;
}

/** Tight bounding box of pixels with alpha >= threshold, or `null` if empty. */
export function boundingBox(mask: AlphaMask, threshold = 8): Rect | null {
  assertMask(mask);
  let minX = mask.width;
  let minY = mask.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < mask.height; y += 1) {
    for (let x = 0; x < mask.width; x += 1) {
      if (mask.data[y * mask.width + x] >= threshold) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Crop to a rectangle, clamping it to the mask bounds. */
export function cropMask(mask: AlphaMask, rect: Rect): AlphaMask {
  assertMask(mask);
  const x0 = Math.max(0, Math.min(mask.width - 1, Math.floor(rect.x)));
  const y0 = Math.max(0, Math.min(mask.height - 1, Math.floor(rect.y)));
  const x1 = Math.max(x0 + 1, Math.min(mask.width, Math.ceil(rect.x + rect.width)));
  const y1 = Math.max(y0 + 1, Math.min(mask.height, Math.ceil(rect.y + rect.height)));
  const width = x1 - x0;
  const height = y1 - y0;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const srcStart = (y0 + y) * mask.width + x0;
    data.set(mask.data.subarray(srcStart, srcStart + width), y * width);
  }
  return { width, height, data };
}

/**
 * Keep only the 4-connected component containing `seed` (default: the first
 * opaque pixel). Removes detached noise such as background specks.
 */
export function keepConnectedComponent(
  mask: AlphaMask,
  seed?: { x: number; y: number },
  threshold = 128
): AlphaMask {
  assertMask(mask);
  const { width, height, data } = mask;
  const visited = new Uint8Array(width * height);
  let start = seed;
  if (!start) {
    for (let i = 0; i < data.length; i += 1) {
      if (data[i] >= threshold) {
        start = { x: i % width, y: Math.floor(i / width) };
        break;
      }
    }
  }
  const out = new Uint8Array(width * height);
  if (!start) return { width, height, data: out };

  const queue: number[] = [];
  const seedIndex = start.y * width + start.x;
  if (data[seedIndex] >= threshold) {
    queue.push(seedIndex);
    visited[seedIndex] = 1;
  }

  while (queue.length > 0) {
    const index = queue.pop() as number;
    out[index] = data[index];
    const x = index % width;
    const y = (index - x) / width;
    const neighbours = [
      x > 0 ? index - 1 : -1,
      x < width - 1 ? index + 1 : -1,
      y > 0 ? index - width : -1,
      y < height - 1 ? index + width : -1,
    ];
    for (const next of neighbours) {
      if (next < 0 || visited[next]) continue;
      if (data[next] >= threshold) {
        visited[next] = 1;
        queue.push(next);
      }
    }
  }
  return { width, height, data: out };
}

/** Count 4-connected opaque components (useful for a "tiny detached noise" check). */
export function countComponents(mask: AlphaMask, threshold = 128): number {
  assertMask(mask);
  const { width, height, data } = mask;
  const visited = new Uint8Array(width * height);
  let components = 0;
  for (let start = 0; start < data.length; start += 1) {
    if (data[start] < threshold || visited[start]) continue;
    components += 1;
    const queue = [start];
    visited[start] = 1;
    while (queue.length > 0) {
      const index = queue.pop() as number;
      const x = index % width;
      const y = (index - x) / width;
      const neighbours = [
        x > 0 ? index - 1 : -1,
        x < width - 1 ? index + 1 : -1,
        y > 0 ? index - width : -1,
        y < height - 1 ? index + width : -1,
      ];
      for (const next of neighbours) {
        if (next < 0 || visited[next] || data[next] < threshold) continue;
        visited[next] = 1;
        queue.push(next);
      }
    }
  }
  return components;
}

/** Conservative box-blur feathering; radius 0 returns an identical copy. */
export function featherMask(mask: AlphaMask, radius = 1): AlphaMask {
  assertMask(mask);
  if (radius <= 0) return { width: mask.width, height: mask.height, data: Uint8Array.from(mask.data) };
  const { width, height, data } = mask;
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      let count = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -radius; dx <= radius; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          sum += data[ny * width + nx];
          count += 1;
        }
      }
      out[y * width + x] = Math.round(sum / count);
    }
  }
  return { width, height, data: out };
}

/**
 * Fraction of `inner`'s opaque pixels that fall outside `outer`. Used to detect
 * incompatible base photos (old clothing covering more than the new garment)
 * so the app can reject instead of inventing skin.
 */
export function uncoveredFraction(
  inner: AlphaMask,
  outer: AlphaMask,
  threshold = 128
): number {
  assertMask(inner);
  assertMask(outer);
  if (inner.width !== outer.width || inner.height !== outer.height) {
    throw new Error('uncoveredFraction: masks must share dimensions');
  }
  let innerCount = 0;
  let uncovered = 0;
  for (let i = 0; i < inner.data.length; i += 1) {
    if (inner.data[i] < threshold) continue;
    innerCount += 1;
    if (outer.data[i] < threshold) uncovered += 1;
  }
  return innerCount === 0 ? 0 : uncovered / innerCount;
}

export type MaskRejection = 'empty' | 'tiny' | 'full_background' | 'not_single_component';

export interface MaskQuality {
  readonly ok: boolean;
  readonly reason?: MaskRejection;
  readonly coverage: number;
  readonly componentCount: number;
}

/**
 * Bounded quality heuristics for a prepared garment mask. `minCoverage` and
 * `maxCoverage` are deliberately conservative; they are not aesthetic judgments.
 */
export function assessMaskQuality(
  mask: AlphaMask,
  options: { minCoverage?: number; maxCoverage?: number; allowDisconnected?: boolean } = {}
): MaskQuality {
  const minCoverage = options.minCoverage ?? 0.01;
  const maxCoverage = options.maxCoverage ?? 0.98;
  const opaque = coverage(mask, 128);
  const components = countComponents(mask);
  if (opaque === 0) {
    return { ok: false, reason: 'empty', coverage: 0, componentCount: 0 };
  }
  if (opaque < minCoverage) {
    return { ok: false, reason: 'tiny', coverage: opaque, componentCount: components };
  }
  if (opaque > maxCoverage) {
    return { ok: false, reason: 'full_background', coverage: opaque, componentCount: components };
  }
  if (!options.allowDisconnected && components > 1) {
    // Legitimate garments can be disconnected (e.g. two trouser legs), so callers
    // may opt in; by default a stray speck is a failure.
    return { ok: false, reason: 'not_single_component', coverage: opaque, componentCount: components };
  }
  return { ok: true, coverage: opaque, componentCount: components };
}
