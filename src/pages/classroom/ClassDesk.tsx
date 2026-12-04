// Class desk: where a mentor or coordinator gets a class ready — start a lesson on the board, see how each
// student is doing (never ranked), check worksheets and keep notes.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, type RosterStudent, type SectionInfo, type SessionMode, type StudentPrefs } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Bar, Empty, ErrorNote, Loading, Modal, Page, Tabs, fmtDate, fmtTime, pct, useAction, useLoad } from '../../ui/kit';
import { MODES, MODE_HELP, MODE_ORDER, isSessionMode } from './teaching';
import './ClassDesk.css';

type Overview = Awaited<ReturnType<typeof api.sectionOverview>>;
type OverviewStudent = Overview['students'][number];
type Submission = Awaited<ReturnType<typeof api.submissionsReview>>[number];
type NoteCategory = 'positive' | 'note' | 'follow_up' | 'incident';
type TabId = 'students' | 'sessions' | 'worksheets' | 'pairs';

const SECTION_KEY = 'classroom.desk.section';
const NOTE_KINDS: { id: NoteCategory; label: string }[] = [
  { id: 'positive', label: 'Well done' }, { id: 'note', label: 'Note' }, { id: 'follow_up', label: 'Follow up' }, { id: 'incident', label: 'Incident' },
];
const DEFAULT_PREFS: StudentPrefs = { house: null, language: 'en', dyslexia_font: false, read_aloud: false, slow_pace: false, extra_time_pct: 0, simplified_worksheets: false };
const masteryToneOf = (v: number | null): 'green' | 'amber' | 'red' | undefined => (v == null ? undefined : v >= 0.75 ? 'green' : v >= 0.5 ? 'amber' : 'red');
const byRoll = (a: { roll_no: string | null; name: string }, b: { roll_no: string | null; name: string }) =>
  (a.roll_no ?? '￿').localeCompare(b.roll_no ?? '￿', 'en', { numeric: true }) || a.name.localeCompare(b.name);
const STATUS_LABEL: Record<string, string> = { live: 'Running now', paused: 'Paused', ended: 'Finished', scheduled: 'Planned' };

export default function ClassDesk() {
  const { grant, has } = useSession();
  const orgId = grant?.org_id ?? '';
  const sections = useLoad<SectionInfo[]>(() => (orgId ? api.sections(orgId) : Promise.resolve([])), [orgId]);
  const [picked, setPicked] = useState<string | null>(() => localStorage.getItem(SECTION_KEY));

  const list = useMemo(() => [...(sections.data ?? [])].sort((a, b) => a.grade - b.grade || a.label.localeCompare(b.label, 'en', { numeric: true })), [sections.data]);
  const section = list.find((s) => s.section_id === picked) ?? list.find((s) => s.section_id === grant?.section_id) ?? list[0] ?? null;
  const choose = (id: string) => { localStorage.setItem(SECTION_KEY, id); setPicked(id); };

  if (!has('mentor', 'coordinator', 'principal', 'admin')) {
    return <Page title="Class desk"><Empty>This page is for classroom mentors and coordinators.</Empty></Page>;
  }
  return (
    <Page title="Class desk" sub={section ? `${section.label} · ${section.board} · Grade ${section.grade} · ${section.n_students} students` : 'Your classes'}
      actions={list.length > 1 && section ? (
        <label className="field">Class
          <select className="input" value={section.section_id} onChange={(e) => choose(e.target.value)}>
            {list.map((s) => <option key={s.section_id} value={s.section_id}>{s.label}{s.room ? ` · Room ${s.room}` : ''}</option>)}
          </select>
        </label>
      ) : undefined}>
      <ErrorNote error={sections.error} />
      {sections.loading && !sections.data ? <Loading what="Finding your classes" />
        : !section ? <Empty>No class has been set up for you yet. Ask your coordinator to add you to a class.</Empty>
          : <SectionDesk key={section.section_id} section={section} />}
    </Page>
  );
}

function SectionDesk({ section }: { section: SectionInfo }) {
  const [tab, setTab] = useState<TabId>('students');
  const overview = useLoad(() => api.sectionOverview(section.section_id), [section.section_id]);
  const roster = useLoad(() => api.roster(section.section_id), [section.section_id]);
  const review = useLoad(() => api.submissionsReview(section.section_id), [section.section_id]);
  const [openId, setOpenId] = useState<string | null>(null);

  const toCheck = (review.data ?? []).filter((s) => !s.teacher_verified).length;
  const open = openId ? overview.data?.students.find((s) => s.id === openId) ?? null : null;
  return (
    <div className="col gap-lg">
      <StartClass section={section} />
      <div>
        <Tabs<TabId> value={tab} onChange={setTab} tabs={[
          { id: 'students', label: 'Students' },
          { id: 'worksheets', label: toCheck ? `Worksheets to check (${toCheck})` : 'Worksheets to check' },
          { id: 'sessions', label: 'Recent classes' },
          { id: 'pairs', label: 'Study partners' },
        ]} />
        {tab === 'students' && <Students overview={overview.data} loading={overview.loading} error={overview.error} onOpen={setOpenId} />}
        {tab === 'worksheets' && <Worksheets list={review.data} loading={review.loading} error={review.error} reload={review.reload} />}
        {tab === 'sessions' && <RecentClasses sectionId={section.section_id} />}
        {tab === 'pairs' && <StudyPartners sectionId={section.section_id} />}
      </div>
      {open && (
        <StudentDrawer student={open} rosterRow={roster.data?.find((r) => r.id === open.id) ?? null} onClose={() => setOpenId(null)}
          onChanged={() => { void overview.reload(); void roster.reload(); }} />
      )}
    </div>
  );
}

// ───────────────────────── start a class ─────────────────────────
function StartClass({ section }: { section: SectionInfo }) {
  const navigate = useNavigate();
  const lessons = useLoad(() => api.checkedScripts(section.section_id), [section.section_id]);
  const active = useLoad(() => api.activeSession(section.section_id), [section.section_id]);
  const [scriptId, setScriptId] = useState('');
  const [mode, setMode] = useState<SessionMode>(() => { const m = localStorage.getItem('classroom.desk.mode'); return isSessionMode(m) ? m : 'full_teach'; });

  const list = useMemo(() => [...(lessons.data ?? [])].sort((a, b) => a.subject.localeCompare(b.subject) || a.title.localeCompare(b.title, 'en', { numeric: true })), [lessons.data]);
  const subjects = useMemo(() => [...new Set(list.map((l) => l.subject))], [list]);
  useEffect(() => { if (scriptId && !list.some((l) => l.id === scriptId)) setScriptId(''); }, [list, scriptId]);
  const chosen = list.find((l) => l.id === scriptId) ?? null;
  const pickMode = (m: SessionMode) => { localStorage.setItem('classroom.desk.mode', m); setMode(m); };
  const boardUrl = `/board/${section.classroom_id}`;
  const remoteUrl = `/mentor/${section.classroom_id}`;
  const running = active.data && active.data.status !== 'ended' ? active.data : null;
  const runningTitle = running ? list.find((l) => l.id === running.script_id)?.title ?? null : null;

  return (
    <div className="card cd-start">
      <div className="row between wrap">
        <h2>Start a class</h2>
        <div className="row wrap">
          {section.room && <span className="pill">Room {section.room}</span>}
          <span className="pill blue" title="The code of the smart board in this classroom">Board code: <b className="cd-code">{section.device_code ?? 'not set'}</b></span>
        </div>
      </div>

      {running && (
        <div className="banner ok row between wrap">
          <span><b>A class is running now</b>{runningTitle ? ` — ${runningTitle}` : ''} · started {fmtTime(running.started_at)} · {MODES[running.mode]?.label ?? running.mode}</span>
          <span className="row wrap">
            <Link className="btn" to={boardUrl}>Open the board</Link>
            <Link className="btn primary" to={remoteUrl}>Open mentor remote</Link>
          </span>
        </div>
      )}

      <ErrorNote error={lessons.error} />
      <div className="cd-start-grid">
        <div className="col">
          <label className="field">1. Choose a checked lesson
            <select className="input cd-select" value={scriptId} onChange={(e) => setScriptId(e.target.value)} disabled={lessons.loading || list.length === 0}>
              <option value="">{lessons.loading ? 'Loading lessons…' : list.length ? 'Choose a lesson…' : 'No checked lessons yet'}</option>
              {subjects.map((sub) => (
                <optgroup key={sub} label={sub}>
                  {list.filter((l) => l.subject === sub).map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          {chosen ? (
            <div className="small muted">{chosen.subject} · Grade {chosen.grade} · {chosen.segments} parts · checked by a teacher on {fmtDate(chosen.checked_at)}{chosen.shared ? ' · shared lesson' : ''}</div>
          ) : !lessons.loading && list.length === 0 ? (
            <div className="small muted">Only lessons that a teacher has checked can be taught. They appear here once they are approved in the Lesson studio.</div>
          ) : <div className="small muted">Only lessons checked by a teacher are listed.</div>}
        </div>
        <div className="col">
          <div className="field">2. How will you use the AI teacher?</div>
          <div className="cd-modes" role="radiogroup" aria-label="Type of class">
            {MODE_ORDER.map((m) => (
              <button key={m} role="radio" aria-checked={mode === m} className={`cd-mode ${mode === m ? 'on' : ''}`} onClick={() => pickMode(m)}>
                <b>{MODES[m].label}</b><span>{MODE_HELP[m]}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="row wrap">
        <button className="btn primary lg" disabled={!scriptId} onClick={() => navigate(`${boardUrl}?script=${encodeURIComponent(scriptId)}&mode=${mode}`)}>Open on this board</button>
        <Link className="btn lg" to={remoteUrl}>Open mentor remote</Link>
        <span className="small muted grow">Use “Open on this board” on the classroom smart board. Open the mentor remote on your phone to control it while you walk around.</span>
      </div>
    </div>
  );
}

// ───────────────────────── students ─────────────────────────
function Students({ overview, loading, error, onOpen }: { overview: Overview | null; loading: boolean; error: string | null; onOpen(id: string): void }) {
  if (error) return <ErrorNote error={error} />;
  if (!overview) return loading ? <Loading what="Loading students" /> : <Empty>No students yet.</Empty>;
  const students = [...overview.students].sort(byRoll);
  const topics = overview.topics.filter((t) => t.weak_students > 0).sort((a, b) => b.weak_students - a.weak_students).slice(0, 6);
  return (
    <div className="col gap-lg">
      {(topics.length > 0 || overview.coverage.length > 0) && (
        <div className="grid c2">
          <div className="card flat">
            <h3>Topics the class needs more help with</h3>
            {topics.length === 0 ? <div className="small muted">Nothing stands out right now.</div> : topics.map((t) => (
              <div key={t.node_id} className="cd-topic">
                <span className="grow">{t.name} <span className="muted small">· {t.subject}</span></span>
                <span className="pill amber">{t.weak_students} need help</span>
                <span className="small muted cd-num">{pct(t.class_avg)}</span>
              </div>
            ))}
          </div>
          <div className="card flat">
            <h3>Syllabus covered</h3>
            {overview.coverage.length === 0 ? <div className="small muted">No plan has been set for this class yet.</div> : overview.coverage.map((c) => (
              <div key={c.subject} className="cd-topic">
                <span className="cd-subject">{c.subject}</span>
                <span className="grow"><Bar value={c.planned ? c.taught / c.planned : 0} /></span>
                <span className="small muted cd-num">{c.taught} of {c.planned}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="card">
        {students.length === 0 ? <Empty>No students are in this class yet.</Empty> : (
          <>
            <div className="cd-table-wrap">
              <table className="table">
                <thead><tr><th>Roll</th><th>Student</th><th>Learning so far</th><th>Topics to strengthen</th><th>Worksheets pending</th><th>Last active</th><th /></tr></thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.id} className="cd-row" onClick={() => onOpen(s.id)}>
                      <td className="muted">{s.roll_no ?? '—'}</td>
                      <td><button className="cd-name" onClick={(e) => { e.stopPropagation(); onOpen(s.id); }}>{s.name}</button></td>
                      <td><div className="cd-mastery"><Bar value={s.mastery ?? 0} tone={masteryToneOf(s.mastery)} /><span className="small">{s.mastery == null ? 'Not started' : pct(s.mastery)}</span></div></td>
                      <td>{s.weak > 0 ? <span className="pill amber">{s.weak} topic{s.weak === 1 ? '' : 's'}</span> : <span className="muted small">None</span>}</td>
                      <td>{s.pending > 0 ? <span className="pill blue">{s.pending}</span> : <span className="muted small">None</span>}</td>
                      <td className="small muted">{fmtDate(s.last_active)}</td>
                      <td>{s.follow_up && <span className="pill red">Follow up</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="tiny muted" style={{ marginTop: 8 }}>Listed by roll number. Students are never ranked against each other. Tap a student for details, notes and learning support.</div>
          </>
        )}
      </div>
    </div>
  );
}

function StudentDrawer({ student, rosterRow, onClose, onChanged }: { student: OverviewStudent; rosterRow: RosterStudent | null; onClose(): void; onChanged(): void }) {
  const skills = useLoad(() => api.skillMap(student.id), [student.id]);
  const [prefs, setPrefs] = useState<StudentPrefs>(rosterRow?.prefs ?? DEFAULT_PREFS);
  const [cat, setCat] = useState<NoteCategory>('note');
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [run, busy, error] = useAction();
  const [runPref, prefBusy, prefError] = useAction();
  useEffect(() => { if (rosterRow?.prefs) setPrefs(rosterRow.prefs); }, [rosterRow]);

  const saveNote = async (category: NoteCategory, text: string) => {
    const ok = await run(async () => { await api.behaviourLog(student.id, category, text); return true; });
    if (!ok) return;
    setNote(''); setSaved(category === 'follow_up' ? 'Marked for follow-up.' : 'Note saved.');
    onChanged();
  };
  const setPref = async (patch: Partial<StudentPrefs>) => {
    const before = prefs;
    setPrefs({ ...prefs, ...patch });
    const res = await runPref(() => api.prefsUpdate(student.id, patch));
    if (res) { setPrefs({ ...DEFAULT_PREFS, ...res }); onChanged(); } else setPrefs(before);
  };

  const summary = useMemo(() => {
    const map = skills.data; if (!map) return null;
    const subjects = map.subjects.map((sub) => {
      const topics = sub.chapters.flatMap((c) => c.topics);
      return { subject: sub.subject, mastered: topics.filter((t) => t.status === 'mastered').length, shaky: topics.filter((t) => t.status === 'shaky').length, weak: topics.filter((t) => t.status === 'weak').length, total: topics.length };
    });
    const needs = map.subjects.flatMap((sub) => sub.chapters.flatMap((c) => c.topics.filter((t) => t.status === 'weak' || t.status === 'shaky').map((t) => ({ ...t, subject: sub.subject }))))
      .sort((a, b) => (a.status === b.status ? 0 : a.status === 'weak' ? -1 : 1)).slice(0, 8);
    return { subjects, needs, patterns: map.error_patterns.slice(0, 3), advice: map.advice?.mentor ?? [] };
  }, [skills.data]);

  const toggles: { key: 'dyslexia_font' | 'read_aloud' | 'slow_pace' | 'simplified_worksheets'; label: string; hint: string }[] = [
    { key: 'dyslexia_font', label: 'Easy-read font', hint: 'Wider letters and spacing on the tablet' },
    { key: 'read_aloud', label: 'Read aloud', hint: 'Questions can be read out' },
    { key: 'slow_pace', label: 'Slower pace', hint: 'More time on each step' },
    { key: 'simplified_worksheets', label: 'Simpler worksheets', hint: 'Shorter questions, same ideas' },
  ];

  return (
    <Modal title={student.name} onClose={onClose}>
      <div className="col gap-lg">
        <div className="row wrap">
          {student.roll_no && <span className="pill">Roll {student.roll_no}</span>}
          <span className="pill blue">Learning so far: {student.mastery == null ? 'not started' : pct(student.mastery)}</span>
          {student.pending > 0 && <span className="pill">{student.pending} worksheet{student.pending === 1 ? '' : 's'} pending</span>}
          {student.follow_up && <span className="pill red">Follow up</span>}
        </div>

        <section>
          <h3>Skill map</h3>
          <ErrorNote error={skills.error} />
          {skills.loading && !summary ? <Loading what="Loading skill map" /> : !summary ? null : summary.subjects.length === 0 ? <div className="small muted">No work recorded yet.</div> : (
            <div className="col gap-sm">
              {summary.subjects.map((s) => (
                <div key={s.subject} className="cd-topic">
                  <span className="cd-subject">{s.subject}</span>
                  <span className="grow"><Bar value={s.total ? s.mastered / s.total : 0} tone="green" /></span>
                  <span className="small muted">{s.mastered} strong · {s.shaky} shaky · {s.weak} need help</span>
                </div>
              ))}
              {summary.needs.length > 0 && (
                <div><div className="small bold">Topics to strengthen</div>
                  <div className="row wrap gap-sm" style={{ marginTop: 4 }}>{summary.needs.map((t) => <span key={t.id} className={`pill ${t.status === 'weak' ? 'red' : 'amber'}`} title={t.subject}>{t.name}</span>)}</div></div>
              )}
              {summary.patterns.length > 0 && (
                <div><div className="small bold">Mistakes that repeat</div>
                  <ul className="cd-list">{summary.patterns.map((p, i) => <li key={i}>{p.pattern} <span className="muted small">· seen {p.count} time{p.count === 1 ? '' : 's'}</span></li>)}</ul></div>
              )}
              {summary.advice.length > 0 && (
                <div className="card tint flat"><div className="small bold">What may help</div><ul className="cd-list">{summary.advice.slice(0, 4).map((a, i) => <li key={i}>{a}</li>)}</ul></div>
              )}
            </div>
          )}
        </section>

        <section>
          <h3>Note or follow-up</h3>
          <div className="row wrap gap-sm" role="radiogroup" aria-label="Kind of note">
            {NOTE_KINDS.map((k) => <button key={k.id} role="radio" aria-checked={cat === k.id} className={`btn sm ${cat === k.id ? 'primary' : ''}`} onClick={() => setCat(k.id)}>{k.label}</button>)}
          </div>
          <textarea className="input" rows={3} style={{ marginTop: 8 }} value={note} onChange={(e) => { setNote(e.target.value); setSaved(null); }} placeholder="Write a short note. Notes are seen only by school staff." />
          <ErrorNote error={error} />
          {saved && <div className="banner ok" style={{ marginTop: 8 }}>{saved}</div>}
          <div className="row wrap" style={{ marginTop: 8 }}>
            <button className="btn primary" disabled={busy || !note.trim()} onClick={() => void saveNote(cat, note.trim())}>Save note</button>
            {!student.follow_up && <button className="btn" disabled={busy} onClick={() => void saveNote('follow_up', note.trim() || 'Marked for follow-up from the class desk.')}>Mark for follow-up</button>}
          </div>
        </section>

        <section>
          <h3>Learning support</h3>
          <ErrorNote error={prefError} />
          {!rosterRow ? <div className="small muted">Loading…</div> : (
            <div className="col gap-sm">
              {toggles.map((t) => (
                <label key={t.key} className="cd-toggle">
                  <input type="checkbox" checked={!!prefs[t.key]} disabled={prefBusy} onChange={(e) => void setPref({ [t.key]: e.target.checked })} />
                  <span><b>{t.label}</b><span className="small muted"> · {t.hint}</span></span>
                </label>
              ))}
              <div className="grid c2">
                <label className="field">Extra time in tests
                  <select className="input" value={prefs.extra_time_pct ?? 0} disabled={prefBusy} onChange={(e) => void setPref({ extra_time_pct: Number(e.target.value) })}>
                    {[0, 10, 25, 50].map((v) => <option key={v} value={v}>{v === 0 ? 'None' : `${v}% more time`}</option>)}
                    {![0, 10, 25, 50].includes(prefs.extra_time_pct ?? 0) && <option value={prefs.extra_time_pct}>{prefs.extra_time_pct}% more time</option>}
                  </select>
                </label>
                <label className="field">Language for explanations
                  <select className="input" value={prefs.language ?? 'en'} disabled={prefBusy} onChange={(e) => void setPref({ language: e.target.value })}>
                    <option value="en">English</option><option value="hi">हिन्दी</option><option value="te">తెలుగు</option>
                  </select>
                </label>
              </div>
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}

// ───────────────────────── worksheets to check ─────────────────────────
function Worksheets({ list, loading, error, reload }: { list: Submission[] | null; loading: boolean; error: string | null; reload(): Promise<void> }) {
  const [all, setAll] = useState(false);
  if (error) return <ErrorNote error={error} />;
  if (!list) return loading ? <Loading what="Loading worksheets" /> : null;
  const waiting = list.filter((s) => !s.teacher_verified);
  const shown = (all ? list : waiting).slice().sort((a, b) => Number(b.needs_review && !b.teacher_verified) - Number(a.needs_review && !a.teacher_verified) || b.submitted_at.localeCompare(a.submitted_at));
  return (
    <div className="col">
      <div className="row between wrap">
        <span className="small muted">The AI marks each worksheet first. A teacher confirms the marks — always for answers the AI was not sure about.</span>
        {list.length > waiting.length && <label className="cd-toggle"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show confirmed too</label>}
      </div>
      {shown.length === 0 ? <div className="card"><Empty>{list.length ? 'All worksheets have been checked.' : 'No worksheets have been handed in yet.'}</Empty></div>
        : shown.map((s) => <SubmissionCard key={s.id} sub={s} reload={reload} />)}
    </div>
  );
}

function SubmissionCard({ sub, reload }: { sub: Submission; reload(): Promise<void> }) {
  const [marks, setMarks] = useState(String(sub.ai_marks ?? 0));
  const [open, setOpen] = useState(false);
  const [run, busy, error] = useAction();
  const value = Number(marks);
  const valid = marks.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= sub.max_marks;
  const results: any[] = Array.isArray(sub.feedback) ? sub.feedback : Array.isArray(sub.feedback?.results) ? sub.feedback.results : [];
  const show = (v: unknown): string => {
    if (v == null || v === '') return '—';
    if (typeof v === 'string' || typeof v === 'number') return String(v);
    const o = v as any;
    if (Array.isArray(o?.steps)) return [...o.steps, o.final != null ? `Answer: ${o.final}` : ''].filter(Boolean).join('  →  ');
    try { return JSON.stringify(v); } catch { return '—'; }
  };
  return (
    <div className={`card ${sub.needs_review && !sub.teacher_verified ? 'warn' : ''}`}>
      <div className="row between wrap top">
        <div>
          <div className="bold">{sub.name}</div>
          <div className="small muted">{sub.title} · handed in {fmtDate(sub.submitted_at)}, {fmtTime(sub.submitted_at)}</div>
        </div>
        <div className="row wrap">
          {sub.teacher_verified ? <span className="pill green">Confirmed</span> : sub.needs_review ? <span className="pill amber">Needs a teacher’s look</span> : <span className="pill">Marked by AI</span>}
          <span className="pill blue">AI marks: {sub.ai_marks} / {sub.max_marks}</span>
        </div>
      </div>
      <div className="row wrap" style={{ marginTop: 10 }}>
        <button className="btn sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? 'Hide answers' : 'See answers'}</button>
        {!sub.teacher_verified && (
          <>
            <label className="row small bold">Final marks
              <input className="input cd-marks" type="number" min={0} max={sub.max_marks} step={0.5} value={marks} onChange={(e) => setMarks(e.target.value)} aria-label={`Final marks for ${sub.name}`} />
              <span className="muted">/ {sub.max_marks}</span>
            </label>
            <button className="btn good sm" disabled={busy || !valid} onClick={() => void run(async () => { await api.submissionVerify(sub.id, value); await reload(); })}>{busy ? 'Saving…' : 'Confirm marks'}</button>
          </>
        )}
      </div>
      <ErrorNote error={error} />
      {open && (
        <div className="cd-answers">
          {results.length === 0 ? <div className="small muted">No question-by-question detail was saved for this worksheet.</div> : results.map((r, i) => (
            <div key={r?.id ?? i} className={`cd-answer ${r?.needsReview ? 'review' : r?.correct ? 'ok' : 'no'}`}>
              <div className="row between"><b>Question {i + 1}</b><span className="small">{r?.marks ?? 0} / {r?.max ?? '—'}{r?.needsReview ? ' · please check' : ''}</span></div>
              <div className="small"><span className="muted">Answer given: </span>{show(sub.answers?.[r?.id])}</div>
              {r?.feedback && <div className="small muted">{String(r.feedback)}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── recent classes ─────────────────────────
function RecentClasses({ sectionId }: { sectionId: string }) {
  const recent = useLoad(() => api.sessionsRecent(sectionId, 20), [sectionId]);
  if (recent.error) return <ErrorNote error={recent.error} />;
  if (!recent.data) return <Loading what="Loading classes" />;
  if (recent.data.length === 0) return <div className="card"><Empty>No classes have been taught with the AI teacher yet.</Empty></div>;
  const num = (s: any, ...keys: string[]): number | null => { for (const k of keys) if (typeof s?.[k] === 'number') return s[k]; return null; };
  return (
    <div className="card cd-table-wrap">
      <table className="table">
        <thead><tr><th>Date</th><th>Lesson</th><th>Type of class</th><th>Time</th><th>Quick checks</th><th>Class accuracy</th><th>Status</th></tr></thead>
        <tbody>
          {recent.data.map((s) => {
            const acc = num(s.summary, 'accuracy', 'avg_accuracy');
            const polls = num(s.summary, 'polls', 'polls_run');
            return (
              <tr key={s.id}>
                <td>{fmtDate(s.started_at ?? s.date)}</td>
                <td><span className="bold">{s.title ?? 'Lesson'}</span>{s.subject && <div className="small muted">{s.subject}</div>}</td>
                <td>{isSessionMode(s.mode) ? MODES[s.mode].label : s.mode}</td>
                <td className="small muted">{fmtTime(s.started_at)}{s.ended_at ? ` – ${fmtTime(s.ended_at)}` : ''}</td>
                <td>{polls ?? '—'}</td>
                <td>{acc == null ? '—' : acc <= 1 ? pct(acc) : `${Math.round(acc)}%`}</td>
                <td><span className={`pill ${s.status === 'live' ? 'green' : s.status === 'paused' ? 'amber' : ''}`}>{STATUS_LABEL[s.status] ?? s.status}</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ───────────────────────── study partners ─────────────────────────
function StudyPartners({ sectionId }: { sectionId: string }) {
  const pairs = useLoad(() => api.peerPairs(sectionId), [sectionId]);
  if (pairs.error) return <ErrorNote error={pairs.error} />;
  if (!pairs.data) return <Loading what="Loading study partners" />;
  if (pairs.data.length === 0) return <div className="card"><Empty>No study partners have been suggested yet. They appear after the class has done a few quick checks and worksheets.</Empty></div>;
  const label: Record<string, string> = { suggested: 'Suggested', proposed: 'Suggested', active: 'Working together', done: 'Finished', dismissed: 'Not used' };
  return (
    <div className="col">
      <div className="small muted">Suggested pairs for a topic: one student who has understood it helps one who is still learning it. Please use your own judgement before pairing.</div>
      <div className="grid auto">
        {pairs.data.map((p) => (
          <div key={p.id} className="card">
            <div className="row between"><span className="small muted">{p.topic ?? 'Topic'}</span><span className="pill">{label[p.status] ?? p.status}</span></div>
            <div className="cd-pair"><b>{p.strong}</b><span className="muted"> helps </span><b>{p.weak}</b></div>
            {p.task && <div className="small">{p.task}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
