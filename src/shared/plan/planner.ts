// Coordinator OS — the term/weekly planner. Pure and deterministic: same input, same plan. No network, no clock
// (callers pass `today`). Runs in the browser (PlanBoard), in tests and in the edge function.
export type Iso = string; // YYYY-MM-DD

export interface PlanChapter { id: string; name: string; seq: number; periods: number; prereqs?: string[] }
export type CalendarKind = 'holiday' | 'no_class' | 'exam_window' | 'event';
export interface CalendarEntry { kind: CalendarKind; title?: string; start: Iso; end: Iso }
export type ItemStatus = 'planned' | 'catchup' | 'revision' | 'exam_buffer';
/** One line of the plan. `node_id` is a syllabus chapter (null for spare revision / buffer without a target). */
export interface PlanItem { week: number; node_id: string | null; periods: number; status: ItemStatus; label?: string; locked?: boolean }
export interface PlanWeek { week: number; start: Iso; end: Iso; teachingDays: number; capacity: number; notes: string[] }

export interface PlanInput {
  chapters: PlanChapter[];
  start: Iso; end: Iso;
  /** Periods in a normal full week for this section + subject (from the timetable). */
  periodsPerWeek: number;
  /** ISO weekdays 1=Mon..7=Sun that are school days. Default Mon-Fri. */
  teachingDays?: number[];
  calendar?: CalendarEntry[];
  /** Every N-th teaching week reserves `revisionPeriods` for revision. 0 = never. Default 4. */
  revisionEvery?: number;
  revisionPeriods?: number;
  /** Teaching days before an exam window that are revision, not new content. Default 3. */
  examBufferDays?: number;
  /** Manual chapter order (a Coordinator's drag/arrow edits). Falls back to prerequisite order for anything missing. */
  order?: string[];
  /** Approved/past items to keep exactly as they are (catch-up re-plan). */
  fixed?: PlanItem[];
  /** With `fixed`: the week containing `today` is the first week that may change. */
  today?: Iso;
  /** Periods actually taught per chapter. Overrides what the fixed items say was planned. */
  done?: Record<string, number>;
  /** Extra periods to add to chapters (one-tap catch-up). */
  extra?: Record<string, number>;
}
export interface PlanResult { weeks: PlanWeek[]; items: PlanItem[]; order: string[]; unplaced: { node_id: string; periods: number }[]; warnings: string[]; fromWeek: number }

// ───────────── dates (UTC, no timezone surprises)
const DAY = 86_400_000;
const ms = (d: Iso): number => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd); };
export const isoOf = (t: number): Iso => new Date(t).toISOString().slice(0, 10);
const isoDow = (t: number): number => { const d = new Date(t).getUTCDay(); return d === 0 ? 7 : d; };
export const mondayOf = (d: Iso): Iso => { const t = ms(d); return isoOf(t - (isoDow(t) - 1) * DAY); };
export function addDays(d: Iso, n: number): Iso { return isoOf(ms(d) + n * DAY); }
/** 1-based week number of `date` in a plan that starts at `start`. */
export function weekOf(date: Iso, start: Iso): number { return Math.round((ms(mondayOf(date)) - ms(mondayOf(start))) / (7 * DAY)) + 1; }

const inRange = (d: Iso, e: CalendarEntry) => d >= e.start && d <= e.end;

// ───────────── chapter order
/** Topological order: prerequisites first, then `seq`. `prefer` can pull chapters earlier (catch-up). Cycles fall back to seq order with a warning. */
export function orderChapters(chapters: PlanChapter[], manual?: string[], prefer?: (c: PlanChapter) => number): { order: PlanChapter[]; warnings: string[] } {
  const warnings: string[] = [];
  const byId = new Map(chapters.map((c) => [c.id, c]));
  const rank = new Map<string, number>();
  (manual ?? []).forEach((id, i) => { if (byId.has(id) && !rank.has(id)) rank.set(id, i); });
  const key = (c: PlanChapter): [number, number, number] => [prefer ? prefer(c) : 0, rank.has(c.id) ? rank.get(c.id)! : 1e6, c.seq];
  const cmp = (a: PlanChapter, b: PlanChapter) => { const ka = key(a), kb = key(b); return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2] || a.id.localeCompare(b.id); };
  const deps = new Map(chapters.map((c) => [c.id, new Set((c.prereqs ?? []).filter((p) => p !== c.id && byId.has(p)))]));
  const done = new Set<string>(); const out: PlanChapter[] = [];
  while (out.length < chapters.length) {
    const ready = chapters.filter((c) => !done.has(c.id) && [...deps.get(c.id)!].every((p) => done.has(p))).sort(cmp);
    if (ready.length) { out.push(ready[0]); done.add(ready[0].id); continue; }
    const rest = chapters.filter((c) => !done.has(c.id)).sort(cmp);
    warnings.push(`Circular prerequisites between: ${rest.map((c) => c.name).join(', ')}. Used syllabus order for these.`);
    for (const c of rest) { out.push(c); done.add(c.id); }
  }
  return { order: out, warnings };
}
/** Chapters placed before one of their prerequisites in `order` (for the editor to warn about). */
export function prereqViolations(order: string[], chapters: PlanChapter[]): { chapter: string; needs: string }[] {
  const pos = new Map(order.map((id, i) => [id, i]));
  const out: { chapter: string; needs: string }[] = [];
  for (const c of chapters) for (const p of c.prereqs ?? []) if (pos.has(c.id) && pos.has(p) && pos.get(p)! > pos.get(c.id)!) out.push({ chapter: c.id, needs: p });
  return out;
}

// ───────────── weeks and capacity
interface WeekCap extends PlanWeek { content: number; buffer: number; revision: number }
export function buildWeeks(i: PlanInput): WeekCap[] {
  const days = (i.teachingDays?.length ? i.teachingDays : [1, 2, 3, 4, 5]);
  const nominal = days.length;
  const cal = i.calendar ?? [];
  const blocks = cal.filter((e) => e.kind !== 'event');
  const windows = cal.filter((e) => e.kind === 'exam_window');
  const bufferN = i.examBufferDays ?? 3;
  // every school day in range, flagged teach / blocked
  const first = ms(i.start), last = ms(i.end);
  const teach = new Set<Iso>();
  for (let t = first; t <= last; t += DAY) { const d = isoOf(t); if (days.includes(isoDow(t)) && !blocks.some((e) => inRange(d, e))) teach.add(d); }
  const buffer = new Set<Iso>();
  for (const w of windows) {
    let n = 0;
    for (let t = ms(w.start) - DAY; t >= first && n < bufferN; t -= DAY) { const d = isoOf(t); if (teach.has(d)) { buffer.add(d); n++; } }
  }
  const weeks: WeekCap[] = []; let k = 0;
  const revEvery = i.revisionEvery ?? 4; const revN = i.revisionPeriods ?? 1;
  for (let wm = ms(mondayOf(i.start)), n = 1; wm <= last; wm += 7 * DAY, n++) {
    let content = 0, buf = 0; const notes: string[] = [];
    for (let j = 0; j < 7; j++) { const d = isoOf(wm + j * DAY); if (teach.has(d)) { if (buffer.has(d)) buf++; else content++; } }
    for (const e of cal) { const ws = isoOf(wm), we = isoOf(wm + 6 * DAY); if (e.start <= we && e.end >= ws && e.kind !== 'event') notes.push(`${e.kind === 'exam_window' ? 'Exams' : 'Holiday'}: ${e.title ?? e.kind}`); else if (e.start <= we && e.end >= ws) notes.push(e.title ?? 'Event'); }
    const contentCap = Math.round((i.periodsPerWeek * content) / nominal);
    const bufferCap = Math.round((i.periodsPerWeek * buf) / nominal);
    let revision = 0; let c = contentCap;
    if (contentCap > 0) { k++; if (revEvery > 0 && k % revEvery === 0) { revision = Math.min(revN, contentCap); c = contentCap - revision; } }
    weeks.push({ week: n, start: isoOf(wm), end: isoOf(wm + 6 * DAY), teachingDays: content + buf, capacity: contentCap + bufferCap, notes: [...new Set(notes)], content: c, buffer: bufferCap, revision });
  }
  return weeks;
}

// ───────────── the planner
export function planTerm(i: PlanInput): PlanResult {
  const warnings: string[] = [];
  if (i.end < i.start) return { weeks: [], items: [], order: [], unplaced: [], warnings: ['The end date is before the start date.'], fromWeek: 1 };
  if (!(i.periodsPerWeek > 0)) warnings.push('No periods per week were given, so nothing could be placed.');
  const weeks = buildWeeks(i);
  const fixedAll = [...(i.fixed ?? [])].sort((a, b) => a.week - b.week);
  const fromWeek = i.today ? Math.max(1, weekOf(i.today, i.start)) : fixedAll.length ? Math.max(...fixedAll.map((x) => x.week)) + 1 : 1;
  const fixed = fixedAll.filter((x) => x.week < fromWeek).map((x) => ({ ...x, locked: true }));
  const chapters = i.chapters.map((c) => ({ ...c, periods: Math.max(1, Math.round(c.periods || 1)) }));
  const plannedBefore: Record<string, number> = {};
  for (const f of fixed) if ((f.status === 'planned' || f.status === 'catchup') && f.node_id) plannedBefore[f.node_id] = (plannedBefore[f.node_id] ?? 0) + f.periods;
  const taught = (id: string) => (i.done && id in i.done ? i.done[id] : plannedBefore[id] ?? 0);
  const lag = (id: string) => Math.max(0, (plannedBefore[id] ?? 0) - taught(id));
  const extra = (id: string) => Math.max(0, i.extra?.[id] ?? 0);
  const remaining = new Map<string, number>();
  for (const c of chapters) { const r = c.periods - taught(c.id) + extra(c.id); if (r > 0) remaining.set(c.id, r); }
  // behind chapters first (their prerequisites are earlier chapters that are either done or also behind)
  const prefer = (c: PlanChapter) => (lag(c.id) + extra(c.id) > 0 ? 0 : 1);
  const { order, warnings: ow } = orderChapters(chapters, i.order, fixed.length || i.extra ? prefer : undefined);
  warnings.push(...ow);
  if (i.order) { const v = prereqViolations(i.order, chapters); for (const x of v) warnings.push(`${chapters.find((c) => c.id === x.chapter)?.name} is placed before its prerequisite ${chapters.find((c) => c.id === x.needs)?.name}.`); }
  const queue = order.filter((c) => remaining.has(c.id));
  const catchupLeft = new Map(queue.map((c) => [c.id, Math.min(remaining.get(c.id)!, lag(c.id) + extra(c.id))]));

  const items: PlanItem[] = [...fixed];
  let qi = 0; let left = queue.length ? remaining.get(queue[0].id)! : 0; let lastTaught: string | null = fixed.filter((f) => f.node_id && (f.status === 'planned' || f.status === 'catchup')).map((f) => f.node_id).pop() ?? null;
  for (const w of weeks) {
    if (w.week < fromWeek) continue;
    let cap = w.content;
    while (cap > 0 && qi < queue.length) {
      const c = queue[qi]; const take = Math.min(cap, left);
      const cu = Math.min(take, catchupLeft.get(c.id) ?? 0);
      if (cu > 0) { items.push({ week: w.week, node_id: c.id, periods: cu, status: 'catchup', label: c.name }); catchupLeft.set(c.id, (catchupLeft.get(c.id) ?? 0) - cu); }
      if (take - cu > 0) items.push({ week: w.week, node_id: c.id, periods: take - cu, status: 'planned', label: c.name });
      cap -= take; left -= take; lastTaught = c.id;
      if (left === 0) { qi++; left = qi < queue.length ? remaining.get(queue[qi].id)! : 0; }
    }
    const done = qi >= queue.length;
    if (w.revision > 0 || (done && cap > 0)) items.push({ week: w.week, node_id: lastTaught, periods: w.revision + (done ? cap : 0), status: 'revision', label: 'Revision' });
    if (w.buffer > 0) items.push({ week: w.week, node_id: lastTaught, periods: w.buffer, status: 'exam_buffer', label: 'Exam revision' });
  }
  const unplaced: PlanResult['unplaced'] = [];
  for (let q = qi; q < queue.length; q++) unplaced.push({ node_id: queue[q].id, periods: q === qi ? left : remaining.get(queue[q].id)! });
  const short = unplaced.reduce((s, u) => s + u.periods, 0);
  if (short > 0) warnings.push(`The syllabus does not fit: ${short} period${short === 1 ? '' : 's'} are left over after the last teaching week. Add periods, shorten the exam buffer or move a holiday.`);
  items.sort((a, b) => a.week - b.week);
  return { weeks: weeks.map(({ week, start, end, teachingDays, capacity, notes }) => ({ week, start, end, teachingDays, capacity, notes })), items, order: order.map((c) => c.id), unplaced, warnings, fromWeek };
}

/** One-tap catch-up: re-plan from `fromDate`'s week with `periods` extra for `nodeId`. Weeks before it never change. */
export function addCatchupSlot(prev: PlanResult, input: PlanInput, nodeId: string, periods: number, fromDate: Iso): PlanResult {
  return planTerm({ ...input, fixed: prev.items, today: fromDate, extra: { ...(input.extra ?? {}), [nodeId]: (input.extra?.[nodeId] ?? 0) + Math.max(1, periods) } });
}

/** Rule-based one-line summary of a week (used when no AI key is set, and as the fallback when the AI fails). */
export function weekSummary(w: PlanWeek, items: PlanItem[], names: Record<string, string> = {}): string {
  const mine = items.filter((x) => x.week === w.week);
  const nm = (x: PlanItem) => x.label ?? (x.node_id ? names[x.node_id] : '') ?? '';
  if (!w.capacity && !mine.length) return w.notes.length ? `No classes this week. ${w.notes[0]}.` : 'No classes this week.';
  const teach = mine.filter((x) => x.status === 'planned' || x.status === 'catchup').map((x) => `${nm(x)}${x.status === 'catchup' ? ' (catch-up)' : ''} — ${x.periods}`);
  const rev = mine.filter((x) => x.status === 'revision' || x.status === 'exam_buffer').reduce((s, x) => s + x.periods, 0);
  const parts: string[] = [];
  if (teach.length) parts.push(`Teach ${teach.join('; ')} period${teach.length === 1 && mine[0].periods === 1 ? '' : 's'}`);
  if (rev) parts.push(`${rev} revision period${rev === 1 ? '' : 's'}`);
  if (w.notes.length) parts.push(w.notes.join(', '));
  return parts.join('. ') + '.';
}
