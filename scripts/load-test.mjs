#!/usr/bin/env node
// Small load test: N simulated student devices on the real class realtime channel plus read RPCs.
// Needs a login that may join the section channel (a mentor/student of that section):
//   LT_EMAIL=... LT_PASSWORD=... LT_SECTION=<section uuid> [LT_N=120] [LT_SECONDS=30] node scripts/load-test.mjs
// Reads VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY from the environment or .env. Sends only broadcast signals
// ('hand' / 'lost', no database writes) and calls the read-only RPC `whoami`, so it leaves nothing behind.
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';

const env = { ...Object.fromEntries((() => { try { return readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => l.split(/=(.*)/s).slice(0, 2)); } catch { return []; } })()), ...process.env };
const URL_ = env.VITE_SUPABASE_URL, KEY = env.VITE_SUPABASE_ANON_KEY;
const N = Number(env.LT_N ?? 120), SECONDS = Number(env.LT_SECONDS ?? 30), SECTION = env.LT_SECTION;
// Without a login the script runs in ANON mode: a public throw-away broadcast channel + the anon-callable RPC `has_role`
// (returns false). That measures websocket/channel/RPC capacity only, NOT the private-channel authorisation path.
const ANON = !env.LT_EMAIL || !env.LT_PASSWORD || !SECTION;
const CHANNEL = ANON ? `loadtest-${Date.now()}` : `cls:${SECTION}`;
const RPC = ANON ? ['has_role', { p_org: '00000000-0000-0000-0000-000000000000', p_roles: ['admin'] }] : ['whoami', {}];

const mk = () => createClient(URL_, KEY, { db: { schema: 'classroom' }, auth: { persistSession: false, autoRefreshToken: false }, realtime: { params: { eventsPerSecond: 20 } } });
const pct = (a, p) => a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : null;

const boot = mk();
let tokens = null;
if (!ANON) {
  const { data: auth, error: aerr } = await boot.auth.signInWithPassword({ email: env.LT_EMAIL, password: env.LT_PASSWORD });
  if (aerr) { console.error('login failed:', aerr.message); process.exit(1); }
  tokens = { access_token: auth.session.access_token, refresh_token: auth.session.refresh_token };
}
console.log(ANON ? 'mode: ANON (public channel, capacity only)' : 'mode: AUTHENTICATED (private class channel)');

const stats = { cursorSent: 0, cursorSendFail: 0, subscribed: 0, subFailed: 0, rpcOk: 0, rpcErr: 0, rpcMs: [], recv: 0, latMs: [], errors: {} };
const noteErr = (m) => { stats.errors[m] = (stats.errors[m] ?? 0) + 1; };
const clients = [];
const t0 = Date.now();

// board client: broadcasts a cursor every 2 s with a timestamp (as the real board does)
async function join(i, isBoard) {
  const c = mk(); if (tokens) { await c.auth.setSession(tokens); await c.realtime.setAuth(tokens.access_token); }
  const ch = c.channel(CHANNEL, { config: { private: !ANON, broadcast: { self: false, ack: false } } });
  if (!isBoard) ch.on('broadcast', { event: 'm' }, ({ payload }) => { if (payload?.t === 'cursor' && payload.ts) { stats.recv++; stats.latMs.push(Date.now() - payload.ts); } });
  const ok = await new Promise((res) => { const to = setTimeout(() => res(false), 15000); ch.subscribe((s, e) => { if (s === 'SUBSCRIBED') { clearTimeout(to); res(true); } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') { clearTimeout(to); noteErr(`subscribe ${s} ${e?.message ?? ''}`.trim()); res(false); } }); });
  if (ok) stats.subscribed++; else stats.subFailed++;
  clients.push({ c, ch, ok, isBoard, i });
}
await Promise.all([join(-1, true), ...Array.from({ length: N }, (_, i) => join(i, false))]);
console.log(`joined ${stats.subscribed}/${N + 1} in ${Date.now() - t0} ms`);

const deadline = Date.now() + SECONDS * 1000;
const board = clients.find((x) => x.isBoard);
const timers = [];
if (board?.ok) timers.push(setInterval(async () => { stats.cursorSent++; const r = await board.ch.send({ type: 'broadcast', event: 'm', payload: { t: 'cursor', session: 'load-test', script: null, cursor: { seg: 0 }, ts: Date.now() } }).catch(() => 'error'); if (r !== 'ok') { stats.cursorSendFail++; stats.errors['board send: ' + JSON.stringify(r).slice(0, 80)] = (stats.errors['board send: ' + JSON.stringify(r).slice(0, 80)] ?? 0) + 1; } }, 2000));
for (const x of clients.filter((y) => y.ok && !y.isBoard)) {
  timers.push(setInterval(async () => {
    void x.ch.send({ type: 'broadcast', event: 'm', payload: { t: Math.random() < 0.7 ? 'hand' : 'lost', up: true } }).catch(() => undefined);
    const s = Date.now(); const { error } = await x.c.rpc(RPC[0], RPC[1]);
    if (error && ANON && /permission denied/.test(error.message)) { stats.rpcOk++; stats.rpcMs.push(Date.now() - s); } else if (error) { stats.rpcErr++; noteErr(`rpc ${error.message}`.slice(0, 80)); } else { stats.rpcOk++; stats.rpcMs.push(Date.now() - s); }
  }, 3000 + Math.random() * 2000));
}
await new Promise((r) => setTimeout(r, Math.max(0, deadline - Date.now())));
timers.forEach(clearInterval);
await Promise.all(clients.map((x) => x.c.removeChannel(x.ch).catch(() => undefined)));
const out = {
  mode: ANON ? 'anon' : 'authenticated', students: N, seconds: SECONDS, subscribed: stats.subscribed - (board?.ok ? 1 : 0), subscribe_failed: stats.subFailed,
  rpc: { ok: stats.rpcOk, err: stats.rpcErr, p50_ms: pct(stats.rpcMs, 0.5), p95_ms: pct(stats.rpcMs, 0.95), max_ms: pct(stats.rpcMs, 0.9999) },
  cursor_sent: stats.cursorSent, cursor_send_not_ok: stats.cursorSendFail, cursor_expected_deliveries: stats.cursorSent * stats.subscribed, cursor_broadcasts_received: stats.recv, cursor_latency_ms: { p50: pct(stats.latMs, 0.5), p95: pct(stats.latMs, 0.95) }, errors: stats.errors,
};
console.log(JSON.stringify(out, null, 2));
process.exit(out.subscribed === N && stats.rpcErr === 0 ? 0 : 1);
