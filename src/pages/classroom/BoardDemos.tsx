// Board demos: play any built-in demo lesson on the board, and see which board command types each lesson uses.
import { useEffect, useMemo, useState } from 'react';
import { BoardStage, LessonPlayer, clockTTS, type PlayerState } from '../../board';
import { DEMO_LESSONS } from '../../shared/demoLessons';
import { BOARD_COMMAND_TYPES, type Explanation, type LessonScript, type TTSProvider } from '../../shared/types';
import { Page } from '../../ui/kit';

/** How many times each command type appears in a lesson (main explanations and alternatives). */
function commandCounts(script: LessonScript): Record<string, number> {
  const out: Record<string, number> = {};
  for (const seg of script.segments) {
    const exps: Explanation[] = [seg, ...(seg.alt ?? [])];
    for (const e of exps) for (const c of e.commands) out[c.cmd.type] = (out[c.cmd.type] ?? 0) + 1;
  }
  return out;
}

export default function BoardDemos() {
  const [lessonId, setLessonId] = useState(DEMO_LESSONS[0]?.id ?? '');
  const [voice, setVoice] = useState(false);
  const [tts, setTts] = useState<TTSProvider>(() => clockTTS());
  const [player, setPlayer] = useState<LessonPlayer | null>(null);
  const [state, setState] = useState<PlayerState | null>(null);
  const [note, setNote] = useState('');

  const lesson = DEMO_LESSONS.find((l) => l.id === lessonId) ?? DEMO_LESSONS[0];
  const script = lesson?.script;

  // The voice: the browser teacher when switched on (loaded on demand), the silent word clock otherwise.
  useEffect(() => {
    let live = true;
    setNote('');
    if (!voice) { setTts(clockTTS()); return; }
    (async () => {
      try {
        const { getTTS } = await import('../../speech');
        if (live) setTts(getTTS());
      } catch (err) {
        if (live) { setTts(clockTTS()); setVoice(false); setNote(`Voice is not available here (${err instanceof Error ? err.message : 'unknown error'}); using the silent clock.`); }
      }
    })();
    return () => { live = false; };
  }, [voice]);

  useEffect(() => {
    if (!script) return;
    const p = new LessonPlayer(script, { tts });
    setPlayer(p); setState(p.state);
    const off = p.on('state', setState);
    p.goto(0);
    return () => { off(); p.dispose(); };
  }, [script, tts]);

  const perLesson = useMemo(() => (script ? commandCounts(script) : {}), [script]);
  const overall = useMemo(() => {
    const out: Record<string, number> = {};
    for (const l of DEMO_LESSONS) for (const [t, n] of Object.entries(commandCounts(l.script))) out[t] = (out[t] ?? 0) + n;
    return out;
  }, []);
  const covered = BOARD_COMMAND_TYPES.filter((t) => (overall[t] ?? 0) > 0).length;

  if (!lesson || !script) return <Page title="Board demos"><div className="empty">No demo lessons.</div></Page>;
  const seg = state ? script.segments[state.seg] : undefined;

  return (
    <Page title="Board demos" sub="Play a built-in lesson on the board and check which board commands it uses.">
      <div className="card">
        <div className="row wrap">
          <label className="row">
            <span className="small bold">Lesson</span>
            <select value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
              {DEMO_LESSONS.map((l) => <option key={l.id} value={l.id}>{l.title} (Grade {l.script.grade} {l.script.subject})</option>)}
            </select>
          </label>
          <label className="row">
            <input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} />
            <span className="small">Use voice</span>
          </label>
          {note && <span className="small muted">{note}</span>}
        </div>
      </div>

      <div className="card">
        <div className="row wrap">
          <button className="btn primary" disabled={!player} onClick={() => (state?.playing ? player?.pause() : state?.waiting ? player?.continue() : player?.play())}>
            {state?.playing ? 'Pause' : state?.waiting ? 'Continue' : 'Play'}
          </button>
          <button className="btn" disabled={!player} onClick={() => player?.back()}>Back</button>
          <button className="btn" disabled={!player} onClick={() => player?.next()}>Next</button>
          <button className="btn" disabled={!player} onClick={() => player?.repeat()}>Repeat</button>
          <button className="btn" disabled={!player} onClick={() => player?.simpler()}>Explain simpler</button>
          <button className="btn" disabled={!player} onClick={() => player?.explainIn('hi')}>Hindi</button>
          <button className="btn" disabled={!player} onClick={() => player?.explainIn('te')}>Telugu</button>
          <button className="btn ghost" disabled={!player} onClick={() => player?.explainIn('en')}>English</button>
        </div>
        <div className="row wrap small muted" style={{ marginTop: 8 }}>
          {seg && state && <>
            <span className="pill blue">Step {state.seg + 1} of {script.segments.length}</span>
            <span className="bold">{seg.title}</span>
            <span className="pill">{seg.kind}</span>
            <span className="pill">{state.variant}</span>
            {state.waiting && <span className="pill amber">Waiting for a question</span>}
            {state.finished && <span className="pill green">Finished</span>}
          </>}
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden', aspectRatio: '16 / 9' }}>
        {player && <BoardStage engine={player.engine} interactive questions={script.questions} style={{ width: '100%', height: '100%' }} />}
      </div>

      <div className="card">
        <div className="row between"><h3>Command coverage</h3><span className="pill green">{covered} of {BOARD_COMMAND_TYPES.length} types used across all demos</span></div>
        <div className="grid auto" style={{ marginTop: 8 }}>
          {BOARD_COMMAND_TYPES.map((t) => (
            <div key={t} className="row">
              <span aria-hidden>{(overall[t] ?? 0) > 0 ? '✓' : '○'}</span>
              <code>{t}</code>
              <span className={`pill ${perLesson[t] ? 'blue' : ''}`}>{perLesson[t] ?? 0} here · {overall[t] ?? 0} total</span>
            </div>
          ))}
        </div>
      </div>
    </Page>
  );
}
