// In-browser self-test harness. Activated with ?selftest=1.
// Runs real algorithm checks + DOM sanity, posts JSON to /__report.
import { resample } from '../processing/resampling.js';
import { colorCorrect } from '../processing/color-correction.js';
import { sharpen, boxBlur } from '../processing/sharpening.js';
import { denoise, deblock } from '../processing/denoise.js';
import { processImage } from '../processing/pipeline.js';

function makeImageData(w, h, fn) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; const [r, g, b, a = 255] = fn(x, y);
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a;
  }
  return { data, width: w, height: h };
}

export async function runSelfTest() {
  const results = [];
  const errors = [];
  window.addEventListener('error', (e) => errors.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => errors.push('promise:' + String(e.reason && e.reason.message || e.reason)));
  const T = (name, fn) => { try { const r = fn(); results.push({ name, ok: !!r, detail: r === true ? '' : String(r) }); } catch (e) { results.push({ name, ok: false, detail: e.message }); } };

  // 1) Resample nearest 2x
  T('resample_nearest_2x', () => {
    const src = makeImageData(2, 2, (x, y) => [x * 100, y * 100, 0]);
    const out = resample(src.data, 2, 2, 4, 4, 'nearest');
    return out.length === 4 * 4 * 4 && out[0] === 0 && out[(3 * 4 + 3) * 4] === 100;
  });
  // 2) Resample lanczos downscale preserves avg color
  T('resample_lanczos_downscale', () => {
    const src = makeImageData(8, 8, () => [120, 120, 120]);
    const out = resample(src.data, 8, 8, 4, 4, 'lanczos');
    let ok = true; for (let i = 0; i < out.length; i += 4) if (Math.abs(out[i] - 120) > 3) ok = false;
    return ok;
  });
  // 3) Color: exposure +1 stop doubles brightness-ish
  T('color_exposure', () => {
    const d = new Uint8ClampedArray([100, 100, 100, 255]);
    colorCorrect(d, { exposure: 50 });
    return d[0] > 140;
  });
  // 4) Color: saturation 0 keeps gray gray
  T('color_gray_stable', () => {
    const d = new Uint8ClampedArray([128, 128, 128, 255]);
    colorCorrect(d, { saturation: 80, vibrance: 80 });
    return Math.abs(d[0] - d[1]) < 4 && Math.abs(d[1] - d[2]) < 4;
  });
  // 5) Alpha preserved through pipeline
  T('alpha_preserved', () => {
    const src = makeImageData(16, 16, (x, y) => [x * 8, y * 8, 50, x < 8 ? 128 : 255]);
    const out = processImage(src, { scale: 2, resample: 'bilinear', sharpness: 30, denoise: 20, contrast: 10 }, { tileSize: 32 });
    return out.data[3] !== 255 && out.width === 32;
  });
  // 6) Box blur smooths noise
  T('boxblur_smooths', () => {
    const src = makeImageData(16, 16, (x, y) => [(x * 37 + y * 91) % 256, 0, 0]);
    const b = boxBlur(src.data, 16, 16, 2);
    let varA = 0, varB = 0, n = 0;
    for (let i = 0; i < src.data.length; i += 4) { varA += Math.abs(src.data[i] - 128); varB += Math.abs(b[i] - 128); n++; }
    return varB < varA;
  });
  // 7) Deblock runs without error
  T('deblock_runs', () => {
    const src = makeImageData(32, 32, () => [100, 100, 100]);
    deblock(src.data, 32, 32, 50); return true;
  });
  // 8) Output too large guard
  T('megapixel_guard', () => {
    const src = makeImageData(4000, 3000, () => [0, 0, 0]);
    try { processImage(src, { scale: 4, resample: 'nearest' }, {}); return 'no-throw'; }
    catch (e) { return /output_too_large/.test(e.message); }
  });
  // 9) Pipeline determinism (same input -> same output)
  T('pipeline_deterministic', () => {
    const src = makeImageData(24, 24, (x, y) => [x * 9, y * 9, 30]);
    const a = processImage(src, { scale: 2, resample: 'bicubic', sharpness: 20 }, { tileSize: 16 });
    const b = processImage(src, { scale: 2, resample: 'bicubic', sharpness: 20 }, { tileSize: 16 });
    for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return 'diff@' + i;
    return true;
  });
  // DOM sanity
  T('dom_nav', () => document.querySelectorAll('.nav__item').length === 7);
  T('dom_view', () => document.getElementById('view').children.length > 0);
  T('dom_pf', () => !!window.PF);

  // End-to-end via real worker (OffscreenCanvas) path
  try {
    const { processBitmap } = await import('../engines/image-engine.js');
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const cx = c.getContext('2d');
    cx.fillStyle = '#3060c0'; cx.fillRect(0, 0, 64, 64);
    cx.fillStyle = '#e0a030'; cx.fillRect(16, 16, 32, 32);
    const bmp = await createImageBitmap(c);
    const res = await processBitmap(bmp, { scale: 2, resample: 'lanczos', sharpness: 20, denoise: 10, contrast: 8 }, { tileSize: 64 });
    const ok = res.width === 128 && res.height === 128 && res.bitmap && res.bitmap.width === 128;
    results.push({ name: 'worker_end_to_end', ok, detail: ok ? '' : `${res.width}x${res.height}` });
    if (res.bitmap.close) res.bitmap.close();
  } catch (e) { results.push({ name: 'worker_end_to_end', ok: false, detail: e.message }); }

  // Bundled AI model asset present & non-empty (inference requires onnxruntime-web;
  // Conv op is environment-limited in headless, so we validate the asset here).
  try {
    const buf = await (await fetch('models/pixelforge-sr-x3.onnx')).arrayBuffer();
    const ok = buf.byteLength > 200;
    results.push({ name: 'ai_model_asset', ok, detail: 'bytes=' + buf.byteLength });
  } catch (e) { results.push({ name: 'ai_model_asset', ok: false, detail: e.message }); }

  // Route render test: every page must render without throwing
  const routes = ['dashboard', 'image', 'video', 'ai-models', 'batch', 'history', 'settings'];
  for (const r of routes) {
    const before = errors.length;
    location.hash = r;
    await new Promise((res) => setTimeout(res, 220));
    const view = document.getElementById('view');
    const ok = view.children.length > 0 && errors.length === before;
    results.push({ name: 'route_' + r, ok, detail: ok ? '' : (errors[before] || 'empty-view') });
    if (!ok) break;
  }
  location.hash = 'dashboard';
  await new Promise((res) => setTimeout(res, 150));

  // Layout probe: measure key elements per route (size/visibility)
  const probe = {};
  for (const r of ['dashboard', 'image']) {
    location.hash = r;
    await new Promise((res) => setTimeout(res, 500));
    const view = document.getElementById('view');
    const vr = view.getBoundingClientRect();
    const kids = Array.from(view.querySelectorAll('.view__inner *')).filter((n) => n.offsetParent !== null);
    probe[r] = {
      viewW: Math.round(vr.width), viewH: Math.round(vr.height),
      innerChildren: view.querySelector('.view__inner') ? view.querySelector('.view__inner').children.length : -1,
      visibleNodes: kids.length,
      hasStage: !!view.querySelector('.stage'),
      hasPanel: !!view.querySelector('.panel'),
      hasDropzone: !!view.querySelector('.dropzone'),
      hasCards: !!view.querySelector('.mode-grid, .stat-grid'),
      firstText: (view.querySelector('h1,h2,h3') || {}).textContent || '',
    };
  }
  results.push({ name: 'layout_probe', ok: probe.dashboard.visibleNodes > 10 && probe.image.hasStage, detail: JSON.stringify(probe) });
  location.hash = 'dashboard';
  await new Promise((res) => setTimeout(res, 200));

  // Overflow diagnostic (the "must zoom to 20%" bug)
  const de = document.documentElement;
  const overflow = {
    winW: window.innerWidth, winH: window.innerHeight,
    docScrollW: de.scrollWidth, docClientW: de.clientWidth,
    docScrollH: de.scrollHeight, docClientH: de.clientHeight,
    bodyOverflow: getComputedStyle(document.body).overflow,
  };
  location.hash = 'image';
  await new Promise((res) => setTimeout(res, 400));
  const ed = document.querySelector('.editor');
  const st = document.querySelector('.stage');
  const pn = document.querySelector('.panel');
  const cv = document.querySelector('.stage canvas');
  overflow.editor = ed ? { w: Math.round(ed.getBoundingClientRect().width), h: Math.round(ed.getBoundingClientRect().height), scrollW: ed.scrollWidth, scrollH: ed.scrollHeight } : null;
  overflow.stage = st ? { w: Math.round(st.getBoundingClientRect().width), h: Math.round(st.getBoundingClientRect().height) } : null;
  overflow.panel = pn ? { w: Math.round(pn.getBoundingClientRect().width), h: Math.round(pn.getBoundingClientRect().height), scrollH: pn.scrollHeight, clientH: pn.clientHeight } : null;
  overflow.canvas = cv ? { w: cv.width, h: cv.height, cssW: cv.style.width, cssH: cv.style.height } : null;
  overflow.view = (() => { const v = document.getElementById('view'); return { scrollH: v.scrollHeight, clientH: v.clientHeight, scrollW: v.scrollWidth, clientW: v.clientWidth }; })();
  results.push({ name: 'overflow_diag', ok: overflow.docScrollW <= overflow.winW + 2, detail: JSON.stringify(overflow) });
  location.hash = 'dashboard';
  await new Promise((res) => setTimeout(res, 150));

  const report = { results, errors, nav: document.querySelectorAll('.nav__item').length, ts: Date.now() };
  try { navigator.sendBeacon('/__report', new Blob([JSON.stringify(report)], { type: 'application/json' })); } catch (e) {}
  try { await fetch('/__report', { method: 'POST', body: JSON.stringify(report), keepalive: true }); } catch (e) {}
  return report;
}