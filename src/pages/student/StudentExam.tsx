// Exam mode: full screen, nothing else reachable (no tutor, no notes, no navigation), autosave, fair
// proctoring with clear warnings, and the paper hands itself in when time ends. Survives a reload.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type ExamPaper } from '../../lib/api';
import { NoStudent, QuestionInput, QuestionText, stopSpeaking, useStudent } from './common';
import {
  SNAPSHOT_MAX_BYTES, applyProctor, buildAnswers, dataUrlBytes, draftsFromAnswers, formatClock, initialProctor, isAnswered, proctorMessage, proctorVerdict,
  remainingMs, shouldAutoSubmit, shouldLogProctor, timerTone, type DraftAnswer, type ProctorKind, type ProctorState,
} from './helpers';
import { tr } from './strings';

type Stage = 'intro' | 'loading' | 'running' | 'submitting' | 'done' | 'error';
const HANDED_IN = ['submitted', 'graded', 'verified', 'auto_submitted', 'released'];
const canFullscreen = () => typeof document !== 'undefined' && !!document.documentElement.requestFullscreen && document.fullscreenEnabled !== false;
const goFullscreen = async () => { try { if (canFullscreen() && !document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch { /* the overlay will ask again */ } };
const leaveFullscreen = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* already out */ } };

/** One tiny front-camera frame (≤ 15 KB) for the invigilator. */
function grabThumb(video: HTMLVideoElement): string | null {
  for (const [w, q] of [[160, 0.5], [160, 0.3], [112, 0.3], [80, 0.25]] as const) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = Math.round(w * 0.75);
    const ctx = cv.getContext('2d'); if (!ctx) return null;
    ctx.drawImage(video, 0, 0, cv.width, cv.height);
    const url = cv.toDataURL('image/jpeg', q);
    if (dataUrlBytes(url) <= SNAPSHOT_MAX_BYTES) return url;
  }
  return null;
}

export default function StudentExam() {
  const { examId = '' } = useParams();
  const navigate = useNavigate();
  const s = useStudent();
  const L = s.lang;
  const activeKey = `classroom.exam.active.${examId}`;
  const [stage, setStage] = useState<Stage>('intro');
  const [paper, setPaper] = useState<ExamPaper | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DraftAnswer>>({});
  const [idx, setIdx] = useState(0);
  const [left, setLeft] = useState(0);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'unsaved' | 'offline'>('saved');
  const [warning, setWarning] = useState<{ kind: ProctorKind; count: number; limit: number; final: boolean } | null>(null);
  const [needFs, setNeedFs] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneNote, setDoneNote] = useState('');

  const paperRef = useRef<ExamPaper | null>(null);
  const stageRef = useRef<Stage>('intro'); stageRef.current = stage;
  const answersRef = useRef<Record<string, any>>({});
  const dirty = useRef(false);
  const endMono = useRef(0);            // deadline on the tablet's steady clock (not affected by clock changes)
  const graceUntil = useRef(0);         // ignore focus noise from our own full-screen / camera prompts
  const proctor = useRef<ProctorState>(initialProctor);
  const submitted = useRef(false); const submitting = useRef(false);
  const stream = useRef<MediaStream | null>(null); const video = useRef<HTMLVideoElement | null>(null);

  const questions = paper?.questions ?? [];
  const answers = useMemo(() => buildAnswers(questions, drafts), [questions, drafts]);
  answersRef.current = answers;
  const backupKey = paper ? `classroom.exam.backup.${paper.exam_session_id}` : null;

  const stopCamera = useCallback(() => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; video.current = null; setCamOn(false); }, []);

  const save = useCallback(async () => {
    const p = paperRef.current;
    if (!p || submitted.current || !dirty.current) return;
    dirty.current = false; setSaveState('saving');
    try { await api.examSave(p.exam_session_id, answersRef.current); setSaveState(dirty.current ? 'unsaved' : 'saved'); }
    catch { dirty.current = true; setSaveState('offline'); }
  }, []);

  const submit = useCallback(async (auto: boolean, note: string) => {
    const p = paperRef.current;
    if (!p || submitted.current || submitting.current) return;
    submitting.current = true; setStage('submitting'); setConfirm(false); setWarning(null); setDoneNote(note); stopSpeaking();
    for (let attempt = 0; ; attempt++) {
      try {
        await api.examSubmit({ exam_session_id: p.exam_session_id, answers: answersRef.current, auto: auto || undefined });
        break;
      } catch (e: any) {
        if (!auto && attempt >= 1 && performance.now() < endMono.current) {
          // a hand-in the student asked for failed twice: give the paper back so nothing is lost
          submitting.current = false; setStage('running'); setError(`Could not hand in: ${String(e?.message ?? e)}. Your answers are safe on this tablet — try again.`);
          return;
        }
        if (attempt >= 60) { setError('Your answers are saved on this tablet but could not be sent. Please call your teacher now.'); setStage('error'); submitting.current = false; return; }
        await new Promise((r) => window.setTimeout(r, 5000));
      }
    }
    submitted.current = true; submitting.current = false;
    try { localStorage.removeItem(activeKey); localStorage.removeItem(`classroom.exam.backup.${p.exam_session_id}`); } catch { /* fine */ }
    stopCamera(); await leaveFullscreen();
    setStage('done');
  }, [activeKey, stopCamera]);

  const startCamera = useCallback(async (p: ExamPaper) => {
    if (p.exam.settings?.camera_snapshots !== true) return;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera on this device');
      const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } }, audio: false });
      const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.srcObject = st;
      await v.play().catch(() => undefined);
      stream.current = st; video.current = v; setCamOn(true);
    } catch (e: any) {
      // No camera or permission denied: note it for the invigilator and let the child write the exam.
      void api.examEvent(p.exam_session_id, 'snapshot', { denied: true, reason: String(e?.name ?? e?.message ?? 'unavailable') }).catch(() => undefined);
    }
  }, []);

  const beginning = useRef(false);
  const begin = useCallback(async (resumed: boolean) => {
    if (beginning.current) return;
    beginning.current = true;
    setStage('loading'); setError(null);
    try {
      const p = await api.examStart(examId);
      if (HANDED_IN.includes(p.status)) { submitted.current = true; try { localStorage.removeItem(activeKey); } catch { /* fine */ } await leaveFullscreen(); setDoneNote('You have already handed in this exam.'); setStage('done'); return; }
      paperRef.current = p; setPaper(p);
      let d = draftsFromAnswers(p.questions, p.answers);
      try { const b = JSON.parse(localStorage.getItem(`classroom.exam.backup.${p.exam_session_id}`) ?? 'null'); if (b && typeof b === 'object') { d = { ...d, ...b }; dirty.current = true; } } catch { /* no backup */ }
      setDrafts(d);
      // The deadline comes from the server (extra time included). Count it down on the tablet's steady clock,
      // and never show more time than the paper can possibly allow if the tablet's date is wrong.
      const cap = p.exam.duration_min * 60_000 * 2 + 60_000;
      endMono.current = performance.now() + Math.min(remainingMs(p.deadline), cap);
      setLeft(Math.max(0, endMono.current - performance.now()));
      try { localStorage.setItem(activeKey, '1'); } catch { /* fine */ }
      graceUntil.current = performance.now() + 4000;
      await startCamera(p);
      graceUntil.current = performance.now() + 1500;
      if (resumed) void api.examEvent(p.exam_session_id, 'resume', {}).catch(() => undefined);
      setNeedFs(canFullscreen() && !document.fullscreenElement);
      setStage('running');
    } catch (e: any) {
      try { localStorage.removeItem(activeKey); } catch { /* fine */ }
      await leaveFullscreen(); setError(String(e?.message ?? e)); setStage('error');
    } finally { beginning.current = false; }
  }, [examId, activeKey, startCamera]);

  // Reload during an exam: pick up where the student was (the server returns the saved answers).
  useEffect(() => { let was = false; try { was = localStorage.getItem(activeKey) === '1'; } catch { /* fine */ } if (was && s.studentId) void begin(true); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [activeKey, s.studentId]);
  useEffect(() => () => { stopCamera(); void leaveFullscreen(); stopSpeaking(); }, [stopCamera]);

  // Keep a copy on the tablet on every change, save to the school shortly after, and every 15 s.
  useEffect(() => {
    if (stage !== 'running' || !backupKey || !dirty.current) return;
    try { localStorage.setItem(backupKey, JSON.stringify(drafts)); } catch { /* storage full */ }
    const id = window.setTimeout(() => { void save(); }, 1500);
    return () => window.clearTimeout(id);
  }, [drafts, stage, backupKey, save]);
  useEffect(() => { if (stage !== 'running') return; const id = window.setInterval(() => { void save(); }, 15000); return () => window.clearInterval(id); }, [stage, save]);

  // The clock. When it reaches zero the paper hands itself in.
  useEffect(() => {
    if (stage !== 'running') return;
    const tick = () => {
      const now = performance.now();
      setLeft(Math.max(0, endMono.current - now));
      if (shouldAutoSubmit({ deadline: endMono.current, now, submitted: submitted.current, submitting: submitting.current })) void submit(true, 'Time is up — your exam was handed in for you.');
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [stage, submit]);

  // Proctoring.
  const log = useCallback((kind: ProctorKind) => {
    const p = paperRef.current; const now = performance.now();
    if (!p || stageRef.current !== 'running' || now < graceUntil.current) return;
    if (!shouldLogProctor(proctor.current, kind, now)) return;
    proctor.current = { ...proctor.current, last: { kind, at: now } };
    const settle = (server: { count: number; limit: number } | null) => {
      proctor.current = applyProctor(proctor.current, kind, now, server);
      const verdict = proctorVerdict(proctor.current);
      if (verdict === 'submit') { void submit(true, 'The exam was handed in because the exam screen was left too many times. Your teacher has been told.'); return; }
      if (verdict !== 'ok') setWarning({ kind, count: proctor.current.count, limit: proctor.current.limit ?? proctor.current.count, final: verdict === 'final' });
    };
    api.examEvent(p.exam_session_id, kind, { at: new Date().toISOString() }).then((r) => settle(r && typeof r.count === 'number' ? r : null)).catch(() => settle(null));
  }, [submit]);

  useEffect(() => {
    if (stage !== 'running') return;
    const onVis = () => { if (document.visibilityState === 'hidden') { log('tab_switch'); void save(); } };
    const onBlur = () => log('blur');
    const onFs = () => { if (canFullscreen() && !document.fullscreenElement && !submitted.current && !submitting.current) { log('fullscreen_exit'); setNeedFs(true); } else if (document.fullscreenElement) setNeedFs(false); };
    const onPaste = (e: Event) => { e.preventDefault(); log('paste'); };
    const block = (e: Event) => e.preventDefault();
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    document.addEventListener('visibilitychange', onVis); window.addEventListener('blur', onBlur); document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('paste', onPaste, true); document.addEventListener('copy', block, true); document.addEventListener('cut', block, true);
    document.addEventListener('contextmenu', block, true); document.addEventListener('dragstart', block, true); document.addEventListener('drop', block, true);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVis); window.removeEventListener('blur', onBlur); document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('paste', onPaste, true); document.removeEventListener('copy', block, true); document.removeEventListener('cut', block, true);
      document.removeEventListener('contextmenu', block, true); document.removeEventListener('dragstart', block, true); document.removeEventListener('drop', block, true);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [stage, log, save]);

  // Camera snapshots (only when the school has switched them on for this exam): one small frame a minute.
  useEffect(() => {
    if (stage !== 'running' || !camOn) return;
    const snap = () => {
      const p = paperRef.current; const v = video.current;
      if (!p || !v || !v.videoWidth) return;
      const image = grabThumb(v);
      if (image) void api.examEvent(p.exam_session_id, 'snapshot', { image }).catch(() => undefined);
    };
    const first = window.setTimeout(snap, 5000); const id = window.setInterval(snap, 60000);
    return () => { window.clearTimeout(first); window.clearInterval(id); };
  }, [stage, camOn]);

  // After handing in: back to the list.
  useEffect(() => { if (stage !== 'done') return; const id = window.setTimeout(() => navigate('/student/exams', { replace: true }), 5000); return () => window.clearTimeout(id); }, [stage, navigate]);

  const setDraft = (qid: string, d: DraftAnswer) => { dirty.current = true; setSaveState('unsaved'); setDrafts((all) => ({ ...all, [qid]: d })); };
  const backToFs = async () => { graceUntil.current = performance.now() + 1500; await goFullscreen(); setNeedFs(canFullscreen() && !document.fullscreenElement); };

  if (!s.studentId) return <div className="exam"><div className="exam-body"><NoStudent /></div></div>;

  if (stage === 'intro' || stage === 'loading') {
    return (
      <div className="exam"><div className="exam-body"><div className="exam-body-in"><div className="card col">
        <h1>Before you start</h1>
        <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.9, fontSize: 16 }}>
          <li>The exam opens in <b>full screen</b>. Stay on this screen until you hand in.</li>
          <li>The clock starts when you tap Start. When time ends, your paper is <b>handed in for you</b>.</li>
          <li>Your answers are saved all the time. If the tablet restarts, open the exam again and carry on.</li>
          <li>Leaving the exam screen, switching apps or pasting is noted for your teacher. After a few times the exam is handed in.</li>
          <li>Notes, the tutor and other pages are closed during the exam.</li>
          {(s.prefs?.extra_time_pct ?? 0) > 0 && <li>Your extra time ({s.prefs!.extra_time_pct}%) is already included in the clock.</li>}
        </ul>
        <div className="row wrap">
          <button className="btn primary stu-big" disabled={stage === 'loading'} onClick={() => { void goFullscreen(); void begin(false); }}>{stage === 'loading' ? 'Opening your paper…' : tr('exam.start', L)}</button>
          {stage === 'intro' && <Link className="btn stu-big" to="/student/exams">Not now</Link>}
        </div>
      </div></div></div></div>
    );
  }
  if (stage === 'error') {
    return (
      <div className="exam"><div className="exam-body"><div className="exam-body-in"><div className="card bad col">
        <h1>This exam could not be opened</h1><p>{error}</p><p className="muted">Please tell your teacher.</p>
        <div className="row wrap"><button className="btn primary stu-big" onClick={() => void begin(false)}>Try again</button><Link className="btn stu-big" to="/student/exams">Back to exams</Link></div>
      </div></div></div></div>
    );
  }
  if (stage === 'done') {
    return (
      <div className="exam"><div className="exam-body"><div className="exam-body-in"><div className="card good col" style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 48 }} aria-hidden>✅</div><h1>Exam handed in</h1><p>{doneNote || 'Well done for finishing. Your results will appear on the Exams page when your teacher releases them.'}</p>
        <div><Link className="btn primary stu-big" to="/student/exams" replace>Back to exams</Link></div>
      </div></div></div></div>
    );
  }
  if (!paper) return null;

  const q = questions[Math.min(idx, questions.length - 1)];
  const answered = (id: string) => isAnswered(answers[id]);
  const nDone = questions.filter((x) => answered(x.id)).length;
  const tone = timerTone(left);
  return (
    <div className="exam">
      <div className="exam-top">
        <div><div className="bold">{paper.exam.title}</div><div className="small" style={{ opacity: .8 }}>{paper.exam.subject}{paper.seat ? ` · ${tr('exam.seat', L)} ${paper.seat}` : ''} · {s.name}</div></div>
        <div className="row wrap">
          {camOn && <span className="exam-cam" role="status"><i /> Camera on</span>}
          <span className="small" style={{ opacity: .85 }} role="status">{saveState === 'saved' ? `✓ ${tr('exam.saved', L)}` : saveState === 'offline' ? '⚠ No network — answers kept on this tablet' : 'Saving…'}</span>
          <div className={`exam-timer ${tone === 'ok' ? '' : tone}`} role="timer" aria-label={tr('exam.left', L)}>⏱ {formatClock(left)}</div>
        </div>
      </div>

      <div className="exam-body"><div className="exam-body-in">
        {error && <div className="banner err" style={{ marginBottom: 12 }}>{error}</div>}
        <div className="exam-nav" aria-label="Questions">
          {questions.map((x, i) => <button key={x.id} className={`exam-navbtn ${answered(x.id) ? 'done' : ''} ${i === idx ? 'on' : ''}`} aria-label={`Question ${i + 1}${answered(x.id) ? ', answered' : ''}`} aria-current={i === idx} onClick={() => setIdx(i)}>{i + 1}</button>)}
        </div>
        {q && (
          <div className="card" key={q.id}>
            <QuestionText q={q} n={idx + 1} prefs={s.prefs} lang={L} extra={<div className="small muted">{q.marks} mark{q.marks === 1 ? '' : 's'}{q.type === 'steps' ? ' · show your working, one line per step' : ''}</div>} />
            <QuestionInput q={q} draft={drafts[q.id]} onChange={(d) => setDraft(q.id, d)} lang={L} disabled={stage !== 'running'} />
          </div>
        )}
      </div></div>

      <div className="exam-foot">
        <div className="row">
          <button className="btn stu-big" disabled={idx === 0} onClick={() => setIdx(idx - 1)}>← Back</button>
          <button className="btn stu-big" disabled={idx >= questions.length - 1} onClick={() => setIdx(idx + 1)}>Next →</button>
        </div>
        <span className="muted">{nDone} of {questions.length} answered</span>
        <button className="btn good stu-big" disabled={stage !== 'running'} onClick={() => setConfirm(true)}>{tr('exam.submit', L)}</button>
      </div>

      {stage === 'submitting' && <div className="exam-overlay"><div className="card"><h1>Handing in your exam…</h1><p className="muted">Please wait. Do not close the tablet.</p></div></div>}
      {stage === 'running' && confirm && (
        <div className="exam-overlay"><div className="card col">
          <h1>Hand in your exam?</h1>
          <p>{nDone < questions.length ? `You have answered ${nDone} of ${questions.length} questions. ${questions.length - nDone} still empty.` : 'You have answered every question.'} You cannot change answers after handing in. Time left: {formatClock(left)}.</p>
          <div className="row" style={{ justifyContent: 'center' }}><button className="btn stu-big" onClick={() => setConfirm(false)}>Keep working</button><button className="btn good stu-big" onClick={() => void submit(false, '')}>Yes, hand in</button></div>
        </div></div>
      )}
      {stage === 'running' && !confirm && warning && (
        <div className="exam-overlay" role="alertdialog"><div className="card warn col">
          <h1>⚠ Please stay on the exam</h1>
          <p>{proctorMessage(warning.kind)} This has been noted for your teacher.</p>
          <p className="bold" style={{ fontSize: 20 }}>Warning {warning.count} of {warning.limit}</p>
          <p>{warning.final ? 'This is your last warning. If it happens again, your exam will be handed in straight away.' : 'If this keeps happening, your exam will be handed in automatically.'}</p>
          <div><button className="btn primary stu-big" onClick={() => { setWarning(null); void backToFs(); }}>I understand — back to my exam</button></div>
        </div></div>
      )}
      {stage === 'running' && !confirm && !warning && needFs && (
        <div className="exam-overlay"><div className="card col">
          <h1>Tap to continue your exam</h1><p>The exam runs in full screen. Your answers are safe and the clock is still running.</p>
          <div><button className="btn primary stu-big" onClick={() => void backToFs()}>Continue in full screen</button></div>
        </div></div>
      )}
    </div>
  );
}
