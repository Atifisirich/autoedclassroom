// Fraction pizza, place-value blocks and the number balance.
import { useElapsed, useSmooth, clamp01 } from '../anim';
import { HAND, INK, TINT } from '../colours';
import { Readout, numParam, type SimDef } from './kit';

const f = (n: number) => Math.round(n * 10) / 10;
const int = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

function wedge(cx: number, cy: number, r: number, a0: number, a1: number): string {
  if (a1 - a0 >= Math.PI * 2 - 1e-6) return `M${cx - r} ${cy} A${r} ${r} 0 1 1 ${cx + r} ${cy} A${r} ${r} 0 1 1 ${cx - r} ${cy} Z`;
  const p = (a: number) => `${f(cx + r * Math.sin(a))} ${f(cy - r * Math.cos(a))}`;
  return `M${cx} ${cy} L${p(a0)} A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)} Z`;
}

export const fractionPizza: SimDef = {
  title: 'Fraction pizza',
  sliders: (el) => {
    const d = int(el.sliders.denominator ?? numParam(el.cmd.params, 'denominator', 8), 1, 12);
    return [
      { name: 'numerator', label: 'Slices taken', min: 0, max: d, step: 1, value: Math.min(3, d) },
      { name: 'denominator', label: 'Equal slices', min: 1, max: 12, step: 1, value: 8 },
    ];
  },
  View({ el, w, h, vals }) {
    const d = int(vals.denominator, 1, 12), n = int(vals.numerator, 0, d);
    const entry = clamp01(useElapsed(el.bornAt, 500 + n * 220) / (500 + n * 220));
    const shown = useSmooth(n, 7) * (entry < 1 ? entry : 1);
    const r = Math.min(h / 2 - 22, w * 0.25), cx = 26 + r, cy = h / 2;
    const step = (Math.PI * 2) / d;
    const side = w - cx - r - 24, tx = cx + r + 18 + side / 2;
    return (
      <g>
        <circle cx={cx} cy={cy} r={r + 12} fill="#e2b574" stroke="#9a6a2c" strokeWidth={3} />
        <circle cx={cx} cy={cy} r={r} fill="#fbeecb" />
        {Array.from({ length: d }, (_, i) => {
          const part = clamp01(shown - i);
          if (part <= 0) return null;
          const mid = (i + 0.5) * step;
          return (
            <g key={i}>
              <path d={wedge(cx, cy, r, i * step, i * step + step * part)} fill="#f4a63a" />
              {part > 0.9 && d <= 10 && <circle cx={cx + r * 0.62 * Math.sin(mid)} cy={cy - r * 0.62 * Math.cos(mid)} r={Math.min(13, r * 0.09)} fill="#c8402f" stroke="#8f2a1e" strokeWidth={2} />}
            </g>
          );
        })}
        {d > 1 && Array.from({ length: d }, (_, i) => <line key={i} x1={cx} y1={cy} x2={cx + r * Math.sin(i * step)} y2={cy - r * Math.cos(i * step)} stroke="#9a6a2c" strokeWidth={3} strokeLinecap="round" />)}
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="#9a6a2c" strokeWidth={3} />
        <text x={tx} y={cy - 26} textAnchor="middle" fontFamily={HAND} fontSize={104} fontWeight={700} fill={INK.orange}>{n}</text>
        <line x1={tx - 52} y1={cy - 6} x2={tx + 52} y2={cy - 6} stroke={INK.ink} strokeWidth={6} strokeLinecap="round" />
        <text x={tx} y={cy + 84} textAnchor="middle" fontFamily={HAND} fontSize={104} fontWeight={700} fill={INK.ink}>{d}</text>
        <Readout x={tx} y={Math.min(h - 16, cy + 140)} anchor="middle" size={Math.max(18, Math.min(30, side / 7.6))} colour={INK.blue}>{n} of {d} equal {d === 1 ? 'part' : 'parts'}</Readout>
      </g>
    );
  },
};

const PLACES = [
  { name: 'Ones', colour: 'green' as const, value: 1 },
  { name: 'Tens', colour: 'blue' as const, value: 10 },
  { name: 'Hundreds', colour: 'orange' as const, value: 100 },
  { name: 'Thousands', colour: 'purple' as const, value: 1000 },
];
function Block({ place, x, y, s }: { place: number; x: number; y: number; s: number }) {
  const colour = INK[PLACES[place].colour], tint = TINT[PLACES[place].colour];
  if (place === 0) return <rect x={x} y={y} width={s / 4} height={s / 4} rx={2} fill={tint} stroke={colour} strokeWidth={2.5} />;
  if (place === 1) {
    const u = s / 10;
    return <g><rect x={x} y={y} width={u * 1.6} height={s} rx={2} fill={tint} stroke={colour} strokeWidth={2.5} />{Array.from({ length: 9 }, (_, i) => <line key={i} x1={x} x2={x + u * 1.6} y1={y + (i + 1) * u} y2={y + (i + 1) * u} stroke={colour} strokeWidth={1.2} />)}</g>;
  }
  const u = s / 10;
  return (
    <g>
      {place === 3 && <path d={`M${x} ${y} l${s * 0.18} ${-s * 0.18} h${s} v${s} l${-s * 0.18} ${s * 0.18} M${x + s} ${y} l${s * 0.18} ${-s * 0.18}`} fill={tint} stroke={colour} strokeWidth={2.5} strokeLinejoin="round" />}
      <rect x={x} y={y} width={s} height={s} rx={2} fill={place === 3 ? '#fffdf8' : tint} stroke={colour} strokeWidth={2.5} />
      {place === 3 && <rect x={x} y={y} width={s} height={s} rx={2} fill={tint} />}
      {Array.from({ length: 9 }, (_, i) => <path key={i} d={`M${x + (i + 1) * u} ${y} v${s} M${x} ${y + (i + 1) * u} h${s}`} stroke={colour} strokeWidth={0.9} opacity={0.75} />)}
    </g>
  );
}

export const placeValue: SimDef = {
  title: 'Place value',
  sliders: () => [{ name: 'number', label: 'Number', min: 0, max: 999, step: 1, value: 345 }],
  View({ el, w, h, vals }) {
    const number = int(el.sliders.number ?? numParam(el.cmd.params, 'number', vals.number), 0, 9999);
    const cols = number >= 1000 ? 4 : 3;
    const elapsed = useElapsed(el.bornAt, 2600);
    const cw = w / cols, top = 58, areaH = h - top - 118;
    const digits = Array.from({ length: cols }, (_, i) => Math.floor(number / PLACES[cols - 1 - i].value) % 10);
    // Big blocks when there are few of them: flats sit 2 or 3 to a row.
    const mostFlats = Math.max(1, ...digits.slice(0, cols - 2));
    const flatsPerRow = mostFlats <= 4 ? 2 : 3;
    const s = Math.max(20, Math.min((cw - 30) / flatsPerRow - 8, areaH / Math.ceil(mostFlats / flatsPerRow) - 8, (cw - 30) / 2.6, 120));
    const parts = digits.map((dg, i) => dg * PLACES[cols - 1 - i].value).filter((v) => v > 0);
    let order = 0;
    return (
      <g>
        {digits.map((dg, i) => {
          const place = cols - 1 - i, x0 = i * cw, colour = INK[PLACES[place].colour];
          return (
            <g key={place}>
              {i > 0 && <line x1={x0} y1={12} x2={x0} y2={h - 62} stroke="#d9d3c3" strokeWidth={2.5} />}
              <text x={x0 + cw / 2} y={38} textAnchor="middle" fontFamily={HAND} fontSize={32} fontWeight={700} fill={colour}>{PLACES[place].name}</text>
              {Array.from({ length: dg }, (_, k) => {
                const o = clamp01((elapsed - 300 - order++ * 70) / 220);
                const perRow = place === 1 ? 9 : place === 0 ? 3 : flatsPerRow;
                const gap = place === 1 ? s * 0.16 + 5 : place === 0 ? s / 4 + 8 : s + 8;
                const rowH = place === 0 ? s / 4 + 8 : s + 8;
                const count = Math.min(dg, perRow);
                const rowW = (count - 1) * gap + (place === 1 ? s * 0.16 : place === 0 ? s / 4 : s);
                const bx = x0 + cw / 2 - rowW / 2 + (k % perRow) * gap, by = top + 8 + Math.floor(k / perRow) * rowH;
                return <g key={k} opacity={o} transform={`translate(0 ${(1 - o) * -10})`}><Block place={place} x={bx} y={by} s={s} /></g>;
              })}
              <text x={x0 + cw / 2} y={h - 72} textAnchor="middle" fontFamily={HAND} fontSize={64} fontWeight={700} fill={colour}>{dg}</text>
            </g>
          );
        })}
        <line x1={10} y1={h - 60} x2={w - 10} y2={h - 60} stroke="#d9d3c3" strokeWidth={2.5} />
        <text x={w / 2} y={h - 18} textAnchor="middle" fontFamily={HAND} fontSize={38} fontWeight={700} fill={INK.ink}>{number} = {parts.length ? parts.join(' + ') : '0'}</text>
      </g>
    );
  },
};

function weightsOf(raw: unknown, def: number[]): number[] {
  if (Array.isArray(raw)) { const list = raw.map(Number).filter((v) => Number.isFinite(v) && v > 0); return list.length ? list.slice(0, 6) : def; }
  const v = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
  return Number.isFinite(v) ? (v > 0 ? [v] : []) : def;
}
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

export const numberBalance: SimDef = {
  title: 'Number balance',
  sliders: (el) => [
    { name: 'left', label: 'Left side', min: 0, max: 20, step: 1, value: sum(weightsOf(el.cmd.params.left, [3, 4])) },
    { name: 'right', label: 'Right side', min: 0, max: 20, step: 1, value: sum(weightsOf(el.cmd.params.right, [5])) },
  ],
  View({ el, w, h, vals }) {
    // Weights listed in the command are shown one by one until a side is changed by touch.
    const side = (name: 'left' | 'right', def: number[]) => {
      const listed = weightsOf(el.cmd.params[name], def);
      return el.sliders[name] === undefined || vals[name] === sum(listed) ? listed : vals[name] > 0 ? [vals[name]] : [];
    };
    const left = side('left', [3, 4]), right = side('right', [5]);
    const L = sum(left), R = sum(right);
    const tilt = useSmooth(Math.max(-13, Math.min(13, (R - L) * 2.6)), 5);
    const cx = w / 2, py = 134, panW = Math.min(104, w * 0.17), arm = Math.min(w * 0.5 - panW - 14, 260), drop = Math.max(60, h - py - 120);
    const rad = (tilt * Math.PI) / 180;
    const end = (sign: number): [number, number] => [cx + sign * arm * Math.cos(rad), py + sign * arm * Math.sin(rad)];
    const sign = L === R ? '=' : L < R ? '<' : '>';
    const colour = L === R ? INK.green : INK.red;
    const pan = (p: [number, number], list: number[], tint: string, stroke: string) => {
      const bw = Math.min(58, (panW * 1.8) / Math.max(1, list.length) - 6), y = p[1] + drop;
      return (
        <g>
          <path d={`M${f(p[0])} ${f(p[1])} L${f(p[0] - panW * 0.75)} ${f(y)} M${f(p[0])} ${f(p[1])} L${f(p[0] + panW * 0.75)} ${f(y)}`} stroke={INK.ink} strokeWidth={2.5} fill="none" />
          <path d={`M${f(p[0] - panW)} ${f(y)} h${f(panW * 2)} q-12 24 -40 24 h${f(-(panW * 2 - 80))} q-28 0 -40 -24 Z`} fill="#e9e3d2" stroke={INK.ink} strokeWidth={3} strokeLinejoin="round" />
          {list.map((v, i) => {
            const bh = Math.min(74, 34 + v * 3);
            const bx = p[0] - (list.length * (bw + 6) - 6) / 2 + i * (bw + 6);
            return (
              <g key={i}>
                <rect x={bx} y={y - bh} width={bw} height={bh} rx={6} fill={tint} stroke={stroke} strokeWidth={3} />
                <text x={bx + bw / 2} y={y - bh / 2 + 11} textAnchor="middle" fontFamily={HAND} fontSize={Math.min(34, bw * 0.7)} fontWeight={700} fill={stroke}>{v}</text>
              </g>
            );
          })}
        </g>
      );
    };
    const l = end(-1), r = end(1);
    return (
      <g>
        <text x={cx} y={60} textAnchor="middle" fontFamily={HAND} fontSize={Math.min(66, w / 9)} fontWeight={700} fill={colour}>
          <tspan fill={INK.blue}>{left.length > 1 ? `${left.join(' + ')}` : L}</tspan><tspan dx={22}>{sign}</tspan><tspan dx={22} fill={INK.orange}>{right.length > 1 ? `${right.join(' + ')}` : R}</tspan>
        </text>
        <path d={`M${cx} ${py} L${cx - 46} ${h - 16} H${cx + 46} Z`} fill="#c9b79c" stroke={INK.ink} strokeWidth={3} strokeLinejoin="round" />
        <line x1={cx - 90} y1={h - 16} x2={cx + 90} y2={h - 16} stroke={INK.ink} strokeWidth={5} strokeLinecap="round" />
        {pan(l, left, TINT.blue, INK.blue)}
        {pan(r, right, TINT.orange, INK.orange)}
        <line x1={l[0]} y1={l[1]} x2={r[0]} y2={r[1]} stroke={INK.ink} strokeWidth={9} strokeLinecap="round" />
        <circle cx={cx} cy={py} r={11} fill={colour} stroke={INK.ink} strokeWidth={3} />
        <Readout x={cx} y={98} anchor="middle" size={28} colour={colour}>{L === R ? 'Balanced' : L < R ? 'Right side is heavier' : 'Left side is heavier'}</Readout>
      </g>
    );
  },
};
