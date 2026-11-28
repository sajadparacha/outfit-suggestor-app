/**
 * Apply user adjustments to target anchors. Pure and deterministic.
 *
 * The adjustment is applied around the anchor centroid so a scale/rotation feels
 * centred on the garment. `shoulderScale` affects anchors above the centroid and
 * `waistScale` those below it; `lengthScale` stretches vertically. Results are
 * clamped to the normalised image so a slider can never push anchors off-canvas.
 */
import { AnchorMap, Point, TryOnAdjustment } from './contracts';
import { clamp01 } from './geometry';

export function applyAdjustmentToAnchors(
  anchors: AnchorMap,
  adjustment: TryOnAdjustment
): AnchorMap {
  const names = Object.keys(anchors) as Array<keyof AnchorMap>;
  const points = names
    .map((name) => anchors[name])
    .filter((p): p is Point => !!p);
  if (points.length === 0) return { ...anchors };

  const cx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const cy = points.reduce((sum, p) => sum + p.y, 0) / points.length;
  const radians = (adjustment.rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);

  const result: AnchorMap = {};
  for (const name of names) {
    const point = anchors[name];
    if (!point) continue;
    const dx = point.x - cx;
    const dy = point.y - cy;
    const scaleX =
      adjustment.scale * (dy <= 0 ? adjustment.shoulderScale : adjustment.waistScale);
    const scaleY = adjustment.scale * adjustment.lengthScale;
    const rx = dx * scaleX;
    const ry = dy * scaleY;
    result[name] = {
      x: clamp01(cx + rx * cos - ry * sin + adjustment.offsetX),
      y: clamp01(cy + rx * sin + ry * cos + adjustment.offsetY),
    };
  }
  return result;
}
