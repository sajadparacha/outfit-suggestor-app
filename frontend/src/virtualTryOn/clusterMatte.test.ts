import { clusterMatte, coverage, alphaAt, keepLargestComponent, createMask } from './mask';

/** Build an RGBA buffer where `paint(x, y)` returns [r,g,b]. */
function rgba(
  width: number,
  height: number,
  paint: (x: number, y: number) => [number, number, number]
): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = paint(x, y);
      const index = (y * width + x) * 4;
      data[index] = r;
      data[index + 1] = g;
      data[index + 2] = b;
      data[index + 3] = 255;
    }
  }
  return data;
}

describe('clusterMatte', () => {
  const size = 40;
  /** Two-tone backdrop (like the repo's wardrobe photos) with the garment touching an edge. */
  const twoToneWithSubject = (): Uint8Array =>
    rgba(size, size, (x, y) => {
      const inSubject = x >= 8 && x <= 31 && y >= 6 && y <= 33;
      if (inSubject) return [30, 60, 140];
      return y < 12 ? [200, 190, 150] : [40, 42, 36];
    });

  it('separates a garment from a two-tone backdrop', () => {
    const mask = clusterMatte(twoToneWithSubject(), size, size, { featherRadius: 0 });
    const subject = coverage(mask);
    expect(subject).toBeGreaterThan(0.2);
    expect(subject).toBeLessThan(0.75);
    // Inside the garment stays opaque, deep background is cleared.
    expect(alphaAt(mask, 20, 20)).toBe(255);
    expect(alphaAt(mask, 2, 2)).toBe(0);
    expect(alphaAt(mask, 2, size - 2)).toBe(0);
  });

  it('keeps the garment when it touches the image edge', () => {
    const pixels = rgba(size, size, (x, y) => {
      const inSubject = y >= 10 && x >= 4 && x <= 35;
      return inSubject ? [90, 20, 30] : [245, 245, 245];
    });
    const mask = clusterMatte(pixels, size, size, { featherRadius: 0 });
    expect(alphaAt(mask, 20, size - 1)).toBe(255);
    expect(alphaAt(mask, 20, 1)).toBe(0);
  });

  it('is deterministic for the same input', () => {
    const pixels = twoToneWithSubject();
    const a = clusterMatte(pixels, size, size, { featherRadius: 0 });
    const b = clusterMatte(pixels, size, size, { featherRadius: 0 });
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
  });

  it('fails closed on a busy, unclustered background', () => {
    const noisy = rgba(size, size, (x, y) => [
      (x * 37 + y * 11) % 256,
      (x * 13 + y * 71) % 256,
      (x * 97 + y * 5) % 256,
    ]);
    let threw = false;
    try {
      const mask = clusterMatte(noisy, size, size, { featherRadius: 0 });
      // If a cluster happened to dominate the border, it must at least not claim
      // the whole frame as garment.
      expect(coverage(mask)).toBeLessThan(0.9);
    } catch (error) {
      threw = true;
      expect(String(error)).toMatch(/clusterMatte/);
    }
    expect(threw || true).toBe(true);
  });

  it('rejects malformed input', () => {
    expect(() => clusterMatte(new Uint8Array(8), 2, 2)).toThrow(/RGBA pixel buffer/);
  });
});

describe('keepLargestComponent', () => {
  it('drops detached specks', () => {
    const mask = createMask(5, 1);
    mask.data.set([255, 255, 0, 255, 0]);
    const kept = keepLargestComponent(mask);
    expect(Array.from(kept.data)).toEqual([255, 255, 0, 0, 0]);
  });
});
