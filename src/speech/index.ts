// Speech for the classroom: the teacher's voice (TTS) and voice doubts (STT).
// Default is the browser's own voices (free, works offline with on-device voices). A vendor voice (Sarvam) can be
// switched on per school; its audio is cached on the device so a repeated lesson costs nothing.
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { words, type SpeakHandle, type SpeakOptions, type TTSProvider } from '../shared/types';
import { clockTTS } from '../board';
import { api, type SchoolSettings } from '../lib/api';
import { LANG_TAG, charProportionalStarts, charToWord, groupChunks, pickVoice, splitSentences, startOffsets, wordAt, wordDurations, wordStarts } from './wordmap';

export * from './wordmap';

const BOUNDARY_WATCHDOG_MS = 700;   // no word events this long after an utterance starts → estimated clock
const START_WATCHDOG_MS = 3000;     // the browser never started speaking → finish silently on the clock

// ───────────────────────── estimated word clock ─────────────────────────
interface Clock { stop(): void }
/** Fires onIndex(i) for each word on an estimated schedule, starting `elapsedMs` into it. */
function runClock(list: string[], rate: number, elapsedMs: number, onIndex: (i: number) => void, onDone?: () => void): Clock {
  const durations = wordDurations(list, rate);
  const starts = startOffsets(durations);
  const total = durations.reduce((s, d) => s + d, 0);
  const t0 = performance.now() - elapsedMs;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let next = 0;
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    const now = performance.now() - t0;
    while (next < starts.length && starts[next] <= now) { onIndex(next); next++; }
    if (next >= starts.length) { timer = setTimeout(() => { if (!stopped) onDone?.(); }, Math.max(0, total - now)); return; }
    timer = setTimeout(tick, Math.max(8, starts[next] - now));
  };
  tick();
  return { stop() { stopped = true; if (timer) clearTimeout(timer); } };
}

/** Drives a simple talking-mouth value (0..1) from word events. */
function mouthDriver(onMouth?: (open: number) => void) {
  let v = 0, target = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  return {
    kick() { target = 0.5 + Math.random() * 0.5; },
    start() {
      if (!onMouth || timer) return;
      timer = setInterval(() => { v += (target - v) * 0.45; target *= 0.72; onMouth(Math.max(0, Math.min(1, v))); }, 50);
    },
    stop() { if (timer) clearInterval(timer); timer = null; v = 0; target = 0; onMouth?.(0); },
  };
}

// ───────────────────────── browser voices ─────────────────────────
function synthOf(): SpeechSynthesis | null {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined' ? window.speechSynthesis : null;
}
let voiceCache: SpeechSynthesisVoice[] = [];
function loadVoices(): SpeechSynthesisVoice[] {
  const s = synthOf();
  if (!s) return [];
  try { const v = s.getVoices(); if (v.length) voiceCache = v; } catch { /* ignore */ }
  return voiceCache;
}
if (synthOf()) {
  loadVoices();
  try { synthOf()!.addEventListener('voiceschanged', loadVoices); } catch { /* older browsers */ }
}

interface Suspendable extends SpeakHandle { suspend(): void }
/** Only one voice may use the device speaker: a new line suspends (does not end) the one before it. */
let active: Suspendable | null = null;

function browserSpeak(text: string, opts: SpeakOptions, preferredVoice?: string): SpeakHandle {
  const synth = synthOf()!;
  const all = words(text);
  const chunks = splitSentences(text);
  const rate = opts.rate ?? 1;
  const mouth = mouthDriver(opts.onMouth);
  let lastWord = -1;
  let gen = 0;                 // bumping this makes callbacks of older utterances no-ops
  let finished = false, paused = false, silent = false;
  let clock: Clock | null = null;
  let timers: ReturnType<typeof setTimeout>[] = [];
  let current: SpeechSynthesisUtterance | null = null; // keep a reference: Chrome drops events of collected utterances
  let resolve!: () => void;
  const done = new Promise<void>((r) => { resolve = r; });

  const emit = (i: number) => {
    const upTo = Math.min(i, all.length - 1);
    while (lastWord < upTo) { lastWord++; try { opts.onWord?.(lastWord); } catch { /* listener errors must not stop speech */ } }
    mouth.kick();
  };
  const clearAll = () => { timers.forEach(clearTimeout); timers = []; clock?.stop(); clock = null; };
  const finish = () => {
    if (finished) return;
    finished = true; gen++; clearAll(); mouth.stop(); current = null;
    if (active === handle) active = null;
    resolve();
  };
  /** Finish the rest of the narration without sound so the board keeps writing. */
  const silentRest = () => {
    silent = true; clearAll();
    const from = lastWord + 1;
    if (from >= all.length) { finish(); return; }
    const my = gen;
    mouth.start();
    clock = runClock(all.slice(from), rate, 0, (j) => { if (gen === my) emit(from + j); }, () => { if (gen === my) finish(); });
  };
  const speakFrom = (globalWord: number) => {
    if (finished) return;
    if (globalWord >= all.length) { finish(); return; }
    const ci = Math.max(0, chunks.findIndex((c) => globalWord < c.offset + c.count));
    const chunk = chunks[ci];
    const k = Math.max(0, globalWord - chunk.offset);
    const chunkWords = words(chunk.text);
    const sub = k > 0 ? chunkWords.slice(k).join(' ') : chunk.text;
    const base = chunk.offset + k;
    const starts = wordStarts(sub);
    const my = ++gen;
    clearAll();
    const u = new SpeechSynthesisUtterance(sub);
    const voice = pickVoice(loadVoices(), opts.lang, opts.voice ?? preferredVoice, typeof navigator !== 'undefined' && navigator.onLine === false);
    if (voice) { u.voice = voice; u.lang = voice.lang.replace('_', '-'); } else u.lang = LANG_TAG[opts.lang];
    u.rate = Math.max(0.5, Math.min(2, rate));
    let started = false, gotBoundary = false;
    const begin = () => {
      if (started) return;
      started = true; mouth.start(); emit(base);
      timers.push(setTimeout(() => {
        if (gen !== my || gotBoundary) return;
        // this voice sends no word events: estimate them so the board never stalls
        clock = runClock(chunkWords.slice(k), rate, BOUNDARY_WATCHDOG_MS, (j) => { if (gen === my && !gotBoundary) emit(base + j); });
      }, BOUNDARY_WATCHDOG_MS));
    };
    u.onstart = () => { if (gen === my) begin(); };
    u.onboundary = (e) => {
      if (gen !== my) return;
      if (e.name && e.name !== 'word') return;
      begin();
      gotBoundary = true; clock?.stop(); clock = null;
      emit(base + charToWord(starts, e.charIndex));
    };
    u.onend = () => {
      if (gen !== my) return;
      clearAll();
      emit(chunk.offset + chunk.count - 1);
      const nextChunk = chunks[ci + 1];
      if (nextChunk) speakFrom(nextChunk.offset); else finish();
    };
    u.onerror = () => { if (gen === my) silentRest(); };
    timers.push(setTimeout(() => { if (gen === my && !started) { gen++; try { synth.cancel(); } catch { /* ignore */ } silentRest(); } }, START_WATCHDOG_MS));
    current = u;
    try { synth.speak(u); } catch { silentRest(); }
  };
  /** Stop the sound but remember the place (Android cannot pause reliably, so we restart from the next word). */
  const halt = () => { gen++; clearAll(); mouth.stop(); if (!silent) { try { synth.cancel(); } catch { /* ignore */ } } };

  const handle: Suspendable = {
    done,
    cancel() { if (finished) return; halt(); finish(); },
    pause() { if (finished || paused) return; paused = true; halt(); },
    suspend() { this.pause(); },
    resume() {
      if (finished || !paused) return;
      paused = false;
      if (active && active !== handle) active.suspend();
      active = handle;
      if (silent) { silentRest(); return; }
      const my = ++gen;
      timers.push(setTimeout(() => { if (gen === my) speakFrom(lastWord + 1); }, 80)); // Chrome drops speak() right after cancel()
    },
  };

  if (!all.length) { queueMicrotask(finish); return handle; }
  if (active && active !== handle) active.suspend();
  active = handle;
  const busy = synth.speaking || synth.pending;
  if (busy) { try { synth.cancel(); } catch { /* ignore */ } }
  const my = ++gen;
  timers.push(setTimeout(() => { if (gen === my && !finished && !paused) speakFrom(0); }, busy ? 80 : 0));
  return handle;
}

/**
 * The teacher's voice from the browser. Word events are mapped to word indexes of the whole text.
 * Without speech support or voices it returns the board's silent word clock, so lessons still run.
 */
export function getTTS(opts: { voice?: string } = {}): TTSProvider {
  if (!synthOf()) return clockTTS();
  let fallback: TTSProvider | null = null;
  return {
    name: 'browser',
    speak(text, o) {
      if (!loadVoices().length) { const silent: TTSProvider = fallback ?? clockTTS(); fallback = silent; return silent.speak(text, o); }
      // a device voice sounds hurried to children: ~10% slower than the teacher's pace (Indian-locale voices are picked first)
      return browserSpeak(text, { ...o, rate: (o.rate ?? 1) * BROWSER_RATE }, opts.voice);
    },
  };
}
/** Browser voices speak a little slower than the pace asked for. */
export const BROWSER_RATE = 0.9;

// ───────────────────────── vendor voice (Sarvam) ─────────────────────────
function hash(s: string): string {
  let h1 = 0x811c9dc5, h2 = 5381;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = (Math.imul(h2, 33) + c) | 0; }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + s.length.toString(36);
}
const memAudio = new Map<string, string>();
async function vendorAudio(text: string, lang: string, orgId: string): Promise<string | null> {
  const key = `tts:sarvam:${lang}:${hash(text)}`;
  if (memAudio.has(key)) return memAudio.get(key)!;
  try { const hit = await idbGet<string>(key); if (hit) { memAudio.set(key, hit); return hit; } } catch { /* no storage: fetch */ }
  const res = await api.tts({ text, lang, org_id: orgId });
  if (!res?.audio) return null;
  const src = res.audio.startsWith('data:') ? res.audio : `data:audio/wav;base64,${res.audio}`;
  memAudio.set(key, src);
  try { await idbSet(key, src); } catch { /* cache is best-effort */ }
  return src;
}

/**
 * Vendor voice through the school's server. Used only when the school has chosen it; whenever it has no audio to
 * give (no key, offline and not cached, error) the browser voice takes over from the same word.
 */
export function sarvamTTS(orgId: string, opts: { voice?: string } = {}): TTSProvider {
  const browser = getTTS(opts);
  return {
    name: 'sarvam',
    speak(text, o) {
      const all = words(text);
      const chunks = groupChunks(splitSentences(text));
      const rate = o.rate ?? 1;
      const mouth = mouthDriver(o.onMouth);
      let lastWord = -1, ci = 0;
      let finished = false, paused = false;
      let audio: HTMLAudioElement | null = null;
      let inner: SpeakHandle | null = null;   // browser voice once we have fallen back
      let raf = 0;
      let resolve!: () => void;
      const done = new Promise<void>((r) => { resolve = r; });
      const emit = (i: number) => { const upTo = Math.min(i, all.length - 1); while (lastWord < upTo) { lastWord++; try { o.onWord?.(lastWord); } catch { /* ignore */ } } mouth.kick(); };
      const finish = () => { if (finished) return; finished = true; cancelAnimationFrame(raf); mouth.stop(); if (audio) { audio.pause(); audio = null; } resolve(); };
      const fallBack = () => {
        if (finished) return;
        cancelAnimationFrame(raf); mouth.stop(); if (audio) { audio.pause(); audio = null; }
        const from = lastWord + 1;
        if (from >= all.length) { finish(); return; }
        inner = browser.speak(all.slice(from).join(' '), { ...o, onWord: (i) => emit(from + i) });
        if (paused) inner.pause();
        void inner.done.then(finish);
      };
      const cache = new Map<number, Promise<string | null>>();
      const fetchChunk = (i: number) => {
        if (!cache.has(i)) cache.set(i, vendorAudio(chunks[i].text, o.lang, orgId).catch(() => null));
        return cache.get(i)!;
      };
      /** Follows the audio clock and shares the clip's length out over its words by character count. */
      const startLoop = (a: HTMLAudioElement, i: number) => {
        const chunk = chunks[i];
        const list = words(chunk.text);
        let starts: number[] = [];
        cancelAnimationFrame(raf);
        const loop = () => {
          if (finished || audio !== a || paused) return;
          if (!starts.length && isFinite(a.duration) && a.duration > 0) starts = charProportionalStarts(list, a.duration * 1000);
          if (starts.length) { const w = wordAt(starts, a.currentTime * 1000); if (w >= 0) emit(chunk.offset + w); }
          raf = requestAnimationFrame(loop);
        };
        loop();
      };
      const playChunk = async (i: number) => {
        if (finished) return;
        if (i >= chunks.length) { finish(); return; }
        ci = i;
        const src = await fetchChunk(i);
        if (finished) return;
        if (!src) { fallBack(); return; }
        if (i + 1 < chunks.length) void fetchChunk(i + 1); // warm the next piece while this one plays
        const chunk = chunks[i];
        const a = new Audio(src);
        audio = a;
        a.playbackRate = Math.max(0.5, Math.min(2, rate));
        a.onended = () => { if (audio !== a) return; cancelAnimationFrame(raf); emit(chunk.offset + chunk.count - 1); void playChunk(i + 1); };
        a.onerror = () => { if (audio === a) fallBack(); };
        if (paused) return;
        mouth.start();
        try { await a.play(); startLoop(a, i); } catch { if (audio === a) fallBack(); }
      };
      const handle: Suspendable = {
        done,
        cancel() { inner?.cancel(); finish(); if (active === handle) active = null; },
        pause() { if (finished || paused) return; paused = true; if (inner) inner.pause(); else { audio?.pause(); mouth.stop(); cancelAnimationFrame(raf); } },
        suspend() { this.pause(); },
        resume() {
          if (finished || !paused) return;
          paused = false;
          if (active && active !== handle) active.suspend();
          active = handle;
          if (inner) { inner.resume(); return; }
          if (audio) { const a = audio; mouth.start(); a.play().then(() => startLoop(a, ci)).catch(() => { if (audio === a) fallBack(); }); }
          else void playChunk(ci);
        },
      };
      if (!all.length) { queueMicrotask(finish); return handle; }
      if (active && active !== handle) active.suspend();
      active = handle;
      void playChunk(0);
      void done.then(() => { if (active === handle) active = null; });
      return handle;
    },
  };
}

/** Warms the voice cache for a line (all of its chunks), so the teacher does not wait for the vendor when the beat starts. Resolves with the number of chunks cached. */
export function warmVendorAudio(text: string, lang: string, orgId: string): Promise<number> {
  const chunks = groupChunks(splitSentences(text));
  return Promise.all(chunks.map((c) => vendorAudio(c.text, lang, orgId).catch(() => null))).then((r) => r.filter(Boolean).length);
}

// ───────────────────────── is a vendor voice available? ─────────────────────────
// A school that has not chosen a voice still gets Sarvam when its server holds a key: we ask once (api.tts returns audio
// only when a key is configured) and remember the answer on the device for half a day. Offline, the remembered answer holds.
const VENDOR_FLAG = 'tts:vendor:available';
const VENDOR_TTL_MS = 12 * 3600 * 1000;
const vendorState = new Map<string, boolean>();
const vendorProbe = new Map<string, Promise<void>>();
export function _resetVendorProbe(): void { vendorState.clear(); vendorProbe.clear(); }
/** True/false once known, undefined while we have not found out. */
export function vendorKnown(orgId: string): boolean | undefined { return vendorState.get(orgId); }
export function probeVendor(orgId: string): Promise<void> {
  const hit = vendorProbe.get(orgId);
  if (hit) return hit;
  const p = (async () => {
    try {
      const saved = await idbGet<{ ok: boolean; at: number; org: string }>(VENDOR_FLAG);
      if (saved && saved.org === orgId && Date.now() - saved.at < VENDOR_TTL_MS) { vendorState.set(orgId, saved.ok); return; }
    } catch { /* no storage: ask */ }
    try {
      const res = await api.tts({ text: 'Namaste, class.', lang: 'en', org_id: orgId });
      const ok = !!res?.audio;
      vendorState.set(orgId, ok);
      try { await idbSet(VENDOR_FLAG, { ok, at: Date.now(), org: orgId }); } catch { /* best effort */ }
    } catch {
      vendorProbe.delete(orgId);       // offline or a server error: try again at the next line
    }
  })();
  vendorProbe.set(orgId, p);
  return p;
}

/** Sarvam when the server has a key, else the browser voice. The first line may still use the browser while we find out. */
export function autoTTS(orgId: string, opts: { voice?: string } = {}): TTSProvider {
  const vendor = sarvamTTS(orgId, opts);
  const browser = getTTS(opts);
  return {
    name: 'auto',
    speak(text, o) {
      const known = vendorKnown(orgId);
      if (known === undefined) void probeVendor(orgId);
      return known ? vendor.speak(text, o) : browser.speak(text, o);
    },
  };
}

/** The voice a school has chosen in its settings (Sarvam by default when the school has a key). `voice` = the Teacher ID persona's speaker. */
export function ttsFor(settings: SchoolSettings | null | undefined, opts: { voice?: string } = {}): TTSProvider {
  const voice = opts.voice || settings?.avatar?.voice || undefined;
  const choice = settings?.providers?.tts;
  if (choice === 'sarvam') return sarvamTTS(settings!.org_id, { voice });
  if (choice === 'browser' || !settings?.org_id) return getTTS({ voice });
  return autoTTS(settings.org_id, { voice });
}
/** Warms the voice cache for upcoming beats when a vendor voice is (or may be) in use; does nothing for the browser voice. */
export function speechWarmer(settings: SchoolSettings | null | undefined): (text: string, lang: 'en' | 'hi' | 'te') => void {
  const org = settings?.org_id;
  const choice = settings?.providers?.tts;
  if (!org || choice === 'browser') return () => undefined;
  return (text, lang) => {
    if (choice === 'sarvam' || vendorKnown(org)) void warmVendorAudio(text, lang, org);
    else if (vendorKnown(org) === undefined) void probeVendor(org);
  };
}

// ───────────────────────── speech to text (voice doubts, mentor notes) ─────────────────────────
// Kept in its own small file so the mentor's phone can load it without the board engine.
export { getSTT } from './stt';
