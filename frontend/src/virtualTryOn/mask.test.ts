/**
 * Phase E/F — mask quality and compositing-plan tests using synthetic masks.
 * No model assets or image corpus are required for these deterministic checks.
 */
import {
  alphaAt,
  assessMaskQuality,
  boundingBox,
  chromaMatte,
  countComponents,
  coverage,
  createMask,
  cropMask,
  featherMask,
  keepConnectedComponent,
  uncoveredFraction,
} from './mask';
import {
  assessCoverageCompatibility,
  assertCoverageCompatible,
  buildProtectedRegions,
  isProtected,
  orderLayers,
  torsoCenterline,
  unionMasks,
} from './compositor';
import { TryOnError } from './contracts';

/** Fill a rectangle (inclusive) with a value. */
function fillRect(
  mask: ReturnType<typeof createMask>,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  value = 255
) {
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      mask.data[y * mask.width + x] = value;
    }
  }
}

describe('mask operations', () => {
  it('computes coverage and bounding box for a known block', () => {
    const mask = createMask(4, 4);
    fillRect(mask, 1, 1, 2, 2);
    expect(coverage(mask, 128)).toBeCloseTo(4 / 16);
    expect(boundingBox(mask)).toEqual({ x: 1, y: 1, width: 2, height: 2 });
  });

  it('returns null bounding box for an empty mask', () => {
    expect(boundingBox(createMask(3, 3))).toBeNull();
  });

  it('crops with clamping', () => {
    const mask = createMask(4, 4);
    fillRect(mask, 1, 1, 2, 2);
    const cropped = cropMask(mask, { x: 1, y: 1, width: 2, height: 2 });
    expect(cropped.width).toBe(2);
    expect(cropped.height).toBe(2);
    expect(coverage(cropped, 128)).toBe(1);
    // Over-large rect clamps rather than throwing.
    expect(cropMask(mask, { x: 3, y: 3, width: 99, height: 99 }).width).toBe(1);
  });

  it('counts components and removes detached noise', () => {
    const mask = createMask(8, 8);
    fillRect(mask, 1, 1, 2, 2);
    mask.data[6 * 8 + 6] = 255; // speck
    expect(countComponents(mask)).toBe(2);

    const cleaned = keepConnectedComponent(mask, { x: 1, y: 1 });
    expect(countComponents(cleaned)).toBe(1);
    expect(coverage(cleaned, 128)).toBeCloseTo(4 / 64);
  });

  it('keeps a legitimate second component when asked (trouser legs)', () => {
    const mask = createMask(8, 8);
    fillRect(mask, 1, 1, 2, 2);
    fillRect(mask, 5, 5, 6, 6);
    expect(countComponents(mask)).toBe(2);
    // Without a seed, the first component wins — callers must handle categories
    // that legitimately have two parts by skipping this step.
    expect(countComponents(keepConnectedComponent(mask))).toBe(1);
  });

  it('feathers a single pixel outwards conservatively', () => {
    const mask = createMask(5, 5);
    mask.data[2 * 5 + 2] = 255;
    const feathered = featherMask(mask, 1);
    // 3x3 box blur: centre receives 255/9.
    expect(feathered.data[2 * 5 + 2]).toBe(28);
    expect(feathered.data[1 * 5 + 1]).toBe(28);
    expect(feathered.data[0]).toBe(0);
  });

  it('measures uncovered fraction for coverage rejection', () => {
    const inner = createMask(4, 4);
    fillRect(inner, 1, 1, 2, 2);
    const same = createMask(4, 4);
    fillRect(same, 1, 1, 2, 2);
    expect(uncoveredFraction(inner, same)).toBe(0);

    const smaller = createMask(4, 4);
    smaller.data[1 * 4 + 1] = 255;
    expect(uncoveredFraction(inner, smaller)).toBeCloseTo(0.75);
  });

  it('rejects empty, tiny and full-background masks', () => {
    expect(assessMaskQuality(createMask(10, 10)).reason).toBe('empty');

    const tiny = createMask(100, 100);
    tiny.data[0] = 255; // 1/10000 < 1%
    expect(assessMaskQuality(tiny).reason).toBe('tiny');

    const full = createMask(10, 10, 255);
    expect(assessMaskQuality(full).reason).toBe('full_background');
  });

  it('accepts a single plausible component', () => {
    const mask = createMask(10, 10);
    fillRect(mask, 2, 2, 7, 7);
    const quality = assessMaskQuality(mask);
    expect(quality.ok).toBe(true);
    expect(quality.componentCount).toBe(1);
  });
});

describe('compositing plan', () => {
  it('orders legs before upper body before protected foreground', () => {
    const ordered = orderLayers([
      { kind: 'protected' },
      { kind: 'upper', garmentId: 1 },
      { kind: 'trousers', garmentId: 2 },
    ]);
    expect(ordered.map((layer) => layer.kind)).toEqual([
      'trousers',
      'upper',
      'protected',
    ]);
  });

  it('protects the head block around the nose and both hands', () => {
    const regions = buildProtectedRegions({
      nose: { x: 0.5, y: 0.1 },
      leftShoulder: { x: 0.4, y: 0.25 },
      rightShoulder: { x: 0.6, y: 0.25 },
      leftWrist: { x: 0.3, y: 0.6 },
      rightWrist: { x: 0.7, y: 0.6 },
    });
    expect(regions).toHaveLength(3);
    expect(isProtected({ x: 0.5, y: 0.1 }, regions)).toBe(true);
    expect(isProtected({ x: 0.3, y: 0.6 }, regions)).toBe(true);
    expect(isProtected({ x: 0.5, y: 0.5 }, regions)).toBe(false);
  });

  it('skips coverage evaluation when no semantic clothing mask exists', () => {
    const result = assessCoverageCompatibility({
      existingClothing: null,
      garmentUnion: createMask(4, 4, 255),
    });
    expect(result.evaluated).toBe(false);
    expect(result.compatible).toBe(true);
    expect(result.reason).toBe('no_semantic_mask');
  });

  it('rejects a base photo whose clothing exceeds the new garment', () => {
    const existing = createMask(4, 4);
    fillRect(existing, 0, 0, 3, 3); // full body clothing
    const garment = createMask(4, 4);
    fillRect(garment, 1, 1, 2, 2); // only the torso

    const result = assessCoverageCompatibility({
      existingClothing: existing,
      garmentUnion: garment,
      tolerance: 0.15,
    });
    expect(result.evaluated).toBe(true);
    expect(result.compatible).toBe(false);
    expect(result.reason).toBe('old_clothing_exceeds_new_garment');
    expect(() => assertCoverageCompatible(result)).toThrow(TryOnError);
    try {
      assertCoverageCompatible(result);
    } catch (error) {
      expect((error as TryOnError).code).toBe('coverage_incompatible');
    }
  });

  it('accepts a base photo inside tolerance', () => {
    const existing = createMask(10, 10);
    fillRect(existing, 2, 2, 7, 7);
    const garment = createMask(10, 10);
    fillRect(garment, 1, 1, 8, 8);
    const result = assessCoverageCompatibility({
      existingClothing: existing,
      garmentUnion: garment,
    });
    expect(result.compatible).toBe(true);
  });

  it('unions garment masks by max alpha', () => {
    const a = createMask(2, 1);
    a.data[0] = 100;
    const b = createMask(2, 1);
    b.data[0] = 200;
    b.data[1] = 50;
    const union = unionMasks([a, b]);
    expect(Array.from(union.data)).toEqual([200, 50]);
  });

  it('derives the torso centreline from shoulder and hip midpoints', () => {
    const center = torsoCenterline({
      leftShoulder: { x: 0.4, y: 0.2 },
      rightShoulder: { x: 0.6, y: 0.2 },
      leftHip: { x: 0.42, y: 0.55 },
      rightHip: { x: 0.58, y: 0.55 },
    });
    expect(center).toEqual({
      shoulderCenter: { x: 0.5, y: 0.2 },
      hipCenter: { x: 0.5, y: 0.55 },
    });
  });

  it('returns null when hips are missing', () => {
    expect(
      torsoCenterline({
        leftShoulder: { x: 0.4, y: 0.2 },
        rightShoulder: { x: 0.6, y: 0.2 },
      })
    ).toBeNull();
  });
});

describe('chromaMatte', () => {
  const size = 7;

  const flatBackground = (paint: (x: number, y: number) => [number, number, number]): Uint8Array => {
    const rgba = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const [r, g, b] = paint(x, y);
        const index = (y * size + x) * 4;
        rgba[index] = r;
        rgba[index + 1] = g;
        rgba[index + 2] = b;
        rgba[index + 3] = 255;
      }
    }
    return rgba;
  };

  const inSquare = (x: number, y: number) => x >= 2 && x <= 4 && y >= 2 && y <= 4;

  it('removes flat border-connected background and keeps the subject', () => {
    const rgba = flatBackground((x, y) => (inSquare(x, y) ? [0, 0, 0] : [255, 255, 255]));
    const mask = chromaMatte(rgba, size, size, { tolerance: 20, featherRadius: 1 });

    expect(alphaAt(mask, 0, 0)).toBe(0);
    expect(alphaAt(mask, 3, 3)).toBe(255);
    expect(coverage(mask)).toBeGreaterThan(0.1);
    expect(coverage(mask)).toBeLessThan(0.35);
  });

  it('keeps interior background-like pixels that are not connected to the border', () => {
    // Black frame with a white centre: the centre is surrounded, so it is part of the garment.
    const rgba = flatBackground((x, y) =>
      x >= 1 && x <= 5 && y >= 1 && y <= 5 && (x === 3 && y === 3) ? [255, 255, 255] : [0, 0, 0]
    );
    const mask = chromaMatte(rgba, size, size, { tolerance: 20, featherRadius: 0 });
    expect(alphaAt(mask, 3, 3)).toBe(255);
    expect(alphaAt(mask, 0, 0)).toBe(0);
  });

  it('optionally keeps only the component containing the seed', () => {
    const n = 9;
    const rgba = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y += 1) {
      for (let x = 0; x < n; x += 1) {
        const inFirst = x >= 2 && x <= 4 && y >= 2 && y <= 4;
        const inSecond = x >= 5 && x <= 7 && y >= 5 && y <= 7;
        const value = inFirst || inSecond ? 0 : 255;
        const index = (y * n + x) * 4;
        rgba[index] = value;
        rgba[index + 1] = value;
        rgba[index + 2] = value;
        rgba[index + 3] = 255;
      }
    }
    const both = chromaMatte(rgba, n, n, { tolerance: 20, featherRadius: 0 });
    expect(countComponents(both)).toBe(2);

    const seeded = chromaMatte(rgba, n, n, {
      tolerance: 20,
      featherRadius: 0,
      seed: { x: 3, y: 3 },
    });
    expect(countComponents(seeded)).toBe(1);
    expect(alphaAt(seeded, 3, 3)).toBe(255);
    expect(alphaAt(seeded, 6, 6)).toBe(0);
  });

  it('rejects a malformed pixel buffer', () => {
    expect(() => chromaMatte(new Uint8Array(6), 2, 2)).toThrow(/RGBA pixel buffer/);
  });
});
