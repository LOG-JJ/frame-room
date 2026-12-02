import { defineConfig } from 'vite';

export default defineConfig({
  optimizeDeps: {
    // A worker-only dependency must be optimized before the first upload to avoid a page reload.
    include: ['@colorhythm/libraw-wasm'],
  },
});
