// "My skill map": what I can do, what is nearly there, what needs practice — compared only with my own past.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type SkillMap, type SkillMapTopic } from '../../lib/api';
import { Bar, Empty, ErrorNote, Loading, Page, Tabs, fmtDate, useLoad } from '../../ui/kit';
import { NoStudent, useStudent } from './common';
import { kindPattern, masteryLabel, trendPoints, trendSentence } from './helpers';
import { tr } from './strings';

const SRC_LABEL: Record<string, string> = { worksheet: 'Worksheet', poll: 'Class question', exam: 'Exam', fixit: 'Fix-it practice', tutor: 'Tutor practice', practice: 'Practice' };

function Trend({ trend }: { trend: SkillMap['trend'] }) {
  const W = 520; const H = 160;
  const pts = trendPoints(trend, W, H, 22);
  return (
    <div>
      {pts.length >= 2 ? (
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxWidth: 620 }} role="img" aria-label="Your accuracy week by week">
          {[0, 0.5, 1].map((v) => { const y = 22 + (1 - v) * (H - 44); return <g key={v}><line x1={22} x2={W - 22} y1={y} y2={y} stroke="#e2e6eb" /><text x={2} y={y + 4} fontSize={10} fill="#66727f">{v * 100}%</text></g>; })}
          <polyline fill="none" stroke="#2f6fed" strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" points={pts.map((p) => `${p.x},${p.y}`).join(' ')} />
          {pts.map((p, i) => <g key={i}><circle cx={p.x} cy={p.y} r={5} fill="#2f6fed" /><text x={p.x} y={H - 4} fontSize={10} textAnchor="middle" fill="#66727f">{fmtDate(p.week)}</text></g>)}
        </svg>
      ) : null}
      <div className="bold" style={{ marginTop: 6 }}>{trendSentence(trend)}</div>
      <div className="tiny muted">This line is only about you: this week compared with your earlier weeks.</div>
    </div>
  );
}

export default function StudentSkills() {
  const s = useStudent();
  const L = s.lang;
  const { data, error, loading } = useLoad(() => (s.studentId ? api.skillMap(s.studentId) : Promise.resolve(null)), [s.studentId]);
  const profile = useLoad(() => (s.studentId ? api.studentProfileMe(s.studentId) : Promise.resolve(null)), [s.studentId]);
  const [subject, setSubject] = useState<string>('');
  const [topic, setTopic] = useState<SkillMapTopic | null>(null);
  const subjects = data?.subjects ?? [];
  const current = useMemo(() => subjects.find((x) => x.subject === subject) ?? subjects[0] ?? null, [subjects, subject]);
  if (!s.studentId) return <Page title="My skill map"><NoStudent /></Page>;
  if (loading && !data) return <Loading what="Drawing your skill map" />;
  const patterns = (data?.error_patterns ?? []).filter((p) => !current || !p.subject || p.subject === current.subject);

  return (
    <Page title={tr('skills.title', L)} sub="Every answer you give helps this map show what to practise next.">
      <ErrorNote error={error} />
      {profile.data && (
        <div className="grid c2" style={{ marginBottom: 16 }}>
          <div className="card">
            <div className="row between wrap"><h2>{tr('prog.skills', L)}</h2><span className="pill blue">{tr(`level.${profile.data.level}` as 'level.core', L)}</span></div>
            {profile.data.skills.length === 0 ? <div className="muted">{tr('prog.none', L)}</div> : (
              <div className="col">{profile.data.skills.map((k) => (
                <div key={k.node_id} className="skill-bar-row"><span className="small bold">{k.name}</span><Bar value={k.score} tone={k.status === 'mastered' ? 'green' : k.status === 'shaky' ? 'amber' : 'red'} /><span className="small muted">{masteryLabel(k.status)}</span></div>
              ))}</div>
            )}
          </div>
          <div className="card">
            <h2>{tr('prog.workon', L)}</h2>
            {profile.data.work_on.length === 0 ? <div className="muted">{tr('prog.workon.none', L)}</div> : (
              <div className="stu-list">{profile.data.work_on.map((w) => (
                <Link key={w.node_id} to="/student/tutor" className="stu-item"><div><div className="bold">{w.name}</div><div className="small muted">{w.subject}</div></div><span className="btn sm">→</span></Link>
              ))}</div>
            )}
          </div>
        </div>
      )}
      {!data || subjects.length === 0 ? <div className="card"><Empty>Your map will fill in as you answer questions in class and on worksheets.</Empty></div> : (
        <div className="col gap-lg">
          {subjects.length > 1 && <Tabs tabs={subjects.map((x) => ({ id: x.subject, label: x.subject }))} value={current?.subject ?? ''} onChange={(v) => { setSubject(v); setTopic(null); }} />}
          <div className="skill-legend">
            <span><i style={{ background: 'var(--green)' }} />{masteryLabel('mastered')}</span><span><i style={{ background: 'var(--amber)' }} />{masteryLabel('shaky')}</span>
            <span><i style={{ background: 'var(--red)' }} />{masteryLabel('weak')}</span><span><i style={{ background: '#b9c4d2' }} />{masteryLabel('not_started')}</span>
          </div>

          {current?.chapters.map((ch) => (
            <div key={ch.id} className="card">
              <h2>{ch.name}</h2>
              <div className="row wrap">
                {ch.topics.map((t) => <button key={t.id} className={`skill-chip ${t.status} ${topic?.id === t.id ? 'on' : ''}`} aria-pressed={topic?.id === t.id} aria-label={`${t.name}: ${masteryLabel(t.status)}`} onClick={() => setTopic(topic?.id === t.id ? null : t)}>{t.name}</button>)}
                {ch.topics.length === 0 && <span className="muted small">No topics yet.</span>}
              </div>
              {topic && ch.topics.some((t) => t.id === topic.id) && (
                <div className="card flat" style={{ marginTop: 12, background: '#fafbfc' }}>
                  <div className="row between wrap"><h3 style={{ margin: 0 }}>{topic.name}</h3><span className="bold">{masteryLabel(topic.status)}</span></div>
                  <div className="small muted" style={{ marginBottom: 8 }}>{topic.attempts > 0 ? `You have tried ${topic.attempts} question${topic.attempts === 1 ? '' : 's'} on this.` : 'You have not tried any questions on this yet.'}</div>
                  {topic.evidence.length > 0 && (
                    <ul className="ws-steps">
                      {topic.evidence.map((e, i) => (
                        <li key={i}><span className={`ws-mark ${e.ok ? 'ok' : 'no'}`} aria-label={e.ok ? 'Right' : 'Not yet'}>{e.ok ? '✓' : '✗'}</span>
                          <div><div>{e.q ?? 'Question'}</div><div className="small muted">{e.src ? `${SRC_LABEL[e.src] ?? e.src} · ` : ''}{fmtDate(e.at)}</div></div></li>
                      ))}
                    </ul>
                  )}
                  {topic.status !== 'mastered' && s.home?.home_tutor && <div style={{ marginTop: 10 }}><Link className="btn" to="/student/tutor">Practise this with my tutor</Link></div>}
                </div>
              )}
            </div>
          ))}

          <div className="grid c2">
            <div className="card">
              <h2>Little things to watch</h2>
              {patterns.length === 0 ? <div className="muted">No repeated slips spotted. Keep going!</div>
                : <ul style={{ margin: 0, paddingLeft: 18 }}>{patterns.map((p, i) => <li key={i} style={{ marginBottom: 6 }}>{kindPattern(p.pattern)}</li>)}</ul>}
            </div>
            <div className="card">
              <h2>What to do next</h2>
              {(data.advice?.student ?? []).length === 0 ? <div className="muted">Advice will appear after a few more answers.</div>
                : <ul style={{ margin: 0, paddingLeft: 18 }}>{data.advice.student.map((a, i) => <li key={i} style={{ marginBottom: 6 }}>{a}</li>)}</ul>}
            </div>
          </div>
          <div className="card"><h2>My progress over the weeks</h2><Trend trend={data.trend ?? []} /></div>
        </div>
      )}
    </Page>
  );
}
