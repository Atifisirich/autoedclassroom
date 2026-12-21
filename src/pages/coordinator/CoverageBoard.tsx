// Live syllabus coverage: planned vs taught vs understood, class by chapter. Red cells can get a catch-up slot in one tap.
import { useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { STATUS_LABEL, needsAttention, type CoverageStatus } from '../../shared/plan/coverage';
import { addCatchupSlot, type PlanInput, type PlanItem, type PlanResult } from '../../shared/plan/planner';
import type { CoverageChapter, CoverageSnapshot } from '../../shared/plan/api-types';
import { Empty, ErrorNote, Loading, Page, pct, useAction, useLoad } from '../../ui/kit';
import { NoAccess, useCampus, useSections } from '../staff/common';
import { STATUS_TONE, SUBJECTS, todayIso } from './lib';
import './coordinator.css';

interface Pick { section_id: string; label: string; subject: string; plan_id: string | null; ch: CoverageChapter }

export default function CoverageBoard() {
  const { grant, has } = useSession();
  const { org, branch, picker: campusPicker } = useCampus();
  const { sections, error: sErr } = useSections(branch);
  const [subject, setSubject] = useState(SUBJECTS[0]);
  const [pick, setPick] = useState<Pick | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const ids = sections.map((s) => s.section_id).join(',');
  const snaps = useLoad<CoverageSnapshot[]>(() => Promise.all(sections.map((s) => api.coverageSnapshot(s.section_id, subject))), [ids, subject]);
  const alerts = useLoad(() => (org ? api.coverageAlerts(org, branch || undefined) : Promise.resolve([])), [org, branch]);
  const [run, busy, error] = useAction();

  const cols = useMemo(() => {
    const m = new Map<string, { id: string; name: string; seq: number }>();
    for (const s of snaps.data ?? []) for (const sub of s.subjects) for (const c of sub.chapters) if (!m.has(c.node_id)) m.set(c.node_id, { id: c.node_id, name: c.name, seq: c.seq });
    return [...m.values()].sort((a, b) => a.seq - b.seq);
  }, [snaps.data]);

  if (!grant || !has('coordinator', 'principal', 'admin')) return <Page title="Syllabus coverage"><NoAccess>Coverage is for coordinators and the principal.</NoAccess></Page>;

  const catchUp = (p: Pick) => run(async () => {
    if (!p.plan_id) throw new Error('This class has no saved plan for the subject yet. Make one in Term plan first.');
    const plans = await api.termPlanList(p.section_id);
    const plan = plans.find((x) => x.id === p.plan_id);
    const d = await api.planInputs(p.section_id, p.subject);
    if (!plan) throw new Error('The plan could not be found.');
    const input: PlanInput = { chapters: d.chapters, start: plan.start_date, end: plan.end_date, periodsPerWeek: Number(plan.params?.periodsPerWeek) || d.periods_per_week || 5, teachingDays: d.timetable_days.length ? d.timetable_days : undefined, calendar: d.calendar,
      revisionEvery: plan.params?.revisionEvery != null ? Number(plan.params.revisionEvery) : undefined, examBufferDays: plan.params?.examBufferDays != null ? Number(plan.params.examBufferDays) : undefined, order: (plan.params?.order as string[]) ?? undefined, done: d.taught };
    const prev: PlanResult = { weeks: [], items: plan.items as PlanItem[], order: input.order ?? [], unplaced: [], warnings: [], fromWeek: 1 };
    const lag = Math.max(1, Math.ceil((p.ch.planned_to_date ?? 0) - p.ch.taught));
    const next = addCatchupSlot(prev, input, p.ch.node_id, lag, todayIso());
    if (next.unplaced.some((u) => u.node_id === p.ch.node_id)) throw new Error('There is no free time left in this term. Move another chapter first.');
    await api.termPlanSave({ id: plan.id, section_id: p.section_id, subject: p.subject, start_date: plan.start_date, end_date: plan.end_date, items: next.items, params: { ...plan.params, order: next.order }, status: 'proposed', keep_approved: plan.status === 'approved' });
    setMsg(`Added ${lag} catch-up period${lag === 1 ? '' : 's'} for ${p.ch.name} in ${p.label}. Past weeks were not changed.`); setPick(null); await Promise.all([snaps.reload(), alerts.reload()]);
  });

  const rows = (snaps.data ?? []).map((s) => ({ s, sub: s.subjects.find((x) => x.subject.toLowerCase() === subject.toLowerCase()) ?? s.subjects[0] }));
  return (
    <Page title="Syllabus coverage" sub="Planned against taught against understood. Refreshed every night." actions={<>{campusPicker}
      <label className="row gap-sm small bold dk-noprint">Subject<select className="input dk-select" value={subject} onChange={(e) => { setSubject(e.target.value); setPick(null); }}>{SUBJECTS.map((s) => <option key={s}>{s}</option>)}</select></label></>}>
      <ErrorNote error={sErr ?? snaps.error ?? alerts.error ?? error} />
      {msg && <div className="banner ok" style={{ marginBottom: 12 }} role="status">{msg}</div>}
      {!!alerts.data?.length && (
        <div className="card col gap-sm" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>Needs attention ({alerts.data.length})</h3>
          <ul className="dk-list small">{alerts.data.slice(0, 8).map((a) => <li key={`${a.section_id}${a.node_id}`}><b>{a.section}</b> · {a.subject} · {a.chapter} <span className={`pill ${STATUS_TONE[a.status]}`}>{STATUS_LABEL[a.status]}</span>{a.lag > 0 && <> {a.lag} period{a.lag === 1 ? '' : 's'} behind</>}</li>)}</ul>
        </div>)}
      <div className="co-legend small" style={{ marginBottom: 8 }}>{(['ahead', 'on-track', 'behind', 'at-risk', 'upcoming'] as CoverageStatus[]).map((k) => <span key={k} className={`pill ${STATUS_TONE[k]}`}>{STATUS_LABEL[k]}</span>)}</div>
      {snaps.loading && !snaps.data ? <Loading what="Loading coverage" /> : !rows.length || !cols.length ? <Empty>No coverage data for {subject} yet. It appears once a plan is saved or classes are taught.</Empty> : (
        <div className="card dk-scroll"><table className="co-heat" aria-label="Coverage heat map">
          <thead><tr><th /> {cols.map((c) => <th key={c.id}>{c.name}</th>)}</tr></thead>
          <tbody>{rows.map(({ s, sub }) => (
            <tr key={s.section_id}><th scope="row" style={{ textAlign: 'left' }}>{s.label}</th>
              {cols.map((c) => {
                const ch = sub?.chapters.find((x) => x.node_id === c.id);
                if (!ch) return <td key={c.id} className="cell" aria-label="Not in this class's syllabus">·</td>;
                const on = pick?.section_id === s.section_id && pick.ch.node_id === c.id;
                return (<td key={c.id} className={`cell ${STATUS_TONE[ch.status]} ${on ? 'on' : ''}`} tabIndex={0} role="button" aria-label={`${s.label} ${ch.name}: ${STATUS_LABEL[ch.status]}`}
                  onClick={() => setPick({ section_id: s.section_id, label: s.label, subject: sub!.subject, plan_id: sub!.plan_id, ch })} onKeyDown={(e) => { if (e.key === 'Enter') setPick({ section_id: s.section_id, label: s.label, subject: sub!.subject, plan_id: sub!.plan_id, ch }); }}>
                  <b>{ch.taught}/{ch.planned_total}</b><div className="tiny">{ch.understood != null ? pct(ch.understood) : ''}</div></td>);
              })}</tr>))}</tbody></table></div>)}
      {pick && (
        <div className="card col gap-sm" style={{ marginTop: 12 }}>
          <div className="row between wrap"><h3 style={{ margin: 0 }}>{pick.label} · {pick.ch.name}</h3><span className={`pill ${STATUS_TONE[pick.ch.status]}`}>{STATUS_LABEL[pick.ch.status]}</span></div>
          <div className="grid c4">
            <div><div className="small muted">Planned so far</div><b>{pick.ch.planned_to_date ?? '—'} periods</b></div>
            <div><div className="small muted">Taught</div><b>{pick.ch.taught} periods</b></div>
            <div><div className="small muted">Understood</div><b>{pct(pick.ch.understood)}</b></div>
            <div><div className="small muted">Planned in all</div><b>{pick.ch.planned_total} periods</b></div>
          </div>
          {needsAttention(pick.ch.status) ? <div className="row gap-sm wrap"><button className="btn primary" disabled={busy} onClick={() => void catchUp(pick)}>Add catch-up slot</button><span className="small muted">Adds the missing periods from this week. Weeks already over stay as they are, and the plan goes back for approval.</span></div>
            : <div className="small muted">Nothing to fix here.</div>}
        </div>)}
    </Page>);
}
