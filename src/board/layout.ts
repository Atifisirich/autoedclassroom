// Shared geometry: text wrapping and the estimated box of every element. Renderers use the same numbers, so
// the estimate is what gets drawn (text widths are approximations of the fonts). Used for decorations when
// the browser cannot measure (tests) and for checking that lesson layouts do not overlap.
import { BOARD_H, BOARD_W } from '../shared/types';
import type { DrawableCommand } from './engine';

export interface Box { x: number; y: number; w: number; h: number }
type Pt = [number, number];

export const LINE_HEIGHT = 1.22;
export const TABLE_ROW_H = 64;
export const SLIDER_ROW_H = 64;
export const MATH_STEP_GAP_MS = 900;

/** Average character width as a fraction of the font size. */
export function charWidth(style: 'handwriting' | 'print'): number { return style === 'handwriting' ? 0.4 : 0.54; }

/** Splits text on \n and wraps at `width` board units (word wrap). */
export function wrapText(content: string, size: number, style: 'handwriting' | 'print', width?: number): string[] {
  const out: string[] = [];
  const maxChars = width ? Math.max(4, Math.floor(width / (size * charWidth(style)))) : Infinity;
  for (const raw of content.split('\n')) {
    if (raw.length <= maxChars) { out.push(raw); continue; }
    let line = '';
    for (const word of raw.split(' ')) {
      if (line && (line + ' ' + word).length > maxChars) { out.push(line); line = word; }
      else line = line ? line + ' ' + word : word;
    }
    out.push(line);
  }
  return out;
}
export function textWidth(s: string, size: number, style: 'handwriting' | 'print'): number { return s.length * size * charWidth(style); }

/** Rough visible length of a LaTeX string (commands count as one character, fractions are narrower). */
export function latexLength(latex: string): number {
  const frac = (latex.match(/\\d?frac/g) ?? []).length;
  const plain = latex.replace(/\\(text|mathrm|mathbf)\s*/g, '').replace(/\\[a-zA-Z]+/g, 'M').replace(/[{}^_\\]/g, '').replace(/\s+/g, ' ');
  return Math.max(1, plain.length - frac * 2);
}
export function mathRowHeight(size: number, latex: string): number { return size * (/\\d?frac/.test(latex) ? 2.5 : 1.7); }

function bounds(pts: Pt[], pad = 0): Box {
  if (!pts.length) return { x: 0, y: 0, w: 0, h: 0 };
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
}
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function pollCardSize(optionCount: number, questionLines: number): { w: number; h: number } {
  return { w: 760, h: 96 + questionLines * 40 + Math.max(1, optionCount) * 62 + 24 };
}
export const STUDENT_CARD = { w: 660, h: 420 };

export function numberLineExtent(c: Extract<DrawableCommand, { type: 'numberline' }>): { above: number; below: number } {
  const labelled = c.marks.some((m) => m.label);
  const jumps = c.jumps.length > 0;
  return { above: jumps ? 138 : labelled ? 74 : 26, below: jumps && labelled ? 104 : 60 };
}

/** Estimated bounding box of an element in board units. */
export function estimateBox(c: DrawableCommand): Box {
  switch (c.type) {
    case 'text.write': {
      const lines = wrapText(c.content, c.size, c.style, c.width);
      const w = Math.max(...lines.map((l) => textWidth(l, c.size, c.style)), c.size * 0.4);
      return { x: c.at[0], y: c.at[1], w, h: lines.length * c.size * LINE_HEIGHT };
    }
    case 'math.write': {
      if (c.steps && c.steps.length) {
        const eqW = Math.max(...c.steps.map((s) => latexLength(s.latex))) * c.size * 0.56;
        const reasonW = Math.max(0, ...c.steps.map((s) => (s.reason ? s.reason.length * c.size * 0.85 * 0.4 : 0)));
        const h = c.steps.reduce((sum, s) => sum + mathRowHeight(c.size, s.latex), 0);
        return { x: c.at[0], y: c.at[1], w: eqW + (reasonW ? c.size * 1.2 + reasonW : 0), h };
      }
      const latex = c.latex ?? '';
      return { x: c.at[0], y: c.at[1], w: latexLength(latex) * c.size * 0.56, h: mathRowHeight(c.size, latex) };
    }
    case 'shape.draw': {
      const p = c.points;
      if (c.shape === 'circle' && p.length >= 2) { const r = dist(p[0], p[1]); return { x: p[0][0] - r, y: p[0][1] - r, w: 2 * r, h: 2 * r }; }
      if (c.shape === 'ellipse' && p.length >= 2) { const rx = Math.abs(p[1][0] - p[0][0]), ry = Math.abs(p[1][1] - p[0][1]); return { x: p[0][0] - rx, y: p[0][1] - ry, w: 2 * rx, h: 2 * ry }; }
      if (c.shape === 'arc' && p.length >= 3) { const r = dist(p[0], p[1]); return { x: p[0][0] - r, y: p[0][1] - r, w: 2 * r, h: 2 * r }; }
      return bounds(p);
    }
    case 'arrow': return bounds([c.from, c.to], 8);
    case 'stroke': return bounds(c.points, c.width / 2);
    case 'graph.plot': return { x: c.at[0], y: c.at[1], w: c.size[0], h: c.size[1] + (c.sliders.length ? SLIDER_ROW_H : 0) };
    case 'geometry.construct': case 'diagram.insert': case 'sim.start': case 'venn':
      return { x: c.at[0], y: c.at[1], w: c.size[0], h: c.size[1] };
    case 'image.insert': return { x: c.at[0], y: c.at[1], w: c.size[0], h: c.size[1] + (c.caption ? 44 : 0) };
    case 'table.draw': {
      const cols = Math.max(1, ...c.rows.map((r) => r.length));
      return { x: c.at[0], y: c.at[1], w: cols * c.colWidth, h: c.rows.length * TABLE_ROW_H };
    }
    case 'numberline': { const e = numberLineExtent(c); return { x: c.at[0] - 24, y: c.at[1] - e.above, w: c.width + 48, h: e.above + e.below }; }
    case 'timeline': {
      const n = Math.max(1, c.events.length), slot = c.width / n;
      const lines = Math.max(1, ...c.events.map((e) => wrapText(e.label, 30, 'handwriting', slot - 24).length));
      return { x: c.at[0], y: c.at[1] - 62, w: c.width, h: 62 + 30 + lines * 36 };
    }
    case 'poll.show': { const s = pollCardSize(4, 2); return { x: c.at[0], y: c.at[1], w: s.w, h: s.h }; }
    case 'student_work.show': return { x: c.at[0], y: c.at[1], w: STUDENT_CARD.w, h: STUDENT_CARD.h };
    case 'recap.build': return { x: 60, y: 40, w: BOARD_W - 120, h: BOARD_H - 100 };
  }
}

export function boxesOverlap(a: Box, b: Box, slack = 0): boolean {
  return a.x + slack < b.x + b.w && b.x + slack < a.x + a.w && a.y + slack < b.y + b.h && b.y + slack < a.y + a.h;
}
