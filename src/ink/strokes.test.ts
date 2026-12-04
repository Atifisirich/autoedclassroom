import { describe, expect, it } from 'vitest';
import { BASE_WIDTH, INK_COLOURS, denormalisePoint, eraseAt, normalisePoint, pointCount, sanitiseStrokes, simplify, smoothPath, strokeToSvgPath, strokesToBoardPoints, widthForPressure, type Stroke } from './strokes';

describe('normalisePoint', () => {
  it('maps pixels to 0..1 and rounds to 4 places', () => {
    expect(normalisePoint(250, 100, 1000, 400)).toEqual([0.25, 0.25]);
    expect(normalisePoint(1, 1, 3, 3)).toEqual([0.3333, 0.3333]);
  });
  it('clamps points outside the canvas', () => {
    expect(normalisePoint(-20, 900, 1000, 400)).toEqual([0, 1]);
    expect(normalisePoint(1200, -5, 1000, 400)).toEqual([1, 0]);
  });
  it('is safe when the canvas has no size yet', () => {
    expect(normalisePoint(10, 10, 0, 0)).toEqual([0, 0]);
    expect(normalisePoint(10, 10, NaN, 100)).toEqual([0, 0]);
  });
  it('round-trips at another size (same ink on a tablet and on the board)', () => {
    const n = normalisePoint(300, 150, 600, 300);
    expect(denormalisePoint(n, 1600, 900)).toEqual([800, 450]);
  });
});

describe('widthForPressure', () => {
  it('uses the plain width for fingers and mice (0 or 0.5)', () => {
    expect(widthForPressure(0)).toBe(BASE_WIDTH);
    expect(widthForPressure(0.5)).toBe(BASE_WIDTH);
    expect(widthForPressure(NaN)).toBe(BASE_WIDTH);
  });
  it('grows with stylus pressure and is capped at full pressure', () => {
    const light = widthForPressure(0.1); const hard = widthForPressure(0.9);
    expect(light).toBeLessThan(BASE_WIDTH);
    expect(hard).toBeGreaterThan(BASE_WIDTH);
    expect(widthForPressure(5)).toBe(widthForPressure(1));
  });
});

describe('simplify', () => {
  it('drops points that are too close but keeps the first and last', () => {
    const pts: [number, number][] = [[0, 0], [0.0001, 0], [0.0002, 0], [0.1, 0], [0.1001, 0], [0.2, 0]];
    expect(simplify(pts)).toEqual([[0, 0], [0.1, 0], [0.2, 0]]);
  });
  it('returns a copy for very short strokes', () => {
    const pts: [number, number][] = [[0.1, 0.1], [0.1, 0.1]];
    const out = simplify(pts);
    expect(out).toEqual(pts); expect(out).not.toBe(pts);
    expect(simplify([])).toEqual([]);
  });
});

describe('smoothPath', () => {
  it('handles 0, 1 and 2 points', () => {
    expect(smoothPath([])).toEqual([]);
    expect(smoothPath([[1, 2]])).toEqual([{ k: 'M', x: 1, y: 2 }, { k: 'L', x: 1, y: 2 }]);
    expect(smoothPath([[0, 0], [4, 4]])).toEqual([{ k: 'M', x: 0, y: 0 }, { k: 'L', x: 4, y: 4 }]);
  });
  it('curves through midpoints, starting at the first point and ending at the last', () => {
    const segs = smoothPath([[0, 0], [10, 0], [10, 10], [20, 10]]);
    expect(segs[0]).toEqual({ k: 'M', x: 0, y: 0 });
    expect(segs[1]).toEqual({ k: 'Q', cx: 10, cy: 0, x: 10, y: 5 });
    expect(segs[2]).toEqual({ k: 'Q', cx: 10, cy: 10, x: 15, y: 10 });
    expect(segs[segs.length - 1]).toEqual({ k: 'L', x: 20, y: 10 });
    expect(segs).toHaveLength(4);
  });
  it('makes an SVG path at the requested pixel size', () => {
    const s: Stroke = { c: '#000', w: BASE_WIDTH, p: [[0, 0], [0.5, 0.5], [1, 1]] };
    expect(strokeToSvgPath(s, 100, 50)).toBe('M0 0 Q50 25 75 37.5 L100 50');
  });
});

describe('eraseAt', () => {
  const a: Stroke = { c: '#000', w: BASE_WIDTH, p: [[0.1, 0.1], [0.2, 0.1]] };
  const b: Stroke = { c: '#000', w: BASE_WIDTH, p: [[0.8, 0.8], [0.9, 0.9]] };
  it('removes whole strokes near the eraser and leaves the rest', () => {
    expect(eraseAt([a, b], [0.1, 0.11])).toEqual([b]);
  });
  it('hits the middle of a sparse segment', () => {
    expect(eraseAt([a, b], [0.15, 0.1], 0.01)).toEqual([b]);
  });
  it('returns the same array when nothing was touched (no pointless undo steps)', () => {
    const list = [a, b];
    expect(eraseAt(list, [0.5, 0.5])).toBe(list);
  });
});

describe('sanitiseStrokes', () => {
  it('keeps well-formed strokes and repairs colour, width and range', () => {
    const out = sanitiseStrokes([{ c: '#f00', w: 0.006, p: [[0.1, 0.2], [0.3, 0.4]] }, { p: [[2, -1]] }, { c: 5, w: 9, p: [[0.5, 0.5]] }]);
    expect(out).toEqual([
      { c: '#f00', w: 0.006, p: [[0.1, 0.2], [0.3, 0.4]] },
      { c: INK_COLOURS[0], w: BASE_WIDTH, p: [[1, 0]] },
      { c: INK_COLOURS[0], w: 0.05, p: [[0.5, 0.5]] },
    ]);
  });
  it('drops rubbish without throwing', () => {
    expect(sanitiseStrokes(null)).toEqual([]);
    expect(sanitiseStrokes('ink')).toEqual([]);
    expect(sanitiseStrokes([null, 3, {}, { p: 'x' }, { p: [] }, { p: [['a', 'b'], [1]] }])).toEqual([]);
  });
});

describe('board + counting helpers', () => {
  const s: Stroke[] = [{ c: '#000', w: BASE_WIDTH, p: [[0, 0], [1, 1]] }, { c: '#000', w: BASE_WIDTH, p: [[0.5, 0.5]] }];
  it('converts to class-board units inside a box', () => {
    expect(strokesToBoardPoints(s, { x: 200, y: 160, w: 800, h: 400 })).toEqual([[[200, 160], [1000, 560]], [[600, 360]]]);
  });
  it('counts points', () => { expect(pointCount(s)).toBe(3); expect(pointCount([])).toBe(0); });
});
