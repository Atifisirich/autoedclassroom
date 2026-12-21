// Parent view: what my child learnt today, progress against their own syllabus, messages from school,
// and a plain "My child's data" section (see it, download it, ask for it to be deleted).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Empty, ErrorNote, Loading, Page, fmtDate, fmtTime, useAction, useLoad } from '../../ui/kit';
import { LangSwitch } from '../student/common';
import { dataCounts } from '../student/helpers';
import { tr, useLang } from '../student/strings';
import '../student/student.css';

const REQ_KIND: Record<string, string> = { export: 'Copy of data', delete: 'Delete data' };
const REQ_STATUS: Record<string, { text: string; tone: string }> = { pending: { text: 'Waiting for the school', tone: 'amber' }, approved: { text: 'Approved', tone: 'green' }, done: { text: 'Completed', tone: 'green' }, rejected: { text: 'Not approved — please contact the school', tone: 'red' } };

export default function ParentHome() {
  const { grant } = useSession();
  const studentId = grant?.student_id ?? null;
  const [L, setL] = useLang();
  const week = useLoad(async () => { if (!studentId) return null; try { return await api.parentWeeklySummary(studentId); } catch { return null; } }, [studentId]);
  const home = useLoad(() => (studentId ? api.parentHome(studentId) : Promise.resolve(null)), [studentId]);
  // The access log is for school staff; parents only see it if the school allows the call.
  const access = useLoad(async () => { if (!studentId || !grant?.org_id) return null; try { return await api.accessLog(grant.org_id, studentId, 50); } catch { return null; } }, [studentId, grant?.org_id]);
  const [stored, setStored] = useState<Record<string, any> | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [run, busy, actErr] = useAction();

  if (!studentId) return <Page title="My child"><div className="card">This page is for parents. Sign in with the parent login the school gave you.</div></Page>;
  if (home.loading && !home.data) return <Loading what="Loading your child's day" />;
  const d = home.data;
  if (!d) return <Page title={tr('p.title', L)}><ErrorNote error={home.error ?? 'Could not load this page.'} /><button className="btn stu-big" onClick={() => void home.reload()}>Try again</button></Page>;

  const view = () => run(async () => { setStored(await api.dataExport(studentId)); });
  const download = () => run(async () => {
    const data = stored ?? await api.dataExport(studentId); setStored(data);
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `${d.student.name.replace(/[^\w]+/g, '_')}_classroom_data_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  });
  const request = (kind: 'export' | 'delete') => run(async () => {
    await api.dataRequestCreate(studentId, kind); setConfirmDelete(false);
    setNote(kind === 'export' ? 'Your request for a copy has been sent to the school.' : 'Your request to delete the data has been sent to the school. They will contact you before anything is removed.');
    await home.reload();
  });
  const counts = dataCounts(stored);
  const firstName = d.student.name.split(' ')[0];

  return (
    <Page title={d.student.name} sub={`${d.student.section} · Class ${d.student.grade}`} actions={<LangSwitch lang={L} onChange={setL} />}>
      {week.data && (
        <div className="card" style={{ marginBottom: 18 }}>
          <h2>{tr('p.week.title', L)}</h2>
          <div className="grid c2">
            <div className="col">
              <div className="bold">{tr('p.week.taught', L)}</div>
              {week.data.taught.length === 0 ? <div className="muted small">{tr('p.week.taught.none', L)}</div>
                : <ul style={{ margin: 0, paddingLeft: 18 }}>{week.data.taught.slice(0, 6).map((t, i) => <li key={i}>{t.subject ? `${t.subject}: ` : ''}{t.title}</li>)}</ul>}
            </div>
            <div className="col">
              <div className="bold">{tr('p.week.did', L, { name: week.data.first_name })}</div>
              {week.data.did.items.length === 0 ? <div className="muted small">{tr('p.week.did.none', L)}</div>
                : <ul style={{ margin: 0, paddingLeft: 18 }}>{week.data.did.items.map((x, i) => <li key={i}>{x.title}{x.marks != null && x.max ? ` — ${x.marks}/${x.max}` : ''}</li>)}</ul>}
              {(week.data.did.practice_done > 0 || week.data.did.practice_open > 0) && <div className="small muted">{tr('p.week.practice', L, { n: week.data.did.practice_done, m: week.data.did.practice_open })}</div>}
              {week.data.strong.length > 0 && <div className="small"><span className="bold">{tr('p.week.strong', L)}: </span>{week.data.strong[0]}</div>}
              {week.data.practise.length > 0 && <div className="small"><span className="bold">{tr('p.week.practise', L)}: </span>{week.data.practise[0]}</div>}
            </div>
          </div>
          <div className="card flat warn" style={{ marginTop: 10 }}><div className="bold">🏠 {tr('p.week.tip', L)}</div><div>{week.data.home_tip ?? tr('p.week.tip.default', L)}</div></div>
        </div>
      )}

      <h2>{tr('p.today', L)}</h2>
      {d.today.length === 0 ? <div className="card" style={{ marginBottom: 18 }}><Empty>{tr('p.today.none', L)}</Empty></div> : (
        <div className="grid c2" style={{ marginBottom: 18 }}>
          {d.today.map((t) => (
            <div key={t.session_id} className="card par-lesson col">
              <div><span className="pill blue">{t.subject ?? 'Lesson'}</span> <span className="small muted">{fmtDate(t.date)}</span></div>
              <h3>{t.title ?? 'Class'}</h3>
              {t.recap.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{t.recap.map((p, i) => <li key={i}>{p}</li>)}</ul>}
              {t.script_id && <div><Link className="btn primary stu-big" to={`/parent/replay/${t.section_id}/${t.script_id}`}>▶ {tr('p.replay', L)}</Link></div>}
              {t.dinner.length > 0 && (
                <div className="card flat warn"><div className="bold">🍽 {tr('p.dinner', L)}</div><ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{t.dinner.map((q, i) => <li key={i}>{q}</li>)}</ul></div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="grid c2" style={{ marginBottom: 18 }}>
        <div className="card">
          <h2>{tr('p.progress', L)}</h2>
          {d.progress.length === 0 ? <div className="muted">Progress will show here after the first few lessons.</div> : (
            <div className="col">
              {d.progress.map((p) => {
                const total = p.mastered + p.shaky + p.weak;
                return (
                  <div key={p.subject}>
                    <div className="row between wrap"><span className="bold">{p.subject}</span>
                      <span className="par-counts"><span className="pill green">{p.mastered} {tr('p.mastered', L)}</span><span className="pill amber">{p.shaky} {tr('p.shaky', L)}</span><span className="pill red">{p.weak} {tr('p.weak', L)}</span></span></div>
                    {total > 0 && (
                      <div className="bar" style={{ display: 'flex', marginTop: 6 }} role="img" aria-label={`${p.mastered} can do, ${p.shaky} nearly there, ${p.weak} need practice`}>
                        <i style={{ width: `${(p.mastered / total) * 100}%`, background: 'var(--green)', borderRadius: 0 }} /><i style={{ width: `${(p.shaky / total) * 100}%`, background: 'var(--amber)', borderRadius: 0 }} /><i style={{ width: `${(p.weak / total) * 100}%`, background: 'var(--red)', borderRadius: 0 }} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <p className="small muted" style={{ marginTop: 12, marginBottom: 0 }}>{tr('p.progress.help', L)}</p>
        </div>

        <div className="col">
          <div className={`card ${d.addons.home_tutor ? 'good' : ''}`}>
            <h2>{tr('p.tutor', L)}</h2>
            <div>{d.addons.home_tutor ? `✓ ${tr('p.tutor.on', L)}` : tr('p.tutor.off', L)}</div>
          </div>
          <div className="card">
            <h2>{tr('p.messages', L)}</h2>
            {d.messages.length === 0 ? <div className="muted">{tr('p.messages.none', L)}</div> : (
              <div className="col" style={{ maxHeight: 360, overflowY: 'auto' }}>
                {d.messages.map((m, i) => <div key={i}><div className="par-msg">{m.body}</div><div className="tiny muted">{fmtDate(m.created_at)} {fmtTime(m.created_at)}</div></div>)}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <h2>🔒 {tr('p.data', L)}</h2>
        <p className="muted">{tr('p.data.sub', L)}</p>
        <div className="row wrap">
          <button className="btn stu-big" disabled={busy} onClick={() => void view()}>{tr('p.data.view', L)}</button>
          <button className="btn stu-big" disabled={busy} onClick={() => void download()}>⬇ {tr('p.data.download', L)}</button>
          <button className="btn stu-big" disabled={busy} onClick={() => void request('export')}>{tr('p.data.export', L)}</button>
          <button className="btn stu-big" disabled={busy} onClick={() => setConfirmDelete(true)}>{tr('p.data.delete', L)}</button>
        </div>
        <ErrorNote error={actErr} />
        {note && <div className="banner ok" style={{ marginTop: 10 }}>{note}</div>}
        {confirmDelete && (
          <div className="card bad flat" style={{ marginTop: 10 }}>
            <div className="bold">Ask the school to delete {firstName}'s Classroom data?</div>
            <p className="small">This covers notes, worksheet answers, skill map and exam answers kept in this app. The school will review the request and may need to keep some records that the law requires (such as exam results). Nothing is deleted until they confirm with you.</p>
            <div className="row wrap"><button className="btn stu-big" onClick={() => setConfirmDelete(false)}>Cancel</button><button className="btn danger stu-big" disabled={busy} onClick={() => void request('delete')}>Send the request</button></div>
          </div>
        )}
        {stored && (
          <div style={{ marginTop: 14 }}>
            <h3>What is stored about {firstName}</h3>
            {counts.length === 0 ? <div className="muted">Nothing is stored yet.</div> : (
              <table className="table"><thead><tr><th>Kind of information</th><th>Records</th></tr></thead>
                <tbody>{counts.map((c) => <tr key={c.key}><td>{c.label}</td><td>{c.count}</td></tr>)}</tbody></table>
            )}
            <button className="btn sm" style={{ marginTop: 8 }} aria-expanded={showRaw} onClick={() => setShowRaw((v) => !v)}>{showRaw ? 'Hide the full details' : 'Show the full details'}</button>
            {showRaw && <pre className="par-json">{JSON.stringify(stored, null, 2)}</pre>}
          </div>
        )}
        <h3 style={{ marginTop: 16 }}>{tr('p.data.requests', L)}</h3>
        {d.requests.length === 0 ? <div className="muted small">You have not made any requests.</div> : (
          <div className="stu-list">{d.requests.map((r) => { const st = REQ_STATUS[r.status] ?? { text: r.status, tone: '' }; return <div key={r.id} className="stu-item"><span>{REQ_KIND[r.kind] ?? r.kind} <span className="small muted">· {fmtDate(r.created_at)}</span></span><span className={`pill ${st.tone}`}>{st.text}</span></div>; })}</div>
        )}
      </div>

      {access.data && access.data.length > 0 && (
        <div className="card" style={{ marginTop: 18 }}>
          <h2>{tr('p.access', L)}</h2>
          <table className="table"><thead><tr><th>When</th><th>Who</th><th>What they opened</th></tr></thead>
            <tbody>{access.data.map((a, i) => <tr key={i}><td style={{ whiteSpace: 'nowrap' }}>{fmtDate(a.at)} {fmtTime(a.at)}</td><td>{a.role ?? 'Staff'}{a.email ? ` · ${a.email}` : ''}</td><td>{a.action.replace(/_/g, ' ')}{a.entity ? ` · ${a.entity.replace(/_/g, ' ')}` : ''}</td></tr>)}</tbody></table>
        </div>
      )}
    </Page>
  );
}
