import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';

export default defineConfig({
  plugins: [solid()],
  base: '/',
  build: {
    outDir: '../web-dist',
    emptyOutDir: true,
    // The small portraits go into the script itself: `web/server.py` only serves `assets/index-*`.
    assetsInlineLimit: 20000,
    chunkSizeWarningLimit: 900
  }
});
