// Shared pieces for the staff desks (studio, staff, agents, admin).
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, type SectionInfo } from '../../lib/api';
import { useSession } from '../../lib/session';
import { useLoad } from '../../ui/kit';
import { humanKey } from './lib';
import './desks.css';

const isPlain = (v: unknown) => v == null || typeof v !== 'object';

/** Readable key/value view for report content whose shape we do not know. Never shows raw JSON. */
export function JsonView({ value, depth = 0 }: { value: unknown; depth?: number }): ReactNode {
  if (value == null || value === '') return <span className="muted">—</span>;
  if (typeof value === 'boolean') return <span>{value ? 'Yes' : 'No'}</span>;
  if (typeof value !== 'object') return <span>{String(value)}</span>;
  if (depth > 5) return <span className="muted">…</span>;
  if (Array.isArray(value)) {
    if (!value.length) return <span className="muted">None</span>;
    if (value.every(isPlain)) return <ul className="dk-list">{value.map((v, i) => <li key={i}><JsonView value={v} depth={depth + 1} /></li>)}</ul>;
    const flat = value.every((v) => v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(isPlain));
    if (flat) {
      const keys = [...new Set(value.flatMap((v) => Object.keys(v as object)))].slice(0, 10);
      return (<div className="dk-scroll"><table className="table"><thead><tr>{keys.map((k) => <th key={k}>{humanKey(k)}</th>)}</tr></thead>
        <tbody>{value.map((v: any, i) => <tr key={i}>{keys.map((k) => <td key={k}><JsonView value={v[k]} depth={depth + 1} /></td>)}</tr>)}</tbody></table></div>);
    }
    return <div className="col gap-sm">{value.map((v, i) => <div key={i} className="dk-nest"><JsonView value={v} depth={depth + 1} /></div>)}</div>;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length) return <span className="muted">—</span>;
  return (<dl className="dk-kv">{entries.map(([k, v]) => (<div key={k} className={isPlain(v) ? 'dk-kv-row' : 'dk-kv-block'}><dt>{humanKey(k)}</dt><dd><JsonView value={v} depth={depth + 1} /></dd></div>))}</dl>);
}

/** Active school + campus, with a selector when the school has more than one campus. */
export function useCampus() {
  const { grant, settings, me } = useSession();
  const org = grant?.org_id ?? '';
  const campuses = useMemo(() => (me?.settings ?? []).filter((s) => s.org_id === org), [me, org]);
  const [branch, setBranch] = useState<string>(grant?.branch_id ?? settings?.branch_id ?? '');
  useEffect(() => { if (!branch && (settings?.branch_id || campuses[0])) setBranch(settings?.branch_id ?? campuses[0].branch_id); }, [branch, settings, campuses]);
  const campus = campuses.find((s) => s.branch_id === branch) ?? settings ?? null;
  const picker = campuses.length > 1 ? (
    <label className="row gap-sm small bold dk-noprint">Campus
      <select className="input dk-select" value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Campus">
        {campuses.map((c) => <option key={c.branch_id} value={c.branch_id}>{c.branch_name}</option>)}
      </select></label>) : null;
  return { org, branch, setBranch, campus, campuses, picker };
}

/** Sections the user can see, with one selected (their own section first). */
export function useSections(branch?: string) {
  const { grant } = useSession();
  const org = grant?.org_id ?? '';
  const load = useLoad<SectionInfo[]>(() => (org ? api.sections(org) : Promise.resolve([])), [org]);
  const list = useMemo(() => (load.data ?? []).filter((s) => !branch || s.branch_id === branch), [load.data, branch]);
  const [picked, setSection] = useState<string>(grant?.section_id ?? '');
  const section = list.some((s) => s.section_id === picked) ? picked : list[0]?.section_id ?? '';
  const info = list.find((s) => s.section_id === section) ?? null;
  const picker = (
    <label className="row gap-sm small bold dk-noprint">Class
      <select className="input dk-select" value={section} onChange={(e) => setSection(e.target.value)} aria-label="Class">
        {!list.length && <option value="">{load.loading ? 'Loading…' : 'No classes'}</option>}
        {list.map((s) => <option key={s.section_id} value={s.section_id}>{s.label}</option>)}
      </select></label>);
  return { sections: list, section, setSection, info, picker, loading: load.loading, error: load.error };
}

export function NoAccess({ children }: { children?: ReactNode }) {
  return <div className="card dk-calm"><h2>This page is not available for your role</h2><p className="muted">{children ?? 'Ask your principal or school admin if you need access.'}</p></div>;
}
export const isPermissionError = (e: string | null) => !!e && /permission|not allowed|forbidden|denied|not authori[sz]ed|42501|role/i.test(e);

export function downloadJson(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ───────────── charts: hand-rolled SVG, one accent colour, text in ink, values readable without colour
const ACCENT = '#2f6fed', GRID = '#e2e6eb', INK = '#1b2430', MUTED = '#66727f';
export interface ChartPoint { label: string; value: number | null }

/** Single-series line chart. The title names the series, so there is no legend. */
export function LineChart({ points, title, yLabel, xLabel, format = (v) => String(Math.round(v)), max }: { points: ChartPoint[]; title: string; yLabel: string; xLabel: string; format?: (v: number) => string; max?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const pts = points.filter((p) => p.value != null) as { label: string; value: number }[];
  if (pts.length < 2) return <div className="empty small">Not enough days of data to draw “{title}” yet.</div>;
  const W = 640, H = 240, L = 52, R = 56, T = 14, B = 44;
  const top = max ?? niceMax(Math.max(...pts.map((p) => p.value)));
  const x = (i: number) => L + (i * (W - L - R)) / (pts.length - 1);
  const y = (v: number) => T + (1 - v / (top || 1)) * (H - T - B);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * top);
  const every = Math.max(1, Math.ceil(pts.length / 7));
  const last = pts[pts.length - 1];
  return (
    <figure className="dk-chart">
      <figcaption className="bold small">{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. ${pts.length} points from ${pts[0].label} (${format(pts[0].value)}) to ${last.label} (${format(last.value)}).`} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (<g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} /><text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill={MUTED}>{format(t)}</text></g>))}
        <text x={14} y={T + (H - T - B) / 2} fontSize={11} fill={MUTED} textAnchor="middle" transform={`rotate(-90 14 ${T + (H - T - B) / 2})`}>{yLabel}</text>
        <text x={L + (W - L - R) / 2} y={H - 6} fontSize={11} fill={MUTED} textAnchor="middle">{xLabel}</text>
        {pts.map((p, i) => (i % every === 0 || i === pts.length - 1) && <text key={i} x={x(i)} y={H - B + 16} fontSize={11} fill={MUTED} textAnchor="middle">{p.label}</text>)}
        <polyline fill="none" stroke={ACCENT} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" points={pts.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} />
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke={MUTED} strokeWidth={1} strokeDasharray="3 3" />}
        {pts.map((p, i) => (<g key={i}>
          <circle cx={x(i)} cy={y(p.value)} r={hover === i || i === pts.length - 1 ? 4.5 : 3} fill={ACCENT} stroke="#fff" strokeWidth={2} />
          <rect x={x(i) - (W - L - R) / (pts.length - 1) / 2} y={T} width={(W - L - R) / (pts.length - 1)} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)}><title>{`${p.label}: ${format(p.value)}`}</title></rect>
        </g>))}
        <text x={x(pts.length - 1) + 8} y={y(last.value) + 4} fontSize={12} fontWeight={600} fill={INK}>{format(last.value)}</text>
        {hover != null && hover !== pts.length - 1 && <text x={x(hover)} y={Math.max(T + 10, y(pts[hover].value) - 9)} fontSize={12} fontWeight={600} fill={INK} textAnchor="middle">{format(pts[hover].value)}</text>}
      </svg>
    </figure>);
}
export function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v))); const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
/** Horizontal bar chart: one measure across named rows, value written at the end of every bar. */
export function BarChart({ rows, title, unit, format = (v) => String(Math.round(v)), max }: { rows: ChartPoint[]; title: string; unit?: string; format?: (v: number) => string; max?: number }) {
  const top = max ?? niceMax(Math.max(0, ...rows.map((r) => r.value ?? 0)));
  const W = 420, RH = 26, L = 130, R = 70, T = 6;
  const H = T + rows.length * RH + 6;
  if (!rows.length) return <div className="empty small">No data for “{title}”.</div>;
  return (
    <figure className="dk-chart">
      <figcaption className="bold small">{title}{unit && <span className="muted"> · {unit}</span>}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: ${rows.map((r) => `${r.label} ${r.value == null ? 'no data' : format(r.value)}`).join(', ')}`}>
        <line x1={L} x2={L} y1={T} y2={H - 6} stroke={GRID} strokeWidth={1} />
        {rows.map((r, i) => {
          const w = r.value == null ? 0 : Math.max(2, ((W - L - R) * Math.min(r.value, top)) / (top || 1));
          const cy = T + i * RH + RH / 2;
          return (<g key={r.label + i}>
            <text x={L - 8} y={cy + 4} fontSize={12} fill={INK} textAnchor="end">{r.label.length > 18 ? `${r.label.slice(0, 17)}…` : r.label}</text>
            {r.value != null && <path d={barPath(L, cy - 8, w, 16, 4)} fill={ACCENT}><title>{`${r.label}: ${format(r.value)}`}</title></path>}
            <text x={L + w + 6} y={cy + 4} fontSize={12} fontWeight={600} fill={r.value == null ? MUTED : INK}>{r.value == null ? 'no data' : format(r.value)}</text>
          </g>);
        })}
      </svg>
    </figure>);
}
/** Bar anchored square to the baseline, rounded at the data end. */
function barPath(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  return `M${x},${y} h${w - rr} a${rr},${rr} 0 0 1 ${rr},${rr} v${h - 2 * rr} a${rr},${rr} 0 0 1 ${-rr},${rr} h${-(w - rr)} z`;
}
