import { describe, expect, it } from 'vitest';
import { ExprError, compileExpr, evalExpr } from './expr';

describe('expression evaluator', () => {
  it.each([
    ['1 + 2 * 3', {}, 7],
    ['(1 + 2) * 3', {}, 9],
    ['2^3^2', {}, 512],
    ['-x^2', { x: 3 }, -9],
    ['2x + 1', { x: 4 }, 9],
    ['3(x + 1)', { x: 2 }, 9],
    ['(x + 1)(x - 1)', { x: 5 }, 24],
    ['x / 4 - 1.5', { x: 10 }, 1],
    ['y = 2x - 3', { x: 5 }, 7],
    ['f(x) = x^2', { x: 6 }, 36],
    ['sqrt(16) + abs(-3)', {}, 7],
    ['log(1000) + ln(e)', {}, 4],
    ['2 pi', {}, 2 * Math.PI],
    ['sin(pi / 2) + cos(0)', {}, 2],
    ['m*x + c', { x: 2, m: 3, c: 1 }, 7],
    ['2 × 3 ÷ 4', {}, 1.5],
    ['.5 + 1.', {}, 1.5],
    ['--2', {}, 2],
    ['2^-1', {}, 0.5],
  ] as [string, Record<string, number>, number][])('%s', (src, vars, want) => {
    expect(compileExpr(src, ['x', ...Object.keys(vars)])({ x: 0, ...vars })).toBeCloseTo(want, 9);
  });

  it('gives NaN or Infinity instead of failing on undefined maths', () => {
    expect(compileExpr('sqrt(x)')({ x: -1 })).toBeNaN();
    expect(compileExpr('1 / x')({ x: 0 })).toBe(Infinity);
    expect(compileExpr('x')({})).toBeNaN();
  });

  it('reports which variables are used', () => {
    expect(compileExpr('a*x + b', ['x', 'a', 'b', 'c']).variables.sort()).toEqual(['a', 'b', 'x']);
  });

  it.each([
    '', '   ', '2 +', '(1 + 2', '1 + 2)', 'x x x +', '2 ** 3', 'sin x', 'sin', 'unknown + 1', 'y + 1',
    'alert(1)', 'window', 'globalThis.process', 'constructor', '__proto__', 'toString', 'x.constructor', 'x["a"]', 'x => x', 'x; 1', 'x = 1',
    '`1`', '"1"', "'a'", '1, 2', 'x ? 1 : 2', 'x && 1', '{}', '[1]', 'new Date()', 'this', 'eval(1)', 'Function(1)', 'import(1)', 'x\\u0041', '1e999x!', '$', 'x'.repeat(300),
  ])('rejects %j', (src) => {
    expect(() => compileExpr(src)).toThrow(ExprError);
    expect(evalExpr(src, { x: 1 })).toBeNaN();
  });

  it('never reaches object properties through variable names', () => {
    expect(() => compileExpr('constructor', ['x'])).toThrow(ExprError);
    // Even when a property name is allowed as a variable, only own numeric values are read.
    expect(compileExpr('constructor + 1', ['constructor'])({})).toBeNaN();
    expect(compileExpr('toString', ['toString'])({ x: 1 })).toBeNaN();
  });
});
