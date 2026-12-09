import { describe, expect, it } from 'vitest';
import type { Beat, Blueprint } from '../shared/teaching/types';
import { beatCaption, checkFailed, checkFromTally, dropQuestion, enqueueQuestion, extractCards, facilitatorScript, firstName } from './helpers';

const beat = (over: Partial<Beat> = {}): Beat => ({ id: 'b', move: 'explain', narration: 'Look at this pizza. It has eight slices.', ops: [], ...over });

describe('beatCaption', () => {
  it('uses the board title when the beat writes one', () => { expect(beatCaption(beat({ ops: [{ at: 0, op: { op: 'title', text: 'Adding fractions' } }] }))).toBe('Adding fractions'); });
  it('else the first sentence', () => { expect(beatCaption(beat())).toBe('Look at this pizza.'); });
  it('is short', () => { expect(beatCaption(beat({ narration: 'word '.repeat(100) })).length).toBeLessThanOrEqual(90); });
});
describe('checks', () => {
  const q = { id: 'q1', skill: 'add', answer: '3/4' };
  it('turns a poll tally into the result the teacher brain reads, with wrong options but no names', () => {
    const r = checkFromTally(q, { counts: { '3/4': 6, '2/4': 3, '1/4': 0 }, responded: 9, correct: 6, answer: '3/4' });
    expect(r).toEqual({ questionId: 'q1', skill: 'add', total: 9, correct: 6, wrongByOption: { '2/4': 3 } });
    expect(JSON.stringify(r)).not.toMatch(/student|name/i);
  });
  it('flags a failed check only with enough answers', () => {
    expect(checkFailed({ questionId: 'q', total: 10, correct: 4 })).toBe(true);
    expect(checkFailed({ questionId: 'q', total: 10, correct: 8 })).toBe(false);
    expect(checkFailed({ questionId: 'q', total: 2, correct: 0 })).toBe(false);
    expect(checkFailed(null)).toBe(false);
  });
});
describe('extractCards', () => {
  it('reads only well-formed private cards from the beat payload', () => {
    const b = { ...beat(), cards: [{ student_id: 'a', kind: 'easier', text: ' Try this first ' }, { student_id: 'b', kind: 'secret', text: 'x' }, { kind: 'hint', text: 'no id' }, 'junk', { student_id: 'c', kind: 'praise', text: '' }] } as Beat;
    expect(extractCards(b)).toEqual([{ student_id: 'a', kind: 'easier', text: 'Try this first' }]);
  });
  it('nothing without a payload (the browser never reads other students\' data)', () => { expect(extractCards(beat({ note: 'for Anita: easier' }))).toEqual([]); });
});
describe('student questions', () => {
  it('queues a question with the first name only', () => {
    const q = enqueueQuestion([], { id: '1', text: 'Why is 1/2 = 2/4?', lang: 'en', first_name: 'Anita Rao', student_id: 's1' }, 5);
    expect(q).toEqual([{ id: '1', text: 'Why is 1/2 = 2/4?', lang: 'en', first_name: 'Anita', student_id: 's1', at: 5 }]);
  });
  it('ignores duplicates and empty text', () => {
    const q = enqueueQuestion([], { id: '1', text: 'hello there', lang: 'en' });
    expect(enqueueQuestion(q, { id: '1', text: 'again', lang: 'en' })).toBe(q);
    expect(enqueueQuestion(q, { id: '2', text: '   ', lang: 'en' })).toBe(q);
  });
  it('HOLDS wellbeing and unsafe text so it is never offered to the AI', () => {
    const q = enqueueQuestion([], { id: '1', text: 'I want to hurt myself', lang: 'en', first_name: 'Ravi' });
    expect(q[0].held).toBe('wellbeing');
    expect(enqueueQuestion([], { id: '2', text: 'what is a fraction?', lang: 'en' })[0].held).toBeUndefined();
  });
  it('keeps the queue short and can drop an item', () => {
    let q: ReturnType<typeof enqueueQuestion> = [];
    for (let i = 0; i < 40; i++) q = enqueueQuestion(q, { id: String(i), text: `question number ${i}`, lang: 'en' });
    expect(q.length).toBe(30);
    expect(dropQuestion(q, '39').some((x) => x.id === '39')).toBe(false);
  });
  it('firstName', () => { expect(firstName(' Anita  Rao')).toBe('Anita'); expect(firstName(null)).toBe(''); });
});
describe('facilitatorScript', () => {
  const bp: Blueprint = {
    v: 2, topic: 'Adding fractions', grade: 7, subject: 'Maths', board: 'CBSE', durationMin: 40, goals: ['Add fractions with unlike denominators'],
    prerequisites: [{ skill: 'eq', name: 'Equivalent fractions' }], misconceptions: [{ wrong: 'Add the bottoms', why: '', fix: 'Make the bottoms equal first' }],
    examples: [{ id: 'e1', text: '1/2 + 1/3', answer: '5/6', context: 'pizza' }], analogies: [], checks: { c1: { id: 'c1', type: 'mcq', text: '1/4 + 1/4?', options: ['1/2', '2/8'], answer: '1/2', marks: 1 } },
    seeds: [], recap: ['Make the bottoms equal'], tier: 'A',
  };
  it('gives the adult goals, examples with answers, mistakes, questions and the recap', () => {
    const s = facilitatorScript(bp);
    const text = JSON.stringify(s);
    expect(s[0].heading).toBe('Today: Adding fractions');
    for (const bit of ['5/6', 'Add the bottoms', '1/4 + 1/4?', 'Make the bottoms equal', 'Equivalent fractions']) expect(text).toContain(bit);
  });
  it('skips empty sections', () => { expect(facilitatorScript({ ...bp, examples: [], misconceptions: [], prerequisites: [], recap: [], checks: {} })).toHaveLength(1); });
});
