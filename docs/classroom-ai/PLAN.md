# AutoEd Classroom — what was built, and what is left

This page lists the ten build milestones (M1–M10), what each one delivered in the code and database, and what is still open.
It is written from the code in the repository, not from the original spec. Where the spec promised something that the code does
not do yet, it is listed under "Remaining" and not claimed as done.

A note on "applied": the SQL files in `supabase/migrations/` describe the database. This documentation set was written without
database access, so it does not confirm which migrations are applied on the live project. Check with the Supabase migration list
before a demo (see `STATUS.md`).

## The product in one paragraph

A smart board in each classroom is taught by an AI teacher that follows a lesson a human teacher has already checked. A
"Classroom Mentor" (an adult, not necessarily a subject teacher) is always in the room and runs the period from a phone.
Students answer quick checks on tablets, press "I'm lost" anonymously, get worksheets and a personal tutor, and parents see a
replay. Coordinator, principal and group desks get reports from simple "agents". It runs on the same Supabase project and login
as AutoEd, in its own `classroom` database schema.

## Milestone summary

| # | Milestone | State | Main code | Main database |
|---|---|---|---|---|
| M1 | Foundations | Built | `src/lib/*`, `src/shared/types.ts`, `src/ui/*`, `src/App.tsx`, PWA config in `vite.config.ts` | migrations 001, 002 |
| M2 | Board engine | Built | `src/board/**` | none |
| M3 | Lesson studio | Built | `src/pages/studio/**`, `src/shared/lesson/*`, `src/shared/demo/*`, `supabase/seed/*` | 002 (review workflow), 007 (syllabus loader) |
| M4 | Live classroom | Built (camera features not built) | `src/pages/classroom/**`, `src/live/channel.ts`, `src/speech/**`, `src/avatar/**`, `src/offline/**` | 003 |
| M5 | Student app | Built | `src/pages/student/**`, `src/pages/parent/**`, `src/ink/**`, `src/shared/grading/*` | 004, 005 (staff views) |
| M6 | Personal tutor | Built (local rules; LLM optional) | `src/pages/student/StudentTutor.tsx`, `src/shared/tutor/*`, `src/shared/safety.ts`, edge function actions `tutor`, `doubt` | 004 (revision plan, skill map) |
| M7 | Exams and proctoring | Built (camera snapshots only) | `src/pages/student/StudentExam*.tsx`, `src/pages/staff/*` | 005 |
| M8 | Agent hierarchy | Built (rule-based, not scheduled) | `src/pages/agents/**` | 006 |
| M9 | E-note taker | Built (no handwriting-to-text) | `src/pages/student/StudentNotes.tsx`, `src/shared/notes/tidy.ts`, action `tidy_note` | 003 (auto notes), 004 (notes RPCs) |
| M10 | Hardening | Partly built | RLS everywhere, access log, consent, privacy and inspection pages, offline outbox, tests | 006, `src/**/*.test.ts` |

## M1 — Foundations

Delivered:
- Vite + React + TypeScript web app, installable as a PWA (full screen, landscape, cached files) — `vite.config.ts`.
- Login through the existing AutoEd Supabase project (`src/lib/supabase.ts`), with all data calls in the `classroom` schema.
- Eight roles stored in `classroom.role_grants`: admin, principal, coordinator, reviewer, mentor, counsellor, student, parent.
  The app asks `whoami` which roles you hold and shows only the menu items you may use (`src/ui/Shell.tsx`). People with several
  roles pick "Acting as" on the home page.
- Per-campus settings in `classroom.school_settings` (module on/off, plan, camera mode, languages, "I'm lost" threshold, AI
  limits, add-ons, providers, avatar).
- Every table has row-level security on. Student data has no direct table access; it is reachable only through `security definer`
  functions that check the role and write `classroom.access_log`.
- `classroom.syllabus_nodes` (chapter / topic / skill tree with prerequisites), `textbook_chunks`, `question_bank`.
- Shared contract `src/shared/types.ts`: the board command language, lesson script format, provider interfaces.

Remaining: none known for the foundation itself. See M10 for compliance gaps.

## M2 — Board engine

Delivered (`src/board/**`):
- A 1600 x 900 virtual board drawn as SVG, driven only by JSON commands (25 command types, see `BOARD_COMMANDS.md`).
- `BoardEngine` (applies commands, keeps pages, zoom), `BoardStage` (draws and scales to any screen), `LessonPlayer` (speaks a
  lesson and fires each command on the word it is pinned to, supports pause, repeat, simpler, pace, Hindi/Telugu).
- 13 built-in labelled diagrams and 6 touchable simulations.
- A safe formula evaluator for graphs (no `eval`), KaTeX for maths, JSXGraph for geometry.
- Unit tests for the engine, the player, the expression evaluator.

Remaining:
- The diagram library is small (13). Adding diagrams is a coding job (see `BOARD_COMMANDS.md`, "Adding a diagram").
- `image.insert` has only three built-in pictures (leaf, ship, bulb) plus any URL. There is no school image library yet.

## M3 — Lesson studio

Delivered:
- Lesson list and editor for reviewers/coordinators/principal/admin (`/studio`, `/studio/:scriptId`) with a preview, automatic
  checks (`validateScript`), alternative explanations, Hindi/Telugu text, "word ruler" for command timing.
- Review workflow enforced by the database: draft -> in review -> checked (reviewer only), or sent back to draft; checked ->
  retired. Editing a checked lesson sends it back to draft with a new version number (trigger `trg_script_guard`).
- Subject Expert Agent: edge function action `generate_lesson` drafts a lesson. With no AI key it uses a built-in template
  (`generateLessonTemplate`); with a key it asks the model, validates, and falls back to the template if the draft fails the checks.
- Seven demo lessons (`src/shared/demo`): Grade 6 Fractions, Grade 6 Photosynthesis, Grade 7 Equations, Grade 7 Circuits,
  Grade 8 Linear graphs, Grade 8 Force and pressure, and a "command tour" that uses every command type.
- Syllabus loader (`load_syllabus`, `supabase/seed/syllabus.json`) and seed script (`supabase/seed/seed.ts`).
- Lesson flags: a mentor can flag a wrong AI statement; reviewers/coordinators resolve it.
- Teacher upskilling page (`/upskilling`): watch, practise, quiz, tracked in `classroom.mentor_training`.

Remaining:
- The generated template lessons are scaffolds with "[Reviewer: ...]" placeholders that a subject teacher must fill in. Real
  classroom-quality lessons currently exist only for the seven demo lessons.
- The textbook search table (`textbook_chunks`) exists but nothing in the app or edge function reads or loads it. Tutor answers cite
  the checked lesson segment (and its recorded sources), not textbook pages.
- Only the syllabus in `syllabus.json` is loaded. Other boards (Cambridge) need a new syllabus file (see `ADMIN_GUIDE.md`).

## M4 — Live classroom

Delivered:
- Class desk (`/class`): pick a checked lesson, pick a mode, open the board and the mentor remote.
- Board kiosk (`/board/:classroomId`): full-screen AI teacher with 3D avatar, speech, board, quick checks, doubts, "mentor please
  check" banners, offline mode.
- Mentor remote (`/mentor/:classroomId`): phone remote (play, pause, back, repeat, skip, simpler, harder, language, cold call,
  take over board with stylus, answer doubts, flag a wrong statement, behaviour notes, jump to a part, end class).
- Six modes: full teach, co-teach, practice, revision, substitution, lab (`teaching.ts`).
- Realtime channel `cls:<section_id>` (private; membership checked in Postgres) carrying only small messages: cursor, controls,
  polls, "I'm lost", hands, cold call.
- Class Teacher behaviour rules as tested pure functions (`teaching.ts`): quick-check bands, "I'm lost" rule, pace changes.
- End of class (`session_end`): recap into every student's notebook, levelled worksheets assigned per child, class summary.
- Offline: checked lessons cached on the device (IndexedDB); calls made offline are queued and replayed (`src/offline/*`).
- Browser voice (SpeechSynthesis) with word timing; optional Sarvam voice through the edge function.

Remaining:
- Camera features (attendance by camera, row attention, per-student attention) are settings and consent records only. No camera
  code exists on the board or student devices outside exams and (for photos) the tutor.
- Photoreal avatar is a setting and a billing add-on. No photoreal rendering is built; the 3D stylised avatar is the only one.
- Speech-to-text is the browser's own (works in Chrome-family browsers; availability varies by device and language).
- Substitution mode shows a banner and runs full-teach behaviour; it does not look up the absent teacher or timetable.
- No timetable integration: the mentor picks the lesson by hand each period.

## M5 — Student app

Delivered:
- Student home ("My day"), live class screen with "I'm lost" and raise-hand and quick-check answering, notes, worksheets, skill map,
  exams, tutor (`src/pages/student/**`). Large touch targets; Hindi and Telugu strings (`strings.ts`).
- Stylus canvas (`src/ink/**`) for handwritten notes and worksheet working.
- Worksheets at three levels (support / core / stretch). Grader (`gradeAll`, "local-rules-v1") marks multiple choice, numbers,
  short answers and step-by-step maths with partial marks and named error patterns. Long answers always go to the teacher.
- Fix-it loop (`fixit` action): hint, then a similar question, until one is right. Evidence feeds the skill map.
- Skill map: score per skill per student, updated by an exponentially weighted rule (`apply_evidence`), last 12 pieces of evidence kept.
- House points (never per-student rankings), streaks, practice goals, accessibility preferences (dyslexia font, read aloud, slow
  pace, extra time, simplified worksheets).
- Parent home and replay (`/parent`, `/parent/replay/...`): what was taught, a 3-minute replay of the lesson, "ask your child at
  dinner" prompts, progress counts. No ranking.

Remaining:
- Handwritten working on a worksheet is saved as strokes and shown to the teacher. Automatic reading of handwriting (OCR) is not
  connected to worksheets (the OCR provider is used only for a photographed problem in the tutor).
- The LLM grader is not wired: `grade_submission` always uses the local rules (the `grade` model route exists in
  `providers/llm.ts` but no action calls it). Long answers are provisional and need a teacher.

## M6 — Personal tutor

Delivered:
- `tutor` (home / after class) and `doubt` (live class) actions in the edge function.
- Answers come only from checked lesson segments. Each answer carries a citation; below the confidence bar it is flagged
  ("ask your mentor"), never guessed. Local rules by default; an LLM (Gemini or Claude) when a key is set and the campus is under
  its monthly limit.
- Socratic by default; the full answer is shown only after two tries on the same thread (counted on the server).
- Child-safety filter on every input (`safetyCheck`): profanity, contact details, links, sexual/violent content. Self-harm or abuse
  phrases (English, transliterated Hindi/Telugu, scripts) are not sent to any agent; the child gets a caring reply and is pointed to
  the mentor.
- Photographed problem: read by a vision model when a key is set; otherwise typed text only.
- Revision plan (`revision_plan` RPC) from weak topics and an exam.
- Home Tutor add-on gate: the tutor refuses if the campus has not switched `home_tutor` on.

Remaining:
- The safety filter is rule-based text matching. It will miss some phrasing and will occasionally over-block. It needs a review
  list from real use before it is relied on for wellbeing.
- Wellbeing phrases are not stored against the class or sent up the agent chain, but nothing yet alerts the counsellor in real
  time when a child types one. The Wellbeing Watch agent only reads mood check-ins and sudden drops in answers.
- Mentor answers in tutor threads (`role = 'mentor'`) exist in the table but no mentor reply screen was found.

## M7 — Exams and proctoring

Delivered:
- Staff: create an exam from checked lessons and the question bank (`exam_draft`), schedule, go live, close (`/exams`).
- Student: full-screen exam with server-held deadline (extra time per student), shuffled questions and options, autosave, warnings
  for tab switch, window blur, leaving full screen, paste; default limit 3 warnings (`max_tab_switches`) then submit.
- Optional exam camera snapshot (tiny thumbnail), stored only if the exam setting is on and the campus camera mode is not "off".
- Marking: objective parts auto-marked; long answers need teacher verification (`exam_verify`); results released only when every
  long answer is verified (`exam_release`). Release drafts report-card remarks and gradebook entries.
- Report cards (`/report-cards`): AI remark draft, mentor remark, principal remark, sign.
- Optional staff-only rank list (setting); students and parents never see ranks.

Remaining:
- Proctoring is a browser-level deterrent plus a log for the invigilator. It cannot stop a second device or someone helping.
  Do not sell it as cheat-proof.
- The AI remark on a report card is a fixed sentence template based on the percentage, not an LLM draft.

## M8 — Agent hierarchy

Delivered:
- `classroom._agent_exec` runs these agents: `class_daily`, `coordinator_weekly`, `principal_brief`, `wellbeing`, `parent_digest`,
  `group`, `plan_week`, and `nightly` (runs the others). Public entry point `agent_run` checks the caller's role.
- Reports (`agent_reports`), proposed decisions (`agent_decisions`: remedial group, pace problem) and a run log (`agent_runs`).
- Desks: Coordinator, Principal, Group, Wellbeing (`src/pages/agents/**`). Decisions are approved or rejected by a human.
- Dashboards: `dashboard_school`, `dashboard_group`.
- Behaviour notes are counted, never named, in reports; wellbeing flags are visible only to the counsellor and the principal.

Remaining:
- **No schedule is running.** `pg_cron` is not installed, so nothing runs automatically; a person presses "Run" on a desk. See
  `AGENTS.md` for how to switch on the nightly run.
- All agents are SQL rules today. None writes its narrative with an LLM (the `digest` model route exists but is not called).
- Parent messages are created with status `held` (channel "whatsapp") and only for children with a recorded WhatsApp consent. No
  WhatsApp sender exists; `whatsapp_live` is a setting that nothing reads yet.
- Approving a decision records the approval; it does not itself create the remedial class or change the timetable.
- Subject Expert Agent runs only on demand from the studio; there is no background "draft lessons for next week" job.

## M9 — E-note taker

Delivered:
- Class recap arrives in every student's notebook at the end of class (kind `auto`). A teacher remark (`note_stamp` RPC) is shown to the student when present.
- Students add typed, handwritten (stylus), and voice notes (audio plus on-device transcript). Search over typed text and recaps.
- "Tidy with AI" (`tidy_note`): clean notes, mind map, flashcards, one-page summary — local rules, or an LLM if configured. Saved as a
  new note, never overwriting the original.

Remaining:
- Handwritten notes are not converted to searchable text (no OCR hook).
- Voice notes depend on the browser's speech recognition for the transcript.
- No staff screen was found that writes the teacher remark on a note (the RPC and the student display exist).

## M10 — Hardening

Delivered:
- RLS on every table; schema not exposed to anonymous users; function execute rights revoked from `public`/`anon`.
- Access log (`access_log`) for reads and writes of student data; viewable by the principal/admin and by a parent for their own child.
- Consent records per child and purpose (7 purposes), with withdrawal; settings screens warn where consent is missing.
- Parent/student data requests: export (`data_export`) and deletion (`data_request_handle`) with a typed confirmation; deletion
  removes learning data and keeps the audit trail.
- Inspection file (`inspection_report`): staff, syllabus coverage, assessments, lesson-checking record, consent counts, AI policy.
- Cost ledger (`ai_usage_ledger`), monthly limit that pauses paid AI, daily alert marker, cost and billing pages.
- Offline outbox with tests; unit tests across board, grading, tutor, safety, studio, agents, admin, staff helpers.

Remaining (honest list):
- Alerts are display only. A daily cost alert shows on the cost page; no email, SMS or push is sent.
- `settings_update` ignores `price_per_student_paise`, `languages` and `whatsapp_live` (they are not in its update list). Choosing
  the Co-Teacher plan in Settings therefore does not change the price used by `billing_summary`; every enabled campus is billed at
  the stored default of Rs 299 until this is fixed. Re-explain languages chosen in Settings are likewise not saved.
- The Daily alert is labelled "per classroom" in Settings but the cost page compares it with the whole campus total per day.
- No data-retention job: access logs, session events and tutor threads are kept until a deletion request.
- "India region": the project is named for the Mumbai region; confirm this in the Supabase dashboard. AI vendor calls (Gemini,
  Claude, Sarvam) go to those vendors' servers when keys are set — see `ARCHITECTURE.md` (Security and DPDP).
- No automated end-to-end test of the realtime channel across devices; classroom behaviour was tested through pure functions and
  unit tests only. Do a full dress rehearsal with a board, a phone and two tablets before any visit.
- No penetration test and no formal DPDP review by a lawyer.
- Verified-parent identity: consent is recorded by staff from paper/phone/app; there is no parent identity verification flow.

## Suggested order for what is left

1. Fix `settings_update` so price, languages and WhatsApp flag are saved (small SQL change).
2. Turn on the nightly schedule (`AGENTS.md`) and run it for two weeks at one campus.
3. Fill real lessons for one grade and one subject through the studio; have the subject teacher check them.
4. Rehearse a full period (board + phone + tablets) and measure real AI cost per student.
5. Decide whether the camera features are needed for the first customers; if not, hide those options from Settings.
6. Wire the LLM grader for long answers and a handwriting reader for worksheets if schools ask.
