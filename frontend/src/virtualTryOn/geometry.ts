/**
 * Virtual Dressing Room — deterministic geometry (schema v1).
 *
 * Pure functions only: no DOM, no canvas, no network. This module is the
 * numerical contract shared with Swift (`TryOnGeometry.swift`). All values are
 * normalised image coordinates (x→right, y→down, [0,1]).
 */
import {
  AnchorMap,
  AnchorName,
  GarmentCategory,
  Point,
  TryOnAdjustment,
  requiredAnchorsFor,
} from './contracts';

export const GEOMETRY_EPSILON = 1e-9;
/** Minimum |signed area| for a triangle to be considered non-degenerate. */
export const MIN_TRIANGLE_AREA = 1e-6;

// ---------------------------------------------------------------------------
// Points
// ---------------------------------------------------------------------------

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isValidPoint(point: Point | null | undefined): point is Point {
  if (!point) return false;
  if (!isFiniteNumber(point.x) || !isFiniteNumber(point.y)) return false;
  if (point.confidence !== undefined) {
    if (!isFiniteNumber(point.confidence)) return false;
    if (point.confidence < 0 || point.confidence > 1) return false;
  }
  return true;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpPoint(a: Point, b: Point, t: number): Point {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

/** Bilinear interpolation inside a quad ordered TL, TR, BR, BL. */
export function bilinear(
  tl: Point,
  tr: Point,
  br: Point,
  bl: Point,
  u: number,
  v: number
): Point {
  const top = lerpPoint(tl, tr, u);
  const bottom = lerpPoint(bl, br, u);
  return lerpPoint(top, bottom, v);
}

/** Pixel → normalised. Rejects non-positive dimensions. */
export function normalizePoint(
  point: Point,
  width: number,
  height: number
): Point {
  if (!(width > 0) || !(height > 0)) {
    throw new Error('normalizePoint: width/height must be positive');
  }
  if (!isValidPoint(point)) {
    throw new Error('normalizePoint: invalid point');
  }
  return { ...point, x: clamp01(point.x / width), y: clamp01(point.y / height) };
}

/** Normalised → pixel (top-left origin). */
export function denormalizePoint(
  point: Point,
  width: number,
  height: number
): Point {
  if (!isValidPoint(point)) {
    throw new Error('denormalizePoint: invalid point');
  }
  return { x: point.x * width, y: point.y * height };
}

/**
 * Apple Vision returns lower-left-normalised coordinates. Convert exactly once
 * at the adapter boundary into the shared top-left convention.
 */
export function visionBottomLeftToTopLeft(point: Point): Point {
  if (!isValidPoint(point)) {
    throw new Error('visionBottomLeftToTopLeft: invalid point');
  }
  return { ...point, y: 1 - point.y };
}

/**
 * Orientation-normalise EXIF. Only the three transposing/flipping orientations
 * remap coordinates; mirroring is always removed so anatomical left stays left.
 */
export type ExifOrientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export function normalizeExifPoint(point: Point, orientation: ExifOrientation): Point {
  if (!isValidPoint(point)) {
    throw new Error('normalizeExifPoint: invalid point');
  }
  const { x, y } = point;
  let nx = x;
  let ny = y;
  switch (orientation) {
    case 2: nx = 1 - x; break; // mirrored horizontally
    case 3: nx = 1 - x; ny = 1 - y; break; // rotated 180
    case 4: ny = 1 - y; break; // mirrored vertically
    case 5: nx = y; ny = x; break;
    case 6: nx = 1 - y; ny = x; break; // rotate 90 CW
    case 7: nx = 1 - y; ny = 1 - x; break;
    case 8: nx = y; ny = 1 - x; break; // rotate 90 CCW
    default: break;
  }
  return { x: clamp01(nx), y: clamp01(ny) };
}

// ---------------------------------------------------------------------------
// Triangles and affine transforms
// ---------------------------------------------------------------------------

export interface Triangle {
  readonly a: Point;
  readonly b: Point;
  readonly c: Point;
}

export function triangle(a: Point, b: Point, c: Point): Triangle {
  return { a, b, c };
}

/** Twice the signed area / 2. Positive winding is the shared convention. */
export function signedArea(t: Triangle): number {
  return (
    ((t.b.x - t.a.x) * (t.c.y - t.a.y) -
      (t.c.x - t.a.x) * (t.b.y - t.a.y)) /
    2
  );
}

export function isDegenerateTriangle(t: Triangle, minArea = MIN_TRIANGLE_AREA): boolean {
  if (!isValidPoint(t.a) || !isValidPoint(t.b) || !isValidPoint(t.c)) return true;
  return Math.abs(signedArea(t)) < minArea;
}

/**
 * Affine map (a,b,c,d,e,f) with
 *   u = a*x + b*y + c
 *   v = d*x + e*y + f
 */
export interface Affine {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

export const IDENTITY_AFFINE: Affine = { a: 1, b: 0, c: 0, d: 0, e: 1, f: 0 };

export function applyAffine(m: Affine, p: Point): Point {
  return {
    x: m.a * p.x + m.b * p.y + m.c,
    y: m.d * p.x + m.e * p.y + m.f,
  };
}

/**
 * Solve the affine that maps `src` triangle vertices onto `dst` vertices.
 * Returns `null` for a degenerate source (near-collinear anchors), which callers
 * must treat as a validation error rather than displaying a broken preview.
 */
export function affineFromTriangles(src: Triangle, dst: Triangle): Affine | null {
  if (isDegenerateTriangle(src) || isDegenerateTriangle(dst)) return null;

  const { a: s0, b: s1, c: s2 } = src;
  const { a: d0, b: d1, c: d2 } = dst;

  const det =
    s0.x * (s1.y - s2.y) - s0.y * (s1.x - s2.x) + (s1.x * s2.y - s2.x * s1.y);
  if (Math.abs(det) < GEOMETRY_EPSILON) return null;

  const a =
    (d0.x * (s1.y - s2.y) + d1.x * (s2.y - s0.y) + d2.x * (s0.y - s1.y)) / det;
  const b =
    (d0.x * (s2.x - s1.x) + d1.x * (s0.x - s2.x) + d2.x * (s1.x - s0.x)) / det;
  const c =
    (d0.x * (s1.x * s2.y - s2.x * s1.y) +
      d1.x * (s2.x * s0.y - s0.x * s2.y) +
      d2.x * (s0.x * s1.y - s1.x * s0.y)) /
    det;

  const d =
    (d0.y * (s1.y - s2.y) + d1.y * (s2.y - s0.y) + d2.y * (s0.y - s1.y)) / det;
  const e =
    (d0.y * (s2.x - s1.x) + d1.y * (s0.x - s2.x) + d2.y * (s1.x - s0.x)) / det;
  const f =
    (d0.y * (s1.x * s2.y - s2.x * s1.y) +
      d1.y * (s2.x * s0.y - s0.x * s2.y) +
      d2.y * (s0.x * s1.y - s1.x * s0.y)) /
    det;

  const result: Affine = { a, b, c, d, e, f };
  return Object.values(result).every(isFiniteNumber) ? result : null;
}

// ---------------------------------------------------------------------------
// Anchors and adjustments
// ---------------------------------------------------------------------------

export interface AnchorValidation {
  readonly ok: boolean;
  readonly missing: readonly AnchorName[];
  readonly invalid: readonly AnchorName[];
}

export function validateAnchors(
  category: GarmentCategory,
  anchors: AnchorMap
): AnchorValidation {
  const required = requiredAnchorsFor(category);
  const missing: AnchorName[] = [];
  const invalid: AnchorName[] = [];

  for (const name of required) {
    const point = anchors[name];
    if (!point) {
      missing.push(name);
    } else if (!isValidPoint(point)) {
      invalid.push(name);
    }
  }
  return { ok: missing.length === 0 && invalid.length === 0, missing, invalid };
}

export interface AdjustmentLimits {
  readonly offset: number;
  readonly minScale: number;
  readonly maxScale: number;
  readonly maxRotationDeg: number;
  readonly minStretch: number;
  readonly maxStretch: number;
}

export const DEFAULT_ADJUSTMENT_LIMITS: AdjustmentLimits = {
  offset: 0.1,
  minScale: 0.75,
  maxScale: 1.25,
  maxRotationDeg: 15,
  minStretch: 0.8,
  maxStretch: 1.2,
};

/**
 * Clamp a user adjustment into safe bounds. NaN/Infinity never pass through:
 * they resolve to the neutral default for that field.
 */
export function clampAdjustment(
  adjustment: Partial<TryOnAdjustment>,
  limits: AdjustmentLimits = DEFAULT_ADJUSTMENT_LIMITS
): TryOnAdjustment {
  const num = (value: unknown, fallback: number): number =>
    isFiniteNumber(value) ? value : fallback;
  const clamp = (value: number, lo: number, hi: number): number =>
    Math.min(hi, Math.max(lo, value));

  return {
    offsetX: clamp(num(adjustment.offsetX, 0), -limits.offset, limits.offset),
    offsetY: clamp(num(adjustment.offsetY, 0), -limits.offset, limits.offset),
    scale: clamp(num(adjustment.scale, 1), limits.minScale, limits.maxScale),
    rotation: clamp(
      num(adjustment.rotation, 0),
      -limits.maxRotationDeg,
      limits.maxRotationDeg
    ),
    shoulderScale: clamp(
      num(adjustment.shoulderScale, 1),
      limits.minStretch,
      limits.maxStretch
    ),
    waistScale: clamp(
      num(adjustment.waistScale, 1),
      limits.minStretch,
      limits.maxStretch
    ),
    lengthScale: clamp(
      num(adjustment.lengthScale, 1),
      limits.minStretch,
      limits.maxStretch
    ),
  };
}

/** True when every field is finite and inside the limits. */
export function isAdjustmentValid(
  adjustment: TryOnAdjustment,
  limits: AdjustmentLimits = DEFAULT_ADJUSTMENT_LIMITS
): boolean {
  if (Object.values(adjustment).some((value) => !isFiniteNumber(value))) {
    return false;
  }
  return (
    Math.abs(adjustment.offsetX) <= limits.offset &&
    Math.abs(adjustment.offsetY) <= limits.offset &&
    adjustment.scale >= limits.minScale &&
    adjustment.scale <= limits.maxScale &&
    Math.abs(adjustment.rotation) <= limits.maxRotationDeg &&
    adjustment.shoulderScale >= limits.minStretch &&
    adjustment.shoulderScale <= limits.maxStretch &&
    adjustment.waistScale >= limits.minStretch &&
    adjustment.waistScale <= limits.maxStretch &&
    adjustment.lengthScale >= limits.minStretch &&
    adjustment.lengthScale <= limits.maxStretch
  );
}

// ---------------------------------------------------------------------------
// Mesh
// ---------------------------------------------------------------------------

export interface MeshVertex {
  readonly position: Point;
  /** Texture (garment image) coordinates in [0,1]. */
  readonly uv: Point;
}

export interface Mesh {
  readonly vertices: readonly MeshVertex[];
  /** Triangle indices, length divisible by 3. */
  readonly indices: readonly number[];
}

export interface MeshValidation {
  readonly ok: boolean;
  readonly reason?:
    | 'empty'
    | 'bad_index_count'
    | 'out_of_range_index'
    | 'invalid_vertex'
    | 'degenerate_triangle'
    | 'inconsistent_winding';
  readonly triangleIndex?: number;
}

/** Deterministic structural + geometric validation for any mesh. */
export function validateMesh(mesh: Mesh): MeshValidation {
  if (mesh.vertices.length < 3 || mesh.indices.length === 0) {
    return { ok: false, reason: 'empty' };
  }
  if (mesh.indices.length % 3 !== 0) {
    return { ok: false, reason: 'bad_index_count' };
  }
  for (const vertex of mesh.vertices) {
    if (!isValidPoint(vertex.position) || !isValidPoint(vertex.uv)) {
      return { ok: false, reason: 'invalid_vertex' };
    }
  }
  let winding: number | null = null;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [ia, ib, ic] = [mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2]];
    if (
      ia < 0 || ib < 0 || ic < 0 ||
      ia >= mesh.vertices.length ||
      ib >= mesh.vertices.length ||
      ic >= mesh.vertices.length
    ) {
      return { ok: false, reason: 'out_of_range_index', triangleIndex: i / 3 };
    }
    const tri = triangle(
      mesh.vertices[ia].position,
      mesh.vertices[ib].position,
      mesh.vertices[ic].position
    );
    if (isDegenerateTriangle(tri)) {
      return { ok: false, reason: 'degenerate_triangle', triangleIndex: i / 3 };
    }
    const area = signedArea(tri);
    const sign = Math.sign(area);
    if (winding === null) {
      winding = sign;
    } else if (sign !== winding) {
      return { ok: false, reason: 'inconsistent_winding', triangleIndex: i / 3 };
    }
  }
  return { ok: true };
}

export interface GridOptions {
  /** Vertices across (>=2). */
  readonly columns: number;
  /** Vertices down (>=2). */
  readonly rows: number;
  /** Quad ordered TL, TR, BR, BL in target (body) space. */
  readonly quad: readonly [Point, Point, Point, Point];
  /** Optional texture rectangle (defaults to the full garment image). */
  readonly uvRect?: { x: number; y: number; width: number; height: number };
}

/**
 * Build a regular grid mesh inside an arbitrary quad. Shared vertices mean no
 * seams. Triangle winding is always positive (see `validateMesh`).
 */
export function buildGridMesh(options: GridOptions): Mesh {
  const { columns, rows, quad } = options;
  if (columns < 2 || rows < 2) {
    throw new Error('buildGridMesh: columns and rows must be >= 2');
  }
  const [tl, tr, br, bl] = quad;
  const uvRect = options.uvRect ?? { x: 0, y: 0, width: 1, height: 1 };

  const vertices: MeshVertex[] = [];
  for (let row = 0; row < rows; row += 1) {
    const v = row / (rows - 1);
    for (let col = 0; col < columns; col += 1) {
      const u = col / (columns - 1);
      vertices.push({
        position: bilinear(tl, tr, br, bl, u, v),
        uv: {
          x: uvRect.x + u * uvRect.width,
          y: uvRect.y + v * uvRect.height,
        },
      });
    }
  }

  const indices: number[] = [];
  for (let row = 0; row < rows - 1; row += 1) {
    for (let col = 0; col < columns - 1; col += 1) {
      const tlIndex = row * columns + col;
      const trIndex = tlIndex + 1;
      const blIndex = tlIndex + columns;
      const brIndex = blIndex + 1;
      indices.push(tlIndex, trIndex, brIndex);
      indices.push(tlIndex, brIndex, blIndex);
    }
  }

  return { vertices, indices };
}

export interface TeeParts {
  readonly torso: Mesh;
  readonly leftSleeve: Mesh;
  readonly rightSleeve: Mesh;
}/**
 * Build a tee/polo/shirt mesh from prepared garment anchors. Parts overlap by
 * design (sleeves attach at the shoulder seam); rendering composites them in
 * order with alpha.
 */
export function buildTeeMesh(anchors: AnchorMap): TeeParts {
  const get = (name: AnchorName): Point => {
    const point = anchors[name];
    if (!point || !isValidPoint(point)) {
      throw new Error(`buildTeeMesh: missing or invalid anchor ${name}`);
    }
    return point;
  };

  const collar = get('collarCenter');
  const lShoulder = get('leftShoulder');
  const rShoulder = get('rightShoulder');
  const lSleeve = get('leftSleeveEnd');
  const rSleeve = get('rightSleeveEnd');
  const lUnder = get('leftUnderarm');
  const rUnder = get('rightUnderarm');
  const lHem = get('leftHem');
  const rHem = get('rightHem');

  const torso = buildGridMesh({
    columns: 3,
    rows: 4,
    quad: [lShoulder, rShoulder, rHem, lHem],
    uvRect: { x: 0.2, y: 0, width: 0.6, height: 1 },
  });

  const leftSleeve = buildGridMesh({
    columns: 2,
    rows: 2,
    quad: [lShoulder, collar, lUnder, lSleeve],
    uvRect: { x: 0, y: 0, width: 0.2, height: 0.5 },
  });

  const rightSleeve = buildGridMesh({
    columns: 2,
    rows: 2,
    quad: [collar, rShoulder, rSleeve, rUnder],
    uvRect: { x: 0.8, y: 0, width: 0.2, height: 0.5 },
  });

  return { torso, leftSleeve, rightSleeve };
}

export interface TrousersParts {
  readonly leftLeg: Mesh;
  readonly rightLeg: Mesh;
}

/**
 * Build a mesh that passes through explicit anchor rows (unlike `buildGridMesh`,
 * which bilinearly interpolates a quad). Each row must have the same width.
 */
export function buildStripMesh(
  rows: readonly (readonly Point[])[],
  uvRect: { x: number; y: number; width: number; height: number } = {
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  }
): Mesh {
  if (rows.length < 2) {
    throw new Error('buildStripMesh: need at least two rows');
  }
  const columns = rows[0].length;
  if (columns < 2) {
    throw new Error('buildStripMesh: each row needs at least two points');
  }
  if (rows.some((row) => row.length !== columns)) {
    throw new Error('buildStripMesh: all rows must have the same width');
  }

  const vertices: MeshVertex[] = [];
  for (let row = 0; row < rows.length; row += 1) {
    const v = row / (rows.length - 1);
    for (let col = 0; col < columns; col += 1) {
      const u = col / (columns - 1);
      vertices.push({
        position: rows[row][col],
        uv: {
          x: uvRect.x + u * uvRect.width,
          y: uvRect.y + v * uvRect.height,
        },
      });
    }
  }

  const indices: number[] = [];
  for (let row = 0; row < rows.length - 1; row += 1) {
    for (let col = 0; col < columns - 1; col += 1) {
      const tlIndex = row * columns + col;
      const trIndex = tlIndex + 1;
      const blIndex = tlIndex + columns;
      const brIndex = blIndex + 1;
      indices.push(tlIndex, trIndex, brIndex);
      indices.push(tlIndex, brIndex, blIndex);
    }
  }

  return { vertices, indices };
}

/** Build straight-leg trousers from prepared garment anchors. */
export function buildTrousersMesh(anchors: AnchorMap): TrousersParts {
  const get = (name: AnchorName): Point => {
    const point = anchors[name];
    if (!point || !isValidPoint(point)) {
      throw new Error(`buildTrousersMesh: missing or invalid anchor ${name}`);
    }
    return point;
  };

  const waistL = get('waistLeft');
  const waistR = get('waistRight');
  const crotch = get('crotch');
  const lKneeOuter = get('leftKneeOuter');
  const lKneeInner = get('leftKneeInner');
  const rKneeInner = get('rightKneeInner');
  const rKneeOuter = get('rightKneeOuter');
  const lHemOuter = get('leftHemOuter');
  const lHemInner = get('leftHemInner');
  const rHemInner = get('rightHemInner');
  const rHemOuter = get('rightHemOuter');

  const leftLeg = buildStripMesh(
    [
      [waistL, crotch],
      [lKneeOuter, lKneeInner],
      [lHemOuter, lHemInner],
    ],
    { x: 0, y: 0.25, width: 0.5, height: 0.75 }
  );

  const rightLeg = buildStripMesh(
    [
      [crotch, waistR],
      [rKneeInner, rKneeOuter],
      [rHemInner, rHemOuter],
    ],
    { x: 0.5, y: 0.25, width: 0.5, height: 0.75 }
  );

  return { leftLeg, rightLeg };
}

/** Deterministic checksum used by golden tests across platforms. */
export function meshChecksum(mesh: Mesh): string {
  let hash = 2166136261 >>> 0; // FNV-1a 32-bit
  const mix = (value: number): void => {
    // Quantise to 1e-6 so float formatting differences do not change the hash.
    const quantised = Math.round(value * 1e6) | 0;
    hash ^= quantised & 0xff;
    hash = Math.imul(hash, 16777619) >>> 0;
    hash ^= (quantised >>> 8) & 0xff;
    hash = Math.imul(hash, 16777619) >>> 0;
    hash ^= (quantised >>> 16) & 0xff;
    hash = Math.imul(hash, 16777619) >>> 0;
    hash ^= (quantised >>> 24) & 0xff;
    hash = Math.imul(hash, 16777619) >>> 0;
  };
  for (const vertex of mesh.vertices) {
    mix(vertex.position.x);
    mix(vertex.position.y);
    mix(vertex.uv.x);
    mix(vertex.uv.y);
  }
  for (const index of mesh.indices) mix(index);
  return hash.toString(16).padStart(8, '0');
}
