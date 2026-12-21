// "Strong / Fix / Do" card: kind, personal, in the child's language. Used on worksheet results and on Home.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type FeedbackCard } from '../../lib/api';
import { dayName } from '../../shared/homework/card';
import { tr, type Lang } from './strings';

export function FeedbackCardView({ card, compact = false }: { card: FeedbackCard; compact?: boolean }) {
  const L = card.lang;
  return (
    <div className="card fb-card col" aria-label={tr('fb.title', L)}>
      <div className="row between wrap"><span className="bold">{card.subject ?? tr('fb.title', L)}</span></div>
      <div className="fb-row good"><span className="fb-tag">💪 {tr('fb.strong', L)}</span><ul>{card.strengths.slice(0, compact ? 1 : 3).map((t, i) => <li key={i}>{t}</li>)}</ul></div>
      <div className="fb-row fix"><span className="fb-tag">🔧 {tr('fb.fix', L)}</span><ul>{card.fix.slice(0, compact ? 1 : 3).map((t, i) => <li key={i}>{t}</li>)}</ul></div>
      <div className="fb-row do"><span className="fb-tag">✅ {tr('fb.do', L)}</span><ul>{card.do_next.slice(0, compact ? 2 : 3).map((t, i) => <li key={i}>{t}</li>)}</ul></div>
      {card.recheck_on && <div className="small muted">🗓 {tr('fb.recheck', L, { day: dayName(card.recheck_on, L) })}</div>}
      {card.practice_set_id && <div><Link className="btn primary stu-big" to={`/student/practice/${card.practice_set_id}`}>{tr('fb.practice', L)} →</Link></div>}
    </div>
  );
}

/** Asks the server for the card of a submission (it is written once, then re-read). Shows nothing while marks wait for the teacher. */
export function SubmissionCard({ submissionId, lang }: { submissionId: string | null | undefined; lang: Lang }) {
  const [card, setCard] = useState<FeedbackCard | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle');
  useEffect(() => {
    if (!submissionId) return;
    let alive = true; setState('loading');
    api.feedbackCard({ submission_id: submissionId, lang }).then((r) => { if (alive) { setCard(r.card); setState('done'); } }).catch(() => { if (alive) setState('done'); });
    return () => { alive = false; };
  }, [submissionId, lang]);
  if (state === 'loading') return <div className="card tint small muted" style={{ marginBottom: 16 }} role="status">{tr('fb.loading', lang)}</div>;
  return card ? <div style={{ marginBottom: 16 }}><FeedbackCardView card={card} /></div> : null;
}
