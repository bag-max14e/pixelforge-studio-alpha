// Hash-based router with view registration
import { appState } from './state.js';

const routes = new Map();
let currentCleanup = null;

export function registerRoute(name, render) {
  routes.set(name, render);
}

export function navigate(name, params = {}) {
  if (location.hash.slice(1) === name && !Object.keys(params).length) {
    // force re-render
  }
  location.hash = name;
}

export function currentRoute() {
  return location.hash.slice(1) || 'dashboard';
}

function render() {
  const name = currentRoute();
  const view = document.getElementById('view');
  if (currentCleanup) { try { currentCleanup(); } catch (e) {} currentCleanup = null; }

  const renderFn = routes.get(name) || routes.get('dashboard');
  appState.set({ route: name });

  // update nav active
  document.querySelectorAll('.nav__item').forEach((n) =>
    n.classList.toggle('active', n.dataset.route === name));

  const result = renderFn(view, { params: {} });
  if (result && typeof result.cleanup === 'function') currentCleanup = result.cleanup;
  view.scrollTop = 0;
}

export function initRouter() {
  window.addEventListener('hashchange', render);
  if (!location.hash) location.hash = 'dashboard';
  render();
}

export function rerender() { render(); }