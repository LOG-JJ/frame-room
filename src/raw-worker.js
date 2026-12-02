import { LibRaw } from '@colorhythm/libraw-wasm';
import wasmUrl from '@colorhythm/libraw-wasm/libraw.wasm?url';
import { usesNikonHighEfficiency } from './nef-compression.js';

function shootingMetadata(decoder) {
  const camera = decoder.getIParams();
  const shot = decoder.getImgOther();
  const lens = decoder.getLensInfo();
  const timestamp = Number(shot.timestamp);
  const date = timestamp > 0 ? new Date(timestamp * 1000) : null;
  const fields = {
    Make: camera.make || camera.normalized_make,
    Model: camera.model || camera.normalized_model,
    Software: camera.software,
    Artist: shot.artist,
    ImageDescription: shot.desc,
    ISO: Math.round(shot.iso_speed),
    ExposureTime: shot.shutter,
    FNumber: shot.aperture,
    FocalLength: shot.focal_len,
    FocalLengthIn35mmFilm: lens.FocalLengthIn35mmFormat,
    LensModel: lens.Lens || lens.makernotes.Lens,
    LensMake: lens.LensMake,
    DateTimeOriginal: date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 19).replace('T', ' ').replace(/-/g, ':') : '',
  };
  const cleanFields = Object.fromEntries(Object.entries(fields).flatMap(([key, value]) => {
    const clean = typeof value === 'string' ? value.trim() : value;
    return (typeof clean === 'string' ? clean.length > 0 : Number.isFinite(clean) && clean > 0) ? [[key, clean]] : [];
  }));
  const location = shot.parsed_gps;
  const lat = String.fromCharCode(location.latref);
  const lon = String.fromCharCode(location.longref);
  const gps = location.gpsparsed && ['N', 'S'].includes(lat) && ['E', 'W'].includes(lon) ? {
    GPSLatitude: location.latitude, GPSLatitudeRef: lat, GPSLongitude: location.longitude, GPSLongitudeRef: lon,
    GPSAltitude: location.altitude, GPSAltitudeRef: location.altref === 1 ? 1 : 0,
  } : {};
  return { fields: cleanFields, gps };
}

async function decode(file, preview) {
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error('RAW 디코더를 불러올 수 없습니다.');
  await LibRaw.initialize(await response.arrayBuffer());
  const decoder = new LibRaw();
  await decoder.waitUntilReady();
  try {
    const input = await file.arrayBuffer();
    decoder.open(input);
    const metadata = preview ? shootingMetadata(decoder) : undefined;
    if (/\.nef$/i.test(file.name) && usesNikonHighEfficiency(input)) {
      try {
        decoder.unpackThumb();
        const image = decoder.dcrawMakeMemThumb();
        if (image.type_ === 'LIBRAW_IMAGE_JPEG') return { cameraJpeg: new Blob([image.data], { type: 'image/jpeg' }), metadata };
      } catch { /* LibRaw can identify an HE file without a usable JPEG preview. */ }
      throw new Error('고효율 NEF에서 사용할 수 있는 내장 JPEG를 찾지 못했습니다.');
    }
    decoder.setUseCameraWb(1);
    decoder.setOutputColor(1); // sRGB
    decoder.setOutputBps(8);
    decoder.setGamma(0, 1 / 2.4);
    decoder.setGamma(1, 12.92);
    decoder.unpack();
    decoder.dcrawProcess();
    return { pixels: decoder.dcrawMakeMemImage(), metadata };
  } finally {
    decoder.dispose();
  }
}

function rawCanvas({ width, height, colors, bits, type_, data }) {
  if (type_ !== 'LIBRAW_IMAGE_BITMAP' || bits !== 8 || ![1, 3].includes(colors) ||
      width <= 0 || height <= 0 || data.length !== width * height * colors) {
    throw new Error('이 RAW 파일의 픽셀 형식은 지원하지 않습니다.');
  }
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
  if (!ctx) throw new Error('이 브라우저에서 RAW 이미지를 그릴 수 없습니다.');
  const rowCount = 128;
  for (let y = 0; y < height; y += rowCount) {
    const strip = ctx.createImageData(width, Math.min(rowCount, height - y));
    const rgba = strip.data;
    let input = y * width * colors;
    if (colors === 3) {
      for (let index = 0; index < rgba.length; index += 4) {
        rgba[index] = data[input++];
        rgba[index + 1] = data[input++];
        rgba[index + 2] = data[input++];
        rgba[index + 3] = 255;
      }
    } else {
      for (let index = 0; index < rgba.length; index += 4) {
        rgba[index] = rgba[index + 1] = rgba[index + 2] = data[input++];
        rgba[index + 3] = 255;
      }
    }
    ctx.putImageData(strip, 0, y);
  }
  return canvas;
}

self.onmessage = async ({ data: { file, preview } }) => {
  try {
    if (typeof OffscreenCanvas === 'undefined') throw new Error('이 브라우저에서 RAW 처리를 지원하지 않습니다.');
    const { pixels, cameraJpeg, metadata } = await decode(file, preview);
    if (cameraJpeg) {
      if (preview) self.postMessage({ raster: cameraJpeg, cameraPreview: true, metadata });
      else {
        const bitmap = await createImageBitmap(cameraJpeg);
        self.postMessage({ bitmap }, [bitmap]);
      }
      return;
    }
    const { width, height } = pixels;
    const canvas = rawCanvas(pixels);
    if (!preview) {
      const bitmap = canvas.transferToImageBitmap();
      self.postMessage({ bitmap }, [bitmap]);
      return;
    }
    const scale = Math.min(1, 2700 / Math.max(width, height));
    const screen = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    const ctx = screen.getContext('2d', { alpha: false });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, screen.width, screen.height);
    canvas.width = canvas.height = 1;
    const raster = await screen.convertToBlob({ type: 'image/jpeg', quality: .94 });
    self.postMessage({ raster, width, height, metadata });
  } catch (error) {
    const message = Number.isInteger(error.code)
      ? 'RAW 파일을 읽을 수 없습니다. 카메라 기종이나 압축 방식이 지원되지 않거나 파일이 손상됐을 수 있습니다.'
      : error.message || 'RAW 파일을 읽을 수 없습니다.';
    self.postMessage({ error: message });
  }
};
