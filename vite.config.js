import { defineConfig } from 'vite';
import { frameRoomPwa } from './scripts/pwa.mjs';

export default defineConfig({
  plugins: [frameRoomPwa()],
  optimizeDeps: {
    // A worker-only dependency must be optimized before the first upload to avoid a page reload.
    include: ['@colorhythm/libraw-wasm'],
  },
});
