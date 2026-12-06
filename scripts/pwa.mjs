import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';

const workerPath = new URL('../src/service-worker.js', import.meta.url);
const workerFile = 'service-worker.js';

export function frameRoomPwa() {
  let outputDir;

  return {
    name: 'frame-room-pwa',
    apply: 'build',
    configResolved(config) {
      outputDir = resolve(config.root, config.build.outDir);
    },
    async writeBundle() {
      const source = await readFile(workerPath, 'utf8');
      const entries = await readdir(outputDir, { recursive: true, withFileTypes: true });
      const files = entries.filter(entry => entry.isFile())
        .map(entry => relative(outputDir, resolve(entry.parentPath, entry.name)).split(sep).join('/'))
        .filter(path => path !== workerFile)
        .sort();

      const digest = createHash('sha256').update(source);
      for (const file of files) {
        digest.update('\0' + file + '\0').update(await readFile(resolve(outputDir, file)));
      }
      const cacheVersion = digest.digest('hex').slice(0, 16);
      const assets = files.map(file => file === 'index.html' ? './' : './' + file.split('/').map(encodeURIComponent).join('/'));

      await writeFile(resolve(outputDir, workerFile),
        'const cacheVersion = ' + JSON.stringify(cacheVersion) + ';\n' +
        'const assets = ' + JSON.stringify(assets) + ';\n\n' + source);
    },
  };
}
