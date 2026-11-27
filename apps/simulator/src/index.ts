/**
 * @twin/simulator: Transformer plant simulator, scenario engine, HTTP control,
 * and batch/live API ingest runner (build plan W5).
 */
import { type ScenarioId, ScenarioIdSchema } from '@twin/shared';
import { pathToFileURL } from 'node:url';
import { createSimulatorController, type LogLevel } from './server';

export * from './clock';
export * from './config';
export * from './engine';
export * from './ingest';
export * from './plant';
export * from './rng';
export * from './scenarios';
export * from './server';

function parseEnvSeed(): number {
  const raw = process.env.SIM_SEED;
  if (raw === undefined || raw.trim() === '') return 1;
  const n = Number(raw);
  return Number.isInteger(n) ? n : 1;
}

function parseEnvScenario(): ScenarioId {
  const raw = process.env.SIM_SCENARIO;
  if (raw === undefined || raw.trim() === '') return 'normal';
  const parsed = ScenarioIdSchema.safeParse(raw);
  return parsed.success ? parsed.data : 'normal';
}

function parseEnvSpeed(): number {
  const raw = process.env.SIM_SPEED;
  if (raw === undefined || raw.trim() === '') return 1;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function parseLogLevel(): LogLevel {
  const raw = process.env.LOG_LEVEL;
  if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error' || raw === 'silent') {
    return raw;
  }
  return 'info';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 4001);
  const apiUrl = process.env.API_URL;
  const autoStart = process.env.SIM_AUTO_START !== 'false';
  const controller = createSimulatorController({
    scenario: parseEnvScenario(),
    seed: parseEnvSeed(),
    ticksPerSecond: parseEnvSpeed(),
    ...(apiUrl ? { apiUrl } : {}),
    ...(process.env.SIM_TRUTH_LOG ? { truthLogPath: process.env.SIM_TRUTH_LOG } : {}),
    logLevel: parseLogLevel(),
    autoStart,
  });

  const server = controller.createHttpServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        service: 'simulator',
        level: 'info',
        msg: 'Simulator listening',
        port,
        apiUrl: apiUrl ?? null,
        scenario: controller.sim.status().scenario,
        seed: controller.sim.status().seed,
        autoStart,
      }),
    );
  });

  const shutdown = (): void => {
    void controller.close().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
