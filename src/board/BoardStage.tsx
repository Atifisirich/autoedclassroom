// BoardStage: draws a BoardEngine's state as a 1600 × 900 SVG board that scales to its container.
import { Component, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { BOARD_H, BOARD_W, type Question } from '../shared/types';
import { ease, nowMs, onFrame } from './anim';
import './board.css';
import { ink } from './colours';
import { DiagramEl } from './diagrams';
import { ImageEl, PollEl, RecapEl, StudentWorkEl } from './elements/Cards';
import { NumberLineEl, TableEl, TimelineEl, VennEl } from './elements/Charts';
import { CircleMark, HighlightMark, UnderlineMark } from './elements/Decorations';
import { GeometryEl, GeometryOverlay } from './elements/Geometry';
import { GraphEl } from './elements/Graph';
import { MathEl } from './elements/Math';
import { PointerPen } from './elements/Pointer';
import { ArrowEl, ShapeEl, StrokeEl, strokePath } from './elements/Shapes';
import { TextEl } from './elements/Text';
import type { PollTally, StageCtx } from './elements/types';
import type { BoardColour, BoardElement, BoardEngine, BoardState, DrawableOf, PointerState, ZoomRegion } from './engine';
import { estimateBox, type Box } from './layout';
import { SimEl } from './sims';

export interface BoardStageProps {
  engine: BoardEngine;
  className?: string;
  style?: CSSProperties;
  /** Sliders and simulations respond to touch. */
  interactive?: boolean;
  /** Stylus take-over: strokes are reported in board units (0…1600, 0…900). */
  draw?: { colour?: string; onStroke(points: [number, number][]): void } | null;
  /** Questions of the lesson, for poll.show cards. */
  questions?: Record<string, Question>;
  /** Live answers for the poll being shown. */
  pollTally?: PollTally | null;
}

type View = [x: number, y: number, w: number, h: number];
const FULL: View = [0, 0, BOARD_W, BOARD_H];
const ZOOM_MS = 750;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** A zoom region widened to the board's 16:9 shape and kept on the board. */
export function fitRegion(region: ZoomRegion | null): View {
  if (!region) return FULL;
  const [x, y, w, h] = region;
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return FULL;
  const vw = Math.min(BOARD_W, Math.max(w, (h * BOARD_W) / BOARD_H, 160));
  const vh = (vw * BOARD_H) / BOARD_W;
  const vx = Math.max(0, Math.min(BOARD_W - vw, x + w / 2 - vw / 2));
  const vy = Math.max(0, Math.min(BOARD_H - vh, y + h / 2 - vh / 2));
  return [vx, vy, vw, vh];
}

/** The viewBox, gliding to the zoom region when the zoom changes (zoomAt 0 = jump). */
function useViewBox(zoom: ZoomRegion | null, zoomAt: number): View {
  const target = fitRegion(zoom);
  const key = target.join(',');
  const shown = useRef<View>(target);
  const anim = useRef<{ key: string; at: number; from: View; start: number } | null>(null);
  const [, force] = useReducer((n: number) => n + 1, 0);
  if (zoomAt <= 0) { shown.current = target; anim.current = null; }
  else if (!anim.current || anim.current.key !== key || anim.current.at !== zoomAt) anim.current = { key, at: zoomAt, from: shown.current, start: nowMs() };
  const a = anim.current;
  if (a) {
    const p = ease((nowMs() - a.start) / ZOOM_MS);
    shown.current = p >= 1 ? target : [0, 1, 2, 3].map((i) => a.from[i] + (target[i] - a.from[i]) * p) as View;
  }
  const moving = !!a && nowMs() - a.start < ZOOM_MS;
  useEffect(() => (moving ? onFrame(() => force()) : undefined), [moving, key, zoomAt]);
  return shown.current;
}

function ElementView({ el, ctx }: { el: BoardElement; ctx: StageCtx }): ReactNode {
  switch (el.cmd.type) {
    case 'text.write': return <TextEl el={el as BoardElement<DrawableOf<'text.write'>>} ctx={ctx} />;
    case 'math.write': return <MathEl el={el as BoardElement<DrawableOf<'math.write'>>} ctx={ctx} />;
    case 'shape.draw': return <ShapeEl el={el as BoardElement<DrawableOf<'shape.draw'>>} ctx={ctx} />;
    case 'arrow': return <ArrowEl el={el as BoardElement<DrawableOf<'arrow'>>} ctx={ctx} />;
    case 'stroke': return <StrokeEl el={el as BoardElement<DrawableOf<'stroke'>>} ctx={ctx} />;
    case 'graph.plot': return <GraphEl el={el as BoardElement<DrawableOf<'graph.plot'>>} ctx={ctx} />;
    case 'geometry.construct': return <GeometryEl el={el as BoardElement<DrawableOf<'geometry.construct'>>} ctx={ctx} />;
    case 'diagram.insert': return <DiagramEl el={el as BoardElement<DrawableOf<'diagram.insert'>>} ctx={ctx} />;
    case 'image.insert': return <ImageEl el={el as BoardElement<DrawableOf<'image.insert'>>} ctx={ctx} />;
    case 'sim.start': return <SimEl el={el as BoardElement<DrawableOf<'sim.start'>>} ctx={ctx} />;
    case 'table.draw': return <TableEl el={el as BoardElement<DrawableOf<'table.draw'>>} ctx={ctx} />;
    case 'numberline': return <NumberLineEl el={el as BoardElement<DrawableOf<'numberline'>>} ctx={ctx} />;
    case 'venn': return <VennEl el={el as BoardElement<DrawableOf<'venn'>>} ctx={ctx} />;
    case 'timeline': return <TimelineEl el={el as BoardElement<DrawableOf<'timeline'>>} ctx={ctx} />;
    case 'poll.show': return <PollEl el={el as BoardElement<DrawableOf<'poll.show'>>} ctx={ctx} />;
    case 'student_work.show': return <StudentWorkEl el={el as BoardElement<DrawableOf<'student_work.show'>>} ctx={ctx} />;
    case 'recap.build': return <RecapEl el={el as BoardElement<DrawableOf<'recap.build'>>} ctx={ctx} />;
    default: return null;
  }
}

/** One element that cannot be drawn must never blank the class board. */
class ElementGuard extends Component<{ el: BoardElement; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.warn(`Board: could not draw ${this.props.el.cmd.type} "${this.props.el.id}"`, err); }
  render() {
    if (!this.state.failed) return this.props.children;
    const b = estimateBox(this.props.el.cmd);
    return <rect x={b.x} y={b.y} width={Math.max(40, b.w)} height={Math.max(40, b.h)} rx={10} fill="none" stroke="#b9c0c8" strokeWidth={2.5} strokeDasharray="10 9" />;
  }
}

const usable = (b: { x: number; y: number; width: number; height: number } | null | undefined): b is { x: number; y: number; width: number; height: number } =>
  !!b && [b.x, b.y, b.width, b.height].every(Number.isFinite) && (b.width > 0.5 || b.height > 0.5);

/** The drawn box of an element in board units; null where the browser cannot measure (tests). */
function measure(svg: SVGSVGElement, g: Element): Box | null {
  try {
    const html = g.querySelector('[data-measure]');
    if (html) {
      const rect = html.getBoundingClientRect();
      const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
      if (rect.width > 0.5 && ctm && ctm.a) return { x: (rect.left - ctm.e) / ctm.a, y: (rect.top - ctm.f) / ctm.d, w: rect.width / ctm.a, h: rect.height / ctm.d };
      return null;
    }
    const gfx = g as unknown as { getBBox?: () => { x: number; y: number; width: number; height: number } };
    if (typeof gfx.getBBox !== 'function') return null;
    const b = gfx.getBBox();
    return usable(b) ? { x: b.x, y: b.y, w: b.width, h: b.height } : null;
  } catch { return null; }
}
const sameBox = (a: Box | undefined, b: Box | undefined) => !!a && !!b && Math.abs(a.x - b.x) < 0.6 && Math.abs(a.y - b.y) < 0.6 && Math.abs(a.w - b.w) < 0.6 && Math.abs(a.h - b.h) < 0.6;

export function BoardStage(props: BoardStageProps) {
  const { engine, className, style, interactive = false, draw = null, questions, pollTally = null } = props;
  const subscribe = useCallback((fn: () => void) => engine.subscribe(fn), [engine]);
  const getState = useCallback(() => engine.getState(), [engine]);
  const state: BoardState = useSyncExternalStore(subscribe, getState, getState);
  const page = state.pages[Math.min(state.page, state.pages.length - 1)] ?? { elements: [] };

  const rootRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const read = () => {
      const r = root.getBoundingClientRect();
      setSize((s) => (Math.abs(s.w - r.width) < 0.5 && Math.abs(s.h - r.height) < 0.5 ? s : { w: r.width, h: r.height }));
    };
    read();
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', read); return () => window.removeEventListener('resize', read); }
    const ro = new ResizeObserver(read);
    ro.observe(root);
    return () => ro.disconnect();
  }, []);

  const view = useViewBox(state.zoom, state.zoomAt);
  // Screen pixels per board unit: unzoomed (k0) and now (k); where the board's origin sits on screen.
  const k0 = size.w > 0 && size.h > 0 ? Math.min(size.w / BOARD_W, size.h / BOARD_H) : 0;
  const k = size.w > 0 && size.h > 0 ? Math.min(size.w / view[2], size.h / view[3]) : 0;
  const originX = (size.w - view[2] * k) / 2 - view[0] * k, originY = (size.h - view[3] * k) / 2 - view[1] * k;

  // ── decorations: boxes measured from what is really drawn, estimated until then ──
  const [boxes, setBoxes] = useState<Record<string, Box>>({});
  const [fontsTick, bumpFonts] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let alive = true;
    const fonts = typeof document !== 'undefined' ? (document as Document & { fonts?: { ready?: Promise<unknown> } }).fonts : undefined;
    void fonts?.ready?.then(() => { if (alive) bumpFonts(); }, () => undefined);
    return () => { alive = false; };
  }, []);
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const wanted = page.elements.filter((e) => e.decorations.length > 0);
    if (!wanted.length) { setBoxes((b) => (Object.keys(b).length ? {} : b)); return; }
    const nodes = new Map<string, Element>();
    svg.querySelectorAll('[data-el-id]').forEach((n) => { nodes.set(n.getAttribute('data-el-id') ?? '', n); });
    const next: Record<string, Box> = {};
    for (const e of wanted) { const g = nodes.get(e.id); const b = g ? measure(svg, g) : null; if (b) next[e.id] = b; }
    setBoxes((prev) => {
      const a = Object.keys(prev), n = Object.keys(next);
      return a.length === n.length && n.every((id) => sameBox(prev[id], next[id])) ? prev : next;
    });
  }, [state, page, size.w, size.h, fontsTick]);
  const boxOf = (el: BoardElement): Box => boxes[el.id] ?? estimateBox(el.cmd);
  /** Where the pen tip goes: just right of the item it points at, or the given point. */
  const pointerSpot = (p: PointerState): [number, number] | null => {
    if (p.target) {
      const el = page.elements.find((e) => e.id === p.target);
      if (!el) return null;
      const b = boxOf(el);
      return [Math.min(1500, b.x + b.w + 14), b.y + Math.min(b.h * 0.55, 90)];
    }
    return p.at ?? null;
  };

  // ── stylus take-over ──
  const [live, setLive] = useState<[number, number][] | null>(null);
  const pen = useRef<{ id: number; pts: [number, number][] } | null>(null);
  const viewRef = useRef(view); viewRef.current = view;
  const toBoard = (e: ReactPointerEvent): [number, number] => {
    const root = rootRef.current, v = viewRef.current;
    const rect = root ? root.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
    const kk = rect.width > 0 && rect.height > 0 ? Math.min(rect.width / v[2], rect.height / v[3]) : 1;
    const x = v[0] + (e.clientX - rect.left - (rect.width > 0 ? (rect.width - v[2] * kk) / 2 : 0)) / kk;
    const y = v[1] + (e.clientY - rect.top - (rect.height > 0 ? (rect.height - v[3] * kk) / 2 : 0)) / kk;
    return [Math.round(Math.max(0, Math.min(BOARD_W, x)) * 10) / 10, Math.round(Math.max(0, Math.min(BOARD_H, y)) * 10) / 10];
  };
  const penDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draw || pen.current) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* not capturable */ }
    pen.current = { id: e.pointerId, pts: [toBoard(e)] };
    setLive(pen.current.pts.slice());
  };
  const penMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pen.current;
    if (!p || p.id !== e.pointerId) return;
    const pt = toBoard(e), last = p.pts[p.pts.length - 1];
    if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 2) return;
    p.pts.push(pt);
    setLive(p.pts.slice());
  };
  const penUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pen.current;
    if (!p || p.id !== e.pointerId) return;
    pen.current = null;
    setLive(null);
    try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch { /* already released */ }
    if (draw && e.type !== 'pointercancel') { try { draw.onStroke(p.pts); } catch (err) { console.warn('Board: the stroke could not be passed on', err); } }
  };
  useEffect(() => { if (!draw) { pen.current = null; setLive(null); } }, [draw]);

  const ctx: StageCtx = { engine, interactive, questions, pollTally };
  const geometry = page.elements.filter((e): e is BoardElement<DrawableOf<'geometry.construct'>> => e.cmd.type === 'geometry.construct');
  const penColour = draw?.colour ? (/^(ink|blue|red|green|orange|purple|grey)$/.test(draw.colour) ? ink(draw.colour as BoardColour) : draw.colour) : ink('red');

  return (
    <div ref={rootRef} className={`board-stage${className ? ` ${className}` : ''}`} style={style} data-board-page={state.page}>
      <svg ref={svgRef} className="board-svg" viewBox={view.map(r2).join(' ')} preserveAspectRatio="xMidYMid meet" role="img" aria-label={page.title ? `Class board: ${page.title}` : 'Class board'}>
        <rect x={0} y={0} width={BOARD_W} height={BOARD_H} fill="var(--board, #fbf8ef)" />
        <g key={state.page} className="board-page">
          {page.elements.map((el) => el.decorations.filter((d) => d.kind === 'highlight').map((d) => <HighlightMark key={`${el.id}@${d.bornAt}`} box={boxOf(el)} deco={d} />))}
          {page.elements.map((el) => (
            <g key={`${el.id}@${el.bornAt}`} data-el-id={el.id} data-el-type={el.cmd.type}>
              <ElementGuard el={el}><ElementView el={el} ctx={ctx} /></ElementGuard>
            </g>
          ))}
          {page.elements.map((el) => el.decorations.map((d) => (
            d.kind === 'circle' ? <CircleMark key={`c${el.id}@${d.bornAt}`} box={boxOf(el)} deco={d} />
              : d.kind === 'underline' ? <UnderlineMark key={`u${el.id}@${d.bornAt}`} box={boxOf(el)} deco={d} /> : null
          )))}
        </g>
        <PointerPen pointer={state.pointer} resolve={pointerSpot} />
        {live && live.length > 0 && <path d={strokePath(live)} fill="none" stroke={penColour} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      {geometry.length > 0 && k0 > 0 && (
        <div className="board-overlay" style={{ transform: `translate(${r2(originX)}px, ${r2(originY)}px) scale(${Math.round((k / k0) * 1e4) / 1e4})` }}>
          {geometry.map((el) => <GeometryOverlay key={`${el.id}@${el.bornAt}`} el={el} scale={k0} interactive={interactive && !draw} />)}
        </div>
      )}
      {state.pages.length > 1 && (
        <div className="board-indicator" aria-label={`Page ${state.page + 1} of ${state.pages.length}`}>
          {page.title && <b>{page.title}</b>}
          {state.pages.length <= 8 && state.pages.map((_, i) => <i key={i} className={i === state.page ? 'on' : undefined} />)}
          <span>{state.page + 1} / {state.pages.length}</span>
        </div>
      )}
      {draw && <div className="board-draw" onPointerDown={penDown} onPointerMove={penMove} onPointerUp={penUp} onPointerCancel={penUp} />}
    </div>
  );
}
