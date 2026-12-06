// Pretendard is the UI font for Korean and Latin text; only the character subsets a page uses are downloaded.
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './styles.css';
import './studio.css';
import './motion.css';
import { captionFonts, captionPresets, restoreCaption } from './caption-model.js';
import { prepareCaptionAssets } from './caption-assets.js';
import { setupCaptionStudio } from './caption-studio.js';
import { openColorPicker } from './color-picker.js';
import { onPresetMenu, openNumberAdjuster } from './editor-controls.js';
import { setupCropPreview, setupLoupe, updateStageExif } from './stage-tools.js';
import { setupExportQueue, setupSizeEstimate } from './export-queue.js';
import {
  FORMATS, exportDimensions, geometry, renderCanvas, rotatedSize,
} from './render.js';
import { readCaptionExif } from './metadata.js';
import { isRawPhoto, rawExtensions, readRawPreview } from './raw-photo.js';
import { nefloHost } from './neflo-host.js';
import {
  animateList, attachIndicator, capturePaper, markMotionReady, measureList, paintRanges, playPaper, reducedMotion,
  refreshIndicators, replaceListRows, settlePaper, setupRanges, stopTween, swapPanel, swapTheme, tween,
} from './motion.js';

const icons = {
  brand: '<path d="M8 3H3v5m13-5h5v5m0 8v5h-5M8 21H3v-5"/>',
  moon: '<path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  eye: '<path d="M2 12s3.7-6 10-6 10 6 10 6-3.7 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.6"/>',
  left: '<path d="M4 4v6h6M4.2 10a8 8 0 1 1 1 7.5"/>',
  right: '<path d="M20 4v6h-6m5.8 0a8 8 0 1 0-1 7.5"/>',
  fit: '<path d="M8 4H4v4m12-4h4v4m0 8v4h-4M8 20H4v-4"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m3 16 4-4 3 3 5-5 6 6"/>',
  'chevron-left': '<path d="m14 6-6 6 6 6"/>',
  'chevron-right': '<path d="m10 6 6 6-6 6"/>',
  trash: '<path d="M4 7h16m-10 4v6m4-6v6M10 3h4l1 4M6 7l1 13h10l1-13"/>',
  swap: '<path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4"/>',
  edit: '<path d="m14 6 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z"/>',
  download: '<path d="M12 3v11m-4-4 4 4 4-4M5 15v5h14v-5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
};

const palettes = [
  ['#ffffff', '화이트'], ['#282c28', '다크'], ['#e7d7bf', '샌드'],
  ['#535454', '차콜'], ['#a5ad92', '세이지'],
];
const defaults = {
  mode: 'exif', theme: 'light',
  frame: {
    colors: { exif: '#ffffff', matte: '#ffffff', cinema: '#282c28' },
    matteCaptionOverlay: false,
    width: 5, matteWidth: 0, type: 'all', detail: false, customEdges: false, top: 5, bottom: 10, left: 5, right: 5, cinemaRatio: 2.39, crop: 50,
  },
  ratios: {
    matte: { preset: '4:5', width: 4, height: 5, flipped: false },
    cinema: { preset: 'original', width: 16, height: 9, flipped: false },
  },
  ratioDecimals: false, ratioPresets: { matte: [], cinema: [] },
  captions: restoreCaption(),
  output: {
    format: 'jpeg', lastLossy: 'jpeg', quality: 90, sizeMode: 'original', sizeValue: 2048, percent: 75,
    noUpscale: true, includeExif: false, includeIcc: true, alpha: false,
  },
};
const sizeLabels = new Intl.NumberFormat('ko-KR');
const storageKey = 'frame-room.settings.v1';
const element = id => document.getElementById(id);
const all = selector => [...document.querySelectorAll(selector)];
const inSet = (value, options, fallback) => options.includes(value) ? value : fallback;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const svg = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
const ratioPresets = ['original', '1:1', '4:5', '3:4', '3:2', '16:9', '9:16', 'custom'];
const settings = restoreSettings();
const state = { photos: [], selected: null, original: false, zoom: 1, pan: [0, 0], sampleLoad: 0, importGeneration: 0 };
const stage = element('stage');
const preview = element('preview');
const paper = element('paper');
let previewFrame = 0;
let pendingMotion = null;
// Zoom slider: while it moves the paper is scaled on the GPU; a sharp render follows when it rests.
let renderedZoom = 1;
let scrubbing = false;
let scrubTimer = 0;
const motionRank = { zoom: 1, morph: 2, exit: 3, slide: 4, rotate: 5 };
const filmNodes = new Map();
let toastTimer;
let captionStudio;
let captionAssetSignature;
let paintCrop;
const estimateSize = setupSizeEstimate();
const exportQueue = setupExportQueue({ notify });

function restoreSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { /* Use defaults. */ }
  const clean = structuredClone(defaults);
  if (matchMedia('(prefers-color-scheme: dark)').matches) clean.theme = 'dark';
  function restoreScalars(target, record) {
    for (const name of Object.keys(target)) {
      const value = record?.[name];
      if (typeof target[name] !== 'object' && typeof value === typeof target[name]) target[name] = value;
    }
  }
  restoreScalars(clean, saved);
  restoreScalars(clean.frame, saved.frame);
  restoreScalars(clean.frame.colors, saved.frame?.colors);
  clean.captions = restoreCaption(saved.captions);
  if (typeof saved.captions?.text === 'string' && !Array.isArray(saved.captions.lines) &&
      saved.frame?.width === 2 && !saved.frame.detail && !saved.frame.customEdges) {
    const { width, top, bottom, left, right } = defaults.frame;
    Object.assign(clean.frame, { width, top, bottom, left, right });
  }
  restoreScalars(clean.output, saved.output);
  for (const mode of Object.keys(clean.ratios)) {
    const ratio = clean.ratios[mode];
    restoreScalars(ratio, saved.ratios?.[mode]);
    ratio.preset = inSet(ratio.preset, ratioPresets, defaults.ratios[mode].preset);
    ratio.width = clamp(ratio.width, .1, 100);
    ratio.height = clamp(ratio.height, .1, 100);
  }
  for (const mode of ['matte', 'cinema']) {
    const records = Array.isArray(saved.ratioPresets) ? saved.ratioPresets : saved.ratioPresets?.[mode];
    if (Array.isArray(records)) clean.ratioPresets[mode] = records.slice(0, 8).filter(item =>
      item && [item.width, item.height].every(number => Number.isFinite(number) && number >= .1 && number <= 100)).map(item => (
      { width: item.width, height: item.height, label: typeof item.label === 'string' ? item.label.slice(0, 24) : '' }
    ));
  }
  for (const mode of Object.keys(clean.frame.colors)) {
    if (!/^#[\da-f]{6}$/i.test(clean.frame.colors[mode])) clean.frame.colors[mode] = defaults.frame.colors[mode];
  }
  clean.mode = inSet(clean.mode, Object.keys(clean.frame.colors), 'exif');
  clean.theme = inSet(clean.theme, ['light', 'dark'], 'light');
  clean.frame.type = inSet(clean.frame.type, ['all', 'bottom', 'none'], 'all');
  clean.frame.cinemaRatio = inSet(clean.frame.cinemaRatio, [1.85, 2, 2.39, 2.76], 2.39);
  for (const side of ['width', 'matteWidth', 'top', 'bottom', 'left', 'right', 'crop']) {
    clean.frame[side] = clamp(clean.frame[side], 0, side === 'crop' ? 100 : side === 'bottom' ? 25 : 12.5);
  }
  clean.output.format = inSet(clean.output.format, Object.keys(FORMATS), 'jpeg');
  clean.output.lastLossy = inSet(clean.output.lastLossy, ['jpeg', 'webp'], 'jpeg');
  clean.output.sizeMode = inSet(clean.output.sizeMode, ['original', 'long', 'short', 'percent'], 'original');
  clean.output.sizeValue = clamp(clean.output.sizeValue, 1, 16384);
  clean.output.percent = clamp(clean.output.percent, 1, 400);
  clean.output.quality = clamp(clean.output.quality, 1, 100);
  return clean;
}

function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify(settings)); } catch { /* Editing still works with storage disabled. */ }
}

function notify(message) {
  const toast = element('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3400);
}

function setTheme() {
  document.documentElement.dataset.theme = settings.theme;
  const theme = element('theme');
  theme.innerHTML = svg(settings.theme === 'dark' ? 'sun' : 'moon');
  theme.setAttribute('aria-label', settings.theme === 'dark' ? '밝은 테마' : '어두운 테마');
  document.querySelector('meta[name="theme-color"]').content = settings.theme === 'dark' ? '#0f100e' : '#f5f5f1';
  nefloHost?.setTheme(settings.theme);
}

function buildSwatches() {
  const holder = element('swatches');
  for (const [color, name] of palettes) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'swatch';
    button.dataset.color = color;
    button.innerHTML = '<span class="color-chip"></span><span>' + name + '</span>';
    button.firstElementChild.style.setProperty('--chip', color);
    button.addEventListener('click', () => {
      settings.frame.colors[settings.mode] = color;
      changed('morph');
    });
    holder.append(button);
  }
  const custom = document.createElement('label');
  custom.className = 'swatch';
  custom.id = 'customSwatch';
  custom.innerHTML = '<span class="color-chip">' + svg('plus') + '<input type="color" id="frameColor" aria-label="프레임 색 직접 지정"></span><span>직접 지정</span>';
  custom.querySelector('input').addEventListener('input', event => {
    settings.frame.colors[settings.mode] = event.target.value;
    changed();
  });
  holder.append(custom);
}

function syncControls() {
  const { mode, frame, ratios, captions, output } = settings;
  const isExif = mode === 'exif';
  const isCinema = mode === 'cinema';
  const overlay = isExif && frame.type === 'none';
  const currentColor = frame.colors[mode];
  for (const radio of all('[name="mode"]')) radio.checked = radio.value === mode;
  for (const radio of all('[name="format"]')) radio.checked = radio.value === output.format;
  let matched = false;
  for (const button of all('[data-color]')) {
    const active = button.dataset.color === currentColor;
    button.setAttribute('aria-pressed', String(active));
    matched ||= active;
  }
  element('customSwatch').classList.toggle('is-custom', !matched);
  element('customSwatch').style.setProperty('--chip', matched ? 'transparent' : currentColor);
  element('frameColor').value = currentColor;
  element('canvasControls').hidden = isExif;
  if (!isExif) {
    const ratio = ratios[mode];
    const parts = ratio.preset === 'custom' ? [] : ratio.preset.split(':');
    const ratioLabel = element('canvasRatio').querySelector('option[value="' + ratio.preset + '"]');
    for (const option of element('canvasRatio').options) {
      if (option.value.includes(':')) option.textContent = option.value === '4:5' ? '4:5 · 인스타' : option.value;
    }
    if (ratio.flipped && parts.length === 2) ratioLabel.textContent = parts.reverse().join(':');
    element('canvasRatio').value = ratio.preset;
    element('customRatio').hidden = ratio.preset !== 'custom';
    element('ratioDecimals').checked = settings.ratioDecimals;
    const display = value => settings.ratioDecimals ? value.toFixed(2) : String(value);
    element('ratioWidth').value = display(ratio.flipped ? ratio.height : ratio.width);
    element('ratioHeight').value = display(ratio.flipped ? ratio.width : ratio.height);
    if (ratio.preset === 'custom') paintRatioPresets();
    element('flipRatio').disabled = ratio.preset === 'original';
    element('flipRatio').setAttribute('aria-pressed', String(ratio.flipped));
  }
  element('cinemaControls').hidden = !isCinema;
  element('cinemaRatio').value = frame.cinemaRatio;
  element('crop').value = frame.crop;
  element('cropValue').textContent = frame.crop + '%';
  element('borderControls').hidden = isCinema;
  element('width').disabled = overlay || (isExif && frame.type === 'all' && frame.detail);
  const width = isExif ? frame.width : frame.matteWidth;
  element('width').value = width;
  element('widthValue').textContent = width + '%';
  element('frameTypeRow').hidden = !isExif;
  element('frameType').value = frame.type;
  element('detail').checked = frame.detail;
  element('detail').disabled = frame.type !== 'all';
  element('sideControls').hidden = !isExif || !frame.detail || frame.type !== 'all';
  for (const edge of ['Top', 'Bottom', 'Left', 'Right']) element('edge' + edge).value = frame[edge.toLowerCase()];
  element('captionEnabled').checked = captions.enabled[mode];
  element('matteCaptionControls').hidden = mode !== 'matte' || !captions.enabled.matte;
  element('matteCaptionPlacement').value = frame.matteCaptionOverlay ? 'overlay' : 'margin';
  const captionFont = captionFonts[captions.font]?.[0] ?? captions.fonts.find(font => font.id === captions.font)?.name ?? 'Barlow';
  element('captionHint').textContent = captions.enabled[mode]
    ? (captionPresets[captions.preset]?.label ?? '직접 구성') + ' · ' + captions.lines.length + '줄 · ' + captionFont
    : '이 모드의 캡션이 꺼져 있습니다.';
  element('qualityRow').hidden = output.format === 'png';
  element('lossless').checked = output.format === 'png';
  element('quality').value = output.quality;
  element('qualityValue').textContent = output.quality + '%';
  element('sizeMode').value = output.sizeMode;
  const percent = output.sizeMode === 'percent';
  element('resizeRow').hidden = output.sizeMode === 'original';
  element('sizeValue').value = percent ? output.percent : output.sizeValue;
  element('sizeValue').max = percent ? 400 : 16384;
  element('sizeUnit').textContent = percent ? '%' : 'px';
  element('noUpscaleRow').hidden = output.sizeMode === 'original';
  element('noUpscale').checked = output.noUpscale;
  element('includeExif').checked = output.includeExif;
  element('includeIcc').checked = output.includeIcc;
  element('alphaRow').classList.toggle('disabled-option', output.format === 'jpeg');
  element('alpha').disabled = output.format === 'jpeg';
  element('alpha').checked = output.alpha && output.format !== 'jpeg';
  element('alphaNote').hidden = !output.alpha || output.format !== 'jpeg';
  paintSizePresets();
  paintRanges(element('framePanel'));
  paintRanges(element('exportPanel'));
  refreshIndicators();
}

// motion: 'morph' animates the paper from its previous look; omit it for continuous input.
function changed(motion) {
  persist();
  syncControls();
  queuePreview(motion && { kind: motion });
  queueCaptionAssets();
}

function queueCaptionAssets() {
  const cap = settings.captions;
  const photo = state.selected;
  const isWebFont = cap.fonts.some(font => font.id === cap.font && font.source === 'google');
  const signature = JSON.stringify([photo?.id, cap.font, isWebFont ? cap.lines : cap.lines.map(line => line.weight),
    cap.mark.type, cap.mark.fileId, cap.mark.brand, isWebFont && [cap.upper, cap.format, cap.mark.text]]);
  if (signature === captionAssetSignature) return;
  captionAssetSignature = signature;
  prepareCaptionAssets(cap, photo ? [photo] : []).then(() => {
    queuePreview();
    captionStudio?.repaint();
  }).catch(() => { /* Use the bundled fallback while the requested font is unavailable. */ });
}

function queuePreview(motion) {
  if (motion && (!pendingMotion || motionRank[motion.kind] >= motionRank[pendingMotion.kind])) pendingMotion = motion;
  if (!previewFrame) previewFrame = requestAnimationFrame(updatePreview);
}

function dimensionsText(w, h) {
  return sizeLabels.format(w) + ' × ' + sizeLabels.format(h) + ' px';
}

function updatePreview() {
  previewFrame = 0;
  const motion = pendingMotion;
  pendingMotion = null;
  const photo = state.selected;
  const hasPhoto = Boolean(photo);
  const capture = motion ? capturePaper(preview, paper, stage) : null;
  if (capture) settlePaper(paper);
  if (capture && !hasPhoto) playPaper(paper, preview, capture, 'exit');
  paper.hidden = !hasPhoto;
  element('empty').hidden = hasPhoto;
  element('stageMeta').hidden = !hasPhoto;
  const name = photo?.name ?? pendingNefloName;
  element('filename').textContent = name || '사진 고르기';
  element('filename').title = name;
  element('outputFormat').textContent = FORMATS[settings.output.format].label;
  updateStageExif(photo, settings);
  paintCrop?.();
  for (const button of ['compare', 'fit', 'rotateLeft', 'rotateRight', 'zoom']) element(button).disabled = !hasPhoto;
  element('compare').setAttribute('aria-pressed', String(state.original && hasPhoto));
  element('compareLabel').textContent = state.original && hasPhoto ? '원본' : '미리보기';
  showZoom();
  element('save').disabled = !hasPhoto;
  element('saveAll').disabled = !state.photos.length;
  element('clear').disabled = !state.photos.length;
  element('previous').disabled = state.photos.length < 2;
  element('next').disabled = state.photos.length < 2;
  element('batchCount').textContent = state.photos.length ? state.photos.length + '장 · ZIP' : 'ZIP';
  if (!photo) {
    estimateSize(null);
    element('outputDimensions').textContent = '—';
    element('outputLimit').hidden = true;
    stage.classList.remove('is-zoomed');
    return;
  }
  const sourceLayout = geometry(photo, settings);
  const dimensions = exportDimensions(sourceLayout, settings);
  estimateSize(photo, settings, sourceLayout, dimensions);
  element('outputDimensions').textContent = dimensionsText(dimensions.w, dimensions.h);
  element('outputLimit').hidden = !dimensions.limited;
  const sourceLabel = photo.cameraPreview ? '내장 JPEG · ' : photo.raw ? 'RAW · 원본 ' : '원본 ';
  element('stageMeta').textContent = sourceLabel + dimensionsText(...rotatedSize(photo));
  const layout = state.original ? geometry(photo, settings, true) : sourceLayout;
  const inset = stage.clientWidth < 620 ? 64 : 116;
  const fit = Math.min(Math.max(80, stage.clientWidth - inset) / layout.w, Math.max(80, stage.clientHeight - inset) / layout.h);
  const w = Math.max(1, Math.round(layout.w * fit * state.zoom));
  const h = Math.max(1, Math.round(layout.h * fit * state.zoom));
  const density = Math.min(devicePixelRatio || 1, 2, 2700 / Math.max(w, h));
  preview.style.width = w + 'px';
  preview.style.height = h + 'px';
  preview.setAttribute('aria-label', (state.original ? '원본 사진 ' : '프레임을 적용한 사진 ') + photo.name);
  paper.classList.toggle('is-transparent', state.original || (settings.output.alpha && settings.output.format !== 'jpeg'));
  stage.classList.toggle('is-zoomed', state.zoom > 1);
  renderCanvas(preview, photo, settings, layout, { w: Math.max(1, Math.round(w * density)), h: Math.max(1, Math.round(h * density)) }, { original: state.original, preview: true });
  paper.style.scale = '';
  renderedZoom = state.zoom;
  updatePan(w, h);
  if (capture) playPaper(paper, preview, capture, motion.kind, motion.dir);
}

function clampPan(pan, w, h, zoom) {
  const limits = [w > stage.clientWidth ? (w - stage.clientWidth) / 2 + 12 : 0, h > stage.clientHeight ? (h - stage.clientHeight) / 2 + 12 : 0];
  return pan.map((value, index) => zoom > 1 ? clamp(value, -limits[index], limits[index]) : 0);
}

function updatePan(w = preview.offsetWidth, h = preview.offsetHeight) {
  state.pan = clampPan(state.pan, w, h, state.zoom);
  paper.style.setProperty('--paper-x', state.pan[0] + 'px');
  paper.style.setProperty('--paper-y', state.pan[1] + 'px');
}

function showZoom() {
  const slider = element('zoom');
  const percent = Math.round(state.zoom * 100);
  slider.value = percent;
  slider.setAttribute('aria-valuetext', percent + '%');
  element('zoomValue').textContent = percent + '%';
  paintRanges(slider.parentElement);
}

function scrubZoom(next, pivot = [0, 0], movement = [0, 0]) {
  if (!state.selected || next === state.zoom && !movement.some(Boolean)) return;
  if (!scrubbing) {
    scrubbing = true;
    settlePaper(paper);
    paper.classList.add('is-scrubbing');
  }
  // Keep the same point of the picture under the stage centre while the scale changes.
  const ratio = next / renderedZoom;
  state.pan = clampPan(state.pan.map((value, index) =>
    pivot[index] + (value - pivot[index]) * next / state.zoom + movement[index]),
  preview.offsetWidth * ratio, preview.offsetHeight * ratio, next);
  state.zoom = next;
  paper.style.scale = String(ratio);
  paper.style.setProperty('--paper-x', state.pan[0] / ratio + 'px');
  paper.style.setProperty('--paper-y', state.pan[1] / ratio + 'px');
  stage.classList.toggle('is-zoomed', next > 1);
  showZoom();
  clearTimeout(scrubTimer);
  scrubTimer = setTimeout(settleZoom, 180);
}

function settleZoom() {
  clearTimeout(scrubTimer);
  if (!scrubbing) return;
  scrubbing = false;
  if (previewFrame) { cancelAnimationFrame(previewFrame); previewFrame = 0; }
  updatePreview();
  requestAnimationFrame(() => paper.classList.remove('is-scrubbing'));
}

function resetView() {
  clearTimeout(scrubTimer);
  scrubbing = false;
  paper.classList.remove('is-scrubbing');
  state.zoom = 1;
  state.pan = [0, 0];
}

function selectPhoto(photo, motion) {
  const switched = state.selected !== photo;
  if (switched) resetView();
  state.selected = photo;
  for (const [id, item] of filmNodes) item.firstElementChild.setAttribute('aria-current', String(photo?.id === id));
  const item = photo && filmNodes.get(photo.id);
  if (item) {
    // Layout offsets, not client rects: the strip may be mid-animation.
    const track = element('filmTrack');
    const left = item.offsetLeft - 8;
    const right = item.offsetLeft + item.offsetWidth + 8;
    const target = left < track.scrollLeft ? left : right > track.scrollLeft + track.clientWidth ? right - track.clientWidth : null;
    if (target !== null) track.scrollTo({ left: target, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
  queuePreview(switched ? motion : undefined);
  queueCaptionAssets();
}

function slideTo(photo) {
  const from = state.photos.indexOf(state.selected);
  const to = state.photos.indexOf(photo);
  selectPhoto(photo, { kind: 'slide', dir: to < from ? -1 : 1 });
}

function stepPhoto(direction) {
  if (state.photos.length < 2) return;
  const index = state.photos.indexOf(state.selected);
  selectPhoto(state.photos[(index + direction + state.photos.length) % state.photos.length], { kind: 'slide', dir: direction });
}

function thumbTransform(photo) {
  return 'rotate(' + (photo.turn ?? photo.rotation) * 90 + 'deg) scale(' + (photo.rotation % 2 ? 1.83 : 1) + ')';
}

function filmItem(photo) {
  if (filmNodes.has(photo.id)) return filmNodes.get(photo.id);
  const item = document.createElement('li');
  item.className = 'photo-item';
  item.dataset.id = photo.id;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'thumb';
  button.dataset.id = photo.id;
  button.setAttribute('aria-label', photo.name);
  button.setAttribute('aria-current', String(state.selected === photo));
  button.title = photo.name;
  const image = document.createElement('img');
  image.src = photo.url;
  image.alt = '';
  image.loading = 'lazy';
  image.style.transform = thumbTransform(photo);
  const caption = document.createElement('small');
  caption.textContent = photo.name;
  button.append(image, caption);
  button.addEventListener('click', () => slideTo(photo));
  button.addEventListener('keydown', event => {
    if (!['Delete', 'Backspace'].includes(event.key)) return;
    event.preventDefault();
    removePhoto(photo);
    document.querySelector('.thumb[aria-current="true"]')?.focus();
  });
  const remove = document.createElement('button');
  remove.className = 'icon-btn remove-photo';
  remove.type = 'button';
  remove.title = '사진 빼기';
  remove.setAttribute('aria-label', photo.name + ' 사진 빼기');
  remove.innerHTML = svg('close');
  remove.addEventListener('click', () => removePhoto(photo));
  item.append(button, remove);
  filmNodes.set(photo.id, item);
  return item;
}

function renderFilm() {
  const list = element('photos');
  const track = element('filmTrack');
  const addTile = track.querySelector('.add-tile');
  const previous = [...list.children];
  const before = measureList(previous);
  const addBefore = addTile.getBoundingClientRect();
  const keep = new Set(state.photos.map(photo => photo.id));
  const leaving = previous.filter(item => !keep.has(item.dataset.id)).map(item => {
    filmNodes.delete(item.dataset.id);
    item.firstElementChild.setAttribute('aria-current', 'false');
    return [item, before.get(item.dataset.id)];
  });
  const nodes = state.photos.map(filmItem);
  if (nodes.length !== list.children.length - leaving.length || nodes.some((node, index) => list.children[index] !== node)) list.replaceChildren(...nodes);
  else for (const [item] of leaving) item.remove();
  animateList({ host: track, before, nodes, leaving, followers: [[addTile, addBefore]] });
  element('filmCount').textContent = state.photos.length;
  refreshIndicators();
}

function emptyMessage() {
  element('emptyTitle').textContent = '편집할 사진을 추가하세요';
  element('loadExamples').hidden = false;
}

function removePhoto(photo) {
  const index = state.photos.indexOf(photo);
  state.photos.splice(index, 1);
  URL.revokeObjectURL(photo.url);
  renderFilm();
  const next = state.photos[index] ?? state.photos[index - 1] ?? null;
  if (state.selected === photo) selectPhoto(next, next ? { kind: 'slide', dir: state.photos[index] ? 1 : -1 } : { kind: 'exit' });
  if (!state.photos.length) emptyMessage();
}

function clearPhotos() {
  state.sampleLoad++;
  state.importGeneration++;
  activeImport?.abort();
  for (const photo of state.photos) URL.revokeObjectURL(photo.url);
  state.photos = [];
  renderFilm();
  selectPhoto(null, { kind: 'exit' });
  element('importProgress').hidden = true;
  emptyMessage();
}

function rotatePhoto(direction) {
  const photo = state.selected;
  if (!photo) return;
  photo.rotation = (photo.rotation + direction + 4) % 4;
  // Thumbnails keep turning the same way instead of unwinding from 270° to 0°.
  photo.turn = (photo.turn ?? 0) + direction;
  resetView();
  const thumb = filmNodes.get(photo.id)?.querySelector('img');
  if (thumb) thumb.style.transform = thumbTransform(photo);
  queuePreview({ kind: 'rotate', dir: direction });
}

let nextPhotoId = 0;
async function decodePhoto(blob, name, sample = false, signal) {
  const developed = isRawPhoto(name) ? await readRawPreview(blob, signal) : null;
  signal?.throwIfAborted();
  const url = URL.createObjectURL(developed?.raster ?? blob);
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  try {
    await image.decode();
    if (!image.naturalWidth) throw new Error('Invalid image');
    const exif = developed?.exif ?? await readCaptionExif(blob);
    signal?.throwIfAborted();
    return {
      blob, name, sample, url, image, exif, rotation: 0, id: String(++nextPhotoId),
      ...(developed && {
        raw: true, cameraPreview: developed.cameraPreview,
        width: developed.width ?? image.naturalWidth, height: developed.height ?? image.naturalHeight,
      }),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

async function loadSamples() {
  const load = ++state.sampleLoad;
  element('emptyTitle').textContent = '예시 사진을 불러오는 중';
  element('loadExamples').hidden = true;
  const results = await Promise.allSettled(['coastline'].map(async name => {
    const filename = name + '.jpg';
    const response = await fetch(import.meta.env.BASE_URL + 'samples/' + filename);
    if (!response.ok) throw new Error('Sample unavailable');
    return decodePhoto(await response.blob(), filename, true);
  }));
  const samples = results.filter(result => result.status === 'fulfilled').map(result => result.value);
  if (load !== state.sampleLoad || state.photos.length) {
    for (const photo of samples) URL.revokeObjectURL(photo.url);
    return;
  }
  state.photos = samples;
  renderFilm();
  selectPhoto(samples[0] ?? null);
  if (!samples.length) {
    emptyMessage();
    notify('예시 사진을 불러오지 못했습니다.');
  }
}

let importQueue = Promise.resolve();
let activeImport;
let pendingNefloName = '';
async function loadNefloPhoto() {
  const layer = element('nefloImportPreview');
  const preview = element('nefloImportImage');
  const generation = state.importGeneration;
  let previewUrl;
  element('emptyTitle').textContent = 'RAW 파일을 불러오는 중';
  try {
    const source = await nefloHost.open();
    pendingNefloName = source.name;
    queuePreview();
    if (source.preview) {
      try {
        const jpeg = await fetch(source.preview);
        if (jpeg.ok) {
          previewUrl = URL.createObjectURL(await jpeg.blob());
          preview.src = previewUrl;
          await preview.decode();
          layer.hidden = false;
          if (!reducedMotion()) layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
        }
      } catch { /* Frame can import the original when the viewer preview has expired. */ }
    }
    const response = await fetch(source.photo);
    if (!response.ok) throw new Error('Source unavailable');
    const blob = await response.blob();
    if (generation === state.importGeneration) await enqueueFiles([new File([blob], source.name, { type: blob.type })]);
  } catch {
    if (generation === state.importGeneration && !state.photos.length) {
      emptyMessage();
      notify('NEFLO에서 사진을 불러오지 못했습니다.');
    }
  } finally {
    pendingNefloName = '';
    if (!state.selected) queuePreview();
    if (!layer.hidden && state.selected && !reducedMotion()) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      await layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out', fill: 'forwards' }).finished;
    }
    layer.hidden = true;
    preview.removeAttribute('src');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }
}

function enqueueFiles(files) {
  const batch = Array.from(files);
  if (!batch.length) return;
  const generation = state.importGeneration;
  state.sampleLoad++;
  importQueue = importQueue.then(async () => {
    if (generation !== state.importGeneration) return;
    const loaded = [];
    const controller = new AbortController();
    activeImport = controller;
    let rawError;
    const progress = element('importBar');
    progress.max = batch.length;
    element('importProgress').hidden = false;
    try {
      for (const [index, file] of batch.entries()) {
        progress.value = index;
        const raw = isRawPhoto(file.name);
        element('importLabel').textContent = (index + 1) + ' / ' + batch.length + ' · ' + (raw ? 'RAW 현상 중 · ' : '') + file.name;
        if (!raw && !/^image\/(jpeg|png|webp)$/i.test(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) continue;
        try { loaded.push(await decodePhoto(file, file.name, false, controller.signal)); }
        catch (error) { if (raw) rawError ??= error.message; }
        if (generation !== state.importGeneration) {
          for (const photo of loaded) URL.revokeObjectURL(photo.url);
          return;
        }
      }
    } finally {
      activeImport = null;
      element('importProgress').hidden = true;
    }
    if (loaded.length) {
      if (state.photos.every(photo => photo.sample)) {
        for (const photo of state.photos) URL.revokeObjectURL(photo.url);
        state.photos = [];
      }
      const showing = Boolean(state.selected);
      state.photos.push(...loaded);
      state.original = false;
      renderFilm();
      selectPhoto(loaded[0], showing ? { kind: 'slide', dir: 1 } : undefined);
    } else if (!state.photos.length) emptyMessage();
    const failed = batch.length - loaded.length;
    if (failed) notify(loaded.length ? loaded.length + '장 추가 · ' + failed + '장을 읽지 못했습니다.' : rawError ?? '사진을 읽지 못했습니다. JPG, PNG, WebP 또는 RAW 파일을 확인해 주세요.');
    else notify(loaded.length + '장을 추가했습니다.');
  });
  return importQueue;
}

function switchTab(tab) {
  const incoming = element(element(tab).getAttribute('aria-controls'));
  const outgoing = incoming.parentElement.querySelector('.panel-body:not([hidden])');
  swapPanel(outgoing, incoming, () => {
    for (const id of ['frameTab', 'exportTab']) {
      const button = element(id);
      const active = id === tab;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      const panel = element(button.getAttribute('aria-controls'));
      if (active && panel.hidden) {
        panel.classList.add('is-arriving');
        setTimeout(() => panel.classList.remove('is-arriving'), 300);
      }
      panel.hidden = !active;
    }
  });
}

function bindValue(id, update, event = 'change') {
  element(id).addEventListener(event, ({ target }) => {
    update(target.value, target.checked, target);
    // Discrete edits animate; dragging a slider follows the pointer directly.
    changed(event === 'change' ? 'morph' : undefined);
  });
}

function bindNumber(id, update, event = 'change') {
  bindValue(id, (value, _, input) => {
    if (Number.isFinite(input.valueAsNumber)) update(clamp(input.valueAsNumber, Number(input.min), Number(input.max)));
  }, event);
}

function activeRatio() {
  return settings.ratios[settings.mode];
}

function displayedRatio() {
  const ratio = activeRatio();
  const [width, height] = ratio.flipped ? [ratio.height, ratio.width] : [ratio.width, ratio.height];
  return { width, height };
}

function setCustomTerm(side, value) {
  const ratio = activeRatio();
  const term = ratio.flipped ? (side === 'width' ? 'height' : 'width') : side;
  ratio[term] = value;
}

function selectCanvasRatio(preset) {
  const ratio = activeRatio();
  if (preset === 'custom' && ratio.preset !== 'custom') {
    let [width, height] = ratio.preset.split(':').map(Number);
    if (ratio.preset === 'original') {
      const photo = state.selected;
      const [w, h] = photo ? rotatedSize(photo) : [16, 9];
      const common = [[1, 1], [4, 5], [5, 4], [3, 2], [2, 3], [3, 4], [4, 3], [16, 9], [9, 16]]
        .find(([a, b]) => Math.abs(a / b - w / h) < .001);
      [width, height] = common || (w >= h ? [Math.round(w * 100 / h) / 100, 1] : [1, Math.round(h * 100 / w) / 100]);
    } else if (ratio.flipped) [width, height] = [height, width];
    Object.assign(ratio, { width, height });
  }
  Object.assign(ratio, { preset, flipped: false });
}

function paintRatioPresets() {
  const holder = element('ratioPresets');
  const saved = settings.ratioPresets[settings.mode];
  element('saveRatio').disabled = saved.length >= 8;
  replaceListRows(holder, saved.map((entry, index) => {
    const item = document.createElement('span');
    item.dataset.id = entry.width + ':' + entry.height;
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'button bordered compact-button';
    control.textContent = entry.label || entry.width + ':' + entry.height;
    control.title = entry.width + ':' + entry.height;
    control.addEventListener('click', () => {
      Object.assign(activeRatio(), { preset: 'custom', width: entry.width, height: entry.height, flipped: false });
      changed('morph');
    });
    function deletePreset() { saved.splice(index, 1); changed(); }
    onPresetMenu(control, control.textContent, () => {
      const current = displayedRatio();
      return [
        { label: '현재 비율로 바꾸기', disabled: saved.some(item => item.width === current.width && item.height === current.height),
          run: () => { Object.assign(entry, current); changed(); } },
        { label: '이름 변경', run: () => {
          const label = window.prompt('비율 이름', entry.label || control.title);
          if (label !== null) { entry.label = label.trim().slice(0, 24); changed(); }
        } },
        { label: '비우기', run: deletePreset },
      ];
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-btn';
    remove.textContent = '×';
    remove.setAttribute('aria-label', control.textContent + ' 비율 삭제');
    remove.addEventListener('click', deletePreset);
    item.append(control, remove);
    return item;
  }));
}

function changeFormat(format) {
  settings.output.format = format;
  if (format !== 'png') settings.output.lastLossy = format;
  changed('morph');
}

// Crop presets and arrow keys glide the crop window instead of jumping to it.
let cropGoal = null;
function moveCrop(target) {
  const frame = settings.frame;
  const goal = clamp(target, 0, 100);
  cropGoal = goal;
  tween('crop', frame.crop, goal, (value, done) => {
    frame.crop = done ? goal : Math.round(value * 100) / 100;
    if (done) { cropGoal = null; changed(); return; }
    element('crop').value = frame.crop;
    element('cropValue').textContent = Math.round(frame.crop) + '%';
    paintRanges(element('cinemaControls'));
    queuePreview();
  });
}
function holdCrop() {
  stopTween('crop');
  cropGoal = null;
}

function paintSizePresets() {
  const output = settings.output;
  const presets = { long: [1080, 2048, 3840, 4096], short: [1080, 1440, 2160], percent: [25, 50, 75, 150, 200] };
  const values = presets[output.sizeMode];
  const holder = element('sizePresets');
  holder.hidden = !values;
  if (!values) return;
  const percent = output.sizeMode === 'percent';
  const key = percent ? 'percent' : 'sizeValue';
  holder.replaceChildren(...values.map(value => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button bordered compact-button';
    button.textContent = value + (percent ? '%' : ' px');
    button.setAttribute('aria-pressed', String(value === output[key]));
    button.addEventListener('click', () => { output[key] = value; changed('morph'); });
    return button;
  }));
}

function setupControls() {
  for (const node of all('[data-icon]')) node.innerHTML = svg(node.dataset.icon);
  buildSwatches();
  setTheme();
  setupRanges();
  const tabs = document.querySelector('.inspector > .tabs');
  attachIndicator(tabs, () => tabs.querySelector('[aria-selected="true"]'));
  const modes = document.querySelector('.modes');
  attachIndicator(modes, () => modes.querySelector('input:checked')?.closest('.mode'), 'soft');
  const formats = document.querySelector('#exportPanel .segments');
  attachIndicator(formats, () => formats.querySelector('input:checked')?.closest('label'));
  const swatches = element('swatches');
  attachIndicator(swatches, () => swatches.querySelector('.swatch[aria-pressed="true"] .color-chip, .swatch.is-custom .color-chip'), 'ring');
  // The selection ring glides between thumbnails instead of jumping.
  attachIndicator(element('filmTrack'), () => element('photos').querySelector('.thumb[aria-current="true"]'), 'thumb-ring');
  element('frameColors').addEventListener('click', () => openColorPicker({
    title: '프레임 색', scope: 'frame', value: settings.frame.colors[settings.mode], initial: '#ffffff',
    resetLabel: '흰색으로', onChange: (color, animated) => {
      settings.frame.colors[settings.mode] = color;
      changed(animated ? 'morph' : undefined);
    },
  }));
  syncControls();
  element('theme').addEventListener('click', () => swapTheme(() => {
    settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
    persist();
    setTheme();
  }));
  const files = element('files');
  files.accept += ',' + rawExtensions.join(',');
  for (const node of all('[data-open-files]')) node.addEventListener('click', () => files.click());
  element('files').addEventListener('change', event => {
    enqueueFiles(event.target.files);
    event.target.value = '';
  });
  element('loadExamples').addEventListener('click', loadSamples);
  element('clear').addEventListener('click', clearPhotos);
  element('previous').addEventListener('click', () => stepPhoto(-1));
  element('next').addEventListener('click', () => stepPhoto(1));
  element('rotateLeft').addEventListener('click', () => rotatePhoto(-1));
  element('rotateRight').addEventListener('click', () => rotatePhoto(1));
  element('fit').addEventListener('click', () => { resetView(); queuePreview({ kind: 'zoom' }); });
  element('zoom').addEventListener('input', event => scrubZoom(Number(event.target.value) / 100));
  element('zoom').addEventListener('change', settleZoom);
  element('compare').addEventListener('click', () => {
    state.original = !state.original;
    queuePreview({ kind: 'morph' });
  });
  element('save').addEventListener('click', () => { if (state.selected) exportQueue.enqueue([state.selected], settings, false); });
  element('saveAll').addEventListener('click', () => exportQueue.enqueue(state.photos, settings, true));

  const { frame, output } = settings;
  for (const node of all('[name="mode"]')) node.addEventListener('change', () => {
    holdCrop();
    settings.mode = node.value;
    state.original = false;
    changed('morph');
  });
  for (const node of all('[name="format"]')) node.addEventListener('change', () => {
    changeFormat(node.value);
  });
  bindValue('canvasRatio', selectCanvasRatio);
  element('flipRatio').addEventListener('click', () => { activeRatio().flipped = !activeRatio().flipped; changed('morph'); });
  bindNumber('ratioWidth', value => setCustomTerm('width', value));
  bindNumber('ratioHeight', value => setCustomTerm('height', value));
  for (const [id, side, label] of [['dialRatioWidth', 'width', '가로 비율'], ['dialRatioHeight', 'height', '세로 비율']]) {
    element(id).addEventListener('click', () => openNumberAdjuster({
      title: label, value: displayedRatio()[side], min: .1, max: 50, precision: 2,
      coarse: settings.ratioDecimals ? 1 : 5, fine: settings.ratioDecimals ? .01 : 1,
      onChange: value => { setCustomTerm(side, value); changed(); },
    }));
  }
  bindValue('ratioDecimals', (_, checked) => { settings.ratioDecimals = checked; });
  element('saveRatio').addEventListener('click', () => {
    const { width, height } = displayedRatio();
    const saved = settings.ratioPresets[settings.mode];
    if (saved.length >= 8) return;
    if (saved.some(entry => entry.width === width && entry.height === height)) { notify('이미 저장한 비율입니다.'); return; }
    saved.push({ width, height, label: '' });
    changed();
  });
  bindValue('cinemaRatio', value => { frame.cinemaRatio = Number(value); });
  bindNumber('crop', value => { holdCrop(); frame.crop = value; }, 'input');
  for (const control of all('[data-crop]')) control.addEventListener('click', () => moveCrop(Number(control.dataset.crop)));
  bindNumber('width', value => { frame[settings.mode === 'exif' ? 'width' : 'matteWidth'] = value; }, 'input');
  bindValue('frameType', value => { frame.type = value; });
  bindValue('detail', (_, checked) => {
    if (checked && !frame.detail && !frame.customEdges) {
      frame.top = frame.left = frame.right = frame.width;
      frame.bottom = frame.width * 2;
    }
    frame.detail = checked;
  });
  for (const edge of ['Top', 'Bottom', 'Left', 'Right']) {
    bindNumber('edge' + edge, value => { frame[edge.toLowerCase()] = value; frame.customEdges = true; });
  }
  bindValue('captionEnabled', (_, checked) => { settings.captions.enabled[settings.mode] = checked; });
  bindValue('matteCaptionPlacement', value => { frame.matteCaptionOverlay = value === 'overlay'; });
  bindNumber('quality', value => { output.quality = value; }, 'input');
  element('lossless').addEventListener('change', event => changeFormat(event.target.checked ? 'png' : output.lastLossy));
  bindValue('sizeMode', value => { output.sizeMode = value; });
  bindNumber('sizeValue', value => { output[output.sizeMode === 'percent' ? 'percent' : 'sizeValue'] = Math.round(value); });
  for (const key of ['noUpscale', 'includeExif', 'includeIcc', 'alpha']) bindValue(key, (_, checked) => { output[key] = checked; });

  for (const id of ['frameTab', 'exportTab']) {
    const tab = element(id);
    tab.addEventListener('click', () => switchTab(id));
    tab.addEventListener('keydown', event => {
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 'frameTab' : event.key === 'End' || id === 'frameTab' ? 'exportTab' : 'frameTab';
      switchTab(next);
      element(next).focus();
    });
  }
  document.addEventListener('keydown', event => {
    if (document.querySelector('dialog[open]') || event.ctrlKey || event.metaKey || event.altKey ||
      event.defaultPrevented || event.target.closest('input, select, textarea')) return;
    if (event.key === 'ArrowLeft') stepPhoto(-1);
    if (event.key === 'ArrowRight') stepPhoto(1);
    if (['1', '2', '3'].includes(event.key)) all('[name="mode"]')[Number(event.key) - 1]?.click();
    if (settings.mode === 'cinema' && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      moveCrop((cropGoal ?? settings.frame.crop) + (event.key === 'ArrowDown' ? 8 : -8));
    }
    if (event.key.toLowerCase() === 'o') element('compare').click();
    if (event.key === '0') element('fit').click();
  });
}

function setupStage() {
  paintCrop = setupCropPreview({ getPhoto: () => state.selected, getSettings: () => settings, onPosition: position => {
    holdCrop();
    settings.frame.crop = position;
    changed();
  } });
  const stopLoupe = setupLoupe({
    getPhoto: () => state.selected, getSettings: () => settings, getZoom: () => state.zoom, getOriginal: () => state.original,
  });
  new ResizeObserver(queuePreview).observe(stage);
  let drag;
  let swipe;
  let pinch;
  const touches = new Map();

  function measurePinch() {
    const [a, b] = touches.values();
    return { distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      center: [(a.x + b.x) / 2, (a.y + b.y) / 2] };
  }
  function settleSwipe(commit) {
    const current = swipe;
    swipe = null;
    if (!current?.distance) return;
    if (commit) {
      stepPhoto(current.distance < 0 ? 1 : -1);
    } else {
      paper.style.setProperty('--paper-x', '0px');
      if (!reducedMotion()) paper.animate(
        [{ translate: current.distance + 'px 0px' }, { translate: '0px 0px' }],
        { id: 'photo-swipe-return', duration: 200, easing: 'cubic-bezier(.2,0,0,1)' },
      );
    }
  }

  stage.addEventListener('pointerdown', event => {
    if (!state.selected) return;
    if (event.pointerType === 'touch') {
      if (touches.size >= 2) return;
      if (!touches.size && !event.target.closest('#paper')) return;
      for (const animation of paper.getAnimations()) if (animation.id === 'photo-swipe-return') animation.cancel();
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      stage.setPointerCapture(event.pointerId);
      if (touches.size === 2) {
        stopLoupe();
        drag = null;
        settleSwipe(false);
        pinch = measurePinch();
      } else if (touches.size === 1 && state.zoom <= 1 && state.photos.length > 1) {
        swipe = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
      }
    }
    if (state.zoom <= 1 || event.button !== 0 || !event.isPrimary) return;
    if (touches.size > 1) return;
    drag = { id: event.pointerId, point: [event.clientX, event.clientY], start: state.pan.slice() };
    stage.setPointerCapture(event.pointerId);
    stage.classList.add('is-panning');
  });
  stage.addEventListener('pointermove', event => {
    if (touches.has(event.pointerId)) {
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch && touches.size >= 2) {
        const next = measurePinch();
        const bounds = stage.getBoundingClientRect();
        const pivot = [pinch.center[0] - bounds.left - bounds.width / 2, pinch.center[1] - bounds.top - bounds.height / 2];
        const movement = next.center.map((point, index) => point - pinch.center[index]);
        const slider = element('zoom');
        scrubZoom(clamp(state.zoom * next.distance / pinch.distance, Number(slider.min) / 100, Number(slider.max) / 100), pivot, movement);
        pinch = next;
        return;
      }
      if (swipe?.id === event.pointerId) {
        const x = event.clientX - swipe.x;
        const y = event.clientY - swipe.y;
        if (!swipe.started && (Math.abs(x) < 9 || Math.abs(x) < Math.abs(y) * 1.35)) return;
        swipe.started = true;
        stopLoupe();
        swipe.distance = clamp(x, -stage.clientWidth, stage.clientWidth);
        paper.style.setProperty('--paper-x', swipe.distance + 'px');
        return;
      }
    }
    if (drag?.id !== event.pointerId) return;
    state.pan = [event.clientX, event.clientY].map((point, index) => drag.start[index] + point - drag.point[index]);
    updatePan();
  });
  function finishPointer(event) {
    if (drag?.id === event.pointerId) { drag = null; stage.classList.remove('is-panning'); }
    if (!touches.delete(event.pointerId)) return;
    if (pinch && touches.size < 2) {
      pinch = null;
      settleZoom();
      const remaining = touches.entries().next().value;
      if (remaining && state.zoom > 1) {
        const [id, point] = remaining;
        drag = { id, point: [point.x, point.y], start: state.pan.slice() };
      }
    }
    if (swipe?.id === event.pointerId) {
      const threshold = clamp(stage.clientWidth * .17, 48, 130);
      settleSwipe(event.type === 'pointerup' && Math.abs(swipe.distance) >= threshold);
    }
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(type, finishPointer);

  let hoverDepth = 0;
  const isFiles = event => Array.from(event.dataTransfer?.types ?? []).includes('Files');
  window.addEventListener('dragenter', event => {
    if (!isFiles(event)) return;
    event.preventDefault();
    hoverDepth++;
    element('drop').hidden = false;
  });
  window.addEventListener('dragover', event => {
    if (!isFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', event => {
    if (!hoverDepth || !isFiles(event)) return;
    if (--hoverDepth === 0) element('drop').hidden = true;
  });
  window.addEventListener('drop', event => {
    if (!isFiles(event)) return;
    event.preventDefault();
    hoverDepth = 0;
    element('drop').hidden = true;
    enqueueFiles(event.dataTransfer.files);
  });
}

setupControls();
captionStudio = setupCaptionStudio({ getSettings: () => settings, getPhoto: () => state.selected, onChange: () => changed(), notify });
const studioTabs = document.querySelector('.studio-tabs');
attachIndicator(studioTabs, () => studioTabs.querySelector('[aria-selected="true"]'));
const studioPresets = element('studioPresets');
attachIndicator(studioPresets, () => studioPresets.querySelector('[aria-pressed="true"]'), 'soft');
setupStage();
queuePreview();
if (nefloHost) {
  document.documentElement.dataset.neflo = '';
  const back = element('nefloBack');
  back.hidden = false;
  back.addEventListener('click', nefloHost.close);
  const topDialog = () => [...document.querySelectorAll('dialog[open]')].at(-1);
  let backTarget;
  let backReturn;
  function clearBack(animate = true) {
    const target = backTarget;
    backTarget = null;
    if (!target) return;
    const from = { transform: target.style.transform, opacity: target.style.opacity };
    target.style.removeProperty('transform');
    target.style.removeProperty('opacity');
    if (animate && !reducedMotion()) backReturn = target.animate([from, { transform: 'none', opacity: 1 }], {
      duration: 165, easing: 'ease-out',
    });
  }
  window.previewNefloFrameBack = (progress, direction) => {
    if (reducedMotion()) return;
    backReturn?.cancel();
    const target = topDialog() ?? document.body;
    if (target !== backTarget) clearBack(false);
    backTarget = target;
    target.style.transform = `translateX(${direction * 32 * progress}px) scale(${1 - 0.045 * progress})`;
    target.style.opacity = String(1 - 0.27 * progress);
  };
  window.clearNefloFrameBack = () => clearBack();
  window.dismissNefloFrameDialog = () => {
    const dialog = topDialog();
    if (!dialog) return false;
    clearBack();
    if (dialog.requestClose) dialog.requestClose();
    else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    return true;
  };
  loadNefloPhoto();
} else {
  loadSamples();
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + 'service-worker.js', { updateViaCache: 'none' })
      .catch(error => console.warn('오프라인 사용을 준비하지 못했습니다.', error));
  }
}
markMotionReady();
