// The facilitator's Teacher ID controls for the phone remote: big one-tap buttons, a queue of children's questions, a quiet banner.
import { useState } from 'react';
import type { MentorAction, TeacherStateMsg } from '../../live/channel';
import type { QueuedQuestion } from '../../live/helpers';
import { LANG_LABEL, paceLabel } from './teaching';

type Lang = 'en' | 'hi' | 'te';
export interface TeacherControlsProps {
  teacher: TeacherStateMsg;
  questions: QueuedQuestion[];
  pending: Record<string, 'busy' | 'failed'>;
  called: { first: string; student_id?: string } | null;
  pressed: string | null;
  ctl: (action: MentorAction, value?: unknown) => void;
}

const STATUS_TEXT: Record<TeacherStateMsg['status'], string> = {
  starting: 'Getting ready', playing: 'Teaching', paused: 'Paused', thinking: 'Thinking about the next step', check: 'Quick check on the board',
  think: 'Children are thinking', finished: 'Lesson plan finished', stopped: 'AI teacher stopped',
};

export function TeacherControls({ teacher, questions, pending, called, pressed, ctl }: TeacherControlsProps) {
  const [confirmStop, setConfirmStop] = useState(false);
  const playing = teacher.status === 'playing';
  const stopped = teacher.status === 'stopped';
  const on = (k: string) => (pressed === k ? 'sent' : '');
  return (
    <>
      <section className="mr-card mr-now" aria-live="polite">
        <div className="mr-row wrap">
          <span className="mr-chip">{teacher.persona}</span>
          <span className="mr-chip dim">{STATUS_TEXT[teacher.status]}</span>
          {teacher.move && <span className="mr-chip dim">{teacher.move.replace(/_/g, ' ')}</span>}
          <span className="mr-chip dim">{LANG_LABEL[teacher.lang as Lang] ?? teacher.lang}</span>
          <span className="mr-chip dim">{paceLabel(teacher.pace)}</span>
          {teacher.offline && <span className="mr-chip dim">Offline pack</span>}
        </div>
        <div className="mr-seg">{teacher.caption || 'Getting ready…'}</div>
        {teacher.seedTotal > 0 && <div className="mr-progress"><i style={{ width: `${Math.min(100, ((teacher.seedIndex + 1) / teacher.seedTotal) * 100)}%` }} /></div>}
        {called && (
          <div className="mr-call">Asked: <b>{called.first}</b> <button className="mr-btn" onClick={() => ctl('praise', { first_name: called.first, student_id: called.student_id })}>Praise {called.first}</button></div>
        )}
      </section>

      {teacher.quiet && <div className="tc-quiet" role="status">Quiet please is on. Tap again to turn it off.</div>}

      <section className="mr-pad" aria-label="Teacher ID controls">
        <div className="mr-transport tc-two">
          <button className={`mr-key main ${on('play')} ${on('pause')}`} onClick={() => ctl(playing ? 'pause' : 'play')}><span aria-hidden>{playing ? '⏸' : '▶'}</span>{playing ? 'Pause' : 'Resume'}</button>
          <button className={`mr-key ${on('repeat')}`} onClick={() => ctl('repeat')}><span aria-hidden>↺</span>Repeat beat</button>
        </div>
        <div className="mr-two">
          <button className={`mr-key text ${on('slower')}`} onClick={() => ctl('slower')}>Slower</button>
          <button className={`mr-key text ${on('faster')}`} onClick={() => ctl('faster')}>Faster</button>
        </div>
        <div className="mr-two">
          <button className={`mr-key text ${on('another_way')}`} onClick={() => ctl('another_way')}>Explain another way</button>
          <button className={`mr-key text ${on('recap')}`} onClick={() => ctl('recap')}>Skip to recap</button>
        </div>
        <div className="mr-three">
          {(['en', 'hi', 'te'] as Lang[]).map((l) => (
            <button key={l} className={`mr-key text ${teacher.lang === l ? 'on' : ''} ${on(`lang:${l}`)}`} aria-pressed={teacher.lang === l} onClick={() => ctl('lang', l)}>{l === 'en' ? 'EN' : LANG_LABEL[l]}</button>
          ))}
        </div>
        <div className="mr-two">
          <button className={`mr-key text ${teacher.quiet ? 'on' : ''} ${on('quiet')}`} aria-pressed={teacher.quiet} onClick={() => ctl('quiet', !teacher.quiet)}>Quiet please</button>
          <button className={`mr-key text ${on('cold_call')}`} onClick={() => ctl('cold_call')}>Cold call</button>
        </div>
        {!confirmStop ? (
          <button className="mr-key text tc-danger" onClick={() => setConfirmStop(true)}>Stop &amp; show facilitator script</button>
        ) : (
          <div className="mr-two">
            <button className="mr-key text tc-danger" onClick={() => { setConfirmStop(false); ctl('facilitator_script'); }}>Yes, stop the AI</button>
            <button className="mr-key text" onClick={() => setConfirmStop(false)}>No, keep teaching</button>
          </div>
        )}
        {stopped && <div className="mr-dim">The board is showing the teaching script. Tap Resume to bring the AI teacher back.</div>}
      </section>

      <section className="mr-card" aria-label="Questions from children">
        <div className="mr-eyebrow dark">Take a question ({questions.length})</div>
        {questions.length === 0 && <div className="mr-dim">When a child asks their teacher a question on their tablet, it appears here. Tap one and the AI teacher answers on the board.</div>}
        {questions.map((q) => {
          const state = pending[q.id];
          return (
            <div key={q.id} className="tc-q">
              <div className="tc-q-text"><b>{q.first_name}</b>: {q.held ? 'This message needs you. Please talk to the child.' : q.text}</div>
              <div className="mr-row">
                {!q.held && <button className="mr-btn primary" disabled={state === 'busy'} onClick={() => ctl('answer_question', { id: q.id, text: q.text, lang: q.lang, student_id: q.student_id })}>{state === 'busy' ? 'Answering…' : state === 'failed' ? 'Try again' : 'Take this question'}</button>}
                <button className="mr-btn" onClick={() => ctl('dismiss_question', { id: q.id })}>{q.held ? 'Done' : 'Skip'}</button>
              </div>
            </div>
          );
        })}
      </section>
    </>
  );
}
