// Lesson replay: the checked lesson played back quickly and silently on a small board, with captions.
// Parents watch it from "What did my child learn today?"; students open it from their notes to look back.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { BoardStage, LessonPlayer, clockTTS } from '../../board';
import { words, type LessonScript, type Question } from '../../shared/types';
import { ErrorNote, Loading, Page, useLoad } from '../../ui/kit';
import { LangSwitch } from '../student/common';
import { REPLAY_SPEEDS, captionFor, replayMinutes, splitCaption } from '../student/helpers';
import { tr, useLang } from '../student/strings';
import '../student/student.css';

const REPLAY_WPM = 400;          // silent word clock: about three times faster than a spoken lesson
const QUESTION_PAUSE_MS = 4000;  // class questions are shown briefly, then the replay carries on
type PState = LessonPlayer['state'];
const KIND_LABEL: Record<string, string> = { hook: 'Opening', prior: 'Warm-up', step: 'Step', worked: 'Worked example', you_try: 'You try', check: 'Quick check', recap: 'Recap', exit: 'Exit question' };

export default function ParentReplay() {
  const { sectionId = '', scriptId = '' } = useParams();
  const { grant } = useSession();
  const [L, setL] = useLang();
  const { data, error, loading, reload } = useLoad(() => api.studentScript(scriptId, sectionId), [scriptId, sectionId]);
  const [player, setPlayer] = useState<LessonPlayer | null>(null);
  const [st, setSt] = useState<PState | null>(null);
  const [pace, setPace] = useState(1);
  const [finished, setFinished] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  const playerRef = useRef<LessonPlayer | null>(null);
  const qTimer = useRef<number | undefined>(undefined);

  const script: LessonScript | null = data?.script ?? null;
  const isStudent = grant?.role === 'student';
  const backTo = isStudent ? '/student/notes' : '/parent';

  const moveOn = useCallback(() => {
    window.clearTimeout(qTimer.current); setQuestion(null);
    try { playerRef.current?.continue(); } catch { /* the player has already moved on */ }
  }, []);

  // One silent player per lesson. It is never given a voice: the word clock drives the board and the captions.
  useEffect(() => {
    if (!script) return;
    let p: LessonPlayer;
    try { p = new LessonPlayer(script, { tts: clockTTS(REPLAY_WPM), pace: 1 }); }
    catch (e: any) { setBoardError(String(e?.message ?? e)); return; }
    playerRef.current = p; setPlayer(p); setSt({ ...p.state }); setFinished(false); setQuestion(null); setBoardError(null); setPace(1);
    const offs = [
      p.on('state', (s) => { setSt({ ...s }); if (!s.finished) setFinished(false); }),
      p.on('finished', () => { setFinished(true); setQuestion(null); }),
      p.on('question', ({ questionId }) => {
        const q = script.questions?.[questionId] ?? null;
        setQuestion(q);
        window.clearTimeout(qTimer.current);
        qTimer.current = window.setTimeout(moveOn, q ? QUESTION_PAUSE_MS : 0);
      }),
    ];
    try { p.play(); } catch { /* the Play button starts it */ }
    return () => {
      window.clearTimeout(qTimer.current);
      offs.forEach((off) => { try { off(); } catch { /* gone */ } });
      try { p.dispose(); } catch { /* gone */ }
      if (playerRef.current === p) playerRef.current = null;
      setPlayer(null);
    };
  }, [script, moveOn]);

  const segs = script?.segments ?? [];
  const segIndex = Math.max(0, Math.min(segs.length - 1, st?.seg ?? 0));
  const seg = segs[segIndex] ?? null;
  const caption = useMemo(() => captionFor(seg, L), [seg, L]);
  const total = seg ? words(seg.narration).length : 0;
  // Word highlighting follows the main explanation; if the player is on another variant, show the caption whole.
  const onMain = !st || st.variant === 'main';
  const parts = finished ? { said: caption.text, tosay: '' } : onMain ? splitCaption(caption.text, st ? st.word : -1, total) : { said: caption.text, tosay: '' };
  const minutes = useMemo(() => replayMinutes(segs, REPLAY_WPM, pace), [segs, pace]);
  const dinner = script?.dinner ?? [];
  const playing = !!st?.playing && !finished;

  const toggle = () => {
    const p = playerRef.current; if (!p) return;
    try {
      if (finished) { setFinished(false); p.goto(0); p.play(); }
      else if (playing) { window.clearTimeout(qTimer.current); p.pause(); }
      else if (st?.waiting || question) moveOn();
      else p.play();
    } catch { /* keep the current view */ }
  };
  const jump = (i: number) => {
    const p = playerRef.current; if (!p) return;
    window.clearTimeout(qTimer.current); setQuestion(null); setFinished(false);
    try { p.goto(i); p.play(); } catch { /* keep the current view */ }
  };
  const speed = (v: number) => { setPace(v); try { playerRef.current?.setPace(v); } catch { /* keeps the old speed */ } };

  const back = <Link className="btn stu-big" to={backTo}>← {isStudent ? tr('notes.title', L) : tr('p.title', L)}</Link>;
  if (loading && !data) return <Loading what="Getting the lesson ready" />;
  if (!data || !script) {
    return (
      <Page title="Lesson replay" actions={back}>
        <ErrorNote error={error ?? 'This lesson could not be opened.'} />
        <p className="muted">Replays are available for lessons that were taught to this class.</p>
        <button className="btn stu-big" onClick={() => void reload()}>Try again</button>
      </Page>
    );
  }

  const prompts = dinner.length > 0 && (
    <div className="card warn">
      <div className="bold">🍽 {isStudent ? 'Explain it to someone at home' : tr('p.dinner', L)}</div>
      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{dinner.map((d, i) => <li key={i} style={{ marginBottom: 4 }}>{d}</li>)}</ul>
    </div>
  );

  return (
    <Page title={data.title} sub={`${data.subject} · Class ${data.grade} · about ${minutes} minute${minutes === 1 ? '' : 's'} · no sound, read the captions`} actions={<><LangSwitch lang={L} onChange={setL} />{back}</>}>
      {!boardError && !player ? <Loading what="Setting up the board" /> : boardError || !player ? (
        // The board could not start on this device: still show what was taught, in words.
        <div className="col">
          {boardError && <div className="banner">The board replay could not start on this device, so here is the lesson in words.</div>}
          <div className="card">
            <h2>{tr('r.steps', L)}</h2>
            <ol style={{ margin: 0, paddingLeft: 20 }}>{segs.map((sg) => { const c = captionFor(sg, L); return <li key={sg.id} style={{ marginBottom: 10 }}><span className="bold">{sg.title}</span><div>{c.text}</div>{c.englishOnly && <div className="tiny muted">{tr('r.en.only', L)}</div>}</li>; })}</ol>
          </div>
          {script.recap?.points?.length > 0 && <div className="card good"><h2>In short</h2><ul style={{ margin: 0, paddingLeft: 18 }}>{script.recap.points.map((p, i) => <li key={i}>{p}</li>)}</ul></div>}
          {prompts}
        </div>
      ) : (
        <div className="replay-layout">
          <div>
            <div className="replay-board"><BoardStage engine={player.engine} /></div>

            <div className="replay-caption" aria-live="off" lang={caption.translated ? L : 'en'}>
              {seg && <div className="tiny" style={{ color: '#8fa5bf', textTransform: 'uppercase', letterSpacing: '.05em' }}>{segIndex + 1} / {segs.length} · {KIND_LABEL[seg.kind] ?? 'Step'} · {seg.title}</div>}
              <span className="said">{parts.said}</span>{parts.said && parts.tosay ? ' ' : ''}<span className="tosay">{parts.tosay}</span>
              {caption.englishOnly && <div className="tiny" style={{ color: '#8fa5bf', marginTop: 4 }}>{tr('r.en.only', L)}</div>}
            </div>

            {question && !finished && (
              <div className="card tint" style={{ marginTop: 10 }} role="status">
                <div className="small muted">The class was asked</div>
                <div className="bold" style={{ fontSize: 17 }}>{question.text}</div>
                {question.type === 'mcq' && question.options && <div className="row wrap" style={{ marginTop: 6 }}>{question.options.map((o, i) => <span key={i} className="pill">{String.fromCharCode(65 + i)}. {o}</span>)}</div>}
                <div style={{ marginTop: 8 }}><button className="btn" onClick={moveOn}>Carry on →</button></div>
              </div>
            )}

            <div className="replay-ctl">
              <button className="btn primary stu-big" onClick={toggle} aria-label={finished ? tr('r.again', L) : playing ? tr('r.pause', L) : tr('r.play', L)}>
                {finished ? `↺ ${tr('r.again', L)}` : playing ? `⏸ ${tr('r.pause', L)}` : `▶ ${tr('r.play', L)}`}
              </button>
              <button className="btn" disabled={segIndex === 0} onClick={() => jump(segIndex - 1)} aria-label="Previous step">⏮</button>
              <button className="btn" disabled={segIndex >= segs.length - 1} onClick={() => jump(segIndex + 1)} aria-label="Next step">⏭</button>
              <span className="grow" />
              <div className="row" role="group" aria-label={tr('r.speed', L)}>
                <span className="small muted">{tr('r.speed', L)}</span>
                {REPLAY_SPEEDS.map((sp) => <button key={sp.pace} className={`btn ${pace === sp.pace ? 'primary' : ''}`} aria-pressed={pace === sp.pace} onClick={() => speed(sp.pace)}>{sp.label}</button>)}
              </div>
            </div>
            <div className="bar" style={{ marginTop: 10 }} role="progressbar" aria-valuemin={0} aria-valuemax={segs.length} aria-valuenow={finished ? segs.length : segIndex}>
              <i style={{ width: `${segs.length ? ((finished ? segs.length : segIndex + (total > 0 && st ? Math.min(1, (st.word + 1) / total) : 0)) / segs.length) * 100 : 0}%` }} />
            </div>

            {finished && (
              <div className="col" style={{ marginTop: 14 }}>
                <div className="card good">
                  <h2>✅ {tr('r.done', L)}</h2>
                  {script.recap?.points?.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{script.recap.points.map((p, i) => <li key={i}>{p}</li>)}</ul>}
                </div>
                {prompts}
              </div>
            )}
          </div>

          <div className="card">
            <h3>{tr('r.steps', L)}</h3>
            <div className="col gap-sm">
              {segs.map((sg, i) => (
                <button key={sg.id} className={`replay-seg ${i === segIndex && !finished ? 'on' : ''}`} aria-current={i === segIndex && !finished} onClick={() => jump(i)}>
                  <span className="tiny muted">{i + 1} · {KIND_LABEL[sg.kind] ?? 'Step'}</span><br />{sg.title}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}
