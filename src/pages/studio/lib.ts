// Pure helpers for the lesson studio — unit tested in lib.test.ts.
import type { BoardCommandInput, BoardCommandType, LessonScript, Question, Segment, SegmentKind } from '../../shared/types';

export interface SyllabusLike { id: string; parent_id: string | null; seq: number; name: string; kind: 'chapter' | 'topic' | 'skill'; subject: string; grade: number }
export type TreeNode<T extends SyllabusLike = SyllabusLike> = T & { children: TreeNode<T>[] };
/** Chapters → topics → skills, ordered by `seq`. Nodes whose parent is missing become roots (never dropped). */
export function buildSyllabusTree<T extends SyllabusLike>(nodes: T[]): TreeNode<T>[] {
  const map = new Map<string, TreeNode<T>>();
  for (const n of nodes) map.set(n.id, { ...n, children: [] });
  const roots: TreeNode<T>[] = [];
  for (const n of map.values()) {
    const parent = n.parent_id && n.parent_id !== n.id ? map.get(n.parent_id) : undefined;
    (parent ? parent.children : roots).push(n);
  }
  const sort = (l: TreeNode<T>[]) => { l.sort((a, b) => a.seq - b.seq || a.name.localeCompare(b.name)); l.forEach((c) => sort(c.children)); };
  sort(roots);
  return roots;
}
export interface ScriptLike { id: string; node_id: string | null; status: string }
const STATUS_RANK: Record<string, number> = { checked: 4, in_review: 3, draft: 2, retired: 1 };
/** The most advanced lesson for a syllabus topic (checked beats in review beats draft). */
export function bestLessonFor<S extends ScriptLike>(nodeId: string, scripts: S[]): S | null {
  let best: S | null = null;
  for (const s of scripts) if (s.node_id === nodeId && (!best || (STATUS_RANK[s.status] ?? 0) > (STATUS_RANK[best.status] ?? 0))) best = s;
  return best;
}
export interface Coverage { key: string; subject: string; grade: number; total: number; checked: number; share: number }
/** Topics with a checked lesson / all topics, per grade + subject. */
export function coverage(nodes: SyllabusLike[], scripts: ScriptLike[]): Coverage[] {
  const checked = new Set(scripts.filter((s) => s.status === 'checked' && s.node_id).map((s) => s.node_id as string));
  const out = new Map<string, Coverage>();
  for (const n of nodes) {
    if (n.kind !== 'topic') continue;
    const key = `${n.grade}|${n.subject}`;
    const c = out.get(key) ?? { key, subject: n.subject, grade: n.grade, total: 0, checked: 0, share: 0 };
    c.total++; if (checked.has(n.id)) c.checked++;
    out.set(key, c);
  }
  return [...out.values()].map((c) => ({ ...c, share: c.total ? c.checked / c.total : 0 })).sort((a, b) => a.grade - b.grade || a.subject.localeCompare(b.subject));
}
export const coverageTotal = (rows: Coverage[]) => { const total = rows.reduce((s, r) => s + r.total, 0); const checked = rows.reduce((s, r) => s + r.checked, 0); return { total, checked, share: total ? checked / total : 0 }; };

export const SCRIPT_STATUS_LABEL: Record<string, string> = { draft: 'Draft', in_review: 'In review', checked: 'Checked', retired: 'Retired' };
export const SCRIPT_STATUS_TONE: Record<string, string> = { draft: '', in_review: 'amber', checked: 'green', retired: 'red' };
export const SEGMENT_KINDS: SegmentKind[] = ['hook', 'prior', 'step', 'worked', 'you_try', 'check', 'recap', 'exit'];
export const KIND_LABEL: Record<SegmentKind, string> = { hook: 'Hook', prior: 'Prior knowledge', step: 'Explain step', worked: 'Worked example', you_try: 'You try', check: 'Quick check', recap: 'Recap', exit: 'Exit question' };

/** Which review buttons to show. Only reviewers can mark a lesson as checked. */
export function reviewActions(p: { status: string; shared: boolean; isReviewer: boolean; checksOk: boolean; dirty: boolean }) {
  const off = { submit: false, submitWhy: '', approve: false, reject: false, retire: false };
  if (p.shared) return off;
  const submitWhy = p.dirty ? 'Save your changes first.' : !p.checksOk ? 'Fix the errors found by the automatic checks first.' : '';
  return {
    submit: p.status === 'draft', submitWhy: p.status === 'draft' ? submitWhy : '',
    approve: p.status === 'in_review' && p.isReviewer && !p.dirty, reject: p.status === 'in_review' && p.isReviewer,
    retire: (p.status === 'checked' || p.status === 'in_review' || p.status === 'draft') && p.isReviewer,
  };
}

// ───────────── script editing
export function moveItem<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return list;
  const out = list.slice(); [out[i], out[j]] = [out[j], out[i]]; return out;
}
export function uniqueId(prefix: string, taken: Iterable<string>): string {
  const set = new Set(taken); let i = 1;
  while (set.has(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}
export function newSegment(kind: SegmentKind, taken: Iterable<string>): Segment {
  return { id: uniqueId('s', taken), kind, title: KIND_LABEL[kind], narration: '', commands: [] };
}
export function wordList(text: string): string[] { return text.trim().split(/\s+/).filter(Boolean); }
/** Problems with command timing in one explanation (index past the last word, out of order). */
export function timingProblems(narration: string, commands: { at: number }[]): string[] {
  const n = wordList(narration).length; const out: string[] = [];
  commands.forEach((c, i) => {
    if (!Number.isInteger(c.at) || c.at < 0) out.push(`Command ${i + 1}: the word position must be 0 or more.`);
    else if (c.at > Math.max(0, n - 1)) out.push(`Command ${i + 1} is set to word ${c.at}, but the narration has only ${n} words.`);
  });
  return out;
}
/** A sensible starting point for each board command type. */
export function commandTemplate(type: BoardCommandType): BoardCommandInput {
  switch (type) {
    case 'page.new': return { type, title: 'New page' };
    case 'page.goto': return { type, page: 0 };
    case 'text.write': return { type, id: 't1', content: 'Write here', at: [120, 140], size: 44 };
    case 'math.write': return { type, id: 'm1', latex: 'a^2 + b^2 = c^2', at: [120, 260] };
    case 'shape.draw': return { type, id: 'sh1', shape: 'rect', points: [[200, 300], [600, 520]], colour: 'blue' };
    case 'arrow': return { type, from: [300, 400], to: [520, 400], label: '' };
    case 'highlight': return { type, target: 't1', colour: 'orange' };
    case 'circle': return { type, target: 't1', colour: 'red' };
    case 'underline': return { type, target: 't1', colour: 'blue' };
    case 'graph.plot': return { type, id: 'g1', at: [860, 160], fns: [{ expr: 'x^2', colour: 'blue', label: 'y = x²' }], axes: { x: [-5, 5], y: [-2, 10] } };
    case 'geometry.construct': return { type, id: 'geo1', at: [860, 160], elements: [{ el: 'point', parents: [0, 0], name: 'A' }, { el: 'point', parents: [3, 0], name: 'B' }, { el: 'segment', parents: ['A', 'B'] }] };
    case 'diagram.insert': return { type, id: 'd1', libraryId: 'plant_cell', at: [900, 200], labels: [] };
    case 'image.insert': return { type, id: 'img1', assetId: '', at: [900, 200], caption: '' };
    case 'sim.start': return { type, id: 'sim1', simId: 'fraction_pizza', at: [860, 200], params: {} };
    case 'table.draw': return { type, id: 'tb1', at: [120, 320], rows: [['Heading 1', 'Heading 2'], ['', '']] };
    case 'numberline': return { type, id: 'nl1', at: [200, 600], min: 0, max: 10, marks: [{ value: 3, label: '3' }], jumps: [] };
    case 'venn': return { type, id: 'v1', at: [480, 240], sets: [{ label: 'A', items: [] }, { label: 'B', items: [] }], both: [] };
    case 'timeline': return { type, id: 'tl1', at: [160, 500], events: [{ when: '1857', label: 'Event' }] };
    case 'zoom': return { type, region: [100, 100, 800, 450] };
    case 'erase': return { type, target: 't1' };
    case 'clear': return { type };
    case 'poll.show': return { type, questionId: '' };
    case 'student_work.show': return { type, submissionId: '', text: '' };
    case 'recap.build': return { type, points: [] };
    case 'stroke': return { type, points: [[200, 200], [260, 240], [320, 200]], colour: 'red' };
    case 'pointer.move': return { type, target: 't1' };
  }
}
export const emptyChecks = () => ({ ok: false, errors: ['Automatic checks have not run yet.'], warnings: [], stats: { segments: 0, commands: 0, words: 0, minutes: 0 } });
/** A school copy of a shared-library lesson (deep copy so the original is never touched). */
export function copyScript(script: LessonScript, title?: string): LessonScript {
  const c = JSON.parse(JSON.stringify(script)) as LessonScript;
  if (title) c.title = title;
  return c;
}
export const WORKSHEET_LEVELS = ['support', 'core', 'stretch'] as const;
export type WorksheetLevel = (typeof WORKSHEET_LEVELS)[number];
/** Questions on one worksheet level, resolved from worksheetQuestions first, then the lesson's own questions. */
export function worksheetItems(script: LessonScript, level: WorksheetLevel): { id: string; q: Question | null }[] {
  return (script.worksheets?.[level] ?? []).map((id) => ({ id, q: script.worksheetQuestions?.[id] ?? script.questions?.[id] ?? null }));
}

// ───────────── teacher upskilling
export const TEACHING_MOVES: Record<SegmentKind, { move: string; why: string }> = {
  hook: { move: 'Open with a hook', why: 'A question or everyday puzzle gives the class a reason to listen before any content starts.' },
  prior: { move: 'Check what they already know', why: 'New ideas stick to old ones. If the earlier idea is shaky, fix it now rather than build on it.' },
  step: { move: 'Explain one small step', why: 'One idea at a time, written on the board as it is said. Notice there are two other explanations ready — an analogy and a diagram or example — because the first explanation never works for everyone.' },
  worked: { move: 'Work an example aloud', why: 'Students see every line and the reason for it, so they can copy the thinking and not just the answer.' },
  you_try: { move: 'Hand over: “you try”', why: 'Students attempt a similar problem straight away. Watching is not learning; doing is.' },
  check: { move: 'Check for understanding', why: 'A quick question to the whole class shows who is with you. Below the threshold, re-explain a different way before moving on.' },
  recap: { move: 'Recap in the students’ words', why: 'Pulling the key points together at the end is what students will remember tomorrow.' },
  exit: { move: 'Exit question', why: 'One last question decides tomorrow’s plan: who needs support, who is ready to stretch.' },
};
export const SELF_CHECK = [
  { id: 'hook', label: 'I opened with a clear hook or question', tip: 'Start with a question or an everyday example before any definition — give the class a reason to listen.' },
  { id: 'check', label: 'I checked understanding before moving on', tip: 'Stop after each idea and ask one quick question to the whole class, not only to raised hands.' },
  { id: 'example', label: 'I used an example the class knows from daily life', tip: 'Tie the idea to something local and familiar — the market, cricket, the school bus.' },
  { id: 'board', label: 'I wrote the steps on the board as I spoke', tip: 'Write each step as you say it; students should be able to follow from the board alone.' },
  { id: 'pace', label: 'My pace gave students time to think', tip: 'Pause for three seconds after every question. Slower is almost always better.' },
] as const;
export type SelfCheckId = (typeof SELF_CHECK)[number]['id'];
/** Feedback written from the self-check rubric (no AI call — works offline). */
export function rubricFeedback(ticks: Partial<Record<SelfCheckId, boolean>>, note = ''): string {
  const done = SELF_CHECK.filter((r) => ticks[r.id]); const missed = SELF_CHECK.filter((r) => !ticks[r.id]);
  const lines: string[] = [];
  if (!missed.length) lines.push('Strong practice: you covered all five teaching moves.');
  else if (done.length >= 3) lines.push(`Good practice: ${done.length} of 5 teaching moves were in place.`);
  else lines.push(`A start: ${done.length} of 5 teaching moves were in place. Watch the lesson once more and try again.`);
  if (done.length) lines.push(`What went well: ${done.map((d) => d.label.replace(/^I /, '').replace(/^My /, 'your ')).join('; ')}.`);
  for (const m of missed) lines.push(`Next time: ${m.tip}`);
  if (note.trim().length > 0 && note.trim().length < 40) lines.push('Write a fuller self-note next time — two or three sentences on what you would change.');
  return lines.join('\n');
}
/** Up to `n` quiz questions from the lesson itself, auto-markable types first, in a stable order. */
export function quizPick(questions: Record<string, Question> | undefined, n = 5): Question[] {
  const all = Object.values(questions ?? {}).filter((q) => q && q.text);
  const auto = all.filter((q) => (q.type === 'mcq' || q.type === 'numeric' || q.type === 'short') && q.answer);
  const rest = all.filter((q) => !auto.includes(q) && q.answer);
  return [...auto, ...rest].slice(0, n);
}
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
export function quizCorrect(q: Question, given: string | undefined): boolean {
  if (!given || !q.answer) return false;
  if (q.type === 'numeric') { const a = Number(given), b = Number(q.answer); return Number.isFinite(a) && Number.isFinite(b) ? Math.abs(a - b) < 1e-6 : norm(given) === norm(q.answer); }
  return q.answer.split('|').some((alt) => norm(alt) === norm(given));
}
/** Score 0..1 over the picked questions. */
export function quizScore(qs: Question[], answers: Record<string, string>): number {
  if (!qs.length) return 0;
  return qs.filter((q) => quizCorrect(q, answers[q.id])).length / qs.length;
}
export const PASS_MARK = 0.8;
export type TrainingStatus = 'watching' | 'practised' | 'passed';
export function trainingStatus(p: { practised: boolean; quizScore: number | null }): TrainingStatus {
  if (p.quizScore != null && p.quizScore >= PASS_MARK) return 'passed';
  return p.practised || p.quizScore != null ? 'practised' : 'watching';
}
