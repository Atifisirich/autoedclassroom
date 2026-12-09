// AutoEd Classroom — shared contract. Pure TypeScript (no DOM, no React): imported by the web app, the tests
// and the Supabase edge function. Keep relative imports with the `.ts` extension so Deno can load them too.
import { z } from 'zod';

export const BOARD_COMMAND_VERSION = 1;

// ───────────────────────── Board command language (v1) ─────────────────────────
// The LLM never draws pixels: it emits these commands. The board is a 1600×900 logical canvas per page;
// `at` positions are in those units. Every drawable command may carry an `id` so later commands
// (highlight / circle / underline / erase / zoom) can target it.
const P = z.tuple([z.number(), z.number()]);
const base = { id: z.string().optional() };
const colour = z.enum(['ink', 'blue', 'red', 'green', 'orange', 'purple', 'grey']).optional();

export const BoardCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('page.new'), title: z.string().optional() }),
  z.object({ type: z.literal('page.goto'), page: z.number().int().min(0) }),
  z.object({ type: z.literal('text.write'), ...base, content: z.string(), at: P, style: z.enum(['handwriting', 'print']).default('handwriting'), size: z.number().default(44), colour, speed: z.number().default(1), width: z.number().optional() }),
  z.object({ type: z.literal('math.write'), ...base, latex: z.string().optional(), steps: z.array(z.object({ latex: z.string(), reason: z.string().optional() })).optional(), at: P, size: z.number().default(40), colour }),
  z.object({ type: z.literal('shape.draw'), ...base, shape: z.enum(['line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse', 'arc']), points: z.array(P), colour, fill: z.string().optional(), dashed: z.boolean().optional(), label: z.string().optional() }),
  z.object({ type: z.literal('arrow'), ...base, from: P, to: P, colour, label: z.string().optional() }),
  z.object({ type: z.literal('highlight'), target: z.string(), colour }),
  z.object({ type: z.literal('circle'), target: z.string(), colour }),
  z.object({ type: z.literal('underline'), target: z.string(), colour }),
  z.object({ type: z.literal('graph.plot'), ...base, at: P, size: P.default([640, 480]), fns: z.array(z.object({ expr: z.string(), colour, label: z.string().optional() })).default([]), points: z.array(z.object({ x: z.number(), y: z.number(), label: z.string().optional() })).default([]), axes: z.object({ x: P, y: P }).default({ x: [-10, 10], y: [-10, 10] }), sliders: z.array(z.object({ name: z.string(), min: z.number(), max: z.number(), value: z.number(), step: z.number().default(0.5) })).default([]) }),
  z.object({ type: z.literal('geometry.construct'), ...base, at: P, size: P.default([640, 480]), bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).default([-5, 5, 5, -5]), elements: z.array(z.object({ el: z.string(), parents: z.array(z.any()), attrs: z.record(z.string(), z.any()).optional(), name: z.string().optional() })) }),
  z.object({ type: z.literal('diagram.insert'), ...base, libraryId: z.string(), at: P, size: P.default([520, 420]), labels: z.array(z.string()).default([]) }),
  z.object({ type: z.literal('image.insert'), ...base, assetId: z.string(), at: P, size: P.default([400, 300]), caption: z.string().optional() }),
  z.object({ type: z.literal('sim.start'), ...base, simId: z.enum(['pendulum', 'projectile', 'fraction_pizza', 'place_value', 'reaction', 'number_balance']), at: P, size: P.default([640, 420]), params: z.record(z.string(), z.any()).default({}) }),
  z.object({ type: z.literal('table.draw'), ...base, at: P, rows: z.array(z.array(z.string())), header: z.boolean().default(true), colWidth: z.number().default(200) }),
  z.object({ type: z.literal('numberline'), ...base, at: P, width: z.number().default(1000), min: z.number(), max: z.number(), step: z.number().default(1), marks: z.array(z.object({ value: z.number(), label: z.string().optional(), colour })).default([]), jumps: z.array(z.object({ from: z.number(), to: z.number(), label: z.string().optional() })).default([]) }),
  z.object({ type: z.literal('venn'), ...base, at: P, size: P.default([640, 400]), sets: z.array(z.object({ label: z.string(), items: z.array(z.string()).default([]) })).min(2).max(3), both: z.array(z.string()).default([]) }),
  z.object({ type: z.literal('timeline'), ...base, at: P, width: z.number().default(1200), events: z.array(z.object({ when: z.string(), label: z.string() })) }),
  z.object({ type: z.literal('zoom'), region: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable() }),
  z.object({ type: z.literal('erase'), target: z.string() }),
  z.object({ type: z.literal('clear') }),
  z.object({ type: z.literal('poll.show'), ...base, questionId: z.string(), at: P.default([200, 200]) }),
  z.object({ type: z.literal('student_work.show'), ...base, submissionId: z.string(), at: P.default([200, 160]), studentName: z.string().optional(), strokes: z.any().optional(), text: z.string().optional() }),
  z.object({ type: z.literal('recap.build'), ...base, points: z.array(z.string()).optional() }),
  z.object({ type: z.literal('stroke'), ...base, points: z.array(P), colour, width: z.number().default(4) }),
  // The teacher's pen: glides to an item (`target`) or a point (`at`); `hide` puts it away. It also hides itself when idle.
  z.object({ type: z.literal('pointer.move'), target: z.string().optional(), at: P.optional(), hide: z.boolean().optional() }),
]);
export type BoardCommand = z.infer<typeof BoardCommandSchema>;
export type BoardCommandInput = z.input<typeof BoardCommandSchema>;
export type BoardCommandType = BoardCommand['type'];
export const BOARD_COMMAND_TYPES = BoardCommandSchema.options.map((o) => o.shape.type.value) as BoardCommandType[];
export const BOARD_W = 1600;
export const BOARD_H = 900;

// ───────────────────────── Lesson script (v1) ─────────────────────────
export type SegmentKind = 'hook' | 'prior' | 'step' | 'worked' | 'you_try' | 'check' | 'recap' | 'exit';
/** A command pinned to a word of the narration: it fires when the TTS reaches word index `at` (0-based). */
export interface TimedCommand { at: number; cmd: BoardCommandInput }
export interface Explanation { narration: string; commands: TimedCommand[] }
export interface Segment extends Explanation {
  id: string;
  kind: SegmentKind;
  title: string;
  /** Two alternative explanations for a `step` (analogy / diagram / worked example / story / local context). */
  alt?: (Explanation & { style: 'analogy' | 'diagram' | 'example' | 'story' | 'local' })[];
  /** The same step re-explained in Hindi / Telugu (board text stays English). */
  translations?: { hi?: string; te?: string };
  /** For prior / check / exit / you_try segments: a question id from `questions`. */
  question?: string;
  /** Where this content comes from: checked textbook chunk or syllabus node. */
  sources?: { type: 'textbook' | 'syllabus' | 'question_bank'; ref: string; label?: string }[];
}
export type QuestionType = 'mcq' | 'numeric' | 'short' | 'steps' | 'long';
export interface Question {
  id: string;
  type: QuestionType;
  text: string;
  options?: string[];
  /** mcq: the option text; numeric: the number as text; short: accepted answer (use | for alternatives); steps: final answer. */
  answer?: string;
  /** steps/long: marking rubric. For `steps`, `expect` is the expected line (an equation or value). */
  rubric?: { step: string; marks: number; expect?: string }[];
  hint?: string;
  explain?: string;
  skill?: string;
  marks: number;
  /** fix-it loop: a similar question shown after a wrong answer. */
  similar?: Omit<Question, 'similar'>;
}
export interface LessonScript {
  v: 1;
  title: string;
  board: string;
  grade: number;
  subject: string;
  language: 'en';
  skills: { id: string; name: string; nodeId?: string }[];
  segments: Segment[];
  questions: Record<string, Question>;
  worksheets?: { support: string[]; core: string[]; stretch: string[] };
  worksheetQuestions?: Record<string, Question>;
  recap: { points: string[] };
  /** "What to ask your child at dinner" prompts for the parent replay. */
  dinner?: string[];
}
export interface ScriptChecks { ok: boolean; errors: string[]; warnings: string[]; stats: { segments: number; commands: number; words: number; minutes: number } }

// ───────────────────────── Provider interfaces (vendors are swappable by config) ─────────────────────────
export interface SpeakHandle { done: Promise<void>; cancel(): void; pause(): void; resume(): void }
export interface SpeakOptions { lang: 'en' | 'hi' | 'te'; rate?: number; voice?: string; onWord?: (wordIndex: number) => void; onMouth?: (open: number) => void }
export interface TTSProvider { name: string; speak(text: string, opts: SpeakOptions): SpeakHandle }
export interface STTProvider { name: string; available(): boolean; listen(opts: { lang: 'en' | 'hi' | 'te'; onPartial?: (t: string) => void }): { result: Promise<string>; stop(): void } }
export interface LLMProvider { name: string; model: string; complete(req: { system: string; prompt: string; json?: boolean; maxTokens?: number; images?: string[] }): Promise<{ text: string; inputTokens: number; outputTokens: number; costInr: number }> }
export interface OCRProvider { name: string; read(imageDataUrl: string): Promise<{ lines: string[]; confidence: number }> }
export interface AvatarProvider { name: string; kind: 'local3d' | 'photoreal' }

// ───────────────────────── Grading + tutor results ─────────────────────────
export interface QuestionResult { id: string; marks: number; max: number; correct: boolean; feedback: string; steps?: { step: string; ok: boolean; marks: number; note?: string }[]; errorPattern?: string; needsReview?: boolean }
export interface GradeResult { marks: number; max: number; results: QuestionResult[]; needsReview: boolean; grader: string }
export interface Citation { type: 'lesson' | 'textbook' | 'question_bank'; ref: string; label: string; quote?: string }
export interface AgentAnswer { answer: string; citations: Citation[]; confidence: number; flagged: boolean; boardCommands?: BoardCommandInput[]; provider: string; socratic?: boolean }

export function words(text: string): string[] { return text.trim().split(/\s+/).filter(Boolean); }
