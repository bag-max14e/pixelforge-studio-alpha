// Single-pass tone & color correction on RGBA Uint8ClampedArray.
// Applies exposure, temperature/tint, brightness, contrast, gamma,
// highlights/shadows (luminance-masked), saturation & vibrance.
// All params in [-100,100] except gamma (0.2..3).

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function srgbToLin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
function linToSrgb(c) { c = clamp(c, 0, 1); return 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055); }

export function colorCorrect(data, p) {
  const exposure = p.exposure || 0;
  const brightness = (p.brightness || 0) / 100;
  const contrast = (p.contrast || 0) / 100;
  const gamma = p.gamma && p.gamma !== 1 ? p.gamma : 1;
  const temp = (p.temperature || 0) / 100;
  const tint = (p.tint || 0) / 100;
  const sat = (p.saturation || 0) / 100;
  const vib = (p.vibrance || 0) / 100;
  const hi = (p.highlights || 0) / 100;
  const sh = (p.shadows || 0) / 100;

  const expMul = Math.pow(2, exposure / 50);
  const cFac = Math.tan(((contrast + 100) / 200) * Math.PI / 2); // contrast factor
  const invGamma = 1 / gamma;

  // Precompute gamma LUT (0..255) for speed
  let gammaLUT = null;
  if (gamma !== 1) {
    gammaLUT = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) gammaLUT[i] = linToSrgb(srgbToLin(i) ** invGamma);
  }

  const rT = temp * 30, bT = -temp * 30;     // temperature shifts R up / B down
  const gTint = tint * 25, rTint = -tint * 10, bTint = -tint * 10;

  const doTone = exposure || brightness || contrast || gamma !== 1;
  const doColor = temp || tint || sat || vib;
  const doMask = hi || sh;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i], g = data[i + 1], b = data[i + 2];

    if (doTone) {
      r *= expMul; g *= expMul; b *= expMul;
      r += brightness * 255; g += brightness * 255; b += brightness * 255;
      // contrast around 128
      r = (r - 128) * cFac + 128;
      g = (g - 128) * cFac + 128;
      b = (b - 128) * cFac + 128;
    }
    if (gammaLUT) {
      r = gammaLUT[clamp(r | 0, 0, 255)];
      g = gammaLUT[clamp(g | 0, 0, 255)];
      b = gammaLUT[clamp(b | 0, 0, 255)];
    }
    if (doColor) {
      r += rT + rTint; g += gTint; b += bT + bTint;
      // saturation
      if (sat) {
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = lum + (r - lum) * (1 + sat);
        g = lum + (g - lum) * (1 + sat);
        b = lum + (b - lum) * (1 + sat);
      }
      // vibrance (boost less-saturated pixels more)
      if (vib) {
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        const s = (mx - mn) / 255;
        const amt = vib * (1 - s);
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = lum + (r - lum) * (1 + amt);
        g = lum + (g - lum) * (1 + amt);
        b = lum + (b - lum) * (1 + amt);
      }
    }
    if (doMask) {
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      // highlights affect bright areas, shadows affect dark areas
      const hiMask = lum * lum;
      const shMask = (1 - lum) * (1 - lum);
      const d = hi * hiMask * 90 + sh * shMask * 90;
      r += d; g += d; b += d;
    }

    data[i] = r; data[i + 1] = g; data[i + 2] = b;
    // alpha preserved
  }
  return data;
}