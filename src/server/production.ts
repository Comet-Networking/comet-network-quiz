import { staticPlugin } from '@elysia/static';
import { file } from 'elysia';
import { resolve } from 'node:path';

import { createApp } from './app';

// Serve only built UI assets so source files and server-only quizzes stay private.
export async function createProductionApp(
  assets = resolve(import.meta.dir, '../../dist/client'),
) {
  const indexPath = resolve(assets, 'index.html');
  if (!(await Bun.file(indexPath).exists())) {
    throw new Error('Missing built UI. Run bun run build before bun start.');
  }

  const app = createApp().use(
    await staticPlugin({
      assets,
      prefix: '/',
      indexHTML: false,
      alwaysStatic: true,
    }),
  );

  // SPA fallback; registered API/asset routes match first, and Bun reuses GET for HEAD.
  app.get('/*', ({ path, request, set, status }) => {
    const namespace = path.split('/')[1];
    // Return 404 for unknown API paths, file-like URLs (including encoded dots),
    // and stray WebSocket upgrades instead of serving index.html.
    if (
      namespace === 'api' ||
      namespace === 'assets' ||
      /\.|%2e/i.test(path) ||
      request.headers.has('upgrade')
    ) {
      return status(404);
    }
    // Revalidate index.html on each load so deploys pick up new hashed bundles.
    set.headers['cache-control'] = 'no-cache';
    return file(indexPath);
  });
  return app;
}
