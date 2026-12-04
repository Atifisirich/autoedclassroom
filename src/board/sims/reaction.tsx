// Particle model of a reaction: two kinds of particles move about; when an A meets a B they may join.
import { useEffect, useReducer, useRef } from 'react';
import { onFrame } from '../anim';
import { HAND, INK, TINT } from '../colours';
import { numParam, type SimDef } from './kit';

interface Particle { x: number; y: number; vx: number; vy: number; kind: 0 | 1 | 2; flash: number }
interface World { parts: Particle[]; last: number; doneFor: number; key: string }

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const R = [15, 15, 21];

function makeWorld(key: string, a: number, b: number, bw: number, bh: number, rand: () => number): World {
  const parts: Particle[] = [];
  for (let i = 0; i < a + b; i++) {
    const ang = rand() * Math.PI * 2;
    parts.push({ x: 24 + rand() * (bw - 48), y: 24 + rand() * (bh - 48), vx: Math.cos(ang), vy: Math.sin(ang), kind: i < a ? 0 : 1, flash: 0 });
  }
  return { parts, last: 0, doneFor: 0, key };
}
function step(world: World, dt: number, speed: number, chance: number, bw: number, bh: number, rand: () => number): void {
  const ps = world.parts;
  for (const p of ps) {
    const k = p.kind === 2 ? 0.7 : 1;
    p.x += p.vx * speed * k * dt; p.y += p.vy * speed * k * dt;
    const r = R[p.kind];
    if (p.x < r) { p.x = r; p.vx = Math.abs(p.vx); } else if (p.x > bw - r) { p.x = bw - r; p.vx = -Math.abs(p.vx); }
    if (p.y < r) { p.y = r; p.vy = Math.abs(p.vy); } else if (p.y > bh - r) { p.y = bh - r; p.vy = -Math.abs(p.vy); }
    p.flash = Math.max(0, p.flash - dt * 1.6);
  }
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const p = ps[i], q = ps[j];
      if (p.kind === 2 || q.kind === 2 || p.kind === q.kind) continue;
      if (Math.hypot(p.x - q.x, p.y - q.y) > R[0] + R[1]) continue;
      if (rand() < chance) {
        const ang = Math.atan2(p.vy + q.vy, p.vx + q.vx);
        ps[i] = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, vx: Math.cos(ang), vy: Math.sin(ang), kind: 2, flash: 1 };
        ps.splice(j, 1); j--;
      } else { // bounce apart without joining
        const nx = (p.x - q.x) || 1, ny = (p.y - q.y) || 0, n = Math.hypot(nx, ny);
        p.vx = nx / n; p.vy = ny / n; q.vx = -nx / n; q.vy = -ny / n;
        p.x += p.vx * 3; p.y += p.vy * 3; q.x += q.vx * 3; q.y += q.vy * 3;
      }
      if (ps[i].kind === 2) break;
    }
  }
}

const label = (v: unknown, def: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 8) : def);

export const reaction: SimDef = {
  title: 'Particles reacting',
  sliders: () => [{ name: 'temperature', label: 'Heat', min: 1, max: 10, step: 1, value: 5 }],
  View({ el, w, h, vals }) {
    const params = el.cmd.params;
    const a = Math.max(1, Math.min(16, Math.round(numParam(params, 'a', 8)))), b = Math.max(1, Math.min(16, Math.round(numParam(params, 'b', 8))));
    const reactants = Array.isArray(params.reactants) ? params.reactants : [];
    const names = [label(reactants[0], 'A'), label(reactants[1], 'B'), label(params.product, 'AB')];
    const bw = Math.max(120, w * 0.62 - 16), bh = Math.max(100, h - 28);
    const key = `${el.id}|${a}|${b}|${Math.round(bw)}|${Math.round(bh)}`;
    const rand = useRef<() => number>(() => 0.5);
    const world = useRef<World | null>(null);
    if (!world.current || world.current.key !== key) { rand.current = rng(hash(key)); world.current = makeWorld(key, a, b, bw, bh, rand.current); }
    const temp = useRef(vals.temperature); temp.current = vals.temperature;
    const [, force] = useReducer((n: number) => n + 1, 0);
    useEffect(() => onFrame((t) => {
      const wd = world.current; if (!wd) return;
      const dt = wd.last ? Math.min(0.05, (t - wd.last) / 1000) : 0; wd.last = t;
      step(wd, dt, 40 + temp.current * 26, 0.12 + temp.current * 0.085, bw, bh, rand.current);
      const left = [0, 1].map((k) => wd.parts.filter((p) => p.kind === k).length);
      if (left[0] === 0 || left[1] === 0) { wd.doneFor += dt; if (wd.doneFor > 3.5) world.current = makeWorld(key, a, b, bw, bh, rand.current); }
      force();
    }), [key, a, b, bw, bh]);
    const parts = world.current.parts;
    const counts = [0, 1, 2].map((k) => parts.filter((p) => p.kind === k).length);
    const fills = [INK.blue, INK.red, INK.green], tints = [TINT.blue, TINT.red, TINT.green];
    const px = bw + 34, barW = w - px - 14, max = Math.max(a, b);
    return (
      <g>
        <g transform="translate(14 14)">
          <rect x={0} y={0} width={bw} height={bh} rx={14} fill="#fffdf8" stroke={INK.ink} strokeWidth={3} />
          {parts.map((p, i) => (
            <g key={i}>
              {p.flash > 0 && <circle cx={p.x} cy={p.y} r={R[2] + 22 * (1 - p.flash)} fill="none" stroke={INK.orange} strokeWidth={4} opacity={p.flash} />}
              {p.kind === 2 ? (
                <g><circle cx={p.x - 9} cy={p.y} r={R[0] - 1} fill={fills[0]} stroke={INK.ink} strokeWidth={2} /><circle cx={p.x + 9} cy={p.y} r={R[1] - 1} fill={fills[1]} stroke={INK.ink} strokeWidth={2} /></g>
              ) : <circle cx={p.x} cy={p.y} r={R[p.kind]} fill={fills[p.kind]} stroke={INK.ink} strokeWidth={2} />}
            </g>
          ))}
        </g>
        {names.map((name, k) => {
          const y = 34 + k * 92;
          return (
            <g key={k}>
              <text x={px} y={y + 6} fontFamily={HAND} fontSize={32} fontWeight={700} fill={fills[k]}>{name}</text>
              <rect x={px} y={y + 18} width={barW} height={26} rx={8} fill={tints[k]} />
              <rect x={px} y={y + 18} width={Math.max(0, barW * Math.min(1, counts[k] / max))} height={26} rx={8} fill={fills[k]} />
              <text x={px + barW} y={y + 6} textAnchor="end" fontFamily={HAND} fontSize={32} fontWeight={700} fill={INK.ink}>{counts[k]}</text>
            </g>
          );
        })}
        <text x={px} y={34 + 3 * 92} fontFamily={HAND} fontSize={Math.min(25, barW / 8)} fontWeight={700} fill={INK.grey}>Hotter = faster</text>
      </g>
    );
  },
};
