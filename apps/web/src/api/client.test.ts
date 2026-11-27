import { makeAlertEvent, makeExplainEntry, makeSimStatus, makeTick } from '@twin/shared/mocks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ApiClientError, createApiClient } from './client';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('createApiClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('calls REST endpoints and validates responses with @twin/shared schemas', async () => {
    const tick = makeTick();
    const alert = makeAlertEvent();
    const sim = makeSimStatus();
    const explain = makeExplainEntry();

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/assets/TR-01/state')) return jsonResponse(tick);
      if (url.endsWith('/api/assets/TR-01/alerts')) return jsonResponse({ alerts: [alert] });
      if (url.endsWith('/api/alerts/alr-0001/ack')) return jsonResponse({ alert });
      if (url.endsWith('/api/assets/TR-01/explain/thermal.hotSpotC')) return jsonResponse(explain);
      if (url.endsWith('/api/sim/status')) return jsonResponse(sim);
      return jsonResponse({ error: { code: 'not_found', message: 'missing' } }, 404);
    });

    const client = createApiClient('http://localhost:4000/', fetchMock);

    const state = await client.getState('TR-01');
    expect(state?.output.thermal.hotSpotC).toBe(tick.output.thermal.hotSpotC);

    const alerts = await client.getAlerts('TR-01');
    expect(alerts).toHaveLength(1);

    const acked = await client.ackAlert('alr-0001');
    expect(acked.alert.id).toBe('alr-0001');

    const exp = await client.getExplain('TR-01', 'thermal.hotSpotC');
    expect(exp.metricId).toBe('thermal.hotSpotC');

    const status = await client.getSimStatus();
    expect(status.scenario).toBe('normal');
  });

  it('returns null when latest state is 404 and throws ApiClientError on API errors', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/state')) {
        return jsonResponse({ error: { code: 'not_found', message: 'No state yet' } }, 404);
      }
      return jsonResponse({ error: { code: 'conflict', message: 'Already cleared' } }, 409);
    });

    const client = createApiClient('http://localhost:4000', fetchMock);
    expect(await client.getState('TR-01')).toBeNull();
    await expect(client.ackAlert('alr-1')).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 409,
      code: 'conflict',
    } satisfies Partial<ApiClientError>);
  });

  it('subscribes to SSE stream and parses tick, alert, and sim events', () => {
    const listeners = new Map<string, Array<(evt: Event) => void>>();
    const closeMock = vi.fn();

    class FakeEventSource {
      static CLOSED = 2;
      readyState = 1;
      constructor(public url: string) {}
      addEventListener(type: string, cb: (evt: Event) => void): void {
        const list = listeners.get(type) ?? [];
        list.push(cb);
        listeners.set(type, list);
      }
      close = closeMock;
    }

    vi.stubGlobal('EventSource', FakeEventSource);

    const onTick = vi.fn();
    const onAlert = vi.fn();
    const onSim = vi.fn();
    const onStateChange = vi.fn();

    const client = createApiClient('http://localhost:4000');
    const unsub = client.subscribeStream('TR-01', { onTick, onAlert, onSim, onStateChange });

    const emit = (type: string, payload?: unknown) => {
      for (const cb of listeners.get(type) ?? []) {
        cb(new MessageEvent(type, { data: payload !== undefined ? JSON.stringify(payload) : '' }));
      }
    };

    emit('open');
    emit('tick', makeTick());
    emit('alert', makeAlertEvent());
    emit('sim', makeSimStatus());

    expect(onStateChange).toHaveBeenCalledWith('live');
    expect(onTick).toHaveBeenCalledTimes(1);
    expect(onAlert).toHaveBeenCalledTimes(1);
    expect(onSim).toHaveBeenCalledTimes(1);

    unsub();
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(onStateChange).toHaveBeenLastCalledWith('offline');
  });
});
