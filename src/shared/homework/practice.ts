// A short practice set for the weak skill: the "similar" questions of what went wrong, then more of the same skill.
import type { Question, QuestionResult } from '../types.ts';
import { isValidQuestion } from './levels.ts';
import { weakSkill } from './card.ts';

export const PRACTICE_MAX = 5;

export function buildPracticeSet(items: Question[], results: QuestionResult[], max = PRACTICE_MAX): { skill: string | undefined; questions: Question[] } | null {
  const weak = weakSkill(items, results);
  if (!weak) return null;
  const out: Question[] = []; const seen = new Set<string>();
  const add = (q: Omit<Question, 'similar'> | undefined, id: string) => {
    if (!q || out.length >= max) return;
    const c: Question = { ...q, id, skill: q.skill ?? weak.id };
    delete (c as Partial<Question>).similar;
    if (!isValidQuestion(c) || seen.has(c.text)) return;
    seen.add(c.text); out.push(c);
  };
  for (const id of weak.wrongIds) { const q = items.find((x) => x.id === id); if (q?.similar) add(q.similar as Question, `${q.id}~p`); }
  for (const q of items) { if (out.length >= max) break; if ((q.skill ?? undefined) === weak.id && q.type !== 'long') add(q, `${q.id}~r`); }
  return out.length ? { skill: weak.id, questions: out } : null;
}

/** Re-check date: today (IST) plus `days`. */
export function recheckDate(days = 2, now = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  ist.setUTCDate(ist.getUTCDate() + days);
  return ist.toISOString().slice(0, 10);
}
