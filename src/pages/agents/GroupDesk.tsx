import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Empty, ErrorNote, Loading, Page, Stat, inr, pct, useLoad } from '../../ui/kit';
import { BarChart, JsonView, NoAccess } from '../staff/common';
import { ReportMeta, RunAgent } from './AgentBits';
import { groupSeries } from './lib';

const p100 = (v: number) => `${Math.round(v * 100)}%`;

export default function GroupDesk() {
  const { grant, has } = useSession();
  const org = grant?.org_id ?? '';
  const dash = useLoad(() => (org ? api.dashboardGroup(org) : Promise.resolve({ branches: [] })), [org]);
  const reports = useLoad(() => (org ? api.reports(org, { kind: 'group' }) : Promise.resolve([])), [org]);
  if (!grant || !has('principal', 'admin')) return <Page title="Group view"><NoAccess>The group view is for the principal and school admin.</NoAccess></Page>;
  const branches = dash.data?.branches ?? []; const s = groupSeries(branches); const latest = reports.data?.[0];
  return (
    <Page title="Group view" sub="How the campuses compare. Campuses are compared with each other — students never are."
      actions={<RunAgent org={org} branch={null} agent="group" label="Run group agent" onDone={async () => { await reports.reload(); await dash.reload(); }} />}>
      <ErrorNote error={dash.error ?? reports.error} />
      {dash.loading ? <Loading what="Loading campuses" /> : !branches.length ? <Empty>No campuses to compare yet.</Empty> : (
        <div className="col">
          <div className="grid c4">
            <Stat label="Campuses using Classroom" value={`${branches.filter((b) => b.enabled).length} of ${branches.length}`} />
            <Stat label="Classrooms" value={branches.reduce((a, b) => a + b.classrooms, 0)} />
            <Stat label="Students" value={branches.reduce((a, b) => a + b.students, 0).toLocaleString('en-IN')} />
            <Stat label="AI cost this month" value={inr(branches.reduce((a, b) => a + (b.ai_cost_inr ?? 0), 0))} />
          </div>
          <div className="grid c2">
            <div className="card"><BarChart title="Syllabus pace" unit="periods taught as a share of planned" rows={s.pace} max={1} format={p100} /></div>
            <div className="card"><BarChart title="Class accuracy" unit="answers correct in class" rows={s.accuracy} max={1} format={p100} /></div>
            <div className="card"><BarChart title="Attendance" unit="students present" rows={s.attendance} max={1} format={p100} /></div>
            <div className="card"><BarChart title="AI cost per student" unit="₹ this month" rows={s.costPerStudent} format={(v) => `₹${v.toFixed(v < 10 ? 1 : 0)}`} /></div>
            <div className="card"><BarChart title="Classes taught per classroom" unit="last 30 days" rows={s.sessionsPerClassroom} format={(v) => v.toFixed(1)} /></div>
          </div>
          <div className="card dk-scroll"><h3>All campuses</h3>
            <table className="table"><thead><tr><th>Campus</th><th>Classroom AI</th><th>Classrooms</th><th>Students</th><th>Syllabus pace</th><th>Accuracy</th><th>Attendance</th><th>AI cost</th><th>Classes, 30 days</th></tr></thead>
              <tbody>{branches.map((b) => <tr key={b.branch_id}><td className="bold">{b.name}</td><td>{b.enabled ? <span className="pill green">On</span> : <span className="pill">Off</span>}</td><td>{b.classrooms}</td><td>{b.students}</td><td>{pct(b.syllabus_pace)}</td><td>{pct(b.accuracy)}</td><td>{pct(b.attendance)}</td><td>{inr(b.ai_cost_inr)}</td><td>{b.sessions_30d}</td></tr>)}</tbody></table>
            <p className="tiny muted" style={{ margin: '8px 0 0' }}>Charts show only campuses where Classroom AI is switched on.</p></div>
        </div>)}
      <section style={{ marginTop: 16 }}>
        <h2>Latest report from the Group Agent</h2>
        {reports.loading ? <Loading /> : !latest ? <Empty>No group report yet. Press “Run group agent”.</Empty> : (
          <div className="card col gap-sm"><ReportMeta r={latest} />{latest.narrative && <p className="dk-clip" style={{ margin: 0 }}>{latest.narrative}</p>}<JsonView value={latest.content} /></div>)}
      </section>
    </Page>);
}
