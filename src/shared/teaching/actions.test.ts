// The edge actions, run against a fake context (no network, no Supabase): authorisation, server-side snapshots, fallbacks, wellbeing.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../supabase/functions/classroom-api/lib.ts', () => {
  class HttpError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
  return {
    HttpError,
    isObj: (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v),
    str: (v: unknown, name: string, max = 20000) => { if (typeof v !== 'string' || !v.trim()) throw new HttpError(400, `${name} is required.`); if (v.length > max) throw new HttpError(400, `${name} is too long.`); return v; },
    authorise: async (ctx: any, fn: string, args: any) => { const f = ctx.rpcs[fn]; if (!f) throw new HttpError(403, "You don't have access to this."); const r = await f(args); if (r instanceof Error) throw new HttpError(403, "You don't have access to this."); return r; },
    svcRpc: async (ctx: any, fn: string, args: any) => { ctx.svcCalls.push([fn, args]); return {}; },
    one: async (ctx: any, table: string, _c: string, val: string) => { const r = ctx.rows[table]?.[val] ?? ctx.rows[table]?.['*']; if (!r) throw new HttpError(404, 'Not found.'); return r; },
    orgOfStudent: async () => ({ org_id: 'org1', branch_id: 'br1', section_id: 'sec1' }),
    paidAllowed: async (ctx: any) => ctx.paid !== false,
    logUsage: async (ctx: any, p: any) => { ctx.usage.push(p); },
  };
});
import { answerAndDraw, blueprintGenerate, nextBeat } from '../../../supabase/functions/classroom-api/actions/teach.ts';
import { cannedCore, cannedSeeds, goldenBlueprint, GOOD_BEAT_JSON, roster } from './fixtures.ts';
import { seedSpine } from './blueprint.ts';

const llmReply = (fn: (req: any, n: number) => string | Error) => { let n = 0; const calls: any[] = []; return { calls, llm: { name: 'gemini', model: 'fake-model', complete: async (req: any) => { calls.push(req); const r = fn(req, ++n); if (r instanceof Error) throw r; return { text: r, inputTokens: 100, outputTokens: 200, costInr: 0.25 }; } } }; };
const makeCtx = async (over: Record<string, any> = {}) => {
  const blueprint = await goldenBlueprint();
  const model = over.model ?? llmReply(() => GOOD_BEAT_JSON);
  const students = roster(8);
  const ctx: any = {
    body: {}, env: {}, usage: [] as any[], svcCalls: [] as any[], paid: over.paid,
    grants: async () => over.grants ?? [{ org_id: 'org1', branch_id: 'br1', role: 'reviewer' }],
    providers: async () => ({ llm: () => (over.noKey ? null : model.llm) }),
    rpcs: {
      staff_section: async () => over.staff !== false,
      blueprint_get: async () => ({ id: 'bp1', tier: 'B', blueprint }),
      teach_snapshots: async () => { ctx.snapshotCalls++; return students; },
      beat_recent: async () => over.recent ?? [], beat_log: async (a: any) => { ctx.logged.push(a); return null; },
      blueprint_save: async (a: any) => ({ id: 'bp-new', status: 'draft', tier: 'B', version: 1, saved: a.p_blueprint.topic }),
      session_state: async () => ({ session: { org_id: 'org1', branch_id: 'br1', section_id: 'sec1', subject: 'Maths', script_id: null }, staff: false, me: 'st1' }),
      can_student: async () => true,
      ...(over.rpcs ?? {}),
    },
    snapshotCalls: 0, logged: [] as any[],
    rows: { classrooms: { '*': { org_id: 'org1', branch_id: 'br1', id: 'c1', grade: 7 } }, blueprints: { '*': { org_id: 'org1', node_id: null, blueprint, tier: 'B' } }, lesson_scripts: {} },
    svc: {
      from: () => { const q: any = { select: () => q, eq: () => q, ilike: () => q, limit: async () => ({ data: over.chunks ?? [] }) }; return q; },
      rpc: async (fn: string) => (fn === 'student_name' ? { data: 'Ravi Kumar Sharma' } : { data: null }),
    },
  };
  return { ctx, blueprint, model, students };
};
const persona = { name: "Meera Ma'am", languages: ['en'], style: 'warm', paceWpm: 130, honorific: "Ma'am" };

describe('next_beat', () => {
  it('writes the planned beat with the fast model, loads the class server-side, logs usage and the beat', async () => {
    const { ctx, model } = await makeCtx(); ctx.body = { section_id: 'sec1', blueprint_id: 'bp1', seedIndex: 4, history: [], lang: 'en', persona, session_id: 'sess1' };
    const r = await nextBeat(ctx);
    expect(r.fallback).toBe(false); expect(r.beat.narration).toMatch(/Look at this roti/); expect(r.seedAdvance).toBe(1); expect(r.provider).toBe('gemini'); expect(r.cost_inr).toBeCloseTo(0.25);
    expect(ctx.snapshotCalls).toBe(1); expect(ctx.usage[0]).toMatchObject({ feature: 'teach_beat', org_id: 'org1', cost_inr: 0.25 });
    expect(ctx.logged).toHaveLength(1); expect(ctx.logged[0]).toMatchObject({ p_session: 'sess1', p_seq: 0 }); expect(r.seq).toBe(0);
    expect(model.calls[0].prompt).not.toMatch(/Kumar|st\d/);
  });
  it('is refused for someone who is not staff of the section, before any model call', async () => {
    const { ctx, model } = await makeCtx({ staff: false }); ctx.body = { section_id: 'sec1', blueprint_id: 'bp1', seedIndex: 4, persona };
    await expect(nextBeat(ctx)).rejects.toMatchObject({ status: 403 }); expect(model.calls).toHaveLength(0); expect(ctx.snapshotCalls).toBe(0);
  });
  it('ignores any student data the client sends: only the server snapshot is used', async () => {
    const { ctx, model } = await makeCtx(); ctx.body = { section_id: 'sec1', blueprint_id: 'bp1', seedIndex: 4, persona, students: [{ student_id: 'x', first_name: 'Leaked', present: true }], snapshot: { students: [{ first_name: 'Leaked2' }] } };
    await nextBeat(ctx); expect(model.calls[0].prompt).not.toMatch(/Leaked/);
  });
  it('re-teaches when the class missed the check (decision is returned)', async () => {
    const { ctx, blueprint } = await makeCtx(); const qid = blueprint.seeds.find((s) => s.checkId)!.checkId!;
    ctx.body = { section_id: 'sec1', blueprint_id: 'bp1', seedIndex: 6, persona, lastCheck: { questionId: qid, total: 8, correct: 4, wrongByOption: { '2/6': 3 } } };
    const r = await nextBeat(ctx); expect(r.seedAdvance).toBe(0); expect(r.decision?.move).toBe('reexplain'); expect(r.beat.move).toBe('reexplain');
  });
  it('retries once when the first beat fails the checks, then accepts the second', async () => {
    const bad = JSON.stringify({ narration: 'Too short.', ops: [] }); const model = llmReply((_r, n) => (n === 1 ? bad : GOOD_BEAT_JSON));
    const { ctx } = await makeCtx({ model }); ctx.body = { section_id: 'sec1', blueprint_id: 'bp1', seedIndex: 4, persona };
    const r = await nextBeat(ctx); expect(model.calls).toHaveLength(2); expect(r.fallback).toBe(false); expect(model.calls[1].prompt).toMatch(/rejected/); expect(ctx.usage).toHaveLength(2);
  });
  it('falls back to a safe template beat when the model keeps failing', async () => {
    const model = llmReply(() => new Error('429 busy')); const { ctx } = await makeCtx({ model }); ctx.body = { section_id: 'sec1', blueprint_id: 'bp1', seedIndex: 4, persona };
    const r = await nextBeat(ctx); expect(r.fallback).toBe(true); expect(r.fallback_reason).toMatch(/busy/); expect(r.provider).toBe('template'); expect(r.beat.narration.split(/\s+/).length).toBeGreaterThanOrEqual(25);
  });
  it('uses the seed\'s pre-built beat as the fallback when there is one', async () => {
    const model = llmReply(() => new Error('down')); const { ctx, blueprint } = await makeCtx({ model });
    const pre = JSON.parse(GOOD_BEAT_JSON); blueprint.seeds[4].beat = { id: 'pre', move: blueprint.seeds[4].move, narration: pre.narration, ops: [] };
    ctx.rpcs.blueprint_get = async () => ({ id: 'bp1', tier: 'A', blueprint }); ctx.body = { section_id: 'sec1', blueprint_id: 'bp1', seedIndex: 4, persona };
    const r = await nextBeat(ctx); expect(r.fallback).toBe(true); expect(r.provider).toBe('blueprint'); expect(r.beat.narration).toBe(pre.narration);
  });
  it('no key or no budget: fallback without calling anything (and no retry)', async () => {
    const a = await makeCtx({ noKey: true }); a.ctx.body = { section_id: 'sec1', blueprint_id: 'bp1', seedIndex: 4, persona }; expect((await nextBeat(a.ctx)).fallback).toBe(true);
    const b = await makeCtx({ paid: false }); b.ctx.body = a.ctx.body; const r = await nextBeat(b.ctx); expect(r.fallback).toBe(true); expect(b.model.calls).toHaveLength(0);
  });
  it('never calls on a child asked in the last beats (read from session_beats)', async () => {
    const { ctx, blueprint, students } = await makeCtx({ recent: [{ seq: 3, beat: { callOn: { student_id: 'st1' } } }, { seq: 4, beat: {} }] });
    const ask = blueprint.seeds.findIndex((s, i) => i > 6 && s.move === 'ask_class'); ctx.body = { section_id: 'sec1', blueprint_id: 'bp1', seedIndex: ask, persona, wantCallOn: true, session_id: 's' };
    const r = await nextBeat(ctx); expect(r.beat.move).toBe('cold_call'); expect(r.beat.callOn?.student_id).not.toBe('st1'); expect(students.some((s) => s.student_id === r.beat.callOn?.student_id)).toBe(true); expect(ctx.logged[0].p_seq).toBe(5);
  });
  it('needs a blueprint', async () => { const { ctx } = await makeCtx(); ctx.body = { section_id: 'sec1', seedIndex: 1 }; await expect(nextBeat(ctx)).rejects.toMatchObject({ status: 400 }); });
});

describe('answer_and_draw', () => {
  const answerJson = JSON.stringify({ grounded: true, used: ['M1'], narration: 'Thank you for asking, Ravi. The bottom number tells us the size of each piece. If the pieces are different sizes, we cannot count them together. So first we make the bottoms equal. Then we add only the tops. Does that make sense now?', ops: [{ at: 0, op: { op: 'title', id: 't', text: 'Equal pieces first' } }, { at: 12, op: { op: 'circle', target: 't' } }] });
  it('answers a student in class from the blueprint, cites it, draws it and records the doubt', async () => {
    const model = llmReply(() => answerJson); const { ctx } = await makeCtx({ model }); ctx.body = { session_id: 'sess1', blueprint_id: 'bp1', question: 'Why can I not add the bottoms?', lang: 'en', persona };
    const r = await answerAndDraw(ctx); expect(r.grounded).toBe(true); expect(r.beat?.move).toBe('answer'); expect(r.beat?.sources?.[0].type).toBe('syllabus'); expect(r.beat!.ops.length).toBe(2);
    expect(ctx.svcCalls[0][0]).toBe('record_doubt'); expect(ctx.usage[0].feature).toBe('teach_answer'); expect(model.calls[0].prompt).toContain('Ravi'); expect(model.calls[0].prompt).not.toContain('Sharma');
  });
  it('wellbeing text never reaches the model and gets no board beat', async () => {
    const model = llmReply(() => answerJson); const { ctx } = await makeCtx({ model }); ctx.body = { session_id: 'sess1', blueprint_id: 'bp1', question: 'I want to kill myself', persona };
    const r = await answerAndDraw(ctx); expect(r.blocked).toBe('wellbeing'); expect(r.beat).toBeNull(); expect(model.calls).toHaveLength(0); expect(ctx.svcCalls).toHaveLength(0); expect(r.reply).toMatch(/talk to your teacher/);
  });
  it('unsafe text is blocked without a model call', async () => {
    const model = llmReply(() => answerJson); const { ctx } = await makeCtx({ model }); ctx.body = { session_id: 'sess1', blueprint_id: 'bp1', question: 'call me 9876543210', persona };
    expect((await answerAndDraw(ctx)).blocked).toBe('unsafe'); expect(model.calls).toHaveLength(0);
  });
  it('no source: parks the question for the teacher without spending money', async () => {
    const model = llmReply(() => answerJson); const { ctx } = await makeCtx({ model }); ctx.body = { session_id: 'sess1', question: 'Who won the 1983 world cup?', persona };
    const r = await answerAndDraw(ctx); expect(r.grounded).toBe(false); expect(r.beat?.narration).toContain('Let me note this for the teacher'); expect(r.beat?.ops[0].op).toMatchObject({ op: 'parking' }); expect(model.calls).toHaveLength(0);
  });
  it('model says "not grounded" or fails: parked, never invented', async () => {
    const a = await makeCtx({ model: llmReply(() => '{"grounded": false}') }); a.ctx.body = { session_id: 's', blueprint_id: 'bp1', question: 'Why is the sky blue?', persona }; const ra = await answerAndDraw(a.ctx);
    expect(ra.grounded).toBe(false); expect(ra.beat?.narration).toContain('note this for the teacher');
    const b = await makeCtx({ model: llmReply(() => new Error('boom')) }); b.ctx.body = a.ctx.body; const rb = await answerAndDraw(b.ctx); expect(rb.fallback).toBe(true); expect(rb.grounded).toBe(false);
  });
  it('refuses a blueprint of another school and a caller with no access', async () => {
    const { ctx } = await makeCtx(); ctx.rows.blueprints['*'].org_id = 'other'; ctx.body = { session_id: 's', blueprint_id: 'bp1', question: 'Why?', persona }; await expect(answerAndDraw(ctx)).rejects.toMatchObject({ status: 403 });
    const c2 = await makeCtx({ rpcs: { can_student: async () => false } }); c2.ctx.body = { student_id: 'x', question: 'Why?' }; await expect(answerAndDraw(c2.ctx)).rejects.toMatchObject({ status: 403 });
    const c3 = await makeCtx(); c3.ctx.body = { question: 'Why?' }; await expect(answerAndDraw(c3.ctx)).rejects.toMatchObject({ status: 400 });
  });
});

describe('blueprint_generate', () => {
  const spine = seedSpine(40);
  const llm = () => llmReply((req) => (/FIRST half/.test(req.prompt) ? cannedSeeds('first') : /SECOND half/.test(req.prompt) ? cannedSeeds('second') : cannedCore()));
  it('drafts a blueprint with three strong calls, saves it as a draft and logs the cost', async () => {
    const model = llm(); const { ctx } = await makeCtx({ model }); ctx.body = { org_id: 'org1', topic: 'Adding fractions with unlike denominators', subject: 'Maths', grade: 7, durationMin: 40 };
    const r = await blueprintGenerate(ctx);
    expect(model.calls).toHaveLength(3); expect(r.checks.ok).toBe(true); expect(r.blueprint.seeds).toHaveLength(spine.length); expect(r.blueprint_id).toBe('bp-new'); expect(r.status).toBe('draft');
    expect(ctx.usage.map((u: any) => u.feature)).toEqual(['teach_blueprint', 'teach_blueprint', 'teach_blueprint']); expect(r.cost_inr).toBeCloseTo(0.75);
  });
  it('is for reviewers, coordinators, principals and admins only', async () => {
    const { ctx } = await makeCtx({ grants: [{ org_id: 'org1', role: 'mentor' }] }); ctx.body = { org_id: 'org1', topic: 't', subject: 'Maths', grade: 7 }; await expect(blueprintGenerate(ctx)).rejects.toMatchObject({ status: 403 });
    const c2 = await makeCtx({ grants: [{ org_id: 'org1', role: 'student' }] }); c2.ctx.body = ctx.body; await expect(blueprintGenerate(c2.ctx)).rejects.toMatchObject({ status: 403 });
  });
  it('reports a model failure instead of saving junk, and does not save when save=false', async () => {
    const a = await makeCtx({ model: llmReply(() => new Error('overloaded')) }); a.ctx.body = { org_id: 'org1', topic: 't', subject: 'Maths', grade: 7 }; await expect(blueprintGenerate(a.ctx)).rejects.toMatchObject({ status: 502 });
    const b = await makeCtx({ model: llm() }); b.ctx.body = { org_id: 'org1', topic: 'Adding fractions', subject: 'Maths', grade: 7, save: false }; const r = await blueprintGenerate(b.ctx); expect(r.blueprint_id).toBeNull();
  });
  it('rejects bad input and a school with no model key', async () => {
    const a = await makeCtx(); a.ctx.body = { org_id: 'org1', topic: 't', subject: 'Maths', grade: 99 }; await expect(blueprintGenerate(a.ctx)).rejects.toMatchObject({ status: 400 });
    const b = await makeCtx({ noKey: true }); b.ctx.body = { org_id: 'org1', topic: 't', subject: 'Maths', grade: 7 }; await expect(blueprintGenerate(b.ctx)).rejects.toMatchObject({ status: 503 });
  });
});
