// Teacher brain actions: blueprint_generate (reviewer+), next_beat (mentor / kiosk / staff of the section), answer_and_draw (student or staff).
// Each action authorises through a user-scoped RPC first; student data is loaded SERVER-side (RPC teach_snapshots) and never taken from the client.
// Every model call is time-boxed, logged to ai_usage_ledger, retried once, and falls back to a safe beat (fallback: true, fallback_reason).
// deno-lint-ignore-file no-explicit-any
import { answerPrompt, gateQuestion, parkedBeat, parseAnswer } from '../../../../src/shared/teaching/answer.ts';
import { chooseMove, fallbackBeat, nextBeatPrompt, parseBeatDetailed, validateBeat } from '../../../../src/shared/teaching/beat.ts';
import { generateBlueprint, MOVES, normaliseBlueprint, type BlueprintParams, type CompleteFn, type TextbookExcerpt } from '../../../../src/shared/teaching/blueprint.ts';
import type { AnswerDrawResponse, Beat, Blueprint, CheckResult, ClassSnapshot, Lang, Move, NextBeatResponse, StudentSnapshot, TeacherPersona } from '../../../../src/shared/teaching/types.ts';
import { BLOCKED_REPLY, WELLBEING_REPLY } from '../../../../src/shared/safety.ts';
import { authorise, HttpError, isObj, logUsage, one, orgOfStudent, paidAllowed, str, svcRpc, type Ctx } from '../lib.ts';

const AUTHORS = new Set(['reviewer', 'coordinator', 'principal', 'admin']);
const LANGS = new Set(['en', 'hi', 'te']);
const lang = (v: unknown): Lang => (typeof v === 'string' && LANGS.has(v) ? (v as Lang) : 'en');
const BEAT_CALL_MS = 30_000;       // one beat: fast model
const BEAT_TOTAL_MS = 55_000;      // ... including the single retry
const BLUEPRINT_CALL_MS = 55_000;  // each of the 3 parallel strong calls
const BLUEPRINT_TOTAL_MS = 98_000;

/** Never let a key (or anything shaped like one) leave the server in an error message. */
function scrub(text: string, env: Record<string, string | undefined>): string {
  let t = String(text);
  for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY']) { const v = env[k]?.trim(); if (v) t = t.split(v).join('[key]'); }
  return t.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[key]').replace(/sk-[0-9A-Za-z_-]{20,}/g, '[key]').slice(0, 400);
}

class Unavailable extends Error {}

interface ModelCall { org: string; branch?: string | null; section?: string | null; student?: string | null; feature: string; task: 'lesson' | 'tutor'; system: string; prompt: string; maxTokens: number; timeoutMs: number }
interface ModelOut { text: string; provider: string; model: string; costInr: number }

/** One model call: provider from the school's settings, budget check, hard timeout, usage written to the ledger. Throws Unavailable / Error. */
async function callModel(ctx: Ctx, c: ModelCall): Promise<ModelOut> {
  const llm = (await ctx.providers(c.org, c.branch)).llm(c.task);
  if (!llm) throw new Unavailable('No AI model key is set up for this school.');
  if (!(await paidAllowed(ctx, c.org, c.branch))) throw new Unavailable('The AI budget or switch for this school does not allow a paid call right now.');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error(`The ${llm.name} model did not answer within ${Math.round(c.timeoutMs / 1000)} seconds.`)), c.timeoutMs); });
  try {
    const res = await Promise.race([llm.complete({ system: c.system, prompt: c.prompt, json: true, maxTokens: c.maxTokens }), timeout]);
    await logUsage(ctx, { org_id: c.org, branch_id: c.branch ?? undefined, section_id: c.section ?? undefined, student_id: c.student ?? undefined, feature: c.feature, provider: llm.name, model: llm.model, input_tokens: res.inputTokens, output_tokens: res.outputTokens, cost_inr: res.costInr });
    return { text: res.text, provider: llm.name, model: llm.model, costInr: res.costInr };
  } finally { if (timer) clearTimeout(timer); }
}

/** Textbook excerpts for a syllabus node (this school's own or shared). */
async function excerptsFor(ctx: Ctx, nodeId: string | null | undefined, org: string, limit = 12): Promise<{ source: string; page: string | null; content: string }[]> {
  if (!nodeId) return [];
  try {
    const { data } = await ctx.svc.from('textbook_chunks').select('source,page,content,org_id').eq('node_id', nodeId).limit(80);
    return (data ?? []).filter((r: any) => !r.org_id || r.org_id === org).slice(0, limit).map((r: any) => ({ source: String(r.source), page: r.page ?? null, content: String(r.content) }));
  } catch { return []; }
}

// ───────────────────────── blueprint_generate ─────────────────────────
// body: { org_id, topic, subject, grade, chapter?, board?, durationMin? (20–60, default 40), node_id?, blueprint_id? (overwrite this draft), save? (default true) }
// → { blueprint_id?, blueprint, checks, status, provider, model, cost_inr, ms, calls[] }
export async function blueprintGenerate(ctx: Ctx) {
  const b = ctx.body;
  const org = str(b.org_id, 'org_id');
  const topic = str(b.topic, 'topic', 300);
  const subject = str(b.subject, 'subject', 100);
  const grade = Number(b.grade);
  if (!Number.isFinite(grade) || grade < 1 || grade > 12) throw new HttpError(400, 'grade must be 1 to 12.');
  const durationMin = Math.max(20, Math.min(60, Math.round(Number(b.durationMin) || 40)));
  const grant = (await ctx.grants()).find((g) => g.org_id === org && AUTHORS.has(g.role));
  if (!grant) throw new HttpError(403, 'Only reviewers and school leaders can draft a blueprint.');

  let nodeId: string | undefined = typeof b.node_id === 'string' && b.node_id ? b.node_id : undefined;
  let board = typeof b.board === 'string' && b.board.trim() ? b.board.trim() : undefined;
  if (nodeId) {
    const { data } = await ctx.svc.from('syllabus_nodes').select('board,org_id').eq('id', nodeId).limit(1);
    if (data?.[0]) board = board ?? data[0].board; else nodeId = undefined;
  } else {
    // find the syllabus topic by name (this school's own or shared)
    const { data } = await ctx.svc.from('syllabus_nodes').select('id,org_id,board').eq('grade', grade).ilike('subject', subject).ilike('name', topic).limit(5);
    const hit = (data ?? []).find((r: any) => !r.org_id || r.org_id === org);
    if (hit) { nodeId = hit.id; board = board ?? hit.board; }
  }
  const chunks = await excerptsFor(ctx, nodeId, org);
  const textbook: TextbookExcerpt[] = chunks.map((c) => ({ ref: `${c.source}${c.page ? ` p.${c.page}` : ''}`, text: c.content }));
  const params: BlueprintParams = { topic, chapter: typeof b.chapter === 'string' ? b.chapter : undefined, grade, subject, board: board ?? 'CBSE', durationMin, textbook, nodeId };

  const providers = await ctx.providers(org, grant.branch_id);
  const llm = providers.llm('lesson');
  if (!llm) throw new HttpError(503, 'No AI model key is set up for this school, so a blueprint cannot be drafted.');
  if (!(await paidAllowed(ctx, org, grant.branch_id))) throw new HttpError(429, 'The AI budget or switch for this school does not allow a paid draft right now.');

  const complete: CompleteFn = async (call, timeoutMs) => {
    const out = await callModel(ctx, { org, branch: grant.branch_id, feature: 'teach_blueprint', task: 'lesson', system: call.system, prompt: call.prompt, maxTokens: call.maxTokens, timeoutMs: Math.min(timeoutMs, BLUEPRINT_CALL_MS) });
    return { text: out.text, costInr: out.costInr, model: out.model };
  };
  let result;
  try { result = await generateBlueprint(complete, params, { perCallMs: BLUEPRINT_CALL_MS, totalMs: BLUEPRINT_TOTAL_MS }); }
  catch (e) { throw new HttpError(502, scrub(`The blueprint could not be drafted: ${e instanceof Error ? e.message : e}`, ctx.env)); }
  if (!result.blueprint) throw new HttpError(502, scrub(result.error ?? 'The blueprint could not be drafted.', ctx.env));

  let saved: { id: string; status: string; tier: string; version: number } | null = null;
  if (b.save !== false) {
    saved = await authorise(ctx, 'blueprint_save', { p_org: org, p_blueprint: result.blueprint, p_id: typeof b.blueprint_id === 'string' && b.blueprint_id ? b.blueprint_id : null, p_node: nodeId ?? null });
  }
  return { blueprint_id: saved?.id ?? null, status: saved?.status ?? 'draft', version: saved?.version ?? null, blueprint: result.blueprint, checks: result.checks, provider: llm.name, model: llm.model, cost_inr: result.costInr, ms: result.ms, calls: result.calls, sources_loaded: textbook.length };
}

// ───────────────────────── next_beat ─────────────────────────
const clampInt = (v: unknown, lo: number, hi: number, d = 0) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const MOVE_SET = new Set<string>(MOVES);

function readHistory(v: unknown): { move: Move; id: string; narration: string }[] {
  if (!Array.isArray(v)) return [];
  return v.slice(-8).filter(isObj).map((h: any) => ({ move: (MOVE_SET.has(h.move) ? h.move : 'explain') as Move, id: String(h.id ?? '').slice(0, 60), narration: String(h.narration ?? '').slice(0, 700) }));
}
function readCheck(v: unknown): CheckResult | null {
  if (!isObj(v) || typeof v.questionId !== 'string') return null;
  const total = clampInt(v.total, 0, 500), correct = clampInt(v.correct, 0, 500);
  const wrongByOption: Record<string, number> = {};
  if (isObj(v.wrongByOption)) for (const [k, n] of Object.entries(v.wrongByOption).slice(0, 10)) wrongByOption[String(k).slice(0, 120)] = clampInt(n, 0, 500);
  return { questionId: v.questionId.slice(0, 60), ...(typeof v.skill === 'string' ? { skill: v.skill.slice(0, 120) } : {}), total, correct: Math.min(correct, total), ...(Object.keys(wrongByOption).length ? { wrongByOption } : {}), ...(Array.isArray(v.missedBy) ? { missedBy: v.missedBy.filter((x: unknown) => typeof x === 'string').slice(0, 200) } : {}) };
}
function readPersona(v: unknown): TeacherPersona {
  const p: any = isObj(v) ? v : {};
  return { name: String(p.name ?? 'Teacher').slice(0, 60), voice: typeof p.voice === 'string' ? p.voice.slice(0, 60) : undefined, languages: Array.isArray(p.languages) ? p.languages.filter((l: unknown) => typeof l === 'string' && LANGS.has(l)) : ['en'], style: p.style === 'crisp' || p.style === 'playful' ? p.style : 'warm', paceWpm: clampInt(p.paceWpm, 90, 170, 130), honorific: String(p.honorific ?? '').slice(0, 20) };
}

async function loadBlueprint(ctx: Ctx, body: Record<string, any>): Promise<Blueprint> {
  if (typeof body.blueprint_id === 'string' && body.blueprint_id) {
    const row = await authorise<any>(ctx, 'blueprint_get', { p_id: body.blueprint_id });   // is_staff(org) check inside
    const bp = row?.blueprint;
    if (!isObj(bp)) throw new HttpError(404, 'Blueprint not found.');
    return normaliseBlueprint({ ...bp, tier: row.tier });
  }
  if (isObj(body.blueprint)) { try { return normaliseBlueprint(body.blueprint); } catch { throw new HttpError(400, 'The blueprint could not be read.'); } }
  throw new HttpError(400, 'blueprint_id or blueprint is required.');
}

export async function nextBeat(ctx: Ctx): Promise<NextBeatResponse> {
  const t0 = Date.now();
  const b = ctx.body;
  const section = str(b.section_id, 'section_id', 60);
  const allowed = await authorise<boolean>(ctx, 'staff_section', { p_section: section });
  if (allowed !== true) throw new HttpError(403, "You don't have access to this.");
  const cls = await one(ctx, 'classrooms', 'section_id', section, 'org_id,branch_id,id');
  const org: string = cls.org_id; const branch: string | null = cls.branch_id ?? null;
  const blueprint = await loadBlueprint(ctx, b);
  const seedIndex = clampInt(b.seedIndex, 0, 500);

  // the class picture comes from the server (RPC checks the caller is staff of this section); only first names + levels + mastery are used
  const students = (await authorise<StudentSnapshot[]>(ctx, 'teach_snapshots', { p_section: section })) ?? [];
  const snapshot: ClassSnapshot = { section_id: section, students, lostCount: clampInt(b.lostCount, 0, 200), presentCount: students.filter((s) => s.present).length };

  // who was asked in the last beats (fairness) and the next seq to log under
  const sessionId = typeof b.session_id === 'string' && b.session_id ? b.session_id : null;
  let recentCallOns = Array.isArray(b.recentCallOns) ? b.recentCallOns.filter((x: unknown) => typeof x === 'string').slice(-10) : [];
  let nextSeq = 0;
  if (sessionId) {
    try {
      const recent = (await authorise<any[]>(ctx, 'beat_recent', { p_session: sessionId, p_n: 10 })) ?? [];
      recentCallOns = [...new Set([...recentCallOns, ...recent.map((r) => r?.beat?.callOn?.student_id).filter((x: unknown): x is string => typeof x === 'string')])];
      nextSeq = recent.length ? Math.max(...recent.map((r) => Number(r.seq) || 0)) + 1 : 0;
    } catch { /* not a session of this section: ignore */ }
  }

  const req = {
    org_id: org, section_id: section, blueprint, seedIndex, history: readHistory(b.history), lastCheck: readCheck(b.lastCheck), lostCount: snapshot.lostCount, lang: lang(b.lang),
    persona: readPersona(b.persona), wantCallOn: b.wantCallOn === true, recentCallOns, volunteers: Array.isArray(b.volunteers) ? b.volunteers.filter((x: unknown) => typeof x === 'string').slice(0, 50) : [],
    boardIds: Array.isArray(b.boardIds) ? b.boardIds.filter((x: unknown) => typeof x === 'string' && x.length < 80).slice(-60) : [],
  };
  const decision = chooseMove({ blueprint, seedIndex, history: req.history, lastCheck: req.lastCheck, lostCount: snapshot.lostCount, students, wantCallOn: req.wantCallOn, recentCallOns, volunteers: req.volunteers });
  const { system, prompt, ctx: beatCtx } = nextBeatPrompt(req, snapshot, decision);
  beatCtx.id = `b${nextSeq}-${decision.seedIndex}`;

  let beat: Beat | null = null; let provider = 'template'; let model: string | undefined; let cost = 0; let reason = '';
  let extra = '';
  for (let attempt = 1; attempt <= 2 && !beat; attempt++) {
    const left = BEAT_TOTAL_MS - (Date.now() - t0);
    if (attempt === 2 && left < 12_000) break;
    try {
      const out = await callModel(ctx, { org, branch, section, feature: 'teach_beat', task: 'tutor', system, prompt: prompt + extra, maxTokens: 2000, timeoutMs: Math.min(BEAT_CALL_MS, left - 1000) });
      cost += out.costInr; provider = out.provider; model = out.model;
      const { beat: parsed, dropped } = parseBeatDetailed(out.text, beatCtx);
      const checks = validateBeat(parsed, { grade: blueprint.grade, knownIds: req.boardIds });
      if (checks.ok) { beat = parsed; if (dropped.length) beat.note = `${beat.note ?? ''}`.slice(0, 160); }
      else { reason = `The ${model} beat did not pass the checks: ${checks.errors.slice(0, 3).join(' | ')}`.slice(0, 500); extra = `\n\nYour previous beat was rejected: ${checks.errors.slice(0, 4).join(' ')} Write it again, fixing exactly that.`; }
    } catch (e) {
      reason = scrub(`${provider !== 'template' ? provider : 'model'} failed: ${e instanceof Error ? e.message : e}`, ctx.env);
      if (e instanceof Unavailable) break;          // no key / budget: retrying cannot help
    }
  }
  let fallback = false;
  if (!beat) {
    const fb = fallbackBeat(decision, blueprint, { id: beatCtx.id, lang: req.lang });
    beat = fb.beat; fallback = true; provider = fb.source === 'seed' ? 'blueprint' : 'template'; model = undefined;
    reason = reason || 'The AI path was not available.';
    console.error('next_beat fallback', fb.source, reason);
  }
  if (decision.praise && !fallback) { /* praise name is in the prompt only */ }

  // record the beat so the period can be sampled / replayed / used for homework, and so cold-call fairness survives a reload
  let seq: number | undefined;
  if (sessionId && b.log !== false) {
    try { await authorise(ctx, 'beat_log', { p_session: sessionId, p_seq: nextSeq, p_beat: { ...beat, decision: { move: decision.move, reason: decision.reason } }, p_check: null }); seq = nextSeq; } catch { /* logging must never stop the class */ }
  }
  return {
    beat, provider, model, cost_inr: Math.round(cost * 10000) / 10000, ms: Date.now() - t0, fallback, ...(fallback ? { fallback_reason: reason.slice(0, 500) } : {}), seedAdvance: decision.seedAdvance,
    decision: { move: decision.move, reason: decision.reason, ...(decision.missRate !== undefined ? { missRate: decision.missRate } : {}), ...(decision.misconception ? { misconception: decision.misconception.wrong } : {}), ...(decision.prerequisite ? { prerequisite: decision.prerequisite.name } : {}), ...(decision.callOn ? { callOn: decision.callOn.first_name } : {}), ...(decision.stuck ? { stuck: true } : {}) },
    ...(seq !== undefined ? { seq } : {}),
  };
}

// ───────────────────────── answer_and_draw ─────────────────────────
// body: { org_id?, session_id? | section_id? | student_id?, question, blueprint_id?, lang?, persona?, boardIds? }
// → AnswerDrawResponse. Wellbeing text never reaches a model; no source → "Let me note this for the teacher" + a parking op.
export async function answerAndDraw(ctx: Ctx): Promise<AnswerDrawResponse> {
  const t0 = Date.now();
  const b = ctx.body;
  const question = str(b.question, 'question', 1000);
  const sessionId = typeof b.session_id === 'string' && b.session_id ? b.session_id : null;
  const studentIdIn = typeof b.student_id === 'string' && b.student_id ? b.student_id : null;

  // who is asking, and for which class
  let org: string; let branch: string | null = null; let section: string | null = null; let student: string | null = null; let nodeId: string | null = null; let subject = ''; let grade = 0;
  if (sessionId) {
    const state = await authorise<{ session?: any; staff?: boolean; me?: string | null }>(ctx, 'session_state', { p_session: sessionId });
    const s = state?.session; if (!s) throw new HttpError(404, 'Session not found.');
    org = s.org_id; branch = s.branch_id ?? null; section = s.section_id ?? null; subject = s.subject ?? '';
    student = state?.staff ? studentIdIn : (state?.me ?? null);
    if (state?.staff && studentIdIn) { const ok = await authorise<boolean>(ctx, 'can_student', { p_student: studentIdIn }); if (ok !== true) throw new HttpError(403, "You don't have access to this."); }
    if (s.script_id) { try { const row = await one(ctx, 'lesson_scripts', 'id', s.script_id, 'node_id,grade,subject'); nodeId = row.node_id ?? null; grade = Number(row.grade) || 0; subject = subject || row.subject || ''; } catch { /* no script */ } }
  } else if (studentIdIn) {
    const ok = await authorise<boolean>(ctx, 'can_student', { p_student: studentIdIn });
    if (ok !== true) throw new HttpError(403, "You don't have access to this.");
    const o = await orgOfStudent(ctx, studentIdIn); org = o.org_id; branch = o.branch_id; section = o.section_id; student = studentIdIn;
  } else if (typeof b.section_id === 'string' && b.section_id) {
    const ok = await authorise<boolean>(ctx, 'staff_section', { p_section: b.section_id });
    if (ok !== true) throw new HttpError(403, "You don't have access to this.");
    const cls = await one(ctx, 'classrooms', 'section_id', b.section_id, 'org_id,branch_id,grade'); org = cls.org_id; branch = cls.branch_id ?? null; section = b.section_id; grade = Number(cls.grade) || 0;
  } else throw new HttpError(400, 'session_id, student_id or section_id is required.');

  // the blueprint (read with the service client AFTER the caller was authorised for this class; it must belong to the same school)
  let blueprint: Blueprint | null = null;
  if (typeof b.blueprint_id === 'string' && b.blueprint_id) {
    const row = await one(ctx, 'blueprints', 'id', b.blueprint_id, 'org_id,node_id,blueprint,tier');
    if (row.org_id !== org) throw new HttpError(403, "You don't have access to this.");
    try { blueprint = normaliseBlueprint({ ...row.blueprint, tier: row.tier }); } catch { blueprint = null; }
    nodeId = nodeId ?? row.node_id ?? null;
  }
  if (blueprint) { grade = blueprint.grade; subject = blueprint.subject; }
  if (!grade) grade = 7;
  const persona = readPersona(b.persona); const l = lang(b.lang);

  // safety first: wellbeing / unsafe text never reaches a model
  const gate = gateQuestion(question, grade);
  if (!gate.ok) return { beat: null, grounded: false, blocked: gate.reason, reply: gate.reason === 'wellbeing' ? WELLBEING_REPLY : BLOCKED_REPLY, provider: 'safety', cost_inr: 0, ms: Date.now() - t0, fallback: false };

  // first name of the asking child only
  let firstName: string | undefined;
  if (student && student === (studentIdIn ?? student)) {
    try { const { data } = await ctx.svc.rpc('student_name', { p_student: student }); const n = String(data ?? '').trim().split(/\s+/)[0]; if (n && n.length < 30) firstName = n; } catch { /* no name */ }
  }
  const chunks = await excerptsFor(ctx, nodeId, org, 8);
  const input = { question: gate.question, grade, subject, board: blueprint?.board, topic: blueprint?.topic, blueprint, chunks, lang: l, persona, firstName, boardIds: Array.isArray(b.boardIds) ? b.boardIds.filter((x: unknown) => typeof x === 'string' && x.length < 80).slice(-60) : [] };

  const respond = async (beat: Beat, grounded: boolean, extra: { provider: string; model?: string; cost: number; fallback: boolean; reason?: string }): Promise<AnswerDrawResponse> => {
    if (student && sessionId) {   // the teacher sees the question and what was said (parked ones are flagged)
      try { await svcRpc(ctx, 'record_doubt', { p: { org_id: org, student_id: student, session_id: sessionId, context: 'class', subject: subject || undefined, question: gate.question, answer: { answer: beat.narration, citations: [], confidence: grounded ? 0.9 : 0, flagged: !grounded, provider: extra.provider } } }); } catch { /* best effort */ }
    }
    return { beat, grounded, provider: extra.provider, ...(extra.model ? { model: extra.model } : {}), cost_inr: Math.round(extra.cost * 10000) / 10000, ms: Date.now() - t0, fallback: extra.fallback, ...(extra.reason ? { fallback_reason: extra.reason.slice(0, 500) } : {}) };
  };

  const { system, prompt, keys } = answerPrompt(input);
  if (!Object.keys(keys).length) return respond(parkedBeat(gate.question, { firstName, lang: l }), false, { provider: 'template', cost: 0, fallback: false });   // nothing to cite: park without spending money

  let cost = 0; let reason = ''; let provider = 'template'; let model: string | undefined;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const left = BEAT_TOTAL_MS - (Date.now() - t0);
    if (attempt === 2 && left < 12_000) break;
    try {
      const out = await callModel(ctx, { org, branch, section, student, feature: 'teach_answer', task: 'tutor', system, prompt, maxTokens: 2000, timeoutMs: Math.min(BEAT_CALL_MS, left - 1000) });
      cost += out.costInr; provider = out.provider; model = out.model;
      const parsed = parseAnswer(out.text, input, { id: `answer-${Date.now().toString(36)}`, keys });
      if (parsed.grounded || attempt === 2 || !/unreadable|no valid|did not pass|could not be read|JSON/i.test(parsed.reason ?? '')) {
        return respond(parsed.beat, parsed.grounded, { provider, model, cost, fallback: false, reason: parsed.grounded ? undefined : parsed.reason });
      }
      reason = parsed.reason ?? '';
    } catch (e) {
      reason = scrub(`${provider !== 'template' ? provider : 'model'} failed: ${e instanceof Error ? e.message : e}`, ctx.env);
      if (e instanceof Unavailable) break;
    }
  }
  console.error('answer_and_draw fallback', reason);
  return respond(parkedBeat(gate.question, { firstName, lang: l }), false, { provider: 'template', cost, fallback: true, reason: reason || 'The AI path was not available.' });
}
