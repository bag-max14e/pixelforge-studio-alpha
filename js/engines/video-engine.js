// Video engine — import, inspect, frame process, export with audio.
// FAST GPU path: high-quality Canvas2D scaling + ctx.filter (color) per frame,
// instead of heavy JS resampling. Keeps realtime smooth on weak CPUs (no slideshow).
// Audio preserved via WebAudio MediaStreamDestination. Works in Firefox.
import { processImage } from '../processing/pipeline.js';

export const VIDEO_TARGETS = [
  { label: 'Исходное', h: 0 },
  { label: '480p', h: 480 },
  { label: '720p', h: 720 },
  { label: '1080p', h: 1080 },
  { label: '1440p', h: 1440 },
  { label: '2160p / 4K', h: 2160 },
];

// scaleFilter: <1 => fast (no per-frame JS filters). 1 => GPU color only. 2 => + light sharpen.
export const QUALITY_PRESETS = {
  fast:     { label: 'FAST', scaleFilter: 0.5, color: false, sharpen: false },
  balanced: { label: 'BALANCED', scaleFilter: 1, color: true, sharpen: false },
  ultra:    { label: 'ULTRA QUALITY', scaleFilter: 2, color: true, sharpen: true },
};

export function loadVideo(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = false;
    video.playsInline = true;
    video.src = url;
    video.onloadedmetadata = () => resolve({
      video, url, file,
      width: video.videoWidth, height: video.videoHeight,
      duration: video.duration, name: file.name, size: file.size,
    });
    video.onerror = () => reject(new Error('Не удалось декодировать видео (кодек не поддерживается)'));
  });
}

export function hasAudio(video) {
  if ('mozHasAudio' in video) return video.mozHasAudio;
  if ('webkitAudioDecodedByteCount' in video) return video.webkitAudioDecodedByteCount > 0;
  return true;
}

export async function estimateFPS(video) {
  if (!video.requestVideoFrameCallback) return 30;
  return new Promise((resolve) => {
    let frames = 0, start = 0, done = false;
    const cb = (_, meta) => {
      if (!start) start = meta.mediaTime;
      frames++;
      if (meta.mediaTime - start > 0.6 || frames > 40) {
        done = true; const span = meta.mediaTime - start;
        resolve(span > 0 ? Math.max(1, Math.round((frames - 1) / span)) : 30); return;
      }
      if (!done) video.requestVideoFrameCallback(cb);
    };
    video.requestVideoFrameCallback(cb);
    setTimeout(() => { if (!done) { done = true; resolve(30); } }, 1200);
  });
}

function pickMime() {
  const cands = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  for (const m of cands) if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}

function targetDims(w, h, targetH, scale) {
  if (targetH && targetH > 0) {
    const nh = targetH, nw = Math.round((w / h) * nh / 2) * 2;
    return { width: nw, height: nh };
  }
  return { width: Math.round(w * scale / 2) * 2, height: Math.round(h * scale / 2) * 2 };
}

// Build a fast GPU color filter string from params (Canvas2D ctx.filter).
function colorFilter(p) {
  const parts = [];
  const bright = 1 + (p.brightness || 0) / 100 + (p.exposure || 0) / 200;
  if (bright !== 1) parts.push(`brightness(${bright.toFixed(3)})`);
  const contrast = 1 + (p.contrast || 0) / 100;
  if (contrast !== 1) parts.push(`contrast(${contrast.toFixed(3)})`);
  const sat = 1 + (p.saturation || 0) / 100;
  if (sat !== 1) parts.push(`saturate(${sat.toFixed(3)})`);
  return parts.length ? parts.join(' ') : 'none';
}

/**
 * Process + export video in realtime (fast GPU path).
 * opts: { params, targetHeight, fps, mode, mimeType, videoBitsPerSecond,
 *         onProgress(frac), shouldCancel(), signal }
 */
export async function processVideo(info, opts) {
  const { video } = info;
  const preset = QUALITY_PRESETS[opts.mode] || QUALITY_PRESETS.balanced;
  const { width, height } = targetDims(info.width, info.height, opts.targetHeight, opts.params.scale || 1);
  const fps = opts.fps || 30;

  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const stream = canvas.captureStream(fps);

  // Audio graph (preserve original audio, no local playback).
  let audioCtx = null;
  const audioPresent = hasAudio(video);
  if (audioPresent) {
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const src = audioCtx.createMediaElementSource(video);
      const dest = audioCtx.createMediaStreamDestination();
      src.connect(dest);
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      await audioCtx.resume();
    } catch (e) { audioCtx = null; }
  }

  const mime = opts.mimeType || pickMime();
  if (!mime) throw new Error('no_recorder');
  const recorder = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: opts.videoBitsPerSecond || 8_000_000,
  });
  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const finished = new Promise((resolve) => { recorder.onstop = () => resolve(new Blob(chunks, { type: mime.split(';')[0] })); });

  video.pause();
  try { video.currentTime = 0; } catch (e) {}
  await new Promise((r) => { video.onseeked = r; try { video.currentTime = 0; } catch (e) { r(); } });

  const params = opts.params;
  const useColor = preset.color && opts.applyFilters !== false;
  const filterStr = useColor ? colorFilter(params) : 'none';

  let cancelled = false;
  const cancelFn = () => { cancelled = true; try { video.pause(); } catch (e) {} if (recorder.state !== 'inactive') recorder.stop(); };
  if (opts.signal) opts.signal.addEventListener('abort', cancelFn, { once: true });

  recorder.start(200);
  try { await video.play(); } catch (e) { /* gesture ok from click */ }

  const startedAt = performance.now();
  await new Promise((resolve) => {
    const draw = () => {
      if (cancelled) { resolve(); return; }
      if (video.ended || video.currentTime >= info.duration - 0.02) {
        renderFrame();
        if (recorder.state !== 'inactive') recorder.stop();
        video.pause();
        resolve();
        return;
      }
      renderFrame();
      const frac = Math.min(1, video.currentTime / info.duration);
      opts.onProgress && opts.onProgress(frac);
      requestAnimationFrame(draw);
    };
    const renderFrame = () => {
      ctx.filter = filterStr;
      ctx.drawImage(video, 0, 0, width, height);
      // ULTRA: light sharpen via a cheap high-contrast overlay pass.
      if (preset.sharpen && useColor) {
        ctx.filter = 'none';
        ctx.globalAlpha = 0.12;
        ctx.globalCompositeOperation = 'overlay';
        ctx.drawImage(canvas, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    };
    draw();
  });

  const blob = await finished;
  if (audioCtx) { try { await audioCtx.close(); } catch (e) {} }
  stream.getTracks().forEach((t) => t.stop());
  if (cancelled) throw new Error('cancelled');
  return { blob, mimeType: mime, width, height, hasAudio: audioPresent, duration: (performance.now() - startedAt) / 1000 };
}