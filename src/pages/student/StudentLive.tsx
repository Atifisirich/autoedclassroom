// Live board mirror: the tablet shows exactly what the classroom board shows. The device holds the
// answer-free lesson itself and only follows the board's cursor, so it works on weak school Wi-Fi.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type ClassSession, type Cursor } from '../../lib/api';
import { joinClass, type LiveChannel, type LiveMsg } from '../../live/channel';
import { BoardEngine, BoardStage, LessonPlayer, clockTTS } from '../../board';
import { words, type BoardCommandInput, type LessonScript, type Question } from '../../shared/types';
import { InkCanvas, type Stroke } from '../../ink/InkCanvas';
import { NoStudent, QuestionInput, ReadAloud, useStudent } from './common';
import { cursorChanged, lostCooldownLeft, sameAnswer, type DraftAnswer } from './helpers';
import { tr } from './strings';
import { AskTeacher, CardStrip } from './LivePersonal';
import { acceptCard, calledMe, expireCards, planQuestion, ptr, questionId, firstNameOf, type CardView } from './personal';
import './LivePersonal.css';
import { ZoomPan } from './ZoomPan';

type Phase = 'loading' | 'waiting' | 'live' | 'ended';
interface PollView { poll_id: string; kind: string; question: Question; shownAt: number; mine: string | null; closed: null | { answer: string | null } }

export default function StudentLive() {
  const s = useStudent();
  const { studentId, sectionId, lang: L } = s;
  const [phase, setPhase] = useState<Phase>('loading');
  const [session, setSession] = useState<ClassSession | null>(null);
  const [lesson, setLesson] = useState<{ id: string; title: string; subject: string; script: LessonScript } | null>(null);
  const [engine, setEngine] = useState<BoardEngine | null>(null);
  const [liveSeg, setLiveSeg] = useState(0);
  const [viewSeg, setViewSeg] = useState<number | null>(null); // null = following the board
  const [paused, setPaused] = useState(false);
  const [poll, setPoll] = useState<PollView | null>(null);
  const [pollHidden, setPollHidden] = useState(false);
  const [draft, setDraft] = useState<DraftAnswer>({});
  const [scratch, setScratch] = useState<Stroke[]>([]);
  const [sending, setSending] = useState(false);
  const [handUp, setHandUp] = useState(false);
  const [lostAt, setLostAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [toast, setToast] = useState<{ text: string; me?: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [segsOpen, setSegsOpen] = useState(false);
  const [boardMissing, setBoardMissing] = useState(false);
  // Teacher ID mode (a class with no fixed lesson): mirrored board, private cards, questions
  const [cards, setCards] = useState<CardView[]>([]);
  const [beatCaption, setBeatCaption] = useState('');
  const [askNotice, setAskNotice] = useState<string | null>(null);
  const myQuestions = useRef(new Set<string>());
  const studentRef = useRef<string | null>(null); studentRef.current = studentId ?? null;

  const playerRef = useRef<LessonPlayer | null>(null);
  const engineRef = useRef<BoardEngine | null>(null);
  const chRef = useRef<LiveChannel | null>(null);
  const sessionRef = useRef<ClassSession | null>(null); sessionRef.current = session;
  const lessonIdRef = useRef<string | null>(null);
  const liveCursor = useRef<Cursor | null>(null);
  const shown = useRef<{ seg: number; variant?: string; word?: number } | null>(null);
  const viewRef = useRef<number | null>(null); viewRef.current = viewSeg;
  const pendingCmds = useRef<BoardCommandInput[]>([]);
  const toastTimer = useRef<number | undefined>(undefined);
  const nameRef = useRef(''); nameRef.current = s.name;

  const say = useCallback((text: string, me = false, ms = 6000) => {
    setToast({ text, me }); window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), ms);
  }, []);

  const syncLive = useCallback((force = false) => {
    const c = liveCursor.current; const p = playerRef.current;
    if (!c) return;
    setLiveSeg(c.seg);
    if (!p || viewRef.current != null) return;
    const target = { seg: c.seg, variant: c.variant, word: c.word };
    if (!force && !cursorChanged(shown.current, target)) return;
    try { p.syncTo(target as any); shown.current = target; } catch { /* a cursor the lesson does not have: keep the last good view */ }
  }, []);

  const teardown = useCallback(() => {
    try { playerRef.current?.dispose(); } catch { /* already gone */ }
    playerRef.current = null; engineRef.current = null; lessonIdRef.current = null; shown.current = null; liveCursor.current = null; pendingCmds.current = [];
    setEngine(null); setLesson(null);
  }, []);

  /** Opens a session on this device: lesson script (answer-free), board engine, current cursor, open poll. */
  const enter = useCallback(async (sess: ClassSession) => {
    if (!sectionId) return;
    setError(null);
    const state = await api.sessionState(sess.id);
    const cur = state.session;
    if (cur.status === 'ended') { setSession(cur); setPhase('ended'); return; }
    if (lessonIdRef.current !== (cur.script_id ?? '-')) {
      teardown();
      try {
        if (cur.script_id) {
          const row = await api.studentScript(cur.script_id, sectionId);
          const player = new LessonPlayer(row.script, { tts: clockTTS() }); // used silently: never play(), only syncTo()
          playerRef.current = player; engineRef.current = player.engine;
          setLesson({ id: row.id, title: row.title, subject: row.subject, script: row.script });
        } else {
          engineRef.current = new BoardEngine();
        }
        setBoardMissing(false);
      } catch (e: any) {
        if (!engineRef.current) { try { engineRef.current = new BoardEngine(); } catch { setBoardMissing(true); } }
        setError(String(e?.message ?? e));
      }
      lessonIdRef.current = cur.script_id ?? '-';
      setEngine(engineRef.current);
    }
    setSession(cur); setPaused(cur.status === 'paused'); setPhase('live'); setViewSeg(null); viewRef.current = null;
    liveCursor.current = cur.cursor ?? null;
    syncLive(true);
    setHandUp(!!studentId && state.hands.some((h) => h.student_id === studentId));
    if (state.poll && !state.poll.closed) {
      setPoll((p) => (p && p.poll_id === state.poll!.poll_id ? p : { poll_id: state.poll!.poll_id, kind: state.poll!.kind, question: state.poll!.question, shownAt: Date.now(), mine: state.my_answer, closed: null }));
      setPollHidden(false);
    }
  }, [sectionId, studentId, syncLive, teardown]);

  const looking = useRef(false);
  const look = useCallback(async () => {
    if (!sectionId || looking.current) return;
    looking.current = true;
    try {
      const sess = await api.activeSession(sectionId);
      if (sess) await enter(sess);
      else setPhase((p) => (p === 'ended' ? p : 'waiting'));
    } catch (e: any) { setError(String(e?.message ?? e)); setPhase((p) => (p === 'loading' ? 'waiting' : p)); } finally { looking.current = false; }
  }, [sectionId, enter]);
  const lookRef = useRef(look); lookRef.current = look;

  // Waiting room: check every 5 seconds until the teacher starts.
  useEffect(() => {
    if (!sectionId) return;
    if (phase === 'loading') { void lookRef.current(); return; }
    if (phase !== 'waiting') return;
    const id = window.setInterval(() => { void lookRef.current(); }, 5000);
    return () => window.clearInterval(id);
  }, [sectionId, phase]);

  // Realtime: follow the board.
  useEffect(() => {
    if (!sectionId) return;
    const onMsg = (m: LiveMsg) => {
      const sess = sessionRef.current;
      switch (m.t) {
        case 'cursor':
          if (!sess || sess.id !== m.session || (m.script ?? '-') !== lessonIdRef.current) { void lookRef.current(); return; }
          liveCursor.current = m.cursor; syncLive();
          break;
        case 'board.reset': if (!sess || sess.script_id) break; try { engineRef.current?.reset(); } catch { /* ignore */ } break;
        case 'cmds':
          if (!engineRef.current || (sess && sess.script_id)) break;
          for (const c of m.cmds) { try { engineRef.current.apply(c, { instant: true }); } catch { /* the board skipped it too */ } }
          break;
        case 'beat.start': setBeatCaption(m.caption); setCards((c) => expireCards(c, Date.now())); break;
        case 'callon': {
          if (calledMe(m, studentRef.current, nameRef.current)) say(`${ptr('yourTurn', L)} ${firstNameOf(nameRef.current)}`, true, 12000);
          else say(`${ptr('asking', L)}: ${m.first_name}`, false, 6000);
          break;
        }
        case 'card.personal': setCards((c) => acceptCard(c, studentRef.current, m)); break;
        case 'question.done':
          if (myQuestions.current.delete(m.id)) setAskNotice(m.ok === false ? ptr('skipped', L) : ptr('answered', L));
          break;
        case 'cmd':
          if (!engineRef.current) return;
          if (viewRef.current != null) { pendingCmds.current.push(m.cmd); return; }
          try { engineRef.current.apply(m.cmd); } catch { /* the board skipped it too */ }
          break;
        case 'poll':
          setPoll({ poll_id: m.poll_id, kind: m.kind, question: m.question, shownAt: Date.now(), mine: null, closed: null });
          setDraft({}); setScratch([]); setPollHidden(false);
          break;
        case 'poll_close':
          setPoll((p) => (p && p.poll_id === m.poll_id ? { ...p, closed: { answer: m.answer } } : p)); setPollHidden(false);
          break;
        case 'call': {
          const mine = !!nameRef.current && m.name.trim().toLowerCase() === nameRef.current.trim().toLowerCase();
          say(mine ? `${tr('live.asking', L)} ${m.name} — ${tr('live.asking.you', L)}` : `${tr('live.asking', L)} ${m.name}`, mine, mine ? 10000 : 6000);
          break;
        }
        case 'say': say(m.text, false, Math.min(15000, 3000 + m.text.length * 60)); break;
        case 'status':
          if (m.status === 'ended') { if (!sess || sess.id === m.session) { setPhase('ended'); setPoll(null); } }
          else if (!sess || sess.id !== m.session) void lookRef.current();
          else setPaused(m.status === 'paused');
          break;
        default: break; // ctl / answered / lost / hand are for the board and the teacher
      }
    };
    const ch = joinClass(sectionId, onMsg);
    chRef.current = ch;
    // a tablet that joins late asks the board to send everything drawn so far (the board answers once for everyone)
    const syncT = window.setTimeout(() => { if (sessionRef.current && !sessionRef.current.script_id) ch.send({ t: 'sync' }); }, 800);
    return () => { window.clearTimeout(syncT); ch.close(); chRef.current = null; };
  }, [sectionId, syncLive, say, L]);

  useEffect(() => () => { teardown(); window.clearTimeout(toastTimer.current); }, [teardown]);
  useEffect(() => { if (lostAt == null) return; const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, [lostAt]);

  const script = lesson?.script ?? null;
  const shownSeg = viewSeg ?? liveSeg;
  const seg = script?.segments[shownSeg] ?? null;

  const review = (i: number) => {
    const p = playerRef.current;
    if (!p || !script || i < 0 || i > liveSeg) return;
    if (i === liveSeg && viewSeg == null) return;
    setViewSeg(i); viewRef.current = i; setSegsOpen(false);
    try { p.syncTo({ seg: i, variant: 'main', word: words(script.segments[i].narration).length }); shown.current = null; } catch { /* keep the view */ }
  };
  const backToLive = () => {
    setViewSeg(null); viewRef.current = null; syncLive(true);
    const eng = engineRef.current;
    if (eng) for (const c of pendingCmds.current) { try { eng.apply(c, { instant: true }); } catch { /* skip */ } }
    pendingCmds.current = [];
  };

  const copyToNotes = async () => {
    if (!studentId || !seg || !lesson || !session) return;
    try {
      await api.noteSave({
        student: studentId, kind: 'typed', title: `${lesson.title} — ${seg.title}`, subject: lesson.subject ?? session.subject,
        content: { text: seg.narration, snapshot: { script_id: lesson.id, segment_id: seg.id, seg: shownSeg, session_id: session.id, at: new Date().toISOString() } },
        text: `${seg.title}\n${seg.narration}`,
      });
      say(`✓ ${tr('live.copied', L)}`, false, 3000);
    } catch (e: any) { say(`Could not save: ${String(e?.message ?? e)}`, false, 5000); }
  };

  const cooldown = lostCooldownLeft(lostAt, now);
  const sendLost = () => {
    if (!session || cooldown > 0) return;
    setLostAt(Date.now()); setNow(Date.now());
    chRef.current?.send({ t: 'lost' });
    void api.lostSignal(session.id, script?.segments[liveSeg]?.id).catch(() => undefined);
    say(tr('live.lost.sent', L), false, 4000);
  };
  const teacherMode = !!session && !session.script_id;
  useEffect(() => { if (teacherMode) chRef.current?.send({ t: 'sync' }); }, [teacherMode, session?.id]);
  useEffect(() => { if (!askNotice) return; const id = window.setTimeout(() => setAskNotice(null), 8000); return () => window.clearTimeout(id); }, [askNotice]);
  /** Returns an error text to keep the box open, or null when handled. */
  const askTeacher = (raw: string): string | null => {
    const plan = planQuestion(raw);
    if (plan.action === 'empty') return 'empty';
    if (plan.action === 'held') { setAskNotice(plan.reply); return null; }       // never put it on the class channel
    const id = questionId(studentId);
    myQuestions.current.add(id);
    chRef.current?.send({ t: 'question.ask', id, text: plan.text, lang: L, student_id: studentId ?? undefined, first_name: firstNameOf(s.name) || undefined });
    setAskNotice(ptr('sent', L));
    return null;
  };
  const toggleHand = () => {
    if (!session) return;
    const up = !handUp; setHandUp(up);
    chRef.current?.send({ t: 'hand', up });
    void api.handRaise(session.id, up).catch(() => setHandUp(!up));
  };

  const answerText = poll ? (poll.question.type === 'steps' ? (draft.final ?? '') : (draft.text ?? '')).trim() : '';
  const sendAnswer = async () => {
    if (!poll || !answerText || sending) return;
    setSending(true);
    try {
      await api.pollRespond(poll.poll_id, answerText, Date.now() - poll.shownAt);
      chRef.current?.send({ t: 'answered', poll_id: poll.poll_id });
      setPoll((p) => (p && p.poll_id === poll.poll_id ? { ...p, mine: answerText } : p));
    } catch (e: any) { say(`Could not send: ${String(e?.message ?? e)}. Try again.`, false, 5000); } finally { setSending(false); }
  };

  if (!studentId) return <div className="live"><div className="live-center"><NoStudent /></div></div>;

  if (phase === 'loading' || phase === 'waiting' || !sectionId) {
    return (
      <div className="live"><div className="live-center"><div className="card">
        <div style={{ fontSize: 48 }} aria-hidden>🕒</div>
        <h1>{phase === 'loading' ? 'Looking for your class…' : tr('live.waiting', L)}</h1>
        <p className="muted">{tr('live.waiting.sub', L)}</p>
        {error && <p className="small muted">We will keep trying. ({error})</p>}
        <Link className="btn stu-big" to="/student">← {tr('home.title', L)}</Link>
      </div></div></div>
    );
  }
  if (phase === 'ended') {
    return (
      <div className="live"><div className="live-center"><div className="card">
        <div style={{ fontSize: 48 }} aria-hidden>🎒</div>
        <h1>{tr('live.ended', L)}</h1>
        <div className="col" style={{ marginTop: 14 }}>
          <Link className="btn primary stu-big" to="/student/notes">📒 {tr('notes.title', L)}</Link>
          <Link className="btn primary stu-big" to="/student/worksheets">📝 {tr('ws.title', L)}</Link>
          <Link className="btn stu-big" to="/student">{tr('home.title', L)}</Link>
        </div>
      </div></div></div>
    );
  }

  const q = poll?.question ?? null;
  const right = poll?.closed ? sameAnswer(poll.mine, poll.closed.answer) : false;
  return (
    <div className="live">
      <div className="live-top">
        <Link className="btn sm" to="/student" aria-label="Leave class view">←</Link>
        {script && <button className="btn sm" onClick={() => setSegsOpen((o) => !o)} aria-expanded={segsOpen}>☰ Steps</button>}
        <div className="live-title grow">{lesson?.title ?? session?.subject ?? 'Class'}{seg ? ` · ${seg.title}` : ''}</div>
        {paused && <span className="pill amber">{tr('live.paused', L)}</span>}
        {viewSeg == null ? <span className="pill green">● Live</span> : <span className="pill">Looking back</span>}
        {seg && <button className="btn sm" onClick={() => void copyToNotes()}>📒 {tr('live.copy', L)}</button>}
      </div>

      <div className="live-main">
        {script && (
          <div className={`live-segs ${segsOpen ? 'open' : ''}`} aria-label="Lesson steps">
            {script.segments.map((sg, i) => (
              <button key={sg.id} className={`live-seg ${i === liveSeg ? 'now' : ''} ${i === shownSeg ? 'view' : ''}`} disabled={i > liveSeg} onClick={() => (i === liveSeg ? backToLive() : review(i))}>
                <span className="tiny">{i + 1}{i === liveSeg ? ' · now' : ''}</span><br />{sg.title}
              </button>
            ))}
          </div>
        )}
        <ZoomPan className="live-stage">
          <div className="live-board">
            {engine ? <BoardStage engine={engine} /> : <div className="center-screen" style={{ color: 'var(--ink)', padding: 20, textAlign: 'center' }}>{boardMissing ? 'The board could not be shown on this tablet. Please look at the class board.' : 'Getting the board ready…'}</div>}
          </div>
        </ZoomPan>
        {viewSeg != null && <button className="btn primary stu-big live-chip" onClick={backToLive}>● {tr('live.back', L)}</button>}
        {teacherMode && beatCaption && <div className="lp-caption" aria-live="polite">{beatCaption}</div>}
        {teacherMode && <CardStrip cards={cards} lang={L} onChange={setCards} />}
        {toast && <div className={`live-toast ${toast.me ? 'me' : ''}`} role="status">{toast.text}</div>}

        {poll && q && !pollHidden && (
          <div className="live-poll" role="dialog" aria-label="Question from your teacher">
            <div className="live-poll-in">
              <div className="row between">
                <span className="pill blue">{poll.kind === 'you_try' ? 'You try' : poll.kind === 'exit' ? 'Exit question' : 'Quick question'}</span>
                <button className="btn" onClick={() => setPollHidden(true)}>👀 See the board</button>
              </div>
              <div className="stu-qtext"><div className="stu-qbody grow" style={{ fontSize: 22 }}>{q.text}</div><ReadAloud text={q.text} prefs={s.prefs} lang={L} /></div>

              {poll.closed ? (
                <div className="col">
                  {poll.mine != null
                    ? <div className={`card ${right ? 'good' : 'warn'}`}><div className="bold" style={{ fontSize: 20 }}>{right ? `🎉 ${tr('poll.right', L)}` : tr('poll.wrong', L)}</div><div>{tr('poll.yours', L)}: <b>{poll.mine}</b></div></div>
                    : <div className="card warn">You did not get to answer this one — no problem. Here is the answer.</div>}
                  {poll.closed.answer != null && <div className="card tint"><div className="small muted">{tr('poll.answer', L)}</div><div className="bold" style={{ fontSize: 22 }}>{poll.closed.answer.split('|')[0]}</div></div>}
                  <button className="btn primary stu-big" onClick={() => setPoll(null)}>Back to the board</button>
                </div>
              ) : poll.mine != null ? (
                <div className="card good"><div className="bold" style={{ fontSize: 18 }}>✓ {tr('poll.sent', L)}</div><div>{tr('poll.yours', L)}: <b>{poll.mine}</b></div></div>
              ) : (
                <div className="col">
                  {poll.kind === 'you_try' && q.type !== 'mcq' && (
                    <div><div className="small bold" style={{ marginBottom: 4 }}>{tr('poll.working', L)}</div><InkCanvas value={scratch} onChange={setScratch} height={240} background="grid" label="Scratchpad for your working" /></div>
                  )}
                  {q.type === 'steps' || q.type === 'long'
                    ? <label className="field">{tr('answer.final', L)}<input className="input stu-input" value={draft.final ?? draft.text ?? ''} autoComplete="off" autoCorrect="off" spellCheck={false} onChange={(e) => setDraft({ final: e.target.value, text: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') void sendAnswer(); }} /></label>
                    : <QuestionInput q={q} draft={draft} onChange={setDraft} lang={L} disabled={sending} />}
                  <button className="btn primary stu-big" disabled={!answerText || sending} onClick={() => void sendAnswer()}>{sending ? 'Sending…' : tr('poll.send', L)}</button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="live-bar">
        <button className="btn live-lost" onClick={sendLost} disabled={cooldown > 0} aria-describedby="live-lost-note">
          🤔 {cooldown > 0 ? `${tr('live.lost.sent', L)} (${cooldown}s)` : tr('live.lost', L)}
        </button>
        <button className={`btn live-hand ${handUp ? 'up' : ''}`} onClick={toggleHand} aria-pressed={handUp}>✋ {handUp ? tr('live.hand.up', L) : tr('live.hand', L)}</button>
        {teacherMode && <AskTeacher lang={L} onAsk={askTeacher} notice={askNotice} />}
        {poll && pollHidden && <button className="btn primary live-hand" onClick={() => setPollHidden(false)}>❓ Back to the question</button>}
        <div className="live-note" id="live-lost-note">🔒 {tr('live.lost.hint', L)}</div>
      </div>
    </div>
  );
}
