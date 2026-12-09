// The teacher's pen: a small pen with a soft shadow that glides to what is being talked about, and puts itself
// away when nothing has moved it for a while. Drawn above the page, never part of it (no data-el-type).
import { useEffect, useReducer, useRef } from 'react';
import { ease, nowMs, onFrame } from '../anim';
import type { PointerState } from '../engine';

export const POINTER_GLIDE_MS = 650;
export const POINTER_IDLE_MS = 7000;
export const POINTER_FADE_MS = 700;

type Pt = [number, number];

/** Where the pen tip is at `now`, and how visible it is (0 = put away). Exported for tests. */
export function pointerFrame(from: Pt, to: Pt, startedAt: number, bornAt: number, now: number): { pos: Pt; opacity: number; glide: number } {
  const glide = ease((now - startedAt) / POINTER_GLIDE_MS);
  const idle = now - bornAt;
  const fadeIn = 0.25 + 0.75 * Math.min(1, (now - startedAt) / 160);
  const fadeOut = idle <= POINTER_IDLE_MS ? 1 : Math.max(0, 1 - (idle - POINTER_IDLE_MS) / POINTER_FADE_MS);
  return { pos: [from[0] + (to[0] - from[0]) * glide, from[1] + (to[1] - from[1]) * glide], opacity: Math.max(0, Math.min(fadeIn, fadeOut)), glide };
}

export function PointerPen({ pointer, resolve }: { pointer: PointerState | null; resolve: (p: PointerState) => Pt | null }) {
  const [, force] = useReducer((n: number) => n + 1, 0);
  const shown = useRef<Pt | null>(null);
  const move = useRef<{ key: number; from: Pt; start: number } | null>(null);
  const live = !!pointer && pointer.bornAt > 0;
  const to = live ? resolve(pointer) : null;
  const bornAt = pointer?.bornAt ?? 0;
  useEffect(() => {
    if (!live) return;
    let stop: (() => void) | null = null;
    stop = onFrame((t) => { force(); if (t - bornAt > POINTER_IDLE_MS + POINTER_FADE_MS + 50 && stop) { stop(); stop = null; } });
    return () => { if (stop) stop(); };
  }, [live, bornAt]);
  if (!live || !to) { if (!live) shown.current = null; return null; }
  const now = nowMs();
  if (!move.current || move.current.key !== bornAt) {
    // First appearance: slide in from lower right; later moves glide from wherever the pen is.
    move.current = { key: bornAt, from: shown.current ?? [Math.min(1540, to[0] + 140), Math.min(880, to[1] + 110)], start: now };
  }
  const f = pointerFrame(move.current.from, to, move.current.start, bornAt, now);
  shown.current = f.pos;
  if (f.opacity <= 0.01) return null;
  const [x, y] = f.pos;
  const ripple = f.glide >= 1 ? Math.min(1, (now - move.current.start - POINTER_GLIDE_MS) / 600) : 0;
  return (
    <g className="board-pointer" data-pointer="" transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} opacity={f.opacity} style={{ pointerEvents: 'none', filter: 'drop-shadow(5px 8px 5px rgba(20,28,40,.30))' }}>
      {ripple > 0 && ripple < 1 && <circle r={10 + ripple * 26} fill="none" stroke="#e07b1a" strokeWidth={4 * (1 - ripple)} opacity={1 - ripple} />}
      <circle r={7} fill="#e07b1a" opacity={0.9} />
      {/* pen: tip at the origin, body rising to the right */}
      <path d="M0 0 L11 -24 L56 -66 L70 -52 L28 -10 Z" fill="#2563d9" stroke="#1b2430" strokeWidth={2.5} strokeLinejoin="round" />
      <path d="M0 0 L11 -24 L28 -10 Z" fill="#f4d9a8" stroke="#1b2430" strokeWidth={2.5} strokeLinejoin="round" />
      <path d="M56 -66 L63 -73 L77 -59 L70 -52 Z" fill="#1b2430" />
    </g>
  );
}
