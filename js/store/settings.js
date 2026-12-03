import { store } from './db.js';

export const DEFAULT_SETTINGS = {
  general: {
    language: 'ru',
    theme: 'dark',
    autosave: true,
    confirmOnClose: true,
  },
  performance: {
    mode: 'balanced',        // low | balanced | quality
    memorySaver: true,
    workerLimit: 2,
    tileSize: 256,
    gpuAcceleration: true,
    autoBackend: true,
  },
  processing: {
    defaultScale: 2,
    defaultQuality: 92,
    defaultFormat: 'image/png',
    defaultExportFolder: '',
  },
  privacy: {
    localProcessing: true,
    modelDownloadPermission: true,
  },
};

let cache = null;

function deepMerge(base, over) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const k of Object.keys(over || {})) {
    if (over[k] && typeof over[k] === 'object' && !Array.isArray(over[k]) && typeof base[k] === 'object') {
      out[k] = deepMerge(base[k], over[k]);
    } else out[k] = over[k];
  }
  return out;
}

export const settings = {
  async load() {
    try {
      const saved = await store.get('kv', 'settings');
      cache = deepMerge(DEFAULT_SETTINGS, saved || {});
    } catch (e) {
      cache = deepMerge(DEFAULT_SETTINGS, {});
    }
    return cache;
  },
  get data() { return cache || DEFAULT_SETTINGS; },
  get(path) {
    return path.split('.').reduce((o, k) => (o == null ? o : o[k]), this.data);
  },
  set(path, value) {
    const keys = path.split('.');
    let o = this.data;
    for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
    o[keys[keys.length - 1]] = value;
    if (this.data.general.autosave) this.save();
  },
  async save() {
    try { await store.set('kv', settings.data, 'settings'); } catch (e) { /* ignore */ }
  },
  async reset() {
    cache = deepMerge(DEFAULT_SETTINGS, {});
    await this.save();
    return cache;
  },
};