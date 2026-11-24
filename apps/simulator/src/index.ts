/**
 * STUB. W5 replaces this with the scenario engine (simulated clock, seeded RNG,
 * plant model, HTTP control). It exists so `docker compose up` has a simulator
 * container that reports healthy.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import { apiPaths, HealthResponseSchema, type ApiError, type HealthResponse } from '@twin/shared';

const SERVICE = 'simulator (stub)';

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
  const port = Number(process.env.PORT ?? 4001);
  createApp().listen(port, '0.0.0.0', () => {
    console.log(`${SERVICE} listening on :${port}`);
  });
}
