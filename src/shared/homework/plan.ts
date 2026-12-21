// Turns what was taught (lesson script or blueprint) into three levels of homework within a minutes budget.
import type { Question } from '../types.ts';
import { capByMinutes, isValidQuestion, LEVELS, levelFor, minutesLeft, type Level } from './levels.ts';

export interface HomeworkSource {
  title: string; subject: string; grade?: number;
  /** In-lesson check questions by id. */
  checks?: Record<string, Question>;
  worksheetQuestions?: Record<string, Question>;
  worksheets?: { support: string[]; core: string[]; stretch: string[] };
  skills?: { id: string; name: string; nodeId?: string }[];
}
export interface SnapLite { student_id: string; level?: Level; mastery?: Record<string, number> }
export interface HomeworkPlan {
  levels: Record<Level, Question[]>;
  minutes: Record<Level, number>;
  budget: number;
  assign: Record<string, Level>;
  dropped: number;
}
export class PlanError extends Error { constructor(public code: 'no_questions' | 'no_minutes', message: string) { super(message); } }

const uniq = (qs: Question[]): Question[] => { const seen = new Set<string>(); return qs.filter((q) => (seen.has(q.id) ? false : (seen.add(q.id), true))); };
const hard = (q: Question) => (q.type === 'long' ? 3 : q.type === 'steps' ? 2 : 1) * 10 + q.marks;

/** Which questions go to which level. Uses the lesson's own support/core/stretch lists when it has them. */
export function splitLevels(src: HomeworkSource, nPerLevel: number): Record<Level, Question[]> {
  const pool = uniq([...Object.values(src.worksheetQuestions ?? {}), ...Object.values(src.checks ?? {})].filter(isValidQuestion));
  const byId = new Map(pool.map((q) => [q.id, q]));
  const listed = (ids?: string[]) => uniq((ids ?? []).map((id) => byId.get(id)).filter((q): q is Question => !!q));
  let out: Record<Level, Question[]>;
  const w = src.worksheets;
  if (w && (listed(w.support).length || listed(w.core).length || listed(w.stretch).length)) {
    out = { support: listed(w.support), core: listed(w.core), stretch: listed(w.stretch) };
  } else {
    const sorted = [...pool].sort((a, b) => hard(a) - hard(b));
    out = {
      support: sorted.filter((q) => q.type === 'mcq' || q.type === 'numeric' || q.type === 'short'),
      core: sorted.filter((q) => q.type !== 'long'),
      stretch: [...sorted].reverse().filter((q) => q.type === 'steps' || q.type === 'long' || q.marks >= 2),
    };
  }
  // a level that ended up empty borrows from the nearest level so every child gets homework
  if (!out.core.length) out.core = out.support.length ? out.support : out.stretch;
  if (!out.support.length) out.support = out.core;
  if (!out.stretch.length) out.stretch = out.core;
  return { support: out.support.slice(0, nPerLevel), core: out.core.slice(0, nPerLevel), stretch: out.stretch.slice(0, nPerLevel) };
}

export function planHomework(src: HomeworkSource, snaps: SnapLite[], o: { nPerLevel?: number; requestedMinutes?: number; capPerDay: number; usedToday: number; minMinutes?: number }): HomeworkPlan {
  const left = minutesLeft(o.capPerDay, o.usedToday);
  const budget = Math.min(o.requestedMinutes ?? 20, left);
  if (budget < (o.minMinutes ?? 5)) throw new PlanError('no_minutes', `This class already has ${o.usedToday} of ${o.capPerDay} homework minutes for that day.`);
  const split = splitLevels(src, Math.max(1, Math.min(o.nPerLevel ?? 5, 10)));
  const levels = {} as Record<Level, Question[]>; const minutes = {} as Record<Level, number>; let dropped = 0;
  for (const lv of LEVELS) { const c = capByMinutes(split[lv], budget); levels[lv] = c.kept; minutes[lv] = c.minutes; dropped += c.dropped; }
  if (LEVELS.every((lv) => levels[lv].length === 0)) throw new PlanError('no_questions', 'There are no usable questions in this lesson to make homework from.');
  const mainSkill = src.skills?.[0]?.id;
  const assign: Record<string, Level> = {};
  for (const s of snaps) { const lv = levelFor(s, mainSkill); assign[s.student_id] = levels[lv].length ? lv : levels.core.length ? 'core' : LEVELS.find((l) => levels[l].length)!; }
  return { levels, minutes, budget, assign, dropped };
}
