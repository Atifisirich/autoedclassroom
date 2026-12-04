import { useState } from 'react';
import { api, type ClassroomAdminRow } from '../../lib/api';
import { Empty, ErrorNote, Loading, useAction, useLoad } from '../../ui/kit';
import { BOARDS, classroomProblems } from './lib';

interface Form { id: string | null; section: string; label: string; grade: number; board: string; room: string; code: string; active: boolean }
const blank: Form = { id: null, section: '', label: '', grade: 6, board: 'CBSE', room: '', code: '', active: true };

/** Create and edit the classrooms (boards) of the school. Replaces the manual SQL step. */
export default function AdminClassrooms({ org }: { org: string }) {
  const list = useLoad(() => api.classroomList(org), [org]);
  const free = useLoad(() => api.classroomSectionsAvailable(org), [org]);
  const [form, setForm] = useState<Form | null>(null);
  const [tried, setTried] = useState(false);
  const [run, busy, error] = useAction();
  const reload = async () => { await Promise.all([list.reload(), free.reload()]); };
  const problem = form ? classroomProblems({ creating: !form.id, section: form.section, label: form.label, grade: form.grade }) : null;
  const pick = (id: string) => {
    const s = free.data?.find((x) => x.section_id === id);
    setForm((f) => (f ? { ...f, section: id, ...(s ? { label: f.label || `${s.programme} ${s.name}`.trim(), grade: s.grade || f.grade, board: BOARDS.includes(s.board as any) ? s.board : f.board } : {}) } : f));
  };
  const edit = (c: ClassroomAdminRow) => { setTried(false); setForm({ id: c.id, section: c.section_id, label: c.label, grade: c.grade, board: c.board, room: c.room_label ?? '', code: c.device_code ?? '', active: c.active }); };
  const save = () => { setTried(true); if (!form || problem) return; void run(async () => {
    await api.classroomSave(org, { id: form.id, section: form.id ? null : form.section, label: form.label, grade: form.grade, board: form.board, room: form.room || null, code: form.code || null, active: form.active });
    setForm(null); setTried(false); await reload();
  }); };
  const toggle = (c: ClassroomAdminRow) => void run(async () => { await api.classroomSave(org, { id: c.id, label: c.label, grade: c.grade, board: c.board, room: c.room_label, code: c.device_code, active: !c.active }); await reload(); });
  return (
    <div className="col" style={{ maxWidth: 900 }}>
      <div className="card col gap-sm">
        <div className="row between wrap"><h3 style={{ margin: 0 }}>Classrooms with a smart board</h3>
          <button className="btn primary" disabled={!!form || !(free.data ?? []).length} onClick={() => { setTried(false); setForm({ ...blank }); }}>Add a classroom</button></div>
        <span className="small muted">A classroom links one class section from the school system to a board. It appears on the Class desk once it is active. {!(free.data ?? []).length && !free.loading && 'Every class section already has a classroom.'}</span>
        <ErrorNote error={error ?? list.error ?? free.error} />
        {list.loading ? <Loading /> : !(list.data ?? []).length ? <Empty>No classrooms yet. Choose “Add a classroom”.</Empty> : (
          <div className="dk-scroll"><table className="table"><thead><tr><th>Classroom</th><th>Campus</th><th>Grade</th><th>Board</th><th>Room</th><th>Board code</th><th>Students</th><th>Status</th><th /></tr></thead>
            <tbody>{(list.data ?? []).map((c) => <tr key={c.id}><td className="bold">{c.label}</td><td>{c.branch_name}</td><td>{c.grade}</td><td>{c.board}</td><td>{c.room_label ?? '—'}</td><td className="small">{c.device_code ?? '—'}</td><td>{c.students}</td>
              <td><span className={`pill ${c.active ? 'green' : ''}`}>{c.active ? 'Active' : 'Switched off'}</span></td>
              <td><span className="row gap-sm"><button className="btn sm" disabled={busy} onClick={() => edit(c)}>Edit</button><button className="btn sm" disabled={busy} onClick={() => toggle(c)}>{c.active ? 'Switch off' : 'Switch on'}</button></span></td></tr>)}</tbody></table></div>)}
      </div>
      {form && (
        <div className="card col gap-sm"><h3>{form.id ? 'Edit classroom' : 'Add a classroom'}</h3>
          <div className="grid c2">
            {!form.id && <label className="field">Class section<select className="input" value={form.section} onChange={(e) => pick(e.target.value)}><option value="">Choose a section…</option>
              {(free.data ?? []).map((s) => <option key={s.section_id} value={s.section_id}>{s.branch_name} · {s.programme} {s.name} ({s.students} students)</option>)}</select></label>}
            <label className="field">Name<input className="input" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="e.g. 8B" /></label>
            <label className="field">Grade<input className="input" type="number" min={1} max={12} value={form.grade} onChange={(e) => setForm({ ...form, grade: Number(e.target.value) })} /></label>
            <label className="field">Board<select className="input" value={form.board} onChange={(e) => setForm({ ...form, board: e.target.value })}>{BOARDS.map((b) => <option key={b} value={b}>{b}</option>)}</select></label>
            <label className="field">Room<input className="input" value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} placeholder="e.g. Room 204" /></label>
            <label className="field">Board code<input className="input" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder={form.id ? 'unchanged' : 'made for you if left empty'} /></label>
          </div>
          <label className="dk-check"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /><span><b>Active</b><br /><span className="small muted">Inactive classrooms do not appear on the Class desk and are not billed.</span></span></label>
          {tried && problem && <div className="banner err" role="alert">{problem}</div>}
          <div className="row"><button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save classroom'}</button><button className="btn" disabled={busy} onClick={() => setForm(null)}>Cancel</button></div>
        </div>)}
    </div>);
}
