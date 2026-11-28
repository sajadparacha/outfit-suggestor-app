/**
 * Phase C — deterministic geometry and contract tests.
 *
 * Numeric expectations come from the canonical vector file shared with iOS:
 * `docs/virtual-try-on/test-vectors/v1/geometry.json`.
 */
import vectorsJson from '../../../docs/virtual-try-on/test-vectors/v1/geometry.json';
import {
  AnchorMap,
  TryOnAdjustment,
  isGarmentCategory,
  requiredAnchorsFor,
} from './contracts';
import {
  affineFromTriangles,
  applyAffine,
  buildTeeMesh,
  buildTrousersMesh,
  clampAdjustment,
  isValidPoint,
  isAdjustmentValid,
  meshChecksum,
  normalizeExifPoint,
  normalizePoint,
  signedArea,
  triangle,
  validateAnchors,
  validateMesh,
  visionBottomLeftToTopLeft,
  ExifOrientation,
} from './geometry';

const close = (actual: number, expected: number, digits = 6) =>
  expect(actual).toBeCloseTo(expected, digits);

// The JSON has variant-shaped entries; tests index it dynamically.
const vectors = vectorsJson as any;

describe('coordinate conversion', () => {
  it('normalises pixels and clamps to [0,1]', () => {
    for (const vector of vectors.normalizePoints) {
      const result = normalizePoint(vector.point, vector.width, vector.height);
      close(result.x, vector.expected.x);
      close(result.y, vector.expected.y);
    }
  });

  it('converts Vision lower-left coordinates to the shared top-left convention', () => {
    for (const vector of vectors.visionConversions) {
      const result = visionBottomLeftToTopLeft(vector.input);
      close(result.x, vector.expected.x);
      close(result.y, vector.expected.y);
    }
  });

  it('orientation-normalises every EXIF case', () => {
    for (const vector of vectors.exif) {
      const result = normalizeExifPoint(
        vector.input,
        vector.orientation as ExifOrientation
      );
      close(result.x, vector.expected.x);
      close(result.y, vector.expected.y);
    }
  });
});

describe('point validation', () => {
  it('rejects NaN, Infinity and out-of-range confidence', () => {
    expect(isValidPoint({ x: NaN, y: 0 })).toBe(false);
    expect(isValidPoint({ x: 0, y: Infinity })).toBe(false);
    expect(isValidPoint({ x: 0.5, y: 0.5, confidence: 1.2 })).toBe(false);
    expect(isValidPoint({ x: 0.5, y: 0.5, confidence: -0.1 })).toBe(false);
    expect(isValidPoint({ x: 0.5, y: 0.5, confidence: 0.7 })).toBe(true);
    expect(isValidPoint({ x: 0.5, y: 0.5 })).toBe(true);
  });
});

describe('triangles', () => {
  it('matches signed area and degeneracy vectors', () => {
    for (const vector of vectors.triangles) {
      const tri = triangle(vector.points[0], vector.points[1], vector.points[2]);
      close(signedArea(tri), vector.signedArea, 9);
      expect(Math.abs(signedArea(tri)) < 1e-6).toBe(vector.degenerate);
    }
  });

  it('flags collinear anchors as degenerate rather than producing affine garbage', () => {
    const tri = triangle({ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 });
    expect(Math.abs(signedArea(tri))).toBeLessThan(1e-6);
  });
});

describe('affine solve', () => {
  it('reproduces the shared probes', () => {
    for (const vector of vectors.affine) {
      if (vector.degenerate) continue;
      const affine = affineFromTriangles(
        triangle(vector.src[0], vector.src[1], vector.src[2]),
        triangle(vector.dst[0], vector.dst[1], vector.dst[2])
      );
      expect(affine).not.toBeNull();
      for (const probe of vector.probes) {
        const result = applyAffine(affine!, probe.input);
        close(result.x, probe.expected.x);
        close(result.y, probe.expected.y);
      }
    }
  });

  it('returns null for degenerate correspondences', () => {
    for (const vector of vectors.affine.filter((v: any) => v.degenerate)) {
      const affine = affineFromTriangles(
        triangle(vector.src[0], vector.src[1], vector.src[2]),
        triangle(vector.dst[0], vector.dst[1], vector.dst[2])
      );
      expect(affine).toBeNull();
    }
  });

  it('is deterministic for identical input', () => {
    const a = affineFromTriangles(
      triangle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }),
      triangle({ x: 0.1, y: 0.2 }, { x: 1.1, y: 0.2 }, { x: 0.1, y: 1.2 })
    );
    const b = affineFromTriangles(
      triangle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }),
      triangle({ x: 0.1, y: 0.2 }, { x: 1.1, y: 0.2 }, { x: 0.1, y: 1.2 })
    );
    expect(a).toEqual(b);
  });
});

describe('adjustment clamping', () => {
  it('clamps to documented limits', () => {
    for (const vector of vectors.adjustment) {
      const input: Partial<TryOnAdjustment> = { ...vector.input };
      for (const field of (vector as any).nanFields ?? []) {
        (input as any)[field] = NaN;
      }
      const result = clampAdjustment(input);
      for (const [key, expected] of Object.entries(vector.expected)) {
        close((result as any)[key], expected as number);
      }
      expect(isAdjustmentValid(result)).toBe(true);
    }
  });

  it('rejects an adjustment that escaped the limits', () => {
    const invalid: TryOnAdjustment = {
      offsetX: 0.5,
      offsetY: 0,
      scale: 1,
      rotation: 0,
      shoulderScale: 1,
      waistScale: 1,
      lengthScale: 1,
    };
    expect(isAdjustmentValid(invalid)).toBe(false);
  });
});

describe('mesh construction', () => {
  const tee = vectors.meshFixtures.teeAnchors as AnchorMap;
  const trousers = vectors.meshFixtures.trousersAnchors as AnchorMap;

  it('builds a seam-consistent, non-degenerate tee mesh', () => {
    const parts = buildTeeMesh(tee);
    for (const part of [parts.torso, parts.leftSleeve, parts.rightSleeve]) {
      const validation = validateMesh(part);
      expect(validation).toEqual({ ok: true });
    }
    expect(parts.torso.vertices).toHaveLength(
      vectors.meshFixtures.expect.teeVertexCounts.torso
    );
    expect(parts.torso.indices.length / 3).toBe(
      vectors.meshFixtures.expect.teeTriangleCounts.torso
    );
    expect(parts.leftSleeve.vertices).toHaveLength(
      vectors.meshFixtures.expect.teeVertexCounts.leftSleeve
    );
    expect(parts.leftSleeve.indices.length / 3).toBe(
      vectors.meshFixtures.expect.teeTriangleCounts.leftSleeve
    );
  });

  it('builds both trouser legs through the knee anchors', () => {
    const parts = buildTrousersMesh(trousers);
    expect(validateMesh(parts.leftLeg)).toEqual({ ok: true });
    expect(validateMesh(parts.rightLeg)).toEqual({ ok: true });
    expect(parts.leftLeg.vertices).toHaveLength(6);
    expect(parts.leftLeg.indices.length / 3).toBe(4);
    // Middle row must equal the knee anchors exactly (no bilinear drift).
    expect(parts.leftLeg.vertices[2].position).toEqual(trousers.leftKneeOuter);
    expect(parts.leftLeg.vertices[3].position).toEqual(trousers.leftKneeInner);
  });

  it('is byte-for-byte deterministic', () => {
    const a = buildTeeMesh(tee);
    const b = buildTeeMesh(tee);
    expect(meshChecksum(a.torso)).toBe(meshChecksum(b.torso));
    expect(meshChecksum(a.leftSleeve)).toBe(meshChecksum(b.leftSleeve));
  });

  it('matches the canonical checksums that iOS must also reproduce', () => {
    const teeParts = buildTeeMesh(tee);
    const trousersParts = buildTrousersMesh(trousers);
    expect(meshChecksum(teeParts.torso)).toBe(
      vectors.meshFixtures.expect.checksums.torso
    );
    expect(meshChecksum(teeParts.leftSleeve)).toBe(
      vectors.meshFixtures.expect.checksums.leftSleeve
    );
    expect(meshChecksum(teeParts.rightSleeve)).toBe(
      vectors.meshFixtures.expect.checksums.rightSleeve
    );
    expect(meshChecksum(trousersParts.leftLeg)).toBe(
      vectors.meshFixtures.expect.checksums.leftLeg
    );
    expect(meshChecksum(trousersParts.rightLeg)).toBe(
      vectors.meshFixtures.expect.checksums.rightLeg
    );
  });

  it('keeps every vertex and UV inside [0,1]', () => {
    const parts = buildTrousersMesh(trousers);
    for (const part of [parts.leftLeg, parts.rightLeg]) {
      for (const vertex of part.vertices) {
        expect(vertex.position.x).toBeGreaterThanOrEqual(0);
        expect(vertex.position.x).toBeLessThanOrEqual(1);
        expect(vertex.position.y).toBeGreaterThanOrEqual(0);
        expect(vertex.position.y).toBeLessThanOrEqual(1);
        expect(vertex.uv.x).toBeGreaterThanOrEqual(0);
        expect(vertex.uv.x).toBeLessThanOrEqual(1);
        expect(vertex.uv.y).toBeGreaterThanOrEqual(0);
        expect(vertex.uv.y).toBeLessThanOrEqual(1);
      }
    }
  });

  it('rejects a mesh whose triangle winding is inconsistent', () => {
    const mesh = {
      vertices: [
        { position: { x: 0, y: 0 }, uv: { x: 0, y: 0 } },
        { position: { x: 1, y: 0 }, uv: { x: 1, y: 0 } },
        { position: { x: 0, y: 1 }, uv: { x: 0, y: 1 } },
        { position: { x: 1, y: 1 }, uv: { x: 1, y: 1 } },
      ],
      // Second triangle wound the opposite way.
      indices: [0, 1, 3, 0, 2, 3],
    };
    const validation = validateMesh(mesh);
    expect(validation.ok).toBe(false);
    expect(validation.reason).toBe('inconsistent_winding');
  });
});

describe('anchors and categories', () => {
  it('reports missing anchors by name', () => {
    const result = validateAnchors('tee', {
      collarCenter: { x: 0.5, y: 0.2 },
      leftShoulder: { x: 0.4, y: 0.2 },
    });
    expect(result.ok).toBe(false);
    expect(result.missing).toContain('rightShoulder');
    expect(result.missing).toContain('leftHem');
  });

  it('reports non-finite anchors as invalid, not missing', () => {
    const anchors: AnchorMap = {};
    for (const name of requiredAnchorsFor('trousers')) {
      anchors[name] = { x: 0.5, y: 0.5 };
    }
    anchors.waistLeft = { x: NaN, y: 0.5 };
    const result = validateAnchors('trousers', anchors);
    expect(result.ok).toBe(false);
    expect(result.invalid).toEqual(['waistLeft']);
  });

  it('recognises exactly the required categories', () => {
    expect(isGarmentCategory('tee')).toBe(true);
    expect(isGarmentCategory('polo')).toBe(true);
    expect(isGarmentCategory('closed_shirt')).toBe(true);
    expect(isGarmentCategory('trousers')).toBe(true);
    expect(isGarmentCategory('dress')).toBe(false);
    expect(isGarmentCategory(42)).toBe(false);
  });
});
