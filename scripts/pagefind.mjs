import { spawnSync } from 'node:child_process';

const site = process.env.VERCEL ? '.vercel/output/static' : 'dist/client';
const { status } = spawnSync('pnpm', ['exec', 'pagefind', '--site', site], {
  stdio: 'inherit',
});
process.exit(status ?? 1);
