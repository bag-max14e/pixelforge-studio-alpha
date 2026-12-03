import { el, icon } from '../utils/dom.js';
import { history } from '../store/history.js';
import { confirm } from './modal.js';
import { notify } from '../utils/notify.js';
import { formatDate } from '../utils/format.js';
import { topbarLabels } from './sidebar.js';
import { rerender } from '../router.js';

export async function renderHistory(view) {
  const t = topbarLabels(); t.mode.textContent = 'History'; t.file.textContent = '';
  const inner = el('div', { class: 'view__inner' });
  inner.appendChild(el('div', { class: 'page-head' }, [
    el('div', {}, [el('h1', { text: 'История обработки' }), el('p', { text: 'Список выполненных задач. Исходные файлы не сохраняются.' })]),
    el('div', { class: 'page-head__actions' }, [
      el('button', { class: 'btn btn--danger', onclick: clearHistory }, [icon('trash'), 'Очистить историю']),
    ]),
  ]));

  const hist = await history.all();
  const body = hist.length ? el('div', { class: 'list' }, hist.map((h) =>
    el('div', { class: 'row-item' }, [
      el('div', { class: 'row-item__thumb center' }, [icon(h.kind === 'video' ? 'video' : 'image')]),
      el('div', { class: 'row-item__main' }, [
        el('div', { class: 'row-item__title', text: h.name }),
        el('div', { class: 'row-item__sub', text: `${h.from} → ${h.to} · ${h.preset || h.mode || ''} · ${formatDate(h.ts)}` }),
      ]),
      h.ms ? el('span', { class: 'badge badge--blue', text: (h.ms / 1000).toFixed(1) + 'с' }) : null,
      h.audio != null ? el('span', { class: 'badge ' + (h.audio ? 'badge--green' : 'badge--muted'), text: h.audio ? 'аудио ✓' : 'без аудио' }) : null,
      el('button', { class: 'icon-btn', 'data-tip': 'Удалить', onclick: async () => { await history.remove(h.id); rerender(); } }, [icon('x')]),
    ]))) : el('div', { class: 'empty' }, [
      el('div', { class: 'empty__icon' }, [icon('history')]),
      el('h3', { text: 'История пуста' }),
      el('p', { text: 'Обработайте фото или видео — и здесь появится запись.' }),
    ]);

  inner.appendChild(el('div', { class: 'card' }, [body]));
  view.innerHTML = ''; view.appendChild(inner);

  async function clearHistory() {
    if (!hist.length) return;
    if (await confirm({ title: 'Очистить историю?', message: 'Все записи будут удалены без возможности восстановления.', confirmLabel: 'Очистить', danger: true })) {
      await history.clear(); notify.success('История очищена'); rerender();
    }
  }
}