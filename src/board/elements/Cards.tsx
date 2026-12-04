// image.insert, poll.show, student_work.show, recap.build
import { useState } from 'react';
import { BOARD_W } from '../../shared/types';
import { useElapsed, useProgress, clamp01 } from '../anim';
import { HAND, PRINT, INK, TINT } from '../colours';
import { LINE_HEIGHT, STUDENT_CARD, pollCardSize, wrapText } from '../layout';
import { strokePath } from './Shapes';
import { WrittenLine, WRITE_CPS } from './Text';
import type { ElProps } from './types';

const svgAsset = (body: string) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">${body}</svg>`)}`;
/** Small built-in pictures usable as image.insert assetId (anything else is treated as a URL). */
export const BOARD_ASSETS: Record<string, string> = {
  leaf: svgAsset('<rect width="400" height="300" fill="#f3faf2"/><path d="M70 235 C60 120 150 45 330 50 C335 190 250 270 110 250 Z" fill="#7cc77a" stroke="#2d7a3a" stroke-width="6"/><path d="M70 235 C140 190 230 120 320 60 M150 180 l-8 -60 M150 180 l62 12 M210 136 l-6 -52 M210 136 l60 8" fill="none" stroke="#2d7a3a" stroke-width="5" stroke-linecap="round"/>'),
  ship: svgAsset('<rect width="400" height="300" fill="#eef6fd"/><path d="M0 215 q25 -16 50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 V300 H0 Z" fill="#8ec5ee"/><path d="M60 165 H340 L300 222 H95 Z" fill="#c9503f" stroke="#1b2430" stroke-width="5" stroke-linejoin="round"/><rect x="140" y="112" width="130" height="53" fill="#fff" stroke="#1b2430" stroke-width="5"/><rect x="185" y="68" width="34" height="44" fill="#f2b84b" stroke="#1b2430" stroke-width="5"/><circle cx="165" cy="138" r="8" fill="#8ec5ee" stroke="#1b2430" stroke-width="3"/><circle cx="205" cy="138" r="8" fill="#8ec5ee" stroke="#1b2430" stroke-width="3"/><circle cx="245" cy="138" r="8" fill="#8ec5ee" stroke="#1b2430" stroke-width="3"/>'),
  bulb: svgAsset('<rect width="400" height="300" fill="#fffaf0"/><path d="M200 40 a78 78 0 0 1 46 141 v29 h-92 v-29 A78 78 0 0 1 200 40 Z" fill="#ffe27a" stroke="#1b2430" stroke-width="6"/><path d="M158 222 h84 M162 240 h76 M176 258 h48" stroke="#1b2430" stroke-width="7" stroke-linecap="round"/><path d="M178 180 l10 -58 l12 26 l12 -26 l10 58" fill="none" stroke="#e07b1a" stroke-width="5" stroke-linejoin="round"/>'),
};

export function ImageEl({ el }: ElProps<'image.insert'>) {
  const c = el.cmd;
  const [failed, setFailed] = useState(false);
  const p = useProgress(el.bornAt, 500);
  const [x, y] = c.at, [w, h] = c.size;
  const href = BOARD_ASSETS[c.assetId] ?? c.assetId;
  const usable = /^(https?:|data:image\/|blob:|\/)/.test(href);
  return (
    <g opacity={p}>
      <rect x={x} y={y} width={w} height={h} rx={10} fill="#fff" stroke={INK.ink} strokeWidth={3} />
      {usable && !failed ? (
        <image href={href} x={x + 8} y={y + 8} width={Math.max(1, w - 16)} height={Math.max(1, h - 16)} preserveAspectRatio="xMidYMid meet" onError={() => setFailed(true)} />
      ) : (
        <g>
          <rect x={x + 8} y={y + 8} width={Math.max(1, w - 16)} height={Math.max(1, h - 16)} rx={6} fill={TINT.grey} />
          <path d={`M${x + w / 2 - 44} ${y + h / 2 + 26} l30 -40 l22 26 l14 -16 l24 30 Z`} fill="none" stroke={INK.grey} strokeWidth={4} strokeLinejoin="round" />
          <circle cx={x + w / 2 + 26} cy={y + h / 2 - 26} r={9} fill="none" stroke={INK.grey} strokeWidth={4} />
          <text x={x + w / 2} y={y + h / 2 + 62} textAnchor="middle" fontFamily={PRINT} fontSize={20} fill={INK.grey}>Picture not available</text>
        </g>
      )}
      {c.caption && <text x={x + w / 2} y={y + h + 34} textAnchor="middle" fontFamily={HAND} fontSize={32} fontWeight={500} fill={INK.ink}>{c.caption}</text>}
    </g>
  );
}

const LETTERS = 'ABCDEFGH';
export function PollEl({ el, ctx }: ElProps<'poll.show'>) {
  const c = el.cmd;
  const q = ctx.questions?.[c.questionId];
  const tally = ctx.pollTally ?? null;
  const p = useProgress(el.bornAt, 450);
  const text = q?.text ?? 'Answer the question on your tablet.';
  const lines = wrapText(text, 30, 'print', 700);
  const options = q?.options ?? [];
  const { w, h } = pollCardSize(options.length, lines.length);
  const [x, y] = c.at;
  const oy = y + 88 + lines.length * 40;
  const count = (opt: string, i: number) => tally ? (tally.counts[opt] ?? tally.counts[String(i)] ?? tally.counts[LETTERS[i]] ?? 0) : 0;
  return (
    <g opacity={p} transform={`translate(0 ${(1 - p) * 14})`}>
      <rect x={x} y={y} width={w} height={h} rx={18} fill="#fff" stroke={INK.blue} strokeWidth={3} />
      <rect x={x + 24} y={y + 20} width={170} height={36} rx={18} fill={TINT.blue} />
      <text x={x + 109} y={y + 46} textAnchor="middle" fontFamily={PRINT} fontSize={20} fontWeight={700} fill={INK.blue}>QUICK CHECK</text>
      {tally && <text x={x + w - 26} y={y + 46} textAnchor="end" fontFamily={PRINT} fontSize={20} fontWeight={600} fill={INK.grey}>{tally.total} answered</text>}
      {lines.map((l, i) => <text key={i} x={x + 28} y={y + 98 + i * 40} fontFamily={PRINT} fontSize={30} fontWeight={600} fill={INK.ink}>{l}</text>)}
      {options.length === 0 && <text x={x + 28} y={oy + 34} fontFamily={HAND} fontSize={34} fill={INK.grey}>Write your answer on your tablet</text>}
      {options.map((opt, i) => {
        const n = count(opt, i);
        const share = tally && tally.total > 0 ? n / tally.total : 0;
        const right = !!tally?.answer && tally.answer === opt;
        const ry = oy + i * 62;
        return (
          <g key={i}>
            <rect x={x + 24} y={ry} width={w - 48} height={52} rx={12} fill={right ? TINT.green : '#f5f6f8'} stroke={right ? INK.green : 'none'} strokeWidth={2.5} />
            {tally && <rect x={x + 24} y={ry} width={Math.max(0, (w - 48) * share)} height={52} rx={12} fill={right ? 'rgba(31,157,107,.35)' : 'rgba(47,111,237,.22)'} style={{ transition: 'width .4s ease' }} />}
            <circle cx={x + 54} cy={ry + 26} r={17} fill={right ? INK.green : INK.blue} />
            <text x={x + 54} y={ry + 33} textAnchor="middle" fontFamily={PRINT} fontSize={20} fontWeight={700} fill="#fff">{LETTERS[i]}</text>
            <text x={x + 86} y={ry + 35} fontFamily={PRINT} fontSize={Math.min(26, 560 / (Math.max(1, opt.length) * 0.54))} fontWeight={500} fill={INK.ink}>{opt}</text>
            {tally && <text x={x + w - 40} y={ry + 35} textAnchor="end" fontFamily={PRINT} fontSize={22} fontWeight={700} fill={INK.ink}>{n}{right ? ' ✓' : ''}</text>}
          </g>
        );
      })}
    </g>
  );
}

type Pt = [number, number];
function toStrokes(raw: unknown): Pt[][] {
  if (!Array.isArray(raw)) return [];
  const out: Pt[][] = [];
  for (const s of raw) {
    const pts: unknown = Array.isArray(s) ? s : (s as { points?: unknown } | null)?.points;
    if (!Array.isArray(pts)) continue;
    const clean: Pt[] = [];
    for (const p of pts) if (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number') clean.push([p[0], p[1]]);
    if (clean.length) out.push(clean);
  }
  return out;
}
export function StudentWorkEl({ el }: ElProps<'student_work.show'>) {
  const c = el.cmd;
  const p = useProgress(el.bornAt, 450);
  const [x, y] = c.at;
  const { w, h } = STUDENT_CARD;
  const strokes = toStrokes(c.strokes);
  const textLines = c.text ? wrapText(c.text, 30, 'handwriting', w - 80) : [];
  const px = x + 30, py = y + 84, pw = w - 60, ph = h - 114 - (strokes.length ? textLines.length * 36 : 0);
  const title = `Let's look at ${c.studentName ? `${c.studentName}'s` : "a classmate's"} method`;
  return (
    <g opacity={p}>
      <rect x={x} y={y} width={w} height={h} rx={18} fill="#fff" stroke={INK.purple} strokeWidth={3} />
      <text x={x + 30} y={y + 54} fontFamily={HAND} fontSize={40} fontWeight={700} fill={INK.purple}>{title}</text>
      <rect x={px} y={py} width={pw} height={h - 114} rx={8} fill="#fbfaf5" stroke="#e2dfd2" strokeWidth={2} />
      {strokes.map((s, i) => <path key={i} d={strokePath(s.map(([a, b]) => [px + 14 + a * (pw - 28), py + 12 + b * (ph - 24)] as Pt))} fill="none" stroke={INK.ink} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />)}
      {textLines.map((l, i) => <text key={i} x={px + 16} y={(strokes.length ? py + ph + 26 : py + 46) + i * 36} fontFamily={HAND} fontSize={30} fill={INK.ink}>{l}</text>)}
    </g>
  );
}

export function RecapEl({ el }: ElProps<'recap.build'>) {
  const points = el.cmd.points ?? [];
  const size = points.length > 6 ? 38 : points.length > 4 ? 44 : 50;
  const wrapped = points.map((p) => wrapText(p, size, 'handwriting', BOARD_W - 330));
  const chars = wrapped.reduce((n, ls) => n + ls.reduce((m, l) => m + l.length, 0), 0);
  const duration = 500 + (chars / (WRITE_CPS * 1.4)) * 1000;
  const elapsed = useElapsed(el.bornAt, duration);
  let left = Math.max(0, ((elapsed - 500) / 1000) * WRITE_CPS * 1.4);
  let y = 200;
  return (
    <g>
      <text x={110} y={120} fontFamily={HAND} fontSize={84} fontWeight={700} fill={INK.blue} opacity={clamp01(elapsed / 400)}>Recap</text>
      <path d="M108 142 Q200 128 300 140" fill="none" stroke={INK.orange} strokeWidth={6} strokeLinecap="round" opacity={clamp01(elapsed / 400)} />
      {wrapped.map((lines, i) => {
        const startY = y, started = left > 0;
        const rows = lines.map((l, k) => {
          const shown = Math.max(0, Math.min(l.length, left)); left -= l.length;
          return <WrittenLine key={k} text={l} shown={shown} x={180} y={startY + size * 0.86 + k * size * LINE_HEIGHT} size={size} fill={INK.ink} />;
        });
        y += lines.length * size * LINE_HEIGHT + size * 0.42;
        return (
          <g key={i}>
            <g opacity={started ? 1 : 0}>
              <circle cx={136} cy={startY + size * 0.58} r={size * 0.36} fill={TINT.green} stroke={INK.green} strokeWidth={3} />
              <path d={`M${136 - size * 0.17} ${startY + size * 0.58} l${size * 0.12} ${size * 0.13} l${size * 0.22} ${-size * 0.27}`} fill="none" stroke={INK.green} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
            </g>
            {rows}
          </g>
        );
      })}
    </g>
  );
}
