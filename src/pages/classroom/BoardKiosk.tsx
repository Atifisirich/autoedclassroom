// The classroom app on the smart board: AI teacher (left) + live whiteboard (right) + class strip (bottom).
// A mentor is always in the room and can steer everything from here or from the phone remote.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { BoardStage, LessonPlayer, type PlayerState, type Variant } from '../../board';
import { api, type ClassSession, type PollTally, type RosterStudent, type SchoolSettings, type ScriptRow, type SectionInfo, type SessionMode } from '../../lib/api';
import { useSession } from '../../lib/session';
import { joinClass, type LiveChannel, type LiveMsg, type MentorAction } from '../../live/channel';
import type { BoardCommandInput, Citation, Question, Segment, SpeakHandle } from '../../shared/types';
import { type AvatarGesture } from '../../avatar/Avatar';
import { AvatarStage } from '../../avatar/AvatarStage';
import CameraPanel from '../../camera/CameraPanel';
import { getSTT, ttsFor } from '../../speech';
import { cacheGet, cachePut, cachedLesson, cachedLessons, cacheLessons, isLocalId, syncLessons, useOnline, usePending } from '../../offline/cache';
import { endSession, flagLesson, logEvent, saveCursor, soft, startSession, syncSession } from '../../offline/classLink';
import {
  DEFAULT_LOST_THRESHOLD, KIND_LABEL, LANG_LABEL, MODES, MODE_HELP, MODE_ORDER, clock, decidePace, drillQuestions, findHarder, housePoints, isSessionMode,
  lostDecision, mentorName, nextAllowed, paceAfterPolls, paceLabel, pollKindFor, pollSeconds, precedingStep, prevAllowed, type PaceDecision, type PollKind,
} from './teaching';
import { downloadPack, listPacks, blueprintForPeriod, type PackMeta } from '../../offline/pack';
import { teacherApi, type BlueprintListRow } from '../../live/deps';
import { warmVendorAudio } from '../../speech';
import type { Blueprint, TeacherPersona } from '../../shared/teaching/types';
import TeacherLive from './TeacherLive';
import './BoardKiosk.css';

type Lang = 'en' | 'hi' | 'te';
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const DEFAULT_AVATAR = { name: 'Asha', voice: '', skin: '#c98d62', accent: '#2f6fed' };

// ───────────────────────── setup screen ─────────────────────────
export default function BoardKiosk() {
  const { classroomId = '' } = useParams();
  const [query] = useSearchParams();
  const { grant, settings, me } = useSession();
  const online = useOnline();
  const orgId = grant?.org_id ?? '';

  const [section, setSection] = useState<SectionInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lessons, setLessons] = useState<ScriptRow[] | null>(null);
  const [sync, setSync] = useState<{ done: number; total: number } | null>(null);
  const [active, setActive] = useState<ClassSession | null>(null);
  const [scriptId, setScriptId] = useState<string | null>(query.get('script'));
  const [mode, setMode] = useState<SessionMode>(isSessionMode(query.get('mode')) ? (query.get('mode') as SessionMode) : 'full_teach');
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<{ session: ClassSession; row: ScriptRow; mode: SessionMode; resumeSeg: number | null } | null>(null);
  // Teacher ID mode: the AI teacher plays a Blueprint beat by beat. Script mode (above) is used when no blueprint is chosen.
  const [blueprintId, setBlueprintId] = useState<string | null>(query.get('blueprint'));
  const [bpList, setBpList] = useState<BlueprintListRow[]>([]);
  const [packs, setPacks] = useState<PackMeta[]>([]);
  const [packProgress, setPackProgress] = useState<string | null>(null);
  const [tLive, setTLive] = useState<{ session: ClassSession; blueprint: Blueprint; blueprintId: string; fromPack: boolean; persona: TeacherPersona } | null>(null);

  // 1. which class is this board for? (remembered on the device for days without internet)
  useEffect(() => {
    if (!orgId) return;
    let alive = true;
    (async () => {
      const key = `sections:${orgId}`;
      let list = await soft(() => api.sections(orgId));
      if (list) await cachePut(key, list); else list = (await cacheGet<SectionInfo[]>(key)) ?? null;
      if (!alive) return;
      const s = list?.find((x) => x.classroom_id === classroomId) ?? null;
      if (!s) setError(list ? 'This board is not linked to a class. Open it again from "Class desk".' : 'This board needs the internet once to set itself up. Please connect and reload.');
      setSection(s);
    })();
    return () => { alive = false; };
  }, [orgId, classroomId]);

  // 2. save every checked lesson for this class on the board, so a period never depends on the internet
  useEffect(() => {
    if (!section) return;
    let alive = true;
    (async () => {
      setLessons(await cachedLessons(section.section_id));
      if (online) {
        await soft(() => syncLessons(section.section_id, (done, total) => { if (alive) setSync({ done, total }); }));
        if (!alive) return;
        setSync(null);
        setLessons(await cachedLessons(section.section_id));
        const a = await soft(() => api.activeSession(section.section_id));
        if (alive) setActive(a ?? null);
      }
    })();
    return () => { alive = false; };
  }, [section, online]);

  // 3. Teacher ID: the blueprint for this timetable slot, the list to choose from, and what is saved for offline days
  useEffect(() => {
    if (!section) return;
    let alive = true;
    (async () => {
      const t = teacherApi();
      setPacks(await listPacks().catch(() => []));
      if (!online) return;
      const slot = await soft(async () => t.timetableNow?.(section.section_id) ?? null);
      if (alive && slot?.blueprint_id) setBlueprintId((cur) => cur ?? slot.blueprint_id ?? null);
      const list = await soft(async () => t.blueprintList?.({ grade: section.grade }) ?? []);
      if (alive && list) setBpList(list);
    })();
    return () => { alive = false; };
  }, [section, online]);

  const downloadForOffline = async () => {
    if (!blueprintId) return;
    setBusy(true); setError(null);
    try {
      const warm = settings?.org_id && settings.providers?.tts !== 'browser' ? (text: string, l: string) => warmVendorAudio(text, l, settings.org_id) : undefined;
      const meta = await downloadPack({ blueprintId, get: (id) => teacherApi().blueprintGet(id), warm, onProgress: (p) => setPackProgress(p.phase === 'done' ? null : `${p.phase === 'audio' ? 'Saving voice' : 'Saving lesson'} ${p.done}/${p.total}`) });
      setPacks(await listPacks());
      setPackProgress(null);
      setError(meta.prebuilt < meta.seeds ? `Saved, but ${meta.seeds - meta.prebuilt} step(s) have no ready-made backup. They need internet.` : null);
    } catch (e: any) { setPackProgress(null); setError(String(e?.message ?? e)); }
    finally { setBusy(false); }
  };
  const beginTeacher = async (resume: ClassSession | null) => {
    if (!section || !grant || !blueprintId) return;
    setBusy(true); setError(null);
    try {
      const { blueprint, fromPack } = await blueprintForPeriod(blueprintId, (id) => teacherApi().blueprintGet(id), navigator.onLine !== false);
      const slot = navigator.onLine !== false ? await soft(async () => teacherApi().timetableNow?.(section.section_id) ?? null) : null;
      const persona: TeacherPersona = slot?.persona ?? { name: settings?.avatar?.name ? `${settings.avatar.name} Ma'am` : "Meera Ma'am", voice: settings?.avatar?.voice || undefined, languages: ['en', 'hi', 'te'], style: 'warm', paceWpm: 130, honorific: "Ma'am" };
      const session = resume ?? await startSession({ classroomId, sectionId: section.section_id, orgId, branchId: section.branch_id, scriptId: null, mode, lang: 'en', mentorUserId: me?.user_id ?? '', subject: blueprint.subject });
      try { await document.documentElement.requestFullscreen?.(); } catch { /* the mentor can use the full-screen button */ }
      setTLive({ session, blueprint, blueprintId, fromPack, persona });
    } catch (e: any) {
      setError(navigator.onLine === false ? 'This lesson is not saved on the board yet and there is no internet. Download it while connected.' : String(e?.message ?? e));
    } finally { setBusy(false); }
  };

  const loadRow = async (id: string): Promise<ScriptRow> => {
    let row = await cachedLesson(id);
    if (!row) { row = await api.script(id); if (section && row.status === 'checked') await cacheLessons(section.section_id, [row]); }
    if (row.status !== 'checked') throw new Error('This lesson has not been checked by a teacher yet, so it cannot be taught.');
    return row;
  };
  const begin = async (resume: ClassSession | null) => {
    if (!section || !grant) return;
    setBusy(true); setError(null);
    try {
      const id = resume ? resume.script_id : scriptId;
      if (!id) throw new Error('Please choose a lesson first.');
      const row = await loadRow(id);
      const session = resume ?? await startSession({ classroomId, sectionId: section.section_id, orgId, branchId: section.branch_id, scriptId: id, mode, lang: 'en', mentorUserId: me?.user_id ?? '', subject: row.subject });
      try { await document.documentElement.requestFullscreen?.(); } catch { /* the mentor can use the full-screen button */ }
      setLive({ session, row, mode: resume ? resume.mode : mode, resumeSeg: resume ? resume.cursor?.seg ?? 0 : null });
    } catch (e: any) {
      setError(navigator.onLine === false ? 'This lesson is not saved on the board yet and there is no internet. Choose a saved lesson.' : String(e?.message ?? e));
    } finally { setBusy(false); }
  };
  const endOld = async () => {
    if (!active) return;
    setBusy(true); await endSession(active.id); setActive(null); setBusy(false);
  };

  if (tLive && section) {
    return <TeacherLive key={tLive.session.id} section={section} session={tLive.session} blueprint={tLive.blueprint} blueprintId={tLive.blueprintId} fromPack={tLive.fromPack}
      settings={settings} persona={tLive.persona} mentor={mentorName(me?.email)} onExit={() => { setTLive(null); setActive(null); }} />;
  }
  if (live && section) {
    return <LiveClass key={live.session.id} section={section} session={live.session} row={live.row} mode={live.mode} resumeSeg={live.resumeSeg}
      settings={settings} mentor={mentorName(me?.email)} onExit={() => { setLive(null); setActive(null); }} />;
  }

  const chosen = lessons?.find((l) => l.id === scriptId) ?? null;
  const activeTitle = active ? (!active.script_id ? 'Teacher ID class' : (lessons?.find((l) => l.id === active.script_id)?.title ?? 'a lesson')) : '';
  return (
    <div className="bk-setup">
      <div className="bk-setup-card">
        <div className="bk-setup-head">
          <div>
            <div className="bk-eyebrow">AutoEd Classroom</div>
            <h1>{section ? section.label : 'Getting the board ready…'}</h1>
            {section && <div className="bk-dim">{section.board} · Grade {section.grade}{section.room ? ` · Room ${section.room}` : ''}</div>}
          </div>
          <div className="bk-setup-badges">
            <span className={`bk-badge ${online ? 'ok' : 'warn'}`}>{online ? 'Internet connected' : 'No internet — teaching from saved lessons'}</span>
            {lessons && <span className="bk-badge">{sync ? `Saving lessons on this board… ${sync.done}/${sync.total}` : `${lessons.length} lesson${lessons.length === 1 ? '' : 's'} saved on this board`}</span>}
          </div>
        </div>
        {error && <div className="bk-alert" role="alert">{error}</div>}

        {active && (
          <div className="bk-resume">
            <div><b>A class is already running</b><div className="bk-dim">{activeTitle} · started {new Date(active.started_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div></div>
            <div className="bk-row">
              <button className="bk-btn primary big" disabled={busy || (!active.script_id && !blueprintId)} onClick={() => void (active.script_id ? begin(active) : beginTeacher(active))}>Carry on from where we stopped</button>
              <button className="bk-btn big" disabled={busy} onClick={() => void endOld()}>End it and start a new class</button>
            </div>
          </div>
        )}

        {section && !active && (
          <>
            <h2>1. Choose a checked lesson</h2>
            {!lessons ? <div className="bk-dim">Looking for lessons…</div> : lessons.length === 0 && !chosen ? (
              <div className="bk-dim">{online ? 'No checked lessons for this class yet. Lessons appear here after a teacher has checked them in the Lesson Studio.' : 'No lessons are saved on this board yet. Connect to the internet once and they will be saved automatically.'}</div>
            ) : (
              <div className="bk-lessons">
                {lessons.map((l) => (
                  <button key={l.id} className={`bk-lesson ${l.id === scriptId ? 'on' : ''}`} onClick={() => setScriptId(l.id)}>
                    <span className="bk-lesson-sub">{l.subject}</span>
                    <span className="bk-lesson-title">{l.title}</span>
                    <span className="bk-dim">{l.script.segments.length} parts · checked</span>
                  </button>
                ))}
              </div>
            )}
            {scriptId && lessons && !chosen && <div className="bk-dim">Lesson chosen from the class desk. It will be loaded when you start.</div>}
            {(blueprintId || bpList.length > 0 || packs.length > 0) && (
              <div className="bk-teacher-id">
                <h2>Teacher ID: let the AI teacher run the lesson</h2>
                <div className="bk-dim">The AI teacher plans each step from how the class is doing. Leave it off to play a fixed lesson.</div>
                <div className="bk-row wrap">
                  <select className="bk-input" aria-label="Teacher ID lesson plan" value={blueprintId ?? ''} onChange={(e) => setBlueprintId(e.target.value || null)}>
                    <option value="">No: use a fixed lesson</option>
                    {[...bpList, ...packs.filter((p) => !bpList.some((b) => b.id === p.blueprintId)).map((p) => ({ id: p.blueprintId, title: p.topic } as BlueprintListRow))]
                      .concat(blueprintId && !bpList.some((b) => b.id === blueprintId) && !packs.some((p) => p.blueprintId === blueprintId) ? [{ id: blueprintId, title: 'Chosen lesson plan' } as BlueprintListRow] : [])
                      .map((b) => <option key={b.id} value={b.id}>{b.title ?? b.topic ?? b.id}{packs.some((p) => p.blueprintId === b.id) ? ' · saved offline' : ''}</option>)}
                  </select>
                  {blueprintId && online && <button className="bk-btn" disabled={busy} onClick={() => void downloadForOffline()}>{packProgress ?? (packs.some((p) => p.blueprintId === blueprintId) ? 'Refresh offline copy' : 'Save for offline')}</button>}
                  {blueprintId && <button className="bk-btn primary big" disabled={busy} onClick={() => void beginTeacher(null)}>{busy ? 'Starting…' : 'Start with Teacher ID'}</button>}
                </div>
              </div>
            )}
            <h2>2. How will we use the AI teacher today?</h2>
            <div className="bk-modes">
              {MODE_ORDER.map((m) => (
                <button key={m} className={`bk-mode ${m === mode ? 'on' : ''}`} onClick={() => setMode(m)}><b>{MODES[m].label}</b><span>{MODE_HELP[m]}</span></button>
              ))}
            </div>
            <div className="bk-row between">
              <Link className="bk-link" to="/class">← Back to class desk</Link>
              <button className="bk-btn primary huge" disabled={busy || !scriptId} onClick={() => void begin(null)}>{busy ? 'Starting…' : 'Start class'}</button>
            </div>
          </>
        )}
        {!section && !error && <div className="bk-dim">One moment…</div>}
      </div>
    </div>
  );
}

// ───────────────────────── live class ─────────────────────────
interface PollView {
  id: string | null;            // null: no tablets / no internet → the mentor counts hands
  kind: PollKind;
  question: Question;
  segIdx: number;
  total: number; left: number;  // seconds
  tally: PollTally | null;
  closed: boolean;
  accuracy: number | null;
  decision: PaceDecision | null;
  drill: boolean;
}
interface Stats { polls: number; accSum: number; accN: number; lostSignals: number; slowDowns: number; doubts: number; flags: number }
function createBus() {
  const fns = new Set<(v: number) => void>();
  return { emit: (v: number) => fns.forEach((f) => f(v)), on: (f: (v: number) => void) => { fns.add(f); return () => { fns.delete(f); }; } };
}
type Bus = ReturnType<typeof createBus>;

const AvatarPanel = memo(function AvatarPanel({ bus, gesture, speaking, config, photoreal, choice }: { bus: Bus; gesture: AvatarGesture; speaking: boolean; config: { name: string; skin: string; accent: string }; photoreal?: boolean; choice?: string | null }) {
  const [mouth, setMouth] = useState(0);
  useEffect(() => bus.on(setMouth), [bus]);
  return <AvatarStage mouth={mouth} gesture={gesture} speaking={speaking} config={config} photorealAddon={photoreal} providerChoice={choice} />;
});

function LiveClass(props: { section: SectionInfo; session: ClassSession; row: ScriptRow; mode: SessionMode; resumeSeg: number | null; settings: SchoolSettings | null; mentor: string; onExit: () => void }) {
  const { section, session, row, mode, settings, mentor } = props;
  const script = row.script;
  const rules = MODES[mode];
  const manual = !rules.autoAdvance && !rules.drill;
  const online = useOnline();
  const pending = usePending();
  const avatarConfig = settings?.avatar ?? DEFAULT_AVATAR;
  const tts = useMemo(() => ttsFor(settings), []); // eslint-disable-line react-hooks/exhaustive-deps
  const stt = useMemo(() => getSTT(), []);
  const bus = useMemo(createBus, []);

  const [player, setPlayer] = useState<LessonPlayer | null>(null);
  const [ps, setPs] = useState<PlayerState | null>(null);
  const [poll, setPollState] = useState<PollView | null>(null);
  const [lost, setLost] = useState({ count: 0, total: section.n_students });
  const [hands, setHands] = useState<{ student_id: string; name?: string }[]>([]);
  const [lang, setLangState] = useState<Lang>('en');
  const [gesture, setGesture] = useState<AvatarGesture>('idle');
  const [agentSpeaking, setAgentSpeaking] = useState(false);
  const [caption, setCaption] = useState('');
  const [citations, setCitations] = useState<Citation[]>([]);
  const [mentorCheck, setMentorCheck] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [called, setCalled] = useState<string | null>(null);
  const [takeover, setTakeoverState] = useState(false);
  const [held, setHeld] = useState(false);            // manual modes: waiting for the mentor before the next step
  const [finished, setFinished] = useState(false);
  const [doubtOpen, setDoubtOpen] = useState(false);
  const [doubtText, setDoubtText] = useState('');
  const [listening, setListening] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagText, setFlagText] = useState('');
  const [more, setMore] = useState(false);
  const [demo, setDemo] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [summary, setSummary] = useState<{ server: Record<string, any> | null; stats: Stats; savedElsewhere: boolean } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [houses, setHouses] = useState<Record<string, number>>({});
  const [drillIdx, setDrillIdx] = useState(-1);
  const [split, setSplit] = useState(() => { const v = Number(localStorage.getItem('classroom.board.split')); return v >= 14 && v <= 30 ? v : 20; });
  const [isFull, setIsFull] = useState(() => !!document.fullscreenElement);

  const playerRef = useRef<LessonPlayer | null>(null);
  const chRef = useRef<LiveChannel | null>(null);
  const sidRef = useRef(session.id);
  const pollRef = useRef<PollView | null>(null);
  const langRef = useRef<Lang>('en');
  const takeoverRef = useRef(false);
  const endedRef = useRef(false);
  const agentRef = useRef<SpeakHandle | null>(null);
  const detourRef = useRef<{ seg: number; returnTo: number; restorePace: number | null } | null>(null);
  const allowedRef = useRef<number | null>(null);
  const heldRef = useRef(false);
  const heldStartRef = useRef<number | null>(null);   // a step that was held before it began (co-teach / lab)
  const shownRef = useRef(new Set<number>());
  const accRef = useRef<(number | null)[]>([]);
  const lostAtRef = useRef<number | null>(null);
  const lostBusyRef = useRef(false);
  const closingRef = useRef(false);
  const statsRef = useRef<Stats>({ polls: 0, accSum: 0, accN: 0, lostSignals: 0, slowDowns: 0, doubts: 0, flags: 0 });
  const rosterRef = useRef<RosterStudent[]>([]);
  const remoteBackRef = useRef<number | null>(null);
  const drillRef = useRef({ list: drillQuestions(script), i: -1 });
  const sttStopRef = useRef<(() => void) | null>(null);
  const gestureTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setPoll = (p: PollView | null) => { pollRef.current = p; setPollState(p); };
  const patchPoll = (patch: Partial<PollView>) => { if (pollRef.current) setPoll({ ...pollRef.current, ...patch }); };
  const setHold = (v: boolean) => { heldRef.current = v; setHeld(v); };
  const send = (msg: LiveMsg) => chRef.current?.send(msg);
  const sid = () => sidRef.current;
  const canReachServer = () => navigator.onLine !== false && !isLocalId(sidRef.current);
  const flashGesture = (g: AvatarGesture, ms: number) => {
    setGesture(g);
    if (gestureTimer.current) clearTimeout(gestureTimer.current);
    gestureTimer.current = setTimeout(() => setGesture('idle'), ms);
  };
  const toast = (text: string, ms = 6000) => { setNotice(text); setTimeout(() => setNotice((n) => (n === text ? null : n)), ms); };

  // ── the teacher's own short lines (praise, reassurance, doubt answers)
  const agentSay = (text: string, l: Lang = 'en'): Promise<void> => new Promise((resolve) => {
    if (endedRef.current || !text.trim()) { resolve(); return; }
    agentRef.current?.cancel();
    setCaption(text); setAgentSpeaking(true);
    let settled = false;
    const finish = () => {
      if (settled) return; settled = true; clearTimeout(guard);
      if (agentRef.current === handle) { agentRef.current = null; setAgentSpeaking(false); bus.emit(0); }
      resolve();
    };
    const handle = tts.speak(text, { lang: l, rate: 1, onMouth: bus.emit });
    agentRef.current = handle;
    const guard = setTimeout(() => { handle.cancel(); finish(); }, 6000 + text.split(/\s+/).length * 700); // never let a voice problem hold the class
    void handle.done.then(finish, finish);
  });
  const pauseForAgent = (): boolean => {
    const p = playerRef.current; if (!p) return false;
    const was = p.state.playing && !p.state.waiting;
    if (was) p.pause();
    return was;
  };

  // ── moving around the lesson
  const go = (index: number, variant?: Variant) => {
    const p = playerRef.current; if (!p) return;
    if (index < 0 || index >= script.segments.length) return;
    allowedRef.current = index; heldStartRef.current = null; setHold(false); setFinished(false);
    p.goto(index, variant);
    if (!p.state.playing) p.play();
  };
  const abortPoll = async () => {
    const cur = pollRef.current; if (!cur) return;
    setPoll(null); closingRef.current = false;
    if (cur.id && !cur.closed) {
      const t = await soft(() => api.pollResults(cur.id!, true));
      send({ t: 'poll_close', poll_id: cur.id, answer: t?.answer ?? null, counts: t?.counts ?? {} });
    }
  };
  const sendCursor = (s: PlayerState) => {
    send({ t: 'cursor', session: sid(), script: row.id, segId: s.segId, cursor: { seg: s.seg, variant: s.variant, word: s.word, playing: s.playing, pace: s.pace, lang: langRef.current } });
  };
  const sendStatus = (status: 'live' | 'paused' | 'ended') => {
    send({ t: 'status', status, session: sid() });
    if (status !== 'ended') void saveCursor(sid(), { status });
  };

  // ── quick checks (polls) and what the teacher does with the result
  const openPoll = async (question: Question, kind: PollKind, segIdx: number, drill: boolean) => {
    closingRef.current = false;
    const seconds = pollSeconds(question);
    setPoll({ id: null, kind, question, segIdx, total: seconds, left: seconds, tally: null, closed: false, accuracy: null, decision: null, drill });
    statsRef.current.polls++;
    if (!canReachServer()) return;
    const res = await soft(() => api.pollOpen(sid(), question.id, kind));
    const cur = pollRef.current;
    if (!res || !cur || cur.question.id !== question.id || cur.closed) return;
    setPoll({ ...cur, id: res.poll_id });
    send({ t: 'poll', poll_id: res.poll_id, kind: res.kind, question: res.question }); // the server's copy carries no answer key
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
    const p = playerRef.current;

    if (cur.drill) {
      setPoll({ ...cur, tally, closed: true, accuracy, decision: null });
      setHouses((h) => housePoints(rosterRef.current, tally?.waiting ? tally.waiting.map((w) => w.id) : null, h));
      void logEvent(sid(), 'agent', 'drill.result', { question: cur.question.id, accuracy, responded: tally?.responded ?? null });
      if (accuracy != null && accuracy >= 0.7) flashGesture('nod', 2500);
      return;
    }

    const decision = decidePace({ accuracy, kind: cur.kind });
    setPoll({ ...cur, tally, closed: true, accuracy, decision });
    accRef.current.push(accuracy);
    let pace = p?.state.pace ?? 1;
    void logEvent(sid(), 'agent', 'pace.decision', { reason: 'poll', poll_id: cur.id, question: cur.question.id, kind: cur.kind, accuracy, responded: tally?.responded ?? null, total: tally?.total ?? null, counted_by: handsAccuracy != null ? 'mentor_hands' : 'tablets', action: decision.action, pace });
    if (decision.flag) {
      statsRef.current.flags++;
      void logEvent(sid(), 'agent', 'reteach.flag', { question: cur.question.id, segment: script.segments[cur.segIdx]?.id, accuracy });
      setMentorCheck('Many students missed this question. Please check in with the class.');
    }
    if (decision.action === 'continue' && accuracy != null) flashGesture('nod', 2500);
    await Promise.all([agentSay(decision.say), sleep(5000)]);
    if (endedRef.current || pollRef.current?.question.id !== cur.question.id) return; // the mentor moved on meanwhile
    setPoll(null); closingRef.current = false;
    if (!p) return;

    const stepIdx = decision.action === 'continue' ? -1 : precedingStep(script.segments, cur.segIdx);
    if (stepIdx < 0) {
      if (decision.action === 'revise_prereq') {   // nothing earlier to replay: teach what comes next slowly
        pace = Math.min(pace, decision.pace ?? 0.8); p.setPace(pace);
        void logEvent(sid(), 'agent', 'pace.decision', { reason: 'weak_prior_knowledge', action: 'slower', pace });
      }
      const faster = paceAfterPolls(accRef.current, pace);
      if (faster !== pace) { pace = faster; p.setPace(pace); void logEvent(sid(), 'agent', 'pace.decision', { reason: 'two_strong_checks', action: 'faster', pace }); }
      p.continue();
      return;
    }
    const step = script.segments[stepIdx];
    let restorePace: number | null = null;
    let variant: Variant = step.alt?.length ? 'alt0' : 'main';
    if (decision.action === 'revise_prereq') { restorePace = pace; p.setPace(decision.pace ?? 0.8); variant = 'main'; }
    detourRef.current = { seg: stepIdx, returnTo: cur.segIdx + 1, restorePace };
    go(stepIdx, variant);
  };

  const onQuestion = (segment: Segment, questionId: string) => {
    const p = playerRef.current; if (!p) return;
    const q = script.questions[questionId];
    if (!q) { p.continue(); return; }
    void openPoll(q, pollKindFor(segment.kind), p.state.seg, false);
  };

  // ── practice drill
  const nextDrill = () => {
    const p = playerRef.current; if (!p) return;
    const d = drillRef.current;
    void abortPoll();
    d.i++; setDrillIdx(d.i);
    if (d.i >= d.list.length) { setFinished(true); return; }
    const q = d.list[d.i];
    const cmds: BoardCommandInput[] = [
      { type: 'page.new', title: `Question ${d.i + 1} of ${d.list.length}` },
      { type: 'text.write', content: q.text, at: [110, 150], style: 'print', size: 54, width: 1380, speed: 3 },
      ...(q.options ?? []).map((o, k): BoardCommandInput => ({ type: 'text.write', content: `${String.fromCharCode(65 + k)}.  ${o}`, at: [150, 380 + k * 100], style: 'print', size: 46, colour: 'blue', width: 1300, speed: 3 })),
    ];
    for (const cmd of cmds) { try { p.engine.apply(cmd); send({ t: 'cmd', cmd }); } catch { /* a bad command must not stop the drill */ } }
    void openPoll(q, 'check', 0, true);
  };

  // ── "I'm lost" + hands
  const refreshState = async () => {
    if (!canReachServer() || endedRef.current) return;
    const st = await soft(() => api.sessionState(sid()));
    if (!st) return;
    setLost(st.lost); setHands(st.hands ?? []);
    const p = playerRef.current; if (!p || lostBusyRef.current || takeoverRef.current) return;
    const d = lostDecision({ count: st.lost.count, total: st.lost.total, threshold: settings?.lost_threshold ?? DEFAULT_LOST_THRESHOLD, pace: p.state.pace, now: Date.now(), lastAt: lostAtRef.current });
    if (!d.trigger) return;
    lostBusyRef.current = true; lostAtRef.current = Date.now();
    statsRef.current.slowDowns++; statsRef.current.lostSignals = Math.max(statsRef.current.lostSignals, st.lost.count);
    const seg = script.segments[p.state.seg];
    const reExplain = seg?.kind === 'step' && !pollRef.current && !rules.drill;
    void logEvent(sid(), 'agent', 'pace.decision', { reason: 'lost', lost: st.lost.count, total: st.lost.total, ratio: d.ratio, action: reExplain ? 'slower_and_simpler' : 'slower', pace: d.pace, segment: seg?.id });
    p.setPace(d.pace);
    const was = pauseForAgent();
    await agentSay('That is all right. Let me slow down and explain this once more.');
    if (!endedRef.current && !takeoverRef.current) {
      if (reExplain) { allowedRef.current = p.state.seg; p.simpler(); if (!p.state.playing) p.play(); }
      else if (was) p.play();
    }
    lostBusyRef.current = false;
  };
  const stateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshSoon = () => { if (stateTimer.current) clearTimeout(stateTimer.current); stateTimer.current = setTimeout(() => void refreshState(), 350); };

  // ── cold call
  const coldCall = async () => {
    let name: string | null = null;
    if (canReachServer()) name = (await soft(() => api.coldCall(sid())))?.name ?? null;
    if (!name && rosterRef.current.length) name = rosterRef.current[Math.floor(Math.random() * rosterRef.current.length)].name;
    if (!name) { toast('The class list is not available right now.'); return; }
    const first = name.split(' ')[0];
    pauseForAgent();
    setCalled(name); send({ t: 'call', name });
    void logEvent(sid(), 'agent', 'cold_call', {});
    await agentSay(`${first}, what do you think?`);
    setHold(true); // wait for the answer; the mentor presses Play to carry on
  };

  // ── doubts
  const applyAdHoc = (cmds: BoardCommandInput[]) => {
    const p = playerRef.current; if (!p) return;
    for (const cmd of cmds) { try { p.engine.apply(cmd); send({ t: 'cmd', cmd }); } catch { /* skip a command the board cannot draw */ } }
  };
  const askDoubt = async (raw: string) => {
    const question = raw.trim();
    const p = playerRef.current;
    if (!question || !p || thinking) return;
    setDoubtOpen(false); setDoubtText(''); setThinking(true); setCitations([]);
    const was = pauseForAgent();
    setGesture('think'); setCaption(`“${question}”`);
    statsRef.current.doubts++;
    const ans = canReachServer() ? await soft(() => api.doubt({ session_id: sid(), question, lang: langRef.current })) : null;
    setGesture('idle');
    if (!ans) {
      setMentorCheck(`Doubt for the mentor: “${question}”`);
      void logEvent(sid(), 'agent', 'doubt.unanswered', { question, offline: !canReachServer() });
      await agentSay('Good question. I cannot look that up just now, so your mentor will help us with it.');
    } else {
      setCitations(ans.citations ?? []);
      const cmds = ans.boardCommands ?? [];
      const backTo = cmds.length ? p.engine.getState().page : null;
      if (cmds.length) { applyAdHoc([{ type: 'page.new', title: 'Doubt' }, ...cmds]); setGesture('point'); }
      send({ t: 'say', text: ans.answer, lang: langRef.current });
      await agentSay(ans.answer, langRef.current);
      setGesture('idle');
      if (ans.flagged) {
        setMentorCheck(`Please check this answer: “${question}”`);
        await agentSay('I will confirm this with your teacher to be sure.');
      }
      if (backTo != null) { await sleep(2500); applyAdHoc([{ type: 'page.goto', page: backTo }]); }
    }
    setThinking(false);
    if (was && !endedRef.current && !takeoverRef.current) p.play();
  };
  const startListening = () => {
    if (!stt.available()) return;
    setListening(true);
    const h = stt.listen({ lang: langRef.current, onPartial: setDoubtText });
    sttStopRef.current = h.stop;
    void h.result.then((text) => { setListening(false); sttStopRef.current = null; if (text) { setDoubtText(text); void handlers.current.askDoubt(text); } });
  };
  const onRemoteSay = async (text: string, l: string) => {
    const p = playerRef.current; if (!p) return;
    const was = pauseForAgent();
    setGesture(remoteBackRef.current != null ? 'point' : 'idle');
    await agentSay(text, (['en', 'hi', 'te'] as string[]).includes(l) ? (l as Lang) : 'en');
    setGesture('idle');
    if (remoteBackRef.current != null) { const back = remoteBackRef.current; remoteBackRef.current = null; await sleep(2500); try { p.engine.apply({ type: 'page.goto', page: back }); } catch { /* ignore */ } }
    if (was && !endedRef.current && !takeoverRef.current) p.play();
  };

  // ── end of class
  const endClass = async (endedByRemote = false) => {
    if (endedRef.current) return;
    endedRef.current = true;
    setConfirmEnd(false);
    const p = playerRef.current;
    p?.pause(); agentRef.current?.cancel(); sttStopRef.current?.();
    await abortPoll();
    if (!endedByRemote) send({ t: 'status', status: 'ended', session: sid() });
    const server = endedByRemote ? null : await endSession(sid()); // the mentor's phone has already saved it
    setSummary({ server: server ?? null, stats: { ...statsRef.current }, savedElsewhere: endedByRemote });
    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* ignore */ }
  };

  // ── everything the mentor can ask for (buttons here, or the phone remote)
  const handleCtl = (action: MentorAction, value?: any) => {
    const p = playerRef.current;
    if (!p || endedRef.current) return;
    const kinds = rules.kinds;
    const cur = p.state.seg;
    switch (action) {
      case 'play':
        if (rules.drill) { if (!pollRef.current || pollRef.current.closed) nextDrill(); return; }
        if (takeoverRef.current) setTakeover(false);
        if (heldStartRef.current === cur) {   // the step was held before a word was spoken: it starts now
          shownRef.current.add(cur); setCaption(''); setCitations([]);
          void logEvent(sid(), 'agent', 'segment.start', { segment: p.state.segId, kind: script.segments[cur]?.kind, variant: p.state.variant });
        }
        heldStartRef.current = null;
        setHold(false); setCalled(null); agentRef.current?.cancel();
        if (allowedRef.current == null) allowedRef.current = cur;
        p.play(); sendStatus('live');
        break;
      case 'pause': agentRef.current?.cancel(); p.pause(); sendStatus('paused'); break;
      case 'repeat': void abortPoll(); allowedRef.current = cur; setHold(false); p.repeat(); if (!p.state.playing) p.play(); break;
      case 'skip': {
        if (rules.drill) { nextDrill(); return; }
        void abortPoll(); detourRef.current = null;
        const n = nextAllowed(script.segments, cur + 1, kinds);
        if (n < 0) { p.pause(); setFinished(true); } else go(n);
        break;
      }
      case 'back': { void abortPoll(); detourRef.current = null; const n = prevAllowed(script.segments, cur - 1, kinds); if (n >= 0) go(n); break; }
      case 'simpler': void abortPoll(); allowedRef.current = cur; setHold(false); p.simpler(); if (!p.state.playing) p.play(); void logEvent(sid(), 'mentor', 'explain.simpler', { segment: p.state.segId }); break;
      case 'harder': {
        const h = findHarder(script, shownRef.current, cur);
        if (h >= 0) { void abortPoll(); go(h); void logEvent(sid(), 'mentor', 'explain.harder', { segment: script.segments[h].id }); }
        else { const was = pauseForAgent(); void agentSay('There is no harder example saved in this lesson. Your mentor can give us one on the board.').then(() => { if (was && !endedRef.current) p.play(); }); }
        break;
      }
      case 'lang': {
        const l: Lang = value === 'hi' || value === 'te' ? value : 'en';
        langRef.current = l; setLangState(l);
        allowedRef.current = cur; setHold(false);
        p.explainIn(l); if (!p.state.playing) p.play();
        void saveCursor(sid(), { cursor: { lang: l } });
        break;
      }
      case 'goto': { const n = Number(value); if (Number.isInteger(n)) { void abortPoll(); detourRef.current = null; go(n); } break; }
      case 'takeover': setTakeover(true); break;
      case 'release': setTakeover(false); break;
      case 'poll_close': void closePoll(); break;
      case 'cold_call': void coldCall(); break;
      case 'end': void endClass(); break;
    }
  };
  const setTakeover = (on: boolean) => {
    takeoverRef.current = on; setTakeoverState(on);
    const p = playerRef.current;
    if (on) { agentRef.current?.cancel(); p?.pause(); sendStatus('paused'); setHold(true); }
    void logEvent(sid(), 'mentor', on ? 'board.takeover' : 'board.release', {});
  };

  const onMsg = (msg: LiveMsg) => {
    switch (msg.t) {
      case 'ctl': handleCtl(msg.action, msg.value); break;
      case 'answered': if (pollRef.current?.id === msg.poll_id) void refreshTally(); break;
      case 'lost': statsRef.current.lostSignals++; refreshSoon(); break;
      case 'hand': refreshSoon(); break;
      case 'cmd': {
        const p = playerRef.current; if (!p) break;
        if (msg.cmd.type === 'page.new' && remoteBackRef.current == null) remoteBackRef.current = p.engine.getState().page;
        try { p.engine.apply(msg.cmd); } catch { /* ignore a command this board cannot draw */ }
        break;
      }
      case 'say': void onRemoteSay(msg.text, msg.lang); break;
      case 'status': if (msg.status === 'ended' && msg.session === sid()) void endClass(true); break; // ended from the mentor's phone
      default: break;
    }
  };

  // Latest versions of the handlers, for subscriptions created once.
  const handlers = useRef({ onMsg, onQuestion, askDoubt, refreshState, refreshTally, closePoll, handleCtl });
  handlers.current = { onMsg, onQuestion, askDoubt, refreshState, refreshTally, closePoll, handleCtl };

  // ── create the lesson player and join the class channel
  useEffect(() => {
    endedRef.current = false;
    const p = new LessonPlayer(script, { tts, pace: 1 });
    playerRef.current = p; setPlayer(p); setPs(p.state);
    const ch = joinClass(section.section_id, (m) => handlers.current.onMsg(m));
    chRef.current = ch;
    let lastKey = '', lastSeg = -1;
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    const offs = [
      p.on('state', (s) => {
        setPs({ ...s });
        const key = `${s.seg}|${s.variant}|${s.playing}`;
        if (key !== lastKey) { lastKey = key; sendCursor(s); }
        if (s.seg !== lastSeg) {
          lastSeg = s.seg;
          if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; const now = p.state; void saveCursor(sidRef.current, { cursor: { seg: now.seg, variant: now.variant, pace: now.pace, lang: langRef.current } }); }, 2500);
        }
      }),
      p.on('segment-start', (seg, s) => {
        const explicit = allowedRef.current === s.seg;
        if (explicit) allowedRef.current = null;
        const detour = detourRef.current?.seg === s.seg;
        if (!explicit && !detour) {
          if (rules.kinds && !rules.kinds.includes(seg.kind)) {            // revision: skip parts that are not recap / worked / checks
            const n = nextAllowed(script.segments, s.seg + 1, rules.kinds);
            setTimeout(() => { if (playerRef.current !== p || endedRef.current) return; if (n < 0) { p.pause(); setFinished(true); } else go(n); }, 0);
            return;
          }
          if (manual || rules.drill) {                                       // co-teach / lab: nothing moves until the mentor says so
            p.pause(); setTimeout(() => { if (playerRef.current === p && heldRef.current) p.pause(); }, 0);
            setHold(true); heldStartRef.current = s.seg;
            return;
          }
        }
        shownRef.current.add(s.seg);
        setCaption(''); setCitations([]); setCalled(null);
        void logEvent(sidRef.current, 'agent', 'segment.start', { segment: seg.id, kind: seg.kind, variant: s.variant });
      }),
      p.on('segment-end', (_seg, s) => {
        const d = detourRef.current;
        if (d && d.seg === s.seg) {
          setTimeout(() => {
            if (playerRef.current !== p || endedRef.current || detourRef.current !== d) return;
            detourRef.current = null;
            if (d.restorePace != null) p.setPace(d.restorePace);
            if (d.returnTo >= script.segments.length) { p.pause(); setFinished(true); return; }
            if (manual) { p.goto(d.returnTo); p.pause(); setHold(true); } else go(d.returnTo);
          }, 50);
        }
      }),
      p.on('question', ({ segment, questionId }) => handlers.current.onQuestion(segment, questionId)),
      p.on('mouth', (open) => bus.emit(open)),
      p.on('finished', () => { if (!detourRef.current) setFinished(true); }),
    ];
    const beat = setInterval(() => { if (p.state.playing) sendCursor(p.state); }, 2000);
    const statePoll = setInterval(() => void handlers.current.refreshState(), 8000);
    const tallyPoll = setInterval(() => void handlers.current.refreshTally(), 3000);

    // start (the mentor has just pressed "Start class", so the browser allows sound)
    const kickoff = setTimeout(() => {
      void logEvent(sidRef.current, 'system', 'board.open', { mode, resumed: props.resumeSeg != null, offline: navigator.onLine === false });
      send({ t: 'status', status: 'live', session: sidRef.current });
      if (rules.drill) { handlers.current.handleCtl('play'); return; }
      const first = nextAllowed(script.segments, props.resumeSeg ?? 0, rules.kinds);
      if (first < 0) { setFinished(true); return; }
      if (mode === 'co_teach') { allowedRef.current = null; p.goto(first); p.pause(); setHold(true); return; }
      go(first);
    }, 700);

    return () => {
      clearTimeout(kickoff); clearInterval(beat); clearInterval(statePoll); clearInterval(tallyPoll);
      if (saveTimer) clearTimeout(saveTimer);
      offs.forEach((off) => off());
      agentRef.current?.cancel(); agentRef.current = null;
      sttStopRef.current?.();
      p.dispose(); ch.close();
      if (playerRef.current === p) playerRef.current = null;
      if (chRef.current === ch) chRef.current = null;
    };
    // one player per class: this component is keyed by the class session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // class list (for house points and choosing a student when offline)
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
  const pollOpenKey = poll && !poll.closed ? poll.question.id : null;
  useEffect(() => {
    if (!pollOpenKey) return;
    const t = setInterval(() => {
      const cur = pollRef.current;
      if (!cur || cur.closed) return;
      if (cur.left <= 1) { patchPoll({ left: 0 }); if (cur.id) void handlers.current.closePoll(); } // with no tablets the mentor counts hands, so the timer only informs
      else patchPoll({ left: cur.left - 1 });
    }, 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollOpenKey]);

  // internet back → send what was recorded offline; a class started offline gets its real id
  useEffect(() => {
    if (!online) return;
    let alive = true;
    void syncSession(sidRef.current).then((id) => { if (alive && id !== sidRef.current) { sidRef.current = id; toast('Back online. This class has been saved to the school record.'); } });
    return () => { alive = false; };
  }, [online]); // eslint-disable-line react-hooks/exhaustive-deps

  // timer, leaving warning, keep the panel awake, full screen
  useEffect(() => {
    const t0 = new Date(session.started_at).getTime();
    const t = setInterval(() => setElapsed(Math.max(0, (Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(t);
  }, [session.started_at]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (!endedRef.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    let lock: any = null;
    const keepAwake = async () => { try { lock = await (navigator as any).wakeLock?.request('screen'); } catch { /* not supported on this panel */ } };
    const onVisible = () => { if (!document.hidden) void keepAwake(); };
    void keepAwake();
    document.addEventListener('visibilitychange', onVisible);
    const onFull = () => setIsFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFull);
    return () => {
      window.removeEventListener('beforeunload', warn); document.removeEventListener('visibilitychange', onVisible); document.removeEventListener('fullscreenchange', onFull);
      try { void lock?.release?.(); } catch { /* ignore */ }
    };
  }, []);
  const toggleFull = async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { toast('Full screen is not available on this panel.'); }
  };

  // the teacher points at the board while something is being written
  const seg = ps ? script.segments[ps.seg] : undefined;
  const pointing = useMemo(() => {
    if (!ps || !seg || !ps.playing || ps.waiting) return false;
    const exp = ps.variant === 'alt0' ? seg.alt?.[0] : ps.variant === 'alt1' ? seg.alt?.[1] : seg;
    return !!exp?.commands.some((c) => c.at >= ps.word - 4 && c.at <= ps.word + 1);
  }, [ps, seg]);
  const shownGesture: AvatarGesture = gesture !== 'idle' ? gesture : pointing ? 'point' : 'idle';
  const speaking = agentSpeaking || (!!ps && ps.playing && !ps.waiting && !held);

  // divider between teacher and board
  const dragRef = useRef(false);
  const onDividerDown = (e: React.PointerEvent) => { dragRef.current = true; (e.target as HTMLElement).setPointerCapture(e.pointerId); };
  const onDividerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const pct = Math.max(14, Math.min(30, (e.clientX / window.innerWidth) * 100));
    setSplit(pct);
  };
  const onDividerUp = () => { dragRef.current = false; localStorage.setItem('classroom.board.split', String(Math.round(split))); };

  // mentor writes on the board with the stylus
  const draw = useMemo(() => (takeover ? {
    colour: 'red',
    onStroke(points: [number, number][]) {
      if (points.length < 2) return;
      const cmd: BoardCommandInput = { type: 'stroke', points, colour: 'red', width: 5 };
      try { playerRef.current?.engine.apply(cmd, { instant: true }); chRef.current?.send({ t: 'cmd', cmd }); } catch { /* ignore a bad stroke */ }
    },
  } : null), [takeover]);

  const submitFlag = async () => {
    const note = flagText.trim(); if (!note) return;
    setFlagOpen(false); setFlagText('');
    statsRef.current.flags++;
    await flagLesson(sid(), ps?.segId ?? null, note);
    toast('Thank you. This has been sent to the lesson reviewers.');
  };
  const answerHand = async (studentId: string) => {
    setHands((h) => h.filter((x) => x.student_id !== studentId));
    await soft(() => api.handAnswer(sid(), studentId));
  };
  const simulateAnswers = async (accuracy: number) => {
    const cur = pollRef.current;
    if (!cur?.id || cur.closed) { toast('Simulated answers work while a question is open and the board is online.'); return; }
    await soft(() => api.simulatePoll(cur.id!, accuracy));
    void refreshTally();
  };
  const simulateLost = async () => {
    if (!canReachServer()) { toast('This needs the internet.'); return; }
    await soft(() => api.simulateLost(sid(), Math.max(4, Math.ceil(section.n_students * 0.3))));
    void refreshState();
  };

  // ───────────────────────── summary card ─────────────────────────
  if (summary) {
    const s = summary.stats, sv = summary.server ?? {};
    const pick = (...keys: string[]) => { for (const k of keys) if (typeof sv[k] === 'number') return sv[k] as number; return null; };
    const avg = pick('accuracy', 'avg_accuracy') ?? (s.accN ? s.accSum / s.accN : null);
    const items: [string, string][] = [
      ['Quick checks', String(pick('polls', 'polls_run') ?? s.polls)],
      ['Class accuracy', avg == null ? '—' : `${Math.round(avg * (avg <= 1 ? 100 : 1))}%`],
      ['"I\'m lost" signals', String(pick('lost', 'lost_signals') ?? s.lostSignals)],
      ['Doubts asked', String(pick('doubts') ?? s.doubts)],
      ['Worksheets assigned', pick('worksheets_assigned', 'worksheets', 'assignments')?.toString() ?? '—'],
      ['Notes sent to notebooks', pick('notes_sent', 'notes')?.toString() ?? '—'],
    ];
    return (
      <div className="bk-setup">
        <div className="bk-setup-card bk-summary">
          <div className="bk-eyebrow">Class finished</div>
          <h1>{script.title}</h1>
          <div className="bk-dim">{section.label} · {clock(elapsed)} minutes · {rules.label}</div>
          <div className="bk-summary-grid">{items.map(([l, v]) => <div key={l} className="bk-summary-item"><span>{v}</span><small>{l}</small></div>)}</div>
          {!summary.server && !summary.savedElsewhere && <div className="bk-alert soft">There is no internet right now. This class is saved on the board and will be added to the school record as soon as the connection returns{pending ? ` (${pending} item${pending === 1 ? '' : 's'} waiting)` : ''}.</div>}
          {script.recap?.points?.length > 0 && <div className="bk-recap"><b>Today we learnt</b><ul>{script.recap.points.slice(0, 5).map((pt) => <li key={pt}>{pt}</li>)}</ul></div>}
          <div className="bk-row between">
            <Link className="bk-btn big" to="/class">Back to class desk</Link>
            <button className="bk-btn primary big" onClick={props.onExit}>Start another class</button>
          </div>
        </div>
      </div>
    );
  }

  // ───────────────────────── board ─────────────────────────
  const banner = rules.banner?.(mentor) ?? null;
  const total = lost.total || section.n_students || 0;
  const lostRatio = total ? lost.count / total : 0;
  const threshold = settings?.lost_threshold && settings.lost_threshold > 0 ? settings.lost_threshold : DEFAULT_LOST_THRESHOLD;
  const playing = !!ps?.playing && !held;
  const showSide = !!poll || mode === 'co_teach' || rules.drill;
  const variantNote = ps?.variant === 'alt0' || ps?.variant === 'alt1' ? 'Explaining another way' : ps?.variant === 'hi' ? 'हिन्दी में' : ps?.variant === 'te' ? 'తెలుగులో' : null;
  const stageTally = poll?.tally ? { counts: poll.tally.counts, total: poll.tally.total, answer: poll.closed ? poll.tally.answer ?? poll.question.answer ?? null : null } : null; // for poll cards drawn on the board
  const houseRows = Object.entries(houses).sort((a, b) => a[0].localeCompare(b[0]));
  const maxHouse = Math.max(1, ...houseRows.map(([, v]) => v));

  return (
    <div className="bk" style={{ gridTemplateColumns: `${split}% 12px minmax(0, 1fr)` }}>
      <aside className="bk-teacher">
        <div className="bk-avatar"><AvatarPanel bus={bus} gesture={shownGesture} speaking={speaking} config={avatarConfig} photoreal={!!settings?.photoreal_avatar} choice={settings?.providers?.avatar} /></div>
        <div className="bk-teacher-info">
          <div className="bk-teacher-name">{avatarConfig.name || 'AI teacher'}</div>
          <div className="bk-seg-title">{rules.drill ? 'Practice round' : seg?.title ?? script.title}</div>
          <div className="bk-row wrap">
            <span className="bk-chip">{LANG_LABEL[lang]}</span>
            {seg && !rules.drill && <span className="bk-chip dim">{KIND_LABEL[seg.kind]}</span>}
            {variantNote && <span className="bk-chip dim">{variantNote}</span>}
          </div>
          {caption && <div className="bk-caption">{caption}</div>}
          {citations.length > 0 && <div className="bk-cites">{citations.slice(0, 3).map((c, i) => <div key={i}>{c.label}</div>)}</div>}
          {thinking && <div className="bk-cites">Thinking about the doubt…</div>}
        </div>
      </aside>

      <div className="bk-divider" onPointerDown={onDividerDown} onPointerMove={onDividerMove} onPointerUp={onDividerUp} role="separator" aria-label="Drag to resize the teacher panel" />

      <main className="bk-main">
        {(banner || takeover || mentorCheck || called || notice) && (
          <div className="bk-banners">
            {banner && <div className={`bk-banner ${mode === 'lab' ? 'safety' : ''}`}>{banner}</div>}
            {takeover && <div className="bk-banner pen">Mentor is writing on the board. Press “Give board back” when done.</div>}
            {called && <div className="bk-banner call">{called}, what do you think?</div>}
            {mentorCheck && <button className="bk-banner check" onClick={() => setMentorCheck(null)}>Mentor, please check · {mentorCheck} <span>✕</span></button>}
            {notice && <div className="bk-banner note">{notice}</div>}
          </div>
        )}
        <div className="bk-stage-row">
          <div className={`bk-stage ${takeover ? 'pen' : ''}`}>
            {player && <BoardStage engine={player.engine} className="bk-board" interactive draw={draw} questions={script.questions} pollTally={stageTally} />}
            {held && !takeover && !finished && !poll && !rules.drill && <div className="bk-held">{called ? 'Waiting for the answer' : mode === 'co_teach' ? 'Tap a step on the right, or press Play' : 'Ready for the next step'} · press <b>Play</b> to carry on</div>}
            {finished && <div className="bk-held done">{rules.drill ? 'Practice complete.' : 'Lesson complete.'} Press <b>End class</b> to save today’s summary.</div>}
          </div>

          {showSide && (
            <aside className="bk-side">
              {poll && (
                <div className="bk-poll">
                  <div className="bk-row between">
                    <span className="bk-eyebrow dark">{rules.drill ? `Question ${drillIdx + 1} of ${drillRef.current.list.length}` : KIND_LABEL[script.segments[poll.segIdx]?.kind ?? 'check']}</span>
                    {!poll.closed && <span className={`bk-count ${poll.left <= 5 ? 'low' : ''}`} aria-label="Seconds left">{poll.left}</span>}
                  </div>
                  <div className="bk-poll-q">{poll.question.text}</div>
                  {(poll.question.options ?? []).map((o, i) => {
                    const n = poll.tally?.counts?.[o] ?? 0;
                    const max = Math.max(1, poll.tally?.responded ?? 0);
                    const right = poll.closed && (poll.tally?.answer ?? poll.question.answer) === o;
                    return (
                      <div key={o} className={`bk-opt ${right ? 'right' : ''}`}>
                        <div className="bk-opt-label"><b>{String.fromCharCode(65 + i)}</b> {o}{right && <em> ✓</em>}</div>
                        {poll.closed && poll.tally && <div className="bk-opt-bar"><i style={{ width: `${(n / max) * 100}%` }} /><span>{n}</span></div>}
                      </div>
                    );
                  })}
                  {poll.closed && !(poll.question.options?.length) && (poll.tally?.answer ?? poll.question.answer) && <div className="bk-opt right"><div className="bk-opt-label">Answer: <b>{poll.tally?.answer ?? poll.question.answer}</b></div></div>}
                  {!poll.closed && poll.id && (
                    <>
                      <div className="bk-dim dark">{poll.tally ? `${poll.tally.responded} of ${poll.tally.total} answered` : 'Answer on your tablets'}</div>
                      <button className="bk-btn" onClick={() => void closePoll()}>Show the answer now</button>
                    </>
                  )}
                  {!poll.closed && !poll.id && (
                    <div className="bk-hands-count">
                      <div className="bk-dim dark">Tablets are not connected. Ask for hands up — how many got it right?</div>
                      <div className="bk-row">
                        <button className="bk-btn good" onClick={() => void closePoll(0.85)}>Most</button>
                        <button className="bk-btn" onClick={() => void closePoll(0.55)}>About half</button>
                        <button className="bk-btn" onClick={() => void closePoll(0.25)}>Only a few</button>
                      </div>
                    </div>
                  )}
                  {poll.closed && poll.accuracy != null && <div className="bk-poll-result">{Math.round(poll.accuracy * 100)}% got it right{poll.tally ? ` · ${poll.tally.responded} answered` : ''}</div>}
                  {poll.closed && poll.question.explain && <div className="bk-dim dark">{poll.question.explain}</div>}
                  {poll.closed && rules.drill && <button className="bk-btn primary big" onClick={nextDrill}>{drillIdx + 1 >= drillRef.current.list.length ? 'Finish practice' : 'Next question'}</button>}
                </div>
              )}
              {rules.drill && (
                <div className="bk-houses">
                  <span className="bk-eyebrow dark">House points</span>
                  {houseRows.length === 0 ? <div className="bk-dim dark">Points appear as houses answer on their tablets.</div> : houseRows.map(([h, v]) => (
                    <div key={h} className="bk-house"><span>{h}</span><div className="bk-opt-bar"><i style={{ width: `${(v / maxHouse) * 100}%` }} /><span>{v}</span></div></div>
                  ))}
                  <div className="bk-tiny dark">One point for every answer given in time. Houses only — no individual scores.</div>
                </div>
              )}
              {mode === 'co_teach' && !poll && (
                <div className="bk-steps">
                  <span className="bk-eyebrow dark">Lesson steps · tap to have the AI explain</span>
                  {script.segments.map((s, i) => (
                    <div key={s.id} className={`bk-step ${ps?.seg === i ? 'on' : ''}`}>
                      <button className="bk-step-main" onClick={() => handleCtl('goto', i)}><small>{KIND_LABEL[s.kind]}</small>{s.title}</button>
                      {!!s.alt?.length && <button className="bk-step-alt" onClick={() => { void abortPoll(); go(i, 'alt0'); }}>Another example</button>}
                    </div>
                  ))}
                </div>
              )}
            </aside>
          )}
        </div>
      </main>

      <CameraPanel sessionId={sid()} sectionId={section.section_id} enrolled={section.n_students} setting={settings?.camera_mode} offline={!online || isLocalId(sid())} />
      <footer className="bk-strip">
        <div className="bk-status">
          <div className="bk-dots" aria-label="Lesson progress">
            {script.segments.map((s, i) => <i key={s.id} className={`k-${s.kind} ${ps && i < ps.seg ? 'past' : ''} ${ps?.seg === i ? 'now' : ''}`} title={`${KIND_LABEL[s.kind]}: ${s.title}`} />)}
          </div>
          <span className="bk-stat"><small>Time</small>{clock(elapsed)}</span>
          <span className="bk-stat"><small>Pace</small>{paceLabel(ps?.pace ?? 1)}</span>
          <span className={`bk-stat bk-lost ${lostRatio >= threshold ? 'hot' : ''}`}><small>I’m lost</small>
            <span className="bk-meter"><i style={{ width: `${Math.min(1, lostRatio / Math.max(threshold, 0.01)) * 100}%` }} /></span>{lost.count}</span>
          <div className="bk-handq"><small>Hands up</small>
            {hands.length === 0 ? <span className="bk-dim">none</span> : hands.slice(0, 5).map((h) => <button key={h.student_id} className="bk-hand" onClick={() => void answerHand(h.student_id)} title="Tap when answered">✋ {(h.name ?? rosterRef.current.find((r) => r.id === h.student_id)?.name)?.split(' ')[0] ?? 'Student'}</button>)}
            {hands.length > 5 && <span className="bk-dim">+{hands.length - 5}</span>}
          </div>
          <span className={`bk-badge ${online ? (isLocalId(sidRef.current) ? 'warn' : 'ok') : 'warn'}`}>{online ? (pending ? `Saving ${pending}…` : 'Connected') : `Offline · class continues${pending ? ` · ${pending} to send` : ''}`}</span>
        </div>

        <div className="bk-controls">
          <div className="bk-group">
            <button className="bk-ctl" onClick={() => handleCtl('back')} aria-label="Back">⏮<span>Back</span></button>
            <button className="bk-ctl play" onClick={() => handleCtl(playing ? 'pause' : 'play')}>{playing ? '⏸' : '▶'}<span>{playing ? 'Pause' : 'Play'}</span></button>
            <button className="bk-ctl" onClick={() => handleCtl('repeat')}>↺<span>Repeat</span></button>
            <button className="bk-ctl" onClick={() => handleCtl('skip')}>⏭<span>Skip</span></button>
          </div>
          <div className="bk-group">
            <button className="bk-ctl wide" onClick={() => handleCtl('simpler')}>Explain simpler</button>
            <button className="bk-ctl wide" onClick={() => handleCtl('harder')}>Harder example</button>
          </div>
          <div className="bk-group">
            {(['en', 'hi', 'te'] as Lang[]).map((l) => <button key={l} className={`bk-ctl lang ${lang === l ? 'on' : ''}`} onClick={() => handleCtl('lang', l)}>{l === 'en' ? 'EN' : LANG_LABEL[l]}</button>)}
          </div>
          <div className="bk-group">
            <button className="bk-ctl wide" onClick={() => handleCtl('cold_call')}>Cold call</button>
            <button className={`bk-ctl wide ${listening ? 'on' : ''}`} onClick={() => { setDoubtOpen(true); if (stt.available()) startListening(); }} disabled={thinking}>🎤 Ask a doubt</button>
            <button className={`bk-ctl wide ${takeover ? 'on' : ''}`} onClick={() => handleCtl(takeover ? 'release' : 'takeover')}>{takeover ? 'Give board back' : '✎ Write on board'}</button>
          </div>
          <div className="bk-group end">
            <button className="bk-ctl" onClick={() => setMore((m) => !m)} aria-expanded={more}>⋯<span>More</span></button>
            <button className="bk-ctl danger wide" onClick={() => setConfirmEnd(true)}>End class</button>
          </div>
        </div>

        {more && (
          <div className="bk-more">
            <button className="bk-btn" onClick={() => { setMore(false); setFlagOpen(true); }}>Flag a mistake by the AI</button>
            <button className="bk-btn" onClick={() => void toggleFull()}>{isFull ? 'Leave full screen' : 'Full screen'}</button>
            <label className="bk-toggle"><input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} /> Demo</label>
            {demo && (
              <div className="bk-demo">
                <span className="bk-tiny">Simulated — for demonstrations without student tablets. Never counted in student records.</span>
                <button className="bk-btn" onClick={() => void simulateAnswers(0.85)}>Simulate class answers (most right)</button>
                <button className="bk-btn" onClick={() => void simulateAnswers(0.55)}>(about half)</button>
                <button className="bk-btn" onClick={() => void simulateAnswers(0.25)}>(few right)</button>
                <button className="bk-btn" onClick={() => void simulateLost()}>Simulate “I’m lost”</button>
              </div>
            )}
          </div>
        )}
      </footer>

      {doubtOpen && (
        <div className="bk-sheet-back" onClick={() => { sttStopRef.current?.(); setDoubtOpen(false); }}>
          <div className="bk-sheet" onClick={(e) => e.stopPropagation()}>
            <h2>Ask a doubt</h2>
            <div className="bk-dim dark">{stt.available() ? (listening ? 'Listening… speak clearly towards the board.' : 'Press the microphone and speak, or type the question.') : 'Type the question. (This panel has no speech input.)'}</div>
            <textarea className="bk-input" rows={3} value={doubtText} onChange={(e) => setDoubtText(e.target.value)} placeholder="e.g. Why do we flip the second fraction when dividing?" autoFocus={!stt.available()} />
            <div className="bk-row between">
              {stt.available() ? <button className={`bk-btn big ${listening ? 'primary' : ''}`} onClick={() => (listening ? sttStopRef.current?.() : startListening())}>{listening ? 'Stop listening' : '🎤 Speak'}</button> : <span />}
              <div className="bk-row">
                <button className="bk-btn big" onClick={() => { sttStopRef.current?.(); setDoubtOpen(false); }}>Cancel</button>
                <button className="bk-btn primary big" disabled={!doubtText.trim()} onClick={() => { sttStopRef.current?.(); void askDoubt(doubtText); }}>Ask</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {flagOpen && (
        <div className="bk-sheet-back" onClick={() => setFlagOpen(false)}>
          <div className="bk-sheet" onClick={(e) => e.stopPropagation()}>
            <h2>Flag a mistake by the AI</h2>
            <div className="bk-dim dark">What was wrong? This goes to the teachers who check lessons{seg ? ` (part: ${seg.title})` : ''}.</div>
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
