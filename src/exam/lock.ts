// ExamLock: the JS side of the secure exam lock.
//  - On the Android app it talks to the native `ExamLock` Capacitor plugin (android/.../ExamLockPlugin.java).
//  - In a browser it falls back to WebPracticeLock. THE WEB FALLBACK IS PRACTICE MODE ONLY AND IS NOT SECURE: a student can
//    open another window, use another device, or run a script. It exists to make accidental leaving visible, nothing more.
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type LockEventType =
  | 'focus_lost' | 'focus_gained' | 'background' | 'foreground' | 'unpinned' | 'overlay_touch' | 'screenshot'
  | 'copy_paste' | 'devtools' | 'fullscreen_exit' | 'context_menu' | 'key_blocked' | 'locked' | 'unlocked' | 'exit_refused' | 'pin_error' | 'lock_error';
export interface LockEvent { type: LockEventType; at: number; durationMs?: number; count?: number; detail?: string }

export interface LockStatus {
  native: boolean;
  locked: boolean;
  pinMode: 'none' | 'pinned' | 'locked';
  pinned: boolean;
  deviceOwner: boolean;
  flagSecure: boolean;
  dnd: 'on' | 'off' | 'needs_permission' | 'unsupported';
  overlayTouches: number;
  focusLost: number;
  backgrounded: number;
  othersRan: boolean;
  /** true on the web fallback: NOT secure */
  practice: boolean;
}
export interface EnterOptions { exitSalt?: string | null; exitHash?: string | null; keepAwake?: boolean }
export interface ExitResult { ok: boolean; reason?: 'wrong_code' | 'too_many_attempts' | 'no_exit_code_set'; attemptsLeft?: number; retryInMs?: number }

export interface ExamLock {
  readonly mode: 'native' | 'practice';
  enter(opts?: EnterOptions): Promise<LockStatus>;
  /** Leaves the lock. Needs the staff code, unless the paper has been handed in (`submitted`). */
  exit(opts?: { code?: string; submitted?: boolean }): Promise<ExitResult>;
  status(): Promise<LockStatus>;
  onEvent(cb: (e: LockEvent) => void): () => void;
}

/** "Is this lock good enough for a real exam?" The one rule the rest of the app uses. */
export function lockIsSecure(s: LockStatus | null | undefined): boolean {
  return !!s && s.native && !s.practice && s.locked && s.flagSecure && s.pinMode !== 'none';
}

/** Where may this student take the exam? Web is practice-only unless the school switched the requirement off. */
export type ExamAccess = { mode: 'secure' } | { mode: 'web_allowed'; note: string } | { mode: 'use_app'; note: string };
export function examAccess(opts: { native: boolean; secureRequired: boolean }): ExamAccess {
  if (opts.native) return { mode: 'secure' };
  if (!opts.secureRequired) return { mode: 'web_allowed', note: 'Practice mode — not secure. Your school allows exams in the browser; the lock below is only a reminder to stay on the page.' };
  return { mode: 'use_app', note: 'This exam needs the AutoEd exam app on a school tablet (or your own phone in pinned mode). A browser cannot lock the device.' };
}

// ───────────────────────── web fallback helpers (pure, tested) ─────────────────────────
export interface KeyLike { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean }
/** Returns why a key combination is blocked during an exam, or null if it is fine to type. */
export function blockedShortcut(e: KeyLike): 'devtools' | 'copy_paste' | 'print_save' | 'view_source' | 'reload' | 'screenshot' | null {
  const k = (e.key ?? '').toLowerCase();
  const mod = !!(e.ctrlKey || e.metaKey);
  if (k === 'f12') return 'devtools';
  if (k === 'printscreen') return 'screenshot';
  if (mod && e.shiftKey && ['i', 'j', 'c', 'k'].includes(k)) return 'devtools';
  if (e.metaKey && e.altKey && ['i', 'j', 'c'].includes(k)) return 'devtools';
  if (mod && k === 'u') return 'view_source';
  if (mod && ['c', 'x', 'v', 'insert'].includes(k)) return 'copy_paste';
  if (e.shiftKey && k === 'insert') return 'copy_paste';
  if (mod && ['p', 's'].includes(k)) return 'print_save';
  if (k === 'f5' || (mod && k === 'r')) return 'reload';
  return null;
}
/** Docked developer tools shrink the page against the window. Heuristic only: undocked tools are not detected. */
export function devtoolsLikely(m: { outerWidth: number; innerWidth: number; outerHeight: number; innerHeight: number }, threshold = 200): boolean {
  if (![m.outerWidth, m.innerWidth, m.outerHeight, m.innerHeight].every((n) => Number.isFinite(n) && n > 0)) return false;
  return m.outerWidth - m.innerWidth > threshold || m.outerHeight - m.innerHeight > threshold + 60;
}
/** What this browser can do for the practice lock, so the UI can say what is NOT being covered. */
export function webLockSupport(w: { fullscreenEnabled?: boolean; hasVisibility?: boolean } = {}): { fullscreen: boolean; visibility: boolean; secure: false } {
  return { fullscreen: w.fullscreenEnabled !== false, visibility: w.hasVisibility !== false, secure: false };
}

const emptyStatus = (patch: Partial<LockStatus>): LockStatus => ({
  native: false, locked: false, pinMode: 'none', pinned: false, deviceOwner: false, flagSecure: false, dnd: 'unsupported',
  overlayTouches: 0, focusLost: 0, backgrounded: 0, othersRan: false, practice: true, ...patch,
});

/** Browser lock. PRACTICE MODE ONLY — NOT SECURE. */
export class WebPracticeLock implements ExamLock {
  readonly mode = 'practice' as const;
  private listeners = new Set<(e: LockEvent) => void>();
  private off: (() => void)[] = [];
  private locked = false;
  private focusLost = 0;
  private backgrounded = 0;
  private hiddenAt = 0;
  private lastEmit: Record<string, number> = {};
  private devtoolsTimer: ReturnType<typeof setInterval> | null = null;
  constructor(private doc: Document = document, private win: Window = window) {}

  private emit(type: LockEventType, extra: Partial<LockEvent> = {}, debounceMs = 1500) {
    const now = Date.now();
    if (debounceMs && now - (this.lastEmit[type] ?? 0) < debounceMs) return;
    this.lastEmit[type] = now;
    const e: LockEvent = { type, at: now, ...extra };
    this.listeners.forEach((l) => { try { l(e); } catch { /* a listener must not break the lock */ } });
  }

  async enter(): Promise<LockStatus> {
    if (!this.locked) {
      this.locked = true;
      const { doc, win } = this;
      const on = <T extends EventTarget>(t: T, ev: string, fn: (e: any) => void, cap = true) => { t.addEventListener(ev, fn, cap); this.off.push(() => t.removeEventListener(ev, fn, cap)); };
      on(doc, 'visibilitychange', () => {
        if (doc.visibilityState === 'hidden') { this.backgrounded++; this.hiddenAt = Date.now(); this.emit('background'); }
        else if (this.hiddenAt) { this.emit('foreground', { durationMs: Date.now() - this.hiddenAt }, 0); this.hiddenAt = 0; }
      }, false);
      on(win, 'blur', () => { this.focusLost++; this.emit('focus_lost'); }, false);
      on(win, 'focus', () => this.emit('focus_gained'), false);
      on(win, 'pagehide', () => this.emit('background', {}, 0), false);
      on(doc, 'fullscreenchange', () => { if (this.locked && !doc.fullscreenElement) this.emit('fullscreen_exit'); }, false);
      on(doc, 'contextmenu', (e) => { e.preventDefault(); this.emit('context_menu'); });
      for (const c of ['copy', 'cut', 'paste', 'dragstart', 'drop']) on(doc, c, (e) => { e.preventDefault(); this.emit('copy_paste', { detail: c }, 500); });
      on(doc, 'keydown', (e: KeyboardEvent) => {
        const why = blockedShortcut(e);
        if (!why) return;
        e.preventDefault();
        this.emit(why === 'devtools' ? 'devtools' : why === 'copy_paste' ? 'copy_paste' : why === 'screenshot' ? 'screenshot' : 'key_blocked', { detail: why }, 500);
      });
      on(win, 'beforeunload', (e: BeforeUnloadEvent) => { if (this.locked) { e.preventDefault(); e.returnValue = ''; } }, false);
      this.devtoolsTimer = setInterval(() => {
        if (devtoolsLikely({ outerWidth: win.outerWidth, innerWidth: win.innerWidth, outerHeight: win.outerHeight, innerHeight: win.innerHeight })) this.emit('devtools', { detail: 'window_resize_heuristic' }, 10_000);
      }, 2000);
      try { if (doc.documentElement.requestFullscreen && doc.fullscreenEnabled !== false && !doc.fullscreenElement) await doc.documentElement.requestFullscreen({ navigationUI: 'hide' } as any); } catch { /* the page will ask again */ }
    }
    return this.status();
  }

  async exit(): Promise<ExitResult> {
    this.locked = false;
    this.off.forEach((f) => f()); this.off = [];
    if (this.devtoolsTimer) { clearInterval(this.devtoolsTimer); this.devtoolsTimer = null; }
    try { if (this.doc.fullscreenElement) await this.doc.exitFullscreen(); } catch { /* already out */ }
    return { ok: true };
  }

  async status(): Promise<LockStatus> {
    return emptyStatus({ locked: this.locked, focusLost: this.focusLost, backgrounded: this.backgrounded, othersRan: this.focusLost + this.backgrounded > 0 });
  }
  onEvent(cb: (e: LockEvent) => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
}

// ───────────────────────── native plugin ─────────────────────────
interface NativeStatus extends Omit<LockStatus, 'practice'> {}
interface ExamLockPlugin {
  enter(o: EnterOptions): Promise<NativeStatus>;
  exit(o: { code?: string; submitted?: boolean }): Promise<ExitResult>;
  status(): Promise<NativeStatus>;
  events(o?: { clear?: boolean }): Promise<{ events: any[] }>;
  requestDndAccess(): Promise<void>;
  addListener(name: 'lockEvent', cb: (e: any) => void): Promise<PluginListenerHandle>;
}

const NATIVE_EVENT: Record<string, LockEventType | undefined> = {
  focus_lost: 'focus_lost', focus_gained: 'focus_gained', background: 'background', foreground: 'foreground', unpinned: 'unpinned',
  overlay_touch: 'overlay_touch', screenshot: 'screenshot', locked: 'locked', unlocked: 'unlocked', exit_refused: 'exit_refused', pin_error: 'pin_error', lock_error: 'lock_error',
};
/** Maps what the Java plugin sends to a LockEvent (exported for tests). */
export function fromNativeEvent(raw: any): LockEvent | null {
  const type = NATIVE_EVENT[String(raw?.type)];
  if (!type) return null;
  return { type, at: Number(raw?.at) || Date.now(), durationMs: typeof raw?.durationMs === 'number' ? raw.durationMs : undefined, count: typeof raw?.count === 'number' ? raw.count : undefined };
}

export class NativeExamLock implements ExamLock {
  readonly mode = 'native' as const;
  private listeners = new Set<(e: LockEvent) => void>();
  private handle: Promise<PluginListenerHandle> | null = null;
  constructor(private plugin: ExamLockPlugin) {}
  private ensureListener() {
    if (this.handle) return;
    this.handle = this.plugin.addListener('lockEvent', (raw) => {
      const e = fromNativeEvent(raw);
      if (e) this.listeners.forEach((l) => { try { l(e); } catch { /* ignore */ } });
    });
  }
  async enter(opts: EnterOptions = {}) { this.ensureListener(); return { ...(await this.plugin.enter({ keepAwake: true, ...opts })), practice: false }; }
  async exit(opts: { code?: string; submitted?: boolean } = {}) { return this.plugin.exit(opts); }
  async status() { return { ...(await this.plugin.status()), practice: false }; }
  onEvent(cb: (e: LockEvent) => void) { this.ensureListener(); this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  requestDndAccess() { return this.plugin.requestDndAccess(); }
  /** Events recorded natively while the web view was not looking (e.g. after a reload). */
  async missedEvents(): Promise<LockEvent[]> {
    const r = await this.plugin.events({ clear: true }).catch(() => ({ events: [] as any[] }));
    return r.events.map(fromNativeEvent).filter((e): e is LockEvent => !!e);
  }
}

export const isNativeApp = (): boolean => { try { return Capacitor.isNativePlatform(); } catch { return false; } };

/** The lock for this device: native on the Android app, practice fallback in a browser. */
export function createExamLock(): ExamLock {
  if (isNativeApp()) return new NativeExamLock(registerPlugin<ExamLockPlugin>('ExamLock'));
  return new WebPracticeLock();
}
