// Teaching Engine v2 — the shared contract. Every builder codes against THIS file; do not change existing members,
// only add. Pure types (+ tiny helpers) so it runs in the browser, in tests and in Deno.
import type { BoardCommandInput, Question, TimedCommand } from '../types.ts';

export type Lang = 'en' | 'hi' | 'te';
export type Source = { type: 'textbook' | 'syllabus' | 'question_bank'; ref: string; label?: string };

// ───────────── Teacher ID ─────────────
/** One AI teacher per class-subject. The board logs in as the Teacher ID of the current timetable slot. */
export interface TeacherPersona {
  name: string;               // e.g. "Meera Ma'am"
  voice?: string;             // TTS speaker id (Sarvam)
  languages: Lang[];          // what it can speak
  style: 'warm' | 'crisp' | 'playful';
  paceWpm: number;            // default 130 — calm, slow
  honorific: string;          // "Ma'am" | "Sir"
}
export interface TeacherId {
  id: string; org_id: string; section_id: string; subject: string; grade: number; board: 'CBSE' | 'Cambridge' | string;
  persona: TeacherPersona; coordinator_user_id?: string | null; active: boolean;
}

// ───────────── Semantic board ops (NO coordinates — the layout engine places everything) ─────────────
export type Tone = 'key' | 'warn' | 'tip';
export type Colour = 'ink' | 'blue' | 'red' | 'green' | 'orange' | 'purple' | 'grey';
export type FigureKind = 'diagram' | 'shape' | 'graph' | 'geometry' | 'numberline' | 'table' | 'venn' | 'timeline' | 'sim' | 'image' | 'bars';
/** A figure op carries an existing board command *without* `at`/`size` (the layout engine supplies them). */
export type BoardOp =
  | { op: 'title'; id?: string; text: string }
  | { op: 'line'; id?: string; text: string; role?: 'rule' | 'step' | 'note' | 'label'; colour?: Colour }
  | { op: 'math'; id?: string; latex?: string; steps?: { latex: string; reason?: string }[]; colour?: Colour }
  | { op: 'figure'; id?: string; kind: FigureKind; spec: Record<string, unknown>; caption?: string }   // spec = the matching BoardCommand minus type/at/size
  | { op: 'callout'; id?: string; text: string; tone: Tone }
  | { op: 'point'; target: string }                         // teacher's pointer/pen moves to an item
  | { op: 'highlight' | 'circle' | 'underline' | 'erase'; target: string; colour?: Colour }
  | { op: 'page'; title?: string }                          // new page / clear board
  | { op: 'split'; left?: string; right?: string }          // split board into two labelled halves
  | { op: 'parking'; text: string }                         // add to the "parking lot" of student questions
  | { op: 'recap'; points: string[] }
  | { op: 'raw'; cmd: BoardCommandInput };                  // escape hatch (placed as-is)
/** An op pinned to a narration word (0-based, as `words()` counts). */
export interface PinnedOp { at: number; op: BoardOp }

// ───────────── Beats: ~20–40 s of teaching ─────────────
export type Move =
  | 'hook' | 'prior' | 'explain' | 'example' | 'worked' | 'ask_class' | 'cold_call' | 'pair_task' | 'reexplain'
  | 'prerequisite' | 'challenge' | 'summarise' | 'transition' | 'recap' | 'exit' | 'answer';
export interface Beat {
  id: string;
  move: Move;
  /** What the teacher says. Short sentences, simple Indian-English, class-appropriate. */
  narration: string;
  translations?: { hi?: string; te?: string };
  ops: PinnedOp[];
  /** A check question to put to the class after the narration (poll). */
  question?: Question;
  /** Named child to ask (cold_call). Neutral, never shaming. */
  callOn?: { student_id: string; first_name: string; why: 'confidence' | 'stretch' | 'revisit' | 'volunteer' };
  /** Silent thinking time after the beat, seconds. */
  thinkSec?: number;
  skill?: string;
  sources?: Source[];
  /** Who the beat was written for (shown to the Facilitator). */
  note?: string;
}

// ───────────── Blueprint: made once per topic, verified, cached ─────────────
export interface Misconception { wrong: string; why: string; fix: string }
export interface BeatSeed {
  id: string; move: Move; goal: string;               // what this beat must achieve
  skill?: string; sources?: Source[];
  /** Optional pre-built beat (the offline fallback and the verified Tier-A content). */
  beat?: Beat;
}
export interface Blueprint {
  v: 2;
  topic: string; chapter?: string; grade: number; subject: string; board: string;
  durationMin: number;                                 // target period length (30/40/45)
  goals: string[];                                     // learning goals, student-friendly
  prerequisites: { skill: string; name: string }[];
  misconceptions: Misconception[];
  examples: { id: string; text: string; answer?: string; context: string }[];   // Indian-context worked examples
  analogies: string[];
  checks: Record<string, Question>;                    // check questions by id
  seeds: BeatSeed[];                                   // planned beats in order
  worksheets?: { support: string[]; core: string[]; stretch: string[] };
  worksheetQuestions?: Record<string, Question>;
  recap: string[];
  dinner?: string[];
  tier: 'A' | 'B';                                     // A = master-teacher verified
}

// ───────────── Per-child picture the teacher reads ─────────────
export interface StudentSnapshot {
  student_id: string; first_name: string;
  language: Lang; level: 'support' | 'core' | 'stretch';
  present: boolean;
  mastery: Record<string, number>;                     // skill -> 0..1
  recentMistakes: { skill: string; pattern: string }[];
  needs?: string[];                                    // e.g. "diagrams help", "shy"
  lastAskedAt?: string | null;
}
export interface ClassSnapshot { section_id: string; students: StudentSnapshot[]; lostCount: number; presentCount: number }
/** Result of the last check/poll, fed back to the teacher. */
export interface CheckResult { questionId: string; skill?: string; total: number; correct: number; wrongByOption?: Record<string, number>; missedBy?: string[] }

// ───────────── next_beat request/response (edge action) ─────────────
export interface NextBeatRequest {
  org_id: string; section_id: string; blueprint_id?: string; blueprint?: Blueprint;
  seedIndex: number;                                   // which planned seed we are on
  history: { move: Move; id: string; narration: string }[];   // last few beats
  lastCheck?: CheckResult | null;
  lostCount?: number;
  lang: Lang;
  persona: TeacherPersona;
  /** Student ids present; the server loads snapshots itself (never trust the client for another child's data). */
  wantCallOn?: boolean;
}
export interface NextBeatResponse {
  beat: Beat; provider: string; model?: string; cost_inr: number; ms: number;
  /** true when the AI path failed and the blueprint's own pre-built beat was used. */
  fallback: boolean; fallback_reason?: string;
  /** If the teacher decided to insert remediation: how many seeds to rewind/skip. */
  seedAdvance: number;
}

// ───────────── Layout engine contract (src/board/layout) ─────────────
export interface LayoutState {
  page: number; used: { id: string; x: number; y: number; w: number; h: number }[]; cursorY: number; split: boolean;
  // Additive bookkeeping owned by the layout engine (create with `newLayoutState()`; treat as opaque).
  /** Counter for generated ids. */
  seq?: number;
  /** Every id the layout has placed and not erased → the page it is on. */
  ids?: Record<string, number>;
  /** Primary id → companion ids drawn with it (callout box, figure caption, bar-chart rectangles). */
  groups?: Record<string, string[]>;
  /** Heading of the current page (used for the "so far" strip after an automatic page break). */
  pageTitle?: string;
  /** Parking-lot items, carried to every new page. */
  parked?: string[];
  /** Labels of the split halves, redrawn after an automatic page break. */
  splitLabels?: { left?: string; right?: string };
}
export interface CompiledBeat {
  commands: TimedCommand[]; state: LayoutState; warnings: string[];
  /** Natural pauses: playback should rest `ms` after narration word `at` has been spoken ("let them look / think"). */
  holds?: { at: number; ms: number }[];
}
export const BEAT_WORDS_MIN = 25, BEAT_WORDS_MAX = 110;   // narration length guard per beat
