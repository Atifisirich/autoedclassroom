// Animation clock shared by all board elements: one requestAnimationFrame loop while anything is moving.
import { useEffect, useReducer, useRef } from 'react';

type Tick = (t: number) => void;
const subs = new Set<Tick>();
let handle: number | ReturnType<typeof setTimeout> | null = null;
const hasRaf = typeof requestAnimationFrame === 'function';

export function nowMs(): number { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
function loop(): void {
  handle = null;
  const t = nowMs();
  for (const fn of [...subs]) fn(t);
  if (subs.size) schedule();
}
function schedule(): void {
  if (handle !== null) return;
  handle = hasRaf ? requestAnimationFrame(loop) : setTimeout(loop, 16);
}
export function onFrame(fn: Tick): () => void {
  subs.add(fn); schedule();
  return () => { subs.delete(fn); };
}

/** Milliseconds since `bornAt`, capped at `untilMs`; re-renders every frame until the cap. bornAt 0 = finished. */
export function useElapsed(bornAt: number, untilMs: number): number {
  const [, force] = useReducer((n: number) => n + 1, 0);
  const elapsed = bornAt <= 0 ? untilMs : Math.max(0, Math.min(untilMs, nowMs() - bornAt));
  const done = elapsed >= untilMs;
  useEffect(() => {
    if (done) return;
    return onFrame(() => force());
  }, [done, bornAt, untilMs]);
  return elapsed;
}
/** 0 → 1 over `durationMs` starting `delayMs` after bornAt. */
export function useProgress(bornAt: number, durationMs: number, delayMs = 0): number {
  const e = useElapsed(bornAt, durationMs + delayMs);
  return durationMs <= 0 ? 1 : Math.max(0, Math.min(1, (e - delayMs) / durationMs));
}
/** Seconds since mount, re-rendering every frame while `running` (live simulations). */
export function useClock(running = true): number {
  const [, force] = useReducer((n: number) => n + 1, 0);
  const start = useRef(0);
  if (start.current === 0) start.current = nowMs();
  useEffect(() => (running ? onFrame(() => force()) : undefined), [running]);
  return (nowMs() - start.current) / 1000;
}
/** Eases a number towards `target` (critically damped) for smooth slider reactions. */
export function useSmooth(target: number, rate = 8): number {
  const value = useRef(target);
  const last = useRef(nowMs());
  const [, force] = useReducer((n: number) => n + 1, 0);
  const settled = Math.abs(value.current - target) < 1e-3;
  useEffect(() => {
    if (settled) { value.current = target; return; }
    last.current = nowMs();
    return onFrame((t) => {
      const dt = Math.min(0.05, (t - last.current) / 1000); last.current = t;
      value.current += (target - value.current) * Math.min(1, rate * dt);
      force();
    });
  }, [settled, target, rate]);
  return settled ? target : value.current;
}
export const ease = (p: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, p)), 3);
export const clamp01 = (p: number) => Math.max(0, Math.min(1, p));
