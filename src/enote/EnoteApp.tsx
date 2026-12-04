// E-note taker: a full-screen handwriting notebook for tablets and e-ink devices.
// Offline-first: every stroke is kept on the device at once and sent with note_save when the internet is available.
// No menus, feeds or notifications. Route: /enote  (add ?kiosk=1&pin=1234 to lock the device to this screen).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useSession } from '../lib/session';
import { cacheGet, cachePut, isNetworkError, useOnline } from '../offline/cache';
import { InkCanvas, type Stroke } from '../ink/InkCanvas';
import {
  PAGE_RATIO, addPage, deletePage, editPage, emptyNotebook, goTo, loadNotebook, markDeleted, markSaved, mergeRemote, pageTitle,
  pendingCount, pendingPages, pinOk, resolveKiosk, saveArgs, step, visiblePages, type KioskState, type Notebook, type PageBackground,
} from './notebook';
import './enote.css';

const KIOSK_KEY = 'enote:kiosk';
const nbKey = (student: string) => `enote:notebook:${student}`;

function useBoxWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null); const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const m = () => setW(el.clientWidth); m();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(m) : null; ro?.observe(el);
    window.addEventListener('resize', m);
    return () => { ro?.disconnect(); window.removeEventListener('resize', m); };
  }, []);
  return [ref, w] as const;
}

export default function EnoteApp() {
  const { grant } = useSession();
  const studentId = grant?.student_id ?? null;
  const online = useOnline();
  const [nb, setNb] = useState<Notebook | null>(null);
  const nbRef = useRef<Notebook | null>(null);
  const [kiosk, setKiosk] = useState<KioskState>(() => resolveKiosk(window.location.search, null));
  const [syncMsg, setSyncMsg] = useState('');
  const [exitAsk, setExitAsk] = useState(false);
  const [pinText, setPinText] = useState('');
  const [wrapRef, width] = useBoxWidth<HTMLDivElement>();
  const syncing = useRef(false);

  const commit = useCallback((next: Notebook) => {
    nbRef.current = next; setNb(next);
    if (studentId) void cachePut(nbKey(studentId), next);
  }, [studentId]);
  const update = useCallback((f: (n: Notebook) => Notebook) => { if (nbRef.current) commit(f(nbRef.current)); }, [commit]);

  // Kiosk setting survives restarts on this device.
  useEffect(() => {
    void (async () => {
      const stored = (await cacheGet<KioskState>(KIOSK_KEY)) ?? null;
      const k = resolveKiosk(window.location.search, stored);
      setKiosk(k); void cachePut(KIOSK_KEY, k);
    })();
  }, []);

  // Open the notebook from the device first, so writing works before anything is downloaded.
  useEffect(() => {
    if (!studentId) return;
    let alive = true;
    void (async () => {
      let n = loadNotebook(await cacheGet<unknown>(nbKey(studentId)));
      if (!visiblePages(n).length) n = addPage(n);
      if (alive) { nbRef.current = n; setNb(n); }
    })();
    return () => { alive = false; };
  }, [studentId]);

  const sync = useCallback(async () => {
    if (!studentId || !nbRef.current || syncing.current) return;
    syncing.current = true;
    try {
      let sent = 0;
      for (const p of pendingPages(nbRef.current)) {
        const cur = nbRef.current; const index = Math.max(0, visiblePages(cur).findIndex((x) => x.id === p.id));
        if (p.deleted) { if (p.remoteId) await api.noteDelete(p.remoteId); commit(markDeleted(nbRef.current, p.id)); sent++; continue; }
        const args = saveArgs(p, studentId, index);
        if (!args) continue;
        const remote = await api.noteSave(args);
        commit(markSaved(nbRef.current, p.id, remote, p.updatedAt)); sent++;
      }
      const rows = await api.notesList(studentId);
      commit(mergeRemote(nbRef.current, rows));
      setSyncMsg(sent ? 'Saved' : '');
    } catch (e) {
      setSyncMsg(isNetworkError(e) ? '' : 'Could not save. Your writing is safe on this device.');
    } finally { syncing.current = false; }
  }, [studentId, commit]);

  // Sync: on open, when the internet returns, shortly after writing stops, and every minute.
  useEffect(() => { if (nb && online) void sync(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [online, !!nb]);
  const dirtyCount = nb ? pendingCount(nb) : 0;
  useEffect(() => {
    if (!online || !dirtyCount) return;
    const t = window.setTimeout(() => void sync(), 4000);
    return () => window.clearTimeout(t);
  }, [online, dirtyCount, nb?.pages, sync]);
  useEffect(() => {
    const t = window.setInterval(() => { if (navigator.onLine !== false) void sync(); }, 60000);
    return () => window.clearInterval(t);
  }, [sync]);
  // Last-chance local save already happens on every stroke; ask the browser not to discard the tab quietly.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (kiosk.on) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [kiosk.on]);

  // Kiosk: full screen, no right-click menu, back button does nothing.
  useEffect(() => {
    if (!kiosk.on) return;
    const noMenu = (e: Event) => e.preventDefault();
    const noBack = () => window.history.pushState(null, '', window.location.href);
    window.history.pushState(null, '', window.location.href);
    document.addEventListener('contextmenu', noMenu);
    window.addEventListener('popstate', noBack);
    const goFull = () => { if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => undefined); };
    document.addEventListener('pointerdown', goFull, { once: true });
    return () => { document.removeEventListener('contextmenu', noMenu); window.removeEventListener('popstate', noBack); document.removeEventListener('pointerdown', goFull); };
  }, [kiosk.on]);

  const pages = useMemo(() => (nb ? visiblePages(nb) : []), [nb]);
  const page = nb ? pages.find((p) => p.id === nb.current) ?? null : null;
  const index = page ? pages.findIndex((p) => p.id === page.id) : 0;

  if (!studentId) {
    return <div className="enote enote-center"><h1>Sign in as a student</h1><p>The note taker belongs to a student account.</p>{!kiosk.on && <Link className="enote-btn" to="/">Back</Link>}</div>;
  }
  if (!nb || !page) return <div className="enote enote-center">Opening your notebook…</div>;

  const tryExit = () => {
    if (pinOk(kiosk, pinText)) {
      const off: KioskState = { on: false, pin: kiosk.pin };
      void cachePut(KIOSK_KEY, off); setKiosk(off); setExitAsk(false); setPinText('');
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    } else setPinText('');
  };

  return (
    <div className="enote" data-kiosk={kiosk.on ? '1' : '0'}>
      <header className="enote-bar">
        <button className="enote-btn" onClick={() => update((n) => goTo(n, pages[index - 1]?.id ?? page.id))} disabled={index === 0} aria-label="Previous page">◀</button>
        <span className="enote-page">{index + 1} / {pages.length}</span>
        <button className="enote-btn" onClick={() => update((n) => step(n, 1))} disabled={index === pages.length - 1} aria-label="Next page">▶</button>
        <button className="enote-btn" onClick={() => update((n) => addPage(n, Date.now(), page.background))}>＋ New page</button>
        <input className="enote-title" value={page.title} placeholder={pageTitle(page, index)} aria-label="Page title"
          onChange={(e) => update((n) => editPage(n, page.id, { title: e.target.value }))} />
        <select className="enote-btn" value={page.background} aria-label="Paper" onChange={(e) => update((n) => editPage(n, page.id, { background: e.target.value as PageBackground }))}>
          <option value="ruled">Ruled</option><option value="grid">Squares</option><option value="plain">Plain</option>
        </select>
        <span className="enote-grow" />
        <span className="enote-status" role="status">
          {!online ? 'Offline: saved on this device' : dirtyCount ? 'Saving…' : syncMsg || 'All saved'}
        </span>
        <button className="enote-btn" onClick={() => { if (window.confirm('Delete this page?')) update((n) => { const d = deletePage(n, page.id); return visiblePages(d).length ? d : addPage(d); }); }}>Delete page</button>
        {kiosk.on ? <button className="enote-btn enote-lock" onClick={() => setExitAsk(true)} aria-label="Unlock">🔒</button> : <Link className="enote-btn" to="/student/notes">Done</Link>}
      </header>
      <main className="enote-page-wrap" ref={wrapRef}>
        {width > 0 && (
          <InkCanvas
            className="enote-ink" value={page.strokes} background={page.background} label={`Handwriting, ${pageTitle(page, index)}`}
            height={Math.round(width * PAGE_RATIO)} onChange={(s: Stroke[]) => update((n) => editPage(n, page.id, { strokes: s }))}
          />
        )}
      </main>
      {exitAsk && (
        <div className="enote-modal" role="dialog" aria-label="Unlock">
          <div className="enote-card">
            <h2>Teacher unlock</h2>
            {kiosk.pin ? <input autoFocus className="enote-title" type="password" inputMode="numeric" value={pinText} placeholder="PIN" onChange={(e) => setPinText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') tryExit(); }} /> : <p>No PIN was set. Confirm to unlock.</p>}
            <div className="enote-row"><button className="enote-btn" onClick={() => { setExitAsk(false); setPinText(''); }}>Cancel</button><button className="enote-btn enote-primary" onClick={tryExit}>Unlock</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
