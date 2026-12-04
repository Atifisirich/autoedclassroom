// Pure helpers for the staff desks (no React, no network) — unit tested in lib.test.ts.
import type { Question, QuestionType } from '../../shared/types';

/** snake_case / camelCase key → "Readable label". */
export function humanKey(key: string): string {
  const s = String(key).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-.]+/g, ' ').trim().toLowerCase();
  if (!s) return '';
  return (s.charAt(0).toUpperCase() + s.slice(1)).replace(/\bai\b/gi, 'AI').replace(/\binr\b/gi, '₹').replace(/\bpct\b/gi, '%');
}
/** Accepts 0..1 or 0..100 and returns 0..1 (null when not a number). */
export function asFraction(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return n > 1 ? Math.min(1, n / 100) : Math.max(0, n);
}
export const num = (v: unknown, d = 0): number => { const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) ? n : d; };
export const arr = <T = any>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export const str = (v: unknown, d = ''): string => (v == null ? d : typeof v === 'object' ? d : String(v));

// ───────────── exams
export type ExamStatus = 'draft' | 'scheduled' | 'live' | 'closed' | 'results_released';
export const EXAM_STATUS_LABEL: Record<string, string> = { draft: 'Draft', scheduled: 'Scheduled', live: 'Live now', closed: 'Closed', results_released: 'Results released' };
export const EXAM_STATUS_TONE: Record<string, string> = { draft: '', scheduled: 'blue', live: 'green', closed: 'amber', results_released: 'purple' };
/** The one status button to offer next, or null when there is nothing to do from the exams desk. */
export function examNextStep(status: string): { to: 'scheduled' | 'live' | 'closed'; label: string } | null {
  if (status === 'draft') return { to: 'scheduled', label: 'Schedule' };
  if (status === 'scheduled') return { to: 'live', label: 'Go live' };
  if (status === 'live') return { to: 'closed', label: 'Close' };
  return null;
}
export function nextId(prefix: string, taken: Iterable<string>): string {
  const set = new Set(taken); let i = set.size + 1;
  while (set.has(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}
export function blankQuestion(type: QuestionType, taken: Iterable<string>, prefix = 'q'): Question {
  const id = nextId(prefix, taken);
  if (type === 'mcq') return { id, type, text: '', options: ['', '', '', ''], answer: '', marks: 1 };
  if (type === 'numeric') return { id, type, text: '', answer: '', marks: 1 };
  if (type === 'short') return { id, type, text: '', answer: '', marks: 2 };
  if (type === 'steps') return { id, type, text: '', answer: '', rubric: [{ step: 'Sets up the problem', marks: 1, expect: '' }, { step: 'Reaches the answer', marks: 1, expect: '' }], marks: 2 };
  return { id, type: 'long', text: '', rubric: [{ step: 'Main idea explained', marks: 3 }, { step: 'Example or diagram', marks: 2 }], marks: 5 };
}
export const paperTotals = (qs: Question[]) => ({ n: qs.length, marks: qs.reduce((s, q) => s + num(q.marks), 0), needsTeacher: qs.filter((q) => q.type === 'long' || q.type === 'steps').length });
export interface ExamForm { title: string; subject: string; duration_min: number; questions: Question[] }
/** Problems that stop an exam from being created (plain sentences for the teacher). */
export function examProblems(f: ExamForm): string[] {
  const out: string[] = [];
  if (!f.title.trim()) out.push('Give the exam a title.');
  if (!f.subject.trim()) out.push('Choose a subject.');
  if (!(f.duration_min >= 5)) out.push('Duration must be at least 5 minutes.');
  if (!f.questions.length) out.push('Add at least one question.');
  f.questions.forEach((q, i) => {
    const n = `Question ${i + 1}`;
    if (!q.text.trim()) out.push(`${n} has no text.`);
    if (!(num(q.marks) > 0)) out.push(`${n} needs marks.`);
    if (q.type === 'mcq') {
      const opts = (q.options ?? []).map((o) => o.trim()).filter(Boolean);
      if (opts.length < 2) out.push(`${n} needs at least two options.`);
      else if (!q.answer || !opts.includes(q.answer.trim())) out.push(`${n}: mark which option is correct.`);
    } else if ((q.type === 'numeric' || q.type === 'short' || q.type === 'steps') && !q.answer?.trim()) out.push(`${n} needs an answer.`);
    if ((q.type === 'long' || q.type === 'steps') && !(q.rubric ?? []).length) out.push(`${n} needs a marking rubric.`);
  });
  return out;
}
/** datetime-local value → ISO string (undefined when empty/invalid). */
export function localToIso(v: string): string | undefined { if (!v) return undefined; const d = new Date(v); return Number.isNaN(d.getTime()) ? undefined : d.toISOString(); }

// ───────────── exam review
export interface AiMark { marks: number | null; max: number | null; reason: string }
/** AI marks arrive either as a GradeResult ({results:[{id,marks,max,feedback}]}) or as a {qid: number | {...}} map. */
export function aiMarkFor(ai: any, qid: string): AiMark {
  const none: AiMark = { marks: null, max: null, reason: '' };
  if (!ai || typeof ai !== 'object') return none;
  const hit = Array.isArray(ai.results) ? ai.results.find((r: any) => r?.id === qid) : ai[qid];
  if (hit == null) return none;
  if (typeof hit === 'number') return { marks: hit, max: null, reason: '' };
  if (typeof hit !== 'object') return none;
  const steps = arr<any>(hit.steps).map((s) => `${s?.ok ? '✓' : '✗'} ${str(s?.step)}${s?.note ? ` — ${s.note}` : ''}`).join('\n');
  const reason = [str(hit.feedback ?? hit.reason ?? hit.reasoning ?? hit.note), steps].filter(Boolean).join('\n');
  return { marks: typeof hit.marks === 'number' ? hit.marks : null, max: typeof hit.max === 'number' ? hit.max : null, reason };
}
export function answerText(a: any): string {
  if (a == null || a === '') return '';
  if (typeof a === 'string' || typeof a === 'number') return String(a);
  if (typeof a === 'object') {
    const steps = arr<any>(a.steps).map((s) => str(s)).filter(Boolean);
    const fin = str(a.final ?? a.text ?? a.answer);
    return [...steps, fin ? `Final answer: ${fin}` : ''].filter(Boolean).join('\n');
  }
  return '';
}
export interface ReviewSession { id: string; name: string; status: string; answers: Record<string, any>; ai_marks: Record<string, any> | null; teacher_marks: Record<string, number> | null; final_marks: number | null; max_marks: number | null; needs_verify: boolean }
export interface VerifyItem { qid: string; question: Question; answer: string; ai: AiMark; teacher: number | null; max: number }
/** The long / steps answers a teacher must look at for one student. */
export function verifyItems(s: ReviewSession, questions: Question[]): VerifyItem[] {
  return questions.filter((q) => q.type === 'long' || q.type === 'steps').map((q) => {
    const ai = aiMarkFor(s.ai_marks, q.id);
    const t = s.teacher_marks?.[q.id];
    return { qid: q.id, question: q, answer: answerText(s.answers?.[q.id]), ai, teacher: typeof t === 'number' ? t : null, max: num(q.marks, ai.max ?? 0) };
  });
}
export const clampMarks = (v: number, max: number) => Math.max(0, Math.min(max, Number.isFinite(v) ? v : 0));
/** Why results cannot be released yet (null = they can). */
export function releaseBlock(status: string, sessions: { needs_verify: boolean; status: string }[]): string | null {
  if (status === 'results_released') return 'Results have already been released.';
  if (status && status !== 'closed') return 'Close the exam before releasing results.';
  const n = sessions.filter((s) => s.needs_verify).length;
  if (n) return `${n} student${n === 1 ? '' : 's'} still need${n === 1 ? 's' : ''} a teacher check. Long answers get AI marks plus a teacher check before results are released.`;
  return null;
}
/** Staff-only rank list (competition ranking: equal marks share a rank). Never shown to students or parents. */
export function rankList(sessions: { name: string; final_marks: number | null; max_marks: number | null }[]) {
  const done = sessions.filter((s) => s.final_marks != null).sort((a, b) => (b.final_marks as number) - (a.final_marks as number) || a.name.localeCompare(b.name));
  let rank = 0, prev: number | null = null;
  return done.map((s, i) => { if (s.final_marks !== prev) { rank = i + 1; prev = s.final_marks; } return { rank, name: s.name, marks: s.final_marks as number, max: s.max_marks }; });
}
export function proctorSummary(events: any[]): { total: number; byKind: Record<string, number>; snapshots: string[] } {
  const byKind: Record<string, number> = {}; const snapshots: string[] = [];
  for (const e of arr<any>(events)) {
    const k = str(e?.kind, 'event'); byKind[k] = (byKind[k] ?? 0) + 1;
    const img = e?.detail?.image ?? e?.detail?.snapshot ?? e?.detail?.url ?? e?.image;
    if (k === 'snapshot' && typeof img === 'string' && /^(data:image\/|https:\/\/)/.test(img)) snapshots.push(img);
  }
  const total = Object.entries(byKind).filter(([k]) => k !== 'snapshot' && k !== 'resume').reduce((s, [, n]) => s + n, 0);
  return { total, byKind, snapshots };
}
export const PROCTOR_LABEL: Record<string, string> = { tab_switch: 'Switched tab', blur: 'Left the exam window', fullscreen_exit: 'Left full screen', snapshot: 'Camera snapshot', paste: 'Pasted text', resume: 'Resumed' };

// ───────────── report cards
export interface CardMark { subject: string; marks: number | null; max: number | null; pct: number | null; grade: string; exam: string }
/** CBSE-style 8-point scale. */
export function cbseGrade(pct: number | null): string {
  if (pct == null) return '—';
  const p = pct * 100;
  return p >= 91 ? 'A1' : p >= 81 ? 'A2' : p >= 71 ? 'B1' : p >= 61 ? 'B2' : p >= 51 ? 'C1' : p >= 41 ? 'C2' : p >= 33 ? 'D' : 'E';
}
export function shapeMarks(marks: any): CardMark[] {
  const rows = Array.isArray(marks) ? marks : marks && typeof marks === 'object' ? Object.entries(marks).map(([subject, v]) => (v && typeof v === 'object' ? { subject, ...(v as object) } : { subject, marks: v })) : [];
  return rows.filter((r: any) => r && typeof r === 'object').map((r: any) => {
    const m = r.marks ?? r.final_marks ?? r.score; const mx = r.max ?? r.max_marks ?? r.out_of;
    const mk = typeof m === 'number' ? m : null; const max = typeof mx === 'number' ? mx : null;
    const pct = mk != null && max ? mk / max : asFraction(r.pct ?? r.percent);
    return { subject: str(r.subject ?? r.title, 'Subject'), marks: mk, max, pct, grade: str(r.grade) || cbseGrade(pct), exam: str(r.exam ?? r.title ?? '') };
  });
}
export interface PrintCard { id: string; name: string; term: string; rows: CardMark[]; total: number; max: number; pct: number | null; grade: string; remark: string; remarkBy: 'mentor' | 'ai' | 'none'; principal: string; signed: boolean }
/** Data for the printed report card. The mentor's remark wins over the AI draft; nothing compares one child with another. */
export function shapePrintCard(c: { id: string; name: string; term: string; marks: any; ai_remark: string | null; mentor_remark: string | null; principal_remark: string | null; status: string }): PrintCard {
  const rows = shapeMarks(c.marks);
  const scored = rows.filter((r) => r.marks != null && r.max);
  const total = scored.reduce((s, r) => s + (r.marks as number), 0); const max = scored.reduce((s, r) => s + (r.max as number), 0);
  const pct = max ? total / max : null;
  const mentor = c.mentor_remark?.trim() ?? ''; const ai = c.ai_remark?.trim() ?? '';
  return { id: c.id, name: c.name, term: c.term, rows, total, max, pct, grade: cbseGrade(pct), remark: mentor || ai, remarkBy: mentor ? 'mentor' : ai ? 'ai' : 'none', principal: c.principal_remark?.trim() ?? '', signed: c.status === 'signed' || c.status === 'published' || c.status === 'released' };
}
export const CARD_STATUS_TONE: Record<string, string> = { draft: '', mentor_done: 'blue', reviewed: 'blue', signed: 'green', published: 'green', released: 'green' };
