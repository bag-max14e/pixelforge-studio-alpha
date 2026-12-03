import { el, icon } from '../utils/dom.js';
import { notify } from '../utils/notify.js';
import { appState } from '../state.js';
import { settings } from '../store/settings.js';
import { history } from '../store/history.js';
import { processBitmap } from '../engines/image-engine.js';
import { exportCanvas, bitmapToCanvas } from '../engines/export-engine.js';
import { fileToBitmap, openFilePicker, isImage, IMAGE_ACCEPT } from '../utils/files.js';
import { defaultParams, PRESETS, applyPreset } from '../presets.js';
import { formatBytes, baseName } from '../utils/format.js';
import { topbarLabels } from './sidebar.js';

export function renderBatch(view) {
  const t = topbarLabels(); t.mode.textContent = 'Batch Processing'; t.file.textContent = '';
  const state = { items: [], running: false, paused: false, preset: 'photo', scale: 2, format: 'image/png', quality: 92, controller: null };

  const inner = el('div', { class: 'view__inner' });
  inner.appendChild(el('div', { class: 'page-head' }, [
    el('div', {}, [el('h1', { text: 'Batch Processing' }), el('p', { text: 'Очередь изображений с общими настройками. Обработка по одному файлу — бережно к памяти.' })]),
    el('div', { class: 'page-head__actions' }, [
      el('button', { class: 'btn', id: 'addBtn', onclick: addFiles }, [icon('plus'), 'Добавить']),
      el('button', { class: 'btn', id: 'clearBtn', onclick: clearAll }, [icon('trash'), 'Очистить']),
      el('button', { class: 'btn btn--primary', id: 'startBtn', onclick: startAll }, [icon('play'), 'Начать всё']),
      el('button', { class: 'btn', id: 'pauseBtn', onclick: togglePause }, [icon('pause'), 'Пауза']),
      el('button', { class: 'btn', id: 'retryBtn', onclick: retryFailed }, [icon('refresh'), 'Повторить сбои']),
    ]),
  ]));

  // global settings bar
  const presetSel = el('select', { class: 'select', onchange: (e) => { state.preset = e.target.value; } },
    PRESETS.map((p) => el('option', { value: p.id, selected: p.id === state.preset ? 'selected' : false }, p.name)));
  const scaleSel = el('select', { class: 'select', onchange: (e) => state.scale = parseFloat(e.target.value) },
    [1, 2, 3, 4].map((s) => el('option', { value: s, selected: s === state.scale ? 'selected' : false }, `${s}×`)));
  const fmtSel = el('select', { class: 'select', onchange: (e) => state.format = e.target.value },
    [['image/png', 'PNG'], ['image/jpeg', 'JPEG'], ['image/webp', 'WEBP']].map(([v, l]) => el('option', { value: v, selected: v === state.format ? 'selected' : false }, l)));

  inner.appendChild(el('div', { class: 'card', style: { marginBottom: '16px' } }, [
    el('div', { class: 'row gap-16', style: { flexWrap: 'wrap' } }, [
      el('div', { class: 'field', style: { marginBottom: '0', minWidth: '160px' } }, [el('div', { class: 'field__label', text: 'Пресет' }), presetSel]),
      el('div', { class: 'field', style: { marginBottom: '0', minWidth: '120px' } }, [el('div', { class: 'field__label', text: 'Масштаб' }), scaleSel]),
      el('div', { class: 'field', style: { marginBottom: '0', minWidth: '120px' } }, [el('div', { class: 'field__label', text: 'Формат' }), fmtSel]),
    ]),
  ]));

  const queue = el('div', { class: 'list', id: 'queue' });
  inner.appendChild(queue);
  view.innerHTML = ''; view.appendChild(inner);

  async function addFiles() {
    const files = await openFilePicker({ accept: IMAGE_ACCEPT, multiple: true });
    for (const f of files) if (isImage(f)) addItem(f);
  }
  function addItem(file) {
    const item = { id: Math.random().toString(36).slice(2), file, status: 'pending', progress: 0, thumb: null, error: null };
    state.items.push(item);
    render();
    // thumb
    fileToBitmap(file).then((bmp) => {
      const c = document.createElement('canvas'); const s = 96 / Math.max(bmp.width, bmp.height);
      c.width = Math.max(1, bmp.width * s); c.height = Math.max(1, bmp.height * s);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      item.thumb = c.toDataURL(); item.w = bmp.width; item.h = bmp.height;
      if (bmp.close) bmp.close();
      render();
    }).catch(() => {});
  }
  function clearAll() { if (state.running) return notify.warn('Сначала остановите обработку'); state.items = []; render(); }
  function togglePause() { state.paused = !state.paused; notify.info(state.paused ? 'Пауза' : 'Продолжить'); }
  function retryFailed() { state.items.forEach((i) => { if (i.status === 'error') { i.status = 'pending'; i.progress = 0; } }); render(); }

  async function startAll() {
    if (state.running) return;
    state.running = true; state.paused = false; state.controller = new AbortController();
    const params = applyPreset({ ...defaultParams(), scale: state.scale, targetWidth: 0, targetHeight: 0 }, state.preset);
    for (const item of state.items) {
      if (state.controller.signal.aborted) break;
      while (state.paused && !state.controller.signal.aborted) await new Promise((r) => setTimeout(r, 200));
      if (item.status === 'done') continue;
      await processItem(item, params);
    }
    state.running = false;
    notify.success('Пакетная обработка завершена');
  }

  async function processItem(item, params) {
    item.status = 'processing'; item.progress = 0; render();
    const t0 = performance.now();
    try {
      const bmp = await fileToBitmap(item.file);
      const res = await processBitmap(bmp, params, {
        tileSize: settings.get('performance.tileSize') || 256,
        onProgress: (f) => { item.progress = f; render(); },
        signal: state.controller.signal,
      });
      const canvas = bitmapToCanvas(res.bitmap);
      await exportCanvas(canvas, { format: state.format, quality: state.quality / 100, filename: baseName(item.file.name) + '_upscaled' });
      item.status = 'done'; item.progress = 1; item.out = `${res.width}×${res.height}`;
      if (res.bitmap.close) res.bitmap.close();
      history.add({ kind: 'image', name: item.file.name, outName: baseName(item.file.name) + '_upscaled', from: `${item.w}×${item.h}`, to: item.out, preset: state.preset, ms: performance.now() - t0, batch: true });
    } catch (e) {
      if (e.message === 'cancelled') { item.status = 'pending'; }
      else { item.status = 'error'; item.error = e.message; }
    }
    render();
  }

  function render() {
    queue.innerHTML = '';
    if (!state.items.length) {
      queue.appendChild(el('div', { class: 'empty' }, [
        el('div', { class: 'empty__icon' }, [icon('batch')]),
        el('h3', { text: 'Очередь пуста' }),
        el('p', { text: 'Добавьте изображения кнопкой «Добавить».' }),
        el('button', { class: 'btn btn--primary', onclick: addFiles }, [icon('plus'), 'Добавить файлы']),
      ]));
      return;
    }
    for (const item of state.items) queue.appendChild(queueItem(item));
  }

  function queueItem(item) {
    const thumb = item.thumb ? el('img', { class: 'queue-item__thumb', src: item.thumb }) : el('div', { class: 'queue-item__thumb skeleton' });
    const statusBadge = {
      pending: ['badge--muted', 'в очереди'], processing: ['badge--amber', 'обработка'],
      done: ['badge--green', 'готово'], error: ['badge--red', 'ошибка'],
    }[item.status];
    return el('div', { class: `queue-item status-${item.status}` }, [
      thumb,
      el('div', { class: 'row-item__main' }, [
        el('div', { class: 'row-item__title', text: item.file.name }),
        el('div', { class: 'row-item__sub', text: item.status === 'done' ? `${item.w}×${item.h} → ${item.out}` : item.status === 'error' ? item.error : `${item.w || '?'}×${item.h || '?'} · ${formatBytes(item.file.size)}` }),
        item.status === 'processing' ? el('div', { class: 'progress', style: { marginTop: '6px' } }, [el('div', { class: 'progress__bar', style: { width: (item.progress * 100) + '%' } })]) : null,
      ]),
      el('span', { class: `badge ${statusBadge[0]}`, text: statusBadge[1] }),
      el('button', { class: 'icon-btn', 'data-tip': 'Убрать', onclick: () => { if (item.status === 'processing') return; state.items = state.items.filter((i) => i !== item); render(); } }, [icon('x')]),
    ]);
  }

  render();
  return { cleanup: () => { if (state.controller) state.controller.abort(); } };
}