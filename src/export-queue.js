import { zip } from 'fflate';
import { prepareCaptionAssets } from './caption-assets.js';
import { outputColorProfile, writeOutputMetadata } from './metadata.js';
import { FORMATS, encodeCanvas, exportDimensions, geometry, renderCanvas } from './render.js';
import { readRawImage } from './raw-photo.js';
import { nefloHost } from './neflo-host.js';
import { flip, measureList, reducedMotion } from './motion.js';

const element = id => document.getElementById(id);
const historyKey = 'frame-room.exports.v1';
const modes = { exif: 'EXIF', matte: '여백', cinema: '시네마' };
const statuses = { queued: '대기 중', running: '처리 중', ready: '저장 대기', saved: nefloHost ? '저장됨' : '다운로드 시작', failed: '실패', canceled: '취소됨', expired: '이전 세션' };
const mobileSave = Boolean(nefloHost) || new URL(location.href).searchParams.get('mobilesave') === '1' ||
  /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function formattedBytes(size) {
  return size >= 1024 * 1024 ? (size / (1024 * 1024)).toFixed(1) + ' MB' : Math.max(1, Math.round(size / 1024)) + ' KB';
}

function readHistory() {
  try {
    const records = JSON.parse(localStorage.getItem(historyKey));
    if (!Array.isArray(records)) return [];
    return records.slice(0, 80).filter(job => job && typeof job.name === 'string' && typeof job.meta === 'string' && typeof job.id === 'string')
      .map(job => ({
        ...job, data: null, progress: 1,
        status: ['saved', 'failed', 'canceled'].includes(job.status) ? job.status : 'expired',
      }));
  } catch { return []; }
}

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function archiveName() {
  const date = new Date();
  const stamp = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(value => String(value).padStart(2, '0')).join('');
  return 'frame-room-' + stamp + '.zip';
}

async function archiveJobs(jobs) {
  const files = Object.create(null);
  const names = new Set();
  for (const job of jobs) {
    const dot = job.name.lastIndexOf('.');
    let key = job.name;
    let suffix = 2;
    while (names.has(key.toLowerCase())) key = job.name.slice(0, dot) + '-' + suffix++ + job.name.slice(dot);
    files[key] = new Uint8Array(await job.data.arrayBuffer());
    names.add(key.toLowerCase());
  }
  return new Promise((resolve, reject) => {
    zip(files, { level: 0 }, (error, bytes) => error ? reject(error) : resolve(new Blob([bytes], { type: 'application/zip' })));
  });
}

export function photoOutputName(photo, settings) {
  const base = photo.name.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 150) || 'photo';
  const ratio = settings.ratios[settings.mode];
  let slug = settings.mode;
  if (settings.mode === 'cinema') slug += '-' + Math.round(settings.frame.cinemaRatio * 100);
  if (ratio && ratio.preset !== 'original') {
    const terms = ratio.preset === 'custom' ? [ratio.width, ratio.height] : ratio.preset.split(':');
    if (ratio.flipped) terms.reverse();
    slug += '-' + terms.join('x');
  }
  return base + '-' + slug + '.' + FORMATS[settings.output.format].extension;
}

function jobAction(text, label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button bordered compact-button';
  button.textContent = text;
  if (label) button.setAttribute('aria-label', label);
  button.addEventListener('click', action);
  return button;
}

export function setupExportQueue({ notify }) {
  const dialog = element('exportQueueDialog');
  const jobs = readHistory();
  const batches = [];
  const rows = new Map();
  let running = false;
  let zipBusy = false;
  let nativeSaveBusy = false;

  function persist() {
    const records = jobs.slice(0, 80).map(({ id, name, source, meta, status, size, error, savedAt }) =>
      ({ id, name, source, meta, status, size, error, savedAt }));
    try { localStorage.setItem(historyKey, JSON.stringify(records)); } catch { /* The current queue still works. */ }
  }
  function update() {
    const active = jobs.filter(job => job.status === 'queued' || job.status === 'running');
    const ready = jobs.filter(job => job.status === 'ready' && job.data);
    const failures = jobs.filter(job => job.status === 'failed' && !job.dismissed);
    const count = active.length || ready.length || failures.length;
    const badge = element('queueCount');
    const previousCount = badge.textContent;
    badge.hidden = count === 0;
    badge.textContent = count;
    if (!badge.hidden && String(count) !== previousCount && !reducedMotion()) {
      for (const animation of badge.getAnimations()) if (animation.id === 'queue-count') animation.cancel();
      badge.animate([{ opacity: 0.55, scale: 0.88 }, { opacity: 1, scale: 1 }], { id: 'queue-count', duration: 165 });
    }
    const progress = element('progress');
    const current = active.find(job => job.status === 'running');
    element('exportFeedback').hidden = !active.length;
    element('progressLabel').textContent = current?.step ?? '내보내기 대기 중';
    progress.value = current?.progress ?? 0;
    const summary = [
      active.length ? active.length + '장 처리 중' : '',
      ready.length ? ready.length + '장 저장 대기' : '', failures.length ? failures.length + '장 확인 필요' : '',
    ].filter(Boolean).join(' · ');
    element('queueSummary').textContent = summary || (jobs.length ? jobs.length + '개 기록' : '아직 내보낸 사진이 없습니다.');
    element('saveQueueZip').hidden = ready.length < 2;
    element('saveQueueZip').disabled = zipBusy || nativeSaveBusy;
    element('clearQueueHistory').disabled = !jobs.some(job => ['saved', 'failed', 'canceled', 'expired'].includes(job.status));
    if (dialog.open) renderRows();
  }
  function renderRows() {
    const holder = element('queueJobs');
    const previous = [...holder.children].filter(row => !row.classList.contains('flip-leaving'));
    const jobIds = new Set(jobs.map(job => job.id));
    const layoutChanged = jobs.length !== previous.length || jobs.some((job, index) =>
      job.id !== previous[index]?.dataset.id || rows.get(job.id)?.layout !== layoutKey(job));
    const before = layoutChanged ? measureList(previous) : null;
    const leaving = [];
    for (const row of previous) {
      if (jobIds.has(row.dataset.id)) continue;
      leaving.push([row, before.get(row.dataset.id)]);
      rows.delete(row.dataset.id);
      row.remove();
    }
    const current = jobs.map((job, index) => {
      const entry = rows.get(job.id) ?? createRow(job);
      updateRow(entry, job);
      if (holder.children[index] !== entry.row) holder.insertBefore(entry.row, holder.children[index] ?? null);
      return [job.id, entry.row];
    });
    if (before) flip({
      host: holder, before, current, leaving, firstEnter: true, stagger: 12, duration: 200,
      enter: () => ({ keyframes: [{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }], options: { duration: 170 } }),
      leave: () => [{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '0 -5px' }],
    });
  }
  function layoutKey(job) {
    return [job.status, Boolean(job.thumb), Boolean(job.data), Boolean(job.dismissed)].join('/');
  }
  function createRow(job) {
    const row = document.createElement('li');
    row.dataset.id = job.id;
    const details = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = job.name;
    name.title = job.name;
    const status = document.createElement('span');
    const bar = document.createElement('progress');
    bar.max = 1;
    const thumb = document.createElement('img');
    thumb.alt = '';
    const actions = document.createElement('div');
    actions.className = 'queue-row-actions';
    details.append(name, status, bar);
    row.append(thumb, details, actions);
    const entry = { row, status, bar, thumb, actions };
    rows.set(job.id, entry);
    return entry;
  }
  function updateRow(entry, job) {
    const { status, bar, thumb, actions } = entry;
    status.textContent = [job.step || statuses[job.status], job.meta, job.size && formattedBytes(job.size), job.error].filter(Boolean).join(' · ');
    status.classList.toggle('queue-error', job.status === 'failed');
    bar.hidden = job.status !== 'running';
    if (!bar.hidden) {
      bar.value = job.progress;
      bar.setAttribute('aria-label', job.step);
    }
    thumb.hidden = !job.thumb;
    if (job.thumb && thumb.getAttribute('src') !== job.thumb) thumb.src = job.thumb;
    const layout = layoutKey(job);
    const actionState = layout + '/' + nativeSaveBusy;
    if (entry.actionState === actionState) return;
    if (entry.layout && entry.layout !== layout && !reducedMotion()) {
      entry.statusMotion?.cancel();
      entry.statusMotion = status.animate([{ opacity: .45 }, { opacity: 1 }], { duration: 150 });
    }
    entry.layout = layout;
    entry.actionState = actionState;
    actions.replaceChildren();
    if (job.data) {
      const save = jobAction('저장', job.name + ' 저장', () => saveOne(job));
      save.disabled = nativeSaveBusy;
      actions.append(save);
    }
    if (job.status === 'failed' && !job.dismissed) {
      actions.append(jobAction('경고 닫기', job.name + ' 경고 닫기', () => { job.dismissed = true; update(); }));
    }
    if (job.status === 'queued' || job.status === 'running') {
      actions.append(jobAction('취소', job.name + ' 취소', () => {
        Object.assign(job, { status: 'canceled', step: '', photo: null });
        job.rawAbort?.abort();
        persist();
        update();
      }));
    } else {
      actions.append(jobAction('삭제', job.name + ' 기록 삭제', () => removeJob(job)));
    }
  }
  function removeJob(job) {
    jobs.splice(jobs.indexOf(job), 1);
    job.data = null;
    persist();
    update();
  }
  function markSaved(list) {
    const savedAt = Date.now();
    for (const job of list) Object.assign(job, { status: 'saved', step: '', savedAt, data: null });
    persist();
    update();
  }
  async function saveNative(name, data, list) {
    nativeSaveBusy = true;
    update();
    try {
      const result = await nefloHost.exportFile(name, data);
      if (result === 'saved') {
        markSaved(list);
        notify('파일을 저장했습니다.');
      } else if (result === 'share') notify('공유 메뉴를 열었습니다.');
    } catch (error) {
      notify(error.message);
    } finally {
      nativeSaveBusy = false;
      update();
    }
  }
  async function saveOne(job) {
    if (!job.data || nativeSaveBusy || (nefloHost && zipBusy)) return;
    const { data } = job;
    if (nefloHost) return saveNative(job.name, data, [job]);
    const file = new File([data], job.name, { type: data.type });
    if (mobileSave && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); markSaved([job]); return; } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    download(job.name, data);
    markSaved([job]);
  }
  async function saveZip(list) {
    if (zipBusy || nativeSaveBusy || !list.length) return;
    zipBusy = true;
    update();
    try {
      const archive = await archiveJobs(list.map(({ data, name }) => ({ data, name })));
      if (nefloHost) return await saveNative(archiveName(), archive, list);
      download(archiveName(), archive);
      markSaved(list);
      notify(list.length + '장 ZIP 다운로드를 시작했습니다.');
    } catch { notify('ZIP을 만들지 못했습니다. 큐에서 파일별로 저장할 수 있습니다.'); }
    finally { zipBusy = false; update(); }
  }
  async function saveReady() {
    const ready = jobs.filter(job => job.status === 'ready' && job.data);
    if (!ready.length) return;
    const files = ready.slice(0, 10).map(job => new File([job.data], job.name, { type: job.data.type }));
    if (!nefloHost && mobileSave && ready.length <= 10 && navigator.canShare?.({ files })) {
      try { await navigator.share({ files }); markSaved(ready); return; } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    await saveZip(ready);
  }

  async function runJob(job, settings, readyAssets) {
    if (job.status !== 'queued' || !job.photo) return;
    const photo = job.photo;
    const change = (step, progress) => { Object.assign(job, { step, progress }); update(); };
    job.status = 'running';
    const canvas = document.createElement('canvas');
    let bitmap;
    try {
      change('액자 합성 준비', .15);
      const profile = photo.raw ? undefined : await outputColorProfile(photo.blob, settings.output);
      await readyAssets;
      if (job.status === 'canceled') return;
      if (photo.raw && !photo.cameraPreview) {
        change('RAW 원본 현상 중', .2);
        job.rawAbort = new AbortController();
        bitmap = await readRawImage(photo.blob, job.rawAbort.signal);
        if (job.status === 'canceled') return;
      }
      renderCanvas(canvas, bitmap ? { ...photo, image: bitmap } : photo, settings, job.layout, job.dimensions, { colorSpace: profile?.colorSpace });
      bitmap?.close();
      bitmap = undefined;
      change('파일 인코딩', .48);
      const encoded = await encodeCanvas(canvas, FORMATS[settings.output.format], settings.output.quality);
      if (job.status === 'canceled') return;
      change('메타데이터 쓰는 중', .8);
      const data = await writeOutputMetadata(encoded, photo.blob, job.dimensions, settings.output, profile, photo.raw ? photo.exif : undefined);
      if (job.status !== 'canceled') Object.assign(job, { data, size: data.size, status: 'ready' });
    } catch (error) {
      if (job.status !== 'canceled') Object.assign(job, { error: error?.message ?? '파일을 처리할 수 없습니다.', status: 'failed' });
    } finally {
      bitmap?.close();
      canvas.width = canvas.height = 1;
      Object.assign(job, { step: '', photo: null, rawAbort: null, progress: 1 });
      persist();
      update();
    }
  }
  async function run() {
    if (running) return;
    running = true;
    try {
      while (batches.length) {
        const { group, settings, batch, readyAssets } = batches.shift();
        for (const job of group) await runJob(job, settings, readyAssets);
        const ready = group.filter(job => job.status === 'ready');
        if (ready.length && mobileSave) {
          if (!dialog.open) dialog.showModal();
          update();
          notify(ready.length + '장이 저장 준비됐습니다.');
        } else if (ready.length && batch) {
          await saveZip(ready);
        } else if (ready.length) {
          await saveOne(ready[0]);
          notify('사진 다운로드를 시작했습니다.');
        }
        if (group.some(job => job.status === 'failed')) notify('일부 파일을 처리하지 못했습니다. 내보내기 큐를 확인하세요.');
      }
    } finally { running = false; update(); }
  }

  function thumbnail(photo, settings) {
    const canvas = document.createElement('canvas');
    const layout = geometry(photo, settings, true);
    const scale = 64 / Math.max(layout.w, layout.h);
    renderCanvas(canvas, photo, settings, layout, { w: Math.max(1, Math.round(layout.w * scale)), h: Math.max(1, Math.round(layout.h * scale)) }, { original: true, preview: true });
    return canvas.toDataURL('image/jpeg', .63);
  }
  function enqueue(photos, settings, batch) {
    if (!photos.length) return;
    const snapshot = structuredClone(settings);
    const group = photos.map(item => {
      const photo = { ...item };
      const layout = geometry(photo, snapshot);
      const dimensions = exportDimensions(layout, snapshot);
      const format = FORMATS[snapshot.output.format].label;
      const meta = modes[snapshot.mode] + ' · ' + format + ' · ' + dimensions.w + ' × ' + dimensions.h;
      return { id: crypto.randomUUID(), name: photoOutputName(photo, snapshot), photo, layout, dimensions, meta, status: 'queued',
        source: photo.name, progress: 0, thumb: thumbnail(photo, snapshot) };
    });
    jobs.unshift(...group);
    const old = jobs.slice(80).filter(job => ['saved', 'expired', 'failed', 'canceled'].includes(job.status));
    for (const job of old) jobs.splice(jobs.indexOf(job), 1);
    const readyAssets = prepareCaptionAssets(snapshot.captions, photos);
    readyAssets.catch(() => {});
    batches.push({ group, settings: snapshot, batch, readyAssets });
    persist();
    update();
    run();
  }
  element('openExportQueue').addEventListener('click', () => { dialog.showModal(); update(); });
  element('closeExportQueue').addEventListener('click', () => dialog.close());
  element('saveQueueZip').textContent = nefloHost ? '준비된 파일 ZIP 저장 · 공유' :
    mobileSave ? '준비된 사진 저장 · 공유' : '준비된 파일 ZIP 저장';
  element('saveQueueZip').addEventListener('click', saveReady);
  element('clearQueueHistory').addEventListener('click', () => {
    for (let index = jobs.length - 1; index >= 0; index--) {
      if (['saved', 'expired', 'failed', 'canceled'].includes(jobs[index].status)) jobs.splice(index, 1);
    }
    persist();
    update();
  });
  update();
  return { enqueue };
}

export function setupSizeEstimate() {
  const display = element('estimatedSize');
  let sequence = 0;
  let timer;
  let key = '';
  return (photo, settings, layout, dimensions) => {
    if (!photo) { display.textContent = ''; key = ''; sequence++; clearTimeout(timer); return; }
    const output = settings.output;
    const signature = JSON.stringify([photo.id, photo.rotation, layout, dimensions, settings.frame.colors, settings.captions, output]);
    if (signature === key) return;
    key = signature;
    const revision = ++sequence;
    clearTimeout(timer);
    display.textContent = '계산 중';
    timer = setTimeout(async () => {
      const canvas = document.createElement('canvas');
      try {
        const area = dimensions.w * dimensions.h;
        const factor = Math.min(1, Math.sqrt(2_500_000 / area));
        const size = { w: Math.max(1, Math.round(dimensions.w * factor)), h: Math.max(1, Math.round(dimensions.h * factor)) };
        renderCanvas(canvas, photo, settings, layout, size, { preview: true });
        const file = await encodeCanvas(canvas, FORMATS[output.format], output.quality);
        const overhead = (output.includeIcc ? 600 : 0) + (output.includeExif ? 800 : 0);
        if (revision === sequence) display.textContent = '약 ' + formattedBytes(file.size / (factor * factor) + overhead);
      } catch { if (revision === sequence) display.textContent = ''; }
      finally { canvas.width = canvas.height = 1; }
    }, 240);
  };
}
