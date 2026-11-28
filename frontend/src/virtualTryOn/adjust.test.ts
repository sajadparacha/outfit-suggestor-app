import { DEFAULT_ADJUSTMENT } from './contracts';
import { applyAdjustmentToAnchors } from './adjust';

const anchors = {
  leftShoulder: { x: 0.4, y: 0.4 },
  rightShoulder: { x: 0.6, y: 0.4 },
  leftHem: { x: 0.45, y: 0.6 },
  rightHem: { x: 0.55, y: 0.6 },
};

describe('applyAdjustmentToAnchors', () => {
  it('returns the same anchors for the neutral adjustment', () => {
    expect(applyAdjustmentToAnchors(anchors, DEFAULT_ADJUSTMENT)).toEqual(anchors);
  });

  it('translates every anchor by the offset', () => {
    const result = applyAdjustmentToAnchors(anchors, {
      ...DEFAULT_ADJUSTMENT,
      offsetX: 0.05,
      offsetY: -0.02,
    });
    expect(result.leftShoulder!.x).toBeCloseTo(0.45, 10);
    expect(result.leftShoulder!.y).toBeCloseTo(0.38, 10);
    expect(result.rightHem!.x).toBeCloseTo(0.6, 10);
  });

  it('clamps anchors inside the normalised image', () => {
    const result = applyAdjustmentToAnchors(anchors, {
      ...DEFAULT_ADJUSTMENT,
      offsetX: 10,
      offsetY: -10,
    });
    for (const point of Object.values(result)) {
      expect(point!.x).toBeGreaterThanOrEqual(0);
      expect(point!.x).toBeLessThanOrEqual(1);
      expect(point!.y).toBeGreaterThanOrEqual(0);
      expect(point!.y).toBeLessThanOrEqual(1);
    }
  });

  it('scales length without moving the centroid horizontally', () => {
    const result = applyAdjustmentToAnchors(anchors, {
      ...DEFAULT_ADJUSTMENT,
      lengthScale: 1.2,
    });
    const cx = (result.leftShoulder!.x + result.rightShoulder!.x) / 2;
    expect(cx).toBeCloseTo(0.5, 10);
    expect(result.leftHem!.y - result.leftShoulder!.y).toBeGreaterThan(0.2);
  });
});
