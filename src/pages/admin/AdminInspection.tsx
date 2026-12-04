import { useState } from 'react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { ErrorNote, Page, useAction } from '../../ui/kit';
import { JsonView, NoAccess, downloadJson, useCampus } from '../staff/common';
import { humanKey } from '../staff/lib';
import { inspectionSections, safeFile } from './lib';

export default function AdminInspection() {
  const { grant, has } = useSession();
  const { org, branch, campus, picker } = useCampus();
  const [report, setReport] = useState<Record<string, any> | null>(null);
  const [made, setMade] = useState<{ at: Date; campus: string } | null>(null);
  const [run, busy, error] = useAction();
  if (!grant || !has('principal', 'admin')) return <Page title="Inspection file"><NoAccess /></Page>;
  const build = () => run(async () => { const r = await api.inspectionReport(org, branch); setReport(r ?? {}); setMade({ at: new Date(), campus: campus?.branch_name ?? '' }); });
  const { meta, sections } = inspectionSections(report);
  const stale = !!made && made.campus !== (campus?.branch_name ?? '');
  return (
    <Page title="Inspection file" sub="One click gathers what an inspector asks for: staff, syllabus coverage, assessments, lesson checking, consent and the AI policy."
      actions={<>{picker}<button className="btn primary" disabled={busy || !branch} onClick={() => void build()}>{busy ? 'Gathering records…' : report ? 'Prepare again' : 'Prepare inspection file'}</button>
        {report && <><button className="btn" onClick={() => window.print()}>Print / Save as PDF</button><button className="btn" onClick={() => downloadJson(`inspection-${safeFile(made?.campus ?? 'campus')}-${made?.at.toISOString().slice(0, 10)}.json`, report)}>Download JSON</button></>}</>}>
      <ErrorNote error={error} />
      {stale && <div className="banner dk-noprint" style={{ marginBottom: 12 }}>This file was prepared for {made?.campus}. Press “Prepare again” for {campus?.branch_name}.</div>}
      {!report ? (
        <div className="card dk-calm"><h2>Inspection mode</h2><p className="muted">Press “Prepare inspection file”. Everything comes from the school’s live records, so the file is always current. Preparing it is recorded in the access log.</p></div>
      ) : (
        <div className="dk-sheet" style={{ maxWidth: 980 }}>
          <div className="dk-sheet-head"><div><h1>{grant.org_name}</h1><div className="muted">{made?.campus}</div></div>
            <div style={{ textAlign: 'right' }}><div className="bold">Inspection file · AutoEd Classroom</div><div className="small muted">Prepared {made?.at.toLocaleString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</div></div></div>
          {!!Object.keys(meta).length && <dl className="dk-kv" style={{ marginBottom: 14 }}>{Object.entries(meta).map(([k, v]) => <div key={k} className="dk-kv-row"><dt>{humanKey(k)}</dt><dd><JsonView value={v} /></dd></div>)}</dl>}
          {!sections.length && !Object.keys(meta).length && <p className="muted">The report came back empty for this campus.</p>}
          {sections.map((s, i) => (
            <section key={s.key} style={{ marginBottom: 18 }}>
              <h2 style={{ borderBottom: '1px solid var(--line)', paddingBottom: 4 }}>{i + 1}. {s.title}</h2>
              <JsonView value={s.value} />
            </section>))}
          <div className="dk-sign"><div>Principal</div><div>School seal</div><div>Date</div></div>
        </div>)}
    </Page>);
}
