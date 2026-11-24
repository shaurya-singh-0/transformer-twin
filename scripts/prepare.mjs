// Installs git hooks on `pnpm install`, but only in a real git checkout.
// Skipped in CI and inside Docker builds (no .git directory), so installs never fail there.
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

if (process.env.CI || !existsSync('.git')) {
  process.exit(0);
}

try {
  execSync('pnpm exec simple-git-hooks', { stdio: 'inherit' });
} catch {
  console.warn('prepare: could not install git hooks (continuing).');
}
