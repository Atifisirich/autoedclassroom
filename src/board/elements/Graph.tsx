import { useMemo } from 'react';
import { useElapsed, clamp01 } from '../anim';
import { HAND, PRINT, INK, ink } from '../colours';
import type { BoardColour } from '../engine';
import { compileExpr, type CompiledExpr } from '../expr';
import { SLIDER_ROW_H } from '../layout';
import type { ElProps } from './types';

const SAMPLES = 180;
const FN_MS = 1400, FN_STAGGER_MS = 500;
const FN_COLOURS: BoardColour[] = ['blue', 'red', 'green', 'purple', 'orange'];
const f = (n: number) => Math.round(n * 10) / 10;

export function niceStep(range: number, target = 8): number {
  const raw = Math.abs(range) / target;
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}
export function ticks(min: number, max: number, step: number): number[] {
  const out: number[] = [];
  for (let v = Math.ceil(min / step - 1e-9) * step, i = 0; v <= max + 1e-9 && i < 200; v += step, i++) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}
export const fmt = (v: number) => String(Math.round(v * 100) / 100);

export function GraphEl({ el, ctx }: ElProps<'graph.plot'>) {
  const c = el.cmd;
  const [x0, y0] = c.at;
  const left = x0 + 52, top = y0 + 14, pw = Math.max(60, c.size[0] - 70), ph = Math.max(60, c.size[1] - 58);
  const [xmin, xmax] = c.axes.x, [ymin, ymax] = c.axes.y;
  const sx = (x: number) => left + ((x - xmin) / (xmax - xmin || 1)) * pw;
  const sy = (y: number) => top + ph - ((y - ymin) / (ymax - ymin || 1)) * ph;
  const names = c.sliders.map((s) => s.name);
  const compiled = useMemo<(CompiledExpr | null)[]>(
    () => c.fns.map((fn) => { try { return compileExpr(fn.expr, ['x', ...names]); } catch { return null; } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [c.fns, names.join(',')],
  );
  const vars: Record<string, number> = {};
  for (const s of c.sliders) vars[s.name] = el.sliders[s.name] ?? s.value;
  const total = 500 + c.fns.length * FN_STAGGER_MS + FN_MS + c.points.length * 250 + 300;
  const elapsed = useElapsed(el.bornAt, total);
  const xStep = niceStep(xmax - xmin, Math.max(4, Math.round(pw / 70))), yStep = niceStep(ymax - ymin, Math.max(4, Math.round(ph / 60)));
  const xt = ticks(xmin, xmax, xStep), yt = ticks(ymin, ymax, yStep);
  const axisY = sy(Math.max(ymin, Math.min(ymax, 0))), axisX = sx(Math.max(xmin, Math.min(xmax, 0)));
  const clipId = `clip-${el.id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  const frame = clamp01(elapsed / 450);
  const span = ymax - ymin || 1;

  const curves = compiled.map((fn, i) => {
    if (!fn) return '';
    const shown = Math.ceil(clamp01((elapsed - 450 - i * FN_STAGGER_MS) / FN_MS) * SAMPLES);
    let d = '', pen = false;
    for (let k = 0; k <= shown; k++) {
      const x = xmin + ((xmax - xmin) * k) / SAMPLES;
      const y = fn({ ...vars, x });
      if (!Number.isFinite(y) || y < ymin - span * 2 || y > ymax + span * 2) { pen = false; continue; }
      d += `${pen ? 'L' : 'M'}${f(sx(x))} ${f(sy(y))} `; pen = true;
    }
    return d;
  });
  const pointsAt = 450 + c.fns.length * FN_STAGGER_MS + (c.fns.length ? FN_MS : 0);

  return (
    <g>
      <rect x={left} y={top} width={pw} height={ph} fill="#fffdf8" stroke="#d9d3c3" strokeWidth={2} rx={4} opacity={frame} />
      <g opacity={frame}>
        {xt.map((v) => <line key={`gx${v}`} x1={sx(v)} x2={sx(v)} y1={top} y2={top + ph} stroke="#e6e1d3" strokeWidth={1.5} />)}
        {yt.map((v) => <line key={`gy${v}`} x1={left} x2={left + pw} y1={sy(v)} y2={sy(v)} stroke="#e6e1d3" strokeWidth={1.5} />)}
        <line x1={left} x2={left + pw} y1={axisY} y2={axisY} stroke={INK.ink} strokeWidth={3} />
        <line x1={axisX} x2={axisX} y1={top} y2={top + ph} stroke={INK.ink} strokeWidth={3} />
        <path d={`M${left + pw - 12} ${axisY - 7} L${left + pw} ${axisY} L${left + pw - 12} ${axisY + 7}`} fill="none" stroke={INK.ink} strokeWidth={3} />
        <path d={`M${axisX - 7} ${top + 12} L${axisX} ${top} L${axisX + 7} ${top + 12}`} fill="none" stroke={INK.ink} strokeWidth={3} />
        {xt.filter((v) => v !== 0).map((v) => <text key={`tx${v}`} x={sx(v)} y={Math.min(top + ph + 26, axisY + 26)} textAnchor="middle" fontFamily={PRINT} fontSize={20} fill={INK.grey}>{fmt(v)}</text>)}
        {yt.filter((v) => v !== 0).map((v) => <text key={`ty${v}`} x={Math.max(left - 8, axisX - 8)} y={sy(v) + 7} textAnchor="end" fontFamily={PRINT} fontSize={20} fill={INK.grey}>{fmt(v)}</text>)}
        <text x={left + pw - 6} y={axisY - 12} textAnchor="end" fontFamily={PRINT} fontStyle="italic" fontSize={24} fill={INK.ink}>x</text>
        <text x={axisX + 12} y={top + 24} fontFamily={PRINT} fontStyle="italic" fontSize={24} fill={INK.ink}>y</text>
      </g>
      <clipPath id={clipId}><rect x={left} y={top} width={pw} height={ph} /></clipPath>
      <g clipPath={`url(#${clipId})`}>
        {curves.map((d, i) => d && <path key={i} d={d} fill="none" stroke={ink(c.fns[i].colour ?? FN_COLOURS[i % FN_COLOURS.length])} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />)}
        {c.points.map((p, i) => {
          const o = clamp01((elapsed - pointsAt - i * 250) / 250);
          const px = sx(p.x), py = sy(p.y);
          const flip = px > left + pw - 150;
          return (
            <g key={i} opacity={o}>
              <circle cx={px} cy={py} r={9} fill={INK.red} stroke="#fff" strokeWidth={2.5} />
              {p.label && <text x={px + (flip ? -14 : 14)} y={py - 12} textAnchor={flip ? 'end' : 'start'} fontFamily={HAND} fontSize={30} fontWeight={700} fill={INK.red} stroke="#fffdf8" strokeWidth={5} paintOrder="stroke">{p.label}</text>}
            </g>
          );
        })}
      </g>
      {c.fns.map((fn, i) => (
        <text key={`l${i}`} x={left + 14} y={top + 34 + i * 34} fontFamily={HAND} fontSize={32} fontWeight={700} fill={ink(fn.colour ?? FN_COLOURS[i % FN_COLOURS.length])} stroke="#fffdf8" strokeWidth={6} paintOrder="stroke" opacity={clamp01((elapsed - 450 - i * FN_STAGGER_MS) / 300)}>
          {fn.label ?? fn.expr}
        </text>
      ))}
      {c.sliders.length > 0 && (ctx.interactive ? (
        <foreignObject x={x0} y={y0 + c.size[1]} width={c.size[0]} height={SLIDER_ROW_H}>
          <div className="board-sliders">
            {c.sliders.map((s) => (
              <label key={s.name} className="board-slider">
                <span><i>{s.name}</i> = {fmt(vars[s.name])}</span>
                <input type="range" min={s.min} max={s.max} step={s.step} value={vars[s.name]} aria-label={`Change ${s.name}`}
                  onChange={(e) => ctx.engine.setSlider(el.id, s.name, Number(e.target.value))} />
              </label>
            ))}
          </div>
        </foreignObject>
      ) : (
        <text x={x0 + c.size[0] / 2} y={y0 + c.size[1] + 40} textAnchor="middle" fontFamily={HAND} fontSize={34} fontWeight={700} fill={INK.blue}>
          {c.sliders.map((s) => `${s.name} = ${fmt(vars[s.name])}`).join('     ')}
        </text>
      ))}
    </g>
  );
}
