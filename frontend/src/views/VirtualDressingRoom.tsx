import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '../navigation/routes';
import { WardrobeItem } from '../models/WardrobeModels';
import apiService from '../services/ApiService';
import { useVirtualTryOnFlag } from '../services/featureFlags';
import { createBrowserTryOnStore } from '../virtualTryOn/storage';
import {
  AnchorMap,
  DEFAULT_ADJUSTMENT,
  GarmentCategory,
  Rect,
  TryOnAdjustment,
  TryOnError,
} from '../virtualTryOn/contracts';
import { deriveAnchors } from '../virtualTryOn/anchors';
import { clampAdjustment } from '../virtualTryOn/geometry';
import { applyAdjustmentToAnchors } from '../virtualTryOn/adjust';
import {
  AlphaMask,
  assessMaskQuality,
  boundingBox,
  chromaMatte,
  clusterMatte,
  cropMask,
} from '../virtualTryOn/mask';
import { buildTeeMesh, buildTrousersMesh } from '../virtualTryOn/geometry';
import { Canvas2DRenderer, RenderLayerInput } from '../virtualTryOn/renderer';

const UPPER_BOX: Rect = { x: 0.22, y: 0.28, width: 0.56, height: 0.36 };
const TROUSERS_BOX: Rect = { x: 0.28, y: 0.5, width: 0.44, height: 0.45 };
const MAX_BODY_WIDTH = 1200;
const MAX_GARMENT_SIDE = 1024;

interface VirtualDressingRoomProps {
  isAuthenticated: boolean;
  accountId: number | null;
}

interface PreparedLayer {
  readonly category: GarmentCategory;
  readonly canvas: HTMLCanvasElement;
  readonly width: number;
  readonly height: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new TryOnError('invalid_image', 'That image could not be opened.'));
    image.src = src;
  });
}

/** Fit the longer side into `limit` and draw into a fresh canvas. */
function drawToCanvas(image: HTMLImageElement, limit: number): HTMLCanvasElement {
  const scale = Math.min(1, limit / Math.max(image.naturalWidth, 1), limit / Math.max(image.naturalHeight, 1));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new TryOnError('unsupported_device', 'Canvas 2D is unavailable.');
  context.drawImage(image, 0, 0, width, height);
  return canvas;
}

/**
 * Separate the garment from its photo.
 *
 * Order matters: the cluster matte handles two-tone studio backdrops (most real
 * wardrobe photos), the border-colour matte handles true flat lays where a single
 * backdrop colour touches every edge. Both fail closed rather than guessing.
 */
function extractGarmentMask(
  pixels: Uint8ClampedArray,
  width: number,
  height: number
): AlphaMask {
  let fallbackError: unknown = null;
  try {
    return clusterMatte(pixels, width, height, { clusters: 5, featherRadius: 1 });
  } catch (error) {
    fallbackError = error;
  }
  try {
    return chromaMatte(pixels, width, height, { tolerance: 32, featherRadius: 1 });
  } catch {
    throw new TryOnError(
      'mask_failed',
      fallbackError instanceof Error
        ? 'On-device separation could not find a clear garment edge. Use a photo of the item on its own against a plain background.'
        : 'This garment could not be separated from its photo.'
    );
  }
}

/**
 * Turn one wardrobe product image into a cut-out layer. Rejects instead of
 * rendering an implausible mask.
 */
function prepareGarmentLayer(
  item: WardrobeItem,
  category: GarmentCategory
): Promise<PreparedLayer> {
  const base64 = item.image_data ?? item.image_thumbnail;
  if (!base64) throw new TryOnError('invalid_image', 'This wardrobe item has no photo.');

  return new Promise<PreparedLayer>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const source = drawToCanvas(image, MAX_GARMENT_SIDE);
        const context = source.getContext('2d', { willReadFrequently: true });
        if (!context) throw new TryOnError('unsupported_device', 'Canvas 2D is unavailable.');
        const pixels = context.getImageData(0, 0, source.width, source.height);
        const mask = extractGarmentMask(pixels.data, source.width, source.height);
        const quality = assessMaskQuality(mask, { allowDisconnected: true });
        if (!quality.ok) {
          throw new TryOnError(
            'mask_failed',
            'This photo has a busy background. Use a flat-lay item photo on a plain background.'
          );
        }
        const box = boundingBox(mask, 8);
        if (!box) throw new TryOnError('mask_failed', 'No garment was found in that photo.');
        const cropped: Rect = { x: box.x, y: box.y, width: box.width, height: box.height };
        const croppedMask = cropMask(mask, cropped);

        const output = document.createElement('canvas');
        output.width = croppedMask.width;
        output.height = croppedMask.height;
        const outContext = output.getContext('2d');
        if (!outContext) throw new TryOnError('unsupported_device', 'Canvas 2D is unavailable.');
        const outData = outContext.createImageData(croppedMask.width, croppedMask.height);
        for (let y = 0; y < croppedMask.height; y += 1) {
          for (let x = 0; x < croppedMask.width; x += 1) {
            const srcIndex = ((y + box.y) * source.width + (x + box.x)) * 4;
            const dstIndex = (y * croppedMask.width + x) * 4;
            outData.data[dstIndex] = pixels.data[srcIndex];
            outData.data[dstIndex + 1] = pixels.data[srcIndex + 1];
            outData.data[dstIndex + 2] = pixels.data[srcIndex + 2];
            outData.data[dstIndex + 3] = Math.min(
              pixels.data[srcIndex + 3],
              croppedMask.data[y * croppedMask.width + x]
            );
          }
        }
        outContext.putImageData(outData, 0, 0);
        resolve({
          category,
          canvas: output,
          width: output.width,
          height: output.height,
        });
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = () =>
      reject(new TryOnError('invalid_image', 'This wardrobe photo could not be opened.'));
    image.src = `data:image/jpeg;base64,${base64}`;
  });
}

function targetAnchors(category: GarmentCategory, adjustment: TryOnAdjustment): AnchorMap {
  const base = deriveAnchors(category, category === 'trousers' ? TROUSERS_BOX : UPPER_BOX);
  return applyAdjustmentToAnchors(base, adjustment);
}

function layersFor(layer: PreparedLayer, adjustment: TryOnAdjustment): RenderLayerInput[] {
  const anchors = targetAnchors(layer.category, adjustment);
  const parts = layer.category === 'trousers' ? buildTrousersMesh(anchors) : buildTeeMesh(anchors);
  return Object.values(parts).map((mesh) => ({
    mesh,
    image: layer.canvas,
    imageWidth: layer.width,
    imageHeight: layer.height,
  }));
}

const sliderClass =
  'w-full accent-teal-400 disabled:cursor-not-allowed disabled:opacity-40';

export const VirtualDressingRoom: React.FC<VirtualDressingRoomProps> = ({
  isAuthenticated,
  accountId,
}) => {
  const { enabled } = useVirtualTryOnFlag();
  const [searchParams] = useSearchParams();
  const shirtParam = searchParams.get('shirt');
  const trouserParam = searchParams.get('trouser');

  const [items, setItems] = React.useState<Array<{ item: WardrobeItem; category: GarmentCategory }>>(
    []
  );
  const [loadingItems, setLoadingItems] = React.useState(false);
  const [itemsLoaded, setItemsLoaded] = React.useState(false);
  const [photoImage, setPhotoImage] = React.useState<HTMLImageElement | null>(null);
  const [photoUrl, setPhotoUrl] = React.useState<string | null>(null);
  const [prepared, setPrepared] = React.useState<PreparedLayer[]>([]);
  const [adjustment, setAdjustment] = React.useState<TryOnAdjustment>(DEFAULT_ADJUSTMENT);
  const [status, setStatus] = React.useState<'idle' | 'preparing' | 'ready' | 'error'>('idle');
  const [message, setMessage] = React.useState<string | null>(null);
  const [deleted, setDeleted] = React.useState(false);
  const canvasHostRef = React.useRef<HTMLDivElement | null>(null);
  const photoUrlRef = React.useRef<string | null>(null);

  React.useEffect(
    () => () => {
      if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    },
    []
  );

  // Load the wardrobe items referenced by the deep link. No images leave the device.
  React.useEffect(() => {
    if (!enabled || !isAuthenticated || accountId == null) return;
    const ids: Array<{ id: number; category: GarmentCategory }> = [];
    if (shirtParam && /^\d+$/.test(shirtParam)) ids.push({ id: Number(shirtParam), category: 'tee' });
    if (trouserParam && /^\d+$/.test(trouserParam)) {
      ids.push({ id: Number(trouserParam), category: 'trousers' });
    }
    if (ids.length === 0) {
      setItems([]);
      setItemsLoaded(true);
      return;
    }
    let cancelled = false;
    setLoadingItems(true);
    setItemsLoaded(false);
    Promise.allSettled(ids.map((entry) => apiService.getWardrobeItem(entry.id)))
      .then((results) => {
        if (cancelled) return;
        const loaded: Array<{ item: WardrobeItem; category: GarmentCategory }> = [];
        results.forEach((result, index) => {
          if (result.status === 'fulfilled') {
            loaded.push({ item: result.value, category: ids[index].category });
          }
        });
        setItems(loaded);
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingItems(false);
          setItemsLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, isAuthenticated, accountId, shirtParam, trouserParam]);

  const handlePhotoChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setStatus('error');
      setMessage('Choose an image file (JPEG, PNG or HEIC).');
      return;
    }
    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    const url = URL.createObjectURL(file);
    photoUrlRef.current = url;
    setPhotoUrl(url);
    setMessage(null);
    loadImage(url)
      .then((image) => {
        setPhotoImage(image);
        setStatus('preparing');
      })
      .catch((error: unknown) => {
        setStatus('error');
        setMessage(error instanceof Error ? error.message : 'That photo could not be opened.');
      });
  };

  // Prepare garments whenever both a photo and at least one item are present.
  React.useEffect(() => {
    if (!photoImage || items.length === 0) return;
    let cancelled = false;
    setStatus('preparing');
    setMessage(null);
    Promise.all(items.map(({ item, category }) => prepareGarmentLayer(item, category)))
      .then((layers) => {
        if (cancelled) return;
        setPrepared(layers);
        setStatus('ready');
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setPrepared([]);
        setStatus('error');
        setMessage(
          error instanceof TryOnError
            ? error.message
            : 'That garment could not be prepared on this device.'
        );
      });
    return () => {
      cancelled = true;
    };
  }, [photoImage, items]);

  // Draw the preview. Manual placement until a pose model is bundled (L2/L6).
  React.useEffect(() => {
    if (status !== 'ready' || !photoImage || prepared.length === 0) return;
    const host = canvasHostRef.current;
    if (!host) return;
    try {
      const scale = Math.min(1, MAX_BODY_WIDTH / Math.max(photoImage.naturalWidth, 1));
      const width = Math.max(1, Math.round(photoImage.naturalWidth * scale));
      const height = Math.max(1, Math.round(photoImage.naturalHeight * scale));
      const ordered = [...prepared].sort((a, b) =>
        a.category === 'trousers' ? -1 : b.category === 'trousers' ? 1 : 0
      );
      const layers = ordered.flatMap((layer) => layersFor(layer, adjustment));
      const renderer = new Canvas2DRenderer();
      const canvas = renderer.render({
        bodyImage: photoImage,
        width,
        height,
        layers,
        protectedRegions: [],
      });
      canvas.className = 'mx-auto block h-auto max-h-[70vh] w-auto max-w-full rounded-xl';
      canvas.setAttribute('data-testid', 'try-on-canvas');
      host.replaceChildren(canvas);
      setMessage(null);
    } catch (error) {
      setMessage(
        error instanceof TryOnError
          ? error.message
          : 'The preview could not be drawn. Adjust the sliders and try again.'
      );
    }
  }, [status, prepared, adjustment, photoImage]);

  const updateAdjustment = (patch: Partial<TryOnAdjustment>) =>
    setAdjustment((current) => clampAdjustment({ ...current, ...patch }));

  const handleDelete = async () => {
    if (accountId == null) return;
    try {
      await createBrowserTryOnStore(String(accountId)).purgeAccount();
      setDeleted(true);
    } catch {
      setMessage('Local try-on data could not be deleted. Try again.');
    }
  };

  if (!enabled) {
    return (
      <section
        data-testid="try-on-disabled"
        className="mx-auto max-w-xl rounded-2xl border border-white/10 bg-white/5 p-6 text-center text-white"
      >
        <h1 className="mb-2 text-xl font-semibold">Virtual try-on is not available</h1>
        <p className="mb-4 text-sm text-slate-300">
          This feature is turned off. Nothing was downloaded or opened on your device.
        </p>
        <Link to={ROUTES.MAIN} className="btn-brand inline-block rounded-full px-6 py-2">
          Back to suggestions
        </Link>
      </section>
    );
  }

  if (!isAuthenticated || accountId == null) {
    return (
      <section
        data-testid="try-on-auth-required"
        className="mx-auto max-w-xl rounded-2xl border border-white/10 bg-white/5 p-6 text-center text-white"
      >
        <h1 className="mb-2 text-xl font-semibold">Sign in to try on your wardrobe</h1>
        <p className="mb-4 text-sm text-slate-300">
          Try-on uses the items already saved to your account. Your photo never leaves this device.
        </p>
        <Link to={ROUTES.MAIN} className="btn-brand inline-block rounded-full px-6 py-2">
          Back to suggestions
        </Link>
      </section>
    );
  }

  return (
    <section data-testid="try-on-room" className="mx-auto max-w-3xl space-y-4 text-white">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Virtual dressing room</h1>
        <Link to={ROUTES.MAIN} className="text-sm text-teal-300 underline">
          Back to suggestions
        </Link>
      </div>

      <p className="rounded-xl border border-teal-400/30 bg-teal-400/10 p-3 text-sm">
        <strong>Private by design:</strong> your body photo and previews stay on this device. They
        are never uploaded, logged or placed in a URL.
      </p>

      <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
        <label className="mb-2 block text-sm font-medium" htmlFor="try-on-photo">
          Add a full-body photo
        </label>
        <input
          id="try-on-photo"
          data-testid="try-on-photo-input"
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handlePhotoChange}
          className="block w-full text-sm text-slate-300"
        />
        {loadingItems && <p className="mt-2 text-sm text-slate-300">Loading wardrobe items…</p>}
        {!loadingItems && itemsLoaded && items.length === 0 && (
          <p className="mt-2 text-sm text-amber-300">
            Open this screen from an outfit with a saved shirt or trousers.
          </p>
        )}
      </div>

      {photoUrl && (
        <div className="rounded-2xl border border-white/10 bg-black/30 p-3">
          <div ref={canvasHostRef} data-testid="try-on-canvas-host" className="min-h-[8rem]">
            {status === 'preparing' && (
              <p className="p-4 text-center text-sm text-slate-300">Preparing garments on device…</p>
            )}
          </div>
          {status === 'ready' && (
            <p className="mt-2 text-center text-xs text-slate-400">
              Manual placement preview. Pose detection is not bundled in this build, so use the
              sliders to align the garment.
            </p>
          )}
          {status === 'error' && message && (
            <div data-testid="try-on-unsupported" className="p-3 text-center">
              <p className="text-sm text-amber-300">{message}</p>
              <p className="mt-1 text-xs text-slate-400">
                Nothing was drawn because a realistic result could not be produced.
              </p>
            </div>
          )}
        </div>
      )}

      {status === 'ready' && (
        <div className="grid gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 sm:grid-cols-2">
          <label className="text-sm">
            Move left / right
            <input
              aria-label="Horizontal offset"
              type="range"
              min={-0.25}
              max={0.25}
              step={0.01}
              value={adjustment.offsetX}
              onChange={(event) => updateAdjustment({ offsetX: Number(event.target.value) })}
              className={sliderClass}
            />
          </label>
          <label className="text-sm">
            Move up / down
            <input
              aria-label="Vertical offset"
              type="range"
              min={-0.25}
              max={0.25}
              step={0.01}
              value={adjustment.offsetY}
              onChange={(event) => updateAdjustment({ offsetY: Number(event.target.value) })}
              className={sliderClass}
            />
          </label>
          <label className="text-sm">
            Size
            <input
              aria-label="Scale"
              type="range"
              min={0.6}
              max={1.6}
              step={0.01}
              value={adjustment.scale}
              onChange={(event) => updateAdjustment({ scale: Number(event.target.value) })}
              className={sliderClass}
            />
          </label>
          <label className="text-sm">
            Rotation
            <input
              aria-label="Rotation"
              type="range"
              min={-15}
              max={15}
              step={1}
              value={adjustment.rotation}
              onChange={(event) => updateAdjustment({ rotation: Number(event.target.value) })}
              className={sliderClass}
            />
          </label>
          <label className="text-sm">
            Length
            <input
              aria-label="Length"
              type="range"
              min={0.7}
              max={1.4}
              step={0.01}
              value={adjustment.lengthScale}
              onChange={(event) => updateAdjustment({ lengthScale: Number(event.target.value) })}
              className={sliderClass}
            />
          </label>
          <button
            type="button"
            onClick={() => setAdjustment(DEFAULT_ADJUSTMENT)}
            className="self-end rounded-full border border-white/20 px-4 py-2 text-sm"
          >
            Reset fit
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm">
        <p className="text-slate-300">Delete every try-on photo, mask and preview stored here.</p>
        <button
          type="button"
          data-testid="try-on-delete"
          onClick={handleDelete}
          className="rounded-full border border-red-400/40 px-4 py-2 text-red-200"
        >
          Delete on-device try-on data
        </button>
      </div>
      {deleted && (
        <p data-testid="try-on-deleted" className="text-sm text-teal-300">
          On-device try-on data was deleted.
        </p>
      )}
    </section>
  );
};

export default VirtualDressingRoom;
