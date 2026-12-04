// Pure helpers for the admin pages — unit tested in lib.test.ts.
import { arr, humanKey, num } from '../staff/lib';

// ───────────── cost
export type AlertState = 'ok' | 'near' | 'over' | 'none';
/** Month total against the monthly AI limit: amber from 80%, red at the limit. `none` = no limit set. */
export function costAlert(total: number, limit: number): { state: AlertState; share: number | null; label: string } {
  if (!(limit > 0)) return { state: 'none', share: null, label: 'No monthly limit set' };
  const share = total / limit;
  if (share >= 1) return { state: 'over', share, label: 'Over the monthly limit — AI features are paused until the limit is raised or the month ends' };
  if (share >= 0.8) return { state: 'near', share, label: 'Close to the monthly limit' };
  return { state: 'ok', share, label: 'Within the monthly limit' };
}
export const ALERT_TONE: Record<AlertState, 'green' | 'amber' | 'red' | undefined> = { ok: 'green', near: 'amber', over: 'red', none: undefined };
export interface DayCost { day: string; cost_inr: number; alert: boolean }
export interface ClassroomCost { classroom_id: string | null; label: string; cost_inr: number; per_student_inr: number; over_limit: boolean }
export interface ClassroomDayRow extends ClassroomCost { perDay: number; alert: boolean }
/**
 * Cost per classroom per day. The dashboard gives a month total per classroom, so the daily figure is the
 * average over the days on which AI was used. The daily alert is a whole-campus figure (see dayAlerts), so a
 * classroom is flagged only when the server says it is over its share of the monthly limit.
 */
export function classroomDaily(rows: ClassroomCost[], days: DayCost[]): ClassroomDayRow[] {
  const active = Math.max(1, days.filter((d) => d.cost_inr > 0).length);
  return rows.map((r) => { const perDay = r.cost_inr / active; return { ...r, perDay, alert: !!r.over_limit }; }).sort((a, b) => b.cost_inr - a.cost_inr);
}
/** Days that crossed the daily alert. The alert is one figure for the whole campus per day (the same rule the server applies). */
export function dayAlerts(days: DayCost[], dailyAlert: number): (DayCost & { crossed: boolean })[] {
  const line = dailyAlert > 0 ? dailyAlert : Infinity;
  return days.map((d) => ({ ...d, crossed: !!d.alert || d.cost_inr > line }));
}
/** Share of AI calls answered from the cache (free). */
export function cacheShare(features: { calls: number; cached: number }[]): number | null {
  const calls = features.reduce((s, f) => s + num(f.calls), 0); const cached = features.reduce((s, f) => s + num(f.cached), 0);
  return calls > 0 ? Math.min(1, cached / calls) : null;
}
export const thisMonth = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
export const rupees = (paise: number | null | undefined) => (paise == null ? '—' : `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: paise % 100 ? 2 : 0 })}`);

// ───────────── plans & billing
/** One wording for the daily alert everywhere. */
export const DAILY_ALERT_LABEL = 'Daily alert for the whole campus (₹ per day)';
export const PLANS = [
  { id: 'co_teacher' as const, name: 'Co-Teacher', paise: 14900, blurb: 'The AI teaches alongside the mentor on the classroom board: lessons, quick checks, worksheets.' },
  { id: 'classroom' as const, name: 'Classroom AI', paise: 29900, blurb: 'Everything in Co-Teacher plus student devices, personal skill maps, online exams and the agent desks.' },
];
export const planName = (id: string) => PLANS.find((p) => p.id === id)?.name ?? humanKey(id);
export const ADDON_LABEL: Record<string, string> = { home_tutor: 'Home Tutor (per student)', photoreal_avatar: 'Photoreal avatar (per classroom)', olympiad_track: 'Olympiad track (per student)' };
export function billingCheck(b: { lines: { students: number; unit_paise: number; amount_paise: number }[]; addons: { amount_paise: number }[]; total_paise: number }) {
  const plan = b.lines.reduce((s, l) => s + num(l.amount_paise), 0); const addons = b.addons.reduce((s, a) => s + num(a.amount_paise), 0);
  return { plan, addons, sum: plan + addons, matches: plan + addons === num(b.total_paise) };
}

// ───────────── camera & consent
export type CameraMode = 'off' | 'attendance_exams' | 'row_attention' | 'student_attention';
export const CAMERA_MODES: { id: CameraMode; name: string; note: string }[] = [
  { id: 'off', name: 'Off', note: 'Default. No camera is used anywhere. Nothing to collect, nothing to consent to.' },
  { id: 'attendance_exams', name: 'Attendance and exams only', note: 'The camera marks attendance and takes exam snapshots. Needs a recorded parent consent per child for each of the two uses. No images are used for anything else.' },
  { id: 'row_attention', name: 'Row-level attention', note: 'The board camera estimates how attentive each row is, as a signal to the mentor. No child is identified and no face is stored. Parents must be informed and consent recorded.' },
  { id: 'student_attention', name: 'Per-student attention', note: 'Needs a recorded parent consent for each child (DPDP Act 2023: verifiable parental consent for children’s data). Used only for learning support — never for ranking or discipline. Children without consent are left out automatically.' },
];
export const PURPOSES = ['classroom_ai', 'camera_attendance', 'camera_row_attention', 'camera_student_attention', 'exam_camera', 'home_tutor', 'parent_whatsapp'] as const;
export type Purpose = (typeof PURPOSES)[number];
export const PURPOSE_LABEL: Record<Purpose, { short: string; long: string }> = {
  classroom_ai: { short: 'Classroom AI', long: 'Use the AI co-teacher, worksheets and skill map for this child' },
  camera_attendance: { short: 'Camera: attendance', long: 'Mark attendance with the classroom camera' },
  camera_row_attention: { short: 'Camera: row attention', long: 'Row-level attention signal (no child identified)' },
  camera_student_attention: { short: 'Camera: own attention', long: 'Per-student attention, for learning support only' },
  exam_camera: { short: 'Exam camera', long: 'Camera snapshots during online exams' },
  home_tutor: { short: 'Home Tutor', long: 'AI tutor at home on the parent’s device' },
  parent_whatsapp: { short: 'WhatsApp updates', long: 'Send class updates to the parent on WhatsApp' },
};
export const SOURCES = [{ id: 'paper_form', label: 'Paper form' }, { id: 'parent_app', label: 'Parent app' }, { id: 'phone_call', label: 'Phone call' }];
/** Consents the campus settings rely on. */
export function purposesNeeded(s: { camera_mode: string; home_tutor?: boolean; whatsapp_live?: boolean }): Purpose[] {
  const out: Purpose[] = ['classroom_ai'];
  if (s.camera_mode === 'attendance_exams') out.push('camera_attendance', 'exam_camera');
  if (s.camera_mode === 'row_attention') out.push('camera_attendance', 'exam_camera', 'camera_row_attention');
  if (s.camera_mode === 'student_attention') out.push('camera_attendance', 'exam_camera', 'camera_student_attention');
  if (s.whatsapp_live) out.push('parent_whatsapp');
  return out;
}
export interface ConsentRow { student_id: string; name: string; consents: Record<string, { granted: boolean; at?: string; source?: string }> | null }
export const granted = (r: ConsentRow, p: string) => !!r.consents?.[p]?.granted;
export function consentCounts(rows: ConsentRow[]): Record<Purpose, number> {
  return Object.fromEntries(PURPOSES.map((p) => [p, rows.filter((r) => granted(r, p)).length])) as Record<Purpose, number>;
}
/** For each needed purpose, the students without a recorded consent. */
export function missingConsents(rows: ConsentRow[], needed: Purpose[]): { purpose: Purpose; missing: string[] }[] {
  return needed.map((purpose) => ({ purpose, missing: rows.filter((r) => !granted(r, purpose)).map((r) => r.name) })).filter((m) => m.missing.length);
}

// ───────────── roles
export const ROLE_INFO: { role: string; name: string; does: string; needs?: 'section' | 'student' }[] = [
  { role: 'admin', name: 'School admin', does: 'Sets up campuses, plans, roles and billing.' },
  { role: 'principal', name: 'Principal', does: 'Sees every desk, approves agent proposals, signs report cards.' },
  { role: 'coordinator', name: 'Coordinator', does: 'Reads daily class reports, approves lesson plans, follows syllabus pace.' },
  { role: 'reviewer', name: 'Lesson reviewer', does: 'Checks AI-drafted lessons. Only checked lessons can be taught.' },
  { role: 'mentor', name: 'Class mentor', does: 'Runs the class with the AI, verifies marks, writes report card remarks.', needs: 'section' },
  { role: 'counsellor', name: 'Counsellor', does: 'Sees private wellbeing flags. No one else except the principal can.' },
  { role: 'student', name: 'Student', does: 'Joins live class, worksheets, tutor and exams on their own device.', needs: 'student' },
  { role: 'parent', name: 'Parent', does: 'Sees their own child’s day, progress and data; gives or withdraws consent.', needs: 'student' },
];
export function grantProblems(p: { email: string; role: string; section?: string; student?: string }): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email.trim())) return 'Enter a valid email address.';
  const info = ROLE_INFO.find((r) => r.role === p.role);
  if (!info) return 'Choose a role.';
  if (info.needs === 'section' && !p.section) return 'Choose the class this mentor teaches.';
  if (info.needs === 'student' && !p.student) return 'Choose the student.';
  return null;
}

// ───────────── privacy
export const DELETION_ITEMS = ['notes and notebooks', 'worksheet answers, stylus pages and marks', 'exam answers, marks and any exam snapshots', 'skill map and practice history', 'tutor conversations', 'mood check-ins and wellbeing flags', 'behaviour notes', 'consent records (a record that consent was withdrawn is kept)', 'messages sent to the parent'];
export function deletionWarning(name: string): string {
  return `Approving will permanently delete everything AutoEd Classroom holds about ${name}: ${DELETION_ITEMS.join('; ')}. This cannot be undone. The access log entry for this deletion is kept, as the law requires.`;
}

// ───────────── inspection file
const INSPECTION_ORDER: [RegExp, string][] = [
  [/^(school|campus|branch|org|summary|overview)/, 'School details'],
  [/staff|mentor|teacher/, 'Staff and mentors'],
  [/syllabus|coverage|curriculum/, 'Syllabus coverage by class and subject'],
  [/assess|exam|test/, 'Assessments held'],
  [/lesson|check|review/, 'Lesson checking records'],
  [/safety|consent|privacy|camera/, 'Safety and consent records'],
  [/policy|usage|ai/, 'AI usage policy'],
];
export interface InspectionSection { key: string; title: string; value: unknown; order: number }
/** Orders whatever keys the inspection report has into the file an inspector expects; unknown keys go last, nothing is dropped. */
export function inspectionSections(report: unknown): { meta: Record<string, unknown>; sections: InspectionSection[] } {
  const meta: Record<string, unknown> = {}; const sections: InspectionSection[] = [];
  if (!report || typeof report !== 'object' || Array.isArray(report)) return { meta, sections: report == null ? [] : [{ key: 'report', title: 'Report', value: report, order: 0 }] };
  for (const [key, value] of Object.entries(report as Record<string, unknown>)) {
    if (value == null || typeof value !== 'object') { meta[key] = value; continue; }
    const i = INSPECTION_ORDER.findIndex(([re]) => re.test(key.toLowerCase()));
    sections.push({ key, title: i >= 0 ? INSPECTION_ORDER[i][1] : humanKey(key), value, order: i >= 0 ? i : INSPECTION_ORDER.length });
  }
  const seen = new Map<string, number>();
  sections.sort((a, b) => a.order - b.order);
  for (const s of sections) { const n = (seen.get(s.title) ?? 0) + 1; seen.set(s.title, n); if (n > 1) s.title = `${s.title} — ${humanKey(s.key)}`; }
  return { meta, sections };
}
export const safeFile = (s: string) => arr<string>(s.toLowerCase().match(/[a-z0-9]+/g)).join('-') || 'file';

// ───────────── classrooms (boards)
export const BOARDS = ['CBSE', 'ICSE', 'State', 'Cambridge', 'IB'] as const;
/** What is wrong with the classroom form, in plain words, or null. */
export function classroomProblems(f: { creating: boolean; section: string; label: string; grade: number }): string | null {
  if (f.creating && !f.section) return 'Choose the class section this board belongs to.';
  if (!f.label.trim()) return 'Give the classroom a name, for example 8B.';
  if (!Number.isInteger(f.grade) || f.grade < 1 || f.grade > 12) return 'Grade must be a number from 1 to 12.';
  return null;
}
