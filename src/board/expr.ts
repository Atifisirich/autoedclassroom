// A small, safe expression evaluator for graph functions. No eval / new Function: the text is tokenised,
// parsed by recursive descent into a tree and the tree is walked. Anything outside the grammar is rejected.
//   numbers, x, slider names, + - * / ^, parentheses, sin cos tan sqrt abs log (base 10) ln exp, pi, e
//   implicit multiplication after a number or bracket: 2x, 3(x + 1), (x + 1)(x - 1), 2 pi
type Node =
  | { k: 'num'; v: number }
  | { k: 'var'; name: string }
  | { k: 'neg'; a: Node }
  | { k: 'bin'; op: '+' | '-' | '*' | '/' | '^'; a: Node; b: Node }
  | { k: 'call'; fn: FnName; a: Node };
type FnName = keyof typeof FUNCTIONS;
type Token = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

const FUNCTIONS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs,
  log: (v: number) => Math.log10(v), ln: (v: number) => Math.log(v), exp: Math.exp,
} as const;
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };
const MAX_LENGTH = 200;

export class ExprError extends Error {}

function tokenise(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      const m = /^(\d+\.?\d*|\.\d+)/.exec(src.slice(i));
      if (!m) throw new ExprError(`Bad number at ${i}`);
      out.push({ t: 'num', v: Number(m[0]) }); i += m[0].length; continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z_0-9]*/.exec(src.slice(i))!;
      out.push({ t: 'id', v: m[0] }); i += m[0].length; continue;
    }
    if ('+-*/^()'.includes(ch)) { out.push({ t: 'op', v: ch }); i++; continue; }
    if (ch === '×' || ch === '·') { out.push({ t: 'op', v: '*' }); i++; continue; }
    if (ch === '÷') { out.push({ t: 'op', v: '/' }); i++; continue; }
    if (ch === '−') { out.push({ t: 'op', v: '-' }); i++; continue; }
    if (ch === 'π') { out.push({ t: 'id', v: 'pi' }); i++; continue; }
    throw new ExprError(`Character not allowed: "${ch}"`);
  }
  return out;
}

export interface CompiledExpr { (vars: Record<string, number>): number; readonly variables: string[] }

/** Compiles an expression. `allowed` lists the variable names it may use (default: just x). Throws ExprError. */
export function compileExpr(source: string, allowed: string[] = ['x']): CompiledExpr {
  if (typeof source !== 'string') throw new ExprError('Expression must be text');
  if (source.length > MAX_LENGTH) throw new ExprError('Expression too long');
  // "y = 2x + 1" and "f(x) = 2x + 1" are accepted: only the right-hand side is used.
  const src = source.replace(/^\s*(y|f\s*\(\s*x\s*\))\s*=/, '');
  const tokens = tokenise(src);
  const allow = new Set(allowed);
  const used = new Set<string>();
  let pos = 0;
  const peek = (): Token | undefined => tokens[pos];
  const isOp = (v: string) => { const t = tokens[pos]; return !!t && t.t === 'op' && t.v === v; };
  const startsPrimary = () => { const t = tokens[pos]; return !!t && (t.t === 'num' || t.t === 'id' || (t.t === 'op' && t.v === '(')); };

  function expression(): Node {
    let a = term();
    while (isOp('+') || isOp('-')) { const op = (tokens[pos++] as { v: '+' | '-' }).v; a = { k: 'bin', op, a, b: term() }; }
    return a;
  }
  function term(): Node {
    let a = unary();
    for (;;) {
      if (isOp('*') || isOp('/')) { const op = (tokens[pos++] as { v: '*' | '/' }).v; a = { k: 'bin', op, a, b: unary() }; }
      else if (startsPrimary()) a = { k: 'bin', op: '*', a, b: power() }; // implicit multiplication
      else return a;
    }
  }
  function unary(): Node {
    if (isOp('-')) { pos++; return { k: 'neg', a: unary() }; }
    if (isOp('+')) { pos++; return unary(); }
    return power();
  }
  function power(): Node {
    const base = primary();
    if (isOp('^')) { pos++; return { k: 'bin', op: '^', a: base, b: unary() }; } // right-associative; -x^2 = -(x^2)
    return base;
  }
  function primary(): Node {
    const t = peek();
    if (!t) throw new ExprError('Expression ended too early');
    if (t.t === 'num') { pos++; return { k: 'num', v: t.v }; }
    if (t.t === 'op' && t.v === '(') {
      pos++; const inner = expression();
      if (!isOp(')')) throw new ExprError('Missing )');
      pos++; return inner;
    }
    if (t.t === 'id') {
      pos++;
      if (Object.prototype.hasOwnProperty.call(FUNCTIONS, t.v)) {
        if (!isOp('(')) throw new ExprError(`${t.v} needs brackets`);
        pos++; const arg = expression();
        if (!isOp(')')) throw new ExprError('Missing )');
        pos++; return { k: 'call', fn: t.v as FnName, a: arg };
      }
      if (allow.has(t.v)) { used.add(t.v); return { k: 'var', name: t.v }; }
      if (Object.prototype.hasOwnProperty.call(CONSTANTS, t.v)) return { k: 'num', v: CONSTANTS[t.v] };
      throw new ExprError(`Unknown name: ${t.v}`);
    }
    throw new ExprError(`Unexpected "${t.v}"`);
  }

  if (!tokens.length) throw new ExprError('Empty expression');
  const tree = expression();
  if (pos < tokens.length) throw new ExprError(`Unexpected "${String(tokens[pos].v)}"`);

  const run = (n: Node, vars: Record<string, number>): number => {
    switch (n.k) {
      case 'num': return n.v;
      case 'var': { const v = Object.prototype.hasOwnProperty.call(vars, n.name) ? vars[n.name] : NaN; return typeof v === 'number' ? v : NaN; }
      case 'neg': return -run(n.a, vars);
      case 'call': return FUNCTIONS[n.fn](run(n.a, vars));
      case 'bin': {
        const a = run(n.a, vars), b = run(n.b, vars);
        return n.op === '+' ? a + b : n.op === '-' ? a - b : n.op === '*' ? a * b : n.op === '/' ? a / b : Math.pow(a, b);
      }
    }
  };
  const fn = ((vars: Record<string, number>) => run(tree, vars)) as CompiledExpr & { variables: string[] };
  Object.defineProperty(fn, 'variables', { value: [...used], enumerable: true });
  return fn;
}

/** One-off evaluation; returns NaN instead of throwing when the expression is not valid. */
export function evalExpr(source: string, vars: Record<string, number> = {}): number {
  try { return compileExpr(source, Object.keys(vars))(vars); } catch { return NaN; }
}
