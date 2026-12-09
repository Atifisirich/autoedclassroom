import { describe, expect, it } from 'vitest';
import { DIAGRAM_IDS } from '../board/diagrams';
import type { DrawableCommand } from '../board/engine';
import { boxesOverlap, estimateBox, type Box } from '../board/layout';
import { DEMO_LESSONS } from './demoLessons';
import { BOARD_COMMAND_TYPES, BOARD_H, BOARD_W, BoardCommandSchema, words, type BoardCommand, type Explanation, type LessonScript, type Question, type Segment } from './types';

const FULL_IDS = ['g6-math-fractions', 'g6-sci-photosynthesis', 'g7-math-equations', 'g7-sci-circuits', 'g8-math-linear-graphs', 'g8-sci-force-pressure'];
const FULL = DEMO_LESSONS.filter((l) => FULL_IDS.includes(l.id));

/** Every explanation of a lesson: the main one of each segment plus the alternatives of each step. */
function explanations(script: LessonScript): { where: string; seg: Segment; exp: Explanation; isAlt: boolean }[] {
  const out: { where: string; seg: Segment; exp: Explanation; isAlt: boolean }[] = [];
  for (const seg of script.segments) {
    out.push({ where: `${seg.id}`, seg, exp: seg, isAlt: false });
    (seg.alt ?? []).forEach((a, i) => out.push({ where: `${seg.id}/alt${i}`, seg, exp: a, isAlt: true }));
  }
  return out;
}
const allQuestions = (s: LessonScript): Question[] => {
  const qs = [...Object.values(s.questions), ...Object.values(s.worksheetQuestions ?? {})];
  return [...qs, ...qs.flatMap((q) => (q.similar ? [q.similar as Question] : []))];
};

describe('demo lessons: the set', () => {
  it('has the seven lessons with the right grade, subject and board', () => {
    const meta = Object.fromEntries(DEMO_LESSONS.map((l) => [l.id, `${l.script.grade} ${l.script.subject}`]));
    expect(meta).toMatchObject({
      'g6-math-fractions': '6 Mathematics', 'g6-sci-photosynthesis': '6 Science', 'g7-math-equations': '7 Mathematics',
      'g7-sci-circuits': '7 Science', 'g8-math-linear-graphs': '8 Mathematics', 'g8-sci-force-pressure': '8 Science',
    });
    expect(DEMO_LESSONS.map((l) => l.id)).toContain('command-tour');
    expect(new Set(DEMO_LESSONS.map((l) => l.id)).size).toBe(DEMO_LESSONS.length);
    for (const l of DEMO_LESSONS) {
      expect(l.script.v).toBe(1); expect(l.script.board).toBe('CBSE'); expect(l.script.language).toBe('en');
      expect(['Mathematics', 'Science']).toContain(l.script.subject);
      expect(l.title).toBe(l.script.title);
    }
  });

  it('uses every board command type at least once', () => {
    const used = new Set<string>();
    for (const l of DEMO_LESSONS) for (const e of explanations(l.script)) for (const c of e.exp.commands) used.add(c.cmd.type);
    expect(BOARD_COMMAND_TYPES.filter((t) => !used.has(t))).toEqual([]);
  });

  it('uses every simulation and only diagrams that exist in the library', () => {
    const sims = new Set<string>();
    for (const l of DEMO_LESSONS) for (const e of explanations(l.script)) for (const c of e.exp.commands) {
      if (c.cmd.type === 'sim.start') sims.add(c.cmd.simId);
      if (c.cmd.type === 'diagram.insert') expect(DIAGRAM_IDS, `${l.id} ${e.where}`).toContain(c.cmd.libraryId);
    }
    expect([...sims].sort()).toEqual(['fraction_pizza', 'number_balance', 'pendulum', 'place_value', 'projectile', 'reaction']);
  });
});

describe.each(DEMO_LESSONS)('demo lesson $id', ({ script }) => {
  const exps = explanations(script);

  it('every command passes the board schema', () => {
    for (const e of exps) for (const c of e.exp.commands) {
      const r = BoardCommandSchema.safeParse(c.cmd);
      expect(r.success, `${e.where}: ${JSON.stringify(c.cmd)} ${r.success ? '' : r.error.message}`).toBe(true);
    }
  });

  it('every command is timed to a word of its narration, in order, and each explanation starts on a fresh page', () => {
    for (const e of exps) {
      expect(['page.new', 'recap.build'], `${e.where} first command`).toContain(e.exp.commands[0]?.cmd.type);
      const n = words(e.exp.narration).length;
      expect(n, e.where).toBeGreaterThan(0);
      let prev = 0;
      for (const c of e.exp.commands) {
        expect(Number.isInteger(c.at) && c.at >= 0 && c.at < n, `${e.where}: at ${c.at} of ${n} words`).toBe(true);
        expect(c.at, `${e.where}: commands out of order`).toBeGreaterThanOrEqual(prev);
        prev = c.at;
      }
    }
  });

  it('segment ids are unique and referenced questions exist', () => {
    const ids = script.segments.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of script.segments) if (s.question) expect(script.questions[s.question], `${s.id} → ${s.question}`).toBeTruthy();
    for (const e of exps) for (const c of e.exp.commands) if (c.cmd.type === 'poll.show') expect(script.questions[c.cmd.questionId], `${e.where} poll`).toBeTruthy();
    for (const [k, q] of Object.entries(script.questions)) expect(q.id).toBe(k);
    for (const [k, q] of Object.entries(script.worksheetQuestions ?? {})) expect(q.id).toBe(k);
  });

  it('questions are complete and answer keys are consistent', () => {
    const skillIds = new Set(script.skills.map((s) => s.id));
    for (const q of allQuestions(script)) {
      expect(q.text.length, q.id).toBeGreaterThan(8);
      expect(q.marks, q.id).toBeGreaterThan(0);
      expect(q.hint, `${q.id} hint`).toBeTruthy();
      expect(q.explain, `${q.id} explain`).toBeTruthy();
      expect(skillIds.has(q.skill ?? ''), `${q.id} skill ${q.skill}`).toBe(true);
      expect(q.answer, `${q.id} answer`).toBeTruthy();
      if (q.type === 'mcq') {
        expect(q.options?.length ?? 0, q.id).toBeGreaterThanOrEqual(3);
        expect(new Set(q.options).size, `${q.id} repeated option`).toBe(q.options!.length);
        expect(q.options, `${q.id} answer not among options`).toContain(q.answer);
      }
      if (q.type === 'numeric') expect(Number.isFinite(Number(q.answer)), `${q.id} numeric answer "${q.answer}"`).toBe(true);
      if (q.type === 'steps') {
        expect(q.rubric?.length ?? 0, q.id).toBeGreaterThanOrEqual(2);
        expect(q.rubric!.reduce((s, r) => s + r.marks, 0), `${q.id} rubric marks`).toBe(q.marks);
        for (const r of q.rubric!) expect(r.expect, `${q.id} rubric expect`).toMatch(/[0-9]/);
      }
    }
    for (const q of Object.values(script.questions)) expect(['mcq', 'numeric'], q.id).toContain(q.type);
  });

  it('targets of highlight / circle / underline / erase are on the board when used', () => {
    for (const e of exps) {
      // Every explanation draws on its own page(s), so a target must have been drawn on the page being shown.
      let known = new Set<string>();
      for (const c of e.exp.commands) {
        const cmd = c.cmd;
        if (cmd.type === 'page.new' || cmd.type === 'clear' || cmd.type === 'recap.build') { known = new Set(); continue; }
        if (cmd.type === 'page.goto') continue;
        if (cmd.type === 'highlight' || cmd.type === 'circle' || cmd.type === 'underline' || cmd.type === 'erase') expect(known.has(cmd.target), `${e.where}: target ${cmd.target}`).toBe(true);
        if (cmd.type === 'erase') known.delete(cmd.target);
        const id = (cmd as { id?: string }).id; if (id) known.add(id);
      }
    }
  });

  it('nothing overlaps and everything stays on the 1600 × 900 board', () => {
    const BLOCKS = ['text.write', 'math.write', 'table.draw', 'graph.plot', 'diagram.insert', 'sim.start', 'image.insert', 'numberline', 'venn', 'timeline', 'poll.show', 'student_work.show', 'geometry.construct'];
    for (const e of exps) {
      let onPage: { id: string; box: Box; type: string }[] = [];
      let auto = 0;
      for (const c of e.exp.commands) {
        const cmd: BoardCommand = BoardCommandSchema.parse(c.cmd);
        if (cmd.type === 'page.goto') { expect(e.exp.commands.filter((x) => x.cmd.type === 'page.new').length, `${e.where}: page.goto needs pages`).toBeGreaterThan(0); onPage = []; continue; }
        if (cmd.type === 'page.new' || cmd.type === 'clear' || cmd.type === 'recap.build') { onPage = []; continue; }
        if (cmd.type === 'erase') { onPage = onPage.filter((x) => x.id !== cmd.target); continue; }
        if (cmd.type === 'highlight' || cmd.type === 'circle' || cmd.type === 'underline' || cmd.type === 'zoom' || cmd.type === 'pointer.move') continue;
        const box = estimateBox(cmd as DrawableCommand);
        const id = (cmd as { id?: string }).id ?? `auto${++auto}`;
        const label = `${e.where}: ${cmd.type} ${id} ${JSON.stringify(box)}`;
        expect(box.x >= 0 && box.y >= 0 && box.x + box.w <= BOARD_W && box.y + box.h <= BOARD_H, `off the board — ${label}`).toBe(true);
        onPage = onPage.filter((x) => x.id !== id); // re-using an id replaces the earlier element
        if (BLOCKS.includes(cmd.type)) for (const other of onPage) if (BLOCKS.includes(other.type)) expect(boxesOverlap(box, other.box, 4), `${label} overlaps ${other.type} ${other.id} ${JSON.stringify(other.box)}`).toBe(false);
        onPage.push({ id, box, type: cmd.type });
      }
    }
  });
});

describe.each(FULL)('full lesson $id', ({ script }) => {
  it('follows hook → prior → 3–5 steps → worked → you try → check → recap → three exits', () => {
    const kinds = script.segments.map((s) => s.kind);
    const stepCount = kinds.filter((k) => k === 'step').length;
    expect(stepCount).toBeGreaterThanOrEqual(3); expect(stepCount).toBeLessThanOrEqual(5);
    expect(kinds).toEqual(['hook', 'prior', ...Array(stepCount).fill('step'), 'worked', 'you_try', 'check', 'recap', 'exit', 'exit', 'exit']);
    for (const s of script.segments) if (['prior', 'you_try', 'check', 'exit'].includes(s.kind)) expect(s.question, `${s.id} needs a question`).toBeTruthy();
    const exits = script.segments.filter((s) => s.kind === 'exit').map((s) => s.question);
    expect(new Set(exits).size).toBe(3);
    const recap = script.segments.find((s) => s.kind === 'recap')!;
    expect(recap.commands.some((c) => c.cmd.type === 'recap.build')).toBe(true);
    expect(script.recap.points.length).toBeGreaterThanOrEqual(3);
    expect(script.dinner?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(script.skills.length).toBeGreaterThanOrEqual(2);
  });

  it('each step has two different alternatives, Hindi and Telugu, and a syllabus source', () => {
    for (const s of script.segments.filter((x) => x.kind === 'step')) {
      expect(s.alt?.length, s.id).toBe(2);
      expect(s.alt![0].style, `${s.id} alt styles`).not.toBe(s.alt![1].style);
      for (const a of s.alt!) expect(a.commands.length, `${s.id} alt board work`).toBeGreaterThan(1);
      expect(s.translations?.hi ?? '', `${s.id} hi`).toMatch(/[ऀ-ॿ]{3,}/);
      expect(s.translations?.te ?? '', `${s.id} te`).toMatch(/[ఀ-౿]{3,}/);
      expect(words(s.translations!.hi!).length, `${s.id} hi length`).toBeGreaterThanOrEqual(30);
      expect(words(s.translations!.te!).length, `${s.id} te length`).toBeGreaterThanOrEqual(22);
      expect(s.sources?.some((x) => x.type === 'syllabus' && x.ref.length > 3), `${s.id} source`).toBe(true);
    }
  });

  it('every narration is 60–110 words', () => {
    for (const s of script.segments) {
      const n = words(s.narration).length;
      expect(n >= 60 && n <= 110, `${s.id}: ${n} words`).toBe(true);
      (s.alt ?? []).forEach((a, i) => { const m = words(a.narration).length; expect(m >= 60 && m <= 110, `${s.id}/alt${i}: ${m} words`).toBe(true); });
    }
  });

  it('has three worksheets of 4–5 questions with a mix of types, hints and similar questions', () => {
    const ws = script.worksheets!; const bank = script.worksheetQuestions!;
    const all = [...ws.support, ...ws.core, ...ws.stretch];
    expect(new Set(all).size).toBe(all.length);
    for (const level of [ws.support, ws.core, ws.stretch]) {
      expect(level.length).toBeGreaterThanOrEqual(4); expect(level.length).toBeLessThanOrEqual(5);
      for (const id of level) { expect(bank[id], id).toBeTruthy(); expect(bank[id].similar, `${id} similar`).toBeTruthy(); expect(bank[id].similar!.type, `${id} similar type`).toBe(bank[id].type); }
    }
    const types = new Set(all.map((id) => bank[id].type));
    for (const t of ['mcq', 'numeric', 'short', 'steps']) expect(types.has(t as Question['type']), `worksheets need a ${t} question`).toBe(true);
    expect(Object.keys(bank).sort()).toEqual([...all].sort());
  });
});
