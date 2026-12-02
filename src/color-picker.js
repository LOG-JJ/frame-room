import { hexColor } from './caption-model.js';
import { onPresetMenu } from './editor-controls.js';
import { replaceListRows } from './motion.js';

const node = id => document.getElementById(id);
const bounds = (value, max) => Math.max(0, Math.min(max, Math.round(value)));
const rgb = hex => [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255);
const paletteDefaults = {
  frame: [
    ['#ffffff', '인화지 화이트'], ['#f1ebdf', '바라이타 웜'], ['#e6e0d2', '코튼 래그'],
    ['#8f9194', '뮤지엄 그레이'], ['#2a2b2d', '갤러리 차콜'], ['#0e0e0f', '매트 블랙'],
  ],
  ink: [['#1a1a1a', '검정'], ['#ffffff', '흰색']],
};
const paletteKey = 'frame-room.palettes.v1';
let palettes = {};
try { palettes = JSON.parse(localStorage.getItem(paletteKey)) || {}; } catch { /* Start with material presets. */ }
const dialog = node('colorDialog');
let config;
let hue = 0;
let saturation = 0;
let lightness = 100;
let current = '#ffffff';

function toHex(h, s, l) {
  const sat = s / 100;
  const lum = l / 100;
  const amplitude = sat * Math.min(lum, 1 - lum);
  return '#' + [0, 8, 4].map(offset => {
    const k = (offset + h / 30) % 12;
    const channel = lum - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(channel * 255).toString(16).padStart(2, '0');
  }).join('');
}

function setHex(hex, apply = true) {
  const [r, g, b] = rgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;
  if (delta) {
    const index = r === max ? (g - b) / delta : g === max ? 2 + (b - r) / delta : 4 + (r - g) / delta;
    hue = (Math.round(index * 60) + 360) % 360;
  }
  saturation = !delta ? 0 : bounds(delta * 100 / (1 - Math.abs(2 * l - 1)), 100);
  lightness = bounds(l * 100, 100);
  current = hex;
  refresh(apply, true);
}

function refresh(apply, animated = false) {
  node('pickerHex').value = current.toUpperCase();
  node('pickerHue').value = hue;
  node('pickerSaturation').value = saturation;
  node('pickerLightness').value = lightness;
  node('hueReadout').textContent = hue + '°';
  node('hueWheel').setAttribute('aria-valuenow', hue);
  node('hueWheel').style.setProperty('--hue-angle', hue + 'deg');
  node('hueWheel').style.setProperty('--selected-color', current);
  node('colorPlane').style.setProperty('--sample-hue', hue);
  node('colorPlane').setAttribute('aria-valuenow', saturation);
  node('colorPlane').setAttribute('aria-valuetext', '채도 ' + saturation + '%, 명도 ' + lightness + '%');
  node('colorIndicator').style.left = saturation + '%';
  node('colorIndicator').style.top = 100 - lightness + '%';
  if (apply) config.onChange(current, animated);
}

function setHsl(h, s, l, animated = false) {
  hue = (Math.round(h) % 360 + 360) % 360;
  saturation = bounds(s, 100);
  lightness = bounds(l, 100);
  current = toHex(hue, saturation, lightness);
  refresh(true, animated);
}

function palette() {
  return (Array.isArray(palettes[config.scope]) ? palettes[config.scope] : []).filter(entry => Array.isArray(entry) && hexColor(entry[0]));
}

function savePalette(entries) {
  palettes[config.scope] = entries;
  try { localStorage.setItem(paletteKey, JSON.stringify(palettes)); } catch { /* Keep presets during this session. */ }
  renderPalette();
}

function renderPalette() {
  const holder = node('colorPresets');
  const own = palette();
  const entries = [...(paletteDefaults[config.scope] ?? []), ...own];
  const rows = entries.map(([color, label], index) => {
    const row = document.createElement('div');
    row.className = 'saved-color';
    row.dataset.id = (index >= entries.length - own.length ? 'saved:' : 'built-in:') + color;
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = 'button bordered';
    const swatch = document.createElement('i');
    swatch.style.backgroundColor = color;
    apply.append(swatch, document.createTextNode(label || color.toUpperCase()));
    apply.title = color.toUpperCase();
    apply.addEventListener('click', () => setHex(color));
    row.append(apply);
    if (index >= entries.length - own.length) {
      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = '×';
      del.className = 'icon-btn';
      del.setAttribute('aria-label', (label || color) + ' 삭제');
      del.addEventListener('click', () => savePalette(palette().filter(entry => entry[0] !== color)));
      onPresetMenu(apply, label || color, () => [
        { label: '현재 색으로 바꾸기', disabled: current === color || palette().some(entry => entry[0] === current),
          run: () => savePalette(palette().map(entry => entry[0] === color ? [current, label] : entry)) },
        { label: '이름 변경', run: () => {
          const name = window.prompt('색상 이름', label || color);
          if (name !== null) savePalette(palette().map(entry => entry[0] === color ? [color, name.trim().slice(0, 24)] : entry));
        } },
        { label: '비우기', run: () => savePalette(palette().filter(entry => entry[0] !== color)) },
      ]);
      row.append(del);
    }
    return row;
  });
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'button bordered';
  add.dataset.id = 'save-current';
  add.textContent = '+ 현재 색상 저장';
  const maximum = config.scope === 'frame' ? 6 : 24;
  add.disabled = own.length >= maximum;
  add.title = add.disabled ? '기존 색상을 길게 눌러 바꾸거나 비울 수 있습니다.' : '';
  add.addEventListener('click', () => {
    if (!palette().some(entry => entry[0] === current)) savePalette([...palette(), [current, '']]);
  });
  replaceListRows(holder, [...rows, add]);
}

export function openColorPicker(options) {
  config = { scope: 'ink', initial: '#1a1a1a', ...options };
  node('colorTitle').textContent = config.title;
  node('resetColor').textContent = config.resetLabel ?? '초기화';
  const value = hexColor(config.value) || config.initial;
  setHex(value, false);
  renderPalette();
  dialog.showModal();
  node('pickerHex').focus();
}

for (const id of ['closeColor', 'doneColor']) node(id).addEventListener('click', () => dialog.close());
node('resetColor').addEventListener('click', () => {
  if (config.onReset) { config.onReset(); setHex(config.initial, false); }
  else setHex(config.initial);
});
node('randomColor').addEventListener('click', () => setHsl(Math.random() * 360, 30 + Math.random() * 60, 25 + Math.random() * 52, true));
node('pickerHex').addEventListener('change', ({ target }) => {
  const normalized = target.value.trim().replace(/^#?([\da-f])([\da-f])([\da-f])$/i, '#$1$1$2$2$3$3');
  const hex = hexColor(normalized.startsWith('#') ? normalized : '#' + normalized);
  if (hex) setHex(hex); else refresh(false);
});
for (const [id, update] of [
  ['pickerHue', number => setHsl(bounds(number, 359), saturation, lightness, true)],
  ['pickerSaturation', number => setHsl(hue, number, lightness, true)],
  ['pickerLightness', number => setHsl(hue, saturation, number, true)],
]) node(id).addEventListener('change', ({ target }) => Number.isFinite(target.valueAsNumber) ? update(target.valueAsNumber) : refresh(false));

for (const [id, update] of [
  ['hueWheel', (x, y) => setHsl(Math.atan2(x - .5, .5 - y) * 180 / Math.PI, saturation || 72, lightness === 0 || lightness === 100 ? 50 : lightness)],
  ['colorPlane', (x, y) => setHsl(hue, x * 100, (1 - y) * 100)],
]) {
  const control = node(id);
  function pointer(event) {
    const box = control.getBoundingClientRect();
    update((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
  }
  control.addEventListener('pointerdown', event => { control.setPointerCapture(event.pointerId); pointer(event); });
  control.addEventListener('pointermove', event => { if (control.hasPointerCapture(event.pointerId)) pointer(event); });
  control.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const delta = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 1;
    if (id === 'hueWheel') setHsl(hue + delta * (event.shiftKey ? 10 : 1), saturation, lightness);
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') setHsl(hue, saturation, lightness + delta);
    else setHsl(hue, saturation + delta, lightness);
  });
}
