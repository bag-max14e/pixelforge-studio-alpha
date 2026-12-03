// Shared file helpers: picker, drag-drop wiring, image decoding to bitmap.
import { notify } from '../utils/notify.js';

export function openFilePicker({ accept, multiple = false }) {
  return new Promise((resolve) => {
    const input = document.getElementById('globalFileInput');
    input.accept = accept;
    input.multiple = multiple;
    input.value = '';
    const onChange = () => {
      input.removeEventListener('change', onChange);
      const files = Array.from(input.files || []);
      resolve(files);
    };
    input.addEventListener('change', onChange);
    input.click();
  });
}

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/avif,image/bmp,image/tiff,.tif,.tiff';
export const VIDEO_ACCEPT = 'video/mp4,video/webm,video/quicktime,video/x-matroska,.mov,.mkv';

/** Wire a dropzone element: click to open picker, drag-drop files. */
export function wireDropzone(node, { accept, multiple = true, onFiles }) {
  node.addEventListener('click', async (e) => {
    if (e.target.closest('button') && e.target !== node) {
      // allow inner buttons to act; still open if the zone itself clicked
    }
    const files = await openFilePicker({ accept, multiple });
    if (files.length) onFiles(files);
  });
  ['dragenter', 'dragover'].forEach((ev) =>
    node.addEventListener(ev, (e) => { e.preventDefault(); node.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) =>
    node.addEventListener(ev, (e) => { e.preventDefault(); node.classList.remove('drag'); }));
  node.addEventListener('drop', (e) => {
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length) onFiles(files);
  });
}

export function isImage(file) { return /^image\//.test(file.type) || /\.(png|jpe?g|webp|avif|bmp|tiff?)$/i.test(file.name); }
export function isVideo(file) { return /^video\//.test(file.type) || /\.(mp4|webm|mov|mkv|m4v)$/i.test(file.name); }

export async function fileToBitmap(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file); } catch (e) { /* fall through */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    return img;
  } finally { /* keep url alive by caller revoking */ }
}

export function fileToObjectURL(file) { return URL.createObjectURL(file); }

/** Global paste handler -> images from clipboard */
export function enablePasteImages(onFiles) {
  window.addEventListener('paste', (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const files = items.filter((i) => i.type.startsWith('image/')).map((i) => i.getAsFile()).filter(Boolean);
    if (files.length) { notify.info(`Вставлено изображений: ${files.length}`); onFiles(files); }
  });
}