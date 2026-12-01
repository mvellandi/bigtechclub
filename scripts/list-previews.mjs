// Prints every named preview as JSON: npm run previews:list
// Paths are relative to the dev server origin, for example http://127.0.0.1:5173.
import path from 'node:path';
import { createServer } from 'vite';

const root = process.cwd();
// Load the manifests without the project Vite config, so no dev plugin starts.
const server = await createServer({
  root,
  configFile: false,
  logLevel: 'silent',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false },
  resolve: { alias: { '@': path.join(root, 'src') } },
});
try {
  const { experiences } = await server.ssrLoadModule('/src/workspace/experiences.dev.ts');
  const previews = experiences.flatMap(app => app.previews.flatMap(group => group.links.map(link => ({
    app: app.name,
    variant: group.name,
    label: link.label,
    path: new URL(link.href, 'http://origin/').href.replace('http://origin', ''),
  }))));
  console.log(JSON.stringify(previews, null, 2));
} finally {
  await server.close();
}
