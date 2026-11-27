/**
 * HTTP client for posting simulated `Reading` ticks to the twin API
 * (`/api/ingest` and `/api/ingest/batch`).
 */
import {
  apiPaths,
  type IngestBatchResponse,
  IngestBatchResponseSchema,
  type IngestResponse,
  IngestResponseSchema,
  type Reading,
  UpstreamUnavailableError,
} from '@twin/shared';

export type FetchLike = typeof fetch;

export interface IngestClient {
  postReading(reading: Reading): Promise<IngestResponse>;
  postBatch(readings: readonly Reading[], chunkSize?: number): Promise<IngestBatchResponse>;
}

const DEFAULT_BATCH_CHUNK_SIZE = 500;

export function createIngestClient(apiUrl: string, fetchFn: FetchLike = fetch): IngestClient {
  const baseUrl = apiUrl.replace(/\/+$/, '');

  async function postJson<T>(path: string, body: unknown, parse: (raw: unknown) => T): Promise<T> {
    const url = `${baseUrl}${path}`;
    let res: Response;
    try {
      res = await fetchFn(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (err) {
      throw new UpstreamUnavailableError(`Failed to reach API at ${url}`, {
        cause: err instanceof Error ? err.message : String(err),
      });
    }

    const text = await res.text();
    let parsedJson: unknown = null;
    if (text.length > 0) {
      try {
        parsedJson = JSON.parse(text);
      } catch {
        parsedJson = text;
      }
    }

    if (!res.ok) {
      throw new UpstreamUnavailableError(`API returned ${res.status} for ${path}`, {
        status: res.status,
        body: parsedJson,
      });
    }

    return parse(parsedJson);
  }

  return {
    async postReading(reading: Reading): Promise<IngestResponse> {
      return postJson(apiPaths.ingest, reading, (raw) => IngestResponseSchema.parse(raw));
    },

    async postBatch(
      readings: readonly Reading[],
      chunkSize: number = DEFAULT_BATCH_CHUNK_SIZE,
    ): Promise<IngestBatchResponse> {
      if (readings.length === 0) {
        return { accepted: 0, duplicates: 0 };
      }
      const size = Math.max(1, Math.floor(chunkSize));
      let accepted = 0;
      let duplicates = 0;
      for (let i = 0; i < readings.length; i += size) {
        const chunk = readings.slice(i, i + size);
        const res = await postJson(apiPaths.ingestBatch, { readings: chunk }, (raw) =>
          IngestBatchResponseSchema.parse(raw),
        );
        accepted += res.accepted;
        duplicates += res.duplicates;
      }
      return { accepted, duplicates };
    },
  };
}
