import { el, icon } from '../utils/dom.js';

const root = () => document.getElementById('modalRoot');

/**
 * Open a modal. Returns { close }.
 * opts: { title, body (Node|Node[]), footer (Node[]), wide, onClose }
 */
export function openModal({ title = '', body = [], footer = [], wide = false, onClose } = {}) {
  const r = root();
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    r.innerHTML = '';
    document.removeEventListener('keydown', onKey);
    onClose && onClose();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };

  const backdrop = el('div', { class: 'modal-backdrop', onclick: close });
  const modal = el('div', { class: `modal ${wide ? 'modal--wide' : ''}` }, [
    el('div', { class: 'modal__head' }, [
      el('h3', { text: title }),
      el('div', { class: 'spacer' }),
      el('button', { class: 'icon-btn', 'aria-label': 'Закрыть', onclick: close }, [icon('x')]),
    ]),
    el('div', { class: 'modal__body' }, [].concat(body)),
    footer.length ? el('div', { class: 'modal__foot' }, footer) : null,
  ]);

  r.innerHTML = '';
  r.append(backdrop, modal);
  document.addEventListener('keydown', onKey);
  return { close, modal };
}

export function confirm({ title = 'Подтверждение', message = '', confirmLabel = 'Подтвердить', danger = false }) {
  return new Promise((resolve) => {
    let result = false;
    const { close } = openModal({
      title,
      body: [el('p', { class: 'muted', text: message })],
      footer: [
        el('button', { class: 'btn', onclick: () => { result = false; close(); } }, 'Отмена'),
        el('button', {
          class: `btn ${danger ? 'btn--danger' : 'btn--primary'}`,
          onclick: () => { result = true; close(); },
        }, confirmLabel),
      ],
      onClose: () => resolve(result),
    });
  });
}