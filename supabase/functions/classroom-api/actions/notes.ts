// tidy_note — clean / summary / flashcards / mindmap of a student's own note.
import { tidyNote, type TidyMode, type TidyResult } from '../../../../src/shared/notes/tidy.ts';
import { authorise, cacheGet, cachePut, HttpError, logUsage, orgOfStudent, paidAllowed, sha, str, type Ctx } from '../lib.ts';

const MODES = new Set(['clean', 'mindmap', 'flashcards', 'summary']);
const SHAPES: Record<TidyMode, string> = {
  clean: '{"points": string[], "text": string}  (points: the note as short single-idea lines; text: the same as tidy paragraphs)',
  summary: '{"points": string[]}  (5 to 8 short bullets)',
  flashcards: '{"cards": [{"q": string, "a": string}]}',
  mindmap: '{"title": string, "nodes": [{"label": string, "children": string[]}]}',
};
const strs = (v: unknown) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && x.trim());
function valid(mode: TidyMode, d: any): boolean {
  if (!d || typeof d !== 'object') return false;
  if (mode === 'clean') return strs(d.points) && typeof d.text === 'string';
  if (mode === 'summary') return strs(d.points);
  if (mode === 'flashcards') return Array.isArray(d.cards) && d.cards.length > 0 && d.cards.every((c: any) => typeof c?.q === 'string' && typeof c?.a === 'string');
  return typeof d.title === 'string' && Array.isArray(d.nodes) && d.nodes.length > 0 && d.nodes.every((n: any) => typeof n?.label === 'string' && Array.isArray(n?.children));
}

export async function tidy(ctx: Ctx) {
  const noteId = str(ctx.body.note_id, 'note_id');
  const mode = ctx.body.mode as TidyMode;
  if (!MODES.has(mode)) throw new HttpError(400, 'Unknown mode.');
  const note = await authorise<any>(ctx, 'note_get', { p_note: noteId });
  const text = String(note?.text_index ?? '').trim();
  if (!text) throw new HttpError(400, 'This note has no text to tidy yet.');

  const org = await orgOfStudent(ctx, note.student_id);
  const llm = (await ctx.providers(org.org_id, org.branch_id)).llm('tidy');
  const key = `tidy:${await sha(`${mode}|${llm?.model ?? 'local'}|${text}`)}`;
  let content: TidyResult | null = await cacheGet<TidyResult>(ctx, key);

  if (!content) {
    if (llm && await paidAllowed(ctx, org.org_id, org.branch_id)) {
      try {
        const res = await llm.complete({
          system: 'You tidy a school student\'s own notes. Use only what the note says; add no new facts. Reply with JSON only, in exactly this shape: ' + SHAPES[mode],
          prompt: text.slice(0, 8000), json: true, maxTokens: 1500,
        });
        await logUsage(ctx, { org_id: org.org_id, branch_id: org.branch_id ?? undefined, student_id: note.student_id, feature: 'tidy', provider: llm.name, model: llm.model, input_tokens: res.inputTokens, output_tokens: res.outputTokens, cost_inr: res.costInr });
        const a = res.text.indexOf('{'), b = res.text.lastIndexOf('}');
        const d = a >= 0 && b > a ? JSON.parse(res.text.slice(a, b + 1)) : null;
        if (valid(mode, d)) content = { mode, ...d } as TidyResult;
      } catch { /* local tidy below */ }
    }
    content ??= tidyNote(text, mode);
    await cachePut(ctx, key, 'tidy', content);
  }

  const title = `${String(note.title ?? 'Note')} (${mode})`;
  const saved = await authorise<string>(ctx, 'note_save', { p_student: note.student_id, p_id: null, p_kind: 'tidy', p_title: title, p_subject: note.subject ?? null, p_content: content, p_text: text });
  return { note_id: typeof saved === 'string' ? saved : noteId, content };
}
