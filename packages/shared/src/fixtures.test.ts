import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fixtureCatalog, makeReading, makeTwinOutput } from './mocks';

const fixturesDir = fileURLToPath(new URL('../fixtures/', import.meta.url));

describe('fixtures', () => {
  it.each(fixtureCatalog.map((entry) => [entry.file, entry] as const))(
    '%s is valid and matches the typed mock',
    (_file, entry) => {
      const text = readFileSync(join(fixturesDir, entry.file), 'utf8');
      // The committed file must parse against its schema...
      expect(entry.schema.safeParse(JSON.parse(text)).success).toBe(true);
      // ...and equal what `pnpm --filter @twin/shared fixtures` would write now.
      expect(text).toBe(`${JSON.stringify(entry.schema.parse(entry.value), null, 2)}\n`);
    },
  );

  it('has no JSON file outside the catalog', () => {
    const onDisk = readdirSync(fixturesDir).filter((f) => f.endsWith('.json'));
    expect(onDisk.sort()).toEqual(fixtureCatalog.map((e) => e.file).sort());
  });

  it('factories return independent objects, so tests can mutate them safely', () => {
    const a = makeReading();
    a.gas['H2'] = 9999;
    expect(makeReading().gas['H2']).toBe(12);

    const out = makeTwinOutput();
    out.flags.push('x');
    expect(makeTwinOutput().flags).toEqual([]);
  });

  it('applies overrides without sharing nested objects with the caller', () => {
    const gas = { H2: 1 };
    const reading = makeReading({ gas });
    gas.H2 = 2;
    expect(reading.gas['H2']).toBe(1);
  });
});
