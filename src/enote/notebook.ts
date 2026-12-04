// E-note taker: pure notebook logic (no React, no network) so it can be unit-tested.
// Pages live on the device first; "dirty" pages are pushed with the existing note_save RPC when the internet is back.
import { sanitiseStrokes, pointCount, type Stroke } from '../ink/strokes';
import type { NoteRow } from '../lib/api';

export const PAGE_RATIO = 0.7; // same shape as handwritten notes in the student app, so ink looks identical everywhere
export const LOCAL_PAGE_PREFIX = 'page-';

export type PageBackground = 'plain' | 'ruled' | 'grid';
export interface EnotePage {
  /** Local id, stable for the life of the page on this device. */
  id: string;
  /** Server note id once the page has been saved; null while it only exists on this device. */
  remoteId: string | null;
  title: string;
  subject: string | null;
  strokes: Stroke[];
  background: PageBackground;
  createdAt: number;
  updatedAt: number;
  /** True while the device holds changes the server has not seen. */
  dirty: boolean;
  /** Set when the student deleted the page; removed from the device after the server delete succeeds. */
  deleted?: boolean;
}
export interface Notebook { version: 1; pages: EnotePage[]; current: string | null }

export const emptyNotebook = (): Notebook => ({ version: 1, pages: [], current: null });

function newId(): string {
  try { return LOCAL_PAGE_PREFIX + crypto.randomUUID(); } catch { return LOCAL_PAGE_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2); }
}

export function newPage(now = Date.now(), background: PageBackground = 'ruled', subject: string | null = null): EnotePage {
  return { id: newId(), remoteId: null, title: '', subject, strokes: [], background, createdAt: now, updatedAt: now, dirty: true };
}

export const visiblePages = (nb: Notebook): EnotePage[] => nb.pages.filter((p) => !p.deleted).sort((a, b) => a.createdAt - b.createdAt);

export function addPage(nb: Notebook, now = Date.now(), background: PageBackground = 'ruled'): Notebook {
  const page = newPage(now, background);
  return { ...nb, pages: [...nb.pages, page], current: page.id };
}

export function editPage(nb: Notebook, id: string, patch: Partial<Pick<EnotePage, 'strokes' | 'title' | 'subject' | 'background'>>, now = Date.now()): Notebook {
  return { ...nb, pages: nb.pages.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: now, dirty: true } : p)) };
}

export function deletePage(nb: Notebook, id: string): Notebook {
  const page = nb.pages.find((p) => p.id === id);
  if (!page) return nb;
  // A page the server never saw can simply disappear; otherwise remember to delete it there.
  const pages = page.remoteId ? nb.pages.map((p) => (p.id === id ? { ...p, deleted: true, dirty: true } : p)) : nb.pages.filter((p) => p.id !== id);
  const left = pages.filter((p) => !p.deleted);
  return { ...nb, pages, current: nb.current === id ? (left[left.length - 1]?.id ?? null) : nb.current };
}

export function goTo(nb: Notebook, id: string): Notebook { return nb.pages.some((p) => p.id === id && !p.deleted) ? { ...nb, current: id } : nb; }
export function step(nb: Notebook, delta: 1 | -1): Notebook {
  const list = visiblePages(nb); const i = list.findIndex((p) => p.id === nb.current);
  const next = list[i + delta]; return next ? { ...nb, current: next.id } : nb;
}

export const pendingPages = (nb: Notebook): EnotePage[] => nb.pages.filter((p) => p.dirty && (p.deleted ? !!p.remoteId : true));
export const pendingCount = (nb: Notebook): number => pendingPages(nb).length;

export function pageTitle(p: EnotePage, index: number): string {
  return p.title.trim() || `Page ${index + 1}`;
}

/** Arguments for api.noteSave. An empty, never-saved page is not worth sending. */
export function saveArgs(p: EnotePage, studentId: string, index: number): { student: string; id?: string; kind: 'hand'; title: string; subject: string | null; content: any; text: string } | null {
  if (!p.remoteId && pointCount(p.strokes) === 0) return null;
  return {
    student: studentId, id: p.remoteId ?? undefined, kind: 'hand', title: pageTitle(p, index), subject: p.subject,
    content: { strokes: p.strokes, ratio: PAGE_RATIO, background: p.background, source: 'enote' }, text: '',
  };
}

/** Records the outcome of a successful save. Edits made while the request was in flight keep the page dirty. */
export function markSaved(nb: Notebook, id: string, remoteId: string, savedUpdatedAt: number): Notebook {
  return { ...nb, pages: nb.pages.map((p) => (p.id === id ? { ...p, remoteId, dirty: p.updatedAt > savedUpdatedAt } : p)) };
}
export function markDeleted(nb: Notebook, id: string): Notebook {
  const pages = nb.pages.filter((p) => p.id !== id);
  return { ...nb, pages, current: nb.current === id ? (pages.filter((p) => !p.deleted).slice(-1)[0]?.id ?? null) : nb.current };
}

/** Merges handwritten notes from the server into the device copy. Never overwrites unsent local changes. */
export function mergeRemote(nb: Notebook, rows: NoteRow[]): Notebook {
  const pages = [...nb.pages];
  for (const r of rows) {
    if (r.kind !== 'hand') continue;
    const strokes = sanitiseStrokes(r.content?.strokes);
    const updatedAt = Date.parse(r.updated_at) || 0;
    const i = pages.findIndex((p) => p.remoteId === r.id);
    if (i >= 0) {
      const mine = pages[i];
      if (mine.dirty || mine.deleted || mine.updatedAt >= updatedAt) continue;
      pages[i] = { ...mine, strokes, title: r.title, subject: r.subject, updatedAt };
    } else {
      const bg = r.content?.background;
      pages.push({
        id: newId(), remoteId: r.id, title: r.title === 'Handwritten note' ? '' : r.title, subject: r.subject, strokes,
        background: bg === 'plain' || bg === 'grid' || bg === 'ruled' ? bg : 'plain',
        createdAt: Date.parse(r.created_at) || updatedAt, updatedAt, dirty: false,
      });
    }
  }
  const current = pages.some((p) => p.id === nb.current && !p.deleted) ? nb.current : (pages.filter((p) => !p.deleted).slice(-1)[0]?.id ?? null);
  return { ...nb, pages, current };
}

/** Defensive read of whatever is stored on the device. */
export function loadNotebook(raw: unknown): Notebook {
  const o = raw as Partial<Notebook> | null | undefined;
  if (!o || o.version !== 1 || !Array.isArray(o.pages)) return emptyNotebook();
  const pages: EnotePage[] = o.pages.filter((p: any) => p && typeof p.id === 'string').map((p: any) => ({
    id: p.id, remoteId: typeof p.remoteId === 'string' ? p.remoteId : null, title: String(p.title ?? ''), subject: typeof p.subject === 'string' ? p.subject : null,
    strokes: sanitiseStrokes(p.strokes), background: p.background === 'plain' || p.background === 'grid' ? p.background : 'ruled',
    createdAt: Number(p.createdAt) || 0, updatedAt: Number(p.updatedAt) || 0, dirty: !!p.dirty, deleted: p.deleted ? true : undefined,
  }));
  const current = pages.some((p) => p.id === o.current && !p.deleted) ? (o.current as string) : (pages.filter((p) => !p.deleted).slice(-1)[0]?.id ?? null);
  return { version: 1, pages, current };
}

// ── kiosk lock ──
export interface KioskState { on: boolean; pin: string | null }
/** `?kiosk=1&pin=1234` turns the lock on (and sets the exit PIN); `?kiosk=0` turns it off. Kept on the device so it survives restarts. */
export function resolveKiosk(search: string, stored: KioskState | null): KioskState {
  const q = new URLSearchParams(search);
  const flag = q.get('kiosk');
  const pin = q.get('pin');
  if (flag === '0') return { on: false, pin: null };
  if (flag === '1') return { on: true, pin: pin && /^\d{4,8}$/.test(pin) ? pin : stored?.pin ?? null };
  return stored ?? { on: false, pin: null };
}
export function pinOk(kiosk: KioskState, entered: string): boolean { return !kiosk.pin || entered === kiosk.pin; }
