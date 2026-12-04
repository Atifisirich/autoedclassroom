// Pure helpers for the student + parent surfaces (no React, no network) — covered by helpers.test.ts.
import type { Question } from '../../shared/types';

// ───────────── worksheet levels: shown neutrally, never as "support" ─────────────
const LEVEL_LABEL: Record<string, string> = { support: 'Practice A', core: 'Practice B', stretch: 'Practice C' };
/** Students see "Practice A/B/C" only. Unknown levels fall back to plain "Practice". */
export function levelLabel(level: string | null | undefined): string { return LEVEL_LABEL[String(level ?? '')] ?? 'Practice'; }

export function statusLabel(status: string): { text: string; tone: '' | 'blue' | 'green' | 'amber' } {
  switch (status) {
    case 'assigned': return { text: 'To do', tone: 'amber' };
    case 'submitted': return { text: 'Handed in', tone: 'blue' };
    case 'graded': return { text: 'Marked', tone: 'green' };
    case 'verified': return { text: 'Checked by teacher', tone: 'green' };
    default: return { text: status, tone: '' };
  }
}

// ───────────── worksheet answers payload ─────────────
/** What the student has entered for one question while solving. */
export interface DraftAnswer { text?: string; final?: string; steps?: string[] }
export type AnswerValue = string | { final: string; steps: string[] };

/** `answers[qid]` = string, or `{ final, steps: string[] }` for `steps` questions (blank step lines dropped). */
export function buildAnswer(q: Pick<Question, 'type'>, d: DraftAnswer | undefined): AnswerValue {
  if (q.type === 'steps') return { final: (d?.final ?? '').trim(), steps: (d?.steps ?? []).map((s) => s.trim()).filter(Boolean) };
  return (d?.text ?? '').trim();
}
export function buildAnswers(questions: Pick<Question, 'id' | 'type'>[], drafts: Record<string, DraftAnswer | undefined>): Record<string, AnswerValue> {
  const out: Record<string, AnswerValue> = {};
  for (const q of questions) out[q.id] = buildAnswer(q, drafts[q.id]);
  return out;
}
/** Saved answers (from a submission or an exam autosave) → editable drafts. */
export function draftsFromAnswers(questions: Pick<Question, 'id' | 'type'>[], answers: Record<string, any> | null | undefined): Record<string, DraftAnswer> {
  const out: Record<string, DraftAnswer> = {};
  for (const q of questions) {
    const a = answers?.[q.id];
    if (a == null) continue;
    if (q.type === 'steps') out[q.id] = typeof a === 'object' ? { final: String(a.final ?? ''), steps: Array.isArray(a.steps) ? a.steps.map(String) : [] } : { final: String(a), steps: [] };
    else out[q.id] = { text: typeof a === 'object' ? String(a.final ?? '') : String(a) };
  }
  return out;
}
export function isAnswered(a: AnswerValue | undefined, strokes = 0): boolean {
  if (a == null) return strokes > 0;
  if (typeof a === 'string') return a.length > 0 || strokes > 0;
  return a.final.length > 0 || a.steps.length > 0 || strokes > 0;
}
export function countAnswered(answers: Record<string, AnswerValue>): number { return Object.values(answers).filter((a) => isAnswered(a)).length; }
/** Stylus pages sent with a submission: one entry per question that has ink. */
export function buildPages(ink: Record<string, { p: unknown[] }[] | undefined>): { question_id: string; strokes: unknown[] }[] {
  return Object.entries(ink).filter(([, s]) => Array.isArray(s) && s.length > 0).map(([question_id, strokes]) => ({ question_id, strokes: strokes as unknown[] }));
}

// ───────────── live polls ─────────────
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
/** Kind, forgiving comparison used only to tell the student "you got it" after the teacher closes a poll. */
export function sameAnswer(mine: string | null | undefined, correct: string | null | undefined): boolean {
  if (mine == null || correct == null) return false;
  const a = norm(String(mine)); if (!a) return false;
  return String(correct).split('|').some((alt) => {
    const b = norm(alt); if (!b) return false;
    if (a === b) return true;
    const x = Number(a.replace(/,/g, '')); const y = Number(b.replace(/,/g, ''));
    return a !== '' && b !== '' && Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) < 1e-9;
  });
}
export const LOST_COOLDOWN_MS = 45_000;
export function lostCooldownLeft(lastSentAt: number | null, now: number, cooldown = LOST_COOLDOWN_MS): number {
  if (lastSentAt == null) return 0;
  return Math.max(0, Math.ceil((lastSentAt + cooldown - now) / 1000));
}
/** Has the live cursor moved enough to re-sync the mirror? (The board repeats its cursor every ~2 s.) */
export function cursorChanged(a: { seg: number; variant?: string; word?: number } | null, b: { seg: number; variant?: string; word?: number }): boolean {
  return !a || a.seg !== b.seg || (a.variant ?? 'main') !== (b.variant ?? 'main') || (a.word ?? 0) !== (b.word ?? 0);
}

// ───────────── exam timer ─────────────
/** Milliseconds left until the server-provided deadline (which already includes any extra time). Never negative. */
export function remainingMs(deadline: string | number | Date, now: number = Date.now()): number {
  const end = deadline instanceof Date ? deadline.getTime() : typeof deadline === 'number' ? deadline : Date.parse(deadline);
  if (!Number.isFinite(end)) return 0;
  return Math.max(0, end - now);
}
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600); const m = Math.floor((total % 3600) / 60); const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}
export function timerTone(ms: number): 'ok' | 'soon' | 'last' { return ms <= 60_000 ? 'last' : ms <= 5 * 60_000 ? 'soon' : 'ok'; }

export interface ExamClock { deadline: string | number | Date; now: number; submitted: boolean; submitting: boolean }
/** The exam hands itself in exactly once: when time is up and it has not been (or is not being) submitted. */
export function shouldAutoSubmit(c: ExamClock): boolean {
  if (c.submitted || c.submitting) return false;
  const end = c.deadline instanceof Date ? c.deadline.getTime() : typeof c.deadline === 'number' ? c.deadline : Date.parse(c.deadline);
  if (!Number.isFinite(end)) return false; // a broken deadline must never throw a child out of an exam
  return c.now >= end;
}

// ───────────── exam proctoring ─────────────
export type ProctorKind = 'tab_switch' | 'blur' | 'fullscreen_exit' | 'paste';
export interface ProctorState { count: number; limit: number | null; last: { kind: ProctorKind; at: number } | null }
export const initialProctor: ProctorState = { count: 0, limit: null, last: null };
/** Used only until the server tells us the real limit (or if the device is offline). */
export const FALLBACK_PROCTOR_LIMIT = 3;

/**
 * Leaving the exam tab fires `visibilitychange`, `blur` and sometimes `fullscreenchange` together.
 * They are one act by the student, so only the first of a burst is logged.
 */
export function shouldLogProctor(state: ProctorState, kind: ProctorKind, now: number, windowMs = 1500): boolean {
  const l = state.last;
  if (!l) return true;
  if (now - l.at >= windowMs) return true;
  if (kind === 'paste' || l.kind === 'paste') return kind !== l.kind;
  return false;
}
/** Applies a logged event. The server's `{count, limit}` wins when present; otherwise we count locally. */
export function applyProctor(state: ProctorState, kind: ProctorKind, now: number, server?: { count: number; limit: number } | null): ProctorState {
  const count = server && Number.isFinite(server.count) ? Math.max(server.count, 0) : state.count + 1;
  const limit = server && Number.isFinite(server.limit) && server.limit > 0 ? server.limit : state.limit;
  return { count, limit, last: { kind, at: now } };
}
export type ProctorVerdict = 'ok' | 'warn' | 'final' | 'submit';
/** ok → nothing yet; warn → show "count of limit"; final → that was the last allowed one; submit → limit exceeded. */
export function proctorVerdict(state: Pick<ProctorState, 'count' | 'limit'>): ProctorVerdict {
  const limit = state.limit ?? FALLBACK_PROCTOR_LIMIT;
  if (state.count <= 0) return 'ok';
  if (state.count > limit) return 'submit';
  if (state.count === limit) return 'final';
  return 'warn';
}
export function proctorMessage(kind: ProctorKind): string {
  switch (kind) {
    case 'tab_switch': return 'You left the exam screen.';
    case 'blur': return 'The exam window lost focus.';
    case 'fullscreen_exit': return 'You left full screen.';
    case 'paste': return 'Pasting is switched off in exams.';
  }
}

// ───────────── images ─────────────
/** Size that fits inside max×max keeping the aspect ratio; never scales up. */
export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
  if (!(w > 0) || !(h > 0)) return { w: 0, h: 0 };
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}
/** Approximate decoded size of a data URL in bytes. */
export function dataUrlBytes(url: string): number {
  const i = url.indexOf(',');
  if (i < 0) return url.length;
  const body = url.slice(i + 1);
  if (!/;base64/i.test(url.slice(0, i))) return body.length;
  const pad = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor(body.length * 3 / 4) - pad);
}
export const VOICE_NOTE_MAX_BYTES = 300 * 1024;
export const SNAPSHOT_MAX_BYTES = 15 * 1024;

// ───────────── skill map & goals ─────────────
export function masteryLabel(status: string): string {
  return status === 'mastered' ? 'Got it' : status === 'shaky' ? 'Nearly there' : status === 'weak' ? 'Needs practice' : 'Not started yet';
}
/** Mistake patterns come from the grader in teacher language; students get a gentle, forward-looking line. */
export function kindPattern(pattern: string): string {
  const p = pattern.trim().replace(/[.\s]+$/, '');
  if (!p) return '';
  const lower = p.charAt(0).toLowerCase() + p.slice(1);
  const forgets = /^(?:forgets?|forgot|forgetting) (to )?(.+)$/i.exec(p);
  if (forgets) return `Something to watch: remember ${forgets[1] ? 'to ' : ''}${forgets[2]}.`;
  if (/^(mixes|confuses|mixing|confusing) /i.test(p)) return `Something to watch: sometimes ${lower}. A quick check before you finish helps.`;
  return `Something to watch: ${lower}.`;
}
export function goalLine(g: { title: string; target: number; done: number }): string {
  const target = Math.max(0, g.target || 0); const done = Math.max(0, Math.min(g.done || 0, target || g.done || 0));
  return target > 0 ? `${g.title}: ${done} of ${target} skills done` : g.title;
}
export function goalFraction(g: { target: number; done: number }): number { return g.target > 0 ? Math.max(0, Math.min(1, g.done / g.target)) : 0; }

/** Points for a small SVG trend line. Weeks with no data are skipped (gaps are not drawn as zero). */
export function trendPoints(trend: { week: string; accuracy: number | null }[], w: number, h: number, pad = 12): { x: number; y: number; week: string; accuracy: number }[] {
  const n = trend.length;
  const out: { x: number; y: number; week: string; accuracy: number }[] = [];
  trend.forEach((t, i) => {
    if (t.accuracy == null || !Number.isFinite(t.accuracy)) return;
    const a = Math.max(0, Math.min(1, t.accuracy));
    out.push({ x: n <= 1 ? w / 2 : pad + (i * (w - 2 * pad)) / (n - 1), y: pad + (1 - a) * (h - 2 * pad), week: t.week, accuracy: a });
  });
  return out;
}
/** Compares a student only with their own earlier weeks. */
export function trendSentence(trend: { accuracy: number | null }[]): string {
  const v = trend.map((t) => t.accuracy).filter((a): a is number => a != null && Number.isFinite(a));
  if (v.length < 2) return 'Keep practising — your own progress line will appear here after a couple of weeks.';
  const d = Math.round((v[v.length - 1] - v[0]) * 100);
  if (d >= 3) return `You are getting ${d}% more answers right than when you started. Well done!`;
  if (d <= -3) return 'The last few weeks were harder than before. That is normal with new topics — a little practice each day will bring it back up.';
  return 'You are holding steady compared with your earlier weeks.';
}

// ───────────── mind map (AI tidy-up) ─────────────
export interface MindNode { label: string; x: number; y: number; parent: number | null; depth: number }
/**
 * Lays out a mind map radially. Accepts the shapes the tidy-up may return: a list of strings, a list of
 * `{ label|text|title, children? }`, or a flat list with `id` + `parent`.
 */
export function mindMapLayout(content: any, w = 640, h = 420): MindNode[] {
  const label = (n: any): string => (typeof n === 'string' ? n : String(n?.label ?? n?.text ?? n?.title ?? n?.name ?? '')).trim();
  const raw: any[] = Array.isArray(content?.nodes) ? content.nodes : Array.isArray(content) ? content : [];
  let centre = String(content?.centre ?? content?.center ?? content?.root ?? content?.title ?? '').trim();
  let branches: { label: string; children: string[] }[] = [];
  const flat = raw.length > 0 && raw.every((n) => n && typeof n === 'object' && 'id' in n);
  if (flat && raw.some((n) => n.parent != null)) {
    const roots = raw.filter((n) => n.parent == null);
    const root = roots[0];
    if (root && !centre) centre = label(root);
    const top = root ? raw.filter((n) => n.parent === root.id) : roots;
    branches = top.map((n) => ({ label: label(n), children: raw.filter((c) => c.parent === n.id).map(label).filter(Boolean) }));
  } else {
    let list = raw;
    if (raw.length === 1 && raw[0] && typeof raw[0] === 'object' && Array.isArray(raw[0].children)) { if (!centre) centre = label(raw[0]); list = raw[0].children; }
    branches = list.map((n) => ({ label: label(n), children: Array.isArray(n?.children) ? n.children.map(label).filter(Boolean) : [] }));
  }
  branches = branches.filter((b) => b.label);
  const cx = w / 2; const cy = h / 2;
  const out: MindNode[] = [{ label: centre || 'Main idea', x: cx, y: cy, parent: null, depth: 0 }];
  const n = branches.length;
  const r1x = w * 0.27; const r1y = h * 0.27; const r2x = w * 0.43; const r2y = h * 0.43;
  branches.forEach((b, i) => {
    const ang = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, n);
    const idx = out.length;
    out.push({ label: b.label, x: cx + r1x * Math.cos(ang), y: cy + r1y * Math.sin(ang), parent: 0, depth: 1 });
    const kids = b.children.slice(0, 4);
    const spread = Math.min((2 * Math.PI) / Math.max(1, n) * 0.8, 0.9);
    kids.forEach((k, j) => {
      const a2 = kids.length === 1 ? ang : ang - spread / 2 + (spread * j) / (kids.length - 1);
      out.push({ label: k, x: cx + r2x * Math.cos(a2), y: cy + r2y * Math.sin(a2), parent: idx, depth: 2 });
    });
  });
  return out;
}
/** Flashcards may arrive as {q,a}, {front,back} or {question,answer}. */
export function flashcards(content: any): { front: string; back: string }[] {
  const raw: any[] = Array.isArray(content?.cards) ? content.cards : Array.isArray(content?.flashcards) ? content.flashcards : [];
  return raw.map((c) => ({ front: String(c?.front ?? c?.q ?? c?.question ?? '').trim(), back: String(c?.back ?? c?.a ?? c?.answer ?? '').trim() })).filter((c) => c.front || c.back);
}
/** Bullet points of a summary / clean note, whatever field they came in. */
export function bulletPoints(content: any): string[] {
  const raw = content?.points ?? content?.bullets ?? content?.summary ?? content?.recap?.points;
  if (Array.isArray(raw)) return raw.map((p) => (typeof p === 'string' ? p : String(p?.text ?? p?.point ?? ''))).map((s) => s.trim()).filter(Boolean);
  if (typeof raw === 'string') return raw.split(/\n+/).map((s) => s.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);
  return [];
}

// ───────────── parent data view ─────────────
/** One line per category of stored data: how many records there are. */
export function dataCounts(data: Record<string, any> | null | undefined): { key: string; label: string; count: number }[] {
  if (!data || typeof data !== 'object') return [];
  return Object.entries(data).map(([key, v]) => ({
    key,
    label: key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()),
    count: Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : v == null ? 0 : 1,
  }));
}

export function greeting(hour: number): 'morning' | 'afternoon' | 'evening' { return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'; }
export function firstName(name: string | null | undefined): string { return (name ?? '').trim().split(/\s+/)[0] ?? ''; }

// ───────────── lesson replay (parent view, and students looking back) ─────────────
type ReplaySeg = { narration: string; translations?: { hi?: string; te?: string } };
/** Caption text for a step. Hindi / Telugu use the checked translation when the lesson has one; otherwise English, flagged. */
export function captionFor(seg: ReplaySeg | null | undefined, lang: 'en' | 'hi' | 'te'): { text: string; translated: boolean; englishOnly: boolean } {
  const en = (seg?.narration ?? '').trim();
  if (lang === 'en') return { text: en, translated: false, englishOnly: false };
  const tx = (seg?.translations?.[lang] ?? '').trim();
  return tx ? { text: tx, translated: true, englishOnly: false } : { text: en, translated: false, englishOnly: en.length > 0 };
}
/**
 * Splits a caption into the part already spoken and the part still to come. `word` is the player's 0-based word
 * index in the English narration (`total` words). A translated caption has a different word count, so it is
 * split at the same proportion — a progress cue, not an exact word match.
 */
export function splitCaption(text: string, word: number, total?: number): { said: string; tosay: string } {
  const list = text.trim().split(/\s+/).filter(Boolean);
  if (!list.length) return { said: '', tosay: '' };
  const w = Number.isFinite(word) ? word : -1;
  const n = total != null && total > 0 && total !== list.length ? Math.round(((w + 1) / total) * list.length) : w + 1;
  const cut = Math.max(0, Math.min(list.length, n));
  return { said: list.slice(0, cut).join(' '), tosay: list.slice(cut).join(' ') };
}
/** Rough length of a silent replay in whole minutes (never less than 1). */
export function replayMinutes(segments: { narration: string }[], wpm = 400, pace = 1): number {
  const n = segments.reduce((sum, s) => sum + s.narration.trim().split(/\s+/).filter(Boolean).length, 0);
  const rate = wpm > 0 && pace > 0 ? wpm * pace : 400;
  return Math.max(1, Math.round(n / rate));
}
export const REPLAY_SPEEDS: { pace: number; label: string }[] = [{ pace: 0.7, label: 'Slow' }, { pace: 1, label: 'Normal' }, { pace: 1.4, label: 'Fast' }];
