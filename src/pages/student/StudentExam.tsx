// The secure exam screen. All the rules live in src/exam/session.ts (state machine), src/exam/lock.ts (native lock +
// browser practice fallback) and src/exam/signals.ts (review flags for staff). This page only shows them calmly:
// a full-screen paper, a large server-anchored timer, a question navigator, flag-for-review and an autosave indicator.
// Existing behaviour kept: answers are graded by the exam_submit function, warnings count tab/app leaves (limit from the
// exam settings) and the paper is handed in when the limit is passed or time ends.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { startFaceMonitor } from '../../exam/face';
import { createDevicePorts } from '../../exam/ports';
import { ExamSession, receiptLines } from '../../exam/session';
import type { ProctorSignal } from '../../exam/types';
import type { Question } from '../../shared/types';
import { NoStudent, QuestionInput, QuestionText, stopSpeaking, useStudent } from './common';
import {
  SNAPSHOT_MAX_BYTES, applyProctor, buildAnswer, dataUrlBytes, draftsFromAnswers, formatClock, initialProctor, isAnswered, proctorMessage, proctorVerdict,
  shouldLogProctor, timerTone, type DraftAnswer, type ProctorKind, type ProctorState,
} from './helpers';
import { tr } from './strings';
import './StudentExam.css';

const canFullscreen = () => typeof document !== 'undefined' && !!document.documentElement.requestFullscreen && document.fullscreenEnabled !== false;
const LEGACY: Partial<Record<ProctorSignal['kind'], ProctorKind>> = { app_background: 'tab_switch', focus_lost: 'blur', fullscreen_exit: 'fullscreen_exit', copy_paste_attempt: 'paste' };

/** One tiny front-camera frame (≤ 15 KB) for the invigilator. Only used when the school switched snapshots on AND the parent consented. */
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
  const session = useMemo(() => new ExamSession(examId, createDevicePorts()), [examId]);
  const st = useSyncExternalStore(session.subscribe.bind(session), session.getState.bind(session));
  const [idx, setIdx] = useState(0);
  const [q, setQ] = useState<Question | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DraftAnswer>>({});
  const [confirm, setConfirm] = useState(false);
  const [warning, setWarning] = useState<{ kind: ProctorKind; count: number; limit: number; final: boolean } | null>(null);
  const [needFs, setNeedFs] = useState(false);
  const [note, setNote] = useState('');
  const [staffOpen, setStaffOpen] = useState(false);
  const [code, setCode] = useState(''); const [codeMsg, setCodeMsg] = useState('');
  const [camOn, setCamOn] = useState(false);
  const proctor = useRef<ProctorState>(initialProctor);
  const graceUntil = useRef(0);
  const stream = useRef<MediaStream | null>(null); const video = useRef<HTMLVideoElement | null>(null);
  const phase = st.phase;

  // start the whole flow (precheck → identity → download) once the student is known; a reload mid-exam resumes by itself
  useEffect(() => { if (s.studentId && session.getState().phase === 'idle') { stopSpeaking(); void session.start(); } }, [s.studentId, session]);
  useEffect(() => () => { stopSpeaking(); stream.current?.getTracks().forEach((t) => t.stop()); }, []);

  // the clock, autosave and heartbeat all run from this one tick
  useEffect(() => {
    if (phase !== 'running') return;
    const id = window.setInterval(() => { void session.tick(); }, 1000);
    void session.tick();
    return () => window.clearInterval(id);
  }, [phase, session]);

  // the question on screen (decrypted just now; the rest of the paper stays sealed)
  const qid = st.questionIds[Math.min(idx, Math.max(0, st.questionIds.length - 1))];
  useEffect(() => {
    if (!qid || (phase !== 'running' && phase !== 'ready')) return;
    let live = true;
    void session.question(qid).then((question) => {
      if (!live) return;
      setQ(question); session.noteQuestionLength(question.id, question.text.length);
      setDrafts((d) => (d[question.id] ? d : { ...d, [question.id]: draftsFromAnswers([question], session.getAnswers())[question.id] ?? {} }));
    }).catch(() => { if (live) setQ(null); });
    return () => { live = false; };
  }, [qid, phase, session]);

  const changeDraft = (question: Question, d: DraftAnswer) => { setDrafts((all) => ({ ...all, [question.id]: d })); void session.setAnswer(question.id, buildAnswer(question, d)); };

  // the old warning counter (leaving the screen N times hands the paper in), now fed by the lock events
  const log = useCallback((kind: ProctorKind) => {
    const sid = session.sessionId; const now = performance.now();
    if (!sid || session.getState().phase !== 'running' || now < graceUntil.current) return;
    if (!shouldLogProctor(proctor.current, kind, now)) return;
    proctor.current = { ...proctor.current, last: { kind, at: now } };
    const settle = (server: { count: number; limit: number } | null) => {
      proctor.current = applyProctor(proctor.current, kind, now, server);
      const verdict = proctorVerdict(proctor.current);
      if (verdict === 'submit') { setNote('The exam was handed in because the exam screen was left too many times. Your teacher has been told.'); void session.submit(true); return; }
      if (verdict !== 'ok') setWarning({ kind, count: proctor.current.count, limit: proctor.current.limit ?? proctor.current.count, final: verdict === 'final' });
    };
    api.examEvent(sid, kind, { at: new Date().toISOString() }).then((r) => settle(r && typeof r.count === 'number' ? r : null)).catch(() => settle(null));
  }, [session]);
  useEffect(() => session.onSignal((sig) => { const k = LEGACY[sig.kind]; if (k) log(k); }), [session, log]);

  // page-level guards (text boxes): no copy / paste / drag / context menu. Reported for staff, never punished here beyond the limit above.
  useEffect(() => {
    if (phase !== 'running') return;
    const block = (e: Event) => e.preventDefault();
    const onPaste = (e: Event) => { e.preventDefault(); session.report('copy_paste_attempt', { via: 'paste' }); };
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const onFs = () => { if (st.practice && canFullscreen()) setNeedFs(!document.fullscreenElement); };
    document.addEventListener('paste', onPaste, true); document.addEventListener('copy', block, true); document.addEventListener('cut', block, true);
    document.addEventListener('contextmenu', block, true); document.addEventListener('dragstart', block, true); document.addEventListener('drop', block, true);
    document.addEventListener('fullscreenchange', onFs); window.addEventListener('beforeunload', onUnload);
    graceUntil.current = performance.now() + 2500;
    return () => {
      document.removeEventListener('paste', onPaste, true); document.removeEventListener('copy', block, true); document.removeEventListener('cut', block, true);
      document.removeEventListener('contextmenu', block, true); document.removeEventListener('dragstart', block, true); document.removeEventListener('drop', block, true);
      document.removeEventListener('fullscreenchange', onFs); window.removeEventListener('beforeunload', onUnload);
    };
  }, [phase, session, st.practice]);

  // on-device face presence while the exam runs (no images leave the device; only "face absent / more than one face" flags)
  useEffect(() => {
    if (phase !== 'running' || st.faceCheck === 'off') return;
    return startFaceMonitor((v, faces) => session.reportFace(v, faces));
  }, [phase, st.faceCheck, session]);

  // optional snapshots: only when the school switched them on and the parent consented (policy.snapshot)
  useEffect(() => {
    if (phase !== 'running' || !st.snapshot) return;
    let stopped = false; let tid = 0; let iid = 0;
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) return;
        const stm = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } }, audio: false });
        if (stopped) { stm.getTracks().forEach((t) => t.stop()); return; }
        const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.srcObject = stm; await v.play().catch(() => undefined);
        stream.current = stm; video.current = v; setCamOn(true);
        const snap = () => { const sid = session.sessionId; if (!sid || !v.videoWidth) return; const image = grabThumb(v); if (image) void api.examEvent(sid, 'snapshot', { thumb: image }).catch(() => undefined); };
        tid = window.setTimeout(snap, 5000); iid = window.setInterval(snap, 60_000);
      } catch { /* no camera: the invigilator is told through the face check, the child just writes the exam */ }
    })();
    return () => { stopped = true; window.clearTimeout(tid); window.clearInterval(iid); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setCamOn(false); };
  }, [phase, st.snapshot, session]);

  // after hand-in: keep trying to deliver a queued paper; show the receipt until the child leaves
  useEffect(() => {
    if (phase !== 'submitted' || !st.receipt || st.receipt.confirmed) return;
    const id = window.setInterval(() => { void session.syncPending(); }, 8000);
    void session.syncPending();
    return () => window.clearInterval(id);
  }, [phase, st.receipt, session]);

  const backToFs = async () => { graceUntil.current = performance.now() + 1500; try { if (canFullscreen() && !document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch { /* ask again */ } setNeedFs(canFullscreen() && !document.fullscreenElement); };
  const tryStaffExit = async () => {
    const r = await session.staffExit(code).catch(() => ({ ok: false, reason: 'wrong_code' as const }));
    if (r.ok) { navigate('/student/exams', { replace: true }); return; }
    setCodeMsg(r.reason === 'too_many_attempts' ? 'Too many tries. Wait a minute.' : r.reason === 'no_exit_code_set' ? 'No exit code is set for this school. Ask the principal.' : 'That code is not right.');
  };

  if (!s.studentId) return <div className="exam"><div className="exam-body"><NoStudent /></div></div>;

  // ───────────── before the paper opens ─────────────
  if (phase === 'idle' || phase === 'precheck' || phase === 'identity' || phase === 'downloading') {
    return (
      <div className="exam"><div className="exam-body"><div className="exam-body-in"><div className="card col">
        <h1>{phase === 'identity' ? 'Look at the camera' : phase === 'downloading' ? 'Opening your paper…' : 'Getting your exam ready…'}</h1>
        {phase === 'identity' && <p>Hold the tablet steady and look at the screen for a few seconds. This only checks that a face is there. No picture is kept.</p>}
        {st.precheck.length > 0 && <Checks items={st.precheck} />}
        <p className="muted">Please wait.</p>
      </div></div></div></div>
    );
  }
  if (phase === 'blocked') {
    return (
      <div className="exam"><div className="exam-body"><div className="exam-body-in"><div className="card bad col">
        <h1>The exam cannot start yet</h1>
        <p className="exam-ask">Ask your invigilator.</p>
        <Checks items={st.blockers.length ? st.blockers : st.precheck} />
        <div className="row wrap">
          {st.needsInvigilator === 'identity'
            ? <button className="btn primary stu-big" onClick={() => void session.invigilatorOverride()}>Invigilator: I have checked this student</button>
            : <button className="btn primary stu-big" onClick={() => void session.start()}>Try again</button>}
          <Link className="btn stu-big" to="/student/exams">Back to exams</Link>
        </div>
      </div></div></div></div>
    );
  }
  if (phase === 'failed') {
    return (
      <div className="exam"><div className="exam-body"><div className="exam-body-in"><div className="card bad col">
        <h1>This exam could not be opened</h1><p>{st.error}</p><p className="muted">Please tell your teacher.</p>
        <div className="row wrap"><button className="btn primary stu-big" onClick={() => void session.start()}>Try again</button><Link className="btn stu-big" to="/student/exams">Back to exams</Link></div>
      </div></div></div></div>
    );
  }
  if (phase === 'submitted') {
    const r = st.receipt;
    return (
      <div className="exam"><div className="exam-body"><div className="exam-body-in"><div className="card good col" style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 48 }} aria-hidden>{r && !r.confirmed ? '📥' : '✅'}</div>
        <h1>{st.alreadySubmitted && !r ? 'Already handed in' : 'Exam handed in'}</h1>
        <p>{note || (st.alreadySubmitted && !r ? 'You have already handed in this exam.' : 'Well done for finishing. Your results will appear on the Exams page when your teacher releases them.')}</p>
        {r && <div className="exam-receipt" aria-label="Receipt">{receiptLines(r).map((l, i) => <div key={i}>{l.startsWith('Receipt code:') ? <>Receipt code: <b>{l.slice(14)}</b></> : l}</div>)}</div>}
        <div><Link className="btn primary stu-big" to="/student/exams" replace>Back to exams</Link></div>
      </div></div></div></div>
    );
  }
  if (phase === 'ready') {
    return (
      <div className="exam"><div className="exam-body"><div className="exam-body-in"><div className="card col">
        <h1>Before you start</h1>
        {st.practice && <div className="banner" role="note">Practice mode — not secure. This browser cannot lock your device, so your teacher will watch more closely.</div>}
        <Checks items={st.precheck} />
        <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.9, fontSize: 16 }}>
          <li>The exam stays on this screen until you hand in. Notifications and other apps are closed.</li>
          <li>The clock starts when you tap Start. When time ends, your paper is <b>handed in for you</b>.</li>
          <li>Your answers are saved all the time, even without internet. If the tablet restarts, open the exam again and carry on.</li>
          <li>Leaving the exam screen or pasting is noted for your teacher. After a few times the exam is handed in.</li>
          {(s.prefs?.extra_time_pct ?? 0) > 0 && <li>Your extra time ({s.prefs!.extra_time_pct}%) is already included in the clock.</li>}
        </ul>
        <div className="row wrap">
          <button className="btn primary stu-big" onClick={() => { void session.begin(); }}>{tr('exam.start', L)}</button>
          <Link className="btn stu-big" to="/student/exams">Not now</Link>
        </div>
      </div></div></div></div>
    );
  }

  // ───────────── running / submitting ─────────────
  const total = st.questionIds.length;
  const answers = session.getAnswers();
  const answered = (id: string) => isAnswered(answers[id]);
  const tone = timerTone(st.remainingMs);
  const flaggedNow = qid ? st.flagged.includes(qid) : false;
  return (
    <div className="exam">
      {st.practice && <div className="exam-practice" role="note">Practice mode — not secure</div>}
      {st.paused && <div className="exam-paused" role="status">Your invigilator has paused the clock. Wait for them to continue.</div>}
      <div className="exam-top">
        <div onDoubleClick={() => { setStaffOpen(true); setCode(''); setCodeMsg(''); }}>
          <div className="bold">{st.title}</div>
          <div className="small" style={{ opacity: .8 }}>{st.subject}{st.seat ? ` · ${tr('exam.seat', L)} ${st.seat}` : ''} · {s.name}</div>
        </div>
        <div className="row wrap">
          {camOn && <span className="exam-cam" role="status"><i /> Camera on</span>}
          <span className={`exam-save ${st.saveState === 'offline' ? 'offline' : ''}`} role="status">
            {st.saveState === 'saved' ? `✓ ${tr('exam.saved', L)}` : st.saveState === 'offline' ? '⚠ No network — answers kept on this tablet' : 'Saving…'}
          </span>
          <div className={`exam-timer ${tone === 'ok' ? '' : tone}`} role="timer" aria-label={tr('exam.left', L)}>⏱ {formatClock(st.remainingMs)}</div>
        </div>
      </div>

      <div className="exam-body"><div className="exam-body-in">
        {st.error && <div className="banner err" style={{ marginBottom: 12 }}>{st.error}</div>}
        <div className="exam-nav" aria-label="Questions">
          {st.questionIds.map((id, i) => (
            <button key={id} className={`exam-navbtn ${answered(id) ? 'done' : ''} ${i === idx ? 'on' : ''} ${st.flagged.includes(id) ? 'flag' : ''}`}
              aria-label={`Question ${i + 1}${answered(id) ? ', answered' : ''}${st.flagged.includes(id) ? ', marked to come back to' : ''}`} aria-current={i === idx} onClick={() => setIdx(i)}>{i + 1}</button>
          ))}
        </div>
        {q && qid === q.id && (
          <div className="card" key={q.id}>
            <QuestionText q={q} n={idx + 1} prefs={s.prefs} lang={L} extra={<div className="small muted">{q.marks} mark{q.marks === 1 ? '' : 's'}{q.type === 'steps' ? ' · show your working, one line per step' : ''}</div>} />
            <QuestionInput q={q} draft={drafts[q.id]} onChange={(d) => changeDraft(q, d)} lang={L} disabled={phase !== 'running' || st.paused} />
          </div>
        )}
      </div></div>

      <div className="exam-foot">
        <div className="row">
          <button className="btn stu-big" disabled={idx === 0} onClick={() => setIdx(idx - 1)}>← Back</button>
          <button className="btn stu-big" disabled={idx >= total - 1} onClick={() => setIdx(idx + 1)}>Next →</button>
          <button className={`btn stu-big ${flaggedNow ? 'primary' : ''}`} aria-pressed={flaggedNow} onClick={() => qid && void session.toggleFlag(qid)}>⚑ {flaggedNow ? 'Marked to come back' : 'Come back to this'}</button>
        </div>
        <span className="muted">{st.answeredCount} of {total} answered{st.flagged.length ? ` · ${st.flagged.length} marked` : ''}</span>
        <button className="btn good stu-big" disabled={phase !== 'running'} onClick={() => setConfirm(true)}>{tr('exam.submit', L)}</button>
      </div>

      {phase === 'submitting' && <div className="exam-overlay"><div className="card"><h1>Handing in your exam…</h1><p className="muted">Please wait. Do not close the tablet.</p></div></div>}
      {phase === 'running' && confirm && (
        <div className="exam-overlay"><div className="card col">
          <h1>Hand in your exam?</h1>
          <p>{st.answeredCount < total ? `You have answered ${st.answeredCount} of ${total} questions. ${total - st.answeredCount} still empty.` : 'You have answered every question.'}{st.flagged.length ? ` ${st.flagged.length} marked to come back to.` : ''} You cannot change answers after handing in. Time left: {formatClock(st.remainingMs)}.</p>
          <div className="row" style={{ justifyContent: 'center' }}><button className="btn stu-big" onClick={() => setConfirm(false)}>Keep working</button><button className="btn good stu-big" onClick={() => { setConfirm(false); void session.submit(false); }}>Yes, hand in</button></div>
        </div></div>
      )}
      {phase === 'running' && !confirm && warning && (
        <div className="exam-overlay" role="alertdialog"><div className="card warn col">
          <h1>⚠ Please stay on the exam</h1>
          <p>{proctorMessage(warning.kind)} This has been noted for your teacher.</p>
          <p className="bold" style={{ fontSize: 20 }}>Warning {warning.count} of {warning.limit}</p>
          <p>{warning.final ? 'This is your last warning. If it happens again, your exam will be handed in straight away.' : 'If this keeps happening, your exam will be handed in automatically.'}</p>
          <div><button className="btn primary stu-big" onClick={() => { setWarning(null); void backToFs(); }}>I understand — back to my exam</button></div>
        </div></div>
      )}
      {phase === 'running' && !confirm && !warning && needFs && st.practice && (
        <div className="exam-overlay"><div className="card col">
          <h1>Tap to continue your exam</h1><p>The exam runs in full screen. Your answers are safe and the clock is still running.</p>
          <div><button className="btn primary stu-big" onClick={() => void backToFs()}>Continue in full screen</button></div>
        </div></div>
      )}
      {staffOpen && (
        <div className="exam-overlay"><div className="card col">
          <h1>Invigilator</h1><p>Enter the staff code to unlock this device. The exam stays open for the student to continue later.</p>
          <input className="exam-code-input" inputMode="numeric" autoComplete="off" aria-label="Staff code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))} />
          {codeMsg && <div className="banner err">{codeMsg}</div>}
          <div className="row" style={{ justifyContent: 'center' }}><button className="btn stu-big" onClick={() => setStaffOpen(false)}>Cancel</button><button className="btn primary stu-big" disabled={code.length < 4} onClick={() => void tryStaffExit()}>Unlock</button></div>
        </div></div>
      )}
    </div>
  );
}

function Checks({ items }: { items: { id: string; label: string; ok: boolean; required: boolean; detail: string }[] }) {
  return (
    <ul className="exam-checks" aria-label="Checks before the exam">
      {items.map((i) => <li key={i.id + i.label} className={i.ok ? '' : i.required ? 'bad' : ''}><span className="mark" aria-hidden>{i.ok ? '✓' : i.required ? '✗' : '–'}</span><span><b>{i.label}</b> — {i.detail}</span></li>)}
    </ul>
  );
}
