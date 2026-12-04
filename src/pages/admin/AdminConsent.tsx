import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Empty, ErrorNote, Loading, Page, fmtDate, useAction, useLoad } from '../../ui/kit';
import { NoAccess, useCampus, useSections } from '../staff/common';
import { CAMERA_MODES, PURPOSES, PURPOSE_LABEL, SOURCES, consentCounts, missingConsents, purposesNeeded, type Purpose } from './lib';

export default function AdminConsent() {
  const { grant, has } = useSession();
  const { branch, campus, picker: campusPicker } = useCampus();
  const { section, info, picker, error: sectionsError } = useSections(branch);
  const { data, error, loading, reload } = useLoad(() => (section ? api.consentList(section) : Promise.resolve([])), [section]);
  const [source, setSource] = useState('paper_form');
  const [run, busy, actionError] = useAction();
  const [working, setWorking] = useState<string | null>(null);
  if (!grant || !has('principal', 'admin', 'coordinator')) return <Page title="Consent records"><NoAccess /></Page>;
  const rows = data ?? [];
  const needed = campus ? purposesNeeded(campus) : [];
  const missing = missingConsents(rows, needed); const counts = consentCounts(rows);
  const cameraMissing = missing.filter((m) => m.purpose !== 'classroom_ai' && m.purpose !== 'parent_whatsapp');
  const mode = CAMERA_MODES.find((m) => m.id === campus?.camera_mode);
  const toggle = (student: string, name: string, purpose: Purpose, on: boolean) => {
    if (!on && !window.confirm(`Record that consent for “${PURPOSE_LABEL[purpose].short}” has been withdrawn for ${name}? The feature stops for this child at once.`)) return;
    void run(async () => { setWorking(`${student}:${purpose}`); try { await api.consentSet(student, purpose, on, source); await reload(); } finally { setWorking(null); } });
  };
  return (
    <Page title="Consent records" sub="What each parent has agreed to, and how the school recorded it." actions={<>{campusPicker}{picker}</>}>
      <ErrorNote error={sectionsError ?? error ?? actionError} />
      {!!cameraMissing.length && campus?.camera_mode !== 'off' && (
        <div className="banner err" style={{ marginBottom: 12 }} role="alert">
          <b>The camera is set to “{mode?.name}” on this campus, but some consents are missing in {info?.label ?? 'this class'}.</b>
          <ul className="dk-list">{cameraMissing.map((m) => <li key={m.purpose}>{PURPOSE_LABEL[m.purpose].short}: {m.missing.length} student{m.missing.length === 1 ? '' : 's'} — {m.missing.slice(0, 6).join(', ')}{m.missing.length > 6 ? ` and ${m.missing.length - 6} more` : ''}</li>)}</ul>
          These children are left out of camera features until a consent is recorded. <Link to="/admin">Change the camera setting</Link>
        </div>)}
      {missing.some((m) => m.purpose === 'classroom_ai') && <div className="banner" style={{ marginBottom: 12 }}>{missing.find((m) => m.purpose === 'classroom_ai')!.missing.length} student(s) have no recorded consent for Classroom AI itself.</div>}
      <div className="row wrap" style={{ marginBottom: 10 }}>
        <label className="row gap-sm small bold">When I tick a box, the consent came by
          <select className="input dk-select" value={source} onChange={(e) => setSource(e.target.value)}>{SOURCES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <span className="small muted">Keep the paper form or note the call — an inspector may ask for it.</span>
      </div>
      {loading ? <Loading what="Loading consent records" /> : !rows.length ? <Empty>No students in this class.</Empty> : (
        <div className="card dk-scroll">
          <table className="table">
            <thead><tr><th>Student</th>{PURPOSES.map((p) => <th key={p} title={PURPOSE_LABEL[p].long}>{PURPOSE_LABEL[p].short}{needed.includes(p) && <span title="Needed by this campus’s settings"> *</span>}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (<tr key={r.student_id}><td className="bold">{r.name}</td>
                {PURPOSES.map((p) => { const c = r.consents?.[p]; const on = !!c?.granted; return (
                  <td key={p}><label className="dk-check small"><input type="checkbox" checked={on} disabled={busy} onChange={(e) => toggle(r.student_id, r.name, p, e.target.checked)} aria-label={`${PURPOSE_LABEL[p].short} for ${r.name}`} />
                    <span>{working === `${r.student_id}:${p}` ? 'Saving…' : on ? 'Yes' : c ? 'Withdrawn' : 'No'}{c && <span className="tiny muted"><br />{SOURCES.find((s) => s.id === c.source)?.label ?? c.source} · {fmtDate(c.at)}</span>}</span></label></td>); })}</tr>))}
              <tr><td className="bold">Consents recorded</td>{PURPOSES.map((p) => <td key={p} className="bold">{counts[p]} of {rows.length}</td>)}</tr>
            </tbody>
          </table>
          <p className="tiny muted" style={{ margin: '8px 0 0' }}>* needed by this campus’s current settings. Parents can also give or withdraw consent themselves in the parent app; every change is kept in the access log.</p>
        </div>)}
    </Page>);
}
