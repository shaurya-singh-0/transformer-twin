/**
 * STUB. W6 replaces this with the Express service (ingestion, twin, Mongo, SSE).
 * It exists so `docker compose up` has an api container that reports healthy.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import { apiPaths, HealthResponseSchema, type ApiError, type HealthResponse } from '@twin/shared';

const SERVICE = 'api (stub)';

export function healthBody(now: Date = new Date()): HealthResponse {
  return HealthResponseSchema.parse({ status: 'ok', service: SERVICE, time: now.toISOString() });
}

function sendJson(res: ServerResponse, status: number, body: HealthResponse | ApiError): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

export function handler(req: IncomingMessage, res: ServerResponse): void {
  if (req.method === 'GET' && req.url === apiPaths.health) {
    sendJson(res, 200, healthBody());
    return;
  }
  sendJson(res, 404, { error: { code: 'not_found', message: 'Not implemented yet (stub)' } });
}

export function createApp(): Server {
  return createServer(handler);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 4000);
  createApp().listen(port, '0.0.0.0', () => {
    console.log(`${SERVICE} listening on :${port}`);
  });
}
