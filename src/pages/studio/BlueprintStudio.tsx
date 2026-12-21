// Teaching blueprints: the reviewer's screen. List, create (AI draft), read/edit, preview a beat, and move a blueprint through review.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { ErrorNote, Empty, Loading, Page, useAction, useLoad } from '../../ui/kit';
import { NoAccess } from '../staff/common';
import { beatToSegment } from '../../board/layout/index';
import type { Blueprint, BeatSeed } from '../../shared/teaching/types';
import type { LessonScript } from '../../shared/types';
import LessonPreview from './LessonPreview';
import {
  BOARDS, EMPTY_FORM, MOVE_LABEL, PERIODS, STATUS_LABEL, STATUS_TONE, allowedActions, canUseStudio, countFlagsInText, countPlaceholders, flagsMessage, fmtCost, fmtElapsed,
  formToRequest, linesToList, listToLines, noteProblem, plainCheck, progressMessage, removeAt, setAt, splitFlags, validateForm, type BpStatus, type NewForm,
} from './blueprintLib';
import './studio.css';
import './BlueprintStudio.css';

const GRADES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
type GenResult = Awaited<ReturnType<typeof api.blueprintGenerate>>;
type Full = Awaited<ReturnType<typeof api.blueprintGet>>;

export const BANNER = 'Verified blueprints are used by the AI teacher across all classes. Check every fact against the textbook.';

export default function BlueprintStudio() {
  const { grant, me } = useSession();
  const roles = useMemo(() => (me?.grants ?? []).filter((g) => g.org_id === grant?.org_id).map((g) => g.role), [me, grant]);
  const [view, setView] = useState<{ kind: 'list' } | { kind: 'new' } | { kind: 'open'; id: string }>({ kind: 'list' });
  if (!grant || !canUseStudio(roles)) return <Page title="Teaching blueprints"><NoAccess>Teaching blueprints are for school staff and reviewers.</NoAccess></Page>;
  const org = grant.org_id;
  return (
    <Page title="Teaching blueprints" sub="The plan the AI teacher follows for one topic: goals, examples, questions and the lesson steps."
      actions={view.kind === 'list' ? <button className="btn primary" onClick={() => setView({ kind: 'new' })}>+ New blueprint</button> : <button className="btn" onClick={() => setView({ kind: 'list' })}>← All blueprints</button>}>
      <div className="banner bp-banner" role="note" style={{ marginBottom: 12 }}><b>{BANNER}</b></div>
      {view.kind === 'list' && <List org={org} onOpen={(id) => setView({ kind: 'open', id })} />}
      {view.kind === 'new' && <NewBlueprint org={org} onOpen={(id) => setView({ kind: 'open', id })} />}
      {view.kind === 'open' && <Viewer key={view.id} id={view.id} org={org} roles={roles} onGone={() => setView({ kind: 'list' })} />}
    </Page>);
}

export function StatusBadge({ status }: { status: BpStatus }) { return <span className={`pill ${STATUS_TONE[status] ?? ''}`}>{STATUS_LABEL[status] ?? status}</span>; }

// ───────────────────────── list ─────────────────────────
function List({ org, onOpen }: { org: string; onOpen: (id: string) => void }) {
  const [grade, setGrade] = useState(0); const [subject, setSubject] = useState(''); const [status, setStatus] = useState('');
  const { data, error, loading } = useLoad(() => api.blueprintList(org, { grade: grade || undefined, subject: subject || undefined, status: status || undefined }), [org, grade, subject, status]);
  const [allSubjects, setAllSubjects] = useState<string[]>([]);
  useEffect(() => { if (data) setAllSubjects((prev) => [...new Set([...prev, ...data.map((b) => b.subject)])].sort()); }, [data]);
  return (
    <div className="col">
      <div className="row wrap">
        <select className="input dk-select" value={grade} onChange={(e) => setGrade(Number(e.target.value))} aria-label="Class"><option value={0}>All classes</option>{GRADES.map((g) => <option key={g} value={g}>Class {g}</option>)}</select>
        <select className="input dk-select" value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject"><option value="">All subjects</option>{allSubjects.map((s) => <option key={s}>{s}</option>)}</select>
        <select className="input dk-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Any status</option>{(Object.keys(STATUS_LABEL) as BpStatus[]).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}</select>
      </div>
      <ErrorNote error={error} />
      {loading ? <Loading what="Loading blueprints" /> : !data?.length ? <Empty>No blueprints match. Press “New blueprint” to make one for a topic.</Empty> : (
        <div className="bp-grid">
          {data.map((b) => (
            <button key={b.id} className="card bp-item" onClick={() => onOpen(b.id)}>
              <span className="bold">{b.topic}</span>
              {b.chapter && <span className="small muted">{b.chapter}</span>}
              <span className="row wrap gap-sm"><StatusBadge status={b.status} /><span className={`pill ${b.tier === 'A' ? 'purple' : ''}`} title={b.tier === 'A' ? 'Checked by a master teacher' : 'AI draft, checked by school staff'}>Tier {b.tier}</span><span className="pill">v{b.version}</span></span>
              <span className="small muted">Class {b.grade} · {b.subject} · {b.board} · {b.seeds} steps · {b.durationMin} min</span>
            </button>))}
        </div>)}
    </div>);
}

// ───────────────────────── new ─────────────────────────
function NewBlueprint({ org, onOpen }: { org: string; onOpen: (id: string) => void }) {
  const [f, setF] = useState<NewForm>(EMPTY_FORM);
  const [touched, setTouched] = useState(false);
  const [run, busy, error] = useAction();
  const [result, setResult] = useState<GenResult | null>(null);
  const [sec, setSec] = useState(0);
  const busyRef = useRef(false);
  const v = validateForm(f);
  useEffect(() => {
    if (!busy) return;
    const t0 = Date.now(); setSec(0);
    const t = setInterval(() => setSec((Date.now() - t0) / 1000), 500);
    return () => clearInterval(t);
  }, [busy]);
  const set = (k: keyof NewForm) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const go = async () => {
    setTouched(true);
    if (!v.ok || busyRef.current) return;
    busyRef.current = true; setResult(null);
    try { const r = await run(() => api.blueprintGenerate({ org_id: org, ...formToRequest(f), save: true })); if (r) setResult(r); } finally { busyRef.current = false; }
  };
  const err = (k: keyof NewForm) => touched && v.errors[k] ? <span className="bp-err" role="alert">{v.errors[k]}</span> : null;
  return (
    <div className="col gap-lg">
      <div className="card">
        <h2>Make a new blueprint</h2>
        <p className="small muted">The AI writes a first draft from the textbook. It can take up to two minutes. A person must still check it.</p>
        <div className="bp-form">
          <label className="field wide">Topic<input className="input" value={f.topic} onChange={set('topic')} disabled={busy} placeholder="e.g. Adding fractions with unlike denominators" /> {err('topic')}</label>
          <label className="field wide">Chapter (optional)<input className="input" value={f.chapter} onChange={set('chapter')} disabled={busy} placeholder="e.g. Chapter 7: Fractions" /></label>
          <label className="field">Subject<input className="input" value={f.subject} onChange={set('subject')} disabled={busy} placeholder="e.g. Mathematics" /> {err('subject')}</label>
          <label className="field">Class<select className="input" value={f.grade} onChange={set('grade')} disabled={busy}><option value="">Choose…</option>{GRADES.map((g) => <option key={g} value={g}>Class {g}</option>)}</select> {err('grade')}</label>
          <label className="field">Board<select className="input" value={f.board} onChange={set('board')} disabled={busy}>{BOARDS.map((b) => <option key={b}>{b}</option>)}</select></label>
          <label className="field">Period length<select className="input" value={f.durationMin} onChange={set('durationMin')} disabled={busy}>{PERIODS.map((p) => <option key={p} value={p}>{p} minutes</option>)}</select></label>
        </div>
        <div className="row wrap" style={{ marginTop: 12 }}>
          <button className="btn primary" onClick={go} disabled={busy}>{busy ? 'Working…' : result ? 'Make another' : 'Make blueprint'}</button>
        </div>
        {busy && (
          <div className="col" style={{ marginTop: 12 }} role="status" aria-live="polite">
            <div className="bp-progress"><i /></div>
            <div><b>{progressMessage(sec)}</b></div>
            <div className="small muted">{fmtElapsed(sec)} so far. Please keep this page open — do not press the button again.</div>
          </div>)}
      </div>
      {error && !busy && (
        <div className="banner err" role="alert">
          <b>We could not make the blueprint.</b> {error}
          <div style={{ marginTop: 8 }}><button className="btn sm" onClick={go}>Try again</button></div>
        </div>)}
      {result && <GenOutcome r={result} onOpen={onOpen} onRetry={go} />}
    </div>);
}

function GenOutcome({ r, onOpen, onRetry }: { r: GenResult; onOpen: (id: string) => void; onRetry: () => void }) {
  const { ok, errors, warnings } = r.checks;
  const flags = countPlaceholders(r.blueprint);
  return (
    <div className={`card ${ok ? 'good' : 'warn'}`}>
      <h2>{ok ? 'The draft is ready' : 'The draft needs fixing'}</h2>
      <p className="small">Took {fmtElapsed(r.ms / 1000)} and cost {fmtCost(r.cost_inr)}. {r.blueprint_id ? `Saved as a draft (version ${r.version ?? 1}).` : 'Not saved yet.'}</p>
      {flags > 0 && <p><span className="pill bp-flagcount">{flagsMessage(flags)}</span></p>}
      {errors.length > 0 && <><b>These must be fixed before it can be used:</b><ul>{errors.map((e, i) => <li key={i}>{plainCheck(e)}</li>)}</ul></>}
      {warnings.length > 0 && <><b>Please look at these:</b><ul>{warnings.map((e, i) => <li key={i}>{plainCheck(e)}</li>)}</ul></>}
      {ok && !warnings.length && <p>All automatic checks passed. A person still has to check every fact.</p>}
      <div className="row wrap">
        {r.blueprint_id && <button className="btn primary" onClick={() => onOpen(r.blueprint_id!)}>Open and review</button>}
        {!ok && <button className="btn" onClick={onRetry}>Try again</button>}
      </div>
    </div>);
}

// ───────────────────────── viewer / editor ─────────────────────────
function Viewer({ id, org, roles, onGone }: { id: string; org: string; roles: Parameters<typeof allowedActions>[0]; onGone: () => void }) {
  const { data, error, loading, reload } = useLoad(() => api.blueprintGet(id), [id]);
  if (loading && !data) return <Loading what="Opening blueprint" />;
  if (error || !data) return <><ErrorNote error={error ?? 'Blueprint not found.'} /><button className="btn" onClick={onGone}>Back to the list</button></>;
  return <Editor key={`${data.id}:${data.version}:${data.status}`} row={data} org={org} roles={roles} reload={() => { void reload(); }} />;
}

function Editor({ row, org, roles, reload }: { row: Full; org: string; roles: Parameters<typeof allowedActions>[0]; reload: () => void }) {
  const [bp, setBp] = useState<Blueprint>(row.blueprint);
  const [dirty, setDirty] = useState(false);
  const [run, busy, error] = useAction();
  const [note, setNote] = useState('');
  const [noteFor, setNoteFor] = useState<'reject' | 'unverify' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const act = allowedActions(roles, row.status);
  const flags = countPlaceholders(bp);
  const edit = (f: (b: Blueprint) => Blueprint) => { setBp(f); setDirty(true); setMsg(null); };

  const save = async () => {
    if (act.saveReturnsToDraft && !window.confirm('This blueprint is verified. Saving your changes sends it back to Draft, and it must be checked again before the AI teacher uses it. Save anyway?')) return;
    const r = await run(() => api.blueprintSave(org, bp, row.id, row.node_id ?? undefined));
    if (r) { setMsg(`Saved. Now version ${r.version}, status: ${STATUS_LABEL[r.status as BpStatus] ?? r.status}.`); setDirty(false); reload(); }
  };
  const flow = async (action: 'submit' | 'verify' | 'reject' | 'unverify', label: string, withNote?: string) => {
    if (dirty && !window.confirm('You have unsaved changes. Save them first, or they will be lost. Continue without saving?')) return;
    const r = await run(() => api.blueprintVerify(row.id, action, withNote));
    if (r) { setMsg(label); setNote(''); setNoteFor(null); reload(); }
  };
  const noteErr = noteFor ? noteProblem(note) : null;

  return (
    <div className="col gap-lg">
      <div className="card">
        <div className="row wrap between">
          <div><h2 style={{ margin: 0 }}>{bp.topic}</h2><div className="small muted">{bp.chapter ? `${bp.chapter} · ` : ''}Class {bp.grade} · {bp.subject} · {bp.board} · {bp.durationMin} min</div></div>
          <div className="row wrap gap-sm"><StatusBadge status={row.status} /><span className="pill">Tier {row.tier}</span><span className="pill">v{row.version}</span></div>
        </div>
        {row.review_notes && row.status === 'draft' && <div className="banner" style={{ marginTop: 8 }}><b>Reviewer note:</b> {row.review_notes}</div>}
        <div style={{ marginTop: 8 }}><span className={`pill ${flags ? 'bp-flagcount' : 'green'}`} aria-live="polite">{flagsMessage(flags)}</span></div>
      </div>

      <ErrorNote error={error} />
      {msg && <div className="banner ok" role="status">{msg}</div>}

      <Section title="What children should learn"><TextList label="One goal per line" value={bp.goals} onChange={(v) => edit((b) => ({ ...b, goals: v }))} /></Section>

      <Section title="Ideas children need first">
        {bp.prerequisites.length === 0 && <p className="small muted">None listed.</p>}
        {bp.prerequisites.map((p, i) => (
          <input key={i} className="input" aria-label={`Earlier idea ${i + 1}`} value={p.name} onChange={(e) => edit((b) => ({ ...b, prerequisites: setAt(b.prerequisites, i, { ...p, name: e.target.value }) }))} />))}
      </Section>

      <Section title="Common mistakes">
        {bp.misconceptions.length === 0 && <p className="small muted">None listed.</p>}
        {bp.misconceptions.map((m, i) => (
          <div key={i} className="bp-beat">
            <label className="field">Children often think<textarea className="input bp-area" value={m.wrong} onChange={(e) => edit((b) => ({ ...b, misconceptions: setAt(b.misconceptions, i, { ...m, wrong: e.target.value }) }))} /></label>
            <label className="field">Why<textarea className="input bp-area" value={m.why} onChange={(e) => edit((b) => ({ ...b, misconceptions: setAt(b.misconceptions, i, { ...m, why: e.target.value }) }))} /></label>
            <label className="field">How to fix it<textarea className="input bp-area" value={m.fix} onChange={(e) => edit((b) => ({ ...b, misconceptions: setAt(b.misconceptions, i, { ...m, fix: e.target.value }) }))} /></label>
          </div>))}
      </Section>

      <Section title="Worked examples">
        {bp.examples.length === 0 && <p className="small muted">None listed.</p>}
        {bp.examples.map((ex, i) => (
          <div key={ex.id} className="bp-beat">
            <label className="field">Example {i + 1}<textarea className="input bp-area" value={ex.text} onChange={(e) => edit((b) => ({ ...b, examples: setAt(b.examples, i, { ...ex, text: e.target.value }) }))} /></label>
            <label className="field">Answer<input className="input" value={ex.answer ?? ''} onChange={(e) => edit((b) => ({ ...b, examples: setAt(b.examples, i, { ...ex, answer: e.target.value }) }))} /></label>
          </div>))}
      </Section>

      <Section title="Check questions (answers are shown here for reviewers only)">
        {Object.keys(bp.checks).length === 0 && <p className="small muted">None listed.</p>}
        <ol className="bp-checks">
          {Object.entries(bp.checks).map(([key, q]) => (
            <li key={key}>
              <textarea className="input bp-area" aria-label={`Question ${key}`} value={q.text} onChange={(e) => edit((b) => ({ ...b, checks: { ...b.checks, [key]: { ...q, text: e.target.value } } }))} />
              {q.options && <ul className="small">{q.options.map((o, oi) => <li key={oi}>{o}</li>)}</ul>}
              <label className="field small">Correct answer<input className="input" value={q.answer ?? ''} onChange={(e) => edit((b) => ({ ...b, checks: { ...b.checks, [key]: { ...q, answer: e.target.value } } }))} /></label>
            </li>))}
        </ol>
      </Section>

      <Section title={`Lesson steps (${bp.seeds.length})`}>
        {bp.seeds.map((s, i) => (
          <Seed key={s.id} seed={s} index={i} bp={bp} onChange={(ns) => edit((b) => ({ ...b, seeds: setAt(b.seeds, i, ns) }))} />))}
      </Section>

      <Section title="Summary and dinner-table questions">
        <TextList label="What we learnt today (one per line)" value={bp.recap} onChange={(v) => edit((b) => ({ ...b, recap: v }))} />
      </Section>

      <div className="bp-actions">
        <div className="row wrap">
          {act.canSave && <button className="btn primary" onClick={save} disabled={busy || !dirty}>{busy ? 'Working…' : 'Save changes'}</button>}
          {act.canSave && act.saveReturnsToDraft && <span className="small muted">Saving a verified blueprint sends it back to Draft.</span>}
          {act.submit && <button className="btn" onClick={() => flow('submit', 'Sent for review.')} disabled={busy}>Submit for review</button>}
          {act.verify && <button className="btn good" onClick={() => flow('verify', 'Verified. The AI teacher can now use it.')} disabled={busy || dirty}>Verify</button>}
          {act.sendBack && <button className="btn" onClick={() => setNoteFor('reject')} disabled={busy}>Send back…</button>}
          {act.unverify && <button className="btn danger" onClick={() => setNoteFor('unverify')} disabled={busy}>Retire / Unverify…</button>}
          {dirty && <span className="small" style={{ color: '#8a3b00' }}>You have unsaved changes.</span>}
        </div>
        {act.verify && dirty && <div className="small muted">Save your changes before verifying.</div>}
        {noteFor && (
          <div className="col" style={{ marginTop: 8 }}>
            <label className="field">{noteFor === 'reject' ? 'What needs fixing? (the writer will see this)' : 'Why is this being retired?'}<textarea className="input bp-area" value={note} onChange={(e) => setNote(e.target.value)} /></label>
            {noteErr && note.length > 0 && <span className="bp-err">{noteErr}</span>}
            <div className="row wrap">
              <button className="btn primary" disabled={busy || !!noteErr} onClick={() => flow(noteFor, noteFor === 'reject' ? 'Sent back to the writer.' : 'Retired. It is no longer used by the AI teacher.', note.trim())}>{noteFor === 'reject' ? 'Send back' : 'Retire'}</button>
              <button className="btn" onClick={() => { setNoteFor(null); setNote(''); }}>Cancel</button>
            </div>
          </div>)}
        {!act.canSave && <div className="small muted">You can read this blueprint but not change it.</div>}
      </div>
    </div>);
}

function Section({ title, children }: { title: string; children: React.ReactNode }) { return <div className="card col"><h3 style={{ margin: 0 }}>{title}</h3>{children}</div>; }

function TextList({ label, value, onChange }: { label: string; value: string[]; onChange: (v: string[]) => void }) {
  // keep the raw text while typing so blank lines are not swallowed mid-edit
  const [raw, setRaw] = useState(listToLines(value));
  return <label className="field">{label}<textarea className="input bp-area" value={raw} onChange={(e) => { setRaw(e.target.value); onChange(linesToList(e.target.value)); }} /></label>;
}

function Highlight({ text }: { text: string }) {
  return <>{splitFlags(text).map((p, i) => p.flag ? <mark key={i} className="bp-flag">{p.text}</mark> : <span key={i}>{p.text}</span>)}</>;
}

function Seed({ seed, index, bp, onChange }: { seed: BeatSeed; index: number; bp: Blueprint; onChange: (s: BeatSeed) => void }) {
  const [show, setShow] = useState(false);
  const flagged = countFlagsInText(seed.goal) > 0;
  const n = countFlagsInText(seed.goal);
  return (
    <div className={`bp-beat ${flagged ? 'flagged' : ''}`}>
      <div className="row wrap between">
        <span className="bold">{index + 1}. {MOVE_LABEL[seed.move] ?? seed.move}</span>
        {flagged && <span className="pill bp-flagcount">{n === 1 ? '1 fact to check' : `${n} facts to check`}</span>}
      </div>
      {flagged && <div className="small"><Highlight text={seed.goal} /></div>}
      <label className="field small">What this step must achieve<textarea className="input bp-area" value={seed.goal} onChange={(e) => onChange({ ...seed, goal: e.target.value })} /></label>
      <div className="small muted">{seed.sources?.length ? `Sources: ${seed.sources.map((s) => s.label || s.ref).join('; ')}` : 'No textbook source listed for this step.'}</div>
      <div><button className="btn sm" onClick={() => setShow((s) => !s)}>{show ? 'Hide preview' : 'Preview'}</button></div>
      {show && <SeedPreview seed={seed} bp={bp} />}
    </div>);
}

function SeedPreview({ seed, bp }: { seed: BeatSeed; bp: Blueprint }) {
  const built = useMemo(() => {
    if (!seed.beat) return null;
    try {
      const seg = beatToSegment(seed.beat);
      const script: LessonScript = { v: 1, title: bp.topic, board: bp.board, grade: bp.grade, subject: bp.subject, language: 'en', skills: [], segments: [seg.segment], questions: seg.questions, recap: { points: [] } };
      return { script, warnings: seg.warnings, error: null as string | null };
    } catch (e: any) { return { script: null, warnings: [] as string[], error: String(e?.message ?? e) }; }
  }, [seed.beat, bp.topic, bp.board, bp.grade, bp.subject]);
  if (!built) return <div className="banner">There is no ready-made board for this step yet. The AI teacher will make it live from this goal:<div style={{ marginTop: 4 }}><Highlight text={seed.goal} /></div></div>;
  if (!built.script) return <div className="banner err">This step’s board could not be drawn: {built.error}</div>;
  return <div className="col">{built.warnings.length > 0 && <div className="small muted">Layout notes: {built.warnings.join(' · ')}</div>}<LessonPreview script={built.script} seg={0} simple /></div>;
}
