/**
 * Virtual Dressing Room — canonical domain contracts (schema v1).
 *
 * Shared naming with the Swift implementation in
 * `ios-client/OutfitSuggestor/VirtualTryOn/TryOnContracts.swift`.
 *
 * Coordinates are orientation-normalised, unmirrored, x→right, y→down,
 * normalised to [0,1] with the pixel origin at the top-left. Anatomical
 * left/right always refer to the subject, never the screen.
 */

export const TRY_ON_SCHEMA_VERSION = 1 as const;

/** Only these categories are in the required release candidate (R4). */
export type GarmentCategory = 'tee' | 'polo' | 'closed_shirt' | 'trousers';

export const REQUIRED_CATEGORIES: readonly GarmentCategory[] = [
  'tee',
  'polo',
  'closed_shirt',
  'trousers',
];

/** Upper-body categories share the tee topology. */
export const UPPER_BODY_CATEGORIES: readonly GarmentCategory[] = [
  'tee',
  'polo',
  'closed_shirt',
];

export interface Point {
  readonly x: number;
  readonly y: number;
  /**
   * Optional model confidence in [0,1]. When a provider cannot report confidence
   * it must omit this field — never fabricate `1`.
   */
  readonly confidence?: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Anchor names per category. Anatomical side = subject's side. */
export const TEE_ANCHORS = [
  'collarCenter',
  'leftShoulder',
  'rightShoulder',
  'leftSleeveEnd',
  'rightSleeveEnd',
  'leftUnderarm',
  'rightUnderarm',
  'leftHem',
  'rightHem',
] as const;

export const TROUSERS_ANCHORS = [
  'waistLeft',
  'waistRight',
  'crotch',
  'leftKneeOuter',
  'leftKneeInner',
  'rightKneeInner',
  'rightKneeOuter',
  'leftHemOuter',
  'leftHemInner',
  'rightHemInner',
  'rightHemOuter',
] as const;

export type TeeAnchor = (typeof TEE_ANCHORS)[number];
export type TrousersAnchor = (typeof TROUSERS_ANCHORS)[number];
export type AnchorName = TeeAnchor | TrousersAnchor;
export type AnchorMap = Partial<Record<AnchorName, Point>>;

/** Body landmarks the pose provider must supply at minimum. */
export const BODY_LANDMARKS = [
  'nose',
  'leftShoulder',
  'rightShoulder',
  'leftElbow',
  'rightElbow',
  'leftWrist',
  'rightWrist',
  'leftHip',
  'rightHip',
  'leftKnee',
  'rightKnee',
  'leftAnkle',
  'rightAnkle',
] as const;

export type BodyLandmark = (typeof BODY_LANDMARKS)[number];
export type LandmarkMap = Partial<Record<BodyLandmark, Point>>;

export interface BodyProfile {
  readonly schemaVersion: typeof TRY_ON_SCHEMA_VERSION;
  readonly localProfileId: string;
  readonly width: number;
  readonly height: number;
  /** Opaque local handle — never a server path or URL. */
  readonly imageRef: string;
  readonly landmarks: LandmarkMap;
  readonly poseModelVersion: string;
  readonly maskModelVersion: string;
  readonly createdAt: number;
}

export type PreparedGarmentQuality = 'ready' | 'needs_edit' | 'unsupported';

export interface PreparedGarment {
  readonly schemaVersion: typeof TRY_ON_SCHEMA_VERSION;
  readonly wardrobeItemId: number;
  readonly sourceRevision: string;
  readonly category: GarmentCategory;
  readonly textureRef: string;
  readonly maskRef: string;
  readonly width: number;
  readonly height: number;
  readonly anchors: AnchorMap;
  readonly algorithmVersion: string;
  readonly quality: PreparedGarmentQuality;
}

export interface TryOnAdjustment {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly scale: number;
  readonly rotation: number;
  readonly shoulderScale: number;
  readonly waistScale: number;
  readonly lengthScale: number;
}

export const DEFAULT_ADJUSTMENT: TryOnAdjustment = {
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  rotation: 0,
  shoulderScale: 1,
  waistScale: 1,
  lengthScale: 1,
};

export interface TryOnRequest {
  readonly profileId: string;
  readonly garmentIds: readonly number[];
  readonly adjustments: Readonly<Record<string, TryOnAdjustment>>;
}

/** Typed failure codes. Each must map to a recovery path, never a generic crash. */
export type TryOnErrorCode =
  | 'disabled'
  | 'unsupported_device'
  | 'unsupported_category'
  | 'unsupported_pose'
  | 'no_person'
  | 'multiple_persons'
  | 'invalid_image'
  | 'asset_unavailable'
  | 'mask_failed'
  | 'low_confidence_anchors'
  | 'coverage_incompatible'
  | 'memory_limit'
  | 'cache_failure'
  | 'cancelled'
  | 'export_failed';

export class TryOnError extends Error {
  constructor(readonly code: TryOnErrorCode, message: string) {
    super(message);
    this.name = 'TryOnError';
  }
}

export function isGarmentCategory(value: unknown): value is GarmentCategory {
  return (
    typeof value === 'string' &&
    (REQUIRED_CATEGORIES as readonly string[]).includes(value)
  );
}

/** Required anchors for a category. Returns `null` for unsupported categories. */
export function requiredAnchorsFor(category: GarmentCategory): readonly AnchorName[] {
  if (category === 'trousers') return TROUSERS_ANCHORS;
  if (UPPER_BODY_CATEGORIES.includes(category)) return TEE_ANCHORS;
  return [];
}
