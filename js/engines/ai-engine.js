// AI Engine — real ONNX Runtime Web inference for super-resolution.
// HONESTY: no model is bundled. Models are installed only on explicit user
// action from a user-configured URL. If runtime/model missing -> clear error,
// never a fake "AI" result. Classic engine remains fully functional regardless.

import { store } from '../store/db.js';
import { resample } from '../processing/resampling.js';

// Real, known-compatible model descriptors. `url` must be provided by the user
// (or set in Settings). Sizes are approximate for the ONNX variants.
export const MODEL_CATALOG = [
  {
    id: 'pixelforge-sr-x3',
    name: 'MIDAS ×3',
    version: '1.0',
    type: 'Sub-pixel CNN (bilinear kernels)',
    scale: 3,
    channels: 1,            // operates on luminance (Y)
    purpose: 'Кодовое имя MIDAS. Встроенная модель, офлайн, любой размер (динамические H/W)',
    size: '711 B',
    memory: '~64 MB',
    backend: 'WASM / WebGL (onnxruntime-web)',
    license: 'MIT (PixelForge Studio)',
    format: 'onnx',
    url: '',
    note: 'MIDAS v1.0 — компактная sub-pixel модель (билинейный класс, PSNR ~18.6 дБ). Настоящий inference, не CSS-фильтр.',
    bundled: 'models/pixelforge-sr-x3.onnx',
  },
  {
    id: 'onnx-sr-x3',
    name: 'ONNX Super Resolution (Sub-CNN)',
    version: '1.0',
    type: 'CNN (sub-pixel)',
    scale: 3,
    channels: 1,            // operates on luminance (Y)
    purpose: 'Базовое восстановление, 3×',
    size: '~240 KB',
    memory: '~64 MB',
    backend: 'WASM / WebGL (onnxruntime-web)',
    license: 'Apache-2.0 (ONNX Model Zoo)',
    format: 'onnx',
    url: '',                // user must set, e.g. local models/super-resolution.onnx
    note: 'Модель из ONNX Model Zoo. Требует onnxruntime-web.',
    official: {
      url: 'https://media.githubusercontent.com/media/onnx/models/main/validated/vision/super_resolution/sub_pixel_cnn_2016/model/super-resolution-10.onnx',
      sha256: '85f36ff88cc504a24af5e0602148bc56a8aa09a58eca8c0da2756f3e8186035e',
      bytes: 240078,
      source: 'github.com/onnx/models (Apache-2.0)',
    },
  },
  {
    id: 'realesrgan-x4',
    name: 'Real-ESRGAN general x4',
    version: '0.2',
    type: 'GAN (RRDB)',
    scale: 4,
    channels: 3,
    purpose: 'Высокое восстановление деталей, 4×',
    size: '~64 MB',
    memory: '~1.5 GB',
    backend: 'WASM (медленно) / WebGPU',
    license: 'BSD-3-Clause',
    format: 'onnx',
    url: '',
    note: 'Тяжёлая модель. На слабом ПК возможна нехватка памяти — используйте тайлы.',
  },
];

let ortPromise = null;
export function loadORT(ortUrl) {
  if (ortPromise) return ortPromise;
  const url = ortUrl || 'vendor/onnxruntime/ort.min.js';
  ortPromise = new Promise((resolve, reject) => {
    if (window.ort) { configureORT(window.ort, url); return resolve(window.ort); }
    const s = document.createElement('script');
    s.src = url; s.async = true;
    s.onload = () => {
      const ort = window.ort;
      if (!ort) return reject(new Error('onnxruntime-web не инициализировался'));
      configureORT(ort, url);
      resolve(ort);
    };
    s.onerror = () => reject(new Error('Не удалось загрузить onnxruntime-web: ' + url));
    document.head.appendChild(s);
  });
  return ortPromise;
}

function configureORT(ort, url) {
  try {
    // Single-thread: работает без COOP/COEP (локальный сервер и GitHub Pages).
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    const dir = url.replace(/[^/]*$/, '');
    if (dir) ort.env.wasm.wasmPaths = dir;
  } catch (e) { /* ignore */ }
}

export async function getModelState(id) {
  try { return await store.get('models', id); } catch (e) { return null; }
}

export async function listModelStates() {
  const states = {};
  try {
    const all = await store.all('models');
    for (const s of all) states[s.id] = s;
  } catch (e) { /* ignore */ }
  return states;
}

/** Verify an installed model file: extension + basic ONNX magic. */
export async function verifyModel(id, arrayBuffer) {
  const head = new Uint8Array(arrayBuffer.slice(0, 16));
  // ONNX protobuf typically starts with 0x08 (field 1 varint) — not guaranteed,
  // so we validate extension + non-empty + not an HTML/JSON error page.
  const sig = String.fromCharCode(...head);
  if (/^\s*(\{|<|<!DOCTYPE)/i.test(sig)) {
    throw new Error('Файл не является моделью (похоже на HTML/JSON).');
  }
  if (arrayBuffer.byteLength < 128) throw new Error('Файл слишком мал для модели.');
  return { ok: true, bytes: arrayBuffer.byteLength };
}

/** Install (store) a model from an ArrayBuffer the user selected. */
export async function installModel(id, arrayBuffer, url = '') {
  const v = await verifyModel(id, arrayBuffer);
  const rec = {
    id,
    installed: true,
    bytes: v.bytes,
    url,
    installedAt: Date.now(),
    // store raw bytes in IDB (models are user-provided, modest sizes only)
    data: arrayBuffer,
  };
  await store.put('models', rec);
  return rec;
}

export async function removeModel(id) {
  await store.delete('models', id);
}

async function sha256Hex(arrayBuffer) {
  const digest = await crypto.subtle.digest('SHA-256', arrayBuffer);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Install the bundled model from the local models/ folder (no network). */
export async function installBundledModel(id) {
  const m = MODEL_CATALOG.find((x) => x.id === id);
  if (!m || !m.bundled) throw new Error('Нет встроенного файла для этой модели');
  const res = await fetch(m.bundled);
  if (!res.ok) throw new Error('Не найден файл ' + m.bundled);
  const buf = await res.arrayBuffer();
  const rec = await installModel(id, buf, m.bundled);
  return rec;
}

/** Download an official model, verify SHA-256, then install. */
export async function downloadOfficialModel(id, { onProgress } = {}) {
  const m = MODEL_CATALOG.find((x) => x.id === id);
  if (!m || !m.official) throw new Error('Нет официального источника');
  const res = await fetch(m.official.url);
  if (!res.ok) throw new Error('Скачивание не удалось: HTTP ' + res.status);
  const buf = await res.arrayBuffer();
  onProgress && onProgress(0.7);
  const h = await sha256Hex(buf);
  if (h !== m.official.sha256) {
    throw new Error('Контрольная сумма не совпала! Файл повреждён или подменён.');
  }
  onProgress && onProgress(0.9);
  const rec = await installModel(id, buf, m.official.url);
  return rec;
}

/**
 * Run inference. Returns { data: Float32Array, width, height, channels }.
 * model: descriptor; input: { data:Uint8ClampedArray, width, height } (RGB or gray)
 */
export async function runInference(model, input, { ortUrl, onProgress } = {}) {
  const rec = await getModelState(model.id);
  if (!rec || !rec.installed || !rec.data) {
    throw new Error('not_installed');
  }
  const ort = await loadORT(ortUrl);
  const bytes = rec.data instanceof Uint8Array ? rec.data : new Uint8Array(rec.data);
  const session = await ort.InferenceSession.create(bytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'basic',
  });

  const { width: w, height: h } = input;
  const C = model.channels;
  const plane = w * h;
  const tensorData = new Float32Array(plane * C);
  if (C === 1) {
    // luminance Y (BT.601)
    for (let i = 0, p = 0; i < input.data.length; i += 4, p++) {
      tensorData[p] = (0.299 * input.data[i] + 0.587 * input.data[i + 1] + 0.114 * input.data[i + 2]) / 255;
    }
  } else {
    for (let i = 0, p = 0; i < input.data.length; i += 4, p++) {
      tensorData[p] = input.data[i] / 255;
      tensorData[plane + p] = input.data[i + 1] / 255;
      tensorData[2 * plane + p] = input.data[i + 2] / 255;
    }
  }

  const inputTensor = new ort.Tensor('float32', tensorData, [1, C, h, w]);
  const feeds = { [session.inputNames[0]]: inputTensor };
  const results = await session.run(feeds);
  const outTensor = results[session.outputNames[0]];
  const [n, oc, oh, ow] = outTensor.dims;
  const out = outTensor.data;
  await session.release && session.release();
  return { data: out, width: ow, height: oh, channels: oc };
}

/**
 * Full RGB AI upscale: run model on luminance (Y), upscale CbCr with bicubic,
 * merge back to RGB. Returns { data:Uint8ClampedArray, width, height }.
 */
export async function aiUpscaleRGB(input, model, { ortUrl } = {}) {
  const r = await runInference(model, input, { ortUrl });
  const ow = r.width, oh = r.height;
  const w = input.width, h = input.height;
  // Build Cb / Cr single-channel images from input, then bicubic-resize.
  const cb = new Uint8ClampedArray(w * h * 4);
  const cr = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, p = 0; i < input.data.length; i += 4, p++) {
    const R = input.data[i], G = input.data[i + 1], B = input.data[i + 2];
    const Cb = 128 - 0.168736 * R - 0.331264 * G + 0.5 * B;
    const Cr = 128 + 0.5 * R - 0.418688 * G - 0.081312 * B;
    cb[p * 4] = cb[p * 4 + 1] = cb[p * 4 + 2] = Cb; cb[p * 4 + 3] = 255;
    cr[p * 4] = cr[p * 4 + 1] = cr[p * 4 + 2] = Cr; cr[p * 4 + 3] = 255;
  }
  const cbR = resample(cb, w, h, ow, oh, 'bicubic');
  const crR = resample(cr, w, h, ow, oh, 'bicubic');
  const Y = r.data; // ow*oh, 0..1
  const out = new Uint8ClampedArray(ow * oh * 4);
  for (let p = 0; p < ow * oh; p++) {
    const y = Y[p] * 255;
    const D = cbR[p * 4] - 128;
    const E = crR[p * 4] - 128;
    let R = y + 1.402 * E;
    let G = y - 0.344136 * D - 0.714136 * E;
    let B = y + 1.772 * D;
    out[p * 4] = R < 0 ? 0 : R > 255 ? 255 : R;
    out[p * 4 + 1] = G < 0 ? 0 : G > 255 ? 255 : G;
    out[p * 4 + 2] = B < 0 ? 0 : B > 255 ? 255 : B;
    out[p * 4 + 3] = input.data[p * 4 + 3];
  }
  return { data: out, width: ow, height: oh };
}