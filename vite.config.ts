import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths: required by Capacitor (file-based WebView) and GitHub Pages (sub-path).
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: true,
    // Phaser alone is ~1.5 MB minified; that is expected for a game bundle.
    chunkSizeWarningLimit: 2500,
  },
  server: {
    host: true,
  },
});
