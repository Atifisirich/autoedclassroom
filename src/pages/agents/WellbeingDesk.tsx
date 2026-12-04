import { useState } from 'react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Empty, ErrorNote, Loading, Page, fmtDate, useAction, useLoad } from '../../ui/kit';
import { JsonView, isPermissionError, useCampus } from '../staff/common';
import { humanKey } from '../staff/lib';
import { RunAgent } from './AgentBits';

type Flag = Awaited<ReturnType<typeof api.wellbeingList>>[number];
const TONE: Record<string, string> = { open: 'amber', new: 'amber', acknowledged: 'blue', closed: 'green' };

function Calm() {
  return <div className="card dk-calm"><h2>This page is for the school counsellor</h2><p className="muted">Wellbeing notes are private. Only the counsellor and the principal can open them. If you are worried about a student, please speak to the counsellor directly.</p></div>;
}

export default function WellbeingDesk() {
  const { grant, has } = useSession();
  const { org, branch } = useCampus();
  const allowed = !!grant && has('counsellor', 'principal');
  const { data, error, loading, reload } = useLoad(() => (allowed && org ? api.wellbeingList(org) : Promise.resolve([])), [org, allowed]);
  const [showClosed, setShowClosed] = useState(false);
  if (!allowed || isPermissionError(error)) return <Page title="Wellbeing watch"><Calm /></Page>;
  const list = (data ?? []).filter((f) => showClosed || f.status !== 'closed');
  return (
    <Page title="Wellbeing watch" sub="A quiet prompt to check in with a child — never a label."
      actions={<RunAgent org={org} branch={branch || null} agent="wellbeing" label="Run wellbeing watch" onDone={reload} />}>
      <div className="card tint" style={{ marginBottom: 14 }}>
        <b>Private.</b> These flags are visible only to the counsellor and the principal. They never appear in agent reports, on the coordinator or principal desks, in report cards, or to mentors, students and parents. Opening this page is recorded in the access log.
      </div>
      <ErrorNote error={error} />
      <div className="row between wrap" style={{ marginBottom: 10 }}><span className="small muted">Flags come from sudden drops in scores, repeated absences and low mood check-ins. They are a reason to talk, not a conclusion.</span>
        <label className="row gap-sm small"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show closed</label></div>
      {loading ? <Loading /> : !list.length ? <Empty>No open flags.</Empty> : <div className="col">{list.map((f) => <FlagCard key={f.id} f={f} onSaved={reload} />)}</div>}
    </Page>);
}

function FlagCard({ f, onSaved }: { f: Flag; onSaved: () => Promise<void> }) {
  const [notes, setNotes] = useState(f.notes ?? '');
  const [run, busy, error] = useAction();
  const act = (status: 'acknowledged' | 'closed') => run(async () => { await api.wellbeingUpdate(f.id, status, notes.trim() || undefined); await onSaved(); });
  return (
    <div className="card col gap-sm">
      <div className="row between wrap"><div><h3 style={{ margin: 0 }}>{f.name}</h3><div className="tiny muted">{f.section} · raised {fmtDate(f.created_at)}</div></div><span className={`pill ${TONE[f.status] ?? ''}`}>{humanKey(f.status)}</span></div>
      <div><b>Why:</b> {f.reason}</div>
      {f.signals != null && <div className="dk-nest small"><div className="bold" style={{ marginBottom: 4 }}>Signals</div><JsonView value={f.signals} /></div>}
      {f.status !== 'closed' ? (<>
        <label className="field">Counsellor’s notes (private)<textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Spoke with her on Tuesday; grandmother unwell. Will check in again next week." /></label>
        <div className="row wrap">{f.status !== 'acknowledged' && <button className="btn primary sm" disabled={busy} onClick={() => void act('acknowledged')}>I’m looking into this</button>}
          {f.status === 'acknowledged' && <button className="btn sm" disabled={busy || notes === (f.notes ?? '')} onClick={() => void act('acknowledged')}>Save notes</button>}
          <button className="btn sm" disabled={busy} onClick={() => void act('closed')}>Close</button></div>
      </>) : f.notes && <div className="small dk-clip"><b>Notes:</b> {f.notes}</div>}
      <ErrorNote error={error} />
    </div>);
}
