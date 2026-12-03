import { el, icon } from '../utils/dom.js';
import { settings, DEFAULT_SETTINGS } from '../store/settings.js';
import { history } from '../store/history.js';
import { store } from '../store/db.js';
import { getBackendInfo } from '../engines/backend-manager.js';
import { MODEL_CATALOG, removeModel, listModelStates } from '../engines/ai-engine.js';
import { notify } from '../utils/notify.js';
import { confirm } from './modal.js';
import { topbarLabels } from './sidebar.js';
import { rerender } from '../router.js';

export function renderSettings(view) {
  const t = topbarLabels(); t.mode.textContent = 'Settings'; t.file.textContent = '';
  const inner = el('div', { class: 'view__inner' });
  inner.appendChild(el('div', { class: 'page-head' }, [
    el('div', {}, [el('h1', { text: 'Настройки' }), el('p', { text: 'Все параметры хранятся локально (IndexedDB).' })]),
    el('div', { class: 'page-head__actions' }, [
      el('button', { class: 'btn', onclick: resetAll }, [icon('refresh'), 'Сбросить всё']),
    ]),
  ]));

  const grid = el('div', { class: 'settings-grid' });
  grid.appendChild(generalSection());
  grid.appendChild(performanceSection());
  grid.appendChild(processingSection());
  grid.appendChild(privacySection());
  grid.appendChild(aboutSection());
  inner.appendChild(grid);
  view.innerHTML = ''; view.appendChild(inner);

  function section(title, ic, desc, rows) {
    return el('div', { class: 'settings-section' }, [
      el('h3', {}, [icon(ic), title]),
      el('p', { text: desc }),
      ...rows,
    ]);
  }
  function selectRow(title, desc, path, options) {
    const sel = el('select', { class: 'select', onchange: (e) => { settings.set(path, e.target.value); } },
      options.map(([v, l]) => el('option', { value: v, selected: String(settings.get(path)) === String(v) ? 'selected' : false }, l)));
    return settingRow(title, desc, sel);
  }
  function toggleRow(title, desc, path) {
    const tg = el('label', { class: 'toggle' }, [
      el('input', { type: 'checkbox', checked: settings.get(path) ? 'checked' : false, onchange: (e) => settings.set(path, e.target.checked) }),
      el('span', { class: 'toggle__track' }),
    ]);
    return settingRow(title, desc, tg);
  }
  function numberRow(title, desc, path, min, max) {
    const inp = el('input', { class: 'input', type: 'number', min, max, value: settings.get(path), style: { width: '90px' }, onchange: (e) => settings.set(path, parseInt(e.target.value) || min) });
    return settingRow(title, desc, inp);
  }
  function settingRow(title, desc, control) {
    return el('div', { class: 'setting-row' }, [
      el('div', { class: 'setting-row__main' }, [el('div', { class: 'setting-row__title', text: title }), el('div', { class: 'setting-row__desc', text: desc })]),
      control,
    ]);
  }

  function generalSection() {
    return section('General', 'settings', 'Общие параметры интерфейса.', [
      selectRow('Язык', 'Язык интерфейса', 'general.language', [['ru', 'Русский'], ['en', 'English']]),
      selectRow('Тема', 'Оформление', 'general.theme', [['dark', 'Тёмная'], ['midnight', 'Полночь']]),
      toggleRow('Автосохранение', 'Сохранять настройки автоматически', 'general.autosave'),
      toggleRow('Подтверждение при закрытии', 'Спрашивать перед закрытием', 'general.confirmOnClose'),
    ]);
  }
  function performanceSection() {
    return section('Performance', 'cpu', 'Управление ресурсами для слабого железа.', [
      selectRow('Режим', 'Баланс скорости и качества', 'performance.mode', [['low', 'Low-End'], ['balanced', 'Сбалансированный'], ['quality', 'Макс. качество']]),
      toggleRow('Memory Saver', 'Освобождать буферы агрессивно', 'performance.memorySaver'),
      numberRow('Лимит воркеров', 'Параллельные вычисления', 'performance.workerLimit', 1, 4),
      numberRow('Размер тайла', 'Меньше = меньше памяти', 'performance.tileSize', 64, 512),
      toggleRow('GPU-ускорение', 'Использовать WebGL/WebGPU', 'performance.gpuAcceleration'),
      toggleRow('Авто-выбор backend', 'Определять лучший движок', 'performance.autoBackend'),
    ]);
  }
  function processingSection() {
    return section('Processing', 'spark', 'Параметры обработки по умолчанию.', [
      selectRow('Масштаб', 'Коэффициент апскейла', 'processing.defaultScale', [[1, '1×'], [2, '2×'], [3, '3×'], [4, '4×']]),
      selectRow('Формат', 'Формат экспорта', 'processing.defaultFormat', [['image/png', 'PNG'], ['image/jpeg', 'JPEG'], ['image/webp', 'WEBP']]),
      numberRow('Качество', 'Качество JPEG/WEBP, %', 'processing.defaultQuality', 10, 100),
    ]);
  }
  function privacySection() {
    return section('Privacy', 'eye', 'Локальность и приватность.', [
      toggleRow('Локальная обработка', 'Файлы не покидают компьютер', 'privacy.localProcessing'),
      toggleRow('Разрешить загрузку моделей', 'Скачивание AI-моделей по запросу', 'privacy.modelDownloadPermission'),
      settingRow('Очистить историю', 'Удалить записи обработки', el('button', { class: 'btn btn--sm', onclick: clearHistory }, 'Очистить')),
      settingRow('Очистить кэш моделей', 'Удалить установленные модели', el('button', { class: 'btn btn--sm', onclick: clearModels }, 'Очистить')),
    ]);
  }
  function aboutSection() {
    const info = getBackendInfo();
    return section('About', 'info', 'Версия и движки.', [
      el('div', { class: 'kv-list' }, [
        ...[['Версия', 'PixelForge Studio 1.0.0'], ['Backend', info.backend], ['GPU', info.gpu],
          ['WebGPU / WebGL2', `${info.webgpu ? 'да' : 'нет'} / ${info.webgl2 ? 'да' : 'нет'}`],
          ['WebCodecs', info.webcodecs ? 'да' : 'нет'], ['Ядра', String(info.cores)],
          ['RAM (deviceMemory)', info.memory ? info.memory + ' GB' : '—']].map(([k, v]) => el('div', { class: 'kv' }, [el('span', { text: k }), el('span', { text: v })])),
      ]),
      el('div', { class: 'divider divider--soft' }),
      el('p', { class: 'muted', style: { fontSize: '12px', lineHeight: '1.6' }, text: 'Стек: HTML5, CSS3, Vanilla JS (ES Modules), Canvas2D, Web Workers, OffscreenCanvas, IndexedDB, WebAudio, MediaRecorder. AI: ONNX Runtime Web (опционально). Без внешних зависимостей и телеметрии.' }),
    ]);
  }

  async function clearHistory() {
    if (await confirm({ title: 'Очистить историю?', message: 'Будут удалены все записи.', confirmLabel: 'Очистить', danger: true })) {
      await history.clear(); notify.success('История очищена');
    }
  }
  async function clearModels() {
    const states = await listModelStates();
    const n = MODEL_CATALOG.filter((m) => states[m.id]?.installed).length;
    if (!n) return notify.info('Нет установленных моделей');
    if (await confirm({ title: 'Удалить модели?', message: `Будет удалено моделей: ${n}.`, confirmLabel: 'Удалить', danger: true })) {
      for (const m of MODEL_CATALOG) await removeModel(m.id);
      notify.success('Модели удалены');
    }
  }
  async function resetAll() {
    if (await confirm({ title: 'Сбросить настройки?', message: 'Все настройки вернутся к значениям по умолчанию.', confirmLabel: 'Сбросить', danger: true })) {
      await settings.reset(); notify.success('Настройки сброшены'); rerender();
    }
  }
}