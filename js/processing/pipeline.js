// Image processing pipeline: restore -> resample -> sharpen -> color.
// Designed for memory safety: heavy filters run tiled with overlap.
import { resample } from './resampling.js';
import { restore } from './denoise.js';
import { sharpen } from './sharpening.js';
import { colorCorrect } from './color-correction.js';
import { processTiled } from './tiling.js';

export const MAX_MEGAPIXELS = 36; // guard for low-end (36MP output ~ 144MB RGBA)

function maxOverlap(p) {
  // largest filter radius used by sharpen/restore
  const s = (p.sharpness || 0) / 100;
  const d = (p.detail || 0) / 100;
  let r = 0;
  if (s) r = Math.max(r, 1 + Math.round(s * 2));
  if (d) r = Math.max(r, 4);
  if (p.texture) r = Math.max(r, 2);
  if (p.deblur) r = Math.max(r, 2);
  if (p.denoise) r = Math.max(r, 1 + Math.round((p.denoise / 100) * 2));
  if (p.deblock) r = Math.max(r, 1);
  return r + 2;
}

/**
 * Process ImageData.
 * @param {{data,width,height}} src
 * @param {object} params
 * @param {{tileSize,onProgress,shouldCancel}} opts
 * @returns {{data,width,height}}
 */
export function processImage(src, params, opts = {}) {
  const tileSize = opts.tileSize || 256;
  const onProgress = opts.onProgress || (() => {});
  const shouldCancel = opts.shouldCancel || (() => false);
  const check = () => { if (shouldCancel()) throw new Error('cancelled'); };

  const sw = src.width, sh = src.height;
  // target dims
  let dw = sw, dh = sh;
  const scale = params.scale || 1;
  if (params.targetWidth && params.targetHeight) {
    dw = params.targetWidth; dh = params.targetHeight;
  } else if (params.targetWidth) {
    dw = params.targetWidth; dh = Math.round(sw ? (sh / sw) * dw : dh);
  } else if (params.targetHeight) {
    dh = params.targetHeight; dw = Math.round(sw ? (sw / sh) * dh : dw);
  } else {
    dw = Math.round(sw * scale); dh = Math.round(sh * scale);
  }
  dw = Math.max(1, dw); dh = Math.max(1, dh);

  const outMP = (dw * dh) / 1e6;
  if (outMP > MAX_MEGAPIXELS) {
    throw new Error(`output_too_large:${outMP.toFixed(1)}`);
  }

  let work = new Uint8ClampedArray(src.data); // copy (source stays untouched)
  const overlap = maxOverlap(params);

  // 1) Restoration on source resolution (cheaper, better)
  if (params.deblock || params.denoise) {
    const full = { data: work, width: sw, height: sh };
    processTiled(full, sw, sh, {
      tile: tileSize, overlap,
      fn: (d, w, h) => { restore(d, w, h, params); },
      onProgress: (f) => onProgress(f * 0.25),
      shouldCancel,
    });
    check();
  }

  // 2) Resample
  onProgress(0.25);
  work = resample(work, sw, sh, dw, dh, params.resample || 'lanczos');
  check();
  onProgress(0.5);

  const full = { data: work, width: dw, height: dh };

  // 3) Sharpen / detail (tiled)
  const needSharpen = params.sharpness || params.detail || params.texture || params.edge || params.deblur;
  if (needSharpen) {
    processTiled(full, dw, dh, {
      tile: tileSize, overlap,
      fn: (d, w, h) => { sharpen(d, w, h, params); },
      onProgress: (f) => onProgress(0.5 + f * 0.3),
      shouldCancel,
    });
    check();
  }

  // 4) Color correction (single pass, no neighbors)
  onProgress(0.8);
  colorCorrect(work, params);
  check();
  onProgress(1);

  return { data: work, width: dw, height: dh };
}