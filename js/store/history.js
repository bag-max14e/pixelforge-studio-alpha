import { store } from './db.js';

export const history = {
  async add(entry) {
    const rec = {
      id: (crypto.randomUUID && crypto.randomUUID()) || (Date.now() + '-' + Math.random().toString(36).slice(2)),
      ts: Date.now(),
      ...entry,
    };
    try { await store.put('history', rec); } catch (e) { /* ignore */ }
    return rec;
  },
  async all() {
    try {
      const items = await store.all('history');
      return items.sort((a, b) => b.ts - a.ts);
    } catch (e) { return []; }
  },
  async clear() {
    try { await store.clear('history'); } catch (e) { /* ignore */ }
  },
  async remove(id) {
    try { await store.delete('history', id); } catch (e) { /* ignore */ }
  },
  async count() {
    try { return await store.count('history'); } catch (e) { return 0; }
  },
};