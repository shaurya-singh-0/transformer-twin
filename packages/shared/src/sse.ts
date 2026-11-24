import { z } from 'zod';
import { AlertEventSchema } from './schemas/alert';
import { SimStatusSchema, TickSchema } from './schemas/api';

/**
 * Live feed (GET /api/assets/:id/stream, server-sent events).
 *
 * Wire format: `event: <type>` and `data: <JSON of the data field>`. The `alert`
 * event is sent on every state change of an alert (raised, acknowledged, cleared);
 * clients replace the alert with the same `id`.
 */
export const STREAM_EVENT_TYPES = ['tick', 'alert', 'sim'] as const;
export type StreamEventType = (typeof STREAM_EVENT_TYPES)[number];

export const StreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('tick'), data: TickSchema }),
  z.object({ type: z.literal('alert'), data: AlertEventSchema }),
  z.object({ type: z.literal('sim'), data: SimStatusSchema }),
]);
export type StreamEvent = z.infer<typeof StreamEventSchema>;

/** Encodes one event as an SSE frame (includes the blank line that ends it). */
export function formatSseEvent(event: StreamEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`;
}

/**
 * Decodes and validates one event from the browser's `EventSource`
 * (`MessageEvent.type` and `MessageEvent.data`). Throws on unknown types or bad data.
 */
export function parseStreamEvent(type: string, data: string): StreamEvent {
  return StreamEventSchema.parse({ type, data: JSON.parse(data) as unknown });
}
