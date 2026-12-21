import { NavLink, Outlet } from 'react-router-dom';
import { useSession } from '../lib/session';
import type { Role } from '../lib/api';

const NAV: { sect: string; items: { to: string; label: string; roles: Role[] }[] }[] = [
  { sect: 'Classroom', items: [
    { to: '/class', label: 'Class desk', roles: ['mentor', 'coordinator', 'principal', 'admin'] },
    { to: '/exams', label: 'Exams', roles: ['mentor', 'coordinator', 'principal', 'admin'] },
    { to: '/report-cards', label: 'Report cards', roles: ['mentor', 'coordinator', 'principal', 'admin'] },
    { to: '/upskilling', label: 'Teacher upskilling', roles: ['mentor', 'coordinator', 'reviewer', 'principal', 'admin'] },
  ] },
  { sect: 'Lessons', items: [
    { to: '/studio', label: 'Lesson studio', roles: ['reviewer', 'coordinator', 'principal', 'admin'] },
    { to: '/blueprints', label: 'Teaching blueprints', roles: ['reviewer', 'coordinator', 'principal', 'admin'] },
    { to: '/board-demos', label: 'Board demos', roles: ['reviewer', 'coordinator', 'principal', 'admin', 'mentor'] },
  ] },
  { sect: 'Agents', items: [
    { to: '/coordinator', label: 'Coordinator desk', roles: ['coordinator', 'principal', 'admin'] },
    { to: '/coordinator/plan', label: 'Term plan', roles: ['coordinator', 'principal', 'admin'] },
    { to: '/coordinator/coverage', label: 'Syllabus coverage', roles: ['coordinator', 'principal', 'admin'] },
    { to: '/coordinator/quality', label: 'Lesson quality', roles: ['coordinator', 'principal', 'admin', 'reviewer'] },
    { to: '/principal', label: 'Principal desk', roles: ['principal', 'admin'] },
    { to: '/group', label: 'Group view', roles: ['principal', 'admin'] },
    { to: '/wellbeing', label: 'Wellbeing watch', roles: ['counsellor'] },
  ] },
  { sect: 'Admin', items: [
    { to: '/admin', label: 'Settings & roles', roles: ['principal', 'admin'] },
    { to: '/admin/teacher-ids', label: 'Teacher IDs & timetable', roles: ['coordinator', 'principal', 'admin'] },
    { to: '/admin/consent', label: 'Consent records', roles: ['principal', 'admin', 'coordinator'] },
    { to: '/admin/cost', label: 'AI cost & billing', roles: ['principal', 'admin'] },
    { to: '/admin/privacy', label: 'Privacy & access log', roles: ['principal', 'admin'] },
    { to: '/admin/inspection', label: 'Inspection file', roles: ['principal', 'admin'] },
  ] },
  { sect: 'Student', items: [
    { to: '/student', label: 'My day', roles: ['student'] },
    { to: '/student/notes', label: 'Notes', roles: ['student'] },
    { to: '/student/worksheets', label: 'Worksheets', roles: ['student'] },
    { to: '/student/tutor', label: 'Tutor', roles: ['student'] },
    { to: '/student/exams', label: 'Exams', roles: ['student'] },
    { to: '/student/skills', label: 'My skill map', roles: ['student'] },
  ] },
  { sect: 'Parent', items: [{ to: '/parent', label: 'My child', roles: ['parent'] }] },
];

export function Shell() {
  const { me, grant, has, signOut } = useSession();
  return (
    <div className="shell">
      <nav className="shell-nav">
        <div className="brand"><img src="/icon.svg" width={26} height={26} alt="" /> AutoEd Classroom</div>
        <NavLink to="/" end>Home</NavLink>
        {NAV.map((g) => {
          const items = g.items.filter((i) => has(...i.roles) && (g.sect !== 'Student' && g.sect !== 'Parent' || grant?.role === i.roles[0]));
          if (!items.length) return null;
          return (<div key={g.sect}><div className="sect">{g.sect}</div>{items.map((i) => <NavLink key={i.to} to={i.to} end={i.to === '/admin' || i.to === '/student'}>{i.label}</NavLink>)}</div>);
        })}
        <div style={{ flex: 1 }} />
        <div className="tiny" style={{ padding: '8px', color: '#8fa5bf' }}>{me?.email}<br />{grant?.org_name}</div>
        <button className="btn sm" onClick={() => void signOut()}>Sign out</button>
      </nav>
      <main className="shell-main"><Outlet /></main>
    </div>
  );
}
