import { describe, expect, it } from 'vitest';
import { gradeAllWithLLM } from './llm.ts';
import type { LLMProvider, Question } from '../types.ts';

const qs: Question[] = [
  { id: 'a', type: 'mcq', text: 'x', options: ['1', '2'], answer: '2', marks: 1 },
  { id: 'b', type: 'long', text: 'Explain photosynthesis', marks: 4, rubric: [{ step: 'light', marks: 2 }, { step: 'glucose', marks: 2 }] },
];
const llm = (text: string): LLMProvider => ({ name: 'fake', model: 'm', complete: async () => ({ text, inputTokens: 10, outputTokens: 5, costInr: 0.01 }) });

describe('gradeAllWithLLM', () => {
  it('is the local grader without a model', async () => {
    const r = await gradeAllWithLLM(null, qs, { a: '2', b: 'plants use light' });
    expect(r.grader).toBe('local-rules-v1'); expect(r.usage).toBeUndefined();
  });
  it('lets the model mark long answers but keeps them for teacher review and clamps marks', async () => {
    const r = await gradeAllWithLLM(llm('{"marks": 99, "feedback": "Good."}'), qs, { a: '2', b: 'Plants make glucose using light.' });
    expect(r.results[0].marks).toBe(1);
    expect(r.results[1].marks).toBe(4); expect(r.results[1].needsReview).toBe(true); expect(r.needsReview).toBe(true);
    expect(r.usage?.calls).toBe(1); expect(r.grader).toContain('fake');
  });
  it('falls back to local when the model fails or returns junk', async () => {
    const bad: LLMProvider = { name: 'x', model: 'm', complete: async () => { throw new Error('down'); } };
    const r = await gradeAllWithLLM(bad, qs, { a: '2', b: 'light and glucose' });
    expect(r.results[1].needsReview).toBe(true); expect(r.grader).toBe('local-rules-v1');
    const j = await gradeAllWithLLM(llm('nope'), qs, { a: '2', b: 'light' });
    expect(j.grader).toBe('local-rules-v1'); expect(j.results[1].marks).toBeLessThanOrEqual(4);
  });
});
