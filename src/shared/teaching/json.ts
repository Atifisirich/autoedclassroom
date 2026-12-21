// Tolerant JSON reading + small text helpers shared by the teacher brain. Pure TypeScript (browser, tests, Deno).
import { extractJson } from '../lesson/generate.ts';
import { safetyCheck } from '../safety.ts';
import { words, type Question } from '../types.ts';

export class TeachParseError extends Error {
  errors: string[];
  constructor(message: string, errors: string[] = []) { super(message); this.name = 'TeachParseError'; this.errors = errors; }
}

/** Light repair of almost-JSON: comments, trailing commas, unclosed brackets / strings at the end (string contents are never touched). */
export function repairJson(src: string): string {
  let out = ''; let inStr = false, esc = false; const stack: string[] = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false;
      out += c === '\n' ? '\\n' : c === '\r' ? '' : c === '\t' ? '\\t' : c;
      continue;
    }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; continue; }
    if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']');
    if (c === '}' || c === ']') { out = out.replace(/,\s*$/, ''); stack.pop(); }
    out += c;
  }
  if (inStr) out += '"';
  out = out.replace(/[,:]\s*$/, (m) => (m.trim() === ':' ? ': null' : ''));
  while (stack.length) out += stack.pop();
  return out;
}

/** The first JSON object in a model reply, repaired when needed. Throws TeachParseError when there is none. */
export function readJsonObject(text: string, what: string): Record<string, any> {
  const raw = extractJson(String(text ?? ''));
  if (!raw) throw new TeachParseError(`The reply did not contain ${what} (no JSON object was found).`);
  let data: unknown;
  try { data = JSON.parse(raw); } catch {
    try { data = JSON.parse(repairJson(raw)); } catch (e) {
      throw new TeachParseError(`${what} could not be read: the JSON is broken (${e instanceof Error ? e.message : 'syntax error'}).`);
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new TeachParseError(`The reply is not ${what} (not a JSON object).`);
  return data as Record<string, any>;
}

// ───────────────────────── text helpers ─────────────────────────
export const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
export const clean = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/\s+/g, ' ').trim();
export const asArr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
export const wordCount = (text: string): number => words(text).length;

/** Placeholder text that must never reach a child: reviewer stubs (except a "[Reviewer: check …]" flag), TODOs, template slots. */
const PLACEHOLDER_RES: RegExp[] = [
  /\[\s*(Reviewer|समीक्षक|సమీక్షకులు)\s*:(?!\s*check\b)[^\]]*\]?/i,
  /\bTODO\b/, /\bTBD\b/, /\bFIXME\b/, /lorem ipsum/i, /\{\{[^}]*\}\}/, /\bXXX+\b/,
  /<\s*(topic|name|insert[^>]*|placeholder|your[^>]*|student[^>]*)\s*>/i,
  /\[\s*(insert|your|fill|add|write|student name|name)\b[^\]]*\]/i,
];
/** How many leftover placeholders a value (any JSON) contains. A "[Reviewer: check …]" flag is NOT a placeholder (it is the cite-or-flag marker). */
export function leftoverPlaceholders(value: unknown): number {
  const s = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  let n = 0;
  for (const re of PLACEHOLDER_RES) { const m = s.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')); if (m) n += m.length; }
  return n;
}
export const REVIEWER_FLAG = '[Reviewer: check';
export const hasReviewerFlag = (s: string | undefined): boolean => typeof s === 'string' && s.includes(REVIEWER_FLAG);

/** American idioms / words that do not belong in an Indian classroom (error). */
const AMERICAN: RegExp[] = [
  /\b(awesome|dude|guys|y'?all|buddy|ballpark|touchdown|home\s?run|hit\s+it\s+out\s+of\s+the\s+park|touch\s+base|piece\s+of\s+cake|zip\s?code|recess|soccer|baseball|thanksgiving|halloween|trick[\s-]or[\s-]treat|candy|cookies?|diaper|sidewalk|elevator|garbage\s+can|gas\s+station|freshman|sophomore)\b/i,
  /\$\s?\d|\b(dollars?|cents?|bucks?)\b/i,
];
export function americanIn(text: string): string | null {
  for (const re of AMERICAN) { const m = re.exec(text); if (m) return m[0]; }
  return null;
}
export const usesMathSingular = (text: string): boolean => /\bmath\b/i.test(text);

/** Safety check of a list of texts for a grade. Returns the first problem as a readable string, or null. */
export function unsafeText(texts: (string | undefined | null)[], grade?: number): string | null {
  for (const t of texts) {
    if (!t) continue;
    const r = safetyCheck(t, grade);
    if (!r.ok) return r.reason ?? 'unsafe';
  }
  return null;
}

// ───────────────────────── questions ─────────────────────────
const QTYPES = new Set(['mcq', 'numeric', 'short', 'steps', 'long']);
/** Reads one model-made check question into a Question (or null when it is unusable). */
export function readQuestion(raw: unknown, id: string): Question | null {
  if (!isObj(raw)) return null;
  const type = QTYPES.has(raw.type) ? raw.type : Array.isArray(raw.options) ? 'mcq' : 'short';
  const text = clean(raw.text ?? raw.question);
  if (!text) return null;
  const q: Question = { id, type, text, marks: Number(raw.marks) > 0 ? Number(raw.marks) : 1 };
  if (type === 'mcq') {
    q.options = asArr(raw.options).map(clean).filter(Boolean);
    let ans = clean(raw.answer);
    // the model sometimes answers with the option letter or index
    const letter = /^\(?([A-Da-d])[).]?$/.exec(ans);
    if (letter && q.options[letter[1].toUpperCase().charCodeAt(0) - 65]) ans = q.options[letter[1].toUpperCase().charCodeAt(0) - 65];
    else if (/^\d+$/.test(ans) && !q.options.includes(ans) && q.options[Number(ans)]) ans = q.options[Number(ans)];
    q.answer = ans;
  } else if (raw.answer !== undefined && raw.answer !== null) q.answer = clean(raw.answer);
  if (Array.isArray(raw.rubric)) q.rubric = raw.rubric.filter(isObj).map((r: any) => ({ step: clean(r.step), marks: Number(r.marks) > 0 ? Number(r.marks) : 1, ...(clean(r.expect) ? { expect: clean(r.expect) } : {}) }));
  if (clean(raw.hint)) q.hint = clean(raw.hint);
  if (clean(raw.explain)) q.explain = clean(raw.explain);
  if (clean(raw.skill)) q.skill = clean(raw.skill);
  return q;
}

/** Problems with a check question (empty list = fine). */
export function questionProblems(q: Question | undefined, where: string): string[] {
  if (!q || !isObj(q)) return [`${where}: the question is missing.`];
  const out: string[] = [];
  if (!clean(q.text)) out.push(`${where}: the question has no text.`);
  const ans = clean(q.answer);
  if (q.type === 'mcq') {
    const opts = (q.options ?? []).map(clean);
    if (opts.length < 3) out.push(`${where}: a multiple-choice check needs at least 3 options.`);
    if (!ans) out.push(`${where}: the answer is missing.`);
    else if (!opts.includes(ans)) out.push(`${where}: the answer "${ans}" is not one of the options.`);
    if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) out.push(`${where}: two options are the same.`);
  } else if (q.type === 'numeric') {
    if (!ans) out.push(`${where}: the answer is missing.`);
    else if (!ans.split('|').every((a) => /^\s*[-−]?₹?\s*(\d[\d,]*(\.\d+)?|\.\d+)(\s*\/\s*\d+)?/.test(a))) out.push(`${where}: the numeric answer "${ans}" is not a number.`);
  } else if (q.type === 'short' || q.type === 'steps') {
    if (!ans && !(q.rubric ?? []).length) out.push(`${where}: the accepted answer is missing.`);
  }
  if (leftoverPlaceholders([q.text, q.options, q.answer, q.hint, q.explain])) out.push(`${where}: placeholder text is left in the question.`);
  return out;
}
