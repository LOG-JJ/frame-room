import * as exifr from 'exifr';
import { unzlibSync, zlibSync } from 'fflate';
import { createRawExif } from './raw-exif.js';

const EXIF_PREFIX = new Uint8Array([69, 120, 105, 102, 0, 0]);
const ICC_PREFIX = new Uint8Array([73, 67, 67, 95, 80, 82, 79, 70, 73, 76, 69, 0]);
const encoder = new TextEncoder();
const ascii = new TextDecoder();
let profileRequest;

const viewOf = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const signature = (bytes, text) => ascii.decode(bytes.subarray(0, text.length)) === text;
const startsWith = (bytes, prefix) => prefix.every((value, index) => bytes[index] === value);

export async function readCaptionExif(blob) {
  const options = {
    tiff: true, ifd0: true, exif: true, gps: true, interop: false, ifd1: false,
    makerNote: false, userComment: false, mergeOutput: false, translateValues: false, reviveValues: false,
  };
  let raw;
  try {
    raw = await exifr.parse(blob, options);
  } catch { /* Some WebP encoders keep EXIF inside a RIFF chunk. */ }
  if (!raw && blob.type === 'image/webp') {
    try {
      const tiff = await sourceExif(blob);
      if (tiff) raw = await exifr.parse(tiff, options);
    } catch { /* A photograph can still be used without metadata. */ }
  }
  const entries = [];
  const tags = { ISO: 'ISOSpeedRatings', FocalLengthIn35mmFormat: 'FocalLengthIn35mmFilm' };
  const ignored = new Set(['MakerNote', 'UserComment', 'ExifIFDPointer', 'GPSIFDPointer', 'InteropIFDPointer', 'ComponentsConfiguration']);
  for (const [id, prefix] of [['ifd0', 'Image'], ['exif', 'Photo'], ['gps', 'GPSInfo']]) {
    for (const [tag, rawValue] of Object.entries(raw?.[id] ?? {})) {
      if (ignored.has(tag) || /^\d+$/.test(tag)) continue;
      const value = readableExif(rawValue);
      if (value) entries.push({ path: 'Exif.' + prefix + '.' + (tags[tag] ?? tag), label: tag, value });
    }
  }
  return { ...raw?.ifd0, ...raw?.exif, gps: raw?.gps ?? {}, entries };
}

function readableExif(value) {
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) {
    const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
    if (bytes.length > 12) return '';
    return bytes.every(byte => byte >= 32 && byte < 127) ? ascii.decode(bytes) : [...bytes].join(' ');
  }
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 19);
  if (Array.isArray(value)) return value.map(readableExif).join(', ');
  if (typeof value === 'number') return String(Number(value.toFixed(4)));
  return typeof value === 'string' ? value.trim() : '';
}

function srgbProfile() {
  profileRequest ??= fetch(import.meta.env.BASE_URL + 'srgb.icc').then(response => {
    if (!response.ok) throw new Error('색상 프로파일을 불러올 수 없습니다.');
    return response.arrayBuffer();
  }).then(buffer => new Uint8Array(buffer)).catch(error => {
    profileRequest = undefined;
    throw error;
  });
  return profileRequest;
}

function jpegParts(bytes) {
  const segments = [];
  const view = viewOf(bytes);
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 255) {
    let typeAt = offset + 1;
    while (bytes[typeAt] === 255) typeAt++;
    const type = bytes[typeAt];
    if (type === 0xda || type === 0xd9 || typeAt + 2 >= bytes.length) break;
    const length = view.getUint16(typeAt + 1);
    const end = typeAt + 1 + length;
    if (length < 2 || end > bytes.length) break;
    segments.push({ type, raw: bytes.subarray(offset, end), data: bytes.subarray(typeAt + 3, end) });
    offset = end;
  }
  return { segments, tail: bytes.subarray(offset) };
}

function containerChunks(bytes, webp) {
  const view = viewOf(bytes);
  const chunks = [];
  let offset = webp ? 12 : 8;
  while (offset + 8 <= bytes.length) {
    const typeOffset = offset + (webp ? 0 : 4);
    const type = ascii.decode(bytes.subarray(typeOffset, typeOffset + 4));
    const size = view.getUint32(offset + (webp ? 4 : 0), webp);
    const end = offset + 8 + size + (webp ? size % 2 : 4);
    if (end > bytes.length) break;
    chunks.push({ type, data: bytes.subarray(offset + 8, offset + 8 + size), raw: bytes.subarray(offset, end) });
    offset = end;
  }
  return chunks;
}

async function sourceExif(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes[0] === 255 && bytes[1] === 216) {
    return jpegParts(bytes).segments.find(segment => segment.type === 0xe1 && startsWith(segment.data, EXIF_PREFIX))?.data.subarray(6);
  }
  if (signature(bytes, 'RIFF') && signature(bytes.subarray(8), 'WEBP')) {
    const exif = containerChunks(bytes, true).find(chunk => chunk.type === 'EXIF')?.data;
    return exif && startsWith(exif, EXIF_PREFIX) ? exif.subarray(6) : exif;
  }
  if (bytes[0] === 137 && signature(bytes.subarray(1), 'PNG')) {
    return containerChunks(bytes, false).find(chunk => chunk.type === 'eXIf')?.data;
  }
}

function normalizedExif(source, width, height) {
  if (!source || source.length < 14) return null;
  const bytes = source.slice();
  const little = signature(bytes, 'II');
  if (!little && !signature(bytes, 'MM')) return null;
  const view = viewOf(bytes);
  if (view.getUint16(2, little) !== 42) return null;

  function updateDirectory(offset, tags, discardThumbnail = false) {
    if (offset < 8 || offset + 2 > bytes.length) return null;
    const count = view.getUint16(offset, little);
    const next = offset + 2 + 12 * count;
    if (next + 4 > bytes.length) return null;
    let subdirectory = 0;
    for (let index = 0; index < count; index++) {
      const field = offset + 2 + index * 12;
      const tag = view.getUint16(field, little);
      const type = view.getUint16(field + 2, little);
      const values = view.getUint32(field + 4, little);
      if (values !== 1) continue;
      if (tag === 34665 && type === 4) subdirectory = view.getUint32(field + 8, little);
      if (!tags.has(tag)) continue;
      if (type === 3) view.setUint16(field + 8, tags.get(tag), little);
      if (type === 4) view.setUint32(field + 8, tags.get(tag), little);
    }
    if (discardThumbnail) view.setUint32(next, 0, little);
    return subdirectory;
  }

  const root = view.getUint32(4, little);
  const subdirectory = updateDirectory(root, new Map([[256, width], [257, height], [274, 1]]), true);
  if (subdirectory === null) return null;
  if (subdirectory) updateDirectory(subdirectory, new Map([[40961, 1], [40962, width], [40963, height]]));
  return bytes;
}

function jpegSegment(type, ...data) {
  const size = data.reduce((sum, part) => sum + part.length, 2);
  return [new Uint8Array([255, type, size >> 8, size & 255]), ...data];
}

function withJpegMetadata(bytes, exif, icc) {
  if (exif && exif.length > 65527) throw new Error('EXIF가 너무 커서 JPEG에 넣을 수 없습니다. PNG 또는 WebP를 선택하세요.');
  const { segments, tail } = jpegParts(bytes);
  const kept = segments.filter(segment =>
    !(segment.type === 0xe1 && startsWith(segment.data, EXIF_PREFIX)) &&
    !(segment.type === 0xe2 && startsWith(segment.data, ICC_PREFIX)),
  );
  const parts = [bytes.subarray(0, 2)];
  if (kept[0]?.type === 0xe0) parts.push(kept.shift().raw);
  if (exif) parts.push(...jpegSegment(0xe1, EXIF_PREFIX, exif));
  if (icc) {
    const size = 65519;
    const count = Math.ceil(icc.length / size);
    for (let index = 0; index < count; index++) {
      parts.push(...jpegSegment(0xe2, ICC_PREFIX, new Uint8Array([index + 1, count]), icc.subarray(index * size, (index + 1) * size)));
    }
  }
  return [...parts, ...kept.map(segment => segment.raw), tail];
}

function pngChunk(type, parts) {
  const label = encoder.encode(type);
  const header = new Uint8Array(8);
  const checksum = new Uint8Array(4);
  viewOf(header).setUint32(0, parts.reduce((total, part) => total + part.length, 0));
  header.set(label, 4);
  let crc = -1;
  for (const part of [label, ...parts]) for (const byte of part) {
    crc ^= byte;
    for (let index = 0; index < 8; index++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  viewOf(checksum).setUint32(0, (crc ^ -1) >>> 0);
  return [header, ...parts, checksum];
}

function withPngMetadata(bytes, exif, icc) {
  const [header, ...rest] = containerChunks(bytes, false);
  const omitted = new Set(icc ? ['iCCP', 'sRGB', 'gAMA', 'cHRM', 'cICP', 'eXIf'] : ['iCCP', 'eXIf']);
  const result = [bytes.subarray(0, 8), header.raw];
  if (icc) result.push(...pngChunk('iCCP', [encoder.encode('sRGB'), new Uint8Array(2), zlibSync(icc)]));
  if (exif) result.push(...pngChunk('eXIf', [exif]));
  return [...result, ...rest.filter(chunk => !omitted.has(chunk.type)).map(chunk => chunk.raw)];
}

function webpChunk(type, data) {
  const result = new Uint8Array(data.length + 8 + data.length % 2);
  result.set(encoder.encode(type));
  viewOf(result).setUint32(4, data.length, true);
  result.set(data, 8);
  return result;
}

function withWebpMetadata(bytes, exif, icc, width, height) {
  const chunks = containerChunks(bytes, true);
  const originalHeader = chunks.find(chunk => chunk.type === 'VP8X');
  if (!originalHeader && !exif && !icc) return [bytes];
  const image = chunks.filter(chunk => !['VP8X', 'ICCP', 'EXIF'].includes(chunk.type));
  const alpha = image.some(chunk => (chunk.type === 'ALPH') || (chunk.type === 'VP8L' && (chunk.data[4] & 0x10)));
  const header = new Uint8Array(10);
  header[0] = (icc ? 0x20 : 0) | (alpha ? 0x10 : 0) | (exif ? 0x08 : 0);
  [width - 1, height - 1].forEach((value, index) => {
    const offset = 4 + index * 3;
    header[offset] = value;
    header[offset + 1] = value >> 8;
    header[offset + 2] = value >> 16;
  });
  const parts = [webpChunk('VP8X', header)];
  if (icc) parts.push(webpChunk('ICCP', icc));
  parts.push(...image.map(chunk => chunk.raw));
  if (exif) parts.push(webpChunk('EXIF', exif));
  const riff = new Uint8Array(12);
  riff.set(encoder.encode('RIFF'));
  riff.set(encoder.encode('WEBP'), 8);
  viewOf(riff).setUint32(4, 4 + parts.reduce((sum, part) => sum + part.length, 0), true);
  return [riff, ...parts];
}

function embeddedIcc(bytes) {
  if (bytes[0] === 255 && bytes[1] === 216) {
    const parts = jpegParts(bytes).segments.filter(segment => segment.type === 0xe2 && startsWith(segment.data, ICC_PREFIX) && segment.data.length > 14)
      .map(({ data }) => data).sort((a, b) => a[12] - b[12]);
    if (!parts.length || parts.some((part, index) => part[12] !== index + 1 || part[13] !== parts.length)) return null;
    const profile = new Uint8Array(parts.reduce((length, part) => length + part.length - 14, 0));
    let index = 0;
    for (const part of parts) { const slice = part.subarray(14); profile.set(slice, index); index += slice.length; }
    return profile;
  }
  if (signature(bytes, 'RIFF') && signature(bytes.subarray(8), 'WEBP')) {
    return containerChunks(bytes, true).find(chunk => chunk.type === 'ICCP')?.data ?? null;
  }
  if (bytes[0] === 137 && signature(bytes.subarray(1), 'PNG')) {
    const profile = containerChunks(bytes, false).find(chunk => chunk.type === 'iCCP')?.data;
    if (profile) {
      const zero = profile.indexOf(0);
      if (zero > 0 && profile[zero + 1] === 0) return unzlibSync(profile.subarray(zero + 2));
    }
  }
  return null;
}

function isDisplayP3(profile) {
  if (!profile || profile.length < 132 || !signature(profile.subarray(36), 'acsp')) return false;
  const view = viewOf(profile);
  const count = view.getUint32(128);
  if (132 + 12 * count > profile.length) return false;
  const tags = new Map();
  for (let i = 0; i < count; i++) {
    const tag = 132 + 12 * i;
    const offset = view.getUint32(tag + 4);
    if (offset + view.getUint32(tag + 8) <= profile.length) tags.set(ascii.decode(profile.subarray(tag, tag + 4)), offset);
  }
  const s15 = offset => view.getInt32(offset) / 65536;
  const expected = [['rXYZ', .5151, .2412], ['gXYZ', .292, .6923], ['bXYZ', .1571, .0666]];
  if (!expected.every(([name, x, y]) => {
    const at = tags.get(name);
    return at !== undefined && at + 20 <= profile.length && signature(profile.subarray(at), 'XYZ ') &&
      Math.abs(s15(at + 8) - x) < .015 && Math.abs(s15(at + 12) - y) < .015;
  })) return false;
  const curve = tags.get('rTRC');
  if (curve === undefined || curve + 12 > profile.length) return false;
  let half;
  if (signature(profile.subarray(curve), 'curv')) {
    const samples = view.getUint32(curve + 8);
    if (samples === 1 && curve + 14 <= profile.length) half = .5 ** (view.getUint16(curve + 12) / 256);
    if (samples > 1 && curve + 12 + 2 * samples <= profile.length) {
      const mid = (samples - 1) / 2;
      const a = view.getUint16(curve + 12 + Math.floor(mid) * 2) / 65535;
      const b = view.getUint16(curve + 12 + Math.ceil(mid) * 2) / 65535;
      half = (a + b) / 2;
    }
  }
  if (signature(profile.subarray(curve), 'para') && curve + 16 <= profile.length) {
    const type = view.getUint16(curve + 8);
    if (type === 0) half = .5 ** s15(curve + 12);
    if (type >= 1 && type <= 4 && curve + (type === 4 ? 36 : type === 2 ? 28 : 24) <= profile.length) {
      half = (.5 * s15(curve + 16) + s15(curve + 20)) ** s15(curve + 12);
      if (type === 2) half += s15(curve + 24);
      if (type === 4) half += s15(curve + 32);
    }
  }
  return Math.abs(half - .214) < .018;
}
let supportsP3;
export async function outputColorProfile(blob, output) {
  if (!output.includeIcc) return;
  supportsP3 ??= document.createElement('canvas').getContext('2d', { colorSpace: 'display-p3' })?.getContextAttributes?.().colorSpace === 'display-p3';
  if (!supportsP3) return;
  try {
    const profile = embeddedIcc(new Uint8Array(await blob.arrayBuffer()));
    if (isDisplayP3(profile)) return { colorSpace: 'display-p3', profile };
  } catch { /* The default sRGB canvas is used for damaged or unsupported profiles. */ }
}

export async function writeOutputMetadata(blob, source, dimensions, output, colorProfile, developedExif) {
  const { w, h } = dimensions;
  const [buffer, rawExif, fallbackIcc] = await Promise.all([
    blob.arrayBuffer(), output.includeExif && !developedExif ? sourceExif(source) : null,
    output.includeIcc ? (colorProfile?.profile ?? srgbProfile()) : null,
  ]);
  const bytes = new Uint8Array(buffer);
  const exif = developedExif && output.includeExif ? createRawExif(developedExif, dimensions) : normalizedExif(rawExif, w, h);
  const encodedProfile = colorProfile ? embeddedIcc(bytes) : null;
  const icc = isDisplayP3(encodedProfile) ? encodedProfile : fallbackIcc;
  const parts = output.format === 'jpeg' ? withJpegMetadata(bytes, exif, icc)
    : output.format === 'png' ? withPngMetadata(bytes, exif, icc)
      : withWebpMetadata(bytes, exif, icc, w, h);
  return new Blob(parts, { type: blob.type });
}
