// Denoising & artifact removal on RGBA Uint8ClampedArray.
import { boxBlur } from './sharpening.js';

// Edge-aware-ish denoise: blend blurred copy, weighted by local variance estimate.
// Cheap approximation that preserves strong edges better than plain blur.
export function denoise(data, w, h, amount) {
  const a = amount / 100;
  if (a <= 0) return data;
  const radius = 1 + Math.round(a * 2);
  const blur = boxBlur(data, w, h, radius);
  for (let i = 0; i < data.length; i += 4) {
    // local contrast as edge indicator
    let edge = 0;
    for (let c = 0; c < 3; c++) edge += Math.abs(data[i + c] - blur[i + c]);
    edge /= 3;
    // low edge -> more blur (smooth flat noise), high edge -> keep detail
    const wgt = a * Math.max(0, 1 - edge / 40);
    for (let c = 0; c < 3; c++) {
      data[i + c] = data[i + c] * (1 - wgt) + blur[i + c] * wgt;
    }
  }
  return data;
}

// Median filter (3x3) — good for salt&pepper & JPEG mosquito noise. Strength blends.
export function medianDenoise(data, w, h, amount) {
  const a = amount / 100;
  if (a <= 0) return data;
  const src = new Uint8ClampedArray(data);
  const win = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      // skip near-strong-edge to keep crispness minimal cost: only blend by a
      for (let c = 0; c < 3; c++) {
        win.length = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy < 0 ? 0 : y + dy >= h ? h - 1 : y + dy;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx < 0 ? 0 : x + dx >= w ? w - 1 : x + dx;
            win.push(src[(yy * w + xx) * 4 + c]);
          }
        }
        win.sort((p, q) => p - q);
        const med = win[4];
        data[i + c] = src[i + c] * (1 - a) + med * a;
      }
    }
  }
  return data;
}

// JPEG deblocking: smooth across 8x8 block boundaries proportional to strength.
export function deblock(data, w, h, amount) {
  const a = amount / 100;
  if (a <= 0) return data;
  const src = new Uint8ClampedArray(data);
  const smooth = (i0, i1) => {
    for (let c = 0; c < 3; c++) {
      const avg = (src[i0 + c] + src[i1 + c]) / 2;
      data[i0 + c] = src[i0 + c] * (1 - a * 0.5) + avg * (a * 0.5);
      data[i1 + c] = src[i1 + c] * (1 - a * 0.5) + avg * (a * 0.5);
    }
  };
  // vertical block boundaries
  for (let x = 0; x < w; x++) {
    for (let by = 8; by < h; by += 8) {
      const i0 = ((by - 1) * w + x) * 4;
      const i1 = (by * w + x) * 4;
      smooth(i0, i1);
    }
  }
  // horizontal block boundaries
  for (let y = 0; y < h; y++) {
    for (let bx = 8; bx < w; bx += 8) {
      const i0 = (y * w + (bx - 1)) * 4;
      const i1 = (y * w + bx) * 4;
      smooth(i0, i1);
    }
  }
  return data;
}

export function restore(data, w, h, p) {
  // deblock first (remove compression), then denoise
  if (p.deblock) data = deblock(data, w, h, p.deblock);
  if (p.denoise) data = denoise(data, w, h, p.denoise);
  return data;
}