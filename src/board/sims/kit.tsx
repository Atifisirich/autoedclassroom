// Shared pieces for the live simulations started by sim.start.
import type { ReactNode } from 'react';
import { HAND, INK } from '../colours';
import type { BoardElement, DrawableOf } from '../engine';
import type { StageCtx } from '../elements/types';

export type SimElement = BoardElement<DrawableOf<'sim.start'>>;
export interface SliderSpec { name: string; label: string; min: number; max: number; step: number; value: number; unit?: string }
/** `w` × `h` is the drawing area (the controls strip is already taken off). */
export interface SimViewProps { el: SimElement; w: number; h: number; vals: Record<string, number> }
export interface SimDef {
  title: string;
  /** Touch controls; the current value comes from the element's sliders, then its params, then `value`. */
  sliders(el: SimElement): SliderSpec[];
  View(props: SimViewProps): ReactNode;
}
export const SIM_CONTROLS_H = 64;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** A number from the command's params (accepts numeric text); `def` when missing or not a number. */
export function numParam(params: Record<string, unknown>, name: string, def: number): number {
  const raw = params[name];
  const v = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  return Number.isFinite(v) ? v : def;
}
/** Current values of the sliders: touched value → param → default, kept inside the slider's range. */
export function sliderValues(el: SimElement, specs: SliderSpec[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of specs) out[s.name] = clamp(el.sliders[s.name] ?? numParam(el.cmd.params, s.name, s.value), s.min, s.max);
  return out;
}
export const fmt1 = (v: number) => (Math.round(v * 10) / 10).toFixed(Math.abs(v) >= 100 || Number.isInteger(Math.round(v * 10) / 10) ? 0 : 1);
export const fmt2 = (v: number) => String(Math.round(v * 100) / 100);

export function SimControls({ el, ctx, specs, vals, x, y, w }: { el: SimElement; ctx: StageCtx; specs: SliderSpec[]; vals: Record<string, number>; x: number; y: number; w: number }) {
  return (
    <foreignObject x={x} y={y} width={w} height={SIM_CONTROLS_H}>
      <div className="board-sliders" style={{ fontSize: Math.max(17, Math.min(24, w / specs.length / 13)), gap: Math.min(32, w / 20) }}>
        {specs.map((s) => (
          <label key={s.name} className={`board-slider${w / specs.length < 420 ? ' stack' : ''}`}>
            <span>{s.label}: <b>{fmt2(vals[s.name])}{s.unit ? ` ${s.unit}` : ''}</b></span>
            <input type="range" min={s.min} max={s.max} step={s.step} value={vals[s.name]} aria-label={`Change ${s.label.toLowerCase()}`}
              onChange={(e) => ctx.engine.setSlider(el.id, s.name, Number(e.target.value))} />
          </label>
        ))}
      </div>
    </foreignObject>
  );
}

/** Handwritten read-out line. */
export function Readout(p: { x: number; y: number; children: ReactNode; colour?: string; size?: number; anchor?: 'start' | 'middle' | 'end' }) {
  return <text x={p.x} y={p.y} fontFamily={HAND} fontSize={p.size ?? 30} fontWeight={700} fill={p.colour ?? INK.ink} textAnchor={p.anchor ?? 'start'} stroke="#fffdf8" strokeWidth={5} paintOrder="stroke">{p.children}</text>;
}
