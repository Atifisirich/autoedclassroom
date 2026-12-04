// table.draw, numberline, venn, timeline
import { useElapsed, clamp01 } from '../anim';
import { HAND, INK, TINT, ink } from '../colours';
import { TABLE_ROW_H, numberLineExtent, wrapText } from '../layout';
import { DrawnPath } from './Shapes';
import { fmt } from './Graph';
import type { ElProps } from './types';

const f = (n: number) => Math.round(n * 10) / 10;

export function TableEl({ el }: ElProps<'table.draw'>) {
  const c = el.cmd;
  const cols = Math.max(1, ...c.rows.map((r) => r.length));
  const w = cols * c.colWidth, h = c.rows.length * TABLE_ROW_H;
  const elapsed = useElapsed(el.bornAt, 400 + c.rows.length * 260 + 300);
  const [x, y] = c.at;
  const grid = clamp01(elapsed / 400);
  return (
    <g>
      {c.header && c.rows.length > 0 && <rect x={x} y={y} width={w} height={TABLE_ROW_H} fill={TINT.blue} opacity={grid} />}
      <rect x={x} y={y} width={w} height={h} fill="none" stroke={INK.ink} strokeWidth={3} rx={6} opacity={grid} />
      {c.rows.slice(1).map((_, i) => <line key={`h${i}`} x1={x} x2={x + w * grid} y1={y + (i + 1) * TABLE_ROW_H} y2={y + (i + 1) * TABLE_ROW_H} stroke={INK.ink} strokeWidth={i === 0 && c.header ? 3 : 1.5} />)}
      {Array.from({ length: cols - 1 }, (_, i) => <line key={`v${i}`} x1={x + (i + 1) * c.colWidth} x2={x + (i + 1) * c.colWidth} y1={y} y2={y + h * grid} stroke={INK.ink} strokeWidth={1.5} />)}
      {c.rows.map((row, r) => {
        const o = clamp01((elapsed - 300 - r * 260) / 300);
        const head = c.header && r === 0;
        return row.map((cell, k) => {
          const size = Math.max(18, Math.min(head ? 32 : 31, (c.colWidth - 20) / (Math.max(1, cell.length) * 0.4)));
          return <text key={`${r}-${k}`} x={x + k * c.colWidth + c.colWidth / 2} y={y + r * TABLE_ROW_H + TABLE_ROW_H / 2 + size * 0.32} textAnchor="middle" fontFamily={HAND} fontSize={size} fontWeight={head ? 700 : 500} fill={head ? INK.blue : INK.ink} opacity={o}>{cell}</text>;
        });
      })}
    </g>
  );
}

export function NumberLineEl({ el }: ElProps<'numberline'>) {
  const c = el.cmd;
  const [x, y] = c.at;
  const span = c.max - c.min || 1;
  const px = (v: number) => x + ((v - c.min) / span) * c.width;
  const step = c.step > 0 ? c.step : 1;
  const all: number[] = [];
  for (let v = c.min, i = 0; v <= c.max + 1e-9 && i < 400; v += step, i++) all.push(Math.round(v * 1e6) / 1e6);
  const whole = step >= 1;
  const every = Math.max(1, Math.ceil(all.length / 26));
  const elapsed = useElapsed(el.bornAt, 700 + c.marks.length * 300 + c.jumps.length * 600 + 300);
  const line = clamp01(elapsed / 600);
  const ext = numberLineExtent(c);
  const marksBelow = c.jumps.length > 0;
  const jumpsAt = 700 + c.marks.length * 300;
  return (
    <g>
      <DrawnPath d={`M${x - 20} ${y} L${x + c.width + 20} ${y}`} progress={line} stroke={INK.ink} width={4} />
      <g opacity={clamp01((elapsed - 350) / 300)}>
        <path d={`M${x - 8} ${y - 9} L${x - 22} ${y} L${x - 8} ${y + 9} M${x + c.width + 8} ${y - 9} L${x + c.width + 22} ${y} L${x + c.width + 8} ${y + 9}`} fill="none" stroke={INK.ink} strokeWidth={4} strokeLinecap="round" />
        {all.map((v, i) => {
          const major = whole ? i % every === 0 : Number.isInteger(v);
          return (
            <g key={v}>
              <line x1={px(v)} x2={px(v)} y1={y - (major ? 14 : 9)} y2={y + (major ? 14 : 9)} stroke={INK.ink} strokeWidth={major ? 3.5 : 2.5} />
              {major && <text x={px(v)} y={y + 48} textAnchor="middle" fontFamily={HAND} fontSize={34} fontWeight={700} fill={INK.ink}>{fmt(v)}</text>}
            </g>
          );
        })}
      </g>
      {c.marks.map((m, i) => {
        const o = clamp01((elapsed - 700 - i * 300) / 250);
        return (
          <g key={`m${i}`} opacity={o}>
            <circle cx={px(m.value)} cy={y} r={11} fill={ink(m.colour ?? 'red')} stroke="#fff" strokeWidth={2.5} />
            {m.label && <text x={px(m.value)} y={marksBelow ? y + ext.below - 12 : y - 30} textAnchor="middle" fontFamily={HAND} fontSize={38} fontWeight={700} fill={ink(m.colour ?? 'red')}>{m.label}</text>}
          </g>
        );
      })}
      {c.jumps.map((j, i) => {
        const p = clamp01((elapsed - jumpsAt - i * 600) / 550);
        const a = px(j.from), b = px(j.to), top = y - Math.min(84, 34 + Math.abs(b - a) * 0.3);
        const dir = b >= a ? 1 : -1;
        return (
          <g key={`j${i}`}>
            <DrawnPath d={`M${f(a)} ${y - 16} Q${f((a + b) / 2)} ${f(2 * top - (y - 16))} ${f(b)} ${y - 16}`} progress={p} stroke={INK.blue} width={3.5} />
            <g opacity={clamp01((p - 0.8) / 0.2)}>
              <path d={`M${f(b - dir * 15)} ${y - 26} L${f(b)} ${y - 16} L${f(b - dir * 3)} ${y - 34}`} fill="none" stroke={INK.blue} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
              {j.label && <text x={(a + b) / 2} y={top - 12} textAnchor="middle" fontFamily={HAND} fontSize={32} fontWeight={700} fill={INK.blue}>{j.label}</text>}
            </g>
          </g>
        );
      })}
    </g>
  );
}

const SET_COLOURS = ['blue', 'orange', 'green'] as const;
export function VennEl({ el }: ElProps<'venn'>) {
  const c = el.cmd;
  const [x, y] = c.at, [w, h] = c.size;
  const three = c.sets.length === 3;
  const r = three ? Math.min(w * 0.27, (h - 50) * 0.31) : Math.min(w * 0.3, (h - 60) * 0.5);
  const cx = x + w / 2, cy = y + (three ? 50 + r : 56 + r);
  const centres: [number, number][] = three
    ? [[cx - r * 0.62, cy], [cx + r * 0.62, cy], [cx, cy + r * 1.05]]
    : [[cx - r * 0.62, cy], [cx + r * 0.62, cy]];
  const elapsed = useElapsed(el.bornAt, c.sets.length * 500 + 1200);
  const itemSize = Math.max(22, Math.min(30, r * 0.2));
  const list = (items: string[], px: number, py: number, o: number, colour: string) => items.map((it, i) => (
    <text key={`${px}-${i}`} x={px} y={py + (i - (items.length - 1) / 2) * itemSize * 1.15 + itemSize * 0.3} textAnchor="middle" fontFamily={HAND} fontSize={itemSize} fontWeight={500} fill={colour} opacity={o}>{it}</text>
  ));
  const itemsAt = c.sets.length * 500;
  const outer: [number, number][] = three
    ? [[centres[0][0] - r * 0.42, cy - r * 0.2], [centres[1][0] + r * 0.42, cy - r * 0.2], [cx, centres[2][1] + r * 0.45]]
    : [[centres[0][0] - r * 0.4, cy], [centres[1][0] + r * 0.4, cy]];
  const labelAt: [number, number, 'start' | 'middle' | 'end'][] = three
    ? [[centres[0][0] - r * 0.3, cy - r - 14, 'middle'], [centres[1][0] + r * 0.3, cy - r - 14, 'middle'], [cx + r + 16, centres[2][1] + r * 0.75, 'start']]
    : [[centres[0][0] - r * 0.2, cy - r - 16, 'middle'], [centres[1][0] + r * 0.2, cy - r - 16, 'middle']];
  return (
    <g>
      {c.sets.map((s, i) => {
        const p = clamp01((elapsed - i * 500) / 600);
        const [px, py] = centres[i];
        return (
          <g key={i}>
            <circle cx={px} cy={py} r={r} fill={TINT[SET_COLOURS[i]]} opacity={p} />
            <DrawnPath d={`M${f(px + r)} ${f(py)} A${f(r)} ${f(r)} 0 1 1 ${f(px - r)} ${f(py)} A${f(r)} ${f(r)} 0 1 1 ${f(px + r)} ${f(py)}`} progress={p} stroke={INK[SET_COLOURS[i]]} width={3.5} />
            <text x={labelAt[i][0]} y={labelAt[i][1]} textAnchor={labelAt[i][2]} fontFamily={HAND} fontSize={34} fontWeight={700} fill={INK[SET_COLOURS[i]]} opacity={p}>{s.label}</text>
            {list(s.items, outer[i][0], outer[i][1], clamp01((elapsed - itemsAt - i * 200) / 300), INK.ink)}
          </g>
        );
      })}
      {list(c.both, cx, three ? cy + r * 0.38 : cy, clamp01((elapsed - itemsAt - 700) / 300), INK.purple)}
    </g>
  );
}

export function TimelineEl({ el }: ElProps<'timeline'>) {
  const c = el.cmd;
  const [x, y] = c.at;
  const n = Math.max(1, c.events.length), slot = c.width / n;
  const elapsed = useElapsed(el.bornAt, 600 + n * 350 + 300);
  return (
    <g>
      <DrawnPath d={`M${x} ${y} L${x + c.width} ${y}`} progress={clamp01(elapsed / 600)} stroke={INK.ink} width={4} />
      <path d={`M${x + c.width - 14} ${y - 10} L${x + c.width} ${y} L${x + c.width - 14} ${y + 10}`} fill="none" stroke={INK.ink} strokeWidth={4} strokeLinecap="round" opacity={clamp01((elapsed - 500) / 200)} />
      {c.events.map((e, i) => {
        const px = x + slot * (i + 0.5);
        const o = clamp01((elapsed - 500 - i * 350) / 300);
        const lines = wrapText(e.label, 30, 'handwriting', slot - 24);
        return (
          <g key={i} opacity={o}>
            <circle cx={px} cy={y} r={10} fill={INK.blue} stroke="#fff" strokeWidth={2.5} />
            <text x={px} y={y - 24} textAnchor="middle" fontFamily={HAND} fontSize={36} fontWeight={700} fill={INK.blue}>{e.when}</text>
            {lines.map((l, k) => <text key={k} x={px} y={y + 48 + k * 36} textAnchor="middle" fontFamily={HAND} fontSize={30} fontWeight={500} fill={INK.ink}>{l}</text>)}
          </g>
        );
      })}
    </g>
  );
}
