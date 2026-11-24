// Writes packages/shared/fixtures/*.json from the typed mocks in src/mocks.ts.
// Run with: pnpm --filter @twin/shared fixtures
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureCatalog } from '../src/mocks';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
mkdirSync(dir, { recursive: true });

for (const { file, schema, value } of fixtureCatalog) {
  const parsed = schema.parse(value);
  writeFileSync(join(dir, file), `${JSON.stringify(parsed, null, 2)}\n`);
  console.log(`wrote fixtures/${file}`);
}
