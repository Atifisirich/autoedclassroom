import { describe, expect, it } from 'vitest';
import type { Question, QuestionType } from '../types.ts';
import { applyVariant, apportion, assemblePaper, buildBlueprint, generationPrompt, inferBloom, makeVariants, markingScheme, moderationSample, normDifficulty, paperStats, parseGenerated, sortPaper, validateGenerated, withMarks, type BankItem, type Level } from './exam.ts';

const chapters = [{ id: 'c1', name: 'Fractions', weight: 8 }, { id: 'c2', name: 'Ratio', weight: 6 }, { id: 'c3', name: 'Angles', weight: 6 }];
const mk = (id: string, type: QuestionType, node: string, difficulty: Level, i: number): BankItem => ({
  id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`, node_id: node, difficulty,
  question: { id: `x${i}`, type, text: `Unique ${type} question number ${i} about ${node}`, marks: type === 'mcq' ? 1 : type === 'long' ? 5 : 2, ...(type === 'mcq' ? { options: ['a', 'b', 'c', 'd'], answer: 'a' } : type === 'long' ? { rubric: [{ step: 'idea', marks: 3 }, { step: 'example', marks: 2 }] } : { answer: '4' }) } as Question,
});
const bigBank = (): BankItem[] => { const out: BankItem[] = []; let i = 1; for (const n of ['c1', 'c2', 'c3']) for (const t of ['mcq', 'numeric', 'short', 'steps', 'long'] as QuestionType[]) for (const d of ['easy', 'medium', 'hard'] as Level[]) for (let k = 0; k < 3; k++) { const b = mk('', t, n, d, i++); if (t === 'steps') b.question = { ...b.question, rubric: [{ step: 's1', marks: 1 }, { step: 's2', marks: 2 }], answer: '5' }; out.push(b); } return out; };

describe('apportion', () => {
  it('always sums to the total', () => { for (const t of [1, 7, 20, 33, 100]) expect(apportion(t, [3, 5, 2, 7]).reduce((a, b) => a + b, 0)).toBe(t); expect(apportion(0, [1, 2])).toEqual([0, 0]); });
});
describe('buildBlueprint', () => {
  it('marks sum exactly to the requested total for many totals', () => { for (const m of [5, 10, 20, 25, 33, 40, 50, 80, 100]) expect(buildBlueprint({ totalMarks: m, chapters }).reduce((s, x) => s + x.marks, 0)).toBe(m); });
  it('keeps the difficulty mix within one slot of the target', () => {
    const slots = buildBlueprint({ totalMarks: 80, chapters, difficulty: { easy: 50, medium: 30, hard: 20 } }); const by = (l: Level) => slots.filter((s) => s.difficulty === l).reduce((a, s) => a + s.marks, 0);
    const maxSlot = Math.max(...slots.map((s) => s.marks)); expect(Math.abs(by('easy') - 40)).toBeLessThanOrEqual(maxSlot); expect(Math.abs(by('medium') - 24)).toBeLessThanOrEqual(maxSlot); expect(Math.abs(by('hard') - 16)).toBeLessThanOrEqual(maxSlot);
  });
  it('spreads chapters by weight and Bloom levels by mix', () => {
    const slots = buildBlueprint({ totalMarks: 60, chapters, bloom: { remember: 50, apply: 50 } }); const ch = (id: string) => slots.filter((s) => s.node_id === id).reduce((a, s) => a + s.marks, 0);
    expect(ch('c1')).toBeGreaterThan(ch('c2') - 1); expect(ch('c1') + ch('c2') + ch('c3')).toBe(60);
    expect(new Set(slots.map((s) => s.bloom))).toEqual(new Set(['remember', 'apply']));
  });
  it('honours a type mix and returns nothing for no chapters or no marks', () => {
    expect(buildBlueprint({ totalMarks: 20, chapters, types: { mcq: 100 } }).every((s) => s.type === 'mcq')).toBe(true);
    expect(buildBlueprint({ totalMarks: 0, chapters })).toEqual([]); expect(buildBlueprint({ totalMarks: 20, chapters: [] })).toEqual([]);
  });
  it('is deterministic', () => { expect(buildBlueprint({ totalMarks: 50, chapters })).toEqual(buildBlueprint({ totalMarks: 50, chapters })); });
});
describe('tagging', () => {
  it('maps school words to difficulty levels', () => { expect(normDifficulty('support')).toBe('easy'); expect(normDifficulty('core')).toBe('medium'); expect(normDifficulty('stretch')).toBe('hard'); expect(normDifficulty(undefined)).toBe('medium'); });
  it('guesses Bloom from the wording', () => {
    const q = (text: string, type: QuestionType = 'short'): Question => ({ id: 'q', type, text, marks: 1 });
    expect(inferBloom(q('Name the organ that pumps blood.'))).toBe('remember'); expect(inferBloom(q('Explain why ice floats on water.'))).toBe('understand');
    expect(inferBloom(q('Calculate 3/4 + 1/8.'))).toBe('apply'); expect(inferBloom(q('Compare plant and animal cells.'))).toBe('analyse'); expect(inferBloom(q('Justify your choice.'))).toBe('evaluate');
  });
});
describe('assemblePaper', () => {
  const slots = buildBlueprint({ totalMarks: 50, chapters });
  it('fills every slot from a rich bank; marks sum to the total; no duplicate question or wording', () => {
    const { items, missing } = assemblePaper(slots, bigBank()); expect(missing).toEqual([]); expect(items).toHaveLength(slots.length);
    expect(items.reduce((s, i) => s + i.question.marks, 0)).toBe(50); expect(new Set(items.map((i) => i.question.id)).size).toBe(items.length); expect(new Set(items.map((i) => i.question.text)).size).toBe(items.length);
    expect(new Set(items.map((i) => i.bank_id)).size).toBe(items.length);
  });
  it('mostly matches the requested difficulty', () => {
    const { items } = assemblePaper(slots, bigBank()); const same = items.filter((i) => normDifficulty(bigBank().find((b) => b.id === i.bank_id)!.difficulty) === i.slot.difficulty).length; expect(same / items.length).toBeGreaterThan(0.7);
  });
  it('never reuses a question even when two bank rows have the same wording', () => {
    const dup = bigBank().map((b) => ({ ...b, question: { ...b.question, text: b.node_id + b.question.type } }));
    const { items } = assemblePaper(slots, dup); expect(new Set(items.map((i) => i.question.text)).size).toBe(items.length);
  });
  it('reports slots the bank cannot fill instead of inventing questions', () => {
    const bank = bigBank().filter((b) => b.question.type !== 'long'); const { items, missing } = assemblePaper(slots, bank);
    expect(missing.length).toBeGreaterThan(0); expect(missing.every((s) => s.type === 'long')).toBe(true); expect(items.length + missing.length).toBe(slots.length);
  });
  it('rescales rubric marks to the slot marks', () => { const q = withMarks({ id: 'l', type: 'long', text: 'x', marks: 5, rubric: [{ step: 'a', marks: 3 }, { step: 'b', marks: 2 }] }, 4); expect(q.rubric!.reduce((s, r) => s + r.marks, 0)).toBe(4); });
  it('is deterministic for a seed', () => { expect(assemblePaper(slots, bigBank(), { seed: 3 })).toEqual(assemblePaper(slots, bigBank(), { seed: 3 })); });
});
describe('AI-written questions: validate, cite or flag', () => {
  const slot = { id: 's1', node_id: 'c1', type: 'mcq' as const, marks: 1, difficulty: 'easy' as const, bloom: 'remember' as const };
  const chunks = [{ id: 'k1', text: 'A fraction shows equal parts of a whole. The numerator is the top number.', ref: 'NCERT p.12' }];
  const good = { type: 'mcq', text: 'Which number is the numerator of 3/4?', options: ['3', '4', '7'], answer: '3', cite: { chunk: 'k1', quote: 'The numerator is the top number' } };
  it('accepts a valid cited question and keeps its citation', () => { const r = validateGenerated(good, slot, chunks); expect(r.problems).toEqual([]); expect(r.flags).toEqual([]); expect(r.question!.marks).toBe(1); expect(r.cite).toMatchObject({ chunk: 'k1', ref: 'NCERT p.12' }); });
  it('flags (does not reject) a question whose quote is not in the textbook', () => { const r = validateGenerated({ ...good, cite: { chunk: 'k1', quote: 'a made up sentence about fractions' } }, slot, chunks); expect(r.question).toBeTruthy(); expect(r.flags[0]).toMatch(/citation/); expect(r.cite).toBeUndefined(); });
  it('rejects wrong type, bad answer, duplicates and placeholders', () => {
    expect(validateGenerated({ ...good, type: 'short' }, slot, chunks).question).toBeUndefined(); expect(validateGenerated({ ...good, answer: '9' }, slot, chunks).problems.join()).toMatch(/one of the options/);
    expect(validateGenerated(good, slot, chunks, [good.text]).problems.join()).toMatch(/Duplicate/); expect(validateGenerated({ ...good, text: 'TODO write this question properly' }, slot, chunks).problems.join()).toMatch(/placeholder/);
    expect(validateGenerated({ ...good, options: ['3', '3', '4'] }, slot, chunks).question).toBeUndefined();
  });
  it('validates numeric, steps and long shapes', () => {
    const s = (type: QuestionType, marks: number) => ({ ...slot, type, marks });
    expect(validateGenerated({ type: 'numeric', text: 'What is 3 + 4 equal to?', answer: 'seven' }, s('numeric', 2), []).question).toBeUndefined();
    expect(validateGenerated({ type: 'numeric', text: 'What is 3 + 4 equal to?', answer: '7' }, s('numeric', 2), []).question!.answer).toBe('7');
    const r = validateGenerated({ type: 'long', text: 'Explain how equivalent fractions are made.', rubric: [{ step: 'idea', marks: 2 }, { step: 'example', marks: 2 }] }, s('long', 5), []); expect(r.question!.rubric!.reduce((a, x) => a + x.marks, 0)).toBe(5);
    expect(validateGenerated({ type: 'long', text: 'Explain how equivalent fractions are made.' }, s('long', 5), []).question).toBeUndefined();
  });
  it('parses the model output and builds a prompt that names every slot', () => {
    expect(parseGenerated('noise {"questions":[{"slot":"s1","type":"mcq"}]} tail')).toHaveLength(1); expect(parseGenerated('nonsense')).toEqual([]);
    const p = generationPrompt({ grade: 6, subject: 'Maths', board: 'CBSE', slots: [slot], chapters: { c1: 'Fractions' }, chunks: { c1: chunks } }); expect(p.prompt).toMatch(/slot s1/); expect(p.prompt).toMatch(/chunk k1/);
  });
});
describe('variants A/B/C', () => {
  const paperItems = sortPaper(assemblePaper(buildBlueprint({ totalMarks: 60, chapters }), bigBank()).items); const paper = paperItems.map((i) => i.question);
  const vs = makeVariants(paper);
  it('makes three labelled variants', () => { expect(vs.map((v) => v.label)).toEqual(['A', 'B', 'C']); });
  it('every variant has the same questions and total marks', () => {
    for (const v of vs) { const p = applyVariant(paper, v); expect(p.map((q) => q.id).sort()).toEqual(paper.map((q) => q.id).sort()); expect(p.reduce((s, q) => s + q.marks, 0)).toBe(60); for (const q of p) if (q.options) expect([...q.options].sort()).toEqual([...paper.find((x) => x.id === q.id)!.options!].sort()); }
  });
  it('the marks and question type at each position are identical across variants (same marks distribution)', () => {
    const sig = (p: Question[]) => p.map((q) => `${q.type}:${q.marks}`).join(); for (const v of vs) expect(sig(applyVariant(paper, v))).toBe(sig(paper));
  });
  it('the variants differ from each other in order or option order', () => {
    const key = (v: (typeof vs)[number]) => JSON.stringify([v.order, v.options]); expect(new Set(vs.map(key)).size).toBe(3); expect(new Set(vs.map((v) => v.order.join())).size).toBeGreaterThan(1);
  });
  it('is deterministic and changes with the seed', () => { expect(makeVariants(paper, ['A', 'B'], 5)).toEqual(makeVariants(paper, ['A', 'B'], 5)); expect(makeVariants(paper, ['A'], 5)).not.toEqual(makeVariants(paper, ['A'], 6)); });
});
describe('marking scheme and stats', () => {
  const { items } = assemblePaper(buildBlueprint({ totalMarks: 40, chapters }), bigBank());
  it('has one row per question with answers/rubrics and a source', () => { const s = markingScheme(items); expect(s).toHaveLength(items.length); expect(s.every((r) => r.source === 'question bank')).toBe(true); expect(s.filter((r) => r.type === 'long').every((r) => r.rubric?.length)).toBe(true); });
  it('stats add up', () => { const st = paperStats(items); expect(st.marks).toBe(40); expect(Object.values(st.byChapter).reduce((a, b) => a + b, 0)).toBe(40); expect(Object.values(st.byDifficulty).reduce((a, b) => a + b, 0)).toBe(40); });
  it('moderation sample is about 10%, deterministic, at least one', () => {
    const xs = Array.from({ length: 45 }, (_, i) => ({ key: `k${i}` })); const s = moderationSample(xs, 10); expect(s).toHaveLength(5); expect(moderationSample(xs, 10)).toEqual(s); expect(moderationSample([{ key: 'a' }], 10)).toHaveLength(1); expect(moderationSample([], 10)).toEqual([]);
  });
});
