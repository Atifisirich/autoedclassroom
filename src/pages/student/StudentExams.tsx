// Exam list. A student only ever sees their own marks here.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type ExamSummary } from '../../lib/api';
import { Empty, ErrorNote, Loading, Page, fmtDate, fmtTime, useLoad } from '../../ui/kit';
import { NoStudent, useStudent } from './common';
import { tr } from './strings';

function myState(e: ExamSummary): 'open' | 'resume' | 'soon' | 'done' | 'results' | 'missed' {
  const mine = e.my?.status ?? '';
  const handedIn = ['submitted', 'graded', 'verified', 'auto_submitted', 'released'].includes(mine);
  if (e.status === 'results_released') return 'results';
  if (handedIn) return 'done';
  if (e.status === 'live') return mine && mine !== 'not_started' ? 'resume' : 'open';
  if (e.status === 'closed') return 'missed';
  return 'soon';
}

/** Question-by-question review, shown only if the school sends it with the released result. */
function Review({ my }: { my: any }) {
  const rows: any[] = Array.isArray(my?.review) ? my.review : Array.isArray(my?.results) ? my.results : Array.isArray(my?.questions) ? my.questions : [];
  if (!rows.length) return <div className="small muted">Your teacher will go through the paper with you in class.</div>;
  return (
    <table className="table">
      <thead><tr><th>#</th><th>Question</th><th>Marks</th><th>Feedback</th></tr></thead>
      <tbody>{rows.map((r, i) => (
        <tr key={r.id ?? i}><td>{i + 1}</td><td>{r.text ?? r.question ?? ''}{r.your_answer != null && <div className="small muted">Your answer: {typeof r.your_answer === 'object' ? r.your_answer.final ?? '' : String(r.your_answer)}</div>}</td>
          <td style={{ whiteSpace: 'nowrap' }}>{r.marks ?? '—'}{r.max != null ? ` / ${r.max}` : ''}</td><td>{r.feedback ?? ''}</td></tr>
      ))}</tbody>
    </table>
  );
}

export default function StudentExams() {
  const s = useStudent();
  const L = s.lang;
  const { data, error, loading } = useLoad(() => (s.studentId ? api.examsForStudent(s.studentId) : Promise.resolve([] as ExamSummary[])), [s.studentId]);
  const [open, setOpen] = useState<string | null>(null);
  if (!s.studentId) return <Page title="Exams"><NoStudent /></Page>;
  const extra = s.prefs?.extra_time_pct ?? 0;
  const upcoming = (data ?? []).filter((e) => (e.status === 'scheduled' || e.status === 'live') && e.starts_at && new Date(e.ends_at ?? e.starts_at).getTime() > Date.now()).sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)));
  return (
    <Page title={tr('exams.title', L)} sub="Your exams and your own results.">
      <ErrorNote error={error} />
      {extra > 0 && <div className="banner ok" style={{ marginBottom: 12 }}>Your exams include {extra}% extra time. The clock in the exam already counts it.</div>}
      {upcoming.length > 0 && (
        <div className="card" style={{ marginBottom: 12 }} aria-label="Upcoming exams">
          <h2 style={{ marginBottom: 6 }}>Upcoming exams</h2>
          <div className="stu-list">{upcoming.map((e) => <div key={e.id}><b>{e.title}</b> · {e.subject}<div className="small muted">{fmtDate(e.starts_at)}, {fmtTime(e.starts_at)} · {e.duration_min} minutes · {e.max_marks} marks</div>{!!e.syllabus?.length && <div className="small">Syllabus: {e.syllabus.map((x) => x.name).join(', ')}</div>}</div>)}</div>
        </div>)}
      {loading && !data ? <Loading what="Finding your exams" /> : (data ?? []).length === 0 ? <div className="card"><Empty>{tr('home.exams.none', L)}</Empty></div> : (
        <div className="stu-list">
          {(data ?? []).map((e) => {
            const st = myState(e);
            return (
              <div key={e.id} className="card">
                <div className="row between wrap">
                  <div>
                    <h2 style={{ marginBottom: 2 }}>{e.title}</h2>
                    <div className="small muted">{e.subject} · {e.n_questions} questions · {e.duration_min} minutes · {e.max_marks} marks{e.starts_at ? ` · ${fmtDate(e.starts_at)} ${fmtTime(e.starts_at)}` : ''}</div>
                  </div>
                  <div className="row wrap">
                    {st === 'open' && <Link className="btn primary stu-big" to={`/student/exam/${e.id}`}>{tr('exam.start', L)}</Link>}
                    {st === 'resume' && <Link className="btn primary stu-big" to={`/student/exam/${e.id}`}>{tr('exam.resume', L)}</Link>}
                    {st === 'soon' && <span className="pill">Coming up</span>}
                    {st === 'done' && <span className="pill blue">Handed in — results soon</span>}
                    {st === 'missed' && <span className="pill">Closed</span>}
                    {st === 'results' && (
                      <>
                        {e.my?.final_marks != null ? <span style={{ fontSize: 22, fontWeight: 700 }}>{e.my.final_marks} / {e.my.max_marks ?? e.max_marks}</span> : <span className="pill">No paper handed in</span>}
                        {e.my && <button className="btn stu-big" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id}>{open === e.id ? 'Hide' : 'Look at my paper'}</button>}
                      </>
                    )}
                  </div>
                </div>
                {st === 'results' && open === e.id && <div style={{ marginTop: 12 }}><Review my={e.my} /></div>}
              </div>
            );
          })}
        </div>
      )}
    </Page>
  );
}
