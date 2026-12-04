// Pieces shared by the agent desks.
import { useState } from 'react';
import { api, type AgentDecision, type AgentName, type AgentReport } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Empty, ErrorNote, Modal, fmtDate, useAction } from '../../ui/kit';
import { JsonView } from '../staff/common';
import { humanKey } from '../staff/lib';
import { decisionState, sortDecisions } from './lib';

export const AGENT_LABEL: Record<string, string> = { class_daily: 'Class Teacher Agent', class: 'Class Teacher Agent', coordinator_weekly: 'Coordinator Agent', coordinator: 'Coordinator Agent', principal_brief: 'Principal Agent', principal: 'Principal Agent', wellbeing: 'Wellbeing watch', parent_digest: 'Parent digest', group: 'Group Agent', plan_week: 'Lesson planner', nightly: 'Nightly run' };
export const agentLabel = (a: string) => AGENT_LABEL[a] ?? humanKey(a);

/** "Run agent now" button with its own busy / error / done state. */
export function RunAgent({ org, branch, agent, args, label, onDone, primary }: { org: string; branch: string | null; agent: AgentName; args?: Record<string, any>; label: string; onDone?: () => void | Promise<void>; primary?: boolean }) {
  const [run, busy, error] = useAction();
  const [done, setDone] = useState<string | null>(null);
  const go = () => run(async () => { setDone(null); const r = await api.agentRun(org, branch, agent, args ?? {}); setDone(r?.status === 'error' || r?.status === 'failed' ? 'The agent ran into a problem — see Agent runs.' : 'Done.'); await onDone?.(); });
  return (<span className="row gap-sm dk-noprint">
    <button className={`btn ${primary ? 'primary' : ''}`} disabled={busy || !org} onClick={() => void go()}>{busy ? 'Agent is working…' : label}</button>
    {done && <span className="small muted" role="status">{done}</span>}{error && <span className="small" role="alert" style={{ color: 'var(--red)' }}>{error}</span>}
  </span>);
}

export function ExtraContent({ value }: { value: Record<string, unknown> | null }) {
  if (!value) return null;
  return <details className="small"><summary className="dk-click muted">More from this report</summary><div style={{ marginTop: 8 }}><JsonView value={value} /></div></details>;
}
export function ReportMeta({ r }: { r: AgentReport }) {
  return <span className="tiny muted">{agentLabel(r.from_agent)} → {agentLabel(r.to_agent)} · {r.period_start === r.period_end ? fmtDate(r.period_start) : `${fmtDate(r.period_start)} – ${fmtDate(r.period_end)}`}</span>;
}

/** Agents propose; a person with the right role approves or rejects, with a note. */
export function DecisionList({ decisions, onChanged, onlyMine, emptyText }: { decisions: AgentDecision[]; onChanged: () => void | Promise<void>; onlyMine?: boolean; emptyText?: string }) {
  const { has } = useSession();
  const [acting, setActing] = useState<{ d: AgentDecision; action: 'approve' | 'reject' } | null>(null);
  const [note, setNote] = useState('');
  const [run, busy, error] = useAction();
  const list = sortDecisions(decisions, has).filter((d) => !onlyMine || decisionState(d, has).kind === 'act');
  const submit = () => acting && run(async () => { await api.decisionAct(acting.d.id, acting.action, note.trim() || undefined); setActing(null); setNote(''); await onChanged(); });
  if (!list.length) return <Empty>{emptyText ?? 'No proposals from the agents right now.'}</Empty>;
  return (
    <div className="col">
      {list.map((d) => {
        const st = decisionState(d, has);
        return (
          <div key={d.id} className={`card ${st.kind === 'act' ? 'tint' : ''}`}>
            <div className="row between wrap top">
              <div className="grow"><div className="row wrap gap-sm"><h3 style={{ margin: 0 }}>{d.title}</h3><span className="pill">{humanKey(d.kind)}</span></div>
                <div className="tiny muted">Proposed by {agentLabel(d.agent)} · {fmtDate(d.created_at)}</div></div>
              <span className={`pill ${st.kind === 'act' ? 'blue' : st.kind === 'waiting' ? 'amber' : d.status === 'rejected' ? 'red' : 'green'}`}>{st.label}</span>
            </div>
            {d.detail && <p className="dk-clip" style={{ margin: '8px 0 0' }}>{d.detail}</p>}
            {d.payload != null && typeof d.payload === 'object' && !!Object.keys(d.payload).length && <details className="small" style={{ marginTop: 6 }}><summary className="dk-click muted">What exactly will change</summary><div style={{ marginTop: 8 }}><JsonView value={d.payload} /></div></details>}
            {d.decision_note && <div className="small" style={{ marginTop: 6 }}><b>Note:</b> {d.decision_note}{d.decided_at ? ` (${fmtDate(d.decided_at)})` : ''}</div>}
            {st.kind === 'act' && <div className="row" style={{ marginTop: 10 }}><button className="btn good sm" onClick={() => { setNote(''); setActing({ d, action: 'approve' }); }}>Approve</button><button className="btn sm" onClick={() => { setNote(''); setActing({ d, action: 'reject' }); }}>Reject</button><span className="small muted">Nothing happens until you approve.</span></div>}
          </div>);
      })}
      {acting && (
        <Modal title={`${acting.action === 'approve' ? 'Approve' : 'Reject'}: ${acting.d.title}`} onClose={() => setActing(null)}>
          <label className="field">Note {acting.action === 'reject' ? '(tell the agent why, so the next proposal is better)' : '(optional)'}<textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <ErrorNote error={error} />
          <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}><button className="btn" onClick={() => setActing(null)}>Cancel</button>
            <button className={`btn ${acting.action === 'approve' ? 'good' : 'danger'}`} disabled={busy || (acting.action === 'reject' && !note.trim())} onClick={() => void submit()}>{acting.action === 'approve' ? 'Approve' : 'Reject'}</button></div>
        </Modal>)}
    </div>);
}
