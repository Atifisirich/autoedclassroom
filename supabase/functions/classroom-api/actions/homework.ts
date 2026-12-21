// homework_generate, feedback_card, practice_submit.
// Homework comes from what was taught (lesson script / blueprint checks + worksheet questions), never from a generic bank.
// The feedback card is rule-based first; a model may rewrite it only when a key exists, the campus is under its limit and the
// answer passes the safety + kindness checks. Any failure keeps the rule card.
import { gradeAll } from '../../../../src/shared/grading/grade.ts';
import { cardPrompt, buildPracticeSet, isKind, parseLLMCard, recheckDate, ruleCard, weakSkill, planHomework, PlanError, type CardInput, type CardText, type HomeworkSource } from '../../../../src/shared/homework/index.ts';
import { safetyCheck } from '../../../../src/shared/safety.ts';
import type { Question, QuestionResult } from '../../../../src/shared/types.ts';
import { authorise, HttpError, isObj, logUsage, one, paidAllowed, settingsFor, str, svcRpc, type Ctx } from '../lib.ts';

const STAFF = new Set(['admin', 'principal', 'coordinator', 'mentor']);
const LLM_TIMEOUT_MS = 8000;

/** The Teacher ID flow runs as the class mentor (kiosk) or any staff of the school; a mentor only for their own section. */
async function requireStaffFor(ctx: Ctx, sectionId: string) {
  const c = await one(ctx, 'classrooms', 'section_id', sectionId, 'org_id,branch_id,grade,board,label');
  const ok = (await ctx.grants()).some((g) => g.org_id === c.org_id && STAFF.has(g.role) && (g.role !== 'mentor' || !g.section_id || g.section_id === sectionId));
  if (!ok) throw new HttpError(403, "You don't have access to this.");
  return c as { org_id: string; branch_id: string; grade: number; board: string; label: string };
}

function sourceFrom(script: any, fallbackTitle: string, subject: string): HomeworkSource {
  const checks: Record<string, Question> = isObj(script?.questions) ? script.questions : isObj(script?.checks) ? script.checks : {};
  return {
    title: String(script?.title ?? script?.topic ?? fallbackTitle), subject: String(script?.subject ?? subject ?? ''), grade: script?.grade,
    checks, worksheetQuestions: isObj(script?.worksheetQuestions) ? script.worksheetQuestions : undefined,
    worksheets: isObj(script?.worksheets) ? script.worksheets : undefined,
    skills: Array.isArray(script?.skills) ? script.skills : undefined,
  };
}

/** Default due time: 17:00 IST (11:30 UTC) on the next day. */
function defaultDue(now = new Date()): string {
  const d = new Date(now.getTime() + 24 * 3600_000); d.setUTCHours(11, 30, 0, 0); return d.toISOString();
}
const istDate = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);

export async function homeworkGenerate(ctx: Ctx) {
  const section = str(ctx.body.section_id, 'section_id', 100);
  const c = await requireStaffFor(ctx, section);

  // 1. what was taught
  let script: any = isObj(ctx.body.blueprint) ? ctx.body.blueprint : null; let scriptId: string | null = null; let nodeId: string | null = null; let subject = typeof ctx.body.subject === 'string' ? ctx.body.subject : '';
  let sessionId: string | null = typeof ctx.body.session_id === 'string' ? ctx.body.session_id : null;
  if (!script && typeof ctx.body.blueprint_id === 'string') {
    const bp = await one(ctx, 'blueprints', 'id', ctx.body.blueprint_id, 'id,org_id,node_id,subject,blueprint');
    if (bp.org_id !== c.org_id) throw new HttpError(403, "You don't have access to this.");
    script = bp.blueprint; nodeId = bp.node_id ?? null; subject = subject || bp.subject || '';
  }
  if (!script) {
    scriptId = typeof ctx.body.script_id === 'string' ? ctx.body.script_id : null;
    if (sessionId) {
      const s = await one(ctx, 'class_sessions', 'id', sessionId, 'id,section_id,script_id,subject');
      if (s.section_id !== section) throw new HttpError(403, "You don't have access to this.");
      scriptId = s.script_id ?? scriptId; subject = subject || s.subject || '';
    }
    if (!scriptId) throw new HttpError(400, 'Give a session_id, script_id or blueprint to make homework from.');
    const row = await one(ctx, 'lesson_scripts', 'id', scriptId, 'id,org_id,node_id,subject,script');
    if (row.org_id && row.org_id !== c.org_id) throw new HttpError(403, "You don't have access to this.");
    script = row.script; nodeId = row.node_id ?? null; subject = subject || row.subject || '';
  }
  const src = sourceFrom(script, 'Homework', subject);
  subject = subject || src.subject;

  // 2. who gets which level (the class picture is read server-side)
  const snaps = await svcRpc<{ student_id: string; level: 'support' | 'core' | 'stretch'; mastery: Record<string, number> }[]>(ctx, 'student_snapshot_for_section', { p_section: section });

  // 3. minutes budget for the class on the due day
  const settings = await settingsFor(ctx.svc, c.org_id, c.branch_id);
  const cap = Number(settings?.homework_minutes_per_day ?? 40);
  const dueAt = typeof ctx.body.due_at === 'string' && !Number.isNaN(Date.parse(ctx.body.due_at)) ? new Date(ctx.body.due_at).toISOString() : defaultDue();
  const used = await svcRpc<number>(ctx, 'homework_minutes_used', { p_section: section, p_due: istDate(dueAt) });
  let plan;
  try {
    plan = planHomework(src, snaps, { nPerLevel: Number(ctx.body.n_per_level) || 5, requestedMinutes: Number(ctx.body.minutes_budget) || 20, capPerDay: cap, usedToday: Number(used) || 0 });
  } catch (e) {
    if (e instanceof PlanError) throw new HttpError(e.code === 'no_minutes' ? 409 : 422, e.message);
    throw e;
  }

  const title = typeof ctx.body.title === 'string' && ctx.body.title.trim() ? ctx.body.title.trim().slice(0, 160) : `Homework: ${src.title}`;
  const skills = (src.skills ?? []).map((s) => ({ id: s.id, name: s.name, nodeId: s.nodeId }));
  nodeId = nodeId ?? skills.find((s) => s.nodeId)?.nodeId ?? null;
  const out = await svcRpc<{ homework_id: string; worksheets: Record<string, string>; assigned: number }>(ctx, 'homework_publish', {
    p: {
      org_id: c.org_id, section_id: section, session_id: sessionId, script_id: scriptId, blueprint_id: typeof ctx.body.blueprint_id === 'string' ? ctx.body.blueprint_id : null,
      node_id: nodeId, subject, title, due_at: dueAt, due_on: istDate(dueAt), minutes_budget: plan.budget, minutes: plan.minutes,
      levels: plan.levels, skills, assign: plan.assign, source: 'teacher_id', created_by: null,
    },
  });
  return {
    homework_id: out.homework_id, worksheets: out.worksheets, assigned: out.assigned, due_at: dueAt, minutes_budget: plan.budget, minutes_cap_per_day: cap, minutes_used_before: used,
    questions: { support: plan.levels.support.length, core: plan.levels.core.length, stretch: plan.levels.stretch.length }, dropped: plan.dropped,
  };
}

async function llmCard(ctx: Ctx, c: any, input: CardInput, draft: CardText, recheckOn: string | null): Promise<{ card: CardText; provider: string } | null> {
  try {
    const llm = (await ctx.providers(c.org_id, c.branch_id)).llm('tutor');
    if (!llm || !(await paidAllowed(ctx, c.org_id, c.branch_id))) return null;
    const { system, prompt } = cardPrompt(input, draft);
    const res = await Promise.race([
      llm.complete({ system, prompt, json: true, maxTokens: 600 }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), LLM_TIMEOUT_MS)),
    ]);
    await logUsage(ctx, { org_id: c.org_id, branch_id: c.branch_id, section_id: c.section_id, student_id: c.student_id, feature: 'feedback_card', provider: llm.name, model: llm.model, input_tokens: res.inputTokens, output_tokens: res.outputTokens, cost_inr: res.costInr });
    const card = parseLLMCard(res.text, input.lang, recheckOn);
    return card ? { card, provider: llm.name } : null;
  } catch { return null; }
}

export async function feedbackCard(ctx: Ctx) {
  const submission = str(ctx.body.submission_id, 'submission_id', 100);
  const sub = await one(ctx, 'submissions', 'id', submission, 'id,assignment_id,student_id');
  await authorise(ctx, 'assignment_get', { p_assignment: sub.assignment_id });   // the caller must be allowed to see this child's work

  const { data: existing } = await ctx.svc.from('feedback_cards').select('*').eq('submission_id', submission).limit(1);
  if (existing?.[0]) return { card: toCard(existing[0]), practice_set_id: existing[0].practice_set_id, provider: existing[0].provider, fallback: existing[0].fallback, created: false };

  const c = await svcRpc<any>(ctx, 'card_context', { p_submission: submission });
  const lang = ctx.body.lang === 'hi' || ctx.body.lang === 'te' || ctx.body.lang === 'en' ? ctx.body.lang : c.language;
  const items = (Array.isArray(c.items) ? c.items : []) as Question[];
  const results = (Array.isArray(c.results) ? c.results : []) as QuestionResult[];
  const skills = (Array.isArray(c.skills) ? c.skills : []) as { id: string; name: string; nodeId?: string }[];
  const patterns = (Array.isArray(c.patterns) ? c.patterns : []) as string[];

  // answers still waiting for the teacher cannot be turned into a card yet
  if (!results.some((r) => !r.needsReview)) return { card: null, practice_set_id: null, provider: 'rules', fallback: true, created: false, reason: 'needs_review' };

  // practice set for the weak skill, re-checked in 2 days
  let practiceId: string | null = null; let practiceN = 0; const recheckOn = recheckDate(2);
  const weak = weakSkill(items, results);
  const ps = buildPracticeSet(items, results);
  if (ps && weak) {
    const sk = skills.find((s) => s.id === ps.skill);
    practiceN = ps.questions.length;
    practiceId = await svcRpc<string>(ctx, 'practice_set_create', {
      p: { org_id: c.org_id, student_id: c.student_id, node_id: sk?.nodeId ?? c.node_id ?? null, skill: ps.skill ?? null, subject: c.subject, title: `Practice: ${sk?.name ?? ps.skill ?? c.subject ?? 'this skill'}`, questions: ps.questions, recheck_days: 2 },
    });
  }

  const input: CardInput = { lang, firstName: c.first_name, subject: c.subject, items, results, skills, errorPatterns: patterns, recheckOn, practiceCount: practiceN };
  const rule = ruleCard(input);
  let card = rule; let provider = 'rules'; let fallback = true;
  if (weak) {   // nothing to say differently when every answer was right
    const g = await llmCard(ctx, c, input, rule, recheckOn);
    if (g) { card = g.card; provider = g.provider; fallback = false; }
  }
  // last guard: whatever we store has passed safety and kindness
  const all = [...card.strengths, ...card.fix, ...card.do_next];
  if (all.some((t) => !safetyCheck(t).ok || !isKind(t))) { card = rule; provider = 'rules'; fallback = true; }

  const cardId = await svcRpc<string>(ctx, 'feedback_card_save', {
    p: { org_id: c.org_id, student_id: c.student_id, submission_id: submission, subject: c.subject, skill_node: null, strengths: card.strengths, fix: card.fix, do_next: card.do_next, summary: card.summary, recheck_on: weak ? recheckOn : null, practice_set_id: practiceId, lang, provider, fallback },
  });
  return {
    card: { id: cardId, submission_id: submission, subject: c.subject, strengths: card.strengths, fix: card.fix, do_next: card.do_next, summary: card.summary, recheck_on: weak ? recheckOn : null, practice_set_id: practiceId, lang, created_at: new Date().toISOString() },
    practice_set_id: practiceId, provider, fallback, created: true,
  };
}

const toCard = (r: any) => ({ id: r.id, submission_id: r.submission_id, subject: r.subject, strengths: r.strengths, fix: r.fix, do_next: r.do_next, summary: r.summary, recheck_on: r.recheck_on, practice_set_id: r.practice_set_id, lang: r.lang, created_at: r.created_at });

export async function practiceSubmit(ctx: Ctx) {
  const id = str(ctx.body.practice_set_id, 'practice_set_id', 100);
  const answers = isObj(ctx.body.answers) ? ctx.body.answers : {};
  await authorise(ctx, 'practice_set_get', { p_set: id });                   // proves the caller may act for this child
  const set = await one(ctx, 'practice_sets', 'id', id, 'id,questions');
  const items = (Array.isArray(set.questions?.items) ? set.questions.items : []) as Question[];
  const g = gradeAll(items, answers);
  const scored = g.results.filter((r) => !r.needsReview);
  const rec = await svcRpc<any>(ctx, 'practice_record', { p_set: id, p_results: scored.map((r) => ({ id: r.id, correct: r.correct })) });
  return { ...rec, results: g.results.map((r) => ({ id: r.id, correct: r.correct, marks: r.marks, max: r.max, feedback: r.feedback })) };
}
