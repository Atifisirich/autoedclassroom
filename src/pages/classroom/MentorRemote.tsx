// The Classroom Mentor's phone remote: steer the AI teacher on the board, see how the class is doing,
// and jot quick notes about students — all with one thumb while walking around the room.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, type PollTally, type RosterStudent, type SectionInfo, type SessionMode } from '../../lib/api';
import { useSession } from '../../lib/session';
import { joinClass, type LiveChannel, type LiveMsg, type MentorAction, type TeacherStateMsg } from '../../live/channel';
import { dropQuestion, enqueueQuestion, type QueuedQuestion } from '../../live/helpers';
import { TeacherControls } from './TeacherControls';
import type { AgentAnswer, BoardCommandInput, LessonScript, Question } from '../../shared/types';
import { getSTT } from '../../speech/stt';
import { cacheGet, cachePut, cachedLesson, isLocalId, useOnline } from '../../offline/cache';
import { flagLesson, logBehaviour, soft } from '../../offline/classLink';
import { DEFAULT_LOST_THRESHOLD, KIND_LABEL, LANG_LABEL, MODES, paceLabel } from './teaching';
import './MentorRemote.css';

type Lang = 'en' | 'hi' | 'te';
type NoteCategory = 'positive' | 'note' | 'follow_up' | 'incident';
interface Sess { id: string; scriptId: string | null; mode: SessionMode | null }
interface Cur { seg: number; segId?: string; variant?: string; playing: boolean; lang: Lang; pace: number }
interface PollView { id: string; kind: string; question: Question; tally: PollTally | null; closed: boolean; answer: string | null; counts: Record<string, number> }
interface DoubtView { question: string; busy: boolean; answer: (AgentAnswer & { thread_id?: string }) | null; sent: boolean; failed: boolean }

const CATEGORIES: { id: NoteCategory; label: string; hint: string }[] = [
  { id: 'positive', label: 'Well done', hint: 'Something good to remember' },
  { id: 'note', label: 'Note', hint: 'A plain note for the record' },
  { id: 'follow_up', label: 'Follow up', hint: 'Needs a word after class' },
  { id: 'incident', label: 'Incident', hint: 'Something that went wrong' },
];
const asLang = (v: unknown): Lang => (v === 'hi' || v === 'te' ? v : 'en');
const firstName = (name: string | undefined | null) => (name ?? '').trim().split(/\s+/)[0] || 'Student';

export default function MentorRemote() {
  const { classroomId = '' } = useParams();
  const { grant, settings } = useSession();
  const orgId = grant?.org_id ?? '';
  const online = useOnline();
  const stt = useMemo(() => getSTT(), []);

  const [section, setSection] = useState<SectionInfo | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [sess, setSessState] = useState<Sess | null>(null);
  const [looked, setLooked] = useState(false);
  const [ended, setEnded] = useState(false);
  const [script, setScript] = useState<LessonScript | null>(null);
  const [cur, setCur] = useState<Cur>({ seg: 0, playing: false, lang: 'en', pace: 1 });
  const [poll, setPollState] = useState<PollView | null>(null);
  const [lost, setLost] = useState({ count: 0, total: 0 });
  const [hands, setHands] = useState<{ student_id: string; name?: string }[]>([]);
  const [takeover, setTakeover] = useState(false);
  const [called, setCalled] = useState<string | null>(null);
  const [lastSay, setLastSay] = useState<string | null>(null);
  // Teacher ID mode: known once the board sends `teacher.state`
  const [teacher, setTeacher] = useState<TeacherStateMsg | null>(null);
  const [queue, setQueueState] = useState<QueuedQuestion[]>([]);
  const [qPending, setQPending] = useState<Record<string, 'busy' | 'failed'>>({});
  const [calledId, setCalledId] = useState<string | undefined>(undefined);
  const queueRef = useRef<QueuedQuestion[]>([]);
  const setQueue = (q: QueuedQuestion[]) => { queueRef.current = q; setQueueState(q); };
  const [roster, setRoster] = useState<RosterStudent[]>([]);
  const [pressed, setPressed] = useState<string | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);
  // sheets
  const [noteFor, setNoteFor] = useState<RosterStudent | null>(null);
  const [noteCat, setNoteCat] = useState<NoteCategory>('follow_up');
  const [noteText, setNoteText] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [rosterFilter, setRosterFilter] = useState('');
  const [marked, setMarked] = useState<Record<string, NoteCategory>>({});
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagText, setFlagText] = useState('');
  const [stepsOpen, setStepsOpen] = useState(false);
  const [doubtText, setDoubtText] = useState('');
  const [doubt, setDoubt] = useState<DoubtView | null>(null);
  const [endStage, setEndStage] = useState<'closed' | 'confirm' | 'waiting' | 'stuck'>('closed');

  const chRef = useRef<LiveChannel | null>(null);
  const sessRef = useRef<Sess | null>(null);
  const pollRef = useRef<PollView | null>(null);
  const scriptRef = useRef<LessonScript | null>(null);
  const lastCursorAt = useRef(0);
  const sttStop = useRef<(() => void) | null>(null);
  const soonTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endedRef = useRef(false);

  const setSess = (s: Sess | null) => { sessRef.current = s; setSessState(s); };
  const setPoll = (p: PollView | null) => { pollRef.current = p; setPollState(p); };
  const send = (msg: LiveMsg) => chRef.current?.send(msg);
  const toast = (text: string, ms = 4000) => { setToastText(text); setTimeout(() => setToastText((t) => (t === text ? null : t)), ms); };
  const serverOk = () => !!sessRef.current && !isLocalId(sessRef.current.id) && navigator.onLine !== false;

  // ── which class is this remote for?
  useEffect(() => {
    if (!orgId) return;
    let alive = true;
    (async () => {
      const key = `sections:${orgId}`;
      let list = await soft(() => api.sections(orgId));
      if (list) await cachePut(key, list); else list = (await cacheGet<SectionInfo[]>(key)) ?? null;
      if (!alive) return;
      const s = list?.find((x) => x.classroom_id === classroomId) ?? null;
      if (!s) setSetupError(list ? 'This remote is not linked to a class. Open it again from “Class desk”.' : 'No internet. The remote needs a connection to find your class.');
      setSection(s);
    })();
    return () => { alive = false; };
  }, [orgId, classroomId]);

  // ── class list (for notes and names in the hand queue)
  useEffect(() => {
    if (!section) return;
    let alive = true;
    (async () => {
      const key = `roster:${section.section_id}`;
      let list = await soft(() => api.roster(section.section_id));
      if (list) await cachePut(key, list); else list = (await cacheGet<RosterStudent[]>(key)) ?? [];
      if (alive) { setRoster(list); setLost((l) => ({ ...l, total: l.total || list!.length || section.n_students })); }
    })();
    return () => { alive = false; };
  }, [section]);

  // ── the lesson being taught (so the remote can show step names)
  const scriptId = sess?.scriptId ?? null;
  useEffect(() => {
    scriptRef.current = null; setScript(null);
    if (!scriptId) return;
    let alive = true;
    (async () => {
      const row = (await cachedLesson(scriptId)) ?? (await soft(() => api.script(scriptId)));
      if (alive && row) { scriptRef.current = row.script; setScript(row.script); }
    })();
    return () => { alive = false; };
  }, [scriptId]);

  // ── keeping in step with the board
  const markEnded = () => {
    if (endedRef.current) return;
    endedRef.current = true;
    if (endTimer.current) clearTimeout(endTimer.current);
    setTeacher(null); setQueue([]); setQPending({});
    setEnded(true); setEndStage('closed'); setPoll(null); setTakeover(false); setCalled(null); setHands([]);
    setSess(null);
  };
  const adopt = (s: Sess) => {
    endedRef.current = false; setEnded(false);
    const prev = sessRef.current;
    if (prev?.id === s.id && prev.scriptId === s.scriptId && (prev.mode === s.mode || !s.mode)) return;
    setSess({ ...s, mode: s.mode ?? (prev?.id === s.id ? prev.mode : null) });
  };
  const findSession = async () => {
    if (!section) return;
    const a = await soft(() => api.activeSession(section.section_id));
    setLooked(true);
    if (!a) return;
    const isNew = sessRef.current?.id !== a.id;
    adopt({ id: a.id, scriptId: a.script_id, mode: a.mode });
    if (isNew) {
      setCur({ seg: a.cursor?.seg ?? 0, variant: a.cursor?.variant, playing: a.status === 'live', lang: asLang(a.cursor?.lang), pace: a.cursor?.pace ?? 1 });
      void refreshState();
    }
  };
  const applyTally = (t: PollTally) => {
    const now = pollRef.current;
    if (t.closed) { if (now && now.id === t.poll_id && !now.closed) closeLocalPoll(t.poll_id, t.answer, t.counts, t); return; }
    setPoll({ id: t.poll_id, kind: t.kind, question: t.question, tally: t, closed: false, answer: null, counts: t.counts });
  };
  const closeLocalPoll = (id: string, answer: string | null, counts: Record<string, number>, tally?: PollTally) => {
    const now = pollRef.current;
    if (!now || now.id !== id) return;
    setPoll({ ...now, closed: true, answer, counts, tally: tally ?? now.tally });
    setTimeout(() => { if (pollRef.current?.id === id && pollRef.current.closed) setPoll(null); }, 20000);
  };
  const refreshState = async () => {
    const s = sessRef.current;
    if (!s || !serverOk()) return;
    const st = await soft(() => api.sessionState(s.id));
    if (!st || sessRef.current?.id !== s.id) return;
    if (st.session.status === 'ended') { markEnded(); return; }
    setLost(st.lost); setHands(st.hands ?? []);
    if (st.poll) applyTally(st.poll);
    if (Date.now() - lastCursorAt.current > 10000) {
      const c = st.session.cursor;
      setCur((old) => ({ ...old, seg: c?.seg ?? old.seg, variant: c?.variant ?? old.variant, pace: c?.pace ?? old.pace, lang: asLang(c?.lang ?? old.lang), segId: undefined, playing: st.session.status === 'paused' ? false : c?.playing ?? old.playing }));
    }
  };
  const refreshTally = async () => {
    const p = pollRef.current;
    if (!p || p.closed || !serverOk()) return;
    const t = await soft(() => api.pollResults(p.id));
    if (t && pollRef.current?.id === p.id && !pollRef.current.closed) applyTally(t);
  };
  const refreshSoon = () => { if (soonTimer.current) clearTimeout(soonTimer.current); soonTimer.current = setTimeout(() => void refreshState(), 400); };

  const onMsg = (msg: LiveMsg) => {
    switch (msg.t) {
      case 'cursor': {
        lastCursorAt.current = Date.now();
        if (sessRef.current?.id !== msg.session || sessRef.current.scriptId !== msg.script) {
          adopt({ id: msg.session, scriptId: msg.script, mode: null });
          if (!isLocalId(msg.session)) void findSession();
        }
        const c = msg.cursor;
        setCur({ seg: c.seg, segId: msg.segId, variant: c.variant, playing: !!c.playing, lang: asLang(c.lang), pace: c.pace ?? 1 });
        if (c.playing) { setTakeover(false); setCalled(null); }
        break;
      }
      case 'status':
        if (msg.status === 'ended') { if (!sessRef.current || sessRef.current.id === msg.session) markEnded(); break; }
        if (sessRef.current?.id !== msg.session) { adopt({ id: msg.session, scriptId: sessRef.current?.scriptId ?? null, mode: null }); if (!isLocalId(msg.session)) void findSession(); }
        if (msg.status === 'paused') setCur((c) => ({ ...c, playing: false }));
        break;
      case 'poll':
        setPoll({ id: msg.poll_id, kind: msg.kind, question: msg.question, tally: null, closed: false, answer: null, counts: {} });
        void refreshTally();
        break;
      case 'poll_close': closeLocalPoll(msg.poll_id, msg.answer, msg.counts); break;
      case 'answered': if (pollRef.current?.id === msg.poll_id) void refreshTally(); break;
      case 'lost': setLost((l) => ({ ...l, count: l.count + 1 })); refreshSoon(); break;
      case 'hand': refreshSoon(); break;
      case 'call': setCalled(msg.name); break;
      case 'callon': setCalled(msg.first_name); setCalledId(msg.student_id); break;
      case 'teacher.state': setTeacher(msg.state); break;
      case 'question.ask': setQueue(enqueueQuestion(queueRef.current, { id: msg.id, text: msg.text, lang: asLang(msg.lang), first_name: msg.first_name, student_id: msg.student_id }, Date.now(), undefined)); break;
      case 'question.done':
        setQPending((p) => { const { [msg.id]: _gone, ...rest } = p; return msg.ok === false ? { ...p, [msg.id]: 'failed' } : rest; });
        if (msg.ok !== false) setQueue(dropQuestion(queueRef.current, msg.id)); else toast('The AI could not answer that one. Please help the child.', 6000);
        break;
      case 'say': setLastSay(msg.text); break;
      default: break; // `cmd` and other remotes' `ctl` are for the board
    }
  };
  const handlers = useRef({ onMsg, findSession, refreshState, refreshTally });
  handlers.current = { onMsg, findSession, refreshState, refreshTally };

  useEffect(() => {
    if (!section) return;
    const ch = joinClass(section.section_id, (m) => handlers.current.onMsg(m));
    chRef.current = ch;
    void handlers.current.findSession();
    const tick = setInterval(() => { if (sessRef.current) void handlers.current.refreshState(); else void handlers.current.findSession(); }, 5000);
    const tally = setInterval(() => void handlers.current.refreshTally(), 3000);
    return () => {
      clearInterval(tick); clearInterval(tally);
      if (soonTimer.current) clearTimeout(soonTimer.current);
      if (endTimer.current) clearTimeout(endTimer.current);
      sttStop.current?.();
      ch.close();
      if (chRef.current === ch) chRef.current = null;
    };
  }, [section]);

  // ── buttons that steer the board
  const ctl = (action: MentorAction, value?: any) => {
    if (!sessRef.current) return;
    send({ t: 'ctl', action, value });
    try { navigator.vibrate?.(12); } catch { /* no vibration on this phone */ }
    const key = action === 'lang' ? `lang:${value}` : action;
    setPressed(key); setTimeout(() => setPressed((p) => (p === key ? null : p)), 500);
    if (action === 'play') { setCur((c) => ({ ...c, playing: true })); setTakeover(false); setCalled(null); }
    if (action === 'pause') setCur((c) => ({ ...c, playing: false }));
    if (action === 'lang') setCur((c) => ({ ...c, lang: asLang(value) }));
    if (action === 'takeover') { setTakeover(true); setCur((c) => ({ ...c, playing: false })); }
    if (action === 'release') setTakeover(false);
    if (action === 'goto') setStepsOpen(false);
    if (action === 'answer_question' && value?.id) setQPending((p) => ({ ...p, [value.id]: 'busy' }));
    if (action === 'dismiss_question' && value?.id) setQueue(dropQuestion(queueRef.current, value.id));
    if (action === 'praise') { setCalled(null); setCalledId(undefined); }
    if (action === 'facilitator_script') setTeacher((t) => (t ? { ...t, status: 'stopped' } : t));
  };
  const answerHand = async (studentId: string) => {
    const s = sessRef.current; if (!s) return;
    setHands((h) => h.filter((x) => x.student_id !== studentId));
    if (serverOk()) await soft(() => api.handAnswer(s.id, studentId));
  };

  // ── notes about a student (typed or spoken)
  const openNote = (st: RosterStudent, cat: NoteCategory = 'follow_up') => { setNoteFor(st); setNoteCat(cat); setNoteText(''); };
  const closeNote = () => { sttStop.current?.(); setNoteFor(null); setListening(false); };
  const dictate = (apply: (text: string) => void) => {
    if (!stt.available()) return;
    if (listening) { sttStop.current?.(); return; }
    setListening(true);
    const h = stt.listen({ lang: 'en', onPartial: apply });
    sttStop.current = h.stop;
    void h.result.then((text) => { setListening(false); sttStop.current = null; if (text) apply(text); });
  };
  const saveNote = async () => {
    const st = noteFor; if (!st) return;
    const text = noteText.trim() || (noteCat === 'follow_up' ? 'Follow up after class.' : noteCat === 'positive' ? 'Did well in class today.' : '');
    if (!text) return;
    setNoteBusy(true);
    sttStop.current?.();
    const sid = sessRef.current && !isLocalId(sessRef.current.id) ? sessRef.current.id : undefined;
    await logBehaviour(st.id, noteCat, text, sid);
    setNoteBusy(false);
    setMarked((m) => ({ ...m, [st.id]: noteCat }));
    setNoteFor(null); setListening(false);
    toast(navigator.onLine === false ? `Saved on this phone. It will be sent when the internet is back.` : `Saved for ${firstName(st.name)}.`);
  };

  // ── flag a wrong statement by the AI
  const submitFlag = async () => {
    const note = flagText.trim(); const s = sessRef.current;
    if (!note || !s) return;
    setFlagOpen(false); setFlagText('');
    await flagLesson(s.id, cur.segId ?? scriptRef.current?.segments[cur.seg]?.id ?? null, note);
    toast('Thank you. This has been sent to the lesson reviewers.');
  };

  // ── a doubt typed by the mentor: the AI answers, and the board says and draws it
  const sendToBoard = (ans: AgentAnswer) => {
    const cmds: BoardCommandInput[] = ans.boardCommands ?? [];
    if (cmds.length) { send({ t: 'cmd', cmd: { type: 'page.new', title: 'Doubt' } }); cmds.forEach((cmd) => send({ t: 'cmd', cmd })); }
    send({ t: 'say', text: ans.answer, lang: cur.lang });
    setDoubt((d) => (d ? { ...d, sent: true } : d));
  };
  const askDoubt = async () => {
    const question = doubtText.trim(); const s = sessRef.current;
    if (!question || !s || doubt?.busy) return;
    setDoubt({ question, busy: true, answer: null, sent: false, failed: false });
    setDoubtText('');
    const ans = serverOk() ? await soft(() => api.doubt({ session_id: s.id, question, lang: cur.lang })) : null;
    if (!ans) { setDoubt({ question, busy: false, answer: null, sent: false, failed: true }); return; }
    setDoubt({ question, busy: false, answer: ans, sent: false, failed: false });
    if (!ans.flagged) sendToBoard(ans); // an unsure answer waits for the mentor's decision
  };

  // ── end of class
  const endClass = () => {
    const s = sessRef.current; if (!s) return;
    send({ t: 'ctl', action: 'end' });
    setEndStage('waiting');
    if (endTimer.current) clearTimeout(endTimer.current);
    endTimer.current = setTimeout(async () => {
      if (endedRef.current || sessRef.current?.id !== s.id) return;
      const st = serverOk() ? await soft(() => api.sessionState(s.id)) : null;
      if (st?.session.status === 'ended') markEnded(); else if (!endedRef.current) setEndStage('stuck');
    }, 6000);
  };
  const endFromHere = async () => {
    const s = sessRef.current; if (!s) return;
    if (isLocalId(s.id) || navigator.onLine === false) { toast('No internet. Please end the class on the board itself.'); setEndStage('closed'); return; }
    const res = await soft(() => api.sessionEnd(s.id));
    if (res == null) { toast('Could not end the class from here. Please end it on the board.'); setEndStage('closed'); return; }
    send({ t: 'status', status: 'ended', session: s.id });
    markEnded();
  };

  // ───────────────────────── screens ─────────────────────────
  const seg = script?.segments[cur.seg];
  const nameOf = (id: string, given?: string) => given ?? roster.find((r) => r.id === id)?.name;
  const waiting = poll?.tally?.waiting ?? null;
  const rosterShown = useMemo(() => {
    const f = rosterFilter.trim().toLowerCase();
    const list = [...roster].sort((a, b) => a.name.localeCompare(b.name));
    return f ? list.filter((r) => r.name.toLowerCase().includes(f) || (r.roll_no ?? '').toLowerCase().includes(f)) : list;
  }, [roster, rosterFilter]);

  if (!section) {
    return (
      <div className="mr"><div className="mr-wrap">
        <header className="mr-head"><div><div className="mr-eyebrow">Mentor remote</div><h1>{setupError ? 'Cannot open the remote' : 'Finding your class…'}</h1></div></header>
        {setupError && <div className="mr-card warn">{setupError}</div>}
        <Link className="mr-btn" to="/class">Go to class desk</Link>
      </div></div>
    );
  }

  const head = (
    <header className="mr-head">
      <div>
        <div className="mr-eyebrow">Mentor remote · {section.label}</div>
        <h1>{script?.title ?? (sess ? 'Class in progress' : ended ? 'Class ended' : 'No class running')}</h1>
      </div>
      <span className={`mr-pill ${!online ? 'warn' : sess ? (cur.playing ? 'live' : 'paused') : ''}`}>{!online ? 'No internet' : sess ? (takeover ? 'You have the board' : cur.playing ? 'Teaching' : 'Paused') : 'Waiting'}</span>
    </header>
  );

  if (!sess) {
    return (
      <div className="mr"><div className="mr-wrap">
        {head}
        <div className="mr-card">
          {ended ? <><b>The class has ended.</b><p className="mr-dim">Today’s summary is on the board and in the class desk.</p></>
            : looked ? <><b>No class is running for this section right now.</b><p className="mr-dim">Start one on the board from the class desk. This remote will connect by itself.</p></>
              : <p className="mr-dim">Looking for the class…</p>}
          <Link className="mr-btn primary" to="/class">Open class desk</Link>
        </div>
        <RosterCard roster={rosterShown} total={roster.length} open={rosterOpen} setOpen={setRosterOpen} filter={rosterFilter} setFilter={setRosterFilter} marked={marked} onPick={openNote} />
        {noteFor && <NoteSheet student={noteFor} cat={noteCat} setCat={setNoteCat} text={noteText} setText={setNoteText} busy={noteBusy} listening={listening} canListen={stt.available()} onMic={() => dictate(setNoteText)} onClose={closeNote} onSave={() => void saveNote()} />}
        {toastText && <div className="mr-toast" role="status">{toastText}</div>}
      </div></div>
    );
  }

  const modeLabel = sess.mode ? MODES[sess.mode].label : null;
  const lostRatio = lost.total ? lost.count / lost.total : 0;
  const lostThreshold = settings?.lost_threshold && settings.lost_threshold > 0 ? settings.lost_threshold : DEFAULT_LOST_THRESHOLD;
  const variantNote = cur.variant === 'alt0' || cur.variant === 'alt1' ? 'Explaining another way' : cur.variant === 'hi' ? 'In Hindi' : cur.variant === 'te' ? 'In Telugu' : null;
  const on = (k: string) => (pressed === k ? 'sent' : '');

  return (
    <div className="mr"><div className="mr-wrap">
      {head}

      {!teacher && (
      <section className="mr-card mr-now" aria-live="polite">
        <div className="mr-row wrap">
          {seg && <span className="mr-chip">{KIND_LABEL[seg.kind]}</span>}
          {script && <span className="mr-chip dim">Part {Math.min(cur.seg + 1, script.segments.length)} of {script.segments.length}</span>}
          {modeLabel && <span className="mr-chip dim">{modeLabel}</span>}
          <span className="mr-chip dim">{LANG_LABEL[cur.lang]}</span>
          <span className="mr-chip dim">{paceLabel(cur.pace)}</span>
        </div>
        <div className="mr-seg">{seg?.title ?? (script ? 'Getting ready…' : 'Lesson on the board')}</div>
        {variantNote && <div className="mr-dim">{variantNote}</div>}
        {script && <div className="mr-progress"><i style={{ width: `${((cur.seg + 1) / Math.max(1, script.segments.length)) * 100}%` }} /></div>}
        {called && <div className="mr-call">Asked: <b>{called}</b> — press Play when they have answered</div>}
        {takeover && <div className="mr-call pen">The board is yours. Write with the stylus, then give it back.</div>}
      </section>
      )}

      {teacher ? (
        <TeacherControls teacher={teacher} questions={queue} pending={qPending} called={called ? { first: called, student_id: calledId } : null} pressed={pressed} ctl={ctl} />
      ) : (
      <section className="mr-pad" aria-label="Board controls">
        <div className="mr-transport">
          <button className={`mr-key ${on('back')}`} onClick={() => ctl('back')}><span aria-hidden>⏮</span>Back</button>
          <button className={`mr-key main ${on('play')} ${on('pause')}`} onClick={() => ctl(cur.playing ? 'pause' : 'play')}><span aria-hidden>{cur.playing ? '⏸' : '▶'}</span>{cur.playing ? 'Pause' : 'Play'}</button>
          <button className={`mr-key ${on('repeat')}`} onClick={() => ctl('repeat')}><span aria-hidden>↺</span>Repeat</button>
          <button className={`mr-key ${on('skip')}`} onClick={() => ctl('skip')}><span aria-hidden>⏭</span>Skip</button>
        </div>
        <div className="mr-two">
          <button className={`mr-key text ${on('simpler')}`} onClick={() => ctl('simpler')}>Explain again, simpler</button>
          <button className={`mr-key text ${on('harder')}`} onClick={() => ctl('harder')}>Harder example</button>
        </div>
        <div className="mr-three">
          {(['en', 'hi', 'te'] as Lang[]).map((l) => (
            <button key={l} className={`mr-key text ${cur.lang === l ? 'on' : ''} ${on(`lang:${l}`)}`} aria-pressed={cur.lang === l} onClick={() => ctl('lang', l)}>{l === 'en' ? 'EN' : LANG_LABEL[l]}</button>
          ))}
        </div>
        <div className="mr-two">
          <button className={`mr-key text ${on('cold_call')}`} onClick={() => ctl('cold_call')}>Cold call</button>
          <button className={`mr-key text ${takeover ? 'on' : ''}`} onClick={() => ctl(takeover ? 'release' : 'takeover')}>{takeover ? 'Give board back' : 'Take over board'}</button>
        </div>
      </section>
      )}

      {poll && (
        <section className="mr-card mr-poll">
          <div className="mr-row between"><span className="mr-eyebrow dark">{poll.closed ? 'Quick check · finished' : 'Quick check · live'}</span>{poll.tally && <b>{poll.tally.responded} of {poll.tally.total} answered</b>}</div>
          <div className="mr-q">{poll.question.text}</div>
          {(poll.question.options ?? []).map((o, i) => {
            const counts = poll.tally?.counts ?? poll.counts ?? {};
            const n = counts[o] ?? 0;
            const max = Math.max(1, poll.tally?.responded ?? Object.values(counts).reduce((s, v) => s + v, 0));
            const answer = poll.tally?.answer ?? poll.answer;
            return (
              <div key={o} className={`mr-opt ${answer === o ? 'right' : ''}`}>
                <span className="mr-opt-l"><b>{String.fromCharCode(65 + i)}</b> {o}{answer === o && ' ✓'}</span>
                <span className="mr-opt-bar"><i style={{ width: `${(n / max) * 100}%` }} /></span><span className="mr-opt-n">{n}</span>
              </div>
            );
          })}
          {!(poll.question.options?.length) && (poll.tally?.answer ?? poll.answer) && <div className="mr-opt right"><span className="mr-opt-l">Answer: <b>{poll.tally?.answer ?? poll.answer}</b></span></div>}
          {poll.tally && poll.tally.responded > 0 && <div className="mr-dim dark">{poll.tally.correct} correct so far ({Math.round((poll.tally.correct / poll.tally.responded) * 100)}%)</div>}
          {!poll.closed && waiting && waiting.length > 0 && (
            <div><div className="mr-eyebrow dark">Still to answer ({waiting.length})</div>
              <div className="mr-row wrap">{waiting.slice(0, 24).map((w) => <span key={w.id} className="mr-name">{firstName(w.name)}</span>)}{waiting.length > 24 && <span className="mr-name">+{waiting.length - 24}</span>}</div></div>
          )}
          {!poll.closed && waiting && waiting.length === 0 && poll.tally && poll.tally.total > 0 && <div className="mr-dim dark">Everyone has answered.</div>}
          {!poll.closed && <button className="mr-btn" onClick={() => ctl('poll_close')}>Show the answer now</button>}
        </section>
      )}

      <section className="mr-card">
        <div className="mr-signals">
          <div className={`mr-signal ${lostRatio >= lostThreshold ? 'hot' : ''}`}>
            <span className="mr-big">{lost.count}</span>
            <span>pressed “I’m lost”<small>{lost.total ? `out of ${lost.total} · no names shown` : 'no names shown'}</small></span>
          </div>
          <div className="mr-signal"><span className="mr-big">{hands.length}</span><span>hands up<small>tap a name when answered</small></span></div>
        </div>
        {hands.length > 0 && (
          <div className="mr-hands">
            {hands.map((h) => <button key={h.student_id} className="mr-hand" onClick={() => void answerHand(h.student_id)}>✋ {nameOf(h.student_id, h.name) ?? 'Student'}<small>Answered</small></button>)}
          </div>
        )}
      </section>

      <section className="mr-card">
        <div className="mr-eyebrow dark">A student has a doubt</div>
        <textarea className="mr-input" rows={2} value={doubtText} onChange={(e) => setDoubtText(e.target.value)} placeholder="Type the question. The AI teacher will answer it on the board." />
        <div className="mr-row">
          {stt.available() && <button className={`mr-btn ${listening ? 'primary' : ''}`} onClick={() => dictate(setDoubtText)}>{listening ? 'Stop' : '🎤 Speak'}</button>}
          <button className="mr-btn primary grow" disabled={!doubtText.trim() || !!doubt?.busy} onClick={() => void askDoubt()}>{doubt?.busy ? 'Finding the answer…' : 'Ask the AI teacher'}</button>
        </div>
        {doubt && !doubt.busy && (
          <div className={`mr-answer ${doubt.answer?.flagged || doubt.failed ? 'check' : ''}`}>
            <div className="mr-dim dark">“{doubt.question}”</div>
            {doubt.failed && <div><b>No answer just now.</b> Please answer this one yourself{online ? '' : ' (there is no internet)'}.</div>}
            {doubt.answer && <>
              <div>{doubt.answer.answer}</div>
              {doubt.answer.citations?.length > 0 && <div className="mr-cites">From: {doubt.answer.citations.slice(0, 3).map((c) => c.label).join(' · ')}</div>}
              {doubt.answer.flagged && !doubt.sent && <>
                <div><b>Please check this answer.</b> The AI is not sure, so it has not been said on the board.</div>
                <div className="mr-row"><button className="mr-btn grow" onClick={() => setDoubt(null)}>Don’t use it</button><button className="mr-btn primary grow" onClick={() => sendToBoard(doubt.answer!)}>It is right — say it</button></div>
              </>}
              {doubt.sent && <div className="mr-dim dark">Sent to the board{(doubt.answer.boardCommands?.length ?? 0) > 0 ? ' with a drawing' : ''}.</div>}
            </>}
          </div>
        )}
        {lastSay && !doubt?.answer && <div className="mr-dim dark">Board just said: “{lastSay.length > 140 ? `${lastSay.slice(0, 140)}…` : lastSay}”</div>}
      </section>

      <RosterCard roster={rosterShown} total={roster.length} open={rosterOpen} setOpen={setRosterOpen} filter={rosterFilter} setFilter={setRosterFilter} marked={marked} onPick={openNote} />

      <section className="mr-foot">
        <button className="mr-btn" onClick={() => setStepsOpen(true)} disabled={!script}>Jump to a part</button>
        <button className="mr-btn" onClick={() => setFlagOpen(true)}>Flag a wrong AI statement</button>
        <button className="mr-btn danger" onClick={() => setEndStage('confirm')}>End class</button>
      </section>
      <div className="mr-dim center">Board code {section.device_code ?? '—'} · <Link to="/class">Class desk</Link></div>

      {noteFor && <NoteSheet student={noteFor} cat={noteCat} setCat={setNoteCat} text={noteText} setText={setNoteText} busy={noteBusy} listening={listening} canListen={stt.available()} onMic={() => dictate(setNoteText)} onClose={closeNote} onSave={() => void saveNote()} />}

      {flagOpen && (
        <div className="mr-sheet-back" onClick={() => setFlagOpen(false)}>
          <div className="mr-sheet" onClick={(e) => e.stopPropagation()}>
            <h2>Flag a wrong AI statement</h2>
            <div className="mr-dim dark">What did the AI teacher get wrong{seg ? ` in “${seg.title}”` : ''}? This goes to the teachers who check lessons.</div>
            <textarea className="mr-input" rows={3} value={flagText} onChange={(e) => setFlagText(e.target.value)} autoFocus />
            <div className="mr-row">
              {stt.available() && <button className={`mr-btn ${listening ? 'primary' : ''}`} onClick={() => dictate(setFlagText)}>{listening ? 'Stop' : '🎤 Speak'}</button>}
              <button className="mr-btn grow" onClick={() => { sttStop.current?.(); setFlagOpen(false); }}>Cancel</button>
              <button className="mr-btn primary grow" disabled={!flagText.trim()} onClick={() => { sttStop.current?.(); void submitFlag(); }}>Send</button>
            </div>
          </div>
        </div>
      )}

      {stepsOpen && script && (
        <div className="mr-sheet-back" onClick={() => setStepsOpen(false)}>
          <div className="mr-sheet" onClick={(e) => e.stopPropagation()}>
            <h2>Jump to a part</h2>
            <div className="mr-steps">
              {script.segments.map((s, i) => (
                <button key={s.id} className={`mr-step ${i === cur.seg ? 'on' : ''}`} onClick={() => ctl('goto', i)}><small>{i + 1} · {KIND_LABEL[s.kind]}</small>{s.title}</button>
              ))}
            </div>
            <button className="mr-btn" onClick={() => setStepsOpen(false)}>Close</button>
          </div>
        </div>
      )}

      {endStage !== 'closed' && (
        <div className="mr-sheet-back" onClick={() => { if (endStage !== 'waiting') setEndStage('closed'); }}>
          <div className="mr-sheet" onClick={(e) => e.stopPropagation()}>
            {endStage === 'confirm' && <>
              <h2>End this class?</h2>
              <div className="mr-dim dark">The board will stop and today’s summary will be saved.</div>
              <div className="mr-row"><button className="mr-btn grow" onClick={() => setEndStage('closed')}>Keep teaching</button><button className="mr-btn danger grow" onClick={endClass}>End class</button></div>
            </>}
            {endStage === 'waiting' && <><h2>Ending the class…</h2><div className="mr-dim dark">Waiting for the board to save the summary.</div></>}
            {endStage === 'stuck' && <>
              <h2>The board did not answer</h2>
              <div className="mr-dim dark">It may be switched off or have no internet. You can end the class from this phone instead.</div>
              <div className="mr-row"><button className="mr-btn grow" onClick={() => setEndStage('closed')}>Not now</button><button className="mr-btn danger grow" onClick={() => void endFromHere()}>End it from here</button></div>
            </>}
          </div>
        </div>
      )}

      {toastText && <div className="mr-toast" role="status">{toastText}</div>}
    </div></div>
  );
}

// ───────────────────────── pieces ─────────────────────────
const MARK_LABEL: Record<NoteCategory, string> = { positive: 'Well done', note: 'Note', follow_up: 'Follow up', incident: 'Incident' };

function RosterCard(props: { roster: RosterStudent[]; total: number; open: boolean; setOpen(v: boolean): void; filter: string; setFilter(v: string): void; marked: Record<string, NoteCategory>; onPick(s: RosterStudent, cat?: NoteCategory): void }) {
  const { roster, total, open, setOpen, filter, setFilter, marked, onPick } = props;
  return (
    <section className="mr-card">
      <button className="mr-fold" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span><span className="mr-eyebrow dark">Students</span><br /><span className="mr-dim dark">Tap a name to add a note or mark for follow-up</span></span>
        <span aria-hidden>{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <>
          {total > 12 && <input className="mr-input" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a student" aria-label="Find a student" />}
          {total === 0 ? <div className="mr-dim dark">The class list is not available right now.</div> : (
            <div className="mr-roster">
              {roster.map((s) => (
                <div key={s.id} className="mr-student">
                  <button className="mr-student-main" onClick={() => onPick(s, 'note')}>
                    <span>{s.name}{s.roll_no ? <small> · {s.roll_no}</small> : null}</span>
                    {marked[s.id] && <span className={`mr-mark ${marked[s.id]}`}>{MARK_LABEL[marked[s.id]]} ✓</span>}
                  </button>
                  <button className="mr-student-flag" onClick={() => onPick(s, 'follow_up')} aria-label={`Follow up with ${s.name}`}>Follow up</button>
                </div>
              ))}
              {roster.length === 0 && <div className="mr-dim dark">No student matches.</div>}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function NoteSheet(props: { student: RosterStudent; cat: NoteCategory; setCat(c: NoteCategory): void; text: string; setText(t: string): void; busy: boolean; listening: boolean; canListen: boolean; onMic(): void; onClose(): void; onSave(): void }) {
  const { student, cat, setCat, text, setText, busy, listening, canListen, onMic, onClose, onSave } = props;
  const needsText = cat === 'note' || cat === 'incident';
  return (
    <div className="mr-sheet-back" onClick={onClose}>
      <div className="mr-sheet" onClick={(e) => e.stopPropagation()}>
        <h2>{student.name}</h2>
        <div className="mr-cats" role="radiogroup" aria-label="Kind of note">
          {CATEGORIES.map((c) => <button key={c.id} role="radio" aria-checked={cat === c.id} className={`mr-cat ${c.id} ${cat === c.id ? 'on' : ''}`} onClick={() => setCat(c.id)}>{c.label}</button>)}
        </div>
        <div className="mr-dim dark">{CATEGORIES.find((c) => c.id === cat)?.hint}. Seen only by school staff.</div>
        <textarea className="mr-input" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={listening ? 'Listening…' : needsText ? 'What happened?' : 'Add a few words (optional)'} />
        <div className="mr-row">
          {canListen && <button className={`mr-btn ${listening ? 'primary' : ''}`} onClick={onMic}>{listening ? 'Stop' : '🎤 Speak'}</button>}
          <button className="mr-btn grow" onClick={onClose}>Cancel</button>
          <button className="mr-btn primary grow" disabled={busy || (needsText && !text.trim())} onClick={onSave}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}
