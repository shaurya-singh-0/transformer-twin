/**
 * Runtime configuration for the `@twin/api` service, loaded from environment
 * variables with defaults matching `.env.example` and `docker-compose.yml`.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

export interface ApiConfig {
  port: number;
  mongoUrl: string;
  mongoDb: string;
  simulatorUrl: string | null;
  corsOrigin: string;
  logLevel: LogLevel;
  defaultTickMinutes: number;
  maxIngestBatchSize: number;
}

export const DEFAULT_PORT = 4000;
export const DEFAULT_MONGO_URL = 'mongodb://127.0.0.1:27017';
export const DEFAULT_MONGO_DB = 'twin';
export const DEFAULT_CORS_ORIGIN = 'http://localhost:5173';
export const DEFAULT_TICK_MINUTES = 5;
export const DEFAULT_MAX_INGEST_BATCH_SIZE = 1000;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function parsePositiveNumber(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function parseLogLevel(raw: string | undefined): LogLevel {
  if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error' || raw === 'silent') {
    return raw;
  }
  return 'info';
}

export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const simulatorUrl = env.SIMULATOR_URL?.trim();
  return {
    port: parsePositiveInt(env.PORT, DEFAULT_PORT),
    mongoUrl: env.MONGO_URL?.trim() || DEFAULT_MONGO_URL,
    mongoDb: env.MONGO_DB?.trim() || DEFAULT_MONGO_DB,
    simulatorUrl: simulatorUrl && simulatorUrl.length > 0 ? simulatorUrl : null,
    corsOrigin: env.CORS_ORIGIN?.trim() || DEFAULT_CORS_ORIGIN,
    logLevel: parseLogLevel(env.LOG_LEVEL),
    defaultTickMinutes: parsePositiveNumber(env.DEFAULT_TICK_MINUTES, DEFAULT_TICK_MINUTES),
    maxIngestBatchSize: parsePositiveInt(env.MAX_INGEST_BATCH_SIZE, DEFAULT_MAX_INGEST_BATCH_SIZE),
  };
}
