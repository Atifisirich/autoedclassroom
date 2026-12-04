import { useState } from 'react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Empty, ErrorNote, Loading, Modal, Page, Tabs, fmtDate, fmtTime, useAction, useLoad } from '../../ui/kit';
import { NoAccess, downloadJson, useCampus, useSections } from '../staff/common';
import { humanKey } from '../staff/lib';
import { DELETION_ITEMS, deletionWarning, safeFile } from './lib';

type Tab = 'requests' | 'log' | 'export' | 'checklist';
type Req = Awaited<ReturnType<typeof api.dataRequests>>[number];

const CHECKLIST: [string, string][] = [
  ['The school decides', 'Under the Digital Personal Data Protection Act 2023, the school is the data fiduciary: it decides what student data is collected and why. AutoEd is the data processor and acts only on the school’s instructions.'],
  ['Data stays in India', 'All Classroom data is stored in the Mumbai region.'],
  ['No ads, no selling', 'Student data is never used for advertising and is never sold or shared with advertisers.'],
  ['Parents are in control', 'A parent can see everything held about their child, download it, and ask for it to be deleted. Requests appear on this page and should be answered promptly.'],
  ['Consent is recorded per child', 'Camera use, Home Tutor and WhatsApp updates each need a recorded parent consent, which a parent can withdraw at any time.'],
  ['Children are not ranked or profiled', 'No student or parent ever sees a rank. Attention and wellbeing signals are used only for learning support, never for discipline.'],
  ['Every look is logged', 'Each time a staff member opens a child’s data, it is written to the access log below.'],
];

export default function AdminPrivacy() {
  const { grant, has } = useSession();
  const [tab, setTab] = useState<Tab>('requests');
  if (!grant || !has('principal', 'admin')) return <Page title="Privacy and access log"><NoAccess /></Page>;
  const org = grant.org_id;
  return (
    <Page title="Privacy and access log" sub="Parents’ requests, who looked at what, and what the law expects of the school.">
      <Tabs<Tab> tabs={[{ id: 'requests', label: 'Requests from parents' }, { id: 'log', label: 'Access log' }, { id: 'export', label: 'Export a child’s data' }, { id: 'checklist', label: 'DPDP checklist' }]} value={tab} onChange={setTab} />
      {tab === 'requests' && <Requests org={org} />}
      {tab === 'log' && <AccessLog org={org} />}
      {tab === 'export' && <ExportOne />}
      {tab === 'checklist' && (
        <div className="card" style={{ maxWidth: 820 }}><h3>Data protection in plain language</h3>
          <ul className="dk-list">{CHECKLIST.map(([h, t]) => <li key={h} style={{ marginBottom: 8 }}><b>✓ {h}.</b> {t}</li>)}</ul>
          <p className="small muted" style={{ margin: 0 }}>This is a summary for school leaders, not legal advice.</p></div>)}
    </Page>);
}

function StudentPicker({ value, onChange }: { value: string; onChange: (id: string, name: string) => void }) {
  const { branch, picker: campusPicker } = useCampus();
  const { section, picker } = useSections(branch);
  const roster = useLoad(() => (section ? api.roster(section) : Promise.resolve([])), [section]);
  return (<span className="row wrap">{campusPicker}{picker}
    <label className="row gap-sm small bold">Student<select className="input dk-select" value={value} onChange={(e) => onChange(e.target.value, roster.data?.find((s) => s.id === e.target.value)?.name ?? '')}>
      <option value="">{roster.loading ? 'Loading…' : 'All students'}</option>{(roster.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label></span>);
}

function Requests({ org }: { org: string }) {
  const { data, error, loading, reload } = useLoad(() => api.dataRequests(org), [org]);
  const [run, busy, actionError] = useAction();
  const [confirm, setConfirm] = useState<Req | null>(null);
  const [typed, setTyped] = useState('');
  const handle = (r: Req, action: 'approve' | 'reject') => run(async () => {
    const out = await api.dataRequestHandle(r.id, action);
    if (action === 'approve' && r.kind === 'export' && out && typeof out === 'object') downloadJson(`${safeFile(r.name)}-data.json`, out);
    setConfirm(null); setTyped(''); await reload();
  });
  const open = (data ?? []).filter((r) => r.status === 'pending' || r.status === 'open' || r.status === 'requested');
  const closed = (data ?? []).filter((r) => !open.includes(r));
  const row = (r: Req, act: boolean) => (<tr key={r.id}><td className="small muted">{fmtDate(r.created_at)}</td><td className="bold">{r.name}</td>
    <td>{r.kind === 'delete' ? <span className="pill red">Delete all data</span> : <span className="pill blue">Copy of data</span>}</td>
    <td><span className={`pill ${r.status === 'approved' || r.status === 'done' ? 'green' : r.status === 'rejected' ? '' : 'amber'}`}>{act ? 'Waiting for you' : humanKey(r.status)}</span></td>
    <td>{act && <span className="row gap-sm"><button className={`btn sm ${r.kind === 'delete' ? 'danger' : 'good'}`} disabled={busy} onClick={() => (r.kind === 'delete' ? setConfirm(r) : void handle(r, 'approve'))}>{r.kind === 'delete' ? 'Approve deletion…' : 'Approve and prepare copy'}</button><button className="btn sm" disabled={busy} onClick={() => { if (window.confirm(`Reject this request for ${r.name}? The parent will be told.`)) void handle(r, 'reject'); }}>Reject</button></span>}</td></tr>);
  return (
    <div className="col">
      <ErrorNote error={error ?? actionError} />
      {loading ? <Loading /> : !(data ?? []).length ? <Empty>No requests from parents.</Empty> : (
        <div className="card dk-scroll"><table className="table"><thead><tr><th>Asked on</th><th>Student</th><th>Request</th><th>Status</th><th /></tr></thead>
          <tbody>{open.map((r) => row(r, true))}{closed.map((r) => row(r, false))}</tbody></table></div>)}
      <p className="small muted">Parents make these requests from the parent app. A parent has the right to a copy of their child’s data and to have it deleted.</p>
      {confirm && (
        <Modal title={`Delete all data for ${confirm.name}?`} onClose={() => { setConfirm(null); setTyped(''); }}>
          <p>{deletionWarning(confirm.name)}</p>
          <div className="small bold">What is deleted</div><ul className="dk-list small">{DELETION_ITEMS.map((d) => <li key={d}>{d}</li>)}</ul>
          <p className="small muted">The child’s name on the school roll is part of the school’s own records and is not affected. If the family may want a copy first, export the data before approving.</p>
          <label className="field">Type DELETE to confirm<input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></label>
          <ErrorNote error={actionError} />
          <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}><button className="btn" onClick={() => { setConfirm(null); setTyped(''); }}>Cancel</button><button className="btn danger" disabled={busy || typed.trim() !== 'DELETE'} onClick={() => void handle(confirm, 'approve')}>Delete permanently</button></div>
        </Modal>)}
    </div>);
}

function AccessLog({ org }: { org: string }) {
  const [student, setStudent] = useState(''); const [q, setQ] = useState('');
  const { data, error, loading } = useLoad(() => api.accessLog(org, student || undefined), [org, student]);
  const rows = (data ?? []).filter((r) => !q.trim() || `${r.email ?? ''} ${r.action} ${r.entity ?? ''} ${r.student ?? ''} ${r.role ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="col">
      <div className="row wrap between"><StudentPicker value={student} onChange={(id) => setStudent(id)} /><input className="input" style={{ maxWidth: 260 }} placeholder="Filter by person or action" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter the access log" /></div>
      <ErrorNote error={error} />
      {loading ? <Loading what="Loading access log" /> : !rows.length ? <Empty>No entries match.</Empty> : (
        <div className="card dk-scroll"><table className="table"><thead><tr><th>When</th><th>Who</th><th>Role</th><th>What they did</th><th>Record</th><th>Student</th></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}><td className="small">{fmtDate(r.at)} {fmtTime(r.at)}</td><td>{r.email ?? <span className="muted">System / agent</span>}</td><td className="small">{r.role ? humanKey(r.role) : '—'}</td><td>{humanKey(r.action)}</td><td className="small">{r.entity ? humanKey(r.entity) : '—'}</td><td>{r.student ?? '—'}</td></tr>)}</tbody></table>
          <p className="tiny muted" style={{ margin: '8px 0 0' }}>Showing the latest {rows.length} entries. The log cannot be edited or cleared.</p></div>)}
    </div>);
}

function ExportOne() {
  const [student, setStudent] = useState(''); const [name, setName] = useState('');
  const [run, busy, error] = useAction(); const [done, setDone] = useState<string | null>(null);
  const go = () => run(async () => { const data = await api.dataExport(student); downloadJson(`${safeFile(name || 'student')}-data.json`, data); setDone(`Downloaded everything held about ${name}. This export is recorded in the access log.`); });
  return (
    <div className="card col" style={{ maxWidth: 820 }}><h3>Export one child’s data</h3>
      <p className="small muted" style={{ margin: 0 }}>Everything AutoEd Classroom holds about one child, as a file you can hand to the parent. Keep the file safe — it contains personal data.</p>
      <StudentPicker value={student} onChange={(id, n) => { setStudent(id); setName(n); setDone(null); }} />
      <ErrorNote error={error} />{done && <div className="banner ok" role="status">{done}</div>}
      <div><button className="btn primary" disabled={busy || !student} onClick={() => void go()}>{busy ? 'Preparing…' : 'Download data file'}</button></div>
    </div>);
}
