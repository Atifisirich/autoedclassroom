import { Link, Navigate } from 'react-router-dom';
import { useSession } from '../lib/session';
import { Page } from '../ui/kit';

const ROLE_LABEL: Record<string, string> = { admin: 'Admin', principal: 'Principal', coordinator: 'Coordinator', reviewer: 'Lesson Reviewer', mentor: 'Classroom Mentor', counsellor: 'Counsellor', student: 'Student', parent: 'Parent' };
const CARDS: { to: string; title: string; text: string; roles: string[] }[] = [
  { to: '/class', title: 'Class desk', text: 'Start a class on the board, open the mentor remote, see who needs help.', roles: ['mentor', 'coordinator', 'principal', 'admin'] },
  { to: '/studio', title: 'Lesson studio', text: 'Generate, edit, preview and check lessons before any child sees them.', roles: ['reviewer', 'coordinator', 'principal', 'admin'] },
  { to: '/exams', title: 'Exams', text: 'Set proctored exams, verify long answers, release results.', roles: ['mentor', 'coordinator', 'principal', 'admin'] },
  { to: '/coordinator', title: 'Coordinator desk', text: 'Daily class reports, pacing, remedial groups, decisions to approve.', roles: ['coordinator', 'principal', 'admin'] },
  { to: '/principal', title: 'Principal desk', text: 'Morning brief, school health, decisions and the weekly plan.', roles: ['principal', 'admin'] },
  { to: '/wellbeing', title: 'Wellbeing watch', text: 'Private flags for the counsellor only.', roles: ['counsellor', 'principal'] },
  { to: '/admin', title: 'Settings', text: 'Module switch, camera mode, roles, consent, AI cost, privacy.', roles: ['principal', 'admin'] },
];

export default function Home() {
  const { me, grant, setGrant, settings } = useSession();
  if (!me) return null;
  if (!me.grants.length) return <Page title="No Classroom access yet"><div className="card">Your AutoEd login works, but no Classroom role has been granted to it. Ask your principal or AutoEd admin to add you under Settings → Roles.</div></Page>;
  if (grant?.role === 'student') return <Navigate to="/student" replace />;
  if (grant?.role === 'parent') return <Navigate to="/parent" replace />;
  const roles = me.grants.filter((g) => g.org_id === grant?.org_id).map((g) => g.role);
  return (
    <Page title={`Welcome${grant ? ` — ${grant.org_name}` : ''}`} sub={settings ? `${settings.branch_name} · plan: ${settings.plan === 'classroom' ? 'Classroom AI' : 'Co-Teacher'}` : undefined}>
      {settings && !settings.enabled && <div className="banner" style={{ marginBottom: 14 }}>AutoEd Classroom is switched off for this campus. A principal or admin can switch it on in Settings.</div>}
      {me.grants.length > 1 && (
        <div className="card" style={{ marginBottom: 14 }}>
          <h3>Acting as</h3>
          <div className="row wrap">{me.grants.map((g) => <button key={g.id} className={`btn sm ${g.id === grant?.id ? 'primary' : ''}`} onClick={() => setGrant(g)}>{ROLE_LABEL[g.role]}{g.student_name ? ` · ${g.student_name}` : ''}</button>)}</div>
        </div>
      )}
      <div className="grid auto">
        {CARDS.filter((c) => c.roles.some((r) => roles.includes(r as any))).map((c) => (
          <Link key={c.to} to={c.to} className="card" style={{ textDecoration: 'none', color: 'inherit' }}><h2>{c.title}</h2><div className="muted">{c.text}</div></Link>
        ))}
      </div>
    </Page>
  );
}
