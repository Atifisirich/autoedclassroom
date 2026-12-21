// Turns raw proctoring events into a 0–100 REVIEW PRIORITY with plain-language reasons.
// It is never a verdict and never triggers a penalty: a human looks at the high ones first, and every reason says
// what was seen and what innocent explanations exist. `action` is always 'none'.
import type { SignalKind } from './types';

export type Level = 'none' | 'low' | 'medium' | 'high';
export interface Reason { kind: SignalKind | 'long_absence'; count: number; points: number; text: string }
export interface ReviewScore { score: number; level: Level; reasons: Reason[]; caveats: string[]; summary: string; action: 'none' }
export interface RawEvent { kind: string; at?: string | number; detail?: Record<string, any> | null }

interface Rule { each: number; cap: number; text: (n: number) => string; caveat?: string }
const times = (n: number) => (n === 1 ? 'once' : `${n} times`);
export const RULES: Partial<Record<SignalKind, Rule>> = {
  app_background: { each: 8, cap: 40, text: (n) => `Left the exam app ${times(n)}.`, caveat: 'A call, a low-battery pop-up or a system message can also move the app to the background.' },
  focus_lost: { each: 4, cap: 20, text: (n) => `The exam screen lost focus ${times(n)}.`, caveat: 'Pulling down the notification bar or an accidental swipe can do this.' },
  copy_paste_attempt: { each: 6, cap: 24, text: (n) => `Tried to copy or paste ${times(n)}.` },
  face_absent: { each: 6, cap: 30, text: (n) => `No face was seen in the camera check ${times(n)}.`, caveat: 'Looking down to write, poor light or a tilted tablet often looks like this.' },
  multiple_faces: { each: 12, cap: 36, text: (n) => `More than one face was seen ${times(n)}.`, caveat: 'An invigilator walking past can cause this.' },
  network_drop: { each: 2, cap: 10, text: (n) => `The network dropped ${times(n)}.`, caveat: 'School Wi-Fi drops are common and are not the student\'s doing.' },
  time_anomaly: { each: 15, cap: 30, text: (n) => `The tablet's clock looked wrong or was changed ${times(n)}.`, caveat: 'Some tablets have a wrong date until they sync.' },
  rapid_answers: { each: 10, cap: 30, text: (n) => `Answered unusually fast ${times(n)}.`, caveat: 'A well-prepared student can answer quickly.' },
  devtools: { each: 25, cap: 50, text: (n) => `Developer tools or a shortcut to open them was used ${times(n)}.` },
  screenshot_attempt: { each: 15, cap: 30, text: (n) => `A screenshot or screen capture was attempted ${times(n)}.` },
  overlay: { each: 10, cap: 20, text: (n) => `Touches came through another app's overlay ${times(n)}.` },
  unpinned: { each: 20, cap: 40, text: (n) => `The screen lock was released ${times(n)}.`, caveat: 'On a phone the lock can be undone by an accidental gesture.' },
  lock_failed: { each: 20, cap: 20, text: () => 'The device lock did not start properly.', caveat: 'This can be a device or setup problem.' },
  identity_fail: { each: 20, cap: 20, text: () => 'The start-of-exam face check did not pass.', caveat: 'Light, glasses or a camera problem can cause this; the invigilator can confirm in person.' },
  fullscreen_exit: { each: 3, cap: 12, text: (n) => `Left full screen ${times(n)}.` },
};
const BENIGN: SignalKind[] = ['paused', 'resumed', 'extra_time', 'resume', 'identity_pass', 'lock_released', 'practice_mode'];

export function countsFromEvents(events: RawEvent[]): Record<string, number> {
  const c: Record<string, number> = {};
  for (const e of events) if (e?.kind) c[e.kind] = (c[e.kind] ?? 0) + 1;
  return c;
}
/** Total time away from the app in ms, from `detail.ms` / `detail.durationMs` of app_background events. */
export function awayMsFromEvents(events: RawEvent[]): number {
  return events.filter((e) => e.kind === 'app_background').reduce((a, e) => a + (Number(e.detail?.ms ?? e.detail?.durationMs) || 0), 0);
}

export function levelOf(score: number): Level { return score >= 70 ? 'high' : score >= 40 ? 'medium' : score >= 20 ? 'low' : 'none'; }
export const LEVEL_LABEL: Record<Level, string> = { none: 'Nothing unusual', low: 'A little unusual', medium: 'Worth a look', high: 'Look at this first' };

export function scoreSession(input: { counts: Record<string, number>; awayMs?: number; practice?: boolean }): ReviewScore {
  const reasons: Reason[] = []; const caveats: string[] = [];
  for (const [kind, rule] of Object.entries(RULES) as [SignalKind, Rule][]) {
    const n = Math.max(0, Math.floor(input.counts[kind] ?? 0));
    if (!n) continue;
    const points = Math.min(rule.cap, n * rule.each);
    reasons.push({ kind, count: n, points, text: rule.text(n) });
    if (rule.caveat) caveats.push(rule.caveat);
  }
  const away = input.awayMs ?? 0;
  if (away >= 60_000) {
    const points = Math.min(15, Math.floor(away / 60_000) * 5);
    reasons.push({ kind: 'long_absence', count: 1, points, text: `Away from the exam screen for ${Math.round(away / 60_000)} minute${Math.round(away / 60_000) === 1 ? '' : 's'} in total.` });
  }
  reasons.sort((a, b) => b.points - a.points);
  const score = Math.min(100, reasons.reduce((a, r) => a + r.points, 0));
  const level = levelOf(score);
  const notes = [...new Set(caveats)];
  if (input.practice) notes.push('This sitting was in browser practice mode, which cannot be locked: treat signals with extra care.');
  const summary = reasons.length === 0
    ? 'Nothing unusual was recorded.'
    : `${LEVEL_LABEL[level]}: ${reasons.slice(0, 3).map((r) => r.text.replace(/\.$/, '')).join('; ')}. These are reasons to talk to the student, not proof of anything.`;
  return { score, level, reasons, caveats: notes, summary, action: 'none' };
}

export function scoreEvents(events: RawEvent[], practice = false): ReviewScore {
  return scoreSession({ counts: countsFromEvents(events.filter((e) => !BENIGN.includes(e.kind as SignalKind))), awayMs: awayMsFromEvents(events), practice });
}

// ───────────── rapid answers ─────────────
export interface AnswerTiming { qid: string; /** ms since the exam began when the answer was first typed/chosen */ atMs: number; /** characters in the question text */ textLen: number }
/**
 * An answer is "rapid" when it arrives sooner after the previous one than a person could read the question
 * (about 25 ms per character, at least 1.5 s). Flags only a run of `minRun` or more, so quick students are not flagged for a few.
 */
export function detectRapidAnswers(timings: AnswerTiming[], minRun = 5): { flagged: boolean; rapid: number; longestRun: number } {
  const t = [...timings].sort((a, b) => a.atMs - b.atMs);
  let rapid = 0, run = 0, longest = 0;
  for (let i = 1; i < t.length; i++) {
    const gap = t[i].atMs - t[i - 1].atMs;
    const needed = Math.max(1500, t[i].textLen * 25);
    if (gap < needed) { rapid++; run++; longest = Math.max(longest, run); } else run = 0;
  }
  return { flagged: longest >= minRun, rapid, longestRun: longest };
}

// ───────────── similarity (rows come from SQL exam_similarity) ─────────────
export interface SimilarityPair { name_a: string; name_b: string; seat_a?: string | null; seat_b?: string | null; same_wrong: number; wrong_a: number; wrong_b: number; ratio: number; expected_by_chance: number; note: string }
export function similarityStrength(p: Pick<SimilarityPair, 'same_wrong' | 'expected_by_chance' | 'ratio'>): 'weak' | 'notable' | 'strong' {
  const excess = p.same_wrong - (p.expected_by_chance ?? 0);
  if (p.ratio >= 0.9 && excess >= 4) return 'strong';
  if (p.ratio >= 0.75 && excess >= 2) return 'notable';
  return 'weak';
}
