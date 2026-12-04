// Small authoring helpers for the demo lessons. A narration is written as alternating pieces of speech and
// board commands; each command is pinned to the word that is spoken right after it, so the `at` word index
// can never drift out of step with the text.
import type { BoardCommandInput, Explanation, Question, Segment, SegmentKind, TimedCommand } from '../types.ts';

type Colour = 'ink' | 'blue' | 'red' | 'green' | 'orange' | 'purple' | 'grey';
type Pt = [number, number];
export type Part = string | BoardCommandInput;

const count = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** say('Look at this pizza.', cmd, 'It has four slices.') → narration + commands timed to the words. */
export function say(...parts: Part[]): Explanation {
  const spoken: string[] = [];
  const pending: { at: number; cmd: BoardCommandInput }[] = [];
  let n = 0;
  for (const p of parts) {
    if (typeof p === 'string') { const t = p.trim(); if (t) { spoken.push(t); n += count(t); } }
    else pending.push({ at: n, cmd: p });
  }
  const last = Math.max(0, n - 1);
  const commands: TimedCommand[] = pending.map((c) => ({ at: Math.min(c.at, last), cmd: c.cmd }));
  return { narration: spoken.join(' '), commands };
}

type Extra = Pick<Segment, 'alt' | 'translations' | 'question' | 'sources'>;
export function seg(id: string, kind: SegmentKind, title: string, body: Explanation, extra: Extra = {}): Segment {
  return { id, kind, title, ...body, ...extra };
}
export function alt(style: NonNullable<Segment['alt']>[number]['style'], body: Explanation): NonNullable<Segment['alt']>[number] {
  return { style, ...body };
}
export const syllabus = (ref: string, label?: string): NonNullable<Segment['sources']> => [{ type: 'syllabus', ref, ...(label ? { label } : {}) }];

// ── command shorthands (board is 1600 × 900) ──
type TextOpts = { id?: string; size?: number; colour?: Colour; width?: number; style?: 'handwriting' | 'print'; speed?: number };
export const page = (title: string): BoardCommandInput => ({ type: 'page.new', title });
export const text = (content: string, at: Pt, o: TextOpts = {}): BoardCommandInput => ({ type: 'text.write', content, at, ...o });
export const math = (latex: string, at: Pt, o: { id?: string; size?: number; colour?: Colour } = {}): BoardCommandInput => ({ type: 'math.write', latex, at, ...o });
export const steps = (rows: [latex: string, reason?: string][], at: Pt, o: { id?: string; size?: number; colour?: Colour } = {}): BoardCommandInput =>
  ({ type: 'math.write', steps: rows.map(([latex, reason]) => (reason ? { latex, reason } : { latex })), at, ...o });
export const arrow = (from: Pt, to: Pt, o: { id?: string; label?: string; colour?: Colour } = {}): BoardCommandInput => ({ type: 'arrow', from, to, ...o });
type ShapeOpts = { id?: string; colour?: Colour; fill?: string; dashed?: boolean; label?: string };
type ShapeKind = 'line' | 'polyline' | 'polygon' | 'rect' | 'circle' | 'ellipse' | 'arc';
export const shape = (kind: ShapeKind, points: Pt[], o: ShapeOpts = {}): BoardCommandInput => ({ type: 'shape.draw', shape: kind, points, ...o });
export const highlight = (target: string, colour?: Colour): BoardCommandInput => ({ type: 'highlight', target, ...(colour ? { colour } : {}) });
export const circle = (target: string, colour?: Colour): BoardCommandInput => ({ type: 'circle', target, ...(colour ? { colour } : {}) });
export const underline = (target: string, colour?: Colour): BoardCommandInput => ({ type: 'underline', target, ...(colour ? { colour } : {}) });
export const erase = (target: string): BoardCommandInput => ({ type: 'erase', target });
export const table = (rows: string[][], at: Pt, o: { id?: string; colWidth?: number; header?: boolean } = {}): BoardCommandInput => ({ type: 'table.draw', rows, at, ...o });
export const diagram = (libraryId: string, at: Pt, size: Pt, labels: string[] = [], id?: string): BoardCommandInput =>
  ({ type: 'diagram.insert', libraryId, at, size, labels, ...(id ? { id } : {}) });
/** The quick-check card for a question; it is 760 wide. */
export const poll = (questionId: string, at: Pt = [420, 200]): BoardCommandInput => ({ type: 'poll.show', questionId, at });

// ── question shorthands ──
type QExtra = { hint: string; explain: string; skill: string; marks?: number };
export const mcq = (id: string, textOf: string, options: string[], answer: string, x: QExtra): Question =>
  ({ id, type: 'mcq', text: textOf, options, answer, hint: x.hint, explain: x.explain, skill: x.skill, marks: x.marks ?? 1 });
export const numeric = (id: string, textOf: string, answer: string, x: QExtra): Question =>
  ({ id, type: 'numeric', text: textOf, answer, hint: x.hint, explain: x.explain, skill: x.skill, marks: x.marks ?? 1 });
export const short = (id: string, textOf: string, answer: string, x: QExtra): Question =>
  ({ id, type: 'short', text: textOf, answer, hint: x.hint, explain: x.explain, skill: x.skill, marks: x.marks ?? 1 });
export const stepsQ = (id: string, textOf: string, answer: string, rubric: [step: string, marks: number, expect: string][], x: Omit<QExtra, 'marks'>): Question =>
  ({ id, type: 'steps', text: textOf, answer, rubric: rubric.map(([step, marks, expect]) => ({ step, marks, expect })), hint: x.hint, explain: x.explain, skill: x.skill, marks: rubric.reduce((s, r) => s + r[1], 0) });
/** Attaches the fix-it "similar" question (its id is `<id>-sim`). */
export const withSimilar = (q: Question, similar: Question): Question => ({ ...q, similar: { ...similar, id: `${q.id}-sim` } });
export const byId = (qs: Question[]): Record<string, Question> => Object.fromEntries(qs.map((q) => [q.id, q]));
