// Personal tutor for after class and home. Socratic by default; answers come only from checked lessons,
// with a mini board, sources, and an honest "I'm not sure" flag. No open web and no links out.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { getSTT } from '../../speech';
import type { BoardCommandInput, Citation } from '../../shared/types';
import { Bar, ErrorNote, Loading, Page, fmtDate, useAction, useLoad } from '../../ui/kit';
import { MiniBoard, NoStudent, useStudent } from './common';
import { fitWithin, goalFraction, goalLine } from './helpers';
import { tr, type Lang } from './strings';

interface Msg { key: string; role: 'student' | 'mentor' | 'agent'; content: string; board?: BoardCommandInput[] | null; citations?: Citation[]; flagged?: boolean; image?: string; socratic?: boolean }
type Plan = Awaited<ReturnType<typeof api.revisionPlan>>;

/** Photo of a problem → JPEG data URL no larger than 1024 px on its long side. */
async function downscalePhoto(file: File, max = 1024): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('That photo could not be opened. Please try another one.')); i.src = url; });
    const { w, h } = fitWithin(img.naturalWidth, img.naturalHeight, max);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d'); if (!ctx) throw new Error('This tablet could not prepare the photo.');
    ctx.drawImage(img, 0, 0, w, h);
    return cv.toDataURL('image/jpeg', 0.8);
  } finally { URL.revokeObjectURL(url); }
}

function AgentBubble({ m, openBoard, lang }: { m: Msg; openBoard: boolean; lang: Lang }) {
  const [show, setShow] = useState(openBoard);
  const hasBoard = Array.isArray(m.board) && m.board.length > 0;
  return (
    <div className={`tutor-msg ${m.role}`}>
      {m.role === 'mentor' && <div className="tiny bold">Your teacher</div>}
      <div>{m.content}</div>
      {hasBoard && (show ? <div style={{ marginTop: 10 }}><MiniBoard commands={m.board} /></div> : <button className="btn sm" style={{ marginTop: 8 }} onClick={() => setShow(true)}>🧑‍🏫 Show on the board</button>)}
      {m.citations && m.citations.length > 0 && (
        <div className="tutor-cite"><span>From:</span>{m.citations.map((c, i) => <span key={i} className="pill" title={c.quote ?? undefined}>{c.type === 'textbook' ? '📘' : c.type === 'lesson' ? '🧑‍🏫' : '📝'} {c.label}</span>)}</div>
      )}
      {m.flagged && <div className="banner" style={{ marginTop: 8 }}>🤔 {tr('tutor.flagged', lang)}</div>}
    </div>
  );
}

export default function StudentTutor() {
  const s = useStudent();
  const L = s.lang;
  const studentId = s.studentId;
  const profile = useLoad(() => (studentId ? api.studentProfileMe(studentId) : Promise.resolve(null)), [studentId]);
  const threads = useLoad(() => (studentId ? api.tutorThreads(studentId) : Promise.resolve([])), [studentId]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [tries, setTries] = useState(0);
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [lastQuestion, setLastQuestion] = useState<string | null>(null);
  const [listening, setListening] = useState<{ stop(): void } | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [run, busy, error] = useAction();
  const [runPlan, planBusy, planErr] = useAction();
  const [loadingThread, setLoadingThread] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stt = useMemo(() => { try { const p = getSTT(); return p.available() ? p : null; } catch { return null; } }, []);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [msgs.length, busy]);
  useEffect(() => { if (!plan) return; try { setTicked(JSON.parse(localStorage.getItem(`classroom.plan.${plan.id}`) ?? '{}')); } catch { setTicked({}); } }, [plan]);

  const openThread = async (id: string, t: number) => {
    setThreadId(id); setTries(t); setLoadingThread(true); setLastQuestion(null);
    try {
      const rows = await api.tutorThread(id);
      setMsgs(rows.map((r) => ({ key: `h${r.id}`, role: r.role, content: r.content, board: Array.isArray(r.board_commands) ? r.board_commands : null, citations: Array.isArray(r.citations) ? r.citations : [], flagged: r.flagged })));
      setLastQuestion([...rows].reverse().find((r) => r.role === 'student')?.content ?? null);
    } catch { setMsgs([]); } finally { setLoadingThread(false); }
  };
  const newThread = () => { setThreadId(null); setMsgs([]); setTries(0); setLastQuestion(null); setText(''); setPhoto(null); };

  const ask = (message: string, opts: { showAnswer?: boolean; image?: string | null } = {}) => run(async () => {
    if (!studentId) return;
    const q = message.trim() || (opts.image ? 'Please help me with the problem in this photo.' : '');
    if (!q) return;
    const key = `m${Date.now()}`;
    setMsgs((m) => [...m, { key, role: 'student', content: opts.showAnswer ? `${tr('tutor.show', L)}: ${q}` : q, image: opts.image ?? undefined }]);
    setText(''); setPhoto(null); setLastQuestion(q);
    try {
      const r = await api.tutor({ student_id: studentId, thread_id: threadId ?? undefined, message: q, show_answer: opts.showAnswer || undefined, image: opts.image ?? undefined, lang: L });
      setThreadId(r.thread_id); setTries(r.tries ?? 0);
      setMsgs((m) => [...m, { key: `${key}a`, role: 'agent', content: r.answer, board: r.boardCommands ?? null, citations: r.citations ?? [], flagged: r.flagged, socratic: r.socratic }]);
      if (!threadId) void threads.reload();
    } catch (e) {
      setMsgs((m) => m.filter((x) => x.key !== key)); setText(q); setPhoto(opts.image ?? null);
      throw e;
    }
  });

  const dictate = () => {
    if (!stt) return;
    if (listening) { listening.stop(); return; }
    try {
      const h = stt.listen({ lang: L, onPartial: (t) => setText(t) });
      setListening(h);
      h.result.then((t) => { if (t.trim()) setText(t.trim()); }).catch(() => undefined).finally(() => setListening(null));
    } catch { setListening(null); }
  };
  const onPhoto = async (file: File | undefined) => { if (!file) return; await run(async () => { setPhoto(await downscalePhoto(file)); }); if (fileRef.current) fileRef.current.value = ''; };
  const makePlan = () => runPlan(async () => { if (studentId) setPlan(await api.revisionPlan({ student_id: studentId })); });
  const tick = (k: string) => setTicked((t) => { const next = { ...t, [k]: !t[k] }; try { if (plan) localStorage.setItem(`classroom.plan.${plan.id}`, JSON.stringify(next)); } catch { /* fine */ } return next; });

  if (!studentId) return <Page title="My tutor"><NoStudent /></Page>;
  if (s.loading && !s.home) return <Loading what="Waking up your tutor" />;
  if (s.home && !s.home.home_tutor) {
    return <Page title={tr('tutor.title', L)}><div className="card warn"><h2>🔒 {tr('tutor.title', L)}</h2><p>{tr('tutor.off', L)}</p><p className="muted small">You can still ask questions in class, and your notes and worksheets are always here.</p></div></Page>;
  }

  const days = plan ? [...new Set(plan.items.map((i) => i.day))].sort((a, b) => a - b) : [];
  const lastAgent = [...msgs].reverse().find((m) => m.role === 'agent');
  return (
    <Page title={tr('tutor.title', L)} sub="I help you work it out yourself — one small step at a time." actions={<button className="btn stu-big" onClick={newThread}>＋ {tr('tutor.new', L)}</button>}>
      <div className="tutor-layout">
        <div className="card col">
          <div className="tutor-chat" aria-live="polite">
            {loadingThread ? <Loading what="Opening" /> : msgs.length === 0 ? (
              <div className="empty">
                <div style={{ fontSize: 40 }} aria-hidden>👋</div>
                Ask me anything from your lessons. You can type, speak, or take a photo of a problem.<br />
                <span className="small">I will give you hints first. If you are still stuck after two tries, you can ask me to just show you.</span>
              </div>
            ) : msgs.map((m, i) => (m.role === 'student'
              ? <div key={m.key} className="tutor-msg student">{m.content}{m.image && <img src={m.image} alt="Your photo of the problem" />}</div>
              : <AgentBubble key={m.key} m={m} openBoard={i >= msgs.length - 2} lang={L} />))}
            {busy && <div className="tutor-msg agent muted">Thinking…</div>}
            <div ref={endRef} />
          </div>

          {tries >= 2 && lastQuestion && lastAgent?.socratic !== false && !busy && (
            <div className="row wrap"><span className="small muted">Still stuck after {tries} tries? That is okay.</span><button className="btn stu-big" onClick={() => void ask(lastQuestion, { showAnswer: true })}>💡 {tr('tutor.show', L)}</button></div>
          )}
          <ErrorNote error={error} />
          {photo && <div className="row"><img src={photo} alt="Photo to send" style={{ maxHeight: 90, borderRadius: 8 }} /><button className="btn" onClick={() => setPhoto(null)}>Remove photo</button></div>}
          <div className="tutor-compose">
            <textarea className="input stu-input" rows={2} value={text} placeholder={tr('tutor.ask', L)} aria-label={tr('tutor.ask', L)} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!busy) void ask(text, { image: photo }); } }} />
            {stt && <button className={`btn ${listening ? 'primary' : ''}`} onClick={dictate} aria-label={listening ? 'Stop listening' : 'Ask by voice'} title="Ask by voice">{listening ? '👂' : '🎤'}</button>}
            <button className="btn" onClick={() => fileRef.current?.click()} aria-label="Take a photo of a problem" title="Photo of a problem">📷</button>
            <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onPhoto(e.target.files?.[0])} />
            <button className="btn primary" disabled={busy || (!text.trim() && !photo)} onClick={() => void ask(text, { image: photo })}>{tr('tutor.send', L)}</button>
          </div>
          <div className="tiny muted">Answers come from your school's checked lessons and textbook. If the tutor is not sure, it says so and asks your teacher.</div>
        </div>

        <div className="col">
          {profile.data && (
            <div className="card">
              <h3>{tr('teacher.title', L)}</h3>
              <div className="small muted">{tr('teacher.sub', L)}</div>
              <div className="small" style={{ margin: '6px 0' }}>{tr('teacher.level', L)}: <span className="bold">{tr(`level.${profile.data.level}` as 'level.core', L)}</span></div>
              <div className="col gap-sm">{profile.data.teachers.map((t) => <div key={t.id} className="stu-slot"><span className="bold">{t.subject}</span><span>{t.persona?.name}</span></div>)}</div>
              {profile.data.work_on.length > 0 && <div style={{ marginTop: 8 }}><div className="small bold">{tr('prog.workon', L)}</div><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{profile.data.work_on.map((w) => <li key={w.node_id}>{w.name}</li>)}</ul></div>}
            </div>
          )}
          <div className="card">
            <h3>{tr('home.goals', L)}</h3>
            {(s.home?.goals ?? []).length === 0 ? <div className="muted small">{tr('home.goals.none', L)}</div> : (
              <div className="col">{s.home!.goals.map((g) => <div key={g.id}><div className="small bold">{goalLine(g)}</div><Bar value={goalFraction(g)} tone={g.target > 0 && g.done >= g.target ? 'green' : undefined} /></div>)}</div>
            )}
          </div>
          <div className="card">
            <h3>Revision plan</h3>
            {!plan ? <><p className="small muted">A day-by-day plan built from the topics you need most practice in.</p><button className="btn primary stu-big block" disabled={planBusy} onClick={() => void makePlan()}>{planBusy ? 'Making your plan…' : `🗓 ${tr('tutor.plan', L)}`}</button></> : (
              <>
                <div className="bold">{plan.title}</div>
                {plan.items.length === 0 ? <div className="muted small">Nothing to revise right now — you are on top of things!</div> : days.map((d) => (
                  <div key={d}>
                    <div className="small bold" style={{ marginTop: 10 }}>Day {d}</div>
                    {plan.items.filter((i) => i.day === d).map((it, j) => {
                      const k = `${d}:${it.node_id}:${j}`;
                      return (
                        <label key={k} className="tutor-day">
                          <input type="checkbox" checked={!!ticked[k]} onChange={() => tick(k)} />
                          <span style={{ textDecoration: ticked[k] ? 'line-through' : undefined }}><span className="bold">{it.topic}</span> <span className="small muted">· {it.minutes} min</span><br /><span className="small muted">{it.why}</span></span>
                        </label>
                      );
                    })}
                  </div>
                ))}
                <button className="btn sm" style={{ marginTop: 10 }} disabled={planBusy} onClick={() => void makePlan()}>Make a fresh plan</button>
              </>
            )}
            <ErrorNote error={planErr} />
          </div>
          <div className="card">
            <h3>Earlier questions</h3>
            {threads.loading && !threads.data ? <div className="muted small">Loading…</div> : (threads.data ?? []).length === 0 ? <div className="muted small">Your questions will be kept here.</div> : (
              <div className="col gap-sm">{(threads.data ?? []).slice(0, 12).map((t) => (
                <button key={t.id} className={`notes-item ${t.id === threadId ? 'on' : ''}`} onClick={() => void openThread(t.id, t.tries)}>
                  <span className="bold">{t.title ?? 'Question'}</span><span className="small muted">{t.subject ? `${t.subject} · ` : ''}{fmtDate(t.created_at)}</span>
                </button>
              ))}</div>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
}
