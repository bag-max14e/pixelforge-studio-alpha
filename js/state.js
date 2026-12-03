// Minimal reactive store with subscribe/emit
class Store {
  constructor(initial = {}) {
    this._state = initial;
    this._subs = new Set();
  }
  get state() { return this._state; }
  set(patch) {
    this._state = { ...this._state, ...(typeof patch === 'function' ? patch(this._state) : patch) };
    this._emit();
  }
  update(fn) { this.set(fn(this._state)); }
  subscribe(fn) { this._subs.add(fn); return () => this._subs.delete(fn); }
  _emit() { for (const fn of this._subs) fn(this._state); }
}

export const appState = new Store({
  route: 'dashboard',
  // Current editing session
  image: null,        // { file, name, width, height, srcBitmap|img, srcUrl }
  video: null,        // { file, name, width, height, duration, fps, url }
  params: null,       // current processing params
  result: null,       // { canvas, blob, url, width, height }
  processing: false,
  progress: 0,
  batch: [],          // queue items
  batchRunning: false,
  aiModels: [],       // installed/available model descriptors
});

export default appState;