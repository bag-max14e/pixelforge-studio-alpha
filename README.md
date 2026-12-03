# PixelForge Studio

**Bring Every Pixel Back to Life.**

Профессиональная локальная студия улучшения фотографий и видео. Вся обработка
выполняется **на компьютере пользователя** — файлы никуда не отправляются.

## Возможности

- **Image Upscaler** — реальные алгоритмы ресемплинга (Nearest / Bilinear / Bicubic /
  Lanczos), восстановление деталей, шумоподавление, устранение JPEG-артефактов,
  коррекция тона и цвета, 11 пресетов под тип материала.
- **Before / After** — интерактивный разделитель, режим «рядом», зум и панорама.
- **Экспорт** — PNG / JPEG / WEBP с настройкой качества и прозрачностью.
- **AI Upscaling** — настоящий inference через ONNX Runtime Web (модели
  устанавливаются вручную, без «фейкового AI»).
- **Video Upscaler** — покадровая обработка, апскейл до 4K, **сохранение звука**
  (WebAudio), экспорт WebM/VP9 через MediaRecorder в реальном времени.
- **Batch Processing** — очередь с прогрессом, паузой, повтором сбоев.
- **History / Settings** — локальная история и настройки (IndexedDB).
- **Memory-safe** — тайловая обработка с overlap, один воркер, отмена вычислений,
  режим для слабого железа.

## Запуск (Linux Mint)

Нужен только Python 3 (без установки зависимостей):

```bash
cd "apskaler video and foto"
python3 -m http.server 8000
```

Откройте в браузере: <http://localhost:8000>

> Firefox / Chromium. Для AI-моделей и WebGPU нужен браузер с поддержкой
> WebGPU (Chrome/Edge). При отсутствии WebGPU используется WebGL2/Canvas2D.

## Архитектура

```
index.html
css/        — дизайн-система, layout, components, editor, animations, responsive
js/
  app.js    — bootstrap
  router.js — hash-роутинг
  state.js  — реактивное состояние
  engines/  — image / video / ai / export / backend
  processing/ — resampling, sharpening, denoise, color-correction, tiling, pipeline
  workers/  — image-worker (OffscreenCanvas)
  components/ — страницы и UI
  store/    — IndexedDB (db, settings, history)
  utils/    — dom, format, capabilities, files, notify
models/     — сюда помещаются .onnx модели (по запросу)
```

## Честные ограничения

- **AI**: в `models/` лежит **встроенная настоящая ONNX-модель** `pixelforge-sr-x3.onnx`
  (sub-pixel ×3, 718 байт, динамический размер). Устанавливается в один клик
  (**AI Models → Установить встроенную**), без интернета. Для запуска inference
  нужен **onnxruntime-web** (`ort.min.js`) — по умолчанию CDN, можно указать локальный
  путь офлайн. Без него приложение честно сообщает и переключается на Lanczos.
  Кнопка **«Загрузить свою модель (.onnx)»** — для своих моделей.
- **Видео**: экспорт — WebM/VP9 (MediaRecorder, реальное время). MP4/H.264 требует
  ffmpeg.wasm (не установлен). FPS оценивается; интерполяция кадров не
  реализована. Аудио сохраняется через WebAudio.
- **Память**: выход ограничен ~36 Мп (для ПК с 4 ГБ RAM). Больше — понятная ошибка
  с предложением уменьшить масштаб.

## GitHub / GitHub Pages

Проект статический — его можно выложить на GitHub и включить Pages:

```bash
git init
git add .
git commit -m "PixelForge Studio"
# создайте репозиторий на GitHub и:
git remote add origin https://github.com/<user>/pixelforge-studio.git
git push -u origin main
```
Затем в настройках репозитория: **Settings → Pages → Deploy from branch → main / root**.

- AI работает офлайн: `onnxruntime-web` уже лежит в `vendor/onnxruntime/`
  (однопоточный WASM — совместимо с Pages без COOP/COEP).
- Модель `models/pixelforge-sr-x3.onnx` в комплекте.
- Ничего не отправляется на сторонние серверы; всё локально.

## Лицензии

Код проекта — MIT. AI-модели — под их оригинальными лицензиями (см. карточки в
разделе AI Models). onnxruntime-web — MIT.