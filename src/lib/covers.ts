import type { CoverPreset } from '../types/novel';
import {
  formatRealError,
  idbDeleteCover,
  idbGetCover,
  idbPutCover,
  migrateAllLegacyCovers,
  migrateLegacyCoverKey,
} from './indexedDb';

export const HERO_LIBRARY_IMAGE =
  '/src/assets/images/library_editorial_hero_1797643353763.jpg';

export const MANUSCRIPT_ANIME_BG =
  '/src/assets/images/manuscript_anime_pastel_bg_1797643353374.jpg';

export const COVER_PRESET_META: Record<
  Exclude<CoverPreset, 'typographic'>,
  { label: string; subtitle: string; imageUrl: string }
> = {
  fantasy_twilight: {
    label: 'Torre del Crepúsculo',
    subtitle: 'Fantasía y cielos pastel',
    imageUrl: '/src/assets/images/cover_fantasy_twilight_1797643352225.jpg',
  },
  urban_rain: {
    label: 'Andén de Lluvia',
    subtitle: 'Urbano y melancolía cálida',
    imageUrl: '/src/assets/images/cover_urban_rain_1797643352889.jpg',
  },
  celestial_garden: {
    label: 'Invernadero Lunar',
    subtitle: 'Botánica y faroles nocturnos',
    imageUrl: '/src/assets/images/cover_celestial_garden_1797643353612.jpg',
  },
};

const CUSTOM_COVER_PREFIX = 'bunkotaller_cover_';

export async function migrateAllCustomCovers(): Promise<void> {
  await migrateAllLegacyCovers(CUSTOM_COVER_PREFIX);
}

export async function getCustomCover(novelId: string): Promise<Blob | null> {
  const legacyKey = `${CUSTOM_COVER_PREFIX}${novelId}`;
  try {
    const existing = await idbGetCover(novelId);
    if (existing) {
      // If a legacy copy is still sitting in localStorage and IndexedDB is already verified, clean it up
      try {
        if (window.localStorage.getItem(legacyKey) !== null) {
          window.localStorage.removeItem(legacyKey);
        }
      } catch {
        // Ignore cleanup error
      }
      return existing.blob;
    }

    const migrated = await migrateLegacyCoverKey(novelId, legacyKey);
    return migrated?.blob ?? null;
  } catch (err) {
    console.error(
      `[BunkoTaller] Error al leer portada en IndexedDB (${novelId}): ${formatRealError(err)}`,
    );
    throw err;
  }
}

export async function saveCustomCover(novelId: string, blob: Blob): Promise<Blob> {
  if (!(blob instanceof Blob) || blob.size === 0) {
    const err = new Error('La imagen comprimida está vacía o no es un Blob válido.');
    err.name = 'InvalidCoverBlobError';
    throw err;
  }

  try {
    const saved = await idbPutCover(novelId, blob);
    // Remove any legacy localStorage copy only after idbPutCover verified the Blob reads back intact
    try {
      window.localStorage.removeItem(`${CUSTOM_COVER_PREFIX}${novelId}`);
    } catch {
      // Ignore cleanup error
    }
    return saved.blob;
  } catch (err) {
    const formatted = formatRealError(
      err,
      'No se pudo guardar la portada en IndexedDB.',
    );
    const wrapped = new Error(formatted);
    wrapped.name = err instanceof Error && err.name ? err.name : 'IndexedDBError';
    throw wrapped;
  }
}

export async function removeCustomCover(novelId: string): Promise<void> {
  let firstError: unknown = null;
  try {
    await idbDeleteCover(novelId);
  } catch (err) {
    firstError = err;
  }
  try {
    window.localStorage.removeItem(`${CUSTOM_COVER_PREFIX}${novelId}`);
  } catch {
    // Ignore storage removal errors
  }
  if (firstError) {
    throw firstError;
  }
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob || blob.size === 0) {
          const err = new Error('El navegador no pudo generar el Blob JPEG de la portada.');
          err.name = 'CanvasToBlobError';
          reject(err);
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}

export async function compressCoverImage(file: File): Promise<Blob> {
  const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
  const validExt = /\.(jpe?g|png|webp)$/i.test(file.name || '');
  if (!validTypes.includes(file.type) && !(file.type === '' && validExt)) {
    const err = new Error(
      `Formato no compatible (${file.type || file.name || 'desconocido'}). Sube una imagen JPG, PNG o WebP.`,
    );
    err.name = 'UnsupportedImageFormatError';
    throw err;
  }

  const targetWidth = 600;
  const targetHeight = 800;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => {
        const err = new Error('No se pudo leer la imagen seleccionada.');
        err.name = 'ImageDecodeError';
        reject(err);
      };
      image.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      const err = new Error('No se pudo inicializar el lienzo para comprimir la portada.');
      err.name = 'CanvasContextError';
      throw err;
    }

    // Center-crop to 3:4 vertical aspect ratio
    const srcRatio = img.width / img.height;
    const dstRatio = targetWidth / targetHeight;
    let sx = 0;
    let sy = 0;
    let sw = img.width;
    let sh = img.height;

    if (srcRatio > dstRatio) {
      sw = img.height * dstRatio;
      sx = (img.width - sw) / 2;
    } else if (srcRatio < dstRatio) {
      sh = img.width / dstRatio;
      sy = (img.height - sh) / 2;
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);

    let blob = await canvasToJpegBlob(canvas, 0.85);
    if (blob.size > 420_000) {
      blob = await canvasToJpegBlob(canvas, 0.72);
    }
    return blob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
