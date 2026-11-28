/**
 * Deterministic compositing plan: layer order, protected foreground regions and
 * base-photo compatibility. Rendering itself lives in the platform adapter.
 */
import { LandmarkMap, Point, Rect, TryOnError } from './contracts';
import { AlphaMask, uncoveredFraction } from './mask';

export type RenderLayerKind = 'trousers' | 'upper' | 'outerwear' | 'protected';

/**
 * Required order: legs first, then the upper garment, then optional outerwear,
 * then the protected original foreground (face, hair, hands).
 */
export const LAYER_ORDER: readonly RenderLayerKind[] = [
  'trousers',
  'upper',
  'outerwear',
  'protected',
];

export interface RenderLayer {
  readonly kind: RenderLayerKind;
  readonly garmentId?: number;
}

export function orderLayers(layers: readonly RenderLayer[]): RenderLayer[] {
  return [...layers].sort(
    (a, b) => LAYER_ORDER.indexOf(a.kind) - LAYER_ORDER.indexOf(b.kind)
  );
}

function clampRect(rect: Rect): Rect {
  const x = Math.max(0, Math.min(1, rect.x));
  const y = Math.max(0, Math.min(1, rect.y));
  const width = Math.max(0, Math.min(1 - x, rect.width));
  const height = Math.max(0, Math.min(1 - y, rect.height));
  return { x, y, width, height };
}

/**
 * Conservative regions that must never be repainted: the head/hair block around
 * the nose and the hands near the wrists. Derived from pose landmarks only; no
 * biometric template is created or stored.
 */
export function buildProtectedRegions(landmarks: LandmarkMap): Rect[] {
  const regions: Rect[] = [];
  const nose = landmarks.nose;
  const ls = landmarks.leftShoulder;
  const rs = landmarks.rightShoulder;

  if (nose && ls && rs) {
    const shoulderSpan = Math.hypot(rs.x - ls.x, rs.y - ls.y);
    const size = Math.max(0.06, shoulderSpan * 1.1);
    regions.push(
      clampRect({
        x: nose.x - size / 2,
        y: nose.y - size * 0.8,
        width: size,
        height: size,
      })
    );
  }

  for (const wrist of [landmarks.leftWrist, landmarks.rightWrist]) {
    if (!wrist) continue;
    const size = 0.06;
    regions.push(
      clampRect({ x: wrist.x - size / 2, y: wrist.y - size / 2, width: size, height: size })
    );
  }
  return regions;
}

/** True when `rect` (normalised) contains `point`. */
export function rectContains(rect: Rect, point: Point): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

/** True when any protected region overlaps the point. */
export function isProtected(point: Point, regions: readonly Rect[]): boolean {
  return regions.some((rect) => rectContains(rect, point));
}

export interface CoverageAssessment {
  readonly evaluated: boolean;
  readonly compatible: boolean;
  readonly excess: number;
  readonly reason: 'ok' | 'no_semantic_mask' | 'old_clothing_exceeds_new_garment';
}

/**
 * Detect an incompatible base photo: if the existing clothing mask extends well
 * beyond the union of the new garments, the missing body/background cannot be
 * recovered without synthesis. Such a photo must be rejected, not hallucinated.
 *
 * Without a semantic clothing mask the check cannot run; callers must then apply
 * stricter pose/photo rules (documented as a limitation).
 */
export function assessCoverageCompatibility(params: {
  readonly existingClothing?: AlphaMask | null;
  readonly garmentUnion: AlphaMask;
  readonly tolerance?: number;
}): CoverageAssessment {
  const tolerance = params.tolerance ?? 0.15;
  if (!params.existingClothing) {
    return {
      evaluated: false,
      compatible: true,
      excess: 0,
      reason: 'no_semantic_mask',
    };
  }
  const excess = uncoveredFraction(params.existingClothing, params.garmentUnion);
  return excess <= tolerance
    ? { evaluated: true, compatible: true, excess, reason: 'ok' }
    : {
        evaluated: true,
        compatible: false,
        excess,
        reason: 'old_clothing_exceeds_new_garment',
      };
}

/** Throw the typed error the UI maps to "choose a different base photo". */
export function assertCoverageCompatible(assessment: CoverageAssessment): void {
  if (assessment.evaluated && !assessment.compatible) {
    throw new TryOnError(
      'coverage_incompatible',
      'Your current clothing covers more than this item would; choose a base photo that matches.'
    );
  }
}

/**
 * Union of several garment masks. All masks must share dimensions. Used for the
 * coverage check and for occlusion-aware clipping.
 */
export function unionMasks(masks: readonly AlphaMask[]): AlphaMask {
  if (masks.length === 0) {
    throw new Error('unionMasks: need at least one mask');
  }
  const { width, height } = masks[0];
  const data = new Uint8Array(width * height);
  for (const mask of masks) {
    if (mask.width !== width || mask.height !== height) {
      throw new Error('unionMasks: masks must share dimensions');
    }
    for (let i = 0; i < data.length; i += 1) {
      if (mask.data[i] > data[i]) data[i] = mask.data[i];
    }
  }
  return { width, height, data };
}

interface LandmarkLike {
  readonly x: number;
  readonly y: number;
}

/** Shoulder-midpoint / hip-midpoint centreline used by the mesh projection. */
export function torsoCenterline(landmarks: {
  leftShoulder?: LandmarkLike;
  rightShoulder?: LandmarkLike;
  leftHip?: LandmarkLike;
  rightHip?: LandmarkLike;
}): { shoulderCenter: Point; hipCenter: Point } | null {
  const { leftShoulder, rightShoulder, leftHip, rightHip } = landmarks;
  if (!leftShoulder || !rightShoulder) return null;
  const shoulderCenter: Point = {
    x: (leftShoulder.x + rightShoulder.x) / 2,
    y: (leftShoulder.y + rightShoulder.y) / 2,
  };
  if (!leftHip || !rightHip) return null;
  const hipCenter: Point = {
    x: (leftHip.x + rightHip.x) / 2,
    y: (leftHip.y + rightHip.y) / 2,
  };
  return { shoulderCenter, hipCenter };
}
