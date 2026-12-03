// Tiled processing with overlap to bound peak memory and avoid seams.
// Each tile is expanded by `overlap` px on all sides; the callback processes
// the expanded region. Overlap pixels are recomputed (deterministic) so no seams.

export function* tiles(w, h, tile, overlap) {
  const o = Math.max(0, overlap | 0);
  for (let by = 0; by < h; by += tile) {
    for (let bx = 0; bx < w; bx += tile) {
      const x0 = Math.max(0, bx - o);
      const y0 = Math.max(0, by - o);
      const x1 = Math.min(w, bx + tile + o);
      const y1 = Math.min(h, by + tile + o);
      yield { x0, y0, x1, y1, bx, by, bw: Math.min(tile, w - bx), bh: Math.min(tile, h - by) };
    }
  }
}

/** Extract a sub-rect RGBA from full data into a new array. */
export function extract(data, w, x0, y0, x1, y1) {
  const tw = x1 - x0, th = y1 - y0;
  const out = new Uint8ClampedArray(tw * th * 4);
  for (let y = 0; y < th; y++) {
    const s = ((y0 + y) * w + x0) * 4;
    out.set(data.subarray(s, s + tw * 4), y * tw * 4);
  }
  return { data: out, width: tw, height: th };
}

/** Write a sub-rect back into full data. */
export function write(data, w, x0, y0, sub) {
  const tw = sub.width, th = sub.height;
  for (let y = 0; y < th; y++) {
    const d = ((y0 + y) * w + x0) * 4;
    data.set(sub.data.subarray(y * tw * 4, y * tw * 4 + tw * 4), d);
  }
}

/** Run fn over tiles. fn(tileData, tw, th, ctx) may mutate tileData in place.
 *  onProgress(fraction) called per tile. shouldCancel() checked per tile. */
export function processTiled(full, w, h, { tile = 256, overlap = 0, fn, onProgress, shouldCancel }) {
  const total = Math.ceil(w / tile) * Math.ceil(h / tile);
  let done = 0;
  for (const t of tiles(w, h, tile, overlap)) {
    if (shouldCancel && shouldCancel()) throw new Error('cancelled');
    const sub = extract(full.data, w, t.x0, t.y0, t.x1, t.y1);
    fn(sub.data, sub.width, sub.height, t);
    write(full.data, w, t.x0, t.y0, sub);
    done++;
    if (onProgress) onProgress(done / total);
  }
}