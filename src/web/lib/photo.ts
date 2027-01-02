import { wrapCaption } from '../../core/caption.ts';

/** Downscale a camera photo to a JPEG Blob (long side ≤ maxSide). */
export async function compressPhoto(file: File, maxSide = 1600, quality = 0.82) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Браузърът не може да обработи снимката.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Неуспешно компресиране.'))), 'image/jpeg', quality)
  );
  return { blob, width, height };
}

/** A copy of the photo with the caption in a strip under it; the picture itself is not covered and the original stays as it is. */
export async function withCaption(photo: Blob, parts: string[]): Promise<Blob> {
  const bitmap = await createImageBitmap(photo);
  const { width, height } = bitmap;
  const size = Math.max(16, Math.round(Math.max(width, height * 0.75) * 0.028));
  const pad = Math.round(size * 0.8);
  const line = Math.round(size * 1.35);
  const font = `600 ${size}px 'IBM Plex Sans', system-ui, sans-serif`;
  // Latin and Cyrillic are separate font files: ask for both before drawing.
  await document.fonts?.load(font, 'R01 шкаф').catch(() => []);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Браузърът не може да обработи снимката.');
  ctx.font = font;
  const lines = wrapCaption(parts, width - 2 * pad, s => ctx.measureText(s).width);
  canvas.width = width;
  canvas.height = height + (lines.length ? 2 * pad + lines.length * line : 0);
  // Resizing a canvas resets its state.
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  ctx.fillStyle = '#13232B';
  ctx.fillRect(0, height, canvas.width, canvas.height - height);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = font;
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, pad, height + pad + line * (i + 0.5)));
  return new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Надписът не можа да се добави.'))), 'image/jpeg', 0.9)
  );
}
