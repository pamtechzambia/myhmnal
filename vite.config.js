import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

function copyRuntimeAssets() {
  return {
    name: 'copy-myhymal-runtime-assets',
    closeBundle() {
      const distDir = resolve(rootDir, 'dist');
      copyFileSync(resolve(rootDir, 'sw.js'), resolve(distDir, 'sw.js'));
      copyFileSync(resolve(rootDir, 'manifest.webmanifest'), resolve(distDir, 'manifest.webmanifest'));
    },
  };
}

export default defineConfig({
  plugins: [copyRuntimeAssets()],
  build: {
    rollupOptions: {
      input: {
        app: resolve(rootDir, 'index.html'),
        presenter: resolve(rootDir, 'presenter.html'),
        owner: resolve(rootDir, 'owner.html'),
        suggest: resolve(rootDir, 'suggest.html'),
      },
    },
  },
});
