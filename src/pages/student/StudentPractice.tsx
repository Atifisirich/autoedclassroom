// A short practice set for one weak skill (made after a feedback card). Marks come from the server; mastery moves once.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { ErrorNote, Loading, Page, useAction, useLoad } from '../../ui/kit';
import { Celebrate, NoStudent, QuestionInput, QuestionText, useStudent } from './common';
import { buildAnswers, isAnswered, type DraftAnswer } from './helpers';
import { tr } from './strings';

export default function StudentPractice() {
  const { setId = '' } = useParams();
  const s = useStudent(); const L = s.lang;
  const { data, error, loading } = useLoad(() => api.practiceSet(setId), [setId]);
  const [drafts, setDrafts] = useState<Record<string, DraftAnswer>>({});
  const [result, setResult] = useState<Awaited<ReturnType<typeof api.practiceSubmit>> | null>(null);
  const [run, busy, err] = useAction();
  if (!s.studentId) return <Page title={tr('prac.title', L)}><NoStudent /></Page>;
  if (loading && !data) return <Loading what={tr('prac.title', L)} />;
  if (!data) return <Page title={tr('prac.title', L)}><ErrorNote error={error ?? '—'} /><Link className="btn stu-big" to="/student">←</Link></Page>;
  const items = data.items; const answers = buildAnswers(items, drafts);
  const done = result ?? (data.status === 'done' ? { correct: data.correct ?? 0, total: data.total ?? items.length, results: [] as { id: string; correct: boolean; feedback: string }[] } : null);
  const submit = () => run(async () => { setResult(await api.practiceSubmit({ practice_set_id: setId, answers })); window.scrollTo({ top: 0 }); });
  return (
    <Page title={data.title} sub={tr('prac.sub', L)} actions={<Link className="btn stu-big" to="/student/skills">← {tr('prog.title', L)}</Link>}>
      {done && <div className="card good" style={{ marginBottom: 16 }}><Celebrate>{tr('prac.result', L, { n: done.correct, m: done.total })}<div className="small" style={{ fontWeight: 500 }}>{tr('prac.done', L)}</div></Celebrate></div>}
      {items.map((q, i) => {
        const r = done?.results.find((x) => x.id === q.id);
        return (
          <div key={q.id} className="card ws-q">
            <QuestionText q={q} n={i + 1} prefs={s.prefs} lang={L} />
            {done ? (r && <div className={`pill ${r.correct ? 'green' : 'amber'}`} style={{ marginTop: 8 }}>{r.correct ? '✓' : '✗'} {r.feedback}</div>)
              : <QuestionInput q={q} draft={drafts[q.id]} onChange={(d) => setDrafts((all) => ({ ...all, [q.id]: d }))} lang={L} disabled={busy} />}
          </div>
        );
      })}
      <ErrorNote error={err} />
      {!done && <div className="ws-submitbar"><button className="btn primary stu-big" disabled={busy || !items.some((q) => isAnswered(answers[q.id]))} onClick={() => void submit()}>{tr('prac.submit', L)}</button></div>}
    </Page>
  );
}
