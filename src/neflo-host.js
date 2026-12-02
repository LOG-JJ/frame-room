const bridge = globalThis.NefloFrame;
const pending = new Map();
const CHUNK_BYTES = 192 * 1024;
let nextId = 0;

if (bridge) {
  bridge.onmessage = event => {
    const { id, value, error } = JSON.parse(event.data);
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (error) request.reject(new Error(error));
    else request.resolve(value);
  };
}

function request(action, fields = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    try { bridge.postMessage(JSON.stringify({ id, action, ...fields })); }
    catch (error) { pending.delete(id); reject(error); }
  });
}

async function exportFile(name, blob) {
  try {
    await request('exportStart', { name, mime: blob.type, size: blob.size });
    for (let offset = 0; offset < blob.size; offset += CHUNK_BYTES) {
      const bytes = new Uint8Array(await blob.slice(offset, offset + CHUNK_BYTES).arrayBuffer());
      let binary = '';
      for (let start = 0; start < bytes.length; start += 0x6000) {
        binary += String.fromCharCode(...bytes.subarray(start, start + 0x6000));
      }
      await request('exportChunk', { data: btoa(binary) });
    }
    return await request('exportFinish');
  } catch (error) {
    await request('exportCancel').catch(() => {});
    throw error;
  }
}

export const nefloHost = bridge ? {
  open: () => request('init'),
  close: () => bridge.postMessage(JSON.stringify({ action: 'close' })),
  setTheme: theme => request('theme', { dark: theme === 'dark' }).catch(() => {}),
  exportFile,
} : null;
