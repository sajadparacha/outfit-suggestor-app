/**
 * Initial anchor estimation from a prepared garment's tight bounding box.
 *
 * These are deterministic category templates, not learnt predictions. The user
 * can correct every anchor manually afterwards. Coordinates are normalised.
 */
import { AnchorMap, GarmentCategory, Rect } from './contracts';
import { clamp01, validateAnchors } from './geometry';

type Template = ReadonlyArray<readonly [string, number, number]>;

const TEE_TEMPLATE: Template = [
  ['collarCenter', 0.5, 0.04],
  ['leftShoulder', 0.22, 0.1],
  ['rightShoulder', 0.78, 0.1],
  ['leftSleeveEnd', 0.05, 0.32],
  ['rightSleeveEnd', 0.95, 0.32],
  ['leftUnderarm', 0.2, 0.3],
  ['rightUnderarm', 0.8, 0.3],
  ['leftHem', 0.2, 0.98],
  ['rightHem', 0.8, 0.98],
];

const TROUSERS_TEMPLATE: Template = [
  ['waistLeft', 0.18, 0.02],
  ['waistRight', 0.82, 0.02],
  ['crotch', 0.5, 0.3],
  ['leftKneeOuter', 0.05, 0.62],
  ['leftKneeInner', 0.47, 0.62],
  ['rightKneeInner', 0.53, 0.62],
  ['rightKneeOuter', 0.95, 0.62],
  ['leftHemOuter', 0.02, 0.98],
  ['leftHemInner', 0.45, 0.98],
  ['rightHemInner', 0.55, 0.98],
  ['rightHemOuter', 0.98, 0.98],
];

function applyTemplate(template: Template, bbox: Rect): AnchorMap {
  const map: AnchorMap = {};
  for (const [name, u, v] of template) {
    map[name as keyof AnchorMap] = {
      x: clamp01(bbox.x + u * bbox.width),
      y: clamp01(bbox.y + v * bbox.height),
    };
  }
  return map;
}

/**
 * Derive starting anchors for a category. Throws for unsupported categories so
 * callers surface the typed `unsupported_category` state instead of guessing.
 */
export function deriveAnchors(
  category: GarmentCategory,
  bbox: Rect
): AnchorMap {
  if (!(bbox.width > 0) || !(bbox.height > 0)) {
    throw new Error('deriveAnchors: bounding box must be non-empty');
  }
  if (category === 'trousers') {
    return applyTemplate(TROUSERS_TEMPLATE, bbox);
  }
  if (category === 'tee' || category === 'polo' || category === 'closed_shirt') {
    return applyTemplate(TEE_TEMPLATE, bbox);
  }
  throw new Error(`deriveAnchors: unsupported category ${String(category)}`);
}

/**
 * Derive anchors and confirm they satisfy the category contract. Returns the
 * validation alongside the map so the UI can mark low-confidence handles.
 */
export function deriveValidatedAnchors(
  category: GarmentCategory,
  bbox: Rect
): { anchors: AnchorMap; valid: boolean } {
  const anchors = deriveAnchors(category, bbox);
  const validation = validateAnchors(category, anchors);
  return { anchors, valid: validation.ok };
}
