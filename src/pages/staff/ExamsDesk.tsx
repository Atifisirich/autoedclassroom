import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import type { Question, QuestionType } from '../../shared/types';
import { Empty, ErrorNote, Loading, Modal, Page, fmtDate, fmtTime, useAction, useLoad } from '../../ui/kit';
import { NoAccess, useCampus, useSections } from './common';
import ExamWizard from '../coordinator/ExamWizard';
import QuestionFields, { Q_TYPE_LABEL } from './QuestionFields';
import { EXAM_STATUS_LABEL, EXAM_STATUS_TONE, blankQuestion, examNextStep, examProblems, localToIso, paperTotals } from './lib';

const TERMS = ['Term 1', 'Term 2', 'Periodic Test 1', 'Periodic Test 2', 'Half-yearly', 'Annual'];
const CONFIRM: Record<string, string> = {
  scheduled: 'Schedule this exam? Students will see it in their exam list.',
  live: 'Go live now? Students in this class will be able to start the exam.',
  closed: 'Close this exam? Students still writing will be submitted automatically.',
};

export default function ExamsDesk() {
  const { grant, has } = useSession();
  const { branch, campus, picker: campusPicker } = useCampus();
  const { sections, section, info, picker, error: sectionsError } = useSections(branch);
  const exams = useLoad(() => (section ? api.examList(section) : Promise.resolve([])), [section]);
  const [creating, setCreating] = useState(false);
  const [wizard, setWizard] = useState(false);
  const [run, busy, actionError] = useAction();
  if (!grant || !has('mentor', 'coordinator', 'principal', 'admin')) return <Page title="Exams"><NoAccess /></Page>;
  const setStatus = (id: string, to: 'scheduled' | 'live' | 'closed') => { if (window.confirm(CONFIRM[to])) void run(async () => { await api.examSetStatus(id, to); await exams.reload(); }); };
  return (
    <Page title="Exams" sub="Objective answers are marked at once. Long answers get AI marks plus a teacher check before results are released."
      actions={<>{campusPicker}{picker}<button className="btn" disabled={!sections.length} onClick={() => setWizard(true)}>Exam wizard</button><button className="btn primary" disabled={!section} onClick={() => setCreating(true)}>Create exam</button></>}>
      <ErrorNote error={sectionsError ?? exams.error ?? actionError} />
      {exams.loading ? <Loading what="Loading exams" /> : !(exams.data ?? []).length ? <Empty>No exams for {info?.label ?? 'this class'} yet.</Empty> : (
        <div className="card dk-scroll"><table className="table">
          <thead><tr><th>Exam</th><th>Subject</th><th>Starts</th><th>Length</th><th>Paper</th><th>Status</th><th>Students</th><th /></tr></thead>
          <tbody>{(exams.data ?? []).map((e) => {
            const step = examNextStep(e.status);
            return (<tr key={e.id}>
              <td><Link className="bold" to={`/exams/${e.id}`}>{e.title}</Link></td><td>{e.subject}</td>
              <td className="small">{e.starts_at ? `${fmtDate(e.starts_at)}, ${fmtTime(e.starts_at)}` : 'Not set'}</td><td>{e.duration_min} min</td>
              <td className="small">{e.n_questions} questions · {e.max_marks} marks</td>
              <td><span className={`pill ${EXAM_STATUS_TONE[e.status] ?? ''}`}>{EXAM_STATUS_LABEL[e.status] ?? e.status}</span>{e.review_status === 'pending' && <div className="tiny muted">Waiting for review</div>}{e.review_status === 'rejected' && <div className="tiny muted">Changes needed</div>}</td>
              <td className="small">{e.counts ? <>{e.counts.started} started · {e.counts.submitted} submitted{e.counts.needs_verify > 0 && <> · <span className="pill amber">{e.counts.needs_verify} to check</span></>}</> : '—'}</td>
              <td><span className="row gap-sm">{step && <button className="btn sm" disabled={busy} onClick={() => setStatus(e.id, step.to)}>{step.label}</button>}<Link className="btn sm" to={`/exams/${e.id}`}>{e.status === 'closed' ? 'Check & release' : 'Review'}</Link></span></td>
            </tr>);
          })}</tbody></table></div>)}
      {wizard && <ExamWizard sections={sections} onClose={() => setWizard(false)} onDone={() => { setWizard(false); void exams.reload(); }} />}
      {creating && section && <CreateExam section={section} label={info?.label ?? ''} cameraMode={campus?.camera_mode ?? 'off'} onClose={() => setCreating(false)} onDone={() => { setCreating(false); void exams.reload(); }} />}
    </Page>);
}

function CreateExam({ section, label, cameraMode, onClose, onDone }: { section: string; label: string; cameraMode: string; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(''); const [subject, setSubject] = useState('Mathematics'); const [term, setTerm] = useState(TERMS[0]);
  const [duration, setDuration] = useState(40); const [starts, setStarts] = useState('');
  const [shuffleQ, setShuffleQ] = useState(true); const [shuffleO, setShuffleO] = useState(true); const [camera, setCamera] = useState(false); const [maxTabs, setMaxTabs] = useState(3);
  const [questions, setQuestions] = useState<Question[]>([]); const [nDraft, setNDraft] = useState(10);
  const [run, busy, error] = useAction();
  const [tried, setTried] = useState(false);
  const cameraAllowed = cameraMode !== 'off';
  const overview = useLoad(() => api.sectionOverview(section).catch(() => null), [section]);
  const subjects = [...new Set(['Mathematics', 'Science', 'English', 'Social Science', 'Hindi', ...((overview.data?.coverage ?? []).map((c) => c.subject))])];
  const problems = examProblems({ title, subject, duration_min: duration, questions });
  const totals = paperTotals(questions);
  const draft = () => run(async () => {
    const qs = await api.examDraft({ section_id: section, subject, n: nDraft });
    if (!qs?.length) throw new Error(`No checked lessons with questions were found for ${subject} in this class yet. Add questions by hand below.`);
    const taken = new Set(questions.map((q) => q.id));
    setQuestions([...questions, ...qs.map((q) => { let id = q.id; while (taken.has(id)) id = `${id}_2`; taken.add(id); return { ...q, id }; })]);
  });
  const add = (t: QuestionType) => setQuestions([...questions, blankQuestion(t, questions.map((q) => q.id))]);
  const create = () => { setTried(true); if (problems.length) return; void run(async () => {
    await api.examCreate({ section_id: section, subject, title: title.trim(), term, duration_min: duration, starts_at: localToIso(starts), questions,
      settings: { shuffle_questions: shuffleQ, shuffle_options: shuffleO, camera_snapshots: cameraAllowed && camera, max_tab_switches: maxTabs } });
    onDone();
  }); };
  return (
    <Modal title={`Create exam · ${label}`} onClose={onClose}>
      <div className="col">
        <label className="field">Title<input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Fractions — Periodic Test 1" /></label>
        <div className="grid c2">
          <label className="field">Subject<select className="input" value={subject} onChange={(e) => setSubject(e.target.value)}>{subjects.map((s) => <option key={s}>{s}</option>)}</select></label>
          <label className="field">Term<select className="input" value={term} onChange={(e) => setTerm(e.target.value)}>{TERMS.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label className="field">Duration (minutes)<input className="input" type="number" min={5} max={240} value={duration} onChange={(e) => setDuration(Number(e.target.value) || 0)} /></label>
          <label className="field">Start time<input className="input" type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} /></label>
        </div>
        <div className="card flat col gap-sm">
          <h3>Exam rules</h3>
          <label className="dk-check"><input type="checkbox" checked={shuffleQ} onChange={(e) => setShuffleQ(e.target.checked)} />Shuffle the order of questions for each student</label>
          <label className="dk-check"><input type="checkbox" checked={shuffleO} onChange={(e) => setShuffleO(e.target.checked)} />Shuffle the options of multiple-choice questions</label>
          <label className="dk-check" style={{ opacity: cameraAllowed ? 1 : 0.6 }}><input type="checkbox" checked={cameraAllowed && camera} disabled={!cameraAllowed} onChange={(e) => setCamera(e.target.checked)} />Take camera snapshots during the exam</label>
          {!cameraAllowed
            ? <div className="small muted">Camera snapshots are not available: the camera is switched off for this campus. The principal can change this in Settings; each child also needs a recorded parent consent for exam camera use.</div>
            : camera && <div className="small muted">Snapshots are taken only for students whose parents have given consent for exam camera use, and are visible only to staff reviewing this exam.</div>}
          <label className="row gap-sm small bold">Auto-submit after this many tab switches<input className="input" style={{ width: 74 }} type="number" min={1} max={20} value={maxTabs} onChange={(e) => setMaxTabs(Math.max(1, Number(e.target.value) || 1))} /></label>
        </div>
        <div className="row between wrap"><h3 style={{ margin: 0 }}>Questions · {totals.n} · {totals.marks} marks</h3>
          <span className="row gap-sm"><input className="input" style={{ width: 64 }} type="number" min={1} max={40} value={nDraft} onChange={(e) => setNDraft(Math.max(1, Number(e.target.value) || 1))} aria-label="How many questions to draft" />
            <button className="btn" disabled={busy} onClick={() => void draft()}>Draft from lessons</button></span></div>
        <p className="small muted" style={{ margin: 0 }}>“Draft from lessons” picks questions from the checked lessons this class has been taught. Read every question before you create the exam — you can edit, add or remove.{totals.needsTeacher > 0 && ` ${totals.needsTeacher} question${totals.needsTeacher === 1 ? '' : 's'} will need a teacher check after the exam.`}</p>
        {questions.map((q, i) => <QuestionFields key={q.id} q={q} n={i + 1} onChange={(n) => setQuestions(questions.map((x, j) => (j === i ? n : x)))} onDelete={() => setQuestions(questions.filter((_, j) => j !== i))} />)}
        <div className="row gap-sm wrap"><span className="small bold">Add:</span>{(Object.keys(Q_TYPE_LABEL) as QuestionType[]).map((t) => <button key={t} className="btn sm" onClick={() => add(t)}>+ {Q_TYPE_LABEL[t]}</button>)}</div>
        <ErrorNote error={error} />
        {tried && !!problems.length && <div className="banner err" role="alert"><b>Before creating:</b><ul className="dk-list">{problems.slice(0, 8).map((p, i) => <li key={i}>{p}</li>)}</ul></div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={create}>Create as draft</button></div>
      </div>
    </Modal>);
}
