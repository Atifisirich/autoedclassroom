import { useEffect, useMemo, useState } from 'react';
import { api, type ScriptRow } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Empty, ErrorNote, Loading, Page, pct, useAction, useLoad } from '../../ui/kit';
import { NoAccess } from '../staff/common';
import { asFraction } from '../staff/lib';
import LessonPreview from './LessonPreview';
import { KIND_LABEL, PASS_MARK, SELF_CHECK, TEACHING_MOVES, quizCorrect, quizPick, quizScore, rubricFeedback, trainingStatus, type SelfCheckId } from './lib';
import './studio.css';
import '../staff/desks.css';

type Stage = 'watch' | 'practise' | 'quiz';
const STATUS_LABEL: Record<string, string> = { watching: 'Watching', practised: 'Practised', passed: 'Passed' };
const STATUS_TONE: Record<string, string> = { watching: '', practised: 'blue', passed: 'green' };

export default function Upskilling() {
  const { grant, me, has } = useSession();
  const org = grant?.org_id ?? ''; const user = me?.user_id ?? '';
  const lessons = useLoad(() => api.scripts({ status: 'checked' }), []);
  const progress = useLoad(() => (org && user ? api.training(org, user) : Promise.resolve([])), [org, user]);
  const [open, setOpen] = useState<string | null>(null);
  if (!grant || !has('mentor', 'coordinator', 'reviewer', 'principal', 'admin')) return <Page title="Teacher upskilling"><NoAccess /></Page>;
  const mine = new Map((progress.data ?? []).map((p) => [p.script_id, p]));
  if (open) return <Session scriptId={open} org={org} user={user} prior={mine.get(open) ?? null} onClose={() => { setOpen(null); void progress.reload(); }} />;
  const passed = (progress.data ?? []).filter((p) => p.status === 'passed').length;
  return (
    <Page title="Teacher upskilling" sub="Watch how the AI teaches a topic, practise explaining a step yourself, get feedback, then take a short quiz.">
      <ErrorNote error={lessons.error ?? progress.error} />
      <div className="card tint" style={{ marginBottom: 14 }}>
        <b>Your progress:</b> {passed} lesson{passed === 1 ? '' : 's'} passed · {(progress.data ?? []).filter((p) => p.status !== 'passed').length} in progress. Your notes and scores are visible only to you.
      </div>
      {lessons.loading ? <Loading what="Loading checked lessons" /> : !(lessons.data ?? []).length ? <Empty>No checked lessons yet. Lessons appear here once a reviewer has checked them.</Empty> : (
        <div className="card dk-scroll"><table className="table">
          <thead><tr><th>Lesson</th><th>Class</th><th>Subject</th><th>My progress</th><th>Quiz</th><th /></tr></thead>
          <tbody>{(lessons.data ?? []).map((l) => {
            const p = mine.get(l.id);
            return (<tr key={l.id}><td className="bold">{l.title}</td><td>{l.grade}</td><td>{l.subject}</td>
              <td>{p ? <span className={`pill ${STATUS_TONE[p.status] ?? ''}`}>{STATUS_LABEL[p.status] ?? p.status}</span> : <span className="muted small">Not started</span>}</td>
              <td>{p?.quiz_score != null ? pct(asFraction(p.quiz_score)) : '—'}</td>
              <td><button className="btn sm primary" onClick={() => setOpen(l.id)}>{p ? 'Continue' : 'Start'}</button></td></tr>);
          })}</tbody></table></div>)}
    </Page>);
}

function Session({ scriptId, org, user, prior, onClose }: { scriptId: string; org: string; user: string; prior: { status: string; quiz_score: number | null; self_notes: string | null; feedback: string | null } | null; onClose: () => void }) {
  const [row, setRow] = useState<ScriptRow | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>('watch');
  const [seg, setSeg] = useState(0);
  const [practiceSeg, setPracticeSeg] = useState(0);
  const [notes, setNotes] = useState(prior?.self_notes ?? '');
  const [ticks, setTicks] = useState<Partial<Record<SelfCheckId, boolean>>>({});
  const [feedback, setFeedback] = useState(prior?.feedback ?? '');
  const [practised, setPractised] = useState(prior?.status === 'practised' || prior?.status === 'passed');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [score, setScore] = useState<number | null>(prior?.quiz_score != null ? asFraction(prior.quiz_score) : null);
  const [marked, setMarked] = useState(false);
  const [run, busy, saveError] = useAction();

  const persist = (p: { practised: boolean; score: number | null; notes: string; feedback: string }) => run(() => api.trainingSave({
    org_id: org, user_id: user, script_id: scriptId, status: prior?.status === 'passed' ? 'passed' : trainingStatus({ practised: p.practised, quizScore: p.score }),
    quiz_score: p.score, self_notes: p.notes || null, feedback: p.feedback || null }));

  useEffect(() => {
    let live = true;
    api.script(scriptId).then((r) => { if (!live) return; setRow(r); const i = r.script.segments.findIndex((s) => s.kind === 'step' || s.kind === 'worked'); setPracticeSeg(Math.max(0, i)); })
      .catch((e) => live && setLoadError(String(e?.message ?? e)));
    if (!prior) void api.trainingSave({ org_id: org, user_id: user, script_id: scriptId, status: 'watching' }).catch(() => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scriptId]);
  const quiz = useMemo(() => quizPick(row?.script.questions, 5), [row]);

  if (loadError) return <Page title="Teacher upskilling"><ErrorNote error={loadError} /><button className="btn" onClick={onClose}>Back</button></Page>;
  if (!row) return <Loading what="Opening lesson" />;
  const script = row.script; const cur = script.segments[seg];
  const getFeedback = () => { const f = rubricFeedback(ticks, notes); setFeedback(f); setPractised(true); void persist({ practised: true, score, notes, feedback: f }); };
  const markQuiz = () => { const s = quizScore(quiz, answers); setScore(s); setMarked(true); void persist({ practised, score: s, notes, feedback }); };

  return (
    <Page title={row.title} sub={`Class ${row.grade} · ${row.subject} · teacher upskilling`} actions={<button className="btn" onClick={onClose}>← All lessons</button>}>
      <div className="row wrap" style={{ marginBottom: 14 }} role="tablist">
        {([['watch', '1 · Watch'], ['practise', '2 · Practise'], ['quiz', '3 · Quiz']] as [Stage, string][]).map(([id, label]) => <button key={id} role="tab" aria-selected={stage === id} className={`btn ${stage === id ? 'primary' : ''}`} onClick={() => setStage(id)}>{label}</button>)}
        {score != null && <span className={`pill ${score >= PASS_MARK ? 'green' : 'amber'}`}>Quiz {pct(score)}{score >= PASS_MARK ? ' · passed' : ''}</span>}
      </div>
      <ErrorNote error={saveError} />

      {stage === 'watch' && (
        <div className="st-two">
          <div className="card"><LessonPreview script={script} seg={seg} onSeg={setSeg} simple />
            {cur && <p className="small" style={{ marginTop: 10 }}><b>What the AI says in this step:</b> {cur.narration}</p>}</div>
          <div className="card">
            <h3>Teaching moves</h3>
            <p className="small muted">Every lesson follows the same moves. The current step is highlighted — read why it is there.</p>
            <div className="col gap-sm">{script.segments.map((s, i) => {
              const m = TEACHING_MOVES[s.kind];
              return (<button key={s.id + i} className={`st-move ${i === seg ? 'on' : ''}`} style={{ textAlign: 'left', font: 'inherit', background: i === seg ? undefined : 'none', border: 0, borderLeft: undefined, cursor: 'pointer' }} onClick={() => setSeg(i)}>
                <div className="small bold">{i + 1}. {s.title} <span className="pill tiny">{KIND_LABEL[s.kind] ?? s.kind}</span></div>
                {i === seg && m && <div className="small" style={{ marginTop: 4 }}><b>{m.move}.</b> {m.why}{s.kind === 'step' && s.alt?.length ? ` This step has ${s.alt.length} other explanation${s.alt.length === 1 ? '' : 's'} ready (${s.alt.map((a) => a.style).join(', ')}).` : ''}</div>}
              </button>);
            })}</div>
            <button className="btn primary block" style={{ marginTop: 12 }} onClick={() => setStage('practise')}>I have watched it — practise</button>
          </div>
        </div>)}

      {stage === 'practise' && (
        <div className="st-two">
          <div className="card col">
            <h3>Explain one step yourself</h3>
            <label className="field">Which step will you explain?
              <select className="input" value={practiceSeg} onChange={(e) => setPracticeSeg(Number(e.target.value))}>{script.segments.map((s, i) => <option key={s.id + i} value={i}>{i + 1}. {s.title}</option>)}</select></label>
            <p className="small muted" style={{ margin: 0 }}>Stand at the board (or in front of a colleague) and explain this step aloud in your own words, without reading. Then be honest below.</p>
            <details><summary className="small bold dk-click">Show how the AI explained it</summary><p className="small" style={{ marginTop: 6 }}>{script.segments[practiceSeg]?.narration}</p></details>
            <label className="field">My self-note: what went well, what I would change<textarea className="input" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className="small bold" style={{ marginBottom: 6 }}>Self-check</legend>
              <div className="col gap-sm">{SELF_CHECK.map((r) => <label key={r.id} className="dk-check"><input type="checkbox" checked={!!ticks[r.id]} onChange={(e) => setTicks({ ...ticks, [r.id]: e.target.checked })} />{r.label}</label>)}</div></fieldset>
            <button className="btn primary" disabled={busy} onClick={getFeedback}>Get feedback</button>
          </div>
          <div className="card">
            <h3>Feedback</h3>
            {feedback ? <><p className="dk-clip">{feedback}</p><p className="tiny muted">This feedback is written from your own self-check. It is saved with your note and is visible only to you.</p>
              <button className="btn primary" onClick={() => setStage('quiz')}>Take the quiz</button></> : <p className="muted">Tick the self-check and press “Get feedback”.</p>}
          </div>
        </div>)}

      {stage === 'quiz' && (
        <div className="card col" style={{ maxWidth: 760 }}>
          <h3>Quiz: {quiz.length} question{quiz.length === 1 ? '' : 's'} from this lesson</h3>
          <p className="small muted" style={{ margin: 0 }}>These are the questions your class will be asked. You need {pct(PASS_MARK)} to pass.</p>
          {!quiz.length && <Empty>This lesson has no questions to quiz on. Practising it is enough.</Empty>}
          {quiz.map((q, i) => {
            const ok = marked && quizCorrect(q, answers[q.id]);
            return (<div key={q.id} className={`st-cmd ${marked && !ok ? 'bad' : ''}`}>
              <div className="bold">{i + 1}. {q.text}</div>
              {q.type === 'mcq' && q.options?.length ? <div className="col gap-sm" style={{ marginTop: 6 }}>{q.options.map((o) => <label key={o} className="dk-check"><input type="radio" name={`quiz-${q.id}`} checked={answers[q.id] === o} disabled={marked} onChange={() => setAnswers({ ...answers, [q.id]: o })} />{o}</label>)}</div>
                : <input className="input" style={{ marginTop: 6 }} value={answers[q.id] ?? ''} disabled={marked} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} aria-label={`Answer to question ${i + 1}`} />}
              {marked && <div className="small" style={{ marginTop: 6 }}>{ok ? '✓ Correct.' : `✗ The answer is: ${(q.answer ?? '').split('|')[0]}.`} {q.explain}</div>}
            </div>);
          })}
          {!!quiz.length && (marked
            ? <div className={`banner ${score != null && score >= PASS_MARK ? 'ok' : ''}`}>You scored {pct(score)}. {score != null && score >= PASS_MARK ? 'Passed — well done.' : 'Not passed yet. Watch the lesson again and retry.'} <button className="btn sm" style={{ marginLeft: 8 }} onClick={() => { setMarked(false); setAnswers({}); }}>Try again</button></div>
            : <button className="btn primary" disabled={busy || quiz.some((q) => !answers[q.id]?.trim())} onClick={markQuiz}>Check my answers</button>)}
        </div>)}
    </Page>);
}
