import { drawCaption } from './caption-render.js';

export const FORMATS = {
  jpeg: { label: 'JPEG', mime: 'image/jpeg', extension: 'jpg' },
  webp: { label: 'WebP', mime: 'image/webp', extension: 'webp' },
  png: { label: 'PNG', mime: 'image/png', extension: 'png' },
};

export function rotatedSize(photo) {
  const width = photo.width ?? photo.image.naturalWidth;
  const height = photo.height ?? photo.image.naturalHeight;
  return photo.rotation % 2 ? [height, width] : [width, height];
}

function canvasRatio(settings) {
  const crop = settings.ratios[settings.mode];
  if (!crop || crop.preset === 'original') return null;
  const [width, height] = crop.preset === 'custom' ? [crop.width, crop.height] : crop.preset.split(':').map(Number);
  const ratio = crop.flipped ? height / width : width / height;
  return crop.preset === 'custom' ? Math.min(5, Math.max(.2, ratio)) : ratio;
}

export function geometry(photo, settings, original = false) {
  const [w, h] = rotatedSize(photo);
  const photoRect = { x: 0, y: 0, w, h };
  const full = { w, h, photo: photoRect, clip: photoRect };
  if (original) return full;
  const { mode, frame } = settings;
  const base = Math.max(w, h) / 100;
  const band = Math.floor(base * frame.width);

  function layout(width, height, x, y, cropHeight = h, cropTop = 0) {
    return {
      w: width, h: height,
      photo: { x, y: y - cropTop, w, h },
      clip: { x, y, w, h: cropHeight },
    };
  }

  if (mode === 'exif') {
    if (frame.type === 'none') return { ...full, captionOverlay: Math.min(h, Math.max(1, band * 2)) };
    const top = frame.type === 'all' ? (frame.detail ? Math.floor(base * frame.top) : band) : 0;
    const left = frame.type === 'all' ? (frame.detail ? Math.floor(base * frame.left) : band) : 0;
    const right = frame.type === 'all' ? (frame.detail ? Math.floor(base * frame.right) : band) : 0;
    const bottom = frame.detail && frame.type === 'all' ? Math.floor(base * frame.bottom) : band * 2;
    return layout(w + left + right, h + top + bottom, left, top);
  }

  const ratio = canvasRatio(settings);
  if (mode === 'matte') {
    let width = w + 2 * Math.round(base * frame.matteWidth);
    let height = h + 2 * Math.round(base * frame.matteWidth);
    if (ratio) {
      if (width / height > ratio) height = Math.round(width / ratio);
      else width = Math.round(height * ratio);
    }
    const matte = layout(width, height, Math.round((width - w) / 2), Math.round((height - h) / 2));
    if (frame.matteCaptionOverlay) matte.captionOverlay = Math.min(h, Math.max(1, Math.round(base * 10)));
    return matte;
  }

  const cropHeight = Math.max(1, Math.min(h, Math.round(w / frame.cinemaRatio)));
  const height = ratio ? Math.max(cropHeight, Math.round(w / ratio)) : h;
  const top = Math.floor((height - cropHeight) / 2);
  return layout(w, height, 0, top, cropHeight, Math.round((h - cropHeight) * frame.crop / 100));
}

export function exportDimensions(layout, settings) {
  const { sizeMode, sizeValue, percent, noUpscale } = settings.output;
  const longest = Math.max(layout.w, layout.h);
  const shortest = Math.min(layout.w, layout.h);
  let scale = sizeMode === 'long' ? sizeValue / longest
    : sizeMode === 'short' ? sizeValue / shortest
      : sizeMode === 'percent' ? percent / 100 : 1;
  if (noUpscale) scale = Math.min(1, scale);
  const deviceScale = Math.min(16384 / longest, Math.sqrt(32_000_000 / (layout.w * layout.h)));
  const limited = scale > deviceScale;
  scale = Math.min(scale, deviceScale);
  return { w: Math.max(1, Math.round(layout.w * scale)), h: Math.max(1, Math.round(layout.h * scale)), limited };
}

export function renderCanvas(canvas, photo, settings, layout, dimensions, { original = false, preview = false, forceCaption = false, colorSpace = 'srgb', view } = {}) {
  canvas.width = dimensions.w;
  canvas.height = dimensions.h;
  const transparent = original || (settings.output.alpha && settings.output.format !== 'jpeg');
  const ctx = canvas.getContext('2d', { colorSpace });
  if (!ctx) throw new Error('이 브라우저에서 이미지를 그릴 수 없습니다.');
  ctx.scale(canvas.width / (view?.w ?? layout.w), canvas.height / (view?.h ?? layout.h));
  if (view) ctx.translate(-view.x, -view.y);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = preview ? 'medium' : 'high';
  const color = settings.frame.colors[settings.mode];
  if (!transparent) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, layout.w, layout.h);
  }
  const rect = layout.photo;
  const clip = layout.clip;
  ctx.save();
  ctx.beginPath();
  ctx.rect(clip.x, clip.y, clip.w, clip.h);
  ctx.clip();
  ctx.translate(rect.x + rect.w / 2, rect.y + rect.h / 2);
  ctx.rotate(photo.rotation * Math.PI / 2);
  const iw = photo.rotation % 2 ? rect.h : rect.w;
  const ih = photo.rotation % 2 ? rect.w : rect.h;
  ctx.drawImage(photo.image, -iw / 2, -ih / 2, iw, ih);
  ctx.restore();
  if (!original) drawCaption(ctx, photo, settings, layout, color, transparent, forceCaption);
}

export function encodeCanvas(canvas, format, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob?.size || blob.type !== format.mime) {
        reject(new Error(format.label + ' 인코딩을 지원하지 않거나 파일 크기가 너무 큽니다.'));
      } else {
        resolve(blob);
      }
    }, format.mime, quality / 100);
  });
}
