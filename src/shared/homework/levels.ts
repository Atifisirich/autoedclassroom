// Homework levels, minutes budget and question validation. Pure TypeScript (browser, tests, Deno).
import type { Question } from '../types.ts';

export type Level = 'support' | 'core' | 'stretch';
export const LEVELS: Level[] = ['support', 'core', 'stretch'];

/** Same thresholds as classroom.student_level() in the database: no evidence -> core. */
export function levelForMastery(mastery: Record<string, number> | number[] | null | undefined): Level {
  const v = (Array.isArray(mastery) ? mastery : Object.values(mastery ?? {})).filter((n) => typeof n === 'number' && Number.isFinite(n));
  if (v.length === 0) return 'core';
  const avg = v.reduce((a, b) => a + b, 0) / v.length;
  return avg < 0.45 ? 'support' : avg >= 0.75 ? 'stretch' : 'core';
}

/** A level for one child: a skill-specific score wins over the child's overall level. */
export function levelFor(snap: { level?: Level; mastery?: Record<string, number> }, skill?: string): Level {
  if (skill && typeof snap.mastery?.[skill] === 'number') return levelForMastery([snap.mastery[skill]]);
  return snap.level ?? levelForMastery(snap.mastery);
}

const MIN_PER_TYPE: Record<Question['type'], number> = { mcq: 1, numeric: 2, short: 2, steps: 4, long: 6 };
export const estimateMinutes = (q: Pick<Question, 'type' | 'marks'>): number => (MIN_PER_TYPE[q.type] ?? 2) + Math.max(0, (q.marks ?? 1) - 1) * 0.5;

/** Keeps questions, in order, while the total stays within the budget. At least one is kept when it fits at all. */
export function capByMinutes(questions: Question[], maxMinutes: number): { kept: Question[]; minutes: number; dropped: number } {
  const kept: Question[] = []; let minutes = 0;
  for (const q of questions) {
    const m = estimateMinutes(q);
    if (minutes + m > maxMinutes + 1e-9) continue;
    kept.push(q); minutes += m;
  }
  return { kept, minutes: Math.round(minutes * 10) / 10, dropped: questions.length - kept.length };
}

/** Minutes that may still be given to a class on a day. */
export const minutesLeft = (capPerDay: number, used: number): number => Math.max(0, Math.floor(capPerDay - used));

/** null when the question is usable, else the reason. Mirrors what grade.ts needs to mark it. */
export function questionProblem(q: unknown): string | null {
  const x = q as Partial<Question> | null;
  if (!x || typeof x !== 'object') return 'not an object';
  if (typeof x.id !== 'string' || !x.id) return 'missing id';
  if (!['mcq', 'numeric', 'short', 'steps', 'long'].includes(x.type as string)) return `bad type on ${x.id}`;
  if (typeof x.text !== 'string' || !x.text.trim()) return `empty text on ${x.id}`;
  if (typeof x.marks !== 'number' || !(x.marks > 0)) return `bad marks on ${x.id}`;
  if (x.type === 'mcq') {
    if (!Array.isArray(x.options) || x.options.length < 2) return `mcq needs options on ${x.id}`;
    if (typeof x.answer !== 'string' || !x.options.includes(x.answer)) return `mcq answer is not an option on ${x.id}`;
  }
  if (x.type === 'numeric' && !(typeof x.answer === 'string' && x.answer.trim() !== '' && Number.isFinite(Number(x.answer.replace(/,/g, ''))))) return `numeric answer on ${x.id}`;
  if ((x.type === 'short' || x.type === 'steps') && !(typeof x.answer === 'string' && x.answer.trim())) return `missing answer on ${x.id}`;
  if (x.type === 'long' && !(x.rubric?.length || x.answer)) return `long needs a rubric on ${x.id}`;
  return null;
}
export const isValidQuestion = (q: unknown): q is Question => questionProblem(q) === null;
