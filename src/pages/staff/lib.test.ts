import { describe, expect, it } from 'vitest';
import type { Question } from '../../shared/types';
import {
  aiMarkFor, answerText, arr, asFraction, blankQuestion, cbseGrade, clampMarks, examNextStep, examProblems, humanKey, localToIso, nextId, num, paperTotals,
  proctorSummary, rankList, releaseBlock, shapeMarks, shapePrintCard, str, verifyItems,
} from './lib';

describe('defensive readers', () => {
  it('humanKey turns data keys into labels', () => {
    expect(humanKey('syllabus_pace')).toBe('Syllabus pace');
    expect(humanKey('aiCostInr')).toBe('AI cost ₹');
    expect(humanKey('worksheets_pct')).toBe('Worksheets %');
    expect(humanKey('')).toBe('');
  });
  it('asFraction accepts 0..1 and 0..100', () => {
    expect(asFraction(0.72)).toBe(0.72);
    expect(asFraction(72)).toBe(0.72);
    expect(asFraction('85')).toBe(0.85);
    expect(asFraction(250)).toBe(1);
    expect(asFraction(-0.2)).toBe(0);
    expect(asFraction(null)).toBeNull(); expect(asFraction('')).toBeNull(); expect(asFraction('n/a')).toBeNull(); expect(asFraction({})).toBeNull();
  });
  it('num / arr / str never throw on odd input', () => {
    expect(num('12')).toBe(12); expect(num(undefined, 3)).toBe(3); expect(num(NaN)).toBe(0);
    expect(arr(null)).toEqual([]); expect(arr({ length: 2 })).toEqual([]); expect(arr([1])).toEqual([1]);
    expect(str(5)).toBe('5'); expect(str(null, 'x')).toBe('x'); expect(str({ a: 1 }, 'x')).toBe('x');
  });
});

describe('exam setup', () => {
  it('offers one next status step', () => {
    expect(examNextStep('draft')).toEqual({ to: 'scheduled', label: 'Schedule' });
    expect(examNextStep('scheduled')?.to).toBe('live');
    expect(examNextStep('live')?.to).toBe('closed');
    expect(examNextStep('closed')).toBeNull(); expect(examNextStep('results_released')).toBeNull();
  });
  it('makes fresh question ids and sensible blanks', () => {
    expect(nextId('q', ['q1', 'q2'])).toBe('q3');
    expect(nextId('q', ['q2', 'q3'])).toBe('q4');
    const mcq = blankQuestion('mcq', []); expect(mcq.options).toHaveLength(4);
    const long = blankQuestion('long', ['q1']); expect(long.id).toBe('q2'); expect(long.rubric?.length).toBeGreaterThan(0); expect(long.answer).toBeUndefined();
    expect(blankQuestion('steps', []).rubric?.every((r) => 'expect' in r)).toBe(true);
  });
  it('totals the paper and counts answers a teacher must check', () => {
    const qs = [blankQuestion('mcq', []), blankQuestion('long', ['q1']), blankQuestion('steps', ['q1', 'q2'])];
    expect(paperTotals(qs)).toEqual({ n: 3, marks: 8, needsTeacher: 2 });
  });
  it('explains what stops an exam from being created', () => {
    expect(examProblems({ title: '', subject: '', duration_min: 2, questions: [] })).toHaveLength(4);
    const good: Question[] = [
      { id: 'q1', type: 'mcq', text: 'Half of 8?', options: ['4', '2'], answer: '4', marks: 1 },
      { id: 'q2', type: 'long', text: 'Explain', rubric: [{ step: 'idea', marks: 3 }], marks: 3 },
    ];
    expect(examProblems({ title: 'PT1', subject: 'Maths', duration_min: 40, questions: good })).toEqual([]);
    const bad: Question[] = [
      { id: 'q1', type: 'mcq', text: 'Half of 8?', options: ['4', '2'], answer: '5', marks: 1 },
      { id: 'q2', type: 'mcq', text: 'x', options: ['4', ''], answer: '4', marks: 1 },
      { id: 'q3', type: 'numeric', text: 'x', answer: ' ', marks: 0 },
      { id: 'q4', type: 'steps', text: '', answer: '3', rubric: [], marks: 2 },
    ];
    const p = examProblems({ title: 'PT1', subject: 'Maths', duration_min: 40, questions: bad });
    expect(p).toContain('Question 1: mark which option is correct.');
    expect(p).toContain('Question 2 needs at least two options.');
    expect(p).toContain('Question 3 needs marks.'); expect(p).toContain('Question 3 needs an answer.');
    expect(p).toContain('Question 4 has no text.'); expect(p).toContain('Question 4 needs a marking rubric.');
  });
  it('converts the start time field', () => {
    expect(localToIso('')).toBeUndefined(); expect(localToIso('nonsense')).toBeUndefined();
    expect(localToIso('2026-03-02T09:30')).toBe(new Date('2026-03-02T09:30').toISOString());
  });
});

describe('exam review', () => {
  const questions: Question[] = [
    { id: 'q1', type: 'mcq', text: 'A', options: ['x', 'y'], answer: 'x', marks: 1 },
    { id: 'q2', type: 'long', text: 'Explain photosynthesis', rubric: [{ step: 'light', marks: 2 }], marks: 5 },
    { id: 'q3', type: 'steps', text: 'Solve 2x = 6', answer: '3', marks: 2 },
  ];
  it('reads AI marks from a GradeResult or a plain map', () => {
    const grade = { results: [{ id: 'q2', marks: 3, max: 5, feedback: 'Missed the role of light.', steps: [{ step: 'light', ok: false, note: 'not mentioned' }] }] };
    expect(aiMarkFor(grade, 'q2')).toEqual({ marks: 3, max: 5, reason: 'Missed the role of light.\n✗ light — not mentioned' });
    expect(aiMarkFor({ q2: 4 }, 'q2')).toEqual({ marks: 4, max: null, reason: '' });
    expect(aiMarkFor({ q2: { marks: 2, reason: 'ok' } }, 'q2')).toMatchObject({ marks: 2, reason: 'ok' });
    for (const odd of [null, 'x', {}, { q2: 'three' }, { results: 'no' }]) expect(aiMarkFor(odd, 'q2').marks).toBeNull();
  });
  it('shows a written answer whatever shape it was saved in', () => {
    expect(answerText('Plants make food')).toBe('Plants make food');
    expect(answerText(3)).toBe('3');
    expect(answerText({ steps: ['2x = 6', 'x = 6/2'], final: '3' })).toBe('2x = 6\nx = 6/2\nFinal answer: 3');
    expect(answerText(null)).toBe(''); expect(answerText({})).toBe('');
  });
  it('lists only the long and step answers for the teacher, with teacher marks over AI marks', () => {
    const s = { id: 's1', name: 'Asha', status: 'submitted', answers: { q2: 'Leaves…', q3: { steps: ['x=3'], final: '3' } }, ai_marks: { q2: { marks: 3, max: 5 }, q3: 2 }, teacher_marks: { q2: 4 }, final_marks: null, max_marks: 8, needs_verify: true };
    const items = verifyItems(s, questions);
    expect(items.map((i) => i.qid)).toEqual(['q2', 'q3']);
    expect(items[0]).toMatchObject({ teacher: 4, max: 5, answer: 'Leaves…' }); expect(items[0].ai.marks).toBe(3);
    expect(items[1]).toMatchObject({ teacher: null, max: 2 });
    expect(verifyItems({ ...s, answers: null as any, ai_marks: null, teacher_marks: null }, questions).map((i) => i.answer)).toEqual(['', '']);
  });
  it('clamps final marks to the question', () => {
    expect(clampMarks(7, 5)).toBe(5); expect(clampMarks(-1, 5)).toBe(0); expect(clampMarks(NaN, 5)).toBe(0); expect(clampMarks(2.5, 5)).toBe(2.5);
  });
  it('blocks release until the exam is closed and nothing needs a teacher check', () => {
    const ok = [{ needs_verify: false, status: 'submitted' }];
    expect(releaseBlock('closed', ok)).toBeNull();
    expect(releaseBlock('live', ok)).toMatch(/Close the exam/);
    expect(releaseBlock('results_released', ok)).toMatch(/already/);
    expect(releaseBlock('closed', [...ok, { needs_verify: true, status: 'submitted' }])).toMatch(/^1 student still needs a teacher check/);
    expect(releaseBlock('closed', [{ needs_verify: true, status: 'x' }, { needs_verify: true, status: 'x' }])).toMatch(/^2 students still need a teacher check/);
  });
  it('staff rank list: equal marks share a rank, unmarked students are left out', () => {
    const list = rankList([{ name: 'Dev', final_marks: 18, max_marks: 20 }, { name: 'Asha', final_marks: 18, max_marks: 20 }, { name: 'Ravi', final_marks: null, max_marks: 20 }, { name: 'Meena', final_marks: 20, max_marks: 20 }, { name: 'Zoya', final_marks: 11, max_marks: 20 }]);
    expect(list.map((r) => [r.rank, r.name])).toEqual([[1, 'Meena'], [2, 'Asha'], [2, 'Dev'], [4, 'Zoya']]);
    expect(rankList([])).toEqual([]);
  });
  it('summarises exam conduct events and keeps only safe snapshot images', () => {
    const p = proctorSummary([{ kind: 'tab_switch' }, { kind: 'tab_switch' }, { kind: 'blur' }, { kind: 'resume' }, { kind: 'snapshot', detail: { image: 'data:image/jpeg;base64,AAAA' } }, { kind: 'snapshot', detail: { url: 'javascript:alert(1)' } }, null]);
    expect(p.total).toBe(4); // tab switches + blur + one event with no kind; snapshots and resumes are not counted as events
    expect(p.byKind).toMatchObject({ tab_switch: 2, blur: 1, snapshot: 2, resume: 1 });
    expect(p.snapshots).toEqual(['data:image/jpeg;base64,AAAA']);
    expect(proctorSummary(undefined as any)).toEqual({ total: 0, byKind: {}, snapshots: [] });
  });
});

describe('report card print shaping', () => {
  it('uses the CBSE 8-point scale', () => {
    expect([0.95, 0.91, 0.85, 0.75, 0.65, 0.55, 0.45, 0.33, 0.2].map(cbseGrade)).toEqual(['A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D', 'E']);
    expect(cbseGrade(null)).toBe('—');
  });
  it('reads marks as a list or as a subject map', () => {
    expect(shapeMarks([{ subject: 'Maths', marks: 18, max: 20 }, { subject: 'Science', final_marks: 30, max_marks: 40, grade: 'B1+' }])).toEqual([
      { subject: 'Maths', marks: 18, max: 20, pct: 0.9, grade: 'A2', exam: '' }, { subject: 'Science', marks: 30, max: 40, pct: 0.75, grade: 'B1+', exam: '' }]);
    expect(shapeMarks({ Hindi: { marks: 40, max: 50 }, English: 33 })).toMatchObject([{ subject: 'Hindi', pct: 0.8, grade: 'B1' }, { subject: 'English', marks: 33, max: null, pct: null, grade: '—' }]);
    expect(shapeMarks(null)).toEqual([]); expect(shapeMarks('x')).toEqual([]); expect(shapeMarks([null, 4])).toEqual([]);
  });
  const card = { id: 'c1', name: 'Asha', term: 'Term 1', marks: [{ subject: 'Maths', marks: 18, max: 20 }, { subject: 'Science', marks: 30, max: 40 }, { subject: 'Art', grade: 'A' }], ai_remark: ' AI draft ', mentor_remark: null as string | null, principal_remark: null, status: 'draft' };
  it('totals only scored subjects and never adds a rank', () => {
    const p = shapePrintCard(card);
    expect(p).toMatchObject({ total: 48, max: 60, pct: 0.8, grade: 'B1', signed: false, principal: '' });
    expect(p.rows).toHaveLength(3);
    expect(Object.keys(p).some((k) => /rank|position/i.test(k))).toBe(false);
  });
  it('prints the mentor remark over the AI draft, and says which it is', () => {
    expect(shapePrintCard(card)).toMatchObject({ remark: 'AI draft', remarkBy: 'ai' });
    expect(shapePrintCard({ ...card, mentor_remark: 'Works hard.' })).toMatchObject({ remark: 'Works hard.', remarkBy: 'mentor' });
    expect(shapePrintCard({ ...card, mentor_remark: '   ', ai_remark: null })).toMatchObject({ remark: '', remarkBy: 'none' });
    expect(shapePrintCard({ ...card, status: 'signed', principal_remark: ' Well done ' })).toMatchObject({ signed: true, principal: 'Well done' });
    expect(shapePrintCard({ ...card, marks: null })).toMatchObject({ rows: [], total: 0, max: 0, pct: null, grade: '—' });
  });
});
