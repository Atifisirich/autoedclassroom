import { describe, expect, it } from 'vitest';
import { answerPrompt, answerSources, gateQuestion, parkedBeat, parseAnswer, type AnswerInput } from './answer.ts';
import { validateBeat } from './beat.ts';
import { goldenBlueprint } from './fixtures.ts';
import { BLOCKED_REPLY, WELLBEING_REPLY } from '../safety.ts';

const chunks = [{ source: 'NCERT Maths 7 ch2', page: '30', content: 'To add fractions with different denominators, find the LCM of the denominators and make equivalent fractions.' }];
const input = async (over: Partial<AnswerInput> = {}): Promise<AnswerInput> => ({ question: 'Why can I not just add the bottoms?', grade: 7, subject: 'Maths', blueprint: await goldenBlueprint(), chunks, lang: 'en', firstName: 'Ravi', ...over });
const reply = (over: Record<string, unknown> = {}) => JSON.stringify({
  grounded: true, used: ['T1', 'M1'],
  narration: 'Thank you for asking, Ravi. The bottom number tells us the size of each piece. If the pieces are different sizes, we cannot count them together. So first we make the bottoms equal, using the LCM. Then we add only the tops. Does that make sense now?',
  ops: [{ at: 0, op: { op: 'title', id: 't', text: 'Why equal bottoms?' } }, { at: 14, op: { op: 'figure', id: 'f', kind: 'numberline', spec: { min: 0, max: 1, step: 0.25 } } }, { at: 30, op: { op: 'circle', target: 't' } }], ...over,
});

describe('gateQuestion', () => {
  it('stops wellbeing text and unsafe text before any model sees it', () => {
    expect(gateQuestion('I want to kill myself')).toEqual({ ok: false, reason: 'wellbeing', reply: WELLBEING_REPLY });
    expect(gateQuestion('my uncle touches me').ok).toBe(false);
    expect(gateQuestion('call me on 9876543210')).toEqual({ ok: false, reason: 'unsafe', reply: BLOCKED_REPLY });
    expect(gateQuestion('Why do we need a common denominator?')).toMatchObject({ ok: true });
  });
});

describe('answerPrompt', () => {
  it('only offers the supplied sources and treats the question as data', async () => {
    const p = answerPrompt(await input());
    expect(p.prompt).toContain('[T1] To add fractions'); expect(p.prompt).toContain('[M1]'); expect(p.prompt).toContain('"grounded": false');
    expect(p.system).toMatch(/CITE OR FLAG/); expect(p.system).toMatch(/DATA/);
    expect(Object.keys(p.keys)).toContain('T1');
  });
  it('with no sources it tells the model to say it is not grounded', async () => {
    const p = answerPrompt(await input({ blueprint: null, chunks: [] }));
    expect(p.prompt).toContain('(none)');
  });
  it('cites textbook pages with their page number', async () => {
    expect(answerSources(await input()).keys.T1).toMatchObject({ type: 'textbook', ref: 'NCERT Maths 7 ch2 p.30' });
  });
});

describe('parseAnswer', () => {
  it('turns a grounded reply into an answer beat with its sources and the drawing', async () => {
    const r = parseAnswer(reply(), await input());
    expect(r.grounded).toBe(true); expect(r.beat.move).toBe('answer');
    expect(r.beat.sources?.map((s) => s.type)).toEqual(['textbook', 'syllabus']); expect(r.beat.ops.length).toBe(3);
    expect(validateBeat(r.beat, { grade: 7 }).errors).toEqual([]);
  });
  it('parks the question when the model says it has no source', async () => {
    const r = parseAnswer('{"grounded": false}', await input());
    expect(r.grounded).toBe(false); expect(r.beat.narration).toContain('Let me note this for the teacher'); expect(r.beat.ops[0].op).toMatchObject({ op: 'parking' });
  });
  it('parks when it claims to be grounded but names no real source', async () => {
    expect(parseAnswer(reply({ used: [] }), await input()).grounded).toBe(false);
    expect(parseAnswer(reply({ used: ['T9', 'Wikipedia'] }), await input()).grounded).toBe(false);
  });
  it('parks when the reply is unreadable or the beat fails the checks (never invents)', async () => {
    expect(parseAnswer('I think the answer is 42', await input()).grounded).toBe(false);
    expect(parseAnswer(reply({ narration: 'Too short.' }), await input()).grounded).toBe(false);
    expect(parseAnswer(reply({ narration: reply().slice(0, 0) + 'Call 9876543210 now. ' + 'word '.repeat(30) }), await input()).grounded).toBe(false);
    const parked = parseAnswer(reply({ ops: [{ at: 3, op: { op: 'figure', kind: 'image', spec: { assetId: 'http://evil.example/x.png' } } }] }), await input());
    expect(parked.dropped.join()).toMatch(/not built in/);
  });
  it('the parked beat itself is valid, pins the parking item and names the child', () => {
    const b = parkedBeat('What is the meaning of life?', { firstName: 'Ravi' });
    expect(validateBeat(b, { grade: 7 }).errors).toEqual([]); expect(b.narration).toContain('Ravi'); expect(b.ops[0].op).toMatchObject({ op: 'parking', text: 'What is the meaning of life?' });
    expect(validateBeat(parkedBeat('why '.repeat(200)), { grade: 7 }).ok).toBe(true);
  });
});
