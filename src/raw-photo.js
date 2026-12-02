import { readCaptionExif } from './metadata.js';

export const rawExtensions = [
  '.dng', '.cr2', '.cr3', '.crw', '.nef', '.nrw', '.arw', '.sr2', '.srf', '.raf',
  '.rw2', '.rwl', '.orf', '.pef', '.srw', '.3fr', '.fff', '.iiq', '.x3f', '.raw',
  '.mrw', '.erf', '.mef', '.mos', '.dcr', '.kdc',
];
const extensions = new Set(rawExtensions);
const baseTags = new Set(['Make', 'Model', 'Artist', 'ImageDescription', 'Software']);

export function isRawPhoto(name) {
  return extensions.has(name.toLowerCase().match(/\.[^.]+$/)?.[0]);
}

let queue = Promise.resolve();

function readInWorker(file, preview, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = new Worker(new URL('./raw-worker.js', import.meta.url), { type: 'module' });
    const timeout = setTimeout(() => finish(new Error('RAW 파일 처리 시간이 초과되었습니다.')), 120_000);
    const abort = () => finish(signal.reason);
    function finish(error, data) {
      clearTimeout(timeout);
      worker.terminate();
      signal?.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve(data);
    }
    worker.onmessage = ({ data }) => finish(data.error ? new Error(data.error) : null, data);
    worker.onerror = () => finish(new Error('RAW 디코더를 실행할 수 없습니다.'));
    worker.onmessageerror = () => finish(new Error('디코딩한 RAW 이미지를 가져올 수 없습니다.'));
    signal?.addEventListener('abort', abort, { once: true });
    try { worker.postMessage({ file, preview }); } catch (error) { finish(error); }
  });
}

function decode(file, preview, signal) {
  // LibRaw needs large working buffers. Run a single RAW decode at a time.
  const job = queue.then(() => readInWorker(file, preview, signal));
  queue = job.catch(() => {});
  return job;
}

export async function readRawPreview(file, signal) {
  const [developed, exif] = await Promise.all([decode(file, true, signal), readCaptionExif(file)]);
  for (const [key, value] of Object.entries(developed.metadata.fields)) {
    if (exif[key] == null || exif[key] === '' || (exif[key] === 0 && key !== 'ExposureBiasValue')) exif[key] = value;
    const tag = key === 'ISO' ? 'ISOSpeedRatings' : key;
    const path = (baseTags.has(key) ? 'Exif.Image.' : 'Exif.Photo.') + tag;
    if (!exif.entries.some(entry => entry.path === path)) exif.entries.push({ path, label: key, value: String(exif[key]) });
  }
  for (const [key, value] of Object.entries(developed.metadata.gps)) {
    if (exif.gps[key] == null) exif.gps[key] = value;
    const path = 'Exif.GPSInfo.' + key;
    if (!exif.entries.some(entry => entry.path === path)) exif.entries.push({ path, label: key, value: String(exif.gps[key]) });
  }
  return { raster: developed.raster, width: developed.width, height: developed.height, cameraPreview: developed.cameraPreview, exif };
}

export async function readRawImage(file, signal) {
  return (await decode(file, false, signal)).bitmap;
}
