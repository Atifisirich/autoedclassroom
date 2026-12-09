# AutoEd Classroom — Master Plan (v2)

Written as the founder's plan, 9 Dec 2026. It replaces the "what is left" list in `PLAN.md` as the thing we build against.
Decisions are made here, not left open. Items that need something from you are in section 14.

---

## 1. The one-line product

**Every classroom gets an AI Teacher ID: it teaches the whole lesson on the smart board in a warm Indian voice, knows every
child in the room, sets and marks homework, runs the exams, and reports to a human Coordinator. A trained adult sits in the room
for safety. The school stops depending on how good or bad each individual subject teacher is.**

Our promise to a school owner: *the Class 7 Maths period is equally good in Manneguda, Tukkuguda and Vikarabad, every day,
and you can see it.*

## 2. Who it is for, and what each person must feel

| Person | Where they use it | What they must feel |
|---|---|---|
| **Student** | Own phone / school tablet (student portal) | "My teacher knows me. I can ask anything, any time, in my language, and nobody laughs." |
| **Class Facilitator** (adult in the room, not a subject expert) | Phone remote | "I am not lost. The board tells me what to do. I can pause, repeat or slow it in one tap." |
| **Coordinator** (heads a segment, e.g. Middle School) | Laptop / tablet | "I can see every class, plan, exam and gap in five minutes, and I can fix it from here." |
| **Principal** | Laptop / phone | "Syllabus finished on time, marks up, parents happy, and I can show an inspector everything." |
| **Parent** | Phone / WhatsApp | "I know what was taught, how my child did, and what to do at home. In Telugu or Hindi if I want." |
| **You (COO / owner)** | Group desk | "Same quality in all branches, lower teaching cost per student, one dashboard." |

## 3. Honest look at what we have (the code, as it stands)

**Good, keep it**
- The board drawing engine: 1600×900 board, handwriting font, things draw on word by word, 25 command types, maths (KaTeX),
  graphs, geometry, 13 labelled diagrams, 6 simulations. The hand-built demo lessons look good (I played one and checked).
- Supabase backend: 50+ tables, row-level security, roles, consent, access log, cost ledger, nightly agents, ERP push.
- Student app (worksheets, tutor, notes, exams, skills), parent replay, coordinator/principal/group desks, e-note taker.
- Safety filter (English / Hindi / Telugu), cite-or-flag tutor, offline queue, three languages.
- Live Gemini now works (~40 s and ~₹2 to draft a lesson).

**Why you did not like the AI whiteboard — my diagnosis**
1. **It is a recording, not a teacher.** The AI writes a lesson once, then the board *plays it back*. Nothing the students do
   changes what the teacher says next, except "slower" and "I'm lost". A real teacher stops, asks, looks at faces, re-explains.
2. **AI-written boards are weak.** We make the AI guess raw x/y positions, so writing overlaps or leaves big empty areas. If
   anything fails, it falls back to a template full of "[Reviewer: write this here]". The 7-minute template you may have seen is
   that fallback.
3. **The voice is the phone/PC voice**, not a teacher's voice. Sarvam (Indian voice) is built but has no key yet.
4. **No presence.** No pointer, no teacher face or gestures on the board, no "Ravi, come and tell me" moments.
5. **Students are invisible to it.** Mastery, mistakes, language and attendance are stored per child, but the live lesson never
   reads them. It treats 40 children as one.
6. **The model is "people with roles", not "a Teacher ID".** There is no object called *Teacher ID for 7-B Maths* with a
   timetable, a persona and a boss. That is the heart of your idea, and it does not exist yet.
7. **Lessons are one-size.** ~10 minutes, always the same 14-step shape. A real period is 40 minutes and varies by topic.
8. **Exams cannot truly lock a device.** A website cannot log a child out of other apps. Camera snapshots are not proctoring.
9. **The tutor cannot draw.** It answers in text; a doubt should become a mini-lesson on the board.
10. **Smaller gaps:** fees panel hidden, no handwriting-to-text, no installable Android app, no syllabus for English / Hindi /
    Social Science, Cambridge not started.

**Verdict:** keep the engine, database and student/coordinator apps. **Rebuild the "teacher" on top** — that is where the product
is won or lost.

## 4. Decisions I have taken (founder calls)

| # | Decision | Why |
|---|---|---|
| D1 | **AI is the teacher of record for instruction. An adult Class Facilitator is always in the room.** | Children need a responsible adult; CBSE/State norms on staffing must be checked (14-A). The facilitator can be a trained non-subject staff member, which is where the school saves money. |
| D2 | **Quality control moves from "a human checks every lesson" to "verified library + live guard-rails + sampling".** | Checking every lesson by hand brings back the dependence on teachers you want to remove. See section 6. |
| D3 | **A few Master Teachers (human, per subject per segment, across all branches) approve content and handle exceptions.** | One great maths teacher serves 3 branches × 5 grades. This is the cost story. |
| D4 | **Pilot in your own schools first.** Tukkuguda and Vikarabad (new, hard to hire for) as the pilot; Manneguda CBSE as control; Cambridge later. | You can prove savings and quality before selling to anyone. |
| D5 | **Eduvisory is the sales channel** for other schools after the pilot. | You already advise schools. |
| D6 | **Voice: Sarvam, Indian English / Hinglish / Hindi / Telugu, calm and slow.** Not American. Simple words, short sentences, class-appropriate. | The brief you gave. |
| D7 | **Exams run only in a locked Android app** (school tablets, or the child's phone in pinned mode). The web version is practice-only. | Only a native app can truly lock the device. |
| D8 | **Never promise "no teachers" outside.** Outside message: *AI-led, teacher-assured.* | Parents, boards and staff will resist the other message. Inside, the economics are the same. |
| D9 | **Smart board = Android panel running our app in kiosk mode.** Fallback: mini-PC / Android box on any projector. | Most Indian interactive panels run Android. |
| D10 | **One AI "brain" for all subjects, but a Teacher ID per class-subject** with its own persona, memory of that class and timetable. | Cheaper to run, still feels like "my Maths sir/madam". |

## 5. The ecosystem (how roles connect)

```
You (Group)  →  Principal (per branch)  →  Coordinator (per segment: Primary / Middle / Secondary)
                                                │  makes year plan, weekly plan, exams, approves content
                                                ▼
                         Teacher ID  (AI, one per class-subject, e.g. "7-B Maths")
                         │  teaches on the board • knows each student • sets homework • marks it • reports up
                         ▼
        Class Facilitator (human, in room)      Student portal (every child)      Parent
```

New object: **Teacher ID** = {subject, grade, section(s), board (CBSE/Cambridge), persona (name, voice, languages), timetable slots,
coordinator (its boss), settings (pace, strictness, language mix), memory of the class}. The board in a classroom logs in *as
the Teacher ID of the current timetable slot* and switches automatically each period.

## 6. Trust and quality — how we stay accurate without a human on every lesson

Three tiers, shown on the Coordinator desk:
- **Tier A — Verified lessons.** Master Teacher has approved the blueprint and board script. Reused by every school. Highest trust.
- **Tier B — Guarded live teaching.** The AI may explain, re-explain, give new examples and answer doubts, **only from** the syllabus
  and textbook text we have loaded for that chapter, with a citation on every fact. No citation → it says "let me check" and
  flags it. Everything is logged.
- **Tier C — Blocked.** Anything outside the syllabus, unsafe, personal, political, or unsure.

Plus: 5–10% of live sessions are auto-sampled into the Master Teacher's review queue; any "I'm lost" spike or student flag raises
a content alert; a lesson with repeated flags is pulled from Tier A. **Child safety, privacy (DPDP), consent and cost caps stay
non-negotiable.** Only the "every lesson hand-checked" rule is relaxed, as in D2.

## 7. The Teaching Engine v2 — a teacher, not a playback

### 7.1 Three layers
1. **Lesson Plan** (from the Coordinator's pacing guide): what topic, which period, how long.
2. **Teaching Blueprint** (per topic, made once, verified, cached for all schools): learning goals, prerequisite skills,
   common mistakes, 3 worked examples (Indian context), analogies, check questions, board "scenes", textbook references.
3. **Live Teacher** (per period, per class): runs the blueprint **beat by beat** and adapts.

### 7.2 The live loop (every 20–40 seconds a "beat")
`look at class signals + roster → choose next move → speak + draw → check → repeat`
Moves: explain · show example · ask whole class · cold-call a named child · give pair task · re-explain a different way ·
teach the missing prerequisite · give a challenge · summarise · transition. The next two beats are prepared while the current one
plays, so there is no waiting. If the internet slows or fails, it continues with the blueprint's pre-built beats.

### 7.3 Board that looks like a good teacher wrote it
- **Layout engine:** the AI no longer gives x/y numbers. It says "title / step 1 / step 2 / figure / callout"; the engine
  places them in board zones, never overlapping, with a clean reading order. A **board critic** renders each scene and rejects
  overlaps, tiny text, or empty halves before a child sees it.
- **Teacher moves on the board:** a visible pointer/pen, circle-underline-arrow at the exact word, "erase and rewrite", split
  board (rule left, example right), a "parking lot" for student questions, a running recap strip.
- **Subject packs** (the thing that makes it feel specialist): Maths (steps, fractions bars, number line, geometry, graphs), Science
  (labelled diagrams, circuits, experiment set-ups, food chains, state-of-matter animation), Chemistry (molecules, equations
  balancing), Social Science (maps, timelines, cause-and-effect trees), English (sentence parsing, word-building, story map),
  Hindi / Telugu (stroke-by-stroke script writing), Computer (flowcharts, code trace).
- **Pace feel:** natural pauses, "think for 5 seconds" countdown, wait-time after a question, real praise by name.

### 7.4 The teacher knows every child
Before class the Teacher ID loads, per child: mastery by skill, last 5 mistakes, language preference, attendance, support/core/
stretch level, learning notes (e.g. "needs diagrams"). It then:
- chooses **who to ask** (hard question to strong, a confidence question to a shy child — never shames);
- sends **personal tablet cards during the lesson** ("Anita: try this easier one", "Ravi: extension") while the board stays common;
- **re-teaches** a skill when more than ~30% of the class misses a check, naming the likely mistake;
- remembers yesterday ("Last time many of you mixed up numerator and denominator").
Privacy: other children never see these personal cards; names on the board only for praise and neutral cold-calls.

### 7.5 Students talk to the Teacher ID
- **Raise hand / ask** from the student app by typing, or voice (Sarvam speech-to-text), in English / Hindi / Telugu. The Facilitator
  sees the queue; the Teacher ID answers aloud **and draws the answer on the board** (fixes "tutor cannot draw").
- **Anonymous "I'm lost"** stays. Wellbeing words (self-harm, abuse) never go to the AI — they go to the Counsellor only.
- **24×7 tutor** in the student app uses the same brain and the same child profile.

### 7.6 Length and variety
Period lengths 30/40/45 minutes are set per timetable. Long lessons are built from several shorter blueprints (generated in parallel,
then stitched), so we stop at "~10 minutes, 14 steps". Subject-specific shapes: a maths period ≠ a science practical ≠ a
Hindi reading period.

## 8. Student portal (their own device)

Home → today's timetable, what the teacher taught, what is due · **My teacher** (ask doubts) · **Homework & worksheets** ·
**Exams** · **My progress** (skills tree, streak, "work on this" list) · **Notes** (e-note taker) · **Profile & language** · parent
sharing. Works offline for homework and notes; syncs when the internet returns. Gentle gamification only (house points, streaks) —
no public leaderboards of weak children.

## 9. Homework, worksheets and personal feedback

1. **Generated from what was actually taught** (the session record + blueprint), not from a generic bank.
2. **Three levels per child** (support / core / stretch) picked from mastery, with the same learning goal.
3. Coordinator can set rules: due dates, weight, maximum minutes per day per class (so we do not overload children).
4. Child submits by typing, MCQ, numeric, or **photo of the notebook** (handwriting read by vision).
5. **AI marks step-by-step** with partial marks; objective items instantly.
6. **Feedback card in plain, kind language** — e.g. *"Strong: fractions on a number line. Fix: adding fractions with different
   denominators — you added the bottoms. Do: 8 practice questions (link). I'll check again on Thursday."* Biology child gets a
   biology card, maths child a maths card.
7. **Close the loop:** weak skill → auto practice set → re-check → mastery updates → next lesson's roster picture changes.
8. **Parent gets a weekly WhatsApp / app summary** in their language (consent-gated).
9. Teacher/Master Teacher can override any mark; an override teaches the system (used in the grading accuracy tests).

## 10. Coordinator OS (the control tower)

- **Syllabus map** per board/grade/subject → **Year plan → Term plan → Weekly plan**, generated from the school calendar, holidays
  and exam dates; the Coordinator edits and approves.
- **Live coverage:** planned vs taught vs *understood* (mastery) per section and per subject. Red flags: "7-C is 2 chapters
  behind", "Fractions understood by only 41%".
- **Auto catch-up:** the plan reshuffles; the Teacher ID adds revision slots; Coordinator approves in one tap.
- **Exam wizard:** pick chapters + marks + difficulty + date + sections → AI drafts the paper from the question bank (and creates
  new questions) in 3 variants (shuffled) with the marking scheme → Master Teacher reviews → **schedule**. On release date, students
  and parents see the date/syllabus automatically; reminders go out.
- **Teacher-ID quality view:** student "lost" rates per lesson, flagged statements, session samples to review, parent complaints,
  facilitator notes. Pause or swap a lesson in one tap.
- **People:** facilitator timetable and training status; student groups; remedial classes.

## 11. Exams and proctoring (done properly)

| Layer | What happens |
|---|---|
| Before | Wizard → draft → Master Teacher approval → seat/section assignment → date released → reminders |
| Device | **Locked Android exam app** (Capacitor lock-task / screen-pinning): no notifications, no other apps, no screenshots, no copy-paste, auto-fullscreen. On school tablets by default. Child's phone allowed only in pinned mode. |
| Identity | Login + face match at start (consent, on-device), random re-checks |
| Monitoring | Camera presence checks, tab/app-switch and network logs, time-per-question anomalies, "same wrong answers" detection between neighbours, invigilator (facilitator) live board of all devices |
| Offline | Paper downloaded and encrypted before the exam; answers saved locally and synced; auto-submit on time |
| After | Objective answers marked instantly; subjective AI-marked with a marking scheme and **moderated by a human on a sample**; results released by Coordinator on a chosen date; report cards (human-approved); ERP gradebook push |
| Honest limit | No remote exam is 100% cheat-proof; the facilitator is the real invigilator. We log, flag and make cheating hard and visible. |

## 12. India-specific design

- **Language:** English with Indian examples (rupees, kirana shops, cricket, local festivals), Hinglish toggle, full Hindi and
  Telugu; simple vocabulary matched to the grade; no American idioms or accent.
- **Boards:** CBSE (NCERT, new books for 6–8) first; Cambridge (Primary/Lower Secondary/IGCSE) next; TS State board later.
- **Infrastructure:** unreliable internet and power cuts → everything for a period is pre-downloaded; board runs offline from the
  blueprint; students' homework queues offline. Low-cost Android tablets and phones supported.
- **Compliance:** DPDP (parental consent for children), data in India region, access log, inspection pack, no ads, no student
  data used to train third-party models.
- **Subjects:** Maths, Science first (done at skeleton level) → English, Hindi, Telugu, Social Science, Computer, then Cambridge
  equivalents.

## 13. The business case (so it is a company, not a project)

- **Who pays:** the school, per student per month, with per-branch plans. Price anchored to the teacher cost it removes.
- **Savings story (example to be validated in pilot):** one Master Teacher per subject per segment for the whole group + one
  Facilitator per class instead of one subject teacher per class-subject. Figures to be filled from your payroll in the pilot —
  I will not invent them.
- **Our cost:** AI cost today ≈ ₹2 to draft a lesson. Live teaching adds cost per period; with a shared lesson library and caching
  it should stay a small fraction of one teacher's salary. We track it per child per month in the cost ledger and cap it.
- **Moat:** the verified lesson library, the per-child learning data (within consent), Indian-language voice quality, and the
  Coordinator workflow — not the AI model, which anyone can rent.
- **Proof points to collect:** same-topic test scores AI-taught vs human-taught sections; syllabus completion dates; student and
  parent satisfaction; teacher-hours saved; cost per student.

## 14. Risks and what I need from you

**Risks (and my answer)**
1. *AI says something wrong in front of children* → tiers, citations, sampling, flags, instant pause (section 6).
2. *Parents / staff reject it* → "AI-led, teacher-assured", Facilitator is a respected role, show results first.
3. *Rules on staffing / teacher qualifications* → **14-A: please confirm CBSE affiliation norms and Telangana rules for your
   branches** before cutting any teacher post. The plan works with a qualified teacher still present; savings grow as norms allow.
4. *Internet or board failure* → offline-first blueprint playback, facilitator fallback script, printed backup worksheets.
5. *Vendor/model changes or price rises* → provider interfaces (Gemini / Claude / Sarvam are swappable) and the cost ledger.
6. *Children's data* → consent, on-device camera processing, counts-not-images, India region, access log.
7. *Over-promising* → everything is labelled "tested in pilot" until it has been.

**Inputs only you can give (not questions — I proceed without them where I can)**
- Sarvam AI key (the Indian voice) — as a Supabase function secret, like the Gemini key. Rotate the Gemini key too.
- Pick the **pilot class**: my recommendation is **Class 7 Maths + Science, one section, at Tukkuguda**, 4 weeks.
- Name **2 Master Teachers** (Maths and Science) to verify blueprints for ~3 hours/week.
- 1–2 smart panels or Android boxes and ~10 tablets for the pilot; I will give the exact kiosk setup steps.
- Your real payroll numbers (anonymous totals are enough) for the savings model.

## 15. Roadmap, with how we know each phase is done

Each phase ends with a test you can watch with your own eyes.

| Phase | Weeks | Build | "Done" means (acceptance test) |
|---|---|---|---|
| **0 Fix foundations** | 1 | Sarvam voice wired; deploy edge function cleanly (CLI); remove temp function; rotate keys; STATUS refresh | Board speaks in a clear Indian voice; no placeholder text anywhere in a generated lesson |
| **1 A teacher that feels real** | 2–5 | Teaching Blueprint format; **layout engine + board critic**; beat-based Live Teacher; parallel long-lesson generation; teacher pointer/pen & pauses; subject packs for Gr 7 Maths and Science | A 40-minute Gr 7 lesson plays with no overlaps, natural pauses and adapts when a check question is missed. **You and 3 teachers rate it ≥ 8/10 blind against a human teacher's recorded lesson.** |
| **2 It knows every child** | 6–8 | Roster-aware teaching; personal tablet cards; cold-call logic; voice/typed questions with the answer drawn on the board; tutor uses the same profile | In a live class, 5 different children see 5 different cards; a typed doubt is answered aloud **and drawn** within 10 s |
| **3 Homework that teaches** | 9–10 | Homework from today's session; 3 levels; photo marking; feedback cards; practice loop; parent WhatsApp summary | A weak child gets the right card and practice set; their mastery rises after redo; marks within ±1 of a human on a 30-answer test set |
| **4 Coordinator OS** | 11–13 | Year/term/week plan; coverage and lag alerts; catch-up; teacher-ID quality view; exam wizard with release dates | Coordinator builds a term plan and an exam in under 30 minutes; a student sees the exam date automatically |
| **5 Secure exams** | 14–16 | Locked Android exam app; identity + monitoring; offline paper; moderation flow | A full mock exam on 10 tablets: nothing else can be opened; a deliberate cheat attempt is logged and flagged |
| **6 Pilot results** | 17–20 | 4-week pilot at Tukkuguda (Class 7 M+S), control section; weekly report | Pilot report with scores, completion, satisfaction, cost per student |
| **7 Scale in the group** | 21–30 | Classes 6–10 Maths/Science; English, Hindi, Telugu, SST; Vikarabad + Manneguda; Cambridge pack | Each added subject passes the same "blind rating" test |
| **8 Product and channel** | 31+ | Multi-school onboarding, billing, support, Eduvisory sales kit, public case study | First 3 outside schools signed on a paid pilot |

Build-order logic: the lesson experience (Phase 1–2) is the product. Everything else matters only if teachers and children
like the board.

## 16. What I need to do in the codebase (so you can see the size of it)

| Area | Change |
|---|---|
| Database | New: `teacher_ids`, `timetable_slots`, `blueprints`, `beats`/`session_beats`, `student_profile_snapshot`, `homework_sets`, `feedback_cards`, `term_plans`, `coverage_snapshots`, `exam_blueprints`, `exam_variants`, `proctor_events`; Teacher ID ↔ classroom link |
| Edge function | New actions: `blueprint_generate`, `next_beat`, `answer_and_draw`, `homework_generate`, `feedback_card`, `plan_generate`, `exam_generate`; streaming + 2-model strategy (strong planner, fast beat writer) |
| Board | Layout engine, board critic, pointer/pen, split board, parking lot, new subject packs; beat player (replaces whole-lesson player) |
| Kiosk | Auto-login by timetable; offline pack download; auto period switching |
| Student app | Timetable home, "My teacher" chat/voice, personal cards, feedback cards, exam lock mode |
| Coordinator | Plan builder, coverage board, exam wizard, quality view |
| Native | Android kiosk + exam lock-task (Capacitor), device-owner setup guide |
| Tests | Blind-rating harness, board-layout tests (no overlap), grading accuracy set, cost-per-period tests, offline drill |

## 17. What I will do next

On your "go": start **Phase 0 and Phase 1** together — the Indian voice, the Teaching Blueprint, the layout engine and the
beat-based Live Teacher for Class 7 Maths — and show you a recorded 40-minute lesson to compare against a human teacher before I
build anything else.
