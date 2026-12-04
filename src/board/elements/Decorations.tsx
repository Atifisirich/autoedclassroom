import { useProgress } from '../anim';
import { MARKER, ink } from '../colours';
import type { Decoration } from '../engine';
import type { Box } from '../layout';
import { DrawnPath } from './Shapes';

const f = (n: number) => Math.round(n * 10) / 10;

/** Translucent marker swipe behind the target. */
export function HighlightMark({ box, deco }: { box: Box; deco: Decoration }) {
  const p = useProgress(deco.bornAt, 450);
  return <rect x={box.x - 12} y={box.y - 4} width={(box.w + 24) * p} height={box.h + 8} rx={10} fill={MARKER[deco.colour ?? 'ink']} />;
}

/** A hand-drawn-looking loop: slightly wobbly, overshoots where the pen meets its start. */
export function circlePath(box: Box): string {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const rx = box.w / 2 * 1.16 + 22, ry = box.h / 2 * 1.2 + 16;
  const n = 120, start = -2.2, sweep = Math.PI * 2 + 0.5;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = start + sweep * t;
    const wobble = 1 + 0.035 * Math.sin(a * 3 + 1) + 0.05 * (t - 0.5);
    d += `${i ? 'L' : 'M'}${f(cx + rx * wobble * Math.cos(a))} ${f(cy + ry * wobble * Math.sin(a))} `;
  }
  return d;
}
export function CircleMark({ box, deco }: { box: Box; deco: Decoration }) {
  const p = useProgress(deco.bornAt, 650);
  return <DrawnPath d={circlePath(box)} progress={p} stroke={ink(deco.colour ?? 'red')} width={5} />;
}

export function UnderlineMark({ box, deco }: { box: Box; deco: Decoration }) {
  const p = useProgress(deco.bornAt, 400);
  const y = box.y + box.h + 6;
  const d = `M${f(box.x - 4)} ${f(y + 2)} Q${f(box.x + box.w * 0.35)} ${f(y - 4)} ${f(box.x + box.w * 0.6)} ${f(y + 1)} T${f(box.x + box.w + 6)} ${f(y - 1)}`;
  return <DrawnPath d={d} progress={p} stroke={ink(deco.colour ?? 'red')} width={5} />;
}
