import { useState } from 'react';
import { api, type AgentReport } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Bar, Empty, ErrorNote, Loading, Page, Tabs, fmtDate, fmtTime, pct, useAction, useLoad } from '../../ui/kit';
import { JsonView, NoAccess, useCampus, useSections } from '../staff/common';
import { arr, humanKey, str } from '../staff/lib';
import { DecisionList, ExtraContent, ReportMeta, RunAgent, agentLabel } from './AgentBits';
import { latestPerSection, normaliseDaily, normaliseWeekly, paceTone } from './lib';

type Tab = 'today' | 'weekly' | 'decisions' | 'plans' | 'runs';

export default function CoordinatorDesk() {
  const { grant, has } = useSession();
  const { org, branch, picker } = useCampus();
  const [tab, setTab] = useState<Tab>('today');
  if (!grant || !has('coordinator', 'principal', 'admin')) return <Page title="Coordinator desk"><NoAccess>The coordinator desk is for coordinators and the principal.</NoAccess></Page>;
  return (
    <Page title="Coordinator desk" sub="Class Teacher Agents report here every day. Agents propose; you approve." actions={picker}>
      <Tabs<Tab> tabs={[{ id: 'today', label: 'Today' }, { id: 'weekly', label: 'Weekly report' }, { id: 'decisions', label: 'Decisions' }, { id: 'plans', label: 'Lesson plans' }, { id: 'runs', label: 'Agent runs' }]} value={tab} onChange={setTab} />
      {tab === 'today' && <Today org={org} branch={branch} />}
      {tab === 'weekly' && <Weekly org={org} branch={branch} />}
      {tab === 'decisions' && <Decisions org={org} branch={branch} />}
      {tab === 'plans' && <Plans org={org} branch={branch} />}
      {tab === 'runs' && <Runs org={org} />}
    </Page>);
}
const inBranch = <T extends { branch_id: string | null }>(list: T[], branch: string) => list.filter((r) => !branch || !r.branch_id || r.branch_id === branch);

function Today({ org, branch }: { org: string; branch: string }) {
  const { data, error, loading, reload } = useLoad(() => api.reports(org, { to: 'coordinator', kind: 'daily' }), [org]);
  const { sections } = useSections(branch);
  const latest = latestPerSection(inBranch(data ?? [], branch)).sort((a, b) => b.period_start.localeCompare(a.period_start));
  const label = (r: AgentReport, fallback: string) => sections.find((s) => s.section_id === r.section_id)?.label ?? (fallback || 'Class');
  return (
    <div className="col">
      <div className="row between wrap"><p className="muted" style={{ margin: 0 }}>The latest daily report from each class. Behaviour and wellbeing details never appear here — only a count of notes.</p>
        <RunAgent org={org} branch={branch || null} agent="class_daily" label="Run class agents now" onDone={reload} /></div>
      <ErrorNote error={error} />
      {loading ? <Loading what="Loading class reports" /> : !latest.length ? <Empty>No daily reports yet. They are written after the last class each day — or press “Run class agents now”.</Empty> : (
        <div className="grid c2">{latest.map((r) => <DailyCard key={r.id} r={r} label={label(r, normaliseDaily(r.content).section)} />)}</div>)}
    </div>);
}
function DailyCard({ r, label }: { r: AgentReport; label: string }) {
  const d = normaliseDaily(r.content);
  const { taught, planned } = d.syllabus;
  return (
    <div className="card col gap-sm">
      <div className="row between wrap"><h3 style={{ margin: 0 }}>{label}</h3><ReportMeta r={r} /></div>
      {r.narrative && <p className="small dk-clip" style={{ margin: 0 }}>{r.narrative}</p>}
      {!!d.issues.length && <div className="banner"><b>Needs attention</b><ul className="dk-list">{d.issues.map((t, i) => <li key={i}>{t}</li>)}</ul></div>}
      <div className="grid c2">
        <div><div className="small muted">Syllabus: periods taught / planned</div><div className="bold">{taught ?? '—'} / {planned ?? '—'}</div>{taught != null && !!planned && <Bar value={taught / planned} tone={paceTone(taught, planned)} />}</div>
        <div><div className="small muted">Class mastery (average)</div><div className="bold">{pct(d.mastery.avg)}</div>{d.mastery.avg != null && <Bar value={d.mastery.avg} />}</div>
      </div>
      {d.sessions.length ? (
        <div className="dk-scroll"><table className="table"><thead><tr><th>Class taught</th><th>Mode</th><th>Accuracy</th><th>Exit question</th><th>“I’m lost”</th><th>Doubts</th></tr></thead>
          <tbody>{d.sessions.map((s, i) => <tr key={i}><td>{s.title}{s.subject && <div className="tiny muted">{s.subject}</div>}</td><td className="small">{humanKey(s.mode) || '—'}</td><td>{pct(s.accuracy)}</td><td>{pct(s.exitAccuracy)}</td><td>{s.lost}</td><td>{s.doubts}</td></tr>)}</tbody></table></div>
      ) : <div className="small muted">No classes were taught with the AI in this period.</div>}
      {!!d.mastery.weak.length && <div className="small"><b>Weak topics:</b> {d.mastery.weak.map((t) => `${t.name}${t.avg != null ? ` (${pct(t.avg)})` : ''}`).join(' · ')}</div>}
      {!!d.needHelp.length && <div className="small"><b>Students who need help:</b> {d.needHelp.map((n) => `${n.name}${n.weak ? ` — ${n.weak}` : ''}`).join(' · ')}</div>}
      <div className="row wrap gap-sm small">
        {d.worksheets && <span className="pill">Worksheets: {d.worksheets.submitted} of {d.worksheets.assigned} handed in{d.worksheets.avg != null ? ` · average ${pct(d.worksheets.avg)}` : ''}</span>}
        <span className="pill" title="Details stay with the class mentor and counsellor">{d.behaviourNotes} behaviour note{d.behaviourNotes === 1 ? '' : 's'}</span>
      </div>
      <ExtraContent value={d.extras} />
    </div>);
}

function Weekly({ org, branch }: { org: string; branch: string }) {
  const { data, error, loading, reload } = useLoad(() => api.reports(org, { kind: 'weekly' }), [org]);
  const list = inBranch(data ?? [], branch).filter((r) => /coordinator/.test(r.from_agent) || r.to_agent === 'principal');
  const [idx, setIdx] = useState(0);
  const r = list[Math.min(idx, list.length - 1)];
  return (
    <div className="col">
      <div className="row between wrap">
        {list.length > 1 ? <label className="row gap-sm small bold">Week<select className="input dk-select" value={idx} onChange={(e) => setIdx(Number(e.target.value))}>{list.map((x, i) => <option key={x.id} value={i}>{fmtDate(x.period_start)} – {fmtDate(x.period_end)}</option>)}</select></label> : <span />}
        <RunAgent org={org} branch={branch || null} agent="coordinator_weekly" label="Run coordinator agent" onDone={reload} /></div>
      <ErrorNote error={error} />
      {loading ? <Loading /> : !r ? <Empty>No weekly report yet. The Coordinator Agent writes one every week from the daily class reports.</Empty> : <WeeklyView r={r} />}
    </div>);
}
export function WeeklyView({ r }: { r: AgentReport }) {
  const w = normaliseWeekly(r.content);
  return (
    <div className="col">
      <div className="card"><div className="row between wrap"><h3 style={{ margin: 0 }}>Week {w.week || fmtDate(r.period_start)}</h3><ReportMeta r={r} /></div>
        {r.narrative && <p className="dk-clip" style={{ margin: '8px 0 0' }}>{r.narrative}</p>}</div>
      {!!w.sections.length && (
        <div className="card dk-scroll"><h3>Class by class</h3><table className="table"><thead><tr><th>Class</th><th style={{ width: 200 }}>Syllabus pace (taught / planned)</th><th>Accuracy</th><th>Syllabus covered</th></tr></thead>
          <tbody>{w.sections.map((s, i) => <tr key={i}><td className="bold">{s.label}</td>
            <td>{s.pace == null ? '—' : <div className="row gap-sm"><div className="grow"><Bar value={s.pace} tone={s.pace >= 0.95 ? 'green' : s.pace >= 0.8 ? 'amber' : 'red'} /></div><span className="small bold">{pct(s.pace)}</span></div>}</td>
            <td>{pct(s.accuracy)}</td><td>{pct(s.coverage)}</td></tr>)}</tbody></table></div>)}
      <div className="grid c2">
        <div className="card"><h3>Behind plan</h3>{w.behind.length ? <ul className="dk-list">{w.behind.map((t, i) => <li key={i}>{t}</li>)}</ul> : <span className="muted small">No class is behind plan.</span>}</div>
        <div className="card"><h3>Risks</h3>{w.risks.length ? <ul className="dk-list">{w.risks.map((t, i) => <li key={i}>{t}</li>)}</ul> : <span className="muted small">None reported.</span>}</div>
        <div className="card"><h3>Suggested remedial groups</h3>{w.remedial.length ? <div className="col gap-sm">{w.remedial.map((g, i) => <div key={i}><div className="bold small">{g.topic}{g.section && <span className="muted"> · {g.section}</span>}</div><div className="small">{g.students.join(', ') || '—'}</div></div>)}</div> : <span className="muted small">None suggested.</span>}
          <p className="tiny muted" style={{ margin: '8px 0 0' }}>Groups are a suggestion for the mentor and are based on topics, not on ranking students.</p></div>
        <div className="card"><h3>Substitutions</h3>{w.substitutions.length ? <ul className="dk-list">{w.substitutions.map((t, i) => <li key={i}>{t}</li>)}</ul> : <span className="muted small">None this week.</span>}</div>
      </div>
      <ExtraContent value={w.extras} />
    </div>);
}

function Decisions({ org, branch }: { org: string; branch: string }) {
  const { data, error, loading, reload } = useLoad(() => api.decisions(org), [org]);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const list = inBranch(data ?? [], branch).filter((d) => filter === 'all' || d.status === 'proposed');
  return (
    <div className="col">
      <div className="row between wrap"><p className="muted" style={{ margin: 0 }}>Every change an agent wants to make waits here for a person. You can act on proposals meant for your role; the rest show who they are waiting for.</p>
        <select className="input dk-select" value={filter} onChange={(e) => setFilter(e.target.value as 'open' | 'all')} aria-label="Which proposals"><option value="open">Waiting for a decision</option><option value="all">All, including decided</option></select></div>
      <ErrorNote error={error} />
      {loading ? <Loading /> : <DecisionList decisions={list} onChanged={reload} emptyText="Nothing is waiting for a decision." />}
    </div>);
}

function Plans({ org, branch }: { org: string; branch: string }) {
  const { section, info, picker } = useSections(branch);
  const { data, error, loading, reload } = useLoad(() => (section ? api.lessonPlans(section) : Promise.resolve([])), [section]);
  const [run, busy, actionError] = useAction();
  const act = (id: string, approve: boolean) => run(async () => { await api.planApprove(id, approve); await reload(); });
  return (
    <div className="col">
      <div className="row between wrap">{picker}{section && <RunAgent org={org} branch={info?.branch_id ?? (branch || null)} agent="plan_week" args={{ section_id: section }} label="Plan next week" onDone={reload} />}</div>
      <ErrorNote error={error ?? actionError} />
      {loading ? <Loading /> : !(data ?? []).length ? <Empty>No lesson plans for {info?.label ?? 'this class'} yet. Press “Plan next week” and the planner will propose one for you to approve.</Empty> : (
        (data ?? []).map((p) => (
          <div key={p.id} className="card">
            <div className="row between wrap"><div><h3 style={{ margin: 0 }}>{p.subject} · {humanKey(p.level)} plan</h3><div className="tiny muted">{fmtDate(p.period_start)}{p.period_end ? ` – ${fmtDate(p.period_end)}` : ''}{p.approved_at ? ` · approved ${fmtDate(p.approved_at)}` : ''}</div></div>
              <span className="row gap-sm"><span className={`pill ${p.status === 'approved' ? 'green' : p.status === 'rejected' ? 'red' : 'amber'}`}>{p.status === 'proposed' || p.status === 'draft' ? 'Waiting for approval' : humanKey(p.status)}</span>
                {p.status !== 'approved' && p.status !== 'rejected' && <><button className="btn good sm" disabled={busy} onClick={() => void act(p.id, true)}>Approve</button><button className="btn sm" disabled={busy} onClick={() => void act(p.id, false)}>Reject</button></>}</span></div>
            <PlanItems items={arr(p.items)} />
          </div>)))}
    </div>);
}
function PlanItems({ items }: { items: any[] }) {
  if (!items.length) return <p className="small muted" style={{ margin: '8px 0 0' }}>This plan has no items.</p>;
  const simple = items.every((it) => it && typeof it === 'object' && (it.topic || it.title || it.name));
  if (!simple) return <div style={{ marginTop: 8 }}><JsonView value={items} /></div>;
  return (<div className="dk-scroll" style={{ marginTop: 8 }}><table className="table"><thead><tr><th>When</th><th>Topic</th><th>Periods</th><th>Notes</th></tr></thead>
    <tbody>{items.map((it, i) => <tr key={i}><td className="small">{str(it.day ?? it.date ?? it.week ?? it.period, String(i + 1))}</td><td>{str(it.topic ?? it.title ?? it.name)}{it.chapter && <div className="tiny muted">{str(it.chapter)}</div>}</td><td>{str(it.periods ?? it.est_periods, '—')}</td><td className="small">{str(it.note ?? it.notes ?? it.why ?? it.mode)}</td></tr>)}</tbody></table></div>);
}

function Runs({ org }: { org: string }) {
  const { data, error, loading, reload } = useLoad(() => api.agentRuns(org), [org]);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="col">
      <div className="row between wrap"><p className="muted" style={{ margin: 0 }}>A record of every time an agent ran, and every step it took. Agents can read class data and write reports and proposals — nothing else.</p><button className="btn sm" onClick={() => void reload()}>Refresh</button></div>
      <ErrorNote error={error} />
      {loading ? <Loading /> : !(data ?? []).length ? <Empty>No agent has run yet.</Empty> : (data ?? []).map((r) => (
        <div key={r.id} className="card">
          <button className="row between wrap dk-click" style={{ width: '100%', background: 'none', border: 0, font: 'inherit', padding: 0, textAlign: 'left' }} aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
            <span><b>{agentLabel(r.agent)}</b> <span className="small muted">· started {fmtDate(r.started_at)} {fmtTime(r.started_at)} · {r.trigger === 'manual' ? 'run by a person' : humanKey(r.trigger)} · {arr(r.steps).length} steps</span></span>
            <span className={`pill ${['done', 'ok', 'success', 'succeeded', 'completed'].includes(r.status) ? 'green' : r.status === 'running' ? 'blue' : 'red'}`}>{humanKey(r.status)}</span>
          </button>
          {r.error && <div className="banner err" style={{ marginTop: 8 }}>{r.error}</div>}
          {open === r.id && (<div style={{ marginTop: 10 }}>
            <div className="small bold">Steps</div>
            {arr<any>(r.steps).length ? <ol className="dk-steps">{arr<any>(r.steps).map((s, i) => (
              <li key={i}><span className="bold small">{typeof s === 'string' ? s : str(s?.tool ?? s?.name ?? s?.step ?? s?.action, 'Step')}</span>{s?.at && <span className="tiny muted"> · {fmtTime(s.at)}</span>}
                {s && typeof s === 'object' && <div className="small dk-nest"><JsonView value={Object.fromEntries(Object.entries(s).filter(([k]) => !['tool', 'name', 'step', 'action', 'at'].includes(k)))} /></div>}</li>))}</ol> : <div className="small muted">No steps recorded.</div>}
            <div className="small bold" style={{ marginTop: 10 }}>Result</div><div className="small"><JsonView value={r.output} /></div>
          </div>)}
        </div>))}
    </div>);
}
