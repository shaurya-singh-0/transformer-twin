/**
 * Automated end-to-end acceptance suite (build-plan.md section 8: AT1–AT10).
 * Runs against the live Docker/local stack (API + Simulator + MongoDB + Web).
 *
 * Usage:
 *   API_URL=http://localhost:4000 WEB_URL=http://localhost:5173 \
 *     pnpm --filter @twin/shared exec tsx ../../scripts/verify-acceptance.ts
 */
import assert from 'node:assert/strict';
import {
  apiPaths,
  type AlertsResponse,
  type ExplainEntry,
  type HistoryResponse,
  type SimStatus,
  type StateResponse,
  type Tick,
  type WhatIfResult,
  HealthResponseSchema,
  parseStreamEvent,
  UnavailableParameterError,
} from '@twin/shared';
import { computeAlarmKpis, createDemoAssetConfig, createTwin } from '@twin/twin-core';

const API_URL = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
const WEB_URL = (process.env.WEB_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
const ASSET_ID = 'TR-01';

async function apiJson<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${method} ${path} failed (${res.status}): ${text}`);
  }
  return JSON.parse(text) as T;
}

async function resetAndFastForward(
  scenario: 'normal' | 'heatwave' | 'thermal_fault' | 'arcing' | 'cooling_failure',
  ticks: number,
  seed = 1,
): Promise<{ status: SimStatus; history: HistoryResponse; alerts: AlertsResponse }> {
  await apiJson('POST', apiPaths.simStop, {});
  await apiJson('POST', apiPaths.simScenario, { scenario, seed });
  const status = await apiJson<SimStatus>('POST', apiPaths.simReset, { seed });
  await apiJson('POST', apiPaths.simFastForward, { ticks, post: true });
  const latest = await apiJson<StateResponse>('GET', apiPaths.state(ASSET_ID));
  const fromIso = status.simTime;
  const toIso = latest.output.ts;
  const history = await apiJson<HistoryResponse>(
    'GET',
    `${apiPaths.history(ASSET_ID)}?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}&points=1000`,
  );
  const alerts = await apiJson<AlertsResponse>('GET', apiPaths.alerts(ASSET_ID));
  return { status, history, alerts };
}

async function captureSseTickAfterStep(): Promise<Tick> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`${API_URL}${apiPaths.stream(ASSET_ID)}`, {
      headers: { Accept: 'text/event-stream' },
      signal: controller.signal,
    });
    assert.equal(res.status, 200, 'SSE stream returned 200');
    assert.ok(res.body, 'SSE stream has body');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let stepped = false;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      if (!stepped && buffer.includes(': connected')) {
        stepped = true;
        await apiJson('POST', apiPaths.simStep, { count: 1, post: true });
      }

      let sep = buffer.indexOf('\n\n');
      while (sep !== -1) {
        const block = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        let eventName = 'message';
        const dataLines: string[] = [];
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
        }
        if (dataLines.length > 0 && eventName === 'tick') {
          const parsed = parseStreamEvent('tick', dataLines.join('\n'));
          if (parsed.type === 'tick') {
            return parsed.data;
          }
        }
        sep = buffer.indexOf('\n\n');
      }
    }
    throw new Error('SSE stream ended before receiving tick event');
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function main(): Promise<void> {
  console.log(`Verifying AT1–AT10 against API=${API_URL}, WEB=${WEB_URL}`);

  // AT9 (stack health + runtime web config)
  const apiHealth = HealthResponseSchema.parse(await apiJson('GET', apiPaths.health));
  assert.equal(apiHealth.service, 'api');
  const webHealthRes = await fetch(`${WEB_URL}${apiPaths.health}`);
  assert.equal(webHealthRes.status, 200);
  const webHealth = HealthResponseSchema.parse(await webHealthRes.json());
  assert.equal(webHealth.service, 'web');
  const configJs = await (await fetch(`${WEB_URL}/config.js`)).text();
  assert.match(configJs, /window\.__TWIN_CONFIG__/);
  console.log('✓ AT9: API & Web healthchecks and runtime /config.js passed');

  // AT1 & AT8 (Normal operation + Alarm health KPIs across 3 simulated days = 864 ticks)
  const at1 = await resetAndFastForward('normal', 864, 1);
  assert.ok(
    at1.history.points.length >= 400,
    `expected >=400 points, got ${at1.history.points.length}`,
  );
  assert.equal(
    at1.alerts.alerts.filter((a) => a.level === 'critical').length,
    0,
    'AT1: zero critical alerts',
  );
  for (const pt of at1.history.points) {
    assert.ok(pt.hotSpotC < 120, `AT1: hotSpot ${pt.hotSpotC} must stay < 120 °C`);
    assert.ok(
      pt.healthScore >= 70,
      `AT1: healthScore ${pt.healthScore} must stay in top two bands (>= 70)`,
    );
  }
  const kpis = computeAlarmKpis(at1.alerts.alerts, at1.history.to, { startTs: at1.history.from });
  assert.ok(kpis.avgAlarmsPer10Min < 1, `AT8: avgAlarmsPer10Min=${kpis.avgAlarmsPer10Min} < 1`);
  assert.equal(kpis.chatteringCount, 0, 'AT8: zero chattering alarms');
  assert.equal(kpis.floodDetected, false, 'AT8: no alarm flood');
  assert.equal(kpis.targetsMet.rateAcceptable, true, 'AT8: rateAcceptable');
  assert.equal(kpis.targetsMet.zeroChattering, true, 'AT8: zeroChattering');
  console.log(
    `✓ AT1 & AT8: Normal 3-day run (${at1.history.points.length} pts, ${at1.alerts.alerts.length} alerts, ${kpis.avgAlarmsPer10Min.toFixed(3)}/10m, 0 chatter)`,
  );

  // AT2 (Heatwave overload: 144 ticks = 12 h)
  const at2 = await resetAndFastForward('heatwave', 144, 1);
  const peakHotSpot = Math.max(...at2.history.points.map((p) => p.hotSpotC));
  const peakFaa = Math.max(...at2.history.points.map((p) => p.faa));
  const finalHotSpot = at2.history.points[at2.history.points.length - 1]!.hotSpotC;
  assert.ok(peakHotSpot > 120, `AT2: peakHotSpot ${peakHotSpot} > 120 °C`);
  assert.ok(peakFaa > 1, `AT2: peakFaa ${peakFaa} > 1`);
  assert.ok(finalHotSpot < 110, `AT2: recovered hotSpot ${finalHotSpot} < 110 °C`);
  assert.ok(
    at2.alerts.alerts.some((a) => a.ruleId === 'thermal.hotspot.normal_cyclic' && a.clearedAt),
    'AT2: normal_cyclic warning raised and cleared on recovery',
  );
  assert.equal(
    at2.alerts.alerts.some((a) => a.ruleId.startsWith('dga.')),
    false,
    'AT2: zero false gas alerts',
  );
  console.log(
    `✓ AT2: Heatwave overload (peak ${peakHotSpot.toFixed(1)} °C, F_AA ${peakFaa.toFixed(2)}, recovered ${finalHotSpot.toFixed(1)} °C)`,
  );

  // AT3 (Developing thermal fault: 120 ticks = 10 h)
  const at3 = await resetAndFastForward('thermal_fault', 120, 1);
  const sampleIndices = [10, 25, 45, 75, 100, at3.history.points.length - 1].filter(
    (idx) => idx >= 0 && idx < at3.history.points.length,
  );
  const sampledZones: string[] = [];
  const sampledStatuses = new Set<number>();
  for (const idx of sampleIndices) {
    const ts = at3.history.points[idx]!.ts;
    const st = await apiJson<StateResponse>(
      'GET',
      `${apiPaths.state(ASSET_ID)}?at=${encodeURIComponent(ts)}`,
    );
    if (st.output.dga.overallStatus !== null) sampledStatuses.add(st.output.dga.overallStatus);
    if (st.output.dga.duval && sampledZones[sampledZones.length - 1] !== st.output.dga.duval) {
      sampledZones.push(st.output.dga.duval);
    }
  }
  const latestAt3 = await apiJson<StateResponse>('GET', apiPaths.state(ASSET_ID));
  const warnDga = at3.alerts.alerts.find((a) => a.ruleId === 'dga.status.warning');
  const critDga = at3.alerts.alerts.find((a) => a.ruleId === 'dga.status.critical');
  assert.ok(warnDga && critDga, 'AT3: DGA warning and critical alerts raised');
  assert.ok(
    Date.parse(warnDga.raisedAt) < Date.parse(critDga.raisedAt),
    'AT3: warning raised before critical',
  );
  assert.ok(
    sampledZones.includes('T3'),
    `AT3: Duval reaches T3 (observed ${sampledZones.join(' -> ')})`,
  );
  assert.equal(latestAt3.output.dga.duval, 'T3');
  assert.ok((latestAt3.output.health.cap?.value ?? 100) <= 45, 'AT3: health capped <= 45 at T3');
  assert.ok(latestAt3.output.health.score <= 45);
  console.log(
    `✓ AT3: Thermal fault (Duval ${sampledZones.join(' -> ')}, health=${latestAt3.output.health.score.toFixed(1)}, cap=${latestAt3.output.health.cap?.value})`,
  );

  // AT4 (Arcing event: 48 ticks = 4 h)
  const at4 = await resetAndFastForward('arcing', 48, 1);
  const c2h2Alert = at4.alerts.alerts.find((a) => a.ruleId === 'dga.c2h2.rising');
  assert.ok(c2h2Alert, 'AT4: C2H2 critical alert raised');
  const onsetMs = Date.parse(at4.history.points[6]!.ts);
  assert.ok(
    Date.parse(c2h2Alert.raisedAt) - onsetMs <= 20 * 60_000,
    'AT4: C2H2 alert raised within <= 20 simulated min of onset',
  );
  const latestAt4 = await apiJson<StateResponse>('GET', apiPaths.state(ASSET_ID));
  assert.ok(latestAt4.output.dga.duval === 'D1' || latestAt4.output.dga.duval === 'D2');
  assert.ok((latestAt4.output.health.cap?.value ?? 100) <= 25);
  assert.ok(latestAt4.output.health.score <= 25);
  console.log(
    `✓ AT4: Arcing event (Duval=${latestAt4.output.dga.duval}, health=${latestAt4.output.health.score.toFixed(1)}, cap=${latestAt4.output.health.cap?.value})`,
  );

  // AT5 (Cooling failure: 72 ticks = 6 h) + AT6 (Replay determinism via SSE vs GET ?at=ISO)
  const at5 = await resetAndFastForward('cooling_failure', 72, 1);
  assert.ok(
    at5.alerts.alerts.some((a) => a.ruleId === 'thermal.top_oil_residual.high'),
    'AT5: top-oil residual alert fired',
  );
  assert.equal(
    at5.alerts.alerts.some((a) => a.ruleId.startsWith('dga.')),
    false,
    'AT5: no false gas alerts',
  );
  const coolingFirst = at5.history.points[0]!.hotSpotC;
  const coolingPeak = Math.max(...at5.history.points.map((p) => p.hotSpotC));
  assert.ok(coolingPeak > coolingFirst + 5, 'AT5: virtual hot-spot rose > 5 °C');
  console.log(
    `✓ AT5: Cooling failure (residual alert fired, hot-spot ${coolingFirst.toFixed(1)} -> ${coolingPeak.toFixed(1)} °C, 0 gas alerts)`,
  );

  // AT6: capture exact live SSE tick, advance 5 more ticks, then query ?at=streamedTs
  const streamedTick = await captureSseTickAfterStep();
  await apiJson('POST', apiPaths.simStep, { count: 5, post: true });
  const replayed = await apiJson<StateResponse>(
    'GET',
    `${apiPaths.state(ASSET_ID)}?at=${encodeURIComponent(streamedTick.output.ts)}`,
  );
  assert.equal(JSON.stringify(replayed), JSON.stringify(streamedTick));
  const replayedExplain = await apiJson<ExplainEntry>(
    'GET',
    `${apiPaths.explain(ASSET_ID, 'thermal.hotSpotC')}?at=${encodeURIComponent(streamedTick.output.ts)}`,
  );
  assert.equal(replayedExplain.value, streamedTick.output.thermal.hotSpotC);
  console.log(`✓ AT6: Replay determinism verified at ${streamedTick.output.ts}`);

  // AT7 (What-if spec 9.2 check: K=1.2, 30 °C, 1200 min -> ~127.5 °C)
  const whatIf = await apiJson<WhatIfResult>('POST', apiPaths.whatIf(ASSET_ID), {
    loadK: 1.2,
    ambientC: 30,
    durationMin: 1200,
  });
  assert.ok(
    Math.abs(whatIf.steady.hotSpotC - 127.49) < 0.2,
    `AT7: steady hot-spot ${whatIf.steady.hotSpotC} expected ~127.5 °C`,
  );
  for (let i = 1; i < whatIf.trace.length; i += 1) {
    assert.ok(
      whatIf.trace[i]!.hotSpotC >= whatIf.trace[i - 1]!.hotSpotC - 1e-6,
      'AT7: trace rises monotonically',
    );
  }
  assert.ok(whatIf.headroomLoadK !== null && whatIf.headroomLoadK > 1.0);
  console.log(
    `✓ AT7: What-if K=1.2, 30 °C -> steady ${whatIf.steady.hotSpotC.toFixed(2)} °C, headroom ${whatIf.headroomLoadK.toFixed(3)} pu`,
  );

  // AT10 (Missing parameter -> unavailable error / null + flag, never guesses)
  const blankThermalCfg = createDemoAssetConfig();
  blankThermalCfg.cooling = 'ONAN';
  blankThermalCfg.params['thermal.k21'] = {
    value: null,
    unit: '-',
    source: 'physics-spec.md 2.3 (blank cell)',
    tag: 'ours',
  };
  assert.throws(
    () => createTwin(blankThermalCfg),
    (err: unknown) => err instanceof UnavailableParameterError,
    'AT10: blank thermal cell raises UnavailableParameterError cleanly',
  );

  const blankDgaCfg = createDemoAssetConfig();
  blankDgaCfg.o2n2Basis = 'gt_0.2';
  blankDgaCfg.ageClass = 'unknown';
  blankDgaCfg.params['dga.table1.C2H4'] = {
    value: null,
    unit: 'ppm',
    source: 'physics-spec.md 4.1 (blank cell)',
    tag: 'ours',
  };
  const dgaTwin = createTwin(blankDgaCfg);
  const blankDgaOut = dgaTwin.step(
    {
      assetId: ASSET_ID,
      ts: '2026-01-01T00:00:00.000Z',
      loadK: 0.8,
      ambientC: 20,
      topOilC: 55,
      gas: { H2: 10, CH4: 10, C2H6: 10, C2H4: 15, C2H2: 0, CO: 200, CO2: 2000 },
      pd: { qPc: 40 },
    },
    5,
  );
  assert.equal(blankDgaOut.dga.perGas.C2H4?.status, null);
  assert.ok(blankDgaOut.flags.some((f) => f.includes('unavailable')));
  console.log('✓ AT10: Missing parameter produces UnavailableParameterError / null + flag');

  // Restore clean normal run with 8h history and resume live playback
  await resetAndFastForward('normal', 96, 1);
  await apiJson('POST', apiPaths.simStart, {});
  console.log('✓ All AT1–AT10 checks passed; stack restored to live normal operation.');
}

main().catch((err) => {
  console.error('Acceptance verification failed:', err);
  process.exit(1);
});
