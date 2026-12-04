// Small, safe maths reader for Class 6–8 working: numbers, one-letter variables, + − × ÷ * / ^, brackets,
// implicit multiplication (2x, 3(x+1)), fractions, decimals, mixed numbers, percentages, units and ₹ stripped.
// No eval(): a tokenizer + recursive-descent parser builds a tree that is evaluated numerically.
// Pure TypeScript — runs in the browser, in tests and in Deno.

export type Expr =
  | { k: 'num'; v: number }
  | { k: 'var'; n: string }
  | { k: 'neg'; a: Expr }
  | { k: 'bin'; op: '+' | '-' | '*' | '/' | '^'; a: Expr; b: Expr };

export interface ParsedLine { parts: Expr[]; texts: string[] }
export interface Equation { l: Expr; r: Expr }

const SUPER: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };
const VULGAR: Record<string, string> = { '½': '(1/2)', '¼': '(1/4)', '¾': '(3/4)', '⅓': '(1/3)', '⅔': '(2/3)', '⅕': '(1/5)', '⅛': '(1/8)' };

/** Normalises a typed / OCR'd line: unicode operators, ₹ and commas, %, "of", mixed numbers, list prefixes, stray dots. */
export function cleanLine(raw: string): string {
  let s = String(raw ?? '');
  s = s.replace(/[⁰¹²³⁴-⁹]+/g, (m) => '^' + m.split('').map((c) => SUPER[c] ?? '').join(''));
  s = s.replace(/[½¼¾⅓⅔⅕⅛]/g, (m) => VULGAR[m] ?? m);
  s = s.toLowerCase();
  s = s.replace(/[×✕✖·⋅∗]/g, '*').replace(/÷/g, '/').replace(/[−–—﹣－]/g, '-').replace(/＝/g, '=').replace(/[［{[]/g, '(').replace(/[］}\]]/g, ')');
  s = s.replace(/₹|\brs\.?(?=\s*\d)|\binr\b|\brupees?\b/g, ' ');
  s = s.replace(/(\d),(?=\d)/g, '$1');
  s = s.replace(/(?<![a-z])(?:kmph|mph)\b/g, ' ');
  s = s.replace(/(?<![a-z])(km|cm|mm|m|kg|g|l|ml|litres?|metres?|meters?|rs|paise)\s*(?:\/|\bper\b)\s*(h|hr|hrs|hour|s|sec|second|min|minute|day|kg|g|l|litre|m|cm|km|unit|piece|dozen)\b/g, ' ');
  s = s.replace(/(\d+(?:\.\d+)?)\s*(?:%|\bper\s?cent\b)/g, '($1/100)');
  s = s.replace(/\bof\b/g, '*');
  s = s.replace(/^\s*(?:step\s*\d+\s*[:.)-]?|ans(?:wer)?\b\s*[:.=-]?|(?:therefore|hence|so|or)\b|∴|⇒|=>|→|->)[\s,]*/g, '');
  s = s.replace(/[∴⇒→]/g, ' ');
  s = s.replace(/(\d+)\s+(\d+)\s*\/\s*(\d+)/g, '($1+$2/$3)');
  s = s.replace(/(\d)\s*:\s*(?=\d)/g, '$1/');
  s = s.replace(/[\s.,;:!?]+$/g, '').trim();
  return s;
}

const NOT_LABEL = new Set('cm mm km kg gm mg ml sq cu rs inr of per cent percent and so or therefore hence then thus ans answer step'.split(' '));
/**
 * Drops a wording label in front of the maths: "Cost of 1 pen = 96 ÷ 8 = 12" → "96 ÷ 8 = 12",
 * "In 1 hour → 150/3 = 50 km" → "150/3 = 50 km", "Profit: 50" → "50". Lines without label words are untouched.
 */
export function stripLabel(raw: string): string {
  let s = String(raw ?? '');
  const hasLabelWord = (t: string) => (t.toLowerCase().match(/[a-z]{2,}/g) ?? []).some((w) => !NOT_LABEL.has(w));
  const arrow = /→|⇒|=>|->/g; let m: RegExpExecArray | null; let cut = -1, len = 0;
  while ((m = arrow.exec(s))) { cut = m.index; len = m[0].length; }
  if (cut > 0 && s.slice(cut + len).trim() && hasLabelWord(s.slice(0, cut)) && !s.slice(0, cut).includes('=')) s = s.slice(cut + len);
  const colon = s.indexOf(':');
  if (colon > 0 && s.slice(colon + 1).trim() && hasLabelWord(s.slice(0, colon)) && !/[\d=]/.test(s.slice(0, colon))) s = s.slice(colon + 1);
  const eq = s.indexOf('=');
  if (eq > 0 && s.slice(eq + 1).trim() && hasLabelWord(s.slice(0, eq)) && !/[+\-−×÷*/^(]/.test(s.slice(0, eq))) s = s.slice(eq + 1);
  return s;
}

type Tok = { t: 'num'; v: number } | { t: 'var'; n: string } | { t: 'op'; o: string };

function tokenize(s: string, vars: Set<string> | null): Tok[] | null {
  const out: Tok[] = [];
  let i = 0;
  const isOperandEnd = () => { const p = out[out.length - 1]; return !!p && (p.t === 'num' || p.t === 'var' || (p.t === 'op' && p.o === ')')); };
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\t' || c === ' ') { i++; continue; }
    if ((c >= '0' && c <= '9') || (c === '.' && s[i + 1] >= '0' && s[i + 1] <= '9')) {
      const m = /^(\d+(\.\d+)?|\.\d+)/.exec(s.slice(i))!;
      out.push({ t: 'num', v: parseFloat(m[1]) });
      i += m[1].length;
      if (s[i] === '.' && !(s[i + 1] >= '0' && s[i + 1] <= '9')) i++; // "4." or "4 ."
      continue;
    }
    if (c >= 'a' && c <= 'z') {
      let j = i; while (j < s.length && s[j] >= 'a' && s[j] <= 'z') j++;
      const run = s.slice(i, j);
      if (run.length === 1 && (vars === null || vars.has(run))) out.push({ t: 'var', n: run });
      else if (run === 'x' && isOperandEnd() && /^\s*[\d(.-]/.test(s.slice(j))) out.push({ t: 'op', o: '*' }); // 5000 x 8
      else if (run.length > 1 && vars === null && !WORDS.has(run)) return null; // unknown word and no context
      else {
        // a unit or a label (cm, kg, si, area …) — dropped, together with its power: cm², cm2, m^3
        const pw = /^\^?[23](?![\d.])/.exec(s.slice(j));
        if (pw && run.length <= 3) j += pw[0].length;
      }
      i = j; continue;
    }
    if ('+-*/^()='.includes(c)) { out.push({ t: 'op', o: c }); i++; continue; }
    if (c === '°' || c === '"' || c === "'") { i++; continue; }
    if (c === '.' ) { i++; continue; }
    return null;
  }
  return out;
}
const WORDS = new Set('cm mm km kg gm ml sq cu units unit metre metres meter meters litre litres gram grams years year yrs yr days day hours hour hrs min mins minutes sec seconds paise pens books marks is the and area perimeter cost total sum si amount ans answer value percent interest'.split(' '));

class Parser {
  i = 0;
  constructor(private toks: Tok[]) {}
  peek(): Tok | undefined { return this.toks[this.i]; }
  isOp(o: string): boolean { const p = this.peek(); return !!p && p.t === 'op' && p.o === o; }
  expr(): Expr {
    let a = this.term();
    while (this.isOp('+') || this.isOp('-')) { const op = (this.toks[this.i++] as any).o as '+' | '-'; a = { k: 'bin', op, a, b: this.term() }; }
    return a;
  }
  term(): Expr {
    let a = this.unary();
    for (;;) {
      if (this.isOp('*') || this.isOp('/')) { const op = (this.toks[this.i++] as any).o as '*' | '/'; a = { k: 'bin', op, a, b: this.unary() }; continue; }
      const p = this.peek();
      if (p && (p.t === 'var' || (p.t === 'op' && p.o === '('))) { a = { k: 'bin', op: '*', a, b: this.power() }; continue; } // implicit ×
      if (p && p.t === 'num') { const prev = this.toks[this.i - 1]; if (prev && prev.t === 'op' && prev.o === ')') { a = { k: 'bin', op: '*', a, b: this.power() }; continue; } }
      return a;
    }
  }
  unary(): Expr {
    if (this.isOp('-')) { this.i++; return { k: 'neg', a: this.unary() }; }
    if (this.isOp('+')) { this.i++; return this.unary(); }
    return this.power();
  }
  power(): Expr {
    const a = this.atom();
    if (this.isOp('^')) { this.i++; return { k: 'bin', op: '^', a, b: this.unary() }; }
    return a;
  }
  atom(): Expr {
    const p = this.peek();
    if (!p) throw new Error('unexpected end');
    if (p.t === 'num') { this.i++; return { k: 'num', v: p.v }; }
    if (p.t === 'var') { this.i++; return { k: 'var', n: p.n }; }
    if (p.t === 'op' && p.o === '(') { this.i++; const e = this.expr(); if (!this.isOp(')')) throw new Error('missing )'); this.i++; return e; }
    throw new Error('unexpected ' + JSON.stringify(p));
  }
}

function parseTokens(toks: Tok[]): Expr | null {
  try { const p = new Parser(toks); const e = p.expr(); return p.i === toks.length ? e : null; } catch { return null; }
}

/**
 * Reads one line. `vars` = the letters that are variables in this problem (other letters are treated as units / labels
 * and dropped); `null` = any single letter is a variable. Returns the `=`-separated parts, or null if unreadable.
 */
export function parseLine(raw: string, vars: Iterable<string> | null = null): ParsedLine | null {
  const s = cleanLine(stripLabel(raw));
  if (!s) return null;
  const toks = tokenize(s, vars === null ? null : new Set(vars));
  if (!toks || !toks.length) return null;
  const groups: Tok[][] = [[]];
  for (const t of toks) { if (t.t === 'op' && t.o === '=') groups.push([]); else groups[groups.length - 1].push(t); }
  const parts: Expr[] = []; const texts: string[] = [];
  for (const g of groups) {
    if (!g.length) continue; // "SI = 800" → label dropped
    const e = parseTokens(g);
    if (!e) return null;
    parts.push(e); texts.push(show(g));
  }
  return parts.length ? { parts, texts } : null;
}
function show(g: Tok[]): string { return g.map((t) => (t.t === 'num' ? String(t.v) : t.t === 'var' ? t.n : t.o)).join(''); }
/** Canonical compact text of a line (used to spot a line that only copies the question). */
export function compact(raw: string, vars: Iterable<string> | null = null): string {
  const s = cleanLine(stripLabel(raw)); const toks = tokenize(s, vars === null ? null : new Set(vars));
  return toks ? toks.map((t) => (t.t === 'num' ? String(t.v) : t.t === 'var' ? t.n : t.o)).join('') : s.replace(/\s+/g, '');
}

export function evalExpr(e: Expr, env: (name: string) => number): number {
  switch (e.k) {
    case 'num': return e.v;
    case 'var': return env(e.n);
    case 'neg': return -evalExpr(e.a, env);
    case 'bin': {
      const a = evalExpr(e.a, env), b = evalExpr(e.b, env);
      switch (e.op) { case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return a / b; case '^': return Math.pow(a, b); }
    }
  }
}
export function hasVar(e: Expr): boolean { return e.k === 'var' || (e.k === 'neg' && hasVar(e.a)) || (e.k === 'bin' && (hasVar(e.a) || hasVar(e.b))); }
export function varsIn(e: Expr, into: Set<string> = new Set()): Set<string> {
  if (e.k === 'var') into.add(e.n); else if (e.k === 'neg') varsIn(e.a, into); else if (e.k === 'bin') { varsIn(e.a, into); varsIn(e.b, into); }
  return into;
}
/** A plain number as written: 4, −4, 3/4, 1 1/2 (no operations to perform). */
export function isLiteral(e: Expr): boolean {
  if (e.k === 'num') return true;
  if (e.k === 'neg') return isLiteral(e.a);
  if (e.k === 'bin' && e.op === '/') return bareNum(e.a) && bareNum(e.b);
  if (e.k === 'bin' && e.op === '+') return e.a.k === 'num' && e.b.k === 'bin' && e.b.op === '/' && e.b.a.k === 'num' && e.b.b.k === 'num';
  return false;
}
function bareNum(e: Expr): boolean { return e.k === 'num' || (e.k === 'neg' && e.a.k === 'num'); }
export function literals(e: Expr, into: number[] = []): number[] {
  if (e.k === 'num') into.push(e.v); else if (e.k === 'neg') literals(e.a, into); else if (e.k === 'bin') { literals(e.a, into); literals(e.b, into); }
  return into;
}

/** Values of every variable-free sub-expression (so "42/60 × 100" is seen to contain 0.7 and 70). */
export function subValues(e: Expr, into: number[] = []): number[] {
  if (!hasVar(e)) { const v = evalExpr(e, () => NaN); if (Number.isFinite(v)) into.push(v); }
  if (e.k === 'neg') subValues(e.a, into); else if (e.k === 'bin') { subValues(e.a, into); subValues(e.b, into); }
  return into;
}

const SAMPLES = [-2.5, -1.25, 0.5, 1.7, 3, 7.3];
const envAt = (i: number) => (n: string) => SAMPLES[i] + (n.charCodeAt(0) - 120) * 0.37;
export function near(a: number, b: number, tol = 1e-7): boolean { return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b)); }
export function valueOf(e: Expr): number | null { if (hasVar(e)) return null; const v = evalExpr(e, () => NaN); return Number.isFinite(v) ? v : null; }

/** Two expressions that always have the same value (e.g. 2(x+3) and 2x+6, or 0.5 and 1/2). */
export function equivalentExpr(a: Expr, b: Expr): boolean {
  let ok = 0;
  for (let i = 0; i < SAMPLES.length; i++) {
    const x = evalExpr(a, envAt(i)), y = evalExpr(b, envAt(i));
    const fx = Number.isFinite(x), fy = Number.isFinite(y);
    if (!fx && !fy) continue;
    if (fx !== fy || !near(x, y)) return false;
    ok++;
  }
  return ok >= 3;
}

function diffAt(eq: Equation, i: number): number { return evalExpr(eq.l, envAt(i)) - evalExpr(eq.r, envAt(i)); }
function roots(eq: Equation, v: string): number[] | null {
  const f = (x: number) => evalExpr(eq.l, (n) => (n === v ? x : NaN)) - evalExpr(eq.r, (n) => (n === v ? x : NaN));
  const out: number[] = [];
  const lo = -60, hi = 60, n = 2400; let px = lo, pf = f(lo);
  for (let i = 1; i <= n; i++) {
    const x = lo + ((hi - lo) * i) / n + 1e-4; const fx = f(x);
    if (Number.isFinite(pf) && Number.isFinite(fx) && (pf === 0 || pf * fx < 0)) {
      let a = px, b = x, fa = pf;
      for (let k = 0; k < 60; k++) { const m = (a + b) / 2, fm = f(m); if (!Number.isFinite(fm)) break; if (fa * fm <= 0) b = m; else { a = m; fa = fm; } }
      const r = (a + b) / 2;
      if (Math.abs(f(r)) < 1e-6 && !out.some((o) => near(o, r, 1e-5))) out.push(r);
    }
    px = x; pf = fx;
  }
  return out;
}
/**
 * Two equations with the same solution set. First test: lhs − rhs of one is a non-zero multiple of the other
 * (sampled at several values). Fallback for one-variable rational equations: compare the real roots.
 */
export function equivalentEquations(a: Equation, b: Equation): boolean {
  let k: number | null = null, ok = 0, prop = true;
  for (let i = 0; i < SAMPLES.length && prop; i++) {
    const x = diffAt(a, i), y = diffAt(b, i);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (Math.abs(y) < 1e-12 || Math.abs(x) < 1e-12) { if (Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9) continue; prop = false; break; }
    if (k === null) k = x / y; else if (!near(x / y, k, 1e-6)) prop = false;
    ok++;
  }
  if (prop && k !== null && ok >= 3 && Math.abs(k) > 1e-12) return true;
  const vs = new Set<string>([...varsIn(a.l), ...varsIn(a.r), ...varsIn(b.l), ...varsIn(b.r)]);
  if (vs.size !== 1) return false;
  const v = [...vs][0];
  const ra = roots(a, v), rb = roots(b, v);
  if (!ra || !rb || !ra.length || ra.length !== rb.length) return false;
  return ra.every((r) => rb.some((s) => near(r, s, 1e-5)));
}

/** a·v + b for an expression that is linear in v (null otherwise). */
export function linear(e: Expr, v: string): { a: number; b: number } | null {
  const f = (x: number) => evalExpr(e, (n) => (n === v ? x : NaN));
  const f0 = f(0), f1 = f(1), f2 = f(2), f5 = f(5);
  if (![f0, f1, f2, f5].every(Number.isFinite)) return null;
  const a = f1 - f0;
  return near(f2, f0 + 2 * a, 1e-9) && near(f5, f0 + 5 * a, 1e-9) ? { a, b: f0 } : null;
}
export function solveLinear(eq: Equation, v: string): number | null {
  const L = linear(eq.l, v), R = linear(eq.r, v);
  if (!L || !R) return null;
  const a = L.a - R.a; if (Math.abs(a) < 1e-12) return null;
  return (R.b - L.b) / a;
}
/** "x = …" or "… = x" */
export function isSolvedForm(eq: Equation): boolean { return (eq.l.k === 'var' && !hasVar(eq.r)) || (eq.r.k === 'var' && !hasVar(eq.l)); }

/** The single-letter variables used in a rubric line such as "2x = 8" (units like "cm" or a trailing "m" are not variables). */
export function variablesOf(text: string): string[] {
  const s = cleanLine(text); const out = new Set<string>();
  const re = /[a-z]+/g; let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m[0].length !== 1) continue;
    const before = s.slice(0, m.index), after = s.slice(m.index + 1);
    if ('mgl'.includes(m[0]) && !s.includes('=') && /\d\s+$/.test(before) && /^\s*$/.test(after)) continue; // "5 m"
    if (m[0] === 'x' && /[\d)]\s*$/.test(before) && /^\s*[\d(]/.test(after) && /\s$/.test(before)) continue; // "5 x 4"
    out.add(m[0]);
  }
  return [...out];
}

/** Lenient number reader for answers: "3/4", "0.75", "₹ 1,200", "24 cm", "1 1/2", "x = 4" → the last value. */
export function parseNumber(text: unknown): number | null {
  if (typeof text === 'number') return Number.isFinite(text) ? text : null;
  if (typeof text !== 'string') return null;
  const p = parseLine(text, []);
  if (!p) return null;
  return valueOf(p.parts[p.parts.length - 1]);
}
/** True when the text ends with a unit word after the number ("24 cm", "90 cm²", "5 kg"). */
export function unitOf(text: string): string | null {
  const s = String(text).toLowerCase().replace(/[.,;\s]+$/g, '');
  const m = /\d\s*(°\s*[a-z]|[a-z]{1,8}(?:\s?[²³23])?(?:\s*\/\s*[a-z]{1,4})?)$/.exec(s.replace(/\bsq\.?\s*/g, ''));
  if (!m) return null;
  const u = m[1].replace(/\s+/g, '');
  return /^(rs|inr)$/.test(u) ? null : u;
}

/** Letters used as variables in a question's wording: "3a + 2b when a = 4" → a, b (the article "a" alone is not one). */
export function questionVariables(text: string): string[] {
  const s = String(text ?? '').toLowerCase().replace(/[−–]/g, '-'); const out = new Set<string>();
  let m: RegExpExecArray | null;
  const afterDigit = /\d([a-z])(?![a-z\d²³])/g; // 3a, 2x
  while ((m = afterDigit.exec(s))) if (!'mglsh'.includes(m[1])) out.add(m[1]);
  const beforeEq = /(?<![a-z\d])([a-z])\s*=\s*-?\d/g; // a = 4
  while ((m = beforeEq.exec(s))) out.add(m[1]);
  const inExpr = /(?<![a-z])([a-z])\s*[/+*^-]\s*\d|\d\s*[+*-]\s*([a-z])(?![a-z])/g; // x/4, x + 2, 7 - x
  while ((m = inExpr.exec(s))) out.add(m[1] ?? m[2]);
  return [...out];
}
/** Number of top-level terms in a sum (5x + 4 → 2): used to tell a simplified expression from an unsimplified one. */
export function termCount(e: Expr): number {
  if (e.k === 'bin' && (e.op === '+' || e.op === '-')) return termCount(e.a) + termCount(e.b);
  return 1;
}
