// Stylus / finger handwriting canvas. Value = Stroke[] in normalised 0..1 coordinates (see strokes.ts).
// There is deliberately no handwriting recognition here: ink is kept as ink.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { BASE_WIDTH, INK_COLOURS, eraseAt, normalisePoint, sanitiseStrokes, simplify, smoothPath, strokeToSvgPath, widthForPressure, type Stroke } from './strokes';
import './ink.css';

export type { Stroke } from './strokes';
export type InkBackground = 'plain' | 'ruled' | 'grid';

export interface InkCanvasProps {
  value: Stroke[];
  onChange?: (strokes: Stroke[]) => void;
  /** Height in CSS pixels (the width always fills the container). */
  height?: number;
  readOnly?: boolean;
  background?: InkBackground;
  className?: string;
  style?: CSSProperties;
  /** Accessible name, e.g. "Working for question 3". */
  label?: string;
}

function paintBackground(ctx: CanvasRenderingContext2D, w: number, h: number, bg: InkBackground) {
  ctx.clearRect(0, 0, w, h);
  if (bg === 'plain') return;
  ctx.save();
  ctx.lineWidth = 1;
  const gap = 36;
  if (bg === 'ruled') {
    ctx.strokeStyle = '#cfdcf0';
    for (let y = gap; y < h; y += gap) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); ctx.stroke(); }
    ctx.strokeStyle = '#f0b9b9';
    ctx.beginPath(); ctx.moveTo(48.5, 0); ctx.lineTo(48.5, h); ctx.stroke();
  } else {
    ctx.strokeStyle = '#dfe6ee';
    for (let y = gap; y < h; y += gap) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); ctx.stroke(); }
    for (let x = gap; x < w; x += gap) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); ctx.stroke(); }
  }
  ctx.restore();
}

function paintStroke(ctx: CanvasRenderingContext2D, s: Stroke, w: number, h: number) {
  if (!s.p.length) return;
  ctx.strokeStyle = s.c; ctx.fillStyle = s.c;
  ctx.lineWidth = Math.max(1, s.w * w);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (s.p.length === 1) { ctx.beginPath(); ctx.arc(s.p[0][0] * w, s.p[0][1] * h, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill(); return; }
  ctx.beginPath();
  for (const seg of smoothPath(s.p.map((p) => [p[0] * w, p[1] * h] as [number, number]))) {
    if (seg.k === 'M') ctx.moveTo(seg.x, seg.y);
    else if (seg.k === 'L') ctx.lineTo(seg.x, seg.y);
    else ctx.quadraticCurveTo(seg.cx, seg.cy, seg.x, seg.y);
  }
  ctx.stroke();
}

export function InkCanvas({ value, onChange, height = 320, readOnly = false, background = 'plain', className, style, label }: InkCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [colour, setColour] = useState<string>(INK_COLOURS[0]);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: height });
  const live = useRef<{ id: number; pts: [number, number][]; pressure: number; n: number } | null>(null);
  const valueRef = useRef(value); valueRef.current = value;
  const undoStack = useRef<Stroke[][]>([]);

  const redraw = useCallback(() => {
    const cv = canvasRef.current; if (!cv) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const w = cv.clientWidth; const h = cv.clientHeight;
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintBackground(ctx, w, h, background);
    for (const s of valueRef.current) paintStroke(ctx, s, w, h);
    const l = live.current;
    if (l && l.pts.length) paintStroke(ctx, { c: colour, w: widthForPressure(l.n ? l.pressure / l.n : 0), p: l.pts }, w, h);
  }, [background, colour]);

  // Re-render when the value, the container size or the screen density changes.
  useEffect(() => { redraw(); }, [redraw, value, size]);
  useEffect(() => {
    const el = wrapRef.current; if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(measure); ro.observe(el); }
    window.addEventListener('resize', measure);
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  const commit = (next: Stroke[]) => {
    if (next === valueRef.current) return;
    undoStack.current.push(valueRef.current);
    if (undoStack.current.length > 60) undoStack.current.shift();
    valueRef.current = next;
    onChange?.(next);
  };
  const pos = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return normalisePoint(e.clientX - r.left, e.clientY - r.top, r.width, r.height);
  };
  const aspect = () => { const cv = canvasRef.current; return cv && cv.clientWidth ? cv.clientHeight / cv.clientWidth : 1; };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (readOnly || live.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not supported */ }
    const p = pos(e);
    // The barrel button / eraser end of a stylus rubs out even in pen mode.
    const erasing = tool === 'eraser' || e.buttons === 32;
    if (erasing) { live.current = { id: e.pointerId, pts: [], pressure: 0, n: -1 }; commit(eraseAt(valueRef.current, p, 0.02, aspect())); return; }
    live.current = { id: e.pointerId, pts: [p], pressure: e.pressure || 0, n: e.pressure > 0 ? 1 : 0 };
    redraw();
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const l = live.current;
    if (!l || l.id !== e.pointerId) return;
    e.preventDefault();
    if (l.n === -1) { commit(eraseAt(valueRef.current, pos(e), 0.02, aspect())); return; }
    // Coalesced events give the full stylus sample rate where the browser supports it.
    const native = e.nativeEvent as PointerEvent;
    const evs = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
    const r = e.currentTarget.getBoundingClientRect();
    const list = evs.length ? evs : [native];
    for (const ev of list) {
      l.pts.push(normalisePoint(ev.clientX - r.left, ev.clientY - r.top, r.width, r.height));
      if (ev.pressure > 0 && ev.pressure !== 0.5) { l.pressure += ev.pressure; l.n += 1; }
    }
    redraw();
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const l = live.current;
    if (!l || l.id !== e.pointerId) return;
    live.current = null;
    if (l.n === -1) return;
    const pts = simplify(l.pts);
    if (pts.length) commit([...valueRef.current, { c: colour, w: widthForPressure(l.n ? l.pressure / l.n : 0), p: pts }]);
    else redraw();
  };

  const undo = () => { const prev = undoStack.current.pop(); if (prev) { valueRef.current = prev; onChange?.(prev); } };
  const clear = () => { if (valueRef.current.length) commit([]); };

  return (
    <div className={`ink ${className ?? ''}`} style={style}>
      {!readOnly && (
        <div className="ink-tools" role="toolbar" aria-label="Pen tools">
          <button type="button" className={`btn ${tool === 'pen' ? 'on' : ''}`} onClick={() => setTool('pen')} aria-pressed={tool === 'pen'}>✏️ Pen</button>
          <button type="button" className={`btn ${tool === 'eraser' ? 'on' : ''}`} onClick={() => setTool('eraser')} aria-pressed={tool === 'eraser'}>🧽 Eraser</button>
          {INK_COLOURS.map((c) => (
            <button type="button" key={c} className={`ink-swatch ${c === colour && tool === 'pen' ? 'on' : ''}`} style={{ background: c }} aria-label={`Colour ${c}`} onClick={() => { setColour(c); setTool('pen'); }} />
          ))}
          <span className="grow" />
          <button type="button" className="btn" onClick={undo} disabled={!undoStack.current.length}>↩ Undo</button>
          <button type="button" className="btn" onClick={clear} disabled={!value.length}>Clear</button>
        </div>
      )}
      <div ref={wrapRef} className={`ink-surface ${readOnly ? 'readonly' : ''}`} style={{ height }}>
        <canvas ref={canvasRef} role="img" aria-label={label ?? (readOnly ? 'Handwriting' : 'Handwriting area')}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onContextMenu={(e) => e.preventDefault()} />
      </div>
    </div>
  );
}

/** Read-only renderer (SVG, so it scales crisply and prints). `ratio` = height / width of the page it was written on. */
export function InkView({ strokes, ratio = 0.5, background = 'plain', className, style }: { strokes: unknown; ratio?: number; background?: InkBackground; className?: string; style?: CSSProperties }) {
  const W = 1000; const H = Math.max(50, Math.round(W * ratio));
  const list = sanitiseStrokes(strokes);
  const lines: number[] = [];
  if (background !== 'plain') for (let y = 60; y < H; y += 60) lines.push(y);
  return (
    <svg className={`ink-view ${className ?? ''}`} style={style} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Handwriting" preserveAspectRatio="xMidYMid meet">
      {lines.map((y) => <line key={`h${y}`} x1={0} x2={W} y1={y} y2={y} stroke="#cfdcf0" strokeWidth={1.5} />)}
      {background === 'grid' && Array.from({ length: Math.floor(W / 60) }, (_, i) => <line key={`v${i}`} y1={0} y2={H} x1={(i + 1) * 60} x2={(i + 1) * 60} stroke="#dfe6ee" strokeWidth={1.5} />)}
      {list.map((s, i) => s.p.length === 1
        ? <circle key={i} cx={s.p[0][0] * W} cy={s.p[0][1] * H} r={Math.max(1, (s.w || BASE_WIDTH) * W) / 2} fill={s.c} />
        : <path key={i} d={strokeToSvgPath(s, W, H)} fill="none" stroke={s.c} strokeWidth={Math.max(1, (s.w || BASE_WIDTH) * W)} strokeLinecap="round" strokeLinejoin="round" />)}
    </svg>
  );
}

export default InkCanvas;
