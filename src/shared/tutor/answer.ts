// The doubt-answering rule, in code: an answer either cites the checked lesson or is flagged for the mentor.
//  • answerFromScript — no vendor keys: retrieval over the lesson's segments (BM25-style), then a short restatement
//    of the best segment with a citation. A weak match is never answered — it is flagged for the teacher.
//  • answerWithLLM — the same retrieval, then a model that may use ONLY the retrieved segments and must say which
//    ones it used. Nothing cited or low confidence → the same flagged fallback.
// Every question and every answer goes through the child-safety filter.
// Pure TypeScript — runs in the browser, in tests and in Deno.
import { BoardCommandSchema, type AgentAnswer, type BoardCommandInput, type LLMProvider, type LessonScript, type Segment } from '../types.ts';
import { safetyCheck } from '../safety.ts';
import { isLang, t, type Lang } from './confirm.ts';

export const FLAG_REPLY = 'Good question. I want to be sure I tell you the right thing, so I am going to confirm this with your teacher.';
export interface TutorOptions { socratic?: boolean; tries?: number; lang?: string }

// ───────────────────────── text ─────────────────────────
const STOPWORDS = new Set((
  'a an the and or but if so of to in on at by for from with without into onto about as is are was were be been being am do does did done doing have has had having ' +
  'i me my mine we us our you your yours he him his she her hers it its they them their this that these those there here what which who whom whose when where why how ' +
  'can could would should shall will may might must not no yes than then too very just also only again more most some any each every all both either neither ' +
  'please tell explain explanation say said mean means meaning understand understood know get got give gave make made let lets want need help sir madam maam miss teacher ' +
  'question answer doubt thing things something anything one way called call example examples like such use used using today lesson class now ok okay ' +
  'kya hai kaise kyu kyon ka ki ke ko se mein aur nahi enti ela enduku'
).split(/\s+/));

/** Light stemmer: plurals and the commonest verb endings, enough to match "fractions"/"fraction", "adding"/"add". */
export function stem(w: string): string {
  if (w.length <= 3 || /\d/.test(w)) return w;
  let s = w;
  if (s.endsWith('ies') && s.length > 4) s = s.slice(0, -3) + 'y';
  else if (/(sses|shes|ches|xes|zes)$/.test(s)) s = s.slice(0, -2);
  else if (s.endsWith('s') && !/(ss|us|is)$/.test(s)) s = s.slice(0, -1);
  if (s.length > 5 && s.endsWith('ing')) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith('ed')) s = s.slice(0, -2);
  else if (s.length > 5 && s.endsWith('ly')) s = s.slice(0, -2);
  if (s.length > 3 && /([b-df-hj-np-tv-z])\1$/.test(s) && !/(ll|ss|ff)$/.test(s)) s = s.slice(0, -1); // adding → add(d) → add
  if (s.length > 4 && s.endsWith('e')) s = s.slice(0, -1); // divide / dividing → divid
  return s;
}
/** Everyday words students use for the words lessons use. Kept small and general on purpose. */
const SYNONYMS: Record<string, string> = { wrong: 'mistake', incorrect: 'mistake', error: 'mistake', plus: 'add', sum: 'add', minus: 'subtract', times: 'multiply', bottom: 'denominator', top: 'numerator' };
export function tokenize(text: string): string[] {
  return rawTokens(text).map((w) => SYNONYMS[w] ?? w).map(stem).filter((w) => !STOPWORDS.has(w));
}
function rawTokens(text: string): string[] {
  return String(text ?? '').toLowerCase().normalize('NFKC').replace(/['’]s\b/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 || /\d/.test(w)).filter((w) => !STOPWORDS.has(w));
}
export function sentences(text: string): string[] {
  return String(text ?? '').replace(/\s+/g, ' ').split(/(?<=[.!?।])\s+(?=[\p{Lu}\p{Lo}\d"'(\[])/u).map((s) => s.trim()).filter(Boolean);
}

// ───────────────────────── retrieval ─────────────────────────
interface Doc { seg: Segment; tokens: string[]; tf: Map<string, number>; len: number; defines: Set<string> }
export interface Retrieved { segment: Segment; score: number; coverage: number; matched: string[] }

function segmentText(script: LessonScript, seg: Segment): { body: string; title: string } {
  const parts: string[] = [seg.narration];
  for (const a of seg.alt ?? []) parts.push(a.narration);
  if (seg.question) {
    const q = script.questions[seg.question];
    if (q) parts.push(q.text, q.explain ?? '', q.hint ?? '', q.type === 'mcq' || q.type === 'short' ? q.answer ?? '' : '');
  }
  if (seg.kind === 'recap') parts.push(...script.recap.points);
  return { body: parts.join(' '), title: seg.title };
}
/** Terms a text defines: "… is the denominator", "… are called like fractions", "the denominator tells us …". */
function definedTerms(body: string): Set<string> {
  const out = new Set<string>();
  for (const sentence of sentences(body)) {
    const ws = sentence.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    ws.forEach((w, i) => {
      if (STOPWORDS.has(w) || w.length < 3) return;
      const next = ws[i + 1] ?? ''; const before = ws.slice(Math.max(0, i - 3), i);
      const afterDef = before.includes('called') || (before.length >= 2 && (before[before.length - 2] === 'is' || before[before.length - 2] === 'are') && ['the', 'a', 'an'].includes(before[before.length - 1]));
      if (afterDef || ['is', 'are', 'means', 'tells'].includes(next)) out.add(stem(SYNONYMS[w] ?? w));
    });
  }
  return out;
}
function buildDocs(script: LessonScript): Doc[] {
  return script.segments.map((seg) => {
    const { body, title } = segmentText(script, seg);
    const tokens = tokenize(body).concat(tokenize(title), tokenize(title)); // title words count double
    const tf = new Map<string, number>();
    for (const tk of tokens) tf.set(tk, (tf.get(tk) ?? 0) + 1);
    return { seg, tokens, tf, len: tokens.length, defines: definedTerms(body) };
  });
}
const K1 = 1.4, B = 0.6;
export const MIN_COVERAGE = 0.5;
export const MIN_SCORE = 0.1;

/** Ranks the lesson's segments for a question. `coverage` = share (idf-weighted) of the question's content words found in the segment. */
export function retrieve(script: LessonScript, question: string, limit = 3): Retrieved[] {
  const docs = buildDocs(script);
  const q = [...new Set(tokenize(question))];
  if (!docs.length || !q.length) return [];
  const N = docs.length; const avg = docs.reduce((s, d) => s + d.len, 0) / N || 1;
  const idf = new Map<string, number>();
  for (const term of q) { const n = docs.filter((d) => d.tf.has(term)).length; idf.set(term, Math.max(0.2, Math.log(1 + (N - n + 0.5) / (n + 0.5)))); }
  // a word the lesson never uses is weighted as a rare word: it pulls coverage down
  const totalWeight = q.reduce((s, term) => s + idf.get(term)!, 0) || 1;
  const asksMeaning = /^\s*(what|who|define|meaning)\b/i.test(question) && /\b(is|are|mean|means|meaning|define)\b/i.test(question);
  const out: Retrieved[] = docs.map((d) => {
    let score = 0, weight = 0; const matched: string[] = [];
    for (const term of q) {
      const f = d.tf.get(term) ?? 0; if (!f) continue;
      const w = idf.get(term)!;
      score += w * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * d.len) / avg)));
      weight += w; matched.push(term);
    }
    if (asksMeaning && matched.some((term) => d.defines.has(term))) score *= 1.6; // "What is X?" → prefer where X is defined
    return { segment: d.seg, score, coverage: weight / totalWeight, matched };
  });
  return out.filter((r) => r.score > 0).sort((a, b) => b.score - a.score || b.coverage - a.coverage).slice(0, limit);
}
function strongEnough(r: Retrieved | undefined): r is Retrieved { return !!r && r.coverage >= MIN_COVERAGE && r.score >= MIN_SCORE; }

// ───────────────────────── answer building ─────────────────────────
const isPlaceholder = (s: string) => /\[(Reviewer:|समीक्षक:|సమీక్షకులు:)/.test(s);
const CHATTER = /^(good morning|hello|namaste|your turn|quick check|one more check|exit question|look at the question|read the question|watch the board|take your time|answer on your own)\b/i;

function bestSentences(seg: Segment, script: LessonScript, question: string, max = 2): string[] {
  const qTerms = new Set(tokenize(question));
  const pool: string[] = sentences(seg.narration);
  const qn = seg.question ? script.questions[seg.question] : undefined;
  if (qn?.explain) pool.push(...sentences(qn.explain));
  if (seg.kind === 'recap') pool.push(...script.recap.points.map((p) => (/[.!?]$/.test(p.trim()) ? p.trim() : p.trim() + '.')));
  for (const a of seg.alt ?? []) pool.push(...sentences(a.narration));
  const scored = pool.map((text, i) => {
    const toks = tokenize(text);
    const hits = new Set(toks.filter((tk) => qTerms.has(tk))).size;
    const telling = /[?]$/.test(text) ? 0.5 : 1; // prefer statements over the teacher's own questions
    return { text, i, score: isPlaceholder(text) || CHATTER.test(text) || toks.length < 3 ? -1 : hits * telling + (toks.length >= 5 ? 0.1 : 0) };
  }).filter((x) => x.score > 0);
  if (!scored.length) return [];
  const top = [...scored].sort((a, b) => b.score - a.score || a.i - b.i).slice(0, max).sort((a, b) => a.i - b.i);
  const out: string[] = []; let count = 0;
  for (const x of top) { const n = x.text.split(/\s+/).length; if (out.length && count + n > 70) break; out.push(x.text); count += n; }
  return out;
}
const DRAWS = new Set(['text.write', 'math.write', 'shape.draw', 'arrow', 'graph.plot', 'geometry.construct', 'diagram.insert', 'image.insert', 'table.draw', 'numberline', 'venn', 'timeline', 'sim.start']);
const POINTS = new Set(['highlight', 'circle', 'underline']);

/** A fresh page titled with the segment, then that segment's key drawings (at most 6 commands in all). */
export function boardFor(seg: Segment, title = seg.title): BoardCommandInput[] {
  const out: BoardCommandInput[] = [{ type: 'page.new', title }];
  const ordered = seg.commands.map((c, i) => ({ c, i })).sort((a, b) => a.c.at - b.c.at || a.i - b.i).map((x) => x.c.cmd);
  const ids = new Set<string>();
  for (const cmd of ordered) {
    if (out.length >= 6) break;
    if (!cmd || !DRAWS.has(cmd.type) || !BoardCommandSchema.safeParse(cmd).success) continue;
    if (isPlaceholder(JSON.stringify(cmd))) continue;
    out.push(cmd);
    if ('id' in cmd && typeof cmd.id === 'string') ids.add(cmd.id);
  }
  for (const cmd of ordered) {
    if (out.length >= 6) break;
    if (cmd && POINTS.has(cmd.type) && ids.has((cmd as { target: string }).target) && BoardCommandSchema.safeParse(cmd).success) out.push(cmd);
  }
  return out;
}

const langOf = (opts?: TutorOptions): Lang => (isLang(opts?.lang) ? opts!.lang as Lang : 'en');
function flaggedAnswer(provider: string, lang: Lang = 'en', text?: string): AgentAnswer {
  return { answer: text ?? (lang === 'en' ? FLAG_REPLY : t('tutor.confirm', lang)), citations: [], confidence: 0, flagged: true, provider };
}
/** Input gate shared by both paths: returns the reply to give when the question itself must not be answered. */
function gate(question: string, script: LessonScript, provider: string, lang: Lang): AgentAnswer | null {
  if (typeof question !== 'string' || !question.trim()) return flaggedAnswer(provider, lang);
  const check = safetyCheck(question, script?.grade);
  if (check.ok) return null;
  // wellbeing goes to the human mentor in the room — never onwards to a model or an agent
  return flaggedAnswer(provider, lang, t(check.reason === 'wellbeing' ? 'tutor.wellbeing' : 'tutor.keep_kind', lang));
}
function citationFor(seg: Segment, quote?: string) {
  const q = quote ? quote.replace(/\s+/g, ' ').trim() : '';
  return { type: 'lesson' as const, ref: seg.id, label: `Today's lesson — ${seg.title}`, ...(q ? { quote: q.length > 220 ? q.slice(0, 217).trimEnd() + '…' : q } : {}) };
}
const confidenceOf = (r: Retrieved) => Math.round(Math.max(0.5, Math.min(0.95, 0.45 + 0.3 * r.coverage + 0.2 * Math.min(1, r.score / 3))) * 100) / 100;

function guidingQuestion(script: LessonScript, seg: Segment, tries: number): string {
  const q = seg.question ? script.questions[seg.question] : undefined;
  const hint = q?.hint && !isPlaceholder(q.hint) ? q.hint.trim() : '';
  const title = seg.title.replace(/[.?!]+$/, '');
  if (tries >= 1) {
    if (hint) return `You are getting closer. Here is a hint: ${hint}${/[.?!]$/.test(hint) ? '' : '.'} What do you think now?`;
    return `You are getting closer. Think back to the part of today's lesson called "${title}". What was the first thing we did there, and what could come next?`;
  }
  return `Good question. Let us work it out together. Think about the part of today's lesson called "${title}". What do you already know about it, and what do you think the first step is?`;
}

/**
 * Answers a doubt from the checked lesson only. Low match → flagged for the mentor, with no citations.
 * `socratic: true` gives a guiding question first; the direct explanation comes once `tries` is 2 or more.
 */
export function answerFromScript(script: LessonScript, question: string, opts?: TutorOptions): AgentAnswer {
  const provider = 'local'; const lang = langOf(opts);
  const blocked = gate(question, script, provider, lang);
  if (blocked) return blocked;
  if (!script || !Array.isArray(script.segments)) return flaggedAnswer(provider, lang);
  const best = retrieve(script, question, 3)[0];
  if (!strongEnough(best)) return flaggedAnswer(provider, lang);
  const seg = best.segment;
  const tries = Math.max(0, Math.floor(Number(opts?.tries ?? 0)) || 0);

  const picked = bestSentences(seg, script, question);
  if (!picked.length) return flaggedAnswer(provider, lang); // the segment has nothing we can safely restate
  const quote = picked[0];

  let answer: string; let socratic = false; let boardCommands: BoardCommandInput[] | undefined;
  if (opts?.socratic && tries < 2) {
    socratic = true;
    answer = guidingQuestion(script, seg, tries);
  } else {
    const translated = lang !== 'en' ? seg.translations?.[lang]?.trim() : '';
    answer = translated && !isPlaceholder(translated) ? translated : picked.join(' ');
    boardCommands = boardFor(seg);
  }
  const out = safetyCheck(answer, script.grade);
  if (!out.ok) return flaggedAnswer(provider, lang);
  return {
    answer, citations: [citationFor(seg, quote)], confidence: confidenceOf(best), flagged: false, provider,
    ...(boardCommands ? { boardCommands } : {}), ...(opts?.socratic ? { socratic } : {}),
  };
}

// ───────────────────────── LLM path ─────────────────────────
export interface LLMUsage { model: string; inputTokens: number; outputTokens: number; costInr: number }
export type LLMAgentAnswer = AgentAnswer & { usage?: LLMUsage };

function contextBlock(script: LessonScript, seg: Segment): string {
  const lines = [`[segment id: ${seg.id}] ${seg.title}`, seg.narration];
  for (const a of seg.alt ?? []) lines.push(`(another way) ${a.narration}`);
  const q = seg.question ? script.questions[seg.question] : undefined;
  if (q) lines.push(`(class question) ${q.text}${q.explain ? ` — ${q.explain}` : ''}`);
  if (seg.kind === 'recap') lines.push(...script.recap.points.map((p) => `(recap) ${p}`));
  return lines.join('\n');
}
function readJsonObject(text: string): any | null {
  const s = String(text ?? ''); const a = s.indexOf('{'); const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

/**
 * Same rule with a model in the loop. Only the retrieved segments are sent. The model must return
 * {answer, used_segment_ids, confidence}; nothing cited (from the segments we sent) or confidence below 0.5 → flagged.
 * If the model call fails, the local answer is used instead.
 */
export async function answerWithLLM(llm: LLMProvider, script: LessonScript, question: string, opts?: TutorOptions): Promise<LLMAgentAnswer> {
  const provider = llm?.name ?? 'llm'; const lang = langOf(opts);
  const blocked = gate(question, script, provider, lang);
  if (blocked) return blocked;
  if (!script || !Array.isArray(script.segments)) return flaggedAnswer(provider, lang);
  const found = retrieve(script, question, 3);
  if (!found.length) return flaggedAnswer(provider, lang); // nothing in the lesson to ground an answer on
  const tries = Math.max(0, Math.floor(Number(opts?.tries ?? 0)) || 0);
  const guide = !!opts?.socratic && tries < 2;
  const langName = lang === 'hi' ? 'simple Hindi (Devanagari script)' : lang === 'te' ? 'simple Telugu (Telugu script)' : 'simple English';

  const system = [
    `You are a patient teacher's assistant for a Class ${script.grade} ${script.subject} lesson in an Indian school. A human teacher is in the room.`,
    'You may use ONLY the lesson segments given below. Do not add facts from anywhere else.',
    'If the segments do not answer the question, reply with {"answer":"","used_segment_ids":[],"confidence":0}.',
    guide ? 'Do NOT give the answer. Ask ONE short guiding question that helps the student take the next step themselves' + (tries >= 1 ? ', and include one small hint from the segments.' : '.')
      : 'Answer in at most 3 short sentences that a child can follow.',
    `Write in ${langName}. No links, no phone numbers, nothing unkind.`,
    'Reply with JSON only: {"answer": string, "used_segment_ids": string[], "confidence": number between 0 and 1}.',
  ].join('\n');
  const prompt = `Lesson: ${script.title}\n\n${found.map((r) => contextBlock(script, r.segment)).join('\n\n')}\n\nStudent's question: ${safetyCheck(question, script.grade).cleaned.trim()}`;

  let res: Awaited<ReturnType<LLMProvider['complete']>>;
  try { res = await llm.complete({ system, prompt, json: true, maxTokens: 400 }); }
  catch { return answerFromScript(script, question, opts); }
  const usage: LLMUsage = { model: llm.model, inputTokens: res.inputTokens, outputTokens: res.outputTokens, costInr: res.costInr };

  const data = readJsonObject(res.text);
  const answer = typeof data?.answer === 'string' ? data.answer.trim() : '';
  const sent = new Map(found.map((r) => [r.segment.id, r]));
  const usedRaw: unknown[] = Array.isArray(data?.used_segment_ids) ? data.used_segment_ids : [];
  const used = [...new Set(usedRaw.map((x) => String(x)))].filter((id) => sent.has(id));
  const confidence = typeof data?.confidence === 'number' && Number.isFinite(data.confidence) ? Math.max(0, Math.min(1, data.confidence)) : 0;
  if (!answer || !used.length || confidence < 0.5) return { ...flaggedAnswer(provider, lang), usage };
  const out = safetyCheck(answer, script.grade);
  if (!out.ok) return { ...flaggedAnswer(provider, lang), usage };

  const citations = used.slice(0, 3).map((id) => { const r = sent.get(id)!; return citationFor(r.segment, bestSentences(r.segment, script, question, 1)[0]); });
  const first = sent.get(used[0])!.segment;
  return {
    answer, citations, confidence: Math.round(confidence * 100) / 100, flagged: false, provider,
    ...(guide ? {} : { boardCommands: boardFor(first) }), ...(opts?.socratic ? { socratic: guide } : {}), usage,
  };
}
