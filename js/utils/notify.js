import { el, icon } from './dom.js';

const root = () => document.getElementById('toastRoot');
const ICONS = { success: 'check', error: 'x', warn: 'info', info: 'info' };

export function toast(message, { type = 'info', title = '', timeout = 3800 } = {}) {
  const r = root();
  if (!r) return;
  const node = el('div', { class: `toast ${type}` }, [
    el('span', { class: 'toast__icon' }, [icon(ICONS[type] || 'info')]),
    el('div', { class: 'grow' }, [
      title ? el('div', { class: 'toast__title', text: title }) : null,
      el('div', { class: 'toast__msg', text: message }),
    ]),
    el('button', { class: 'toast__close', 'aria-label': 'Закрыть', onclick: () => dismiss() }, [icon('x')]),
  ]);
  const dismiss = () => {
    if (!node.isConnected) return;
    node.classList.add('out');
    setTimeout(() => node.remove(), 250);
  };
  r.appendChild(node);
  if (timeout) setTimeout(dismiss, timeout);
  return dismiss;
}

export const notify = {
  success: (m, o) => toast(m, { ...o, type: 'success' }),
  error: (m, o) => toast(m, { ...o, type: 'error', timeout: 6000 }),
  warn: (m, o) => toast(m, { ...o, type: 'warn', timeout: 5000 }),
  info: (m, o) => toast(m, { ...o, type: 'info' }),
};