import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, type ScriptRow } from '../../lib/api';
import { useSession } from '../../lib/session';
import { BOARD_COMMAND_TYPES, BoardCommandSchema, type BoardCommandType, type Explanation, type LessonScript, type Question, type QuestionType, type ScriptChecks, type Segment, type SegmentKind, type TimedCommand } from '../../shared/types';
import { validateScript } from '../../shared/lesson/validate';
import { ErrorNote, Loading, Modal, Page, Tabs, fmtDate, useAction } from '../../ui/kit';
import LessonPreview from './LessonPreview';
import { StatusPill } from './StudioList';
import { KIND_LABEL, SEGMENT_KINDS, WORKSHEET_LEVELS, commandTemplate, copyScript, emptyChecks, moveItem, newSegment, reviewActions, timingProblems, uniqueId, wordList, type WorksheetLevel } from './lib';
import './studio.css';
import '../staff/desks.css';

type RightTab = 'step' | 'questions' | 'worksheets';
const ALT_STYLES = ['analogy', 'diagram', 'example', 'story', 'local'] as const;
const Q_TYPES: QuestionType[] = ['mcq', 'numeric', 'short', 'steps', 'long'];
const Q_TYPE_LABEL: Record<QuestionType, string> = { mcq: 'Multiple choice', numeric: 'Number answer', short: 'Short answer', steps: 'Step-by-step working', long: 'Long answer' };

function runChecks(script: LessonScript): ScriptChecks {
  try { return validateScript(script); } catch (e: any) { return { ...emptyChecks(), errors: [`The automatic checks could not run: ${String(e?.message ?? e)}`] }; }
}

export default function StudioEditor() {
  const { scriptId = '' } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { grant, has } = useSession();
  const [row, setRow] = useState<ScriptRow | null>(null);
  const [script, setScript] = useState<LessonScript | null>(null);
  const [title, setTitle] = useState('');
  const [dirty, setDirty] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sel, setSel] = useState(0);
  const [tab, setTab] = useState<RightTab>('step');
  const [nonce, setNonce] = useState(0);
  const [preview, setPreview] = useState<LessonScript | null>(null);
  const [showChecks, setShowChecks] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const [run, busy, actionError] = useAction();
  const dirtyRef = useRef(false); dirtyRef.current = dirty;

  const adopt = (r: ScriptRow) => { setRow(r); setScript(r.script); setPreview(r.script); setTitle(r.title); setDirty(false); setNonce((n) => n + 1); };
  useEffect(() => {
    let live = true; setRow(null); setLoadError(null);
    api.script(scriptId).then((r) => {
      if (!live) return; adopt(r);
      const step = params.get('step'); const i = step ? r.script?.segments?.findIndex((s) => s.id === step) ?? -1 : -1;
      setSel(i >= 0 ? i : 0);
    }).catch((e) => live && setLoadError(String(e?.message ?? e)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scriptId]);

  // the board preview and the automatic checks follow the edits after a short pause
  useEffect(() => { if (!script) return; const t = setTimeout(() => setPreview(script), 500); return () => clearTimeout(t); }, [script]);
  const checks = useMemo(() => (preview ? runChecks(preview) : emptyChecks()), [preview]);

  // unsaved-changes guard: closing the tab, and any link inside the app
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => { if (dirtyRef.current) { e.preventDefault(); e.returnValue = ''; } };
    const click = (e: MouseEvent) => {
      if (!dirtyRef.current) return;
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      if (!window.confirm('You have unsaved changes to this lesson. Leave without saving?')) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('beforeunload', before); document.addEventListener('click', click, true);
    return () => { window.removeEventListener('beforeunload', before); document.removeEventListener('click', click, true); };
  }, []);

  if (!grant || !has('reviewer', 'coordinator', 'principal', 'admin')) return <Page title="Lesson editor"><div className="card dk-calm"><h2>The lesson editor is for reviewers and coordinators</h2></div></Page>;
  if (loadError) return <Page title="Lesson editor"><ErrorNote error={loadError} /><Link to="/studio">Back to the lesson studio</Link></Page>;
  if (!row || !script) return <Loading what="Opening lesson" />;

  const shared = row.org_id == null;
  const segs = script.segments ?? [];
  const seg = segs[Math.min(sel, segs.length - 1)] as Segment | undefined;
  const change = (f: (s: LessonScript) => LessonScript) => { setScript((s) => (s ? f(s) : s)); setDirty(true); };
  const patchSeg = (i: number, patch: Partial<Segment>) => change((s) => ({ ...s, segments: s.segments.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  const structure = () => setNonce((n) => n + 1);
  const actions = reviewActions({ status: row.status, shared, isReviewer: has('reviewer'), checksOk: checks.ok, dirty });

  const save = () => run(async () => {
    if (row.status === 'checked' && !window.confirm('This lesson is checked. Saving your edit sends it back to draft as a new version, and it cannot be taught until a reviewer checks it again. Save?')) return;
    const final = { ...script, title: title.trim() || script.title };
    adopt(await api.scriptSave(row.id, { title: final.title, script: final, checks: runChecks(final) }));
  });
  const review = (action: 'submit' | 'approve' | 'reject' | 'retire', n?: string) => run(async () => {
    await api.scriptReview(row.id, action, n);
    adopt(await api.script(row.id)); setRejecting(false); setNote('');
  });
  const makeCopy = () => run(async () => {
    const c = copyScript(script, `${row.title} (school copy)`);
    const r = await api.scriptCreate({ org_id: grant.org_id, node_id: row.node_id, grade: row.grade, subject: row.subject, title: c.title, script: c, checks: runChecks(c), generated_by: `copy of ${row.id}` });
    nav(`/studio/${r.id}`);
  });

  const addSegment = (kind: SegmentKind) => { change((s) => { const list = s.segments.slice(); list.splice(sel + 1, 0, newSegment(kind, s.segments.map((x) => x.id))); return { ...s, segments: list }; }); setSel(Math.min(sel + 1, segs.length)); structure(); };
  const delSegment = (i: number) => { if (!window.confirm(`Delete step “${segs[i].title}”?`)) return; change((s) => ({ ...s, segments: s.segments.filter((_, j) => j !== i) })); setSel(Math.max(0, Math.min(sel, segs.length - 2))); structure(); };
  const moveSegment = (i: number, dir: -1 | 1) => { change((s) => ({ ...s, segments: moveItem(s.segments, i, dir) })); setSel(Math.max(0, Math.min(segs.length - 1, i + dir))); structure(); };

  return (
    <div>
      <div className="st-topbar">
        <div className="row wrap">
          <Link to="/studio" className="btn ghost sm" aria-label="Back to lesson studio">←</Link>
          <input className="input grow" style={{ fontWeight: 600, fontSize: 17, minWidth: 220 }} value={title} disabled={shared} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} aria-label="Lesson title" />
          <StatusPill status={row.status} /><span className="pill">v{row.version}</span>
          {shared && <span className="pill purple">Shared library</span>}
          <button className={`btn sm ${checks.ok ? '' : 'danger'}`} onClick={() => setShowChecks((v) => !v)} aria-expanded={showChecks}>
            {checks.ok ? '✓ Checks passed' : `✗ ${checks.errors.length} to fix`}{checks.warnings.length ? ` · ${checks.warnings.length} warnings` : ''}</button>
          {shared ? <button className="btn primary" disabled={busy} onClick={() => void makeCopy()}>Make a school copy to edit</button> : <button className="btn primary" disabled={busy || !dirty} onClick={() => void save()}>{dirty ? 'Save' : 'Saved'}</button>}
          {actions.submit && <button className="btn" disabled={busy || !!actions.submitWhy} title={actions.submitWhy} onClick={() => void review('submit')}>Submit for checking</button>}
          {actions.approve && <button className="btn good" disabled={busy || !checks.ok} title={checks.ok ? '' : 'The automatic checks must pass first.'} onClick={() => void review('approve')}>Mark as checked</button>}
          {actions.reject && <button className="btn" disabled={busy} onClick={() => setRejecting(true)}>Send back</button>}
          {actions.retire && <button className="btn ghost sm" disabled={busy} onClick={() => { if (window.confirm('Retire this lesson? It will no longer be offered to classes.')) void review('retire'); }}>Retire</button>}
        </div>
        <div className="small muted" style={{ marginTop: 6 }}>
          Class {row.grade} · {row.subject} · first draft by {row.generated_by || 'a teacher'}{row.checked_at ? ` · checked ${fmtDate(row.checked_at)}` : ''} · <b>Only checked lessons can be taught to a class.</b>
          {actions.submit && actions.submitWhy ? ` ${actions.submitWhy}` : ''}
          {row.status === 'in_review' && !has('reviewer') ? ' Waiting for a lesson reviewer — only reviewers can mark a lesson as checked or send it back.' : ''}
        </div>
      </div>
      <ErrorNote error={actionError} />
      {shared && <div className="banner" style={{ marginBottom: 10 }}>This lesson belongs to the shared AutoEd library, so it cannot be changed here. Make a school copy to adapt it — the copy starts as a draft and needs checking.</div>}
      {!shared && row.status === 'checked' && <div className="banner" style={{ marginBottom: 10 }}>This lesson is checked and can be taught. If you edit and save it, it goes back to draft as a new version until a reviewer checks it again.</div>}
      {row.review_notes && row.status !== 'checked' && <div className="banner" style={{ marginBottom: 10 }}><b>Reviewer’s note:</b> {row.review_notes}</div>}
      {showChecks && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="row between wrap"><h3>Automatic checks</h3><span className="small muted">{checks.stats.segments} steps · {checks.stats.commands} board commands · {checks.stats.words} words · about {Math.round(checks.stats.minutes)} min</span></div>
          {!checks.errors.length && !checks.warnings.length && <p className="small" style={{ margin: 0 }}>Everything passed. A reviewer still reads and plays the lesson before marking it as checked.</p>}
          {!!checks.errors.length && <><div className="small bold" style={{ color: 'var(--red)' }}>Must fix</div><ul className="dk-list">{checks.errors.map((e, i) => <li key={i}>{e}</li>)}</ul></>}
          {!!checks.warnings.length && <><div className="small bold" style={{ marginTop: 6 }}>Worth a look</div><ul className="dk-list">{checks.warnings.map((e, i) => <li key={i}>{e}</li>)}</ul></>}
        </div>)}

      <div className="st-layout">
        <div className="card" style={{ padding: 10 }}>
          <h3 style={{ padding: '2px 6px' }}>Steps</h3>
          {segs.map((s, i) => (
            <div key={s.id + i} className="row gap-sm">
              <button className={`st-seg ${i === sel ? 'on' : ''}`} onClick={() => { setSel(i); setTab('step'); }} aria-current={i === sel}>
                <span className="tiny muted">{i + 1}</span><span className="t" title={s.title}>{s.title || '(untitled)'}</span><span className="pill tiny">{KIND_LABEL[s.kind] ?? s.kind}</span></button>
            </div>))}
          {!segs.length && <div className="empty small">No steps yet.</div>}
          {!shared && seg && (
            <div className="row gap-sm wrap" style={{ marginTop: 8 }}>
              <button className="btn sm" onClick={() => moveSegment(sel, -1)} disabled={sel === 0} aria-label="Move step up">↑</button>
              <button className="btn sm" onClick={() => moveSegment(sel, 1)} disabled={sel >= segs.length - 1} aria-label="Move step down">↓</button>
              <button className="btn sm" onClick={() => delSegment(sel)}>Delete</button>
            </div>)}
          {!shared && (
            <select className="input" style={{ marginTop: 8 }} value="" onChange={(e) => { if (e.target.value) addSegment(e.target.value as SegmentKind); }} aria-label="Add a step">
              <option value="">+ Add a step after this…</option>{SEGMENT_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>)}
        </div>

        <div className="card">
          {preview && preview.segments?.length ? <LessonPreview script={preview} seg={Math.min(sel, preview.segments.length - 1)} onSeg={setSel} /> : <div className="empty">Add a step to see it on the board.</div>}
          <p className="tiny muted" style={{ margin: '8px 0 0' }}>The preview uses a silent word clock with classroom timing. Tick “With voice” to hear it. Board changes appear about half a second after you stop typing.</p>
        </div>

        <div className="card st-right" style={{ minWidth: 0 }}>
          <Tabs<RightTab> tabs={[{ id: 'step', label: 'This step' }, { id: 'questions', label: `Questions (${Object.keys(script.questions ?? {}).length})` }, { id: 'worksheets', label: 'Worksheets' }]} value={tab} onChange={setTab} />
          <fieldset disabled={shared} style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }}>
          {tab === 'step' && (seg ? <SegmentEditor key={`${seg.id}:${nonce}`} seg={seg} script={script} onChange={(p) => patchSeg(sel, p)} /> : <div className="empty">Choose a step on the left.</div>)}
          {tab === 'questions' && <QuestionsTab script={script} change={change} />}
          {tab === 'worksheets' && <WorksheetsTab script={script} change={change} />}
          </fieldset>
        </div>
      </div>

      {rejecting && (
        <Modal title="Send back to the author" onClose={() => setRejecting(false)}>
          <label className="field">What needs to change?<textarea className="input" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Step 3 says the denominator is added — it is not. The diagram in step 4 has the wrong labels." /></label>
          <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}><button className="btn" onClick={() => setRejecting(false)}>Cancel</button><button className="btn primary" disabled={busy || !note.trim()} onClick={() => void review('reject', note.trim())}>Send back</button></div>
        </Modal>)}
    </div>);
}

// ───────────── one step
function SegmentEditor({ seg, script, onChange }: { seg: Segment; script: LessonScript; onChange: (p: Partial<Segment>) => void }) {
  const [bump, setBump] = useState(0);
  const alts = seg.alt ?? [];
  const setAlt = (i: number, p: Partial<NonNullable<Segment['alt']>[number]>) => onChange({ alt: alts.map((a, j) => (j === i ? { ...a, ...p } : a)) });
  const qids = Object.keys(script.questions ?? {});
  const needsQ = seg.kind === 'prior' || seg.kind === 'check' || seg.kind === 'exit' || seg.kind === 'you_try';
  return (
    <div className="col">
      <div className="row"><label className="field grow">Step title<input className="input" value={seg.title} onChange={(e) => onChange({ title: e.target.value })} /></label>
        <label className="field">Kind<select className="input" value={seg.kind} onChange={(e) => onChange({ kind: e.target.value as SegmentKind })}>{SEGMENT_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></label></div>
      <ExplanationEditor key={`main:${bump}`} label="What the AI says" value={seg} onChange={(p) => onChange(p)} onStructure={() => setBump((b) => b + 1)} />
      <label className="field">Question asked in this step{needsQ && !seg.question && <span className="small" style={{ color: 'var(--red)' }}> — this kind of step needs one</span>}
        <select className="input" value={seg.question ?? ''} onChange={(e) => onChange({ question: e.target.value || undefined })}>
          <option value="">No question</option>{qids.map((id) => <option key={id} value={id}>{id} — {script.questions[id].text.slice(0, 60)}</option>)}
          {seg.question && !qids.includes(seg.question) && <option value={seg.question}>{seg.question} (missing)</option>}
        </select></label>

      <div>
        <div className="row between"><h3>Other ways to explain this step</h3>
          {alts.length < 2 && <button className="btn sm" onClick={() => { onChange({ alt: [...alts, { style: alts.length ? 'diagram' : 'analogy', narration: '', commands: [] }] }); setBump((b) => b + 1); }}>+ Add explanation {alts.length + 1}</button>}</div>
        <p className="small muted">Used when the class presses “I’m lost” or a quick check goes badly. A good step has two: for example an analogy and a diagram.</p>
        {alts.map((a, i) => (
          <div key={`${i}:${bump}`} className="dk-nest col" style={{ marginBottom: 10 }}>
            <div className="row between"><label className="row gap-sm small bold">Alt {i + 1} · style
              <select className="input dk-select" value={a.style} onChange={(e) => setAlt(i, { style: e.target.value as (typeof ALT_STYLES)[number] })}>{ALT_STYLES.map((s) => <option key={s} value={s}>{s === 'local' ? 'local context' : s}</option>)}</select></label>
              <button className="btn ghost sm" onClick={() => { onChange({ alt: alts.filter((_, j) => j !== i) }); setBump((b) => b + 1); }}>Remove</button></div>
            <ExplanationEditor label="Narration" value={a} onChange={(p) => setAlt(i, p)} onStructure={() => setBump((b) => b + 1)} />
          </div>))}
      </div>

      <div>
        <h3>The same step in Hindi and Telugu</h3>
        <p className="small muted">Spoken only — the writing on the board stays in English.</p>
        <label className="field">Hindi<textarea className="input" rows={3} lang="hi" value={seg.translations?.hi ?? ''} onChange={(e) => onChange({ translations: { ...seg.translations, hi: e.target.value || undefined } })} /></label>
        <label className="field" style={{ marginTop: 8 }}>Telugu<textarea className="input" rows={3} lang="te" value={seg.translations?.te ?? ''} onChange={(e) => onChange({ translations: { ...seg.translations, te: e.target.value || undefined } })} /></label>
      </div>
      {!!seg.sources?.length && <div className="small muted">Sources: {seg.sources.map((s) => s.label ?? s.ref).join('; ')}</div>}
    </div>);
}

function ExplanationEditor({ label, value, onChange, onStructure }: { label: string; value: Explanation; onChange: (p: Partial<Explanation>) => void; onStructure: () => void }) {
  const ws = useMemo(() => wordList(value.narration ?? ''), [value.narration]);
  const cmds = value.commands ?? [];
  const at = new Set(cmds.map((c) => c.at));
  const problems = timingProblems(value.narration ?? '', cmds);
  const setCmd = (i: number, p: Partial<TimedCommand>) => onChange({ commands: cmds.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  const add = (type: BoardCommandType) => { onChange({ commands: [...cmds, { at: Math.max(0, Math.min(ws.length - 1, cmds.length ? cmds[cmds.length - 1].at + 3 : 0)), cmd: commandTemplate(type) }] }); onStructure(); };
  return (
    <div className="col gap-sm">
      <label className="field">{label}<textarea className="input" rows={5} value={value.narration ?? ''} onChange={(e) => onChange({ narration: e.target.value })} /></label>
      <div className="row between small muted"><span>{ws.length} words · about {Math.max(1, Math.round((ws.length / 130) * 60))} seconds</span><span>Numbers under the words are the word positions</span></div>
      {!!ws.length && <div className="st-ruler" aria-label="Word positions">{ws.map((w, i) => <span key={i} className={`st-word ${at.has(i) ? 'cmd' : ''}`} title={at.has(i) ? 'A board command starts at this word' : `Word ${i}`}>{w}<i>{i}</i></span>)}</div>}
      <div className="row between"><span className="small bold">What appears on the board ({cmds.length})</span>
        <select className="input dk-select" value="" onChange={(e) => { if (e.target.value) add(e.target.value as BoardCommandType); }} aria-label="Add a board command">
          <option value="">+ Add to board…</option>{BOARD_COMMAND_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select></div>
      {cmds.map((c, i) => (
        <CommandRow key={i} at={c.at} cmd={c.cmd} words={ws.length} onAt={(n) => setCmd(i, { at: n })} onCmd={(cmd) => setCmd(i, { cmd })}
          onDelete={() => { onChange({ commands: cmds.filter((_, j) => j !== i) }); onStructure(); }}
          onMove={(d) => { onChange({ commands: moveItem(cmds, i, d) }); onStructure(); }} />))}
      {!!problems.length && <ul className="dk-list small" style={{ color: 'var(--red)' }}>{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
    </div>);
}

function CommandRow({ at, cmd, words, onAt, onCmd, onDelete, onMove }: { at: number; cmd: TimedCommand['cmd']; words: number; onAt: (n: number) => void; onCmd: (c: TimedCommand['cmd']) => void; onDelete: () => void; onMove: (d: -1 | 1) => void }) {
  const [text, setText] = useState(() => JSON.stringify(cmd, null, 1));
  const [error, setError] = useState<string | null>(null);
  const edit = (t: string) => {
    setText(t);
    let parsed: unknown;
    try { parsed = JSON.parse(t); } catch { setError('Not valid yet — check the brackets, commas and quotes.'); return; }
    const r = BoardCommandSchema.safeParse(parsed);
    if (!r.success) { setError(r.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'command'}: ${i.message}`).join(' · ')); return; }
    setError(null); onCmd(parsed as TimedCommand['cmd']);
  };
  return (
    <div className={`st-cmd ${error ? 'bad' : ''}`}>
      <div className="row gap-sm" style={{ marginBottom: 6 }}>
        <label className="row gap-sm small bold">At word<input className="input st-at" type="number" min={0} max={Math.max(0, words - 1)} value={at} onChange={(e) => onAt(Math.max(0, Math.floor(Number(e.target.value) || 0)))} /></label>
        <span className="pill blue">{(cmd as any)?.type ?? 'command'}</span><span className="grow" />
        <button className="btn ghost sm" onClick={() => onMove(-1)} aria-label="Move command up">↑</button><button className="btn ghost sm" onClick={() => onMove(1)} aria-label="Move command down">↓</button>
        <button className="btn ghost sm" onClick={onDelete} aria-label="Delete command">✕</button>
      </div>
      <textarea className="input" spellCheck={false} value={text} onChange={(e) => edit(e.target.value)} aria-label="Board command" aria-invalid={!!error} />
      {error && <div className="small" role="alert" style={{ color: '#a52a2a', marginTop: 4 }}>{error} <span className="muted">(the last valid version is kept until this is fixed)</span></div>}
    </div>);
}

// ───────────── questions
function QuestionEditor({ q, onChange, onDelete, allowSimilar }: { q: Question; onChange: (q: Question) => void; onDelete?: () => void; allowSimilar?: boolean }) {
  const set = (p: Partial<Question>) => onChange({ ...q, ...p });
  const opts = q.options ?? [];
  const rubric = q.rubric ?? [];
  return (
    <div className="st-cmd col gap-sm">
      <div className="row gap-sm wrap"><span className="pill">{q.id}</span>
        <select className="input dk-select" value={q.type} onChange={(e) => set({ type: e.target.value as QuestionType, options: e.target.value === 'mcq' ? (opts.length ? opts : ['', '', '', '']) : undefined })} aria-label="Question type">{Q_TYPES.map((t) => <option key={t} value={t}>{Q_TYPE_LABEL[t]}</option>)}</select>
        <label className="row gap-sm small bold">Marks<input className="input st-at" type="number" min={0} step={0.5} value={q.marks} onChange={(e) => set({ marks: Number(e.target.value) || 0 })} /></label>
        <span className="grow" />{onDelete && <button className="btn ghost sm" onClick={onDelete}>Delete</button>}</div>
      <label className="field">Question<textarea className="input" rows={2} value={q.text} onChange={(e) => set({ text: e.target.value })} /></label>
      {q.type === 'mcq' && (
        <div className="col gap-sm">
          <span className="small bold">Options — choose the correct one</span>
          {opts.map((o, i) => (
            <div key={i} className="row gap-sm">
              <input type="radio" name={`ans-${q.id}`} checked={!!o && q.answer === o} onChange={() => set({ answer: o })} aria-label={`Option ${i + 1} is correct`} />
              <input className="input" value={o} onChange={(e) => set({ options: opts.map((x, j) => (j === i ? e.target.value : x)), answer: q.answer === o ? e.target.value : q.answer })} aria-label={`Option ${i + 1}`} />
              <button className="btn ghost sm" onClick={() => set({ options: opts.filter((_, j) => j !== i), answer: q.answer === o ? '' : q.answer })} aria-label="Remove option">✕</button>
            </div>))}
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => set({ options: [...opts, ''] })}>+ Option</button>
        </div>)}
      {q.type !== 'mcq' && q.type !== 'long' && <label className="field">{q.type === 'steps' ? 'Final answer' : q.type === 'short' ? 'Accepted answer (use | between alternatives)' : 'Answer'}<input className="input" value={q.answer ?? ''} onChange={(e) => set({ answer: e.target.value })} /></label>}
      {(q.type === 'steps' || q.type === 'long') && (
        <div className="col gap-sm">
          <span className="small bold">Marking steps</span>
          {rubric.map((r, i) => (
            <div key={i} className="row gap-sm">
              <input className="input" placeholder="What earns the mark" value={r.step} onChange={(e) => set({ rubric: rubric.map((x, j) => (j === i ? { ...x, step: e.target.value } : x)) })} aria-label="Rubric step" />
              {q.type === 'steps' && <input className="input" placeholder="Expected line" value={r.expect ?? ''} onChange={(e) => set({ rubric: rubric.map((x, j) => (j === i ? { ...x, expect: e.target.value } : x)) })} aria-label="Expected line" />}
              <input className="input st-at" type="number" min={0} step={0.5} value={r.marks} onChange={(e) => set({ rubric: rubric.map((x, j) => (j === i ? { ...x, marks: Number(e.target.value) || 0 } : x)) })} aria-label="Marks for this step" />
              <button className="btn ghost sm" onClick={() => set({ rubric: rubric.filter((_, j) => j !== i) })} aria-label="Remove step">✕</button>
            </div>))}
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => set({ rubric: [...rubric, { step: '', marks: 1 }] })}>+ Marking step</button>
        </div>)}
      <div className="grid c2">
        <label className="field">Hint<input className="input" value={q.hint ?? ''} onChange={(e) => set({ hint: e.target.value || undefined })} /></label>
        <label className="field">Skill<input className="input" value={q.skill ?? ''} onChange={(e) => set({ skill: e.target.value || undefined })} /></label>
      </div>
      <label className="field">Explanation shown after answering<textarea className="input" rows={2} value={q.explain ?? ''} onChange={(e) => set({ explain: e.target.value || undefined })} /></label>
      {allowSimilar && (q.similar
        ? <div className="dk-nest"><div className="row between"><span className="small bold">Similar question (shown after a wrong answer)</span><button className="btn ghost sm" onClick={() => set({ similar: undefined })}>Remove</button></div>
            <QuestionEditor q={q.similar as Question} onChange={(s) => { const { similar: _drop, ...rest } = s; set({ similar: rest }); }} /></div>
        : <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => set({ similar: { id: `${q.id}_similar`, type: q.type, text: '', options: q.type === 'mcq' ? ['', '', '', ''] : undefined, answer: '', marks: q.marks } })}>+ Similar question for the fix-it loop</button>)}
    </div>);
}

function QuestionsTab({ script, change }: { script: LessonScript; change: (f: (s: LessonScript) => LessonScript) => void }) {
  const qs = script.questions ?? {};
  const used = (id: string) => script.segments.filter((s) => s.question === id).map((s) => s.title);
  const add = () => change((s) => { const id = uniqueId('q', [...Object.keys(s.questions ?? {}), ...Object.keys(s.worksheetQuestions ?? {})]); return { ...s, questions: { ...s.questions, [id]: { id, type: 'mcq', text: '', options: ['', '', '', ''], answer: '', marks: 1 } } }; });
  const del = (id: string) => { const u = used(id); if (!window.confirm(u.length ? `This question is asked in “${u.join('”, “')}”. Delete it anyway?` : 'Delete this question?')) return; change((s) => { const { [id]: _drop, ...rest } = s.questions; return { ...s, questions: rest }; }); };
  return (
    <div className="col">
      <p className="small muted" style={{ margin: 0 }}>Questions asked during the lesson: prior-knowledge checks, quick checks, “you try” and exit questions.</p>
      {Object.values(qs).map((q) => (
        <div key={q.id}><QuestionEditor q={q} allowSimilar onChange={(n) => change((s) => ({ ...s, questions: { ...s.questions, [q.id]: n } }))} onDelete={() => del(q.id)} />
          <div className="tiny muted" style={{ marginTop: 2 }}>{used(q.id).length ? `Asked in: ${used(q.id).join(', ')}` : 'Not asked in any step yet'}</div></div>))}
      {!Object.keys(qs).length && <div className="empty small">No questions yet.</div>}
      <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={add}>+ Add question</button>
    </div>);
}

const LEVEL_LABEL: Record<WorksheetLevel, { name: string; hint: string }> = {
  support: { name: 'Support', hint: 'For students who need more scaffolding: smaller steps, more hints.' },
  core: { name: 'Core', hint: 'What every student in the class should be able to do.' },
  stretch: { name: 'Stretch', hint: 'For students who are ready to go further.' },
};
function WorksheetsTab({ script, change }: { script: LessonScript; change: (f: (s: LessonScript) => LessonScript) => void }) {
  const [level, setLevel] = useState<WorksheetLevel>('core');
  const ids = script.worksheets?.[level] ?? [];
  const sheets = (s: LessonScript) => ({ support: [], core: [], stretch: [], ...(s.worksheets ?? {}) });
  const add = () => change((s) => {
    const id = uniqueId(`w${level[0]}`, [...Object.keys(s.questions ?? {}), ...Object.keys(s.worksheetQuestions ?? {})]);
    return { ...s, worksheets: { ...sheets(s), [level]: [...(s.worksheets?.[level] ?? []), id] }, worksheetQuestions: { ...(s.worksheetQuestions ?? {}), [id]: { id, type: 'short', text: '', answer: '', marks: 1 } } };
  });
  const remove = (id: string) => change((s) => {
    const ws = { ...sheets(s), [level]: (s.worksheets?.[level] ?? []).filter((x) => x !== id) };
    const still = WORKSHEET_LEVELS.some((l) => ws[l].includes(id));
    const wq = { ...(s.worksheetQuestions ?? {}) }; if (!still) delete wq[id];
    return { ...s, worksheets: ws, worksheetQuestions: wq };
  });
  const setQ = (id: string, q: Question) => change((s) => (s.worksheetQuestions?.[id] || !s.questions?.[id] ? { ...s, worksheetQuestions: { ...(s.worksheetQuestions ?? {}), [id]: q } } : { ...s, questions: { ...s.questions, [id]: q } }));
  const move = (i: number, d: -1 | 1) => change((s) => ({ ...s, worksheets: { ...sheets(s), [level]: moveItem(s.worksheets?.[level] ?? [], i, d) } }));
  return (
    <div className="col">
      <div className="row gap-sm wrap" role="group" aria-label="Worksheet level">{WORKSHEET_LEVELS.map((l) => <button key={l} className={`btn sm ${l === level ? 'primary' : ''}`} onClick={() => setLevel(l)}>{LEVEL_LABEL[l].name} ({script.worksheets?.[l]?.length ?? 0})</button>)}</div>
      <p className="small muted" style={{ margin: 0 }}>{LEVEL_LABEL[level].hint} Each student gets the level that fits them; the level is never shown as a label to other students.</p>
      {ids.map((id, i) => {
        const q = script.worksheetQuestions?.[id] ?? script.questions?.[id];
        return (
          <div key={id}>
            <div className="row gap-sm" style={{ justifyContent: 'flex-end' }}><button className="btn ghost sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button><button className="btn ghost sm" onClick={() => move(i, 1)} disabled={i === ids.length - 1} aria-label="Move down">↓</button></div>
            {q ? <QuestionEditor q={q} allowSimilar onChange={(n) => setQ(id, n)} onDelete={() => remove(id)} /> : <div className="st-cmd bad row between"><span>Question “{id}” is listed on this worksheet but does not exist.</span><button className="btn sm" onClick={() => remove(id)}>Remove</button></div>}
          </div>);
      })}
      {!ids.length && <div className="empty small">No questions on the {LEVEL_LABEL[level].name.toLowerCase()} worksheet yet.</div>}
      <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={add}>+ Add worksheet question</button>
    </div>);
}
