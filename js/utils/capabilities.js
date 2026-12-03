// Browser capability & hardware detection. Honest about what's available.
export const caps = {
  webgpu: false,
  webgl2: false,
  webgl: false,
  offscreen: typeof OffscreenCanvas !== 'undefined',
  workers: typeof Worker !== 'undefined',
  wasm: typeof WebAssembly !== 'undefined',
  webcodecs: typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined',
  imageBitmap: typeof createImageBitmap !== 'undefined',
  indexeddb: typeof indexedDB !== 'undefined',
  supportedImageTypes: [],
  supportedVideoTypes: [],
  videoCodecs: {},
  hardwareConcurrency: navigator.hardwareConcurrency || 2,
  deviceMemory: navigator.deviceMemory || null,
  isLowEnd: true,
};

function detectImageTypes() {
  const types = ['image/png', 'image/jpeg', 'image/webp', 'image/avif', 'image/bmp', 'image/tiff'];
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const ctx = c.getContext('2d');
  caps.supportedImageTypes = types.filter((t) => {
    // canvas.toDataURL returns image/png if type unsupported
    const out = c.toDataURL(t);
    return out.startsWith(`data:${t}`);
  });
}

function detectVideoTypes() {
  const v = document.createElement('video');
  const candidates = {
    'video/mp4': ['avc1.42E01E', 'mp4v.20.8'],
    'video/webm': ['vp8', 'vp9', 'av01.0.04M.08'],
    'video/quicktime': ['avc1.42E01E'],
    'video/x-matroska': ['vp8'],
  };
  caps.supportedVideoTypes = Object.entries(candidates).filter(([mime, codecs]) =>
    codecs.some((c) => v.canPlayType(`${mime}; codecs="${c}"`) !== '')
  ).map(([mime]) => mime);
}

async function detectWebGPU() {
  if (!navigator.gpu) return false;
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (adapter) {
      caps._gpuAdapterInfo = adapter.info || (adapter.requestAdapterInfo ? await adapter.requestAdapterInfo() : null);
      return true;
    }
  } catch (e) { /* ignore */ }
  return false;
}

function detectWebGL() {
  try {
    const c = document.createElement('canvas');
    caps.webgl2 = !!c.getContext('webgl2');
    caps.webgl = caps.webgl2 || !!c.getContext('webgl');
    if (caps.webgl2) {
      const gl = c.getContext('webgl2');
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) caps._gpuRenderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
    }
  } catch (e) { /* ignore */ }
}

export async function detectCapabilities() {
  detectImageTypes();
  detectVideoTypes();
  detectWebGL();
  caps.webgpu = await detectWebGPU();

  // Low-end heuristic: <=4 cores or <=4GB memory
  const mem = caps.deviceMemory;
  caps.isLowEnd = caps.hardwareConcurrency <= 4 || (mem != null && mem <= 4);

  return caps;
}

export function gpuLabel() {
  if (caps.webgpu && caps._gpuAdapterInfo) {
    const i = caps._gpuAdapterInfo;
    return i.description || i.device || i.vendor || 'WebGPU';
  }
  if (caps._gpuRenderer) {
    // trim ANGLE noise
    return caps._gpuRenderer.replace(/ANGLE \(|\)/g, '').split(',')[0].trim();
  }
  return 'CPU';
}

export function backendLabel() {
  if (caps.webgpu) return 'WebGPU';
  if (caps.webgl2) return 'WebGL2';
  return 'CPU (Canvas2D)';
}