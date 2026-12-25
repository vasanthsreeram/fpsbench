import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';

export default defineConfig({
  plugins: [solid()],
  base: '/',
  build: {
    outDir: '../web-dist',
    emptyOutDir: true,
    assetsDir: "app",
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900
  }
});
