// Rule-based grader ("local-rules-v1"). Works with no vendor keys. Objective, short and step-by-step maths answers
// are marked here; long answers get provisional marks and are ALWAYS sent to the teacher to verify.
import type { GradeResult, Question, QuestionResult } from '../types.ts';
import {
  cleanLine, compact, equivalentEquations, equivalentExpr, hasVar, isLiteral, isSolvedForm, linear, near,
  parseLine, parseNumber, questionVariables, solveLinear, subValues, termCount, unitOf, valueOf, variablesOf,
  type Equation, type Expr,
} from './mathsteps.ts';

export const GRADER = 'local-rules-v1';
export interface StepsAnswer { final: string; steps: string[] }
export type OcrLine = string;

export const ERROR_PATTERNS = {
  sign: 'sign error when moving a term across =',
  carry: 'forgets to carry over',
  divide: 'divided only one side',
  slip: 'arithmetic slip',
  fraction: 'fraction: added denominators',
  unit: 'unit missing',
  spelling: 'spelling',
} as const;

// ───────────────────────── helpers ─────────────────────────
const round2 = (n: number) => Math.round(n * 100) / 100;
function isBlank(a: unknown): boolean {
  if (a === null || a === undefined) return true;
  if (typeof a === 'string') return a.trim() === '';
  if (Array.isArray(a)) return !a.some((x) => !isBlank(x));
  if (typeof a === 'object') { const o = a as any; return isBlank(o.final) && !(Array.isArray(o.steps) && o.steps.some((s: unknown) => !isBlank(s))) && isBlank(o.text); }
  return false;
}
function asText(a: unknown): string {
  if (typeof a === 'string') return a;
  if (typeof a === 'number') return String(a);
  if (a && typeof a === 'object') { const o = a as any; if (typeof o.text === 'string') return o.text; if (typeof o.final === 'string' || typeof o.final === 'number') return String(o.final); }
  return '';
}
const wrongMsg = (q: Question) => 'Not quite yet.' + (q.hint ? ` Hint: ${q.hint}` : ' Look at the method again and try the practice question.');
const rightMsg = (q: Question) => 'Correct.' + (q.explain ? ` ${q.explain}` : '');

/** OCR'd handwriting lines → { final, steps }. The last line with "=" carries the final answer. */
export function answersFromOcr(lines: OcrLine[]): StepsAnswer {
  const steps = (lines ?? []).map((l) => String(l ?? '').trim()).filter(Boolean);
  let final = '';
  for (let i = steps.length - 1; i >= 0; i--) {
    if (!steps[i].includes('=')) continue;
    const parts = steps[i].split('=');
    const lhs = cleanLine(parts[0]).replace(/\s+/g, '');
    const last = parts[parts.length - 1].replace(/[\s.,;]+$/g, '').trim();
    final = /^[a-z]$/.test(lhs) ? `${lhs} = ${last}` : last;
    break;
  }
  if (!final && steps.length) final = steps[steps.length - 1].replace(/[\s.,;]+$/g, '');
  return { final, steps };
}
export function toStepsAnswer(answer: unknown): StepsAnswer {
  if (typeof answer === 'string' || typeof answer === 'number') {
    const s = String(answer);
    if (s.includes('\n')) return answersFromOcr(s.split('\n'));
    return { final: s.trim(), steps: [] };
  }
  if (Array.isArray(answer)) return answersFromOcr(answer.map(String));
  if (answer && typeof answer === 'object') {
    const o = answer as any;
    const steps = Array.isArray(o.steps) ? o.steps.map((s: unknown) => String(s ?? '')).filter((s: string) => s.trim()) : typeof o.steps === 'string' ? o.steps.split('\n').filter((s: string) => s.trim()) : [];
    const final = o.final === undefined || o.final === null ? '' : String(o.final).trim();
    return { final: final || answersFromOcr(steps).final, steps };
  }
  return { final: '', steps: [] };
}

// ───────────────────────── mcq ─────────────────────────
const normOpt = (s: unknown) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.]+$/, '');
function optionIndex(options: string[], raw: unknown): number {
  const a = normOpt(raw);
  const opts = options.map(normOpt);
  let i = opts.indexOf(a);
  if (i >= 0) return i;
  const tight = (s: string) => s.replace(/\s+/g, '');
  i = opts.map(tight).indexOf(tight(a));
  if (i >= 0) return i;
  let m = /^(?:option\s*)?\(?([a-h])\)?[.):]?$/.exec(a);
  if (m) { const k = m[1].charCodeAt(0) - 97; return k < options.length ? k : -1; }
  m = /^\(?([a-h])[.):]\)?\s*(.+)$/.exec(a);
  if (m) { const k = opts.indexOf(m[2].trim()); if (k >= 0) return k; const l = m[1].charCodeAt(0) - 97; return l < options.length ? l : -1; }
  return -1;
}
function gradeMcq(q: Question, answer: unknown): QuestionResult {
  const options = q.options ?? [];
  const chosen = optionIndex(options, asText(answer));
  const key = optionIndex(options, q.answer);
  const correct = chosen >= 0 && chosen === key;
  return { id: q.id, marks: correct ? q.marks : 0, max: q.marks, correct, feedback: correct ? rightMsg(q) : wrongMsg(q) };
}

// ───────────────────────── numeric ─────────────────────────
function decimalsIn(text: string): number { const m = /(\d+)\.(\d+)\s*[a-z%°²³]*\s*$/i.exec(text.trim()); return m ? m[2].length : 0; }
function numbersMatch(studentText: string, student: number, expected: number): boolean {
  if (near(student, expected, 1e-6)) return true;
  const d = decimalsIn(studentText);
  if (d >= 2 && Math.abs(student - expected) <= 0.5 * Math.pow(10, -d) + 1e-12) return true; // 2/3 written as 0.67
  return false;
}
function numericMatch(studentText: string, expectedAlts: string): boolean {
  const s = parseNumber(studentText);
  if (s === null) return false;
  for (const alt of expectedAlts.split('|')) {
    const e = parseNumber(alt);
    if (e === null) continue;
    if (numbersMatch(studentText, s, e)) return true;
    const sp = /%/.test(studentText), ep = /%/.test(alt);
    if (sp && !ep && numbersMatch(studentText, s * 100, e)) return true; // "70%" for 70
    if (!sp && ep && numbersMatch(studentText, s / 100, e)) return true;
  }
  return false;
}
function gradeNumeric(q: Question, answer: unknown): QuestionResult {
  const text = asText(answer);
  const correct = numericMatch(text, q.answer ?? '');
  const res: QuestionResult = { id: q.id, marks: correct ? q.marks : 0, max: q.marks, correct, feedback: correct ? rightMsg(q) : wrongMsg(q) };
  if (correct) {
    if ((q.answer ?? '').split('|').some((a) => unitOf(a)) && !unitOf(text) && !/[₹%]|rs/i.test(text)) { res.errorPattern = ERROR_PATTERNS.unit; res.feedback += ' Remember to write the unit.'; }
  } else {
    const v = parseNumber(text);
    const p = v === null ? undefined : arithmeticPattern([q.text], [v], parseNumber((q.answer ?? '').split('|')[0]));
    if (p) { res.errorPattern = p; res.feedback = `${patternAdvice(p)} ${res.feedback}`; }
  }
  return res;
}

// ───────────────────────── short ─────────────────────────
const normText = (s: string) => s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}\s./-]/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^(the|a|an)\s+/, '').replace(/[.]+$/, '');
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length; if (!m || !n) return m + n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
function wordsClose(sw: string[], ew: string[]): 'exact' | 'spelling' | null {
  if (sw.length !== ew.length) return null;
  let fuzzy = false;
  for (let i = 0; i < sw.length; i++) {
    if (sw[i] === ew[i]) continue;
    if (sw[i].length >= 5 && ew[i].length >= 5 && !/\d/.test(sw[i] + ew[i]) && editDistance(sw[i], ew[i]) <= 1) { fuzzy = true; continue; }
    return null;
  }
  return fuzzy ? 'spelling' : 'exact';
}
function gradeShort(q: Question, answer: unknown): QuestionResult {
  const s = normText(asText(answer));
  const alts = (q.answer ?? '').split('|').map(normText).filter(Boolean);
  let hit: 'exact' | 'spelling' | null = null;
  for (const e of alts) {
    if (s === e) { hit = 'exact'; break; }
    const sn = parseNumber(s), en = parseNumber(e);
    if (sn !== null && en !== null && /^[\d\s./-]+$/.test(e) && near(sn, en, 1e-6)) { hit = 'exact'; break; }
  }
  if (!hit) {
    const sw = s.split(' ');
    for (const e of alts) {
      const ew = e.split(' ');
      let r = wordsClose(sw, ew);
      // "it is photosynthesis" → contains the accepted answer as a phrase (short answers only, no negation)
      if (!r && sw.length > ew.length && sw.length <= ew.length + 5 && !sw.some((w) => ['not', 'no', 'never', 'except', 'nor'].includes(w))) {
        for (let i = 0; i + ew.length <= sw.length && !r; i++) r = wordsClose(sw.slice(i, i + ew.length), ew);
      }
      if (r === 'exact') { hit = 'exact'; break; }
      if (r === 'spelling') hit = 'spelling';
    }
  }
  const correct = hit !== null;
  const res: QuestionResult = { id: q.id, marks: correct ? q.marks : 0, max: q.marks, correct, feedback: correct ? rightMsg(q) : wrongMsg(q) };
  if (hit === 'spelling') { res.errorPattern = ERROR_PATTERNS.spelling; res.feedback = `Right idea — check the spelling: "${alts[0]}".` + (q.explain ? ` ${q.explain}` : ''); }
  return res;
}

// ───────────────────────── long (provisional; teacher verifies) ─────────────────────────
const STOP = new Set('the a an and or of to in on for with is are was were be by as at it this that from which into their its can has have will than then also such these those not how why what when where who but all any one two get got use our you she him her his out own too very'.split(' '));
const stemLite = (w: string) => w.replace(/(ing|ed|es|s|ly)$/i, '');
function keywordsOf(text: string): string[] { return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w)).map(stemLite); }
function gradeLong(q: Question, answer: unknown): QuestionResult {
  const text = asText(answer);
  const have = new Set(keywordsOf(text).concat(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).map(stemLite)));
  const rubric = q.rubric ?? [];
  const steps: NonNullable<QuestionResult['steps']> = [];
  let got = 0, total = 0;
  for (const r of rubric) {
    total += r.marks;
    const groups = r.expect ? r.expect.split(/[|,;]/).map((g) => keywordsOf(g)).filter((g) => g.length) : keywordsOf(r.step).map((k) => [k]);
    const hits = groups.filter((g) => g.every((k) => have.has(k))).length;
    const need = r.expect ? 1 : Math.max(1, Math.ceil(groups.length / 2));
    const ok = groups.length > 0 && hits >= need;
    if (ok) got += r.marks;
    steps.push({ step: r.step, ok, marks: ok ? r.marks : 0, note: ok ? 'Key idea found (provisional).' : 'Key idea not found (provisional).' });
  }
  const marks = total > 0 ? round2((got * q.marks) / total) : 0;
  return {
    id: q.id, marks, max: q.marks, correct: total > 0 && marks >= q.marks - 1e-9,
    feedback: total > 0 ? `Provisional marks: ${marks} out of ${q.marks}. Your teacher will read this answer and confirm the marks.` : 'Your teacher will read this answer and give the marks.',
    steps: steps.length ? steps : undefined, needsReview: true,
  };
}

// ───────────────────────── steps (maths working) ─────────────────────────
interface Unit { line: number; text: string; lit?: string; kind: 'eq' | 'val' | 'expr'; eq?: Equation; expr?: Expr; value: number | null; slip?: boolean; contradicted?: boolean; restated?: boolean; answerOnly?: boolean; lits: number[] }
interface Target { kind: 'eq' | 'val' | 'expr' | 'none'; eq?: Equation; expr?: Expr; value: number | null }

function toTarget(expect: string | undefined, vars: string[]): Target {
  if (!expect) return { kind: 'none', value: null };
  const p = parseLine(expect, vars);
  if (!p) return { kind: 'none', value: null };
  const withVar = p.parts.some(hasVar);
  if (withVar && p.parts.length >= 2) {
    const eq = { l: p.parts[0], r: p.parts[p.parts.length - 1] };
    return { kind: 'eq', eq, value: vars.length === 1 ? solveLinear(eq, vars[0]) : null };
  }
  if (withVar) return { kind: 'expr', expr: p.parts[0], value: null };
  return { kind: 'val', value: valueOf(p.parts[p.parts.length - 1]), expr: p.parts[0] };
}
function unitMatches(u: Unit, t: Target): boolean {
  if (t.kind === 'none') return false;
  if (u.kind === 'eq' && t.kind === 'eq') return equivalentEquations(u.eq!, t.eq!);
  if (u.kind === 'expr' && t.kind === 'expr') return equivalentExpr(u.expr!, t.expr!);
  if (t.kind === 'val' && t.value !== null && u.value !== null && (u.kind === 'val' || u.kind === 'eq')) {
    // "12 + 15 + 18 + 23 = 58": the sum was set up but worked out wrongly — it does not show the expected number 68
    if (u.contradicted && t.expr && isLiteral(t.expr)) return false;
    return near(u.value, t.value, 1e-6);
  }
  // "180 − 110 = 70" for the expected line "x = 70": the value was found by arithmetic instead of by an equation
  if (t.kind === 'eq' && t.value !== null && isSolvedForm(t.eq!) && u.kind === 'val' && u.value !== null && !u.contradicted) return near(u.value, t.value, 1e-6);
  return false;
}
function questionChunks(q: Question, vars: string[]): string[] {
  return q.text.split(/[:;?]|,(?!\d)|\.\s|\n/).map((c) => compact(c, vars)).filter((c) => c.length >= 3);
}
function gcd(a: number, b: number): number { a = Math.abs(a); b = Math.abs(b); while (b) { [a, b] = [b, a % b]; } return a; }
function finalMatches(finalText: string, answer: string, vars: string[], simplest = false): boolean {
  const pf = parseLine(finalText, vars);
  if (!pf) return false;
  if (simplest) {
    let e = pf.parts[pf.parts.length - 1]; if (e.k === 'neg') e = e.a;
    if (e.k === 'bin' && e.op === '/' && e.a.k === 'num' && e.b.k === 'num' && Number.isInteger(e.a.v) && Number.isInteger(e.b.v) && gcd(e.a.v, e.b.v) > 1) return false;
  }
  const pct = /%/.test(finalText);
  for (const alt of answer.split('|')) {
    const pa = parseLine(alt, vars);
    if (!pa) continue;
    const aEq = pa.parts.length >= 2 && pa.parts.some(hasVar) ? { l: pa.parts[0], r: pa.parts[pa.parts.length - 1] } : null;
    const sEq = pf.parts.length >= 2 && pf.parts.some(hasVar) ? { l: pf.parts[0], r: pf.parts[pf.parts.length - 1] } : null;
    const aVal = aEq ? (vars.length === 1 ? solveLinear(aEq, vars[0]) : null) : valueOf(pa.parts[pa.parts.length - 1]);
    if (sEq) {
      if (!isSolvedForm(sEq)) continue; // "2x = 8" is not a final answer
      if (aEq && equivalentEquations(sEq, aEq)) return true;
      const sv = vars.length === 1 ? solveLinear(sEq, vars[0]) : null;
      if (sv !== null && aVal !== null && numbersMatch(finalText, sv, aVal)) return true;
    } else if (hasVar(pf.parts[pf.parts.length - 1])) {
      // an expression answer ("5x + 4"): same expression, and written at least as simply as the key
      const se = pf.parts[pf.parts.length - 1], ae = pa.parts[pa.parts.length - 1];
      if (!aEq && hasVar(ae) && equivalentExpr(se, ae) && termCount(se) <= termCount(ae)) return true;
    } else {
      const sv = valueOf(pf.parts[pf.parts.length - 1]);
      if (sv !== null && aVal !== null && numbersMatch(finalText, sv, aVal)) return true;
      if (sv !== null && aVal !== null && pct && !/%/.test(alt) && numbersMatch(finalText, sv * 100, aVal)) return true; // "70%" for 70
    }
  }
  return false;
}

function noCarryAdd(a: string, b: string): number | null {
  const [ai, af = ''] = a.split('.'), [bi, bf = ''] = b.split('.');
  const fl = Math.max(af.length, bf.length), il = Math.max(ai.length, bi.length);
  const A = ai.padStart(il, '0') + af.padEnd(fl, '0'), B = bi.padStart(il, '0') + bf.padEnd(fl, '0');
  let out = '', carried = false;
  for (let i = 0; i < A.length; i++) { const s = Number(A[i]) + Number(B[i]); if (s > 9) carried = true; out += String(s % 10); }
  if (!carried) return null;
  return Number(out) / Math.pow(10, fl);
}
function noCarryMul(a: string, d: string): number | null {
  let out = '', carried = false;
  for (const c of a) { const p = Number(c) * Number(d); if (p > 9) carried = true; out += String(p % 10); }
  return carried ? Number(out) : null;
}
/** Patterns visible from the numbers alone: adding denominators, forgetting to carry. */
function arithmeticPattern(sources: string[], studentValues: number[], correct: number | null): string | undefined {
  const vals = studentValues.filter((v) => Number.isFinite(v) && (correct === null || !near(v, correct, 1e-6)));
  if (!vals.length) return undefined;
  const texts = sources.map((s) => cleanLine(s));
  for (const t of texts) {
    const re = /(\d+)\s*\/\s*(\d+)\)?\s*([+-])\s*\(?(\d+)\s*\/\s*(\d+)/g; let m: RegExpExecArray | null;
    while ((m = re.exec(t))) {
      const a = +m[1], b = +m[2], c = +m[4], d = +m[5]; const sg = m[3] === '+' ? 1 : -1;
      const den = b + sg * d; if (b === d || den === 0) continue;
      const cand = (a + sg * c) / den;
      if (vals.some((v) => near(v, cand, 1e-6))) return ERROR_PATTERNS.fraction;
    }
  }
  for (const t of texts) {
    const re = /(?<![\d./^])(\d+(?:\.\d+)?)\s*\+\s*(\d+(?:\.\d+)?)(?![\d./^])/g; let m: RegExpExecArray | null;
    while ((m = re.exec(t))) { const c = noCarryAdd(m[1], m[2]); if (c !== null && vals.some((v) => near(v, c, 1e-9))) return ERROR_PATTERNS.carry; }
    const rm = /(?<![\d./^])(\d{2,})\s*\*\s*(\d)(?![\d./^])|(?<![\d./^])(\d)\s*\*\s*(\d{2,})(?![\d./^])/g;
    while ((m = rm.exec(t))) { const c = m[1] ? noCarryMul(m[1], m[2]) : noCarryMul(m[4], m[3]); if (c !== null && vals.some((v) => near(v, c, 1e-9))) return ERROR_PATTERNS.carry; }
  }
  return undefined;
}
/** Patterns in a linear equation: a term moved across "=" without changing its sign; only one side divided. */
function equationPattern(refs: Equation[], v: string, studentSol: number | null): string | undefined {
  if (studentSol === null) return undefined;
  const forms = refs.map((r) => ({ L: linear(r.l, v), R: linear(r.r, v) })).filter((f) => f.L && f.R).map((f) => ({ A: f.L!.a, B: f.L!.b, C: f.R!.a, D: f.R!.b }));
  const hit = (c: number, correct: number) => Number.isFinite(c) && near(c, studentSol, 1e-6) && !near(c, correct, 1e-6);
  for (const f of forms) {
    const k = f.A - f.C; if (Math.abs(k) < 1e-12) continue;
    const correct = (f.D - f.B) / k;
    if (near(studentSol, correct, 1e-6)) return undefined;
    if (Math.abs(f.B) < 1e-12 && Math.abs(f.C) < 1e-12 && !near(f.A, 1) && hit(f.D, correct)) return ERROR_PATTERNS.divide;
    if (Math.abs(f.D) < 1e-12 && Math.abs(f.A) < 1e-12 && !near(f.C, 1) && hit(f.B, correct)) return ERROR_PATTERNS.divide;
  }
  for (const f of forms) {
    const k = f.A - f.C; if (Math.abs(k) < 1e-12) continue;
    const correct = (f.D - f.B) / k;
    const cands: number[] = [];
    if (Math.abs(f.B) > 1e-12) cands.push((f.D + f.B) / k);
    if (Math.abs(f.C) > 1e-12 && Math.abs(f.A + f.C) > 1e-12) { cands.push((f.D - f.B) / (f.A + f.C)); if (Math.abs(f.B) > 1e-12) cands.push((f.D + f.B) / (f.A + f.C)); }
    if (Math.abs(f.B) < 1e-12 && Math.abs(f.C) < 1e-12 && Math.abs(f.D) > 1e-12) cands.push(-correct);
    if (cands.some((c) => hit(c, correct))) return ERROR_PATTERNS.sign;
  }
  return undefined;
}
function patternAdvice(p: string): string {
  switch (p) {
    case ERROR_PATTERNS.sign: return 'When a term moves to the other side of =, its sign changes.';
    case ERROR_PATTERNS.divide: return 'Whatever you do to one side of the equation, do the same to the other side.';
    case ERROR_PATTERNS.carry: return 'Check the carry-over when a column adds up to 10 or more.';
    case ERROR_PATTERNS.fraction: return 'To add or subtract fractions, make the denominators the same first — do not add the denominators.';
    case ERROR_PATTERNS.unit: return 'Remember to write the unit.';
    case ERROR_PATTERNS.slip: return 'The method is right — re-check the calculation.';
    default: return '';
  }
}

function gradeSteps(q: Question, answer: unknown): QuestionResult {
  const ans = toStepsAnswer(answer);
  const rubric = q.rubric ?? [];
  const answerKey = q.answer ?? rubric[rubric.length - 1]?.expect ?? '';
  const vars = [...new Set(rubric.flatMap((r) => (r.expect ? variablesOf(r.expect) : [])).concat(variablesOf(answerKey), questionVariables(q.text)))];
  const simplest = /simplest form|lowest terms/i.test(q.text);
  const finalOk = !!ans.final && !!answerKey && finalMatches(ans.final, answerKey, vars, simplest);
  const unitMissing = finalOk && answerKey.split('|').some((a) => unitOf(a)) && !unitOf(ans.final);

  if (!rubric.length) {
    const res: QuestionResult = { id: q.id, marks: finalOk ? q.marks : 0, max: q.marks, correct: finalOk, feedback: finalOk ? rightMsg(q) : wrongMsg(q) };
    if (unitMissing) { res.errorPattern = ERROR_PATTERNS.unit; res.feedback += ' Remember to write the unit.'; }
    return res;
  }

  const targets = rubric.map((r) => toTarget(r.expect, vars));
  const finalTarget = toTarget(answerKey.split('|')[0], vars);
  const last = rubric.length - 1;
  const chunks = questionChunks(q, vars);

  // 1. read the student's lines
  const units: Unit[] = []; let unreadable = 0;
  ans.steps.forEach((raw, line) => {
    const p = parseLine(raw, vars);
    const hasPct = /%|per\s?cent/i.test(raw);
    const differs = (a: number, b: number) => !near(a, b, 1e-6) && !(hasPct && (near(a * 100, b, 1e-6) || near(a, b * 100, 1e-6)));
    if (!p) { unreadable++; return; }
    const mk = (kind: Unit['kind'], text: string, extra: Partial<Unit>): Unit => ({ line, text, kind, value: null, lits: [], ...extra });
    if (p.parts.some(hasVar)) {
      if (p.parts.length === 1) { units.push(mk('expr', p.texts[0], { expr: p.parts[0] })); return; }
      const pairs: [number, number][] = [];
      if (hasVar(p.parts[0])) for (let i = 1; i < p.parts.length; i++) pairs.push([0, i]);
      else for (let i = 0; i + 1 < p.parts.length; i++) pairs.push([i, i + 1]);
      for (const [a, b] of pairs) {
        if (!hasVar(p.parts[a]) && !hasVar(p.parts[b])) {
          const va = valueOf(p.parts[a]), vb = valueOf(p.parts[b]);
          units.push(mk('val', p.texts[b], { expr: p.parts[b], value: vb, slip: va !== null && vb !== null && differs(va, vb), lits: subValues(p.parts[b]) }));
          continue;
        }
        const eq = { l: p.parts[a], r: p.parts[b] };
        units.push(mk('eq', `${p.texts[a]}=${p.texts[b]}`, { eq, value: vars.length === 1 ? solveLinear(eq, vars[0]) : null, lits: subValues(eq.l).concat(subValues(eq.r)), lit: hasVar(eq.l) ? p.texts[b] : p.texts[a] }));
      }
    } else {
      p.parts.forEach((e, i) => {
        const v = valueOf(e); const prev = i > 0 ? valueOf(p.parts[i - 1]) : null;
        units.push(mk('val', p.texts[i], { expr: e, value: v, slip: i > 0 && v !== null && prev !== null && differs(prev, v), lits: subValues(e) }));
      });
    }
  });

  // an expression whose own stated result (the next part of the same line) is wrong
  for (let i = 0; i + 1 < units.length; i++) if (units[i + 1].line === units[i].line && units[i + 1].slip && units[i].kind === 'val') units[i].contradicted = true;

  const pFinal = parseLine(ans.final, vars);
  const finalLit = pFinal ? pFinal.texts[pFinal.texts.length - 1] : '';
  // 2. classify: copied from the question / just the answer / real working
  for (const u of units) {
    const hasOp = u.kind === 'eq' || /[+\-*/^]/.test(u.text.replace(/^-/, ''));
    if (hasOp && !(u.expr && isLiteral(u.expr)) && chunks.some((c) => c.includes(u.text))) u.restated = true;
    const bare = u.kind === 'eq' ? isSolvedForm(u.eq!) && isLiteral(hasVar(u.eq!.l) ? u.eq!.r : u.eq!.l) : u.kind === 'val' ? !!u.expr && isLiteral(u.expr) : false;
    if (bare && finalOk && (unitMatches(u, finalTarget) || unitMatches(u, targets[last])) && ((u.lit ?? u.text) === finalLit || u === units[units.length - 1])) u.answerOnly = true;
  }
  const working = units.filter((u) => !u.restated && !u.answerOnly);
  const allTargets = targets.concat([finalTarget]);
  const isCorrect = (u: Unit) => allTargets.some((t) => unitMatches(u, t));
  const hasEqTargets = allTargets.some((t) => t.kind === 'eq');
  const wrong = working.filter((u) => !isCorrect(u) && ((u.kind === 'eq' && hasEqTargets) || (u.kind === 'val' && u.slip)));
  const correctWorking = working.filter(isCorrect);

  // 3. match the non-final rubric steps to distinct working lines, in order (weighted alignment)
  const n = last, m = working.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
    if (unitMatches(working[j - 1], targets[i - 1])) dp[i][j] = Math.max(dp[i][j], dp[i - 1][j - 1] + rubric[i - 1].marks + 1e-6);
  }
  const matched: (Unit | null)[] = new Array(n).fill(null);
  for (let i = n, j = m; i > 0 && j > 0;) {
    if (unitMatches(working[j - 1], targets[i - 1]) && Math.abs(dp[i][j] - (dp[i - 1][j - 1] + rubric[i - 1].marks + 1e-6)) < 1e-9) { matched[i - 1] = working[j - 1]; i--; j--; }
    else if (dp[i][j] === dp[i - 1][j]) i--; else j--;
  }

  // follow-through: first step wrong, but every later line is worked correctly from the student's own equation
  let followThrough = -1;
  if (vars.length === 1 && n >= 2 && !finalOk && matched.every((u) => !u)) {
    const eqs = working.filter((u) => u.kind === 'eq');
    if (eqs.length >= 2 && !isCorrect(eqs[0]) && eqs.slice(1).every((u) => equivalentEquations(u.eq!, eqs[0].eq!)) && isSolvedForm(eqs[eqs.length - 1].eq!)) followThrough = n - 1;
  }

  // 4. award
  const cleanRun = finalOk && wrong.length === 0;
  const steps: NonNullable<QuestionResult['steps']> = [];
  let got = 0, total = 0, unverified = false;
  rubric.forEach((r, i) => {
    total += r.marks;
    let ok = false, note: string | undefined;
    if (i === last) {
      ok = finalOk; note = ok ? undefined : ans.final ? 'The final answer is not correct.' : 'No final answer found.';
    } else if (matched[i]) {
      ok = true; note = `Seen on line ${matched[i]!.line + 1}.`;
    } else if (i === followThrough) {
      ok = true; note = 'Method mark: the later steps follow correctly from your own first line.';
    } else if (cleanRun && correctWorking.length >= 1) {
      ok = true; note = 'Not written out, but your working shows it.';
    } else if (targets[i].kind === 'val' && targets[i].value !== null && working.some((u) => u.kind === 'val' && !u.slip && isCorrect(u) && u.lits.some((l) => near(l, targets[i].value!, 1e-9)))) {
      ok = true; note = 'Used correctly in a later line.';
    } else if (targets[i].kind === 'none') {
      unverified = true; note = 'Could not be checked automatically — your teacher will look at this step.';
    } else if (finalOk && !working.length) {
      note = 'Show your working for this step.';
    } else {
      note = 'This step was not found in your working.';
    }
    if (ok) got += r.marks;
    steps.push({ step: r.step, ok, marks: ok ? r.marks : 0, ...(note ? { note } : {}) });
  });
  const marks = total > 0 ? round2((got * q.marks) / total) : finalOk ? q.marks : 0;
  const full = marks >= q.marks - 1e-9;

  // 5. error pattern + feedback
  let pattern: string | undefined;
  const firstWrong = wrong[0];
  const studentFinalValue = (() => { const p = parseLine(ans.final, vars); if (!p) return null; if (p.parts.length >= 2 && p.parts.some(hasVar) && vars.length === 1) return solveLinear({ l: p.parts[0], r: p.parts[p.parts.length - 1] }, vars[0]); return valueOf(p.parts[p.parts.length - 1]); })();
  if (!full || firstWrong) {
    const sources = [q.text, ...rubric.map((r) => r.expect ?? ''), ...units.map((u) => u.text)];
    const vals = [studentFinalValue, ...wrong.map((u) => u.value)].filter((v): v is number => v !== null);
    pattern = arithmeticPattern(sources, vals, finalTarget.value);
    if (!pattern && vars.length === 1) {
      const refs: Equation[] = [];
      for (const c of q.text.split(/[:;?]|,(?!\d)|\.\s|\n/)) { const p = parseLine(c, vars); if (p && p.parts.length >= 2 && p.parts.some(hasVar)) refs.push({ l: p.parts[0], r: p.parts[p.parts.length - 1] }); }
      for (const t of targets) if (t.kind === 'eq') refs.push(t.eq!);
      for (const u of correctWorking) if (u.kind === 'eq') refs.push(u.eq!);
      const sol = firstWrong && firstWrong.kind === 'eq' ? firstWrong.value : studentFinalValue;
      pattern = equationPattern(refs, vars[0], sol) ?? (sol !== studentFinalValue ? equationPattern(refs, vars[0], studentFinalValue) : undefined);
    }
    if (!pattern && (wrong.some((u) => u.slip) || (!finalOk && correctWorking.length >= 1) || (firstWrong && firstWrong.kind === 'eq' && sameCoefficient(firstWrong, targets, vars)))) pattern = ERROR_PATTERNS.slip;
  }
  if (!pattern && unitMissing) pattern = ERROR_PATTERNS.unit;

  let feedback: string;
  if (full && !firstWrong) feedback = 'All steps are correct. Well done!' + (unitMissing ? ' Remember to write the unit.' : '');
  else if (finalOk && !working.length) feedback = 'Your final answer is correct. Show your working to get full marks.';
  else if (firstWrong) feedback = `Check line ${firstWrong.line + 1}: "${ans.steps[firstWrong.line]?.trim() ?? firstWrong.text}". ${pattern ? patternAdvice(pattern) : 'This line does not follow from the one before it.'}` + (correctWorking.length ? ' The correct steps have been given their marks.' : '');
  else if (!ans.final && !ans.steps.length) feedback = 'Not answered.';
  else feedback = (pattern ? patternAdvice(pattern) + ' ' : '') + (finalOk ? 'Some steps are missing from your working.' : wrongMsg(q));
  const res: QuestionResult = { id: q.id, marks, max: q.marks, correct: full, feedback, steps };
  if (pattern) res.errorPattern = pattern;
  if (unverified || (unreadable > 0 && !full)) { res.needsReview = true; if (unreadable > 0 && !full) res.feedback += ' Some lines could not be read — your teacher will check the working.'; }
  return res;
}
function sameCoefficient(u: Unit, targets: Target[], vars: string[]): boolean {
  if (vars.length !== 1 || !u.eq) return false;
  const L = linear(u.eq.l, vars[0]), R = linear(u.eq.r, vars[0]); if (!L || !R) return false;
  const a = L.a - R.a;
  return targets.some((t) => { if (t.kind !== 'eq') return false; const tl = linear(t.eq!.l, vars[0]), tr = linear(t.eq!.r, vars[0]); return !!tl && !!tr && (near(tl.a - tr.a, a) || near(tl.a - tr.a, -a)); });
}

// ───────────────────────── public API ─────────────────────────
export function gradeQuestion(q: Question, answer: unknown): QuestionResult {
  if (isBlank(answer)) {
    const r: QuestionResult = { id: q.id, marks: 0, max: q.marks, correct: false, feedback: 'Not answered.' };
    if (q.type === 'long') r.needsReview = true;
    if (q.type === 'steps' && q.rubric?.length) r.steps = q.rubric.map((s) => ({ step: s.step, ok: false, marks: 0 }));
    return r;
  }
  switch (q.type) {
    case 'mcq': return gradeMcq(q, answer);
    case 'numeric': return gradeNumeric(q, answer);
    case 'short': return gradeShort(q, answer);
    case 'steps': return gradeSteps(q, answer);
    case 'long': return gradeLong(q, answer);
    default: return { id: (q as Question).id, marks: 0, max: (q as Question).marks ?? 0, correct: false, feedback: 'This question type cannot be marked automatically.', needsReview: true };
  }
}
export function gradeAll(questions: Question[], answers: Record<string, unknown>): GradeResult {
  const results = (questions ?? []).map((q) => gradeQuestion(q, (answers ?? {})[q.id]));
  return {
    marks: round2(results.reduce((s, r) => s + r.marks, 0)),
    max: round2(results.reduce((s, r) => s + r.max, 0)),
    results,
    needsReview: results.some((r) => r.needsReview === true),
    grader: GRADER,
  };
}
