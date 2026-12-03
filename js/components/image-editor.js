import { el, icon, bindSlider, debounce, rafThrottle } from '../utils/dom.js';
import { notify } from '../utils/notify.js';
import { appState } from '../state.js';
import { settings } from '../store/settings.js';
import { history } from '../store/history.js';
import { PARAM_DEFS, PRESETS, defaultParams, applyPreset } from '../presets.js';
import { processBitmap, cancelProcessing } from '../engines/image-engine.js';
import { exportCanvas, bitmapToCanvas, imageDataToCanvas, FORMATS } from '../engines/export-engine.js';
import { aiUpscaleRGB, MODEL_CATALOG } from '../engines/ai-engine.js';
import { openFilePicker, wireDropzone, isImage, fileToBitmap, fileToObjectURL, IMAGE_ACCEPT } from '../utils/files.js';
import { formatBytes, baseName } from '../utils/format.js';
import { topbarLabels } from './sidebar.js';

export function renderImageEditor(view) {
  const state = {
    source: null,      // { bitmap, name, file, width, height, url }
    result: null,      // { bitmap, width, height }
    params: defaultParams(),
    preset: 'none',
    tab: 'presets',
    mode: 'split',     // split | before | after | side
    view: { fit: 1, zoom: 1, ox: 0, oy: 0, split: 0.5 },
    controller: null,
    lastMs: 0,
  };

  view.innerHTML = '';
  const inner = el('div', { class: 'view__inner', style: { padding: '0', maxWidth: 'none', height: '100%' } });
  const editor = el('div', { class: 'editor' });
  inner.appendChild(editor);
  view.appendChild(inner);

  // ---- Stage ----
  const stage = el('div', { class: 'stage' });
  const checker = el('div', { class: 'stage__checker' });
  const wrap = el('div', { class: 'stage__canvas-wrap hidden' });
  const canvas = el('canvas');
  wrap.appendChild(canvas);
  const divider = el('div', { class: 'ba-divider hidden' }, [el('div', { class: 'ba-divider__grip' }, [icon('compare')])]);
  const labelBefore = el('div', { class: 'ba-label ba-label--before hidden', text: 'ДО' });
  const labelAfter = el('div', { class: 'ba-label ba-label--after hidden', text: 'ПОСЛЕ' });
  stage.append(checker, wrap, divider, labelBefore, labelAfter);

  // tools
  const zoomVal = el('span', { class: 'zoom-val', text: '100%' });
  const tools = el('div', { class: 'stage__tools' }, [
    mkTool('plus', 'Приблизить', () => zoomBy(1.25)),
    zoomVal,
    mkTool('x', 'Отдалить', () => zoomBy(0.8)),
    el('div', { class: 'divider' }),
    mkTool('image', 'Вписать в экран', fitToScreen, 'fit'),
    mkTool('eye', '100%', () => zoomTo(1), '100'),
    el('div', { class: 'divider' }),
    mkTool('compare', 'До / После', () => setMode(state.mode === 'split' ? 'after' : 'split')),
  ]);
  stage.appendChild(tools);

  // empty state
  const empty = el('div', { class: 'stage-empty' });
  const dz = el('div', { class: 'dropzone' }, [
    el('div', { class: 'dropzone__icon' }, [icon('upload')]),
    el('h2', { text: 'Перетащите изображение' }),
    el('p', { text: 'PNG, JPG, WEBP, AVIF, BMP, TIFF · или вставьте из буфера (Ctrl+V)' }),
    el('button', { class: 'btn btn--primary', onclick: (e) => { e.stopPropagation(); pickFiles(); } }, [icon('folder'), 'Выбрать файл']),
  ]);
  empty.appendChild(dz);
  stage.appendChild(empty);

  // overlay
  const overlay = el('div', { class: 'stage__overlay hidden' }, [
    el('div', { class: 'spinner' }),
    el('div', { class: 'muted', text: 'Обработка…' }),
    el('div', { class: 'progress', style: { width: '240px' } }, [el('div', { class: 'progress__bar', id: 'imgBar' })]),
    el('button', { class: 'btn btn--sm', id: 'cancelBtn', onclick: () => { if (state.controller) state.controller.abort(); } }, 'Отменить'),
  ]);
  stage.appendChild(overlay);

  // ---- Panel ----
  const panel = el('div', { class: 'panel' });
  const tabs = el('div', { class: 'panel__tabs' }, [
    tabBtn('presets', 'Пресеты'),
    tabBtn('adjust', 'Коррекция'),
    tabBtn('export', 'Экспорт'),
  ]);
  const scroll = el('div', { class: 'panel__scroll' });
  const foot = el('div', { class: 'panel__foot' }, [
    el('button', { class: 'btn btn--primary grow', id: 'processBtn', onclick: () => runProcess() }, [icon('spark'), 'Обработать']),
    el('button', { class: 'btn', id: 'resetBtn', 'data-tip': 'Сбросить параметры', onclick: () => resetParams() }, [icon('refresh')]),
  ]);
  panel.append(tabs, scroll, foot);
  editor.append(stage, panel);

  // ---------- helpers ----------
  function mkTool(ic, tip, fn, cls) {
    return el('button', { class: 'icon-btn ' + (cls || ''), 'data-tip': tip, onclick: fn }, [icon(ic)]);
  }
  function tabBtn(id, label) {
    return el('button', { class: 'panel__tab' + (state.tab === id ? ' active' : ''), dataset: { tab: id }, onclick: () => setTab(id) }, label);
  }
  function setTab(id) {
    state.tab = id;
    tabs.querySelectorAll('.panel__tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === id));
    buildPanel();
  }

  async function pickFiles() {
    const files = await openFilePicker({ accept: IMAGE_ACCEPT, multiple: false });
    if (files[0]) loadFile(files[0]);
  }

  async function loadFile(file) {
    if (!isImage(file)) { notify.error('Это не изображение'); return; }
    try {
      const bitmap = await fileToBitmap(file);
      if (state.source?.url) URL.revokeObjectURL(state.source.url);
      state.source = { bitmap, name: file.name, file, width: bitmap.width, height: bitmap.height, url: fileToObjectURL(file) };
      state.result = null;
      state.view = { fit: 1, zoom: 1, ox: 0, oy: 0, split: 0.5 };
      empty.classList.add('hidden');
      wrap.classList.remove('hidden');
      setMode('split');
      buildPanel();
      fitToScreen();
      updateTopbar();
      notify.success(`Загружено: ${file.name} (${bitmap.width}×${bitmap.height})`);
    } catch (e) {
      notify.error('Не удалось открыть изображение: ' + e.message);
    }
  }

  function updateTopbar() {
    const t = topbarLabels();
    t.mode.textContent = 'Image Upscaler';
    t.file.textContent = state.source ? `${state.source.name} · ${state.source.width}×${state.source.height} · ${formatBytes(state.source.file.size)}` : '';
  }

  // ---------- rendering ----------
  const ctx = canvas.getContext('2d');
  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = stage.clientWidth, h = stage.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    }
    return dpr;
  }

  function draw() {
    if (!state.source) return;
    const dpr = resizeCanvas();
    const W = stage.clientWidth, H = stage.clientHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const src = state.source;
    const res = state.result;
    const baseScale = state.view.fit * state.view.zoom;

    if (state.mode === 'side' && res) {
      // two fit-to-half
      const halfW = W / 2;
      const s = Math.min(halfW / src.width, H / src.height) * 0.92;
      const dw = src.width * s, dh = src.height * s;
      const ox = state.view.ox, oy = state.view.oy;
      ctx.drawImage(src.bitmap, ox + (halfW - dw) / 2, oy + (H - dh) / 2, dw, dh);
      ctx.drawImage(res.bitmap, ox + halfW + (halfW - dw) / 2, oy + (H - dh) / 2, dw, dh);
      divider.classList.add('hidden'); labelBefore.classList.add('hidden'); labelAfter.classList.add('hidden');
      return;
    }

    const dw = src.width * baseScale, dh = src.height * baseScale;
    const originX = state.view.ox + (W - dw) / 2;
    const originY = state.view.oy + (H - dh) / 2;

    const drawBefore = () => ctx.drawImage(src.bitmap, originX, originY, dw, dh);
    const drawAfter = () => { if (res) ctx.drawImage(res.bitmap, originX, originY, dw, dh); else drawBefore(); };

    if (state.mode === 'before' || !res) {
      drawBefore();
      divider.classList.add('hidden'); labelBefore.classList.add('hidden'); labelAfter.classList.add('hidden');
    } else if (state.mode === 'after') {
      drawAfter();
      divider.classList.add('hidden'); labelBefore.classList.add('hidden'); labelAfter.classList.remove('hidden');
    } else {
      // split
      drawBefore();
      const splitX = originX + dw * state.view.split;
      ctx.save();
      ctx.beginPath();
      ctx.rect(splitX, originY, dw * (1 - state.view.split) + 2, dh);
      ctx.clip();
      drawAfter();
      ctx.restore();
      // divider DOM
      divider.classList.remove('hidden');
      divider.style.left = splitX + 'px';
      labelBefore.classList.remove('hidden'); labelAfter.classList.remove('hidden');
      labelAfter.style.right = (W - (originX + dw)) + 12 + 'px';
    }
    zoomVal.textContent = Math.round(baseScale * 100) + '%';
  }
  const scheduleDraw = rafThrottle(draw);

  function fitToScreen() {
    if (!state.source) return;
    const W = stage.clientWidth, H = stage.clientHeight;
    state.view.fit = Math.min(W / state.source.width, H / state.source.height) * 0.92;
    state.view.zoom = 1; state.view.ox = 0; state.view.oy = 0;
    draw();
  }
  function zoomTo(z) { state.view.zoom = z; draw(); }
  function zoomBy(f) { state.view.zoom = Math.max(0.05, Math.min(40, state.view.zoom * f)); draw(); }
  function setMode(m) { state.mode = m; draw(); }

  // interactions
  stage.addEventListener('wheel', (e) => {
    if (!state.source) return;
    // Plain wheel = normal page/panel scroll. Zoom only with Ctrl/Cmd (or pinch trackpad).
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const rect = stage.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const W = stage.clientWidth, H = stage.clientHeight;
    const baseScale = state.view.fit * state.view.zoom;
    const dw = state.source.width * baseScale, dh = state.source.height * baseScale;
    const ox = state.view.ox + (W - dw) / 2, oy = state.view.oy + (H - dh) / 2;
    const rx = (mx - ox) / dw, ry = (my - oy) / dh;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    state.view.zoom = Math.max(0.05, Math.min(40, state.view.zoom * factor));
    const nb = state.view.fit * state.view.zoom;
    const ndw = state.source.width * nb, ndh = state.source.height * nb;
    state.view.ox = mx - (rx * ndw + (W - ndw) / 2) - (W - ndw) / 2 + (W - ndw) / 2; // simplify below
    // keep point under cursor:
    state.view.ox = mx - rx * ndw - (W - ndw) / 2;
    state.view.oy = my - ry * ndh - (H - ndh) / 2;
    draw();
  }, { passive: false });

  let panning = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (!state.source || state.mode === 'side') return;
    panning = { x: e.clientX, y: e.clientY, ox: state.view.ox, oy: state.view.oy };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!panning) return;
    state.view.ox = panning.ox + (e.clientX - panning.x);
    state.view.oy = panning.oy + (e.clientY - panning.y);
    scheduleDraw();
  });
  canvas.addEventListener('pointerup', () => { panning = null; });

  // divider drag
  let splitting = false;
  divider.addEventListener('pointerdown', (e) => { e.stopPropagation(); splitting = true; divider.setPointerCapture(e.pointerId); });
  divider.addEventListener('pointermove', (e) => {
    if (!splitting) return;
    const rect = stage.getBoundingClientRect();
    const baseScale = state.view.fit * state.view.zoom;
    const dw = state.source.width * baseScale;
    const originX = state.view.ox + (stage.clientWidth - dw) / 2;
    state.view.split = Math.max(0, Math.min(1, (e.clientX - rect.left - originX) / dw));
    draw();
  });
  divider.addEventListener('pointerup', () => { splitting = false; });

  // ---------- panel content ----------
  function buildPanel() {
    scroll.innerHTML = '';
    if (!state.source) {
      scroll.appendChild(el('div', { class: 'empty' }, [
        el('div', { class: 'empty__icon' }, [icon('image')]),
        el('h3', { text: 'Нет изображения' }),
        el('p', { text: 'Загрузите изображение, чтобы настроить обработку.' }),
      ]));
      foot.querySelector('#processBtn').disabled = true;
      return;
    }
    foot.querySelector('#processBtn').disabled = false;
    if (state.tab === 'presets') buildPresets();
    else if (state.tab === 'adjust') buildAdjust();
    else buildExport();
  }

  function buildPresets() {
    const grid = el('div', { class: 'preset-grid' });
    for (const p of PRESETS) {
      const chip = el('button', {
        class: 'preset-chip' + (state.preset === p.id ? ' active' : ''),
        onclick: () => {
          state.preset = p.id;
          state.params = applyPreset(state.params, p.id);
          buildPresets();
          if (state.tab === 'adjust') buildAdjust();
        },
      }, [p.name, el('small', { text: p.desc })]);
      grid.appendChild(chip);
    }
    scroll.appendChild(grid);
    scroll.appendChild(el('div', { class: 'section-label', text: 'Исходный файл' }));
    const kv = el('div', { class: 'kv-list' }, [
      kvRow('Разрешение', `${state.source.width} × ${state.source.height}`),
      kvRow('Размер', formatBytes(state.source.file.size)),
      kvRow('Тип', state.source.file.type || '—'),
      kvRow('После обработки', `${outW()} × ${outH()}`),
    ]);
    scroll.appendChild(kv);
  }

  function groupSection(title, keys) {
    const body = el('div', { class: 'group__body' });
    for (const key of keys) body.appendChild(ctrlFor(key));
    const head = el('button', { class: 'group__head', onclick: (e) => e.currentTarget.parentElement.classList.toggle('collapsed') }, [
      el('span', { text: title }), el('span', { class: 'chev' }, [icon('chevron')]),
    ]);
    return el('div', { class: 'group' }, [head, body]);
  }

  function buildAdjust() {
    // Geometry
    scroll.appendChild(groupSection('Геометрия', ['__geometry']));
    scroll.appendChild(groupSection('Детализация', ['sharpness', 'detail', 'texture', 'edge', 'deblur']));
    scroll.appendChild(groupSection('Восстановление', ['denoise', 'deblock']));
    scroll.appendChild(groupSection('Тон и цвет', ['exposure', 'brightness', 'contrast', 'highlights', 'shadows', 'gamma', 'temperature', 'tint', 'saturation', 'vibrance']));
  }

  function ctrlFor(key) {
    if (key === '__geometry') return geometryControls();
    const def = PARAM_DEFS[key];
    if (!def) return el('div');
    const val = el('span', { class: 'ctrl__val' });
    const slider = el('input', { type: 'range', class: 'slider', min: def.min, max: def.max, step: def.step || 1 });
    slider.value = state.params[key];
    const upd = bindSlider(slider, val, { min: def.min, max: def.max, unit: '' });
    slider.addEventListener('input', () => { state.params[key] = parseFloat(slider.value); markCustom(); });
    return el('div', { class: 'ctrl' }, [
      el('div', { class: 'ctrl__top' }, [el('span', { class: 'ctrl__name', text: def.label }), val]),
      slider,
    ]);
  }

  function geometryControls() {
    const scaleSel = el('select', { class: 'select', onchange: (e) => {
      const v = e.target.value;
      if (v === 'custom') { state.params.scale = 1; state.params.targetWidth = outW(); state.params.targetHeight = outH(); }
      else { state.params.scale = parseFloat(v); state.params.targetWidth = 0; state.params.targetHeight = 0; }
      buildAdjust();
    } }, [
      ...[1, 2, 3, 4].map((s) => el('option', { value: s, selected: state.params.scale === s && !state.params.targetWidth ? 'selected' : false }, `${s}×`)),
      el('option', { value: 'custom', selected: state.params.targetWidth ? 'selected' : false }, 'Свой размер'),
    ]);
    const resSel = el('select', { class: 'select', onchange: (e) => { state.params.resample = e.target.value; } }, [
      ...[['nearest', 'Nearest (пиксели)'], ['bilinear', 'Bilinear'], ['bicubic', 'Bicubic'], ['lanczos', 'Lanczos (качество)']].map(([v, l]) =>
        el('option', { value: v, selected: state.params.resample === v ? 'selected' : false }, l)),
    ]);
    const outVal = el('span', { text: `${outW()} × ${outH()}` });
    const out = el('div', { class: 'export-summary', style: { marginTop: '8px' } }, [
      summaryRow('Выход', outVal),
      summaryRow('Мегапиксели', ((outW() * outH()) / 1e6).toFixed(1)),
    ]);
    const refreshOut = () => { outVal.textContent = `${outW()} × ${outH()}`; };
    state._refreshOut = refreshOut;
    const children = [
      el('div', { class: 'field' }, [el('div', { class: 'field__label', text: 'Масштаб' }), scaleSel]),
      el('div', { class: 'field' }, [el('div', { class: 'field__label', text: 'Алгоритм ресемплинга' }), resSel]),
    ];
    if (state.params.targetWidth) {
      const wIn = el('input', { class: 'input', type: 'number', value: state.params.targetWidth, min: 1, oninput: (e) => { state.params.targetWidth = parseInt(e.target.value) || 1; if (state.params.lockAspect) { state.params.targetHeight = Math.round(state.params.targetWidth * state.source.height / state.source.width); hIn.value = state.params.targetHeight; } refreshOut(); } });
      const hIn = el('input', { class: 'input', type: 'number', value: state.params.targetHeight, min: 1, oninput: (e) => { state.params.targetHeight = parseInt(e.target.value) || 1; if (state.params.lockAspect) { state.params.targetWidth = Math.round(state.params.targetHeight * state.source.width / state.source.height); wIn.value = state.params.targetWidth; } refreshOut(); } });
      children.push(el('div', { class: 'row gap-8' }, [
        el('div', { class: 'field grow', style: { marginBottom: '0' } }, [el('div', { class: 'field__label', text: 'Ширина' }), wIn]),
        el('div', { class: 'field grow', style: { marginBottom: '0' } }, [el('div', { class: 'field__label', text: 'Высота' }), hIn]),
      ]));
    }
    // AI upscale (ONNX) — honest: needs installed model + onnxruntime-web
    const aiToggle = el('label', { class: 'toggle' }, [
      el('input', { type: 'checkbox', checked: state.params.ai ? 'checked' : false, onchange: (e) => { state.params.ai = e.target.checked; if (e.target.checked) { state.params.aiModelId = state.params.aiModelId || 'pixelforge-sr-x3'; notify.info('AI-апскейл ×3 через ONNX. Нужен onnxruntime-web и установленная модель.', { timeout: 6000 }); } } }),
      el('span', { class: 'toggle__track' }),
    ]);
    children.push(el('div', { class: 'setting-row' }, [
      el('div', { class: 'setting-row__main' }, [el('div', { class: 'setting-row__title', text: 'AI-апскейл ×3 (ONNX)' }), el('div', { class: 'setting-row__desc', text: 'Нейросеть вместо ресемплера; нужен onnxruntime-web' })]),
      aiToggle,
    ]));
    children.push(out);
    return el('div', {}, children);
  }

  function buildExport() {
    const fmtSel = el('select', { class: 'select', onchange: (e) => { state.fmt = e.target.value; buildExport(); } }, Object.entries(FORMATS).map(([k, f]) =>
      el('option', { value: k, selected: (state.fmt || 'image/png') === k ? 'selected' : false }, f.label)));
    const info = FORMATS[state.fmt || 'image/png'];
    const qVal = el('span', { class: 'ctrl__val' });
    const qSlider = el('input', { type: 'range', class: 'slider', min: 10, max: 100, step: 1, value: settings.get('processing.defaultQuality') || 92, style: info.lossy ? '' : 'display:none' });
    const qup = bindSlider(qSlider, qVal, { min: 10, max: 100, unit: '%' });
    qSlider.addEventListener('input', () => { state.quality = parseFloat(qSlider.value); });
    state.quality = state.quality || (settings.get('processing.defaultQuality') || 92);

    const nameIn = el('input', { class: 'input', value: state.source ? baseName(state.source.name) + '_upscaled' : 'output' });
    const bgRow = info.alpha ? null : el('div', { class: 'field' }, [
      el('div', { class: 'field__label', text: 'Фон (нет прозрачности)' }),
      el('input', { class: 'input', type: 'color', value: '#ffffff', id: 'bgColor' }),
    ]);

    scroll.append(
      el('div', { class: 'field' }, [el('div', { class: 'field__label', text: 'Формат' }), fmtSel]),
      el('div', { class: 'ctrl' }, [el('div', { class: 'ctrl__top' }, [el('span', { class: 'ctrl__name', text: 'Качество' }), qVal]), qSlider]),
      bgRow,
      el('div', { class: 'field' }, [el('div', { class: 'field__label', text: 'Имя файла' }), nameIn]),
      el('div', { class: 'export-summary' }, [
        summaryRow('Разрешение', state.result ? `${state.result.width} × ${state.result.height}` : `${outW()} × ${outH()}`),
        summaryRow('Формат', info.label),
        summaryRow('Прозрачность', info.alpha ? 'да' : 'нет'),
      ]),
      el('button', { class: 'btn btn--primary btn--block', style: { marginTop: '14px' }, disabled: !state.result, onclick: () => doExport(nameIn.value, state.fmt || 'image/png') }, [icon('download'), 'Скачать результат']),
      !state.result ? el('p', { class: 'muted', style: { fontSize: '12px', marginTop: '8px', textAlign: 'center' }, text: 'Сначала обработайте изображение' }) : null,
    );
  }

  function doExport(name, format) {
    if (!state.result) { notify.warn('Нет результата для экспорта'); return; }
    const canvasOut = bitmapToCanvas(state.result.bitmap);
    const bg = (document.getElementById('bgColor') || {}).value || '#ffffff';
    exportCanvas(canvasOut, { format, quality: (state.quality || 92) / 100, filename: name, background: bg })
      .then(({ filename }) => {
        notify.success('Сохранено: ' + filename);
        history.add({ kind: 'image', name: state.source.name, outName: filename, from: `${state.source.width}×${state.source.height}`, to: `${state.result.width}×${state.result.height}`, preset: state.preset, ms: state.lastMs, params: { ...state.params } });
      })
      .catch((e) => notify.error('Ошибка экспорта: ' + e.message));
  }

  // ---------- params / process ----------
  function markCustom() { state.preset = 'custom'; }
  function outW() {
    const p = state.params, s = state.source;
    if (!s) return 0;
    if (p.targetWidth) return p.targetWidth;
    return Math.round(s.width * (p.scale || 1));
  }
  function outH() {
    const p = state.params, s = state.source;
    if (!s) return 0;
    if (p.targetWidth) return p.lockAspect ? Math.round(p.targetWidth * s.height / s.width) : (p.targetHeight || Math.round(s.height * (p.scale || 1)));
    if (p.targetHeight) return p.targetHeight;
    return Math.round(s.height * (p.scale || 1));
  }

  async function runProcess() {
    if (!state.source || appState.state.processing) return;
    state.controller = new AbortController();
    overlay.classList.remove('hidden');
    const bar = document.getElementById('imgBar');
    bar.style.width = '0%';
    const t0 = performance.now();
    appState.set({ processing: true });
    try {
      let baseBitmap = state.source.bitmap;
      let pipeParams = { ...state.params };
      let usedAI = false;
      if (state.params.ai) {
        try {
          // source ImageData
          const sc = document.createElement('canvas');
          sc.width = baseBitmap.width; sc.height = baseBitmap.height;
          const sctx = sc.getContext('2d', { willReadFrequently: true });
          sctx.drawImage(baseBitmap, 0, 0);
          const sImg = sctx.getImageData(0, 0, sc.width, sc.height);
          const model = MODEL_CATALOG.find((m) => m.id === (state.params.aiModelId || 'pixelforge-sr-x3')) || MODEL_CATALOG[0];
          bar.style.width = '15%';
          const ai = await aiUpscaleRGB({ data: sImg.data, width: sImg.width, height: sImg.height }, model, { ortUrl: settings.get('ai.ortUrl') });
          baseBitmap = await createImageBitmap(imageDataToCanvas(ai.data, ai.width, ai.height));
          pipeParams = { ...pipeParams, scale: 1, targetWidth: 0, targetHeight: 0 };
          usedAI = true;
          bar.style.width = '30%';
        } catch (aiErr) {
          notify.warn('AI недоступен (' + aiErr.message + '). Использую классический Lanczos.', { timeout: 7000 });
          pipeParams = { ...pipeParams, scale: state.params.scale || 3, targetWidth: 0, targetHeight: 0 };
        }
      }
      const res = await processBitmap(baseBitmap, pipeParams, {
        tileSize: settings.get('performance.tileSize') || 256,
        onProgress: (f) => { bar.style.width = Math.round((usedAI ? 0.3 + f * 0.7 : f) * 100) + '%'; },
        signal: state.controller.signal,
      });
      state.result = { bitmap: res.bitmap, width: res.width, height: res.height };
      state.lastMs = performance.now() - t0;
      state.view.split = 0.5;
      setMode('split');
      fitToScreen();
      buildPanel();
      notify.success(`Готово за ${(state.lastMs / 1000).toFixed(1)}с · ${res.width}×${res.height}`);
    } catch (e) {
      if (e.message === 'cancelled') notify.info('Обработка отменена');
      else if (/output_too_large/.test(e.message)) {
        const mp = e.message.split(':')[1];
        notify.error(`Результат ${mp} Мп слишком велик для этого ПК. Уменьшите масштаб (лимит ~36 Мп).`, { timeout: 8000 });
      } else notify.error('Ошибка обработки: ' + e.message);
    } finally {
      overlay.classList.add('hidden');
      appState.set({ processing: false });
      state.controller = null;
    }
  }

  function resetParams() {
    state.params = defaultParams();
    state.preset = 'none';
    state.result = null;
    buildPanel();
    if (state.source) { setMode('split'); draw(); }
    notify.info('Параметры сброшены');
  }

  function kvRow(k, v) { return el('div', { class: 'kv' }, [el('span', { text: k }), el('span', { text: v })]); }
  function summaryRow(k, v) {
    const val = v instanceof Node ? v : el('span', { text: v });
    return el('div', { class: 'kv' }, [el('span', { text: k }), val]);
  }

  // ---------- wire ----------
  wireDropzone(dz, { accept: IMAGE_ACCEPT, multiple: false, onFiles: (f) => loadFile(f[0]) });
  window.addEventListener('resize', debounce(() => { if (state.source) draw(); }, 100));

  buildPanel();
  updateTopbar();

  // pending image from dashboard / clipboard
  const pending = appState.state._pendingImage;
  if (pending) { appState.set({ _pendingImage: null }); loadFile(pending); }
  else if (location.search.includes('demo')) loadDemo();
  const onClip = (e) => loadFile(e.detail);
  window.addEventListener('pf:clip-image', onClip);

  // Built-in sample image for instant demo (synchronous, no external assets)
  function loadDemo() {
    const c = document.createElement('canvas'); c.width = 800; c.height = 533;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 800, 533);
    grd.addColorStop(0, '#1b3a6b'); grd.addColorStop(0.5, '#7a4fb0'); grd.addColorStop(1, '#ff7a33');
    g.fillStyle = grd; g.fillRect(0, 0, 800, 533);
    g.fillStyle = 'rgba(255,255,255,.12)';
    for (let i = 0; i < 40; i++) { g.beginPath(); g.arc(Math.random() * 800, Math.random() * 533, Math.random() * 40 + 5, 0, 7); g.fill(); }
    g.fillStyle = '#fff'; g.font = 'bold 64px sans-serif'; g.fillText('PixelForge', 60, 300);
    g.font = '24px sans-serif'; g.fillStyle = 'rgba(255,255,255,.8)'; g.fillText('DEMO · 800×533', 64, 340);
    if (state.source?.url) URL.revokeObjectURL(state.source.url);
    state.source = { bitmap: c, name: 'demo.png', file: { name: 'demo.png', size: 0, type: 'image/png' }, width: 800, height: 533, url: null };
    state.result = null;
    state.view = { fit: 1, zoom: 1, ox: 0, oy: 0, split: 0.5 };
    empty.classList.add('hidden');
    wrap.classList.remove('hidden');
    setMode('split');
    buildPanel();
    fitToScreen();
    updateTopbar();
  }

  return {
    cleanup: () => { window.removeEventListener('pf:clip-image', onClip); if (state.controller) state.controller.abort(); if (state.source?.url) URL.revokeObjectURL(state.source.url); },
  };
}