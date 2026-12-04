// Pinch / wheel zoom and drag-to-pan for the live board mirror. Double-tap resets.
import { useCallback, useRef, useState, type ReactNode } from 'react';

const MAX = 4;
export function clampView(v: { s: number; x: number; y: number }, w: number, h: number): { s: number; x: number; y: number } {
  const s = Math.max(1, Math.min(MAX, v.s));
  const x = Math.min(0, Math.max(w - w * s, v.x));
  const y = Math.min(0, Math.max(h - h * s, v.y));
  return { s, x: s === 1 ? 0 : x, y: s === 1 ? 0 : y };
}
/** Zooms by `factor` keeping the point (px, py) of the container fixed under the fingers. */
export function zoomAbout(v: { s: number; x: number; y: number }, factor: number, px: number, py: number, w: number, h: number) {
  const s = Math.max(1, Math.min(MAX, v.s * factor));
  const k = s / v.s;
  return clampView({ s, x: px - (px - v.x) * k, y: py - (py - v.y) * k }, w, h);
}

export function ZoomPan({ children, className }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef(0);
  const size = () => { const r = box.current?.getBoundingClientRect(); return { w: r?.width ?? 1, h: r?.height ?? 1, l: r?.left ?? 0, t: r?.top ?? 0 }; };
  const zoom = useCallback((factor: number, cx?: number, cy?: number) => {
    const { w, h } = size();
    setView((v) => zoomAbout(v, factor, cx ?? w / 2, cy ?? h / 2, w, h));
  }, []);

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ok */ }
    if (pts.current.size === 1) {
      const now = Date.now();
      if (now - lastTap.current < 300) setView({ s: 1, x: 0, y: 0 });
      lastTap.current = now;
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const prev = pts.current.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    const { w, h, l, t } = size();
    if (pts.current.size === 1) {
      setView((v) => (v.s === 1 ? v : clampView({ s: v.s, x: v.x + cur.x - prev.x, y: v.y + cur.y - prev.y }, w, h)));
    } else if (pts.current.size === 2) {
      const other = [...pts.current.entries()].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const d0 = Math.hypot(prev.x - other.x, prev.y - other.y); const d1 = Math.hypot(cur.x - other.x, cur.y - other.y);
        if (d0 > 0 && d1 > 0) setView((v) => zoomAbout(v, d1 / d0, (cur.x + other.x) / 2 - l, (cur.y + other.y) / 2 - t, w, h));
      }
    }
    pts.current.set(e.pointerId, cur);
  };
  const onUp = (e: React.PointerEvent) => { pts.current.delete(e.pointerId); };
  const onWheel = (e: React.WheelEvent) => { const { l, t } = size(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - l, e.clientY - t); };

  return (
    <div ref={box} className={className} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={onUp} onWheel={onWheel}>
      <div className="live-zoom" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>{children}</div>
      <div className="live-zoomctl">
        <button className="btn" aria-label="Zoom in" onClick={() => zoom(1.4)}>＋</button>
        <button className="btn" aria-label="Zoom out" onClick={() => zoom(1 / 1.4)} disabled={view.s === 1}>－</button>
        {view.s !== 1 && <button className="btn" aria-label="Fit board to screen" onClick={() => setView({ s: 1, x: 0, y: 0 })}>⤢</button>}
      </div>
    </div>
  );
}
