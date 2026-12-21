import { describe, expect, it } from 'vitest';
import { blueprintCalls, blueprintPrompt, generateBlueprint, normaliseBlueprint, parseBlueprint, seedCountFor, seedSpine, spineHalves, validateBlueprint } from './blueprint.ts';
import { leftoverPlaceholders } from './json.ts';
import { cannedCore, cannedSeeds, fakeComplete, goldenBlueprint, PARAMS } from './fixtures.ts';

describe('seed spine', () => {
  it('sizes the plan to the period: 28 beats at 30 minutes up to 45 at 45', () => {
    expect(seedCountFor(30)).toBe(28);
    expect(seedCountFor(45)).toBe(45);
    expect(seedCountFor(40)).toBeGreaterThanOrEqual(36);
    for (const d of [30, 35, 40, 45]) expect(seedSpine(d)).toHaveLength(seedCountFor(d));
  });
  it('runs hook → prior → explain → ask_class → challenge → summarise → exit with unique ids and a check for every question beat', () => {
    const sp = seedSpine(40);
    expect(sp[0].move).toBe('hook'); expect(sp[1].move).toBe('prior'); expect(sp.at(-1)!.move).toBe('exit');
    const first = (m: string) => sp.findIndex((s) => s.move === m);
    expect(first('prior')).toBeLessThan(first('explain')); expect(first('explain')).toBeLessThan(first('challenge')); expect(first('challenge')).toBeLessThan(first('summarise')); expect(first('summarise')).toBeLessThan(first('exit'));
    expect(new Set(sp.map((s) => s.id)).size).toBe(sp.length);
    for (const s of sp) if (['ask_class', 'challenge', 'exit'].includes(s.move)) expect(s.checkId).toBeTruthy();
    expect(sp.filter((s) => s.checkId).length).toBeGreaterThanOrEqual(5);
    expect(sp.some((s) => s.move === 'worked' && s.exampleId)).toBe(true);
  });
  it('splits into two halves that cover everything', () => {
    const [a, b] = spineHalves(40); expect(a.length + b.length).toBe(seedCountFor(40));
  });
});

describe('prompts', () => {
  it('make three strong calls: core, first half, second half', () => {
    const calls = blueprintCalls(PARAMS);
    expect(calls.map((c) => c.part)).toEqual(['core', 'first', 'second']);
    expect(calls.every((c) => c.tier === 'strong')).toBe(true);
    expect(calls[1].prompt).toContain('s01:hook'); expect(calls[2].prompt).toContain(`s${seedCountFor(40)}:exit`);
    expect(calls[0].prompt).toContain('NCERT Maths 7 ch2 p.30');
    expect(calls[1].system).toMatch(/rupees|kirana/);
  });
  it('without textbook text it tells the model to flag instead of guess', () => {
    const { prompt } = blueprintPrompt({ ...PARAMS, textbook: [] }, 'first');
    expect(prompt).toContain('[Reviewer: check');
    expect(prompt).toContain('No textbook text');
  });
});

describe('parseBlueprint', () => {
  it('reads a stitched blueprint through fences, comments and trailing commas', async () => {
    const bp = await goldenBlueprint();
    const messy = '```json\n' + JSON.stringify(bp).replace('"v":2,', '"v":2, // note\n').replace(/\}\]\}$/, '},]}') + '\n```\nHope this helps!';
    const back = parseBlueprint(messy);
    expect(back.seeds.length).toBe(bp.seeds.length);
    expect(back.topic).toBe(bp.topic);
  });
  it('repairs a reply cut off in the middle', async () => {
    const bp = await goldenBlueprint();
    const cut = JSON.stringify(bp).slice(0, JSON.stringify(bp).indexOf('"recap"') - 2);
    const back = parseBlueprint(cut);
    expect(back.seeds.length).toBe(bp.seeds.length);
  });
  it('prunes dangling references and drops unusable checks', async () => {
    const bp = await goldenBlueprint();
    const raw: any = JSON.parse(JSON.stringify(bp));
    raw.seeds[2].checkId = 'nope'; raw.seeds[4].exampleId = 'ex99'; raw.checks.c1 = { type: 'mcq' }; raw.worksheets = { support: ['w1', 'zzz'], core: [], stretch: [] }; raw.worksheetQuestions = { w1: { type: 'short', text: 'x', answer: '1' } };
    const back = parseBlueprint(JSON.stringify(raw));
    expect(back.seeds[2].checkId).toBeUndefined(); expect(back.seeds[4].exampleId).toBeUndefined();
    expect(back.checks.c1).toBeUndefined();
    expect(back.seeds.find((s) => s.checkId === 'c1')?.checkId).toBeUndefined();
    expect(back.worksheets?.support).toEqual(['w1']);
  });
  it('rejects things that are not a blueprint', () => {
    expect(() => parseBlueprint('no json here')).toThrow(/JSON/);
    expect(() => parseBlueprint('{"hello": 1}')).toThrow(/not a readable blueprint/);
    expect(() => normaliseBlueprint({ topic: 't', subject: 's', grade: 99, seeds: [] })).toThrow(/grade/);
  });
  it('turns "Class 7" into 7 and fills the defaults', () => {
    const bp = parseBlueprint('{"seeds": [], "grade": "Class 7"}', { topic: 'T', subject: 'Maths' });
    expect(bp.grade).toBe(7); expect(bp.board).toBe('CBSE'); expect(bp.v).toBe(2); expect(bp.tier).toBe('B');
  });
});

describe('validateBlueprint', () => {
  it('passes the golden blueprint', async () => {
    const r = validateBlueprint(await goldenBlueprint());
    expect(r.errors).toEqual([]); expect(r.ok).toBe(true);
    expect(r.stats.seeds).toBe(seedCountFor(40)); expect(r.stats.checks).toBeGreaterThanOrEqual(5);
  });
  const mutate = async (f: (b: any) => void) => { const b: any = await goldenBlueprint(); f(b); return validateBlueprint(b); };
  it('needs 3 goals', async () => { const r = await mutate((b) => { b.goals = ['one', 'two']; }); expect(r.ok).toBe(false); expect(r.errors.join()).toMatch(/Learning goals/); });
  it('needs 2 misconceptions', async () => { const r = await mutate((b) => { b.misconceptions = [b.misconceptions[0]]; }); expect(r.errors.join()).toMatch(/Misconceptions/); });
  it('needs 3 Indian-context examples', async () => {
    const r = await mutate((b) => { b.examples = b.examples.map((e: any) => ({ ...e, context: 'a box', text: 'Add 1/2 and 1/3.' })); });
    expect(r.errors.join()).toMatch(/Indian everyday context/);
    const r2 = await mutate((b) => { b.examples = b.examples.slice(0, 2); });
    expect(r2.errors.join()).toMatch(/at least 3 worked examples/);
  });
  it('needs 5 valid checks', async () => {
    const r = await mutate((b) => { for (const k of Object.keys(b.checks)) b.checks[k].answer = 'not an option'; });
    expect(r.ok).toBe(false); expect(r.errors.join()).toMatch(/not one of the options/); expect(r.errors.join()).toMatch(/at least 5 valid checks/);
  });
  it('flags a numeric check whose answer is not a number', async () => {
    const r = await mutate((b) => { b.checks.c1 = { id: 'c1', type: 'numeric', text: 'How many?', answer: 'many', marks: 1 }; });
    expect(r.errors.join()).toMatch(/not a number/);
  });
  it('requires a source or a reviewer flag on every factual seed', async () => {
    const r = await mutate((b) => { const s = b.seeds.find((x: any) => x.move === 'explain'); s.sources = []; s.goal = 'Teach the thing'; });
    expect(r.errors.join()).toMatch(/no source and no "\[Reviewer: check/);
    const ok = await mutate((b) => { const s = b.seeds.find((x: any) => x.move === 'explain'); s.sources = []; s.goal = '[Reviewer: check the LCM rule] Teach the thing'; });
    expect(ok.ok).toBe(true); expect(ok.stats.flagged).toBeGreaterThan(0);
  });
  it('allows no leftover placeholders in tier B (a check flag is fine)', async () => {
    const r = await mutate((b) => { b.seeds[3].goal = '[Reviewer: write the explanation]'; });
    expect(r.ok).toBe(false); expect(r.errors.join()).toMatch(/placeholder/);
    expect(leftoverPlaceholders('[Reviewer: check the LCM rule]')).toBe(0);
    expect(leftoverPlaceholders('TODO fill in')).toBe(1);
    expect((await mutate((b) => { b.analogies[0] = 'lorem ipsum'; })).ok).toBe(false);
  });
  it('checks the shape: order, first and last beats, and the length', async () => {
    expect((await mutate((b) => { b.seeds[0].move = 'explain'; })).errors.join()).toMatch(/first beat must be the hook/);
    expect((await mutate((b) => { b.seeds.at(-1).move = 'summarise'; })).errors.join()).toMatch(/last beat must be the exit/);
    expect((await mutate((b) => { b.seeds = b.seeds.slice(0, 10); })).errors.join()).toMatch(/needs about/);
    const swapped = await mutate((b) => { const i = b.seeds.findIndex((s: any) => s.move === 'challenge'); const j = b.seeds.findIndex((s: any) => s.move === 'summarise'); [b.seeds[i].move, b.seeds[j].move] = [b.seeds[j].move, b.seeds[i].move]; });
    expect(swapped.errors.join()).toMatch(/comes before/);
  });
  it('needs a resolvable check on every question beat', async () => {
    const r = await mutate((b) => { const s = b.seeds.find((x: any) => x.move === 'exit'); delete s.checkId; });
    expect(r.errors.join()).toMatch(/needs a check question/);
  });
  it('blocks unsafe text', async () => {
    const r = await mutate((b) => { b.goals[0] = 'Call me on 9876543210 for the answers'; });
    expect(r.errors.join()).toMatch(/Child safety/);
  });
});

describe('generateBlueprint (golden, fake model, no network)', () => {
  it('runs the three calls in parallel on the strong tier and stitches a valid blueprint', async () => {
    const fake = fakeComplete();
    const r = await generateBlueprint(fake.complete, PARAMS);
    expect(r.error).toBeUndefined();
    expect(fake.calls).toHaveLength(3);
    expect(fake.concurrent.max).toBe(3);
    expect(fake.calls.every((c) => c.tier === 'strong' && c.timeoutMs <= 55_000)).toBe(true);
    expect(r.checks.errors).toEqual([]); expect(r.checks.ok).toBe(true);
    const bp = r.blueprint!;
    expect(bp.seeds).toHaveLength(seedCountFor(40)); expect(bp.tier).toBe('B');
    expect(bp.seeds.every((s) => s.id && s.goal)).toBe(true);
    expect(bp.seeds.filter((s) => s.checkId).every((s) => bp.checks[s.checkId!])).toBe(true);
    expect(bp.seeds.filter((s) => s.exampleId).every((s) => bp.examples.some((e) => e.id === s.exampleId))).toBe(true);
    expect(r.costInr).toBeCloseTo(1.5);
    expect(leftoverPlaceholders(bp)).toBe(0);
  });
  it('flags a factual seed the model could not cite', async () => {
    const r = await generateBlueprint(fakeComplete().complete, PARAMS);
    const flagged = r.blueprint!.seeds.filter((s) => s.goal.startsWith('[Reviewer: check'));
    expect(flagged.length).toBeGreaterThan(0); expect(r.checks.stats.flagged).toBe(flagged.length);
  });
  it('drops a citation to a source that was never supplied (and flags the seed)', async () => {
    const bad = (a: number) => { const d = JSON.parse(cannedSeeds('first')); d.seeds[3].sources = [{ type: 'textbook', ref: 'Made up book p.1' }]; return JSON.stringify(d); };
    const r = await generateBlueprint(fakeComplete({ first: bad }).complete, PARAMS);
    expect(r.blueprint!.seeds[3].sources).toBeUndefined();
    expect(r.checks.ok).toBe(true);
  });
  it('regenerates a part ONCE when it leaves a placeholder', async () => {
    const fake = fakeComplete({ first: (a) => (a === 1 ? cannedSeeds('first', { placeholder: true }) : cannedSeeds('first')) });
    const r = await generateBlueprint(fake.complete, PARAMS);
    expect(fake.calls.filter((c) => c.part === 'first').map((c) => c.attempt)).toEqual([1, 2]);
    expect(r.checks.ok).toBe(true);
    expect(r.calls.filter((c) => !c.ok)).toHaveLength(1);
  });
  it('gives up after one retry: the placeholder stays and validation fails (a reviewer must fix it)', async () => {
    const fake = fakeComplete({ first: () => cannedSeeds('first', { placeholder: true }) });
    const r = await generateBlueprint(fake.complete, PARAMS);
    expect(fake.calls.filter((c) => c.part === 'first')).toHaveLength(2);
    expect(r.blueprint).not.toBeNull(); expect(r.checks.ok).toBe(false); expect(r.checks.errors.join()).toMatch(/placeholder/);
  });
  it('retries a part whose JSON is unreadable, and whose checks are missing', async () => {
    const fake = fakeComplete({ second: (a) => (a === 1 ? 'sorry, I cannot do that' : cannedSeeds('second')), core: (a) => (a === 1 ? cannedCore({ goals: ['only one'] }) : cannedCore()) });
    const r = await generateBlueprint(fake.complete, PARAMS);
    expect(fake.calls).toHaveLength(5); expect(r.checks.ok).toBe(true);
    const f2 = fakeComplete({ first: (a) => (a === 1 ? cannedSeeds('first', { dropChecks: true }) : cannedSeeds('first')) });
    await generateBlueprint(f2.complete, PARAMS); expect(f2.calls.filter((c) => c.part === 'first')).toHaveLength(2);
  });
  it('reports a part that fails twice instead of inventing content', async () => {
    const r = await generateBlueprint(fakeComplete({ second: () => new Error('timed out') }).complete, PARAMS);
    expect(r.blueprint).toBeNull(); expect(r.error).toMatch(/second half/); expect(r.checks.ok).toBe(false);
  });
  it('does not retry when the clock says there is no time left', async () => {
    let t = 0; const fake = fakeComplete({ first: () => cannedSeeds('first', { placeholder: true }) });
    const r = await generateBlueprint(async (c, ms) => { t += 80_000; return fake.complete(c, ms); }, PARAMS, { now: () => t, totalMs: 98_000 });
    expect(fake.calls.filter((c) => c.part === 'first')).toHaveLength(1);
    expect(r.ms).toBeGreaterThan(0);
  });
});
