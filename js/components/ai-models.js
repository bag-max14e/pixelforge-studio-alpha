import { el, icon } from '../utils/dom.js';
import { notify } from '../utils/notify.js';
import { MODEL_CATALOG, listModelStates, installModel, removeModel, installBundledModel, downloadOfficialModel } from '../engines/ai-engine.js';
import { settings } from '../store/settings.js';
import { formatBytes } from '../utils/format.js';
import { openModal } from './modal.js';
import { topbarLabels } from './sidebar.js';
import { getBackendInfo } from '../engines/backend-manager.js';
import { rerender } from '../router.js';

export async function renderAIModels(view) {
  const t = topbarLabels(); t.mode.textContent = 'AI Models'; t.file.textContent = '';
  const inner = el('div', { class: 'view__inner' });
  inner.appendChild(el('div', { class: 'page-head' }, [
    el('div', {}, [el('h1', { text: 'AI Models' }), el('p', { text: 'Настоящий нейросетевой апскейл через ONNX Runtime Web. Ничего не скачивается без вашего действия.' })]),
    el('div', { class: 'page-head__actions' }, [
      el('button', { class: 'btn btn--primary', onclick: () => installFromUser() }, [icon('upload'), 'Загрузить свою модель (.onnx)']),
      el('button', { class: 'btn', onclick: () => openSettings() }, [icon('settings'), 'Runtime']),
    ]),
  ]));

  // big dropzone for .onnx
  const dz = el('div', { class: 'dropzone', style: { padding: '22px', marginBottom: '18px' } }, [
    el('div', { class: 'dropzone__icon' }, [icon('cpu')]),
    el('h2', { text: 'Перетащите сюда .onnx модель' }),
    el('p', { text: 'Файл проверяется (расширение, размер, что это не HTML/JSON) и сохраняется локально в IndexedDB.' }),
  ]);
  dz.addEventListener('click', () => installFromUser());
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); }));
  dz.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (f) installFile(f); });
  inner.appendChild(dz);

  const info = getBackendInfo();
  if (!info.wasm) inner.appendChild(el('div', { class: 'card', style: { marginBottom: '16px', borderColor: 'rgba(255,176,46,.3)' } }, [
    el('p', { class: 'muted', text: 'WebAssembly недоступен — ONNX Runtime не сможет выполнять inference. Классический движок работает всегда.' }),
  ]));

  const states = await listModelStates();
  const grid = el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(340px,1fr))', gap: '16px' } });
  for (const m of MODEL_CATALOG) grid.appendChild(modelCard(m, states[m.id]));
  inner.appendChild(grid);

  view.innerHTML = ''; view.appendChild(inner);
}

function modelCard(m, st) {
  const installed = !!(st && st.installed);
  const actions = el('div', { class: 'model-card__actions' });
  if (!installed) {
    if (m.bundled) actions.appendChild(el('button', { class: 'btn btn--primary btn--sm', onclick: () => installBundled(m.id) }, [icon('download'), 'Установить встроенную']));
    if (m.official) actions.appendChild(el('button', { class: 'btn btn--sm', onclick: () => downloadOfficial(m.id) }, [icon('download'), 'Скачать официальную']));
    actions.appendChild(el('button', { class: 'btn btn--sm', onclick: () => installFromUser(m.id) }, [icon('upload'), 'Из файла']));
  } else {
    actions.append(
      el('span', { class: 'badge badge--green', text: 'Установлена · ' + formatBytes(st.bytes) }),
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn btn--danger btn--sm', onclick: () => remove(m.id) }, [icon('trash'), 'Удалить']),
    );
  }
  return el('div', { class: 'model-card' }, [
    el('div', { class: 'model-card__top' }, [
      el('div', { class: 'model-card__icon' }, [icon('spark')]),
      el('div', { class: 'grow' }, [el('h3', { text: m.name }), el('div', { class: 'muted', style: { fontSize: '12px' }, text: `v${m.version} · ${m.type} · ${m.scale}×` })]),
      installed ? el('span', { class: 'badge badge--green', text: '✓' }) : el('span', { class: 'badge badge--muted', text: 'нет' }),
    ]),
    el('p', { class: 'muted', style: { fontSize: '12.5px' }, text: m.purpose }),
    el('div', { class: 'model-card__meta' }, [
      el('span', { class: 'badge badge--blue', text: m.size }),
      el('span', { class: 'badge badge--violet', text: m.memory }),
      el('span', { class: 'badge badge--muted', text: m.license }),
    ]),
    el('div', { class: 'muted', style: { fontSize: '11.5px', lineHeight: '1.5' }, text: m.note + ' · backend: ' + m.backend }),
    actions,
  ]);
}

async function installBundled(id) {
  try {
    const rec = await installBundledModel(id);
    notify.success(`Встроенная модель установлена (${formatBytes(rec.bytes)})`);
    rerender();
  } catch (e) { notify.error('Ошибка: ' + e.message); }
}
async function downloadOfficial(id) {
  notify.info('Скачиваю официальную модель и проверяю SHA-256…', { timeout: 8000 });
  try {
    const rec = await downloadOfficialModel(id);
    notify.success(`Официальная модель установлена и проверена (${formatBytes(rec.bytes)})`);
    rerender();
  } catch (e) { notify.error('Ошибка: ' + e.message, { timeout: 8000 }); }
}
async function remove(id) {
  await removeModel(id);
  notify.info('Модель удалена');
  rerender();
}
async function installFromUser(id) {
  const { openFilePicker } = await import('../utils/files.js');
  const files = await openFilePicker({ accept: '.onnx', multiple: false });
  if (files[0]) installFile(files[0], id);
}
async function installFile(file, id) {
  const target = id || 'user-model';
  try {
    const buf = await file.arrayBuffer();
    const rec = await installModel(target, buf, '');
    notify.success(`Модель «${file.name}» установлена (${formatBytes(rec.bytes)})`);
    rerender();
  } catch (e) { notify.error('Ошибка установки: ' + e.message); }
}

function openSettings() {
  const ortIn = el('input', { class: 'input', value: settings.get('ai.ortUrl') || 'vendor/onnxruntime/ort.min.js' });
  openModal({
    title: 'Настройки ONNX Runtime',
    body: [
      el('p', { class: 'muted', style: { marginBottom: '12px', fontSize: '12.5px' }, text: 'URL сборки onnxruntime-web (ort.min.js). По умолчанию CDN; укажите локальный путь для офлайн-работы.' }),
      el('div', { class: 'field' }, [el('div', { class: 'field__label', text: 'ort.min.js URL' }), ortIn]),
    ],
    footer: [
      el('button', { class: 'btn', onclick: () => {} }, 'Отмена'),
      el('button', { class: 'btn btn--primary', onclick: () => { settings.set('ai.ortUrl', ortIn.value); settings.save(); notify.success('Сохранено'); rerender(); } }, 'Сохранить'),
    ],
  });
}