import { describe, expect, it } from 'vitest';
import type { Question, QuestionResult } from '../types';
import { buildPracticeSet, capByMinutes, estimateMinutes, isKind, levelFor, levelForMastery, minutesLeft, parseLLMCard, planHomework, PlanError, questionProblem, recheckDate, ruleCard, overlaps, splitLevels, subjectKind, type HomeworkSource } from './index';

const mcq = (id: string, skill = 'frac', extra: Partial<Question> = {}): Question => ({ id, type: 'mcq', text: `Q ${id}`, options: ['a', 'b'], answer: 'a', marks: 1, skill, ...extra });
const steps = (id: string, skill = 'frac'): Question => ({ id, type: 'steps', text: `Solve ${id}`, answer: '5', marks: 3, skill, rubric: [{ step: 'set up', marks: 1 }, { step: 'answer', marks: 2, expect: '5' }] });
const res = (id: string, ok: boolean, max = 1): QuestionResult => ({ id, marks: ok ? max : 0, max, correct: ok, feedback: '' });

describe('level selection', () => {
  it('maps mastery to support / core / stretch like the database', () => {
    expect(levelForMastery({ a: 0.2, b: 0.3 })).toBe('support');
    expect(levelForMastery({ a: 0.6 })).toBe('core');
    expect(levelForMastery([0.8, 0.9])).toBe('stretch');
    expect(levelForMastery({})).toBe('core');
  });
  it('a skill score beats the overall level', () => {
    expect(levelFor({ level: 'core', mastery: { frac: 0.2 } }, 'frac')).toBe('support');
    expect(levelFor({ level: 'stretch' }, 'frac')).toBe('stretch');
  });
  it('assigns each child the level that matches their mastery', () => {
    const src: HomeworkSource = { title: 't', subject: 'Maths', checks: { m1: mcq('m1'), m2: mcq('m2'), s1: steps('s1') }, skills: [{ id: 'frac', name: 'Fractions' }] };
    const p = planHomework(src, [{ student_id: 'a', level: 'support' }, { student_id: 'b', mastery: { x: 0.6 } }, { student_id: 'c', level: 'stretch' }], { capPerDay: 40, usedToday: 0 });
    expect(p.assign).toEqual({ a: 'support', b: 'core', c: 'stretch' });
  });
});

describe('level split', () => {
  it('uses the lesson own support/core/stretch lists when present', () => {
    const wq = { a: mcq('a'), b: mcq('b'), c: steps('c') };
    const s = splitLevels({ title: 't', subject: 'x', worksheetQuestions: wq, worksheets: { support: ['a'], core: ['a', 'b'], stretch: ['c'] } }, 5);
    expect(s.support.map((q) => q.id)).toEqual(['a']); expect(s.stretch.map((q) => q.id)).toEqual(['c']);
  });
  it('invents sensible levels when the lesson has none, and drops invalid questions', () => {
    const bad = { id: 'bad', type: 'mcq', text: 'x', options: ['a', 'b'], answer: 'zzz', marks: 1 } as Question;
    const s = splitLevels({ title: 't', subject: 'x', checks: { a: mcq('a'), b: steps('b'), bad } }, 5);
    expect(s.support.every((q) => q.type !== 'steps')).toBe(true);
    expect(s.stretch[0].id).toBe('b');
    expect([...s.support, ...s.core, ...s.stretch].some((q) => q.id === 'bad')).toBe(false);
  });
  it('validates like a Question', () => {
    expect(questionProblem(mcq('a'))).toBeNull();
    expect(questionProblem({ ...mcq('a'), answer: 'nope' })).toMatch(/mcq answer/);
    expect(questionProblem({ id: 'n', type: 'numeric', text: 'x', answer: 'abc', marks: 1 })).toMatch(/numeric/);
  });
});

describe('minutes budget', () => {
  it('estimates by question type', () => { expect(estimateMinutes(mcq('a'))).toBe(1); expect(estimateMinutes(steps('s'))).toBe(5); });
  it('caps a level at the budget', () => {
    const qs = [steps('1'), steps('2'), steps('3'), mcq('4')];
    const c = capByMinutes(qs, 11);
    expect(c.kept.map((q) => q.id)).toEqual(['1', '2', '4']); expect(c.minutes).toBeLessThanOrEqual(11); expect(c.dropped).toBe(1);
  });
  it('never gives a class more than the daily cap, counting what was already given', () => {
    expect(minutesLeft(40, 25)).toBe(15);
    const src: HomeworkSource = { title: 't', subject: 'x', checks: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`s${i}`, steps(`s${i}`)])) };
    const p = planHomework(src, [{ student_id: 'a' }], { capPerDay: 40, usedToday: 25, requestedMinutes: 30 });
    expect(p.budget).toBe(15);
    for (const lv of ['support', 'core', 'stretch'] as const) expect(p.minutes[lv]).toBeLessThanOrEqual(15);
  });
  it('refuses when the day is full', () => {
    const src: HomeworkSource = { title: 't', subject: 'x', checks: { a: mcq('a') } };
    expect(() => planHomework(src, [], { capPerDay: 40, usedToday: 38 })).toThrow(PlanError);
    expect(() => planHomework({ title: 't', subject: 'x' }, [], { capPerDay: 40, usedToday: 0 })).toThrow(/no usable questions/i);
  });
});

describe('feedback card rule fallback', () => {
  const mathsItems = [mcq('m1', 'add'), steps('m2', 'frac'), steps('m3', 'frac')];
  const mathsRes = [res('m1', true), res('m2', false, 3), res('m3', false, 3)];
  const bioItems = [mcq('b1', 'cell', { text: 'Which organelle makes energy?' }), { ...mcq('b2', 'photosynthesis'), type: 'short' as const, options: undefined, answer: 'chlorophyll' }];
  const bioRes = [res('b1', true), res('b2', false)];

  it('maths child: names the slip and says write every step', () => {
    const c = ruleCard({ lang: 'en', subject: 'Maths', items: mathsItems, results: mathsRes, skills: [{ id: 'frac', name: 'Adding fractions' }], errorPatterns: ['fraction: added denominators'], recheckOn: '2026-12-24', practiceCount: 4 });
    expect(c.fix[0]).toMatch(/Adding fractions/); expect(c.fix[0]).toMatch(/bottom/);
    expect(c.do_next.join(' ')).toMatch(/4 practice questions/); expect(c.do_next.join(' ')).toMatch(/every step/);
    expect(c.summary).toMatch(/^Strong: .* Fix: .* Do: .* I will check again on Thursday\.$/);
  });
  it('biology child gets a different card (key word / diagram), not the maths one', () => {
    const c = ruleCard({ lang: 'en', subject: 'Biology', items: bioItems, results: bioRes, skills: [{ id: 'photosynthesis', name: 'Photosynthesis' }], errorPatterns: ['fraction: added denominators'], practiceCount: 3 });
    expect(c.fix[0]).toMatch(/key word/); expect(c.fix[0]).not.toMatch(/bottom/);
    expect(c.do_next.join(' ')).toMatch(/diagram/); expect(c.do_next.join(' ')).not.toMatch(/every step/);
    expect(subjectKind('Biology')).toBe('science'); expect(subjectKind('Mathematics')).toBe('maths');
  });
  it('is written in the child language and stays kind', () => {
    for (const lang of ['hi', 'te'] as const) {
      const c = ruleCard({ lang, subject: 'Maths', items: mathsItems, results: mathsRes, recheckOn: '2026-12-24', practiceCount: 3 });
      expect(/[^\x00-\x7f]/.test(c.summary)).toBe(true);
      expect([...c.strengths, ...c.fix, ...c.do_next].every(isKind)).toBe(true);
    }
  });
  it('all right: nothing to fix and no re-check', () => {
    const c = ruleCard({ lang: 'en', subject: 'Maths', items: mathsItems, results: [res('m1', true), res('m2', true, 3), res('m3', true, 3)], recheckOn: '2026-12-24' });
    expect(c.fix[0]).toMatch(/Nothing to fix/); expect(c.summary).not.toMatch(/check again/);
  });
  it('rejects LLM text that is unsafe, unkind, malformed or in the wrong language', () => {
    const ok = JSON.stringify({ strengths: ['Good work on cells.'], fix: ['Photosynthesis: name the gas.'], do_next: ['Draw the leaf.'] });
    expect(parseLLMCard(ok, 'en')).not.toBeNull();
    expect(parseLLMCard(JSON.stringify({ strengths: ['You are stupid'], fix: ['x'], do_next: ['y'] }), 'en')).toBeNull();
    expect(parseLLMCard(JSON.stringify({ strengths: ['Call me on 9876543210'], fix: ['x'], do_next: ['y'] }), 'en')).toBeNull();
    expect(parseLLMCard('not json', 'en')).toBeNull();
    expect(parseLLMCard(ok, 'hi')).toBeNull();
  });
});

describe('practice set', () => {
  it('builds a short set for the weak skill from the similar questions, then the same skill', () => {
    const sim = { id: 'x', type: 'mcq' as const, text: 'Similar one', options: ['a', 'b'], answer: 'b', marks: 1 };
    const items = [mcq('m1', 'add'), { ...steps('m2', 'frac'), similar: sim }, mcq('m3', 'frac', { text: 'Another frac' })];
    const p = buildPracticeSet(items, [res('m1', true), res('m2', false, 3), res('m3', false)])!;
    expect(p.skill).toBe('frac');
    expect(p.questions[0].id).toBe('m2~p'); expect(p.questions[0].skill).toBe('frac');
    expect(p.questions.length).toBeLessThanOrEqual(5); expect(p.questions.every((q) => !('similar' in q))).toBe(true);
    expect(p.questions.every((q) => questionProblem(q) === null)).toBe(true);
  });
  it('makes no practice set when everything was right; re-check is two days on (IST)', () => {
    expect(buildPracticeSet([mcq('a')], [res('a', true)])).toBeNull();
    expect(recheckDate(2, new Date('2026-12-21T20:00:00Z'))).toBe('2026-12-24');
  });
});

describe('timetable', () => {
  it('spots overlapping periods on the same day only', () => {
    expect(overlaps([{ weekday: 1, start_time: '09:00', end_time: '09:40' }, { weekday: 1, start_time: '09:40', end_time: '10:20' }])).toBeNull();
    expect(overlaps([{ weekday: 1, start_time: '09:00', end_time: '09:40' }, { weekday: 1, start_time: '09:30', end_time: '10:10' }])).toMatch(/overlaps/);
    expect(overlaps([{ weekday: 1, start_time: '09:00', end_time: '09:40' }, { weekday: 2, start_time: '09:30', end_time: '10:10' }])).toBeNull();
  });
});
