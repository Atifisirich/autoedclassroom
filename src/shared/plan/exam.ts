// Exam wizard — pure logic: blueprint (marks / difficulty / Bloom / chapters) → paper assembly from the question bank →
// validation of AI-written questions (cite or flag) → shuffled variants A/B/C → marking scheme. No network, deterministic.
import type { Question, QuestionType } from '../types.ts';

export type Level = 'easy' | 'medium' | 'hard';
export type Bloom = 'remember' | 'understand' | 'apply' | 'analyse' | 'evaluate' | 'create';
export const LEVELS: Level[] = ['easy', 'medium', 'hard'];
export const BLOOMS: Bloom[] = ['remember', 'understand', 'apply', 'analyse', 'evaluate', 'create'];
export const TYPE_ORDER: QuestionType[] = ['mcq', 'numeric', 'short', 'steps', 'long'];
export const UNIT_MARKS: Record<QuestionType, number> = { mcq: 1, numeric: 2, short: 2, steps: 3, long: 5 };
export const DEFAULT_TYPE_MIX: Record<QuestionType, number> = { mcq: 30, numeric: 10, short: 25, steps: 20, long: 15 };
export const DEFAULT_DIFFICULTY: Record<Level, number> = { easy: 40, medium: 40, hard: 20 };
export const DEFAULT_BLOOM: Record<Bloom, number> = { remember: 25, understand: 30, apply: 25, analyse: 15, evaluate: 5, create: 0 };

export interface Slot { id: string; node_id: string; type: QuestionType; marks: number; difficulty: Level; bloom: Bloom }
export interface ChapterWeight { id: string; name: string; weight: number }
export interface BlueprintInput {
  totalMarks: number; chapters: ChapterWeight[];
  difficulty?: Partial<Record<Level, number>>; bloom?: Partial<Record<Bloom, number>>; types?: Partial<Record<QuestionType, number>>;
}

/** Largest-remainder split of an integer total by weights. Always sums to `total`. */
export function apportion(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (!(total > 0) || !(sum > 0)) return weights.map(() => 0);
  const raw = weights.map((w) => (Math.max(0, w) * total) / sum);
  const out = raw.map(Math.floor); let rest = total - out.reduce((s, x) => s + x, 0);
  const idx = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (let k = 0; rest > 0; k = (k + 1) % idx.length, rest--) out[idx[k].i]++;
  return out;
}
/** Assign each item (largest first) to the bucket furthest below its target share of marks. */
function deficitAssign<K extends string>(marks: number[], keys: K[], weights: number[]): K[] {
  const total = marks.reduce((s, m) => s + m, 0); const sum = weights.reduce((s, w) => s + w, 0) || 1;
  const target = weights.map((w) => (w / sum) * total); const got = weights.map(() => 0);
  const order = marks.map((m, i) => i).sort((a, b) => marks[b] - marks[a] || a - b);
  const out = new Array<K>(marks.length);
  for (const i of order) {
    let best = 0; for (let k = 1; k < keys.length; k++) if (target[k] - got[k] > target[best] - got[best] + 1e-9) best = k;
    out[i] = keys[best]; got[best] += marks[i];
  }
  return out;
}
const norm100 = <K extends string>(mix: Partial<Record<K, number>> | undefined, def: Record<K, number>): Record<K, number> => {
  const m = mix && Object.values<number | undefined>(mix).some((v) => (v ?? 0) > 0) ? mix : def; return m as Record<K, number>;
};

/** The blueprint: slots whose marks sum EXACTLY to totalMarks, spread over types, chapters, difficulty and Bloom levels. */
export function buildBlueprint(inp: BlueprintInput): Slot[] {
  const total = Math.round(inp.totalMarks);
  if (!(total > 0) || !inp.chapters.length) return [];
  const typeMix = norm100(inp.types, DEFAULT_TYPE_MIX);
  const budgets = apportion(total, TYPE_ORDER.map((t) => typeMix[t] ?? 0));
  const raw: { type: QuestionType; marks: number }[] = [];
  TYPE_ORDER.forEach((type, k) => {
    const b = budgets[k]; if (b <= 0) return;
    const n = Math.max(1, Math.min(b, Math.round(b / UNIT_MARKS[type])));
    const base = Math.floor(b / n); const rem = b - base * n;
    for (let j = 0; j < n; j++) raw.push({ type, marks: base + (j < rem ? 1 : 0) });
  });
  const marks = raw.map((r) => r.marks);
  const diffMix = norm100(inp.difficulty, DEFAULT_DIFFICULTY); const bloomMix = norm100(inp.bloom, DEFAULT_BLOOM);
  const chap = deficitAssign(marks, inp.chapters.map((c) => c.id), inp.chapters.map((c) => Math.max(0.0001, c.weight)));
  const diff = deficitAssign(marks, LEVELS, LEVELS.map((l) => diffMix[l] ?? 0));
  const bl = deficitAssign(marks, BLOOMS, BLOOMS.map((b) => bloomMix[b] ?? 0));
  return raw.map((r, i) => ({ id: `s${i + 1}`, node_id: chap[i], type: r.type, marks: r.marks, difficulty: diff[i], bloom: bl[i] }));
}

// ───────────── tagging
export function normDifficulty(raw?: string | null): Level {
  const s = (raw ?? '').toLowerCase();
  if (/(easy|support|basic|low)/.test(s)) return 'easy';
  if (/(hard|stretch|challeng|high|advanced)/.test(s)) return 'hard';
  return 'medium';
}
export function normBloom(raw?: string | null): Bloom | undefined { const s = (raw ?? '').toLowerCase(); return BLOOMS.find((b) => s.startsWith(b.slice(0, 5))); }
/** Rough Bloom level from the wording when the bank has no tag. Teachers can change it in review. */
export function inferBloom(q: Question): Bloom {
  const t = ` ${q.text.toLowerCase()} `;
  if (/\b(design|create|construct|compose|invent|propose|plan)\b/.test(t)) return 'create';
  if (/\b(justify|evaluate|judge|criticise|critique|which is better|do you agree)\b/.test(t)) return 'evaluate';
  if (/\b(compare|contrast|analyse|analyze|differentiate|distinguish|infer|why does|what pattern)\b/.test(t)) return 'analyse';
  if (/\b(calculate|solve|find|evaluate the|simplify|compute|how many|how much|apply|use the)\b/.test(t) || q.type === 'numeric' || q.type === 'steps') return 'apply';
  if (/\b(explain|describe|why|give reasons|in your own words|what happens|interpret|summari[sz]e)\b/.test(t) || q.type === 'long') return 'understand';
  return 'remember';
}

export interface BankItem { id: string; node_id: string; question: Question; difficulty: Level; bloom?: Bloom; source?: string }
export interface PaperItem { slot: Slot; question: Question; from: 'bank' | 'generated'; bank_id?: string; bloom: Bloom; flags: string[]; cite?: { chunk: string; quote: string; ref?: string } }

const textKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9ऀ-෿]+/g, ' ').trim();
function h32(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function rng(seed: number): () => number { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function shuffled<T>(xs: T[], r: () => number): T[] { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/** Re-scale a question to `marks`; rubric steps are scaled so they still add up exactly. */
export function withMarks(q: Question, marks: number): Question {
  const out: Question = { ...q, marks };
  if (q.rubric?.length) {
    const sum = q.rubric.reduce((s, r) => s + r.marks, 0) || 1;
    const parts = apportion(marks, q.rubric.map((r) => r.marks / sum));
    out.rubric = q.rubric.map((r, i) => ({ ...r, marks: parts[i] }));
  }
  return out;
}

const DIFF_DIST: Record<Level, Record<Level, number>> = { easy: { easy: 0, medium: 1, hard: 2 }, medium: { easy: 1, medium: 0, hard: 1 }, hard: { easy: 2, medium: 1, hard: 0 } };
/** Fill slots from the bank. No question (by id or by wording) is used twice. Slots nothing fits are returned as `missing`. */
export function assemblePaper(slots: Slot[], bank: BankItem[], opts: { seed?: number } = {}): { items: PaperItem[]; missing: Slot[] } {
  const seed = opts.seed ?? 1; const usedId = new Set<string>(); const usedText = new Set<string>();
  const cands = (s: Slot) => bank.filter((b) => b.node_id === s.node_id && b.question.type === s.type);
  const order = [...slots].sort((a, b) => cands(a).length - cands(b).length || b.marks - a.marks || a.id.localeCompare(b.id));
  const picked = new Map<string, PaperItem>(); const missing: Slot[] = [];
  for (const s of order) {
    const ok = cands(s).filter((b) => !usedId.has(b.id) && !usedText.has(textKey(b.question.text)));
    ok.sort((a, b) => {
      const sc = (x: BankItem) => DIFF_DIST[s.difficulty][x.difficulty] * 100 + ((x.bloom ?? inferBloom(x.question)) === s.bloom ? 0 : 10) + Math.abs(x.question.marks - s.marks);
      return sc(a) - sc(b) || h32(`${seed}:${a.id}`) - h32(`${seed}:${b.id}`);
    });
    const b = ok[0];
    if (!b) { missing.push(s); continue; }
    usedId.add(b.id); usedText.add(textKey(b.question.text));
    const q = withMarks({ ...b.question, id: `b_${b.id.replace(/-/g, '').slice(-12)}` }, s.marks);
    picked.set(s.id, { slot: s, question: q, from: 'bank', bank_id: b.id, bloom: b.bloom ?? inferBloom(b.question), flags: [] });
  }
  return { items: slots.map((s) => picked.get(s.id)).filter((x): x is PaperItem => !!x), missing: slots.filter((s) => missing.includes(s)) };
}

// ───────────── AI-written questions: validate, cite or flag
export interface Chunk { id: string; text: string; ref?: string }
export interface RawGenerated { slot?: string; type?: string; text?: string; options?: unknown; answer?: unknown; rubric?: unknown; explain?: string; bloom?: string; cite?: { chunk?: string; quote?: string } }
const PLACEHOLDER = /\b(todo|tbd|lorem|\[reviewer|write this here|insert)\b|\[\s*\.\.\.\s*\]/i;
export function validateGenerated(raw: RawGenerated, slot: Slot, chunks: Chunk[], existing: Iterable<string> = []): { question?: Question; problems: string[]; flags: string[]; cite?: PaperItem['cite'] } {
  const problems: string[] = []; const flags: string[] = [];
  const text = String(raw.text ?? '').trim();
  if (text.length < 10) problems.push('Question text is missing or too short.');
  if (PLACEHOLDER.test(text)) problems.push('Question contains placeholder text.');
  if (raw.type !== slot.type) problems.push(`Type ${raw.type} does not match the slot (${slot.type}).`);
  const taken = new Set([...existing].map(textKey)); if (taken.has(textKey(text))) problems.push('Duplicate of another question on the paper.');
  const q: Question = { id: `g_${h32(text).toString(36)}`, type: slot.type, text, marks: slot.marks };
  const answer = raw.answer == null ? '' : String(raw.answer).trim();
  if (slot.type === 'mcq') {
    const opts = Array.isArray(raw.options) ? raw.options.map((o) => String(o).trim()).filter(Boolean) : [];
    if (opts.length < 3 || opts.length > 5 || new Set(opts.map(textKey)).size !== opts.length) problems.push('A multiple-choice question needs 3 to 5 different options.');
    if (!opts.includes(answer)) problems.push('The correct answer must be one of the options.');
    q.options = opts; q.answer = answer;
  } else if (slot.type === 'numeric') {
    if (!answer || !Number.isFinite(Number(answer.replace(/,/g, '')))) problems.push('A number question needs a numeric answer.');
    q.answer = answer;
  } else if (slot.type === 'short') {
    if (!answer) problems.push('A short answer question needs the accepted answer.'); q.answer = answer;
  }
  if (slot.type === 'steps' || slot.type === 'long') {
    const rub = Array.isArray(raw.rubric) ? (raw.rubric as any[]).map((r) => ({ step: String(r?.step ?? '').trim(), marks: Number(r?.marks) || 0, ...(r?.expect ? { expect: String(r.expect) } : {}) })).filter((r) => r.step && r.marks > 0) : [];
    if (rub.length < 2) problems.push('Needs a marking rubric with at least two steps.');
    if (slot.type === 'steps') { if (!answer) problems.push('A step question needs the final answer.'); q.answer = answer; }
    q.rubric = rub.length ? rub : undefined;
  }
  if (raw.explain) q.explain = String(raw.explain).slice(0, 500);
  // cite or flag: the quote must really be in the textbook chunk it names
  let cite: PaperItem['cite'];
  const chunk = chunks.find((c) => c.id === raw.cite?.chunk); const quote = String(raw.cite?.quote ?? '').trim();
  if (chunk && quote.length >= 12 && textKey(chunk.text).includes(textKey(quote))) cite = { chunk: chunk.id, quote, ref: chunk.ref };
  else flags.push('No textbook citation found for this question — a teacher must check it before the exam.');
  if (problems.length) return { problems, flags };
  return { question: q.rubric ? withMarks(q, slot.marks) : q, problems, flags, cite };
}

export function generationPrompt(a: { grade: number; subject: string; board: string; slots: Slot[]; chapters: Record<string, string>; chunks: Record<string, Chunk[]> }): { system: string; prompt: string } {
  const system = `You write exam questions for an Indian school (${a.board}, class ${a.grade}, ${a.subject}). Simple Indian-English, Indian contexts, no American idioms. Every question must be answerable ONLY from the textbook extracts given. Reply with JSON only: {"questions":[{"slot":"s1","type":"mcq","text":"...","options":["..."],"answer":"...","rubric":[{"step":"...","marks":1}],"explain":"...","bloom":"apply","cite":{"chunk":"<chunk id>","quote":"<exact words copied from that chunk>"}}]}. Never invent facts that are not in the extracts. Types: mcq (3-5 options, answer = one option text), numeric (answer a number), short (answer text, use | between alternatives), steps (answer + rubric steps), long (rubric steps only).`;
  const lines = a.slots.map((s) => `- slot ${s.id}: chapter "${a.chapters[s.node_id] ?? ''}", type ${s.type}, ${s.marks} mark(s), difficulty ${s.difficulty}, Bloom ${s.bloom}`);
  const ex = Object.entries(a.chunks).filter(([k]) => a.slots.some((s) => s.node_id === k)).map(([k, cs]) => `Chapter "${a.chapters[k] ?? k}":\n${cs.map((c) => `[chunk ${c.id}] ${c.text}`).join('\n')}`);
  return { system, prompt: `Write exactly one question for each slot.\n${lines.join('\n')}\n\nTextbook extracts:\n${ex.join('\n\n') || '(none)'}` };
}
export function parseGenerated(text: string): RawGenerated[] {
  const m = text.match(/\{[\s\S]*\}/); if (!m) return [];
  try { const j = JSON.parse(m[0]); return Array.isArray(j?.questions) ? j.questions : Array.isArray(j) ? j : []; } catch { return []; }
}

// ───────────── variants A/B/C
export interface Variant { label: string; order: string[]; options: Record<string, string[]> }
/** Same questions and the same marks at every position; the order inside each (type, marks) block and the option order differ. */
export function makeVariants(paper: Question[], labels: string[] = ['A', 'B', 'C'], seed = 1): Variant[] {
  const key = (q: Question) => `${q.type}:${q.marks}`;
  const build = (s: number): Variant => {
    const r = rng(s); const order = paper.map((q) => q.id);
    const groups = new Map<string, number[]>();
    paper.forEach((q, i) => groups.set(key(q), [...(groups.get(key(q)) ?? []), i]));
    for (const pos of groups.values()) { const ids = shuffled(pos.map((p) => paper[p].id), r); pos.forEach((p, k) => { order[p] = ids[k]; }); }
    const options: Record<string, string[]> = {};
    for (const q of paper) if (q.type === 'mcq' && q.options?.length) options[q.id] = shuffled(q.options, r);
    return { label: '', order, options };
  };
  const same = (a: Variant, b: Variant) => a.order.join() === b.order.join() && JSON.stringify(a.options) === JSON.stringify(b.options);
  const out: Variant[] = [];
  labels.forEach((label, i) => {
    let v = build(seed * 7919 + i * 104729 + 1);
    for (let t = 1; t < 40 && out.some((o) => same(o, v)); t++) v = build(seed * 7919 + i * 104729 + 1 + t * 31);
    out.push({ ...v, label });
  });
  return out;
}
/** The paper a student gets for a variant (questions re-ordered, options re-ordered). */
export function applyVariant(paper: Question[], v: Variant): Question[] {
  const byId = new Map(paper.map((q) => [q.id, q]));
  return v.order.map((id) => { const q = byId.get(id)!; return v.options[id] ? { ...q, options: v.options[id] } : q; });
}

// ───────────── marking scheme + stats
export interface SchemeRow { id: string; type: QuestionType; marks: number; node_id: string; difficulty: Level; bloom: Bloom; answer?: string; rubric?: Question['rubric']; explain?: string; source: string; flagged: boolean }
export function markingScheme(items: PaperItem[]): SchemeRow[] {
  return items.map((it) => ({ id: it.question.id, type: it.question.type, marks: it.question.marks, node_id: it.slot.node_id, difficulty: it.slot.difficulty, bloom: it.bloom, answer: it.question.answer, rubric: it.question.rubric, explain: it.question.explain, source: it.from === 'bank' ? 'question bank' : it.cite ? `textbook ${it.cite.ref ?? it.cite.chunk}` : 'AI-written (unverified)', flagged: it.flags.length > 0 }));
}
export function paperStats(items: PaperItem[]) {
  const by = <K extends string>(f: (i: PaperItem) => K) => { const o: Record<string, number> = {}; for (const i of items) o[f(i)] = (o[f(i)] ?? 0) + i.question.marks; return o as Record<K, number>; };
  return { marks: items.reduce((s, i) => s + i.question.marks, 0), n: items.length, byDifficulty: by((i) => i.slot.difficulty), byBloom: by((i) => i.bloom), byChapter: by((i) => i.slot.node_id), byType: by((i) => i.question.type), flagged: items.filter((i) => i.flags.length).length };
}
/** Sort a paper into sections: objective first, then by type. Stable. */
export function sortPaper(items: PaperItem[]): PaperItem[] {
  return [...items].sort((a, b) => TYPE_ORDER.indexOf(a.question.type) - TYPE_ORDER.indexOf(b.question.type) || b.question.marks - a.question.marks || a.slot.id.localeCompare(b.slot.id, undefined, { numeric: true }));
}
/** Deterministic ~pct% sample of subjective answers for human moderation. */
export function moderationSample<T extends { key: string }>(items: T[], pct = 10, seed = 1): T[] {
  if (!items.length) return [];
  const n = Math.max(1, Math.ceil((items.length * pct) / 100));
  return [...items].sort((a, b) => h32(`${seed}:${a.key}`) - h32(`${seed}:${b.key}`)).slice(0, n);
}
