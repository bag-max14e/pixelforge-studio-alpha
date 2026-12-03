import { el, icon, bindSlider } from '../utils/dom.js';
import { notify } from '../utils/notify.js';
import { settings } from '../store/settings.js';
import { history } from '../store/history.js';
import { loadVideo, estimateFPS, hasAudio, processVideo, VIDEO_TARGETS, QUALITY_PRESETS } from '../engines/video-engine.js';
import { openFilePicker, wireDropzone, isVideo, VIDEO_ACCEPT } from '../utils/files.js';
import { formatBytes, formatDuration, baseName, downloadBlob } from '../utils/format.js';
import { appState } from '../state.js';
import { topbarLabels } from './sidebar.js';

export async function renderVideoEditor(view) {
  const state = { info: null, fps: 30, targetH: 0, mode: 'balanced', applyFilters: true, signal: null, processing: false };

  const t = topbarLabels(); t.mode.textContent = 'Video Upscaler'; t.file.textContent = '';

  const inner = el('div', { class: 'view__inner', style: { padding: '0', maxWidth: 'none', height: '100%' } });
  const editor = el('div', { class: 'editor' });
  inner.appendChild(editor); view.innerHTML = ''; view.appendChild(inner);

  // Stage
  const stage = el('div', { class: 'stage' });
  stage.appendChild(el('div', { class: 'stage__checker' }));
  const video = el('video', { style: { maxWidth: '100%', maxHeight: '100%', display: 'none' } });
  stage.appendChild(video);
  const empty = el('div', { class: 'stage-empty' });
  const dz = el('div', { class: 'dropzone' }, [
    el('div', { class: 'dropzone__icon' }, [icon('upload')]),
    el('h2', { text: 'Перетащите видео' }),
    el('p', { text: 'MP4, WEBM, MOV, MKV — только реально поддерживаемые кодеки. Звук сохраняется.' }),
    el('button', { class: 'btn btn--primary', onclick: (e) => { e.stopPropagation(); pick(); } }, [icon('folder'), 'Выбрать видео']),
  ]);
  empty.appendChild(dz); stage.appendChild(empty);

  const overlay = el('div', { class: 'stage__overlay hidden' }, [
    el('div', { class: 'spinner' }),
    el('div', { class: 'muted', id: 'vidStatus', text: 'Обработка в реальном времени…' }),
    el('div', { class: 'progress', style: { width: '260px' } }, [el('div', { class: 'progress__bar', id: 'vidBar' })]),
    el('button', { class: 'btn btn--sm', onclick: () => state.signal && state.signal.abort() }, 'Отменить'),
  ]);
  stage.appendChild(overlay);

  // Panel
  const panel = el('div', { class: 'panel' });
  const scroll = el('div', { class: 'panel__scroll' });
  const foot = el('div', { class: 'panel__foot' }, [
    el('button', { class: 'btn btn--primary grow', id: 'vProc', onclick: () => run() }, [icon('spark'), 'Обработать и экспортировать']),
  ]);
  panel.append(el('div', { class: 'panel__tabs' }, [el('button', { class: 'panel__tab active', text: 'Настройки' })]), scroll, foot);
  editor.append(stage, panel);

  function pick() { openFilePicker({ accept: VIDEO_ACCEPT, multiple: false }).then((f) => f[0] && load(f[0])); }

  async function load(file) {
    if (!isVideo(file)) { notify.error('Это не видео'); return; }
    try {
      const info = await loadVideo(file);
      state.info = info;
      video.src = info.url; video.style.display = 'block';
      video.onloadeddata = () => { video.style.display = 'block'; };
      empty.classList.add('hidden');
      state.fps = await estimateFPS(video);
      // ensure metadata (audio detection needs a tick)
      await new Promise((r) => setTimeout(r, 60));
      state.hasAudio = hasAudio(video);
      t.file.textContent = `${info.name} · ${info.width}×${info.height} · ${formatDuration(info.duration)}`;
      buildPanel();
      notify.success(`Видео загружено: ${info.width}×${info.height}, ~${state.fps} fps${state.hasAudio ? ', со звуком' : ''}`);
    } catch (e) { notify.error('Не удалось открыть видео: ' + e.message); }
  }

  function buildPanel() {
    scroll.innerHTML = '';
    if (!state.info) {
      scroll.appendChild(el('div', { class: 'empty' }, [
        el('div', { class: 'empty__icon' }, [icon('video')]),
        el('h3', { text: 'Нет видео' }),
        el('p', { text: 'Загрузите видеофайл для настройки обработки.' }),
      ]));
      foot.querySelector('#vProc').disabled = true; return;
    }
    foot.querySelector('#vProc').disabled = false;
    const info = state.info;

    // target select
    const tSel = el('select', { class: 'select', onchange: (e) => { state.targetH = parseInt(e.target.value); updateSummary(); } },
      VIDEO_TARGETS.map((t) => el('option', { value: t.h, selected: t.h === state.targetH ? 'selected' : false }, t.label)));
    // fps
    const fpsSel = el('select', { class: 'select', onchange: (e) => { state.fps = parseFloat(e.target.value); } }, [
      ...[0, 24, 25, 30, 50, 60].map((f) => el('option', { value: f || state.fps, selected: (f === 0 && false) ? 'selected' : false }, f === 0 ? `Оригинал (~${state.fps})` : `${f} fps`)),
    ]);
    fpsSel.value = state.fps;
    // mode segmented
    const modeSeg = el('div', { class: 'segmented' }, Object.entries(QUALITY_PRESETS).map(([k, v]) =>
      el('button', { class: state.mode === k ? 'active' : '', onclick: (e) => { state.mode = k; modeSeg.querySelectorAll('button').forEach((b) => b.classList.remove('active')); e.currentTarget.classList.add('active'); } }, v.label)));

    const filtersToggle = el('label', { class: 'toggle' }, [el('input', { type: 'checkbox', checked: state.applyFilters ? 'checked' : false, onchange: (e) => state.applyFilters = e.target.checked }), el('span', { class: 'toggle__track' })]);

    scroll.append(
      el('div', { class: 'section-label', text: 'Файл' }),
      el('div', { class: 'kv-list' }, [
        kv('Разрешение', `${info.width} × ${info.height}`),
        kv('Длительность', formatDuration(info.duration)),
        kv('FPS (оценка)', `~${state.fps}`),
        kv('Размер', formatBytes(info.size)),
        kv('Аудио', state.hasAudio ? 'есть' : 'нет / не определено'),
      ]),
      el('div', { class: 'divider' }),
      el('div', { class: 'field' }, [el('div', { class: 'field__label', text: 'Выходное разрешение' }), tSel]),
      el('div', { class: 'field' }, [el('div', { class: 'field__label', text: 'FPS' }), fpsSel]),
      el('div', { class: 'field' }, [el('div', { class: 'field__label', text: 'Режим качества' }), modeSeg]),
      el('div', { class: 'setting-row' }, [
        el('div', { class: 'setting-row__main' }, [el('div', { class: 'setting-row__title', text: 'Применять улучшение' }), el('div', { class: 'setting-row__desc', text: 'Цветокоррекция на GPU (Canvas filter) — быстро, без слайд-шоу' })]),
        filtersToggle,
      ]),
      el('div', { class: 'divider' }),
      el('div', { class: 'export-summary', id: 'vSummary' }, []),
      el('p', { class: 'muted', style: { fontSize: '11.5px', marginTop: '12px', lineHeight: '1.5' }, text: 'Быстрый GPU-рендер (Canvas): масштаб высокого качества + цвет в реальном времени — без слайд-шоу. Экспорт WebM/VP9. MP4/H.264 требует ffmpeg.wasm. Звук сохраняется через WebAudio.' }),
    );
    updateSummary();
  }

  function updateSummary() {
    const s = document.getElementById('vSummary'); if (!s || !state.info) return;
    const info = state.info;
    let w = info.width, h = info.height;
    if (state.targetH > 0) { h = state.targetH; w = Math.round(info.width / info.height * h / 2) * 2; }
    s.innerHTML = '';
    s.append(summaryRow('Выход', `${w} × ${h}`), summaryRow('FPS', String(state.fps)), summaryRow('Контейнер', 'WebM'), summaryRow('Аудио', state.hasAudio ? 'сохраняется' : '—'));
  }

  async function run() {
    if (!state.info || state.processing) return;
    state.processing = true; state.signal = new AbortController();
    overlay.classList.remove('hidden');
    const bar = document.getElementById('vidBar'); bar.style.width = '0%';
    video.pause();
    const t0 = performance.now();
    try {
      const out = await processVideo(state.info, {
        params: defaultVideoParams(), targetHeight: state.targetH, fps: state.fps,
        mode: state.mode, applyFilters: state.applyFilters,
        videoBitsPerSecond: state.mode === 'ultra' ? 16_000_000 : state.mode === 'fast' ? 4_000_000 : 8_000_000,
        onProgress: (f) => { bar.style.width = Math.round(f * 100) + '%'; document.getElementById('vidStatus').textContent = `Обработка… ${Math.round(f * 100)}%`; },
        signal: state.signal.signal,
      });
      const name = baseName(state.info.name) + `_upscaled.${out.mimeType.includes('webm') ? 'webm' : 'mp4'}`;
      downloadBlob(out.blob, name);
      history.add({ kind: 'video', name: state.info.name, outName: name, from: `${state.info.width}×${state.info.height}`, to: `${out.width}×${out.height}`, mode: state.mode, ms: performance.now() - t0, audio: out.hasAudio });
      notify.success(`Видео готово: ${out.width}×${out.height}${out.hasAudio ? ', со звуком' : ''}`);
    } catch (e) {
      if (e.message === 'cancelled') notify.info('Отменено');
      else if (e.message === 'no_recorder') notify.error('MediaRecorder недоступен в этом браузере');
      else notify.error('Ошибка: ' + e.message);
    } finally {
      overlay.classList.add('hidden'); state.processing = false; state.signal = null;
    }
  }

  function kv(k, v) { return el('div', { class: 'kv' }, [el('span', { text: k }), el('span', { text: v })]); }
  function summaryRow(k, v) { return el('div', { class: 'kv' }, [el('span', { text: k }), el('span', { text: v })]); }

  wireDropzone(dz, { accept: VIDEO_ACCEPT, multiple: false, onFiles: (f) => load(f[0]) });
  window.addEventListener('resize', () => {});
  buildPanel();

  // pending from dashboard
  const pending = appState.state._pendingVideo;
  if (pending) { appState.set({ _pendingVideo: null }); load(pending); }

  return { cleanup: () => { if (state.signal) state.signal.abort(); if (state.info?.url) URL.revokeObjectURL(state.info.url); video.pause(); } };
}

function defaultVideoParams() {
  return { scale: 1, resample: 'lanczos', sharpness: 20, detail: 16, denoise: 12, deblock: 0, texture: 0, edge: 0, deblur: 0,
    exposure: 0, brightness: 0, contrast: 6, highlights: 0, shadows: 0, gamma: 1, saturation: 4, vibrance: 6, temperature: 0, tint: 0, targetWidth: 0, targetHeight: 0, lockAspect: true };
}