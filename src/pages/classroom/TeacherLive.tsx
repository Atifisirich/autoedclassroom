// Teacher ID mode of the classroom board: the AI teacher runs a Blueprint beat by beat (BeatRunner) instead of playing a fixed script.
// The board shows the teacher's presence (name tag, pen, "thinking…", think-time ring, praise by first name, cold call by first name),
// mirrors itself to student tablets, and takes every one-tap command from the facilitator's phone.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BoardStage } from '../../board';
import { api, type ClassSession, type PollTally, type RosterStudent, type SchoolSettings, type SectionInfo } from '../../lib/api';
import { useSession } from '../../lib/session';
import { joinClass, type LiveChannel, type LiveMsg, type MentorAction, type TeacherStateMsg } from '../../live/channel';
import { BeatRunner, type RunnerState } from '../../live/beatRunner';
import { dispatchCtl, asLang } from '../../live/ctl';
import { layoutApi, teacherApi } from '../../live/deps';
import { beatCaption, checkFromTally, facilitatorScript, firstName } from '../../live/helpers';
import { MirrorEngine, createMirrorSender, onceEvery, type MirrorSender } from '../../live/mirror';
import type { Blueprint, Lang, TeacherPersona } from '../../shared/teaching/types';
import type { BoardCommandInput, Question, SpeakHandle } from '../../shared/types';
import { type AvatarGesture } from '../../avatar/Avatar';
import { AvatarStage } from '../../avatar/AvatarStage';
import { speechWarmer, ttsFor } from '../../speech';
import { cacheGet, cachePut, isLocalId, syncLessons as _unused, useOnline, usePending } from '../../offline/cache';
import { endSession, flagLesson, logEvent, saveCursor, soft, syncSession } from '../../offline/classLink';
import { LANG_LABEL, clock, paceLabel, pollSeconds } from './teaching';
import './BoardKiosk.css';
import './TeacherLive.css';

void _unused;
const DEFAULT_AVATAR = { name: 'Asha', voice: '', skin: '#c98d62', accent: '#2f6fed' };
const MOVE_LABEL: Record<string, string> = {
  hook: 'Opening', prior: 'What we know', explain: 'Explaining', example: 'Example', worked: 'Worked example', ask_class: 'Question for the class', cold_call: 'Asking one child',
  pair_task: 'Pair task', reexplain: 'Another way', prerequisite: 'Building up', challenge: 'Challenge', summarise: 'Summary', transition: 'Moving on', recap: 'Recap', exit: 'Exit question', answer: 'Answering a question',
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function createBus() {
  const fns = new Set<(v: number) => void>();
  return { emit: (v: number) => fns.forEach((f) => f(v)), on: (f: (v: number) => void) => { fns.add(f); return () => { fns.delete(f); }; } };
}
type Bus = ReturnType<typeof createBus>;
const AvatarPanel = memo(function AvatarPanel({ bus, gesture, speaking, config, photoreal, choice }: { bus: Bus; gesture: AvatarGesture; speaking: boolean; config: { name: string; skin: string; accent: string }; photoreal: boolean; choice?: string | null }) {
  const [mouth, setMouth] = useState(0);
  useEffect(() => bus.on(setMouth), [bus]);
  return <AvatarStage mouth={mouth} gesture={gesture} speaking={speaking} config={config} photorealAddon={photoreal} providerChoice={choice} />;
});

/** Circular think-time countdown. */
export function ThinkRing({ left, total, label }: { left: number; total: number; label?: string }) {
  const r = 34, c = 2 * Math.PI * r;
  const frac = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  return (
    <div className="tl-ring" role="timer" aria-label={`${label ?? 'Think time'}: ${left} seconds`}>
      <svg viewBox="0 0 80 80" width="96" height="96" aria-hidden>
        <circle cx="40" cy="40" r={r} className="tl-ring-bg" />
        <circle cx="40" cy="40" r={r} className="tl-ring-fg" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} transform="rotate(-90 40 40)" />
      </svg>
      <b>{left}</b><small>{label ?? 'Think'}</small>
    </div>
  );
}

interface PollView { id: string | null; question: Question; total: number; left: number; tally: PollTally | null; closed: boolean; accuracy: number | null }
interface Stats { polls: number; accSum: number; accN: number; lostSignals: number; questions: number; answered: number; praised: number; fallbacks: number }

export interface TeacherLiveProps {
  section: SectionInfo; session: ClassSession; blueprint: Blueprint; blueprintId: string; fromPack: boolean;
  settings: SchoolSettings | null; persona: TeacherPersona; mentor: string; onExit: () => void;
}

export default function TeacherLive(props: TeacherLiveProps) {
  const { section, session, blueprint, blueprintId, settings, persona, fromPack } = props;
  const online = useOnline();
  const pending = usePending();
  const { me: _me } = useSession();
  void _me;
  const avatarConfig = settings?.avatar ?? DEFAULT_AVATAR;
  const tts = useMemo(() => ttsFor(settings, { voice: persona.voice }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const bus = useMemo(createBus, []);
  const engine = useMemo(() => new MirrorEngine(), []);

  const [rs, setRs] = useState<RunnerState | null>(null);
  const [caption, setCaption] = useState('');
  const [called, setCalled] = useState<{ first: string; id?: string } | null>(null);
  const [praise, setPraise] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [quiet, setQuiet] = useState(false);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [poll, setPollState] = useState<PollView | null>(null);
  const [lost, setLost] = useState({ count: 0, total: section.n_students });
  const [waitingQs, setWaitingQs] = useState(0);
  const [takeover, setTakeoverState] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [pointing, setPointing] = useState(false);
  const [mentorCheck, setMentorCheck] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagText, setFlagText] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [isFull, setIsFull] = useState(() => !!document.fullscreenElement);
  const [summary, setSummary] = useState<{ server: Record<string, any> | null; stats: Stats; savedElsewhere: boolean; beats: number; cost: number } | null>(null);

  const runnerRef = useRef<BeatRunner | null>(null);
  const chRef = useRef<LiveChannel | null>(null);
  const mirrorRef = useRef<MirrorSender | null>(null);
  const sidRef = useRef(session.id);
  const pollRef = useRef<PollView | null>(null);
  const endedRef = useRef(false);
  const takeoverRef = useRef(false);
  const agentRef = useRef<SpeakHandle | null>(null);
  const rosterRef = useRef<RosterStudent[]>([]);
  const calledRecent = useRef<string[]>([]);
  const calledRef = useRef<{ first: string; id?: string } | null>(null);
  const pendingQs = useRef(new Set<string>());
  const statsRef = useRef<Stats>({ polls: 0, accSum: 0, accN: 0, lostSignals: 0, questions: 0, answered: 0, praised: 0, fallbacks: 0 });
  const lastStateKey = useRef('');
  const closingRef = useRef(false);
  const langRef = useRef<Lang>('en');
  const captionRef = useRef('');
  const quietRef = useRef(false);

  const sid = () => sidRef.current;
  const send = (msg: LiveMsg) => chRef.current?.send(msg);
  const canReachServer = () => navigator.onLine !== false && !isLocalId(sidRef.current);
  const toast = (text: string, ms = 6000) => { setNotice(text); setTimeout(() => setNotice((n) => (n === text ? null : n)), ms); };
  const setPoll = (p: PollView | null) => { pollRef.current = p; setPollState(p); };

  // ── the teacher's own short lines (praise, cold call). The lesson is paused while she speaks.
  const agentSay = (text: string, l: Lang = 'en'): Promise<void> => new Promise((resolve) => {
    if (endedRef.current || !text.trim()) { resolve(); return; }
    agentRef.current?.cancel();
    setSpeaking(true);
    let settled = false;
    const finish = () => { if (settled) return; settled = true; clearTimeout(guard); if (agentRef.current === handle) { agentRef.current = null; setSpeaking(false); bus.emit(0); } resolve(); };
    let handle: SpeakHandle;
    try { handle = tts.speak(text, { lang: l, rate: 1, onMouth: bus.emit }); } catch { setSpeaking(false); resolve(); return; }
    agentRef.current = handle;
    const guard = setTimeout(() => { handle.cancel(); finish(); }, 6000 + text.split(/\s+/).length * 700);
    void handle.done.then(finish, finish);
  });
  const sayBetween = async (text: string, l: Lang = 'en') => {
    const r = runnerRef.current; if (!r) return;
    const was = !r.getState().paused;
    if (was) r.pause();
    await agentSay(text, l);
    if (was && !endedRef.current && !takeoverRef.current && !quietRef.current) r.resume();
  };

  // ── quick checks
  const closePoll = async (handsAccuracy?: number) => {
    const cur = pollRef.current;
    if (!cur || cur.closed || closingRef.current) return;
    closingRef.current = true;
    let tally: PollTally | null = cur.tally;
    if (cur.id) {
      tally = (await soft(() => api.pollResults(cur.id!, true))) ?? tally;
      send({ t: 'poll_close', poll_id: cur.id, answer: tally?.answer ?? cur.question.answer ?? null, counts: tally?.counts ?? {} });
    }
    const accuracy = handsAccuracy != null ? handsAccuracy : tally && tally.responded > 0 ? tally.correct / tally.responded : null;
    if (accuracy != null) { statsRef.current.accSum += accuracy; statsRef.current.accN++; }
    setPoll({ ...cur, tally, closed: true, accuracy });
    void logEvent(sid(), 'agent', 'poll.result', { question: cur.question.id, accuracy, responded: tally?.responded ?? null, counted_by: handsAccuracy != null ? 'mentor_hands' : 'tablets' });
    let result = null as ReturnType<typeof checkFromTally> | null;
    if (tally && tally.responded > 0) result = checkFromTally(cur.question, tally);
    else if (handsAccuracy != null) { const n = Math.max(1, section.n_students || 20); result = { questionId: cur.question.id, skill: cur.question.skill, total: n, correct: Math.round(handsAccuracy * n) }; }
    await sleep(3500);
    if (endedRef.current) return;
    setPoll(null); closingRef.current = false;
    runnerRef.current?.submitCheck(result);
  };
  const openPoll = async (question: Question) => {
    closingRef.current = false;
    const seconds = pollSeconds(question);
    setPoll({ id: null, question, total: seconds, left: seconds, tally: null, closed: false, accuracy: null });
    statsRef.current.polls++;
    if (!canReachServer()) return;
    const res = await soft(() => api.pollOpen(sid(), null, 'check', question));
    const cur = pollRef.current;
    if (!res || !cur || cur.question.id !== question.id || cur.closed) return;
    setPoll({ ...cur, id: res.poll_id });
    send({ t: 'poll', poll_id: res.poll_id, kind: res.kind, question: res.question });
  };
  const refreshTally = async () => {
    const cur = pollRef.current;
    if (!cur?.id || cur.closed) return;
    const t = await soft(() => api.pollResults(cur.id!));
    const now = pollRef.current;
    if (!t || !now || now.id !== cur.id || now.closed) return;
    setPoll({ ...now, tally: t });
    if (t.total > 0 && t.responded >= t.total) void closePoll();
  };
  const refreshState = async () => {
    if (!canReachServer() || endedRef.current) return;
    const st = await soft(() => api.sessionState(sid()));
    if (!st) return;
    setLost(st.lost);
    runnerRef.current?.setLostCount(st.lost.count);
  };

  // ── cold call asked by the facilitator (the teacher's own cold calls come with a beat)
  const showCall = (first: string, id?: string) => {
    calledRef.current = { first, id }; setCalled({ first, id });
    send({ t: 'callon', first_name: first, student_id: id }); send({ t: 'call', name: first });
  };
  const coldCall = async () => {
    const list = rosterRef.current;
    if (!list.length) { toast('The class list is not available right now.'); return; }
    const pool = list.filter((s) => !calledRecent.current.includes(s.id));
    const pick = (pool.length ? pool : list)[Math.floor(Math.random() * (pool.length || list.length))];
    calledRecent.current = [...calledRecent.current, pick.id].slice(-Math.max(1, Math.floor(list.length / 2)));
    const first = firstName(pick.name);
    showCall(first, pick.id);
    void logEvent(sid(), 'agent', 'cold_call', {});
    await sayBetween(`${first}, what do you think?`);
  };
  const givePraise = async (first: string, studentId?: string) => {
    const f = firstName(first) || 'Well done';
    statsRef.current.praised++;
    setPraise(`Well done, ${f}!`); setTimeout(() => setPraise(null), 4500);
    if (studentId) send({ t: 'card.personal', to: studentId, card: { kind: 'praise', text: `Well done, ${f}!` } });
    setCalled(null); calledRef.current = null;
    await sayBetween(`Well done, ${f}!`);
  };

  // ── a child's question, tapped by the facilitator
  const answerQuestion = async (v: { id?: string; text?: string; lang?: string; student_id?: string }) => {
    const r = runnerRef.current; const text = (v?.text ?? '').trim();
    if (!r || !text) return;
    statsRef.current.questions++;
    setCaption(`“${text}”`);
    const ok = await r.answerQuestion(text, { student_id: v.student_id, lang: asLang(v.lang ?? langRef.current) });
    if (v.id) { pendingQs.current.delete(v.id); setWaitingQs(pendingQs.current.size); }
    if (ok) {
      statsRef.current.answered++;
      void logEvent(sid(), 'agent', 'question.answered', { student: v.student_id ?? null, lang: v.lang });
      if (v.id) send({ t: 'question.done', id: v.id, ok: true });
    } else {
      setMentorCheck('A child asked a question the AI could not answer just now. Please help them.');
      void logEvent(sid(), 'agent', 'question.unanswered', { offline: !canReachServer() });
      if (v.id) send({ t: 'question.done', id: v.id, ok: false });
    }
  };

  const setTakeover = (on: boolean) => {
    takeoverRef.current = on; setTakeoverState(on);
    const r = runnerRef.current;
    if (on) { agentRef.current?.cancel(); r?.pause(); } else r?.resume();
    void logEvent(sid(), 'mentor', on ? 'board.takeover' : 'board.release', {});
  };

  // ── end of class
  const endClass = async (endedByRemote = false) => {
    if (endedRef.current) return;
    endedRef.current = true;
    setConfirmEnd(false);
    const r = runnerRef.current;
    const st = r?.getState();
    r?.dispose(); agentRef.current?.cancel();
    if (pollRef.current?.id && !pollRef.current.closed) await soft(() => api.pollResults(pollRef.current!.id!, true));
    if (!endedByRemote) send({ t: 'status', status: 'ended', session: sid() });
    const server = endedByRemote ? null : await endSession(sid());
    setSummary({ server: server ?? null, stats: { ...statsRef.current }, savedElsewhere: endedByRemote, beats: st?.beatCount ?? 0, cost: st?.cost_inr ?? 0 });
    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* ignore */ }
  };

  // ── one-tap commands (phone remote or the buttons below)
  const handleCtl = (action: MentorAction, value?: any) => {
    const r = runnerRef.current;
    if (!r || endedRef.current) return;
    if (action === 'end') { void endClass(); return; }
    const res = dispatchCtl(r, action, value);
    if (res === 'unsupported') { toast(action === 'harder' ? 'Use “Another way” or ask the AI a question.' : 'That button is for fixed lessons.'); return; }
    switch (action) {
      case 'play': if (takeoverRef.current) { takeoverRef.current = false; setTakeoverState(false); } setScriptOpen(false); setCalled(null); agentRef.current?.cancel(); break;
      case 'lang': langRef.current = asLang(value); void saveCursor(sid(), { cursor: { lang: langRef.current } }); break;
      case 'poll_close': void closePoll(); break;
      case 'facilitator_script': agentRef.current?.cancel(); setScriptOpen(true); void logEvent(sid(), 'mentor', 'teacher.stop', {}); break;
      case 'quiet': { const on = value === undefined ? !quietRef.current : !!value; quietRef.current = on; setQuiet(on); void logEvent(sid(), 'mentor', on ? 'quiet.on' : 'quiet.off', {}); break; }
      case 'takeover': setTakeover(true); break;
      case 'release': setTakeover(false); break;
      case 'cold_call': void coldCall(); break;
      case 'praise': void givePraise(value?.first_name ?? calledRef.current?.first ?? '', value?.student_id ?? calledRef.current?.id); break;
      case 'answer_question': void answerQuestion(value ?? {}); break;
      case 'dismiss_question': if (value?.id) { pendingQs.current.delete(value.id); setWaitingQs(pendingQs.current.size); send({ t: 'question.done', id: value.id, ok: false }); } break;
      default: break;
    }
  };
  const onMsg = (msg: LiveMsg) => {
    switch (msg.t) {
      case 'ctl': handleCtl(msg.action, msg.value); break;
      case 'answered': if (pollRef.current?.id === msg.poll_id) void refreshTally(); break;
      case 'lost': statsRef.current.lostSignals++; setLost((l) => ({ ...l, count: l.count + 1 })); setTimeout(() => void refreshState(), 400); break;
      case 'hand': break;
      case 'question.ask': pendingQs.current.add(msg.id); setWaitingQs(pendingQs.current.size); break;
      case 'question.done': pendingQs.current.delete(msg.id); setWaitingQs(pendingQs.current.size); break;
      case 'sync': syncSoon.current(); break;
      case 'cmd': { try { engine.apply(msg.cmd); } catch { /* ignore a command this board cannot draw */ } break; }
      case 'say': void sayBetween(msg.text, asLang(msg.lang)); break;
      case 'status': if (msg.status === 'ended' && msg.session === sid()) void endClass(true); break;
      default: break;
    }
  };
  const handlers = useRef({ onMsg, openPoll, refreshTally, refreshState, closePoll });
  handlers.current = { onMsg, openPoll, refreshTally, refreshState, closePoll };
  const syncSoon = useRef<() => void>(() => undefined);

  const sendTeacherState = useCallback((s: RunnerState, force = false) => {
    const status: TeacherStateMsg['status'] = s.status === 'idle' ? 'starting' : s.status;
    const state: TeacherStateMsg = {
      status, beatIndex: s.beatCount, seedIndex: s.seedIndex, seedTotal: s.seedTotal, move: s.move, pace: s.pace, lang: s.lang, offline: s.offline, quiet: quietRef.current,
      persona: persona.name, caption: captionRef.current, cost_inr: s.cost_inr, fallbacks: s.fallbacks,
    };
    const key = JSON.stringify(state);
    if (!force && key === lastStateKey.current) return;
    lastStateKey.current = key;
    chRef.current?.send({ t: 'teacher.state', state });
    chRef.current?.send({ t: 'cursor', session: sidRef.current, script: null, cursor: { seg: s.beatCount, playing: s.status === 'playing', pace: s.pace, lang: s.lang } });
  }, [persona.name]);

  // ── create the runner, join the class channel
  useEffect(() => {
    endedRef.current = false;
    const ch = joinClass(section.section_id, (m) => handlers.current.onMsg(m));
    chRef.current = ch;
    const sender = createMirrorSender(engine, (m) => ch.send(m));
    mirrorRef.current = sender;
    const limited = onceEvery(3000, () => sender.syncAll());
    syncSoon.current = limited;
    const t = teacherApi();
    const layout = layoutApi();
    const runner = new BeatRunner({
      blueprint, blueprintId: fromPack ? undefined : blueprintId, orgId: section.branch_id ? (settings?.org_id ?? session.org_id) : session.org_id, sectionId: section.section_id, persona,
      api: { nextBeat: t.nextBeat, answerAndDraw: t.answerAndDraw }, tts, engine, ...layout,
      online: () => navigator.onLine !== false, offlineOnly: fromPack && navigator.onLine === false,
      prefetchSpeech: speechWarmer(settings),
      log: (e) => { void soft(async () => t.beatLog?.(e)); if (e.fallback) void logEvent(sidRef.current, 'agent', 'beat.fallback', { reason: e.fallback_reason, source: e.source, seed: e.seed_index }); },
    });
    runnerRef.current = runner;
    const offs = [
      runner.on('state', (s) => { setRs(s); sendTeacherState(s); setSpeaking(s.status === 'playing'); }),
      runner.on('beat-start', ({ beat, index, cards }) => {
        const cap = beatCaption(beat); captionRef.current = cap; setCaption(cap);
        send({ t: 'beat.start', id: beat.id, move: beat.move, caption: cap, index });
        for (const c of cards) send({ t: 'card.personal', to: c.student_id, card: { kind: c.kind, text: c.text } });
        if (!beat.callOn) { calledRef.current = null; setCalled(null); }
      }),
      runner.on('callon', ({ callOn }) => { showCall(firstName(callOn.first_name), callOn.student_id); void logEvent(sidRef.current, 'agent', 'cold_call', { why: callOn.why }); }),
      runner.on('check', ({ question }) => { void handlers.current.openPoll(question); }),
      runner.on('fallback', ({ reason, source }) => { statsRef.current.fallbacks++; if (source === 'template') toast('The AI teacher is taking a moment. Carrying on safely.', 4000); void reason; }),
      runner.on('warning', (m) => console.warn('Teacher ID:', m)),
      runner.on('mouth', (open) => bus.emit(open)),
      runner.on('finished', () => toast('The lesson plan is complete. Press End class to save today’s summary.', 20000)),
    ];
    const offEngine = engine.subscribe(() => setPointing(!!engine.getState().pointer));
    const heartbeat = setInterval(() => { const s = runner.getState(); sendTeacherState(s, true); }, 4000);
    const statePoll = setInterval(() => void handlers.current.refreshState(), 8000);
    const tallyPoll = setInterval(() => void handlers.current.refreshTally(), 3000);
    const kickoff = setTimeout(() => {
      void logEvent(sidRef.current, 'system', 'board.open', { mode: 'teacher_id', blueprint: blueprintId, offline: navigator.onLine === false, pack: fromPack });
      send({ t: 'status', status: 'live', session: sidRef.current });
      void runner.start();
    }, 700);
    return () => {
      clearTimeout(kickoff); clearInterval(heartbeat); clearInterval(statePoll); clearInterval(tallyPoll);
      offs.forEach((o) => o()); offEngine();
      agentRef.current?.cancel();
      runner.dispose(); sender.dispose(); ch.close();
      if (runnerRef.current === runner) runnerRef.current = null;
      if (chRef.current === ch) chRef.current = null;
    };
    // one runner per class: this component is keyed by the class session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // class list (cold call, house names) — cached for offline days
  useEffect(() => {
    let alive = true;
    (async () => {
      const key = `roster:${section.section_id}`;
      let list = await soft(() => api.roster(section.section_id));
      if (list) await cachePut(key, list); else list = (await cacheGet<RosterStudent[]>(key)) ?? [];
      if (alive) rosterRef.current = list;
    })();
    return () => { alive = false; };
  }, [section.section_id]);

  // poll countdown
  const pollKey = poll && !poll.closed ? poll.question.id : null;
  useEffect(() => {
    if (!pollKey) return;
    const t = setInterval(() => {
      const cur = pollRef.current;
      if (!cur || cur.closed) return;
      if (cur.left <= 1) {
        setPoll({ ...cur, left: 0 });
        if (cur.id) void handlers.current.closePoll();
        else void handlers.current.closePoll(undefined);   // no tablets: close with no numbers, the teacher carries on
      } else setPoll({ ...cur, left: cur.left - 1 });
    }, 1000);
    return () => clearInterval(t);
  }, [pollKey]);

  useEffect(() => {
    if (!online) return;
    let alive = true;
    void syncSession(sidRef.current).then((id) => { if (alive && id !== sidRef.current) { sidRef.current = id; toast('Back online. This class has been saved to the school record.'); } });
    return () => { alive = false; };
  }, [online]);
  useEffect(() => {
    const t0 = new Date(session.started_at).getTime();
    const t = setInterval(() => setElapsed(Math.max(0, (Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(t);
  }, [session.started_at]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (!endedRef.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    let lock: any = null;
    const keepAwake = async () => { try { lock = await (navigator as any).wakeLock?.request('screen'); } catch { /* not supported */ } };
    const onVisible = () => { if (!document.hidden) void keepAwake(); };
    void keepAwake();
    document.addEventListener('visibilitychange', onVisible);
    const onFull = () => setIsFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFull);
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('visibilitychange', onVisible); document.removeEventListener('fullscreenchange', onFull); try { void lock?.release?.(); } catch { /* ignore */ } };
  }, []);
  const toggleFull = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { toast('Full screen is not available on this panel.'); } };

  const draw = useMemo(() => (takeover ? {
    colour: 'red',
    onStroke(points: [number, number][]) {
      if (points.length < 2) return;
      const cmd: BoardCommandInput = { type: 'stroke', points, colour: 'red', width: 5 };
      try { engine.apply(cmd, { instant: true }); } catch { /* ignore a bad stroke */ }
    },
  } : null), [takeover, engine]);

  const submitFlag = async () => {
    const note = flagText.trim(); if (!note) return;
    setFlagOpen(false); setFlagText('');
    await flagLesson(sid(), runnerRef.current?.getState().beatId ?? null, note);
    toast('Thank you. This has been sent to the lesson reviewers.');
  };
  const script = useMemo(() => facilitatorScript(blueprint), [blueprint]);
  const questions = runnerRef.current?.questions ?? {};

  // ───────────────────────── summary ─────────────────────────
  if (summary) {
    const s = summary.stats, sv = summary.server ?? {};
    const items: [string, string][] = [
      ['Teaching beats', String(summary.beats)],
      ['Quick checks', String(s.polls)],
      ['Class accuracy', s.accN ? `${Math.round((s.accSum / s.accN) * 100)}%` : '—'],
      ['"I\'m lost" signals', String(typeof sv.lost === 'number' ? sv.lost : s.lostSignals)],
      ['Questions answered', `${s.answered} of ${s.questions}`],
      ['Backup beats used', String(s.fallbacks)],
    ];
    return (
      <div className="bk-setup"><div className="bk-setup-card bk-summary">
        <div className="bk-eyebrow">Class finished · {persona.name}</div>
        <h1>{blueprint.topic}</h1>
        <div className="bk-dim">{section.label} · {clock(elapsed)} minutes · AI cost ₹{summary.cost.toFixed(2)}</div>
        <div className="bk-summary-grid">{items.map(([l, v]) => <div key={l} className="bk-summary-item"><span>{v}</span><small>{l}</small></div>)}</div>
        {!summary.server && !summary.savedElsewhere && <div className="bk-alert soft">There is no internet right now. This class is saved on the board and will be added to the school record as soon as it is back.</div>}
        {blueprint.recap.length > 0 && <div className="bk-recap"><b>Today we learnt</b><ul>{blueprint.recap.slice(0, 5).map((pt) => <li key={pt}>{pt}</li>)}</ul></div>}
        <div className="bk-row between"><Link className="bk-btn big" to="/class">Back to class desk</Link><button className="bk-btn primary big" onClick={props.onExit}>Start another class</button></div>
      </div></div>
    );
  }

  // ───────────────────────── board ─────────────────────────
  const status = rs?.status ?? 'starting';
  const playing = status === 'playing';
  const thinking = status === 'thinking' || status === 'starting';
  const total = lost.total || section.n_students || 0;
  const lostRatio = total ? lost.count / total : 0;
  const threshold = settings?.lost_threshold && settings.lost_threshold > 0 ? settings.lost_threshold : 0.25;
  const gesture: AvatarGesture = thinking ? 'think' : pointing && playing ? 'point' : 'idle';
  const stageTally = poll?.tally ? { counts: poll.tally.counts, total: poll.tally.total, answer: poll.closed ? poll.tally.answer ?? poll.question.answer ?? null : null } : null;
  const progress = rs && rs.seedTotal ? Math.min(1, (rs.seedIndex + (playing ? 0.5 : 0)) / rs.seedTotal) : 0;

  return (
    <div className="bk tl" style={{ gridTemplateColumns: '20% 12px minmax(0, 1fr)' }}>
      <aside className="bk-teacher">
        <div className="bk-avatar">
          <AvatarPanel bus={bus} gesture={gesture} speaking={speaking} config={avatarConfig} photoreal={!!settings?.photoreal_avatar} choice={settings?.providers?.avatar} />
          <div className="tl-tag" aria-label="Your teacher">
            <b>{persona.name}</b>
            <span className={`tl-pen ${pointing && playing ? 'on' : ''}`} aria-hidden>✎</span>
          </div>
          {thinking && <div className="tl-shimmer" role="status">{persona.name} is thinking<i>…</i></div>}
        </div>
        <div className="bk-teacher-info">
          <div className="bk-teacher-name">Teacher ID · {blueprint.subject} · Class {blueprint.grade}</div>
          <div className="bk-seg-title">{blueprint.topic}</div>
          <div className="bk-row wrap">
            <span className="bk-chip">{LANG_LABEL[rs?.lang ?? 'en']}</span>
            {rs?.move && <span className="bk-chip dim">{MOVE_LABEL[rs.move] ?? rs.move}</span>}
            {rs?.offline && <span className="bk-chip dim">Offline pack</span>}
            {rs && rs.fallbacks > 0 && <span className="bk-chip dim">Backup beats: {rs.fallbacks}</span>}
          </div>
          {caption && <div className="bk-caption">{caption}</div>}
        </div>
      </aside>
      <div className="bk-divider" />

      <main className="bk-main">
        {(takeover || mentorCheck || notice || waitingQs > 0) && (
          <div className="bk-banners">
            {takeover && <div className="bk-banner pen">Mentor is writing on the board. Press “Give board back” when done.</div>}
            {mentorCheck && <button className="bk-banner check" onClick={() => setMentorCheck(null)}>Mentor, please check · {mentorCheck} <span>✕</span></button>}
            {waitingQs > 0 && <div className="bk-banner note">{waitingQs} question{waitingQs === 1 ? '' : 's'} waiting · the mentor will take them</div>}
            {notice && <div className="bk-banner note">{notice}</div>}
          </div>
        )}
        <div className="bk-stage-row">
          <div className={`bk-stage ${takeover ? 'pen' : ''}`}>
            <BoardStage engine={engine} className="bk-board" interactive draw={draw} questions={questions} pollTally={stageTally} />
            {called && <div className="tl-callon" role="status"><small>Your turn</small><b>{called.first}</b></div>}
            {praise && <div className="tl-praise" role="status">⭐ {praise}</div>}
            {rs?.think && !poll && <ThinkRing left={rs.think.left} total={rs.think.total} label={rs.think.kind === 'answer' ? 'Answer' : 'Think'} />}
            {quiet && <div className="tl-quiet" role="alert">🤫 Quiet please</div>}
            {status === 'paused' && !takeover && <div className="bk-held">Paused · press Play</div>}
          </div>
          {poll && (
            <aside className="bk-side">
              <div className="bk-poll">
                <div className="bk-row between"><span className="bk-eyebrow dark">Quick check</span>{!poll.closed && <span className={`bk-count ${poll.left <= 5 ? 'low' : ''}`} aria-label="Seconds left">{poll.left}</span>}</div>
                <div className="bk-poll-q">{poll.question.text}</div>
                {(poll.question.options ?? []).map((o, i) => {
                  const n = poll.tally?.counts?.[o] ?? 0; const max = Math.max(1, poll.tally?.responded ?? 0);
                  const right = poll.closed && (poll.tally?.answer ?? poll.question.answer) === o;
                  return (
                    <div key={o} className={`bk-opt ${right ? 'right' : ''}`}>
                      <div className="bk-opt-label"><b>{String.fromCharCode(65 + i)}</b> {o}{right && <em> ✓</em>}</div>
                      {poll.closed && poll.tally && <div className="bk-opt-bar"><i style={{ width: `${(n / max) * 100}%` }} /><span>{n}</span></div>}
                    </div>
                  );
                })}
                {!poll.closed && poll.id && <><div className="bk-dim dark">{poll.tally ? `${poll.tally.responded} of ${poll.tally.total} answered` : 'Answer on your tablets'}</div><button className="bk-btn" onClick={() => void closePoll()}>Show the answer now</button></>}
                {!poll.closed && !poll.id && (
                  <div className="bk-hands-count">
                    <div className="bk-dim dark">Tablets are not connected. Ask for hands up — how many got it right?</div>
                    <div className="bk-row"><button className="bk-btn good" onClick={() => void closePoll(0.85)}>Most</button><button className="bk-btn" onClick={() => void closePoll(0.55)}>About half</button><button className="bk-btn" onClick={() => void closePoll(0.25)}>Only a few</button></div>
                  </div>
                )}
                {poll.closed && poll.accuracy != null && <div className="bk-poll-result">{Math.round(poll.accuracy * 100)}% got it right{poll.tally ? ` · ${poll.tally.responded} answered` : ''}</div>}
                {poll.closed && poll.question.explain && <div className="bk-dim dark">{poll.question.explain}</div>}
              </div>
            </aside>
          )}
        </div>
      </main>

      <footer className="bk-strip">
        <div className="bk-status">
          <div className="tl-progress" aria-label="Lesson progress"><i style={{ width: `${progress * 100}%` }} /></div>
          <span className="bk-stat"><small>Time</small>{clock(elapsed)}</span>
          <span className="bk-stat"><small>Pace</small>{paceLabel(rs?.pace ?? 1)}</span>
          <span className={`bk-stat bk-lost ${lostRatio >= threshold ? 'hot' : ''}`}><small>I’m lost</small><span className="bk-meter"><i style={{ width: `${Math.min(1, lostRatio / Math.max(threshold, 0.01)) * 100}%` }} /></span>{lost.count}</span>
          <span className={`bk-badge ${online ? (isLocalId(sid()) ? 'warn' : 'ok') : 'warn'}`}>{online ? (pending ? `Saving ${pending}…` : 'Connected') : `Offline · class continues${pending ? ` · ${pending} to send` : ''}`}</span>
        </div>
        <div className="bk-controls">
          <div className="bk-group">
            <button className="bk-ctl play" onClick={() => handleCtl(playing ? 'pause' : 'play')}>{playing ? '⏸' : '▶'}<span>{playing ? 'Pause' : 'Play'}</span></button>
            <button className="bk-ctl" onClick={() => handleCtl('repeat')}>↺<span>Repeat</span></button>
            <button className="bk-ctl" onClick={() => handleCtl('skip')}>⏭<span>Skip</span></button>
          </div>
          <div className="bk-group">
            <button className="bk-ctl wide" onClick={() => handleCtl('slower')}>Slower</button>
            <button className="bk-ctl wide" onClick={() => handleCtl('faster')}>Faster</button>
            <button className="bk-ctl wide" onClick={() => handleCtl('another_way')}>Explain another way</button>
            <button className="bk-ctl wide" onClick={() => handleCtl('recap')}>Skip to recap</button>
          </div>
          <div className="bk-group">
            {(['en', 'hi', 'te'] as Lang[]).map((l) => <button key={l} className={`bk-ctl lang ${rs?.lang === l ? 'on' : ''}`} onClick={() => handleCtl('lang', l)}>{l === 'en' ? 'EN' : LANG_LABEL[l]}</button>)}
          </div>
          <div className="bk-group">
            <button className="bk-ctl wide" onClick={() => handleCtl('cold_call')}>Cold call</button>
            <button className={`bk-ctl wide ${quiet ? 'on' : ''}`} onClick={() => handleCtl('quiet')}>Quiet please</button>
            <button className={`bk-ctl wide ${takeover ? 'on' : ''}`} onClick={() => handleCtl(takeover ? 'release' : 'takeover')}>{takeover ? 'Give board back' : '✎ Write on board'}</button>
          </div>
          <div className="bk-group end">
            <button className="bk-ctl danger wide" onClick={() => handleCtl('facilitator_script')}>Stop &amp; show script</button>
            <button className="bk-ctl" onClick={() => setMore((m) => !m)} aria-expanded={more}>⋯<span>More</span></button>
            <button className="bk-ctl danger wide" onClick={() => setConfirmEnd(true)}>End class</button>
          </div>
        </div>
        {more && (
          <div className="bk-more">
            <button className="bk-btn" onClick={() => { setMore(false); setFlagOpen(true); }}>Flag a mistake by the AI</button>
            <button className="bk-btn" onClick={() => void toggleFull()}>{isFull ? 'Leave full screen' : 'Full screen'}</button>
            <div className="bk-tiny">Teacher ID cost so far: ₹{(rs?.cost_inr ?? 0).toFixed(2)} · beats {rs?.beatCount ?? 0}</div>
          </div>
        )}
      </footer>

      {scriptOpen && (
        <div className="tl-script" role="dialog" aria-label="Facilitator script">
          <div className="tl-script-in">
            <div className="bk-row between"><h2>The AI teacher has stopped. Teach from this page.</h2><button className="bk-btn primary big" onClick={() => handleCtl('play')}>Bring the AI teacher back</button></div>
            {script.map((s) => <section key={s.heading}><h3>{s.heading}</h3><ul>{s.lines.map((l, i) => <li key={i}>{l}</li>)}</ul></section>)}
            <div className="bk-row end"><button className="bk-btn" onClick={() => window.print()}>Print</button></div>
          </div>
        </div>
      )}
      {flagOpen && (
        <div className="bk-sheet-back" onClick={() => setFlagOpen(false)}>
          <div className="bk-sheet" onClick={(e) => e.stopPropagation()}>
            <h2>Flag a mistake by the AI</h2>
            <div className="bk-dim dark">What was wrong? This goes to the teachers who check lessons{caption ? ` (on the board: ${caption})` : ''}.</div>
            <textarea className="bk-input" rows={3} value={flagText} onChange={(e) => setFlagText(e.target.value)} autoFocus />
            <div className="bk-row end"><button className="bk-btn big" onClick={() => setFlagOpen(false)}>Cancel</button><button className="bk-btn primary big" disabled={!flagText.trim()} onClick={() => void submitFlag()}>Send to reviewers</button></div>
          </div>
        </div>
      )}
      {confirmEnd && (
        <div className="bk-sheet-back" onClick={() => setConfirmEnd(false)}>
          <div className="bk-sheet" onClick={(e) => e.stopPropagation()}>
            <h2>End this class?</h2>
            <div className="bk-dim dark">The board will stop and today’s summary will be saved.</div>
            <div className="bk-row end"><button className="bk-btn big" onClick={() => setConfirmEnd(false)}>Keep teaching</button><button className="bk-btn danger big" onClick={() => void endClass()}>End class</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
