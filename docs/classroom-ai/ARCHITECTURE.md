# AutoEd Classroom — architecture (one page, plus detail)

## The picture

```mermaid
flowchart LR
  subgraph Devices
    B[Classroom board<br/>/board/:classroomId]
    M[Mentor phone<br/>/mentor/:classroomId]
    S[Student tablets<br/>/student/live]
    D[Staff desks and<br/>parent app]
  end
  subgraph SB[Supabase project shared with AutoEd - one login]
    A[Auth]
    RT[Realtime channel<br/>cls:section_id]
    DB[(Postgres<br/>schema classroom<br/>RLS + RPCs + access log)]
    EF[Edge function<br/>classroom-api]
  end
  subgraph Vendors[Optional AI vendors]
    G[Gemini]
    C[Claude]
    SV[Sarvam voice]
  end
  B <--> RT
  M <--> RT
  S <--> RT
  B & M & S & D -->|RPC calls| DB
  B & M & S & D -->|AI actions| EF
  EF -->|user JWT checks| DB
  EF -->|service key: answer keys, writes| DB
  EF -.->|only if key set and under limit| G & C & SV
  B & M & S -.->|offline cache + outbox| L[(Device storage<br/>IndexedDB)]
```

## Parts in plain words

| Part | What it is | Where |
|---|---|---|
| Web app | One Vite + React + TypeScript app, installable as a PWA (full screen, landscape, caches files). The same app serves the board, the mentor phone, student tablets, staff desks and parents. Which screens you see depends on your role. | `src/`, `vite.config.ts` |
| Login | The same Supabase project and users as AutoEd CRM/ERP/OS. Classroom adds roles on top (`classroom.role_grants`). No separate password system. | `src/lib/supabase.ts`, `src/lib/session.tsx` |
| Database | A separate schema called `classroom`. It holds only Classroom data and keeps soft references (no foreign keys) to AutoEd's `core` tables, so Classroom cannot break AutoEd by deleting or importing data. | `supabase/migrations/` |
| Access control | Row-level security (RLS) is on for every table. Config and lesson content have read policies. Student data has **no** table policy at all: it is reachable only through `security definer` functions (RPCs) that check the role, then write an entry to `classroom.access_log`. | migrations 001, 002 |
| Realtime | One private channel per class section, named `cls:<section_id>`. Only people linked to that section (staff for it, students and parents of it) may join; a Postgres policy checks the topic name. | `src/live/channel.ts`, migration 003 |
| Edge function | `classroom-api`, one function with actions: `generate_lesson`, `grade_submission`, `fixit`, `exam_submit`, `doubt`, `tutor`, `tidy_note`, `tts`. It first proves the caller is allowed (it calls a user-scoped RPC with the caller's token), and only then uses the service key to read answer keys and write results. | `supabase/functions/classroom-api/` |
| Providers | Interfaces for LLM, TTS, STT, OCR and avatar so vendors can be swapped by setting. Every one has a built-in fallback (below). | `src/shared/types.ts`, `src/shared/providers/*` |
| Offline | Checked lessons are cached on the device in IndexedDB. Calls that fail for lack of internet are queued in an outbox and replayed in order when the network returns. | `src/offline/*` |
| Cost ledger | Every paid AI call writes a row (feature, vendor, model, tokens, characters, seconds, rupees) to `classroom.ai_usage_ledger`. Repeated answers are served from `classroom.ai_cache` at zero cost. | migration 004, `lib.ts` in the function |

## Provider interfaces and their fallbacks

| Capability | Interface | Used when a key is set | Fallback with no key (works today) |
|---|---|---|---|
| LLM (lesson drafting, tutor answers, note tidy) | `LLMProvider` | Gemini (fast tasks) or Claude (careful tasks) — picked by `routeModel` | Built-in rules: lesson template, answer-from-lesson search, rule-based tidy |
| TTS (voice) | `TTSProvider` | Sarvam (Indian languages), through the `tts` action, cached | Browser SpeechSynthesis on the device; silent word-clock if the device has no voices |
| STT (listening) | `STTProvider` | none wired | Browser speech recognition where available; otherwise type |
| OCR (read a photographed problem) | `OCRProvider` | A vision model (Gemini/Claude) via `VisionOCR` | None: the child types the problem |
| Avatar | `AvatarProvider` | `photoreal` is only a setting and billing flag | Stylised 3D avatar drawn on the device (Three.js), zero per-minute cost |
| Grader | none (`gradeAll`) | not wired | Rule-based grader "local-rules-v1" |

Model choice (`src/shared/providers/llm.ts`): lesson drafting and long-answer marking are "strong" tasks (Claude Sonnet tier first,
then Gemini Flash); tutor, OCR, note tidy and digest are "fast" tasks (Gemini Flash-Lite first, then Claude Haiku). The school's
`providers.llm` setting can force `local`, `gemini` or `anthropic`. Prices per million tokens are a table in that file and must be
edited when a vendor changes prices; an unknown model costs 0 in the ledger, so keep the table current.

## Data flow of a live lesson

1. The mentor opens **Class desk**, picks a **checked** lesson and a mode, and opens the board. `session_start` checks the mentor role,
   that the module is on for the campus, and that the lesson is `checked`. It ends any older live session in that classroom.
2. The board downloads the lesson (also cached offline), starts the `LessonPlayer`, and joins `cls:<section_id>`.
3. The player speaks each step. Every board command fires on its pinned word. The board broadcasts a tiny **cursor** message (segment,
   word, pace, language) at each step and about every 2 seconds.
4. Student tablets join the same channel. They hold the lesson themselves (an answer-free copy from `student_script`) and **mirror**
   the board from the cursor messages. No video is streamed.
5. At a quick check the board opens a poll (`poll_open`). Students answer (`poll_respond`); the database marks right or wrong
   against the answer key (the key is never sent to students until the poll closes) and updates each child's skill score.
6. The mentor phone sees live counts and names still to answer. When time is up (30 s for multiple choice, 45 s otherwise) or the
   mentor presses "Show the answer now", the board closes the poll, applies the Class Teacher rules (continue, re-explain another
   way, revise the earlier idea, flag it) and speaks the result.
7. Students press "I'm lost" (anonymous to the class; stored with the child's id for the school). The board reads the count in the
   last 3 minutes; at or above the campus threshold it slows down and re-explains.
8. A voice or typed doubt goes to the `doubt` action. The answer is built only from the checked lesson and cites it, or is flagged
   "Mentor, please check" and waits for the mentor.
9. The mentor can take over the board with a stylus, cold-call a student, answer hands, write behaviour notes, or flag a wrong
   statement. Every action is logged in `session_events`.
10. **End class** (`session_end`): open polls close; each student gets a recap note; levelled worksheets are assigned from each
    child's skill score; a summary (accuracy, exit-ticket accuracy, "I'm lost" count, doubts, flags) is stored for the agents.
11. If the internet drops, the board and phone keep going from the cached lesson. Calls are queued and sent later. A class started
    offline gets a temporary local id that is swapped for the real one after sync.

## Security and DPDP design

| Topic | How it is done | Limits to be honest about |
|---|---|---|
| Tenant separation | Every row carries `org_id`. Roles are granted per org (and per section for mentors, per child for students and parents). Helper functions (`has_role`, `can_student`, `staff_section`) are used in every RPC. The edge function re-checks with the caller's own token before using the service key. | Separation is only as good as the role grants; review the "Who has access" list each term. |
| Students seeing each other | Student and parent roles are tied to one child. Quick-check tallies show counts, not names, to students. "I'm lost" is anonymous on the mentor and board screens. | The school (principal, counsellor) can see which child pressed it in the database. |
| No student chat | There is no student-to-student messaging anywhere. The only free text a child can send is a doubt or tutor question to the AI, and it is passed through the safety filter. | Free-text doubts are stored in tutor/doubt threads. |
| No ranking | Students and parents never see ranks. House points are per house. An optional staff-only rank list after exams exists and is off by default. | |
| Access log | Reads and writes of student data (parent home, data export, consent, roles, behaviour notes, wellbeing list, inspection export, lesson review, and more) write `classroom.access_log` with who, role, action, which child, when. The principal/admin and a child's own parent can view it. | Not every read of every table is logged; the log covers the RPCs that call `log_access`. |
| Consent | `classroom.consent_records` keeps a history per child and purpose (Classroom AI, three camera uses, exam camera, Home Tutor, parent WhatsApp), with source (paper form, parent app, phone) and withdrawal. Withdrawal is recorded as a new row. Parent WhatsApp digests are created only for consented children. | Screens warn when consent is missing; most features do not hard-block on missing consent except the parent digest. |
| Camera off by default | Campus setting `camera_mode` defaults to `off`. Exam camera snapshots are stored only if the exam setting is on and the campus mode is not `off`; they are tiny thumbnails. | Attendance and attention camera modes are settings only; the code for them is not built. |
| Child safety | Every text to or from a child passes `safetyCheck`. Self-harm or abuse phrases are never given to an AI agent and are not stored against the class. | Rule-based; will miss some phrasing. |
| Wellbeing separation | Wellbeing flags are written to their own table and read only by the counsellor (and principal/admin) through `wellbeing_list`. They are never part of any agent report. Behaviour notes are counted, never named, in reports. | The principal can read wellbeing flags. |
| Deletion and export | A parent (or principal) creates an export or deletion request; the principal approves. Deletion removes the child's Classroom learning data and keeps the audit trail. | AutoEd core records (student, attendance, fees) are not touched by Classroom deletion. |
| India region | The shared Supabase project is named for the Mumbai region. All Classroom data is stored there. | Confirm the region in the Supabase dashboard. When an AI key is set, the text of a lesson request, tutor question or note is sent to that vendor's servers (outside India); photographs for OCR likewise. Name the vendors in the school's privacy notice. |
| Secrets | Vendor keys live only as edge-function secrets (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `SARVAM_API_KEY`); they are never in the web app. The web app holds only the public project URL and anon key. | |
| Only checked lessons | The database refuses to start a class with a lesson that is not `checked`; editing a checked lesson resets it to draft. | |

## Things to know when changing it

- Pure logic (board engine, lesson player, validator, grader, tutor, safety, teaching rules) has no network and no DOM, and is unit
  tested. Keep new rules in that style so they can be tested without a classroom.
- The lesson format (`LessonScript` v1) and the board commands are a contract shared by the app, the tests and the edge function. A
  change there must be made in `src/shared/types.ts` and everything that reads it.
- Migrations are additive. Do not edit one that has been applied; add a new one.

## Teacher ID live runtime (beat by beat)

Files: `src/live/beatRunner.ts` (pure TS, no React), `src/live/deps.ts` (the only place that touches the layout engine and teacher-brain API),
`src/live/mirror.ts`, `src/live/ctl.ts`, `src/live/helpers.ts`, `src/offline/pack.ts`, `src/pages/classroom/TeacherLive.tsx` (board),
`TeacherControls.tsx` (phone), `src/pages/student/LivePersonal.tsx` + `personal.ts` (tablet).

- **BeatRunner** plays a Blueprint one *beat* at a time on `LessonPlayer`/`BoardEngine` (`beatToSegment` from the layout engine).
  It prefetches the next 2 beats (`api.nextBeat`), gives each fetch a 6 s budget, and falls back **AI beat -> seed's pre-built beat ->
  safe "let us think" template**. It keeps history, `seedIndex`, `lastCheck`, `lostCount` and applies `seedAdvance` (remediation rewinds,
  at most 3 in a row). Pause/resume/repeat/slower/another way/language switch work between and inside beats. Student questions go through
  `api.answerAndDraw` and play as an `answer` beat at the next beat boundary.
- **Offline pack** (`pack.ts`): Blueprint + every seed's pre-built beat + TTS audio per beat in IndexedDB. Offline, the runner uses seed beats and the cached audio.
- **Voice**: Sarvam when `providers.tts==='sarvam'` or the org key answers (`autoTTS`), else the browser voice (en-IN/hi-IN/te-IN first,
  rate 0.9). TTS failure never blocks the lesson (a word-clock fallback paces the beat).
- **Student mirror**: tablets in a Teacher ID class have no lesson script, so the board forwards what it draws.

### Live channel messages added for Teacher ID

| Message | From -> to | Shape |
| --- | --- | --- |
| `beat.start` | board -> all | `{id, move, caption, index?}` |
| `card.personal` | board -> one student | `{to: student_id, card: {kind: 'easier'\|'extension'\|'hint'\|'praise', text}}` (tablets keep only their own) |
| `question.ask` | student -> class | `{id, text, lang, student_id?, first_name?}` |
| `question.done` | board -> all | `{id, ok?}` |
| `callon` | board -> all | `{first_name, student_id?}` (legacy `call {name}` is still sent) |
| `teacher.state` | board -> remotes | `{status, beatIndex, seedIndex, seedTotal, move, pace, lang, offline, quiet, persona, caption, cost_inr, fallbacks}` |
| `board.reset`, `cmds`, `sync` | mirror | reset the tablet board; instant batch of commands; late joiner asks for a full resync |
| `ctl` (new actions) | remote -> board | `slower`, `faster`, `another_way`, `recap`, `quiet`, `facilitator_script`, `answer_question`, `dismiss_question`, `praise` |

Known limits: `card.personal` is filtered on the tablet (it is visible on the shared channel); mid-narration think-time holds are not applied,
only the pause after a beat.
