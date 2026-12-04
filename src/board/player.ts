// LessonPlayer: speaks a lesson script segment by segment and fires each board command on the narrated word
// it is pinned to. Pure TypeScript (no DOM, no React). Also exports clockTTS, a silent timer-driven word clock.
import { words, type BoardCommandInput, type LessonScript, type Segment, type SpeakHandle, type SpeakOptions, type TTSProvider, type TimedCommand } from '../shared/types';
import { BoardEngine } from './engine';

export type Variant = 'main' | 'alt0' | 'alt1' | 'hi' | 'te';
export interface PlayerState { seg: number; segId: string; variant: Variant; word: number; playing: boolean; waiting: boolean; pace: number; finished: boolean }

/** Pause between two segments (ms at pace 1). */
export const SEGMENT_BEAT_MS = 500;
const MIN_PACE = 0.6, MAX_PACE = 1.4;
const clampPace = (p: number) => (Number.isFinite(p) ? Math.max(MIN_PACE, Math.min(MAX_PACE, p)) : 1);

// ───────────────────────── word clock ─────────────────────────
/** How long a word takes to say at `wpm` (longer words and words before punctuation take longer). */
export function wordDurationMs(word: string, wpm = 150, rate = 1): number {
  const base = 60000 / Math.max(30, wpm);
  const letters = word.replace(/[^\p{L}\p{N}]/gu, '').length || 1;
  const len = Math.max(0.55, Math.min(1.9, 0.45 + (0.55 * letters) / 5));
  const stop = /[.!?।]["')\]]?$/.test(word) ? 0.6 : /[,;:—–]$/.test(word) ? 0.3 : 0;
  return (base * (len + stop)) / Math.max(0.1, rate);
}
export function speechDurationMs(text: string, wpm = 150, rate = 1): number {
  return words(text).reduce((sum, w) => sum + wordDurationMs(w, wpm, rate), 0);
}

/** Silent TTS: fires onWord by timer (durations ∝ word length, scaled by rate). For tests, offline and mirrors. */
export function clockTTS(wpm = 150): TTSProvider {
  return {
    name: 'clock',
    speak(text: string, opts: SpeakOptions): SpeakHandle {
      const list = words(text);
      const rate = opts.rate && opts.rate > 0 ? opts.rate : 1;
      let i = -1;                       // index of the word being "spoken"
      let timer: ReturnType<typeof setTimeout> | null = null;
      let dueAt = 0, remaining = 0;
      let paused = false, finished = false;
      let resolve!: () => void;
      const done = new Promise<void>((r) => { resolve = r; });
      const finish = () => { if (finished) return; finished = true; if (timer !== null) clearTimeout(timer); timer = null; resolve(); };
      const arm = (ms: number) => { dueAt = Date.now() + ms; timer = setTimeout(step, ms); };
      function step(): void {
        timer = null;
        if (finished) return;
        i += 1;
        if (i >= list.length) { finish(); return; }
        try { opts.onWord?.(i); } catch (err) { console.warn('clockTTS: onWord failed', err); }
        if (finished || paused) { remaining = wordDurationMs(list[i], wpm, rate); return; }
        arm(wordDurationMs(list[i], wpm, rate));
      }
      arm(0);
      return {
        done,
        cancel: finish,
        pause() {
          if (finished || paused) return;
          paused = true;
          if (timer !== null) { clearTimeout(timer); timer = null; remaining = Math.max(0, dueAt - Date.now()); }
        },
        resume() {
          if (finished || !paused) return;
          paused = false;
          arm(remaining);
        },
      };
    },
  };
}

// ───────────────────────── script helpers ─────────────────────────
interface Resolved { narration: string; lang: 'en' | 'hi' | 'te'; variant: Variant; /** applied instantly before the timed commands */ lead: BoardCommandInput[]; commands: TimedCommand[] }

const ordered = (cmds: TimedCommand[] | undefined): TimedCommand[] =>
  (cmds ?? []).map((c, i) => ({ c, i })).sort((a, b) => (a.c.at - b.c.at) || (a.i - b.i)).map((x) => x.c);

/** What is spoken and drawn for a segment in a given variant. A variant the segment lacks falls back to main. */
export function resolveVariant(seg: Segment, variant: Variant): Resolved {
  const main = ordered(seg.commands);
  if (variant === 'alt0' || variant === 'alt1') {
    const alt = seg.alt?.[variant === 'alt0' ? 0 : 1];
    if (alt) {
      // The first explanation stays on its page; the alternative is drawn on a fresh one.
      return { narration: alt.narration, lang: 'en', variant, lead: [...main.map((c) => c.cmd), { type: 'page.new', title: seg.title }], commands: ordered(alt.commands) };
    }
  } else if (variant === 'hi' || variant === 'te') {
    const text = seg.translations?.[variant];
    if (text && text.trim()) {
      // Board text stays English: the same drawing, spread evenly over the translated words.
      const n = Math.max(1, words(text).length), m = main.length;
      return { narration: text, lang: variant, variant, lead: [], commands: main.map((c, i) => ({ at: Math.min(n - 1, Math.floor((i * n) / m)), cmd: c.cmd })) };
    }
  }
  return { narration: seg.narration, lang: 'en', variant: 'main', lead: [], commands: main };
}

/** Estimated length of the whole lesson (main explanations) when replayed with the word clock. */
export function replayDurationMs(script: LessonScript, wpm = 150, pace = 1): number {
  const p = clampPace(pace);
  return script.segments.reduce((sum, s) => sum + speechDurationMs(s.narration, wpm, p) + SEGMENT_BEAT_MS / p, 0);
}

// ───────────────────────── player ─────────────────────────
type Phase = 'idle' | 'speaking' | 'ended' | 'beat' | 'waiting' | 'finished';
interface Events {
  state: (s: PlayerState) => void;
  'segment-start': (seg: Segment, s: PlayerState) => void;
  'segment-end': (seg: Segment, s: PlayerState) => void;
  question: (q: { segment: Segment; questionId: string }) => void;
  mouth: (open: number) => void;
  finished: () => void;
}

export class LessonPlayer {
  readonly engine: BoardEngine;
  readonly script: LessonScript;
  state: PlayerState;

  private readonly tts: TTSProvider;
  private listeners: { [K in keyof Events]: Set<Events[K]> } = { state: new Set(), 'segment-start': new Set(), 'segment-end': new Set(), question: new Set(), mouth: new Set(), finished: new Set() };
  private phase: Phase = 'idle';
  /** Changes whenever the current run is abandoned, so late callbacks from old speech are ignored. */
  private run = 0;
  private handle: SpeakHandle | null = null;
  private speechPaused = false;
  private current: Resolved | null = null;
  private fired = 0;
  /** True when the board shows exactly "everything before the current segment" + this run's fired commands. */
  private boardReady = false;
  private beatTimer: ReturnType<typeof setTimeout> | null = null;
  private mouthTimer: ReturnType<typeof setTimeout> | null = null;
  private providerMouth = false;
  private disposed = false;

  constructor(script: LessonScript, opts: { tts: TTSProvider; pace?: number; engine?: BoardEngine }) {
    this.script = script;
    this.tts = opts.tts;
    this.engine = opts.engine ?? new BoardEngine();
    this.state = { seg: 0, segId: script.segments[0]?.id ?? '', variant: 'main', word: -1, playing: false, waiting: false, pace: clampPace(opts.pace ?? 1), finished: script.segments.length === 0 };
    if (!script.segments.length) this.phase = 'finished';
  }

  on(ev: 'state', fn: (s: PlayerState) => void): () => void;
  on(ev: 'segment-start' | 'segment-end', fn: (seg: Segment, s: PlayerState) => void): () => void;
  on(ev: 'question', fn: (q: { segment: Segment; questionId: string }) => void): () => void;
  on(ev: 'mouth', fn: (open: number) => void): () => void;
  on(ev: 'finished', fn: () => void): () => void;
  on(ev: keyof Events, fn: (...args: never[]) => void): () => void {
    const set = this.listeners[ev] as Set<unknown>;
    set.add(fn);
    return () => { set.delete(fn); };
  }

  // ── transport ──
  play(): void {
    if (this.disposed || this.state.playing) return;
    switch (this.phase) {
      case 'finished': case 'waiting': return; // waiting ends with continue()
      case 'speaking':
        if (this.handle && this.speechPaused) { this.speechPaused = false; this.patch({ playing: true }); this.handle.resume(); return; }
        this.startSegment(); return;
      case 'ended': this.patch({ playing: true }); this.afterSegment(this.run); return;
      case 'beat': this.patch({ playing: true }); this.advance(); return;
      default: this.startSegment();
    }
  }

  pause(): void {
    if (this.disposed) return;
    if (this.beatTimer !== null) { clearTimeout(this.beatTimer); this.beatTimer = null; }
    if (this.phase === 'speaking' && this.handle && !this.speechPaused) { this.speechPaused = true; this.handle.pause(); }
    this.setMouth(0);
    if (this.state.playing) this.patch({ playing: false });
  }

  /** Ends the wait after a question and carries on with the next step. */
  continue(): void {
    if (this.disposed || this.phase !== 'waiting') return;
    this.patch({ waiting: false, playing: true });
    this.advance();
  }

  goto(seg: number, variant: Variant = 'main'): void {
    if (this.disposed || !this.script.segments.length) return;
    const wasPlaying = this.state.playing;
    this.stopRun();
    const index = Math.max(0, Math.min(this.script.segments.length - 1, Math.floor(Number.isFinite(seg) ? seg : 0)));
    const segment = this.script.segments[index];
    const resolved = resolveVariant(segment, variant);
    this.current = resolved; this.fired = 0; this.phase = 'idle';
    this.rebuild(index, resolved, -1, false);
    this.boardReady = true;
    this.patch({ seg: index, segId: segment.id, variant: resolved.variant, word: -1, playing: false, waiting: false, finished: false });
    if (wasPlaying) this.startSegment();
  }
  next(): void {
    if (this.state.seg >= this.script.segments.length - 1) { this.stopRun(); this.finish(); return; }
    this.goto(this.state.seg + 1, 'main');
  }
  back(): void { this.goto(this.state.seg - 1, 'main'); }
  repeat(): void { this.goto(this.state.seg, this.state.variant); }

  /** Re-explains the current step another way: main → first alternative → second alternative → main, slower. */
  simpler(): void {
    const seg = this.script.segments[this.state.seg];
    if (!seg) return;
    const v = this.state.variant;
    const nextVariant: Variant = v === 'alt0' ? (seg.alt?.[1] ? 'alt1' : 'main') : v === 'alt1' ? 'main' : seg.alt?.[0] ? 'alt0' : 'main';
    if (nextVariant === 'main') this.state = { ...this.state, pace: Math.min(this.state.pace, 0.8) };
    this.goto(this.state.seg, nextVariant);
  }

  /** Applies from the next spoken step (a sentence already being spoken keeps its speed). */
  setPace(pace: number): void { const p = clampPace(pace); if (p !== this.state.pace) this.patch({ pace: p }); }

  explainIn(lang: 'hi' | 'te' | 'en'): void { this.goto(this.state.seg, lang === 'en' ? 'main' : lang); }

  /**
   * Silent and instant: shows the board exactly as it is at that point of the lesson (for mirrors and replays).
   * `word` omitted = the whole step drawn. Throws if a board command of the lesson is not valid.
   */
  syncTo(c: { seg: number; variant?: Variant; word?: number }): void {
    if (this.disposed) return;
    if (!this.script.segments.length) return;
    if (!Number.isInteger(c.seg) || c.seg < 0 || c.seg >= this.script.segments.length) throw new Error(`This lesson has no step ${c.seg}`);
    this.stopRun();
    const segment = this.script.segments[c.seg];
    const resolved = resolveVariant(segment, c.variant ?? 'main');
    const count = words(resolved.narration).length;
    const word = c.word === undefined || c.word === null ? count : Math.max(-1, Math.min(count, Math.floor(c.word)));
    this.current = resolved; this.phase = 'idle';
    this.boardReady = false;
    let error: unknown = null;
    try { this.fired = this.rebuild(c.seg, resolved, word, true); } catch (e) { error = e; }
    this.patch({ seg: c.seg, segId: segment.id, variant: resolved.variant, word, playing: false, waiting: false, finished: false });
    if (error) throw error;
  }

  dispose(): void {
    if (this.disposed) return;
    this.stopRun();
    this.disposed = true;
    for (const set of Object.values(this.listeners)) (set as Set<unknown>).clear();
  }

  // ── internals ──
  private emit<K extends keyof Events>(ev: K, ...args: Parameters<Events[K]>): void {
    for (const fn of [...this.listeners[ev]]) {
      try { (fn as (...a: Parameters<Events[K]>) => void)(...args); } catch (err) { console.error(`LessonPlayer: a "${ev}" listener failed`, err); }
    }
  }
  private patch(p: Partial<PlayerState>): void { this.state = { ...this.state, ...p }; this.emit('state', this.state); }

  private stopRun(): void {
    this.run += 1;
    if (this.beatTimer !== null) { clearTimeout(this.beatTimer); this.beatTimer = null; }
    const h = this.handle; this.handle = null; this.speechPaused = false;
    if (h) { try { h.cancel(); } catch { /* already stopped */ } }
    this.setMouth(0);
  }

  private applySafe(cmd: BoardCommandInput, instant: boolean): void {
    try { this.engine.apply(cmd, { instant }); } catch (err) { console.warn('LessonPlayer: skipped a board command that is not valid', cmd, err); }
  }

  /**
   * Deterministic board for "segment `seg`, variant, word": reset, then every earlier segment's main commands,
   * then this segment's commands pinned to a word ≤ `word`. Returns how many timed commands were applied.
   */
  private rebuild(seg: number, resolved: Resolved, word: number, strict: boolean): number {
    let firstError: unknown = null;
    const apply = (cmd: BoardCommandInput) => {
      try { this.engine.apply(cmd, { instant: true }); }
      catch (err) { if (!firstError) firstError = err; if (!strict) console.warn('LessonPlayer: skipped a board command that is not valid', cmd, err); }
    };
    this.engine.reset();
    for (let i = 0; i < seg; i++) for (const c of ordered(this.script.segments[i].commands)) apply(c.cmd);
    for (const cmd of resolved.lead) apply(cmd);
    let n = 0;
    for (const c of resolved.commands) { if (c.at > word) break; apply(c.cmd); n++; }
    if (strict && firstError) throw firstError;
    return n;
  }

  private startSegment(): void {
    const seg = this.script.segments[this.state.seg];
    if (!seg) { this.finish(); return; }
    this.stopRun();
    const run = this.run;
    const resolved = resolveVariant(seg, this.state.variant);
    this.current = resolved;
    if (!this.boardReady) this.rebuild(this.state.seg, resolved, -1, false);
    this.boardReady = false;
    this.fired = 0;
    this.phase = 'speaking';
    this.providerMouth = false;
    this.patch({ variant: resolved.variant, segId: seg.id, word: -1, playing: true, waiting: false, finished: false });
    this.emit('segment-start', seg, this.state);
    if (run !== this.run) return; // a listener moved the lesson
    const spoken = words(resolved.narration);
    let handle: SpeakHandle;
    try {
      handle = this.tts.speak(resolved.narration, {
        lang: resolved.lang, rate: this.state.pace,
        onWord: (i) => { if (run === this.run) this.onWord(i, spoken); },
        onMouth: (open) => { if (run === this.run) { this.providerMouth = true; this.emit('mouth', Math.max(0, Math.min(1, open))); } },
      });
    } catch (err) {
      console.warn('LessonPlayer: the voice could not start; showing the step without sound', err);
      handle = { done: Promise.resolve(), cancel() {}, pause() {}, resume() {} };
    }
    if (run !== this.run) { try { handle.cancel(); } catch { /* ignore */ } return; }
    this.handle = handle;
    const end = () => { if (run === this.run) this.onSpeechEnd(run, seg); };
    handle.done.then(end, end);
  }

  private onWord(index: number, spoken: string[]): void {
    const cur = this.current;
    if (!cur || !Number.isFinite(index)) return;
    const i = Math.max(this.state.word, Math.floor(index));
    // Fire first: the board must write within the same tick as the narrated word.
    while (this.fired < cur.commands.length && cur.commands[this.fired].at <= i) this.applySafe(cur.commands[this.fired++].cmd, false);
    if (i !== this.state.word) this.patch({ word: i });
    if (!this.providerMouth) this.wordMouth(spoken[i] ?? '');
  }

  private wordMouth(word: string): void {
    const vowels = (word.match(/[aeiouAEIOUऀ-ॿఀ-౿]/g) ?? []).length;
    const open = /[aAoO]/.test(word) ? 0.75 : 0.5;
    this.setMouth(Math.min(1, open + Math.min(0.25, vowels * 0.06)));
    const hold = Math.max(70, Math.min(220, wordDurationMs(word, 150, this.state.pace) * 0.55));
    this.mouthTimer = setTimeout(() => { this.mouthTimer = null; this.emit('mouth', 0.15); }, hold);
  }
  private setMouth(open: number): void {
    if (this.mouthTimer !== null) { clearTimeout(this.mouthTimer); this.mouthTimer = null; }
    this.emit('mouth', open);
  }

  private onSpeechEnd(run: number, seg: Segment): void {
    const cur = this.current;
    this.handle = null; this.speechPaused = false;
    // Commands pinned beyond the last word appear as the sentence ends.
    if (cur) { while (this.fired < cur.commands.length) this.applySafe(cur.commands[this.fired++].cmd, false); }
    this.setMouth(0);
    this.phase = 'ended';
    const count = cur ? words(cur.narration).length : 0;
    if (this.state.word !== count) this.patch({ word: count });
    this.emit('segment-end', seg, this.state);
    if (run !== this.run || this.phase !== 'ended' || !this.state.playing) return; // a listener paused or moved the lesson
    this.afterSegment(run);
  }

  private afterSegment(run: number): void {
    const seg = this.script.segments[this.state.seg];
    if (seg?.question) {
      this.phase = 'waiting';
      this.patch({ playing: false, waiting: true });
      this.emit('question', { segment: seg, questionId: seg.question });
      return;
    }
    this.phase = 'beat';
    this.beatTimer = setTimeout(() => { this.beatTimer = null; if (run === this.run && this.state.playing) this.advance(); }, SEGMENT_BEAT_MS / this.state.pace);
  }

  private advance(): void {
    if (this.beatTimer !== null) { clearTimeout(this.beatTimer); this.beatTimer = null; }
    const nextIndex = this.state.seg + 1;
    if (nextIndex >= this.script.segments.length) { this.finish(); return; }
    // After an alternative explanation the board is on its extra page: rebuild so the next step starts clean.
    this.boardReady = this.current !== null && this.current.lead.length === 0 && this.fired >= this.current.commands.length;
    this.state = { ...this.state, seg: nextIndex, segId: this.script.segments[nextIndex].id, variant: 'main', word: -1 };
    this.startSegment();
  }

  private finish(): void {
    this.phase = 'finished';
    this.setMouth(0);
    this.patch({ playing: false, waiting: false, finished: true });
    this.emit('finished');
  }
}
