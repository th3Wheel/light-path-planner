import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The published page is one self-contained file: dist/index.html (ADR-0001).
export default defineConfig({
  plugins: [viteSingleFile()],
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
});
