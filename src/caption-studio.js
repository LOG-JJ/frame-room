import {
  captionFields, captionFonts, captionLine, captionPresets, captionSeparators, exifFieldKeys, makeCaption, tokenValue,
} from './caption-model.js';
import {
  addLocalCaptionFont, brandImageUrl, captionBrands, captionLogo, forgetCaptionFont, googleCatalog, googleCssUrl,
  loadCaptionFont, removeCaptionAsset, storeCaptionAsset, validateLogo,
} from './caption-assets.js';
import { captionBand } from './caption-render.js';
import { openColorPicker } from './color-picker.js';
import { openNumberAdjuster } from './editor-controls.js';
import { geometry, renderCanvas } from './render.js';
import { capturePaper, curves, flip, playPaper, reducedMotion, replaceListRows, settlePaper, swapPanel } from './motion.js';

const element = id => document.getElementById(id);
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};
function button(text, action, className = 'button bordered', label = '') {
  const node = el('button', text, className);
  node.type = 'button';
  if (label) node.setAttribute('aria-label', label);
  node.addEventListener('click', action);
  return node;
}
function textInput(value, callback, label, max = 120) {
  const node = el('input');
  node.type = 'text';
  node.value = value;
  node.maxLength = max;
  node.setAttribute('aria-label', label);
  node.addEventListener('input', () => callback(node.value));
  return node;
}
function labeled(label, node, className = 'studio-control') {
  const field = el('label', '', className);
  node.setAttribute('aria-label', label);
  field.append(el('span', label), node);
  return field;
}
function options(select, values, selected) {
  select.replaceChildren(...values.map(([value, text]) => new Option(text, value)));
  select.value = selected;
  return select;
}
function selectField(label, values, selected, action) {
  const select = options(el('select'), values, selected);
  select.addEventListener('change', () => action(select.value));
  return labeled(label, select);
}
function checkField(label, value, action) {
  const check = el('input');
  check.type = 'checkbox';
  check.checked = value;
  check.addEventListener('change', () => action(check.checked));
  const field = el('label', '', 'check');
  field.append(check, document.createTextNode(label));
  return field;
}
function numberField(label, value, min, max, action, type = 'range', suffix = '%') {
  const input = el('input');
  input.type = type;
  input.min = min;
  input.max = max;
  input.value = value;
  input.setAttribute('aria-label', label);
  if (type === 'number') {
    input.addEventListener('change', () => {
      input.value = Number.isFinite(input.valueAsNumber) ? Math.min(max, Math.max(min, input.valueAsNumber)) : value;
      action(input.valueAsNumber);
    });
    return labeled(label, input);
  }
  const field = el('label', '', 'studio-range');
  const heading = el('span', label);
  const display = el('output', value + suffix);
  display.setAttribute('aria-hidden', 'true');
  heading.append(display);
  field.append(heading, input);
  input.addEventListener('input', () => {
    display.textContent = input.value + suffix;
    action(input.valueAsNumber);
  });
  return field;
}
function colorButton(label, color, action) {
  const node = button(label, action);
  const chip = el('i', '', 'studio-color-chip');
  if (color) chip.style.background = color;
  node.prepend(chip);
  return node;
}
const alignments = [['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽']];
// Pointer drags, typing and slider input update continuously; everything else is a discrete edit.
const discreteEvents = new Set(['click', 'change', 'drop', 'pointerup']);
const isDiscrete = () => discreteEvents.has(globalThis.event?.type);

export function setupCaptionStudio({ getSettings, getPhoto, onChange, notify }) {
  const dialog = element('captionDialog');
  const fontDialog = element('fontSearchDialog');
  const preview = element('studioCanvas');
  const caption = () => getSettings().captions;
  let dragged;
  let frameRequest = 0;
  let activePanel = 'studioLines';
  let fontCatalog = [];
  let fontLimit = 45;
  let googleRequest;
  let loadedCatalog = false;
  let queryTimer;
  const liveFontPreviews = new Set();
  const dropTargets = new WeakMap();
  let captionZoom = false;
  let fadePreview = false;
  // The line the person just moved; its card lifts while the lines trade places.
  let movedLine = null;
  let touchDrop = null;
  // Rendered nodes remember the caption object they show so re-renders can animate by identity.
  const nodeKeys = new WeakMap();
  const addKeys = new WeakMap();
  const addKeyFor = line => { if (!addKeys.has(line)) addKeys.set(line, {}); return addKeys.get(line); };

  function repaint() {
    if (!dialog.open || frameRequest) return;
    frameRequest = requestAnimationFrame(() => {
      frameRequest = 0;
      const photo = getPhoto();
      const capture = fadePreview && photo ? capturePaper(preview, preview, element('studioPreview')) : null;
      fadePreview = false;
      if (capture) settlePaper(preview);
      element('studioEmpty').hidden = Boolean(photo);
      preview.hidden = !photo;
      if (!photo) return;
      const settings = getSettings();
      const layout = geometry(photo, settings);
      const band = captionBand(layout, settings.captions);
      const cropHeight = captionZoom ? Math.min(layout.h, Math.max(layout.h * .28, (band?.height ?? 0) * 1.9)) : layout.h;
      const maxY = layout.h - cropHeight;
      const edgeY = settings.captions.place === 'top' ? 0 : maxY;
      const y = band?.overlay ? Math.max(0, Math.min(maxY, band.center - cropHeight / 2)) : edgeY;
      const view = { x: 0, y, w: layout.w, h: cropHeight };
      const width = Math.max(80, element('studioPreview').clientWidth - 28);
      const factor = Math.min(width / view.w, 280 / view.h);
      const w = Math.max(1, Math.floor(view.w * factor));
      const h = Math.max(1, Math.floor(view.h * factor));
      const density = Math.min(devicePixelRatio || 1, 2);
      preview.style.width = w + 'px';
      preview.style.height = h + 'px';
      renderCanvas(preview, photo, settings, layout, { w: Math.floor(w * density), h: Math.floor(h * density) }, { preview: true, forceCaption: true, view });
      if (capture) playPaper(preview, preview, capture, 'morph');
    });
  }
  function changed({ custom = true, rebuild = false } = {}) {
    if (isDiscrete()) fadePreview = true;
    if (custom) caption().preset = 'custom';
    markPreset();
    if (rebuild) renderPanel();
    onChange();
    repaint();
  }
  function set(object, field, value, rebuild = false) {
    object[field] = value;
    changed({ rebuild });
  }
  function markPreset() {
    for (const control of element('studioPresets').children) {
      control.setAttribute('aria-pressed', String(control.dataset.preset === caption().preset));
    }
  }
  function applyPreset(preset, reset = false) {
    getSettings().captions = makeCaption(preset, caption(), reset);
    changed({ custom: false, rebuild: true });
  }
  for (const [key, preset] of Object.entries(captionPresets)) {
    const control = button(preset.label, () => applyPreset(key), 'studio-preset');
    control.prepend(el('i', '', 'preset-diagram'));
    control.dataset.preset = key;
    element('studioPresets').append(control);
  }

  function addToken(line, token) {
    if (line.tokens.length >= 40) { notify('한 줄에 항목을 40개까지 넣을 수 있습니다.'); return; }
    line.tokens.push(token);
    changed({ rebuild: true });
  }
  function move(list, from, to) {
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return;
    list.splice(to, 0, ...list.splice(from, 1));
    changed({ rebuild: true });
  }
  function dragHandle(node, data, keyboard) {
    node.draggable = true;
    node.addEventListener('dragstart', event => {
      dragged = data;
      event.dataTransfer.setData('application/x-frame-caption', String(data.index));
      event.dataTransfer.effectAllowed = 'move';
      event.stopPropagation();
    });
    node.addEventListener('dragend', () => { dragged = null; });
    node.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      keyboard(event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1);
    });
    let touch;
    function targetAt(event) {
      let target = document.elementFromPoint(event.clientX, event.clientY);
      while (target && target !== dialog) {
        const descriptor = dropTargets.get(target);
        if (descriptor?.accepts(data)) return { target, descriptor };
        target = target.parentElement;
      }
    }
    function updateDropTarget(point) {
      const destination = targetAt(point)?.target;
      if (destination === touch.destination) return;
      touch.destination?.classList.remove('studio-drop-target');
      destination?.classList.add('studio-drop-target');
      touch.destination = destination;
    }
    function scrollNearEdge(now) {
      if (!touch?.ghost || !dialog.open) return;
      const rail = touch.rail;
      const dt = Math.min(now - touch.lastFrame, 32) / 1000;
      touch.lastFrame = now;
      if (rail && dt > 0) {
        const bounds = rail.getBoundingClientRect();
        const edge = Math.min(68, bounds.height / 4);
        const top = touch.point.clientY - bounds.top;
        const bottom = bounds.bottom - touch.point.clientY;
        const distance = top < edge ? top - edge : bottom < edge ? edge - bottom : 0;
        const speed = Math.max(-1, Math.min(1, distance / edge)) * 650;
        const before = rail.scrollTop;
        if (speed) {
          rail.scrollTop += speed * dt;
          if (before !== rail.scrollTop) updateDropTarget(touch.point);
        }
      }
      touch.frame = requestAnimationFrame(scrollNearEdge);
    }
    node.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' || !event.isPrimary) return;
      const item = node.closest(data.kind === 'line' ? '.studio-line' : '.studio-token');
      if (item.classList.contains('studio-drag-source')) return;
      touch = { id: event.pointerId, x: event.clientX, y: event.clientY, item };
      node.setPointerCapture(event.pointerId);
    });
    node.addEventListener('pointermove', event => {
      if (touch?.id !== event.pointerId) return;
      const x = event.clientX - touch.x;
      const y = event.clientY - touch.y;
      if (!touch.ghost) {
        if (Math.hypot(x, y) < 7) return;
        const bounds = touch.item.getBoundingClientRect();
        const container = dialog.getBoundingClientRect();
        const ghost = touch.item.cloneNode(true);
        ghost.inert = true;
        ghost.setAttribute('aria-hidden', 'true');
        ghost.querySelectorAll('[id]').forEach(child => child.removeAttribute('id'));
        ghost.classList.add('studio-drag-preview');
        Object.assign(ghost.style, {
          left: bounds.left - container.left - dialog.clientLeft + dialog.scrollLeft + 'px',
          top: bounds.top - container.top - dialog.clientTop + dialog.scrollTop + 'px',
          width: bounds.width + 'px', height: bounds.height + 'px',
        });
        dialog.append(ghost);
        touch.ghost = ghost;
        touch.rail = [touch.item.closest('.studio-scroll'), touch.item.closest('.studio-main')].find(rail =>
          rail && rail.scrollHeight > rail.clientHeight && /auto|scroll/.test(getComputedStyle(rail).overflowY));
        touch.lastFrame = performance.now();
        touch.frame = requestAnimationFrame(scrollNearEdge);
        touch.item.classList.add('studio-drag-source');
      }
      touch.point = { clientX: event.clientX, clientY: event.clientY };
      touch.offset = [x, y];
      touch.ghost.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      updateDropTarget(touch.point);
    });
    function finishTouch(event) {
      if (touch?.id !== event.pointerId) return;
      const { item, ghost, destination: highlight, frame, offset } = touch;
      cancelAnimationFrame(frame);
      touch = null;
      highlight?.classList.remove('studio-drop-target');
      if (!ghost) return;
      const destination = event.type === 'pointerup' ? targetAt(event) : null;
      const from = ghost.getBoundingClientRect();
      const to = item.getBoundingClientRect();
      touchDrop = { item, dx: from.left - to.left, dy: from.top - to.top };
      try {
        destination?.descriptor.action(data);
      } finally {
        touchDrop = null;
        if (!item.isConnected || reducedMotion() || !dialog.open) {
          item.classList.remove('studio-drag-source');
          ghost.remove();
        } else {
          const restore = () => { item.classList.remove('studio-drag-source'); ghost.remove(); };
          const x = offset[0] - (from.left - to.left);
          const y = offset[1] - (from.top - to.top);
          ghost.animate([{ transform: ghost.style.transform }, { transform: `translate3d(${x}px, ${y}px, 0)` }], {
            duration: 170, easing: curves.out, fill: 'forwards',
          }).finished.then(restore, restore);
        }
      }
    }
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) node.addEventListener(event, finishTouch);
  }
  function dropTarget(node, accepts, action) {
    dropTargets.set(node, { accepts, action });
    node.addEventListener('dragover', event => {
      if (!dragged || !accepts(dragged)) return;
      event.preventDefault();
      event.stopPropagation();
    });
    node.addEventListener('drop', event => {
      if (!dragged || !accepts(dragged)) return;
      event.preventDefault();
      event.stopPropagation();
      const incoming = dragged;
      dragged = null;
      action(incoming);
    });
  }
  function renderLines() {
    const cap = caption();
    const list = element('lineList');
    const tracked = () => [...list.querySelectorAll('.studio-line, .studio-token, .studio-add-token')]
      .filter(node => !node.closest('.flip-leaving'));
    const previous = tracked();
    const drop = touchDrop;
    const before = new Map(previous.map(node => {
      const bounds = node.getBoundingClientRect();
      if (drop?.item.contains(node)) { bounds.x += drop.dx; bounds.y += drop.dy; }
      return [nodeKeys.get(node), bounds];
    }));
    const addLine = element('addCaptionLine');
    const addLineRect = addLine.getBoundingClientRect();
    list.replaceChildren(...cap.lines.map((line, row) => {
      const card = el('article', '', 'studio-line');
      nodeKeys.set(card, line);
      const title = el('div', '', 'studio-line-head');
      const handle = button('⠿', () => {}, 'studio-grip', String(row + 1) + '번째 줄 · 순서 바꾸기');
      const reorder = delta => {
        if (cap.lines[row + delta]) movedLine = line;
        move(cap.lines, row, row + delta);
        list.children[row + delta]?.querySelector('.studio-grip')?.focus();
      };
      dragHandle(handle, { kind: 'line', index: row }, reorder);
      const up = button('↑', () => reorder(-1), 'icon-btn bordered', '줄 위로');
      const down = button('↓', () => reorder(1), 'icon-btn bordered', '줄 아래로');
      up.disabled = row === 0;
      down.disabled = row === cap.lines.length - 1;
      title.append(handle, el('h3', String(row + 1) + '번째 줄'),
        selectField('정렬', alignments, line.align, value => set(line, 'align', value)), up, down,
        button('×', () => { cap.lines.splice(row, 1); changed({ rebuild: true }); }, 'icon-btn', '줄 삭제'));
      dropTarget(card, data => data.kind === 'line', data => {
        if (data.index !== row) movedLine = cap.lines[data.index];
        move(cap.lines, data.index, row);
      });

      const tokens = el('div', '', 'studio-tokens');
      for (const [index, token] of line.tokens.entries()) {
        const chip = el('div', '', 'studio-token');
        nodeKeys.set(chip, token);
        const name = token.field === 'tag' ? cap.keys.find(key => key.path === token.path)?.label ?? token.path : captionFields[token.field];
        const drag = button('', () => {}, 'token-handle', name + ' · 순서 바꾸기');
        drag.append(el('b', name));
        if (token.field !== 'text') {
          const value = tokenValue(token, getPhoto(), cap);
          drag.append(el('small', value || '없음'));
          drag.title = value || '이 사진에 값이 없습니다.';
        }
        dragHandle(drag, { kind: 'token', row, index }, delta => {
          move(line.tokens, index, index + delta);
          list.children[row]?.querySelectorAll('.token-handle')[index + delta]?.focus();
        });
        function moveToken(data, target) {
          if (data.row === row) { move(line.tokens, data.index, target); return; }
          if (line.tokens.length >= 40) return;
          const [token] = cap.lines[data.row].tokens.splice(data.index, 1);
          line.tokens.splice(target, 0, token);
          changed({ rebuild: true });
        }
        dropTarget(chip, data => data.kind === 'token', data => moveToken(data, index));
        chip.append(drag);
        if (token.field === 'text') chip.append(textInput(token.text ?? '', value => set(token, 'text', value), '직접 입력 텍스트'));
        chip.append(button('×', () => { line.tokens.splice(index, 1); changed({ rebuild: true }); }, 'token-remove', name + ' 항목 삭제'));
        tokens.append(chip);
      }
      const add = options(el('select'), [
        ['', '+ 항목 추가'], ...Object.entries(captionFields), ...cap.keys.map(key => ['tag:' + key.path, key.label]),
      ], '');
      add.className = 'studio-add-token';
      nodeKeys.set(add, addKeyFor(line));
      add.setAttribute('aria-label', String(row + 1) + '번째 줄 항목 추가');
      add.addEventListener('change', () => {
        const value = add.value;
        if (!value) return;
        addToken(line, value.startsWith('tag:') ? { field: 'tag', path: value.slice(4) }
          : value === 'text' ? { field: value, text: '' } : { field: value });
        if (value === 'text') list.children[row]?.querySelector('.studio-token:last-of-type input')?.focus();
      });
      tokens.append(add);
      dropTarget(tokens, data => data.kind === 'token' && data.row !== row && line.tokens.length < 40, data => {
        line.tokens.push(...cap.lines[data.row].tokens.splice(data.index, 1));
        changed({ rebuild: true });
      });
      const toolbar = el('div', '', 'studio-line-tools');
      const size = numberField('줄 글자 크기', line.size, 35, 220, value => set(line, 'size', value), 'number');
      const sizeControl = el('div', '', 'studio-line-size');
      sizeControl.append(size, button('↔', () => openNumberAdjuster({
        title: String(row + 1) + '번째 줄 글자 크기', value: line.size, min: 35, max: 220, coarse: 10, fine: 1, suffix: '%',
        onChange: value => { size.querySelector('input').value = value; set(line, 'size', value); },
      }), 'button bordered', '줄 글자 크기 다이얼'));
      toolbar.append(sizeControl,
        selectField('두께', [300, 400, 500, 600, 700].map(weight => [String(weight), String(weight)]), String(line.weight), value => set(line, 'weight', Number(value))),
        selectField('구분자', [...captionSeparators, ['custom', '직접 입력']], captionSeparators.some(([value]) => value === line.separator) ? line.separator : 'custom',
          value => {
            if (value !== 'custom') set(line, 'separator', value, true);
            else { customSeparator.hidden = false; customSeparator.focus(); }
          }),
        checkField('흐리게', line.dim, value => set(line, 'dim', value)),
        colorButton('줄 색', line.color, () => pick('줄 색', line, 'color', '#1a1a1a', '자막 색 따르기')));
      const customSeparator = textInput(line.separator, value => set(line, 'separator', value), '구분자 직접 입력', 12);
      customSeparator.hidden = captionSeparators.some(([value]) => value === line.separator);
      customSeparator.className = 'studio-separator';
      card.append(title, tokens, toolbar, customSeparator);
      return card;
    }));
    addLine.disabled = cap.lines.length >= 6;
    // Lines and chips that survived slide to their new places; removed ones fade where they were.
    const liveLines = new Set(cap.lines);
    const liveTokens = new Set(cap.lines.flatMap(line => line.tokens));
    const survivors = cap.lines.some(line => before.has(line));
    const leaving = survivors ? previous.filter(node => {
      const key = nodeKeys.get(node);
      if (node.classList.contains('studio-line')) return !liveLines.has(key);
      if (node.classList.contains('studio-token')) return !liveTokens.has(key) && liveLines.has(nodeKeys.get(node.closest('.studio-line')));
      return false;
    }).map(node => [node, before.get(nodeKeys.get(node))]) : [];
    const moving = movedLine;
    movedLine = null;
    flip({
      host: list, before, current: tracked().map(node => [nodeKeys.get(node), node]), leaving, followers: [[addLine, addLineRect]],
      // Reordering uses a slower, even glide so the trip between rows is easy to follow.
      ...(drop ? { duration: 210 } : moving ? { duration: 640, easing: curves.standard } : {}),
      // A preset swap replaces every line; let the new set cascade in, but only while the list is on screen.
      firstEnter: [...before.values()].some(rect => rect.width || rect.height),
      enter: node => node.classList.contains('studio-token')
        ? { keyframes: [{ opacity: 0, scale: .6 }, { opacity: 1, scale: 1 }], options: { duration: 380, easing: 'cubic-bezier(.34, 1.4, .64, 1)' } }
        : node.classList.contains('studio-line')
          ? { keyframes: [{ opacity: 0, translate: '0 -10px' }, { opacity: 1, translate: '0 0' }], options: { duration: 440 } }
          : null,
      leave: node => node.classList.contains('studio-token')
        ? [{ opacity: 1, scale: 1 }, { opacity: 0, scale: .6 }]
        : [{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '0 -8px' }],
    });
    const card = moving && [...list.children].find(node => nodeKeys.get(node) === moving);
    if (card && !drop && before.get(moving)?.height) liftCard(card);
  }

  // The moved line rises as a highlighted card above its neighbours, travels, then settles back.
  function liftCard(card) {
    if (reducedMotion()) return;
    const root = getComputedStyle(document.documentElement);
    const soft = root.getPropertyValue('--accent-soft').trim();
    const surface = root.getPropertyValue('--surface').trim();
    const line = root.getPropertyValue('--line').trim();
    const shade = root.getPropertyValue('--ring').trim();
    card.style.position = 'relative';
    card.style.zIndex = '3';
    card.animate([
      { scale: 1, borderRadius: '16px', backgroundColor: surface, borderBottomColor: line, boxShadow: `0 0 0 0 ${surface}, 0 0 0 0 transparent, 0 0 0 0 transparent` },
      { offset: .22, scale: 1.03, borderRadius: '16px', backgroundColor: soft, borderBottomColor: 'transparent', boxShadow: `0 0 0 12px ${soft}, 0 0 0 13.5px ${shade}, 0 22px 44px rgb(0 0 0 / .22)` },
      { offset: .7, scale: 1.03, borderRadius: '16px', backgroundColor: soft, borderBottomColor: 'transparent', boxShadow: `0 0 0 12px ${soft}, 0 0 0 13.5px ${shade}, 0 22px 44px rgb(0 0 0 / .22)` },
      { scale: 1, borderRadius: '16px', backgroundColor: surface, borderBottomColor: line, boxShadow: `0 0 0 0 ${surface}, 0 0 0 0 transparent, 0 0 0 0 transparent` },
    ], { duration: 900, easing: curves.standard }).finished.finally(() => {
      card.style.position = '';
      card.style.zIndex = '';
    });
  }

  function pick(title, target, key, initial, resetLabel) {
    openColorPicker({
      title, value: target[key], initial, resetLabel,
      onChange: color => set(target, key, color, true),
      onReset: () => set(target, key, key === 'color' && target === caption().mark ? initial : '', true),
    });
  }
  function renderMark() {
    const mark = caption().mark;
    const holder = element('studioMark');
    holder.replaceChildren(selectField('종류', [['none', '없음'], ['brand', '브랜드 로고'], ['make', '제조사 이름'], ['image', '이미지']], mark.type, value => set(mark, 'type', value, true)));
    if (mark.type === 'none') return;
    if (mark.type === 'brand') {
      const grid = el('div', '', 'studio-brand-grid');
      for (const [key, name] of [['auto', 'EXIF 자동'], ...Object.entries(captionBrands)]) {
        const control = button(name, () => set(mark, 'brand', key, true), 'button bordered');
        control.setAttribute('aria-pressed', String(mark.brand === key));
        if (key !== 'auto') {
          const image = el('img');
          image.src = brandImageUrl(key);
          image.alt = '';
          control.prepend(image);
        }
        grid.append(control);
      }
      holder.append(grid);
    }
    if (mark.type === 'make') {
      const input = textInput(mark.text, value => set(mark, 'text', value), '표시할 이름');
      input.placeholder = 'EXIF 제조사 이름';
      holder.append(labeled('표시할 이름', input));
    }
    if (mark.type === 'image') {
      const input = el('input');
      input.type = 'file';
      input.accept = 'image/png,image/svg+xml,image/jpeg,image/webp,.svg';
      input.hidden = true;
      input.addEventListener('change', async () => {
        const file = input.files[0];
        if (!file) return;
        try {
          await validateLogo(file);
          const id = await storeCaptionAsset(file);
          const active = caption().mark;
          Object.assign(active, { fileId: id, fileName: file.name, type: 'image' });
          changed({ rebuild: true });
        } catch { notify('로고 파일을 읽거나 브라우저에 저장할 수 없습니다.'); }
      });
      const upload = el('div', '', 'studio-upload');
      upload.append(button('로고 파일 올리기', () => input.click()), input);
      const loaded = captionLogo(mark, getPhoto());
      if (loaded) {
        const img = el('img');
        img.src = loaded.src;
        img.alt = '';
        upload.append(img);
      }
      upload.append(el('span', mark.fileName || '파일 없음', 'hint'));
      if (mark.fileId) upload.append(button('로고 빼기', () => {
        removeCaptionAsset(mark.fileId).catch(() => {});
        Object.assign(mark, { fileId: '', fileName: '' });
        changed({ rebuild: true });
      }));
      holder.append(upload);
    }
    if (mark.type === 'brand' || mark.type === 'image') {
      holder.append(selectField('로고 색', [['original', '원래 색'], ['grayscale', '흑백'], ['ink', '캡션 색'], ['custom', '직접 지정']],
        mark.tone, value => set(mark, 'tone', value, true)));
      if (mark.tone === 'custom') holder.append(colorButton('로고 색 고르기', mark.color, () => pick('로고 색', mark, 'color', '#1a1a1a')));
    }
    holder.append(selectField('로고 위치', [...alignments, ['side', '오른쪽 글 옆']], mark.align, value => set(mark, 'align', value, true)),
      numberField('로고 크기', mark.size, 40, 250, value => set(mark, 'size', value)),
      numberField('로고 세로 위치', mark.vertical, -60, 60, value => set(mark, 'vertical', value)),
      numberField('로고 가로 위치', mark.horizontal, -200, 200, value => set(mark, 'horizontal', value)));
    if (mark.align === 'side') holder.append(checkField('구분선', mark.divider, value => set(mark, 'divider', value)));
  }

  function renderFonts() {
    const cap = caption();
    const field = el('div', '', 'studio-upload');
    const upload = el('input');
    upload.hidden = true;
    upload.type = 'file';
    upload.accept = '.ttf,.otf,.woff,.woff2';
    upload.addEventListener('change', async () => {
      const file = upload.files[0];
      if (!file) return;
      try {
        const font = await addLocalCaptionFont(file);
        caption().fonts.push(font);
        caption().font = font.id;
        changed({ rebuild: true });
      } catch (error) { notify(error.message); }
    });
    field.append(button('Google Fonts 검색', openGoogleFonts), button('글꼴 파일 추가', () => upload.click()), upload);
    const active = cap.fonts.find(font => font.id === cap.font);
    if (active) field.append(button('선택 글꼴 빼기', async () => {
      cap.fonts = cap.fonts.filter(font => font !== active);
      cap.font = 'barlow';
      changed({ rebuild: true });
      await forgetCaptionFont(active)?.catch(() => {});
    }));
    element('studioFont').replaceChildren(
      selectField('글꼴', [...Object.entries(captionFonts).map(([id, data]) => [id, data[0]]), ...cap.fonts.map(font => [font.id, font.name])],
        cap.font, value => set(cap, 'font', value, true)), field,
      numberField('전체 글자 크기', cap.scale, 35, 220, value => set(cap, 'scale', value)),
      numberField('자간', cap.tracking, -6, 40, value => set(cap, 'tracking', value)),
      checkField('모두 대문자', cap.upper, value => set(cap, 'upper', value)),
      selectField('글자 색', [['auto', '배경에 맞춤'], ['custom', '직접 지정']], cap.color ? 'custom' : 'auto',
        value => set(cap, 'color', value === 'auto' ? '' : '#1a1a1a', true)),
      ...(cap.color ? [colorButton('글자 색 고르기', cap.color, () => pick('글자 색', cap, 'color', '#1a1a1a', '자동 색으로'))] : []),
    );
  }

  function renderFormat() {
    const cap = caption();
    const fmt = cap.format;
    element('studioFormat').replaceChildren(
      selectField('조리개 표기', [['F/', 'F/2.8'], ['f', 'f2.8'], ['ƒ/', 'ƒ/2.8']], fmt.aperture, value => set(fmt, 'aperture', value)),
      selectField('셔터 표기', [['s', '1/250s'], ['', '1/250'], [' sec', '1/250 sec']], fmt.shutter, value => set(fmt, 'shutter', value)),
      selectField('ISO 표기', [['ISO ', 'ISO 200'], ['ISO', 'ISO200'], ['', '200']], fmt.iso, value => set(fmt, 'iso', value)),
      selectField('날짜 표기', [['dot', '2023.11.19'], ['dash', '2023-11-19'], ['kr', '2023년 11월 19일'], ['en', 'Nov 19, 2023'], ['film', "'23 11 19"]],
        fmt.date, value => set(fmt, 'date', value)),
      selectField('정보가 없을 때', [['', '빼기'], ['NONE', 'NONE 표시']], cap.missing, value => set(cap, 'missing', value)),
      selectField('캡션 위치', [['bottom', '아래 여백'], ['top', '위 여백']], cap.place, value => set(cap, 'place', value)),
      numberField('세로 위치', cap.vertical, -40, 40, value => set(cap, 'vertical', value)),
      numberField('좌우 안쪽 여백', cap.inset, 0, 25, value => set(cap, 'inset', value)),
    );
  }

  function renderExif() {
    const cap = caption();
    const search = element('studioExifSearch').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const select = element('studioExifLine');
    options(select, cap.lines.map((_, index) => [String(index), String(index + 1) + '번째 줄']), select.value || '0');
    if (!select.value && cap.lines.length) select.value = '0';
    const photoTags = getPhoto()?.exif?.entries ?? [];
    const tags = [...photoTags, ...cap.keys.filter(key => !photoTags.some(tag => tag.path === key.path)).map(key => ({ ...key, value: '' }))];
    const matches = tags.filter(tag => {
      const key = cap.keys.find(registered => registered.path === tag.path);
      const label = captionFields[exifFieldKeys[tag.path]] ?? '';
      const haystack = [tag.path, tag.label, tag.value, key?.label, label].join(' ').toLowerCase();
      return search.every(word => haystack.includes(word));
    });
    const list = element('studioExifList');
    if (!matches.length) {
      const empty = el('li', tags.length ? '검색 결과가 없습니다.' : '이 사진에서 읽을 수 있는 EXIF 태그가 없습니다.', 'hint');
      empty.dataset.id = 'empty';
      replaceListRows(list, [empty]);
      return;
    }
    replaceListRows(list, matches.map(tag => {
      const row = el('li', '', 'studio-exif-row');
      row.dataset.id = tag.path;
      const key = cap.keys.find(registered => registered.path === tag.path);
      const field = exifFieldKeys[tag.path];
      const data = el('div', '', 'studio-exif-data');
      data.append(el('code', tag.path), el('span', tag.value || '이 사진에 값 없음'));
      row.append(data);
      if (!field) {
        const name = textInput(key?.label ?? '', () => {}, '내 키 이름 ' + tag.label, 20);
        name.placeholder = tag.label;
        const save = button(key ? '키 수정' : '키 등록', () => {
          const label = (name.value || tag.label).trim().replace(/\s+/g, ' ').slice(0, 20);
          if (!label) return;
          const existing = [...Object.values(captionFields), ...cap.keys.filter(item => item !== key).map(item => item.label)];
          if (existing.some(value => value.toLowerCase() === label.toLowerCase())) { notify('이미 사용 중인 키 이름입니다.'); return; }
          if (key) key.label = label;
          else cap.keys.push({ path: tag.path, label });
          changed({ custom: false, rebuild: true });
        });
        name.addEventListener('keydown', event => { if (event.key === 'Enter') save.click(); });
        row.append(name, save);
        if (key) row.append(button('키 삭제', () => {
          cap.keys = cap.keys.filter(item => item !== key);
          for (const line of cap.lines) line.tokens = line.tokens.filter(token => token.path !== key.path);
          changed({ rebuild: true });
        }, 'button', key.label + ' 키 삭제'));
      }
      if (field || key) row.append(button('줄에 추가', () => {
        if (!cap.lines.length) cap.lines.push(captionLine());
        addToken(cap.lines[Number(select.value) || 0], field ? { field } : { field: 'tag', path: tag.path });
        notify('캡션 줄에 추가했습니다.');
      }, 'button bordered', (key?.label ?? captionFields[field]) + ' 줄에 추가'));
      return row;
    }));
  }

  function renderPanel() {
    const render = { studioLines: renderLines, studioMark: renderMark, studioFont: renderFonts, studioFormat: renderFormat, studioExif: renderExif };
    render[activePanel]();
  }
  const tabList = [...dialog.querySelectorAll('[role="tab"]')];
  function selectTab(tab) {
    const panel = tab.getAttribute('aria-controls');
    swapPanel(element(activePanel), element(panel), () => {
      activePanel = panel;
      for (const control of tabList) {
        const current = control === tab;
        control.setAttribute('aria-selected', String(current));
        control.tabIndex = current ? 0 : -1;
        element(control.getAttribute('aria-controls')).hidden = !current;
      }
      renderPanel();
    });
  }
  for (const [index, tab] of tabList.entries()) {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const step = event.key === 'ArrowLeft' ? -1 : 1;
      const next = event.key === 'Home' ? tabList[0] : event.key === 'End' ? tabList.at(-1) : tabList[(index + step + tabList.length) % tabList.length];
      selectTab(next);
      next.focus();
    });
  }
  element('studioExifSearch').addEventListener('input', renderExif);
  element('zoomCaption').addEventListener('click', event => {
    captionZoom = !captionZoom;
    event.currentTarget.setAttribute('aria-pressed', String(captionZoom));
    fadePreview = true;
    repaint();
  });
  element('addCaptionLine').addEventListener('click', () => {
    if (caption().lines.length >= 6) return;
    caption().lines.push(captionLine([], { weight: 400 }));
    changed({ rebuild: true });
    element('lineList').lastElementChild?.querySelector('.studio-add-token')?.focus();
  });
  element('editCaption').addEventListener('click', () => {
    dialog.showModal();
    selectTab(tabList[0]);
    markPreset();
    repaint();
  });
  for (const id of ['closeCaption', 'doneCaption']) element(id).addEventListener('click', () => dialog.close());
  element('resetCaption').addEventListener('click', () => applyPreset('basic', true));
  new ResizeObserver(repaint).observe(element('studioPreview'));

  const aliases = [['나눔', 'nanum'], ['노토', 'noto'], ['고딕', 'gothic'], ['명조', 'myeongjo'], ['산스', 'sans'], ['세리프', 'serif'], ['프리텐다드', 'pretendard'], ['가람', 'garam']];
  const normalize = value => value.toLowerCase().replace(/[-_]+/g, ' ').trim();
  const observer = new IntersectionObserver(rows => {
    if (!fontDialog.open) return;
    for (const entry of rows) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      const id = entry.target.dataset.font;
      if (liveFontPreviews.has(id)) continue;
      liveFontPreviews.add(id);
      const name = entry.target.dataset.family;
      const link = el('link');
      link.rel = 'stylesheet';
      link.href = googleCssUrl(name, [], entry.target.textContent);
      document.head.append(link);
      if (liveFontPreviews.size > 100) {
        for (const previewLink of document.querySelectorAll('[data-font-preview]')) previewLink.remove();
        liveFontPreviews.clear();
        liveFontPreviews.add(id);
      }
      link.dataset.fontPreview = id;
    }
  }, { root: fontDialog, rootMargin: '50px' });
  function score(name, query) {
    const family = normalize(name);
    if (!query) return 0;
    if (family === query) return -3;
    if (family.startsWith(query)) return -2;
    if (query.split(' ').every(word => family.includes(word))) return -1;
    let index = 0;
    for (const letter of family.replaceAll(' ', '')) if (letter === query.replaceAll(' ', '')[index]) index++;
    return index === query.replaceAll(' ', '').length ? family.length : Infinity;
  }
  async function useGoogleFont(entry, control) {
    const id = 'user-google-' + entry.id.replace(/[^a-z0-9-]/gi, '');
    const cap = caption();
    const existing = cap.fonts.find(font => font.id === id);
    const font = existing ?? { id, name: entry.family, source: 'google', weights: [...new Set(entry.weights)].sort((a, b) => a - b) };
    control.disabled = true;
    try {
      document.querySelectorAll('[data-font-preview]').forEach(link => { if (link.dataset.fontPreview === entry.id) link.remove(); });
      liveFontPreviews.delete(entry.id);
      await loadCaptionFont(font);
      if (!caption().fonts.some(item => item.id === id)) caption().fonts.push(font);
      caption().font = id;
      if (fontDialog.open) fontDialog.close();
      changed({ rebuild: true });
    } catch (error) {
      element('fontSearchStatus').textContent = error.message;
    } finally { control.disabled = false; }
  }
  function renderGoogleFonts() {
    observer.disconnect();
    const list = element('fontResults');
    if (!loadedCatalog) return;
    let query = normalize(element('fontQuery').value);
    for (const [from, to] of aliases) query = query.replaceAll(from, ' ' + to + ' ');
    query = query.replace(/\s+/g, ' ').trim();
    const category = element('fontCategory').value;
    const results = fontCatalog.flatMap(entry => {
      const korean = entry.subsets.includes('korean');
      if (category && (category === 'korean' ? !korean : entry.category !== category)) return [];
      const result = score(entry.family, query);
      return Number.isFinite(result) ? [{ entry, result, korean }] : [];
    }).sort((a, b) => a.result - b.result || a.entry.family.localeCompare(b.entry.family));
    element('fontSearchStatus').textContent = results.length ? results.length.toLocaleString('ko-KR') + '개 글꼴' : '검색 결과가 없습니다.';
    element('moreFonts').hidden = fontLimit >= results.length;
    replaceListRows(list, results.slice(0, fontLimit).map(({ entry, korean }) => {
      const row = el('li');
      row.dataset.id = entry.id;
      const preview = el('span', entry.family + (korean ? ' · 다람쥐 헌 쳇바퀴' : ''), 'font-sample');
      preview.dataset.font = entry.id;
      preview.dataset.family = entry.family;
      preview.style.fontFamily = '"' + entry.family.replace(/["\\]/g, '') + '", sans-serif';
      const choose = button('', () => useGoogleFont(entry, choose), 'font-result', entry.family + ' 선택');
      choose.append(preview, el('small', entry.family + (korean ? ' · 한글' : '')));
      row.append(choose);
      observer.observe(preview);
      return row;
    }));
  }
  async function openGoogleFonts() {
    fontDialog.showModal();
    element('fontQuery').focus();
    if (loadedCatalog) { renderGoogleFonts(); return; }
    const status = element('fontSearchStatus');
    status.textContent = '글꼴 목록을 불러오는 중';
    try {
      googleRequest ??= googleCatalog();
      fontCatalog = (await googleRequest).filter(entry => entry?.family && Array.isArray(entry.subsets) && Array.isArray(entry.weights));
      loadedCatalog = true;
      renderGoogleFonts();
    } catch {
      googleRequest = undefined;
      status.textContent = '글꼴 목록을 불러올 수 없습니다.';
      status.append(button('다시 시도', () => { fontDialog.close(); openGoogleFonts(); }, 'button'));
    }
  }
  element('fontQuery').addEventListener('input', () => {
    clearTimeout(queryTimer);
    fontLimit = 45;
    queryTimer = setTimeout(renderGoogleFonts, 95);
  });
  element('fontQuery').addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') {
      element('fontResults').querySelector('button')?.focus();
      event.preventDefault();
    }
    if (event.key === 'Enter') element('fontResults').querySelector('button')?.click();
  });
  element('fontResults').addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const row = event.target.closest('li');
    const next = event.key === 'ArrowDown' ? row?.nextElementSibling : row?.previousElementSibling;
    (next?.querySelector('button') ?? element('fontQuery')).focus();
    event.preventDefault();
  });
  element('fontCategory').addEventListener('change', () => { fontLimit = 45; renderGoogleFonts(); });
  element('moreFonts').addEventListener('click', () => { fontLimit += 45; renderGoogleFonts(); });
  element('closeFontSearch').addEventListener('click', () => fontDialog.close());
  fontDialog.addEventListener('close', () => observer.disconnect());
  return { repaint };
}
