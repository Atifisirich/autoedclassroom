// The Class Teacher Agent's live decisions, as pure functions (no network, no DOM) so every branch is tested.
import type { LessonScript, Question, Segment, SegmentKind } from '../../shared/types';
import type { SessionMode } from '../../lib/api';

export const PACE_MIN = 0.7;
export const PACE_MAX = 1.15;
export const LOST_STEP = 0.15;
export const LOST_COOLDOWN_MS = 90_000;
export const DEFAULT_LOST_THRESHOLD = 0.25;

export type PollKind = 'prior' | 'check' | 'exit' | 'you_try';
export function pollKindFor(kind: SegmentKind): PollKind {
  if (kind === 'prior') return 'prior';
  if (kind === 'exit') return 'exit';
  if (kind === 'you_try') return 'you_try';
  return 'check';
}
/** How long the class gets to answer on their tablets. */
export function pollSeconds(q: Pick<Question, 'type'> | null | undefined): number {
  return !q || q.type === 'mcq' ? 30 : 45;
}

export type PaceAction = 'continue' | 'reteach_alt' | 'revise_prereq' | 'reteach_flag';
export interface PaceDecision {
  action: PaceAction;
  /** What the teacher says to the class. */
  say: string;
  /** Speed for the re-teach (only for revise_prereq). */
  pace?: number;
  /** Write a flag in the class record for the mentor / coordinator. */
  flag: boolean;
  band: 'no_answers' | 'high' | 'middle' | 'low';
}
/**
 * What to do after a quick check. `accuracy` = correct ÷ answered (0..1), or null when nobody answered.
 * ≥ 70 % → praise and carry on; 40–70 % → explain once more another way; < 40 % on the opening "what do you
 * remember" check → revise the earlier idea slowly; < 40 % otherwise → re-teach and flag it.
 */
export function decidePace(input: { accuracy: number | null; kind: PollKind | string }): PaceDecision {
  const { accuracy, kind } = input;
  if (accuracy == null || Number.isNaN(accuracy)) return { action: 'continue', say: 'Let us look at the answer together.', flag: false, band: 'no_answers' };
  if (accuracy >= 0.7) return { action: 'continue', say: accuracy >= 0.9 ? 'Excellent, almost everyone got it. Let us move on.' : 'Well done, most of you got it. Let us move on.', flag: false, band: 'high' };
  if (accuracy >= 0.4) return { action: 'reteach_alt', say: 'Some of us are not sure yet. Let me explain it once more, in a different way.', flag: false, band: 'middle' };
  if (kind === 'prior') return { action: 'revise_prereq', say: 'It looks like we need to revise the earlier idea first. Let us go over it slowly.', pace: 0.8, flag: false, band: 'low' };
  return { action: 'reteach_flag', say: 'This one was tricky for many of us. That is all right. Let us learn it again, step by step.', flag: true, band: 'low' };
}

/** "I'm lost" rule: enough of the class is lost (and we have not just slowed down) → slow down and re-explain. */
export function lostDecision(input: { count: number; total: number; threshold?: number | null; pace: number; now: number; lastAt?: number | null }): { trigger: boolean; ratio: number; pace: number } {
  const threshold = input.threshold && input.threshold > 0 ? input.threshold : DEFAULT_LOST_THRESHOLD;
  const ratio = input.total > 0 ? input.count / input.total : 0;
  const cooling = input.lastAt != null && input.now - input.lastAt < LOST_COOLDOWN_MS;
  if (input.total <= 0 || input.count <= 0 || ratio < threshold || cooling) return { trigger: false, ratio, pace: input.pace };
  return { trigger: true, ratio, pace: Math.max(PACE_MIN, round2(input.pace - LOST_STEP)) };
}

/** Pace rises slowly: after two checks in a row at 85 % or better, go a little faster (never above 1.15). */
export function paceAfterPolls(accuracies: (number | null)[], pace: number): number {
  const last = accuracies.slice(-2);
  if (last.length < 2 || last.some((a) => a == null || a < 0.85)) return pace;
  return Math.min(PACE_MAX, round2(pace + 0.05));
}
const round2 = (n: number) => Math.round(n * 100) / 100;

export function paceLabel(pace: number): string {
  if (pace <= 0.8) return 'Slow and steady';
  if (pace < 0.97) return 'A little slower';
  if (pace <= 1.03) return 'Normal pace';
  return 'A little faster';
}

/** The teaching step a question belongs to: the nearest earlier `step` (else worked example, else anything taught). */
export function precedingStep(segments: Segment[], index: number): number {
  for (let i = index - 1; i >= 0; i--) if (segments[i].kind === 'step') return i;
  for (let i = index - 1; i >= 0; i--) if (segments[i].kind === 'worked' || segments[i].kind === 'hook') return i;
  return -1;
}

/** "Give a harder example": a worked example not shown yet, else a stretch "you try" not shown yet. */
export function findHarder(script: Pick<LessonScript, 'segments' | 'worksheets'>, shown: Set<number>, current: number): number {
  const segs = script.segments;
  const order = [...segs.keys()].filter((i) => i > current).concat([...segs.keys()].filter((i) => i < current));
  const worked = order.find((i) => segs[i].kind === 'worked' && !shown.has(i));
  if (worked != null) return worked;
  const stretchIds = new Set(script.worksheets?.stretch ?? []);
  const isStretch = (s: Segment) => s.kind === 'you_try' && (/stretch|challenge|harder|extension/i.test(`${s.id} ${s.title}`) || (!!s.question && stretchIds.has(s.question)));
  const stretch = order.find((i) => isStretch(segs[i]) && !shown.has(i));
  return stretch ?? -1;
}

export interface ModeRules {
  label: string;
  /** The AI moves from one part to the next by itself. */
  autoAdvance: boolean;
  /** Only these kinds of parts are played (null = all). */
  kinds: SegmentKind[] | null;
  banner: ((mentor: string) => string) | null;
  drill: boolean;
}
export const MODES: Record<SessionMode, ModeRules> = {
  full_teach: { label: 'Full teach', autoAdvance: true, kinds: null, banner: null, drill: false },
  co_teach: { label: 'Co-teach', autoAdvance: false, kinds: null, banner: null, drill: false },
  practice: { label: 'Practice', autoAdvance: false, kinds: null, banner: null, drill: true },
  revision: { label: 'Revision', autoAdvance: true, kinds: ['recap', 'worked', 'check', 'exit'], banner: null, drill: false },
  substitution: { label: 'Substitution', autoAdvance: true, kinds: null, banner: (m) => `Covering period — AI teacher with ${m}`, drill: false },
  lab: { label: 'Lab', autoAdvance: false, kinds: null, banner: () => 'Safety first — follow your mentor', drill: false },
};
export const MODE_ORDER: SessionMode[] = ['full_teach', 'co_teach', 'practice', 'revision', 'substitution', 'lab'];
export const MODE_HELP: Record<SessionMode, string> = {
  full_teach: 'The AI teacher takes the whole period. You manage the room.',
  co_teach: 'You lead. Tap any step and the AI draws and explains it.',
  practice: 'Quick-fire questions with house points.',
  revision: 'Recap, worked examples and checks only.',
  substitution: 'Covering period for an absent teacher.',
  lab: 'One step at a time. Nothing moves until you say so.',
};
export function isSessionMode(v: string | null | undefined): v is SessionMode { return !!v && v in MODES; }

/** Next part allowed in this mode at or after `from` (-1 when there is none). */
export function nextAllowed(segments: Segment[], from: number, kinds: SegmentKind[] | null): number {
  for (let i = Math.max(0, from); i < segments.length; i++) if (!kinds || kinds.includes(segments[i].kind)) return i;
  return -1;
}
export function prevAllowed(segments: Segment[], from: number, kinds: SegmentKind[] | null): number {
  for (let i = Math.min(segments.length - 1, from); i >= 0; i--) if (!kinds || kinds.includes(segments[i].kind)) return i;
  return -1;
}

/** Questions for a practice drill: those used in the lesson first, then the rest; only ones a tablet can answer. */
export function drillQuestions(script: Pick<LessonScript, 'segments' | 'questions'>): Question[] {
  const seen = new Set<string>(); const out: Question[] = [];
  const add = (id?: string) => { if (!id || seen.has(id)) return; const q = script.questions[id]; if (q) { seen.add(id); out.push(q); } };
  script.segments.forEach((s) => add(s.question));
  Object.keys(script.questions).forEach(add);
  return out;
}

/** House points for a drill round: one point for every student of the house who answered in time. Never per student. */
export function housePoints(roster: { id: string; house: string | null }[], waitingIds: string[] | null, prev: Record<string, number> = {}): Record<string, number> {
  const out = { ...prev };
  if (!waitingIds) return out;
  const waiting = new Set(waitingIds);
  for (const s of roster) { if (!s.house) continue; out[s.house] = (out[s.house] ?? 0) + (waiting.has(s.id) ? 0 : 1); }
  return out;
}

export const KIND_LABEL: Record<SegmentKind, string> = { hook: 'Opening', prior: 'What we know', step: 'Step', worked: 'Worked example', you_try: 'You try', check: 'Quick check', recap: 'Recap', exit: 'Exit question' };
export const LANG_LABEL: Record<'en' | 'hi' | 'te', string> = { en: 'English', hi: 'हिन्दी', te: 'తెలుగు' };

export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}
/** A friendly name for the adult in the room from their login email. */
export function mentorName(email: string | null | undefined): string {
  if (!email) return 'your mentor';
  const first = email.split('@')[0].split(/[._-]+/).filter(Boolean).map((p) => p.charAt(0).toUpperCase() + p.slice(1));
  return first.join(' ') || 'your mentor';
}
