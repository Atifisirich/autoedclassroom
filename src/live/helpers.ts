// Small pure helpers of the live Teacher ID runtime (captions, check results, private cards, facilitator script).
import type { Beat, Blueprint, CheckResult, Lang } from '../shared/teaching/types';
import type { Question } from '../shared/types';
import { safetyCheck, type SafetyReason } from '../shared/safety';
import type { PersonalCard, PersonalCardKind } from './channel';

export const firstName = (name: string | undefined | null): string => (name ?? '').trim().split(/\s+/)[0] || '';

/** One short line for the student mirror: the board title if the beat writes one, else the first sentence. */
export function beatCaption(beat: Pick<Beat, 'narration' | 'ops'>, max = 90): string {
  const title = beat.ops.find((p) => p.op.op === 'title');
  const raw = title && title.op.op === 'title' ? title.op.text : (beat.narration.match(/^[^.!?।]+[.!?।]?/)?.[0] ?? beat.narration);
  const t = raw.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

export interface TallyLike { counts: Record<string, number>; responded: number; correct: number; total?: number; answer?: string | null }
/** The poll result the teacher brain wants: how many got it, which wrong options were chosen. No names (the server knows who). */
export function checkFromTally(q: Pick<Question, 'id' | 'skill' | 'answer'>, t: TallyLike): CheckResult {
  const right = (t.answer ?? q.answer ?? '').split('|')[0];
  const wrongByOption: Record<string, number> = {};
  for (const [opt, n] of Object.entries(t.counts ?? {})) if (n > 0 && opt !== right) wrongByOption[opt] = n;
  return { questionId: q.id, skill: q.skill, total: t.responded, correct: t.correct, ...(Object.keys(wrongByOption).length ? { wrongByOption } : {}) };
}
/** True when a check result should make the teacher re-teach (fewer than ~70% right with at least 3 answers). */
export function checkFailed(c: CheckResult | null | undefined, threshold = 0.7): boolean {
  return !!c && c.total >= 3 && c.correct / c.total < threshold;
}

const CARD_KINDS: PersonalCardKind[] = ['easier', 'extension', 'hint', 'praise'];
/** A private card the server wrote into a beat payload: `beat.cards = [{ student_id, kind, text }]`. Anything else is ignored. */
export interface BeatCard extends PersonalCard { student_id: string }
export function extractCards(beat: Beat | (Beat & { cards?: unknown })): BeatCard[] {
  const raw = (beat as { cards?: unknown }).cards;
  if (!Array.isArray(raw)) return [];
  const out: BeatCard[] = [];
  for (const c of raw) {
    if (!c || typeof c !== 'object') continue;
    const { student_id, kind, text } = c as Record<string, unknown>;
    if (typeof student_id !== 'string' || !student_id || typeof text !== 'string' || !text.trim() || !CARD_KINDS.includes(kind as PersonalCardKind)) continue;
    out.push({ student_id, kind: kind as PersonalCardKind, text: text.trim().slice(0, 280) });
  }
  return out.slice(0, 60);
}

// ───────────── questions from students ─────────────
export interface QueuedQuestion { id: string; text: string; lang: Lang; first_name: string; student_id?: string; at: number; held?: SafetyReason }
export const MAX_QUEUE = 30;
/** Adds a student's question to the facilitator's queue. Unsafe / wellbeing text is HELD (never offered to the AI). */
export function enqueueQuestion(queue: QueuedQuestion[], msg: { id: string; text: string; lang: Lang; first_name?: string; student_id?: string }, now = Date.now(), grade?: number): QueuedQuestion[] {
  if (queue.some((q) => q.id === msg.id)) return queue;
  const text = msg.text.trim().slice(0, 400);
  if (!text) return queue;
  const s = safetyCheck(text, grade);
  const q: QueuedQuestion = { id: msg.id, text: s.ok ? s.cleaned || text : text, lang: msg.lang, first_name: firstName(msg.first_name) || 'A student', student_id: msg.student_id, at: now, ...(s.ok ? {} : { held: s.reason }) };
  return [...queue, q].slice(-MAX_QUEUE);
}
export const dropQuestion = (queue: QueuedQuestion[], id: string): QueuedQuestion[] => queue.filter((q) => q.id !== id);

// ───────────── facilitator backup script ─────────────
export interface ScriptLine { heading: string; lines: string[] }
/** What the adult in the room can read out / write if the AI must stop: goals, worked examples with answers, mistakes to watch, recap. */
export function facilitatorScript(bp: Blueprint): ScriptLine[] {
  const out: ScriptLine[] = [];
  out.push({ heading: `Today: ${bp.topic}`, lines: [`Class ${bp.grade} ${bp.subject} · about ${bp.durationMin} minutes`, ...bp.goals.map((g) => `By the end, children can: ${g}`)] });
  if (bp.prerequisites.length) out.push({ heading: 'Ask first (what they should already know)', lines: bp.prerequisites.map((p) => p.name) });
  if (bp.examples.length) out.push({ heading: 'Work these on the board with the class', lines: bp.examples.map((e, i) => `${i + 1}. ${e.text}${e.answer ? `  (answer: ${e.answer})` : ''}`) });
  if (bp.misconceptions.length) out.push({ heading: 'Watch for these mistakes', lines: bp.misconceptions.map((m) => `${m.wrong} → ${m.fix}`) });
  const checks = Object.values(bp.checks);
  if (checks.length) out.push({ heading: 'Ask the class', lines: checks.slice(0, 6).map((q) => `${q.text}${q.answer ? `  (answer: ${q.answer.split('|')[0]})` : ''}`) });
  if (bp.recap.length) out.push({ heading: 'Finish with this recap', lines: bp.recap });
  return out;
}
