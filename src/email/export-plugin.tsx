import { join } from 'node:path';
import { runnerImport, type Plugin } from 'vite';

/** Renders the message through Vite's module runner, so its sources are no config dependencies. */
async function exportMessage(root: string) {
  const { module } = await runnerImport<typeof import('./messages.tsx')>(join(root, 'src/email/messages.tsx'), {
    root, configFile: false, logLevel: 'silent',
  });
  return module.exportMessage();
}

export function emailExports(root: string): Plugin {
  return {
    name: 'chapter-announcement',
    async configureServer(server) {
      const files = await exportMessage(root);
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?')[0];
        const file = files.find(file => path === '/email/' + file.name || (file.name === 'index.html' && path === '/email/'));
        if (!file) return next();
        response.setHeader('Content-Type', file.type + '; charset=utf-8');
        response.end(file.body);
      });
    },
    async generateBundle() {
      for (const file of await exportMessage(root)) {
        this.emitFile({ type: 'asset', fileName: 'email/' + file.name, source: file.body });
      }
    },
  };
}
