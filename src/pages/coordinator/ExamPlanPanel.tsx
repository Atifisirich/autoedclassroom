// Review tab for wizard papers: approve, schedule with release rules, marking scheme, variants, moderation sample.
import { useState } from 'react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Empty, ErrorNote, Loading, Stat, useAction, useLoad } from '../../ui/kit';
import { localToIso } from '../staff/lib';
import { toLocalInput } from './lib';
import './coordinator.css';

export default function ExamPlanPanel({ examId, status, onChanged }: { examId: string; status: string; onChanged: () => unknown }) {
  const { has } = useSession();
  const plan = useLoad(() => api.examPlanGet(examId), [examId]);
  const queue = useLoad(() => api.examModerationQueue(examId), [examId]);
  const [run, busy, error] = useAction();
  const [note, setNote] = useState('');
  const [f, setF] = useState<{ starts: string; ends: string; rel: string; res: string; auto: boolean } | null>(null);
  const p = plan.data;
  if (plan.loading && !p) return <Loading what="Loading paper" />;
  if (!p) return <ErrorNote error={plan.error} />;
  const form = f ?? { starts: toLocalInput(p.starts_at), ends: toLocalInput(p.ends_at), rel: toLocalInput(p.release_at), res: toLocalInput(p.results_release_at), auto: p.results_auto };
  const set = (patch: Partial<typeof form>) => setF({ ...form, ...patch });
  const refresh = async () => { await Promise.all([plan.reload(), queue.reload(), onChanged()]); };
  const canApprove = has('reviewer', 'coordinator', 'principal', 'admin');
  const flagged = (p.marking_scheme ?? []).filter((r) => r.flagged);
  const wizard = p.meta?.wizard === true;
  const open = (queue.data ?? []).filter((m) => m.status === 'open');
  return (
    <div className="col gap-sm">
      <ErrorNote error={error ?? plan.error} />
      <div className="grid c4">
        <Stat label="Review" value={{ none: 'Not needed', pending: 'Waiting', approved: 'Approved', rejected: 'Changes needed' }[p.review_status]} hint={p.review_note ?? undefined} />
        <Stat label="Syllabus" value={p.syllabus.length || '—'} hint={p.syllabus.map((s) => s.name).join(', ')} />
        <Stat label="Flagged questions" value={flagged.length} hint={flagged.length ? 'AI-written, not confirmed by the textbook' : 'None'} />
        <Stat label="Moderation sample" value={`${p.moderation.done}/${p.moderation.done + p.moderation.open}`} hint={p.moderation.open ? `${p.moderation.open} to check` : 'Done'} />
      </div>

      {(p.review_status === 'pending' || p.review_status === 'rejected') && status === 'draft' && (
        <div className="card col gap-sm"><h3 style={{ margin: 0 }}>Approve this paper</h3>
          {!canApprove ? <div className="small muted">A reviewer or coordinator must approve it.</div> : (<>
            <textarea className="input" rows={2} placeholder="Note (needed if you ask for changes)" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="row gap-sm"><button className="btn good" disabled={busy} onClick={() => void run(async () => { await api.examReviewDecide(examId, true, note || undefined); await refresh(); })}>Approve</button>
              <button className="btn" disabled={busy || !note.trim()} onClick={() => void run(async () => { await api.examReviewDecide(examId, false, note); await refresh(); })}>Ask for changes</button></div></>)}
        </div>)}

      {(status === 'draft' || status === 'scheduled') && (p.review_status === 'approved' || p.review_status === 'none') && (
        <div className="card col gap-sm"><h3 style={{ margin: 0 }}>{status === 'scheduled' ? 'Schedule (change dates)' : 'Schedule'}</h3>
          <div className="row wrap gap-sm">
            <label className="col small bold">Starts<input className="input" type="datetime-local" value={form.starts} onChange={(e) => set({ starts: e.target.value })} /></label>
            <label className="col small bold">Closes<input className="input" type="datetime-local" value={form.ends} onChange={(e) => set({ ends: e.target.value })} /></label>
            <label className="col small bold">Visible to students and parents from<input className="input" type="datetime-local" value={form.rel} onChange={(e) => set({ rel: e.target.value })} /></label>
            <label className="col small bold">Results released from<input className="input" type="datetime-local" value={form.res} onChange={(e) => set({ res: e.target.value })} /></label>
          </div>
          <label className="small row gap-sm"><input type="checkbox" checked={form.auto} onChange={(e) => set({ auto: e.target.checked })} /> Release results automatically at that time (once every answer is checked)</label>
          <div className="small muted">Parents get an exam notice when it becomes visible and a reminder the day before. They wait in the outbox until you send them.</div>
          <button className="btn primary" disabled={busy || !form.starts} onClick={() => void run(async () => { await api.examSchedule(examId, { starts: localToIso(form.starts)!, ends: localToIso(form.ends) ?? null, release_at: localToIso(form.rel) ?? null, results_release_at: localToIso(form.res) ?? null, results_auto: form.auto }); setF(null); await refresh(); })}>{status === 'scheduled' ? 'Update schedule' : 'Schedule exam'}</button>
        </div>)}

      {wizard && (<div className="card col gap-sm"><h3 style={{ margin: 0 }}>Marking scheme</h3>
        <div className="dk-scroll"><table className="table"><thead><tr><th>#</th><th>Type</th><th>Marks</th><th>Level</th><th>Source</th><th>Answer / steps</th></tr></thead>
          <tbody>{(p.marking_scheme ?? []).map((r, i) => <tr key={r.id} className={r.flagged ? 'co-q flag' : ''}><td>{i + 1}</td><td>{r.type}</td><td>{r.marks}</td><td>{r.difficulty}</td><td className="small">{r.source}</td>
            <td className="small">{r.answer ?? ''}{r.rubric?.map((s, k) => <div key={k}>{s.step} ({s.marks})</div>)}</td></tr>)}</tbody></table></div>
        <div className="small muted">Variants: {p.variants.map((v) => v.label).join(', ') || 'none'}. Every variant has the same questions and the same marks at each position, in a different order.</div></div>)}

      <div className="card col gap-sm"><h3 style={{ margin: 0 }}>Moderation sample ({open.length} to check)</h3>
        <div className="small muted">About 10% of AI-marked long answers are checked by a person before results are released.</div>
        {!(queue.data ?? []).length ? <Empty>Nothing to moderate yet.</Empty> : (queue.data ?? []).map((m) => <ModItem key={m.id} item={m} locked={status === 'results_released'} onSaved={refresh} />)}
      </div>
    </div>);
}

function ModItem({ item, locked, onSaved }: { item: Awaited<ReturnType<typeof api.examModerationQueue>>[number]; locked: boolean; onSaved: () => unknown }) {
  const [marks, setMarks] = useState(String(item.moderator_marks ?? item.ai_marks ?? 0));
  const [run, busy, error] = useAction();
  const answer = typeof item.answer === 'object' && item.answer ? (item.answer.final ?? JSON.stringify(item.answer)) : String(item.answer ?? '');
  return (
    <div className="co-q col gap-sm"><ErrorNote error={error} />
      <div className="small"><b>{item.student}</b> · {item.question}</div>
      <div className="small dk-clip">{answer || <span className="muted">No answer</span>}</div>
      {item.feedback && <div className="tiny muted">AI note: {item.feedback}</div>}
      <div className="row gap-sm wrap"><label className="small row gap-sm">Marks <input className="input co-num" type="number" min={0} max={item.max_marks} step={0.5} value={marks} disabled={locked} onChange={(e) => setMarks(e.target.value)} /> / {item.max_marks} (AI gave {item.ai_marks})</label>
        <button className="btn sm" disabled={busy || locked} onClick={() => void run(async () => { await api.examModerate(item.id, Number(marks)); await onSaved(); })}>{item.status === 'open' ? 'Confirm' : 'Update'}</button>
        {item.status !== 'open' && <span className={`pill ${item.status === 'changed' ? 'amber' : 'green'}`}>{item.status === 'changed' ? 'Changed' : 'Confirmed'}</span>}</div>
    </div>);
}
