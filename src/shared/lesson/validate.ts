// Lesson script checker. A script must pass with zero errors before a reviewer can mark it `checked`.
// Errors block; warnings are advice for the reviewer. Pure TypeScript — runs in the browser, in tests and in Deno.
import { z } from 'zod';
import { BOARD_H, BOARD_W, BoardCommandSchema, words, type BoardCommand, type LessonScript, type Question, type ScriptChecks, type Segment } from '../types.ts';
import { safetyCheck } from '../safety.ts';
import { parseNumber } from '../grading/mathsteps.ts';

export const WORDS_PER_MINUTE = 150;
export const SECONDS_PER_QUESTION = 40;
export const SEGMENT_KINDS = ['hook', 'prior', 'step', 'worked', 'you_try', 'check', 'recap', 'exit'] as const;

const TimedCommandShape = z.object({ at: z.number(), cmd: z.unknown() });
const ExplanationShape = { narration: z.string(), commands: z.array(TimedCommandShape) };
const QuestionBase = {
  id: z.string(),
  type: z.enum(['mcq', 'numeric', 'short', 'steps', 'long']),
  text: z.string(),
  options: z.array(z.string()).optional(),
  answer: z.string().optional(),
  rubric: z.array(z.object({ step: z.string(), marks: z.number(), expect: z.string().optional() })).optional(),
  hint: z.string().optional(),
  explain: z.string().optional(),
  skill: z.string().optional(),
  marks: z.number(),
};
const QuestionShape = z.object({ ...QuestionBase, similar: z.object(QuestionBase).optional() });
const SegmentShape = z.object({
  id: z.string().min(1),
  kind: z.enum(SEGMENT_KINDS),
  title: z.string(),
  ...ExplanationShape,
  alt: z.array(z.object({ ...ExplanationShape, style: z.enum(['analogy', 'diagram', 'example', 'story', 'local']) })).optional(),
  translations: z.object({ hi: z.string().optional(), te: z.string().optional() }).optional(),
  question: z.string().optional(),
  sources: z.array(z.object({ type: z.enum(['textbook', 'syllabus', 'question_bank']), ref: z.string(), label: z.string().optional() })).optional(),
});
/** Shape of a v1 lesson script (board commands are checked one by one against BoardCommandSchema afterwards). */
export const LessonScriptShape = z.object({
  v: z.literal(1),
  title: z.string().min(1),
  board: z.string(),
  grade: z.number(),
  subject: z.string(),
  language: z.literal('en'),
  skills: z.array(z.object({ id: z.string(), name: z.string(), nodeId: z.string().optional() })),
  segments: z.array(SegmentShape),
  questions: z.record(z.string(), QuestionShape),
  worksheets: z.object({ support: z.array(z.string()), core: z.array(z.string()), stretch: z.array(z.string()) }).optional(),
  worksheetQuestions: z.record(z.string(), QuestionShape).optional(),
  recap: z.object({ points: z.array(z.string()) }),
  dinner: z.array(z.string()).optional(),
});

function pathText(path: PropertyKey[]): string {
  let out = '';
  for (const p of path) out += typeof p === 'number' ? `[${p}]` : out ? `.${String(p)}` : String(p);
  return out || 'script';
}
function issueText(issue: { path: PropertyKey[]; message: string }): string { return `${pathText(issue.path)}: ${issue.message}`; }

const TARGETING = new Set(['highlight', 'circle', 'underline', 'erase']);

/** Rough bounding box of what a command draws, in board units (null when it draws nothing at a fixed place). */
function extent(c: BoardCommand): [number, number, number, number] | null {
  const box = (x: number, y: number, w = 0, h = 0): [number, number, number, number] => [x, y, x + w, y + h];
  switch (c.type) {
    case 'text.write': return box(c.at[0], c.at[1], c.width ?? 0, c.size);
    case 'math.write': return box(c.at[0], c.at[1], 0, c.size * Math.max(1, c.steps?.length ?? 1));
    case 'graph.plot': case 'geometry.construct': case 'diagram.insert': case 'image.insert': case 'sim.start': case 'venn': return box(c.at[0], c.at[1], c.size[0], c.size[1]);
    case 'table.draw': return box(c.at[0], c.at[1], c.colWidth * Math.max(0, ...c.rows.map((r) => r.length)), 56 * c.rows.length);
    case 'numberline': case 'timeline': return box(c.at[0], c.at[1], c.width, 0);
    case 'poll.show': case 'student_work.show': return box(c.at[0], c.at[1]);
    case 'arrow': return [Math.min(c.from[0], c.to[0]), Math.min(c.from[1], c.to[1]), Math.max(c.from[0], c.to[0]), Math.max(c.from[1], c.to[1])];
    case 'shape.draw': case 'stroke': {
      if (!c.points.length) return null;
      const xs = c.points.map((p) => p[0]), ys = c.points.map((p) => p[1]);
      if (c.type === 'shape.draw' && (c.shape === 'circle' || c.shape === 'ellipse' || c.shape === 'arc')) return box(c.points[0][0], c.points[0][1]); // centre + radius forms
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
    default: return null;
  }
}
function boardTexts(c: BoardCommand): string[] {
  switch (c.type) {
    case 'page.new': return [c.title ?? ''];
    case 'text.write': return [c.content];
    case 'math.write': return (c.steps ?? []).map((s) => s.reason ?? '');
    case 'shape.draw': case 'arrow': return [c.label ?? ''];
    case 'diagram.insert': return c.labels;
    case 'image.insert': return [c.caption ?? ''];
    case 'table.draw': return c.rows.flat();
    case 'venn': return c.sets.flatMap((s) => [s.label, ...s.items]).concat(c.both);
    case 'timeline': return c.events.flatMap((e) => [e.when, e.label]);
    case 'recap.build': return c.points ?? [];
    case 'student_work.show': return [c.text ?? ''];
    default: return [];
  }
}

function checkQuestion(q: Question, where: string, errors: string[], warnings: string[]): void {
  if (!q.text.trim()) errors.push(`${where}: the question has no text.`);
  if (!(q.marks > 0)) errors.push(`${where}: marks must be more than 0.`);
  const answer = (q.answer ?? '').trim();
  switch (q.type) {
    case 'mcq': {
      const opts = q.options ?? [];
      if (opts.length < 2) errors.push(`${where}: a multiple-choice question needs at least 2 options.`);
      if (!answer) errors.push(`${where}: the answer is missing.`);
      else if (!opts.some((o) => o.trim() === answer)) errors.push(`${where}: the answer "${answer}" is not one of the options.`);
      if (new Set(opts.map((o) => o.trim().toLowerCase())).size !== opts.length) errors.push(`${where}: two options are the same.`);
      break;
    }
    case 'numeric': {
      if (!answer) errors.push(`${where}: the answer is missing.`);
      else for (const alt of answer.split('|')) if (parseNumber(alt) === null) errors.push(`${where}: the numeric answer "${alt.trim()}" is not a number.`);
      break;
    }
    case 'short':
      if (!answer) errors.push(`${where}: the accepted answer is missing.`);
      break;
    case 'steps': {
      const rubric = q.rubric ?? [];
      if (!rubric.length) errors.push(`${where}: a step-by-step question needs a marking rubric.`);
      else {
        if (rubric.some((r) => !(r.marks > 0))) errors.push(`${where}: every rubric step needs marks above 0.`);
        if (rubric.some((r) => !r.expect || !r.expect.trim())) warnings.push(`${where}: a rubric step has no expected line, so it cannot be marked automatically.`);
      }
      if (!answer && !rubric[rubric.length - 1]?.expect) errors.push(`${where}: the final answer is missing.`);
      break;
    }
    case 'long':
      if (!(q.rubric ?? []).length) warnings.push(`${where}: a long-answer question should have a rubric so the teacher sees provisional marks.`);
      break;
  }
}

/** How many reviewer placeholders are still in a script (0 = the reviewer has filled everything in). */
export function countPlaceholders(script: unknown): number {
  return (JSON.stringify(script ?? null).match(/\[(Reviewer:|समीक्षक:|సమీక్షకులు:)/g) ?? []).length;
}

function emptyStats(): ScriptChecks['stats'] { return { segments: 0, commands: 0, words: 0, minutes: 0 }; }

export function validateScript(script: unknown): ScriptChecks {
  const errors: string[] = []; const warnings: string[] = [];
  if (script === null || typeof script !== 'object' || Array.isArray(script)) {
    return { ok: false, errors: ['The lesson script must be an object (LessonScript v1).'], warnings, stats: emptyStats() };
  }
  const shape = LessonScriptShape.safeParse(script);
  if (!shape.success) {
    for (const i of shape.error.issues.slice(0, 25)) errors.push(`Wrong shape — ${issueText(i)}`);
    const segs = Array.isArray((script as any).segments) ? (script as any).segments.length : 0;
    return { ok: false, errors, warnings, stats: { ...emptyStats(), segments: segs } };
  }
  const s = script as LessonScript;
  const grade = s.grade;
  const stats = emptyStats();
  stats.segments = s.segments.length;

  // ── ids ──
  const seenSeg = new Set<string>();
  for (const seg of s.segments) {
    if (seenSeg.has(seg.id)) errors.push(`Duplicate segment id "${seg.id}".`);
    seenSeg.add(seg.id);
  }
  for (const [key, q] of Object.entries(s.questions)) if (q.id !== key) errors.push(`Question "${key}": its id is "${q.id}" — the id must match its key.`);
  for (const [key, q] of Object.entries(s.worksheetQuestions ?? {})) if (q.id !== key) errors.push(`Worksheet question "${key}": its id is "${q.id}" — the id must match its key.`);

  // ── structure ──
  const of = (k: Segment['kind']) => s.segments.filter((g) => g.kind === k);
  const withQ = (list: Segment[]) => list.filter((g) => !!g.question);
  if (of('hook').length < 1) errors.push('Structure: the lesson needs a hook at the start.');
  if (withQ(of('prior')).length < 1) errors.push('Structure: the lesson needs a prior-knowledge check with a question.');
  const steps = of('step');
  if (steps.length < 3) errors.push(`Structure: the lesson needs at least 3 teaching steps (found ${steps.length}).`);
  for (const st of steps) if ((st.alt?.length ?? 0) < 2) errors.push(`Step "${st.id}": needs 2 alternative explanations (found ${st.alt?.length ?? 0}).`);
  if (of('worked').length < 1) errors.push('Structure: the lesson needs a worked example.');
  if (withQ(of('you_try')).length < 1) errors.push('Structure: the lesson needs a "you try" with a question.');
  if (withQ(of('check')).length < 1) errors.push('Structure: the lesson needs at least one check-for-understanding with a question.');
  if (of('recap').length < 1) errors.push('Structure: the lesson needs a recap.');
  if (withQ(of('exit')).length < 3) errors.push(`Structure: the lesson needs 3 exit-ticket segments with questions (found ${withQ(of('exit')).length}).`);
  if (!s.recap.points.some((p) => p.trim())) errors.push('Structure: the recap has no points.');

  // ── segments: questions, commands, narration ──
  const created = new Set<string>(); // ids drawn so far, in teaching order
  let questionStops = 0;
  const checkCommands = (seg: Segment, label: string, narration: string, commands: { at: number; cmd: unknown }[], known: Set<string>): void => {
    const count = words(narration).length;
    const ordered = commands.map((c, i) => ({ c, i })).sort((a, b) => a.c.at - b.c.at || a.i - b.i);
    for (const { c, i } of ordered) {
      stats.commands++;
      const where = `${label} command ${i + 1}`;
      if (!Number.isInteger(c.at) || c.at < 0 || c.at > count) errors.push(`${where}: "at" is ${c.at}, but the narration has ${count} words (use 0 to ${count}).`);
      const parsed = BoardCommandSchema.safeParse(c.cmd);
      if (!parsed.success) {
        const type = c.cmd && typeof c.cmd === 'object' ? String((c.cmd as any).type ?? '?') : '?';
        errors.push(`${where}: invalid board command "${type}" — ${parsed.error.issues.slice(0, 2).map(issueText).join('; ')}`);
        continue;
      }
      const cmd = parsed.data;
      if (TARGETING.has(cmd.type)) {
        const target = (cmd as { target: string }).target;
        if (!known.has(target)) errors.push(`${where}: ${cmd.type} targets "${target}", which has not been drawn before this point.`);
      } else if ('id' in cmd && typeof cmd.id === 'string' && cmd.id) known.add(cmd.id);
      if (cmd.type === 'poll.show' && !s.questions[cmd.questionId]) errors.push(`${where}: poll.show uses question "${cmd.questionId}", which is not in the lesson's questions.`);
      const ex = extent(cmd);
      if (ex && (ex[0] < 0 || ex[1] < 0 || ex[2] > BOARD_W || ex[3] > BOARD_H)) warnings.push(`${where}: ${cmd.type} goes outside the ${BOARD_W}×${BOARD_H} board.`);
      for (const t of boardTexts(cmd)) { if (!t) continue; const sc = safetyCheck(t, grade); if (!sc.ok) errors.push(`${where}: board text failed the child-safety check (${sc.reason}).`); }
    }
  };
  const safe = (text: string | undefined, where: string): void => {
    if (!text) return;
    const sc = safetyCheck(text, grade);
    if (!sc.ok) errors.push(`${where}: failed the child-safety check (${sc.reason}).`);
  };

  safe(s.title, 'Lesson title');
  for (const seg of s.segments) {
    const label = `Segment "${seg.id}"`;
    const n = words(seg.narration).length;
    stats.words += n;
    if (!seg.narration.trim()) errors.push(`${label}: the narration is empty.`);
    const needsQuestion = seg.kind === 'prior' || seg.kind === 'you_try' || seg.kind === 'check' || seg.kind === 'exit';
    if (seg.question !== undefined) {
      if (!s.questions[seg.question]) errors.push(`${label}: question id "${seg.question}" is not in the lesson's questions.`);
      else questionStops++;
    } else if (needsQuestion) errors.push(`${label}: a ${seg.kind} segment needs a question id.`);
    if (n > 160) warnings.push(`${label}: the narration is long (${n} words) — split it so the board keeps moving.`);
    else if (n < 25 && n > 0 && !needsQuestion) warnings.push(`${label}: the narration is short (${n} words).`);
    if (seg.kind === 'step') {
      if (!seg.translations?.hi?.trim() || !seg.translations?.te?.trim()) warnings.push(`${label}: no Hindi / Telugu re-explanation.`);
      if (!(seg.sources?.length)) warnings.push(`${label}: no source (textbook page or syllabus point) — the reviewer cannot trace it.`);
    }
    safe(seg.title, `${label} title`);
    safe(seg.narration, `${label} narration`);
    safe(seg.translations?.hi, `${label} Hindi re-explanation`);
    safe(seg.translations?.te, `${label} Telugu re-explanation`);
    checkCommands(seg, label, seg.narration, seg.commands, created);
    (seg.alt ?? []).forEach((a, i) => {
      const al = `${label} alternative ${i + 1}`;
      if (!a.narration.trim()) errors.push(`${al}: the narration is empty.`);
      if (words(a.narration).length > 160) warnings.push(`${al}: the narration is long (${words(a.narration).length} words).`);
      safe(a.narration, `${al} narration`);
      checkCommands(seg, al, a.narration, a.commands, new Set(created)); // an alternative may use what the main explanation drew
    });
  }

  // ── questions ──
  for (const [key, q] of Object.entries(s.questions)) {
    checkQuestion(q as Question, `Question "${key}"`, errors, warnings);
    if (q.similar) checkQuestion({ ...(q.similar as Question) }, `Question "${key}" (similar)`, errors, warnings);
    for (const t of [q.text, ...(q.options ?? []), q.hint, q.explain, q.similar?.text]) safe(t, `Question "${key}"`);
  }
  for (const [key, q] of Object.entries(s.worksheetQuestions ?? {})) {
    checkQuestion(q as Question, `Worksheet question "${key}"`, errors, warnings);
    for (const t of [q.text, ...(q.options ?? []), q.hint, q.explain]) safe(t, `Worksheet question "${key}"`);
  }

  // ── worksheets ──
  const levels = ['support', 'core', 'stretch'] as const;
  for (const level of levels) {
    const ids = s.worksheets?.[level] ?? [];
    for (const id of ids) if (!s.worksheetQuestions?.[id] && !s.questions[id]) errors.push(`Worksheet (${level}): question id "${id}" is missing.`);
    if (new Set(ids).size !== ids.length) errors.push(`Worksheet (${level}): the same question is listed twice.`);
    if (ids.length < 4) warnings.push(`Worksheet (${level}): ${ids.length} question${ids.length === 1 ? '' : 's'} — aim for at least 4.`);
  }

  // ── recap, dinner ──
  s.recap.points.forEach((p, i) => safe(p, `Recap point ${i + 1}`));
  (s.dinner ?? []).forEach((p, i) => safe(p, `Dinner question ${i + 1}`));

  // ── length ──
  stats.minutes = Math.round((stats.words / WORDS_PER_MINUTE + (questionStops * SECONDS_PER_QUESTION) / 60) * 10) / 10;
  if (stats.minutes < 8) warnings.push(`The lesson runs for about ${stats.minutes} minutes — shorter than 8.`);
  if (stats.minutes > 45) warnings.push(`The lesson runs for about ${stats.minutes} minutes — longer than one 45-minute period.`);

  const placeholders = countPlaceholders(s);
  if (placeholders > 0) warnings.push(`${placeholders} reviewer placeholder${placeholders === 1 ? '' : 's'} ("[Reviewer: …]") still to be filled in before this lesson is taught.`);

  const unique = [...new Set(errors)];
  return { ok: unique.length === 0, errors: unique, warnings: [...new Set(warnings)], stats };
}
