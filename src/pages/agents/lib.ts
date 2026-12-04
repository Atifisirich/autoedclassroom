// Pure helpers for the agent desks — unit tested in lib.test.ts.
// Agent report `content` is JSON written by agents: nothing here assumes a field exists.
import { arr, asFraction, num, str } from '../staff/lib';

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const names = (v: unknown): string[] => arr<any>(v).map((x) => (typeof x === 'string' ? x : str(x?.name ?? x?.label ?? x?.text ?? x?.title))).filter(Boolean);
const numOrNull = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
/** Keys of `content` that the tidy view did not use — shown through JsonView so nothing an agent wrote is hidden. */
export function extras(content: unknown, known: string[]): Record<string, unknown> | null {
  const o = obj(content); const rest = Object.fromEntries(Object.entries(o).filter(([k]) => !known.includes(k)));
  return Object.keys(rest).length ? rest : null;
}

// ───────────── decisions: agents propose, people approve
export interface DecisionLike { needs_role: string; status: string }
export const ROLE_LABEL: Record<string, string> = { admin: 'school admin', principal: 'principal', coordinator: 'coordinator', reviewer: 'lesson reviewer', mentor: 'class mentor', counsellor: 'counsellor', student: 'student', parent: 'parent' };
/** A person may act on a proposal only if they hold exactly the role it is waiting for. */
export function canDecide(d: DecisionLike, has: (...roles: any[]) => boolean): boolean {
  return d.status === 'proposed' && !!d.needs_role && has(d.needs_role);
}
export function decisionState(d: DecisionLike, has: (...roles: any[]) => boolean): { kind: 'act' | 'waiting' | 'closed'; label: string } {
  if (d.status === 'proposed') return canDecide(d, has) ? { kind: 'act', label: 'Needs your decision' } : { kind: 'waiting', label: `Waiting for ${ROLE_LABEL[d.needs_role] ?? d.needs_role}` };
  return { kind: 'closed', label: d.status === 'approved' ? 'Approved' : d.status === 'rejected' ? 'Rejected' : d.status === 'done' ? 'Done' : d.status };
}
export function sortDecisions<T extends DecisionLike & { created_at: string }>(list: T[], has: (...roles: any[]) => boolean): T[] {
  const rank = (d: T) => ({ act: 0, waiting: 1, closed: 2 })[decisionState(d, has).kind];
  return [...list].sort((a, b) => rank(a) - rank(b) || b.created_at.localeCompare(a.created_at));
}

// ───────────── daily class report (Class Teacher Agent → Coordinator Agent)
export interface DailyReport {
  section: string; date: string;
  sessions: { title: string; subject: string; mode: string; accuracy: number | null; exitAccuracy: number | null; lost: number; doubts: number }[];
  syllabus: { taught: number | null; planned: number | null };
  mastery: { avg: number | null; weak: { name: string; avg: number | null }[] };
  needHelp: { name: string; weak: string }[];
  worksheets: { assigned: number; submitted: number; avg: number | null } | null;
  behaviourNotes: number; issues: string[];
  extras: Record<string, unknown> | null;
}
export function normaliseDaily(content: unknown): DailyReport {
  const c = obj(content); const syl = obj(c.syllabus); const m = obj(c.mastery); const w = c.worksheets ? obj(c.worksheets) : null;
  return {
    section: str(c.section?.label ?? c.section), date: str(c.date),
    sessions: arr<any>(c.sessions).map((s) => ({ title: str(s?.title, 'Class'), subject: str(s?.subject), mode: str(s?.mode), accuracy: asFraction(s?.accuracy), exitAccuracy: asFraction(s?.exit_accuracy), lost: num(s?.lost_signals), doubts: num(Array.isArray(s?.doubts) ? s.doubts.length : s?.doubts) })),
    syllabus: { taught: numOrNull(syl.taught), planned: numOrNull(syl.planned) },
    mastery: { avg: asFraction(m.avg), weak: arr<any>(m.weak_topics).map((t) => ({ name: str(typeof t === 'string' ? t : t?.name), avg: asFraction(t?.avg) })).filter((t) => t.name) },
    needHelp: arr<any>(c.need_help).map((n) => ({ name: str(typeof n === 'string' ? n : n?.name), weak: Array.isArray(n?.weak) ? n.weak.map((x: any) => str(x?.name ?? x)).join(', ') : str(n?.weak) })).filter((n) => n.name),
    worksheets: w ? { assigned: num(w.assigned), submitted: num(w.submitted), avg: asFraction(w.avg_pct) } : null,
    // a count only: behaviour detail never travels up the agent chain
    behaviourNotes: num(typeof c.behaviour_notes === 'number' ? c.behaviour_notes : Array.isArray(c.behaviour_notes) ? c.behaviour_notes.length : 0),
    issues: names(c.issues),
    extras: extras(c, ['section', 'date', 'sessions', 'syllabus', 'mastery', 'need_help', 'worksheets', 'behaviour_notes', 'issues']),
  };
}
/** Newest report per section (reports arrive newest first, but do not rely on it). */
export function latestPerSection<T extends { section_id: string | null; period_start: string; created_at: string }>(reports: T[]): T[] {
  const best = new Map<string, T>();
  for (const r of reports) {
    const k = r.section_id ?? '—'; const b = best.get(k);
    if (!b || r.period_start > b.period_start || (r.period_start === b.period_start && r.created_at > b.created_at)) best.set(k, r);
  }
  return [...best.values()];
}
export const paceTone = (taught: number | null, planned: number | null): 'green' | 'amber' | 'red' | undefined => (taught == null || !planned ? undefined : taught / planned >= 0.95 ? 'green' : taught / planned >= 0.8 ? 'amber' : 'red');

// ───────────── weekly report (Coordinator Agent → Principal Agent)
export interface WeeklyReport {
  week: string;
  sections: { label: string; pace: number | null; accuracy: number | null; coverage: number | null }[];
  behind: string[]; remedial: { topic: string; section: string; students: string[] }[]; substitutions: string[]; risks: string[];
  extras: Record<string, unknown> | null;
}
const line = (x: any): string => {
  if (typeof x === 'string') return x;
  const o = obj(x); const head = str(o.section ?? o.label ?? o.name ?? o.title); const rest = Object.entries(o).filter(([k, v]) => !['section', 'label', 'name', 'title'].includes(k) && v != null && typeof v !== 'object').map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`);
  return [head, rest.join(', ')].filter(Boolean).join(' — ');
};
export function normaliseWeekly(content: unknown): WeeklyReport {
  const c = obj(content);
  return {
    week: str(c.week),
    sections: arr<any>(c.sections).map((s) => ({ label: str(s?.label ?? s?.section, 'Class'), pace: asFraction(s?.pace), accuracy: asFraction(s?.accuracy), coverage: asFraction(s?.coverage) })),
    behind: arr<any>(c.behind).map(line).filter(Boolean),
    remedial: arr<any>(c.remedial_groups).map((g) => ({ topic: str(g?.topic, 'Topic'), section: str(g?.section), students: names(g?.students) })),
    substitutions: arr<any>(c.substitutions).map(line).filter(Boolean), risks: arr<any>(c.risks).map(line).filter(Boolean),
    extras: extras(c, ['week', 'sections', 'behind', 'remedial_groups', 'substitutions', 'risks']),
  };
}

// ───────────── principal's morning brief
export interface Brief {
  date: string; headline: string[];
  attendance: { studentsPct: number | null; staffAbsent: string[]; autoCover: number };
  behind: { section: string; subject: string; lag: string }[];
  atRisk: number | null; classesToday: number | null;
  fees: { due: number | null; collected: number | null; defaulters: number | null } | null;
  aiCost: { month: number | null; limit: number | null; share: number | null } | null;
  extras: Record<string, unknown> | null;
}
export function normaliseBrief(content: unknown): Brief {
  const c = obj(content); const a = obj(c.attendance); const f = c.fees ? obj(c.fees) : null; const k = c.ai_cost ? obj(c.ai_cost) : null;
  const month = k ? numOrNull(k.month_inr) : null; const limit = k ? numOrNull(k.limit_inr) : null;
  return {
    date: str(c.date), headline: typeof c.headline === 'string' ? [c.headline] : names(c.headline),
    attendance: { studentsPct: asFraction(a.students_pct), staffAbsent: names(a.staff_absent), autoCover: num(a.auto_cover) },
    behind: arr<any>(c.behind).map((b) => (typeof b === 'string' ? { section: b, subject: '', lag: '' } : { section: str(b?.section), subject: str(b?.subject), lag: b?.lag == null ? '' : typeof b.lag === 'number' ? `${b.lag} period${b.lag === 1 ? '' : 's'} behind` : str(b.lag) })),
    atRisk: numOrNull(Array.isArray(c.at_risk) ? c.at_risk.length : c.at_risk), classesToday: numOrNull(c.classes_today),
    fees: f ? { due: numOrNull(f.due), collected: numOrNull(f.collected), defaulters: numOrNull(Array.isArray(f.defaulters) ? f.defaulters.length : f.defaulters) } : null,
    aiCost: k ? { month, limit, share: month != null && limit ? month / limit : null } : null,
    extras: extras(c, ['date', 'headline', 'attendance', 'behind', 'at_risk', 'classes_today', 'fees', 'ai_cost']),
  };
}

// ───────────── school health dashboard
export interface SchoolDash {
  kpis: { key: string; value: unknown }[];
  sections: { label: string; sessions: number | null; accuracy: number | null; coverage: number | null }[];
  trend: { label: string; value: number | null }[];
  extras: Record<string, unknown> | null;
}
export function shortDay(day: string): string {
  const d = new Date(day);
  return Number.isNaN(d.getTime()) || !/^\d{4}-\d{2}-\d{2}/.test(day) ? day : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
export function normaliseDashboard(data: unknown): SchoolDash {
  const c = obj(data);
  return {
    kpis: Object.entries(obj(c.kpis)).filter(([, v]) => v == null || typeof v !== 'object').map(([key, value]) => ({ key, value })),
    sections: arr<any>(c.sections).map((s) => ({ label: str(s?.label ?? s?.section, 'Class'), sessions: numOrNull(s?.sessions), accuracy: asFraction(s?.accuracy), coverage: asFraction(s?.coverage) })),
    trend: arr<any>(c.trend).map((t) => ({ label: shortDay(str(t?.day ?? t?.date ?? t?.week)), value: asFraction(t?.accuracy) })),
    extras: extras(c, ['kpis', 'sections', 'trend']),
  };
}
const KPI_LABEL: Record<string, string> = { classrooms: 'Classrooms', students: 'Students', sessions_7d: 'Classes taught, last 7 days', accuracy_7d: 'Class accuracy, last 7 days', worksheets_pct: 'Worksheets handed in', lessons_checked: 'Checked lessons', open_flags: 'Open lesson flags', open_decisions: 'Decisions waiting' };
export function kpiDisplay(key: string, value: unknown): { label: string; value: string } {
  const label = KPI_LABEL[key] ?? key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  if (value == null) return { label, value: '—' };
  if (typeof value === 'number' && /accuracy|pct|share|rate|coverage/.test(key)) { const f = asFraction(value); return { label, value: f == null ? '—' : `${Math.round(f * 100)}%` }; }
  if (typeof value === 'number' && /inr|cost/.test(key)) return { label, value: `₹${Math.round(value).toLocaleString('en-IN')}` };
  return { label, value: typeof value === 'number' ? value.toLocaleString('en-IN') : String(value) };
}

// ───────────── group benchmarking
export interface BranchRow { name: string; enabled: boolean; classrooms: number; students: number; syllabus_pace: number | null; accuracy: number | null; attendance: number | null; ai_cost_inr: number; sessions_30d: number }
export function groupSeries(branches: BranchRow[]) {
  const on = branches.filter((b) => b.enabled);
  const per = (b: BranchRow) => (b.students > 0 ? b.ai_cost_inr / b.students : null);
  return {
    pace: on.map((b) => ({ label: b.name, value: asFraction(b.syllabus_pace) })),
    accuracy: on.map((b) => ({ label: b.name, value: asFraction(b.accuracy) })),
    attendance: on.map((b) => ({ label: b.name, value: asFraction(b.attendance) })),
    costPerStudent: on.map((b) => ({ label: b.name, value: per(b) })),
    sessionsPerClassroom: on.map((b) => ({ label: b.name, value: b.classrooms > 0 ? b.sessions_30d / b.classrooms : null })),
  };
}
