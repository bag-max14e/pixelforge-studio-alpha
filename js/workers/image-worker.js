// Image processing worker (ES module). Runs the real pipeline off the main thread.
import { processImage } from '../processing/pipeline.js';

let current = null; // { cancelled }

self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === 'cancel') { if (current) current.cancelled = true; return; }
  if (msg.type !== 'process') return;

  const { bitmap, params, tileSize } = msg;
  const job = { cancelled: false };
  current = job;
  const shouldCancel = () => job.cancelled || msg._cancel;

  try {
    const w = bitmap.width, h = bitmap.height;
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    const imgData = ctx.getImageData(0, 0, w, h);
    bitmap.close && bitmap.close();

    const out = processImage(
      { data: imgData.data, width: w, height: h },
      params,
      {
        tileSize,
        shouldCancel,
        onProgress: (f) => self.postMessage({ type: 'progress', progress: f }),
      }
    );

    if (job.cancelled) { self.postMessage({ type: 'cancelled' }); return; }

    const outCanvas = new OffscreenCanvas(out.width, out.height);
    const octx = outCanvas.getContext('2d');
    const outImg = new ImageData(out.data, out.width, out.height);
    octx.putImageData(outImg, 0, 0);
    const resultBitmap = await createImageBitmap(outCanvas);

    self.postMessage(
      { type: 'done', bitmap: resultBitmap, width: out.width, height: out.height },
      [resultBitmap]
    );
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err && err.message || err) });
  } finally {
    if (current === job) current = null;
  }
};