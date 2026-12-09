// Student tablet, Teacher ID mode: private cards (only mine), a cold-call banner and the "Ask my teacher" box.
import { useEffect, useMemo, useRef, useState } from 'react';
import { getSTT } from '../../speech/stt';
import { CARD_ICON, dismissCard, ptr, type CardView, type Lang } from './personal';

export function CardStrip({ cards, lang, onChange }: { cards: CardView[]; lang: Lang; onChange: (c: CardView[]) => void }) {
  if (!cards.length) return null;
  return (
    <div className="lp-cards" aria-label={ptr('mine', lang)}>
      {cards.map((c) => (
        <div key={c.id} className={`lp-card ${c.kind}`} role="status">
          <span aria-hidden>{CARD_ICON[c.kind]}</span>
          <div className="grow"><small>{ptr('mine', lang)} · {ptr(c.kind, lang)}</small><div>{c.text}</div></div>
          <button className="btn sm" onClick={() => onChange(dismissCard(cards, c.id))} aria-label={ptr('close', lang)}>✕</button>
        </div>
      ))}
    </div>
  );
}

export function AskTeacher({ lang, onAsk, notice }: { lang: Lang; onAsk: (text: string) => string | null; notice: string | null }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const stt = useMemo(() => getSTT(), []);
  useEffect(() => () => stop.current?.(), []);
  const submit = () => {
    stop.current?.();
    const err = onAsk(text);
    if (err === null) { setText(''); setOpen(false); }
  };
  const mic = () => {
    if (listening) { stop.current?.(); return; }
    setListening(true);
    const h = stt.listen({ lang, onPartial: setText });
    stop.current = h.stop;
    void h.result.then((t) => { setListening(false); stop.current = null; if (t) setText(t); });
  };
  return (
    <div className="lp-ask">
      {!open ? <button className="btn live-hand" onClick={() => setOpen(true)}>🙋 {ptr('ask', lang)}</button> : (
        <div className="lp-ask-box" role="dialog" aria-label={ptr('ask', lang)}>
          <textarea className="input" rows={2} value={text} maxLength={400} placeholder={ptr('ph', lang)} onChange={(e) => setText(e.target.value)} autoFocus />
          <div className="row">
            {stt.available() && <button className={`btn ${listening ? 'primary' : ''}`} onClick={mic}>🎤 {listening ? ptr('stop', lang) : ptr('mic', lang)}</button>}
            <button className="btn primary grow" disabled={!text.trim()} onClick={submit}>{ptr('send', lang)}</button>
            <button className="btn" onClick={() => { stop.current?.(); setOpen(false); }} aria-label={ptr('close', lang)}>✕</button>
          </div>
        </div>
      )}
      {notice && <div className="lp-notice" role="status">{notice}</div>}
    </div>
  );
}
