// "My day": everything a student needs at a glance. No comparisons with classmates anywhere on this page.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { FeedbackCardView } from './FeedbackCardView';
import { Bar, ErrorNote, Loading, Page, fmtDate, fmtTime, useAction, useLoad } from '../../ui/kit';
import { LangSwitch, NoStudent, loadHome, useStudent } from './common';
import { firstName, goalFraction, goalLine, greeting, levelLabel } from './helpers';
import { tr } from './strings';

const MOODS: { v: number; face: string; label: string }[] = [
  { v: 1, face: '😢', label: 'Very sad' }, { v: 2, face: '🙁', label: 'A bit low' }, { v: 3, face: '😐', label: 'Okay' }, { v: 4, face: '🙂', label: 'Good' }, { v: 5, face: '😄', label: 'Great' },
];

export default function StudentHome() {
  const s = useStudent();
  const [moodDone, setMoodDone] = useState(false);
  const [run, busy, moodErr] = useAction();
  const today = useLoad(() => (s.studentId ? api.studentToday(s.studentId) : Promise.resolve(null)), [s.studentId]);
  if (!s.studentId) return <Page title="My day"><NoStudent /></Page>;
  if (s.loading && !s.home) return <Loading what="Getting your day ready" />;
  const h = s.home;
  if (!h) return <Page title={tr('home.title', s.lang)}><ErrorNote error={s.error ?? 'Could not load your day.'} /><button className="btn stu-big" onClick={() => void s.reload()}>Try again</button></Page>;
  const L = s.lang;
  const maxHouse = Math.max(1, ...h.house_board.map((x) => x.points));
  const upcoming = h.exams.filter((e) => e.status === 'scheduled' || e.status === 'live');
  const sendMood = (v: number) => run(async () => { await api.moodCheckin(s.studentId!, v); setMoodDone(true); void loadHome(s.studentId!, true).catch(() => undefined); /* so it is not asked again today */ });

  return (
    <Page title={`${tr(`hi.${greeting(new Date().getHours())}`, L)}, ${firstName(h.student.name)}!`} sub={`${h.student.section}${h.student.house ? ` · ${h.student.house} house` : ''}`} actions={<LangSwitch lang={L} onChange={s.setLang} />}>
      {h.live && (
        <Link to="/student/live" className="stu-live-card">
          <div className="row"><span className="stu-live-dot" aria-hidden /><div><h2>{tr('home.live', L)}</h2><div>{h.live.subject ? `${h.live.subject} · ` : ''}{tr('home.live.sub', L)}</div></div></div>
          <span className="btn stu-big" aria-hidden>→</span>
        </Link>
      )}

      {h.mood_today == null && (
        <div className="card tint" style={{ marginBottom: 16 }}>
          {moodDone ? <div className="bold">{tr('home.mood.thanks', L)} 💙</div> : (
            <>
              <h2>{tr('home.mood', L)}</h2>
              <div className="stu-moods">{MOODS.map((m) => <button key={m.v} className="stu-mood" disabled={busy} aria-label={m.label} title={m.label} onClick={() => void sendMood(m.v)}>{m.face}</button>)}</div>
              <ErrorNote error={moodErr} />
            </>
          )}
        </div>
      )}

      {today.data && (
        <div className="grid c2" style={{ marginBottom: 16 }}>
          <div className="card">
            <h2>{tr('today.title', L)}</h2>
            {today.data.timetable.length === 0 ? <div className="muted">{tr('today.none', L)}</div> : (
              <div className="col gap-sm">{today.data.timetable.map((t, i) => (
                <div key={i} className="stu-slot"><span className="bold">{t.start_time}–{t.end_time}</span><span><span className="bold">{t.subject}</span> <span className="small muted">· {t.teacher_name}</span></span></div>
              ))}</div>
            )}
          </div>
          <div className="card">
            <h2>{tr('taught.title', L)}</h2>
            {today.data.taught.length === 0 ? <div className="muted">{tr('taught.none', L)}</div> : (
              <div className="col">{today.data.taught.map((t) => (
                <div key={t.session_id}><div className="bold">{t.subject ? `${t.subject}: ` : ''}{t.title}</div>{t.recap.length > 0 && <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{t.recap.slice(0, 3).map((r, i) => <li key={i}>{r}</li>)}</ul>}</div>
              ))}</div>
            )}
          </div>
          <div className="card">
            <h2>{tr('due.title', L)}</h2>
            {today.data.due.length === 0 && today.data.practice.length === 0 ? <div className="muted">{tr('due.none', L)}</div> : (
              <div className="stu-list">
                {today.data.due.slice(0, 5).map((a) => (
                  <Link key={a.assignment_id} to={`/student/worksheet/${a.assignment_id}`} className="stu-item"><div><div className="bold">{a.title}</div><div className="small muted">{a.subject ?? ''}{a.due_on ? ` · ${tr('due', L)} ${fmtDate(a.due_on)}` : ''}</div></div><span className="pill blue">{levelLabel(a.level)}</span></Link>
                ))}
                {today.data.practice.map((p) => (
                  <Link key={p.id} to={`/student/practice/${p.id}`} className="stu-item"><div><div className="bold">{p.title}</div><div className="small muted">{tr('prac.open', L)} · {fmtDate(p.recheck_on)}</div></div>{p.check_due ? <span className="pill amber">{tr('prac.checkdue', L)}</span> : <span className="pill">{tr('prac.title', L)}</span>}</Link>
                ))}
              </div>
            )}
          </div>
          <div className="card">
            <h2>{tr('fb.title', L)}</h2>
            {today.data.cards.length === 0 ? <div className="muted">{tr('fb.none', L)}</div> : <FeedbackCardView card={today.data.cards[0]} compact />}
          </div>
        </div>
      )}

      <div className="grid c2">
        <div className="card">
          <h2>{tr('home.pending', L)}</h2>
          {h.pending.length === 0 ? <div className="muted">{tr('home.pending.none', L)}</div> : (
            <div className="stu-list">
              {h.pending.map((a) => (
                <Link key={a.assignment_id} to={`/student/worksheet/${a.assignment_id}`} className="stu-item">
                  <div><div className="bold">{a.title}</div><div className="small muted">{a.subject ?? ''}{a.due_on ? ` · ${tr('due', L)} ${fmtDate(a.due_on)}` : ''} · {a.n_questions} questions</div></div>
                  <span className="pill blue">{levelLabel(a.level)}</span>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h2>{tr('home.goals', L)}</h2>
          {h.goals.length === 0 ? <div className="muted">{tr('home.goals.none', L)}</div> : (
            <div className="col">
              {h.goals.map((g) => (
                <div key={g.id}>
                  <div className="row between"><span className="bold">{goalLine(g)}</span>{g.target > 0 && g.done >= g.target && <span aria-label="Done">✅</span>}</div>
                  <Bar value={goalFraction(g)} tone={g.target > 0 && g.done >= g.target ? 'green' : undefined} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="row gap-lg wrap">
            <div className="stat"><span className="v">🔥 {h.stats.streak_days}</span><span className="l">{tr('home.streak', L)}</span></div>
            <div className="stat"><span className="v">⭐ {h.stats.points}</span><span className="l">{tr('home.points', L)}</span></div>
          </div>
          <h3 style={{ marginTop: 14 }}>{tr('home.badges', L)}</h3>
          {h.stats.badges.length === 0 ? <div className="muted small">Your first badge is waiting — finish a worksheet to earn it.</div>
            : <div className="row wrap">{h.stats.badges.map((b) => <span key={b} className="stu-badge">🏅 {b}</span>)}</div>}
        </div>

        <div className="card">
          <h2>{tr('home.houses', L)}</h2>
          {h.house_board.length === 0 ? <div className="muted">House points will show here.</div> : (
            <div className="col">
              {h.house_board.map((x) => (
                <div key={x.house} className="stu-house">
                  <span className={x.house === h.student.house ? 'bold' : ''}>{x.house}{x.house === h.student.house ? ' (yours)' : ''}</span>
                  <Bar value={x.points / maxHouse} tone={x.house === h.student.house ? 'green' : undefined} />
                  <span className="small" style={{ textAlign: 'right' }}>{x.points}</span>
                </div>
              ))}
              <div className="tiny muted">Points are earned together by each house.</div>
            </div>
          )}
        </div>

        <div className="card">
          <h2>{tr('home.exams', L)}</h2>
          {upcoming.length === 0 ? <div className="muted">{tr('home.exams.none', L)}</div> : (
            <div className="stu-list">
              {upcoming.map((e) => (
                <Link key={e.id} to="/student/exams" className="stu-item">
                  <div><div className="bold">{e.title}</div><div className="small muted">{e.subject} · {e.duration_min} min{e.starts_at ? ` · ${fmtDate(e.starts_at)} ${fmtTime(e.starts_at)}` : ''}</div></div>
                  {e.status === 'live' ? <span className="pill green">Open now</span> : <span className="pill">Coming up</span>}
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="row between"><h2>{tr('home.notes', L)}</h2><Link to="/student/notes" className="btn sm">{tr('open', L)}</Link></div>
          {h.notes.length === 0 ? <div className="muted">{tr('home.notes.none', L)}</div> : (
            <div className="stu-list">
              {h.notes.slice(0, 4).map((n) => (
                <Link key={n.id} to={`/student/notes?note=${n.id}`} className="stu-item">
                  <div><div className="bold">{n.title}</div><div className="small muted">{n.subject ?? 'My notes'} · {fmtDate(n.created_at)}</div></div>
                  {n.kind === 'auto' && <span className="pill purple">Class recap</span>}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </Page>
  );
}
