import type { ReactNode } from 'react';

/** Every diagram is drawn in a 520 × 420 box and scaled to the size asked for. */
export const DIAGRAM_W = 520;
export const DIAGRAM_H = 420;

export interface DiagramLabel {
  /** Name used to select the label from a command (`labels: ['Nucleus']`); matched without case. */
  key: string;
  /** Text shown (defaults to key). */
  text?: string;
  /** Where the text sits. */
  at: [number, number];
  /** Where the leader line points; omit for a caption without a line. */
  to?: [number, number];
  anchor?: 'start' | 'middle' | 'end';
}
export interface DiagramDef { id: string; title: string; art: ReactNode; labels: DiagramLabel[] }

export const INKC = '#1b2430';
export const line = { fill: 'none', stroke: INKC, strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** Rotated ellipse (organelle shapes). */
export function Oval(p: { cx: number; cy: number; rx: number; ry: number; rot?: number; fill: string; stroke: string; sw?: number; children?: ReactNode }) {
  return (
    <g transform={`translate(${p.cx} ${p.cy}) rotate(${p.rot ?? 0})`}>
      <ellipse rx={p.rx} ry={p.ry} fill={p.fill} stroke={p.stroke} strokeWidth={p.sw ?? 2.5} />
      {p.children}
    </g>
  );
}
/** Straight arrow with an open head. */
export function Arrow(p: { from: [number, number]; to: [number, number]; colour?: string; sw?: number; bend?: number }) {
  const { from, to, colour = INKC, sw = 3, bend = 0 } = p;
  const mx = (from[0] + to[0]) / 2, my = (from[1] + to[1]) / 2;
  const dx = to[0] - from[0], dy = to[1] - from[1], len = Math.hypot(dx, dy) || 1;
  const cx = mx - (dy / len) * bend, cy = my + (dx / len) * bend;
  const a = Math.atan2(to[1] - cy, to[0] - cx);
  const h = 11;
  return (
    <g fill="none" stroke={colour} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
      <path d={`M${from[0]} ${from[1]} Q${cx} ${cy} ${to[0]} ${to[1]}`} />
      <path d={`M${to[0] + h * Math.cos(a + 2.6)} ${to[1] + h * Math.sin(a + 2.6)} L${to[0]} ${to[1]} L${to[0] + h * Math.cos(a - 2.6)} ${to[1] + h * Math.sin(a - 2.6)}`} />
    </g>
  );
}
export function Sun({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return (
    <g>
      {Array.from({ length: 10 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2;
        return <line key={i} x1={cx + (r + 5) * Math.cos(a)} y1={cy + (r + 5) * Math.sin(a)} x2={cx + (r + 16) * Math.cos(a)} y2={cy + (r + 16) * Math.sin(a)} stroke="#e07b1a" strokeWidth={3} strokeLinecap="round" />;
      })}
      <circle cx={cx} cy={cy} r={r} fill="#ffd95a" stroke="#e07b1a" strokeWidth={2.5} />
    </g>
  );
}
export function T(p: { x: number; y: number; children: ReactNode; size?: number; anchor?: 'start' | 'middle' | 'end'; fill?: string; weight?: number; rot?: number }) {
  return <text x={p.x} y={p.y} fontSize={p.size ?? 22} textAnchor={p.anchor ?? 'middle'} fill={p.fill ?? INKC} fontWeight={p.weight ?? 700} fontFamily="var(--hand, 'Caveat', cursive)" transform={p.rot ? `rotate(${p.rot} ${p.x} ${p.y})` : undefined}>{p.children}</text>;
}
