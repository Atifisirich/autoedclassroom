// Pure helpers for speech timing: no DOM, safe to unit-test.
import { words } from '../shared/types';

/** Character offset of every word of `text`, in the same order as `words(text)`. */
export function wordStarts(text: string): number[] {
  const out: number[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push(m.index);
  return out;
}

/** Maps a SpeechSynthesis boundary `charIndex` to the index of the word being spoken. */
export function charToWord(starts: number[], charIndex: number): number {
  if (!starts.length) return 0;
  let lo = 0, hi = starts.length - 1, ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= charIndex) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/** A piece of narration spoken as one utterance. `offset` is the global index of its first word. */
export interface Chunk { text: string; offset: number; count: number }

const ABBREVIATIONS = new Set(['e.g.', 'i.e.', 'mr.', 'mrs.', 'ms.', 'dr.', 'vs.', 'no.', 'fig.', 'st.', 'approx.']);
const SENTENCE_END = /[.!?।॥…]["')\]”’]*$/;
function endsSentence(word: string): boolean {
  if (!SENTENCE_END.test(word)) return false;
  const w = word.toLowerCase();
  if (ABBREVIATIONS.has(w)) return false;
  if (/^(\d+|[a-z])\.$/i.test(word)) return false; // "1." list numbers, "A." option letters
  return true;
}

/**
 * Splits narration into sentence-sized chunks (Chrome cuts off long utterances) while keeping a running
 * global word index: chunk offsets + counts always add up to `words(text)`.
 */
export function splitSentences(text: string, maxChars = 200): Chunk[] {
  const all = words(text);
  const chunks: Chunk[] = [];
  let cur: string[] = [];
  let len = 0;
  let offset = 0;
  const push = () => {
    if (!cur.length) return;
    chunks.push({ text: cur.join(' '), offset, count: cur.length });
    offset += cur.length; cur = []; len = 0;
  };
  for (const w of all) {
    if (cur.length && len + 1 + w.length > maxChars) push();
    cur.push(w); len += (len ? 1 : 0) + w.length;
    if (cur.length >= 2 && endsSentence(w)) push();
  }
  push();
  return chunks;
}

/** Merges neighbouring chunks up to `maxChars` (fewer vendor TTS requests). Global indexes are preserved. */
export function groupChunks(chunks: Chunk[], maxChars = 420): Chunk[] {
  const out: Chunk[] = [];
  for (const c of chunks) {
    const last = out[out.length - 1];
    if (last && last.text.length + 1 + c.text.length <= maxChars) { last.text += ' ' + c.text; last.count += c.count; }
    else out.push({ ...c });
  }
  return out;
}

/** Estimated speaking time of each word in ms (≈ `wpm` words a minute at rate 1; longer words and pauses take longer). */
export function wordDurations(list: string[], rate = 1, wpm = 165): number[] {
  const base = 60000 / (wpm * Math.max(0.3, rate));
  return list.map((w) => {
    const letters = w.replace(/[^\p{L}\p{N}]/gu, '').length || 1;
    let d = base * Math.min(1.8, 0.55 + 0.45 * (letters / 5));
    if (/[.!?।…]["')\]”’]*$/.test(w)) d += base * 0.7; else if (/[,;:]$/.test(w)) d += base * 0.3;
    return d;
  });
}

/** Start time (ms) of each word given per-word durations. */
export function startOffsets(durations: number[]): number[] {
  const out: number[] = []; let t = 0;
  for (const d of durations) { out.push(t); t += d; }
  return out;
}

/** Start time of each word when an audio clip of `totalMs` is shared out in proportion to characters. */
export function charProportionalStarts(list: string[], totalMs: number): number[] {
  const total = list.reduce((s, w) => s + w.length + 1, 0) || 1;
  const out: number[] = []; let acc = 0;
  for (const w of list) { out.push((acc / total) * totalMs); acc += w.length + 1; }
  return out;
}

/** Index of the word being spoken at time `ms` given word start times. -1 before the first word. */
export function wordAt(starts: number[], ms: number): number {
  if (!starts.length || ms < starts[0]) return -1;
  return charToWord(starts, ms);
}

export interface VoiceLike { name: string; lang: string; localService?: boolean; default?: boolean }
const LANG_ORDER: Record<'en' | 'hi' | 'te', string[]> = { en: ['en-in', 'en-gb', 'en-us', 'en'], hi: ['hi-in', 'hi'], te: ['te-in', 'te'] };
export const LANG_TAG: Record<'en' | 'hi' | 'te', string> = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN' };

/** Best installed voice for a teaching language. `preferLocal` (offline) favours voices that need no network. */
export function pickVoice<V extends VoiceLike>(voices: V[], lang: 'en' | 'hi' | 'te', preferred?: string, preferLocal = false): V | null {
  const norm = (l: string) => l.toLowerCase().replace('_', '-');
  const order = LANG_ORDER[lang];
  const rank = (v: V) => {
    const l = norm(v.lang);
    let i = order.indexOf(l);
    if (i < 0 && l.startsWith(lang)) i = order.length - 1;
    return i;
  };
  const usable = voices.filter((v) => rank(v) >= 0 && (!preferLocal || v.localService !== false));
  const pool = usable.length ? usable : voices.filter((v) => rank(v) >= 0);
  if (!pool.length) return null;
  if (preferred) {
    const p = pool.find((v) => v.name === preferred) ?? pool.find((v) => v.name.toLowerCase().includes(preferred.toLowerCase()));
    if (p) return p;
  }
  const score = (v: V) => rank(v) * 10 - (/natural|neural|google|female|neerja|heera|swara|shruti/i.test(v.name) ? 2 : 0) - (/india|indian|neerja|heera|veena|swara|prabhat|kalpana|aditi|raveena|lekha|shruti|mohan/i.test(v.name) ? 3 : 0) - (v.default ? 1 : 0);
  return [...pool].sort((a, b) => score(a) - score(b))[0];
}
