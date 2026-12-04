// doubt (live class) and tutor (home) — answers come from checked lessons only; wellbeing is never logged.
import { answerFromScript, answerWithLLM, FLAG_REPLY } from '../../../../src/shared/tutor/answer.ts';
import { safetyCheck, WELLBEING_REPLY } from '../../../../src/shared/safety.ts';
import { withTextbook, type TextbookChunk } from '../../../../src/shared/tutor/textbook.ts';
import type { AgentAnswer, LessonScript } from '../../../../src/shared/types.ts';
import { authorise, HttpError, logUsage, one, orgOfStudent, paidAllowed, settingsFor, str, svcRpc, type Ctx } from '../lib.ts';

const LANGS = new Set(['en', 'hi', 'te']);
const lang = (v: unknown) => (typeof v === 'string' && LANGS.has(v) ? v : 'en');

/** Ingested textbook pages for a syllabus topic (this school's own, or shared ones). Empty when none were loaded. */
async function textbookFor(ctx: Ctx, nodeId: string | null | undefined, org: string): Promise<TextbookChunk[]> {
  if (!nodeId) return [];
  try {
    const { data } = await ctx.svc.from('textbook_chunks').select('source,page,content,org_id').eq('node_id', nodeId).limit(80);
    return (data ?? []).filter((r: any) => !r.org_id || r.org_id === org).map((r: any) => ({ source: r.source, page: r.page, content: r.content }));
  } catch { return []; }
}

const wellbeingReply = (): AgentAnswer => ({ answer: WELLBEING_REPLY, citations: [], confidence: 1, flagged: true, provider: 'safety' });

/** Local rules, or the model when one is configured and the campus is within its limit. Never throws on a model failure. */
async function answer(ctx: Ctx, script: LessonScript, question: string, o: { org: string; branch?: string | null; section?: string | null; student?: string | null; socratic: boolean; tries: number; lang: string; nodeId?: string | null }): Promise<AgentAnswer> {
  const a = await answerCore(ctx, script, question, o);
  return withTextbook(a, await textbookFor(ctx, o.nodeId, o.org), question);
}

async function answerCore(ctx: Ctx, script: LessonScript, question: string, o: { org: string; branch?: string | null; section?: string | null; student?: string | null; socratic: boolean; tries: number; lang: string }): Promise<AgentAnswer> {
  const opts = { socratic: o.socratic, tries: o.tries, lang: o.lang };
  const llm = (await ctx.providers(o.org, o.branch)).llm('tutor');
  if (llm && await paidAllowed(ctx, o.org, o.branch)) {
    const { usage, ...rest } = await answerWithLLM(llm, script, question, opts);
    if (usage) await logUsage(ctx, { org_id: o.org, branch_id: o.branch ?? undefined, section_id: o.section ?? undefined, student_id: o.student ?? undefined, feature: 'tutor', provider: llm.name, model: usage.model, input_tokens: usage.inputTokens, output_tokens: usage.outputTokens, cost_inr: usage.costInr });
    return rest;
  }
  return answerFromScript(script, question, opts);
}

export async function doubt(ctx: Ctx) {
  const sessionId = str(ctx.body.session_id, 'session_id');
  const question = str(ctx.body.question, 'question', 1000);
  const state = await authorise<{ session?: any; staff?: boolean; me?: string | null }>(ctx, 'session_state', { p_session: sessionId });
  const cs = await one(ctx, 'class_sessions', 'id', sessionId, 'id,script_id,org_id,branch_id,section_id');
  const row = cs.script_id ? await one(ctx, 'lesson_scripts', 'id', cs.script_id, 'id,script,node_id') : null;
  const script: LessonScript | null = row?.script ?? null;
  const student = state?.staff ? null : (state?.me ?? null);
  const grade = script?.grade;

  const safe = safetyCheck(question, grade);
  if (!safe.ok && safe.reason === 'wellbeing') return { ...wellbeingReply(), thread_id: '' }; // goes to the child's own screen only; nothing is stored against the class
  if (!script) throw new HttpError(409, 'No lesson is running in this class.');

  const a = await answer(ctx, script, safe.cleaned, { org: cs.org_id, branch: cs.branch_id, section: cs.section_id, student, socratic: false, tries: 0, lang: lang(ctx.body.lang), nodeId: row?.node_id });
  const rec = await svcRpc<{ thread_id: string }>(ctx, 'record_doubt', {
    p: { org_id: cs.org_id, student_id: student ?? undefined, session_id: sessionId, context: 'class', subject: script.subject, script_id: cs.script_id, question: safe.cleaned, answer: a },
  });
  return { ...a, thread_id: rec?.thread_id ?? '' };
}

export async function tutor(ctx: Ctx) {
  const studentId = str(ctx.body.student_id, 'student_id');
  let message = str(ctx.body.message, 'message', 2000);
  const subject = typeof ctx.body.subject === 'string' && ctx.body.subject ? ctx.body.subject : null;
  const threadId = typeof ctx.body.thread_id === 'string' && ctx.body.thread_id ? ctx.body.thread_id : null;
  const ok = await authorise<boolean>(ctx, 'can_student', { p_student: studentId });
  if (ok !== true) throw new HttpError(403, "You don't have access to this.");
  const org = await orgOfStudent(ctx, studentId);
  const settings = await settingsFor(ctx.svc, org.org_id, org.branch_id);
  if (settings?.home_tutor !== true) throw new HttpError(403, 'The home tutor is not switched on for this school.');

  const safe = safetyCheck(message);
  if (!safe.ok && safe.reason === 'wellbeing') return { ...wellbeingReply(), thread_id: threadId ?? '', tries: 0 };
  message = safe.cleaned;

  // handwriting / photo of a question: read it when a vision model is set up
  if (typeof ctx.body.image === 'string' && ctx.body.image) {
    const ocr = (await ctx.providers(org.org_id, org.branch_id)).ocr;
    if (ocr && await paidAllowed(ctx, org.org_id, org.branch_id)) {
      try { const r = await ocr.read(ctx.body.image); if (r.lines.length) message = `${message}\n${r.lines.join('\n')}`.slice(0, 2000); } catch { /* typed text only */ }
    }
  }

  // tries so far on this thread (server-side: the child cannot claim them)
  let tries = 0;
  if (threadId) {
    const { data } = await ctx.svc.from('doubt_threads').select('tries,student_id').eq('id', threadId).limit(1);
    if (data?.[0]?.student_id && data[0].student_id !== studentId) throw new HttpError(403, "You don't have access to this.");
    tries = Number(data?.[0]?.tries ?? 0) || 0;
  }
  const socratic = !(ctx.body.show_answer === true && tries >= 2);

  // context: the lessons behind the student's class notes
  let q = ctx.svc.from('notes').select('content,subject').eq('student_id', studentId).eq('kind', 'auto').order('created_at', { ascending: false }).limit(8);
  if (subject) q = q.eq('subject', subject);
  const { data: notes } = await q;
  const ids = [...new Set<string>((notes ?? []).map((n: any) => n?.content?.script_id ?? n?.content?.scriptId).filter((x: unknown): x is string => typeof x === 'string'))];
  let scripts: { id: string; script: LessonScript; node_id?: string | null }[] = [];
  if (ids.length) { const { data } = await ctx.svc.from('lesson_scripts').select('id,script,node_id').in('id', ids); scripts = data ?? []; }

  let best: AgentAnswer | null = null; let bestScript: string | null = null;
  for (const s of scripts) {
    const a = await answer(ctx, s.script, message, { org: org.org_id, branch: org.branch_id, section: org.section_id, student: studentId, socratic, tries, lang: lang(ctx.body.lang), nodeId: s.node_id });
    if (!a.flagged && (!best || a.confidence > best.confidence)) { best = a; bestScript = s.id; }
  }
  const final: AgentAnswer = best ?? { answer: FLAG_REPLY, citations: [], confidence: 0, flagged: true, provider: 'local', ...(socratic ? { socratic: false } : {}) };
  const rec = await svcRpc<{ thread_id: string; tries: number }>(ctx, 'record_doubt', {
    p: { org_id: org.org_id, student_id: studentId, context: 'tutor', thread_id: threadId ?? undefined, subject: subject ?? scripts.find((s) => s.id === bestScript)?.script.subject, script_id: bestScript ?? undefined, question: message, answer: final },
  });
  return { ...final, thread_id: rec?.thread_id ?? threadId ?? '', tries: rec?.tries ?? tries };
}

