import { useProgress, clamp01 } from '../anim';
import { HAND, fillOf, ink } from '../colours';
import type { ElProps } from './types';

type Pt = [number, number];
const f = (n: number) => Math.round(n * 10) / 10;
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A path that is drawn on like a pen stroke: progress 0 → 1. */
export function DrawnPath(props: { d: string; progress: number; stroke: string; width?: number; fill?: string; dashed?: boolean; opacity?: number }) {
  const { d, progress, stroke, width = 4, fill = 'none', dashed, opacity } = props;
  const drawing = progress < 1;
  return (
    <path d={d} fill={fill} fillOpacity={fill === 'none' ? undefined : clamp01((progress - 0.6) / 0.4)} stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" opacity={opacity}
      {...(drawing ? { pathLength: 1, strokeDasharray: 1, strokeDashoffset: 1 - progress } : dashed ? { strokeDasharray: `${width * 3.5} ${width * 2.5}` } : {})} />
  );
}

/**
 * Point conventions for shape.draw:
 *   line / polyline / polygon — the vertices;  rect — two opposite corners;
 *   circle — centre, a point on the circle;    ellipse — centre, a corner of its bounding box;
 *   arc — centre, start point, end point (drawn clockwise on screen from start to end).
 */
export function shapePath(shape: string, p: Pt[]): { d: string; closed: boolean; centre: Pt } {
  const centroid = (pts: Pt[]): Pt => [pts.reduce((s, q) => s + q[0], 0) / Math.max(1, pts.length), pts.reduce((s, q) => s + q[1], 0) / Math.max(1, pts.length)];
  if (!p.length) return { d: '', closed: false, centre: [0, 0] };
  switch (shape) {
    case 'rect': {
      if (p.length < 2) break;
      const [a, b] = p;
      return { d: `M${f(a[0])} ${f(a[1])} L${f(b[0])} ${f(a[1])} L${f(b[0])} ${f(b[1])} L${f(a[0])} ${f(b[1])} Z`, closed: true, centre: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
    }
    case 'circle': case 'ellipse': {
      if (p.length < 2) break;
      const [c, e] = p;
      const rx = shape === 'circle' ? dist(c, e) : Math.abs(e[0] - c[0]);
      const ry = shape === 'circle' ? rx : Math.abs(e[1] - c[1]);
      return { d: `M${f(c[0] + rx)} ${f(c[1])} A${f(rx)} ${f(ry)} 0 1 1 ${f(c[0] - rx)} ${f(c[1])} A${f(rx)} ${f(ry)} 0 1 1 ${f(c[0] + rx)} ${f(c[1])} Z`, closed: true, centre: c };
    }
    case 'arc': {
      if (p.length < 3) break;
      const [c, s, e] = p;
      const r = dist(c, s);
      const a0 = Math.atan2(s[1] - c[1], s[0] - c[0]);
      let a1 = Math.atan2(e[1] - c[1], e[0] - c[0]);
      if (a1 <= a0) a1 += Math.PI * 2;
      const end: Pt = [c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1)];
      const mid = (a0 + a1) / 2;
      return { d: `M${f(s[0])} ${f(s[1])} A${f(r)} ${f(r)} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${f(end[0])} ${f(end[1])}`, closed: false, centre: [c[0] + (r + 26) * Math.cos(mid), c[1] + (r + 26) * Math.sin(mid) + 10] };
    }
    default:
  }
  const d = p.map((q, i) => `${i ? 'L' : 'M'}${f(q[0])} ${f(q[1])}`).join(' ') + (shape === 'polygon' ? ' Z' : '');
  if (shape === 'polygon') return { d, closed: true, centre: centroid(p) };
  const mid = p.length === 2 ? centroid(p) : p[Math.floor(p.length / 2)];
  return { d, closed: false, centre: [mid[0], mid[1] - 18] };
}

function pathLengthOf(p: Pt[]): number { let n = 0; for (let i = 1; i < p.length; i++) n += dist(p[i - 1], p[i]); return n; }

export function ShapeEl({ el }: ElProps<'shape.draw'>) {
  const c = el.cmd;
  const { d, closed, centre } = shapePath(c.shape, c.points as Pt[]);
  const progress = useProgress(el.bornAt, 700);
  const labelP = useProgress(el.bornAt, 300, 600);
  return (
    <g>
      <DrawnPath d={d} progress={progress} stroke={ink(c.colour)} fill={closed ? fillOf(c.fill) : 'none'} dashed={c.dashed} />
      {c.label && (
        <text x={centre[0]} y={centre[1] + (closed ? 11 : 0)} textAnchor="middle" fontFamily={HAND} fontSize={34} fontWeight={700} fill={ink(c.colour)} opacity={labelP}>{c.label}</text>
      )}
    </g>
  );
}

export function ArrowEl({ el }: ElProps<'arrow'>) {
  const c = el.cmd;
  const len = Math.max(1, dist(c.from, c.to));
  const duration = Math.min(900, 250 + len * 0.9);
  const progress = useProgress(el.bornAt, duration);
  const headP = useProgress(el.bornAt, 180, duration * 0.85);
  const ux = (c.to[0] - c.from[0]) / len, uy = (c.to[1] - c.from[1]) / len;
  const head = Math.min(26, len * 0.4);
  const wing = (sign: number): Pt => {
    const a = Math.atan2(uy, ux) + Math.PI + sign * 0.45;
    return [c.to[0] + head * Math.cos(a), c.to[1] + head * Math.sin(a)];
  };
  const w1 = wing(1), w2 = wing(-1);
  // Label sits beside the middle of the arrow, on the upper side.
  let nx = -uy, ny = ux; if (ny > 0 || (ny === 0 && nx > 0)) { nx = -nx; ny = -ny; }
  const mx = (c.from[0] + c.to[0]) / 2, my = (c.from[1] + c.to[1]) / 2;
  const vertical = Math.abs(ux) < 0.35;
  const colour = ink(c.colour);
  return (
    <g>
      <DrawnPath d={`M${f(c.from[0])} ${f(c.from[1])} L${f(c.to[0])} ${f(c.to[1])}`} progress={progress} stroke={colour} />
      <path d={`M${f(w1[0])} ${f(w1[1])} L${f(c.to[0])} ${f(c.to[1])} L${f(w2[0])} ${f(w2[1])}`} fill="none" stroke={colour} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" opacity={headP} />
      {c.label && (
        <text x={vertical ? mx + 16 : mx + nx * 16} y={vertical ? my + 10 : my + ny * 16} textAnchor={vertical ? 'start' : 'middle'} fontFamily={HAND} fontSize={32} fontWeight={700} fill={colour} opacity={headP}>{c.label}</text>
      )}
    </g>
  );
}

/** Smooths a freehand stroke with quadratic curves through the midpoints. */
export function strokePath(p: Pt[]): string {
  if (!p.length) return '';
  if (p.length < 3) return p.map((q, i) => `${i ? 'L' : 'M'}${f(q[0])} ${f(q[1])}`).join(' ') + (p.length === 1 ? ` L${f(p[0][0] + 0.1)} ${f(p[0][1])}` : '');
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 1; i < p.length - 1; i++) {
    const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2;
    d += ` Q${f(p[i][0])} ${f(p[i][1])} ${f(mx)} ${f(my)}`;
  }
  const last = p[p.length - 1];
  return d + ` L${f(last[0])} ${f(last[1])}`;
}

export function StrokeEl({ el }: ElProps<'stroke'>) {
  const c = el.cmd;
  const pts = c.points as Pt[];
  const progress = useProgress(el.bornAt, Math.min(1500, 200 + pathLengthOf(pts) * 1.2));
  return <DrawnPath d={strokePath(pts)} progress={progress} stroke={ink(c.colour)} width={c.width} />;
}
