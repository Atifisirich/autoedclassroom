import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import { api, type Grant, type Role, type SchoolSettings, type WhoAmI } from './api';

interface Ctx {
  loading: boolean;
  me: WhoAmI | null;
  /** The grant the user is currently acting under (role switcher on Home). */
  grant: Grant | null;
  setGrant(g: Grant): void;
  /** Settings of the active grant's campus (or the first campus of the org). */
  settings: SchoolSettings | null;
  has(...roles: Role[]): boolean;
  signIn(email: string, password: string): Promise<string | null>;
  signOut(): Promise<void>;
  refresh(): Promise<void>;
}
const SessionCtx = createContext<Ctx>(null as any);
export const useSession = () => useContext(SessionCtx);
export const STAFF_ROLES: Role[] = ['admin', 'principal', 'coordinator', 'reviewer', 'mentor', 'counsellor'];

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState<WhoAmI | null>(null);
  const [grantId, setGrantId] = useState<string | null>(() => localStorage.getItem('classroom.grant'));

  const refresh = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) { setMe(null); setLoading(false); return; }
    try { setMe(await api.whoami()); }
    catch { const cached = localStorage.getItem('classroom.me'); setMe(cached ? JSON.parse(cached) : null); } // offline start
    setLoading(false);
  }, []);
  useEffect(() => { void refresh(); const { data } = supabase.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT') setMe(null); }); return () => data.subscription.unsubscribe(); }, [refresh]);
  useEffect(() => { if (me) localStorage.setItem('classroom.me', JSON.stringify(me)); }, [me]);

  const grant = useMemo(() => me?.grants.find((g) => g.id === grantId) ?? me?.grants[0] ?? null, [me, grantId]);
  const settings = useMemo(() => {
    if (!me || !grant) return null;
    return me.settings.find((s) => s.org_id === grant.org_id && (!grant.branch_id || s.branch_id === grant.branch_id)) ?? me.settings.find((s) => s.org_id === grant.org_id) ?? null;
  }, [me, grant]);

  const value: Ctx = {
    loading, me, grant, settings, refresh,
    setGrant: (g) => { localStorage.setItem('classroom.grant', g.id); setGrantId(g.id); },
    has: (...roles) => !!grant && !!me?.grants.some((g) => g.org_id === grant.org_id && roles.includes(g.role)),
    signIn: async (email, password) => {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) return error.message;
      setLoading(true); await refresh(); return null;
    },
    signOut: async () => { await supabase.auth.signOut(); localStorage.removeItem('classroom.me'); setMe(null); },
  };
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}
