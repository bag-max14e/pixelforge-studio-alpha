// Processing parameter schema + material presets.
// All ranges are real and map 1:1 to the image pipeline.

export const PARAM_DEFS = {
  // Geometry
  scale:        { group: 'Geometry', label: 'Масштаб', type: 'select', def: 2 },
  resample:     { group: 'Geometry', label: 'Алгоритм', type: 'select', def: 'lanczos' },
  // Detail group
  sharpness:    { group: 'Детализация', label: 'Резкость', type: 'range', min: 0, max: 100, def: 0 },
  detail:       { group: 'Детализация', label: 'Восстановление деталей', type: 'range', min: 0, max: 100, def: 0 },
  texture:      { group: 'Детализация', label: 'Текстура', type: 'range', min: 0, max: 100, def: 0 },
  edge:         { group: 'Детализация', label: 'Усиление краёв', type: 'range', min: 0, max: 100, def: 0 },
  deblur:       { group: 'Детализация', label: 'Устранение размытия', type: 'range', min: 0, max: 100, def: 0 },
  // Restoration
  denoise:      { group: 'Восстановление', label: 'Шумоподавление', type: 'range', min: 0, max: 100, def: 0 },
  deblock:      { group: 'Восстановление', label: 'Устранение JPEG-блоков', type: 'range', min: 0, max: 100, def: 0 },
  // Tone
  exposure:     { group: 'Тон и цвет', label: 'Экспозиция', type: 'range', min: -100, max: 100, def: 0 },
  brightness:   { group: 'Тон и цвет', label: 'Яркость', type: 'range', min: -100, max: 100, def: 0 },
  contrast:     { group: 'Тон и цвет', label: 'Контраст', type: 'range', min: -100, max: 100, def: 0 },
  highlights:   { group: 'Тон и цвет', label: 'Светлые участки', type: 'range', min: -100, max: 100, def: 0 },
  shadows:      { group: 'Тон и цвет', label: 'Тени', type: 'range', min: -100, max: 100, def: 0 },
  gamma:        { group: 'Тон и цвет', label: 'Гамма', type: 'range', min: 0.2, max: 3, step: 0.01, def: 1 },
  saturation:   { group: 'Тон и цвет', label: 'Насыщенность', type: 'range', min: -100, max: 100, def: 0 },
  vibrance:     { group: 'Тон и цвет', label: 'Сочность', type: 'range', min: -100, max: 100, def: 0 },
  temperature:  { group: 'Тон и цвет', label: 'Температура', type: 'range', min: -100, max: 100, def: 0 },
  tint:         { group: 'Тон и цвет', label: 'Оттенок', type: 'range', min: -100, max: 100, def: 0 },
};

export function defaultParams() {
  const p = {};
  for (const [k, d] of Object.entries(PARAM_DEFS)) p[k] = d.def;
  p.targetWidth = 0;
  p.targetHeight = 0;
  p.lockAspect = true;
  p.ai = false;
  p.aiModelId = 'pixelforge-sr-x3';
  return p;
}

// Material presets — tuned, conservative values (avoid over-sharpening)
export const PRESETS = [
  { id: 'none', name: 'Без обработки', desc: 'Только масштаб', icon: 'image',
    params: {} },
  { id: 'photo', name: 'Фото', desc: 'Универсальное улучшение', icon: 'image',
    params: { sharpness: 22, detail: 18, denoise: 12, contrast: 6, vibrance: 8, saturation: 3 } },
  { id: 'old', name: 'Старое фото', desc: 'Реставрация, зерно, царапины', icon: 'history',
    params: { denoise: 34, deblock: 18, sharpness: 18, detail: 24, contrast: 10, shadows: 14, vibrance: 10, temperature: 4 } },
  { id: 'blurry', name: 'Размытое фото', desc: 'Восстановление резкости', icon: 'eye',
    params: { deblur: 40, sharpness: 30, detail: 26, edge: 14, contrast: 8 } },
  { id: 'lowres', name: 'Низкое разрешение', desc: 'Детализация и текстура', icon: 'image',
    params: { detail: 34, texture: 22, sharpness: 20, denoise: 10, contrast: 6 } },
  { id: 'jpeg', name: 'JPEG-артефакты', desc: 'Устранение блоков сжатия', icon: 'spark',
    params: { deblock: 42, denoise: 22, sharpness: 16, detail: 16 } },
  { id: 'screenshot', name: 'Скриншот', desc: 'Текст и интерфейсы', icon: 'image',
    params: { resample: 'lanczos', sharpness: 28, edge: 30, detail: 14, contrast: 8 } },
  { id: 'anime', name: 'Аниме / иллюстрация', desc: 'Чёткие контуры, плоские цвета', icon: 'spark',
    params: { resample: 'bicubic', sharpness: 24, edge: 34, detail: 10, saturation: 6, deblock: 14 } },
  { id: 'portrait', name: 'Портрет', desc: 'Кожа, мягкость, детали глаз', icon: 'image',
    params: { denoise: 20, detail: 16, sharpness: 14, texture: 8, shadows: 8, vibrance: 6, temperature: 3 } },
  { id: 'landscape', name: 'Пейзаж', desc: 'Глубина, небо, детали', icon: 'image',
    params: { detail: 22, texture: 16, sharpness: 18, contrast: 10, vibrance: 14, saturation: 6, highlights: -10 } },
  { id: 'texture', name: 'Текстура / игра', desc: 'Материалы и поверхности', icon: 'batch',
    params: { detail: 28, texture: 30, sharpness: 22, contrast: 8 } },
];

export function applyPreset(params, presetId) {
  const preset = PRESETS.find((p) => p.id === presetId);
  const base = { ...params };
  // reset all ranges to default first
  for (const [k, d] of Object.entries(PARAM_DEFS)) {
    if (d.type === 'range') base[k] = d.def;
  }
  if (preset && preset.params) Object.assign(base, preset.params);
  return base;
}