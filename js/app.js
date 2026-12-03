// PixelForge Studio — app bootstrap
import { initBackends } from './engines/backend-manager.js';
import { settings } from './store/settings.js';
import { buildSidebar, setEngineChip, topbarLabels } from './components/sidebar.js';
import { registerRoute, initRouter } from './router.js';
import { renderDashboard } from './components/dashboard.js';
import { renderImageEditor } from './components/image-editor.js';
import { renderVideoEditor } from './components/video-editor.js';
import { renderAIModels } from './components/ai-models.js';
import { renderBatch } from './components/batch.js';
import { renderHistory } from './components/history.js';
import { renderSettings } from './components/settings.js';
import { enablePasteImages } from './utils/files.js';
import { appState } from './state.js';
import { navigate } from './router.js';
import { notify } from './utils/notify.js';

registerRoute('dashboard', renderDashboard);
registerRoute('image', renderImageEditor);
registerRoute('video', renderVideoEditor);
registerRoute('ai-models', renderAIModels);
registerRoute('batch', renderBatch);
registerRoute('history', renderHistory);
registerRoute('settings', renderSettings);

async function boot() {
  buildSidebar();

  // Render initial route synchronously (so content exists at first paint).
  initRouter();

  // Settings + capabilities (async, non-blocking for first paint)
  try {
    await settings.load();
    const info = await initBackends();
    applyChrome(info);
    setEngineChip(`Готов · ${info.backend}`, 'ready');
  } catch (e) {
    setEngineChip('Ошибка инициализации', 'warn');
    notify.error('Ошибка запуска: ' + e.message);
  }

  // Paste images from clipboard -> open in image editor
  enablePasteImages((files) => {
    if (files[0]) { appState.set({ _pendingImage: files[0] }); navigate('image'); setTimeout(() => window.dispatchEvent(new CustomEvent('pf:clip-image', { detail: files[0] })), 60); }
  });

  // Mobile menu toggle
  const menuBtn = document.getElementById('menuBtn');
  if (menuBtn) menuBtn.addEventListener('click', () => document.getElementById('sidebar').classList.toggle('open'));

  // Prevent accidental file drop navigation
  ['dragover', 'drop'].forEach((ev) => window.addEventListener(ev, (e) => { if (!e.target.closest('.dropzone')) e.preventDefault(); }));

  // Confirm on close (optional)
  if (settings.get('general.confirmOnClose')) {
    window.addEventListener('beforeunload', (e) => {
      if (appState.state.processing) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  // expose for debugging
  window.PF = { appState, settings };

  // self-test
  if (location.search.includes('selftest')) {
    const { runSelfTest } = await import('./utils/selftest.js');
    setTimeout(() => runSelfTest(), 400);
  }
}

function applyChrome(info) {
  const t = topbarLabels();
  t.gpu.textContent = 'GPU: ' + info.gpu;
  t.gpu.className = 'status-pill ' + (info.gpu !== 'CPU' ? 'on' : '');
  t.backend.textContent = 'Backend: ' + (info.webgpu ? 'WebGPU' : info.webgl2 ? 'WebGL2' : 'CPU');
}

boot();