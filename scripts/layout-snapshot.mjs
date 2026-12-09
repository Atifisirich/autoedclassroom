#!/usr/bin/env node
// Renders 3 sample beats through the layout engine and the real BoardStage, writing SVG files.
//   node scripts/layout-snapshot.mjs [outDir]      (default /tmp/claude-0/shots)
// The work is done by src/board/layout/snapshot.test.tsx (vitest gives us TypeScript + the React board for free).
import { spawnSync } from 'node:child_process';
const out = process.argv[2] ?? '/tmp/claude-0/shots';
const r = spawnSync('npx', ['vitest', 'run', 'src/board/layout/snapshot.test.tsx'], { stdio: 'inherit', env: { ...process.env, LAYOUT_SNAPSHOT_DIR: out } });
if (r.status === 0) console.log(`SVG boards written to ${out}`);
process.exit(r.status ?? 1);
