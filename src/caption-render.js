import { captionBrands, captionLogo, fontFamily, selectedBrand } from './caption-assets.js';
import { cameraMake, captionText } from './caption-model.js';

const tonedLogos = new WeakMap();
const dark = color => {
  const n = parseInt(color.slice(1), 16);
  return ((n >> 16) * .2126 + ((n >> 8) & 255) * .7152 + (n & 255) * .0722) < 143;
};

function tonedLogo(image, tone, color) {
  if (tone === 'original') return image;
  const byImage = tonedLogos.get(image) ?? new Map();
  tonedLogos.set(image, byImage);
  const key = tone + color;
  if (byImage.has(key)) return byImage.get(key);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 720 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;
  const brightness = index => .2126 * data[index] + .7152 * data[index + 1] + .0722 * data[index + 2];
  const ink = parseInt(color.slice(1), 16);
  let darkest = 255;
  let lightest = 0;
  if (tone !== 'grayscale') for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3] <= 127) continue;
    const light = brightness(index);
    darkest = Math.min(darkest, light);
    lightest = Math.max(lightest, light);
  }
  for (let index = 0; index < data.length; index += 4) {
    const light = brightness(index);
    if (tone === 'grayscale') { data[index] = data[index + 1] = data[index + 2] = light; continue; }
    if (lightest - darkest > 30) data[index + 3] *= 1 - Math.max(0, Math.min(1, (light - darkest) / Math.max(235 - darkest, lightest - darkest)));
    data[index] = ink >> 16;
    data[index + 1] = (ink >> 8) & 255;
    data[index + 2] = ink & 255;
  }
  ctx.putImageData(pixels, 0, 0);
  if (byImage.size >= 12) byImage.clear();
  byImage.set(key, canvas);
  return canvas;
}

export function captionBand(layout, caption) {
  const { w, h, clip, captionOverlay } = layout;
  const top = caption.place === 'top';
  const overlay = Boolean(captionOverlay);
  const baseHeight = captionOverlay || (top ? clip.y : h - clip.y - clip.h);
  if (baseHeight < 8 || baseHeight < (overlay ? clip.h : h) * .025) return null;

  const padding = overlay ? clip.w * .05 : (clip.w >= w - 1 ? w * .05 : 0);
  const inset = (clip.w - 2 * padding) * caption.inset / 100;
  const bandTop = overlay ? clip.y + (top ? 0 : clip.h - baseHeight) : (top ? 0 : h - baseHeight);
  return {
    left: clip.x + padding + inset, right: clip.x + clip.w - padding - inset,
    center: bandTop + baseHeight * (.5 + caption.vertical / 100),
    height: baseHeight, overlay,
  };
}

export function drawCaption(ctx, photo, settings, layout, color, transparent, force = false) {
  const caption = settings.captions;
  if (!force && !caption.enabled[settings.mode]) return;
  const box = captionBand(layout, caption);
  if (!box) return;
  const ink = caption.color || (box.overlay || (!transparent && dark(color)) ? '#ffffff' : '#1a1a1a');
  const family = fontFamily(caption);
  const font = (weight, px) => {
    ctx.font = weight + ' ' + px + 'px ' + family;
    if ('letterSpacing' in ctx) ctx.letterSpacing = (px * caption.tracking / 100) + 'px';
  };
  const groups = { left: [], center: [], right: [] };
  for (const line of caption.lines) {
    const text = captionText(line, photo, caption);
    if (text) groups[line.align].push({ line, text });
  }
  const mark = caption.mark;
  const image = captionLogo(mark, photo);
  const label = mark.type === 'make' ? mark.text.trim() || cameraMake(photo)
    : mark.type === 'brand' && !image ? captionBrands[selectedBrand(mark, photo)] || cameraMake(photo) : '';
  const logo = image || label ? { image, text: caption.upper ? label.toUpperCase() : label } : null;
  const beside = logo && mark.align === 'side' && groups.right.length ? logo : null;
  if (logo && !beside) groups[mark.align === 'side' ? 'right' : mark.align].unshift(logo);
  const items = Object.values(groups).flat();
  if (beside) items.push(beside);
  if (!items.length) return;

  ctx.save();
  const base = box.height * caption.scale / 450;
  const widths = {};
  const heights = {};
  let gap;
  function measure(fit) {
    const unit = base * fit;
    gap = unit * 1.1;
    for (const item of items) {
      if (item.image) {
        item.px = unit * 1.7 * mark.size / 100;
        item.width = item.px * item.image.naturalWidth / item.image.naturalHeight;
        item.height = item.px * 1.15;
      } else {
        item.px = unit * (item.line ? item.line.size : mark.size * 1.25) / 100;
        item.height = item.px * 1.22;
        font(item.line?.weight ?? 700, item.px);
        item.width = ctx.measureText(item.text).width;
      }
    }
    for (const [name, entries] of Object.entries(groups)) {
      widths[name] = Math.max(0, ...entries.map(item => item.width));
      heights[name] = entries.reduce((sum, item) => sum + item.height, 0);
    }
    const right = widths.right + (beside ? beside.width + gap * (mark.divider ? 1.6 : 1) : 0);
    const width = widths.center > 0 && (widths.left || right)
      ? widths.center + 2 * (Math.max(widths.left, right) + gap)
      : Math.max(widths.center, widths.left + right + (widths.left && right ? gap : 0));
    return [width, Math.max(...Object.values(heights), beside?.height ?? 0)];
  }
  const [width, height] = measure(1);
  const fit = Math.min(1, (box.right - box.left) / Math.max(1, width), box.height * .9 / Math.max(1, height));
  if (fit < 1) measure(fit * .98);

  ctx.textBaseline = 'middle';
  if (box.overlay) {
    ctx.shadowColor = '#0009';
    const resolution = ctx.getTransform().a;
    ctx.shadowBlur = base * .45 * resolution;
    ctx.shadowOffsetY = base * .05 * resolution;
  }
  function draw(item, x, y, align) {
    if (!item.line) {
      x += mark.horizontal * item.px / 100;
      y += mark.vertical * item.px / 100;
    }
    ctx.globalAlpha = item.line?.dim ? .55 : 1;
    if (item.image) {
      const offset = align === 'left' ? 0 : align === 'right' ? item.width : item.width / 2;
      const src = tonedLogo(item.image, mark.tone, mark.tone === 'custom' ? mark.color : ink);
      ctx.drawImage(src, x - offset, y - item.px / 2, item.width, item.px);
    } else {
      font(item.line?.weight ?? 700, item.px);
      ctx.textAlign = align;
      ctx.fillStyle = item.line?.color || ink;
      ctx.fillText(item.text, x, y);
    }
  }
  const anchors = { left: box.left, center: (box.left + box.right) / 2, right: box.right };
  for (const [align, entries] of Object.entries(groups)) {
    let y = box.center - heights[align] / 2;
    for (const item of entries) {
      draw(item, anchors[align], y + item.height / 2, align);
      y += item.height;
    }
  }
  if (beside) {
    const rightEdge = box.right - widths.right;
    if (mark.divider) {
      const half = Math.max(heights.right, beside.height) * .4;
      const x = rightEdge - gap * .65;
      ctx.globalAlpha = .45;
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(.5, base * .05);
      ctx.beginPath();
      ctx.moveTo(x, box.center - half);
      ctx.lineTo(x, box.center + half);
      ctx.stroke();
    }
    draw(beside, rightEdge - gap * (mark.divider ? 1.6 : 1), box.center, 'right');
  }
  ctx.restore();
}
