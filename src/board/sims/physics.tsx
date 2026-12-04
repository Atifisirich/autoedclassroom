// Pendulum and projectile: real-time motion with the school formulas.
import { useClock } from '../anim';
import { INK, TINT } from '../colours';
import { Readout, fmt1, fmt2, numParam, type SimDef } from './kit';

const f = (n: number) => Math.round(n * 10) / 10;

export const pendulum: SimDef = {
  title: 'Pendulum',
  sliders: () => [
    { name: 'length', label: 'Length', min: 0.25, max: 2, step: 0.05, value: 1, unit: 'm' },
    { name: 'angle', label: 'Swing', min: 5, max: 40, step: 1, value: 20, unit: '°' },
  ],
  View({ el, w, h, vals }) {
    const t = useClock();
    const g = Math.max(0.5, numParam(el.cmd.params, 'gravity', 9.8));
    const L = vals.length, a0 = (vals.angle * Math.PI) / 180;
    const omega = Math.sqrt(g / L), period = (2 * Math.PI) / omega;
    const theta = a0 * Math.cos(omega * t);
    const px = Math.max(w * 0.66, w - 190), py = 34;
    const len = (L / 2) * (h - 104) + 30;
    const bx = px + len * Math.sin(theta), by = py + len * Math.cos(theta);
    const ex = (s: number) => px + len * Math.sin(s * a0), ey = (s: number) => py + len * Math.cos(s * a0);
    const swings = Math.floor(t / period);
    return (
      <g>
        <rect x={px - 90} y={py - 16} width={180} height={16} rx={3} fill="#c9b79c" stroke={INK.ink} strokeWidth={3} />
        {Array.from({ length: 7 }, (_, i) => <line key={i} x1={px - 80 + i * 25} y1={py - 16} x2={px - 68 + i * 25} y2={py - 28} stroke={INK.ink} strokeWidth={2.5} />)}
        <line x1={px} y1={py} x2={px} y2={py + len + 34} stroke={INK.grey} strokeWidth={2.5} strokeDasharray="8 8" />
        <path d={`M${f(ex(-1))} ${f(ey(-1))} A${f(len)} ${f(len)} 0 0 0 ${f(ex(1))} ${f(ey(1))}`} fill="none" stroke={INK.orange} strokeWidth={3} strokeDasharray="4 9" strokeLinecap="round" />
        <circle cx={ex(-1)} cy={ey(-1)} r={22} fill="none" stroke={INK.grey} strokeWidth={2} strokeDasharray="5 6" />
        <circle cx={ex(1)} cy={ey(1)} r={22} fill="none" stroke={INK.grey} strokeWidth={2} strokeDasharray="5 6" />
        <line x1={px} y1={py} x2={bx} y2={by} stroke={INK.ink} strokeWidth={3.5} strokeLinecap="round" />
        <circle cx={px} cy={py} r={6} fill={INK.ink} />
        <circle cx={bx} cy={by} r={24} fill={INK.blue} stroke={INK.ink} strokeWidth={3} />
        <circle cx={bx - 8} cy={by - 8} r={6} fill="rgba(255,255,255,.55)" />
        <Readout x={18} y={44} colour={INK.blue}>Length = {fmt2(L)} m</Readout>
        <Readout x={18} y={84}>One swing = {fmt2(period)} s</Readout>
        <Readout x={18} y={124} colour={INK.green} size={28}>Swings so far: {swings}</Readout>
        <Readout x={18} y={h - 14} colour={INK.grey} size={24}>T = 2π√(L ÷ g)</Readout>
      </g>
    );
  },
};

export const projectile: SimDef = {
  title: 'Throwing a ball',
  sliders: () => [
    { name: 'speed', label: 'Speed', min: 5, max: 30, step: 1, value: 20, unit: 'm/s' },
    { name: 'angle', label: 'Angle', min: 10, max: 80, step: 1, value: 45, unit: '°' },
  ],
  View({ el, w, h, vals }) {
    const t = useClock();
    const g = Math.max(0.5, numParam(el.cmd.params, 'gravity', 9.8));
    const v = vals.speed, a = (vals.angle * Math.PI) / 180;
    const vx = v * Math.cos(a), vy = v * Math.sin(a);
    const T = (2 * vy) / g, R = vx * T, H = (vy * vy) / (2 * g);
    const k = Math.min((w - 90) / 92, (h - 96) / 46);
    const ox = 48, oy = h - 46;
    const X = (m: number) => ox + m * k, Y = (m: number) => oy - m * k;
    const tt = Math.min(T, t % (T + 1.4));
    const at = (s: number): [number, number] => [X(vx * s), Y(vy * s - 0.5 * g * s * s)];
    const path = (until: number) => {
      const n = 40; let d = '';
      for (let i = 0; i <= n; i++) { const p = at((until * i) / n); d += `${i ? 'L' : 'M'}${f(p[0])} ${f(p[1])} `; }
      return d;
    };
    const [bx, by] = at(tt);
    const landed = tt >= T;
    const marks = Math.floor((w - ox - 30) / k / 10);
    return (
      <g>
        <rect x={0} y={oy} width={w} height={h - oy} fill={TINT.green} />
        <line x1={8} y1={oy} x2={w - 8} y2={oy} stroke={INK.green} strokeWidth={4} strokeLinecap="round" />
        {Array.from({ length: marks + 1 }, (_, i) => (
          <g key={i}>
            <line x1={X(i * 10)} y1={oy} x2={X(i * 10)} y2={oy + 9} stroke={INK.ink} strokeWidth={2.5} />
            <text x={X(i * 10)} y={oy + 32} textAnchor="middle" fontSize={20} fill={INK.grey} fontFamily="var(--font, sans-serif)">{i * 10}{i === marks ? ' m' : ''}</text>
          </g>
        ))}
        <path d={path(T)} fill="none" stroke={INK.grey} strokeWidth={3} strokeDasharray="6 9" strokeLinecap="round" />
        <path d={path(tt)} fill="none" stroke={INK.blue} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
        <line x1={X(R / 2)} y1={Y(H)} x2={X(R / 2)} y2={oy} stroke={INK.orange} strokeWidth={2.5} strokeDasharray="5 6" />
        <path d={`M${ox} ${oy} L${f(ox + 62 * Math.cos(a))} ${f(oy - 62 * Math.sin(a))}`} stroke={INK.red} strokeWidth={5} strokeLinecap="round" />
        <path d={`M${ox + 34} ${oy} A34 34 0 0 0 ${f(ox + 34 * Math.cos(a))} ${f(oy - 34 * Math.sin(a))}`} fill="none" stroke={INK.red} strokeWidth={2.5} />
        <circle cx={bx} cy={by - 11} r={13} fill={INK.red} stroke={INK.ink} strokeWidth={3} />
        {landed && <path d={`M${f(X(R))} ${oy - 4} l-9 -22 h18 Z`} fill={INK.green} stroke={INK.ink} strokeWidth={2} />}
        <Readout x={w - 16} y={40} anchor="end" colour={INK.blue}>Distance = {fmt1(R)} m</Readout>
        <Readout x={w - 16} y={78} anchor="end" colour={INK.orange}>Highest point = {fmt1(H)} m</Readout>
        <Readout x={w - 16} y={116} anchor="end" size={28}>Time in the air = {fmt1(T)} s</Readout>
      </g>
    );
  },
};
