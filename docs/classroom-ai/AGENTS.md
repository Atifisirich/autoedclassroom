# The agents — what each one does, and what it must never do

An "agent" in AutoEd Classroom is a named job with fixed inputs, fixed outputs and a human who approves anything that matters.
Today most agents are plain SQL or TypeScript rules, not AI models. That is deliberate: they work with no vendor keys, cost nothing
and behave the same every time. Where an AI model can improve an agent, the "Upgrade" row says how.

**Rules that apply to every agent**
- A human is always in the loop for anything that changes a child's marks, a lesson children will see, a message to parents, or a
  school decision.
- Only lessons marked `checked` by a reviewer are taught. Agents cite a checked source or flag "mentor please check".
- Students are never ranked against each other in any student or parent view.
- Wellbeing and behaviour information never goes up the agent chain (reports to coordinator, principal, group).
- An agent that cannot do its job (no key, over the cost limit, model error) falls back to the built-in rules instead of stopping a class.

## At a glance

| Agent | Who it serves | Where it runs today | Needs an AI key? | Human approval |
|---|---|---|---|---|
| Subject Expert | Reviewers, coordinators | Edge function `generate_lesson` | Optional | Reviewer checks every lesson |
| Class Teacher | The class and the mentor | Browser on the board (`teaching.ts`) | No | Mentor can override any step |
| Doubt / Tutor | Students, mentor | Edge function `doubt`, `tutor` | Optional | Mentor approves flagged answers in class |
| Grader | Students, mentor | Edge function `grade_submission`, `exam_submit` | Not wired | Teacher verifies long answers and releases exam results |
| Coordinator | Coordinator, principal | SQL `class_daily`, `coordinator_weekly` | No | Coordinator/principal approve proposals |
| Principal | Principal | SQL `principal_brief` | No | Principal approves decisions |
| Group | Group head / principal | SQL `group` | No | None (information only) |
| Wellbeing Watch | Counsellor only | SQL `wellbeing` | No | Counsellor decides; nothing is automatic |
| Parent Comms | Parents | SQL `parent_digest` | No | Messages are held; nothing is sent today |
| Plan-week | Coordinator | SQL `plan_week` | No | Coordinator/principal approve the plan |

---

## 1. Subject Expert Agent

| | |
|---|---|
| Purpose | Draft a complete lesson (the lesson script) for one syllabus topic so that a subject teacher can check it instead of writing from scratch. |
| Inputs | Topic, chapter (optional), grade, subject, syllabus node (gives board and skills). Caller must hold reviewer, coordinator, principal or admin. |
| Outputs | A `LessonScript` v1 (segments, board commands pinned to words, questions, worksheets, recap, dinner prompts) plus the automatic check result and a provider label (`template`, `cache`, `gemini`, `anthropic`). Saved as a **draft**. |
| Tools / RPCs | `generate_lesson` action; `validateScript`; `cache_get`/`cache_put` (same request is answered from cache at no cost); `usage_allowed` and `record_usage` (cost ledger). The studio then saves with `scriptCreate`/`scriptSave` and moves it with `script_review`. |
| Human approval | Always. Draft -> "Submit for checking" (needs passing automatic checks) -> a **Reviewer** (subject teacher) approves. Only the reviewer or admin role can mark it `checked`. Editing a checked lesson sends it back to draft. |
| Must never | Publish or teach an unchecked lesson. Invent a textbook page. Return a lesson that fails validation as if it were good (it falls back to the template). Put reviewer placeholders into a lesson and call it finished. |
| Today | With no key: `generateLessonTemplate`, a structured scaffold with "[Reviewer: ...]" placeholders. With a key and campus under its monthly limit: the "strong" model drafts JSON; it is parsed and validated; if it fails validation or errors, the template is returned. |
| Upgrade with keys | Set `ANTHROPIC_API_KEY` (preferred for lessons) or `GEMINI_API_KEY`. No code change. Cost is logged under feature `lesson`. A good next step is a background job that drafts next week's lessons from the approved weekly plan. |

## 2. Class Teacher Agent (live behaviour)

| | |
|---|---|
| Purpose | Teach the checked lesson on the board, watch the class, and adjust speed and explanation like a good teacher would. |
| Inputs | The lesson, quick-check results, "I'm lost" count, hands, mentor controls, campus "I'm lost" threshold, mode. |
| Outputs | Speech, board drawing, quick checks, pace changes, re-explanations, flags for the mentor and coordinator, a class summary at the end. |
| Tools / RPCs | `LessonPlayer`; `poll_open`, `poll_respond`, `poll_results`; `session_state`; `lost_signal`; `session_event` (log); `lesson_flag`; `session_end`; the `doubt` action. |
| Human approval | The mentor is present and can pause, skip, repeat, go simpler or harder, take over the board, or end class at any time. Co-teach and lab modes do nothing until the mentor says so. |
| Must never | Teach an unchecked lesson. Show a student's wrong answer or name to the class. Rank students. Continue as if nothing happened when many students are lost. Let a doubt answer reach the board when it is flagged, unless the mentor approves it. |
| Today | Rules in `src/pages/classroom/teaching.ts`, run in the board's browser. Tested as pure functions. No AI model decides these. |
| Upgrade with keys | None needed for the rules. The spoken words can use Sarvam voice (`SARVAM_API_KEY`, set TTS to "sarvam") for natural Hindi/Telugu. |

### Live rules (exact numbers from the code)

**Quick-check timing**

| Question type | Time to answer |
|---|---|
| Multiple choice | 30 seconds |
| Anything else | 45 seconds |

The poll closes early if everyone has answered. With no tablets, the mentor counts hands and the timer only informs.

**After a quick check** (accuracy = right answers divided by answers received)

| Accuracy | What the AI teacher does | Flag? |
|---|---|---|
| 70% or more | Praises ("Excellent" at 90%+) and carries on | No |
| 40% to under 70% | "Let me explain it once more, in a different way": plays the next alternative explanation for the step (analogy, diagram, example, story, local) | No |
| Under 40%, on the opening "what do you remember" check | "We need to revise the earlier idea first": goes back to the earlier step at pace 0.8 | No |
| Under 40%, any other check | Re-teaches the step and shows "Mentor, please check: many students missed this question" | Yes (written to the class record for the mentor and coordinator) |
| Nobody answered | Reviews the answer together and moves on | No |

**"I'm lost" rule**
- Each student can send "I'm lost" once per 45 seconds (the button counts down; the database also ignores repeats inside 45 s).
- The count is the number of different students who pressed it in the last 3 minutes.
- If count divided by class size reaches the campus threshold (default **25%**; the principal can set 10% to 60% in Settings), the AI says
  "That is all right. Let me slow down and explain this once more", lowers the pace by 0.15 (never below **0.7**), and re-explains the step
  with the next alternative.
- After it triggers, it will not trigger again for **90 seconds**.
- The mentor phone shows the count and "no names shown". It turns red at the threshold.

**Pace**
- Pace starts at 1.0. Allowed range 0.7 to 1.15. Labels: "Slow and steady" (0.8 or less), "A little slower", "Normal pace", "A little faster".
- It goes up by 0.05 only after two checks in a row at 85% or better.
- "Explain again, simpler" plays the alternatives in order, then the main explanation again at pace 0.8 or slower.

**Modes**

| Mode | Behaviour |
|---|---|
| Full teach | AI moves on by itself; mentor manages the room |
| Co-teach | Nothing advances until the mentor taps; AI draws and explains the chosen step |
| Practice | Quick-fire questions from the lesson, house points per house |
| Revision | Plays only recap, worked example, check and exit parts |
| Substitution | As full teach, with a banner "Covering period — AI teacher with <mentor>" |
| Lab | One step at a time; banner "Safety first — follow your mentor" |

## 3. Doubt / Tutor Agent

| | |
|---|---|
| Purpose | Answer a student's question from the checked lesson: in class (`doubt`) and at home (`tutor`). |
| Inputs | Question text (or a photographed problem), the checked lesson, tries so far on this thread, language, the student's recent class notes (tutor only). |
| Outputs | An answer with a citation to the lesson segment and a confidence, or a flagged "ask your mentor" reply. Optional board commands. Thread saved in `doubt_threads` / `doubt_messages`. |
| Tools / RPCs | `session_state` (class) or `can_student` (home) to authorise; `safetyCheck`; `answerFromScript` or the LLM; `usage_allowed`, `record_usage`; `record_doubt`. |
| Human approval | In class: an unsure answer waits for the mentor ("It is right — send to board" or "Don't use it"). At home: unsure answers say to ask the teacher. |
| Must never | Answer from outside the checked lesson. Guess. Give the final answer before two tries (home tutor; the server counts tries). Pass a self-harm or abuse message to any AI or store it against the class. Let a child see another child's thread. |
| Today | Local search over lesson segments: needs at least 50% of the question's words to match, produces confidence 0.50 to 0.95. Socratic mode asks a guiding question first. Home tutor must be switched on for the campus. Safety filter masks bad words and blocks contact details and links. |
| Upgrade with keys | `GEMINI_API_KEY` (fast tier) or `ANTHROPIC_API_KEY`. The model is told to answer only from the segments sent, and to return which segments it used. Nothing cited, or confidence below 0.5, is flagged. Photographed problems are read by a vision model. Cost logged under `tutor`. Stops when the campus monthly limit is reached. |

## 4. Grader Agent

| | |
|---|---|
| Purpose | Mark worksheets and exams fairly and quickly, show where the mistake was, and feed the skill map. |
| Inputs | The student's answers (and step lines for step-by-step maths), the question key (read by the server only), rubric. |
| Outputs | Marks per question, feedback, step-by-step marks, a named error pattern (for example "sign error when moving a term across =", "fraction: added denominators", "unit missing"), and `needsReview`. |
| Tools / RPCs | `grade_submission`, `fixit`, `exam_submit` actions; `gradeAll`/`gradeQuestion`; `record_submission`, `record_exam`, `record_practice`; `submission_verify`, `exam_verify`, `exam_release`. |
| Human approval | Long answers are **always** provisional and flagged for the teacher. Exam results cannot be released until every long answer is verified. Teachers can override any mark; the final mark is the teacher's. |
| Must never | Release exam results with unverified long answers. Count simulated demo answers as learning evidence. Expose answer keys to a student device (keys are removed from the copy students receive; the server fetches them). |
| Today | Rule-based "local-rules-v1": multiple choice, numeric (with unit and tolerance rules), short text, and step-by-step maths (it can check that an equation line is equivalent to the expected line, and gives partial marks). |
| Upgrade with keys | **Not wired yet.** The model route for `grade` exists, but no action calls it. To add: in `grading.ts`, send long answers plus the rubric to the strong model, store as provisional marks, keep `needsReview = true`. |

## 5. Coordinator Agent

| | |
|---|---|
| Purpose | Tell the coordinator, each morning, what happened in every class and which students and topics need help; each week, which sections are behind. |
| Inputs | Today's ended class sessions, summaries, skill scores, worksheet status, open lesson flags, syllabus counts. |
| Outputs | `agent_reports` rows: daily class report per section (class_agent -> coordinator), weekly campus summary (coordinator_agent -> principal). Proposed decisions: **remedial group** (3 or more students under 0.4 on one topic in a section) for the coordinator; **no lessons taught this week** for the principal. |
| Tools / RPCs | `agent_run('class_daily' / 'coordinator_weekly')` (internal `_agent_exec`); reads `class_sessions`, `skill_mastery`, `worksheet_assignments`, `lesson_flags`; writes `agent_reports`, `agent_decisions`, `agent_runs`. Screen: `/coordinator`. |
| Human approval | Every proposal is a **decision** that a coordinator or principal approves or rejects (`decision_act`). Approval is recorded; nothing is scheduled automatically. |
| Must never | Name a student for behaviour. Include wellbeing data. Create a duplicate decision (the same one is not re-proposed while open). |
| Today | SQL rules; the narrative is a one-line count ("8B: 2 class(es) today."). Behaviour notes are shown only as a count. |
| Upgrade with keys | Add an edge-function action that takes the report JSON and asks the fast model for a short plain-English narrative; store it in `agent_reports.narrative`. Use `usage_allowed`/`record_usage`. Not built. |

## 6. Principal Agent

| | |
|---|---|
| Purpose | A morning brief the principal can read in one minute, and a place to approve decisions. |
| Inputs | Classes today, sections with no lesson in 7 days, students under 0.35 on any skill, open decisions, open lesson flags, month's AI cost against the limit. |
| Outputs | `agent_reports` kind `brief` per campus with headline lines and text: "Good morning. N classes today, N students need support, N decisions are waiting for your approval." |
| Tools / RPCs | `agent_run('principal_brief')`; `decision_act`; `dashboard_school`. Screen: `/principal`. |
| Human approval | The principal approves or rejects each decision; weekly plans are approved here or by the coordinator. |
| Must never | Show wellbeing flags or named behaviour notes. Present a number as measured when it comes from simulated demo answers (simulated answers are marked and never feed skill maps). |
| Today | SQL rules, fixed sentence. |
| Upgrade with keys | Same as Coordinator: a narrative action. Not built. |

## 7. Group Agent

| | |
|---|---|
| Purpose | Compare campuses for a group head: syllabus pace, accuracy, attendance, AI cost. |
| Inputs | `dashboard_group` (per campus: classrooms, students, pace, accuracy, attendance, AI cost, sessions in 30 days). |
| Outputs | `agent_reports` kind `group` ("Cross-campus benchmark"). Screen: `/group` (principal or admin). |
| Human approval | Information only. |
| Must never | Rank individual students or teachers. Show student names. |
| Today | SQL; the content is the dashboard data, with a fixed one-line narrative. |
| Upgrade with keys | Optional narrative as above. Not built. |

## 8. Wellbeing Watch (counsellor only)

| | |
|---|---|
| Purpose | Quietly point the school counsellor to children who may need a caring conversation. |
| Inputs | Mood check-ins (students tap a mood), and the evidence trail on skill scores. |
| Outputs | `wellbeing_flags` rows, at most one per child per week per reason. Reasons today: two or more low mood check-ins (mood 2 or below) in 7 days; a sudden drop in recent answers (accuracy down by 40 points or more compared with earlier). |
| Tools / RPCs | `agent_run('wellbeing')` (counsellor, principal or admin may run it); `wellbeing_list`, `wellbeing_update` (acknowledge or close, with notes). Screen: `/wellbeing`. Every list view is written to the access log. |
| Human approval | The counsellor decides everything. The agent never contacts a child, a parent or a teacher. |
| Must never | Appear in any agent report or coordinator/principal brief. Be visible to the mentor, coordinator or reviewer. Diagnose. Use camera data. Send anything automatically. Flag a child for a behaviour incident (behaviour notes are separate). |
| Today | SQL rules above. The principal role is also allowed to open the Wellbeing screen and to run the agent, and the principal can see the flags. Decide whether you want that. |
| Upgrade with keys | None recommended. If an AI is ever used here, keep it on the counsellor's screen only and do not send child text to a vendor without consent. |

## 9. Parent Comms Agent

| | |
|---|---|
| Purpose | A short daily note to a parent: what the child learned today and how to watch the replay. |
| Inputs | Classes that ended today for the child's section, the child's language preference, WhatsApp consent. |
| Outputs | `parent_messages` rows (kind `daily_digest`, channel `whatsapp`, status **`held`**), one per child per day. Shown in the parent app message list. |
| Tools / RPCs | `agent_run('parent_digest')`; `parent_messages_list`; `parent_home`. |
| Human approval | Held messages are not sent. A sending step (and the choice to switch it on, `whatsapp_live`) does not exist yet; when it does, the principal should approve templates first. |
| Must never | Message a parent without a recorded `parent_whatsapp` consent (enforced in the SQL). Include marks, rank, behaviour or wellbeing information. Send in a language the parent has not chosen. |
| Today | A fixed sentence with the lesson titles. |
| Upgrade with keys | Translate/personalise with the fast model; send through the WhatsApp Business API from a new edge function, only for consented children. Neither is built. |

## 10. Plan-week Agent

| | |
|---|---|
| Purpose | Propose next week's lessons for each class and subject so the coordinator does not plan from scratch. |
| Inputs | Checked lessons for the grade and subject, which ones the section has already finished, the class's average skill score on each lesson's topic. |
| Outputs | `lesson_plans` rows (level `week`, status `proposed`) for next Monday to Friday, with up to 3 lessons per subject and the reason ("Next topic in sequence" or "Reinforce — class average 0.42"). Not created if a future weekly plan is already proposed or approved. |
| Tools / RPCs | `agent_run('plan_week', {section_id?})`; `plan_approve(plan, true/false)`. |
| Human approval | Coordinator, principal or admin approves or rejects. |
| Must never | Plan an unchecked lesson (only `checked` lessons are used). Overwrite an approved plan. |
| Today | SQL rules. Lessons are taken in title order, not syllabus order, so check the order before approving. |
| Upgrade with keys | Order by syllabus sequence and prerequisites; use the model to explain the reasons. Not built. |

---

## The nightly schedule

`agent_run(..., 'nightly')` runs, in this order: Class daily -> Wellbeing -> Parent digest -> (Sundays only) Coordinator weekly ->
Principal brief. Each step is logged in `agent_runs` with its trigger (`cron` or `manual`) and any error. A failure in one step does
not stop the other steps; it is recorded as `failed` with the message.

**Status today: nothing runs it.** The `pg_cron` extension is **not installed** on the project. Until you enable it, the principal or
coordinator has to press "Run" on the desk (that runs the same code with trigger `manual`).

### How to enable the nightly run (founder task; test on a copy first)

1. Supabase dashboard -> Database -> Extensions -> enable `pg_cron`.
2. In the SQL editor, run the schedule below. It calls the internal runner for every campus group that has the module switched on.
   The internal runner has no login check (a cron job has no user), so do not expose it; it is already blocked for normal logins.
3. Pick the time. The runner uses the database date (UTC). 17:30 UTC is 23:00 in India, which is still the same calendar day in both,
   so "today" means the school day just ended.

```sql
select cron.schedule(
  'classroom-nightly',
  '30 17 * * *',
  $$
  select classroom._agent_exec(o.org_id, null, 'nightly', '{}'::jsonb, 'cron')
  from (select distinct org_id from classroom.school_settings where enabled) o
  $$
);
```

4. Check the next morning: Principal desk should show a brief dated that day, and `agent_runs` should show `trigger = cron`,
   `status = ok`. To turn it off: `select cron.unschedule('classroom-nightly');`.

This snippet is a suggested starting point and has not been run against the live project. The weekly coordinator step runs on
Sundays by the database's UTC date.

## AI-written narratives, WhatsApp sending and textbook text (edge function `classroom-api`)

Everything below is optional. With no AI key the rule-based text is used and nothing changes.

**AI keys (Supabase secrets of the function):** `GEMINI_API_KEY` (or `GOOGLE_API_KEY`), `ANTHROPIC_API_KEY`, `SARVAM_API_KEY`.
Every call is written to the cost ledger (`record_usage`) and checked against the monthly cap (`usage_allowed`) first; when the
cap is reached the rule-based text is kept.

- **Grading** (`grade_submission`, `exam_submit`): with a key, open answers are read by the `grade` route and marked as provisional
  (`needsReview`); without a key the built-in marker is used.
- **Agent narratives** (`agent_narrate`, leaders only): runs the agent, then asks the model for a short written brief per report.
  Children's names are never sent, wellbeing and behaviour data are removed, and the text passes the child-safety check. The result is
  stored as an `agent_decisions` row (`kind = narrative`, `status = proposed`). It changes nothing until a leader approves it and
  `narrative_apply` copies it into the report. Parent digests are rewritten in place but stay `held` until a person sends them.

**WhatsApp outbox** (`outbox_send`, leaders only): sends `held` parent messages only when `school_settings.whatsapp_live` is true
AND a `parent_whatsapp` consent exists for that child. No consent -> the message is marked `skipped`. Not live -> it stays `held`.
Phone numbers come from the `outbox_recipient` RPC (service role only). Provider env vars (function secrets):
`WHATSAPP_PROVIDER` (`stub` default, or `meta`), `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`,
`WHATSAPP_API_VERSION` (default v21.0), `WHATSAPP_TEMPLATE_DIGEST` (approved template name; text message if empty).
The stub provider records the send without contacting anyone.

**Textbook text** (`textbook_ingest`, reviewers and leaders): `{org_id, node_id, source, chunks:[{page, content}|string], replace?}`
loads up to 200 chunks (4000 characters each) into `textbook_chunks`. Doubt and tutor answers that are already grounded in the lesson
get an extra `textbook` citation when a chunk covers at least 60% of the question words. Unflagged answers only; the lesson stays the
primary source.

Note: the live migration `classroom_009_outbox_recipient` (RPC `outbox_recipient`) is not yet mirrored in `supabase/migrations`.
