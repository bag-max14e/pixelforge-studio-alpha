// Sharpening & detail enhancement on RGBA Uint8ClampedArray.
// Uses separable box-blur (approximates gaussian, O(n)) for speed on weak CPUs.

// Fast separable box blur (RGB only, alpha preserved). radius in pixels.
export function boxBlur(src, w, h, radius) {
  if (radius < 1) return new Uint8ClampedArray(src);
  const tmp = new Float32Array(w * h * 3);
  const out = new Uint8ClampedArray(src.length);
  const norm = 1 / (radius * 2 + 1);

  // Horizontal
  for (let y = 0; y < h; y++) {
    const row = y * w * 3;
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let x = -radius; x <= radius; x++) {
        const xx = x < 0 ? 0 : x >= w ? w - 1 : x;
        sum += src[(y * w + xx) * 4 + c];
      }
      for (let x = 0; x < w; x++) {
        tmp[row + x * 3 + c] = sum * norm;
        const addX = x + radius + 1, subX = x - radius;
        const a = addX >= w ? w - 1 : addX;
        const s = subX < 0 ? 0 : subX;
        sum += src[(y * w + a) * 4 + c] - src[(y * w + s) * 4 + c];
      }
    }
  }
  // Vertical
  for (let x = 0; x < w; x++) {
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let y = -radius; y <= radius; y++) {
        const yy = y < 0 ? 0 : y >= h ? h - 1 : y;
        sum += tmp[(yy * w + x) * 3 + c];
      }
      for (let y = 0; y < h; y++) {
        out[(y * w + x) * 4 + c] = sum * norm;
        const addY = y + radius + 1, subY = y - radius;
        const a = addY >= h ? h - 1 : addY;
        const s = subY < 0 ? 0 : subY;
        sum += tmp[(a * w + x) * 3 + c] - tmp[(s * w + x) * 3 + c];
      }
    }
  }
  // copy alpha
  for (let i = 0, j = 3; i < out.length; i += 4, j += 4) out[j] = src[j];
  return out;
}

// Unsharp mask: out = src + amount*(src - blur), with threshold to avoid halos.
function unsharp(data, w, h, { radius, amount, threshold = 0 }) {
  const blur = boxBlur(data, w, h, radius);
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const diff = data[i + c] - blur[i + c];
      if (Math.abs(diff) < threshold) continue;
      // soft-limit to suppress halos
      let v = data[i + c] + amount * diff;
      data[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  return data;
}

export function sharpen(data, w, h, p) {
  const s = (p.sharpness || 0) / 100;
  if (s > 0) {
    const radius = 1 + Math.round(s * 2);
    unsharp(data, w, h, { radius, amount: s * 1.1, threshold: 2 });
  }
  // Detail recovery = large-radius local contrast
  const d = (p.detail || 0) / 100;
  if (d > 0) {
    unsharp(data, w, h, { radius: Math.max(4, Math.round(w / 120)), amount: d * 0.7, threshold: 4 });
  }
  // Texture = mid-frequency
  const t = (p.texture || 0) / 100;
  if (t > 0) {
    unsharp(data, w, h, { radius: 2, amount: t * 0.8, threshold: 3 });
  }
  // Edge enhancement = gradient boost
  const e = (p.edge || 0) / 100;
  if (e > 0) enhanceEdges(data, w, h, e);
  // Deblur = small-radius strong-ish unsharp (sharpening-based restoration)
  const db = (p.deblur || 0) / 100;
  if (db > 0) {
    unsharp(data, w, h, { radius: 1, amount: db * 1.3, threshold: 1 });
    unsharp(data, w, h, { radius: 2, amount: db * 0.5, threshold: 3 });
  }
  return data;
}

function enhanceEdges(data, w, h, amt) {
  const src = new Uint8ClampedArray(data);
  const k = amt * 0.6;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const gx = src[i + 4 + c] - src[i - 4 + c];
        const gy = src[i + w * 4 + c] - src[i - w * 4 + c];
        let v = src[i + c] + (gx + gy) * k;
        data[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
  }
  return data;
}