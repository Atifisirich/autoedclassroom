// Lesson quality by class and subject: how many students said "I'm lost", flags, parent complaints, sampled sessions.
import { useState } from 'react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import type { QualityRow } from '../../shared/plan/api-types';
import { Bar, Empty, ErrorNote, Loading, Modal, Page, Stat, Tabs, fmtDate, pct, useAction, useLoad } from '../../ui/kit';
import { NoAccess, useCampus } from '../staff/common';
import './coordinator.css';

type Tab = 'lessons' | 'samples' | 'notes' | 'paused';

export default function TeacherQuality() {
  const { grant, has } = useSession();
  const { org, branch, picker } = useCampus();
  const [days, setDays] = useState(30);
  const [tab, setTab] = useState<Tab>('lessons');
  const [note, setNote] = useState<QualityRow | null>(null); const [pause, setPause] = useState<QualityRow | null>(null);
  const rows = useLoad(() => (org ? api.teacherQuality(org, branch || undefined, days) : Promise.resolve([])), [org, branch, days]);
  const samples = useLoad(() => (org ? api.qualitySamples(org, Math.min(days, 30), 10) : Promise.resolve([])), [org, days]);
  const notes = useLoad(() => (org ? api.qualityNotesList(org) : Promise.resolve([])), [org]);
  const pauses = useLoad(() => (org ? api.lessonPausesList(org) : Promise.resolve([])), [org]);
  const [run, busy, error] = useAction();
  if (!grant || !has('coordinator', 'principal', 'admin', 'reviewer')) return <Page title="Lesson quality"><NoAccess>Lesson quality is for coordinators, reviewers and the principal.</NoAccess></Page>;
  const canAct = has('coordinator', 'principal', 'admin');
  const list = rows.data ?? [];
  const worst = list.filter((r) => (r.lost_rate ?? 0) >= 0.3).length;
  const reloadAll = () => Promise.all([rows.reload(), notes.reload(), pauses.reload(), samples.reload()]);
  const label = (r: { section: string; title: string | null; subject: string | null }) => `${r.section} · ${r.title ?? r.subject ?? 'Lesson'}`;
  return (
    <Page title="Lesson quality" sub="Judged by what students and parents tell us, never by a score on the teacher." actions={<>{picker}
      <label className="row gap-sm small bold">Last<select className="input dk-select" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 14, 30, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label></>}>
      <ErrorNote error={rows.error ?? error} />
      <div className="grid c4" style={{ marginBottom: 12 }}>
        <Stat label="Lessons taught" value={list.reduce((s, r) => s + r.sessions, 0)} /><Stat label="Lessons with many “I’m lost”" value={worst} hint="30% or more of the class" />
        <Stat label="Open flags" value={list.reduce((s, r) => s + r.open_flags, 0)} /><Stat label="Parent complaints" value={list.reduce((s, r) => s + r.complaints, 0)} />
      </div>
      <Tabs<Tab> tabs={[{ id: 'lessons', label: 'Lessons' }, { id: 'samples', label: `Sampled sessions (${samples.data?.length ?? 0})` }, { id: 'notes', label: 'Notes' }, { id: 'paused', label: `Paused (${pauses.data?.length ?? 0})` }]} value={tab} onChange={setTab} />
      {tab === 'lessons' && (rows.loading && !rows.data ? <Loading what="Loading lessons" /> : !list.length ? <Empty>No lessons were taught in this period.</Empty> : (
        <div className="card dk-scroll"><table className="table"><thead><tr><th>Class · subject</th><th>Lesson</th><th>Taught</th><th>“I’m lost”</th><th>Flags</th><th>Complaints</th><th /></tr></thead>
          <tbody>{list.map((r, i) => (
            <tr key={`${r.section_id}${r.script_id}${i}`}><td className="bold">{r.teacher_id}</td><td>{r.title ?? '—'}{r.shared && <div className="tiny muted">Shared library lesson</div>}</td>
              <td className="small">{r.sessions}× · {fmtDate(r.last_session)}</td>
              <td style={{ minWidth: 120 }}>{pct(r.lost_rate)}<Bar value={r.lost_rate ?? 0} tone={(r.lost_rate ?? 0) >= 0.3 ? 'red' : (r.lost_rate ?? 0) >= 0.15 ? 'amber' : 'green'} /></td>
              <td>{r.open_flags + r.flagged_answers}</td><td>{r.complaints}</td>
              <td><span className="row gap-sm">{r.paused ? <span className="pill amber">Paused</span> : canAct && r.script_id && <button className="btn sm" onClick={() => setPause(r)}>Pause / swap</button>}<button className="btn sm" onClick={() => setNote(r)}>Add note</button></span></td></tr>))}</tbody></table></div>))}
      {tab === 'samples' && (!(samples.data ?? []).length ? <Empty>No sessions to sample yet.</Empty> : (
        <div className="col gap-sm"><p className="small muted" style={{ margin: 0 }}>About 10% of recent classes, chosen at random for the Master Teacher to watch.</p>
          {(samples.data ?? []).map((s) => <div key={s.session_id} className="card row between wrap"><div><b>{label(s)}</b><div className="small muted">{fmtDate(s.date)} · {s.lost} student{s.lost === 1 ? '' : 's'} said “I’m lost”</div></div>
            {s.reviewed ? <span className="pill green">Reviewed</span> : <button className="btn sm" disabled={busy} onClick={() => { const t = window.prompt('Review note (what was good, what to fix)'); if (t?.trim()) void run(async () => { await api.qualityNoteAdd(org, { kind: 'review', note: t.trim(), session_id: s.session_id, script_id: s.script_id ?? undefined }); await reloadAll(); }); }}>Mark reviewed</button>}</div>)}</div>))}
      {tab === 'notes' && (!(notes.data ?? []).length ? <Empty>No notes yet.</Empty> : (
        <div className="col gap-sm">{(notes.data ?? []).map((n) => <div key={n.id} className="card row between wrap"><div><span className="pill">{n.kind === 'parent_complaint' ? 'Parent complaint' : n.kind === 'review' ? 'Session review' : 'Facilitator note'}</span> {n.note}<div className="tiny muted">{fmtDate(n.created_at)}</div></div>
          {n.status === 'open' && n.kind !== 'review' && canAct ? <button className="btn sm" disabled={busy} onClick={() => void run(async () => { await api.qualityNoteResolve(n.id); await notes.reload(); await rows.reload(); })}>Mark resolved</button> : <span className="pill green">{n.status === 'open' ? 'Recorded' : 'Resolved'}</span>}</div>)}</div>))}
      {tab === 'paused' && (!(pauses.data ?? []).length ? <Empty>No lessons are paused.</Empty> : (
        <div className="col gap-sm">{(pauses.data ?? []).map((p) => <div key={p.id} className="card row between wrap"><div><b>{p.title}</b><div className="small muted">{p.section_id ? 'One class' : 'Whole school'}{p.swap_title ? ` · replaced by “${p.swap_title}”` : ''}{p.reason ? ` · ${p.reason}` : ''}</div></div>
          {canAct && <button className="btn sm" disabled={busy} onClick={() => void run(async () => { await api.lessonPauseSet(org, p.script_id, false, { section: p.section_id ?? undefined }); await reloadAll(); })}>Resume</button>}</div>)}</div>))}
      {note && <NoteModal row={note} onClose={() => setNote(null)} onSave={(kind, text) => run(async () => { await api.qualityNoteAdd(org, { kind, note: text, section_id: note.section_id, script_id: note.script_id ?? undefined }); setNote(null); await reloadAll(); })} canComplaint={canAct || has('reviewer')} />}
      {pause && <PauseModal row={pause} org={org} onClose={() => setPause(null)} onDone={() => { setPause(null); void reloadAll(); }} />}
    </Page>);
}

function NoteModal({ row, onClose, onSave, canComplaint }: { row: QualityRow; onClose: () => void; onSave: (kind: 'parent_complaint' | 'facilitator_note', text: string) => unknown; canComplaint: boolean }) {
  const [kind, setKind] = useState<'parent_complaint' | 'facilitator_note'>(canComplaint ? 'parent_complaint' : 'facilitator_note'); const [text, setText] = useState('');
  return (
    <Modal title={`Note · ${row.section} ${row.title ?? ''}`} onClose={onClose}>
      <div className="col gap-sm">
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value as any)} aria-label="Kind of note">{canComplaint && <option value="parent_complaint">Parent complaint</option>}<option value="facilitator_note">Facilitator note</option></select>
        <textarea className="input" rows={4} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="What happened? Do not write a child's name." />
        <button className="btn primary" disabled={!text.trim()} onClick={() => void onSave(kind, text.trim())}>Save note</button>
      </div>
    </Modal>);
}

function PauseModal({ row, org, onClose, onDone }: { row: QualityRow; org: string; onClose: () => void; onDone: () => void }) {
  const lessons = useLoad(() => api.scripts({ status: 'checked', subject: row.subject ?? undefined }), [row.subject]);
  const [swap, setSwap] = useState(''); const [reason, setReason] = useState(''); const [one, setOne] = useState(true);
  const [run, busy, error] = useAction();
  return (
    <Modal title={`Pause “${row.title}”`} onClose={onClose}>
      <ErrorNote error={error ?? lessons.error} />
      <div className="col gap-sm">
        <p className="small muted" style={{ margin: 0 }}>The shared lesson is not changed. Only your school stops using it.</p>
        <label className="small bold">Replace with<select className="input" value={swap} onChange={(e) => setSwap(e.target.value)}><option value="">Nothing — just pause</option>
          {(lessons.data ?? []).filter((l) => l.id !== row.script_id).map((l) => <option key={l.id} value={l.id}>{l.title} (class {l.grade})</option>)}</select></label>
        <input className="input" placeholder="Reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        <label className="small row gap-sm"><input type="checkbox" checked={one} onChange={(e) => setOne(e.target.checked)} /> Only for {row.section}</label>
        <button className="btn primary" disabled={busy || !row.script_id} onClick={() => void run(async () => { await api.lessonPauseSet(org, row.script_id!, true, { section: one ? row.section_id : undefined, swap: swap || undefined, reason: reason || undefined }); onDone(); })}>Pause lesson</button>
      </div>
    </Modal>);
}
