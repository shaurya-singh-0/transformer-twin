import type { ServerResponse } from 'node:http';
import {
  type AlertEvent,
  formatSseEvent,
  type SimStatus,
  type StreamEvent,
  type Tick,
} from '@twin/shared';

interface SseClient {
  assetId: string;
  res: ServerResponse;
}

const DEFAULT_HEARTBEAT_MS = 20_000;

/**
 * Manages Server-Sent Events subscriptions per asset and broadcasts `tick`,
 * `alert`, and `sim` frames using `@twin/shared`'s wire format.
 */
export class SseHub {
  private readonly clients = new Set<SseClient>();
  private readonly heartbeatTimer: ReturnType<typeof setInterval> | null;

  constructor(heartbeatMs: number = DEFAULT_HEARTBEAT_MS) {
    if (heartbeatMs > 0) {
      this.heartbeatTimer = setInterval(() => {
        for (const client of this.clients) {
          this.writeRaw(client, ': ping\n\n');
        }
      }, heartbeatMs);
      this.heartbeatTimer.unref?.();
    } else {
      this.heartbeatTimer = null;
    }
  }

  subscribe(assetId: string, res: ServerResponse): () => void {
    const client: SseClient = { assetId, res };
    this.clients.add(client);
    this.writeRaw(client, ': connected\n\n');

    let cleaned = false;
    const cleanup = (): void => {
      if (cleaned) return;
      cleaned = true;
      this.clients.delete(client);
    };
    res.on('close', cleanup);
    res.on('error', cleanup);
    return cleanup;
  }

  clientCount(assetId?: string): number {
    if (assetId === undefined) return this.clients.size;
    let count = 0;
    for (const c of this.clients) {
      if (c.assetId === assetId) count += 1;
    }
    return count;
  }

  broadcastTick(assetId: string, tick: Tick): void {
    this.broadcastToAsset(assetId, { type: 'tick', data: tick });
  }

  broadcastAlert(assetId: string, alert: AlertEvent): void {
    this.broadcastToAsset(assetId, { type: 'alert', data: alert });
  }

  broadcastSim(status: SimStatus): void {
    const frame = formatSseEvent({ type: 'sim', data: status });
    for (const client of [...this.clients]) {
      this.writeRaw(client, frame);
    }
  }

  closeAll(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
    }
    for (const client of [...this.clients]) {
      this.clients.delete(client);
      if (!client.res.writableEnded) {
        client.res.end();
      }
    }
  }

  private broadcastToAsset(assetId: string, event: StreamEvent): void {
    const frame = formatSseEvent(event);
    for (const client of [...this.clients]) {
      if (client.assetId === assetId) {
        this.writeRaw(client, frame);
      }
    }
  }

  private writeRaw(client: SseClient, chunk: string): void {
    if (client.res.writableEnded || client.res.destroyed) {
      this.clients.delete(client);
      return;
    }
    try {
      client.res.write(chunk);
    } catch {
      this.clients.delete(client);
    }
  }
}
