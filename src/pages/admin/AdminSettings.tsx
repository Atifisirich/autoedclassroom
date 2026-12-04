import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Role, type SchoolSettings } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Empty, ErrorNote, Loading, Page, Tabs, inr, useAction, useLoad } from '../../ui/kit';
import { NoAccess, useCampus } from '../staff/common';
import AdminClassrooms from './AdminClassrooms';
import { CAMERA_MODES, DAILY_ALERT_LABEL, PLANS, ROLE_INFO, grantProblems, rupees } from './lib';

type Tab = 'campus' | 'classrooms' | 'roles';
const LANGS = [{ id: 'en', name: 'English' }, { id: 'hi', name: 'Hindi' }, { id: 'te', name: 'Telugu' }];
const PROVIDERS: { key: string; label: string; help: string; options: [string, string][] }[] = [
  { key: 'llm', label: 'Lesson drafting and tutor answers', help: '“Automatic” uses a cloud model when a key is set up and the built-in engine otherwise.', options: [['auto', 'Automatic'], ['local', 'Built-in (no cloud, no cost)'], ['gemini', 'Google Gemini'], ['anthropic', 'Anthropic Claude']] },
  { key: 'tts', label: 'Teaching voice', help: 'The device voice is free and works offline. Sarvam gives more natural Indian-language voices and is charged per use.', options: [['browser', 'Device voice (free)'], ['sarvam', 'Sarvam']] },
  { key: 'stt', label: 'Listening to spoken doubts', help: '', options: [['browser', 'Device (free)'], ['sarvam', 'Sarvam']] },
  { key: 'ocr', label: 'Reading handwriting', help: '', options: [['auto', 'Automatic'], ['local', 'On the device']] },
  { key: 'avatar', label: 'Teacher avatar', help: 'The 3D avatar runs on the classroom device at no per-minute cost.', options: [['local3d', '3D avatar (free)'], ['photoreal', 'Photoreal (paid add-on)']] },
];

export default function AdminSettings() {
  const { grant, has } = useSession();
  const [tab, setTab] = useState<Tab>('campus');
  if (!grant || !has('principal', 'admin')) return <Page title="Settings and roles"><NoAccess>Settings are for the principal and school admin.</NoAccess></Page>;
  return (
    <Page title="Settings and roles" sub={grant.org_name}>
      <Tabs<Tab> tabs={[{ id: 'campus', label: 'Campus settings' }, { id: 'classrooms', label: 'Classrooms' }, { id: 'roles', label: 'People and roles' }]} value={tab} onChange={setTab} />
      {tab === 'campus' ? <CampusSettings /> : tab === 'classrooms' ? <AdminClassrooms org={grant.org_id} /> : <Roles org={grant.org_id} />}
    </Page>);
}

function CampusSettings() {
  const { refresh } = useSession();
  const { org, branch, campus, picker } = useCampus();
  const [form, setForm] = useState<SchoolSettings | null>(campus);
  const [run, busy, error] = useAction();
  const [saved, setSaved] = useState(false);
  useEffect(() => { setForm(campus); setSaved(false); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [campus?.branch_id]);
  const dirty = useMemo(() => !!form && !!campus && JSON.stringify(form) !== JSON.stringify(campus), [form, campus]);
  if (!form || !campus) return <Empty>No campus has been set up for this school yet.</Empty>;
  const set = (p: Partial<SchoolSettings>) => { setForm({ ...form, ...p }); setSaved(false); };
  const save = () => run(async () => {
    if (form.camera_mode !== campus.camera_mode && form.camera_mode !== 'off' && !window.confirm('You are switching the camera on for this campus. It will only work for children whose parents have a recorded consent. Continue?')) return;
    const patch: Partial<SchoolSettings> = {};
    (Object.keys(form) as (keyof SchoolSettings)[]).forEach((k) => { if (JSON.stringify(form[k]) !== JSON.stringify(campus[k])) (patch as any)[k] = form[k]; });
    delete (patch as any).org_id; delete (patch as any).branch_id; delete (patch as any).branch_name;
    setForm(await api.settingsUpdate(org, branch, patch)); await refresh(); setSaved(true);
  });
  const reexplain = form.languages ?? [];
  return (
    <div className="col" style={{ maxWidth: 900 }}>
      <div className="row between wrap">{picker ?? <b>{campus.branch_name}</b>}
        <span className="row">{saved && <span className="small muted" role="status">Saved.</span>}<button className="btn primary" disabled={busy || !dirty} onClick={() => void save()}>{busy ? 'Saving…' : 'Save changes'}</button></span></div>
      <ErrorNote error={error} />

      <div className="card col gap-sm"><h3>AutoEd Classroom on this campus</h3>
        <label className="dk-check"><input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} /><span><b>Switched on</b><br /><span className="small muted">When off, no class can be started on this campus and no AI cost is incurred. Nothing is deleted.</span></span></label>
        <div className="grid c2">{PLANS.map((p) => (
          <label key={p.id} className={`dk-radio ${form.plan === p.id ? 'on' : ''}`}><input type="radio" name="plan" checked={form.plan === p.id} onChange={() => set({ plan: p.id, price_per_student_paise: p.paise })} />
            <span><b>{p.name}</b> · {rupees(p.paise)} per student per month<br /><span className="small muted">{p.blurb}</span></span></label>))}</div>
      </div>

      <div className="card col gap-sm"><h3>Languages</h3>
        <label className="field" style={{ maxWidth: 280 }}>Teaching language<select className="input" value={form.teach_language} onChange={(e) => set({ teach_language: e.target.value })}>{LANGS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <div><div className="small bold">Mentors can ask for a step to be explained again in</div>
          <div className="row wrap" style={{ marginTop: 4 }}>{LANGS.map((l) => <label key={l.id} className="dk-check"><input type="checkbox" checked={reexplain.includes(l.id)} onChange={(e) => set({ languages: e.target.checked ? [...reexplain, l.id] : reexplain.filter((x) => x !== l.id) })} />{l.name}</label>)}</div>
          <div className="small muted">The writing on the board always stays in English.</div></div>
      </div>

      <div className="card col gap-sm"><h3>Camera</h3>
        <p className="small muted" style={{ margin: 0 }}>The camera is off unless you choose otherwise. Whatever you choose, it works only for children with a recorded parent consent — see <Link to="/admin/consent">Consent records</Link>.</p>
        <div className="col gap-sm" role="radiogroup" aria-label="Camera mode">{CAMERA_MODES.map((m) => (
          <label key={m.id} className={`dk-radio ${form.camera_mode === m.id ? 'on' : ''}`}><input type="radio" name="camera" checked={form.camera_mode === m.id} onChange={() => set({ camera_mode: m.id })} />
            <span><b>{m.name}</b><br /><span className="small muted">{m.note}</span></span></label>))}</div>
      </div>

      <div className="card col gap-sm"><h3>In class</h3>
        <label className="field">“I’m lost” threshold: re-explain when {Math.round(form.lost_threshold * 100)}% of the class says they are lost
          <input type="range" min={0.1} max={0.6} step={0.05} value={form.lost_threshold} onChange={(e) => set({ lost_threshold: Number(e.target.value) })} aria-valuetext={`${Math.round(form.lost_threshold * 100)} percent`} /></label>
        <span className="small muted">Lower means the AI stops and explains a different way sooner. Most schools use 25–35%.</span>
        <label className="dk-check"><input type="checkbox" checked={form.staff_rank_lists} onChange={(e) => set({ staff_rank_lists: e.target.checked })} /><span><b>Staff-only rank lists after exams</b><br /><span className="small muted">Shown only to staff on the exam review page. Students and parents never see ranks, whatever this setting is.</span></span></label>
      </div>

      <div className="card col gap-sm"><h3>AI spending limits</h3>
        <div className="grid c2">
          <label className="field">Monthly AI limit for this campus (₹)<input className="input" type="number" min={0} step={500} value={form.monthly_ai_limit_inr} onChange={(e) => set({ monthly_ai_limit_inr: Math.max(0, Number(e.target.value) || 0) })} /></label>
          <label className="field">{DAILY_ALERT_LABEL}<input className="input" type="number" min={0} step={10} value={form.daily_ai_alert_inr} onChange={(e) => set({ daily_ai_alert_inr: Math.max(0, Number(e.target.value) || 0) })} /></label>
        </div>
        <span className="small muted">At the monthly limit ({inr(form.monthly_ai_limit_inr)}), paid AI features pause and classes carry on with the built-in engine and the device voice. The daily alert only warns you when the whole campus spends more than that in one day. See <Link to="/admin/cost">AI cost and billing</Link>.</span>
      </div>

      <div className="card col gap-sm"><h3>Add-ons</h3>
        <label className="dk-check"><input type="checkbox" checked={form.home_tutor} onChange={(e) => set({ home_tutor: e.target.checked })} /><span><b>Home Tutor</b><br /><span className="small muted">Lets parents add the AI tutor at home for their child. Billed per student who takes it up; each needs the parent’s consent.</span></span></label>
        <label className="dk-check"><input type="checkbox" checked={form.photoreal_avatar} onChange={(e) => set({ photoreal_avatar: e.target.checked, providers: { ...form.providers, avatar: e.target.checked ? 'photoreal' : 'local3d' } })} /><span><b>Photoreal teacher avatar</b><br /><span className="small muted">A lifelike video teacher instead of the 3D avatar. Unlike the 3D avatar, which is free, this is charged for every minute it is on screen and counts towards the monthly AI limit. Switch it on per classroom under AI cost and billing.</span></span></label>
      </div>

      <div className="card col gap-sm"><h3>AI services</h3>
        <div className="grid c2">{PROVIDERS.map((p) => (
          <label key={p.key} className="field">{p.label}
            <select className="input" value={form.providers?.[p.key] ?? p.options[0][0]} onChange={(e) => set({ providers: { ...form.providers, [p.key]: e.target.value }, ...(p.key === 'avatar' ? { photoreal_avatar: e.target.value === 'photoreal' } : {}) })}>
              {p.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              {form.providers?.[p.key] && !p.options.some(([v]) => v === form.providers[p.key]) && <option value={form.providers[p.key]}>{form.providers[p.key]}</option>}
            </select>{p.help && <span className="small muted" style={{ fontWeight: 400 }}>{p.help}</span>}</label>))}</div>
      </div>

      <div className="card col gap-sm"><h3>How the AI teacher looks and sounds</h3>
        <div className="grid c2">
          <label className="field">Name<input className="input" value={form.avatar?.name ?? ''} onChange={(e) => set({ avatar: { ...form.avatar, name: e.target.value } })} placeholder="e.g. Asha Ma’am" /></label>
          <label className="field">Voice<select className="input" value={form.avatar?.voice ?? ''} onChange={(e) => set({ avatar: { ...form.avatar, voice: e.target.value } })}>
            <option value="">Device default</option><option value="female">Woman’s voice</option><option value="male">Man’s voice</option>
            {form.avatar?.voice && !['female', 'male'].includes(form.avatar.voice) && <option value={form.avatar.voice}>{form.avatar.voice}</option>}</select></label>
          <label className="field">Skin tone<input className="input" type="color" style={{ height: 40, padding: 4 }} value={/^#[0-9a-f]{6}$/i.test(form.avatar?.skin ?? '') ? form.avatar.skin : '#c68642'} onChange={(e) => set({ avatar: { ...form.avatar, skin: e.target.value } })} /></label>
          <label className="field">Accent colour (saree / shirt)<input className="input" type="color" style={{ height: 40, padding: 4 }} value={/^#[0-9a-f]{6}$/i.test(form.avatar?.accent ?? '') ? form.avatar.accent : '#2f6fed'} onChange={(e) => set({ avatar: { ...form.avatar, accent: e.target.value } })} /></label>
        </div>
      </div>
    </div>);
}

function Roles({ org }: { org: string }) {
  const { campuses } = useCampus();
  const staff = useLoad(() => api.staffList(org), [org]);
  const sections = useLoad(() => api.sections(org), [org]);
  const [email, setEmail] = useState(''); const [role, setRole] = useState<Role>('mentor'); const [section, setSection] = useState(''); const [student, setStudent] = useState(''); const [branch, setBranch] = useState('');
  const info = ROLE_INFO.find((r) => r.role === role);
  const roster = useLoad(() => (info?.needs === 'student' && section ? api.roster(section) : Promise.resolve([])), [section, info?.needs]);
  const [run, busy, error] = useAction();
  const [tried, setTried] = useState(false);
  const problem = grantProblems({ email, role, section, student });
  const sectionLabel = (id: string | null) => (id ? sections.data?.find((s) => s.section_id === id)?.label ?? 'a class' : null);
  const grantIt = () => { setTried(true); if (problem) return; void run(async () => {
    await api.grantRole(org, email.trim().toLowerCase(), role, { section: info?.needs === 'section' ? section : undefined, student: info?.needs === 'student' ? student : undefined, branch: branch || sections.data?.find((s) => s.section_id === section)?.branch_id || undefined });
    setEmail(''); setStudent(''); setTried(false); await staff.reload();
  }); };
  const revoke = (id: string, who: string) => { if (window.confirm(`Remove this role from ${who}? They will lose this access at once.`)) void run(async () => { await api.revokeRole(id); await staff.reload(); }); };
  return (
    <div className="col">
      <div className="card col gap-sm"><h3>Give someone a role</h3>
        <div className="grid c3">
          <label className="field">Email<input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@school.in" /></label>
          <label className="field">Role<select className="input" value={role} onChange={(e) => { setRole(e.target.value as Role); setStudent(''); }}>{ROLE_INFO.map((r) => <option key={r.role} value={r.role}>{r.name}</option>)}</select></label>
          {campuses.length > 1 && !info?.needs && <label className="field">Campus<select className="input" value={branch} onChange={(e) => setBranch(e.target.value)}><option value="">All campuses</option>{campuses.map((c) => <option key={c.branch_id} value={c.branch_id}>{c.branch_name}</option>)}</select></label>}
          {info?.needs && <label className="field">Class<select className="input" value={section} onChange={(e) => { setSection(e.target.value); setStudent(''); }}><option value="">Choose a class…</option>{(sections.data ?? []).map((s) => <option key={s.section_id} value={s.section_id}>{s.label}</option>)}</select></label>}
          {info?.needs === 'student' && <label className="field">Student<select className="input" value={student} onChange={(e) => setStudent(e.target.value)} disabled={!section}><option value="">{!section ? 'Choose a class first' : roster.loading ? 'Loading…' : 'Choose a student…'}</option>{(roster.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.roll_no ? `${s.roll_no}. ` : ''}{s.name}</option>)}</select></label>}
        </div>
        <div className="small muted">{info?.name}: {info?.does} The person signs in with this email address.</div>
        <ErrorNote error={error ?? sections.error ?? roster.error} />
        {tried && problem && <div className="banner err" role="alert">{problem}</div>}
        <div><button className="btn primary" disabled={busy} onClick={grantIt}>Give role</button></div>
      </div>
      <div className="card dk-scroll"><h3>Who has access</h3>
        <ErrorNote error={staff.error} />
        {staff.loading ? <Loading /> : !(staff.data ?? []).length ? <Empty>No roles given yet.</Empty> : (
          <table className="table"><thead><tr><th>Email</th><th>Role</th><th>For</th><th /></tr></thead>
            <tbody>{(staff.data ?? []).map((g) => <tr key={g.id}><td>{g.email}</td><td><span className="pill">{ROLE_INFO.find((r) => r.role === g.role)?.name ?? g.role}</span></td><td className="small">{g.student_name ?? sectionLabel(g.section_id) ?? 'Whole school'}</td><td><button className="btn sm" disabled={busy} onClick={() => revoke(g.id, g.email)}>Remove</button></td></tr>)}</tbody></table>)}
      </div>
      <div className="card"><h3>What each role can do</h3><dl className="dk-kv">{ROLE_INFO.map((r) => <div key={r.role} className="dk-kv-row"><dt>{r.name}</dt><dd>{r.does}</dd></div>)}</dl></div>
    </div>);
}
