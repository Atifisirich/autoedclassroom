import { describe, expect, it } from 'vitest';
import { ERROR_PATTERNS, GRADER, answersFromOcr, editDistance, gradeAll, gradeQuestion } from './grade.ts';
import { cleanLine, equivalentEquations, equivalentExpr, parseLine, parseNumber, questionVariables, stripLabel, unitOf, valueOf, variablesOf } from './mathsteps.ts';
import type { Question } from '../types.ts';

const eq = (text: string) => { const p = parseLine(text)!; return { l: p.parts[0], r: p.parts[p.parts.length - 1] }; };
const ex = (text: string) => parseLine(text)!.parts[0];

describe('maths reader', () => {
  it('reads numbers in the forms students write', () => {
    expect(parseNumber('3/4')).toBeCloseTo(0.75);
    expect(parseNumber('0.75')).toBeCloseTo(0.75);
    expect(parseNumber('₹ 1,200')).toBe(1200);
    expect(parseNumber('Rs. 1,20,000')).toBe(120000);
    expect(parseNumber('24 cm')).toBe(24);
    expect(parseNumber('90 cm²')).toBe(90);
    expect(parseNumber('1 1/2')).toBeCloseTo(1.5);
    expect(parseNumber('½')).toBeCloseTo(0.5);
    expect(parseNumber('−4')).toBe(-4);
    expect(parseNumber('x = 4 .')).toBe(4);
    expect(parseNumber('50 km/h')).toBe(50);
    expect(parseNumber('50km/hr')).toBe(50);
    expect(parseNumber('25%')).toBeCloseTo(0.25);
    expect(parseNumber('2^3')).toBe(8);
    expect(parseNumber('2³')).toBe(8);
    expect(parseNumber('hello')).toBeNull();
    expect(parseNumber('')).toBeNull();
    expect(parseNumber(7)).toBe(7);
  });
  it('handles implicit multiplication, brackets and messy spacing', () => {
    expect(equivalentExpr(ex('2(x+3)'), ex('2x + 6'))).toBe(true);
    expect(equivalentExpr(ex('2 x'), ex('x*2'))).toBe(true);
    expect(equivalentExpr(ex('(x+1)(x-1)'), ex('x^2 - 1'))).toBe(true);
    expect(equivalentExpr(ex('3x(2)'), ex('6x'))).toBe(true);
    expect(equivalentExpr(ex('2x + 6'), ex('2x + 5'))).toBe(false);
    expect(valueOf(parseLine('5000 x 8 x 3 / 100', [])!.parts[0])).toBe(1200);
    expect(valueOf(ex('2 × (12 + 7)'))).toBe(38);
    expect(parseLine('2 x=8')!.parts.length).toBe(2);
    expect(parseLine('x = 4 .')!.parts.length).toBe(2);
    expect(parseLine('3 +')).toBeNull();
    expect(parseLine('((2)')).toBeNull();
    expect(parseLine('2 $ 3')).toBeNull();
  });
  it('never executes text as code', () => {
    expect(parseLine('alert(1)')).toBeNull();
    expect(parseLine('constructor.constructor("return 1")()')).toBeNull();
    expect(() => parseNumber('process.exit(1)')).not.toThrow(); // words are dropped; nothing is ever evaluated
  });
  it('compares equations by solution set', () => {
    expect(equivalentEquations(eq('2x + 3 = 11'), eq('2x = 8'))).toBe(true);
    expect(equivalentEquations(eq('2x = 8'), eq('x = 4'))).toBe(true);
    expect(equivalentEquations(eq('8 = 2x'), eq('x = 4'))).toBe(true);
    expect(equivalentEquations(eq('x/4 = 3'), eq('x + 8 = 20'))).toBe(true);
    expect(equivalentEquations(eq('2x = 8'), eq('x = 5'))).toBe(false);
    expect(equivalentEquations(eq('2x = 14'), eq('2x = 8'))).toBe(false);
    expect(equivalentEquations(eq('12/x = 3'), eq('x = 4'))).toBe(true);
    expect(equivalentEquations(eq('x^2 = 9'), eq('x = 3'))).toBe(false);
  });
  it('finds variables, units and labels', () => {
    expect(variablesOf('2x = 8')).toEqual(['x']);
    expect(variablesOf('5 m')).toEqual([]);
    expect(variablesOf('5 x 4')).toEqual([]);
    expect(questionVariables('Find the value of 3a + 2b when a = 4 and b = 5.').sort()).toEqual(['a', 'b']);
    expect(questionVariables('Find a number that is 5 m long.')).toEqual([]);
    expect(unitOf('24 cm')).toBe('cm');
    expect(unitOf('24')).toBeNull();
    expect(stripLabel('Cost of 1 pen = 96 ÷ 8 = 12').trim()).toBe('96 ÷ 8 = 12');
    expect(stripLabel('In 1 hour → 150/3 = 50 km').trim()).toBe('150/3 = 50 km');
    expect(stripLabel('2x + 3 = 11')).toBe('2x + 3 = 11');
    expect(stripLabel('10% of 240 = 24')).toBe('10% of 240 = 24');
    expect(cleanLine('Ans: x = 4 .')).toBe('x = 4');
  });
});

describe('mcq', () => {
  const q: Question = { id: 'm', type: 'mcq', text: 'LCM of 4 and 6?', options: ['12', '24', '10', '2'], answer: '12', marks: 1, hint: 'List multiples.', explain: 'First common multiple.' };
  it('accepts the option text or its letter', () => {
    for (const a of ['12', ' 12 ', 'A', 'a', '(a)', 'a)', 'A. 12', 'option a']) expect(gradeQuestion(q, a).correct, a).toBe(true);
    for (const a of ['24', 'B', 'd', 'E', 'twelve', '1']) expect(gradeQuestion(q, a).correct, a).toBe(false);
    expect(gradeQuestion(q, '12').feedback).toContain('First common multiple.');
    expect(gradeQuestion(q, 'B').feedback).toContain('Hint: List multiples.');
    expect(gradeQuestion(q, '').feedback).toBe('Not answered.');
  });
  it('matches text options case-insensitively', () => {
    const t: Question = { id: 't', type: 'mcq', text: '?', options: ['She added the denominators', 'No mistake'], answer: 'She added the denominators', marks: 2 };
    expect(gradeQuestion(t, 'she added the denominators.').marks).toBe(2);
    expect(gradeQuestion(t, 'B').marks).toBe(0);
  });
});

describe('numeric', () => {
  const q = (answer: string): Question => ({ id: 'n', type: 'numeric', text: 'q', answer, marks: 2 });
  it('is tolerant about form: fractions, decimals, units, ₹, commas, alternatives', () => {
    expect(gradeQuestion(q('3/4'), '0.75').correct).toBe(true);
    expect(gradeQuestion(q('0.5'), '1/2').correct).toBe(true);
    expect(gradeQuestion(q('1200'), '₹1,200').correct).toBe(true);
    expect(gradeQuestion(q('1200'), 'Rs. 1200.00').correct).toBe(true);
    expect(gradeQuestion(q('24 cm'), '24cm').correct).toBe(true);
    expect(gradeQuestion(q('2/3'), '0.67').correct).toBe(true);
    expect(gradeQuestion(q('2/3'), '0.7').correct).toBe(false);
    expect(gradeQuestion(q('19/12|1 7/12'), '1 7/12').correct).toBe(true);
    expect(gradeQuestion(q('4|-4'), '-4').correct).toBe(true);
    expect(gradeQuestion(q('70'), '70%').correct).toBe(true);
    expect(gradeQuestion(q('12'), 12).correct).toBe(true);
    expect(gradeQuestion(q('12'), 'x = 12').correct).toBe(true);
    expect(gradeQuestion(q('12'), '13').correct).toBe(false);
    expect(gradeQuestion(q('12'), 'twelve').correct).toBe(false);
  });
  it('notes a missing unit without taking marks', () => {
    const r = gradeQuestion(q('24 cm'), '24');
    expect(r.marks).toBe(2);
    expect(r.errorPattern).toBe(ERROR_PATTERNS.unit);
    expect(r.feedback).toMatch(/unit/);
  });
  it('recognises "added denominators" and "forgot to carry"', () => {
    expect(gradeQuestion({ id: 'f', type: 'numeric', text: 'Find 1/2 + 1/3', answer: '5/6', marks: 1 }, '2/5').errorPattern).toBe(ERROR_PATTERNS.fraction);
    expect(gradeQuestion({ id: 'c', type: 'numeric', text: 'Add: 47 + 38', answer: '85', marks: 1 }, '75').errorPattern).toBe(ERROR_PATTERNS.carry);
    expect(gradeQuestion({ id: 'c2', type: 'numeric', text: 'Add: 4.75 + 3.68', answer: '8.43', marks: 1 }, '7.33').errorPattern).toBe(ERROR_PATTERNS.carry);
    expect(gradeQuestion({ id: 'c3', type: 'numeric', text: 'Add: 47 + 38', answer: '85', marks: 1 }, '86').errorPattern).toBeUndefined();
  });
});

describe('short', () => {
  const q: Question = { id: 's', type: 'short', text: 'Process by which plants make food?', answer: 'photosynthesis', marks: 1 };
  it('normalises and allows one slip in words of five letters or more', () => {
    expect(gradeQuestion(q, 'Photosynthesis.').correct).toBe(true);
    expect(gradeQuestion(q, '  PHOTOSYNTHESIS ').errorPattern).toBeUndefined();
    const r = gradeQuestion(q, 'photosynthsis');
    expect(r.correct).toBe(true);
    expect(r.errorPattern).toBe('spelling');
    expect(r.feedback).toMatch(/spelling/);
    expect(gradeQuestion(q, 'photosinthsis').correct).toBe(false); // two slips
    expect(gradeQuestion(q, 'it is photosynthesis').correct).toBe(true);
    expect(gradeQuestion(q, 'not photosynthesis').correct).toBe(false);
    expect(gradeQuestion(q, 'respiration').correct).toBe(false);
  });
  it('does not fuzzy-match short words or numbers', () => {
    const s: Question = { id: 's2', type: 'short', text: '?', answer: 'noun|a noun', marks: 1 };
    expect(gradeQuestion(s, 'The noun').correct).toBe(true);
    expect(gradeQuestion(s, 'nous').correct).toBe(false);
    const n: Question = { id: 's3', type: 'short', text: '?', answer: '1947', marks: 1 };
    expect(gradeQuestion(n, '1947').correct).toBe(true);
    expect(gradeQuestion(n, '1957').correct).toBe(false);
    expect(editDistance('kitten', 'sitting')).toBe(3);
  });
});

describe('steps', () => {
  const q: Question = { id: 'st', type: 'steps', text: 'Solve: 2x + 3 = 11', answer: 'x = 4', marks: 3, rubric: [{ step: 'Take 3 to the other side', marks: 1, expect: '2x = 8' }, { step: 'Solve for x', marks: 2, expect: 'x = 4' }] };
  it('gives every step its marks when the working is right', () => {
    const r = gradeQuestion(q, { final: 'x = 4', steps: ['2x + 3 = 11', '2x = 8', 'x = 4'] });
    expect(r.marks).toBe(3);
    expect(r.correct).toBe(true);
    expect(r.steps!.map((s) => s.ok)).toEqual([true, true]);
    expect(r.errorPattern).toBeUndefined();
  });
  it('gives only the final-step marks for a correct answer with no working, and asks for working', () => {
    const r = gradeQuestion(q, { final: 'x = 4', steps: [] });
    expect(r.marks).toBe(2);
    expect(r.correct).toBe(false);
    expect(r.feedback).toMatch(/show your working/i);
    expect(gradeQuestion(q, 'x = 4').marks).toBe(2);
    expect(gradeQuestion(q, { final: '4', steps: ['x = 4'] }).marks).toBe(2); // repeating the answer is not working
  });
  it('points at the first wrong line and names the sign error', () => {
    const r = gradeQuestion(q, { final: 'x = 7', steps: ['2x + 3 = 11', '2x = 11 + 3', '2x = 14', 'x = 7'] });
    expect(r.marks).toBe(0);
    expect(r.errorPattern).toBe(ERROR_PATTERNS.sign);
    expect(r.feedback).toContain('Check line 2');
    expect(r.feedback).toContain('2x = 11 + 3');
  });
  it('names the other patterns', () => {
    const div: Question = { id: 'd', type: 'steps', text: 'Solve: 3x = 12', answer: 'x = 4', marks: 2, rubric: [{ step: 'Divide both sides by 3', marks: 2, expect: 'x = 4' }] };
    expect(gradeQuestion(div, { final: 'x = 12', steps: ['3x = 12', 'x = 12'] }).errorPattern).toBe(ERROR_PATTERNS.divide);
    expect(gradeQuestion(q, { final: 'x = 3', steps: ['2x = 8', 'x = 3'] }).errorPattern).toBe(ERROR_PATTERNS.slip);
    const fr: Question = { id: 'f', type: 'steps', text: 'Find: 2/3 + 1/4', answer: '11/12', marks: 3, rubric: [{ step: 'Common denominator', marks: 1, expect: '8/12 + 3/12' }, { step: 'Add', marks: 2, expect: '11/12' }] };
    expect(gradeQuestion(fr, { final: '3/7', steps: ['2/3 + 1/4 = 3/7'] }).errorPattern).toBe(ERROR_PATTERNS.fraction);
    const carry: Question = { id: 'c', type: 'steps', text: 'Find the total cost: 47 + 38', answer: '85', marks: 2, rubric: [{ step: 'Add', marks: 2, expect: '85' }] };
    expect(gradeQuestion(carry, { final: '75', steps: ['47 + 38 = 75'] }).errorPattern).toBe(ERROR_PATTERNS.carry);
    const unit: Question = { id: 'u', type: 'steps', text: 'A square has side 6 cm. Find its perimeter.', answer: '24 cm', marks: 2, rubric: [{ step: 'Multiply by 4', marks: 1, expect: '4 × 6' }, { step: 'Answer', marks: 1, expect: '24 cm' }] };
    const u = gradeQuestion(unit, { final: '24', steps: ['4 × 6', '= 24'] });
    expect(u.marks).toBe(2);
    expect(u.errorPattern).toBe(ERROR_PATTERNS.unit);
  });
  it('accepts another valid method and equivalent lines', () => {
    expect(gradeQuestion(q, { final: 'x = 4', steps: ['x + 3/2 = 11/2', 'x = 8/2', 'x = 4'] }).marks).toBe(3);
    expect(gradeQuestion(q, { final: 'x=4', steps: ['8 = 2x', '4 = x'] }).marks).toBe(3);
    expect(gradeQuestion(q, { final: 'x = 4 .', steps: ['2 x=8', 'x = 4 .'] }).marks).toBe(3);
  });
  it('wants the simplest form when the question asks for it', () => {
    const s: Question = { id: 'sf', type: 'steps', text: 'Add 1/4 + 1/4 and give the answer in simplest form.', answer: '1/2', marks: 2, rubric: [{ step: 'Add', marks: 1, expect: '2/4' }, { step: 'Simplify', marks: 1, expect: '1/2' }] };
    expect(gradeQuestion(s, { final: '2/4', steps: ['1/4 + 1/4 = 2/4'] }).marks).toBe(1);
    expect(gradeQuestion(s, { final: '1/2', steps: ['1/4 + 1/4 = 2/4', '= 1/2'] }).marks).toBe(2);
  });
  it('sends unreadable or uncheckable working to the teacher', () => {
    const r = gradeQuestion(q, { final: 'x = 5', steps: ['@@ ## !!', 'x = 5'] });
    expect(r.needsReview).toBe(true);
    const odd: Question = { ...q, id: 'odd', rubric: [{ step: 'Explain the idea', marks: 1 }, { step: 'Solve', marks: 2, expect: 'x = 4' }] };
    expect(gradeQuestion(odd, { final: 'x = 4', steps: ['because 3 moves over', 'x = 4'] }).needsReview).toBe(true);
  });
  it('reads working from OCR lines', () => {
    expect(answersFromOcr(['2x + 3 = 11', '2x = 8', 'x = 4 .'])).toEqual({ final: 'x = 4', steps: ['2x + 3 = 11', '2x = 8', 'x = 4 .'] });
    expect(answersFromOcr(['15/100 × 240', '= 36']).final).toBe('36');
    expect(answersFromOcr([]).final).toBe('');
    expect(gradeQuestion(q, answersFromOcr(['2x = 8', 'x = 4'])).marks).toBe(3);
    expect(gradeQuestion(q, ['2x = 8', 'x = 4']).marks).toBe(3);
    expect(gradeQuestion(q, '2x = 8\nx = 4').marks).toBe(3);
  });
});

describe('long', () => {
  const q: Question = { id: 'l', type: 'long', text: 'Why can we not add 1/2 and 1/3 directly?', marks: 4, rubric: [{ step: 'Pieces differ in size', marks: 2, expect: 'different size, unequal parts' }, { step: 'Common denominator needed', marks: 2, expect: 'common denominator, same denominator, LCM' }] };
  it('gives provisional marks from the rubric and ALWAYS asks for review', () => {
    const full = gradeQuestion(q, 'The pieces are a different size, so we first need a common denominator.');
    expect(full.marks).toBe(4);
    expect(full.needsReview).toBe(true);
    const half = gradeQuestion(q, 'We must find the LCM first.');
    expect(half.marks).toBe(2);
    expect(half.needsReview).toBe(true);
    expect(half.feedback).toMatch(/Provisional/);
    const none = gradeQuestion(q, 'I do not know.');
    expect(none.marks).toBe(0);
    expect(none.needsReview).toBe(true);
    expect(gradeQuestion(q, '').needsReview).toBe(true);
    expect(gradeQuestion({ id: 'l2', type: 'long', text: 'Describe your village.', marks: 5 }, 'It is green.').needsReview).toBe(true);
  });
});

describe('gradeAll', () => {
  it('adds up marks, names the grader and flags review when any answer needs it', () => {
    const qs: Question[] = [
      { id: 'a', type: 'mcq', text: '?', options: ['1', '2'], answer: '2', marks: 1 },
      { id: 'b', type: 'numeric', text: '?', answer: '0.5', marks: 2 },
      { id: 'c', type: 'short', text: '?', answer: 'noun', marks: 1 },
    ];
    const r = gradeAll(qs, { a: 'B', b: '1/2' });
    expect(r).toMatchObject({ marks: 3, max: 4, needsReview: false, grader: 'local-rules-v1' });
    expect(GRADER).toBe('local-rules-v1');
    expect(r.results.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(r.results[2].feedback).toBe('Not answered.');
    const withLong = gradeAll([...qs, { id: 'd', type: 'long', text: '?', marks: 3 }], { d: 'text' });
    expect(withLong.needsReview).toBe(true);
    expect(gradeAll([], {})).toMatchObject({ marks: 0, max: 0, results: [] });
  });
});
