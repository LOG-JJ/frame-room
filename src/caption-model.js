export const captionFields = {
  camera: '카메라', make: '제조사', lens: '렌즈', focal: '초점거리', focalReal: '실제 초점',
  aperture: '조리개', shutter: '셔터', iso: 'ISO', exposure: '노출 보정', date: '날짜',
  time: '시각', filename: '파일 이름', artist: '작가', text: '직접 입력',
};

export const captionFonts = {
  barlow: ['Barlow', 'Barlow'],
  condensed: ['Barlow Condensed', 'Barlow Condensed'],
  mono: ['IBM Plex Mono', 'IBM Plex Mono'],
  serif: ['Instrument Serif', 'Instrument Serif'],
  wide: ['Unbounded', 'Unbounded'],
  system: ['시스템 산세리프', 'Segoe UI'],
};

export const captionSeparators = [
  [' | ', '|'], [' · ', '·'], [' / ', '/'], [' — ', '—'], [', ', ','],
  [' ', '공백'], ['   ', '넓은 공백'], ['', '없음'],
];

export function captionLine(fields = [], options = {}) {
  return {
    align: 'center', size: 100, weight: 300, dim: false, color: '', separator: ' | ',
    ...options, tokens: fields.map(field => typeof field === 'string' ? { field } : structuredClone(field)),
  };
}

const defaults = {
  enabled: { exif: true, matte: false, cinema: true },
  preset: 'basic', font: 'barlow', scale: 100, tracking: 0, upper: false,
  color: '', place: 'bottom', vertical: 0, inset: 0, missing: 'NONE',
  format: { aperture: 'F/', shutter: 's', iso: 'ISO ', date: 'dot' },
  mark: { type: 'none', brand: 'auto', text: '', fileId: '', fileName: '', size: 100, vertical: 0,
    horizontal: 0, align: 'center', divider: true, tone: 'original', color: '#1a1a1a' },
  fonts: [], keys: [],
};

export const captionPresets = {
  basic: { label: '기본', lines: [captionLine(['camera']), captionLine(['focal', 'aperture', 'iso', 'shutter'])] },
  gallery: {
    label: '갤러리 분할', missing: '', inset: 2, mark: { type: 'brand', align: 'side' },
    lines: [
      captionLine(['camera'], { align: 'left', size: 105, weight: 600 }),
      captionLine(['date', 'time'], { align: 'left', size: 72, weight: 400, dim: true, separator: ' ' }),
      captionLine(['focal', 'aperture', 'shutter', 'iso'], { align: 'right', size: 105, weight: 600, separator: '   ' }),
      captionLine(['lens'], { align: 'right', size: 72, weight: 400, dim: true }),
    ],
  },
  edge: {
    label: '필름 에지', font: 'mono', upper: true, tracking: 16, scale: 62, missing: '',
    lines: [captionLine(['make', 'camera', 'focal', 'aperture', 'shutter', 'iso', 'date'], { weight: 400, separator: '   ' })],
  },
  minimal: {
    label: '미니멀', scale: 78, missing: '',
    lines: [captionLine(['focal', 'aperture', 'shutter', 'iso'], { weight: 400, separator: ' · ' })],
  },
  serif: {
    label: '세리프 캡션', font: 'serif', scale: 110, missing: '', format: { aperture: 'ƒ/', date: 'en' },
    lines: [captionLine(['camera'], { weight: 400 }),
      captionLine(['date', 'focal', 'aperture', 'shutter', 'iso'], { size: 68, weight: 400, dim: true, separator: ' · ' })],
  },
  cinema: {
    label: '시네마 타이틀', font: 'condensed', upper: true, tracking: 12, missing: '',
    mark: { type: 'brand', tone: 'ink', size: 90, divider: false },
    lines: [captionLine(['camera'], { align: 'left', weight: 500 }),
      captionLine(['focal', 'aperture', 'shutter', 'iso'], { align: 'right', separator: '   ' })],
  },
};

export function makeCaption(preset = 'basic', previous, reset = false) {
  const { label, ...definition } = captionPresets[preset] || captionPresets.basic;
  const value = structuredClone({
    ...defaults, ...definition, preset, enabled: previous?.enabled ?? defaults.enabled,
    fonts: previous?.fonts ?? [], keys: previous?.keys ?? [],
    format: { ...defaults.format, ...definition.format },
    mark: { ...defaults.mark, ...definition.mark },
  });
  if (previous) {
    const uploaded = { fileId: previous.mark.fileId, fileName: previous.mark.fileName, text: previous.mark.text };
    Object.assign(value.mark, uploaded);
    if (!reset) {
      value.color = previous.color;
      if (value.mark.type === 'brand') {
        value.mark.brand = previous.mark.brand;
        if (previous.mark.type === 'image' && uploaded.fileId) value.mark.type = 'image';
      }
    }
  }
  return value;
}

const oldFields = {
  '파일명': 'filename', '카메라': 'camera', '렌즈': 'lens', '초점거리': 'focal', '조리개': 'aperture',
  '셔터': 'shutter', ISO: 'iso', '날짜': 'date', '작가': 'artist',
};
export const hexColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : '';
const choice = (value, options, fallback) => options.includes(value) ? value : fallback;
const between = (value, min, max, fallback) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const shortText = (value, max = 120) => typeof value === 'string' ? value.slice(0, max) : '';

export function restoreCaption(saved) {
  const base = makeCaption();
  if (!saved || typeof saved !== 'object') return base;
  for (const mode of Object.keys(base.enabled)) {
    if (typeof saved.enabled?.[mode] === 'boolean') base.enabled[mode] = saved.enabled[mode];
  }
  if (typeof saved.text === 'string' && !Array.isArray(saved.lines)) {
    if (saved.preset === 'details' && saved.text === '{파일명} | {초점거리}   {조리개}   {셔터}   {ISO}' &&
        saved.font === 'serif' && saved.align === 'left' && saved.position === 'bottom' &&
        saved.weight === '400' && saved.scale === 100 && saved.mark === false) return base;
    base.preset = 'custom';
    base.font = saved.font === 'sans' ? 'system' : choice(saved.font, ['mono', 'serif'], 'barlow');
    base.place = saved.position === 'top' ? 'top' : 'bottom';
    base.scale = between(saved.scale, 35, 220, 100);
    base.missing = '';
    base.lines = saved.text.slice(0, 320).split(/\r?\n/).slice(0, 3).map(line =>
      captionLine(line.split(/(\{[^{}]+\})/).filter(Boolean).map(part => {
        const field = oldFields[part.slice(1, -1)];
        return part.startsWith('{') && field ? field : { field: 'text', text: part };
      }), { align: choice(saved.align, ['left', 'center', 'right'], 'left'), weight: Number(saved.weight) || 400, separator: '' }),
    );
    if (saved.mark === true) Object.assign(base.mark, { type: 'brand', brand: 'frame-room', align: 'left' });
    return base;
  }
  if (!Array.isArray(saved.lines)) return base;
  base.keys = Array.isArray(saved.keys) ? saved.keys.slice(0, 100).flatMap(key =>
    key && shortText(key.path) && shortText(key.label, 20) ? [{ path: shortText(key.path), label: shortText(key.label, 20) }] : []) : [];
  base.fonts = Array.isArray(saved.fonts) ? saved.fonts.slice(0, 100).flatMap(font =>
    font && /^user-[a-z0-9-]+$/i.test(font.id) && shortText(font.name) && ['local', 'google'].includes(font.source) ?
      [{ id: font.id, name: shortText(font.name), source: font.source, weights: Array.isArray(font.weights) ? font.weights.filter(n => n >= 100 && n <= 900 && n % 100 === 0) : [] }] : []) : [];
  base.lines = saved.lines.slice(0, 6).filter(line => line && typeof line === 'object').map(line =>
    captionLine((Array.isArray(line.tokens) ? line.tokens : []).slice(0, 40).flatMap(token => {
      if (!token) return [];
      if (token.field === 'tag' && base.keys.some(key => key.path === token.path)) return [{ field: 'tag', path: token.path }];
      if (!Object.hasOwn(captionFields, token.field)) return [];
      return [token.field === 'text' ? { field: 'text', text: shortText(token.text) } : token.field];
    }), {
      align: choice(line.align, ['left', 'center', 'right'], 'center'),
      size: between(line.size, 35, 220, 100), weight: choice(line.weight, [300, 400, 500, 600, 700], 400),
      dim: Boolean(line.dim), color: hexColor(line.color), separator: typeof line.separator === 'string' ? shortText(line.separator, 12) : ' | ',
    }),
  );
  base.preset = choice(saved.preset, [...Object.keys(captionPresets), 'custom'], 'custom');
  base.font = choice(saved.font, [...Object.keys(captionFonts), ...base.fonts.map(font => font.id)], 'barlow');
  base.scale = between(saved.scale, 35, 220, 100);
  base.tracking = between(saved.tracking, -6, 40, 0);
  base.upper = saved.upper === true;
  base.color = hexColor(saved.color);
  base.place = saved.place === 'top' ? 'top' : 'bottom';
  base.vertical = between(saved.vertical, -40, 40, 0);
  base.inset = between(saved.inset, 0, 25, 0);
  base.missing = saved.missing === '' ? '' : 'NONE';
  base.format.aperture = choice(saved.format?.aperture, ['F/', 'f', 'ƒ/'], 'F/');
  base.format.shutter = choice(saved.format?.shutter, ['s', '', ' sec'], 's');
  base.format.iso = choice(saved.format?.iso, ['ISO ', 'ISO', ''], 'ISO ');
  base.format.date = choice(saved.format?.date, ['dot', 'dash', 'kr', 'en', 'film'], 'dot');
  const mark = typeof saved.mark === 'object' && saved.mark ? saved.mark : {};
  Object.assign(base.mark, {
    type: choice(mark.type, ['none', 'brand', 'make', 'image'], 'none'),
    brand: shortText(mark.brand, 30) || 'auto', text: shortText(mark.text), fileId: shortText(mark.fileId), fileName: shortText(mark.fileName),
    size: between(mark.size, 40, 250, 100), vertical: between(mark.vertical, -60, 60, 0), horizontal: between(mark.horizontal, -200, 200, 0),
    align: choice(mark.align, ['left', 'center', 'right', 'side'], 'center'), divider: mark.divider !== false,
    tone: choice(mark.tone, ['original', 'grayscale', 'ink', 'custom'], 'original'), color: hexColor(mark.color) || '#1a1a1a',
  });
  return base;
}

export const exifFieldKeys = {
  'Exif.Image.Make': 'make', 'Exif.Image.Model': 'camera', 'Exif.Photo.LensModel': 'lens',
  'Exif.Photo.FocalLengthIn35mmFilm': 'focal', 'Exif.Photo.FocalLength': 'focalReal',
  'Exif.Photo.FNumber': 'aperture', 'Exif.Photo.ExposureTime': 'shutter', 'Exif.Photo.ISOSpeedRatings': 'iso',
  'Exif.Photo.ExposureBiasValue': 'exposure', 'Exif.Photo.DateTimeOriginal': 'date', 'Exif.Image.Artist': 'artist',
};

export function cameraMake(photo) {
  return String(photo?.exif?.Make ?? '').trim()
    .replace(/\s+(?:imaging|corporation|corp\.?|company|co\.?|ltd\.?|inc\.?|optical|electric|digital|camera)\b.*$/i, '').replace(/,$/, '');
}

function numeric(value) {
  const match = typeof value === 'string' && value.match(/^\s*(-?[\d.]+)\s*\/\s*([\d.]+)\s*$/);
  return match ? Number(match[1]) / Number(match[2]) : value === '' || value == null ? NaN : Number(value);
}

function dateParts(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const pad = number => String(number).padStart(2, '0');
    return [String(value.getFullYear()), pad(value.getMonth() + 1), pad(value.getDate()), pad(value.getHours()), pad(value.getMinutes())];
  }
  return String(value ?? '').match(/(\d{4})[:.-](\d{2})[:.-](\d{2})[ T](\d{2}):(\d{2})/)?.slice(1);
}

function dateText(data, form) {
  const [year, month, day] = data;
  if (form === 'kr') return year + '년 ' + Number(month) + '월 ' + Number(day) + '일';
  if (form === 'en') return new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))));
  if (form === 'film') return "'" + year.slice(-2) + ' ' + month + ' ' + day;
  return [year, month, day].join(form === 'dash' ? '-' : '.');
}

export function tokenValue(token, photo, caption) {
  const data = photo?.exif ?? {};
  const fmt = caption.format;
  const aperture = numeric(data.FNumber);
  const shutter = numeric(data.ExposureTime);
  const focal = numeric(data.FocalLength);
  const equivalent = numeric(data.FocalLengthIn35mmFilm ?? data.FocalLengthIn35mmFormat);
  const exposure = numeric(data.ExposureBiasValue);
  const date = dateParts(data.DateTimeOriginal ?? data.CreateDate ?? data.ModifyDate);
  const model = String(data.Model ?? '').trim();
  const make = cameraMake(photo);
  const values = {
    camera: model.toLowerCase().startsWith(make.toLowerCase()) ? model : [make, model].filter(Boolean).join(' '),
    make, lens: data.LensModel,
    focal: (equivalent || focal) > 0 ? Number((equivalent || focal).toFixed(1)) + 'mm' : '',
    focalReal: focal > 0 ? Number(focal.toFixed(1)) + 'mm' : '',
    aperture: aperture > 0 ? fmt.aperture + aperture.toFixed(1) : '',
    shutter: shutter > 0 ? (shutter < 1 ? '1/' + Math.round(1 / shutter) : Number(shutter.toFixed(2))) + fmt.shutter : '',
    iso: data.ISO ? fmt.iso + data.ISO : '', exposure: Number.isFinite(exposure) ? (exposure > 0 ? '+' : '') + Number(exposure.toFixed(2)) + ' EV' : '',
    date: date ? dateText(date, fmt.date) : '', time: date ? date.slice(3).join(':') : '',
    filename: photo?.name?.replace(/\.[^.]+$/, ''), artist: data.Artist ?? data.Copyright,
  };
  if (token.field === 'text') return token.text ?? '';
  if (token.field === 'tag') return data.entries?.find(entry => entry.path === token.path)?.value ?? caption.missing;
  return values[token.field] ? String(values[token.field]) : caption.missing;
}

export function captionText(line, photo, caption) {
  const text = line.tokens.map(token => tokenValue(token, photo, caption)).filter(Boolean).join(line.separator);
  return caption.upper ? text.toUpperCase() : text;
}
