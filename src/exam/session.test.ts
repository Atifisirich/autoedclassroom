import { describe, expect, it } from 'vitest';
import { createOutbox, type OutboxState } from '../offline/outbox';
import { ServerClock } from './clock';
import { ExamSession, loadReceipt, receiptLines, type ExamApi, type ExamPorts, type KV } from './session';
import type { ExamLock, LockEvent, LockStatus } from './lock';
import type { ControlState, ExamPolicy, PaperPayload } from './types';
import type { IdentityResult } from './face';

const EXAM = 'exam-1'; const SID = 'sess-1';
const SERVER_T0 = 1_800_000_000_000;
const secureStatus: LockStatus = { native: true, locked: true, pinMode: 'locked', pinned: true, deviceOwner: true, flagSecure: true, dnd: 'on', overlayTouches: 0, focusLost: 0, backgrounded: 0, othersRan: false, practice: false };
const practiceStatus: LockStatus = { ...secureStatus, native: false, practice: true, flagSecure: false, pinMode: 'none', pinned: false };
const policy = (o: Partial<ExamPolicy> = {}): ExamPolicy => ({ server_now_ms: SERVER_T0, secure_required: true, exit_salt: 's', exit_hash: 'h', camera_consent: true, face_check: 'off', snapshot: false, min_battery_pct: 30, ...o });
const paper = (o: Partial<PaperPayload> = {}): PaperPayload => ({
  exam_session_id: SID, exam: { id: EXAM, title: 'Maths test', subject: 'Maths', duration_min: 30, settings: {} }, seat: 'A1', answers: {}, status: 'in_progress',
  deadline: new Date(SERVER_T0 + 30 * 60_000).toISOString(),
  questions: [{ id: 'q1', type: 'mcq', text: 'Q one', options: ['a', 'b'], marks: 1 }, { id: 'q2', type: 'numeric', text: 'Q two', marks: 1 }, { id: 'q3', type: 'short', text: 'Q three', marks: 1 }], ...o,
});

function world(opts: { policy?: Partial<ExamPolicy>; online?: boolean; lock?: LockStatus | 'throw'; battery?: { level: number; charging: boolean } | null; storageMb?: number | null; identity?: IdentityResult[]; config?: any; kv?: Map<string, any>; deviceSkew?: number } = {}) {
  const t = { mono: 5000, wall: SERVER_T0 + (opts.deviceSkew ?? 0) };   // device wall clock may be wrong
  const w = {
    t, online: opts.online ?? true, kv: opts.kv ?? new Map<string, any>(), saved: [] as any[], submits: [] as any[], logs: [] as any[],
    control: { paused: false, paused_remaining_ms: null, extra_minutes: 0, status: 'in_progress', deadline_ms: SERVER_T0 + 30 * 60_000 } as Partial<ControlState>,
    serverBehind: 0, submitError: null as string | null, startCalls: 0, listeners: [] as ((e: LockEvent) => void)[], lockExits: [] as any[], paperOverride: null as PaperPayload | null,
    advance(ms: number) { t.mono += ms; t.wall += ms; },
  };
  const net = () => { if (!w.online) throw new Error('Failed to fetch'); };
  const api: ExamApi = {
    policy: async () => { net(); return policy(opts.policy); },
    start: async () => { net(); w.startCalls++; return w.paperOverride ?? paper(); },
    serverTime: async () => { net(); return SERVER_T0 + (t.mono - 5000) - w.serverBehind; },
    log: async (_s, events, state) => { net(); w.logs.push({ events, state }); return { server_now_ms: SERVER_T0 + (t.mono - 5000), ...w.control } as ControlState; },
    save: async (_s, a) => { net(); w.saved.push(JSON.parse(JSON.stringify(a))); },
    submit: async (p) => { net(); if (w.submitError) throw new Error(w.submitError); w.submits.push(p); return { submitted: true }; },
  };
  const kv: KV = { get: async (k) => w.kv.get(k), set: async (k, v) => { w.kv.set(k, JSON.parse(JSON.stringify(v))); }, remove: async (k) => { w.kv.delete(k); } };
  const lock: ExamLock = {
    mode: 'native',
    enter: async () => { if (opts.lock === 'throw') throw new Error('no plugin'); return opts.lock ?? secureStatus; },
    exit: async (o) => { w.lockExits.push(o); return { ok: true }; },
    status: async () => (opts.lock && opts.lock !== 'throw' ? opts.lock : secureStatus),
    onEvent: (cb) => { w.listeners.push(cb); return () => { w.listeners = w.listeners.filter((l) => l !== cb); }; },
  };
  const src = { mono: () => t.mono, wall: () => t.wall };
  const clock = new ServerClock(src);
  const store = { s: null as OutboxState | null };
  const outbox = createOutbox({ load: async () => store.s, save: async (s) => { store.s = s; } }, async (name, args) => {
    if (name === 'exam_submit') return api.submit(args as any);
    throw new Error('unknown ' + name);
  });
  const ids = [...(opts.identity ?? [])];
  const ports: ExamPorts = {
    api, kv, lock, clock, src, outbox, config: opts.config,
    env: { battery: async () => (opts.battery === undefined ? { level: 0.9, charging: false } : opts.battery), freeStorageMb: async () => (opts.storageMb === undefined ? 500 : opts.storageMb), online: () => w.online },
    identity: async () => ids.shift() ?? { result: 'pass', samples: [1, 1, 1], at: t.wall },
  };
  return { w, ports, mk: () => new ExamSession(EXAM, ports), outbox, store };
}
const kinds = (w: ReturnType<typeof world>['w']) => w.logs.flatMap((l) => l.events.map((e: any) => e.kind));

describe('ExamSession: happy path through every state', () => {
  it('idle → precheck → ready → running → submitting → submitted, with encrypted paper at rest', async () => {
    const { w, mk } = world(); const s = mk(); const phases: string[] = [];
    s.subscribe((st) => { if (phases[phases.length - 1] !== st.phase) phases.push(st.phase); });
    expect(s.getState().phase).toBe('idle');
    await s.start();
    expect(phases).toEqual(['precheck', 'downloading', 'ready']);
    expect(s.getState().precheck.map((i) => i.id)).toEqual(['lock', 'battery', 'storage', 'time', 'consent', 'network']);
    expect(s.getState().precheck.every((i) => i.ok)).toBe(true);
    const stored = JSON.stringify(w.kv.get('exam.pack.exam-1'));
    expect(stored).not.toContain('Q one'); expect(stored).toContain('"ct"');   // no readable question on disk
    expect((await s.question('q1')).text).toBe('Q one');
    await s.begin(); expect(s.getState().phase).toBe('running');
    await s.setAnswer('q1', 'b'); await s.setAnswer('q2', '12');
    expect(s.getState().answeredCount).toBe(2);
    expect(JSON.stringify(w.kv.get('exam.snap.exam-1'))).toContain('"q2":"12"'); // saved locally at once
    await s.submit(false);
    expect(s.getState().phase).toBe('submitted');
    expect(w.submits[0]).toMatchObject({ exam_session_id: SID, answers: { q1: 'b', q2: '12' } });
    const r = s.getState().receipt!;
    expect(r).toMatchObject({ answered: 2, total: 3, confirmed: true, auto: false, practice: false });
    expect(r.answersHash).toMatch(/^[0-9a-f]{64}$/);
    expect(receiptLines(r).join('\n')).toMatch(/Answered: 2 of 3/);
    expect(w.lockExits).toEqual([{ submitted: true }]);
    expect(w.kv.has('exam.snap.exam-1')).toBe(false); expect(w.kv.has('exam.pack.exam-1')).toBe(false);
    expect((await loadReceipt({ get: async (k) => w.kv.get(k), set: async () => undefined, remove: async () => undefined }, EXAM))?.examSessionId).toBe(SID);
  });
});

describe('precheck', () => {
  it('blocks on low battery, then passes once charging, and a retry works', async () => {
    const c = world({ battery: { level: 0.2, charging: false } }); const s = c.mk(); await s.start();
    expect(s.getState().phase).toBe('blocked'); expect(s.getState().blockers.map((b) => b.id)).toEqual(['battery']);
    expect(s.getState().blockers[0].detail).toMatch(/plug in/i);
    c.ports.env.battery = async () => ({ level: 0.2, charging: true });
    await s.start(); expect(s.getState().phase).toBe('ready');
  });
  it('blocks on low storage, no lock, and a browser when the school requires the secure app', async () => {
    expect((await run({ storageMb: 10 })).blockers.map((b) => b.id)).toEqual(['storage']);
    const noLock = await run({ lock: 'throw' }); expect(noLock.blockers.map((b) => b.id)).toEqual(['lock']); expect(noLock.blockers[0].detail).toMatch(/invigilator/i);
    const web = await run({ lock: practiceStatus }); expect(web.blockers[0].detail).toMatch(/exam app/i);
    async function run(o: any) { const c = world(o); const s = c.mk(); await s.start(); expect(s.getState().phase).toBe('blocked'); return s.getState(); }
  });
  it('allows browser practice mode only when the school switched the requirement off', async () => {
    const c = world({ lock: practiceStatus, policy: { secure_required: false } }); const s = c.mk(); await s.start();
    expect(s.getState().phase).toBe('ready'); expect(s.getState().practice).toBe(true);
    expect(s.getState().precheck[0].detail).toMatch(/not secure/i);
    await s.begin(); await s.tick();
    expect(kinds(c.w)).not.toContain('lock_failed');
    await s.submit(false); expect(s.getState().receipt!.practice).toBe(true);
    expect(receiptLines(s.getState().receipt!).join(' ')).toMatch(/not locked/i);
  });
  it('blocks with no network and no saved paper; unknown battery / storage do not block', async () => {
    const off = world({ online: false }); const s = off.mk(); await s.start();
    expect(s.getState().phase).toBe('blocked'); expect(s.getState().blockers[0].id).toBe('network');
    const unk = world({ battery: null, storageMb: null }); const s2 = unk.mk(); await s2.start(); expect(s2.getState().phase).toBe('ready');
  });
});

describe('identity (face presence)', () => {
  it('skips when no camera consent, passes with a good check and stores only pass + time', async () => {
    const none = world({ policy: { face_check: 'off' } }); const a = none.mk(); await a.start(); expect(a.getState().identity.status).toBe('skipped');
    const ok = world({ policy: { face_check: 'flag' } }); const b = ok.mk(); await b.start();
    expect(b.getState().identity.status).toBe('passed'); await b.begin(); await b.tick();
    const snap = JSON.stringify(ok.w.kv.get('exam.snap.exam-1'));
    expect(snap).toContain('identity_pass'); expect(snap).not.toMatch(/data:image|base64,/);
  });
  it("'required' blocks after 3 failures until the invigilator confirms in person", async () => {
    const fail: IdentityResult = { result: 'fail', samples: [0, 0, 0], at: 1 };
    const c = world({ policy: { face_check: 'required' }, identity: [fail, fail, fail] }); const s = c.mk(); await s.start();
    expect(s.getState().phase).toBe('blocked'); expect(s.getState().needsInvigilator).toBe('identity');
    await s.invigilatorOverride(); expect(s.getState().phase).toBe('ready'); expect(s.getState().identity.status).toBe('unverified');
    await s.begin(); await s.tick(); await s.submit(false);
    expect(kinds(c.w)).toEqual(expect.arrayContaining(['identity_fail', 'identity_pass']));
  });
  it("'flag' lets the child continue and flags it; an unsupported device is never blocked", async () => {
    const fail: IdentityResult = { result: 'fail', samples: [0], at: 1 };
    const f = world({ policy: { face_check: 'flag' }, identity: [fail, fail, fail] }); const s = f.mk(); await s.start(); expect(s.getState().phase).toBe('ready');
    const u = world({ policy: { face_check: 'required' }, identity: [{ result: 'unsupported', samples: [], at: 1 }] }); const s2 = u.mk(); await s2.start(); expect(s2.getState().phase).toBe('ready');
    expect(s2.getState().identity).toMatchObject({ status: 'unverified' });
  });
});

describe('timer is server-anchored', () => {
  it('uses server time even when the tablet clock is two hours fast', async () => {
    const c = world({ deviceSkew: 2 * 3600_000 }); const s = c.mk(); await s.start(); await s.begin();
    expect(s.getState().remainingMs).toBe(30 * 60_000);
    c.w.advance(10 * 60_000); await s.tick();
    expect(s.getState().remainingMs).toBe(20 * 60_000);
    expect(kinds(c.w).concat(s['events'].map((e: any) => e.kind))).toContain('time_anomaly'); // wrong date noted for review
  });
  it('re-anchors on the heartbeat, and extra time from the invigilator extends the clock', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin();
    c.w.advance(21_000); c.w.control.deadline_ms = SERVER_T0 + 40 * 60_000; c.w.control.extra_minutes = 10;
    await s.tick();
    expect(s.getState().extraMinutes).toBe(10); expect(s.getState().remainingMs).toBe(40 * 60_000 - 21_000);
  });
  it('drift is corrected when the server says the tablet clock ran slow', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin();
    c.w.advance(21_000);
    c.w.control.deadline_ms = SERVER_T0 + 30 * 60_000;
    c.w.serverBehind = 0;
    // server clock is 3 s ahead of what the tablet counted
    const orig = c.ports.api.log; c.ports.api.log = async (...a) => ({ ...(await orig(...a)), server_now_ms: SERVER_T0 + 21_000 + 3000 });
    await s.tick();
    expect(s.getState().remainingMs).toBe(30 * 60_000 - 24_000);
  });
  it('pause freezes the clock until staff resume', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin();
    c.w.advance(21_000); Object.assign(c.w.control, { paused: true, paused_remaining_ms: 25 * 60_000, deadline_ms: SERVER_T0 + 9e6 });
    await s.tick(); expect(s.getState().paused).toBe(true); expect(s.getState().remainingMs).toBe(25 * 60_000);
    c.w.advance(600_000); await s.tick(); expect(s.getState().phase).toBe('running'); expect(s.getState().remainingMs).toBe(25 * 60_000);
  });
  it('auto-submits exactly once when time ends', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin(); await s.setAnswer('q1', 'a');
    c.w.control.deadline_ms = SERVER_T0 + 30 * 60_000;
    c.w.advance(30 * 60_000 + 1000);
    await Promise.all([s.tick(), s.tick()]);
    expect(s.getState().phase).toBe('submitted'); expect(c.w.submits).toHaveLength(1); expect(c.w.submits[0].auto).toBe(true); expect(s.getState().receipt!.auto).toBe(true);
  });
});

describe('autosave and offline', () => {
  it('syncs every few seconds, shows saving states, and keeps answers locally when the network is down', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin();
    await s.setAnswer('q1', 'a'); expect(s.getState().saveState).toBe('unsaved');
    c.w.advance(2000); await s.tick(); expect(c.w.saved).toHaveLength(0);       // not yet: every 5 s
    c.w.advance(4000); await s.tick(); expect(c.w.saved).toHaveLength(1); expect(s.getState().saveState).toBe('saved');
    c.w.online = false; await s.setAnswer('q2', '7'); c.w.advance(6000); await s.tick();
    expect(s.getState().saveState).toBe('offline'); expect(s.getState().online).toBe(false);
    expect(JSON.stringify(c.w.kv.get('exam.snap.exam-1'))).toContain('"q2":"7"');
    c.w.online = true; c.w.advance(6000); await s.tick();
    expect(s.getState().saveState).toBe('saved'); expect(c.w.saved.at(-1)).toMatchObject({ q1: 'a', q2: '7' });
  });
  it('logs a network_drop once and delivers signals after the network returns, timed by the server', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin();
    c.w.online = false; c.w.advance(21_000); await s.tick(); c.w.advance(21_000); await s.tick();
    c.w.online = true; c.w.advance(21_000); await s.tick();
    const drops = c.w.logs.flatMap((l) => l.events).filter((e: any) => e.kind === 'network_drop');
    expect(drops).toHaveLength(1); expect(drops[0].ago_ms).toBeGreaterThan(20_000);
  });
  it('hands in offline: queues, shows an unconfirmed receipt, then delivers when the network returns', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin(); await s.setAnswer('q1', 'b');
    c.w.online = false; await s.submit(false);
    expect(s.getState().phase).toBe('submitted'); expect(s.getState().receipt!.confirmed).toBe(false);
    expect(receiptLines(s.getState().receipt!).join(' ')).toMatch(/saved on this device/);
    expect(await s.syncPending()).toBe(false); expect(c.w.submits).toHaveLength(0);
    c.w.online = true; expect(await s.syncPending()).toBe(true);
    expect(c.w.submits[0].answers).toEqual({ q1: 'b' }); expect(s.getState().receipt!.confirmed).toBe(true);
    expect(c.w.kv.get('exam.receipt.exam-1').confirmed).toBe(true);
  });
  it('time running out while offline still hands in (queued) with auto = true', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin(); await s.setAnswer('q2', '9');
    c.w.online = false; c.w.advance(31 * 60_000); await s.tick();
    expect(s.getState().phase).toBe('submitted'); expect(s.getState().receipt).toMatchObject({ auto: true, confirmed: false });
    c.w.online = true; await s.syncPending(); expect(c.w.submits[0]).toMatchObject({ auto: true, answers: { q2: '9' } });
  });
  it('a refused manual hand-in gives the paper back instead of losing it', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin(); await s.setAnswer('q1', 'a');
    c.w.submitError = 'Something odd'; await s.submit(false);
    expect(s.getState().phase).toBe('running'); expect(s.getState().error).toMatch(/safe on this device/);
    c.w.submitError = null; await s.submit(false); expect(s.getState().phase).toBe('submitted');
  });
  it('learns from the heartbeat that staff already closed the sitting', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin(); c.w.advance(21_000); c.w.control.status = 'submitted'; await s.tick();
    expect(s.getState().phase).toBe('submitted');
  });
});

describe('resume after a crash', () => {
  it('restores answers, flags, deadline and signals from local storage (online: paper fetched again)', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin();
    await s.setAnswer('q1', 'b'); await s.toggleFlag('q2'); c.w.online = false; await s.setAnswer('q3', 'photosynthesis'); c.w.advance(40_000); await s.tick();
    await s.settle();
    // the process dies: a brand-new session object with the same storage and a fresh in-memory clock
    c.w.online = true;
    const clock2 = new ServerClock(c.ports.src);
    const s2 = new ExamSession(EXAM, { ...c.ports, clock: clock2 });
    await s2.start();
    expect(s2.getState().phase).toBe('running');
    expect(s2.getAnswers()).toMatchObject({ q1: 'b', q3: 'photosynthesis' });
    expect(s2.getState().flagged).toEqual(['q2']);
    expect(s2.getState().saveState).toBe('unsaved');           // the offline answers still have to reach the school
    expect(s2.getState().remainingMs).toBeLessThanOrEqual(30 * 60_000 - 40_000 + 1);
    expect((await s2.question('q3')).text).toBe('Q three');
    c.w.advance(21_000); await s2.tick(); expect(c.w.saved.at(-1)).toMatchObject({ q3: 'photosynthesis' });
    expect(kinds(c.w)).toContain('resume');
  });
  it('resumes fully offline when the key was kept (keyStorage = storage) and never gains time from a clock change', async () => {
    const c = world({ config: { keyStorage: 'storage' } }); const s = c.mk(); await s.start(); await s.begin(); await s.setAnswer('q1', 'a'); c.w.advance(60_000); await s.tick(); await s.settle();
    c.w.online = false; c.w.advance(5 * 60_000); c.w.t.wall -= 3_600_000;   // an hour wound BACK on the tablet
    const s2 = new ExamSession(EXAM, { ...c.ports, clock: new ServerClock(c.ports.src) });
    await s2.start();
    expect(s2.getState().phase).toBe('running'); expect(s2.getState().online).toBe(false);
    expect((await s2.question('q1')).text).toBe('Q one'); expect(c.w.startCalls).toBe(1);
    expect(s2.getState().remainingMs).toBeGreaterThan(20 * 60_000);
  });
  it('with the key kept only in memory, an offline restart cannot read the paper and says so', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin(); await s.settle();
    c.w.online = false; const s2 = new ExamSession(EXAM, { ...c.ports, clock: new ServerClock(c.ports.src) }); await s2.start();
    expect(['failed', 'blocked']).toContain(s2.getState().phase);
  });
});

describe('signals from the lock', () => {
  it('records background (timed from when the student left), focus loss, unpin and screenshots; no punishment', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin();
    const seen: string[] = []; s.onSignal((x) => seen.push(x.kind));
    const at = c.w.t.wall;
    c.w.listeners.forEach((l) => l({ type: 'foreground', at, durationMs: 5000 }));
    c.w.advance(2000);
    c.w.listeners.forEach((l) => { l({ type: 'focus_lost', at }); l({ type: 'unpinned', at }); l({ type: 'screenshot', at }); l({ type: 'overlay_touch', at, count: 2 }); });
    expect(seen).toEqual(['app_background', 'focus_lost', 'unpinned', 'screenshot_attempt', 'overlay']);
    c.w.advance(21_000); await s.tick();
    const sent = c.w.logs.flatMap((l) => l.events);
    expect(sent.find((e: any) => e.kind === 'app_background')).toMatchObject({ detail: { ms: 5000 } });
    expect(s.getState().phase).toBe('running');
    expect(c.w.logs.at(-1)!.state).toMatchObject({ locked: true, secure: true, answered: 0 });
  });
  it('debounces bursts and flags a run of too-fast answers once', async () => {
    const c = world({ config: { heartbeatMs: 1000 } }); const s = c.mk(); await s.start(); await s.begin();
    const n: string[] = []; s.onSignal((x) => n.push(x.kind));
    const lock = c.w.listeners[0]; lock({ type: 'focus_lost', at: 1 }); lock({ type: 'focus_lost', at: 2 }); expect(n).toEqual(['focus_lost']);
    for (let i = 0; i < 8; i++) { await s.setAnswer(i % 2 ? 'q1' : 'q2', String(i)); c.w.advance(300); }
    c.w.advance(1000); await s.tick(); c.w.advance(1000); await s.tick();
    expect(n.filter((k) => k === 'rapid_answers')).toHaveLength(1);
  });
  it('page-level reports (copy/paste, face monitor) flow to the invigilator', async () => {
    const c = world(); const s = c.mk(); await s.start(); await s.begin();
    s.report('copy_paste_attempt', { via: 'textbox' }); s.reportFace('face_absent', [0, 0, 0]); s.reportFace('multiple_faces');
    c.w.advance(21_000); await s.tick();
    expect(kinds(c.w)).toEqual(expect.arrayContaining(['copy_paste_attempt', 'face_absent', 'multiple_faces']));
    expect(c.w.logs.at(-1)!.state.face).toBe('multiple');
  });
});

describe('edge cases', () => {
  it('start() is idempotent while running and answers outside running are ignored', async () => {
    const c = world(); const s = c.mk(); await s.setAnswer('q1', 'x'); expect(s.getAnswers()).toEqual({});
    await s.start(); await s.start(); expect(c.w.startCalls).toBe(1);
    await s.begin(); await s.setAnswer('nope', 'x'); expect(s.getAnswers()).toEqual({});
  });
  it('an already handed-in exam is reported, not reopened', async () => {
    const c = world(); c.ports.api.start = async () => { throw new Error('You have already submitted this exam'); };
    const s = c.mk(); await s.start(); expect(s.getState()).toMatchObject({ phase: 'submitted', alreadySubmitted: true });
  });
  it('an unexpected error fails the session cleanly', async () => {
    const c = world(); c.ports.api.start = async () => { throw new Error('This exam is not open right now'); };
    const s = c.mk(); await s.start(); expect(s.getState().phase).toBe('failed'); expect(s.getState().error).toMatch(/not open/);
    c.ports.api.start = async () => paper(); await s.start(); expect(s.getState().phase).toBe('ready');
  });
});
