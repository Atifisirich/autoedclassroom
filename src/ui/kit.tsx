// Small shared UI helpers. Prefer these + the classes in styles.css over new one-off markup.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

/** Loads async data; returns { data, error, loading, reload }. */
export function useLoad<T>(loader: () => Promise<T>, deps: unknown[] = []) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const ref = useRef(loader); ref.current = loader;
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    return ref.current().then((data) => setState({ data, error: null, loading: false })).catch((e) => setState({ data: null, error: String(e?.message ?? e), loading: false }));
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void reload(); }, deps);
  return { ...state, reload };
}
export function Page({ title, sub, actions, children }: { title: string; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (<div><div className="page-head"><div><h1>{title}</h1>{sub && <div className="muted">{sub}</div>}</div><div className="row wrap">{actions}</div></div>{children}</div>);
}
export function Loading({ what = 'Loading' }: { what?: string }) { return <div className="empty">{what}…</div>; }
export function ErrorNote({ error }: { error: string | null }) { return error ? <div className="banner err" role="alert">{error}</div> : null; }
export function Empty({ children }: { children: ReactNode }) { return <div className="empty">{children}</div>; }
export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) { return <div className="card stat"><span className="l">{label}</span><span className="v">{value}</span>{hint && <span className="small muted">{hint}</span>}</div>; }
export function Bar({ value, tone }: { value: number; tone?: 'green' | 'amber' | 'red' }) { return <div className={`bar ${tone ?? ''}`}><i style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></div>; }
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (<div className="modal-back" onClick={onClose}><div className="modal" onClick={(e) => e.stopPropagation()}><div className="row between" style={{ marginBottom: 12 }}><h2>{title}</h2><button className="btn ghost sm" onClick={onClose} aria-label="Close">✕</button></div>{children}</div></div>);
}
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (t: T) => void }) {
  return <div className="tabs" role="tablist">{tabs.map((t) => <button key={t.id} role="tab" className={`tab ${t.id === value ? 'on' : ''}`} onClick={() => onChange(t.id)}>{t.label}</button>)}</div>;
}
/** Runs an async action with busy + error state: const [run, busy, err] = useAction(); <button onClick={() => run(() => api.x())}> */
export function useAction() {
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(f: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true); setError(null);
    try { return await f(); } catch (e: any) { setError(String(e?.message ?? e)); return undefined; } finally { setBusy(false); }
  }, []);
  return [run, busy, error] as const;
}
export const pct = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v * 100)}%`);
export const inr = (v: number | null | undefined) => (v == null ? '—' : `₹${Math.round(v).toLocaleString('en-IN')}`);
export const fmtDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—');
export const fmtTime = (d: string | null | undefined) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—');
export const masteryTone = (s: string) => (s === 'mastered' ? 'green' : s === 'shaky' ? 'amber' : s === 'weak' ? 'red' : '');
