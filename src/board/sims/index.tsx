// sim.start — live, touchable simulations drawn on the board.
import { useProgress } from '../anim';
import { HAND, INK } from '../colours';
import type { ElProps } from '../elements/types';
import { SIM_CONTROLS_H, SimControls, sliderValues, type SimDef } from './kit';
import { fractionPizza, numberBalance, placeValue } from './maths';
import { pendulum, projectile } from './physics';
import { reaction } from './reaction';

export const SIMS: Record<string, SimDef> = {
  pendulum, projectile, fraction_pizza: fractionPizza, place_value: placeValue, reaction, number_balance: numberBalance,
};
export const SIM_IDS = Object.keys(SIMS);

export function SimEl({ el, ctx }: ElProps<'sim.start'>) {
  const c = el.cmd;
  const def = SIMS[c.simId];
  const p = useProgress(el.bornAt, 450);
  const [x, y] = c.at, [w, h] = c.size;
  const specs = def ? def.sliders(el) : [];
  const vals = sliderValues(el, specs);
  const controls = ctx.interactive && specs.length > 0 && h > SIM_CONTROLS_H + 160;
  const viewH = controls ? h - SIM_CONTROLS_H : h;
  const clipId = `sim-${el.id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  return (
    <g opacity={p}>
      <rect x={x} y={y} width={w} height={h} rx={16} fill="#fffdf8" stroke="#d9d3c3" strokeWidth={2.5} />
      {def ? (
        <>
          <clipPath id={clipId}><rect x={0} y={0} width={w} height={viewH} rx={16} /></clipPath>
          <g transform={`translate(${x} ${y})`} clipPath={`url(#${clipId})`}><def.View el={el} w={w} h={viewH} vals={vals} /></g>
          {controls && <SimControls el={el} ctx={ctx} specs={specs} vals={vals} x={x} y={y + viewH} w={w} />}
        </>
      ) : (
        <text x={x + w / 2} y={y + h / 2} textAnchor="middle" fontFamily={HAND} fontSize={34} fill={INK.grey}>Activity: {String(c.simId).replace(/_/g, ' ')}</text>
      )}
    </g>
  );
}
