// geometry.construct — drawn with JSXGraph in a real HTML box laid over the board (JSXGraph needs true
// pixel sizes). The SVG keeps a frame of the same size so highlight / circle / erase still work.
import { useEffect, useRef } from 'react';
import JXG from 'jsxgraph';
import { nowMs } from '../anim';
import { INK } from '../colours';
import type { BoardElement, DrawableOf } from '../engine';
import type { ElProps } from './types';

type GeoCmd = DrawableOf<'geometry.construct'>;
let boardSeq = 0;

/** The SVG part: a faint frame (and a note where JSXGraph cannot run, e.g. in tests). */
export function GeometryEl({ el }: ElProps<'geometry.construct'>) {
  const c = el.cmd;
  return <rect x={c.at[0]} y={c.at[1]} width={c.size[0]} height={c.size[1]} rx={8} fill="#fffdf8" stroke="#d9d3c3" strokeWidth={2} />;
}

function resolveParents(parents: unknown[], named: Map<string, unknown>): unknown[] {
  return parents.map((p) => (typeof p === 'string' && named.has(p) ? named.get(p) : Array.isArray(p) ? resolveParents(p, named) : p));
}

/** The HTML part, placed by BoardStage inside its overlay. `scale` = screen pixels per board unit. */
export function GeometryOverlay({ el, scale, interactive }: { el: BoardElement<GeoCmd>; scale: number; interactive: boolean }) {
  const host = useRef<HTMLDivElement | null>(null);
  const c = el.cmd;
  const k = Math.round(scale * 100) / 100;
  useEffect(() => {
    const div = host.current;
    // No layout (tests) or not measured yet → nothing to draw on.
    if (!div || k <= 0 || div.clientWidth < 4 || div.clientHeight < 4) return;
    if (!div.id) div.id = `board-geo-${++boardSeq}`;
    let board: JXG.Board | null = null;
    const timers: ReturnType<typeof setTimeout>[] = [];
    try {
      board = JXG.JSXGraph.initBoard(div.id, {
        boundingbox: c.bbox, axis: false, showNavigation: false, showCopyright: false, keepAspectRatio: false,
        pan: { enabled: false }, zoom: { enabled: false }, registerEvents: interactive,
      } as Partial<JXG.BoardAttributes>);
      const o = board.options as unknown as Record<string, Record<string, unknown>>;
      const px = (n: number) => Math.max(1, n * k);
      o.text.fontSize = px(26); o.label.fontSize = px(26);
      o.point.size = px(5); o.line.strokeWidth = px(3.5); o.circle.strokeWidth = px(3.5); o.elements.strokeWidth = px(3.5);
      o.elements.fixed = !interactive;
      // Board look: handwriting labels and the board's ink colours.
      const hand = "font-family: 'Caveat', 'Comic Sans MS', cursive; font-weight: 700;";
      o.text.cssDefaultStyle = hand; o.text.highlightCssDefaultStyle = hand; o.label.cssDefaultStyle = hand; o.label.highlightCssDefaultStyle = hand;
      o.text.strokeColor = INK.ink; o.label.strokeColor = INK.ink;
      o.point.fillColor = INK.red; o.point.strokeColor = INK.red; o.point.highlightFillColor = INK.red; o.point.highlightStrokeColor = INK.red;
      o.line.strokeColor = INK.blue; o.line.highlightStrokeColor = INK.blue; o.circle.strokeColor = INK.green; o.circle.highlightStrokeColor = INK.green;
      o.polygon.fillColor = INK.orange; o.polygon.highlightFillColor = INK.orange; o.polygon.fillOpacity = 0.14; o.polygon.highlightFillOpacity = 0.2;
      const named = new Map<string, unknown>();
      const b = board;
      const make = (i: number) => {
        const spec = c.elements[i];
        try {
          const attrs = { ...(spec.attrs ?? {}) } as Record<string, unknown>;
          if (spec.name && attrs.name === undefined) attrs.name = spec.name;
          const made: unknown = b.create(spec.el as 'point', resolveParents(spec.parents, named) as never, attrs as never);
          if (spec.name) named.set(spec.name, made);
        } catch (err) { console.warn(`Board geometry: could not create ${spec.el}`, err); }
      };
      const animate = el.bornAt > 0 && nowMs() - el.bornAt < 1500;
      c.elements.forEach((_, i) => { if (animate) timers.push(setTimeout(() => make(i), i * 380)); else make(i); });
    } catch (err) { console.warn('Board geometry could not start', err); }
    return () => {
      timers.forEach(clearTimeout);
      try { if (board) JXG.JSXGraph.freeBoard(board); } catch { /* already gone */ }
      div.innerHTML = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [el.id, el.bornAt, k, interactive, c]);
  return (
    <div ref={host} className="board-geo jxgbox" aria-label="Geometry construction"
      style={{ position: 'absolute', left: c.at[0] * k, top: c.at[1] * k, width: c.size[0] * k, height: c.size[1] * k, border: 'none', background: 'transparent', borderRadius: 0, pointerEvents: interactive ? 'auto' : 'none', color: INK.ink }} />
  );
}
