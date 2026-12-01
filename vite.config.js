import { resolve } from 'node:path';
import { DevToolsVite } from '@effect/ui-devtools/node';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

import { emailExports } from './src/email/export-plugin.tsx';

const projectRoot = import.meta.dirname;

export default defineConfig(async ({ command, isPreview }) => ({
  base: './',
  // Starts the Effect UI DevTools MCP server during `vite dev` only. The bridge mounts the overlay.
  plugins: [
    tailwindcss(), emailExports(), DevToolsVite.plugin({ overlay: false, hot: false }),
    command === 'serve' && !isPreview && (await import('./src/workspace/review/queue/plugin.ts')).reviewQueuePlugin(projectRoot),
  ],
  publicDir: 'public',
  resolve: {
    alias: {
      '@': resolve(projectRoot, 'src')
    }
  },
  build: {
    outDir: 'docs',
    rolldownOptions: {
      input: {
        main: resolve(projectRoot, 'index.html'),
        clubWeb: resolve(projectRoot, 'club-web/index.html'),
        twitter: resolve(projectRoot, 'twitter/index.html')
      }
    }
  }
}));
