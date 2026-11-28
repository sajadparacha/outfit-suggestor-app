/**
 * Renderer abstraction and a Canvas 2D baseline implementation.
 *
 * Geometry is converted into per-triangle affine draw commands. Shared vertices
 * mean adjacent triangles meet exactly, so the clip region prevents seams while
 * the affine transform preserves the original garment texture (no resampling of
 * colours or logos beyond the unavoidable warp).
 *
 * A WebGL/Pixi backend can implement the same `Renderer` interface later; call
 * sites do not change.
 */
import { Point, TryOnError } from './contracts';
import {
  Affine,
  Mesh,
  affineFromTriangles,
  triangle,
  validateMesh,
} from './geometry';

export interface DrawCommand {
  /** Clip polygon in canvas pixels. */
  readonly clip: readonly [Point, Point, Point];
  /** Texture-pixel → canvas-pixel affine. */
  readonly matrix: Affine;
}

export interface DrawCommandOptions {
  readonly imageWidth: number;
  readonly imageHeight: number;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly offset?: Point;
}

/**
 * Convert a mesh into per-triangle draw commands. Throws the typed
 * `invalid_image`/geometry error when the mesh is malformed instead of drawing
 * a broken preview.
 */
export function triangleDrawCommands(
  mesh: Mesh,
  options: DrawCommandOptions
): DrawCommand[] {
  if (!(options.imageWidth > 0) || !(options.imageHeight > 0)) {
    throw new TryOnError('invalid_image', 'Garment image has no drawable size');
  }
  if (!(options.canvasWidth > 0) || !(options.canvasHeight > 0)) {
    throw new TryOnError('invalid_image', 'Canvas has no drawable size');
  }
  const validation = validateMesh(mesh);
  if (!validation.ok) {
    throw new TryOnError(
      'mask_failed',
      `Mesh is not renderable (${validation.reason})`
    );
  }

  const offset = options.offset ?? { x: 0, y: 0 };
  const commands: DrawCommand[] = [];

  for (let index = 0; index < mesh.indices.length; index += 3) {
    const vertices = [0, 1, 2].map(
      (offsetIndex) => mesh.vertices[mesh.indices[index + offsetIndex]]
    );

    const src = triangle(
      {
        x: vertices[0].uv.x * options.imageWidth,
        y: vertices[0].uv.y * options.imageHeight,
      },
      {
        x: vertices[1].uv.x * options.imageWidth,
        y: vertices[1].uv.y * options.imageHeight,
      },
      {
        x: vertices[2].uv.x * options.imageWidth,
        y: vertices[2].uv.y * options.imageHeight,
      }
    );

    const dstPoints = vertices.map((vertex) => ({
      x: vertex.position.x * options.canvasWidth + offset.x,
      y: vertex.position.y * options.canvasHeight + offset.y,
    })) as [Point, Point, Point];

    const matrix = affineFromTriangles(src, triangle(dstPoints[0], dstPoints[1], dstPoints[2]));
    if (!matrix) {
      throw new TryOnError('mask_failed', 'Degenerate triangle in render mesh');
    }
    commands.push({ clip: dstPoints, matrix });
  }

  return commands;
}

export interface RenderLayerInput {
  readonly mesh: Mesh;
  readonly image: CanvasImageSource;
  readonly imageWidth: number;
  readonly imageHeight: number;
  /** Optional per-layer trimming of the source alpha. */
  readonly alpha?: number;
}

export interface RenderRequest {
  readonly bodyImage: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  readonly layers: readonly RenderLayerInput[];
  /** Normalised rectangles re-drawn from the original photo on top. */
  readonly protectedRegions: readonly {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  }[];
}

export interface Renderer {
  render(request: RenderRequest): HTMLCanvasElement;
  dispose(): void;
}

export class Canvas2DRenderer implements Renderer {
  private canvas: HTMLCanvasElement | null = null;

  render(request: RenderRequest): HTMLCanvasElement {
    const canvas = this.canvas ?? document.createElement('canvas');
    this.canvas = canvas;
    canvas.width = Math.max(1, Math.round(request.width));
    canvas.height = Math.max(1, Math.round(request.height));

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new TryOnError('unsupported_device', 'Canvas 2D is unavailable');
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(request.bodyImage, 0, 0, canvas.width, canvas.height);

    for (const layer of request.layers) {
      const commands = triangleDrawCommands(layer.mesh, {
        imageWidth: layer.imageWidth,
        imageHeight: layer.imageHeight,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
      });

      ctx.save();
      ctx.globalAlpha = layer.alpha ?? 1;
      for (const command of commands) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(command.clip[0].x, command.clip[0].y);
        ctx.lineTo(command.clip[1].x, command.clip[1].y);
        ctx.lineTo(command.clip[2].x, command.clip[2].y);
        ctx.closePath();
        ctx.clip();
        // Slight outward overdraw avoids hairline seams between shared edges.
        ctx.transform(...canvasTransformArgs(command.matrix));
        ctx.drawImage(layer.image, 0, 0, layer.imageWidth, layer.imageHeight);
        ctx.restore();
      }
      ctx.restore();
    }

    // Restore protected foreground (face, hair, hands, background outside the
    // permitted composite region) from the untouched original.
    for (const region of request.protectedRegions) {
      const x = Math.max(0, region.x * canvas.width);
      const y = Math.max(0, region.y * canvas.height);
      const w = Math.max(0, region.width * canvas.width);
      const h = Math.max(0, region.height * canvas.height);
      if (w < 1 || h < 1) continue;
      ctx.drawImage(request.bodyImage, x, y, w, h, x, y, w, h);
    }

    return canvas;
  }

  dispose(): void {
    this.canvas = null;
  }
}

/**
 * Canvas `transform()` takes (m11, m12, m21, m22, dx, dy), i.e. column-major,
 * while this repo's `Affine` is `{a, b, c, d, e, f}` with
 * `x' = a*x + b*y + c`, `y' = d*x + e*y + f`. Passing the object straight in
 * scrambles skew and translation and pushes the layer off-canvas.
 */
export function canvasTransformArgs(
  matrix: Affine
): [number, number, number, number, number, number] {
  return [matrix.a, matrix.d, matrix.b, matrix.e, matrix.c, matrix.f];
}

/** Export helper. Explicit user action only; never automatic. */
export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type = 'image/png',
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new TryOnError('export_failed', 'Could not encode preview'));
      },
      type,
      quality
    );
  });
}
