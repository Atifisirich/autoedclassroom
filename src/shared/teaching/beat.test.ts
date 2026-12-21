import { describe, expect, it } from 'vitest';
import { chooseMove, fallbackBeat, figureProblems, likelyMisconception, nextBeatPrompt, parseBeat, parseBeatDetailed, pickCallOn, templateBeat, validateBeat, type BeatContext, type ChooseMoveInput } from './beat.ts';
import { classOf, goldenBlueprint, GOOD_BEAT_JSON, kid, roster } from './fixtures.ts';
import type { Blueprint, CheckResult, Move, StudentSnapshot } from './types.ts';

const CTX: BeatContext = { id: 'b1', move: 'explain', grade: 7 };
const good = () => parseBeat(GOOD_BEAT_JSON, CTX);
const idx = (bp: Blueprint, move: Move, from = 0) => bp.seeds.findIndex((s, i) => i >= from && s.move === move);
const base = async (over: Partial<ChooseMoveInput> = {}): Promise<ChooseMoveInput> => {
  const blueprint = await goldenBlueprint();
  return { blueprint, seedIndex: idx(blueprint, 'explain', 5), history: [], students: roster(20), ...over };
};
/** A check where `wrong` of `total` missed it, choosing the first `wrong` students as the ones who missed. */
const check = (bp: Blueprint, total: number, wrong: number, over: Partial<CheckResult> = {}): CheckResult => {
  const qid = bp.seeds.find((s) => s.checkId)!.checkId!;
  return { questionId: qid, total, correct: total - wrong, missedBy: Array.from({ length: wrong }, (_, i) => `st${i + 1}`), ...over };
};

describe('chooseMove', () => {
  it('follows the plan when nothing is wrong', async () => {
    const i = await base(); const d = chooseMove(i);
    expect(d.move).toBe(i.blueprint.seeds[i.seedIndex].move); expect(d.seedAdvance).toBe(1); expect(d.seed?.id).toBe(i.blueprint.seeds[i.seedIndex].id);
  });
  it('re-teaches when 30% or more missed a check, naming the likely misconception and using a different analogy', async () => {
    const i = await base(); const bp = i.blueprint;
    const qid = bp.seeds.find((s) => s.checkId)!.checkId!; bp.checks[qid] = { ...bp.checks[qid], text: 'What is 1/2 + 1/3?', options: ['5/6', '2/5', '2/6', '1/5'], answer: '5/6', skill: 'add-unlike-fractions' };
    const lastCheck = check(bp, 20, 6, { questionId: qid, wrongByOption: { '2/5': 5, '2/6': 1 }, skill: 'add-unlike-fractions' });
    const d = chooseMove({ ...i, lastCheck });
    expect(d.move).toBe('reexplain'); expect(d.seedAdvance).toBe(0); expect(d.missRate).toBeCloseTo(0.3);
    expect(d.misconception?.wrong).toMatch(/Adding the numerators and the denominators/);
    expect(bp.analogies).toContain(d.analogy);
    // the next re-teach uses another analogy
    const first = d.analogy!;
    const d2 = chooseMove({ ...i, lastCheck, history: [{ move: 'reexplain', id: 'x', narration: `Think of it like this. ${first}. See?` }] });
    expect(d2.analogy).not.toBe(first);
  });
  it('does not re-teach below 30%', async () => {
    const i = await base(); const d = chooseMove({ ...i, lastCheck: check(i.blueprint, 20, 5) });
    expect(d.move).toBe(i.blueprint.seeds[i.seedIndex].move); expect(d.seedAdvance).toBe(1);
  });
  it('a single miss in a tiny sample is not "30%" of a class', async () => {
    const i = await base(); expect(chooseMove({ ...i, lastCheck: check(i.blueprint, 1, 1) }).move).toBe('reexplain');
    expect(chooseMove({ ...i, lastCheck: check(i.blueprint, 0, 0) }).seedAdvance).toBe(1);
  });
  it('inserts a prerequisite beat when the missing skill is a blueprint prerequisite', async () => {
    const i = await base(); const d = chooseMove({ ...i, lastCheck: check(i.blueprint, 20, 8, { skill: 'equivalent-fractions' }) });
    expect(d.move).toBe('prerequisite'); expect(d.prerequisite?.skill).toBe('equivalent-fractions'); expect(d.seedAdvance).toBe(0);
  });
  it('finds the prerequisite from the mastery of the children who missed', async () => {
    const students = roster(20).map((s, k) => (k < 7 ? { ...s, mastery: { lcm: 0.2 } } : s));
    const i = await base({ students }); const d = chooseMove({ ...i, lastCheck: check(i.blueprint, 20, 7, { skill: 'add-unlike-fractions' }) });
    expect(d.move).toBe('prerequisite'); expect(d.prerequisite?.skill).toBe('lcm');
  });
  it('stops after two re-teaches in a row, moves on and says the class is stuck', async () => {
    const i = await base(); const h = [{ move: 'reexplain' as Move, id: 'a', narration: 'x' }, { move: 'prerequisite' as Move, id: 'b', narration: 'y' }];
    const d = chooseMove({ ...i, history: h, lastCheck: check(i.blueprint, 20, 12) });
    expect(d.move).toBe(i.blueprint.seeds[i.seedIndex].move); expect(d.stuck).toBe(true); expect(d.seedAdvance).toBe(1);
  });
  it('slows down and re-teaches when many children tap "I am lost"', async () => {
    const i = await base(); expect(chooseMove({ ...i, lostCount: 6 }).move).toBe('reexplain');
    expect(chooseMove({ ...i, lostCount: 2 }).move).not.toBe('reexplain');
  });
  it('praises a child by first name who got the last check right, never one who missed', async () => {
    const i = await base(); const d = chooseMove({ ...i, lastCheck: check(i.blueprint, 20, 2) });
    expect(d.praise).toBeTruthy(); expect(['st1', 'st2']).not.toContain(i.students.find((s) => s.first_name === d.praise && ['st1', 'st2'].includes(s.student_id))?.student_id);
  });
  it('turns an ask_class beat into a cold-call only when asked, and finishes the plan with exit', async () => {
    const i = await base(); const ask = idx(i.blueprint, 'ask_class', 6);
    expect(chooseMove({ ...i, seedIndex: ask }).move).toBe('ask_class');
    const d = chooseMove({ ...i, seedIndex: ask, wantCallOn: true }); expect(d.move).toBe('cold_call'); expect(d.callOn?.first_name).toBeTruthy();
    expect(chooseMove({ ...i, seedIndex: 9999 }).move).toBe('exit');
  });
});

describe('cold-calls', () => {
  const ask = (bp: Blueprint) => bp.seeds[idx(bp, 'ask_class', 6)];
  it('never the same child twice within 10 beats, across a whole period', async () => {
    const bp = await goldenBlueprint(); const students = roster(14); const calls: string[] = [];
    for (let beat = 0; beat < 60; beat++) {
      const c = pickCallOn(students, ask(bp), { recentCallOns: calls.slice(-10) });
      expect(c).not.toBeNull(); expect(calls.slice(-10)).not.toContain(c!.student_id);
      calls.push(c!.student_id);
      students.find((s) => s.student_id === c!.student_id)!.lastAskedAt = new Date(2026, 0, 1, 0, beat).toISOString();
    }
    expect(new Set(calls).size).toBe(14);   // everyone gets a turn
  });
  it('is fair: asks the child who was asked longest ago (never-asked first)', async () => {
    const bp = await goldenBlueprint();
    const students = [kid('a', 'Asha', { lastAskedAt: '2026-01-02T00:00:00Z' }), kid('b', 'Ravi', { lastAskedAt: '2026-01-01T00:00:00Z' }), kid('c', 'Meena', { lastAskedAt: null })];
    expect(pickCallOn(students, ask(bp), {})!.student_id).toBe('c');
  });
  it('skips absent children', async () => {
    const bp = await goldenBlueprint();
    const students = [kid('a', 'Asha', { present: false }), kid('b', 'Ravi', { present: false }), kid('c', 'Meena')];
    expect(pickCallOn(students, ask(bp), {})!.student_id).toBe('c');
    expect(pickCallOn([kid('a', 'Asha', { present: false })], ask(bp), {})).toBeNull();
  });
  it('gives nobody when everyone present was asked recently (it never repeats a child)', async () => {
    const bp = await goldenBlueprint(); const students = [kid('a', 'Asha'), kid('b', 'Ravi')];
    expect(pickCallOn(students, ask(bp), { recentCallOns: ['a', 'b'] })).toBeNull();
  });
  it('also learns who was asked from the beat history', async () => {
    const bp = await goldenBlueprint(); const students = [kid('a', 'Asha'), kid('b', 'Ravi')];
    const c = pickCallOn(students, ask(bp), { history: [{ move: 'cold_call', id: 'x', narration: 'Asha, would you like to tell us?' }] });
    expect(c!.student_id).toBe('b');
  });
  it('asks a confidence question of a shy or low-mastery child and a stretch question of a strong one', async () => {
    const bp = await goldenBlueprint(); const skill = ask(bp).skill;
    const shy = kid('s', 'Kiran', { needs: ['shy'], level: 'core' }); const strong = kid('t', 'Arjun', { level: 'stretch' }); const low = kid('l', 'Priya', { mastery: { [skill!]: 0.2 } });
    expect(pickCallOn([strong, shy], ask(bp), {})).toMatchObject({ student_id: 's', why: 'confidence' });
    expect(pickCallOn([strong, low], ask(bp), {})).toMatchObject({ student_id: 'l', why: 'confidence' });
    const challenge = bp.seeds[idx(bp, 'challenge')];
    expect(pickCallOn([shy, low, strong], challenge, {})).toMatchObject({ student_id: 't', why: 'stretch' });
  });
  it('prefers a volunteer', async () => {
    const bp = await goldenBlueprint(); expect(pickCallOn(roster(6), ask(bp), { volunteers: ['st4'] })).toMatchObject({ student_id: 'st4', why: 'volunteer' });
  });
  it('revisits a skill a child got wrong recently, kindly', async () => {
    const bp = await goldenBlueprint(); const skill = ask(bp).skill!;
    const r = kid('r', 'Imran', { recentMistakes: [{ skill, pattern: 'added the bottoms' }], lastAskedAt: '2026-01-01T00:00:00Z' }); const o = kid('o', 'Meena', { lastAskedAt: '2026-01-02T00:00:00Z' });
    expect(pickCallOn([r, o], ask(bp), {})).toMatchObject({ student_id: 'r' });
  });
});

describe('likelyMisconception', () => {
  it('uses the most-chosen wrong option', async () => {
    const bp = await goldenBlueprint(); const qid = Object.keys(bp.checks)[0];
    bp.checks[qid] = { ...bp.checks[qid], text: 'What is 1/2 + 1/3?', options: ['5/6', '2/5', '2/6', '1/5'], answer: '5/6' };
    expect(likelyMisconception(bp, { questionId: qid, total: 10, correct: 4, wrongByOption: { '2/5': 5, '1/5': 1 } })?.wrong).toMatch(/numerators and the denominators/);
    expect(likelyMisconception(bp, { questionId: qid, total: 10, correct: 4, wrongByOption: { B: 5 } })?.wrong).toMatch(/numerators and the denominators/);   // option letters work too
    expect(likelyMisconception(bp, null)).toBeNull();
  });
});

describe('parseBeat', () => {
  it('reads a good beat and pins the ops to the narration', () => {
    const b = good();
    expect(b.id).toBe('b1'); expect(b.move).toBe('explain'); expect(b.ops).toHaveLength(4);
    expect(b.ops.map((o) => o.at)).toEqual([...b.ops.map((o) => o.at)].sort((a, c) => a - c));
    expect(b.thinkSec).toBe(5);
    expect(validateBeat(b, { grade: 7 }).errors).toEqual([]);
  });
  it('repairs JSON slips (fence, trailing comma, cut-off)', () => {
    expect(parseBeat('```json\n' + GOOD_BEAT_JSON.replace(/\}$/, ',}') + '\n```', CTX).ops).toHaveLength(4);
    expect(parseBeat(GOOD_BEAT_JSON.slice(0, GOOD_BEAT_JSON.indexOf(',"thinkSec"')), CTX).narration).toMatch(/Look at this roti/);
  });
  it('accepts flat ops ({at, op:"title", text})', () => {
    const t = JSON.stringify({ narration: 'Welcome. ' + 'word '.repeat(30), ops: [{ at: 0, op: 'title', text: 'Hello' }] });
    expect(parseBeat(t, CTX).ops[0].op).toMatchObject({ op: 'title', text: 'Hello' });
  });
  it('clamps pins into the narration and sorts them', () => {
    const d = JSON.parse(GOOD_BEAT_JSON); d.ops[0].at = 999; d.ops[1].at = -4;
    const b = parseBeat(JSON.stringify(d), CTX); const n = b.narration.split(/\s+/).length;
    expect(Math.max(...b.ops.map((o) => o.at))).toBe(n); expect(Math.min(...b.ops.map((o) => o.at))).toBe(0);
  });
  it('drops ops that point at nothing, raw ops and bad figures — and says why', () => {
    const d = JSON.parse(GOOD_BEAT_JSON);
    d.ops.push({ at: 10, op: { op: 'circle', target: 'ghost' } }, { at: 3, op: { op: 'raw', cmd: { type: 'clear' } } }, { at: 4, op: { op: 'figure', kind: 'diagram', spec: { libraryId: 'dragon' } } }, { at: 5, op: { op: 'wat' } });
    const r = parseBeatDetailed(JSON.stringify(d), CTX);
    expect(r.beat.ops).toHaveLength(4); expect(r.dropped.length).toBe(4);
    expect(r.dropped.join()).toMatch(/ghost/); expect(r.dropped.join()).toMatch(/raw/); expect(r.dropped.join()).toMatch(/dragon/);
  });
  it('lets a pointer target an id that is already on the board from an earlier beat', () => {
    const d = { narration: 'word '.repeat(30), ops: [{ at: 2, op: { op: 'highlight', target: 'old1' } }] };
    expect(parseBeat(JSON.stringify(d), { ...CTX, knownIds: ['old1'] }).ops).toHaveLength(1);
    expect(parseBeat(JSON.stringify(d), CTX).ops).toHaveLength(0);
  });
  it('takes the question from the blueprint for planned beats, never from the model', async () => {
    const bp = await goldenBlueprint(); const seed = bp.seeds.find((s) => s.move === 'ask_class')!;
    const d = JSON.parse(GOOD_BEAT_JSON); d.question = { type: 'mcq', text: 'sneaky', options: ['a', 'b', 'c'], answer: 'a' };
    expect(parseBeat(JSON.stringify(d), { ...CTX, move: 'ask_class', seed, blueprint: bp }).question?.id).toBe(seed.checkId);
  });
  it('keeps a valid model question on a re-teach and drops an invalid one', () => {
    const d = JSON.parse(GOOD_BEAT_JSON);
    d.question = { type: 'mcq', text: 'Which is 1/2 + 1/4?', options: ['3/4', '2/6', '1/3'], answer: '3/4' };
    expect(parseBeat(JSON.stringify(d), { ...CTX, move: 'reexplain' }).question?.text).toMatch(/1\/4/);
    d.question.answer = 'zzz'; expect(parseBeat(JSON.stringify(d), { ...CTX, move: 'reexplain' }).question).toBeUndefined();
  });
  it('throws when there is no narration', () => { expect(() => parseBeat('{"ops": []}', CTX)).toThrow(/narration/); expect(() => parseBeat('hello', CTX)).toThrow(); });
  it('uses the planned sources, skill and callOn from the context', async () => {
    const bp = await goldenBlueprint(); const seed = bp.seeds.find((s) => s.sources?.length)!;
    const b = parseBeat(GOOD_BEAT_JSON, { ...CTX, seed, blueprint: bp, move: 'cold_call', callOn: { student_id: 'st1', first_name: 'Asha', why: 'confidence' } });
    expect(b.sources).toEqual(seed.sources); expect(b.callOn?.first_name).toBe('Asha'); expect(b.skill).toBe(seed.skill);
  });
});

describe('validateBeat', () => {
  it('requires 25 to 110 words', () => {
    const b = good(); expect(validateBeat({ ...b, narration: 'Too short to teach.' }).errors.join()).toMatch(/at least 25/);
    expect(validateBeat({ ...b, narration: 'word '.repeat(111).trim() }).errors.join()).toMatch(/at most 110/);
    expect(validateBeat({ ...b, narration: 'word '.repeat(25).trim(), ops: [] }).ok).toBe(true);
    expect(validateBeat({ ...b, narration: 'word '.repeat(110).trim(), ops: [] }).ok).toBe(true);
  });
  it('pins must lie inside the narration', () => {
    const b = good(); const n = b.narration.split(/\s+/).length;
    expect(validateBeat({ ...b, ops: [{ at: n + 1, op: { op: 'title', text: 'x' } }] }).errors.join()).toMatch(/"at" is/);
    expect(validateBeat({ ...b, ops: [{ at: n, op: { op: 'title', text: 'x' } }] }).ok).toBe(true);
    expect(validateBeat({ ...b, ops: [{ at: 1.5, op: { op: 'title', text: 'x' } }] }).ok).toBe(false);
  });
  it('op targets must resolve to something drawn earlier', () => {
    const b = good();
    expect(validateBeat({ ...b, ops: [{ at: 1, op: { op: 'circle', target: 'm9' } }] }).errors.join()).toMatch(/not on the board/);
    expect(validateBeat({ ...b, ops: [{ at: 1, op: { op: 'circle', target: 'm9' } }] }, { knownIds: ['m9'] }).ok).toBe(true);
    expect(validateBeat({ ...b, ops: [{ at: 1, op: { op: 'circle', target: 'm1' } }, { at: 5, op: { op: 'math', id: 'm1', latex: 'x' } }] }).ok).toBe(false);   // used before drawn
  });
  it('figure ops use only supported kinds and specs', () => {
    const b = good(); const fig = (kind: string, spec: unknown) => validateBeat({ ...b, ops: [{ at: 1, op: { op: 'figure', kind, spec } as any }] });
    expect(fig('numberline', { min: 0, max: 1, step: 0.25 }).ok).toBe(true);
    expect(fig('numberline', { max: 1 }).ok).toBe(false);
    expect(fig('table', { rows: [['a', 'b'], ['1', '2']] }).ok).toBe(true);
    expect(fig('table', { rows: 'nope' }).ok).toBe(false);
    expect(fig('diagram', { libraryId: 'plant_cell', labels: ['Nucleus'] }).ok).toBe(true);
    expect(fig('diagram', { libraryId: 'plant_cell', labels: ['Wings'] }).ok).toBe(false);
    expect(fig('sim', { simId: 'pendulum' }).ok).toBe(true); expect(fig('sim', { simId: 'warp' }).ok).toBe(false);
    expect(fig('bars', { values: [3, 5, 2], labels: ['a', 'b', 'c'] }).ok).toBe(true); expect(fig('bars', { values: [3] }).ok).toBe(false);
    expect(fig('image', { assetId: 'https://x.com/a.png' }).ok).toBe(false); expect(fig('image', { assetId: 'leaf' }).ok).toBe(true);
    expect(fig('hologram', {}).ok).toBe(false);
    expect(fig('graph', { fns: [{ expr: 'x^2' }] }).ok).toBe(true); expect(fig('graph', { fns: [{ expr: 'fetch("x")' }] }).ok).toBe(false);
    expect(figureProblems('venn', { sets: [{ label: 'A' }] }).length).toBeGreaterThan(0);
  });
  it('blocks unsafe text, placeholders and brackets', () => {
    const b = good();
    expect(validateBeat({ ...b, narration: b.narration + ' Call me on 9876543210 now' }).errors.join()).toMatch(/safety/);
    expect(validateBeat({ ...b, narration: b.narration + ' [Reviewer: write this part]' }).errors.join()).toMatch(/placeholder/);
    expect(validateBeat({ ...b, narration: b.narration + ' TODO' }).ok).toBe(false);
    expect(validateBeat({ ...b, ops: [{ at: 0, op: { op: 'title', text: 'You idiot {{name}}' } }] }, { grade: 4 }).ok).toBe(false);
    expect(validateBeat({ ...b, narration: b.narration + ' (see page)' }).ok).toBe(true);
  });
  it('is Indian English: no American idioms; "math" gets a nudge', () => {
    const b = good();
    expect(validateBeat({ ...b, narration: b.narration + ' That is awesome guys, a real home run.' }).errors.join()).toMatch(/Indian English/);
    expect(validateBeat({ ...b, narration: b.narration + ' It costs 5 dollars.' }).ok).toBe(false);
    expect(validateBeat({ ...b, narration: b.narration + ' This math is easy.' }).warnings.join()).toMatch(/maths/);
  });
  it('a cold_call names its child; an answer needs a source or a parking op', () => {
    const b = good();
    expect(validateBeat({ ...b, move: 'cold_call' }).errors.join()).toMatch(/callOn/);
    expect(validateBeat({ ...b, move: 'answer' }).errors.join()).toMatch(/cite a source or be parked/);
    expect(validateBeat({ ...b, move: 'answer', sources: [{ type: 'textbook', ref: 'p.1' }] }).ok).toBe(true);
    expect(validateBeat({ ...b, move: 'cold_call', callOn: { student_id: 'a', first_name: 'Zoya', why: 'confidence' } }).warnings.join()).toMatch(/Zoya/);
  });
  it('checks the beat question and the op count', () => {
    const b = good();
    expect(validateBeat({ ...b, question: { id: 'q', type: 'mcq', text: 'x', options: ['a', 'b'], answer: 'c', marks: 1 } }).ok).toBe(false);
    const many = Array.from({ length: 12 }, (_, i) => ({ at: i, op: { op: 'line', id: `l${i}`, text: 'x' } as const }));
    expect(validateBeat({ ...b, ops: many as any }).ok).toBe(false);
  });
});

describe('nextBeatPrompt', () => {
  const persona = { name: "Meera Ma'am", languages: ['en', 'hi'] as ('en' | 'hi')[], style: 'warm' as const, paceWpm: 130, honorific: "Ma'am" };
  const req = async (over: Record<string, unknown> = {}) => {
    const blueprint = await goldenBlueprint();
    return { org_id: 'o', section_id: 'sec1', blueprint, seedIndex: idx(blueprint, 'explain', 5), history: [], lang: 'en' as const, persona, ...over };
  };
  it('writes a prompt for the planned beat with the board rules and the style rules', async () => {
    const r = await req(); const p = nextBeatPrompt(r, classOf(roster(20)));
    expect(p.prompt).toContain('Planned goal'); expect(p.prompt).toContain('25 to 110 words'); expect(p.prompt).toContain('NO coordinates'); expect(p.system).toMatch(/Indian/); expect(p.system).toMatch(/Never shame/);
    expect(p.system).toContain("Meera Ma'am"); expect(p.ctx.move).toBe('explain');
  });
  it('a re-teach prompt names the mistake, the new analogy, and asks for a small question', async () => {
    const r = await req(); const bp = r.blueprint; const qid = Object.keys(bp.checks)[0];
    bp.checks[qid] = { ...bp.checks[qid], text: 'What is 1/2 + 1/3?', options: ['5/6', '2/5', '2/6', '1/5'], answer: '5/6' };
    const p = nextBeatPrompt({ ...r, lastCheck: { questionId: qid, total: 20, correct: 12, wrongByOption: { '2/5': 6 }, missedBy: ['st1'] } }, classOf(roster(20)));
    expect(p.decision.move).toBe('reexplain'); expect(p.prompt).toContain('numerators and the denominators'); expect(p.prompt).toContain('different analogy'); expect(p.prompt).toContain('"question"'); expect(p.prompt).toMatch(/Speak slower/);
  });
  it('a cold-call prompt names only the one child, kindly; nobody else\'s name or any contact data appears', async () => {
    const r = await req({ wantCallOn: true, seedIndex: idx(await goldenBlueprint(), 'ask_class', 6) });
    const students = roster(12).map((s) => ({ ...s, recentMistakes: [{ skill: 'x', pattern: 'secret pattern' }], needs: ['shy and secret note'] }));
    const p = nextBeatPrompt(r, classOf(students)); const named = p.decision.callOn!.first_name;
    expect(p.prompt).toContain(`Ask ${named} by name`); expect(p.decision.move).toBe('cold_call');
    for (const s of students.filter((s) => s.first_name !== named)) expect(p.prompt).not.toContain(s.first_name);
    expect(p.prompt).not.toMatch(/secret|st\d+|@|\d{10}/);
  });
  it('asks for a translation when the class language is Hindi', async () => {
    const p = nextBeatPrompt(await req({ lang: 'hi' }), classOf(roster(5)));
    expect(p.prompt).toContain('"translations": {"hi"');
  });
  it('praise, prerequisite and stuck notes reach the prompt', async () => {
    const r = await req(); const qid = Object.keys(r.blueprint.checks)[0];
    const praise = nextBeatPrompt({ ...r, lastCheck: { questionId: qid, total: 20, correct: 19, missedBy: ['st1'] } }, classOf(roster(20)));
    expect(praise.decision.praise).toBeTruthy(); expect(praise.prompt).toContain(`praise for ${praise.decision.praise}`);
    const pre = nextBeatPrompt({ ...r, lastCheck: { questionId: qid, total: 20, correct: 10, skill: 'lcm' } }, classOf(roster(20)));
    expect(pre.prompt).toContain('LCM of two numbers');
  });
});

describe('safe template and fallback', () => {
  it('a template beat validates for every move', async () => {
    const bp = await goldenBlueprint();
    for (const [i, seed] of bp.seeds.entries()) {
      const b = templateBeat({ move: seed.move, seed, seedIndex: i }, bp);
      const v = validateBeat(b, { grade: bp.grade, knownIds: ['topic'] });
      expect(v.errors, `${seed.id} ${seed.move}`).toEqual([]);
    }
    for (const move of ['reexplain', 'prerequisite', 'cold_call', 'pair_task', 'transition', 'recap', 'answer'] as Move[]) {
      const b = templateBeat({ move, seed: bp.seeds[5], seedIndex: 5, callOn: move === 'cold_call' ? { student_id: 'a', first_name: 'Asha', why: 'confidence' } : undefined }, bp);
      expect(validateBeat(b, { grade: 7 }).errors, move).toEqual([]);
    }
  });
  it('a cold-call template names the child', async () => {
    const bp = await goldenBlueprint(); const b = templateBeat({ move: 'cold_call', seed: bp.seeds[5], seedIndex: 5, callOn: { student_id: 'a', first_name: 'Asha', why: 'confidence' } }, bp);
    expect(b.narration).toMatch(/^Asha,/); expect(b.callOn?.first_name).toBe('Asha');
  });
  it('the template never repeats a reviewer flag to children', async () => {
    const bp = await goldenBlueprint(); const flagged = bp.seeds.find((s) => s.goal.startsWith('[Reviewer: check'))!;
    expect(templateBeat({ move: flagged.move, seed: flagged, seedIndex: 0 }, bp).narration).not.toMatch(/Reviewer|\[/);
  });
  it('fallbackBeat prefers the seed\'s own valid pre-built beat, else the template', async () => {
    const bp = await goldenBlueprint(); const i = idx(bp, 'explain', 5); const seed = bp.seeds[i];
    const dec = { move: seed.move, seed, seedIndex: i, seedAdvance: 1, reason: '' };
    expect(fallbackBeat(dec, bp).source).toBe('template');
    seed.beat = { ...good(), id: 'pre', move: seed.move };
    const f = fallbackBeat(dec, bp); expect(f.source).toBe('seed'); expect(f.beat.narration).toBe(good().narration);
    seed.beat = { ...good(), narration: 'Too short.' }; expect(fallbackBeat(dec, bp).source).toBe('template');
  });
});

describe('student data stays small', () => {
  it('StudentSnapshot fields used by the prompt are first names, levels and counts only', async () => {
    const bp = await goldenBlueprint(); const students: StudentSnapshot[] = [kid('uuid-1', 'Asha', { language: 'te', needs: ['diagrams help'] })];
    const p = nextBeatPrompt({ org_id: 'o', section_id: 's', blueprint: bp, seedIndex: 4, history: [], lang: 'en', persona: { name: 'T', languages: ['en'], style: 'warm', paceWpm: 130, honorific: 'Sir' } }, classOf(students));
    expect(p.prompt).not.toContain('uuid-1'); expect(p.prompt).not.toContain('diagrams help');
  });
});
