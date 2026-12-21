import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Bar, Empty, ErrorNote, Loading, Page, Stat, fmtDate, inr, pct, useLoad } from '../../ui/kit';
import { LineChart, NoAccess, useCampus } from '../staff/common';
import { DecisionList, ExtraContent, ReportMeta, RunAgent } from './AgentBits';
import { WeeklyView } from './CoordinatorDesk';
import { kpiDisplay, normaliseBrief, normaliseDashboard } from './lib';

/** Attendance details the brief carries beyond what normaliseBrief reads (date it was marked, explicit 'not marked' note). */
export function attendanceNote(content: unknown): { note: string | null; asOf: string | null; staffMarked: boolean } {
  const a = content && typeof content === 'object' ? (content as any).attendance : null;
  return { note: a && typeof a.note === 'string' && a.note ? a.note : null, asOf: a && typeof a.students_as_of === 'string' ? a.students_as_of : null, staffMarked: !!a?.staff_marked };
}

export default function PrincipalDesk() {
  const { grant, has } = useSession();
  const { org, branch, campus, picker } = useCampus();
  const briefs = useLoad(() => api.reports(org, { to: 'principal', kind: 'brief' }), [org]);
  const dash = useLoad(() => (org && branch ? api.dashboardSchool(org, branch) : Promise.resolve(null)), [org, branch]);
  const weekly = useLoad(() => api.reports(org, { to: 'principal', kind: 'weekly' }), [org]);
  const decisions = useLoad(() => api.decisions(org, 'proposed'), [org]);
  const cov = useLoad(() => (org ? api.coverageAlerts(org, branch || undefined).catch(() => null) : Promise.resolve(null)), [org, branch]);
  const exm = useLoad(() => (org ? api.examsMonth(org, branch || undefined).catch(() => null) : Promise.resolve(null)), [org, branch]);
  const wb = useLoad(() => (org && has('principal', 'admin') ? api.wellbeingCounts(org) : Promise.resolve(null)), [org]);
  if (!grant || !has('principal', 'admin')) return <Page title="Principal desk"><NoAccess>The principal desk is for the principal and school admin.</NoAccess></Page>;
  const mine = <T extends { branch_id: string | null }>(l: T[] | null) => (l ?? []).filter((r) => !r.branch_id || !branch || r.branch_id === branch);
  const briefRow = mine(briefs.data)[0]; const b = briefRow ? normaliseBrief(briefRow.content) : null;
  const att = attendanceNote(briefRow?.content);
  const d = normaliseDashboard(dash.data); const week = mine(weekly.data)[0];
  return (
    <Page title="Principal desk" sub={campus?.branch_name} actions={<>{picker}<Link className="btn" to="/report-cards">Report cards</Link>{has('counsellor') && <Link className="btn" to="/wellbeing">Wellbeing watch</Link>}</>}>
      <ErrorNote error={briefs.error ?? dash.error ?? weekly.error ?? decisions.error ?? wb.error} />

      <section className="card" style={{ marginBottom: 14 }}>
        <div className="row between wrap"><div><h2 style={{ margin: 0 }}>Morning brief</h2>{briefRow && <ReportMeta r={briefRow} />}</div>
          <RunAgent org={org} branch={branch || null} agent="principal_brief" label="Send me today’s brief" primary onDone={briefs.reload} /></div>
        {briefs.loading ? <Loading /> : !b ? <Empty>No brief yet. Press “Send me today’s brief”.</Empty> : (
          <div className="col" style={{ marginTop: 10 }}>
            {!!b.headline.length && <ul className="dk-list bold">{b.headline.map((h, i) => <li key={i}>{h}</li>)}</ul>}
            {att.note && <div className="banner" role="status">Attendance: {att.note}</div>}
            <div className="grid c4">
              <Stat label="Students present" value={pct(b.attendance.studentsPct)} hint={att.asOf ? `Marked on ${fmtDate(att.asOf)}` : 'Not connected to any marked attendance yet'} />
              <Stat label="Classes today" value={b.classesToday ?? '—'} />
              <Stat label="Staff absent" value={b.attendance.staffAbsent.length} hint={b.attendance.staffAbsent.length ? `${b.attendance.staffAbsent.join(', ')} · ${b.attendance.autoCover} covered automatically` : att.staffMarked ? 'Everyone is in' : 'Not known — staff attendance not marked today'} />
              <Stat label="Students needing support" value={b.atRisk ?? '—'} hint="By topic mastery — names are with the class mentor" />
            </div>
            <div className="grid c2">
              <Stat label="Syllabus coverage" value={cov.data ? `${cov.data.length} behind` : '—'} hint={cov.data?.length ? cov.data.slice(0, 2).map((a) => `${a.section} ${a.chapter}`).join(' · ') : 'Every class is on plan'} />
              <Stat label="Exams this month" value={exm.data ? exm.data.exams.length : '—'} hint={exm.data?.drafts_waiting ? `${exm.data.drafts_waiting} paper(s) waiting for review` : undefined} />
            </div>
            <div className="grid c2">
              <div><h3>Classes behind plan</h3>{b.behind.length ? <table className="table"><thead><tr><th>Class</th><th>Subject</th><th>How far</th></tr></thead><tbody>{b.behind.map((x, i) => <tr key={i}><td>{x.section || '—'}</td><td>{x.subject || '—'}</td><td>{x.lag || '—'}</td></tr>)}</tbody></table> : <span className="small muted">No class is behind plan.</span>}</div>
              <div className="col gap-sm">
                {b.fees && <div><h3>Fees</h3><div className="small">Collected {inr(b.fees.collected)} · due {inr(b.fees.due)} · {b.fees.defaulters ?? '—'} families overdue</div></div>}
                {b.aiCost && <div><h3>AI cost this month</h3><div className="small">{inr(b.aiCost.month)} of {inr(b.aiCost.limit)} limit</div>{b.aiCost.share != null && <Bar value={b.aiCost.share} tone={b.aiCost.share >= 1 ? 'red' : b.aiCost.share >= 0.8 ? 'amber' : undefined} />}<Link className="small" to="/admin/cost">Open AI cost</Link></div>}
              </div>
            </div>
            {briefRow?.narrative && <div><div className="small bold" style={{ marginBottom: 4 }}>As sent on WhatsApp</div><div className="dk-wa small">{briefRow.narrative}</div></div>}
            <ExtraContent value={b.extras} />
          </div>)}
      </section>

      <section className="card" style={{ marginBottom: 14 }}>
        <h2 style={{ marginTop: 0 }}>Student wellbeing (numbers only)</h2>
        {wb.loading ? <Loading /> : !wb.data ? <span className="small muted">Not available.</span> : (
          <div className="col gap-sm">
            <div className="grid c4"><Stat label="Open" value={wb.data.open} /><Stat label="Being looked at" value={wb.data.acknowledged} /><Stat label="Closed" value={wb.data.closed} /><Stat label="New this week" value={wb.data.new_7d} /></div>
            <span className="small muted">Names, classes and notes are private to the school counsellor and are not shown here. If you are worried about a child, speak to the counsellor.</span>
          </div>)}
      </section>

      <section style={{ marginBottom: 14 }}>
        <h2>School health</h2>
        {dash.loading ? <Loading /> : !dash.data ? <Empty>No dashboard data for this campus yet.</Empty> : (
          <div className="col">
            {!!d.kpis.length && <div className="grid c4">{d.kpis.map((k) => { const v = kpiDisplay(k.key, k.value); return <Stat key={k.key} label={v.label} value={v.value} />; })}</div>}
            <div className="grid c2">
              <div className="card"><LineChart title="Class accuracy by day" yLabel="Answers correct" xLabel="Day" points={d.trend} max={1} format={(v) => `${Math.round(v * 100)}%`} />
                {d.trend.length >= 2 && <details className="small"><summary className="dk-click muted">Show as a table</summary><table className="table"><thead><tr><th>Day</th><th>Accuracy</th></tr></thead><tbody>{d.trend.map((t, i) => <tr key={i}><td>{t.label}</td><td>{pct(t.value)}</td></tr>)}</tbody></table></details>}</div>
              <div className="card dk-scroll"><h3>Class by class</h3>{d.sections.length ? <table className="table"><thead><tr><th>Class</th><th>Classes taught</th><th>Accuracy</th><th style={{ width: 150 }}>Syllabus covered</th></tr></thead>
                <tbody>{d.sections.map((s, i) => <tr key={i}><td className="bold">{s.label}</td><td>{s.sessions ?? '—'}</td><td>{pct(s.accuracy)}</td><td>{s.coverage == null ? '—' : <div className="row gap-sm"><div className="grow"><Bar value={s.coverage} /></div><span className="small">{pct(s.coverage)}</span></div>}</td></tr>)}</tbody></table> : <span className="small muted">No classes yet.</span>}</div>
            </div>
            <ExtraContent value={d.extras} />
          </div>)}
      </section>

      <section style={{ marginBottom: 14 }}>
        <h2>Decisions waiting for you</h2>
        {decisions.loading ? <Loading /> : <DecisionList decisions={mine(decisions.data)} onlyMine onChanged={decisions.reload} emptyText="Nothing is waiting for your decision." />}
        <p className="small muted" style={{ marginTop: 8 }}>Proposals waiting for other roles are on the <Link to="/coordinator">coordinator desk</Link>.</p>
      </section>

      <section>
        <h2>Coordinator’s weekly report</h2>
        {weekly.loading ? <Loading /> : !week ? <Empty>No weekly report has reached you yet{weekly.data?.length ? ` for this campus (latest for another campus: ${fmtDate(weekly.data[0].period_start)})` : ''}.</Empty> : <WeeklyView r={week} />}
      </section>
    </Page>);
}
