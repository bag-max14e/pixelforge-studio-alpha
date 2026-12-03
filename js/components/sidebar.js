import { el, icon } from '../utils/dom.js';
import { navigate } from '../router.js';

export const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'image', label: 'Image Upscaler', icon: 'image' },
  { id: 'video', label: 'Video Upscaler', icon: 'video' },
  { id: 'ai-models', label: 'AI Models', icon: 'cpu' },
  { id: 'batch', label: 'Batch Processing', icon: 'batch' },
  { id: 'history', label: 'History', icon: 'history' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

export function buildSidebar() {
  const nav = document.getElementById('nav');
  nav.innerHTML = '';
  for (const item of NAV_ITEMS) {
    const a = el('button', {
      class: 'nav__item',
      dataset: { route: item.id },
      'data-tip': item.label,
      onclick: () => navigate(item.id),
    }, [icon(item.icon), el('span', { text: item.label })]);
    nav.appendChild(a);
  }
  // topbar mode label sync handled by router
}

export function setEngineChip(text, state = 'ready') {
  const chip = document.getElementById('engineChip');
  if (!chip) return;
  chip.className = 'engine-chip ' + (state === 'ready' ? 'ready' : state);
  chip.querySelector('.engine-chip__label').textContent = text;
}

export function topbarLabels() {
  return {
    mode: document.getElementById('topbarMode'),
    file: document.getElementById('topbarFile'),
    gpu: document.getElementById('gpuStatus'),
    backend: document.getElementById('backendStatus'),
  };
}