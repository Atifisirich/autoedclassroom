// Release rules for exams: when students and parents may see the date and syllabus, and the results.
// classroom.exams_for_student mirrors `examVisible` in SQL.
export interface ExamTimes { status: string; release_at?: string | null; results_release_at?: string | null; starts_at?: string | null }
const t = (v?: string | null): number | null => { if (!v) return null; const n = Date.parse(v); return Number.isFinite(n) ? n : null; };

/** A student sees an exam once it is scheduled (not a draft) AND its release date has passed (no release date = at once). */
export function examVisible(e: ExamTimes, now: Date | number = Date.now()): boolean {
  if (e.status === 'draft') return false;
  const r = t(e.release_at); const n = typeof now === 'number' ? now : now.getTime();
  return r == null || r <= n;
}
/** Results become visible only after the exam is marked released AND the results date (if any) has passed. */
export function resultsVisible(e: ExamTimes, now: Date | number = Date.now()): boolean {
  if (e.status !== 'results_released') return false;
  const r = t(e.results_release_at); const n = typeof now === 'number' ? now : now.getTime();
  return r == null || r <= n;
}
/** Upcoming exams for a student's list: visible, not yet closed, soonest first. */
export function upcomingExams<T extends ExamTimes>(list: T[], now: Date | number = Date.now()): T[] {
  return list.filter((e) => examVisible(e, now) && (e.status === 'scheduled' || e.status === 'live'))
    .sort((a, b) => (t(a.starts_at) ?? Infinity) - (t(b.starts_at) ?? Infinity));
}
/** Which reminders are due now: announcement at release, one reminder 24 h before the start. */
export function remindersDue(e: ExamTimes, now: Date | number, sent: { announce?: boolean; reminder?: boolean }): ('announce' | 'reminder')[] {
  const n = typeof now === 'number' ? now : now.getTime(); const out: ('announce' | 'reminder')[] = [];
  if (e.status !== 'scheduled' && e.status !== 'live') return out;
  const r = t(e.release_at) ?? 0; const s = t(e.starts_at);
  if (!sent.announce && r <= n && (s == null || s > n)) out.push('announce');
  if (!sent.reminder && s != null && s - 86_400_000 <= n && s > n && r <= n) out.push('reminder');
  return out;
}
