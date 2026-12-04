// Worksheet list. Levels are shown neutrally as Practice A / B / C — never as "support".
import { Link } from 'react-router-dom';
import { api, type AssignmentSummary } from '../../lib/api';
import { Empty, ErrorNote, Loading, Page, fmtDate, useLoad } from '../../ui/kit';
import { NoStudent, useStudent } from './common';
import { levelLabel, statusLabel } from './helpers';
import { tr } from './strings';

export default function StudentWorksheets() {
  const s = useStudent();
  const L = s.lang;
  const { data, error, loading } = useLoad(() => (s.studentId ? api.assignments(s.studentId) : Promise.resolve([] as AssignmentSummary[])), [s.studentId]);
  if (!s.studentId) return <Page title="Worksheets"><NoStudent /></Page>;
  const todo = (data ?? []).filter((a) => a.status === 'assigned');
  const done = (data ?? []).filter((a) => a.status !== 'assigned');
  const row = (a: AssignmentSummary) => {
    const st = statusLabel(a.status);
    return (
      <Link key={a.assignment_id} to={`/student/worksheet/${a.assignment_id}`} className="stu-item">
        <div className="grow">
          <div className="bold">{a.title}</div>
          <div className="small muted">{a.subject ?? ''}{a.subject ? ' · ' : ''}{a.n_questions} questions{a.due_on && a.status === 'assigned' ? ` · ${tr('due', L)} ${fmtDate(a.due_on)}` : ''}</div>
        </div>
        <div className="row wrap" style={{ justifyContent: 'flex-end' }}>
          {a.marks != null && a.max_marks != null && <span className="bold">{a.marks} / {a.max_marks}</span>}
          <span className="pill blue">{levelLabel(a.level)}</span>
          <span className={`pill ${st.tone}`}>{st.text}</span>
        </div>
      </Link>
    );
  };
  return (
    <Page title={tr('ws.title', L)} sub="Practice made for you from today's lessons.">
      <ErrorNote error={error} />
      {loading && !data ? <Loading what="Finding your worksheets" /> : (
        <div className="col gap-lg">
          <div><h2>To do</h2>{todo.length ? <div className="stu-list">{todo.map(row)}</div> : <div className="card"><Empty>{tr('home.pending.none', L)}</Empty></div>}</div>
          {done.length > 0 && <div><h2>Done</h2><div className="stu-list">{done.map(row)}</div></div>}
        </div>
      )}
    </Page>
  );
}
