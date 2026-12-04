import { useState } from 'react';
import { useSession } from '../lib/session';

export default function Login() {
  const { signIn } = useSession();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  return (
    <div className="center-screen" style={{ background: 'var(--navy)' }}>
      <form className="card col" style={{ width: 'min(400px, 92vw)', padding: 26 }} onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(await signIn(email.trim(), password)); setBusy(false); }}>
        <div className="row"><img src="/icon.svg" width={40} height={40} alt="" /><div><h1>AutoEd Classroom</h1><div className="muted small">Sign in with your AutoEd login</div></div></div>
        <label className="field">Email<input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label className="field">Password<input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {error && <div className="banner err" role="alert">{error}</div>}
        <button className="btn primary lg" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <div className="tiny muted">Same account as AutoEd CRM, ERP and OS. A principal or admin switches Classroom on and grants roles.</div>
      </form>
    </div>
  );
}
