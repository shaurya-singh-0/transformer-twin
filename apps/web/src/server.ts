import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { apiPaths, HealthResponseSchema } from '@twin/shared';

const SERVICE = 'web';
const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DIST_DIR = resolve(HERE, '..', 'dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};

export interface WebServerOptions {
  distDir?: string;
  apiPublicUrl?: string;
}

export function createWebHandler(options: WebServerOptions = {}) {
  const distDir = resolve(options.distDir ?? DEFAULT_DIST_DIR);
  const apiBaseUrl =
    options.apiPublicUrl ?? process.env.API_PUBLIC_URL?.trim() ?? 'http://localhost:4000';

  return (req: IncomingMessage, res: ServerResponse): void => {
    const method = req.method ?? 'GET';
    const rawUrl = (req.url ?? '/').split('?')[0] ?? '/';

    if (method === 'GET' && rawUrl === apiPaths.health) {
      const body = HealthResponseSchema.parse({
        status: 'ok',
        service: SERVICE,
        time: new Date().toISOString(),
      });
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
      return;
    }

    if (method === 'GET' && rawUrl === '/config.js') {
      res.writeHead(200, {
        'content-type': 'application/javascript; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(`window.__TWIN_CONFIG__ = ${JSON.stringify({ apiBaseUrl })};`);
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Method not allowed');
      return;
    }

    const safeRel = normalize(rawUrl)
      .replace(/^(\.\.(\/|\\|$))+/, '')
      .replace(/^[/\\]+/, '');
    const candidate = resolve(distDir, safeRel);
    const insideDist =
      candidate === distDir ||
      candidate.startsWith(`${distDir}/`) ||
      candidate.startsWith(`${distDir}\\`);

    if (insideDist && safeRel.length > 0 && existsSync(candidate) && statSync(candidate).isFile()) {
      const ext = extname(candidate).toLowerCase();
      const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
      const isHashedAsset = safeRel.startsWith('assets/') || safeRel.startsWith('assets\\');
      res.writeHead(200, {
        'content-type': mime,
        'cache-control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      res.end(method === 'HEAD' ? undefined : readFileSync(candidate));
      return;
    }

    // SPA route fallback when path has no file extension
    const hasExtension = extname(rawUrl).length > 0;
    const indexHtmlPath = join(distDir, 'index.html');
    if (!hasExtension && existsSync(indexHtmlPath)) {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-cache',
      });
      res.end(method === 'HEAD' ? undefined : readFileSync(indexHtmlPath));
      return;
    }

    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  };
}

export function createApp(options: WebServerOptions = {}): Server {
  return createServer(createWebHandler(options));
}

async function ensureBuiltDist(distDir: string): Promise<void> {
  if (existsSync(join(distDir, 'index.html'))) return;
  const { build } = await import('vite');
  await build();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 5173);
  await ensureBuiltDist(DEFAULT_DIST_DIR);
  const server = createApp();
  server.listen(port, '0.0.0.0', () => {
    console.log(`${SERVICE} listening on :${port}`);
  });

  let shuttingDown = false;
  const shutdown = (): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
