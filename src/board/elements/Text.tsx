import { useElapsed } from '../anim';
import { HAND, PRINT, ink } from '../colours';
import { LINE_HEIGHT, wrapText } from '../layout';
import type { ElProps } from './types';

/** Characters written per second at speed 1. */
export const WRITE_CPS = 30;

/** One line that appears left to right, character by character (layout is fixed from the start). */
export function WrittenLine(props: { text: string; shown: number; x: number; y: number; size: number; fill: string; hand?: boolean; anchor?: 'start' | 'middle' | 'end'; weight?: number }) {
  const { text, shown, x, y, size, fill, hand = true, anchor = 'start', weight } = props;
  const full = Math.max(0, Math.min(text.length, Math.floor(shown)));
  const frac = Math.max(0, Math.min(1, shown - full));
  return (
    <text x={x} y={y} fontFamily={hand ? HAND : PRINT} fontSize={size} fontWeight={weight ?? (hand ? (size >= 52 ? 700 : 500) : 500)} fill={fill} textAnchor={anchor} style={{ whiteSpace: 'pre' }}>
      {full >= text.length ? text : (<>
        <tspan>{text.slice(0, full)}</tspan>
        <tspan opacity={frac}>{text.slice(full, full + 1)}</tspan>
        <tspan opacity={0}>{text.slice(full + 1)}</tspan>
      </>)}
    </text>
  );
}

export function TextEl({ el }: ElProps<'text.write'>) {
  const c = el.cmd;
  const hand = c.style === 'handwriting';
  const lines = wrapText(c.content, c.size, c.style, c.width);
  const total = lines.reduce((n, l) => n + l.length, 0);
  const duration = (total / (WRITE_CPS * Math.max(0.1, c.speed))) * 1000;
  const elapsed = useElapsed(el.bornAt, duration);
  let left = duration > 0 ? (elapsed / duration) * total : total;
  return (
    <g>
      {lines.map((line, i) => {
        const shown = Math.max(0, Math.min(line.length, left));
        left -= line.length;
        return <WrittenLine key={i} text={line} shown={shown} x={c.at[0]} y={c.at[1] + c.size * 0.86 + i * c.size * LINE_HEIGHT} size={c.size} fill={ink(c.colour)} hand={hand} />;
      })}
    </g>
  );
}
