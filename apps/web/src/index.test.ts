import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import { type AddressInfo, connect, createServer } from 'node:net';
import { HealthResponseSchema } from '@twin/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, handler } from './index';

async function canUseLoopback(): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once('error', () => resolve(false));
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as AddressInfo;
      const sock = connect(port, '127.0.0.1');
      const finish = (ok: boolean): void => {
        sock.destroy();
        srv.close(() => resolve(ok));
      };
      sock.once('connect', () => finish(true));
      sock.once('error', () => finish(false));
    });
  });
}

function invokeHandler(
  method: string,
  url: string,
): { status: number; headers: OutgoingHttpHeaders; body: string } {
  let status = 200;
  let headers: OutgoingHttpHeaders = {};
  let body = '';
  const req = { method, url } as IncomingMessage;
  const res = {
    writeHead(code: number, hdrs?: OutgoingHttpHeaders) {
      status = code;
      if (hdrs) headers = hdrs;
      return this;
    },
    end(chunk?: string) {
      if (chunk !== undefined) body += String(chunk);
      return this;
    },
  } as unknown as ServerResponse;
  handler(req, res);
  return { status, headers, body };
}

const loopbackAvailable = await canUseLoopback();
const servers: ReturnType<typeof createApp>[] = [];

async function start(): Promise<string> {
  const server = createApp();
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve()))),
  );
});

describe('web stub (in-process handler)', () => {
  it('serves a placeholder page that says the data is simulated', () => {
    const res = invokeHandler('GET', '/');
    expect(res.status).toBe(200);
    expect(String(res.headers['content-type'])).toContain('text/html');
    expect(res.body).toContain('Simulated data');
  });

  it('answers /health with a valid HealthResponse', () => {
    const res = invokeHandler('GET', '/health');
    expect(res.status).toBe(200);
    expect(HealthResponseSchema.safeParse(JSON.parse(res.body)).success).toBe(true);
  });

  it('answers unknown paths with 404', () => {
    const res = invokeHandler('GET', '/nope');
    expect(res.status).toBe(404);
  });
});

describe.runIf(loopbackAvailable)('web stub (loopback HTTP)', () => {
  it('serves a placeholder page that says the data is simulated', async () => {
    const res = await fetch(`${await start()}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain('Simulated data');
  });

  it('answers /health with a valid HealthResponse', async () => {
    const res = await fetch(`${await start()}/health`);
    expect(res.status).toBe(200);
    expect(HealthResponseSchema.safeParse(await res.json()).success).toBe(true);
  });

  it('answers unknown paths with 404', async () => {
    const res = await fetch(`${await start()}/nope`);
    expect(res.status).toBe(404);
  });
});
