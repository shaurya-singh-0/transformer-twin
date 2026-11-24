/**
 * STUB. W7 and W8 replace this with the Vite + React dashboard. It exists so
 * `docker compose up` has a web container that reports healthy and serves a page.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import { apiPaths, HealthResponseSchema } from '@twin/shared';

const SERVICE = 'web (stub)';

const PLACEHOLDER_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Transformer Digital Twin</title>
  </head>
  <body>
    <h1>Transformer Digital Twin</h1>
    <p>Simulated data. The dashboard is not built yet (placeholder from W0).</p>
  </body>
</html>
`;

export function handler(req: IncomingMessage, res: ServerResponse): void {
  if (req.method === 'GET' && req.url === apiPaths.health) {
    const body = HealthResponseSchema.parse({
      status: 'ok',
      service: SERVICE,
      time: new Date().toISOString(),
    });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
    return;
  }
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(PLACEHOLDER_PAGE);
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found');
}

export function createApp(): Server {
  return createServer(handler);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 5173);
  createApp().listen(port, '0.0.0.0', () => {
    console.log(`${SERVICE} listening on :${port}`);
  });
}
