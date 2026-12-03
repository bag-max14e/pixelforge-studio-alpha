// Real image resampling on ImageData (Uint8ClampedArray, RGBA).
// Separable filtering with proper antialiasing when downscaling.
// Algorithms: nearest, bilinear, bicubic (Catmull-Rom), lanczos3.

const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

function sinc(x) {
  if (x === 0) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

// Filter definitions: { fn, support }
const FILTERS = {
  bilinear: { support: 1, fn: (x) => (x < 0 ? -x : x) < 1 ? 1 - Math.abs(x) : 0 },
  bicubic: {
    support: 2,
    fn: (x) => {
      x = Math.abs(x);
      if (x < 1) return 1.5 * x ** 3 - 2.5 * x ** 2 + 1;
      if (x < 2) return -0.5 * x ** 3 + 2.5 * x ** 2 - 4 * x + 2;
      return 0;
    },
  },
  lanczos: {
    support: 3,
    fn: (x) => {
      if (x === 0) return 1;
      if (x < -3 || x > 3) return 0;
      return sinc(x) * sinc(x / 3);
    },
  },
};

// Precompute per-output-pixel source taps + normalized weights for one axis.
function precompute(srcLen, dstLen, filter) {
  const scale = dstLen / srcLen;
  const filterscale = Math.min(scale, 1);        // widen support when downscaling (AA)
  const support = filter.support / filterscale;
  const taps = new Array(dstLen);
  for (let i = 0; i < dstLen; i++) {
    const center = (i + 0.5) / scale - 0.5;       // source-space center
    let left = Math.ceil(center - support);
    let right = Math.floor(center + support);
    if (left < 0) left = 0;
    if (right > srcLen - 1) right = srcLen - 1;
    const idx = [];
    const wts = [];
    let sum = 0;
    for (let j = left; j <= right; j++) {
      const w = filter.fn((j - center) * filterscale);
      if (w === 0) continue;
      idx.push(j);
      wts.push(w);
      sum += w;
    }
    if (sum !== 0) for (let k = 0; k < wts.length; k++) wts[k] /= sum;
    taps[i] = { idx, wts };
  }
  return taps;
}

function nearestResample(src, sw, sh, dw, dh) {
  const out = new Uint8ClampedArray(dw * dh * 4);
  const xRatio = sw / dw, yRatio = sh / dh;
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.floor(y * yRatio));
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.floor(x * xRatio));
      const si = (sy * sw + sx) * 4;
      const di = (y * dw + x) * 4;
      out[di] = src[si]; out[di + 1] = src[si + 1]; out[di + 2] = src[si + 2]; out[di + 3] = src[si + 3];
    }
  }
  return out;
}

function separableResample(src, sw, sh, dw, dh, filter) {
  // Horizontal pass -> temp (dw x sh)
  const tx = precompute(sw, dw, filter);
  const tmp = new Float32Array(dw * sh * 4);
  for (let y = 0; y < sh; y++) {
    const row = y * sw * 4;
    const orow = y * dw * 4;
    for (let x = 0; x < dw; x++) {
      const { idx, wts } = tx[x];
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < idx.length; k++) {
        const si = row + idx[k] * 4;
        const w = wts[k];
        r += src[si] * w; g += src[si + 1] * w; b += src[si + 2] * w; a += src[si + 3] * w;
      }
      const di = orow + x * 4;
      tmp[di] = r; tmp[di + 1] = g; tmp[di + 2] = b; tmp[di + 3] = a;
    }
  }
  // Vertical pass -> out (dw x dh)
  const ty = precompute(sh, dh, filter);
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const { idx, wts } = ty[y];
    const orow = y * dw * 4;
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < idx.length; k++) {
        const ti = (idx[k] * dw + x) * 4;
        const w = wts[k];
        r += tmp[ti] * w; g += tmp[ti + 1] * w; b += tmp[ti + 2] * w; a += tmp[ti + 3] * w;
      }
      const di = orow + x * 4;
      out[di] = clamp255(r); out[di + 1] = clamp255(g); out[di + 2] = clamp255(b); out[di + 3] = clamp255(a);
    }
  }
  return out;
}

/**
 * Resample ImageData-like {data,width,height} to dw x dh.
 * method: 'nearest'|'bilinear'|'bicubic'|'lanczos'
 */
export function resample(src, sw, sh, dw, dh, method = 'lanczos') {
  if (dw === sw && dh === sh) return new Uint8ClampedArray(src);
  if (method === 'nearest') return nearestResample(src, sw, sh, dw, dh);
  const filter = FILTERS[method] || FILTERS.lanczos;
  return separableResample(src, sw, sh, dw, dh, filter);
}

export const RESAMPLE_METHODS = ['nearest', 'bilinear', 'bicubic', 'lanczos'];