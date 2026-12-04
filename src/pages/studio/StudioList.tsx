import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, type SyllabusNode } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Bar, Empty, ErrorNote, Loading, Page, Tabs, fmtDate, useAction, useLoad } from '../../ui/kit';
import { NoAccess } from '../staff/common';
import { SCRIPT_STATUS_LABEL, SCRIPT_STATUS_TONE, bestLessonFor, buildSyllabusTree, coverage, coverageTotal, type TreeNode } from './lib';
import './studio.css';

type Tab = 'lessons' | 'syllabus' | 'flags';
const GRADES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function StatusPill({ status }: { status: string }) { return <span className={`pill ${SCRIPT_STATUS_TONE[status] ?? ''}`}>{SCRIPT_STATUS_LABEL[status] ?? status}</span>; }

export default function StudioList() {
  const { grant, has } = useSession();
  const [tab, setTab] = useState<Tab>('lessons');
  if (!grant || !has('reviewer', 'coordinator', 'principal', 'admin')) return <Page title="Lesson studio"><NoAccess>The lesson studio is for lesson reviewers, coordinators and the principal.</NoAccess></Page>;
  return (
    <Page title="Lesson studio" sub="The AI drafts lessons; a teacher checks every one. Only checked lessons can be taught to a class."
      actions={<Link className="btn" to="/upskilling">Teacher upskilling</Link>}>
      <Tabs<Tab> tabs={[{ id: 'lessons', label: 'Lessons' }, { id: 'syllabus', label: 'Syllabus' }, { id: 'flags', label: 'Flags from class' }]} value={tab} onChange={setTab} />
      {tab === 'lessons' && <Lessons />}
      {tab === 'syllabus' && <Syllabus org={grant.org_id} />}
      {tab === 'flags' && <Flags org={grant.org_id} />}
    </Page>);
}

function Lessons() {
  const [grade, setGrade] = useState(0); const [subject, setSubject] = useState(''); const [status, setStatus] = useState('');
  const { data, error, loading } = useLoad(() => api.scripts({ grade: grade || undefined, status: status || undefined }), [grade, status]);
  const subjects = useMemo(() => [...new Set((data ?? []).map((s) => s.subject))].sort(), [data]);
  const rows = (data ?? []).filter((s) => !subject || s.subject === subject);
  const count = (st: string) => (data ?? []).filter((s) => s.status === st).length;
  return (
    <div className="col">
      <div className="row wrap">
        <select className="input dk-select" value={grade} onChange={(e) => setGrade(Number(e.target.value))} aria-label="Class"><option value={0}>All classes</option>{GRADES.map((g) => <option key={g} value={g}>Class {g}</option>)}</select>
        <select className="input dk-select" value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject"><option value="">All subjects</option>{subjects.map((s) => <option key={s}>{s}</option>)}</select>
        <select className="input dk-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Any status</option>{Object.entries(SCRIPT_STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {!status && data && <span className="small muted">{count('checked')} checked · {count('in_review')} in review · {count('draft')} draft</span>}
      </div>
      <ErrorNote error={error} />
      {loading ? <Loading what="Loading lessons" /> : !rows.length ? <Empty>No lessons match. Open the Syllabus tab to draft one for a topic.</Empty> : (
        <div className="card dk-scroll"><table className="table">
          <thead><tr><th>Lesson</th><th>Class</th><th>Subject</th><th>Status</th><th>Version</th><th>Automatic checks</th><th>Updated</th></tr></thead>
          <tbody>{rows.map((s) => (
            <tr key={s.id}>
              <td><Link to={`/studio/${s.id}`} className="bold">{s.title}</Link>{s.org_id == null && <span className="pill purple" style={{ marginLeft: 8 }}>Shared library</span>}
                {s.review_notes && s.status === 'draft' && <div className="small muted">Reviewer note: {s.review_notes}</div>}</td>
              <td>{s.grade}</td><td>{s.subject}</td><td><StatusPill status={s.status} /></td><td>v{s.version}</td>
              <td>{s.checks?.ok ? <span className="pill green">Passed</span> : <span className="pill red">{s.checks?.errors?.length ?? 0} to fix</span>}{!!s.checks?.warnings?.length && <span className="small muted"> · {s.checks.warnings.length} warnings</span>}</td>
              <td className="small muted">{fmtDate(s.updated_at)}</td>
            </tr>))}</tbody></table></div>)}
    </div>);
}

function Syllabus({ org }: { org: string }) {
  const nav = useNavigate();
  const [board, setBoard] = useState('CBSE'); const [grade, setGrade] = useState(6); const [subject, setSubject] = useState('');
  const nodes = useLoad(() => api.syllabus({ board, grade }), [board, grade]);
  const scripts = useLoad(() => api.scripts({ grade }), [grade]);
  const [run, busy, actionError] = useAction();
  const [working, setWorking] = useState<string | null>(null);
  const all = nodes.data ?? [];
  const subjects = useMemo(() => [...new Set(all.map((n) => n.subject))].sort(), [all]);
  const subj = subjects.includes(subject) ? subject : subjects[0] ?? '';
  const tree = useMemo(() => buildSyllabusTree(all.filter((n) => n.subject === subj)), [all, subj]);
  const cov = useMemo(() => coverage(all, scripts.data ?? []), [all, scripts.data]);
  const total = coverageTotal(cov);

  const generate = (topic: SyllabusNode, chapter?: string) => run(async () => {
    setWorking(topic.id);
    try {
      const g = await api.generateLesson({ org_id: org, node_id: topic.id, topic: topic.name, chapter, grade: topic.grade, subject: topic.subject });
      const row = await api.scriptCreate({ org_id: org, node_id: topic.id, grade: topic.grade, subject: topic.subject, title: g.script?.title || topic.name, script: g.script, checks: g.checks, generated_by: g.provider });
      nav(`/studio/${row.id}`);
    } finally { setWorking(null); }
  });

  const renderTopic = (t: TreeNode<SyllabusNode>, chapter?: string) => {
    const lesson = bestLessonFor(t.id, scripts.data ?? []);
    return (
      <li key={t.id}>
        <div className="dk-tree-topic">
          <span>{t.kind === 'skill' ? <span className="small muted">Skill · </span> : null}{t.name}{t.code && <span className="tiny muted"> {t.code}</span>}{t.kind === 'topic' && <span className="tiny muted"> · {t.est_periods} period{t.est_periods === 1 ? '' : 's'}</span>}</span>
          {t.kind === 'topic' && (<span className="row gap-sm">
            {lesson ? <Link to={`/studio/${lesson.id}`}><StatusPill status={lesson.status} /></Link> : <span className="pill">No lesson yet</span>}
            {lesson?.status !== 'checked' && <button className="btn sm" disabled={busy} onClick={() => void generate(t, chapter)}>{working === t.id ? 'Drafting…' : lesson ? 'Draft another' : 'Generate lesson'}</button>}
          </span>)}
        </div>
        {!!t.children.length && <ul>{t.children.map((c) => renderTopic(c, chapter))}</ul>}
      </li>);
  };

  return (
    <div className="col">
      <div className="row wrap">
        <select className="input dk-select" value={board} onChange={(e) => setBoard(e.target.value)} aria-label="Board">{['CBSE', 'ICSE', 'State'].map((b) => <option key={b}>{b}</option>)}</select>
        <select className="input dk-select" value={grade} onChange={(e) => setGrade(Number(e.target.value))} aria-label="Class">{GRADES.map((g) => <option key={g} value={g}>Class {g}</option>)}</select>
        <select className="input dk-select" value={subj} onChange={(e) => setSubject(e.target.value)} aria-label="Subject">{!subjects.length && <option value="">No subjects</option>}{subjects.map((s) => <option key={s}>{s}</option>)}</select>
      </div>
      <ErrorNote error={nodes.error ?? scripts.error ?? actionError} />
      {!!cov.length && (
        <div className="card">
          <div className="row between wrap"><h3>Class {grade}: topics with a checked lesson</h3><span className="bold">{total.checked} of {total.total}</span></div>
          <p className="small muted">Lessons are checked and released grade by grade. A topic counts only when its lesson has been marked as checked by a reviewer.</p>
          <div className="grid auto">{cov.map((c) => (<div key={c.key}><div className="row between small"><span>{c.subject}</span><span className="bold">{c.checked} / {c.total}</span></div><Bar value={c.share} tone={c.share >= 1 ? 'green' : undefined} /></div>))}</div>
        </div>)}
      {nodes.loading ? <Loading what="Loading syllabus" /> : !tree.length ? <Empty>No syllabus has been loaded for {board} Class {grade} yet.</Empty> : (
        <div className="card"><ul className="dk-tree">{tree.map((ch) => (
          <li key={ch.id}>
            <div className="dk-tree-ch">{ch.kind === 'chapter' ? ch.name : null}</div>
            {ch.kind === 'chapter' ? <ul>{ch.children.map((t) => renderTopic(t, ch.name))}</ul> : <ul>{renderTopic(ch)}</ul>}
          </li>))}</ul></div>)}
      <p className="small muted">“Generate lesson” asks the Subject Expert Agent for a first draft. It always starts as a draft and must pass the automatic checks and a reviewer before any class sees it.</p>
    </div>);
}

function Flags({ org }: { org: string }) {
  const { data, error, loading, reload } = useLoad(() => api.flags(org), [org]);
  const scripts = useLoad(() => api.scripts(), []);
  const [run, busy, actionError] = useAction();
  const [showAll, setShowAll] = useState(false);
  const title = (id: string) => scripts.data?.find((s) => s.id === id)?.title ?? 'Open lesson';
  const rows = (data ?? []).filter((f) => showAll || f.status === 'open');
  const act = (id: string, status: 'resolved' | 'dismissed') => run(async () => { await api.flagResolve(id, status); await reload(); });
  return (
    <div className="col">
      <div className="row between wrap"><p className="muted" style={{ margin: 0 }}>When a mentor spots a wrong or unclear statement during class, they flag it here. Fix the lesson, then mark the flag as fixed.</p>
        <label className="row gap-sm small"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show closed flags</label></div>
      <ErrorNote error={error ?? actionError} />
      {loading ? <Loading /> : !rows.length ? <Empty>No open flags. </Empty> : (
        <div className="card dk-scroll"><table className="table">
          <thead><tr><th>Raised</th><th>Lesson</th><th>Step</th><th>What the mentor said</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((f) => (
            <tr key={f.id}>
              <td className="small muted">{fmtDate(f.created_at)}</td>
              <td><Link to={`/studio/${f.script_id}${f.segment_id ? `?step=${encodeURIComponent(f.segment_id)}` : ''}`}>{title(f.script_id)}</Link></td>
              <td>{f.segment_id ?? '—'}</td><td className="dk-clip">{f.note}</td>
              <td><span className={`pill ${f.status === 'open' ? 'amber' : f.status === 'resolved' ? 'green' : ''}`}>{f.status === 'open' ? 'Open' : f.status === 'resolved' ? 'Fixed' : 'Dismissed'}</span></td>
              <td>{f.status === 'open' && <span className="row gap-sm"><button className="btn sm good" disabled={busy} onClick={() => void act(f.id, 'resolved')}>Mark fixed</button><button className="btn sm" disabled={busy} onClick={() => void act(f.id, 'dismissed')}>Dismiss</button></span>}</td>
            </tr>))}</tbody></table></div>)}
    </div>);
}
