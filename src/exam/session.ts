// ExamSession: the secure-exam state machine. Pure TypeScript: every outside thing (server, storage, lock, clock, camera,
// battery) is passed in as a port, so each state and failure can be tested without a device.
//
//   idle → precheck → (blocked) → identity → downloading → ready → running → submitting → submitted
//                         ↑___________ start() again ___________|            (failed on unrecoverable errors)
//
// Rules this class keeps:
//  - the timer is anchored to SERVER time (ServerClock); the tablet's date is never trusted
//  - the paper is encrypted at rest question by question (AES-GCM); plaintext exists only for the question being shown
//  - every answer is written to local storage at once, synced every few seconds, and the hand-in survives a dead network
//  - signals are logged for a human to review; this class never punishes (the legacy tab-switch limit lives in the page)
import { isAnswered } from '../pages/student/helpers';
import type { Question } from '../shared/types';
import { isNetworkError, type Outbox } from '../offline/outbox';
import { SKEW_WARN_MS, ServerClock, clockJumped, type ClockSource } from './clock';
import { canonicalJson, decryptJson, encryptJson, exportKey, generateKey, importKey, sha256Hex, type Sealed } from './crypto';
import type { IdentityResult } from './face';
import { lockIsSecure, type ExamLock, type LockEvent, type LockStatus } from './lock';
import { detectRapidAnswers, type AnswerTiming } from './signals';
import type { AnswerValue, ControlState, ExamPolicy, PaperPayload, ProctorSignal, Receipt, SignalKind } from './types';

export type Phase = 'idle' | 'precheck' | 'blocked' | 'identity' | 'downloading' | 'ready' | 'running' | 'submitting' | 'submitted' | 'failed';
export interface PrecheckItem { id: 'lock' | 'battery' | 'storage' | 'time' | 'consent' | 'network'; label: string; ok: boolean; required: boolean; detail: string }
export type IdentityState = { status: 'skipped' } | { status: 'passed'; at: number } | { status: 'failed'; attempts: number } | { status: 'unverified'; reason: string };
export type SaveState = 'saved' | 'saving' | 'unsaved' | 'offline';

export interface ExamApi {
  policy(examId: string): Promise<ExamPolicy>;
  start(examId: string): Promise<PaperPayload>;
  serverTime(): Promise<number>;
  log(sessionId: string, events: { kind: SignalKind; ago_ms: number; detail: Record<string, unknown> }[], state: Record<string, unknown>): Promise<ControlState>;
  save(sessionId: string, answers: Record<string, AnswerValue>): Promise<void>;
  submit(p: { exam_session_id: string; answers: Record<string, AnswerValue>; auto?: boolean }): Promise<{ submitted: boolean }>;
}
export interface KV { get<T>(key: string): Promise<T | undefined>; set(key: string, value: unknown): Promise<void>; remove(key: string): Promise<void> }
export interface ExamEnv { battery(): Promise<{ level: number; charging: boolean } | null>; freeStorageMb(): Promise<number | null>; online(): boolean }
export interface ExamConfig { autosaveMs: number; heartbeatMs: number; minStorageMb: number; keyStorage: 'memory' | 'storage'; identityAttempts: number }
export const DEFAULT_CONFIG: ExamConfig = { autosaveMs: 5000, heartbeatMs: 20_000, minStorageMb: 50, keyStorage: 'memory', identityAttempts: 3 };

export interface ExamPorts {
  api: ExamApi; kv: KV; env: ExamEnv; lock: ExamLock; clock: ServerClock; src: ClockSource; outbox: Outbox;
  identity: () => Promise<IdentityResult>;
  config?: Partial<ExamConfig>;
}

interface Pack { v: 1; examId: string; sessionId: string; title: string; subject: string; durationMin: number; seat: string | null; settings: Record<string, any>; order: string[]; sealed: Record<string, Sealed>; deadlineMs: number }
interface Snapshot {
  v: 1; examId: string; sessionId: string; phase: 'running'; deadlineMs: number; answers: Record<string, AnswerValue>; dirty: boolean; flagged: string[];
  events: ProctorSignal[]; anchor: { serverMs: number; wallMs: number }; practice: boolean; extraMinutes: number; timings: AnswerTiming[]; identity: IdentityState; policy: ExamPolicy | null;
}

export interface ExamState {
  phase: Phase; precheck: PrecheckItem[]; blockers: PrecheckItem[]; identity: IdentityState; needsInvigilator: string | null;
  title: string; subject: string; seat: string | null; questionIds: string[]; answeredCount: number; flagged: string[];
  saveState: SaveState; remainingMs: number; paused: boolean; extraMinutes: number; online: boolean;
  lockStatus: LockStatus | null; practice: boolean; faceCheck: 'off' | 'flag' | 'required'; snapshot: boolean; receipt: Receipt | null; alreadySubmitted: boolean; error: string | null;
}

const keys = {
  snap: (examId: string) => `exam.snap.${examId}`, pack: (examId: string) => `exam.pack.${examId}`, key: (sid: string) => `exam.key.${sid}`,
  policy: (examId: string) => `exam.policy.${examId}`, receipt: (examId: string) => `exam.receipt.${examId}`,
};
/** Only these signals are copied to the page's warning counter and debounced; the rest are recorded quietly. */
const DEBOUNCE_MS: Partial<Record<SignalKind, number>> = { app_background: 1500, focus_lost: 1500, copy_paste_attempt: 500, devtools: 10_000, fullscreen_exit: 1500, network_drop: 30_000, overlay: 5000, unpinned: 5000 };

export class ExamSession {
  private cfg: ExamConfig;
  private listeners = new Set<(s: ExamState) => void>();
  private signalListeners = new Set<(s: ProctorSignal) => void>();
  private st: ExamState;
  private policy: ExamPolicy | null = null;
  private pack: Pack | null = null;
  private key: CryptoKey | null = null;
  private answers: Record<string, AnswerValue> = {};
  private dirty = false;
  private events: ProctorSignal[] = [];
  private timings: AnswerTiming[] = [];
  private deadlineMs = 0;
  private pausedRemaining: number | null = null;
  private startMono = 0;
  private lastSaveMono = 0; private lastHbMono = 0; private lastWall = 0; private lastMono = 0;
  private lastSignal: Record<string, number> = {};
  private rapidFlagged = false; private wasOffline = false; private skewFlagged = false;
  private ticking = false; private chain: Promise<unknown> = Promise.resolve();
  private unlock: (() => void) | null = null;
  private lastFace: 'ok' | 'absent' | 'multiple' | 'unknown' = 'unknown';
  private starting = false;

  constructor(readonly examId: string, private p: ExamPorts) {
    this.cfg = { ...DEFAULT_CONFIG, ...p.config };
    this.st = {
      phase: 'idle', precheck: [], blockers: [], identity: { status: 'skipped' }, needsInvigilator: null, title: '', subject: '', seat: null, questionIds: [], answeredCount: 0, flagged: [],
      saveState: 'saved', remainingMs: 0, paused: false, extraMinutes: 0, online: p.env.online(), lockStatus: null, practice: false, faceCheck: 'off', snapshot: false, receipt: null, alreadySubmitted: false, error: null,
    };
  }

  // ───────────── observation ─────────────
  get sessionId(): string | null { return this.pack?.sessionId ?? null; }
  getState(): ExamState { return this.st; }
  subscribe(fn: (s: ExamState) => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  /** Every recorded signal, for the page's own warnings. */
  onSignal(fn: (s: ProctorSignal) => void): () => void { this.signalListeners.add(fn); return () => { this.signalListeners.delete(fn); }; }
  private set(patch: Partial<ExamState>) { this.st = { ...this.st, ...patch }; this.listeners.forEach((l) => l(this.st)); }
  private remaining(): number { return this.pausedRemaining != null ? this.pausedRemaining : this.p.clock.remainingMs(this.deadlineMs); }
  private answered(): number { return this.st.questionIds.filter((id) => isAnswered(this.answers[id])).length; }
  /** Resolves when everything written so far has reached local storage (tests and the page use this before leaving). */
  settle(): Promise<void> { return this.chain.then(() => undefined, () => undefined); }
  private serial<T>(f: () => Promise<T>): Promise<T> { const r = this.chain.then(f, f); this.chain = r.catch(() => undefined); return r; }

  // ───────────── start: precheck → identity → download → ready (or resume after a crash) ─────────────
  async start(): Promise<void> {
    if (this.starting || !['idle', 'blocked', 'failed'].includes(this.st.phase)) return;
    this.starting = true;
    try {
      this.set({ phase: 'precheck', error: null, needsInvigilator: null });
      const snap = await this.p.kv.get<Snapshot>(keys.snap(this.examId));
      this.policy = await this.loadPolicy();
      if (!this.policy) { this.set({ phase: 'blocked', blockers: [item('network', 'Network', false, true, 'The exam rules could not be loaded. Connect to the school Wi-Fi and try again.')], precheck: [] }); return; }
      const resuming = !!snap && snap.phase === 'running';
      const lockStatus = await this.enterLock(this.policy);
      const items = await this.runPrecheck(this.policy, lockStatus, resuming);
      const blockers = items.filter((i) => i.required && !i.ok);
      this.set({ precheck: items, blockers, lockStatus, practice: lockStatus?.practice ?? true, faceCheck: this.policy.face_check, snapshot: this.policy.snapshot });
      if (blockers.length) { this.set({ phase: 'blocked' }); await this.safeExit(); // do not leave a child pinned on a screen that cannot start
         if (!lockIsSecure(lockStatus) && !(lockStatus?.practice && !this.policy.secure_required)) this.record('lock_failed', { reasons: blockers.map((b) => b.id) }); return; }
      if (resuming && snap) { await this.resume(snap); return; }
      await this.identity();
    } catch (e: any) {
      this.set({ phase: 'failed', error: String(e?.message ?? e) });
    } finally { this.starting = false; }
  }

  private async loadPolicy(): Promise<ExamPolicy | null> {
    try { const pol = await this.p.api.policy(this.examId); await this.p.kv.set(keys.policy(this.examId), pol); return pol; }
    catch { return (await this.p.kv.get<ExamPolicy>(keys.policy(this.examId))) ?? null; }
  }
  private async enterLock(pol: ExamPolicy): Promise<LockStatus | null> {
    try { return await this.p.lock.enter({ exitSalt: pol.exit_salt, exitHash: pol.exit_hash, keepAwake: true }); } catch { return null; }
  }
  private async syncTime(): Promise<boolean> {
    try {
      const t0 = this.p.src.mono(); const ms = await this.p.api.serverTime(); const t1 = this.p.src.mono();
      return this.p.clock.sync(ms, t0, t1).accepted || this.p.clock.synced;
    } catch { return false; }
  }

  private async runPrecheck(pol: ExamPolicy, ls: LockStatus | null, resuming: boolean): Promise<PrecheckItem[]> {
    const items: PrecheckItem[] = [];
    const secureOk = lockIsSecure(ls); const practiceOk = !!ls && ls.practice && !pol.secure_required;
    items.push(item('lock', 'Exam lock', secureOk || practiceOk, true,
      secureOk ? (ls!.deviceOwner ? 'Locked (school tablet).' : 'Screen is pinned.')
        : practiceOk ? 'Practice mode — not secure. Your school allows exams in the browser.'
          : ls?.practice ? 'This exam needs the exam app. Ask your invigilator.' : 'The lock did not start. Ask your invigilator.'));
    const bat = await this.p.env.battery().catch(() => null);
    const batOk = !bat || bat.charging || bat.level * 100 >= pol.min_battery_pct;
    items.push(item('battery', 'Battery', batOk, true, bat ? `${Math.round(bat.level * 100)}%${bat.charging ? ' (charging)' : ''}${batOk ? '' : ` — plug in the charger (need ${pol.min_battery_pct}%)`}` : 'Battery level not available on this device.'));
    const free = await this.p.env.freeStorageMb().catch(() => null);
    const stOk = free == null || free >= this.cfg.minStorageMb;
    items.push(item('storage', 'Storage', stOk, true, free == null ? 'Free space not available on this device.' : `${Math.round(free)} MB free${stOk ? '' : ` — free up space (need ${this.cfg.minStorageMb} MB)`}`));
    const online = this.p.env.online();
    const timeOk = online ? await this.syncTime() : false;
    const haveLocal = resuming || !!(await this.p.kv.get(keys.pack(this.examId)));
    items.push(item('time', 'Exam clock', timeOk || (!online && haveLocal), true, timeOk ? 'Clock matches the school server.' : !online && haveLocal ? 'Offline: using the saved server time.' : 'Could not read the school server clock.'));
    const consentOk = pol.face_check === 'off' || pol.camera_consent;
    items.push(item('consent', 'Camera consent', consentOk, false, pol.face_check === 'off' ? 'No camera is used for this exam.' : consentOk ? 'Parent consent is on file. The camera only checks that a face is present; no pictures are kept.' : 'No consent on file: the camera stays off.'));
    items.push(item('network', 'Network or saved paper', online || haveLocal, true, online ? 'Connected.' : haveLocal ? 'Offline, but the paper is saved on this device.' : 'No network and no saved paper. Connect to the school Wi-Fi.'));
    this.set({ online });
    return items;
  }

  // ───────────── identity ─────────────
  private async identity(): Promise<void> {
    const pol = this.policy!;
    if (pol.face_check === 'off') { this.set({ identity: { status: 'skipped' } }); return this.download(); }
    this.set({ phase: 'identity' });
    let last: IdentityResult | null = null;
    for (let attempt = 1; attempt <= this.cfg.identityAttempts; attempt++) {
      last = await this.p.identity().catch((): IdentityResult => ({ result: 'unsupported', samples: [], at: this.p.clock.nowMs() }));
      if (last.result === 'pass') {
        const at = this.p.clock.nowMs();
        this.set({ identity: { status: 'passed', at } }); this.record('identity_pass', { at });
        return this.download();
      }
      if (last.result === 'unsupported') break;
      this.set({ identity: { status: 'failed', attempts: attempt } });
    }
    if (last?.result === 'unsupported') {
      // The device cannot check faces: never block a child for that. The invigilator is told instead.
      this.set({ identity: { status: 'unverified', reason: 'This device cannot check faces.' } }); this.record('identity_fail', { unsupported: true });
      return this.download();
    }
    this.record('identity_fail', { attempts: this.cfg.identityAttempts, samples: last?.samples ?? [] });
    if (pol.face_check === 'required') { this.set({ phase: 'blocked', needsInvigilator: 'identity', blockers: [item('consent', 'Face check', false, true, 'The face check did not pass. Ask your invigilator to confirm who you are.')] }); return; }
    this.set({ identity: { status: 'unverified', reason: 'The face check did not pass; your invigilator will look at it.' } });
    return this.download();
  }
  /** The invigilator confirms the student in person after a failed face check. */
  async invigilatorOverride(): Promise<void> {
    if (this.st.phase !== 'blocked' || this.st.needsInvigilator !== 'identity') return;
    this.set({ identity: { status: 'unverified', reason: 'Confirmed in person by the invigilator.' }, needsInvigilator: null, blockers: [] });
    this.record('identity_pass', { by: 'invigilator' });
    await this.download();
  }

  // ───────────── paper download + encryption ─────────────
  private async download(): Promise<void> {
    this.set({ phase: 'downloading' });
    let paper: PaperPayload | null = null;
    try { paper = await this.p.api.start(this.examId); }
    catch (e: any) {
      if (/already submitted/i.test(String(e?.message))) { this.set({ phase: 'submitted', alreadySubmitted: true, receipt: (await this.p.kv.get<Receipt>(keys.receipt(this.examId))) ?? null }); await this.safeExit(); return; }
      const stored = await this.p.kv.get<Pack>(keys.pack(this.examId));
      if (!stored || !isNetworkError(e)) throw e;
      return this.useStoredPack(stored);
    }
    if (['submitted', 'graded', 'verified', 'auto_submitted', 'released'].includes(paper.status)) { this.set({ phase: 'submitted', alreadySubmitted: true }); await this.safeExit(); return; }
    this.key = await generateKey();
    const sealed: Record<string, Sealed> = {};
    for (const q of paper.questions) sealed[q.id] = await encryptJson(this.key, q, `${paper.exam_session_id}:${q.id}`);
    this.pack = { v: 1, examId: this.examId, sessionId: paper.exam_session_id, title: paper.exam.title, subject: paper.exam.subject, durationMin: paper.exam.duration_min, seat: paper.seat, settings: paper.exam.settings ?? {}, order: paper.questions.map((q) => q.id), sealed, deadlineMs: Date.parse(paper.deadline) };
    await this.p.kv.set(keys.pack(this.examId), this.pack);
    if (this.cfg.keyStorage === 'storage') await this.p.kv.set(keys.key(paper.exam_session_id), await exportKey(this.key));
    const local = (await this.p.kv.get<Snapshot>(keys.snap(this.examId)))?.answers ?? {};
    this.answers = { ...(paper.answers ?? {}), ...local };
    this.deadlineMs = this.pack.deadlineMs;
    this.set({ phase: 'ready', title: paper.exam.title, subject: paper.exam.subject, seat: paper.seat, questionIds: this.pack.order, answeredCount: this.answered(), remainingMs: this.remaining() });
  }
  private async useStoredPack(stored: Pack): Promise<void> {
    if (!this.key && this.cfg.keyStorage === 'storage') { const k = await this.p.kv.get<string>(keys.key(stored.sessionId)); if (k) this.key = await importKey(k); }
    if (!this.key) throw new Error('The saved paper cannot be opened without the network. Connect and try again.');
    this.pack = stored; this.deadlineMs = stored.deadlineMs;
    this.set({ phase: 'ready', title: stored.title, subject: stored.subject, seat: stored.seat, questionIds: stored.order, remainingMs: this.remaining() });
  }

  /** One question, decrypted just now. Nothing else of the paper is readable in memory. */
  async question(qid: string): Promise<Question> {
    if (!this.pack || !this.key) throw new Error('The paper is not open.');
    const sealed = this.pack.sealed[qid];
    if (!sealed) throw new Error('Unknown question.');
    return decryptJson<Question>(this.key, sealed, `${this.pack.sessionId}:${qid}`);
  }
  getAnswers(): Record<string, AnswerValue> { return { ...this.answers }; }

  // ───────────── running ─────────────
  async begin(): Promise<void> {
    if (this.st.phase !== 'ready' || !this.pack) return;
    this.startRun();
    if (this.st.lockStatus?.practice) this.record('practice_mode', {});
    this.set({ phase: 'running', remainingMs: this.remaining() });
    await this.persist();
  }
  private startRun() {
    const m = this.p.src.mono();
    this.startMono = m; this.lastSaveMono = m; this.lastHbMono = m; this.lastMono = m; this.lastWall = this.p.src.wall();
    this.unlock?.(); this.unlock = this.p.lock.onEvent((e) => this.onLockEvent(e));
    const skew = this.p.clock.skewMs();
    if (skew != null && Math.abs(skew) > SKEW_WARN_MS && !this.skewFlagged) { this.skewFlagged = true; this.record('time_anomaly', { skewMs: Math.round(skew), at: 'start' }); }
  }

  private async resume(snap: Snapshot): Promise<void> {
    this.answers = { ...snap.answers }; this.dirty = snap.dirty; this.events = [...snap.events]; this.timings = [...snap.timings]; this.deadlineMs = snap.deadlineMs;
    this.set({ flagged: snap.flagged, extraMinutes: snap.extraMinutes, identity: snap.identity, practice: snap.practice });
    if (!this.p.clock.synced) { // offline: carry on from the last known server time, never earlier than what we saw before
      const est = snap.anchor.serverMs + Math.max(0, this.p.src.wall() - snap.anchor.wallMs);
      this.p.clock.restore(Math.max(est, snap.anchor.serverMs));
    }
    // reopen the paper: stored pack + key if we have them, otherwise ask the server again (same seed, saved answers)
    const stored = await this.p.kv.get<Pack>(keys.pack(this.examId));
    let opened = false;
    if (stored) { try { await this.useStoredPack(stored); opened = true; } catch { /* fall through to the server */ } }
    if (!opened) {
      this.set({ phase: 'downloading' });
      const paper = await this.p.api.start(this.examId); // offline: throws → page shows the error
      this.key = await generateKey();
      const sealed: Record<string, Sealed> = {};
      for (const q of paper.questions) sealed[q.id] = await encryptJson(this.key, q, `${paper.exam_session_id}:${q.id}`);
      this.pack = { v: 1, examId: this.examId, sessionId: paper.exam_session_id, title: paper.exam.title, subject: paper.exam.subject, durationMin: paper.exam.duration_min, seat: paper.seat, settings: paper.exam.settings ?? {}, order: paper.questions.map((q) => q.id), sealed, deadlineMs: Date.parse(paper.deadline) };
      await this.p.kv.set(keys.pack(this.examId), this.pack);
      if (this.cfg.keyStorage === 'storage') await this.p.kv.set(keys.key(paper.exam_session_id), await exportKey(this.key));
      this.answers = { ...(paper.answers ?? {}), ...this.answers }; this.deadlineMs = Date.parse(paper.deadline) || snap.deadlineMs;
    }
    this.set({ title: this.pack!.title, subject: this.pack!.subject, seat: this.pack!.seat, questionIds: this.pack!.order });
    this.startRun();
    this.record('resume', {});
    this.set({ phase: 'running', saveState: this.dirty ? 'unsaved' : 'saved', answeredCount: this.answered(), remainingMs: this.remaining() });
    await this.persist();
  }

  async setAnswer(qid: string, value: AnswerValue): Promise<void> {
    if (this.st.phase !== 'running' || !this.st.questionIds.includes(qid)) return;
    this.answers[qid] = value; this.dirty = true;
    this.timings.push({ qid, atMs: this.p.src.mono() - this.startMono, textLen: 0 });
    if (this.timings.length > 400) this.timings.shift();
    this.set({ saveState: 'unsaved', answeredCount: this.answered() });
    await this.persist();
  }
  /** Mark a question "come back to this". Local only. */
  async toggleFlag(qid: string): Promise<void> {
    const f = new Set(this.st.flagged); if (f.has(qid)) f.delete(qid); else f.add(qid);
    this.set({ flagged: [...f] }); await this.persist();
  }
  /** Lets the page tell us how long a question text is, so "too fast" accounts for reading time. */
  noteQuestionLength(qid: string, len: number) { for (const t of this.timings) if (t.qid === qid) t.textLen = len; }

  /** Call every second or so. Runs the clock, autosave and the heartbeat. Safe to call overlapping. */
  async tick(): Promise<void> {
    if (this.st.phase !== 'running' || this.ticking) return;
    this.ticking = true;
    try {
      const m = this.p.src.mono(); const w = this.p.src.wall();
      const jump = clockJumped({ wall: this.lastWall, mono: this.lastMono }, { wall: w, mono: m });
      if (jump != null) this.record('time_anomaly', { jumpMs: Math.round(jump) });
      this.lastWall = w; this.lastMono = m;
      const remaining = this.remaining();
      this.set({ remainingMs: remaining, online: this.p.env.online() });
      if (this.st.paused === false && this.pausedRemaining == null && remaining <= 0) { await this.submit(true); return; }
      if (this.dirty && m - this.lastSaveMono >= this.cfg.autosaveMs) await this.sync();
      if (m - this.lastHbMono >= this.cfg.heartbeatMs) await this.heartbeat();
    } finally { this.ticking = false; }
  }

  /** Send the latest answers to the school. Offline: keep them here and say so. */
  async sync(): Promise<boolean> {
    if (!this.pack || !this.dirty) return true;
    this.lastSaveMono = this.p.src.mono();
    const snapshot = { ...this.answers };
    this.set({ saveState: 'saving' });
    try {
      await this.p.api.save(this.pack.sessionId, snapshot);
      if (this.answers === snapshot || canonicalJson(this.answers) === canonicalJson(snapshot)) this.dirty = false;
      this.set({ saveState: this.dirty ? 'unsaved' : 'saved', online: true }); await this.persist();
      return true;
    } catch (e) {
      this.set({ saveState: 'offline', online: isNetworkError(e) ? false : this.st.online });
      return false;
    }
  }

  private async heartbeat(): Promise<void> {
    if (!this.pack) return;
    const m = this.p.src.mono(); this.lastHbMono = m;
    this.checkRapid();
    const sent = this.events.slice();
    const nowMs = this.p.clock.nowMs();
    const payload = sent.map((s) => ({ kind: s.kind, ago_ms: Math.max(0, Math.round(nowMs - s.atMs)), detail: s.detail ?? {} }));
    const live = { locked: lockIsSecure(this.st.lockStatus) || !!this.st.lockStatus?.locked, secure: lockIsSecure(this.st.lockStatus), practice: this.st.practice, face: this.lastFace, answered: this.answered(), online: true };
    try {
      const t0 = this.p.src.mono();
      const ctrl = await this.p.api.log(this.pack.sessionId, payload, live);
      const t1 = this.p.src.mono();
      const r = this.p.clock.sync(ctrl.server_now_ms, t0, t1);
      this.events = this.events.slice(sent.length);
      this.wasOffline = false;
      if (r.accepted && Math.abs(r.driftMs) > 5000) this.record('time_anomaly', { driftMs: Math.round(r.driftMs) });
      if (['submitted', 'graded', 'verified'].includes(ctrl.status) && this.st.phase === 'running') { await this.finish(true, true, true); return; }
      this.deadlineMs = ctrl.paused ? this.deadlineMs : ctrl.deadline_ms;
      this.pausedRemaining = ctrl.paused ? ctrl.paused_remaining_ms ?? this.remaining() : null;
      this.set({ paused: ctrl.paused, extraMinutes: ctrl.extra_minutes, remainingMs: this.remaining(), online: true });
      await this.persist();
    } catch (e) {
      if (isNetworkError(e)) {
        this.set({ online: false });
        if (!this.wasOffline) { this.wasOffline = true; this.record('network_drop', {}); }
      }
    }
  }
  private checkRapid() {
    if (this.rapidFlagged) return;
    const r = detectRapidAnswers(this.timings);
    if (r.flagged) { this.rapidFlagged = true; this.record('rapid_answers', { rapid: r.rapid, run: r.longestRun }); }
  }

  /** Face monitor and other page-level watchers report here. */
  reportFace(v: 'ok' | 'face_absent' | 'multiple_faces', faces?: number[]) {
    this.lastFace = v === 'ok' ? 'ok' : v === 'face_absent' ? 'absent' : 'multiple';
    if (v !== 'ok') this.record(v, { faces: faces?.slice(-4) });
  }
  /** Page-level signals (copy/paste in the text box, devtools heuristics) that the lock did not see. */
  report(kind: SignalKind, detail: Record<string, unknown> = {}) { this.record(kind, detail); }

  private onLockEvent(e: LockEvent) {
    const detail: Record<string, unknown> = {};
    if (e.durationMs != null) detail.ms = e.durationMs;
    if (e.count != null) detail.count = e.count;
    switch (e.type) {
      case 'foreground': this.record('app_background', detail, e.at - (e.durationMs ?? 0)); break; // logged when we are back, timed from when we left
      case 'focus_lost': this.record('focus_lost', detail); break;
      case 'unpinned': this.record('unpinned', detail); break;
      case 'overlay_touch': this.record('overlay', detail); break;
      case 'screenshot': this.record('screenshot_attempt', detail); break;
      case 'copy_paste': this.record('copy_paste_attempt', detail); break;
      case 'devtools': this.record('devtools', detail); break;
      case 'fullscreen_exit': this.record('fullscreen_exit', detail); break;
      default: break;
    }
    // the status object (focus counts, pin mode) is refreshed lazily for the invigilator
    void this.p.lock.status().then((s) => { if (this.st.phase === 'running') this.set({ lockStatus: s }); }).catch(() => undefined);
  }

  private record(kind: SignalKind, detail: Record<string, unknown> = {}, atWall?: number) {
    const now = this.p.src.mono();
    const win = DEBOUNCE_MS[kind];
    if (win && now - (this.lastSignal[kind] ?? -1e9) < win) return;
    this.lastSignal[kind] = now;
    const atMs = atWall != null ? this.p.clock.nowMs() - Math.max(0, this.p.src.wall() - atWall) : this.p.clock.nowMs();
    const sig: ProctorSignal = { kind, atMs, detail };
    this.events.push(sig); if (this.events.length > 500) this.events.shift();
    this.signalListeners.forEach((l) => l(sig));
    if (this.st.phase === 'running') void this.persist();
  }

  // ───────────── submit ─────────────
  async submit(auto = false): Promise<void> {
    if (this.st.phase !== 'running' || !this.pack) return;
    this.set({ phase: 'submitting', error: null });
    const answers = { ...this.answers };
    await this.heartbeat().catch(() => undefined);   // best effort: get the last signals to the invigilator
    if ((this.st.phase as Phase) !== 'submitting') return; // the heartbeat learned it was already handed in
    const payload = { exam_session_id: this.pack.sessionId, answers, auto: auto || undefined };
    try {
      await this.p.api.submit(payload);
      await this.finish(auto, true);
    } catch (e: any) {
      if (isNetworkError(e) || auto) {
        // no network (or the clock ran out): keep the paper safe here and hand in as soon as the network returns
        await this.p.outbox.queue('exam_submit', payload);
        await this.finish(auto, false);
      } else {
        this.set({ phase: 'running', error: `Could not hand in: ${String(e?.message ?? e)}. Your answers are safe on this device — try again.` });
      }
    }
  }

  private async finish(auto: boolean, confirmed: boolean, remote = false): Promise<void> {
    const pack = this.pack!;
    const answers = { ...this.answers };
    const receipt: Receipt = {
      examSessionId: pack.sessionId, examId: this.examId, title: pack.title, answered: this.answered(), total: pack.order.length,
      answersHash: await sha256Hex(canonicalJson(answers)), submittedAtMs: this.p.clock.nowMs(), auto, confirmed, practice: this.st.practice,
    };
    this.unlock?.(); this.unlock = null;
    this.set({ phase: 'submitted', receipt, saveState: 'saved', paused: false, remainingMs: 0 });
    await this.settle(); // any snapshot write still in flight finishes before we delete it
    await this.p.kv.set(keys.receipt(this.examId), receipt);
    for (const k of [keys.snap(this.examId), keys.pack(this.examId), keys.key(pack.sessionId)]) await this.p.kv.remove(k);
    this.key = null; this.pack = { ...pack, sealed: {} };
    await this.safeExit();
    void remote;
  }
  private async safeExit() { try { await this.p.lock.exit({ submitted: true }); } catch { /* the lock also lets go on its own when the app closes */ } }

  /** After a hand-in that was queued offline: try to deliver it. Returns true when the school has it. */
  async syncPending(): Promise<boolean> {
    const rc = this.st.receipt ?? (await this.p.kv.get<Receipt>(keys.receipt(this.examId))) ?? null;
    if (!rc || rc.confirmed) return true;
    const r = await this.p.outbox.flush();
    if (r.left > 0) return false;
    const done = { ...rc, confirmed: true };
    await this.p.kv.set(keys.receipt(this.examId), done);
    this.set({ receipt: done });
    return true;
  }

  /** Staff-code unlock without handing in (device problem). Native checks the code. */
  async staffExit(code: string) { return this.p.lock.exit({ code }); }

  // ───────────── persistence ─────────────
  private persist(): Promise<void> {
    return this.serial(async () => {
      if (!this.pack || !['running', 'submitting'].includes(this.st.phase)) return;
      const skew = this.p.clock.nowMs();
      const snap: Snapshot = {
        v: 1, examId: this.examId, sessionId: this.pack.sessionId, phase: 'running', deadlineMs: this.deadlineMs, answers: this.answers, dirty: this.dirty, flagged: this.st.flagged,
        events: this.events, anchor: { serverMs: skew, wallMs: this.p.src.wall() }, practice: this.st.practice, extraMinutes: this.st.extraMinutes, timings: this.timings, identity: this.st.identity, policy: this.policy,
      };
      await this.p.kv.set(keys.snap(this.examId), snap);
    });
  }
}

function item(id: PrecheckItem['id'], label: string, ok: boolean, required: boolean, detail: string): PrecheckItem { return { id, label, ok, required, detail }; }

/** The saved receipt for an exam, if this device handed one in (the page shows it after a restart). */
export async function loadReceipt(kv: KV, examId: string): Promise<Receipt | null> { return (await kv.get<Receipt>(keys.receipt(examId))) ?? null; }
export function receiptLines(r: Receipt): string[] {
  const when = new Date(r.submittedAtMs).toLocaleString();
  return [
    `${r.title}`,
    `Handed in: ${when}${r.auto ? ' (time ran out)' : ''}`,
    `Answered: ${r.answered} of ${r.total}`,
    `Receipt code: ${r.answersHash.slice(0, 12).toUpperCase()}`,
    r.confirmed ? 'The school has your paper.' : 'Your paper is saved on this device and will be sent as soon as the network is back. Keep this screen or tablet safe.',
    ...(r.practice ? ['Practice mode (browser): this sitting was not locked.'] : []),
  ];
}
