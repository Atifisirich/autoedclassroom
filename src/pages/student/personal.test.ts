import { describe, expect, it } from 'vitest';
import { acceptCard, calledMe, dismissCard, expireCards, firstNameOf, planQuestion, ptr, questionId } from './personal';

const card = (to: string, text = 'Try with 2 sweets first', kind: 'easier' | 'hint' = 'easier') => ({ t: 'card.personal' as const, to, card: { kind, text } });

describe('private cards', () => {
  it('keeps only my own card', () => {
    expect(acceptCard([], 's1', card('s2'))).toEqual([]);
    expect(acceptCard([], null, card('s1'))).toEqual([]);
    const mine = acceptCard([], 's1', card('s1'), 100);
    expect(mine).toHaveLength(1); expect(mine[0].text).toBe('Try with 2 sweets first');
  });
  it('ignores duplicates, empty text, and caps the strip', () => {
    let c = acceptCard([], 's1', card('s1'), 1);
    c = acceptCard(c, 's1', card('s1'), 2); expect(c).toHaveLength(1);
    expect(acceptCard(c, 's1', card('s1', '  ')).length).toBe(1);
    for (let i = 0; i < 8; i++) c = acceptCard(c, 's1', card('s1', `t${i}`, 'hint'), 10 + i);
    expect(c).toHaveLength(4); expect(c[3].text).toBe('t7');
  });
  it('dismisses and expires', () => {
    const c = acceptCard([], 's1', card('s1'), 0);
    expect(dismissCard(c, c[0].id)).toEqual([]);
    expect(expireCards(c, 1000, 180000)).toHaveLength(1);
    expect(expireCards(c, 200000, 180000)).toHaveLength(0);
  });
});

describe('asking my teacher', () => {
  it('sends a normal question', () => expect(planQuestion('  why is 3 + 4 = 7? ')).toEqual({ action: 'send', text: 'why is 3 + 4 = 7?' }));
  it('ignores empty text', () => expect(planQuestion('   ')).toEqual({ action: 'empty' }));
  it('never sends wellbeing text: replies kindly', () => {
    const p = planQuestion('I want to hurt myself');
    expect(p.action).toBe('held');
    if (p.action === 'held') expect(p.reply).toMatch(/talk to your teacher/i);
  });
  it('holds unsafe words with the gentle reply', () => {
    const p = planQuestion('this is shit');
    expect(p.action).toBe('held');
  });
  it('makes unique-ish ids', () => { expect(questionId('abcdefghij', 5)).toMatch(/^q-abcdefgh-/); expect(questionId(null, 5)).toMatch(/^q-x-/); });
});

describe('cold call', () => {
  it('matches by id, else by first name', () => {
    expect(calledMe({ t: 'callon', first_name: 'Anil', student_id: 's1' }, 's1', 'Ravi K')).toBe(true);
    expect(calledMe({ t: 'callon', first_name: 'Anil', student_id: 's2' }, 's1', 'Anil K')).toBe(false);
    expect(calledMe({ t: 'callon', first_name: 'anil' }, 's1', 'Anil Kumar')).toBe(true);
    expect(calledMe({ t: 'callon', first_name: 'Ravi' }, 's1', '')).toBe(false);
  });
  it('first names and strings', () => { expect(firstNameOf(' Anil  Kumar')).toBe('Anil'); expect(ptr('ask', 'hi')).not.toBe(ptr('ask', 'en')); });
});
