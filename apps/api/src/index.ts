/**
 * `@twin/api`: Express + TypeScript digital twin service (ingestion, twin
 * evaluation, MongoDB persistence, SSE streaming, replay, what-if, explain,
 * and simulator control proxy).
 */
import type { Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createApiApp } from './app';
import { loadApiConfig } from './config';
import { createLogger } from './logger';
import { MongoStore } from './store/mongo';

export * from './app';
export * from './config';
export * from './logger';
export * from './sim-proxy';
export * from './sse';
export * from './store';
export * from './twin-service';

async function main(): Promise<void> {
  const cfg = loadApiConfig();
  const logger = createLogger(cfg.logLevel);
  const store = new MongoStore({ mongoUrl: cfg.mongoUrl, dbName: cfg.mongoDb });

  const handle = createApiApp({
    store,
    simulatorUrl: cfg.simulatorUrl,
    corsOrigin: cfg.corsOrigin,
    logger,
    defaultTickMinutes: cfg.defaultTickMinutes,
    maxBatchSize: cfg.maxIngestBatchSize,
  });

  await handle.init();

  const server: Server = await new Promise((resolve) => {
    const srv = handle.app.listen(cfg.port, '0.0.0.0', () => resolve(srv));
  });

  logger.info(
    {
      port: cfg.port,
      mongoDb: cfg.mongoDb,
      simulatorUrl: cfg.simulatorUrl,
      corsOrigin: cfg.corsOrigin,
    },
    'API listening',
  );

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down API');
    await handle.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('Fatal API startup error:', err);
    process.exit(1);
  });
}
