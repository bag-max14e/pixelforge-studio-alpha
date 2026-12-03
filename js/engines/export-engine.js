// Export engine — encode canvas/bitmap to Blob in PNG/JPEG/WEBP, download.
import { downloadBlob } from '../utils/format.js';

export const FORMATS = {
  'image/png': { ext: 'png', label: 'PNG', alpha: true, lossy: false },
  'image/jpeg': { ext: 'jpg', label: 'JPEG', alpha: false, lossy: true },
  'image/webp': { ext: 'webp', label: 'WEBP', alpha: true, lossy: true },
};

export function canvasToBlob(canvas, mime = 'image/png', quality = 0.92) {
  return new Promise((resolve, reject) => {
    const q = FORMATS[mime] && FORMATS[mime].lossy ? quality : undefined;
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Не удалось закодировать изображение'));
    }, mime, q);
  });
}

/** Flatten alpha onto background (for JPEG). */
function flattenAlpha(canvas, bg = '#ffffff') {
  const out = document.createElement('canvas');
  out.width = canvas.width; out.height = canvas.height;
  const ctx = out.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, 0, 0);
  return out;
}

export async function exportCanvas(canvas, { format = 'image/png', quality = 0.92, filename = 'output', background = '#ffffff' } = {}) {
  let src = canvas;
  const info = FORMATS[format] || FORMATS['image/png'];
  if (!info.alpha) src = flattenAlpha(canvas, background);
  const blob = await canvasToBlob(src, format, quality);
  const name = filename.replace(/\.[^.]+$/, '') + '.' + info.ext;
  downloadBlob(blob, name);
  return { blob, filename: name };
}

/** Encode ImageData to canvas (helper). */
export function imageDataToCanvas(data, width, height) {
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  c.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
  return c;
}

/** Bitmap -> canvas (for preview/export). */
export function bitmapToCanvas(bitmap) {
  const c = document.createElement('canvas');
  c.width = bitmap.width; c.height = bitmap.height;
  c.getContext('2d').drawImage(bitmap, 0, 0);
  return c;
}