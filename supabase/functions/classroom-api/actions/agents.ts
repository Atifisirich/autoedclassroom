// Agent narratives (LLM-written, human-approved), the WhatsApp outbox sender, and textbook ingestion.
// Rules first, always: the SQL agents still produce every report. A model only drafts the words, and a person approves them.
// deno-lint-ignore-file no-explicit-any
import { pickWhatsApp } from '../../../../src/shared/providers/index.ts';
import { safetyCheck } from '../../../../src/shared/safety.ts';
import { authorise, HttpError, isObj, logUsage, orgOfStudent, paidAllowed, settingsFor, str, svcRpc, type Ctx, type Grant } from '../lib.ts';

const LEAD = new Set(['coordinator', 'principal', 'admin']);
const NARRATED = new Set(['class_daily', 'coordinator_weekly', 'principal_brief', 'parent_digest']);
const TEXT_ROLES = new Set(['reviewer', 'coordinator', 'principal', 'admin']);

async function needGrant(ctx: Ctx, org: string, roles: Set<string>, msg: string): Promise<Grant> {
  const g = (await ctx.grants()).find((x) => x.org_id === org && roles.has(x.role));
  if (!g) throw new HttpError(403, msg);
  return g;
}

/** Report content with names removed: the model sees counts and topics, never a child's name. */
export function anonymise(content: any): any {
  const strip = (v: any, key?: string): any => {
    if (Array.isArray(v)) {
      if (key === 'students' || key === 'need_help') return { count: v.length };
      return v.map((x) => strip(x));
    }
    if (isObj(v)) { const o: any = {}; for (const [k, x] of Object.entries(v)) o[k] = strip(x, k); return o; }
    return v;
  };
  const c = strip(content);
  if (isObj(c)) { delete c.wellbeing; delete c.behaviour; }
  return c;
}

const AUDIENCE: Record<string, string> = { class_daily: 'a school coordinator reading the end-of-day class report', coordinator_weekly: 'the school principal reading the weekly coordinator summary', principal_brief: 'the school principal reading the morning brief' };

export async function agentNarrate(ctx: Ctx) {
  const org = str(ctx.body.org_id, 'org_id');
  const agent = str(ctx.body.agent, 'agent', 40);
  if (!NARRATED.has(agent)) throw new HttpError(400, 'This agent has no written summary.');
  const branch = typeof ctx.body.branch_id === 'string' && ctx.body.branch_id ? ctx.body.branch_id : null;
  const grant = await needGrant(ctx, org, LEAD, 'Only school leaders can run the agents.');
  const run = await authorise<any>(ctx, 'agent_run', { p_org: org, p_branch: branch, p_agent: agent, p_args: isObj(ctx.body.args) ? ctx.body.args : {} });

  const llm = (await ctx.providers(org, branch ?? grant.branch_id)).llm('digest');
  if (!llm) return { run, drafts: 0, provider: 'local', note: 'No AI key is set up, so the built-in summaries were used.' };
  let drafts = 0; let capped = false; let cost = 0;
  const feature = `agent_${agent}`;
  const ask = async (system: string, prompt: string, scope: { branch?: string | null; student?: string | null }) => {
    if (!await paidAllowed(ctx, org, scope.branch ?? branch)) { capped = true; return null; }
    try {
      const r = await llm.complete({ system, prompt, json: true, maxTokens: 500 });
      cost += r.costInr;
      await logUsage(ctx, { org_id: org, branch_id: scope.branch ?? branch ?? undefined, student_id: scope.student ?? undefined, feature, provider: llm.name, model: llm.model, input_tokens: r.inputTokens, output_tokens: r.outputTokens, cost_inr: r.costInr });
      const a = r.text.indexOf('{'); const b = r.text.lastIndexOf('}');
      const j = a >= 0 && b > a ? JSON.parse(r.text.slice(a, b + 1)) : null;
      const t = typeof j?.narrative === 'string' ? j.narrative.trim() : '';
      return t ? t.slice(0, 1200) : null;
    } catch { return null; }
  };

  if (agent === 'parent_digest') {
    const { data: held } = await ctx.svc.from('parent_messages').select('id,student_id,language,body,data').eq('org_id', org).eq('status', 'held').eq('kind', 'daily_digest').order('created_at', { ascending: false }).limit(40);
    for (const m of held ?? []) {
      if (capped || m.data?.llm) continue;
      let first = '';
      try { const { data } = await ctx.svc.rpc('student_name', { p_student: m.student_id }); first = typeof data === 'string' ? data : ''; } catch { /* name unknown */ }
      const marker = '{{child}}';
      const plain = first && m.body.includes(first) ? m.body.split(first).join(marker) : m.body;
      const langName = m.language === 'hi' ? 'simple Hindi (Devanagari)' : m.language === 'te' ? 'simple Telugu' : 'simple English';
      const text = await ask(
        `You write a short, warm WhatsApp note from a school to a parent about what their child learned today. Use ${langName}. Facts only from the draft; no marks, no ranking, no comparison, no advice, no links or phone numbers. Keep ${marker} exactly where the child's name goes. At most 3 sentences.\nReply with JSON only: {"narrative": string}.`,
        `Draft:\n${plain}`, { student: m.student_id });
      if (!text || !text.includes(marker)) continue;
      const out = safetyCheck(text.split(marker).join(first || 'your child'), undefined);
      if (!out.ok) continue;
      // stays 'held': nothing leaves the school until a person presses Send in the outbox
      await ctx.svc.from('parent_messages').update({ body: out.cleaned, data: { ...(m.data ?? {}), llm: true, model: llm.model, rules_body: m.body } }).eq('id', m.id).eq('status', 'held');
      drafts++;
    }
  } else {
    const runId = run?.run_id;
    if (runId) {
      const { data: reps } = await ctx.svc.from('agent_reports').select('id,from_agent,to_agent,kind,section_id,branch_id,content,narrative,period_start').eq('run_id', runId).limit(30);
      for (const r of reps ?? []) {
        if (capped) break;
        const text = await ask(
          `You are the ${r.from_agent.replace('_', ' ')} of an Indian school. Write a brief for ${AUDIENCE[agent]}: 3 to 5 short sentences, plain words, concrete numbers from the data, and one suggested next step. Use ONLY the data given. Never mention individual children, never rank children or teachers, never speculate about wellbeing or behaviour.\nReply with JSON only: {"narrative": string}.`,
          `Rule-based summary: ${r.narrative ?? ''}\nData (JSON): ${JSON.stringify(anonymise(r.content)).slice(0, 6000)}`, { branch: r.branch_id });
        if (!text) continue;
        const out = safetyCheck(text, undefined);
        if (!out.ok) continue;
        const { error } = await ctx.svc.from('agent_decisions').insert({
          org_id: org, branch_id: r.branch_id ?? null, agent: r.from_agent, kind: 'narrative',
          title: `AI-written summary to approve (${agent.replace('_', ' ')})`, detail: out.cleaned,
          payload: { report_id: r.id, narrative: out.cleaned, rules_narrative: r.narrative, model: llm.model, agent },
          needs_role: r.to_agent === 'principal' ? 'principal' : 'coordinator', status: 'proposed', dedupe_key: `narr:${r.id}`,
        });
        if (!error) drafts++;
      }
    }
  }
  if (run?.run_id && cost > 0) { try { await ctx.svc.from('agent_runs').update({ cost_inr: Math.round(cost * 10000) / 10000 }).eq('id', run.run_id); } catch { /* ledger already has it */ } }
  return { run, drafts, provider: llm.name, capped, note: drafts ? 'Drafts are waiting for approval.' : capped ? 'The monthly AI limit was reached, so the built-in summaries were kept.' : 'The built-in summaries were kept.' };
}

/** Applies an approved AI-written summary to its report. Only a decision a person has already approved can be applied. */
export async function narrativeApply(ctx: Ctx) {
  const id = str(ctx.body.decision_id, 'decision_id');
  const { data } = await ctx.svc.from('agent_decisions').select('id,org_id,kind,status,payload,needs_role').eq('id', id).limit(1);
  const d = data?.[0];
  if (!d || d.kind !== 'narrative') throw new HttpError(404, 'Not found.');
  const g = (await ctx.grants()).find((x) => x.org_id === d.org_id && (x.role === d.needs_role || x.role === 'principal' || x.role === 'admin'));
  if (!g) throw new HttpError(403, "You don't have access to this.");
  if (d.status !== 'approved') throw new HttpError(409, 'Approve the summary first.');
  const text = typeof d.payload?.narrative === 'string' ? d.payload.narrative : '';
  if (!text || !d.payload?.report_id) throw new HttpError(409, 'Nothing to apply.');
  const { error } = await ctx.svc.from('agent_reports').update({ narrative: text }).eq('id', d.payload.report_id).eq('org_id', d.org_id);
  if (error) throw new HttpError(500, 'Could not save the summary.');
  await ctx.svc.from('agent_decisions').update({ status: 'done' }).eq('id', id);
  return { applied: true };
}

/** Sends 'held' parent messages. Only when the campus has switched WhatsApp live AND the parent's consent is on record. */
export async function outboxSend(ctx: Ctx) {
  const org = str(ctx.body.org_id, 'org_id');
  await needGrant(ctx, org, LEAD, 'Only school leaders can send parent messages.');
  const ids = Array.isArray(ctx.body.message_ids) ? ctx.body.message_ids.filter((x: unknown) => typeof x === 'string').slice(0, 200) : null;
  const limit = Math.max(1, Math.min(200, Number(ctx.body.limit) || 50));
  let q = ctx.svc.from('parent_messages').select('id,student_id,language,body,channel,data').eq('org_id', org).eq('status', 'held').eq('channel', 'whatsapp').order('created_at').limit(limit);
  if (ids) q = q.in('id', ids);
  const { data: rows, error } = await q;
  if (error) throw new HttpError(500, 'Could not read the messages.');
  const sender = pickWhatsApp(ctx.env);
  const out = { sender: sender.name, considered: rows?.length ?? 0, sent: 0, skipped: 0, failed: 0, held: 0 };
  const live = new Map<string, boolean>();
  for (const m of rows ?? []) {
    if (!m.student_id) { out.held++; continue; }
    const o = await orgOfStudent(ctx, m.student_id);
    const k = o.branch_id ?? '';
    if (!live.has(k)) live.set(k, (await settingsFor(ctx.svc, org, o.branch_id))?.whatsapp_live === true);
    if (!live.get(k)) { out.held++; continue; } // WhatsApp is not switched on for this campus: stays held
    const { data: consent } = await ctx.svc.from('consent_records').select('id').eq('student_id', m.student_id).eq('purpose', 'parent_whatsapp').eq('granted', true).is('withdrawn_at', null).limit(1);
    if (!consent?.length) { await ctx.svc.from('parent_messages').update({ status: 'skipped', data: { ...(m.data ?? {}), reason: 'no consent' } }).eq('id', m.id).eq('status', 'held'); out.skipped++; continue; }
    // claim the row first so two clicks can never send twice
    const { data: claimed } = await ctx.svc.from('parent_messages').update({ status: 'queued' }).eq('id', m.id).eq('status', 'held').select('id');
    if (!claimed?.length) continue;
    const to = await svcRpc<{ phone?: string; language?: string } | null>(ctx, 'outbox_recipient', { p_student: m.student_id }).catch(() => null);
    const phone = to?.phone ?? '';
    const res = phone ? await sender.send({ to: phone, body: m.body, language: m.language, dedupeKey: m.id }) : { ok: false, error: 'no phone number on file' };
    if (res.ok) { await ctx.svc.from('parent_messages').update({ status: 'sent', sent_at: new Date().toISOString(), data: { ...(m.data ?? {}), provider: sender.name, provider_id: res.id } }).eq('id', m.id); out.sent++; }
    else { await ctx.svc.from('parent_messages').update({ status: 'failed', data: { ...(m.data ?? {}), error: res.error } }).eq('id', m.id); out.failed++; }
  }
  return out;
}

/** Loads text chunks (pages of the textbook) for a syllabus topic so tutor answers can cite the page. */
export async function textbookIngest(ctx: Ctx) {
  const org = str(ctx.body.org_id, 'org_id');
  const nodeId = str(ctx.body.node_id, 'node_id');
  const source = str(ctx.body.source, 'source', 200);
  await needGrant(ctx, org, TEXT_ROLES, 'Only reviewers and school leaders can load textbook text.');
  const chunks = Array.isArray(ctx.body.chunks) ? ctx.body.chunks : [];
  if (!chunks.length || chunks.length > 200) throw new HttpError(400, 'Send between 1 and 200 chunks.');
  const rows = chunks.map((c: any) => {
    const content = typeof c === 'string' ? c : typeof c?.content === 'string' ? c.content : '';
    const page = typeof c?.page === 'string' || typeof c?.page === 'number' ? String(c.page).slice(0, 40) : null;
    if (!content.trim() || content.length > 4000) throw new HttpError(400, 'Each chunk needs text of up to 4000 characters.');
    return { org_id: org, node_id: nodeId, source, page, content: content.trim() };
  });
  const { data: node } = await ctx.svc.from('syllabus_nodes').select('id').eq('id', nodeId).limit(1);
  if (!node?.length) throw new HttpError(404, 'Syllabus topic not found.');
  if (ctx.body.replace === true) await ctx.svc.from('textbook_chunks').delete().eq('org_id', org).eq('node_id', nodeId).eq('source', source);
  const { error } = await ctx.svc.from('textbook_chunks').insert(rows);
  if (error) throw new HttpError(500, 'Could not save the text.');
  return { inserted: rows.length };
}
