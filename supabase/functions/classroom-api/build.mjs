// Bundles the edge function into one file: dist/index.js (jsr: and npm: imports stay external).
// Run:  node supabase/functions/classroom-api/build.mjs
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const args = [
  '--yes', 'esbuild', join(here, 'index.ts'),
  '--bundle', '--format=esm', '--platform=neutral', '--target=es2022',
  '--main-fields=module,main',
  '--external:jsr:*', '--external:npm:*', '--external:node:*',
  `--outfile=${join(here, 'dist', 'index.js')}`,
];
execFileSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });
console.log('classroom-api bundled -> supabase/functions/classroom-api/dist/index.js');
