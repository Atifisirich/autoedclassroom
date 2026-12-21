// Pure helpers for the live invigilator board (no React, no network).
import { scoreSession, type ReviewScore } from './signals';

export interface BoardRow {
  student_id: string; name: string; exam_session_id: string | null; status: string; seat: string | null; paused: boolean; extra_minutes: number;
  last_seen_ms_ago: number | null; live: { locked?: boolean; secure?: boolean; practice?: boolean; face?: string; answered?: number; online?: boolean }; counts: Record<string, number>;
}
export type Presence = 'not_started' | 'submitted' | 'paused' | 'offline' | 'online';
/** A student is "online" if the school heard from their tablet in the last minute (a heartbeat comes every ~20 s). */
export const ONLINE_WINDOW_MS = 60_000;

export function presence(s: Pick<BoardRow, 'status' | 'paused' | 'last_seen_ms_ago'>): Presence {
  if (s.status === 'not_started') return 'not_started';
  if (s.status !== 'in_progress') return 'submitted';
  if (s.paused) return 'paused';
  return s.last_seen_ms_ago != null && s.last_seen_ms_ago <= ONLINE_WINDOW_MS ? 'online' : 'offline';
}
export const PRESENCE_LABEL: Record<Presence, string> = { not_started: 'Not started', submitted: 'Handed in', paused: 'Paused', offline: 'Not heard from', online: 'Online' };

export function lastSeenLabel(ms: number | null): string {
  if (ms == null) return 'never';
  const s = Math.round(ms / 1000);
  return s < 10 ? 'just now' : s < 90 ? `${s} s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : 'over an hour ago';
}
export type LockLabel = 'secure' | 'practice' | 'unlocked' | 'unknown';
export function lockLabel(live: BoardRow['live'] | null | undefined): LockLabel {
  if (!live || Object.keys(live).length === 0) return 'unknown';
  if (live.practice) return 'practice';
  return live.secure ? 'secure' : 'unlocked';
}
export function faceLabel(face: string | undefined): string { return face === 'ok' ? 'Face seen' : face === 'absent' ? 'No face' : face === 'multiple' ? 'More than one face' : '—'; }

export interface ScoredRow extends BoardRow { review: ReviewScore; presence: Presence }
export function scoreRow(r: BoardRow): ScoredRow {
  return { ...r, review: scoreSession({ counts: r.counts ?? {}, practice: !!r.live?.practice }), presence: presence(r) };
}
/** Needs-a-look first, then students who went quiet, then the rest by name. */
export function sortBoard(rows: ScoredRow[]): ScoredRow[] {
  const rank = (r: ScoredRow) => (r.presence === 'offline' ? 1 : 0);
  return [...rows].sort((a, b) => b.review.score - a.review.score || rank(b) - rank(a) || a.name.localeCompare(b.name));
}
export function boardSummary(rows: ScoredRow[]) {
  const c = { total: rows.length, online: 0, offline: 0, submitted: 0, notStarted: 0, paused: 0, look: 0 };
  for (const r of rows) {
    if (r.presence === 'online') c.online++; else if (r.presence === 'offline') c.offline++; else if (r.presence === 'submitted') c.submitted++; else if (r.presence === 'paused') c.paused++; else c.notStarted++;
    if (r.review.level === 'medium' || r.review.level === 'high') c.look++;
  }
  return c;
}
