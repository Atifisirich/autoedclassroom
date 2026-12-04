// Live lesson preview on a real board: used by the lesson editor and by teacher upskilling.
import { useEffect, useRef, useState } from 'react';
import { BoardStage, LessonPlayer, clockTTS, type PlayerState, type Variant } from '../../board';
import type { LessonScript, TTSProvider } from '../../shared/types';
import { KIND_LABEL } from './lib';

export const VARIANTS: { id: Variant; label: string }[] = [
  { id: 'main', label: 'Main' }, { id: 'alt0', label: 'Alt 1' }, { id: 'alt1', label: 'Alt 2' }, { id: 'hi', label: 'Hindi' }, { id: 'te', label: 'Telugu' },
];
export function variantAvailable(script: LessonScript, seg: number, v: Variant): boolean {
  const s = script.segments[seg];
  if (!s) return false;
  if (v === 'main') return true;
  if (v === 'alt0') return !!s.alt?.[0];
  if (v === 'alt1') return !!s.alt?.[1];
  return !!s.translations?.[v]?.trim();
}

interface Props {
  script: LessonScript;
  /** Selected step (controlled by the parent). */
  seg: number;
  onSeg?: (seg: number) => void;
  /** Hide the per-step variant buttons (upskilling keeps it simple). */
  simple?: boolean;
}
export default function LessonPreview({ script, seg, onSeg, simple }: Props) {
  const [voice, setVoice] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [tts, setTts] = useState<TTSProvider | null>(null);
  const [player, setPlayer] = useState<LessonPlayer | null>(null);
  const [st, setSt] = useState<PlayerState | null>(null);
  const [variant, setVariant] = useState<Variant>('main');
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState<string | null>(null);
  const oneStep = useRef(false);
  const segRef = useRef(seg); segRef.current = seg;
  const variantRef = useRef(variant); variantRef.current = variant;
  const onSegRef = useRef(onSeg); onSegRef.current = onSeg;

  // voice: the classroom voice is loaded only when asked for; the silent word clock is the default
  useEffect(() => {
    let live = true;
    if (!voice) { setTts(null); setVoiceNote(null); return; }
    (async () => {
      try {
        const m = await import('../../speech');
        if (live) setTts(m.getTTS());
      } catch { if (live) { setTts(null); setVoiceNote('Voice is not available on this device — playing silently with the same timing.'); } }
    })();
    return () => { live = false; };
  }, [voice]);

  // (re)build the player whenever the lesson or the voice changes; show the selected step at once
  useEffect(() => {
    let p: LessonPlayer;
    try {
      p = new LessonPlayer(script, { tts: tts ?? clockTTS() });
    } catch (e: any) { setPlayer(null); setSt(null); setError(`This lesson cannot be previewed yet: ${String(e?.message ?? e)}`); return; }
    setError(null); setQuestion(null);
    const offs = [
      p.on('state', (s) => setSt({ ...s })),
      p.on('segment-start', (_seg, s) => { if (!oneStep.current && s.seg !== segRef.current) onSegRef.current?.(s.seg); }),
      p.on('segment-end', () => { if (oneStep.current) { oneStep.current = false; p.pause(); } }),
      p.on('question', (q) => setQuestion(q.questionId)),
    ];
    try { p.syncTo({ seg: Math.min(segRef.current, Math.max(0, script.segments.length - 1)), variant: variantRef.current }); } catch (e: any) { setError(`A board command in this step could not be drawn: ${String(e?.message ?? e)}`); }
    setSt({ ...p.state }); setPlayer(p);
    return () => { offs.forEach((off) => off()); p.dispose(); };
  }, [script, tts]);

  // when the parent selects another step while paused, show it
  useEffect(() => {
    if (!player || player.state.playing) return;
    const v = variantAvailable(script, seg, variant) ? variant : 'main';
    if (v !== variant) setVariant(v);
    if (player.state.seg !== seg || player.state.variant !== v) { try { player.syncTo({ seg, variant: v }); setError(null); } catch (e: any) { setError(String(e?.message ?? e)); } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seg, variant, player]);

  const run = (f: (p: LessonPlayer) => void) => { if (!player) return; try { setError(null); setQuestion(null); f(player); } catch (e: any) { setError(String(e?.message ?? e)); } };
  const playStep = () => run((p) => { oneStep.current = true; p.goto(seg, variant); p.play(); });
  const playAll = () => run((p) => { oneStep.current = false; p.goto(0, 'main'); setVariant('main'); onSeg?.(0); p.play(); });
  const cur = script.segments[st?.seg ?? seg];

  return (
    <div className="col">
      <div className="st-stage">
        {player ? <BoardStage engine={player.engine} className="st-board" interactive /> : <div className="st-board empty">{error ?? 'Preparing the board…'}</div>}
      </div>
      {error && player && <div className="banner err" role="alert">{error}</div>}
      <div className="row wrap">
        <button className="btn primary sm" onClick={playStep} disabled={!player}>▶ Play this step</button>
        <button className="btn sm" onClick={playAll} disabled={!player}>▶ Play whole lesson</button>
        {st?.playing ? <button className="btn sm" onClick={() => run((p) => p.pause())}>Pause</button> : <button className="btn sm" onClick={() => run((p) => p.play())} disabled={!player || st?.finished}>Resume</button>}
        {(st?.waiting || question) && <button className="btn good sm" onClick={() => run((p) => p.continue())}>Continue after question</button>}
        <label className="row gap-sm small"><input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} /> With voice</label>
        <span className="small muted grow" aria-live="polite">{cur ? `Step ${(st?.seg ?? seg) + 1} of ${script.segments.length} · ${KIND_LABEL[cur.kind] ?? cur.kind}` : ''}{st ? ` · word ${st.word}` : ''}{st?.finished ? ' · finished' : ''}</span>
      </div>
      {!simple && (
        <div className="row wrap gap-sm" role="group" aria-label="Which explanation to preview">
          <span className="small muted">Preview:</span>
          {VARIANTS.map((v) => <button key={v.id} className={`btn sm ${variant === v.id ? 'primary' : ''}`} disabled={!variantAvailable(script, seg, v.id)} onClick={() => setVariant(v.id)} title={variantAvailable(script, seg, v.id) ? '' : 'This step has no such version yet'}>{v.label}</button>)}
        </div>)}
      {question && <div className="banner">The class would now answer question “{script.questions?.[question]?.text ?? question}”. Press “Continue after question” to carry on.</div>}
      {voiceNote && <div className="small muted">{voiceNote}</div>}
    </div>);
}
