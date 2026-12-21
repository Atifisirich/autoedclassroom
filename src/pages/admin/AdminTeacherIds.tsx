// Teacher IDs: one AI teacher per class-subject (name, style, languages) and the weekly timetable that decides
// which Teacher ID the board logs in as. Admin / principal / coordinator only.
import { useEffect, useState } from 'react';
import { api, type TeacherIdRow } from '../../lib/api';
import { useSession } from '../../lib/session';
import { DAY_NAMES, overlaps } from '../../shared/homework/timetable';
import { Empty, ErrorNote, Loading, Page, useAction, useLoad } from '../../ui/kit';
import { NoAccess, useCampus, useSections } from '../staff/common';

const DAYS = DAY_NAMES;
const STYLES = ['warm', 'crisp', 'playful'] as const;
type Draft = { id?: string; subject: string; name: string; honorific: string; style: typeof STYLES[number]; paceWpm: number; languages: string[]; active: boolean };
type Row = { teacher_id: string; weekday: number; start_time: string; end_time: string; period_label: string };
const blank: Draft = { subject: '', name: '', honorific: "Ma'am", style: 'warm', paceWpm: 130, languages: ['en', 'hi', 'te'], active: true };

export default function AdminTeacherIds() {
  const { grant, has } = useSession();
  const { branch, picker: campusPicker } = useCampus();
  const { section, info, picker, error: sectionsError } = useSections(branch);
  const org = grant?.org_id ?? '';
  const teachers = useLoad(() => (org && section ? api.teacherIdList(org, section) : Promise.resolve([] as TeacherIdRow[])), [org, section]);
  const slots = useLoad(() => (section ? api.timetableGet(section) : Promise.resolve([])), [section]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [run, busy, err] = useAction();
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { setRows((slots.data ?? []).map((s) => ({ teacher_id: s.teacher_id, weekday: s.weekday, start_time: s.start_time, end_time: s.end_time, period_label: s.period_label ?? '' }))); }, [slots.data]);
  if (!grant || !has('principal', 'admin', 'coordinator')) return <Page title="Teacher IDs"><NoAccess /></Page>;
  const list = teachers.data ?? [];
  const clash = overlaps(rows);

  const edit = (t: TeacherIdRow) => setDraft({ id: t.id, subject: t.subject, name: t.persona.name, honorific: t.persona.honorific ?? "Ma'am", style: (STYLES as readonly string[]).includes(t.persona.style) ? (t.persona.style as Draft['style']) : 'warm', paceWpm: t.persona.paceWpm ?? 130, languages: t.persona.languages ?? ['en'], active: t.active });
  const save = () => run(async () => {
    if (!draft || !section) return;
    await api.teacherIdUpsert(org, { id: draft.id, section_id: section, subject: draft.subject.trim(), active: draft.active, persona: { name: draft.name.trim(), honorific: draft.honorific, style: draft.style, paceWpm: draft.paceWpm, languages: draft.languages } });
    setDraft(null); setNote('Teacher ID saved.'); await teachers.reload();
  });
  const saveTimetable = () => run(async () => {
    if (!section || clash) return;
    const n = await api.timetableSet(section, rows.map((r) => ({ teacher_id: r.teacher_id, weekday: r.weekday, start_time: r.start_time, end_time: r.end_time, period_label: r.period_label || null })));
    setNote(`Timetable saved (${n} periods).`); await slots.reload();
  });
  const seed = () => run(async () => {
    if (!window.confirm('Create demo Teacher IDs (Meera Ma\'am, Arun Sir, ...) and a Monday–Saturday timetable for every class? This replaces the timetable of every class.')) return;
    const r = await api.seedDemoTeacherIds(org); setNote(`Created ${r.teacher_ids} Teacher IDs and ${r.slots} periods.`); await teachers.reload(); await slots.reload();
  });
  const setRow = (i: number, patch: Partial<Row>) => setRows((all) => all.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const addRow = () => setRows((all) => [...all, { teacher_id: list[0]?.id ?? '', weekday: 1, start_time: '09:00', end_time: '09:40', period_label: `Period ${all.length + 1}` }]);

  return (
    <Page title="Teacher IDs" sub="One AI teacher per class and subject. The board logs in as the Teacher ID of the current period." actions={<>{campusPicker}{picker}{has('principal', 'admin') && <button className="btn" disabled={busy} onClick={() => void seed()}>Load demo Teacher IDs</button>}</>}>
      <ErrorNote error={sectionsError ?? teachers.error ?? slots.error ?? err} />
      {note && <div className="banner ok" style={{ marginBottom: 12 }} role="status">{note}</div>}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row between wrap"><h2>{info?.label ?? 'Class'} — Teacher IDs</h2><button className="btn primary" onClick={() => setDraft({ ...blank })}>＋ New Teacher ID</button></div>
        {teachers.loading && !teachers.data ? <Loading what="Loading Teacher IDs" /> : list.length === 0 ? <Empty>No Teacher IDs for this class yet.</Empty> : (
          <table className="table"><thead><tr><th>Subject</th><th>Name</th><th>Style</th><th>Languages</th><th>Status</th><th /></tr></thead>
            <tbody>{list.map((t) => (
              <tr key={t.id}><td className="bold">{t.subject}</td><td>{t.persona.name}</td><td>{t.persona.style}</td><td>{(t.persona.languages ?? []).join(', ')}</td>
                <td>{t.active ? <span className="pill green">Active</span> : <span className="pill">Off</span>}</td><td><button className="btn sm" onClick={() => edit(t)}>Edit</button></td></tr>
            ))}</tbody></table>
        )}
        {draft && (
          <div className="card flat tint col" style={{ marginTop: 12 }}>
            <h3>{draft.id ? 'Edit Teacher ID' : 'New Teacher ID'}</h3>
            <div className="row wrap">
              <label className="field">Subject<input className="input" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} placeholder="Maths" /></label>
              <label className="field">Name<input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Meera Ma'am" /></label>
              <label className="field">Honorific<select className="input" value={draft.honorific} onChange={(e) => setDraft({ ...draft, honorific: e.target.value })}><option>Ma'am</option><option>Sir</option></select></label>
              <label className="field">Style<select className="input" value={draft.style} onChange={(e) => setDraft({ ...draft, style: e.target.value as Draft['style'] })}>{STYLES.map((s) => <option key={s}>{s}</option>)}</select></label>
              <label className="field">Pace (words / minute)<input className="input" type="number" min={90} max={170} value={draft.paceWpm} onChange={(e) => setDraft({ ...draft, paceWpm: Number(e.target.value) || 130 })} /></label>
            </div>
            <div className="row wrap">
              {(['en', 'hi', 'te'] as const).map((l) => <label key={l} className="row gap-sm"><input type="checkbox" checked={draft.languages.includes(l)} onChange={(e) => setDraft({ ...draft, languages: e.target.checked ? [...draft.languages, l] : draft.languages.filter((x) => x !== l) })} />{{ en: 'English', hi: 'Hindi', te: 'Telugu' }[l]}</label>)}
              <label className="row gap-sm"><input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />Active</label>
            </div>
            <div className="row"><button className="btn primary" disabled={busy || !draft.subject.trim() || !draft.name.trim() || draft.languages.length === 0} onClick={() => void save()}>Save</button><button className="btn" onClick={() => setDraft(null)}>Cancel</button></div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="row between wrap"><h2>Timetable</h2><div className="row"><button className="btn" onClick={addRow} disabled={list.length === 0}>＋ Add period</button><button className="btn primary" disabled={busy || !!clash || rows.some((r) => !r.teacher_id)} onClick={() => void saveTimetable()}>Save timetable</button></div></div>
        {clash && <div className="banner err" role="alert" style={{ margin: '8px 0' }}>{clash}</div>}
        {rows.length === 0 ? <Empty>No periods yet. Add a period, or load the demo timetable.</Empty> : (
          <table className="table"><thead><tr><th>Day</th><th>From</th><th>To</th><th>Teacher ID</th><th>Label</th><th /></tr></thead>
            <tbody>{[...rows.map((r, i) => ({ r, i }))].sort((a, b) => a.r.weekday - b.r.weekday || a.r.start_time.localeCompare(b.r.start_time)).map(({ r, i }) => (
              <tr key={i}>
                <td><select className="input" value={r.weekday} onChange={(e) => setRow(i, { weekday: Number(e.target.value) })}>{DAYS.map((d, k) => <option key={d} value={k + 1}>{d}</option>)}</select></td>
                <td><input className="input" type="time" value={r.start_time} onChange={(e) => setRow(i, { start_time: e.target.value })} /></td>
                <td><input className="input" type="time" value={r.end_time} onChange={(e) => setRow(i, { end_time: e.target.value })} /></td>
                <td><select className="input" value={r.teacher_id} onChange={(e) => setRow(i, { teacher_id: e.target.value })}>{list.map((t) => <option key={t.id} value={t.id}>{t.subject} — {t.persona.name}</option>)}</select></td>
                <td><input className="input" value={r.period_label} onChange={(e) => setRow(i, { period_label: e.target.value })} /></td>
                <td><button className="btn ghost sm" aria-label="Remove period" onClick={() => setRows((all) => all.filter((_, j) => j !== i))}>✕</button></td>
              </tr>
            ))}</tbody></table>
        )}
      </div>
    </Page>
  );
}
