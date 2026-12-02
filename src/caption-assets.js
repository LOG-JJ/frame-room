import { siApple, siFujifilm, siLeica, siNikon, siPanasonic, siSony } from 'simple-icons';
import { cameraMake, captionFonts, captionText } from './caption-model.js';
import canon from '/brands/canon.svg?raw';
import hasselblad from '/brands/hasselblad.svg?raw';
import lumix from '/brands/lumix.svg?raw';
import olympus from '/brands/olympus.svg?raw';
import omsystem from '/brands/omsystem.svg?raw';
import pentax from '/brands/pentax.svg?raw';
import ricoh from '/brands/ricoh.svg?raw';
import frameRoom from '/icon.svg?raw';
import '@fontsource/barlow/latin-300.css';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/barlow-condensed/latin-300.css';
import '@fontsource/barlow-condensed/latin-400.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-300.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-700.css';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/unbounded/latin-300.css';
import '@fontsource/unbounded/latin-400.css';
import '@fontsource/unbounded/latin-500.css';
import '@fontsource/unbounded/latin-600.css';
import '@fontsource/unbounded/latin-700.css';

export const captionBrands = {
  canon: 'Canon', nikon: 'Nikon', sony: 'Sony', fujifilm: 'Fujifilm', leica: 'Leica',
  ricoh: 'Ricoh', pentax: 'Pentax', olympus: 'Olympus', omsystem: 'OM System',
  lumix: 'Lumix', panasonic: 'Panasonic', hasselblad: 'Hasselblad', apple: 'Apple', 'frame-room': 'Frame Room',
};
const simpleMarks = { apple: siApple, fujifilm: siFujifilm, leica: siLeica, nikon: siNikon, panasonic: siPanasonic, sony: siSony };
const localMarks = { canon, hasselblad, lumix, olympus, omsystem, pentax, ricoh, 'frame-room': frameRoom };
const brandImages = new Map([
  ...Object.entries(localMarks),
  ...Object.entries(simpleMarks).map(([brand, icon]) => [
    brand, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24"><path fill="#' + icon.hex + '" d="' + icon.path + '"/></svg>',
  ]),
].map(([brand, svg]) => [brand, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)]));
const brandRules = [
  ['pentax', /pentax/i], ['omsystem', /om digital|om system|\bom-\d/i], ['olympus', /olympus/i],
  ['fujifilm', /fuji/i], ['lumix', /lumix|panasonic/i], ['apple', /apple|iphone/i],
  ...Object.keys(captionBrands).filter(brand => !brand.includes('-')).map(brand => [brand, new RegExp(brand, 'i')]),
];
const images = new Map();
const fontRequests = new Map();
const imagesLoading = new Map();
let database;

function assetsDB() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('frame-room.assets', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('caption');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

async function asset(id, mode, update) {
  const db = await assetsDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('caption', mode);
    const request = update(transaction.objectStore('caption'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function storeCaptionAsset(file) {
  const id = 'user-' + crypto.randomUUID();
  await asset(id, 'readwrite', store => store.put(file, id));
  return id;
}

export function removeCaptionAsset(id) {
  return asset(id, 'readwrite', store => store.delete(id));
}

export function selectedBrand(mark, photo) {
  if (mark.brand !== 'auto') return mark.brand;
  const camera = cameraMake(photo) + ' ' + (photo?.exif?.Model ?? '');
  return brandRules.find(([, rule]) => rule.test(camera))?.[0];
}

export function brandImageUrl(brand) {
  return brandImages.get(brand) ?? '';
}

function fromImageUrl(url) {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image);
}

export async function validateLogo(file) {
  if (!/\.(?:png|svg|jpe?g|webp)$/i.test(file.name) && !/^image\/(?:png|svg\+xml|jpeg|webp)$/i.test(file.type)) {
    throw new Error('PNG, SVG, JPEG 또는 WebP 로고를 선택하세요.');
  }
  const url = URL.createObjectURL(file);
  try {
    await fromImageUrl(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function logoKey(mark, photo) {
  if (mark.type === 'image') return mark.fileId;
  if (mark.type === 'brand') {
    const brand = selectedBrand(mark, photo);
    if (brand) return 'brand-' + brand;
  }
  return '';
}

export function captionLogo(mark, photo) {
  return images.get(logoKey(mark, photo));
}

async function loadLogo(mark, photo) {
  const id = logoKey(mark, photo);
  if (!id || images.has(id)) return;
  if (!imagesLoading.has(id)) {
    const load = async () => {
      if (mark.type === 'brand') return fromImageUrl(brandImageUrl(id.slice(6)));
      const blob = await asset(id, 'readonly', store => store.get(id));
      if (!blob) throw new Error('저장된 로고를 찾을 수 없습니다.');
      const url = URL.createObjectURL(blob);
      try { return await fromImageUrl(url); } catch (error) { URL.revokeObjectURL(url); throw error; }
    };
    imagesLoading.set(id, load().then(image => images.set(id, image)).catch(error => {
      imagesLoading.delete(id);
      throw error;
    }));
  }
  return imagesLoading.get(id);
}

export function fontFamily(caption) {
  const local = captionFonts[caption.font];
  const custom = caption.fonts.find(font => font.id === caption.font);
  const family = local?.[1] ?? (custom?.source === 'google' ? custom.name : custom?.id) ?? 'Barlow';
  return '"' + family.replace(/["\\\n\r]/g, '') + '", Barlow, "Malgun Gothic", sans-serif';
}

function stylesheet(url) {
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    const timeout = window.setTimeout(() => {
      link.remove();
      reject(new Error('Google 글꼴 응답 시간이 초과되었습니다.'));
    }, 12000);
    link.rel = 'stylesheet';
    link.href = url;
    link.onload = () => { window.clearTimeout(timeout); resolve(link); };
    link.onerror = () => {
      window.clearTimeout(timeout);
      link.remove();
      reject(new Error('Google 글꼴을 불러올 수 없습니다.'));
    };
    document.head.appendChild(link);
  });
}

export function googleCssUrl(name, weights, text = '') {
  const query = encodeURIComponent(name).replaceAll('%20', '+') + (weights.length ? ':wght@' + weights.join(';') : '');
  return 'https://fonts.googleapis.com/css2?family=' + query + '&display=swap' + (text ? '&text=' + encodeURIComponent(text) : '');
}

export function loadCaptionFont(font) {
  if (!fontRequests.has(font.id)) {
    const load = async () => {
      if (font.source === 'google') {
        const link = await stylesheet(googleCssUrl(font.name, font.weights));
        await document.fonts.load('400 20px "' + font.name.replace(/["\\]/g, '') + '"').catch(() => []);
        return link;
      }
      const blob = await asset(font.id, 'readonly', store => store.get(font.id));
      if (!blob) throw new Error('저장된 글꼴 파일을 찾을 수 없습니다.');
      const face = await new FontFace(font.id, await blob.arrayBuffer(), { weight: '100 900' }).load();
      document.fonts.add(face);
      return face;
    };
    fontRequests.set(font.id, load().catch(error => {
      fontRequests.delete(font.id);
      throw error;
    }));
  }
  return fontRequests.get(font.id);
}

export async function prepareCaptionAssets(caption, photos) {
  const custom = caption.fonts.find(font => font.id === caption.font);
  await Promise.allSettled([...photos.map(photo => loadLogo(caption.mark, photo)), ...(custom ? [loadCaptionFont(custom)] : [])]);
  const byWeight = new Map([[400, new Set('Frame Room')], [700, new Set('Frame Room' + caption.mark.text)]]);
  for (const photo of photos) {
    for (const glyph of cameraMake(photo)) byWeight.get(700).add(glyph);
    for (const line of caption.lines) {
      if (!byWeight.has(line.weight)) byWeight.set(line.weight, new Set());
      for (const glyph of captionText(line, photo, caption)) byWeight.get(line.weight).add(glyph);
    }
  }
  const loads = [...byWeight].map(([weight, glyphs]) => document.fonts.load(weight + ' 18px ' + fontFamily(caption), [...glyphs].join('')));
  await Promise.allSettled(loads);
}

export async function addLocalCaptionFont(file) {
  if (!/\.(?:ttf|otf|woff2?)$/i.test(file.name)) throw new Error('TTF, OTF, WOFF 또는 WOFF2 파일을 선택하세요.');
  const id = await storeCaptionAsset(file);
  const font = { id, name: file.name.replace(/\.[^.]+$/, ''), source: 'local', weights: [] };
  try {
    await loadCaptionFont(font);
    return font;
  } catch {
    await removeCaptionAsset(id).catch(() => {});
    throw new Error('글꼴 파일을 읽을 수 없습니다.');
  }
}

export function forgetCaptionFont(font) {
  // A pending export may still use the face already loaded by this tab.
  if (font.source === 'local') return removeCaptionAsset(font.id);
}

let catalog;
export function googleCatalog() {
  catalog ??= fetch('https://api.fontsource.org/v1/fonts?type=google', { signal: AbortSignal.timeout(12000) }).then(response => {
    if (!response.ok) throw new Error('글꼴 목록을 불러올 수 없습니다.');
    return response.json();
  }).catch(error => {
    catalog = undefined;
    throw error;
  });
  return catalog;
}
