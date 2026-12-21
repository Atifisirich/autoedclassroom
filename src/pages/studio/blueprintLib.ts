// Pure helpers for the Teaching blueprints screen (no React, easy to test).
import type { Role } from '../../lib/api';
import type { Blueprint } from '../../shared/teaching/types';
import { REVIEWER_FLAG } from '../../shared/teaching/json';

export type BpStatus = 'draft' | 'in_review' | 'verified';
export const STATUS_LABEL: Record<BpStatus, string> = { draft: 'Draft', in_review: 'In review', verified: 'Verified' };
export const STATUS_TONE: Record<BpStatus, string> = { draft: 'amber', in_review: 'blue', verified: 'green' };
export const MOVE_LABEL: Record<string, string> = {
  hook: 'Hook', prior: 'Remember', explain: 'Explain', example: 'Example', worked: 'Worked example', ask_class: 'Ask the class', cold_call: 'Ask a child',
  pair_task: 'Pair task', reexplain: 'Explain again', prerequisite: 'Earlier idea', challenge: 'Challenge', summarise: 'Summary', transition: 'Link', recap: 'Recap', exit: 'Exit question', answer: 'Answer',
};

const STAFF: Role[] = ['admin', 'principal', 'coordinator', 'reviewer', 'mentor', 'counsellor'];

/** Number of "[Reviewer: check …]" flags in a piece of text. */
export function countFlagsInText(text: string | undefined | null): number {
  if (!text) return 0;
  return text.split(REVIEWER_FLAG).length - 1;
}

/** Counts every reviewer flag anywhere in the blueprint (goals, seeds, examples, pre-built beats …). */
export function countPlaceholders(bp: unknown): number {
  let n = 0;
  const walk = (v: unknown) => {
    if (typeof v === 'string') n += countFlagsInText(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v as Record<string, unknown>).forEach(walk);
  };
  walk(bp);
  return n;
}

/** Splits text into plain and flagged parts so flags can be highlighted. A flag runs from "[Reviewer: check" to the next "]". */
export function splitFlags(text: string): { text: string; flag: boolean }[] {
  const out: { text: string; flag: boolean }[] = [];
  let rest = text;
  while (rest) {
    const i = rest.indexOf(REVIEWER_FLAG);
    if (i < 0) { out.push({ text: rest, flag: false }); break; }
    if (i > 0) out.push({ text: rest.slice(0, i), flag: false });
    const close = rest.indexOf(']', i);
    const end = close < 0 ? rest.length : close + 1;
    out.push({ text: rest.slice(i, end), flag: true });
    rest = rest.slice(end);
  }
  return out;
}

export const flagsMessage = (n: number) => n === 0 ? 'No facts are waiting to be checked.' : `${n} ${n === 1 ? 'fact' : 'facts'} still ${n === 1 ? 'needs' : 'need'} checking`;

export interface Actions { canSave: boolean; saveReturnsToDraft: boolean; submit: boolean; verify: boolean; sendBack: boolean; unverify: boolean }
/** What the person may do, from their roles and the blueprint's status. Verify/send back/retire are for reviewers and admins only. */
export function allowedActions(roles: Role[], status: BpStatus | null): Actions {
  const staff = roles.some((r) => STAFF.includes(r));
  const reviewer = roles.some((r) => r === 'reviewer' || r === 'admin');
  const none: Actions = { canSave: false, saveReturnsToDraft: false, submit: false, verify: false, sendBack: false, unverify: false };
  if (!staff || !status) return none;
  return {
    canSave: true,
    saveReturnsToDraft: status === 'verified',
    submit: status === 'draft',
    verify: reviewer && status === 'in_review',
    sendBack: reviewer && status === 'in_review',
    unverify: reviewer && status === 'verified',
  };
}

export const canReview = (roles: Role[]) => roles.some((r) => r === 'reviewer' || r === 'admin');
export const canUseStudio = (roles: Role[]) => roles.some((r) => STAFF.includes(r));

export const NOTE_MIN = 5;
/** Send-back and retire need a short note so the writer knows what to fix. */
export function noteProblem(note: string): string | null {
  return note.trim().length < NOTE_MIN ? 'Please write a short note (a few words) saying what needs fixing.' : null;
}

// ───────── new-blueprint form ─────────
export interface NewForm { topic: string; chapter: string; subject: string; grade: string; board: string; durationMin: string }
export const EMPTY_FORM: NewForm = { topic: '', chapter: '', subject: '', grade: '', board: 'CBSE', durationMin: '40' };
export const BOARDS = ['CBSE', 'Cambridge'];
export const PERIODS = [30, 40, 45];
export function validateForm(f: NewForm): { ok: boolean; errors: Partial<Record<keyof NewForm, string>> } {
  const errors: Partial<Record<keyof NewForm, string>> = {};
  if (f.topic.trim().length < 3) errors.topic = 'Write the topic, for example "Adding fractions with unlike denominators".';
  if (f.topic.trim().length > 200) errors.topic = 'Please keep the topic under 200 characters.';
  if (!f.subject.trim()) errors.subject = 'Choose or write the subject.';
  const g = Number(f.grade);
  if (!f.grade || !Number.isInteger(g) || g < 1 || g > 12) errors.grade = 'Choose a class from 1 to 12.';
  if (!BOARDS.includes(f.board)) errors.board = 'Choose CBSE or Cambridge.';
  if (!PERIODS.includes(Number(f.durationMin))) errors.durationMin = 'Choose 30, 40 or 45 minutes.';
  return { ok: Object.keys(errors).length === 0, errors };
}
export function formToRequest(f: NewForm) {
  return { topic: f.topic.trim(), chapter: f.chapter.trim() || undefined, subject: f.subject.trim(), grade: Number(f.grade), board: f.board, durationMin: Number(f.durationMin) };
}

/** "1 min 05 s" / "42 s" */
export function fmtElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}
export const fmtCost = (inr: number) => `₹${(Math.round(inr * 100) / 100).toFixed(2)}`;

/** Friendly progress line for the long generate call. */
export function progressMessage(sec: number): string {
  if (sec < 15) return 'Reading the syllabus and textbook for this topic…';
  if (sec < 45) return 'The AI is planning the lesson steps and examples…';
  if (sec < 80) return 'Writing the check questions and common mistakes…';
  return 'Nearly there — running the automatic checks. This can take up to two minutes.';
}

/** Turns the machine messages of the automatic checks into short, plain sentences. */
export function plainCheck(msg: string): string {
  return msg.replace(/\bseeds?\b/gi, (m) => (m.toLowerCase() === 'seeds' ? 'lesson steps' : 'lesson step')).replace(/\bplaceholder\(s\)/g, 'unfinished part(s)').replace(/\btier B\b/gi, 'AI-checked');
}

// ───────── immutable edit helpers ─────────
export function setAt<T>(arr: T[], i: number, v: T): T[] { return arr.map((x, j) => (j === i ? v : x)); }
export function removeAt<T>(arr: T[], i: number): T[] { return arr.filter((_, j) => j !== i); }
export const linesToList = (s: string): string[] => s.split('\n').map((x) => x.trim()).filter(Boolean);
export const listToLines = (a: string[] | undefined): string => (a ?? []).join('\n');
export const isSameBlueprint = (a: Blueprint | null, b: Blueprint | null) => JSON.stringify(a) === JSON.stringify(b);
