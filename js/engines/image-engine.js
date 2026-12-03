// Image engine — manages the processing worker (OffscreenCanvas) with a
// main-thread fallback. Single worker (low-end friendly). Cancellation = terminate.
import { processImage } from '../processing/pipeline.js';
import { caps } from '../utils/capabilities.js';

const WORKER_URL = new URL('../workers/image-worker.js', import.meta.url);

let worker = null;
let jobId = 0;
let pending = null;

function ensureWorker() {
  if (worker) return worker;
  if (!caps.workers || !caps.offscreen) return null;
  try {
    worker = new Worker(WORKER_URL, { type: 'module' });
    worker.onmessage = (e) => handleMessage(e.data);
    worker.onerror = (e) => {
      if (pending) { pending.reject(new Error('worker_error:' + (e.message || 'unknown'))); pending = null; }
      terminateWorker();
    };
  } catch (e) {
    worker = null;
  }
  return worker;
}

function handleMessage(msg) {
  if (!pending) return;
  if (msg.type === 'progress') { pending.onProgress && pending.onProgress(msg.progress); }
  else if (msg.type === 'done') {
    const p = pending; pending = null;
    p.resolve({ bitmap: msg.bitmap, width: msg.width, height: msg.height });
  } else if (msg.type === 'cancelled') {
    const p = pending; pending = null;
    p.reject(new Error('cancelled'));
  } else if (msg.type === 'error') {
    const p = pending; pending = null;
    if (/output_too_large/.test(msg.message)) {
      const mp = msg.message.split(':')[1];
      p.reject(new Error(`output_too_large:${mp}`));
    } else p.reject(new Error(msg.message));
  }
}

export function terminateWorker() {
  if (worker) { worker.terminate(); worker = null; }
}

/** Process an ImageBitmap. Returns {bitmap,width,height}. */
export function processBitmap(bitmap, params, { tileSize = 256, onProgress, signal } = {}) {
  const w = ensureWorker();
  if (signal && signal.aborted) return Promise.reject(new Error('cancelled'));

  // Worker path
  if (w) {
    return new Promise((resolve, reject) => {
      const id = ++jobId;
      pending = { id, resolve, reject, onProgress };
      const abort = () => { if (pending && pending.id === id) { terminateWorker(); } };
      if (signal) signal.addEventListener('abort', abort, { once: true });
      w.postMessage({ type: 'process', bitmap, params, tileSize });
    });
  }

  // Main-thread fallback (no worker / no OffscreenCanvas)
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    // cooperative: process in a microtask; cancellation only between stages
    setTimeout(async () => {
      try {
        const out = processImage({ data: img.data, width: img.width, height: img.height }, params, {
          tileSize, onProgress,
          shouldCancel: () => signal && signal.aborted,
        });
        const oc = document.createElement('canvas');
        oc.width = out.width; oc.height = out.height;
        oc.getContext('2d').putImageData(new ImageData(out.data, out.width, out.height), 0, 0);
        const bmp = await createImageBitmap(oc);
        resolve({ bitmap: bmp, width: out.width, height: out.height });
      } catch (e) { reject(e); }
    }, 0);
  });
}

export function cancelProcessing() {
  if (pending) { terminateWorker(); }
}