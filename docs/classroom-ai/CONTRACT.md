# Build contract (internal)

AutoEd Classroom is a React + TypeScript (Vite) web app on the existing AutoEd Supabase project
(`autoed-crm-mumbai`, schema `classroom`). Read these first: `src/shared/types.ts` (board command language,
lesson script, provider interfaces), `src/lib/api.ts` (every backend call, typed), `src/live/channel.ts`
(realtime protocol), `src/lib/session.tsx` (login/roles), `src/ui/kit.tsx` + `src/styles.css` (UI kit),
`src/App.tsx` (routes → the page files that must exist, each a **default export**).

Rules for everyone
- Touch only the files you own (table below). Never edit `src/shared/types.ts`, `src/lib/*`, `src/live/*`,
  `src/ui/*`, `src/App.tsx`, `package.json`. If the contract is missing something, work around it locally and
  say so in your final report.
- No new npm packages. Installed: react 18+, react-router-dom, @supabase/supabase-js, katex, jsxgraph, three,
  zod, idb-keyval, vitest, jsdom.
- Do not run git. Do not touch the database. Do not start long-running servers.
- `npx tsc --noEmit` must be clean for your files (other people's files may still be missing — ignore those errors).
- Plain CSS: use the classes in `src/styles.css`; page CSS goes in a co-located `.css` file with prefixed class names.
- Product rules that are not optional: a human mentor is always present; only `checked` lessons are taught;
  every AI answer cites a checked source or is flagged to the mentor; students are never ranked against each
  other in any student/parent view; wellbeing/behaviour never goes up the agent chain; camera is off by default.
- Write for a school audience: plain labels, no developer jargon in the UI. English UI; `t()` from
  `src/shared/i18n.ts` exists for Hindi/Telugu strings on student/parent surfaces.

## Ownership

| Owner | Files |
|---|---|
| A · Board engine | `src/board/**`, `src/shared/demoLessons.ts`, `src/pages/classroom/BoardDemos.tsx` |
| B · Classroom | `src/speech/**`, `src/avatar/**`, `src/offline/**`, `src/pages/classroom/{BoardKiosk,MentorRemote,ClassDesk}.tsx` (+css) |
| C · Student + parent | `src/pages/student/**`, `src/pages/parent/**`, `src/ink/**` (stylus canvas) |
| D · Staff desks | `src/pages/studio/**`, `src/pages/staff/**`, `src/pages/agents/**`, `src/pages/admin/**` |
| E · Shared logic + edge function | `src/shared/**` except `types.ts` and `demoLessons.ts`, `supabase/functions/classroom-api/**`, `supabase/seed/syllabus.json` |

## Interfaces between owners

### A exports from `src/board/index.ts`
```ts
class BoardEngine {
  apply(cmd: BoardCommandInput, opts?: { instant?: boolean }): void; // validates with BoardCommandSchema; invalid → throws
  reset(): void;
  subscribe(fn: () => void): () => void;
  getState(): BoardState;            // serialisable: pages, elements, current page, zoom
  setSlider(elementId: string, name: string, value: number): void;
}
function BoardStage(props: { engine: BoardEngine; className?: string; style?: React.CSSProperties;
  interactive?: boolean;                       // sliders / sims respond to touch
  draw?: { colour?: string; onStroke(points: [number, number][]): void } | null  // mentor stylus take-over
}): JSX.Element;                                // scales the 1600×900 board to its container
type Variant = 'main' | 'alt0' | 'alt1' | 'hi' | 'te';
interface PlayerState { seg: number; segId: string; variant: Variant; word: number; playing: boolean; waiting: boolean; pace: number; finished: boolean }
class LessonPlayer {
  constructor(script: LessonScript, opts: { tts: TTSProvider; pace?: number; engine?: BoardEngine });
  readonly engine: BoardEngine; readonly script: LessonScript; state: PlayerState;
  on(ev: 'state', fn: (s: PlayerState) => void): () => void;
  on(ev: 'segment-start' | 'segment-end', fn: (seg: Segment, s: PlayerState) => void): () => void;
  on(ev: 'question', fn: (q: { segment: Segment; questionId: string }) => void): () => void; // player waits until continue()
  on(ev: 'mouth', fn: (open: number) => void): () => void;   // 0..1 for avatar lip sync
  on(ev: 'finished', fn: () => void): () => void;
  play(): void; pause(): void; continue(): void;
  goto(seg: number, variant?: Variant): void; next(): void; back(): void; repeat(): void;
  simpler(): void;      // re-explain the current step with its next alternative (alt0 → alt1 → main slower)
  setPace(pace: number): void;               // 0.6 … 1.4
  explainIn(lang: 'hi' | 'te' | 'en'): void; // repeat the current step in that language; board text stays English
  syncTo(c: { seg: number; variant?: Variant; word?: number }): void; // silent, instant: mirrors and replays
  dispose(): void;
}
function clockTTS(wpm?: number): TTSProvider;   // silent, timer-driven word clock (tests, offline, mirrors)
```
`src/shared/demoLessons.ts`: `export const DEMO_LESSONS: { id: string; title: string; script: LessonScript }[]` —
real, classroom-quality lessons that between them use **every** board command type.

### B exports
- `src/speech/index.ts`: `getTTS(opts?: { voice?: string }): TTSProvider` (browser SpeechSynthesis with word
  boundaries; falls back to A's `clockTTS` when there are no voices) and `getSTT(): STTProvider`.
- `src/avatar/Avatar.tsx`: `<Avatar mouth={0..1} gesture="idle|point|nod|think" speaking config={settings.avatar} />`
  (Three.js stylised avatar rendered on the device; zero per-minute cost).
- `src/offline/cache.ts`: `cacheLessons(sectionId, rows)`, `cachedLesson(id)`, `cachedLessons(sectionId)`,
  `queueCall(name, args)`, `flushQueue()` (results recorded offline are synced later).

### E exports
- `src/shared/lesson/validate.ts`: `validateScript(script: unknown): ScriptChecks`
- `src/shared/lesson/generate.ts`: `generateLessonTemplate(p: { topic; chapter?; grade; subject; board?; nodeId? }): LessonScript`
- `src/shared/grading/grade.ts`: `gradeQuestion(q: Question, answer: unknown): QuestionResult`, `gradeAll(questions: Question[], answers: Record<string, unknown>): GradeResult`
- `src/shared/tutor/answer.ts`: `answerFromScript(script: LessonScript, question: string, opts?: { socratic?: boolean; tries?: number; lang?: string }): AgentAnswer`
- `src/shared/safety.ts`: `safetyCheck(text: string, grade?: number): { ok: boolean; reason?: string; cleaned: string }`
- `src/shared/i18n.ts`: `t(key: string, lang?: 'en' | 'hi' | 'te', vars?): string`, `LANGS`

### Edge function `classroom-api` (E) — service-role-only SQL it may call
All take/return JSON; they exist in the database (schema `classroom`), callable only with the service key.
```
record_submission(p_assignment uuid, p_answers jsonb, p_pages jsonb, p_result jsonb) → uuid     -- p_result = GradeResult
record_practice(p_student uuid, p_node uuid, p_correct boolean, p_src text, p_q text) → void   -- fix-it / tutor practice evidence
record_exam(p_exam_session uuid, p_answers jsonb, p_result jsonb, p_auto boolean) → void       -- p_result = GradeResult
record_doubt(p jsonb) → jsonb {thread_id, tries}  -- p: {org_id, student_id?, session_id?, context:'class'|'tutor', thread_id?, subject?, script_id?, question, answer: AgentAnswer}
record_usage(p jsonb) → void    -- p: {org_id, branch_id?, classroom_id?, section_id?, student_id?, feature, provider, model?, input_tokens?, output_tokens?, chars?, seconds?, cost_inr?, cached?}
usage_allowed(p_org uuid, p_branch uuid) → boolean   -- false once the campus is past its monthly AI limit
cache_get(p_key text) → jsonb | null ;  cache_put(p_key text, p_kind text, p_value jsonb) → void
```
Authorise every action by calling a user-scoped RPC with the caller's JWT first (e.g. `assignment_get`,
`session_state`, `can_student`, `exam_save`), then use the service client for answer keys and writes.
