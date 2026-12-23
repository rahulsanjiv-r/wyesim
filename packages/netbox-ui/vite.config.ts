import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');

export default defineConfig({
  root: here,
  plugins: [
    react(),
    {
      name: 'csp-safe-zod-jitless',
      transform(code, id) {
        if (id.includes('/node_modules/zod/') && id.endsWith('util.js') && code.includes('allowsEval')) {
          return code.replace(/const F = Function;\s*new F\(["']["']\);\s*return true;/, 'return false;');
        }
        return null;
      },
    },
  ],
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@wyesim/core': path.resolve(repoRoot, 'packages/core/src/index.ts'),
    },
  },
  build: {
    outDir: path.resolve(here, 'dist'),
    emptyOutDir: true,
    assetsInlineLimit: 0,
    cssCodeSplit: false,
    minify: 'esbuild',
    sourcemap: false,
    lib: {
      entry: path.resolve(here, 'src/mount.tsx'),
      formats: ['iife'],
      name: 'WyesimNetBox',
      fileName: () => 'bundle.js',
    },
    rolldownOptions: {
      output: {
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith('.css')) {
            return 'bundle.css';
          }
          return '[name][extname]';
        },
      },
    },
    rollupOptions: {
      output: {
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith('.css')) {
            return 'bundle.css';
          }
          return '[name][extname]';
        },
      },
    },
  },
});
