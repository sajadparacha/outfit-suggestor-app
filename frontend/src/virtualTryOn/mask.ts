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

/**
 * Deterministic heuristic matte for flat-background product photos.
 *
 * This is *not* learned segmentation. It samples the border colour, removes only
 * background connected to the border within `tolerance`, then keeps the component
 * containing the seed. Callers must run `assessMaskQuality` and reject rather
 * than render when the result is implausible. Complex backgrounds are expected to
 * fail; that limitation is documented in `DECISIONS.md`.
 */
export function chromaMatte(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  options: {
    tolerance?: number;
    featherRadius?: number;
    seed?: { x: number; y: number };
  } = {}
): AlphaMask {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('chromaMatte: dimensions must be positive integers');
  }
  if (rgba.length !== width * height * 4) {
    throw new Error('chromaMatte: expected RGBA pixel buffer');
  }
  const tolerance = options.tolerance ?? 30;
  const featherRadius = options.featherRadius ?? 1;

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let borderCount = 0;
  const sample = (x: number, y: number): void => {
    const index = (y * width + x) * 4;
    if (rgba[index + 3] < 8) return;
    sumR += rgba[index];
    sumG += rgba[index + 1];
    sumB += rgba[index + 2];
    borderCount += 1;
  };
  for (let x = 0; x < width; x += 1) {
    sample(x, 0);
    sample(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    sample(0, y);
    sample(width - 1, y);
  }
  if (borderCount === 0) throw new Error('chromaMatte: no opaque border pixels');
  const bgR = sumR / borderCount;
  const bgG = sumG / borderCount;
  const bgB = sumB / borderCount;

  const total = width * height;
  const isBackground = new Uint8Array(total);
  const visited = new Uint8Array(total);
  const stack: number[] = [];

  const isClose = (index: number): boolean => {
    const pixel = index * 4;
    const dr = rgba[pixel] - bgR;
    const dg = rgba[pixel + 1] - bgG;
    const db = rgba[pixel + 2] - bgB;
    return Math.sqrt(dr * dr + dg * dg + db * db) <= tolerance;
  };
  const push = (index: number): void => {
    if (visited[index] || !isClose(index)) return;
    visited[index] = 1;
    isBackground[index] = 1;
    stack.push(index);
  };

  for (let x = 0; x < width; x += 1) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    push(y * width);
    push(y * width + width - 1);
  }
  while (stack.length > 0) {
    const index = stack.pop() as number;
    const x = index % width;
    const y = (index - x) / width;
    if (x > 0) push(index - 1);
    if (x < width - 1) push(index + 1);
    if (y > 0) push(index - width);
    if (y < height - 1) push(index + width);
  }

  const data = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    if (!isBackground[i]) data[i] = 255;
  }
  let mask: AlphaMask = { width, height, data };
  if (options.seed) mask = keepConnectedComponent(mask, options.seed, 128);
  if (featherRadius > 0) mask = featherMask(mask, featherRadius);
  return mask;
}

/** Deterministic k-means (no RNG): initial centres are evenly spaced samples. */
function kmeans(
  samples: ReadonlyArray<readonly [number, number, number]>,
  k: number,
  iterations: number
): { centers: Array<[number, number, number]>; assign: (p: readonly number[]) => number } {
  const centers: Array<[number, number, number]> = [];
  for (let i = 0; i < k; i += 1) {
    const sample = samples[Math.floor((i * samples.length) / k) % samples.length];
    centers.push([sample[0], sample[1], sample[2]]);
  }
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (const sample of samples) {
      let bestIndex = 0;
      let bestDistance = Infinity;
      for (let c = 0; c < centers.length; c += 1) {
        const dr = sample[0] - centers[c][0];
        const dg = sample[1] - centers[c][1];
        const db = sample[2] - centers[c][2];
        const distance = dr * dr + dg * dg + db * db;
        if (distance < bestDistance) {
          bestDistance = distance;
          bestIndex = c;
        }
      }
      sums[bestIndex][0] += sample[0];
      sums[bestIndex][1] += sample[1];
      sums[bestIndex][2] += sample[2];
      sums[bestIndex][3] += 1;
    }
    let moved = false;
    for (let c = 0; c < centers.length; c += 1) {
      const [r, g, b, count] = sums[c];
      if (count === 0) continue;
      const next: [number, number, number] = [r / count, g / count, b / count];
      if (next[0] !== centers[c][0] || next[1] !== centers[c][1] || next[2] !== centers[c][2]) {
        centers[c] = next;
        moved = true;
      }
    }
    if (!moved) break;
  }
  const assign = (p: readonly number[]): number => {
    let bestIndex = 0;
    let bestDistance = Infinity;
    for (let c = 0; c < centers.length; c += 1) {
      const dr = p[0] - centers[c][0];
      const dg = p[1] - centers[c][1];
      const db = p[2] - centers[c][2];
      const distance = dr * dr + dg * dg + db * db;
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = c;
      }
    }
    return bestIndex;
  };
  return { centers, assign };
}

export const CLUSTER_MATTE_VERSION = 'v2-cluster';

/**
 * Colour-cluster background matte for real wardrobe photos.
 *
 * Studio and retailer images rarely have one flat background colour: this repo's
 * own wardrobe photos use two-tone backdrops and the garment often touches an
 * edge, which defeats border-colour flood fill. Instead the image is clustered in
 * RGB and any cluster that dominates the border ring while being rare in the
 * central core is treated as background. The largest remaining component becomes
 * the garment.
 *
 * Still a heuristic, not segmentation: it cannot recover a garment from a busy
 * scene and fails closed when no background cluster exists.
 */
export function clusterMatte(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  options: {
    clusters?: number;
    scoreMin?: number;
    iterations?: number;
    featherRadius?: number;
    seed?: { x: number; y: number };
  } = {}
): AlphaMask {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('clusterMatte: dimensions must be positive integers');
  }
  if (rgba.length !== width * height * 4) {
    throw new Error('clusterMatte: expected RGBA pixel buffer');
  }
  const k = Math.max(2, Math.min(8, options.clusters ?? 5));
  const scoreMin = options.scoreMin ?? 0.25;
  const iterations = options.iterations ?? 10;
  const featherRadius = options.featherRadius ?? 1;
  const total = width * height;

  const samples: Array<[number, number, number]> = [];
  const stride = Math.max(1, Math.floor(Math.sqrt(total / 20000)));
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const index = (y * width + x) * 4;
      if (rgba[index + 3] < 8) continue;
      samples.push([rgba[index], rgba[index + 1], rgba[index + 2]]);
    }
  }
  if (samples.length < k) throw new Error('clusterMatte: not enough pixels');

  const { assign } = kmeans(samples, k, iterations);

  const bandX = Math.max(1, Math.round(width * 0.08));
  const bandY = Math.max(1, Math.round(height * 0.08));
  const coreX0 = Math.round(width * 0.3);
  const coreX1 = Math.round(width * 0.7);
  const coreY0 = Math.round(height * 0.3);
  const coreY1 = Math.round(height * 0.7);

  const borderCount = new Array<number>(k).fill(0);
  const coreCount = new Array<number>(k).fill(0);
  const labels = new Int32Array(total);
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const index = (y * width + x) * 4;
      const label = assign([rgba[index], rgba[index + 1], rgba[index + 2]]);
      labels[y * width + x] = label + 1;
      const onBorder = x < bandX || x >= width - bandX || y < bandY || y >= height - bandY;
      if (onBorder) borderCount[label] += 1;
      if (x >= coreX0 && x < coreX1 && y >= coreY0 && y < coreY1) coreCount[label] += 1;
    }
  }
  let borderTotal = 0;
  let coreTotal = 0;
  for (let c = 0; c < k; c += 1) {
    borderTotal += borderCount[c];
    coreTotal += coreCount[c];
  }
  if (borderTotal === 0 || coreTotal === 0) throw new Error('clusterMatte: empty sampling bands');

  const isBackgroundCluster = new Array<boolean>(k).fill(false);
  let backgroundClusters = 0;
  for (let c = 0; c < k; c += 1) {
    const score = borderCount[c] / borderTotal - coreCount[c] / coreTotal;
    if (score >= scoreMin) {
      isBackgroundCluster[c] = true;
      backgroundClusters += 1;
    }
  }
  if (backgroundClusters === 0) {
    throw new Error('clusterMatte: no background cluster found');
  }

  // Full-resolution labelling; the 2px grid above only measured the bands.
  const data = new Uint8Array(total);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      if (rgba[index + 3] < 8) continue;
      const label = assign([rgba[index], rgba[index + 1], rgba[index + 2]]);
      data[y * width + x] = isBackgroundCluster[label] ? 0 : 255;
    }
  }

  let mask: AlphaMask = { width, height, data };
  mask = keepLargestComponent(mask, 128);
  if (options.seed) mask = keepConnectedComponent(mask, options.seed, 128);
  if (featherRadius > 0) mask = featherMask(mask, featherRadius);
  return mask;
}

/** Keep only the largest 4-connected opaque region. */
export function keepLargestComponent(mask: AlphaMask, threshold = 128): AlphaMask {
  assertMask(mask);
  const { width, height, data } = mask;
  const visited = new Uint8Array(width * height);
  let best: number[] = [];
  for (let start = 0; start < data.length; start += 1) {
    if (data[start] < threshold || visited[start]) continue;
    const component: number[] = [];
    const stack = [start];
    visited[start] = 1;
    while (stack.length > 0) {
      const index = stack.pop() as number;
      component.push(index);
      const x = index % width;
      const y = (index - x) / width;
      if (x > 0 && data[index - 1] >= threshold && !visited[index - 1]) {
        visited[index - 1] = 1;
        stack.push(index - 1);
      }
      if (x < width - 1 && data[index + 1] >= threshold && !visited[index + 1]) {
        visited[index + 1] = 1;
        stack.push(index + 1);
      }
      if (y > 0 && data[index - width] >= threshold && !visited[index - width]) {
        visited[index - width] = 1;
        stack.push(index - width);
      }
      if (y < height - 1 && data[index + width] >= threshold && !visited[index + width]) {
        visited[index + width] = 1;
        stack.push(index + width);
      }
    }
    if (component.length > best.length) best = component;
  }
  const out = new Uint8Array(width * height);
  for (const index of best) out[index] = data[index];
  return { width, height, data: out };
}
