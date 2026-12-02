import { tokenValue } from './caption-model.js';
import { geometry, renderCanvas, rotatedSize } from './render.js';
import { smoothedPair } from './motion.js';

const element = id => document.getElementById(id);

export function updateStageExif(photo, settings) {
  const holder = element('stageExif');
  const tokens = [['camera', '카메라'], ['focal', '초점거리'], ['aperture', '조리개'], ['iso', 'ISO'], ['shutter', '셔터']];
  const caption = { ...settings.captions, missing: '' };
  const values = photo ? tokens.flatMap(([field, label]) => {
    const value = tokenValue({ field }, photo, caption);
    return value ? [[value, label]] : [];
  }) : [];
  holder.replaceChildren(...values.map(([value, label]) => {
    const text = document.createElement('span');
    text.textContent = value;
    text.title = label;
    return text;
  }));
  holder.hidden = !values.length;
}

export function setupCropPreview({ getPhoto, getSettings, onPosition }) {
  const track = element('cinemaScrub');
  const canvas = element('cropCanvas');
  const source = document.createElement('canvas');
  let sourceSignature = '';
  let windowBox;

  function paint() {
    const photo = getPhoto();
    const settings = getSettings();
    if (!photo || settings.mode !== 'cinema') { track.hidden = true; return; }
    track.hidden = false;
    const width = track.clientWidth;
    const height = track.clientHeight;
    if (!width || !height) return;
    const density = Math.min(2, devicePixelRatio || 1);
    const [pw, ph] = rotatedSize(photo);
    const scale = Math.min(width / pw, height / ph);
    const [w, h] = [pw * scale, ph * scale];
    const [x, y] = [(width - w) / 2, (height - h) / 2];
    const signature = [photo.id, photo.rotation, width, height].join(':');
    if (signature !== sourceSignature) {
      sourceSignature = signature;
      renderCanvas(source, photo, settings, geometry(photo, settings, true), {
        w: Math.max(1, Math.round(w * density)), h: Math.max(1, Math.round(h * density)),
      }, { original: true, preview: true });
    }
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    const ctx = canvas.getContext('2d');
    ctx.scale(density, density);
    ctx.drawImage(source, x, y, w, h);
    const { clip, photo: placement } = geometry(photo, settings);
    const top = (clip.y - placement.y) * scale;
    const visible = clip.h * scale;
    ctx.fillStyle = '#101511a0';
    ctx.fillRect(x, y, w, top);
    ctx.fillRect(x, y + top + visible, w, h - top - visible);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 1, y + top + 1, w - 2, Math.max(1, visible - 2));
    ctx.strokeStyle = '#fffa';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const part of [1 / 3, 2 / 3]) {
      ctx.moveTo(x + w * part, y + top); ctx.lineTo(x + w * part, y + top + visible);
      ctx.moveTo(x, y + top + visible * part); ctx.lineTo(x + w, y + top + visible * part);
    }
    ctx.stroke();
    windowBox = { top: y, h, visible };
  }
  function move(event) {
    if (!windowBox) return;
    const { top, h, visible } = windowBox;
    const span = h - visible;
    if (span <= 1) return;
    const topInTrack = event.clientY - track.getBoundingClientRect().top - top - visible / 2;
    onPosition(Math.round(Math.max(0, Math.min(1, topInTrack / span)) * 100));
  }
  track.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    track.setPointerCapture(event.pointerId);
    move(event);
  });
  track.addEventListener('pointermove', event => { if (track.hasPointerCapture(event.pointerId)) move(event); });
  new ResizeObserver(paint).observe(track);
  return paint;
}

export function setupLoupe({ getPhoto, getSettings, getZoom, getOriginal }) {
  const stage = element('stage');
  const paper = element('paper');
  const preview = element('preview');
  const glass = element('loupe');
  const lens = element('loupeCanvas');
  const detail = document.createElement('canvas');
  const context = lens.getContext('2d');
  let session;
  let pending;
  let layout;
  const tilt = smoothedPair((x, y) => {
    paper.style.setProperty('--tilt-x', x.toFixed(3) + 'deg');
    paper.style.setProperty('--tilt-y', y.toFixed(3) + 'deg');
  });

  function move(event) {
    if (session !== event.pointerId) return;
    const rect = preview.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    const [w, h] = [glass.offsetWidth, glass.offsetHeight];
    const viewport = document.documentElement;
    const x = Math.min(viewport.clientWidth - w - 8, Math.max(8, event.clientX - w / 2));
    const above = event.clientY - h - 26;
    const y = above >= 8 ? above : Math.min(viewport.clientHeight - h - 24, event.clientY + 27);
    glass.style.left = x + 'px';
    glass.style.top = Math.max(8, y) + 'px';
    const density = Math.min(2, devicePixelRatio || 1);
    lens.width = Math.round(w * density);
    lens.height = Math.round(h * density);
    const sw = w / 3 * detail.width / rect.width;
    const sh = h / 3 * detail.height / rect.height;
    context.clearRect(0, 0, lens.width, lens.height);
    context.drawImage(detail, u * detail.width - sw / 2, v * detail.height - sh / 2, sw, sh, 0, 0, lens.width, lens.height);
    element('loupeReadout').textContent = 'x ' + Math.round(u * layout.w) + ' · y ' + Math.round(v * layout.h);
  }
  function begin(event) {
    const photo = getPhoto();
    if (!photo || getZoom() > 1 || event.button !== 0 || !event.isPrimary) return;
    const settings = getSettings();
    const original = getOriginal();
    layout = geometry(photo, settings, original);
    const scale = Math.min(1, 3200 / Math.max(layout.w, layout.h));
    renderCanvas(detail, photo, settings, layout, {
      w: Math.max(1, Math.round(layout.w * scale)), h: Math.max(1, Math.round(layout.h * scale)),
    }, { original });
    session = event.pointerId;
    stage.setPointerCapture(session);
    tilt(0, 0);
    glass.hidden = false;
    paper.classList.add('loupe-active');
    move(event);
  }
  paper.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch') { begin(event); return; }
    if (!event.isPrimary || getZoom() > 1) return;
    clearTimeout(pending?.timer);
    pending = { x: event.clientX, y: event.clientY, id: event.pointerId, timer: setTimeout(() => {
      pending = null;
      begin(event);
    }, 260) };
  });
  stage.addEventListener('pointermove', event => {
    if (pending?.id === event.pointerId && Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 8) {
      clearTimeout(pending.timer);
      pending = null;
    }
    move(event);
  });
  const stop = () => {
    clearTimeout(pending?.timer);
    pending = null;
    if (session === undefined) return;
    session = undefined;
    glass.hidden = true;
    paper.classList.remove('loupe-active');
    detail.width = detail.height = 1;
  };
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(event, stop);
  paper.addEventListener('contextmenu', event => { if (session !== undefined) event.preventDefault(); });
  if (matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    stage.addEventListener('pointermove', event => {
      if (session !== undefined || getZoom() !== 1) { tilt(0, 0); return; }
      const area = stage.getBoundingClientRect();
      tilt((1 - 2 * (event.clientY - area.top) / area.height) * 1.7, (2 * (event.clientX - area.left) / area.width - 1) * 1.7);
    });
    stage.addEventListener('pointerleave', () => tilt(0, 0));
  }
  return stop;
}
