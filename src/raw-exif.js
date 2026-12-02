const encoder = new TextEncoder();
const typeSizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 10: 8 };

function field(tag, type, value) {
  if (type === 2) {
    if (typeof value !== 'string' || !value.trim()) return null;
    const bytes = encoder.encode(value.replaceAll('\0', '').trim().slice(0, 500) + '\0');
    return { tag, type, count: bytes.length, bytes };
  }
  const values = Array.isArray(value) ? value : [value];
  if (!values.length || values.some(number => !Number.isFinite(number) || (number < 0 && type !== 10))) return null;
  const bytes = new Uint8Array(values.length * typeSizes[type]);
  const view = new DataView(bytes.buffer);
  values.forEach((number, index) => {
    const offset = index * typeSizes[type];
    if (type === 1 || type === 7) view.setUint8(offset, Math.min(255, Math.round(number)));
    else if (type === 3) view.setUint16(offset, Math.min(65535, Math.round(number)), true);
    else if (type === 4) view.setUint32(offset, Math.min(0xffffffff, Math.round(number)), true);
    else {
      const maxNumerator = type === 10 ? 0x7fffffff : 0xffffffff;
      const denominator = Math.max(1, Math.min(1000000, Math.floor(maxNumerator / (Math.abs(number) || 1))));
      const numerator = Math.round(number * denominator);
      if (type === 10) view.setInt32(offset, numerator, true);
      else view.setUint32(offset, numerator, true);
      view.setUint32(offset + 4, denominator, true);
    }
  });
  return { tag, type, count: values.length, bytes };
}

function exifDate(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) value = value.toISOString();
  return typeof value === 'string' ? value.match(/^\d{4}[:-]\d{2}[:-]\d{2}[ T]\d{2}:\d{2}:\d{2}/)?.[0].replaceAll('-', ':').replace('T', ' ') : undefined;
}

function gpsFields(gps = {}) {
  if (!['N', 'S'].includes(gps.GPSLatitudeRef) || !['E', 'W'].includes(gps.GPSLongitudeRef) ||
      gps.GPSLatitude?.length !== 3 || gps.GPSLongitude?.length !== 3 ||
      ![...gps.GPSLatitude, ...gps.GPSLongitude].every(Number.isFinite)) return [];
  return [
    [0, 1, [2, 3, 0, 0]],
    [1, 2, gps.GPSLatitudeRef], [2, 5, gps.GPSLatitude],
    [3, 2, gps.GPSLongitudeRef], [4, 5, gps.GPSLongitude],
    [5, 1, Number(gps.GPSAltitudeRef) === 1 ? 1 : 0], [6, 5, gps.GPSAltitude],
  ];
}

// RAW TIFF directories point into sensor data. Write ordinary EXIF directories for the developed pixels.
export function createRawExif(exif, { w, h }) {
  const root = [
    [256, 4, w], [257, 4, h], [270, 2, exif.ImageDescription], [271, 2, exif.Make], [272, 2, exif.Model],
    [274, 3, 1], [305, 2, exif.Software], [306, 2, exifDate(exif.ModifyDate)], [315, 2, exif.Artist], [33432, 2, exif.Copyright],
  ];
  const photo = [
    [33434, 5, exif.ExposureTime], [33437, 5, exif.FNumber], [34855, 3, exif.ISO],
    [36864, 7, [48, 50, 51, 50]], [36867, 2, exifDate(exif.DateTimeOriginal)], [36868, 2, exifDate(exif.CreateDate)],
    [37380, 10, exif.ExposureBiasValue], [37386, 5, exif.FocalLength],
    [40961, 3, 1], [40962, 4, w], [40963, 4, h],
    [41989, 3, exif.FocalLengthIn35mmFilm ?? exif.FocalLengthIn35mmFormat],
    [42035, 2, exif.LensMake], [42036, 2, exif.LensModel],
  ];
  const gps = gpsFields(exif.gps);
  const directories = [root, photo, ...(gps.length ? [gps] : [])].map(fields => fields.map(args => field(...args)).filter(Boolean));
  const rootSize = 6 + (directories[0].length + (gps.length ? 2 : 1)) * 12;
  const photoStart = 8 + rootSize;
  directories[0].push(field(34665, 4, photoStart));
  if (gps.length) directories[0].push(field(34853, 4, photoStart + 6 + directories[1].length * 12));
  const firstData = directories.reduce((size, directory) => size + 6 + directory.length * 12, 8);
  const dataSize = directories.flat().reduce((size, entry) => size + (entry.bytes.length > 4 ? entry.bytes.length + entry.bytes.length % 2 : 0), 0);
  const tiff = new Uint8Array(firstData + dataSize);
  const view = new DataView(tiff.buffer);
  tiff.set([73, 73, 42, 0, 8, 0, 0, 0]);
  let directoryStart = 8;
  let dataAt = firstData;
  for (const directory of directories) {
    directory.sort((a, b) => a.tag - b.tag);
    view.setUint16(directoryStart, directory.length, true);
    directory.forEach(({ tag, type, count, bytes }, index) => {
      const offset = directoryStart + 2 + index * 12;
      view.setUint16(offset, tag, true);
      view.setUint16(offset + 2, type, true);
      view.setUint32(offset + 4, count, true);
      if (bytes.length <= 4) tiff.set(bytes, offset + 8);
      else {
        view.setUint32(offset + 8, dataAt, true);
        tiff.set(bytes, dataAt);
        dataAt += bytes.length + bytes.length % 2;
      }
    });
    directoryStart += 6 + directory.length * 12;
  }
  return tiff;
}
