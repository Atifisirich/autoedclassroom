// Test fixtures for the teacher brain: canned model replies and a ready blueprint. No network. (Used by the *.test.ts files.)
import { blueprintCalls, generateBlueprint, parseBlueprint, seedSpine, spineHalves, stitchBlueprint, parseCorePart, parseSeedsPart, type BlueprintParams, type CompleteFn, type PartCall } from './blueprint.ts';
import type { Beat, Blueprint, ClassSnapshot, StudentSnapshot } from './types.ts';

export const PARAMS: BlueprintParams = {
  topic: 'Adding fractions with unlike denominators', chapter: 'Fractions and Decimals', grade: 7, subject: 'Maths', board: 'CBSE', durationMin: 40,
  textbook: [
    { ref: 'NCERT Maths 7 ch2 p.30', text: 'To add fractions with different denominators, first find a common denominator, usually the LCM of the denominators, make equivalent fractions, then add the numerators.' },
    { ref: 'NCERT Maths 7 ch2 p.32', text: 'Two fractions are equivalent if one is obtained by multiplying the numerator and denominator of the other by the same number.' },
  ],
};

export const cannedCore = (over: Record<string, unknown> = {}) => JSON.stringify({
  goals: ['I can find a common denominator for two fractions', 'I can add fractions with different denominators', 'I can check if my answer is reasonable'],
  prerequisites: [{ skill: 'equivalent-fractions', name: 'Equivalent fractions' }, { skill: 'lcm', name: 'LCM of two numbers' }],
  misconceptions: [
    { wrong: 'Adding the numerators and the denominators: 1/2 + 1/3 = 2/5', why: 'children treat the top and bottom as separate whole numbers', fix: 'Pieces must be the same size before we count them, so first make the denominators equal.' },
    { wrong: 'Using any common multiple and forgetting to change the numerator', why: 'only the bottom number is changed', fix: 'Whatever we do to the bottom, we do to the top as well.' },
    { wrong: 'Not reducing the final fraction', why: 'the answer looks finished', fix: 'Check if the top and bottom share a factor.' },
  ],
  examples: [
    { id: 'ex1', text: 'Asha eats 1/2 of a roti and 1/4 of another roti. How much roti did she eat in all?', answer: '3/4', context: 'roti at home' },
    { id: 'ex2', text: 'Add 2/3 and 1/5.', answer: '13/15', context: 'plain fractions' },
    { id: 'ex3', text: 'Ravi runs 3/4 km to the kirana shop and 1/6 km to the bus stop. How far does he run in all?', answer: '11/12 km', context: 'kirana shop and bus stop' },
    { id: 'ex4', text: 'Meena adds 1/3 and 1/6 and writes 2/9. Find her mistake and correct it.', answer: '1/2', context: 'cricket scorebook' },
  ],
  analogies: ['Pieces of different sized rotis cannot be counted together until we cut them into equal pieces', 'Rupee coins: we cannot add 50 paise and 25 paise coins by counting coins, we convert to paise first', 'Cricket overs: balls and overs must be the same unit before we add'],
  recap: ['Make the denominators the same first', 'Change the numerator the same way as the denominator', 'Add only the numerators', 'Reduce the answer'],
  dinner: ['What do we do first when we add two fractions with different bottoms?', 'Can you show me 1/2 + 1/4 using a roti?'],
  ...over,
});

const mcq = (id: string, text: string, skill: string) => ({ id, type: 'mcq', text, options: ['3/4', '2/6', '1/3', '2/4'], answer: '3/4', hint: 'Make the bottoms equal.', explain: 'Half is two quarters, so two quarters and one quarter make three quarters.', skill, marks: 1 });

export function cannedSeeds(part: 'first' | 'second', over: { placeholder?: boolean; dropChecks?: boolean } = {}): string {
  const half = spineHalves(PARAMS.durationMin!)[part === 'first' ? 0 : 1];
  const seeds = half.map((sp) => ({
    id: sp.id, goal: `${sp.move === 'hook' ? 'Start with a roti-sharing story' : `Teach step ${sp.id} of adding fractions`} (${sp.move}).`, skill: sp.move === 'prior' ? 'equivalent-fractions' : 'add-unlike-fractions',
    sources: sp.move === 'explain' && sp.id.endsWith('4') ? [] : [{ type: 'textbook', ref: 'NCERT Maths 7 ch2 p.30' }],
  }));
  if (over.placeholder) seeds[0].goal = '[Reviewer: write the hook here]';
  const checks: Record<string, unknown> = {};
  if (!over.dropChecks) for (const sp of half) if (sp.checkId) checks[sp.checkId] = mcq(sp.checkId, `Question for ${sp.id}: what is 1/2 + 1/4?`, 'add-unlike-fractions');
  return JSON.stringify({ seeds, checks });
}

/** A fake model: answers each part with the canned reply. `script` can change a reply per (part, attempt). */
export function fakeComplete(script: Partial<Record<string, (attempt: number) => string | Error>> = {}): { complete: CompleteFn; calls: { part: string; attempt: number; timeoutMs: number; tier: string }[]; concurrent: { max: number } } {
  const calls: { part: string; attempt: number; timeoutMs: number; tier: string }[] = []; const concurrent = { max: 0 }; let running = 0;
  const complete: CompleteFn = async (c, timeoutMs) => {
    calls.push({ part: c.part, attempt: c.attempt, timeoutMs, tier: c.tier });
    running++; concurrent.max = Math.max(concurrent.max, running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    const custom = script[c.part]?.(c.attempt);
    if (custom instanceof Error) throw custom;
    const text = custom ?? (c.part === 'core' ? cannedCore() : cannedSeeds(c.part));
    return { text, costInr: 0.5, inputTokens: 1000, outputTokens: 1000, model: 'fake' };
  };
  return { complete, calls, concurrent };
}

let cached: Blueprint | null = null;
/** A valid stitched blueprint (built from the canned replies). */
export async function goldenBlueprint(): Promise<Blueprint> {
  if (cached) return structuredClone(cached);
  const r = await generateBlueprint(fakeComplete().complete, PARAMS);
  if (!r.blueprint) throw new Error('fixture failed');
  cached = r.blueprint; return structuredClone(cached);
}

export const kid = (id: string, name: string, over: Partial<StudentSnapshot> = {}): StudentSnapshot => ({ student_id: id, first_name: name, language: 'en', level: 'core', present: true, mastery: {}, recentMistakes: [], needs: [], lastAskedAt: null, ...over });
export const roster = (n = 10): StudentSnapshot[] => Array.from({ length: n }, (_, i) => kid(`st${i + 1}`, ['Asha', 'Ravi', 'Meena', 'Imran', 'Lakshmi', 'Kiran', 'Priya', 'Arjun', 'Kavya', 'Rahul', 'Anita', 'Sunil'][i % 12], { level: i % 3 === 0 ? 'support' : i % 3 === 1 ? 'core' : 'stretch' }));
export const classOf = (students: StudentSnapshot[], lost = 0): ClassSnapshot => ({ section_id: 'sec1', students, lostCount: lost, presentCount: students.filter((s) => s.present).length });

export const GOOD_BEAT_JSON = JSON.stringify({
  narration: 'Look at this roti. Asha ate half of it, and then she ate one more quarter. Can we add a half and a quarter straight away? No, because the pieces are different sizes. So first we cut the half into two quarters. Now every piece is a quarter, and we can count them easily.',
  ops: [
    { at: 0, op: { op: 'title', id: 't1', text: 'Adding unlike fractions' } },
    { at: 8, op: { op: 'math', id: 'm1', latex: '\\frac{1}{2} + \\frac{1}{4}' } },
    { at: 27, op: { op: 'point', target: 'm1' } },
    { at: 36, op: { op: 'figure', id: 'f1', kind: 'numberline', spec: { min: 0, max: 1, step: 0.25, marks: [{ value: 0.5, label: '1/2' }] }, caption: 'quarters' } },
  ],
  thinkSec: 5, note: 'Show with a real roti if you have one.',
});

export { blueprintCalls, parseBlueprint, seedSpine, stitchBlueprint, parseCorePart, parseSeedsPart };
export type { PartCall, Beat };
