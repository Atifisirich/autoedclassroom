// Live invigilator board for the Facilitator: one tile per student (online / lock / face / last seen / flags), tap for detail,
// "pause student" and "give extra time". Everything shown is a prompt for a conversation, never a verdict.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Empty, ErrorNote, Modal, Stat, useAction } from '../ui/kit';
import { PROCTOR_LABEL } from '../pages/staff/lib';
import { PRESENCE_LABEL, boardSummary, faceLabel, lastSeenLabel, lockLabel, scoreRow, sortBoard, type ScoredRow } from './board';
import { staffExamApi, type BoardData } from './rpc';
import { scoreEvents, similarityStrength, LEVEL_LABEL, type SimilarityPair } from './signals';
import './invigilator.css';

const TONE: Record<string, string> = { none: '', low: 'blue', medium: 'amber', high: 'red' };
const KIND_TEXT = (k: string) => PROCTOR_LABEL[k] ?? k.replace(/_/g, ' ');

export default function InvigilatorBoard({ examId, pollMs = 5000 }: { examId: string; pollMs?: number }) {
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [sim, setSim] = useState<SimilarityPair[] | null>(null);
  const [run, busy, actionError] = useAction();

  const load = useCallback(async () => { try { setData(await staffExamApi.summary(examId)); setError(null); } catch (e: any) { setError(String(e?.message ?? e)); } }, [examId]);
  useEffect(() => { void load(); const id = window.setInterval(() => { if (!document.hidden) void load(); }, pollMs); return () => window.clearInterval(id); }, [load, pollMs]);

  const rows = useMemo(() => sortBoard((data?.students ?? []).map(scoreRow)), [data]);
  const sum = boardSummary(rows);
  const current = rows.find((r) => r.student_id === open) ?? null;

  return (
    <div className="inv">
      <ErrorNote error={error ?? actionError} />
      <div className="grid c4" style={{ marginBottom: 12 }}>
        <Stat label="Online" value={`${sum.online} / ${sum.total}`} hint={sum.offline ? `${sum.offline} not heard from` : 'All tablets reporting'} />
        <Stat label="Handed in" value={sum.submitted} /><Stat label="Not started" value={sum.notStarted} />
        <Stat label="Worth a look" value={sum.look} hint="Review flags, not proof" />
      </div>
      {rows.length === 0 ? <Empty>No students found for this exam.</Empty> : (
        <div className="inv-grid">
          {rows.map((r) => <Tile key={r.student_id} r={r} onOpen={() => setOpen(r.student_id)} />)}
        </div>
      )}
      <div className="row wrap" style={{ marginTop: 14 }}>
        <button className="btn" disabled={busy} onClick={() => void run(async () => setSim(await staffExamApi.similarity(examId)))}>Check same wrong answers</button>
        <span className="small muted">Compares wrong answers between students who have handed in. A reason to look, not proof.</span>
      </div>
      {sim && <Similarity pairs={sim} />}
      {current && <Detail r={current} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
}

function Tile({ r, onOpen }: { r: ScoredRow; onOpen: () => void }) {
  const lock = lockLabel(r.live);
  return (
    <button className={`inv-tile ${r.presence} lvl-${r.review.level}`} onClick={onOpen} aria-label={`${r.name}: ${PRESENCE_LABEL[r.presence]}. ${LEVEL_LABEL[r.review.level]}.`}>
      <div className="row between"><b>{r.name}</b>{r.seat && <span className="small muted">Seat {r.seat}</span>}</div>
      <div className="row wrap" style={{ gap: 6 }}>
        <span className={`pill ${r.presence === 'online' ? 'green' : r.presence === 'offline' ? 'amber' : ''}`}>{PRESENCE_LABEL[r.presence]}</span>
        {r.presence !== 'not_started' && r.presence !== 'submitted' && <span className={`pill ${lock === 'secure' ? 'green' : lock === 'unknown' ? '' : 'amber'}`}>{lock === 'secure' ? '🔒 Locked' : lock === 'practice' ? 'Browser (not secure)' : lock === 'unlocked' ? 'Not locked' : 'Lock unknown'}</span>}
      </div>
      {(r.presence === 'online' || r.presence === 'offline' || r.presence === 'paused') && (
        <div className="small muted">{faceLabel(r.live?.face)} · {r.live?.answered ?? 0} answered · seen {lastSeenLabel(r.last_seen_ms_ago)}{r.extra_minutes ? ` · +${r.extra_minutes} min` : ''}</div>
      )}
      {r.review.score > 0 && <div className={`inv-flag ${TONE[r.review.level]}`}>{LEVEL_LABEL[r.review.level]} · {r.review.score}</div>}
    </button>
  );
}

function Detail({ r, onClose, onChanged }: { r: ScoredRow; onClose: () => void; onChanged: () => Promise<void> }) {
  const [events, setEvents] = useState<{ kind: string; at: string; detail: Record<string, any> }[] | null>(null);
  const [run, busy, error] = useAction();
  const sid = r.exam_session_id;
  useEffect(() => { if (sid) void staffExamApi.events(sid).then(setEvents).catch(() => setEvents([])); }, [sid, r.counts]);
  const review = useMemo(() => (events ? scoreEvents(events, !!r.live?.practice) : r.review), [events, r]);
  const act = (f: () => Promise<unknown>) => void run(async () => { await f(); await onChanged(); });
  const live = r.presence === 'online' || r.presence === 'offline' || r.presence === 'paused';
  return (
    <Modal title={r.name} onClose={onClose}>
      <ErrorNote error={error} />
      <p className="small muted">{PRESENCE_LABEL[r.presence]} · {lockLabel(r.live) === 'secure' ? 'Locked' : lockLabel(r.live) === 'practice' ? 'Browser, not secure' : 'Lock not confirmed'} · {faceLabel(r.live?.face)} · seen {lastSeenLabel(r.last_seen_ms_ago)}</p>
      {sid && live && (
        <div className="row wrap" style={{ marginBottom: 12 }}>
          <button className="btn" disabled={busy} onClick={() => act(() => staffExamApi.pause(sid, !r.paused, r.paused ? 'resumed' : 'paused by invigilator'))}>{r.paused ? 'Resume student' : 'Pause student'}</button>
          {[5, 10, 15].map((m) => <button key={m} className="btn" disabled={busy} onClick={() => act(() => staffExamApi.extend(sid, m, 'extra time from invigilator'))}>+{m} min</button>)}
        </div>
      )}
      <h3 style={{ margin: '4px 0' }}>{LEVEL_LABEL[review.level]} ({review.score}/100)</h3>
      <p className="small">{review.summary}</p>
      {review.reasons.length > 0 && <ul className="dk-list small">{review.reasons.map((x) => <li key={x.kind}>{x.text} <span className="muted">(+{x.points})</span></li>)}</ul>}
      {review.caveats.length > 0 && <p className="tiny muted">Possible innocent reasons: {review.caveats.join(' ')}</p>}
      <h4 style={{ margin: '12px 0 4px' }}>What was recorded</h4>
      {!events ? <p className="small muted">Loading…</p> : events.length === 0 ? <p className="small muted">Nothing recorded.</p> : (
        <ul className="dk-list small inv-events">{[...events].reverse().slice(0, 80).map((e, i) => <li key={i}>{new Date(e.at).toLocaleTimeString('en-IN')} — {KIND_TEXT(e.kind)}{e.detail?.ms ? ` (${Math.round(e.detail.ms / 1000)} s)` : ''}{e.detail?.minutes ? ` (+${e.detail.minutes} min)` : ''}</li>)}</ul>
      )}
      <p className="tiny muted">These signals only help you decide whom to talk to. No marks are changed and nobody is penalised automatically.</p>
    </Modal>
  );
}

function Similarity({ pairs }: { pairs: SimilarityPair[] }) {
  if (!pairs.length) return <div className="banner ok" style={{ marginTop: 10 }}>No pairs with a suspicious number of identical wrong answers.</div>;
  return (
    <div className="card" style={{ marginTop: 10 }}>
      <h3 style={{ marginTop: 0 }}>Same wrong answers</h3>
      <table className="table"><thead><tr><th>Students</th><th>Seats</th><th>Same wrong</th><th>Chance would give</th><th>Strength</th></tr></thead>
        <tbody>{pairs.map((p, i) => (
          <tr key={i}><td className="bold">{p.name_a} &amp; {p.name_b}</td><td>{p.seat_a ?? '—'} / {p.seat_b ?? '—'}</td><td>{p.same_wrong} of {Math.min(p.wrong_a, p.wrong_b)}</td><td>{p.expected_by_chance}</td>
            <td><span className={`pill ${similarityStrength(p) === 'strong' ? 'red' : similarityStrength(p) === 'notable' ? 'amber' : ''}`}>{similarityStrength(p)}</span></td></tr>))}</tbody></table>
      <p className="tiny muted">Two students who studied together can make the same mistakes. Check seating and talk to them before drawing any conclusion.</p>
    </div>
  );
}
