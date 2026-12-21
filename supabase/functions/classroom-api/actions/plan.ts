// Coordinator OS: term planning and the exam wizard.
// The rules always produce the plan / the paper. A model only (a) words the weekly summaries and (b) writes questions the bank is missing,
// and every model-written question is checked (cite-or-flag) before it can reach a paper.
// deno-lint-ignore-file no-explicit-any
import { planTerm, weekSummary, type CalendarEntry, type PlanInput } from '../../../../src/shared/plan/planner.ts';
import { assemblePaper, buildBlueprint, generationPrompt, makeVariants, markingScheme, paperStats, parseGenerated, sortPaper, validateGenerated, type BankItem, type Chunk, type PaperItem, type Slot } from '../../../../src/shared/plan/exam.ts';
import { authorise, HttpError, isObj, logUsage, paidAllowed, str, type Ctx } from '../lib.ts';

const iso = (v: unknown, name: string): string => {
  const s = str(v, name, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new HttpError(400, `${name} must be a date (YYYY-MM-DD).`);
  return s;
};
const num = (v: unknown, d: number, lo: number, hi: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
const arr = <T = any>(v: unknown): T[] => (Array.isArray(v) ? v as T[] : []);

function json(text: string): any {
  const a = text.indexOf('{'); const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; }
}

/** plan_generate: { section_id, subject, term?, start, end, order?, params?, save?, summaries?: boolean } */
export async function planGenerate(ctx: Ctx) {
  const section = str(ctx.body.section_id, 'section_id');
  const subject = str(ctx.body.subject, 'subject', 80);
  const start = iso(ctx.body.start, 'start'); const end = iso(ctx.body.end, 'end');
  if (end < start) throw new HttpError(400, 'The term must end after it starts.');
  const inp = await authorise<any>(ctx, 'plan_inputs', { p_section: section, p_subject: subject });
  const p = isObj(ctx.body.params) ? ctx.body.params : {};
  const calendar: CalendarEntry[] = arr<any>(inp.calendar).filter((c) => c?.start && c?.end).map((c) => ({ kind: c.kind, title: c.title, start: String(c.start).slice(0, 10), end: String(c.end).slice(0, 10) }));
  for (const c of arr<any>(ctx.body.calendar_extra)) if (c?.start && c?.end && c?.kind) calendar.push({ kind: c.kind, title: c.title, start: c.start, end: c.end });
  const input: PlanInput = {
    chapters: arr<any>(inp.chapters).map((c) => ({ id: c.id, name: c.name, seq: c.seq, periods: c.periods, prereqs: arr<string>(c.prereqs) })),
    start, end,
    periodsPerWeek: num(p.periodsPerWeek, inp.periods_per_week ?? 5, 1, 40),
    teachingDays: arr<number>(inp.timetable_days).length ? arr<number>(inp.timetable_days) : undefined,
    calendar,
    revisionEvery: num(p.revisionEvery, 4, 0, 12),
    revisionPeriods: num(p.revisionPeriods, 1, 0, 5),
    examBufferDays: num(p.examBufferDays, 3, 0, 14),
    order: arr<string>(ctx.body.order),
    today: typeof ctx.body.today === 'string' ? ctx.body.today : undefined,
    done: isObj(inp.taught) ? inp.taught : undefined,
  };
  if (!input.chapters.length) throw new HttpError(404, 'No chapters are set up for this class and subject.');
  const plan = planTerm(input);
  const names: Record<string, string> = Object.fromEntries(input.chapters.map((c) => [c.id, c.name]));
  const summaries: Record<number, string> = {};
  for (const w of plan.weeks) summaries[w.week] = weekSummary(w, plan.items, names);

  // optional friendlier wording; falls back to the rule-based text above
  let provider = 'local'; let note: string | undefined;
  if (ctx.body.summaries !== false) {
    try {
      const org = inp.org_id as string; const branch = (inp.branch_id as string | null) ?? null;
      const llm = (await ctx.providers(org, branch)).llm('digest');
      if (llm && await paidAllowed(ctx, org, branch)) {
        const r = await llm.complete({
          system: 'You rewrite a school term plan into one short, friendly sentence per week for teachers. Keep every chapter name and period count exactly as given. No new facts. Reply with JSON only: {"weeks":{"1":"...","2":"..."}}.',
          prompt: plan.weeks.map((w) => `Week ${w.week}: ${summaries[w.week]}`).join('\n'), json: true, maxTokens: 1500,
        });
        await logUsage(ctx, { org_id: org, branch_id: branch ?? undefined, feature: 'plan_summaries', provider: llm.name, model: llm.model, input_tokens: r.inputTokens, output_tokens: r.outputTokens, cost_inr: r.costInr });
        const j = json(r.text);
        if (isObj(j?.weeks)) {
          for (const [k, v] of Object.entries(j.weeks)) {
            const wk = Number(k); const t = typeof v === 'string' ? v.trim() : '';
            if (summaries[wk] !== undefined && t && t.length <= 400) summaries[wk] = t;
          }
          provider = llm.name;
        }
      } else if (llm) note = 'The AI budget is used up, so the built-in summaries were used.';
    } catch { note = 'The AI summaries were not available, so the built-in ones were used.'; }
  }

  let plan_id: string | null = null;
  if (ctx.body.save === true) {
    const r = await authorise<string>(ctx, 'term_plan_save', {
      p: { id: typeof ctx.body.plan_id === 'string' ? ctx.body.plan_id : undefined, section_id: section, subject, term: ctx.body.term ?? 'Term 1', academic_year: ctx.body.academic_year ?? inp.academic_year?.name,
        start_date: start, end_date: end, items: plan.items, status: 'proposed', params: { ...p, order: plan.order, summaries, periodsPerWeek: input.periodsPerWeek }, keep_approved: ctx.body.keep_approved === true },
    });
    plan_id = typeof r === 'string' ? r : null;
  }
  return { ...plan, summaries, provider, note, plan_id, periodsPerWeek: input.periodsPerWeek };
}

/**
 * exam_generate: { section_ids[], node_ids[], total_marks, difficulty?, bloom?, types?, duration_min, title, term?, starts_at?, ends_at?, release_at?, results_release_at?, save?: boolean, seed? }
 * Bank first, then AI for the gaps (checked), then three shuffled variants and a marking scheme. save:true stores one draft per section for review.
 */
export async function examGenerate(ctx: Ctx) {
  const sections = arr<string>(ctx.body.section_ids); const nodes = arr<string>(ctx.body.node_ids);
  if (!sections.length || !nodes.length) throw new HttpError(400, 'Pick at least one class and one chapter.');
  const total = num(ctx.body.total_marks, 0, 1, 200);
  if (!total) throw new HttpError(400, 'Total marks is required.');
  const inp = await authorise<any>(ctx, 'exam_wizard_inputs', { p_section_ids: sections, p_node_ids: nodes });
  const org = inp.org_id as string; const branch = (inp.branch_id as string | null) ?? null;
  const chapters = arr<any>(inp.chapters);
  const weights = isObj(ctx.body.chapter_weights) ? ctx.body.chapter_weights : {};
  const slots = buildBlueprint({ totalMarks: total, chapters: chapters.map((c) => ({ id: c.id, name: c.name, weight: Number(weights[c.id]) > 0 ? Number(weights[c.id]) : c.periods ?? 1 })), difficulty: ctx.body.difficulty, bloom: ctx.body.bloom, types: ctx.body.types });
  const seed = num(ctx.body.seed, Date.now() % 100000, 1, 1_000_000_000);

  const bank: BankItem[] = arr<any>(inp.bank).map((b) => ({ id: String(b.id), node_id: b.node_id, question: { ...b.question, id: String(b.id) }, difficulty: b.difficulty, source: b.source }));
  const asm = assemblePaper(slots, bank, { seed });
  let items: PaperItem[] = asm.items;
  let missing: Slot[] = asm.missing;
  let generated = 0; let provider = 'none'; let note: string | undefined;

  if (missing.length) {
    const chunksBy: Record<string, Chunk[]> = {};
    const allChunks: Chunk[] = [];
    for (const k of arr<any>(inp.chunks)) { const c: Chunk = { id: String(k.id), text: String(k.text), ref: k.ref }; (chunksBy[k.node_id] ??= []).push(c); allChunks.push(c); }
    const llm = (await ctx.providers(org, branch)).llm('lesson');
    if (!llm) note = 'No AI key is set up, so only questions from the bank were used.';
    else if (!allChunks.length) note = 'No textbook extracts are loaded for these chapters, so the AI cannot write checked questions.';
    else if (!(await paidAllowed(ctx, org, branch))) note = 'The AI budget is used up, so only questions from the bank were used.';
    else {
      provider = llm.name;
      const names = Object.fromEntries(chapters.map((c) => [c.id, c.name]));
      const used = new Set(items.map((i) => i.question.text));
      for (let at = 0; at < missing.length && at < 60; at += 8) {
        const batch = missing.slice(at, at + 8);
        try {
          const g = generationPrompt({ grade: inp.grade, subject: inp.subject, board: inp.board, slots: batch, chapters: names, chunks: chunksBy });
          const r = await llm.complete({ system: g.system, prompt: g.prompt, json: true, maxTokens: 4000 });
          await logUsage(ctx, { org_id: org, branch_id: branch ?? undefined, feature: 'exam_generate', provider: llm.name, model: llm.model, input_tokens: r.inputTokens, output_tokens: r.outputTokens, cost_inr: r.costInr });
          for (const raw of parseGenerated(r.text)) {
            const slot = batch.find((s) => s.id === raw.slot);
            if (!slot || items.some((i) => i.slot.id === slot.id)) continue;
            const v = validateGenerated(raw, slot, chunksBy[slot.node_id] ?? allChunks, used);
            if (!v.question) continue;
            used.add(v.question.text);
            items.push({ slot, question: v.question, from: 'generated', bloom: slot.bloom, flags: v.flags, cite: v.cite });
            generated++;
          }
        } catch { /* a failed batch just leaves its slots as shortfall */ }
      }
      const have = new Set(items.map((i) => i.slot.id));
      missing = slots.filter((s) => !have.has(s.id));
    }
  }

  items = sortPaper(items);
  const paper = items.map((i) => i.question);
  const stats = paperStats(items);
  const variants = paper.length ? makeVariants(paper, ['A', 'B', 'C'], seed) : [];
  const scheme = markingScheme(items);
  const shortfall = missing.reduce((s, m) => s + m.marks, 0);
  const result = { stats, shortfall: { marks: shortfall, slots: missing }, generated, fromBank: items.filter((i) => i.from === 'bank').length, provider, note, items, variants, scheme, blueprint: slots, seed };

  if (ctx.body.save === true) {
    if (!paper.length) throw new HttpError(422, 'No questions could be put together. Add questions to the bank or load the textbook first.');
    if (shortfall > 0 && ctx.body.allow_short !== true) throw new HttpError(422, `The paper is ${shortfall} mark(s) short. Allow a short paper or add more questions.`);
    const syllabus = chapters.map((c) => ({ node_id: c.id, name: c.name }));
    const ids = await authorise<string[]>(ctx, 'exam_wizard_save', {
      p: {
        section_ids: sections, subject: inp.subject, title: str(ctx.body.title, 'title', 200), term: ctx.body.term ?? null, duration_min: num(ctx.body.duration_min, 45, 5, 300),
        starts_at: ctx.body.starts_at ?? null, ends_at: ctx.body.ends_at ?? null, release_at: ctx.body.release_at ?? null, results_release_at: ctx.body.results_release_at ?? null,
        questions: paper, syllabus, blueprint: { slots, total, seed, difficulty: ctx.body.difficulty ?? null, bloom: ctx.body.bloom ?? null, types: ctx.body.types ?? null, stats },
        marking_scheme: scheme, variants,
        meta: { generated, fromBank: result.fromBank, shortfall, flagged: stats.flagged, provider, items: items.map((i) => ({ id: i.question.id, from: i.from, flags: i.flags, cite: i.cite ?? null, difficulty: i.slot.difficulty, bloom: i.bloom, node_id: i.slot.node_id })) },
      },
    });
    return { ...result, exam_ids: ids };
  }
  return result;
}
