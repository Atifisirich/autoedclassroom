// Solving a worksheet: one question per card, working line by line (typed and/or with the pen), then
// marks with step-by-step feedback and a "Fix it" loop for anything that went wrong.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, type StudentPrefs } from '../../lib/api';
import type { GradeResult, Question, QuestionResult } from '../../shared/types';
import { ErrorNote, Loading, Page, useAction, useLoad } from '../../ui/kit';
import { InkView, type Stroke } from '../../ink/InkCanvas';
import { sanitiseStrokes } from '../../ink/strokes';
import { Celebrate, NoStudent, QuestionInput, QuestionText, useStudent } from './common';
import { SubmissionCard } from './FeedbackCardView';
import { buildAnswer, buildAnswers, buildPages, countAnswered, draftsFromAnswers, isAnswered, levelLabel, type DraftAnswer } from './helpers';
import { tr, type Lang } from './strings';
import { isNetworkError } from '../../offline/outbox';

function showAnswer(a: any): string {
  if (a == null || a === '') return '—';
  if (typeof a === 'object') return [...(Array.isArray(a.steps) ? a.steps : []), a.final ? `Answer: ${a.final}` : ''].filter(Boolean).join('\n') || '—';
  return String(a);
}

/** After a wrong answer: a hint, then similar questions until one is right. */
function FixIt({ assignmentId, question, alreadyFixed, prefs, lang }: { assignmentId: string; question: Question; alreadyFixed: boolean; prefs: StudentPrefs | null; lang: Lang }) {
  const [stage, setStage] = useState<'idle' | 'hint' | 'similar' | 'done'>(alreadyFixed ? 'done' : 'idle');
  const [hint, setHint] = useState<string | null>(null);
  const [similar, setSimilar] = useState<Question | null>(null);
  const [draft, setDraft] = useState<DraftAnswer>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [run, busy, error] = useAction();
  const base = { assignment_id: assignmentId, question_id: question.id };

  const getHint = () => run(async () => { const r = await api.fixit({ ...base, stage: 'hint' }); setHint(r.hint ?? question.hint ?? 'Read the question once more, slowly, and look for what it is really asking.'); setStage('hint'); });
  const getSimilar = () => run(async () => {
    const r = await api.fixit({ ...base, stage: 'similar' });
    if (!r.question) throw new Error('There is no similar question for this one yet. Ask your teacher to go over it with you.');
    setSimilar(r.question); setDraft({}); setFeedback(null); setStage('similar');
  });
  const check = () => run(async () => {
    if (!similar) return;
    const r = await api.fixit({ ...base, stage: 'answer_similar', answer: buildAnswer(similar, draft) });
    setTries((n) => n + 1);
    if (r.correct) { setFeedback(r.feedback ?? null); setStage('done'); }
    else setFeedback(r.feedback ?? 'Not yet — have another look at the hint and try once more.');
  });
  const answered = similar ? isAnswered(buildAnswer(similar, draft)) : false;

  if (stage === 'done') return <div className="ws-fix"><Celebrate>{tr('ws.fixed', lang)}{feedback ? <div className="small" style={{ fontWeight: 500 }}>{feedback}</div> : null}</Celebrate></div>;
  return (
    <div className="ws-fix col">
      <div className="row between wrap"><span className="bold">🔧 {tr('ws.fix', lang)}</span><span className="small muted">A hint first, then a similar question until you get one right.</span></div>
      {stage === 'idle' && <div><button className="btn primary stu-big" disabled={busy} onClick={() => void getHint()}>💡 {tr('ws.hint', lang)}</button></div>}
      {hint && <div className="card warn flat"><span className="bold">Hint: </span>{hint}</div>}
      {stage === 'hint' && <div><button className="btn primary stu-big" disabled={busy} onClick={() => void getSimilar()}>{tr('ws.similar', lang)} →</button></div>}
      {stage === 'similar' && similar && (
        <div className="card flat tint col">
          <QuestionText q={similar} prefs={prefs} lang={lang} />
          <QuestionInput q={similar} draft={draft} onChange={(d) => { setDraft(d); }} lang={lang} disabled={busy} />
          {feedback && <div className="banner">{feedback}</div>}
          <div className="row wrap">
            <button className="btn primary stu-big" disabled={busy || !answered} onClick={() => void check()}>{busy ? 'Checking…' : tr('ws.check', lang)}</button>
            {tries > 0 && <button className="btn stu-big" disabled={busy} onClick={() => void getSimilar()}>Give me a different one</button>}
          </div>
        </div>
      )}
      <ErrorNote error={error} />
    </div>
  );
}

function ResultCard({ n, q, r, answer, ink, assignmentId, fixed, prefs, lang }: { n: number; q: Question; r: QuestionResult | undefined; answer: any; ink: unknown; assignmentId: string; fixed: boolean; prefs: StudentPrefs | null; lang: Lang }) {
  const strokes = sanitiseStrokes(ink);
  return (
    <div className="card ws-q">
      <QuestionText q={q} n={n} prefs={prefs} lang={lang} />
      <div className="small muted">Your answer</div>
      <div className="notes-typed" style={{ marginBottom: 8 }}>{showAnswer(answer)}</div>
      {strokes.length > 0 && <InkView strokes={strokes} ratio={0.35} background="grid" style={{ marginBottom: 8 }} />}
      {r ? (
        <>
          <div className="row wrap">
            <span className={`pill ${r.correct ? 'green' : r.marks > 0 ? 'amber' : 'red'}`}>{r.correct ? '✓ Correct' : r.marks > 0 ? 'Partly right' : 'Not yet'}</span>
            <span className="bold">{r.marks} / {r.max}</span>
            {r.needsReview && <span className="pill purple">Your teacher will check this one</span>}
          </div>
          {r.steps && r.steps.length > 0 && (
            <ul className="ws-steps">
              {r.steps.map((st, i) => (
                <li key={i}><span className={`ws-mark ${st.ok ? 'ok' : 'no'}`} aria-label={st.ok ? 'Right' : 'Not yet'}>{st.ok ? '✓' : '✗'}</span><div><div>{st.step} <span className="small muted">({st.marks} mark{st.marks === 1 ? '' : 's'})</span></div>{st.note && <div className="small muted">{st.note}</div>}</div></li>
              ))}
            </ul>
          )}
          {r.feedback && <div style={{ marginTop: 8 }}>{r.feedback}</div>}
          {!r.correct && !r.needsReview && <FixIt assignmentId={assignmentId} question={q} alreadyFixed={fixed} prefs={prefs} lang={lang} />}
        </>
      ) : <div className="muted small">Not marked yet.</div>}
    </div>
  );
}

export default function StudentWorksheet() {
  const { assignmentId = '' } = useParams();
  const s = useStudent();
  const L = s.lang;
  const { data, error, loading, reload } = useLoad(() => api.assignment(assignmentId), [assignmentId]);
  const [drafts, setDrafts] = useState<Record<string, DraftAnswer>>({});
  const [ink, setInk] = useState<Record<string, Stroke[]>>({});
  const [fresh, setFresh] = useState<{ result: GradeResult & { submission_id?: string }; answers: Record<string, any>; pages: any[] } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [queued, setQueued] = useState(false);
  const [run, busy, submitErr] = useAction();
  const key = `classroom.ws.${assignmentId}`;

  // Work in progress is kept on the tablet so a reload or a flat battery does not lose it.
  useEffect(() => {
    try { const saved = JSON.parse(localStorage.getItem(key) ?? 'null'); if (saved) { setDrafts(saved.drafts ?? {}); setInk(saved.ink ?? {}); } } catch { /* start clean */ }
  }, [key]);
  useEffect(() => {
    if (!Object.keys(drafts).length && !Object.keys(ink).length) return;
    const id = window.setTimeout(() => { try { localStorage.setItem(key, JSON.stringify({ drafts, ink })); } catch { /* storage full: keep going */ } }, 600);
    return () => window.clearTimeout(id);
  }, [drafts, ink, key]);

  const pendingKey = `${key}.pending`;
  const submitRef = useRef<() => unknown>(() => undefined);
  useEffect(() => {
    const retry = () => { try { if (localStorage.getItem(pendingKey)) void submitRef.current(); } catch { /* fine */ } };
    try { if (localStorage.getItem(pendingKey)) setQueued(true); } catch { /* fine */ }
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [pendingKey]);

  const items = data?.items ?? [];
  const answers = useMemo(() => buildAnswers(items, drafts), [items, drafts]);
  const nAnswered = items.filter((q) => isAnswered(answers[q.id], ink[q.id]?.length ?? 0)).length;

  if (!s.studentId) return <Page title="Worksheet"><NoStudent /></Page>;
  if (loading && !data) return <Loading what="Opening your worksheet" />;
  if (!data) return <Page title="Worksheet"><ErrorNote error={error ?? 'This worksheet could not be opened.'} /><Link className="btn stu-big" to="/student/worksheets">← {tr('ws.title', L)}</Link></Page>;

  const a = data.assignment;
  const last = data.last_submission;
  const submit = () => run(async () => {
    const pages = buildPages(ink);
    try {
      const result = await api.gradeSubmission({ assignment_id: assignmentId, answers, pages });
      setFresh({ result, answers, pages }); setConfirm(false);
      try { localStorage.removeItem(key); localStorage.removeItem(pendingKey); } catch { /* fine */ }
      window.scrollTo({ top: 0 });
    } catch (e) {
      if (isNetworkError(e)) {
        // Offline: keep the answers on the device and send them automatically when the internet is back.
        try { localStorage.setItem(pendingKey, '1'); } catch { /* fine */ }
        setConfirm(false); setQueued(true);
        return;
      }
      throw e;
    }
  });
  submitRef.current = submit;

  // ── results (just handed in, or handed in earlier)
  if (fresh || last) {
    const results: QuestionResult[] = fresh ? fresh.result.results : (last!.feedback ?? []);
    const ans = fresh ? fresh.answers : last!.answers ?? {};
    const pages: any[] = fresh ? fresh.pages : Array.isArray(last!.pages) ? last!.pages : [];
    const marks = fresh ? fresh.result.marks : last!.final_marks ?? last!.ai_marks;
    const max = fresh ? fresh.result.max : last!.max_marks;
    const review = fresh ? fresh.result.needsReview : last!.needs_review && !last!.teacher_verified;
    const fixit = (!fresh && last?.fixit) || {};
    const wrong = results.filter((r) => !r.correct).length;
    return (
      <Page title={a.title} sub={<>{a.subject ? `${a.subject} · ` : ''}<span className="pill blue">{levelLabel(a.level)}</span></>} actions={<Link className="btn stu-big" to="/student/worksheets">← {tr('ws.title', L)}</Link>}>
        <div className={`card ${wrong === 0 ? 'good' : 'tint'}`} style={{ marginBottom: 16 }}>
          <div className="row between wrap">
            <div><div className="small muted">Your marks</div><div style={{ fontSize: 30, fontWeight: 700 }}>{marks} / {max}</div></div>
            <div style={{ maxWidth: 420 }}>
              {wrong === 0 ? 'Everything right — lovely work!' : `${wrong} question${wrong === 1 ? '' : 's'} to fix. Use "Fix it" under each one — mistakes are how we learn.`}
              {review && <div className="small muted">Some answers will be checked by your teacher, so marks may change a little.</div>}
              {!fresh && last?.teacher_verified && <div className="small">✓ Checked by your teacher</div>}
            </div>
          </div>
        </div>
        <SubmissionCard submissionId={fresh ? fresh.result.submission_id : last?.id} lang={L} />
        {items.map((q, i) => (
          <ResultCard key={q.id} n={i + 1} q={q} r={results.find((r) => r.id === q.id)} answer={ans[q.id]} ink={pages.find((p) => p?.question_id === q.id)?.strokes}
            assignmentId={assignmentId} fixed={!!(fixit[q.id]?.fixed || fixit[q.id]?.correct || fixit[q.id]?.done)} prefs={s.prefs} lang={L} />
        ))}
        {fresh && <button className="btn stu-big" onClick={() => { setFresh(null); void reload(); }}>Refresh</button>}
      </Page>
    );
  }

  // ── solving
  return (
    <Page title={a.title} sub={<>{a.subject ? `${a.subject} · ` : ''}<span className="pill blue">{levelLabel(a.level)}</span> · {items.length} questions</>} actions={<Link className="btn stu-big" to="/student/worksheets">← {tr('ws.title', L)}</Link>}>
      {s.prefs?.slow_pace && <div className="banner ok" style={{ marginBottom: 12 }}>Take your time. There is no clock on this worksheet.</div>}
      {items.map((q, i) => (
        <div key={q.id} className="card ws-q">
          <QuestionText q={q} n={i + 1} prefs={s.prefs} lang={L} extra={<div className="small muted">{q.marks} mark{q.marks === 1 ? '' : 's'}{q.type === 'steps' ? ' · show your working, one line per step' : ''}</div>} />
          <QuestionInput q={q} draft={drafts[q.id]} onChange={(d) => setDrafts((all) => ({ ...all, [q.id]: d }))} lang={L} disabled={busy}
            ink={ink[q.id]} onInk={q.type === 'steps' || q.type === 'long' ? (st) => setInk((all) => ({ ...all, [q.id]: st })) : undefined} />
        </div>
      ))}
      <ErrorNote error={submitErr} />
      {queued && <div className="banner ok" style={{ marginBottom: 12 }}>You are offline. Your answers are saved on this tablet and will be handed in automatically when the internet is back.</div>}
      <div className="ws-submitbar">
        <span className="muted">{nAnswered} of {items.length} answered{countAnswered(answers) < nAnswered ? ' (some with the pen only)' : ''}</span>
        {confirm ? (
          <>
            <span className="bold">{nAnswered < items.length ? `${items.length - nAnswered} not answered yet. Hand in anyway?` : 'Ready to hand in?'}</span>
            <button className="btn stu-big" disabled={busy} onClick={() => setConfirm(false)}>Not yet</button>
            <button className="btn good stu-big" disabled={busy} onClick={() => void submit()}>{busy ? 'Marking…' : `Yes, ${tr('ws.submit', L).toLowerCase()}`}</button>
          </>
        ) : <button className="btn primary stu-big" disabled={busy || nAnswered === 0} onClick={() => setConfirm(true)}>{tr('ws.submit', L)}</button>}
      </div>
    </Page>
  );
}
