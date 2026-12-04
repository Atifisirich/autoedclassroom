// Bundles the edge function into one file: dist/index.js (jsr: and npm: imports stay external).
// Run:  node supabase/functions/classroom-api/build.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const args = [
  '--yes', 'esbuild', join(here, 'index.ts'),
  '--bundle', '--format=esm', '--platform=neutral', '--target=es2022',
  '--main-fields=module,main',
  '--minify', '--alias:zod=npm:zod@3', '--external:jsr:*', '--external:npm:*', '--external:node:*',
  `--outfile=${join(here, 'dist', 'index.js')}`,
];
execFileSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });
// keep the bundle pure ASCII (regex literals keep raw Hindi/Telugu and invisible characters otherwise)
const out = join(here, 'dist', 'index.js');
writeFileSync(out, readFileSync(out, 'utf8').replace(/[^\x00-\x7f]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')));
console.log('classroom-api bundled -> supabase/functions/classroom-api/dist/index.js');
