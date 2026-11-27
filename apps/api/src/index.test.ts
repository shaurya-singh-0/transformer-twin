import type { IncomingMessage, ServerResponse } from 'node:http';
import { type AddressInfo, connect, createServer } from 'node:net';
import { ApiErrorSchema, HealthResponseSchema } from '@twin/shared';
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

function invokeHandler(method: string, url: string): { status: number; body: string } {
  let status = 200;
  let body = '';
  const req = { method, url } as IncomingMessage;
  const res = {
    writeHead(code: number) {
      status = code;
      return this;
    },
    end(chunk?: string) {
      if (chunk !== undefined) body += String(chunk);
      return this;
    },
  } as unknown as ServerResponse;
  handler(req, res);
  return { status, body };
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

describe('api stub (in-process handler)', () => {
  it('answers /health with a valid HealthResponse', () => {
    const res = invokeHandler('GET', '/health');
    expect(res.status).toBe(200);
    expect(HealthResponseSchema.safeParse(JSON.parse(res.body)).success).toBe(true);
  });

  it('answers other paths with a valid ApiError', () => {
    const res = invokeHandler('GET', '/api/assets');
    expect(res.status).toBe(404);
    expect(ApiErrorSchema.safeParse(JSON.parse(res.body)).success).toBe(true);
  });
});

describe.runIf(loopbackAvailable)('api stub (loopback HTTP)', () => {
  it('answers /health with a valid HealthResponse', async () => {
    const res = await fetch(`${await start()}/health`);
    expect(res.status).toBe(200);
    expect(HealthResponseSchema.safeParse(await res.json()).success).toBe(true);
  });

  it('answers other paths with a valid ApiError', async () => {
    const res = await fetch(`${await start()}/api/assets`);
    expect(res.status).toBe(404);
    expect(ApiErrorSchema.safeParse(await res.json()).success).toBe(true);
  });
});
