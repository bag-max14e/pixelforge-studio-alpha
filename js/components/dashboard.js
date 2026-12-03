import { el, icon } from '../utils/dom.js';
import { navigate } from '../router.js';
import { wireDropzone, isImage, isVideo, IMAGE_ACCEPT } from '../utils/files.js';
import { appState } from '../state.js';
import { history } from '../store/history.js';
import { getBackendInfo } from '../engines/backend-manager.js';
import { listModelStates } from '../engines/ai-engine.js';
import { MODEL_CATALOG } from '../engines/ai-engine.js';
import { formatBytes, formatDate } from '../utils/format.js';
import { notify } from '../utils/notify.js';
import { topbarLabels } from './sidebar.js';

export async function renderDashboard(view) {
  const t = topbarLabels();
  t.mode.textContent = 'Dashboard'; t.file.textContent = '';

  const inner = el('div', { class: 'view__inner' });
  inner.appendChild(el('div', { class: 'page-head' }, [
    el('div', {}, [el('h1', { text: 'PixelForge Studio' }), el('p', { text: 'Bring Every Pixel Back to Life. Локальная обработка фото и видео.' })]),
  ]));

  // Hero dropzone
  const dz = el('div', { class: 'dropzone', style: { marginBottom: '22px' } }, [
    el('div', { class: 'dropzone__icon' }, [icon('upload')]),
    el('h2', { text: 'Перетащите файлы сюда' }),
    el('p', { text: 'Изображения или видео — обработка полностью на вашем компьютере, без облака.' }),
    el('div', { class: 'dropzone__hint' }, [
      el('button', { class: 'btn btn--primary', onclick: (e) => { e.stopPropagation(); navigate('image'); } }, [icon('image'), 'Фото']),
      el('button', { class: 'btn', onclick: (e) => { e.stopPropagation(); navigate('video'); } }, [icon('video'), 'Видео']),
    ]),
    el('div', { class: 'dropzone__hint' }, [el('span', { class: 'kbd', text: 'Ctrl' }), el('span', { class: 'muted', style: { fontSize: '12px' }, text: '+' }), el('span', { class: 'kbd', text: 'V' }), el('span', { class: 'muted', style: { fontSize: '12px' }, text: 'вставить изображение' })]),
  ]);
  wireDropzone(dz, { accept: IMAGE_ACCEPT, multiple: true, onFiles: (files) => {
    const firstImg = files.find(isImage);
    const firstVid = files.find(isVideo);
    if (firstImg) { appState.set({ _pendingImage: firstImg }); navigate('image'); }
    else if (firstVid) { appState.set({ _pendingVideo: firstVid }); navigate('video'); }
    else notify.warn('Неподдерживаемый тип файла');
  }});
  inner.appendChild(dz);

  // Mode cards
  inner.appendChild(el('div', { class: 'mode-grid', style: { marginBottom: '22px' } }, [
    modeCard('image', 'Image Upscaler', 'Увеличение, восстановление, коррекция. Реальные алгоритмы Lanczos/Bicubic + AI.', 'image'),
    modeCard('video', 'Video Upscaler', 'Покадровая обработка, апскейл до 4K, сохранение звука и синхронизации.', 'video'),
  ]));

  // Paint shell immediately (before async data) for fast first paint.
  view.innerHTML = '';
  view.appendChild(inner);

  // Stats row
  const info = getBackendInfo();
  const hist = await history.all();
  const states = await listModelStates();
  const installed = MODEL_CATALOG.filter((m) => states[m.id]?.installed).length;

  const stats = el('div', { class: 'stat-grid', style: { marginBottom: '22px' } }, [
    statTile('Движок', info.backend, info.lowEnd ? 'низкое железо' : 'высокая произв.', 'cpu'),
    statTile('GPU', info.gpu, info.webgpu ? 'WebGPU' : info.webgl2 ? 'WebGL2' : 'CPU', 'cpu'),
    statTile('Ядра / RAM', `${info.cores} / ${info.memory ? info.memory + 'GB' : '—'}`, 'локальные ресурсы', 'cpu'),
    statTile('AI модели', `${installed}/${MODEL_CATALOG.length}`, 'установлено', 'spark'),
    statTile('В истории', String(hist.length), 'задач обработки', 'history'),
  ]);
  inner.appendChild(stats);

  // Recent + queue
  const cols = el('div', { style: { display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '16px' } });
  cols.appendChild(recentCard(hist));
  cols.appendChild(engineCard(info, states));
  inner.appendChild(cols);
}

function modeCard(route, title, desc, ic) {
  return el('div', { class: 'mode-card', onclick: () => navigate(route) }, [
    el('div', { class: 'mode-card__glow' }),
    el('div', { class: 'mode-card__icon' }, [icon(ic)]),
    el('h3', { text: title }),
    el('p', { text: desc }),
    el('div', { class: 'mode-card__go' }, ['Открыть', icon('chevron')]),
  ]);
}
function statTile(label, value, sub, ic) {
  return el('div', { class: 'stat' }, [
    el('div', { class: 'stat__label', text: label }),
    el('div', { class: 'stat__value sm', text: value }),
    el('div', { class: 'stat__sub', text: sub }),
  ]);
}
function recentCard(hist) {
  const body = hist.length ? el('div', { class: 'list' }, hist.slice(0, 5).map((h) =>
    el('div', { class: 'row-item' }, [
      el('div', { class: 'row-item__thumb center' }, [icon(h.kind === 'video' ? 'video' : 'image')]),
      el('div', { class: 'row-item__main' }, [
        el('div', { class: 'row-item__title', text: h.name }),
        el('div', { class: 'row-item__sub', text: `${h.from} → ${h.to} · ${formatDate(h.ts)}` }),
      ]),
      el('span', { class: 'badge badge--green', text: h.ms ? (h.ms / 1000).toFixed(1) + 'с' : '✓' }),
    ]))) : el('div', { class: 'empty' }, [
      el('div', { class: 'empty__icon' }, [icon('history')]),
      el('h3', { text: 'Пока пусто' }),
      el('p', { text: 'Здесь появится история обработки.' }),
    ]);
  return el('div', { class: 'card' }, [
    el('div', { class: 'card__head' }, [el('span', { class: 'icon' }, [icon('history')]), el('h3', { text: 'Последние обработки' })]),
    body,
  ]);
}
function engineCard(info, states) {
  return el('div', { class: 'card' }, [
    el('div', { class: 'card__head' }, [el('span', { class: 'icon' }, [icon('cpu')]), el('h3', { text: 'Состояние движка' })]),
    el('div', { class: 'kv-list' }, [
      ...[['Backend', info.backend], ['WebGPU', info.webgpu ? 'да' : 'нет'], ['WebGL2', info.webgl2 ? 'да' : 'нет'],
        ['WebCodecs', info.webcodecs ? 'да' : 'нет'], ['Workers', info.workers ? 'да' : 'нет'], ['OffscreenCanvas', info.offscreen ? 'да' : 'нет'],
        ['Режим', info.lowEnd ? 'Low-End (сбаланс.)' : 'Quality']].map(([k, v]) => el('div', { class: 'kv' }, [el('span', { text: k }), el('span', { text: v })])),
    ]),
    el('button', { class: 'btn btn--ghost btn--block btn--sm', style: { marginTop: '12px' }, onclick: () => navigate('ai-models') }, [icon('spark'), 'Менеджер AI-моделей']),
  ]);
}