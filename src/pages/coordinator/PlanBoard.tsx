// Term plan editor: chapters in teaching order (arrows or drag), the calendar, a week-by-week plan, save and approve.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { addDays, planTerm, prereqViolations, weekSummary, type PlanInput, type PlanItem, type PlanResult } from '../../shared/plan/planner';
import { Empty, ErrorNote, Loading, Modal, Page, fmtDate, useAction, useLoad } from '../../ui/kit';
import { NoAccess, useCampus, useSections } from '../staff/common';
import { PLAN_STATUS_LABEL, SUBJECTS, TERMS, moveBefore, moveStep, todayIso } from './lib';
import './coordinator.css';

const KIND_LABEL: Record<string, string> = { holiday: 'Holiday', no_class: 'No classes', exam_window: 'Exam window', event: 'Event' };

export default function PlanBoard() {
  const { grant, has } = useSession();
  const { branch, picker: campusPicker } = useCampus();
  const { section, info, picker, error: sErr } = useSections(branch);
  const [subject, setSubject] = useState(SUBJECTS[0]);
  const [term, setTerm] = useState(TERMS[0]);
  const [start, setStart] = useState(''); const [end, setEnd] = useState('');
  const [revisionEvery, setRevisionEvery] = useState(4); const [buffer, setBuffer] = useState(3);
  const [order, setOrder] = useState<string[]>([]);
  const [planId, setPlanId] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ status: string; items: PlanItem[] } | null>(null);
  const [summaries, setSummaries] = useState<Record<number, string>>({});
  const [dragId, setDragId] = useState<string | null>(null); const [over, setOver] = useState<string | null>(null);
  const [showCal, setShowCal] = useState(false);
  const [run, busy, error] = useAction();
  const [msg, setMsg] = useState<string | null>(null);

  const inputs = useLoad(() => (section ? api.planInputs(section, subject) : Promise.resolve(null)), [section, subject]);
  const d = inputs.data;
  const names = useMemo(() => Object.fromEntries((d?.chapters ?? []).map((c) => [c.id, c.name])), [d]);

  // pick up the saved plan for this term (or sensible dates) whenever the class / subject / term changes
  useEffect(() => {
    if (!d) return;
    const p = d.plans.find((x) => x.term === term && x.status !== 'superseded');
    const y = d.academic_year;
    setPlanId(p?.id ?? null); setSaved(p ? { status: p.status, items: p.items } : null); setSummaries((p?.params?.summaries as any) ?? {});
    setStart(p?.start_date ?? y?.starts_on ?? ''); setEnd(p?.end_date ?? (y?.starts_on ? addDays(y.starts_on, 120) : ''));
    if (p?.params?.revisionEvery != null) setRevisionEvery(Number(p.params.revisionEvery));
    if (p?.params?.examBufferDays != null) setBuffer(Number(p.params.examBufferDays));
    setOrder((p?.params?.order as string[] | undefined) ?? d.chapters.map((c) => c.id));
  }, [d, term]);

  const input: PlanInput | null = useMemo(() => {
    if (!d || !start || !end || end < start || !d.chapters.length) return null;
    const approved = saved?.status === 'approved';
    return { chapters: d.chapters, start, end, periodsPerWeek: d.periods_per_week ?? 5, teachingDays: d.timetable_days.length ? d.timetable_days : undefined, calendar: d.calendar, revisionEvery, examBufferDays: buffer, order, done: d.taught,
      ...(approved ? { fixed: saved!.items, today: todayIso() } : {}) };
  }, [d, start, end, revisionEvery, buffer, order, saved]);
  const plan: PlanResult | null = useMemo(() => (input ? planTerm(input) : null), [input]);
  const issues = useMemo(() => (d ? prereqViolations(order, d.chapters) : []), [d, order]);

  if (!grant || !has('coordinator', 'principal', 'admin')) return <Page title="Term plan"><NoAccess>Planning is for coordinators and the principal.</NoAccess></Page>;
  const ordered = order.map((id) => d?.chapters.find((c) => c.id === id)).filter(Boolean) as NonNullable<typeof d>['chapters'];
  const periodsFor = (id: string) => plan?.items.filter((i) => i.node_id === id).reduce((s, i) => s + i.periods, 0) ?? 0;
  const status = saved?.status ?? null;

  const params = () => ({ order, revisionEvery, examBufferDays: buffer, periodsPerWeek: d?.periods_per_week ?? 5, summaries });
  const save = (st: 'draft' | 'proposed') => run(async () => {
    if (!plan || !d) return;
    const id = await api.termPlanSave({ id: planId ?? undefined, section_id: section, subject, term, academic_year: d.academic_year?.name, start_date: start, end_date: end, items: plan.items, params: params(), status: st, keep_approved: status === 'approved' });
    setPlanId(id); setMsg(st === 'proposed' ? 'Sent for approval.' : 'Draft saved.'); await inputs.reload();
  });
  const approve = (yes: boolean) => run(async () => { if (!planId) return; await api.termPlanApprove(planId, yes); setMsg(yes ? 'Plan approved. Past weeks are now fixed.' : 'Approval withdrawn.'); await inputs.reload(); });
  const words = () => run(async () => {
    if (!d) return;
    const r = await api.planGenerate({ section_id: section, subject, term, start, end, order, params: { revisionEvery, examBufferDays: buffer, periodsPerWeek: d.periods_per_week ?? 5 } });
    setSummaries(r.summaries); setMsg(r.note ?? (r.provider === 'local' ? 'Weekly notes written with the built-in rules.' : 'Weekly notes written with AI.'));
  });

  return (
    <Page title="Term plan" sub="Chapters in teaching order, spread over the school calendar. Approve it and the weeks that are over stay fixed."
      actions={<>{campusPicker}{picker}</>}>
      <ErrorNote error={sErr ?? inputs.error ?? error} />
      {msg && <div className="banner ok" style={{ marginBottom: 12 }} role="status">{msg}</div>}
      <div className="card row wrap gap-sm" style={{ marginBottom: 12 }}>
        <label className="col small bold">Subject<select className="input dk-select" value={subject} onChange={(e) => setSubject(e.target.value)}>{SUBJECTS.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="col small bold">Term<select className="input dk-select" value={term} onChange={(e) => setTerm(e.target.value)}>{TERMS.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="col small bold">Starts<input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
        <label className="col small bold">Ends<input className="input" type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        <label className="col small bold">Revision every<input className="input co-num" type="number" min={0} max={12} value={revisionEvery} onChange={(e) => setRevisionEvery(Number(e.target.value))} /></label>
        <label className="col small bold">Exam buffer (days)<input className="input co-num" type="number" min={0} max={14} value={buffer} onChange={(e) => setBuffer(Number(e.target.value))} /></label>
        <div className="row gap-sm" style={{ alignSelf: 'end', marginLeft: 'auto' }}>
          {status && <span className={`pill ${status === 'approved' ? 'green' : status === 'proposed' ? 'amber' : ''}`}>{PLAN_STATUS_LABEL[status] ?? status}</span>}
          <button className="btn" onClick={() => setShowCal(true)}>Calendar</button>
        </div>
      </div>
      {inputs.loading && !d ? <Loading what="Loading chapters" /> : !d?.chapters.length ? <Empty>No chapters found for {subject} in {info?.label ?? 'this class'}. Check the syllabus.</Empty> : (
        <div className="co-split">
          <div className="col gap-sm" aria-label="Chapter order">
            <h3 style={{ margin: 0 }}>Teaching order</h3>
            {issues.length > 0 && <div className="banner"><b>Order problem.</b> {issues.map((v) => `${names[v.chapter]} needs ${names[v.needs]} first`).join('; ')}.</div>}
            {ordered.map((c, i) => (
              <div key={c.id} className={`co-chap ${over === c.id ? 'over' : ''}`} draggable onDragStart={() => setDragId(c.id)} onDragEnd={() => { setDragId(null); setOver(null); }}
                onDragOver={(e) => { e.preventDefault(); setOver(c.id); }} onDrop={() => { if (dragId) setOrder(moveBefore(order, dragId, c.id)); setDragId(null); setOver(null); }}>
                <span className="small muted">{i + 1}</span>
                <div className="grow"><div className="bold small">{c.name}</div><div className="tiny muted">{periodsFor(c.id)} of {c.periods} periods placed</div></div>
                <button className="btn sm" aria-label={`Move ${c.name} up`} disabled={i === 0} onClick={() => setOrder(moveStep(order, c.id, -1))}>▲</button>
                <button className="btn sm" aria-label={`Move ${c.name} down`} disabled={i === ordered.length - 1} onClick={() => setOrder(moveStep(order, c.id, 1))}>▼</button>
              </div>))}
            <button className="btn sm" onClick={() => setOrder(d.chapters.map((c) => c.id))}>Reset to textbook order</button>
          </div>
          <div className="col gap-sm">
            <div className="row between wrap"><h3 style={{ margin: 0 }}>Week by week</h3>
              <div className="row gap-sm wrap">
                <button className="btn sm" disabled={busy || !plan} onClick={() => void words()}>Write weekly notes</button>
                <button className="btn sm" disabled={busy || !plan} onClick={() => void save('draft')}>Save draft</button>
                {status !== 'approved' && <button className="btn sm" disabled={busy || !plan} onClick={() => void save('proposed')}>Send for approval</button>}
                {planId && status !== 'approved' && has('principal', 'admin', 'coordinator') && <button className="btn sm good" disabled={busy} onClick={() => void approve(true)}>Approve</button>}
                {planId && status === 'approved' && <button className="btn sm" disabled={busy} onClick={() => void approve(false)}>Withdraw approval</button>}
              </div></div>
            {!plan ? <Empty>Choose term dates to see the plan.</Empty> : (<>
              {plan.warnings.map((w, i) => <div key={i} className="banner">{w}</div>)}
              {plan.unplaced.length > 0 && <div className="banner err"><b>Not enough time:</b> {plan.unplaced.map((u) => `${names[u.node_id]} (${u.periods} periods)`).join(', ')} do not fit before the term ends.</div>}
              {saved?.status === 'approved' && <div className="small muted">Weeks before today are fixed because this plan is approved. Changes apply from this week.</div>}
              {plan.weeks.map((w) => {
                const its = plan.items.filter((x) => x.week === w.week);
                return (
                  <div key={w.week} className={`co-week ${w.capacity ? '' : 'off'}`}>
                    <div className="row between wrap"><b>Week {w.week}</b><span className="small muted">{fmtDate(w.start)} – {fmtDate(w.end)} · {w.capacity} periods</span></div>
                    <div>{its.map((x, i) => <span key={i} className={`co-chip ${x.status}${x.locked ? ' locked' : ''}`} title={x.locked ? 'Fixed (approved plan)' : ''}>{x.label ?? (x.node_id ? names[x.node_id] : '')} · {x.periods}{x.status === 'catchup' ? ' catch-up' : ''}</span>)}</div>
                    <div className="small muted">{summaries[w.week] ?? weekSummary(w, plan.items, names)}</div>
                  </div>);
              })}</>)}
          </div>
        </div>)}
      {showCal && d && <CalendarModal org={d.org_id} branch={d.branch_id} section={section} entries={d.calendar} onClose={() => setShowCal(false)} onChanged={() => void inputs.reload()} />}
    </Page>);
}

function CalendarModal({ org, branch, section, entries, onClose, onChanged }: { org: string; branch: string | null; section: string; entries: { id: string; kind: string; title?: string; start: string; end: string; source: string }[]; onClose: () => void; onChanged: () => void }) {
  const [kind, setKind] = useState('holiday'); const [title, setTitle] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [onlyThis, setOnlyThis] = useState(false);
  const [run, busy, error] = useAction();
  const add = () => run(async () => { await api.calendarSave(org, { kind, title: title.trim(), starts_on: from, ends_on: to || from, branch_id: branch, section_id: onlyThis ? section : null }); setTitle(''); onChanged(); });
  return (
    <Modal title="School calendar" onClose={onClose}>
      <ErrorNote error={error} />
      <p className="small muted">Holidays and no-class days are skipped. Exam windows keep revision time before them. Entries from the school calendar are read-only here.</p>
      <div className="dk-scroll" style={{ maxHeight: 240 }}><table className="table"><thead><tr><th>What</th><th>When</th><th /></tr></thead>
        <tbody>{entries.map((e) => <tr key={e.id}><td>{e.title} <span className="pill">{KIND_LABEL[e.kind] ?? e.kind}</span></td><td className="small">{fmtDate(e.start)}{e.end !== e.start ? ` – ${fmtDate(e.end)}` : ''}</td>
          <td>{e.source === 'classroom' && <button className="btn sm" disabled={busy} onClick={() => void run(async () => { await api.calendarDelete(e.id); onChanged(); })}>Remove</button>}</td></tr>)}
          {!entries.length && <tr><td colSpan={3} className="muted">Nothing yet.</td></tr>}</tbody></table></div>
      <div className="col gap-sm" style={{ marginTop: 12 }}>
        <div className="row wrap gap-sm">
          <select className="input dk-select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">{Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input className="input" placeholder="Title, for example Sankranti" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="row wrap gap-sm"><label className="small bold">From <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="small bold">To <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <label className="small row gap-sm"><input type="checkbox" checked={onlyThis} onChange={(e) => setOnlyThis(e.target.checked)} /> Only this class</label></div>
        <button className="btn primary" disabled={busy || !title.trim() || !from} onClick={() => void add()}>Add to calendar</button>
      </div>
    </Modal>);
}
