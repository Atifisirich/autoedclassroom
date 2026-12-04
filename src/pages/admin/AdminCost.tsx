import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Bar, Empty, ErrorNote, Loading, Page, Stat, Tabs, fmtDate, inr, pct, useAction, useLoad } from '../../ui/kit';
import { BarChart, NoAccess, useCampus, useSections } from '../staff/common';
import { humanKey } from '../staff/lib';
import { ADDON_LABEL, ALERT_TONE, billingCheck, cacheShare, classroomDaily, costAlert, dayAlerts, planName, rupees, thisMonth } from './lib';

type Tab = 'cost' | 'billing';
const rs = (v: number) => `₹${v < 100 ? v.toFixed(1) : Math.round(v).toLocaleString('en-IN')}`;

export default function AdminCost() {
  const { grant, has } = useSession();
  const { org, branch, picker } = useCampus();
  const [month, setMonth] = useState(thisMonth());
  const [tab, setTab] = useState<Tab>('cost');
  if (!grant || !has('principal', 'admin')) return <Page title="AI cost and billing"><NoAccess /></Page>;
  return (
    <Page title="AI cost and billing" sub="What the AI is costing, classroom by classroom, and what AutoEd will bill."
      actions={<>{picker}<label className="row gap-sm small bold">Month<input className="input dk-select" type="month" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label></>}>
      <Tabs<Tab> tabs={[{ id: 'cost', label: 'AI cost' }, { id: 'billing', label: 'Billing and add-ons' }]} value={tab} onChange={setTab} />
      {tab === 'cost' ? <Cost org={org} branch={branch} month={month} /> : <Billing org={org} branch={branch} month={month} />}
    </Page>);
}

function Cost({ org, branch, month }: { org: string; branch: string; month: string }) {
  const { data, error, loading } = useLoad(() => (org && branch ? api.costDashboard(org, branch, month) : Promise.resolve(null)), [org, branch, month]);
  if (loading) return <Loading what="Adding up AI cost" />;
  if (!data) return <><ErrorNote error={error} /><Empty>No cost data for this campus and month.</Empty></>;
  const alert = costAlert(data.total_inr, data.limit_inr);
  const rooms = classroomDaily(data.by_classroom ?? [], data.by_day ?? [], data.daily_alert_inr);
  const days = dayAlerts(data.by_day ?? [], data.daily_alert_inr, (data.by_classroom ?? []).filter((c) => c.classroom_id).length);
  const cache = cacheShare(data.by_feature ?? []);
  const crossed = days.filter((d) => d.crossed).length;
  return (
    <div className="col">
      <div className={`card ${alert.state === 'over' ? 'bad' : alert.state === 'near' ? 'warn' : ''}`}>
        <div className="row between wrap"><div><div className="small muted">Spent this month</div><div style={{ fontSize: 28, fontWeight: 700 }}>{inr(data.total_inr)} <span className="muted" style={{ fontSize: 15, fontWeight: 500 }}>of {data.limit_inr > 0 ? inr(data.limit_inr) : 'no'} limit</span></div></div>
          <span className={`pill ${ALERT_TONE[alert.state] ?? ''}`}>{alert.state === 'over' ? '⛔ ' : alert.state === 'near' ? '⚠ ' : alert.state === 'ok' ? '✓ ' : ''}{alert.label}</span></div>
        {alert.share != null && <div style={{ marginTop: 8 }}><Bar value={alert.share} tone={ALERT_TONE[alert.state]} /></div>}
        <div className="small muted" style={{ marginTop: 6 }}>Limits are set in <Link to="/admin">Settings</Link>. Daily alert: {inr(data.daily_alert_inr)} per classroom.</div>
      </div>
      <div className="grid c3">
        <Stat label="Days over the daily alert" value={crossed} hint={crossed ? 'See the day-by-day table' : 'None this month'} />
        <Stat label="Answered from the cache" value={pct(cache)} hint="Repeated lessons and questions are reused at no cost" />
        <Stat label="Classrooms over their limit" value={rooms.filter((r) => r.alert).length} />
      </div>
      <div className="card dk-scroll"><h3>Cost per classroom per day</h3>
        {!rooms.length ? <Empty>No AI use recorded this month.</Empty> : (
          <table className="table"><thead><tr><th>Classroom</th><th>This month</th><th>Average per day of use</th><th>Per student</th><th>Alert</th></tr></thead>
            <tbody>{rooms.map((r, i) => <tr key={r.classroom_id ?? i}><td className="bold">{r.label || (r.classroom_id ? 'Classroom' : 'Not tied to a classroom')}</td><td>{inr(r.cost_inr)}</td><td>{rs(r.perDay)}</td><td>{rs(r.per_student_inr ?? 0)}</td>
              <td>{r.alert ? <span className="pill red">⚠ Over the daily alert</span> : <span className="pill green">✓ Within alert</span>}</td></tr>)}</tbody></table>)}
        <p className="tiny muted" style={{ margin: '8px 0 0' }}>“Average per day of use” is the classroom’s month total divided by the days on which AI was used on this campus.</p>
      </div>
      <div className="card dk-scroll"><h3>Day by day (whole campus)</h3>
        {!days.length ? <Empty>No days with AI use.</Empty> : (
          <table className="table"><thead><tr><th>Day</th><th>Cost</th><th>Alert</th></tr></thead>
            <tbody>{days.map((d) => <tr key={d.day}><td>{fmtDate(d.day)}</td><td>{rs(d.cost_inr)}</td><td>{d.crossed ? <span className="pill red">⚠ Crossed the daily alert</span> : <span className="small muted">—</span>}</td></tr>)}</tbody></table>)}
      </div>
      <div className="grid c2">
        <div className="card"><BarChart title="Cost by feature" unit="₹ this month" rows={(data.by_feature ?? []).map((f) => ({ label: humanKey(f.feature), value: f.cost_inr }))} format={rs} />
          {!!(data.by_feature ?? []).length && <details className="small"><summary className="dk-click muted">Show as a table</summary><table className="table"><thead><tr><th>Feature</th><th>Cost</th><th>Times used</th><th>From cache</th></tr></thead><tbody>{data.by_feature.map((f) => <tr key={f.feature}><td>{humanKey(f.feature)}</td><td>{rs(f.cost_inr)}</td><td>{f.calls}</td><td>{f.cached}</td></tr>)}</tbody></table></details>}</div>
        <div className="card"><BarChart title="Cost by AI service" unit="₹ this month" rows={(data.by_provider ?? []).map((p) => ({ label: humanKey(p.provider), value: p.cost_inr }))} format={rs} /></div>
      </div>
    </div>);
}

function Billing({ org, branch, month }: { org: string; branch: string; month: string }) {
  const bill = useLoad(() => (org ? api.billingSummary(org, month) : Promise.resolve(null)), [org, month]);
  const b = bill.data; const check = b ? billingCheck(b) : null;
  return (
    <div className="col">
      <ErrorNote error={bill.error} />
      {bill.loading ? <Loading what="Preparing the bill" /> : !b ? <Empty>No billing summary for this month.</Empty> : (
        <div className="card dk-scroll"><h3>AutoEd bill for {month} (whole school)</h3>
          <table className="table"><thead><tr><th>Item</th><th>Number</th><th>Price each</th><th>Amount</th></tr></thead>
            <tbody>
              {b.lines.map((l, i) => <tr key={i}><td><b>{l.branch}</b> · {planName(l.plan)} plan</td><td>{l.students} students</td><td>{rupees(l.unit_paise)} per student</td><td>{rupees(l.amount_paise)}</td></tr>)}
              {b.addons.map((a, i) => <tr key={`a${i}`}><td>Add-on: {ADDON_LABEL[a.kind] ?? humanKey(a.kind)}</td><td>{a.count}</td><td>{a.count ? rupees(Math.round(a.amount_paise / a.count)) : '—'}</td><td>{rupees(a.amount_paise)}</td></tr>)}
              <tr><td className="bold" colSpan={3}>Total for the month</td><td className="bold">{rupees(b.total_paise)}</td></tr>
            </tbody></table>
          {check && !check.matches && <p className="tiny muted" style={{ margin: '8px 0 0' }}>The lines add up to {rupees(check.sum)}; the total includes adjustments or taxes not listed here.</p>}
          <p className="tiny muted" style={{ margin: '8px 0 0' }}>AI usage cost (the other tab) is separate from this plan bill.</p>
        </div>)}
      <Addons org={org} branch={branch} onChanged={bill.reload} />
    </div>);
}

function Addons({ org, branch, onChanged }: { org: string; branch: string; onChanged: () => Promise<void> }) {
  const { campus } = useCampus();
  const { sections, section, picker } = useSections(branch);
  const roster = useLoad(() => (section ? api.roster(section) : Promise.resolve([])), [section]);
  const [run, busy, error] = useAction();
  const [last, setLast] = useState<string | null>(null);
  const set = (p: { kind: 'home_tutor' | 'photoreal_avatar' | 'olympiad_track'; student?: string; classroom?: string; on: boolean }, what: string) => run(async () => { await api.addonSet({ org, ...p }); setLast(`${what}: switched ${p.on ? 'on' : 'off'}.`); await onChanged(); });
  const OnOff = ({ on, off }: { on: () => void; off: () => void }) => <span className="row gap-sm"><button className="btn sm" disabled={busy} onClick={on}>Switch on</button><button className="btn sm ghost" disabled={busy} onClick={off}>Switch off</button></span>;
  return (
    <div className="card col gap-sm"><h3>Manage add-ons</h3>
      <p className="small muted" style={{ margin: 0 }}>Add-ons are billed only where they are switched on. The bill above shows how many are on this month.</p>
      <ErrorNote error={error ?? roster.error} />{last && <div className="banner ok" role="status">{last}</div>}
      <div className="grid c2">
        <div><div className="bold small">Photoreal avatar, per classroom</div>
          {!campus?.photoreal_avatar && <div className="small muted">The photoreal avatar is switched off for this campus in <Link to="/admin">Settings</Link>; switch it on there first.</div>}
          <table className="table"><tbody>{sections.map((s) => <tr key={s.section_id}><td>{s.label}{s.room && <span className="tiny muted"> · room {s.room}</span>}</td><td><OnOff on={() => void set({ kind: 'photoreal_avatar', classroom: s.classroom_id, on: true }, `Photoreal avatar in ${s.label}`)} off={() => void set({ kind: 'photoreal_avatar', classroom: s.classroom_id, on: false }, `Photoreal avatar in ${s.label}`)} /></td></tr>)}</tbody></table>
          {!sections.length && <div className="small muted">No classrooms on this campus.</div>}</div>
        <div><div className="row between wrap"><span className="bold small">Home Tutor and Olympiad track, per student</span>{picker}</div>
          {!campus?.home_tutor && <div className="small muted">Home Tutor is switched off for this campus in <Link to="/admin">Settings</Link>.</div>}
          {roster.loading ? <Loading /> : <table className="table"><tbody>{(roster.data ?? []).map((s) => <tr key={s.id}><td>{s.roll_no ? `${s.roll_no}. ` : ''}{s.name}</td><td><span className="tiny muted">Home Tutor</span><OnOff on={() => void set({ kind: 'home_tutor', student: s.id, on: true }, `Home Tutor for ${s.name}`)} off={() => void set({ kind: 'home_tutor', student: s.id, on: false }, `Home Tutor for ${s.name}`)} /></td>
            <td><span className="tiny muted">Olympiad track</span><OnOff on={() => void set({ kind: 'olympiad_track', student: s.id, on: true }, `Olympiad track for ${s.name}`)} off={() => void set({ kind: 'olympiad_track', student: s.id, on: false }, `Olympiad track for ${s.name}`)} /></td></tr>)}</tbody></table>}
          <div className="tiny muted">Home Tutor also needs the parent’s consent — see <Link to="/admin/consent">Consent records</Link>.</div></div>
      </div>
    </div>);
}
