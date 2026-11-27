// @vitest-environment node
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import { type AddressInfo, connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HealthResponseSchema } from '@twin/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp, createWebHandler } from './server';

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

let tempDist: string;

beforeAll(() => {
  tempDist = mkdtempSync(join(tmpdir(), 'twin-web-dist-'));
  mkdirSync(join(tempDist, 'assets'));
  writeFileSync(
    join(tempDist, 'index.html'),
    '<!doctype html><html><body><div id="root">Simulated data</div></body></html>',
  );
  writeFileSync(join(tempDist, 'assets', 'app.js'), 'console.log("ok");');
});

afterAll(() => {
  rmSync(tempDist, { recursive: true, force: true });
});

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
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) body += String(chunk);
      return this;
    },
  } as unknown as ServerResponse;

  const handler = createWebHandler({
    distDir: tempDist,
    apiPublicUrl: 'http://api.example.test:4000',
  });
  handler(req, res);
  return { status, headers, body };
}

const loopbackAvailable = await canUseLoopback();
const servers: ReturnType<typeof createApp>[] = [];

async function start(): Promise<string> {
  const server = createApp({ distDir: tempDist, apiPublicUrl: 'http://localhost:4000' });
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

describe('web server (in-process handler)', () => {
  it('answers /health with a valid HealthResponse', () => {
    const res = invokeHandler('GET', '/health');
    expect(res.status).toBe(200);
    const parsed = HealthResponseSchema.safeParse(JSON.parse(res.body));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.service).toBe('web');
    }
  });

  it('serves /config.js with runtime API_PUBLIC_URL', () => {
    const res = invokeHandler('GET', '/config.js');
    expect(res.status).toBe(200);
    expect(String(res.headers['content-type'])).toContain('application/javascript');
    expect(res.body).toContain('http://api.example.test:4000');
  });

  it('serves static assets and SPA fallback for client routes', () => {
    const asset = invokeHandler('GET', '/assets/app.js');
    expect(asset.status).toBe(200);
    expect(asset.body).toContain('console.log');

    const spa = invokeHandler('GET', '/alerts');
    expect(spa.status).toBe(200);
    expect(spa.body).toContain('Simulated data');

    const missingAsset = invokeHandler('GET', '/assets/missing.js');
    expect(missingAsset.status).toBe(404);
  });
});

describe.runIf(loopbackAvailable)('web server (loopback HTTP)', () => {
  it('serves /health and SPA routes over HTTP', async () => {
    const base = await start();
    const healthRes = await fetch(`${base}/health`);
    expect(healthRes.status).toBe(200);
    expect(HealthResponseSchema.safeParse(await healthRes.json()).success).toBe(true);

    const pageRes = await fetch(`${base}/`);
    expect(pageRes.status).toBe(200);
    expect(await pageRes.text()).toContain('Simulated data');
  });
});
