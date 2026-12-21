import { Fragment, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import type { Question } from '../../shared/types';
import { Bar, Empty, ErrorNote, Loading, Page, Stat, Tabs, fmtTime, pct, useAction, useLoad } from '../../ui/kit';
import ExamPlanPanel from '../coordinator/ExamPlanPanel';
import { NoAccess } from './common';
import InvigilatorBoard from '../../exam/InvigilatorBoard';
import { EXAM_STATUS_LABEL, EXAM_STATUS_TONE, PROCTOR_LABEL, arr, asFraction, clampMarks, humanKey, proctorSummary, rankList, releaseBlock, str, verifyItems } from './lib';

type Tab = 'students' | 'live' | 'verify' | 'questions' | 'ranks' | 'paper';
type Review = Awaited<ReturnType<typeof api.examReview>>;

export default function ExamReview() {
  const { examId = '' } = useParams();
  const { grant, has, settings } = useSession();
  const { data, error, loading, reload } = useLoad(() => api.examReview(examId), [examId]);
  const [tab, setTab] = useState<Tab>('students');
  const [run, busy, actionError] = useAction();
  const [released, setReleased] = useState<number | null>(null);
  if (!grant || !has('mentor', 'coordinator', 'principal', 'admin', 'reviewer')) return <Page title="Exam review"><NoAccess /></Page>;
  if (loading && !data) return <Loading what="Loading exam" />;
  if (!data) return <Page title="Exam review"><ErrorNote error={has('reviewer') && !has('mentor', 'coordinator', 'principal', 'admin') ? null : error} /><Link to="/exams">Back to exams</Link>{has('reviewer') && <ExamPlanPanel examId={examId} status="draft" onChanged={reload} />}</Page>;
  const exam = data.exam ?? {}; const sessions = arr<Review['sessions'][number]>(data.sessions);
  const questions = arr<Question>(exam.questions);
  const status = str(exam.status);
  const block = releaseBlock(status, sessions);
  const toVerify = sessions.filter((s) => s.needs_verify).length;
  const submitted = sessions.filter((s) => s.status !== 'started' && s.status !== 'not_started').length;
  const showRanks = !!settings?.staff_rank_lists;
  const release = () => { if (window.confirm('Release results to students and parents? Report cards will be drafted for the mentor to review.')) void run(async () => { const r = await api.examRelease(examId); setReleased(r?.released ?? 0); await reload(); }); };
  const tabs: { id: Tab; label: string }[] = [{ id: 'paper', label: 'Paper & schedule' }, { id: 'students', label: 'Students' }, { id: 'live', label: status === 'live' ? 'Live invigilation' : 'Invigilation' }, { id: 'verify', label: `Teacher check${toVerify ? ` (${toVerify})` : ''}` }, { id: 'questions', label: 'Question analysis' }];
  if (showRanks) tabs.push({ id: 'ranks', label: 'Rank list (staff only)' });
  return (
    <Page title={str(exam.title, 'Exam')} sub={<>{str(exam.subject)} · {exam.duration_min ?? '—'} min · <span className={`pill ${EXAM_STATUS_TONE[status] ?? ''}`}>{EXAM_STATUS_LABEL[status] ?? status}</span></>}
      actions={<><Link className="btn" to="/exams">← Exams</Link><button className="btn primary" disabled={busy || !!block} title={block ?? ''} onClick={release}>Release results</button></>}>
      <ErrorNote error={error ?? actionError} />
      {released != null && <div className="banner ok" style={{ marginBottom: 12 }}>Results released for {released} student{released === 1 ? '' : 's'}. Report cards have been drafted — <Link to="/report-cards">open report cards</Link>.</div>}
      {block && status !== 'results_released' && <div className="banner" style={{ marginBottom: 12 }}><b>Results cannot be released yet.</b> {block}{toVerify > 0 && <> <button className="btn sm" onClick={() => setTab('verify')}>Start checking</button></>}</div>}
      <div className="grid c4" style={{ marginBottom: 14 }}>
        <Stat label="Students" value={sessions.length} /><Stat label="Submitted" value={submitted} />
        <Stat label="Waiting for teacher check" value={toVerify} hint={toVerify ? 'Long answers: AI suggests, teacher decides' : 'Nothing waiting'} />
        <Stat label="Auto-submitted" value={sessions.filter((s) => s.auto_submitted).length} hint="Time ran out or too many tab switches" />
      </div>
      <Tabs<Tab> tabs={tabs} value={tabs.some((t) => t.id === tab) ? tab : 'students'} onChange={setTab} />
      {tab === 'paper' && <ExamPlanPanel examId={examId} status={status} onChanged={reload} />}
      {tab === 'students' && <Students sessions={sessions} />}
      {tab === 'live' && <InvigilatorBoard examId={examId} />}
      {tab === 'verify' && <Verify sessions={sessions} questions={questions} locked={status === 'results_released'} onSaved={reload} />}
      {tab === 'questions' && <Analysis rows={arr(data.analysis)} />}
      {tab === 'ranks' && showRanks && <Ranks sessions={sessions} />}
    </Page>);
}

function Students({ sessions }: { sessions: Review['sessions'] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!sessions.length) return <Empty>No student has started this exam yet.</Empty>;
  const sum = (m: any): number | null => { if (!m) return null; if (typeof m.marks === 'number') return m.marks; const vals = Object.values(m).map((v: any) => (typeof v === 'number' ? v : typeof v?.marks === 'number' ? v.marks : null)).filter((v) => v != null) as number[]; return vals.length ? vals.reduce((a, b) => a + b, 0) : null; };
  return (
    <div className="card dk-scroll"><table className="table">
      <thead><tr><th>Student</th><th>Status</th><th>AI marks</th><th>Final marks</th><th>Submitted</th><th>Exam conduct</th></tr></thead>
      <tbody>{[...sessions].sort((a, b) => a.name.localeCompare(b.name)).map((s) => {
        const p = proctorSummary(s.proctor_events); const ai = sum(s.ai_marks);
        return (<Fragment key={s.id}>
          <tr>
            <td className="bold">{s.name}</td>
            <td><span className="pill">{humanKey(s.status)}</span>{s.needs_verify && <span className="pill amber" style={{ marginLeft: 6 }}>Needs teacher check</span>}</td>
            <td>{ai ?? '—'}</td><td className="bold">{s.final_marks ?? '—'}{s.max_marks != null && <span className="muted small"> / {s.max_marks}</span>}</td>
            <td>{s.auto_submitted ? <span className="pill amber">Auto-submitted</span> : <span className="small muted">By student</span>}</td>
            <td>{p.total + p.snapshots.length ? <button className="btn sm" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>{p.total} event{p.total === 1 ? '' : 's'}{p.snapshots.length ? ` · ${p.snapshots.length} snapshots` : ''}</button> : <span className="small muted">Nothing recorded</span>}</td>
          </tr>
          {open === s.id && (<tr><td colSpan={6} style={{ background: '#fafbfc' }}>
            <ul className="dk-list small">{arr<any>(s.proctor_events).filter((e) => e?.kind !== 'snapshot').map((e, i) => <li key={i}>{fmtTime(e?.at ?? e?.created_at)} — {PROCTOR_LABEL[e?.kind] ?? humanKey(str(e?.kind, 'event'))}</li>)}</ul>
            {!!p.snapshots.length && <div className="row wrap" style={{ marginTop: 8 }}>{p.snapshots.map((src, i) => <img key={i} className="dk-thumb" src={src} alt={`Camera snapshot ${i + 1} of ${s.name}`} loading="lazy" />)}</div>}
            <p className="tiny muted" style={{ margin: '8px 0 0' }}>These events are a prompt for a conversation, not proof of copying. Snapshots exist only where the parent gave consent for exam camera use.</p>
          </td></tr>)}
        </Fragment>);
      })}</tbody></table></div>);
}

function Verify({ sessions, questions, locked, onSaved }: { sessions: Review['sessions']; questions: Question[]; locked: boolean; onSaved: () => Promise<void> }) {
  const [onlyWaiting, setOnlyWaiting] = useState(true);
  const long = questions.filter((q) => q.type === 'long' || q.type === 'steps');
  if (!long.length) return <Empty>This exam has no long or step-by-step answers, so there is nothing for a teacher to check.{!questions.length && ' (The question paper was not included in the review data.)'}</Empty>;
  const list = sessions.filter((s) => !onlyWaiting || s.needs_verify).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="col">
      <div className="row between wrap"><p className="muted" style={{ margin: 0 }}>For each long answer the AI suggests marks and says why. You decide the final marks.</p>
        <label className="row gap-sm small"><input type="checkbox" checked={onlyWaiting} onChange={(e) => setOnlyWaiting(e.target.checked)} /> Only students still waiting</label></div>
      {!list.length && <Empty>Every long answer has been checked.</Empty>}
      {list.map((s) => <VerifyCard key={s.id} s={s} questions={questions} locked={locked} onSaved={onSaved} />)}
    </div>);
}
function VerifyCard({ s, questions, locked, onSaved }: { s: Review['sessions'][number]; questions: Question[]; locked: boolean; onSaved: () => Promise<void> }) {
  const items = verifyItems(s, questions);
  const [marks, setMarks] = useState<Record<string, string>>(() => Object.fromEntries(items.map((it) => [it.qid, String(it.teacher ?? it.ai.marks ?? '')])));
  const [run, busy, error] = useAction();
  const missing = items.some((it) => marks[it.qid] === '' || Number.isNaN(Number(marks[it.qid])));
  const save = () => run(async () => { await api.examVerify(s.id, Object.fromEntries(items.map((it) => [it.qid, clampMarks(Number(marks[it.qid]), it.max)]))); await onSaved(); });
  return (
    <div className="card col">
      <div className="row between wrap"><h3 style={{ margin: 0 }}>{s.name}</h3>{s.needs_verify ? <span className="pill amber">Waiting for teacher check</span> : <span className="pill green">Checked</span>}</div>
      {items.map((it, i) => (
        <div key={it.qid} className="dk-nest col gap-sm">
          <div className="small bold">{i + 1}. {it.question.text} <span className="muted">({it.max} marks)</span></div>
          <div className="card flat dk-clip" style={{ padding: 10 }}>{it.answer || <span className="muted">No answer written.</span>}</div>
          <div className="small"><b>AI suggests {it.ai.marks ?? '—'} / {it.max}.</b> <span className="dk-clip">{it.ai.reason || 'No reasoning was recorded.'}</span></div>
          {!!it.question.rubric?.length && <details className="small"><summary className="dk-click">Marking rubric</summary><ul className="dk-list">{it.question.rubric.map((r, j) => <li key={j}>{r.step} — {r.marks} mark{r.marks === 1 ? '' : 's'}</li>)}</ul></details>}
          <label className="row gap-sm small bold">Final marks<input className="input" style={{ width: 84 }} type="number" min={0} max={it.max} step={0.5} disabled={locked} value={marks[it.qid] ?? ''} onChange={(e) => setMarks({ ...marks, [it.qid]: e.target.value })} /> <span className="muted">out of {it.max}</span></label>
        </div>))}
      <ErrorNote error={error} />
      {!locked && <div className="row"><button className="btn primary" disabled={busy || missing} onClick={() => void save()}>{s.needs_verify ? 'Confirm marks' : 'Update marks'}</button>{missing && <span className="small muted">Enter marks for every answer.</span>}</div>}
    </div>);
}

function Analysis({ rows }: { rows: Review['analysis'] }) {
  if (!rows.length) return <Empty>Question analysis appears once students have submitted.</Empty>;
  return (
    <div className="card dk-scroll"><table className="table">
      <thead><tr><th>#</th><th>Question</th><th style={{ width: 220 }}>Class accuracy</th><th>Answered by</th></tr></thead>
      <tbody>{rows.map((r, i) => { const a = asFraction(r.accuracy); return (
        <tr key={r.id ?? i}><td>{i + 1}</td><td>{r.text}</td>
          <td>{a == null ? <span className="muted small">Not marked yet</span> : <div className="row gap-sm"><div className="grow"><Bar value={a} tone={a < 0.4 ? 'red' : a < 0.7 ? 'amber' : 'green'} /></div><span className="bold small" style={{ width: 40, textAlign: 'right' }}>{pct(a)}</span></div>}</td>
          <td>{r.n}</td></tr>); })}</tbody></table>
      <p className="small muted" style={{ margin: '10px 0 0' }}>Questions under 40% are worth re-teaching to the whole class before moving on.</p></div>);
}

function Ranks({ sessions }: { sessions: Review['sessions'] }) {
  const list = rankList(sessions);
  return (
    <div className="col">
      <div className="banner">For staff only. This list is never shown to students or parents, and must not be read out or displayed in class.</div>
      {!list.length ? <Empty>No final marks yet.</Empty> : <div className="card dk-scroll"><table className="table"><thead><tr><th>Rank</th><th>Student</th><th>Marks</th></tr></thead>
        <tbody>{list.map((r) => <tr key={r.name + r.rank}><td>{r.rank}</td><td>{r.name}</td><td>{r.marks}{r.max != null && <span className="muted small"> / {r.max}</span>}</td></tr>)}</tbody></table></div>}
    </div>);
}
