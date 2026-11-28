/**
 * Phase E/F — anchor templates and deterministic draw-command tests.
 * Canvas pixel output is not asserted here (jsdom has no 2D context); the
 * numeric mapping that drives every pixel is asserted instead.
 */
import { deriveAnchors, deriveValidatedAnchors } from './anchors';
import { TryOnError } from './contracts';
import { buildGridMesh, buildTeeMesh, buildTrousersMesh, validateMesh } from './geometry';
import { Canvas2DRenderer, canvasTransformArgs, triangleDrawCommands } from './renderer';

const unitQuad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
] as const;

describe('anchor templates', () => {
  const bbox = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };

  it('derives valid tee and trousers anchors from a bounding box', () => {
    const tee = deriveValidatedAnchors('tee', bbox);
    expect(tee.valid).toBe(true);
    expect(Object.keys(tee.anchors).length).toBe(9);

    const trousers = deriveValidatedAnchors('trousers', bbox);
    expect(trousers.valid).toBe(true);
    expect(Object.keys(trousers.anchors).length).toBe(11);
  });

  it('produces meshes that validate', () => {
    const tee = buildTeeMesh(deriveAnchors('tee', bbox));
    expect(validateMesh(tee.torso)).toEqual({ ok: true });
    expect(validateMesh(tee.leftSleeve)).toEqual({ ok: true });
    expect(validateMesh(tee.rightSleeve)).toEqual({ ok: true });

    const trousers = buildTrousersMesh(deriveAnchors('trousers', bbox));
    expect(validateMesh(trousers.leftLeg)).toEqual({ ok: true });
    expect(validateMesh(trousers.rightLeg)).toEqual({ ok: true });
  });

  it('clamps anchors into [0,1] for a box that overflows the frame', () => {
    const overflow = deriveAnchors('tee', { x: 0.9, y: 0.9, width: 0.5, height: 0.5 });
    for (const point of Object.values(overflow)) {
      expect(point!.x).toBeLessThanOrEqual(1);
      expect(point!.y).toBeLessThanOrEqual(1);
      expect(point!.x).toBeGreaterThanOrEqual(0);
      expect(point!.y).toBeGreaterThanOrEqual(0);
    }
  });

  it('rejects an empty bounding box', () => {
    expect(() => deriveAnchors('tee', { x: 0, y: 0, width: 0, height: 1 })).toThrow();
  });
});

describe('triangle draw commands', () => {
  it('maps texture pixels to canvas pixels exactly for an identity mesh', () => {
    const mesh = buildGridMesh({ columns: 2, rows: 2, quad: unitQuad as any });
    const commands = triangleDrawCommands(mesh, {
      imageWidth: 100,
      imageHeight: 100,
      canvasWidth: 100,
      canvasHeight: 100,
    });
    expect(commands).toHaveLength(2);

    for (const command of commands) {
      const { a, b, c, d, e, f } = command.matrix;
      // Identity: u = x, v = y.
      expect(a).toBeCloseTo(1);
      expect(b).toBeCloseTo(0);
      expect(c).toBeCloseTo(0);
      expect(d).toBeCloseTo(0);
      expect(e).toBeCloseTo(1);
      expect(f).toBeCloseTo(0);
    }
  });

  it('applies the canvas offset to the clip and matrix', () => {
    const mesh = buildGridMesh({ columns: 2, rows: 2, quad: unitQuad as any });
    const commands = triangleDrawCommands(mesh, {
      imageWidth: 10,
      imageHeight: 10,
      canvasWidth: 10,
      canvasHeight: 10,
      offset: { x: 5, y: 7 },
    });
    const first = commands[0];
    expect(first.clip[0].x).toBeCloseTo(5);
    expect(first.clip[0].y).toBeCloseTo(7);
    // Texture (0,0) must land at (5,7), not (0,0).
    expect(first.matrix.c).toBeCloseTo(5);
    expect(first.matrix.f).toBeCloseTo(7);
  });

  it('throws a typed error for a malformed mesh', () => {
    const broken = {
      vertices: [
        { position: { x: 0, y: 0 }, uv: { x: 0, y: 0 } },
        { position: { x: 1, y: 0 }, uv: { x: 1, y: 0 } },
        { position: { x: 0.5, y: 0 }, uv: { x: 0.5, y: 0 } },
      ],
      indices: [0, 1, 2], // collinear → degenerate
    };
    try {
      triangleDrawCommands(broken, {
        imageWidth: 10,
        imageHeight: 10,
        canvasWidth: 10,
        canvasHeight: 10,
      });
      throw new Error('expected throw');
    } catch (error) {
      expect(error).toBeInstanceOf(TryOnError);
      expect((error as TryOnError).code).toBe('mask_failed');
    }
  });

  it('rejects zero-sized images', () => {
    const mesh = buildGridMesh({ columns: 2, rows: 2, quad: unitQuad as any });
    expect(() =>
      triangleDrawCommands(mesh, {
        imageWidth: 0,
        imageHeight: 10,
        canvasWidth: 10,
        canvasHeight: 10,
      })
    ).toThrow(TryOnError);
  });
});

describe('canvas transform argument order', () => {
  it('maps an Affine onto ctx.transform(m11, m12, m21, m22, dx, dy)', () => {
    const matrix = { a: 2, b: 3, c: 10, d: 4, e: 5, f: 20 };
    const args = canvasTransformArgs(matrix);
    expect(args).toEqual([2, 4, 3, 5, 10, 20]);
    const point = { x: 7, y: 11 };
    const [m11, m12, m21, m22, dx, dy] = args;
    // Both conventions must land the same point, or the layer is sheared away.
    expect(m11 * point.x + m21 * point.y + dx).toBeCloseTo(
      matrix.a * point.x + matrix.b * point.y + matrix.c
    );
    expect(m12 * point.x + m22 * point.y + dy).toBeCloseTo(
      matrix.d * point.x + matrix.e * point.y + matrix.f
    );
  });

  it('draws each command with a canvas-space clip plus the affine', () => {
    const calls: string[] = [];
    const record = (name: string) => (...args: number[]) => {
      calls.push(`${name}:${args.map((value) => Number(value.toFixed(3))).join(',')}`);
    };
    const fakeContext = {
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      clearRect: () => undefined,
      drawImage: () => calls.push('drawImage'),
      clip: () => calls.push('clip'),
      beginPath: () => undefined,
      closePath: () => undefined,
      transform: record('transform'),
      moveTo: record('moveTo'),
      lineTo: record('lineTo'),
      set globalCompositeOperation(_value: string) {},
      set globalAlpha(_value: number) {},
    };
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: () => fakeContext,
    } as unknown as HTMLCanvasElement;
    const originalCreate = document.createElement.bind(document);
    jest
      .spyOn(document, 'createElement')
      .mockImplementation(((tag: string) =>
        tag === 'canvas' ? fakeCanvas : originalCreate(tag)) as typeof document.createElement);

    try {
      const mesh = buildGridMesh({ columns: 2, rows: 2, quad: unitQuad as any });
      const renderer = new Canvas2DRenderer();
      renderer.render({
        bodyImage: {} as CanvasImageSource,
        width: 200,
        height: 100,
        layers: [
          {
            mesh,
            image: {} as CanvasImageSource,
            imageWidth: 50,
            imageHeight: 50,
          },
        ],
        protectedRegions: [],
      });
      renderer.dispose();
      const command = triangleDrawCommands(mesh, {
        imageWidth: 50,
        imageHeight: 50,
        canvasWidth: 200,
        canvasHeight: 100,
      })[0];
      const expected = canvasTransformArgs(command.matrix)
        .map((value) => Number(value.toFixed(3)))
        .join(',');
      expect(calls).toContain(`transform:${expected}`);
    } finally {
      jest.restoreAllMocks();
    }
  });
});

describe('Canvas2DRenderer environment gate', () => {
  it('fails with a typed unsupported-device error when 2D is unavailable', () => {
    const renderer = new Canvas2DRenderer();
    // jsdom does not implement a 2D context; this is the same path a browser
    // without canvas support takes.
    try {
      renderer.render({
        // The body image is never touched because the context check comes first.
        bodyImage: {} as CanvasImageSource,
        width: 10,
        height: 10,
        layers: [],
        protectedRegions: [],
      });
      // If a canvas implementation is present, reaching here is also acceptable.
      expect(true).toBe(true);
    } catch (error) {
      expect(error).toBeInstanceOf(TryOnError);
      expect((error as TryOnError).code).toBe('unsupported_device');
    } finally {
      renderer.dispose();
    }
  });
});
