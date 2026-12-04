// Diagram library for diagram.insert: hand-authored, labelled line drawings.
import { useElapsed, clamp01 } from '../anim';
import type { ElProps } from '../elements/types';
import { animalCell, digestiveSystem, foodChain, heart, photosynthesis, plantCell } from './biology';
import { fractionBar, indiaMap, sentenceDiagram, triangleTypes } from './general';
import { DIAGRAM_H, DIAGRAM_W, INKC, type DiagramDef, type DiagramLabel } from './kit';
import { atom, simpleCircuit, waterCycle } from './science';

const ALL: DiagramDef[] = [plantCell, animalCell, heart, simpleCircuit, waterCycle, photosynthesis, digestiveSystem, atom, foodChain, triangleTypes, fractionBar, indiaMap, sentenceDiagram];
export const DIAGRAMS: Record<string, DiagramDef> = Object.fromEntries(ALL.map((d) => [d.id, d]));
export const DIAGRAM_IDS: string[] = ALL.map((d) => d.id);
/** The label names a diagram offers (use these in `labels` to show only some). */
export function diagramLabels(id: string): string[] { return DIAGRAMS[id]?.labels.map((l) => l.key) ?? []; }

const DRAW_MS = 1500, LABEL_MS = 260;
const norm = (s: string) => s.trim().toLowerCase();

function leaderStart(l: DiagramLabel): [number, number] {
  const a = l.anchor ?? 'start';
  if (a === 'end') return [l.at[0] + 5, l.at[1] - 7];
  if (a === 'start') return [l.at[0] - 5, l.at[1] - 7];
  return [l.at[0], l.to && l.to[1] > l.at[1] ? l.at[1] + 6 : l.at[1] - 22];
}

export function DiagramEl({ el }: ElProps<'diagram.insert'>) {
  const c = el.cmd;
  const def = DIAGRAMS[c.libraryId];
  const [x, y] = c.at, [w, h] = c.size;
  const wanted = c.labels.map(norm);
  const labels = def ? def.labels.filter((l) => !wanted.length || wanted.includes(norm(l.key)) || wanted.includes(norm(l.text ?? l.key))) : [];
  const elapsed = useElapsed(el.bornAt, DRAW_MS + labels.length * LABEL_MS + 300);
  if (!def) {
    return (
      <g>
        <rect x={x} y={y} width={w} height={h} rx={12} fill="none" stroke="#7b8794" strokeWidth={3} strokeDasharray="12 10" />
        <text x={x + w / 2} y={y + h / 2} textAnchor="middle" fontFamily="var(--hand, cursive)" fontSize={34} fill="#7b8794">Diagram: {c.libraryId.replace(/_/g, ' ')}</text>
      </g>
    );
  }
  const k = Math.min(w / DIAGRAM_W, h / DIAGRAM_H);
  const ox = x + (w - DIAGRAM_W * k) / 2, oy = y + (h - DIAGRAM_H * k) / 2;
  const clipId = `dg-${el.id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  const reveal = clamp01(elapsed / DRAW_MS);
  return (
    <g>
      {/* frame keeps the element's measured box equal to the size asked for */}
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="none" />
      <g transform={`translate(${ox} ${oy}) scale(${k})`} fontFamily="var(--hand, 'Caveat', cursive)">
        <clipPath id={clipId}><rect x={-10} y={-10} width={(DIAGRAM_W + 20) * reveal} height={DIAGRAM_H + 20} /></clipPath>
        <g clipPath={reveal < 1 ? `url(#${clipId})` : undefined}>{def.art}</g>
        {labels.map((l, i) => {
          const o = clamp01((elapsed - DRAW_MS - i * LABEL_MS) / LABEL_MS);
          const s = leaderStart(l);
          return (
            <g key={l.key} opacity={o}>
              {l.to && <><line x1={s[0]} y1={s[1]} x2={l.to[0]} y2={l.to[1]} stroke={INKC} strokeWidth={1.6} /><circle cx={l.to[0]} cy={l.to[1]} r={3.2} fill={INKC} /></>}
              <text x={l.at[0]} y={l.at[1]} textAnchor={l.anchor ?? 'start'} fontSize={22} fontWeight={700} fill="#1d4fc0" stroke="#fbf8ef" strokeWidth={4} paintOrder="stroke">{l.text ?? l.key}</text>
            </g>
          );
        })}
      </g>
    </g>
  );
}
