// Minimal IndexedDB wrapper (no deps)
const DB_NAME = 'pixelforge';
const DB_VERSION = 1;
let _dbPromise = null;

function open() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('history')) {
        const s = db.createObjectStore('history', { keyPath: 'id' });
        s.createIndex('ts', 'ts');
      }
      if (!db.objectStoreNames.contains('models')) db.createObjectStore('models', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return _dbPromise;
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    try { out = fn(s); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(out && out.__req ? out.__req.result : out);
    t.onerror = () => reject(t.error);
  }));
}

function reqWrap(request) { return { __req: request }; }

export const store = {
  async get(store, key) {
    return tx(store, 'readonly', (s) => reqWrap(s.get(key)));
  },
  async set(store, key, value) {
    return tx(store, 'readwrite', (s) => reqWrap(s.put(value, key)));
  },
  async put(store, value) {
    return tx(store, 'readwrite', (s) => reqWrap(s.put(value)));
  },
  async delete(store, key) {
    return tx(store, 'readwrite', (s) => reqWrap(s.delete(key)));
  },
  async clear(store) {
    return tx(store, 'readwrite', (s) => reqWrap(s.clear()));
  },
  async all(store) {
    return open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(store, 'readonly');
      const r = t.objectStore(store).getAll();
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  },
  async count(store) {
    return open().then((db) => new Promise((resolve, reject) => {
      const r = db.transaction(store, 'readonly').objectStore(store).count();
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  },
};