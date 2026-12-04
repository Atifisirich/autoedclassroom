// generate_lesson — Subject Expert Agent: LLM draft (strong model) → parse → validate, else the built-in template.
import { generateLessonTemplate, lessonPrompt, LessonParseError, parseLessonJson } from '../../../../src/shared/lesson/generate.ts';
import { validateScript } from '../../../../src/shared/lesson/validate.ts';
import type { LessonScript } from '../../../../src/shared/types.ts';
import { MODELS } from '../../../../src/shared/providers/llm.ts';
import { cacheGet, cachePut, HttpError, logUsage, paidAllowed, sha, str, type Ctx } from '../lib.ts';

const ROLES = new Set(['reviewer', 'coordinator', 'principal', 'admin']);
const STAFF = new Set([...ROLES, 'teacher', 'mentor']);

/** Never let a key (or anything shaped like one) leave the server in an error message. */
function scrub(text: string, env: Record<string, string | undefined>): string {
  let t = String(text);
  for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY']) { const v = env[k]?.trim(); if (v) t = t.split(v).join('[key]'); }
  return t.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[key]').replace(/sk-[0-9A-Za-z_-]{20,}/g, '[key]').slice(0, 400);
}

// ai_ping — staff-only health check for the Gemini key: lists the models the key can see, then makes one tiny call.
export async function aiPing(ctx: Ctx) {
  const grants = await ctx.grants();
  if (!grants.some((g) => STAFF.has(g.role))) throw new HttpError(403, 'Only staff can run the AI check.');
  const key = (ctx.env.GEMINI_API_KEY || ctx.env.GOOGLE_API_KEY || '').trim();
  if (!key) return { ok: false, model: null, status: 0, message: 'No Gemini key is set on the server.', ms: 0 };
  const base = 'https://generativelanguage.googleapis.com/v1beta';
  const wanted = typeof ctx.body.model === 'string' && /^[\w.-]{1,60}$/.test(ctx.body.model) ? ctx.body.model : MODELS.gemini[ctx.body.tier === 'fast' ? 'fast' : 'strong'];
  let models: string[] | undefined;
  try {
    const r = await fetch(`${base}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
    const j: any = await r.json().catch(() => ({}));
    models = Array.isArray(j.models) ? j.models.map((m: any) => String(m.name).replace('models/', '')).filter((n: string) => n.startsWith('gemini')) : undefined;
  } catch { /* the listing is a bonus */ }
  const t0 = Date.now();
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 30_000);
  try {
    const r = await fetch(`${base}/models/${encodeURIComponent(wanted)}:generateContent`, {
      method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with the single word OK.' }] }], generationConfig: { maxOutputTokens: 64, thinkingConfig: /gemini-3/.test(wanted) ? { thinkingLevel: 'low' } : { thinkingBudget: 0 } } }),
    });
    const text = await r.text();
    let msg = r.ok ? 'OK' : `request failed (${r.status})`;
    if (!r.ok) { try { msg = String(JSON.parse(text)?.error?.message ?? msg); } catch { /* keep generic */ } }
    if (!r.ok) console.error('ai_ping', wanted, r.status, scrub(msg, ctx.env));
    return { ok: r.ok, model: wanted, status: r.status, message: scrub(msg, ctx.env), ms: Date.now() - t0, models, configured: { strong: MODELS.gemini.strong, fast: MODELS.gemini.fast } };
  } catch (e) {
    const timedOut = e instanceof Error && e.name === 'AbortError';
    const message = timedOut ? 'The Gemini service did not answer within 30 seconds.' : scrub(`Could not reach the Gemini service: ${e instanceof Error ? e.message : e}`, ctx.env);
    console.error('ai_ping', wanted, message);
    return { ok: false, model: wanted, status: 0, message, ms: Date.now() - t0, models };
  } finally { clearTimeout(timer); }
}

export async function generateLesson(ctx: Ctx) {
  const b = ctx.body;
  const org = str(b.org_id, 'org_id');
  const topic = str(b.topic, 'topic', 300);
  const subject = str(b.subject, 'subject', 100);
  const grade = Number(b.grade);
  if (!Number.isFinite(grade) || grade < 1 || grade > 12) throw new HttpError(400, 'grade must be 1 to 12.');
  const grants = await ctx.grants();
  const grant = grants.find((g) => g.org_id === org && ROLES.has(g.role));
  if (!grant) throw new HttpError(403, 'Only reviewers and school leaders can draft lessons.');

  // syllabus node → skills (and board)
  let board: string | undefined; let skills: { id: string; name: string; nodeId?: string }[] = [];
  const nodeId = typeof b.node_id === 'string' && b.node_id ? b.node_id : undefined;
  if (nodeId) {
    const { data } = await ctx.svc.from('syllabus_nodes').select('*').eq('id', nodeId).limit(1);
    const node = data?.[0];
    if (node) {
      board = typeof node.board === 'string' ? node.board : undefined;
      const raw = Array.isArray(node.skills) ? node.skills : [];
      skills = raw.map((s: any, i: number) => typeof s === 'string' ? { id: `s${i + 1}`, name: s, nodeId } : { id: String(s.id ?? `s${i + 1}`), name: String(s.name ?? s.label ?? s.id ?? ''), nodeId: s.nodeId ?? nodeId }).filter((s: any) => s.name);
      if (!skills.length && typeof node.name === 'string') skills = [{ id: 's1', name: node.name, nodeId }];
    }
  }
  const params = { topic, chapter: typeof b.chapter === 'string' ? b.chapter : undefined, grade, subject, board, nodeId };
  const withSkills = (s: LessonScript): LessonScript => (skills.length && (!s.skills || !s.skills.length) ? { ...s, skills } : s);

  const providers = await ctx.providers(org, grant.branch_id);
  const llm = providers.llm('lesson');
  const key = `lesson:${await sha(JSON.stringify([params, llm?.model ?? 'template']))}`;
  const hit = await cacheGet<{ script: LessonScript; provider: string }>(ctx, key);
  if (hit?.script) return { script: hit.script, checks: validateScript(hit.script), provider: hit.provider ?? 'cache' };

  let fallbackReason: string;
  if (!llm) fallbackReason = 'No AI model key is set up for this school, so the built-in template was used.';
  else if (!(await paidAllowed(ctx, org, grant.branch_id))) fallbackReason = 'The AI budget or switch for this school does not allow a paid draft right now, so the built-in template was used.';
  else {
    const { system, prompt } = lessonPrompt(params);
    const started = Date.now();
    fallbackReason = '';
    // One retry, only when the first draft came back fast but unusable (broken JSON / failed checks) — never after a timeout,
    // so the whole call stays well inside the ~150 s edge limit.
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await llm.complete({ system, prompt, json: true, maxTokens: 24000 });
        await logUsage(ctx, { org_id: org, branch_id: grant.branch_id ?? undefined, feature: 'lesson', provider: llm.name, model: llm.model, input_tokens: res.inputTokens, output_tokens: res.outputTokens, cost_inr: res.costInr });
        const script = withSkills(parseLessonJson(res.text));
        const checks = validateScript(script);
        if (checks.ok) {
          await cachePut(ctx, key, 'lesson', { script, provider: llm.name });
          return { script, checks, provider: llm.name, model: llm.model, cost_inr: res.costInr, ms: Date.now() - started, attempts: attempt };
        }
        fallbackReason = `The ${llm.model} draft did not pass the lesson checks: ${checks.errors.slice(0, 5).join(' | ')}`.slice(0, 600);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        fallbackReason = `${llm.name} (${llm.model}) failed: ${scrub(msg, ctx.env)}`.slice(0, 600);
        if (!(e instanceof LessonParseError)) { console.error('generate_lesson', fallbackReason); break; }
      }
      console.error('generate_lesson attempt', attempt, fallbackReason);
      if (Date.now() - started > 55_000) break;
    }
  }
  const script = withSkills(generateLessonTemplate(params));
  return { script, checks: validateScript(script), provider: 'template', fallback_reason: fallbackReason };
}
