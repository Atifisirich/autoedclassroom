import { useState } from 'react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Empty, ErrorNote, Loading, Page, pct, useAction, useLoad } from '../../ui/kit';
import { NoAccess, useCampus, useSections } from './common';
import { CARD_STATUS_TONE, humanKey, shapePrintCard, type PrintCard } from './lib';

const TERMS = ['Term 1', 'Term 2', 'Periodic Test 1', 'Periodic Test 2', 'Half-yearly', 'Annual'];
type Card = Awaited<ReturnType<typeof api.reportCards>>[number];

export default function ReportCards() {
  const { grant, has } = useSession();
  const { branch, campus, picker: campusPicker } = useCampus();
  const { section, info, picker, error: sectionsError } = useSections(branch);
  const [term, setTerm] = useState(TERMS[0]);
  const cards = useLoad(() => (section ? api.reportCards(section, term) : Promise.resolve([])), [section, term]);
  const [print, setPrint] = useState<string[] | null>(null);
  if (!grant || !has('mentor', 'coordinator', 'principal', 'admin')) return <Page title="Report cards"><NoAccess /></Page>;
  const list = cards.data ?? [];
  if (print) {
    const sheets = list.filter((c) => print.includes(c.id)).map(shapePrintCard);
    return (
      <div>
        <div className="row between dk-noprint" style={{ marginBottom: 14 }}>
          <button className="btn" onClick={() => setPrint(null)}>← Back to report cards</button>
          <span className="row"><span className="small muted">{sheets.length} report card{sheets.length === 1 ? '' : 's'} · one per page · choose “Save as PDF” in the print window to keep a copy</span><button className="btn primary" onClick={() => window.print()}>Print</button></span>
        </div>
        {sheets.map((c, i) => <Sheet key={c.id} card={c} school={grant.org_name} campus={campus?.branch_name ?? ''} classLabel={info?.label ?? ''} last={i === sheets.length - 1} />)}
      </div>);
  }
  return (
    <Page title="Report cards" sub="The AI drafts a remark from each child’s own progress. The mentor edits it, and the principal signs."
      actions={<>{campusPicker}{picker}
        <label className="row gap-sm small bold">Term<select className="input dk-select" value={term} onChange={(e) => setTerm(e.target.value)}>{TERMS.map((t) => <option key={t}>{t}</option>)}</select></label>
        <button className="btn" disabled={!list.length} onClick={() => setPrint(list.map((c) => c.id))}>Print all</button></>}>
      <ErrorNote error={sectionsError ?? cards.error} />
      {cards.loading ? <Loading what="Loading report cards" /> : !list.length ? <Empty>No report cards for {info?.label ?? 'this class'} in {term} yet. They are drafted when exam results are released.</Empty> : (
        <div className="col">{list.map((c) => <CardRow key={c.id} card={c} isPrincipal={has('principal')} onSaved={cards.reload} onPrint={() => setPrint([c.id])} />)}</div>)}
      <p className="small muted" style={{ marginTop: 12 }}>Report cards describe a child’s own progress. They never show a rank or compare one child with another.</p>
    </Page>);
}

function CardRow({ card, isPrincipal, onSaved, onPrint }: { card: Card; isPrincipal: boolean; onSaved: () => Promise<void>; onPrint: () => void }) {
  const shaped = shapePrintCard(card);
  const [mentor, setMentor] = useState(card.mentor_remark ?? '');
  const [principal, setPrincipal] = useState(card.principal_remark ?? '');
  const [run, busy, error] = useAction();
  const mentorDirty = mentor !== (card.mentor_remark ?? ''); const principalDirty = principal !== (card.principal_remark ?? '');
  const save = (patch: { mentor_remark?: string; principal_remark?: string; sign?: boolean }) => run(async () => { await api.reportCardSave(card.id, patch); await onSaved(); });
  return (
    <div className="card col">
      <div className="row between wrap">
        <div className="row wrap"><h3 style={{ margin: 0 }}>{card.name}</h3><span className={`pill ${CARD_STATUS_TONE[card.status] ?? ''}`}>{humanKey(card.status)}</span></div>
        <div className="row wrap"><span className="small">{shaped.max ? <><b>{shaped.total} / {shaped.max}</b> · {pct(shaped.pct)} · grade {shaped.grade}</> : <span className="muted">No marks yet</span>}</span><button className="btn sm" onClick={onPrint}>Print</button></div>
      </div>
      {!!shaped.rows.length && <div className="row wrap gap-sm">{shaped.rows.map((r, i) => <span key={i} className="pill">{r.subject}: {r.marks ?? '—'}{r.max != null ? ` / ${r.max}` : ''}{r.grade !== '—' ? ` · ${r.grade}` : ''}</span>)}</div>}
      <div className="grid c2">
        <div><div className="small bold">AI-written remark <span className="pill purple">draft</span></div><p className="small dk-clip" style={{ margin: '4px 0 0' }}>{card.ai_remark || <span className="muted">No draft yet.</span>}</p>
          {card.ai_remark && !mentor && <button className="btn sm" style={{ marginTop: 6 }} onClick={() => setMentor(card.ai_remark ?? '')}>Use as a starting point</button>}</div>
        <label className="field">Mentor’s remark (this is what is printed)
          <textarea className="input" rows={3} value={mentor} onChange={(e) => setMentor(e.target.value)} placeholder="Write in your own words, or start from the AI draft." />
          <span className="row gap-sm"><button className="btn sm primary" disabled={busy || !mentorDirty} onClick={() => void save({ mentor_remark: mentor })}>{mentorDirty ? 'Save remark' : 'Saved'}</button></span></label>
      </div>
      {isPrincipal ? (
        <label className="field">Principal’s remark
          <textarea className="input" rows={2} value={principal} onChange={(e) => setPrincipal(e.target.value)} />
          <span className="row gap-sm wrap"><button className="btn sm" disabled={busy || !principalDirty} onClick={() => void save({ principal_remark: principal })}>Save remark</button>
            {!shaped.signed && <button className="btn sm good" disabled={busy} onClick={() => { if (window.confirm(`Sign ${card.name}’s report card? Signed report cards are shared with parents.`)) void save({ principal_remark: principal, sign: true }); }}>Sign</button>}
            {shaped.signed && <span className="pill green">Signed</span>}</span></label>
      ) : card.principal_remark ? <div className="small"><b>Principal’s remark:</b> {card.principal_remark}</div> : <div className="small muted">The principal adds a remark and signs once the mentor’s remark is saved.</div>}
      <ErrorNote error={error} />
    </div>);
}

function Sheet({ card, school, campus, classLabel, last }: { card: PrintCard; school: string; campus: string; classLabel: string; last: boolean }) {
  return (
    <div className={`dk-sheet ${last ? '' : 'dk-page-break'}`}>
      <div className="dk-sheet-head"><div><h1>{school}</h1><div className="muted">{campus}</div></div><div style={{ textAlign: 'right' }}><div className="bold">Report card · {card.term}</div><div className="small muted">{new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</div></div></div>
      <div className="row between" style={{ marginBottom: 12 }}><div><span className="muted small">Student</span><div className="bold" style={{ fontSize: 18 }}>{card.name}</div></div><div style={{ textAlign: 'right' }}><span className="muted small">Class</span><div className="bold">{classLabel || '—'}</div></div></div>
      {card.rows.length ? (
        <table className="table"><thead><tr><th>Subject</th><th>Marks</th><th>Out of</th><th>Percent</th><th>Grade</th></tr></thead>
          <tbody>{card.rows.map((r, i) => <tr key={i}><td>{r.subject}</td><td>{r.marks ?? '—'}</td><td>{r.max ?? '—'}</td><td>{pct(r.pct)}</td><td>{r.grade}</td></tr>)}
            {card.max > 0 && <tr><td className="bold">Total</td><td className="bold">{card.total}</td><td className="bold">{card.max}</td><td className="bold">{pct(card.pct)}</td><td className="bold">{card.grade}</td></tr>}</tbody></table>
      ) : <p className="muted">No marks recorded for this term.</p>}
      <div style={{ marginTop: 16 }}><div className="small bold">Class teacher’s remark</div><p className="dk-clip">{card.remark || '—'}</p></div>
      {card.remarkBy === 'ai' && <p className="tiny muted dk-noprint">This remark is still the AI draft. Edit and save the mentor’s remark before sending the report card home.</p>}
      <div><div className="small bold">Principal’s remark</div><p className="dk-clip">{card.principal || '—'}</p></div>
      <div className="dk-sign"><div>Class teacher</div><div>Principal{card.signed ? ' (signed)' : ''}</div><div>Parent / guardian</div></div>
    </div>);
}
