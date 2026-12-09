// BeatRunner — the live Teacher ID. Plays a Blueprint beat by beat on the existing LessonPlayer/BoardEngine:
//   fetch (prefetching the next two beats while this one plays) → draw + speak → think time → check → next.
// Pure TypeScript (no React, no DOM): the kiosk, the tests and the offline drill all drive the same class.
//
// Fallback chain for every beat:  AI beat from api.nextBeat  →  the blueprint seed's pre-built beat  →  a safe "let us think" beat.
// A beat has a 6 s fetch budget at its start; offline (or with the pack forced) the runner never calls the network.
import { BoardEngine } from '../board/engine';
import { LessonPlayer, resolveVariant, speechDurationMs } from '../board/player';
import {
  words, type Question, type LessonScript, type Segment, type SpeakHandle, type SpeakOptions, type TTSProvider,
} from '../shared/types';
import type {
  Beat, BeatSeed, Blueprint, CheckResult, LayoutState, Move, NextBeatRequest, NextBeatResponse, TeacherPersona, Lang,
} from '../shared/teaching/types';
import type { AnswerRequest, AnswerResponse, BeatLogEntry } from './deps';
import { extractCards, type BeatCard } from './helpers';

export const FETCH_BUDGET_MS = 6000;
export const PACE_MIN = 0.6, PACE_MAX = 1.3, PACE_STEP = 0.1;
export type RunnerStatus = 'idle' | 'starting' | 'thinking' | 'playing' | 'check' | 'think' | 'paused' | 'finished' | 'stopped';
export type BeatSource = 'ai' | 'seed' | 'template' | 'answer';

export interface Slot {
  beat: Beat; source: BeatSource;
  /** The seed this beat was produced for (answer beats carry the seed that was current). */
  seedIndex: number;
  /** Where the plan goes after this beat (seed index of the next beat to request). */
  nextSeed: number;
  fetchMs: number; cost: number; provider?: string; fallbackReason?: string;
  /** Answer beats do not move the lesson plan. */
  seedless: boolean;
}
export interface RunnerState {
  status: RunnerStatus; paused: boolean;
  /** Number of beats started so far (the current beat is `beatCount - 1`). */
  beatCount: number; seedIndex: number; seedTotal: number;
  beatId: string | null; move: Move | null; lang: Lang; pace: number;
  /** True while the lesson is being taught from the blueprint's pre-built beats (no network). */
  offline: boolean; fetching: boolean; ready: number;
  lastCheck: CheckResult | null; lostCount: number;
  think: { left: number; total: number; kind: 'think' | 'answer' } | null;
  cost_inr: number; fallbacks: number; lastSource: BeatSource | null;
}
export interface BeatStart { beat: Beat; index: number; slot: Slot; cards: BeatCard[] }
export interface RunnerEvents {
  state: (s: RunnerState) => void;
  'beat-start': (b: BeatStart) => void;
  'beat-end': (b: { beat: Beat; index: number }) => void;
  /** The beat carries a check question: open a poll, then call `submitCheck(result | null)`. */
  check: (c: { beat: Beat; question: Question }) => void;
  callon: (c: { beat: Beat; callOn: NonNullable<Beat['callOn']> }) => void;
  fallback: (f: { reason: string; source: BeatSource; seedIndex: number }) => void;
  mouth: (open: number) => void;
  warning: (message: string) => void;
  finished: () => void;
}

export interface RunnerApi {
  nextBeat(req: NextBeatRequest): Promise<NextBeatResponse>;
  answerAndDraw?(req: AnswerRequest): Promise<AnswerResponse>;
}
export interface RunnerOptions {
  blueprint: Blueprint; blueprintId?: string; orgId: string; sectionId: string; persona: TeacherPersona;
  api: RunnerApi; tts: TTSProvider;
  /** Layout engine (board/layout). Missing or throwing → the beat is spoken without drawing. */
  newLayoutState?: () => LayoutState;
  beatToSegment?: (beat: Beat, state: LayoutState) => { segment: Segment; state: LayoutState };
  engine?: BoardEngine;
  lang?: Lang; pace?: number;
  fetchBudgetMs?: number; prefetch?: number; historyLen?: number;
  /** Silent think time default for ask_class / cold_call beats that do not say. */
  defaultThinkSec?: number; coldCallWaitSec?: number; checkTimeoutMs?: number;
  /** Return false to teach from the blueprint only. Default: navigator.onLine. */
  online?: () => boolean;
  /** Never call the network (the offline pack is being used on purpose). */
  offlineOnly?: boolean;
  /** Warm the voice cache for a beat that is waiting its turn. */
  prefetchSpeech?: (text: string, lang: Lang) => void;
  log?: (e: BeatLogEntry) => void;
  /** Words per minute of the silent fallback clock when the voice has to be guessed (guard timer). */
  guardWpm?: number;
}

const clampPace = (p: number) => Math.max(PACE_MIN, Math.min(PACE_MAX, Math.round(p * 100) / 100));
const EMPTY_LAYOUT: LayoutState = { page: 0, used: [], cursorY: 0, split: false };

/** The last-resort beat: the class is never left staring at a frozen board. */
export function templateBeat(bp: Pick<Blueprint, 'topic'>, n: number): Beat {
  return {
    id: `tpl-${n}`, move: 'transition',
    narration: 'Let us think about this together for a moment. Look at the board, take a slow breath, and tell the child next to you what we have learnt so far.',
    ops: [{ at: 0, op: { op: 'callout', text: 'Let us think about this together', tone: 'tip' } }],
    thinkSec: 5, note: `Safe template beat (topic: ${bp.topic}).`,
  };
}
export function recapBeat(bp: Blueprint, n: number): Beat {
  const points = bp.recap.length ? bp.recap : bp.goals;
  return {
    id: `recap-${n}`, move: 'recap', narration: `Let us finish by remembering what we learnt today. ${points.slice(0, 4).join('. ')}.`,
    ops: [{ at: 0, op: { op: 'recap', points: points.slice(0, 6) } }], thinkSec: 0,
  };
}

/** Wraps the voice so a stuck engine can never hold the lesson: the line is cut off after ~2.5x its natural length. */
export function guardedTTS(inner: TTSProvider, wpm = 120): TTSProvider {
  return {
    name: inner.name,
    speak(text: string, opts: SpeakOptions): SpeakHandle {
      const rate = opts.rate && opts.rate > 0 ? opts.rate : 1;
      const budget = speechDurationMs(text, wpm, rate) * 2.5 + 8000;
      let handle: SpeakHandle;
      try { handle = inner.speak(text, opts); } catch (e) { console.warn('BeatRunner: the voice could not start', e); return { done: Promise.resolve(), cancel() {}, pause() {}, resume() {} }; }
      let timer: ReturnType<typeof setTimeout> | null = null, startedAt = Date.now(), left = budget, off = false;
      const arm = () => { timer = setTimeout(() => { timer = null; try { handle.cancel(); } catch { /* ignore */ } }, left); startedAt = Date.now(); };
      const disarm = () => { if (timer) { clearTimeout(timer); timer = null; } };
      arm();
      void handle.done.then(() => { off = true; disarm(); }, () => { off = true; disarm(); });
      return {
        done: handle.done,
        cancel() { off = true; disarm(); handle.cancel(); },
        pause() { if (!off && timer) { left = Math.max(1000, left - (Date.now() - startedAt)); disarm(); } handle.pause(); },
        resume() { if (!off && !timer) arm(); handle.resume(); },
      };
    },
  };
}

interface Inflight { epoch: number; seedIndex: number; promise: Promise<void> }
type Listeners = { [K in keyof RunnerEvents]: Set<RunnerEvents[K]> };

export class BeatRunner {
  readonly engine: BoardEngine;
  readonly blueprint: Blueprint;
  /** The growing lesson the LessonPlayer plays (one segment per beat). BoardStage needs `questions`. */
  readonly script: LessonScript;
  readonly questions: Record<string, Question> = {};

  private readonly o: Required<Pick<RunnerOptions, 'fetchBudgetMs' | 'prefetch' | 'historyLen' | 'defaultThinkSec' | 'coldCallWaitSec' | 'checkTimeoutMs'>> & RunnerOptions;
  private player: LessonPlayer | null = null;
  private layout: LayoutState;
  private listeners: Listeners = { state: new Set(), 'beat-start': new Set(), 'beat-end': new Set(), check: new Set(), callon: new Set(), fallback: new Set(), mouth: new Set(), warning: new Set(), finished: new Set() };

  // plan
  private ready: Slot[] = [];
  private inflight: Inflight | null = null;
  private planSeed = 0;
  private lastSeedIndex = 0;
  private epoch = 0;
  private templateStreak = 0;
  private templateN = 0;
  private intent: 'reexplain' | null = null;
  private lastCheck: CheckResult | null = null;
  private checkSent = true;
  private lostCount = 0;
  private lostAtInvalidate = 0;
  private remediationRun = 0;

  // what is on the board
  private current: Slot | null = null;
  private currentIdx = -1;
  private played: { move: Move; id: string; narration: string }[] = [];
  private beatCount = 0;
  private endedFlag = false;    // the player sits at the end of the current beat, paused (seamless next beat possible)
  private skipCheckOnce = false;
  private restartOnResume = false;
  private segCounter = 0;

  // control
  private token = 0;
  private status: RunnerStatus = 'idle';
  private paused = false;
  private stopped = false;
  private disposed = false;
  private started = false;
  private lang: Lang;
  private pace: number;
  private think: RunnerState['think'] = null;
  private cost = 0;
  private fallbacks = 0;
  private lastSource: BeatSource | null = null;
  private wake: (() => void) | null = null;
  private resumeWake: (() => void) | null = null;
  private checkWake: ((r: CheckResult | null) => void) | null = null;
  private timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(opts: RunnerOptions) {
    this.o = { fetchBudgetMs: FETCH_BUDGET_MS, prefetch: 2, historyLen: 6, defaultThinkSec: 5, coldCallWaitSec: 15, checkTimeoutMs: 90_000, ...opts };
    this.blueprint = opts.blueprint;
    this.engine = opts.engine ?? new BoardEngine();
    this.lang = opts.lang ?? 'en';
    this.pace = clampPace(opts.pace ?? Math.min(1, Math.max(0.8, (opts.persona.paceWpm || 130) / 130)));
    this.script = {
      v: 1, title: opts.blueprint.topic, board: opts.blueprint.board, grade: opts.blueprint.grade, subject: opts.blueprint.subject, language: 'en',
      skills: [], segments: [], questions: this.questions, recap: { points: opts.blueprint.recap },
    };
    try { this.layout = (opts.newLayoutState ?? (() => EMPTY_LAYOUT))(); } catch { this.layout = EMPTY_LAYOUT; }
  }

  // ───────────────────────── public API ─────────────────────────
  on<K extends keyof RunnerEvents>(ev: K, fn: RunnerEvents[K]): () => void {
    (this.listeners[ev] as Set<RunnerEvents[K]>).add(fn);
    return () => { (this.listeners[ev] as Set<RunnerEvents[K]>).delete(fn); };
  }
  getState(): RunnerState {
    return {
      status: this.status, paused: this.paused, beatCount: this.beatCount, seedIndex: this.current ? this.current.seedIndex : this.planSeed,
      seedTotal: this.blueprint.seeds.length, beatId: this.current?.beat.id ?? null, move: this.current?.beat.move ?? null, lang: this.lang, pace: this.pace,
      offline: this.isOffline(), fetching: !!this.inflight, ready: this.ready.length, lastCheck: this.lastCheck, lostCount: this.lostCount,
      think: this.think, cost_inr: Math.round(this.cost * 100) / 100, fallbacks: this.fallbacks, lastSource: this.lastSource,
    };
  }
  /** The beat on the board (or null before the first one). */
  get currentBeat(): Beat | null { return this.current?.beat ?? null; }
  get history(): { move: Move; id: string; narration: string }[] { return this.played.slice(-this.o.historyLen); }
  get lessonPlayer(): LessonPlayer | null { return this.player; }

  /** Starts the lesson: fetches the first beat (6 s budget) and plays it. Safe to call once. */
  async start(): Promise<void> {
    if (this.started || this.disposed) return;
    this.started = true;
    this.setStatus('starting');
    const token = ++this.token;
    this.pump();
    await this.proceed(token);
  }

  pause(): void {
    if (this.disposed || this.paused) return;
    this.paused = true;
    if (this.player && !this.endedFlag && this.status === 'playing') this.player.pause();
    this.setStatus(this.status === 'finished' || this.status === 'stopped' ? this.status : 'paused');
  }
  resume(): void {
    if (this.disposed) return;
    const was = this.paused || this.stopped;
    this.paused = false; this.stopped = false;
    if (!was) return;
    if (this.restartOnResume) {
      this.restartOnResume = false;
      const t = ++this.token;
      this.setStatus('thinking');
      void this.proceed(t);
      return;
    }
    if (this.player && this.current && !this.endedFlag && this.started) {
      this.setStatus('playing');
      this.player.play();
    } else {
      this.setStatus(this.think ? 'think' : this.checkWake ? 'check' : this.current ? 'thinking' : 'starting');
    }
    const r = this.resumeWake; this.resumeWake = null; r?.();
  }
  /** Emergency: stop teaching at once (the facilitator takes over). `resume()` brings the teacher back. */
  stop(): void {
    if (this.disposed) return;
    this.restartOnResume = this.endedFlag || !this.current;
    this.token++; this.clearWaits(); this.think = null;
    this.stopped = true; this.paused = true;
    this.player?.pause();
    this.setStatus('stopped');
  }

  /** Plays the current beat again from its first word. */
  repeat(): void {
    if (this.disposed || !this.player || !this.current) return;
    this.cancelFlow();
    this.skipCheckOnce = true; this.endedFlag = false; this.paused = false; this.stopped = false;
    this.playIndex(this.currentIdx, true);
    this.setStatus('playing');
  }
  /** Moves on to the next beat now (cuts the rest of this one). */
  skip(): void {
    if (this.disposed || !this.started || this.status === 'finished') return;
    const token = this.cancelFlow();
    this.paused = false; this.stopped = false;
    void this.proceed(token, true);
  }
  /** "Explain another way": discards the beats waiting in line and asks the teacher for a fresh explanation of the same idea. */
  explainAnotherWay(): void {
    if (this.disposed || !this.started) return;
    const token = this.cancelFlow();
    this.paused = false; this.stopped = false;
    this.intent = 'reexplain';
    this.invalidate(true, 0, false);
    this.planSeed = this.lastSeedIndex;
    void this.proceed(token, true);
  }
  /** Jumps to the recap seed (or the blueprint's own recap if the plan has none left). */
  skipToRecap(): void {
    if (this.disposed || !this.started) return;
    const token = this.cancelFlow();
    this.paused = false; this.stopped = false;
    this.invalidate(true, 0, false);
    const seeds = this.blueprint.seeds;
    let at = -1;
    for (let i = Math.max(this.lastSeedIndex + 1, 0); i < seeds.length; i++) if (seeds[i].move === 'recap' || seeds[i].move === 'summarise') { at = i; break; }
    if (at >= 0) this.planSeed = at;
    else {
      const beat = recapBeat(this.blueprint, ++this.templateN);
      this.ready.unshift({ beat, source: 'template', seedIndex: this.lastSeedIndex, nextSeed: seeds.length, fetchMs: 0, cost: 0, seedless: false });
      this.planSeed = seeds.length;
    }
    void this.proceed(token, true);
  }
  setPace(pace: number): void { this.pace = clampPace(pace); this.player?.setPace(this.pace); this.emitState(); }
  slower(): number { this.setPace(this.pace - PACE_STEP); return this.pace; }
  faster(): number { this.setPace(this.pace + PACE_STEP); return this.pace; }

  /** Language switch, between and inside beats. Beats waiting in line that lack a translation are refetched. */
  setLang(lang: Lang): void {
    if (this.disposed || lang === this.lang) return;
    this.lang = lang;
    const i = this.ready.findIndex((s) => !s.seedless && lang !== 'en' && !s.beat.translations?.[lang]);
    if (i >= 0) { this.invalidate(false, i); }
    if (this.player && this.current && !this.endedFlag && this.started && this.status !== 'finished') {
      const seg = this.script.segments[this.currentIdx];
      if (lang === 'en' || seg?.translations?.[lang]) { this.player.explainIn(lang); if (!this.paused && !this.player.state.playing) this.player.play(); }
    }
    this.emitState();
  }

  /** The class result of the last check question (null = the check was skipped / nobody answered). Resumes the lesson. */
  submitCheck(result: CheckResult | null): void {
    if (result) {
      this.lastCheck = result; this.checkSent = false;
      this.invalidate(false);                       // beats written before the result do not know about it
    }
    const w = this.checkWake; this.checkWake = null; w?.(result);
  }
  /** Facilitator decided to move on without waiting for a result. */
  skipWait(): void { const w = this.wake; this.wake = null; w?.(); const c = this.checkWake; this.checkWake = null; c?.(null); }
  setLostCount(n: number): void {
    const v = Math.max(0, Math.floor(n));
    if (v === this.lostCount) return;
    this.lostCount = v;
    if (v >= this.lostAtInvalidate + 2) { this.lostAtInvalidate = v; this.invalidate(false); }
    this.emitState();
  }

  /**
   * A child's question: asks the teacher brain to answer it aloud and draw it. The answer beat plays at the next beat boundary
   * (a wait for think time or the next beat is cut short) and does not move the lesson plan. Resolves false if there is no answer.
   */
  async answerQuestion(text: string, opts: { student_id?: string; lang?: Lang } = {}): Promise<boolean> {
    const fn = this.o.api.answerAndDraw;
    if (!fn || !text.trim() || this.disposed || this.isOffline()) return false;
    const started = Date.now();
    const lang = opts.lang ?? this.lang;
    let res: AnswerResponse;
    try {
      res = await withTimeout(fn.call(this.o.api, {
        org_id: this.o.orgId, section_id: this.o.sectionId, blueprint_id: this.o.blueprintId, ...(this.o.blueprintId ? {} : { blueprint: this.blueprint }),
        question: text.trim().slice(0, 400), lang, persona: this.o.persona, history: this.history, student_id: opts.student_id,
      }), 12_000);
    } catch (e) { this.warn(`answerAndDraw failed: ${errText(e)}`); return false; }
    const beat = normalizeBeat(res?.beat, 'answer', 'answer', this.templateN++);
    if (!beat) return false;
    beat.move = 'answer';
    const slot: Slot = { beat, source: 'answer', seedIndex: this.lastSeedIndex, nextSeed: this.planSeed, fetchMs: Date.now() - started, cost: res.cost_inr ?? 0, provider: res.provider, seedless: true };
    const at = this.ready.findIndex((s) => !s.seedless);
    this.ready.splice(at < 0 ? this.ready.length : at, 0, slot);
    this.o.prefetchSpeech?.(beat.narration, lang);
    this.log(slot);
    this.cost += slot.cost;
    const w = this.wake; this.wake = null; w?.();
    this.emitState();
    return true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.token++; this.epoch++;
    this.clearWaits();
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.player?.dispose();
    for (const set of Object.values(this.listeners)) (set as Set<unknown>).clear();
  }

  // ───────────────────────── flow ─────────────────────────
  private isOffline(): boolean {
    if (this.o.offlineOnly) return true;
    if (this.o.online) { try { return !this.o.online(); } catch { return false; } }
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }
  private emit<K extends keyof RunnerEvents>(ev: K, ...args: Parameters<RunnerEvents[K]>): void {
    for (const fn of [...this.listeners[ev]]) {
      try { (fn as (...a: Parameters<RunnerEvents[K]>) => void)(...args); } catch (e) { console.error(`BeatRunner: a "${ev}" listener failed`, e); }
    }
  }
  private emitState(): void { this.emit('state', this.getState()); }
  private setStatus(s: RunnerStatus): void { this.status = s; this.emitState(); }
  private warn(m: string): void { this.emit('warning', m); }

  /** Starts a new flow: whatever was waiting (think time, check, fetch) is abandoned. */
  private cancelFlow(): number {
    this.token++;
    this.clearWaits();
    this.think = null;
    return this.token;
  }
  private clearWaits(): void {
    const w = this.wake; this.wake = null; w?.();
    const r = this.resumeWake; this.resumeWake = null; r?.();
    const c = this.checkWake; this.checkWake = null; c?.(null);
  }

  /** Gets the next beat (waiting up to the budget) and plays it. */
  private async proceed(token: number, force = false): Promise<void> {
    if (token !== this.token || this.disposed) return;
    const next = await this.getNext(token);
    if (token !== this.token || this.disposed) return;
    if (next === 'end') { this.finish(); return; }
    if (next === 'cancelled') return;
    if (this.paused) { await this.untilResumed(token); if (token !== this.token || this.disposed) return; }
    this.beginBeat(next, force);
  }
  private finish(): void {
    this.think = null; this.setStatus('finished');
    this.emit('finished');
  }
  private untilResumed(token: number): Promise<void> {
    return new Promise((resolve) => { if (!this.paused || token !== this.token) { resolve(); return; } this.resumeWake = resolve; });
  }
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const t = setTimeout(() => { this.timers.delete(t); resolve(); }, ms);
      this.timers.add(t);
    });
  }

  private beginBeat(slot: Slot, force: boolean): void {
    const seg = this.makeSegment(slot.beat);
    this.script.segments.push(seg);
    const idx = this.script.segments.length - 1;
    this.current = slot; this.currentIdx = idx;
    if (!slot.seedless) { this.lastSeedIndex = slot.seedIndex; }
    this.lastSource = slot.source;
    this.beatCount++;
    this.played.push({ move: slot.beat.move, id: slot.beat.id, narration: slot.beat.narration.slice(0, 240) });
    if (this.played.length > 40) this.played.splice(0, this.played.length - 40);
    this.think = null;
    const seamless = !force && this.endedFlag && !!this.player && this.player.state.seg === idx - 1;
    this.endedFlag = false;
    if (!this.player) this.createPlayer();
    this.setStatus(this.paused ? 'paused' : 'playing');
    this.emit('beat-start', { beat: slot.beat, index: this.beatCount - 1, slot, cards: extractCards(slot.beat) });
    if (slot.beat.callOn) this.emit('callon', { beat: slot.beat, callOn: slot.beat.callOn });
    this.log(slot);
    this.pump();
    if (seamless && this.lang === 'en') this.player!.play();
    else this.playIndex(idx, false);
  }
  /** Goes to a beat of the lesson and plays it in the current language (rebuilds the board up to that beat). */
  private playIndex(idx: number, _repeat: boolean): void {
    const p = this.player; if (!p) return;
    const seg = this.script.segments[idx];
    const variant = this.lang !== 'en' && seg?.translations?.[this.lang]?.trim() ? this.lang : 'main';
    p.goto(idx, variant);
    if (!this.paused) p.play();
  }
  private createPlayer(): void {
    const tts = guardedTTS(this.o.tts, this.o.guardWpm);
    const p = new LessonPlayer(this.script, { tts, pace: this.pace, engine: this.engine });
    this.player = p;
    p.on('mouth', (open) => this.emit('mouth', open));
    p.on('segment-end', () => this.onBeatEnd(p));
  }

  private onBeatEnd(p: LessonPlayer): void {
    if (p !== this.player || !this.current) return;
    p.pause();                       // we, not the player, decide when the next beat starts
    this.endedFlag = true;
    const slot = this.current;
    const token = this.token;
    this.emit('beat-end', { beat: slot.beat, index: this.beatCount - 1 });
    void this.afterBeat(slot, token);
  }
  private async afterBeat(slot: Slot, token: number): Promise<void> {
    const beat = slot.beat;
    const skipCheck = this.skipCheckOnce; this.skipCheckOnce = false;
    // 1. silent thinking time (and a window for the named child to answer)
    let think = beat.thinkSec ?? 0;
    if (beat.thinkSec === undefined && (beat.move === 'ask_class' || beat.move === 'cold_call' || beat.move === 'pair_task')) think = this.o.defaultThinkSec;
    if (think > 0 && !skipCheck) { await this.countdown(think, 'think', token); if (token !== this.token) return; }
    if (beat.move === 'cold_call' && beat.callOn && !skipCheck) { await this.countdown(this.o.coldCallWaitSec, 'answer', token); if (token !== this.token) return; }
    // 2. the check question: the host opens a poll and tells us the result
    if (beat.question && !skipCheck) {
      this.setStatus('check');
      const result = new Promise<CheckResult | null>((resolve) => {
        this.checkWake = resolve;
        const t = setTimeout(() => { this.timers.delete(t); if (this.checkWake === resolve) { this.checkWake = null; resolve(null); } }, this.o.checkTimeoutMs);
        this.timers.add(t);
      });
      this.questions[beat.question.id] = beat.question;
      this.emit('check', { beat, question: beat.question });
      await result;
      if (token !== this.token) return;
      if (this.paused) { await this.untilResumed(token); if (token !== this.token) return; }
    }
    await this.proceed(token);
  }

  /** Counts down `sec` seconds (frozen while paused); `skipWait()` ends it early. */
  private async countdown(sec: number, kind: 'think' | 'answer', token: number): Promise<void> {
    let left = Math.max(0, Math.round(sec));
    this.think = { left, total: left, kind };
    this.setStatus(this.paused ? 'paused' : 'think');
    let woke = false;
    const wakeP = new Promise<void>((r) => { this.wake = () => { woke = true; r(); }; });
    while (left > 0 && !woke && token === this.token && !this.disposed) {
      await Promise.race([this.sleep(1000), wakeP]);
      if (woke || token !== this.token) break;
      if (this.paused) continue;
      left -= 1;
      this.think = { left, total: this.think?.total ?? left, kind };
      this.emitState();
    }
    this.wake = null;
    if (token === this.token) { this.think = null; if (!this.paused) this.setStatus('thinking'); }
  }

  // ───────────────────────── the pipeline of beats ─────────────────────────
  /** Next beat to play: one that is already prepared, else wait for the request in flight, else the fallback after the budget. */
  private async getNext(token: number): Promise<Slot | 'end' | 'cancelled'> {
    const deadline = Date.now() + this.o.fetchBudgetMs;
    for (let guard = 0; guard < 8; guard++) {
      if (token !== this.token || this.disposed) return 'cancelled';
      if (this.ready.length) return this.ready.shift()!;
      this.pump();
      if (!this.inflight) {
        if (this.planSeed >= this.blueprint.seeds.length) return 'end';
        continue;
      }
      if (this.status !== 'paused') this.setStatus('thinking');
      this.emitState();
      const inf = this.inflight;
      const wakeP = new Promise<'wake'>((r) => { this.wake = () => r('wake'); });
      const timer = this.sleep(Math.max(0, deadline - Date.now())).then(() => 'timeout' as const);
      const r = await Promise.race([inf.promise.then(() => 'ready' as const), timer, wakeP]);
      this.wake = null;
      if (token !== this.token || this.disposed) return 'cancelled';
      if (r === 'timeout' && this.inflight === inf && !this.ready.length) {
        this.epoch++; this.inflight = null;                       // a late answer is discarded
        const slot = this.fallbackSlot(inf.seedIndex, 'timeout');
        if (!slot) return 'end';
        this.planSeed = slot.nextSeed; this.cost += slot.cost; this.fallbacks++;
        this.emit('fallback', { reason: 'timeout', source: slot.source, seedIndex: inf.seedIndex });
        return slot;
      }
    }
    return 'cancelled';
  }

  /** Keeps up to `prefetch` beats prepared ahead of the one playing. One request at a time (each needs the previous beat's seedAdvance). */
  private pump(): void {
    if (this.disposed || this.inflight || this.stopped) return;
    if (this.ready.length >= this.o.prefetch) return;
    if (this.planSeed >= this.blueprint.seeds.length) return;
    const epoch = this.epoch, seedIndex = this.planSeed;
    const promise = this.fetchSlot(seedIndex).then((slot) => {
      if (epoch !== this.epoch || this.disposed) return;
      this.inflight = null;
      if (!slot) return;
      this.ready.push(slot);
      this.planSeed = slot.nextSeed;
      this.cost += slot.cost;
      if (slot.fallbackReason) { this.fallbacks++; this.emit('fallback', { reason: slot.fallbackReason, source: slot.source, seedIndex }); }
      this.o.prefetchSpeech?.(slot.beat.narration, this.lang);
      this.emitState();
      this.pump();
    });
    this.inflight = { epoch, seedIndex, promise };
  }

  private async fetchSlot(seedIndex: number): Promise<Slot | null> {
    const seed = this.blueprint.seeds[seedIndex];
    if (!seed) return null;
    if (this.isOffline()) return this.fallbackSlot(seedIndex, 'offline', true);
    const t0 = Date.now();
    const intent = this.intent; this.intent = null;
    const sendCheck = !this.checkSent && this.lastCheck ? this.lastCheck : null;
    if (sendCheck) this.checkSent = true;
    const req: NextBeatRequest & { intent?: 'reexplain' } = {
      org_id: this.o.orgId, section_id: this.o.sectionId, ...(this.o.blueprintId ? { blueprint_id: this.o.blueprintId } : { blueprint: this.blueprint }),
      seedIndex, history: [...this.played, ...this.ready.map((s) => ({ move: s.beat.move, id: s.beat.id, narration: s.beat.narration.slice(0, 240) }))].slice(-this.o.historyLen),
      lastCheck: sendCheck, lostCount: intent ? Math.max(1, this.lostCount) : this.lostCount, lang: this.lang, persona: this.o.persona, wantCallOn: true,
      ...(intent ? { intent } : {}),
    };
    let res: NextBeatResponse;
    try { res = await this.o.api.nextBeat(req); }
    catch (e) { return this.fallbackSlot(seedIndex, `error: ${errText(e)}`) ; }
    const beat = normalizeBeat(res?.beat, seed.id, seed.move, this.templateN++);
    if (!beat) return this.fallbackSlot(seedIndex, 'empty beat');
    this.templateStreak = 0;
    const advance = Number.isFinite(res.seedAdvance) ? Math.trunc(res.seedAdvance) : 0;
    let nextSeed = Math.max(0, seedIndex + 1 + advance);
    // a teacher that keeps rewinding must not trap the class
    if (advance < 0) { this.remediationRun++; if (this.remediationRun > 3) nextSeed = seedIndex + 1; } else this.remediationRun = 0;
    return {
      beat, source: res.fallback ? 'seed' : 'ai', seedIndex, nextSeed, fetchMs: Date.now() - t0, cost: Number(res.cost_inr) || 0, provider: res.provider,
      seedless: false, ...(res.fallback ? { fallbackReason: res.fallback_reason || 'server fallback' } : {}),
    };
  }

  /** The blueprint's pre-built beat for this seed, else the safe "let us think" beat. */
  private fallbackSlot(seedIndex: number, reason: string, quiet = false): Slot | null {
    const seed: BeatSeed | undefined = this.blueprint.seeds[seedIndex];
    if (!seed) return null;
    if (seed.beat) {
      this.templateStreak = 0;
      const beat = normalizeBeat(structuredClone(seed.beat), seed.id, seed.move, this.templateN++);
      if (beat) return { beat, source: 'seed', seedIndex, nextSeed: seedIndex + 1, fetchMs: 0, cost: 0, seedless: false, ...(quiet ? {} : { fallbackReason: reason }) };
    }
    this.templateStreak++;
    const beat = templateBeat(this.blueprint, ++this.templateN);
    return { beat, source: 'template', seedIndex, nextSeed: this.templateStreak >= 2 ? seedIndex + 1 : seedIndex, fetchMs: 0, cost: 0, seedless: false, fallbackReason: reason };
  }

  /** Drops beats that were written without knowing what just happened (answer beats stay). `from` = first index that may be dropped. */
  private invalidate(all: boolean, from = 0, pump = true): void {
    this.epoch++; this.inflight = null;
    const firstDropped = this.ready.findIndex((s, i) => i >= from && !s.seedless && (all || s.source !== 'seed'));
    if (firstDropped >= 0) {
      this.planSeed = this.ready[firstDropped].seedIndex;
      this.ready = this.ready.filter((s, i) => i < firstDropped || s.seedless);
    }
    if (pump) this.pump();
  }

  private makeSegment(beat: Beat): Segment {
    let seg: Segment | null = null;
    const conv = this.o.beatToSegment;
    if (conv) {
      try { const r = conv(beat, this.layout); seg = r.segment; this.layout = r.state; }
      catch (e) { this.warn(`The board layout failed for beat ${beat.id}; speaking without drawing (${errText(e)})`); }
    }
    if (!seg) seg = plainSegment(beat);
    const id = `${beat.id}#${++this.segCounter}`;
    const out: Segment = { ...seg, id, question: undefined };
    if (beat.translations && !out.translations) out.translations = beat.translations;
    if (beat.question) this.questions[beat.question.id] = beat.question;
    return out;
  }
  private log(slot: Slot): void {
    try {
      this.o.log?.({
        org_id: this.o.orgId, section_id: this.o.sectionId, blueprint_id: this.o.blueprintId, beat_id: slot.beat.id, move: slot.beat.move, seed_index: slot.seedIndex,
        source: slot.source, fetch_ms: slot.fetchMs, fallback: !!slot.fallbackReason, fallback_reason: slot.fallbackReason, cost_inr: slot.cost, provider: slot.provider, lang: this.lang,
      });
    } catch { /* logging never stops a lesson */ }
  }
}

// ───────────────────────── helpers ─────────────────────────
const errText = (e: unknown) => String((e as { message?: string })?.message ?? e).slice(0, 160);
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timed out')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}
/** A segment with narration only (no drawing): used when the layout engine is missing or fails. */
export function plainSegment(beat: Beat): Segment {
  return { id: beat.id, kind: beat.move === 'recap' || beat.move === 'summarise' ? 'recap' : beat.move === 'hook' ? 'hook' : 'step', title: beat.move, narration: beat.narration, commands: [], translations: beat.translations };
}
/** Makes an AI / stored beat safe to play. Returns null if it has nothing to say. */
export function normalizeBeat(b: Beat | null | undefined, fallbackId: string, fallbackMove: Move, n: number): Beat | null {
  if (!b || typeof b !== 'object' || typeof b.narration !== 'string' || !words(b.narration).length) return null;
  return {
    ...b, id: typeof b.id === 'string' && b.id ? b.id : `${fallbackId}-${n}`, move: b.move ?? fallbackMove,
    narration: b.narration.trim(), ops: Array.isArray(b.ops) ? b.ops : [],
  };
}
export { resolveVariant };
