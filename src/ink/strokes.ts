// Pure stroke helpers for the stylus canvas (no DOM). Strokes are stored in normalised 0..1 coordinates so
// the same handwriting re-renders at any size: a tablet, a phone, or the class board.

/** One pen stroke. `c` colour, `w` width as a fraction of the canvas width, `p` points in 0..1 coords. */
export interface Stroke { c: string; w: number; p: [number, number][] }

export const INK_COLOURS = ['#1b2430', '#2f6fed', '#d64545', '#1f9d6b', '#7a4fd6'] as const;
/** Pen width is stored relative to the canvas width (0.004 ≈ 4 px on a 1000 px wide canvas). */
export const BASE_WIDTH = 0.004;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const round4 = (v: number) => Math.round(v * 10000) / 10000;

/** Pixel position inside a box → normalised [0..1, 0..1], clamped and rounded to keep saved notes small. */
export function normalisePoint(x: number, y: number, width: number, height: number): [number, number] {
  if (!(width > 0) || !(height > 0)) return [0, 0];
  return [round4(clamp01(x / width)), round4(clamp01(y / height))];
}
export function denormalisePoint(p: [number, number], width: number, height: number): [number, number] {
  return [p[0] * width, p[1] * height];
}

/** Stylus pressure (0..1) → stroke width. Fingers and mice report 0 or 0.5: those get the plain width. */
export function widthForPressure(pressure: number, base = BASE_WIDTH): number {
  if (!(pressure > 0) || pressure === 0.5) return base;
  return round4(base * (0.6 + 0.9 * Math.min(1, pressure)));
}

/** Drops points closer than `minDist` (normalised units) to the previous kept point. Keeps first and last. */
export function simplify(points: [number, number][], minDist = 0.0015): [number, number][] {
  if (points.length <= 2) return points.slice();
  const out: [number, number][] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = out[out.length - 1]; const b = points[i];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= minDist) out.push(b);
  }
  out.push(points[points.length - 1]);
  return out;
}

export type PathSeg = { k: 'M' | 'L'; x: number; y: number } | { k: 'Q'; cx: number; cy: number; x: number; y: number };

/**
 * Quadratic smoothing: each recorded point becomes a control point and the curve passes through the
 * midpoints between neighbours. Starts exactly at the first point and ends exactly at the last.
 */
export function smoothPath(points: [number, number][]): PathSeg[] {
  const n = points.length;
  if (n === 0) return [];
  const [x0, y0] = points[0];
  if (n === 1) return [{ k: 'M', x: x0, y: y0 }, { k: 'L', x: x0, y: y0 }];
  if (n === 2) return [{ k: 'M', x: x0, y: y0 }, { k: 'L', x: points[1][0], y: points[1][1] }];
  const segs: PathSeg[] = [{ k: 'M', x: x0, y: y0 }];
  for (let i = 1; i < n - 1; i++) {
    const [cx, cy] = points[i]; const [nx, ny] = points[i + 1];
    segs.push({ k: 'Q', cx, cy, x: (cx + nx) / 2, y: (cy + ny) / 2 });
  }
  const last = points[n - 1];
  segs.push({ k: 'L', x: last[0], y: last[1] });
  return segs;
}

/** SVG path for a stroke at a given pixel size (used by the read-only view and by tests). */
export function strokeToSvgPath(stroke: Stroke, width: number, height: number): string {
  const f = (v: number) => String(Math.round(v * 100) / 100);
  return smoothPath(stroke.p.map((p) => denormalisePoint(p, width, height)))
    .map((s) => (s.k === 'Q' ? `Q${f(s.cx)} ${f(s.cy)} ${f(s.x)} ${f(s.y)}` : `${s.k}${f(s.x)} ${f(s.y)}`)).join(' ');
}

/** Eraser: removes every stroke that passes within `radius` (normalised, x-units) of the point. */
export function eraseAt(strokes: Stroke[], at: [number, number], radius = 0.02, aspect = 1): Stroke[] {
  const hit = (s: Stroke) => s.p.some((p, i) => {
    const d = (q: [number, number]) => Math.hypot(q[0] - at[0], (q[1] - at[1]) / (aspect || 1));
    if (d(p) <= radius) return true;
    if (i === 0) return false;
    // also test the middle of each segment so fast, sparse strokes can still be rubbed out
    const a = s.p[i - 1];
    return d([(a[0] + p[0]) / 2, (a[1] + p[1]) / 2]) <= radius;
  });
  const out = strokes.filter((s) => !hit(s));
  return out.length === strokes.length ? strokes : out;
}

/** Accepts whatever was saved in a note / worksheet page and returns only well-formed strokes. */
export function sanitiseStrokes(value: unknown): Stroke[] {
  if (!Array.isArray(value)) return [];
  const out: Stroke[] = [];
  for (const s of value) {
    if (!s || typeof s !== 'object' || !Array.isArray((s as any).p)) continue;
    const p = ((s as any).p as unknown[]).filter((q): q is [number, number] => Array.isArray(q) && q.length >= 2 && Number.isFinite(q[0]) && Number.isFinite(q[1]))
      .map((q) => [clamp01(q[0]), clamp01(q[1])] as [number, number]);
    if (!p.length) continue;
    const w = Number((s as any).w);
    out.push({ c: typeof (s as any).c === 'string' ? (s as any).c : INK_COLOURS[0], w: Number.isFinite(w) && w > 0 ? Math.min(w, 0.05) : BASE_WIDTH, p });
  }
  return out;
}

/** Converts normalised strokes to class-board units (1600×900) inside a box, for `stroke` board commands. */
export function strokesToBoardPoints(strokes: Stroke[], box: { x: number; y: number; w: number; h: number }): [number, number][][] {
  return strokes.map((s) => s.p.map((p) => [Math.round(box.x + p[0] * box.w), Math.round(box.y + p[1] * box.h)] as [number, number]));
}

export function pointCount(strokes: Stroke[]): number { return strokes.reduce((n, s) => n + s.p.length, 0); }
