import { useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { BOARD_W } from '../../shared/types';
import { useElapsed, clamp01 } from '../anim';
import { HAND, INK, ink } from '../colours';
import { MATH_STEP_GAP_MS, mathRowHeight } from '../layout';
import type { ElProps } from './types';

export function renderLatex(latex: string): string {
  try { return katex.renderToString(latex, { throwOnError: false, displayMode: false, output: 'html', strict: 'ignore' }); }
  catch { return latex.replace(/[<>&]/g, ''); }
}

export function MathEl({ el }: ElProps<'math.write'>) {
  const c = el.cmd;
  const steps = c.steps && c.steps.length ? c.steps : null;
  const html = useMemo(() => (steps ? steps.map((s) => renderLatex(s.latex)) : [renderLatex(c.latex ?? '')]), [steps, c.latex]);
  const total = steps ? steps.length * MATH_STEP_GAP_MS + 600 : 500;
  const elapsed = useElapsed(el.bornAt, total);
  const width = Math.max(240, BOARD_W - c.at[0] - 16);
  const height = steps ? steps.reduce((h, s) => h + mathRowHeight(c.size, s.latex), 0) + 12 : mathRowHeight(c.size, c.latex ?? '') + 12;
  return (
    <foreignObject x={c.at[0]} y={c.at[1]} width={width} height={height} style={{ overflow: 'visible' }}>
      <div style={{ fontSize: c.size * 0.82, color: ink(c.colour), lineHeight: 1.2, fontFamily: 'KaTeX_Main, serif' }}>
        {steps ? (
          <div data-measure="" style={{ display: 'inline-grid', gridTemplateColumns: 'max-content max-content', columnGap: c.size * 1.2, alignItems: 'center' }}>
            {steps.map((s, i) => {
              const t = elapsed - i * MATH_STEP_GAP_MS;
              const rowH = mathRowHeight(c.size, s.latex);
              const reason = s.reason ?? '';
              const shown = clamp01((t - 250) / Math.max(200, reason.length * 28)) * reason.length;
              return [
                <div key={`e${i}`} style={{ height: rowH, display: 'flex', alignItems: 'center', opacity: clamp01(t / 350), transform: `translateY(${(1 - clamp01(t / 350)) * 8}px)` }} dangerouslySetInnerHTML={{ __html: html[i] }} />,
                <div key={`r${i}`} style={{ fontFamily: HAND, fontSize: c.size * 0.85, color: INK.blue, whiteSpace: 'nowrap' }}>
                  <span>{reason.slice(0, Math.floor(shown))}</span><span style={{ opacity: 0 }}>{reason.slice(Math.floor(shown))}</span>
                </div>,
              ];
            })}
          </div>
        ) : (
          <span data-measure="" style={{ display: 'inline-flex', alignItems: 'center', height: mathRowHeight(c.size, c.latex ?? ''), opacity: clamp01(elapsed / 400) }} dangerouslySetInnerHTML={{ __html: html[0] }} />
        )}
      </div>
    </foreignObject>
  );
}
