import type { AddressInfo } from 'node:net';
import { ApiErrorSchema, HealthResponseSchema } from '@twin/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './index';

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

describe('simulator stub', () => {
  it('answers /health with a valid HealthResponse', async () => {
    const res = await fetch(`${await start()}/health`);
    expect(res.status).toBe(200);
    expect(HealthResponseSchema.safeParse(await res.json()).success).toBe(true);
  });

  it('answers other paths with a valid ApiError', async () => {
    const res = await fetch(`${await start()}/scenario`);
    expect(res.status).toBe(404);
    expect(ApiErrorSchema.safeParse(await res.json()).success).toBe(true);
  });
});
