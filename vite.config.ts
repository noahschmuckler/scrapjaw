import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { viteSingleFile } from 'vite-plugin-singlefile';

// SINGLE=1 inlines everything into one index.html (handy for sharing a playtest build).
const single = process.env.SINGLE === '1';

export default defineConfig({
  base: './',
  plugins: single ? [viteSingleFile()] : [],
  build: {
    outDir: single ? 'dist-single' : 'dist',
    rollupOptions: single
      ? undefined
      : { input: { main: resolve(__dirname, 'index.html'), sprites: resolve(__dirname, 'sprites.html') } },
  },
});
