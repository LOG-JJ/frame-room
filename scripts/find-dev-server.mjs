import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const lockDir = resolve(root, 'node_modules/.vite/lock');
const localUrl = /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d{1,5}\/$/;

async function findServer() {
  // Vite 8 records the actual port here, including when 5173 is occupied.
  const files = await readdir(lockDir).catch(() => []);
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    try {
      const entry = JSON.parse(await readFile(resolve(lockDir, file), 'utf8'));
      if (entry.command !== 'dev' || typeof entry.root !== 'string' ||
          resolve(entry.root).toLowerCase() !== resolve(root).toLowerCase() ||
          !Number.isSafeInteger(entry.pid) || entry.pid <= 0) continue;
      process.kill(entry.pid, 0);
      const urls = Array.isArray(entry.urls?.local) ? entry.urls.local : [];
      for (const url of urls) {
        if (typeof url !== 'string' || !localUrl.test(url)) continue;
        const response = await fetch(url, { signal: AbortSignal.timeout(1000), redirect: 'error' }).catch(() => null);
        if (response?.ok && (await response.text()).includes('id="preview"')) return url;
      }
    } catch {
      // Vite can replace a lock while starting or stopping.
    }
  }
}

const attempts = process.argv.includes('--wait') ? 6 : 1;
for (let attempt = 0; attempt < attempts; attempt++) {
  if (attempt > 0) await setTimeout(250);
  const url = await findServer();
  if (url) {
    console.log(url);
    break;
  }
}
