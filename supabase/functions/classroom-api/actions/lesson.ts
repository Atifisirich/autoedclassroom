// generate_lesson — Subject Expert Agent: LLM draft (strong model) → parse → validate, else the built-in template.
import { generateLessonTemplate, lessonPrompt, parseLessonJson } from '../../../../src/shared/lesson/generate.ts';
import { validateScript } from '../../../../src/shared/lesson/validate.ts';
import type { LessonScript } from '../../../../src/shared/types.ts';
import { cacheGet, cachePut, HttpError, logUsage, paidAllowed, sha, str, type Ctx } from '../lib.ts';

const ROLES = new Set(['reviewer', 'coordinator', 'principal', 'admin']);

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

  if (llm && await paidAllowed(ctx, org, grant.branch_id)) {
    try {
      const { system, prompt } = lessonPrompt(params);
      const res = await llm.complete({ system, prompt, json: true, maxTokens: 8000 });
      await logUsage(ctx, { org_id: org, branch_id: grant.branch_id ?? undefined, feature: 'lesson', provider: llm.name, model: llm.model, input_tokens: res.inputTokens, output_tokens: res.outputTokens, cost_inr: res.costInr });
      const script = withSkills(parseLessonJson(res.text));
      const checks = validateScript(script);
      if (checks.ok) {
        await cachePut(ctx, key, 'lesson', { script, provider: llm.name });
        return { script, checks, provider: llm.name };
      }
    } catch { /* fall through to the template */ }
  }
  const script = withSkills(generateLessonTemplate(params));
  return { script, checks: validateScript(script), provider: 'template' };
}
