# OPS — checks, drills and open items (AutoEd Classroom)

Written 2026-12-04. Only things actually run are marked as passed. Re-run commands are given for each.

## 1. Tests and types
- `npx tsc --noEmit` clean; `npx vitest run`: 28 files, 569 tests pass (includes the new `safety.test.ts`, `i18n.test.ts`, `notes/tidy.test.ts`). No safety, i18n or tidy bugs were found by them.

## 2. ERP gradebook push (`classroom.erp_gradebook_push(p_exam)`)
Migrations: `classroom_011_erp_push` (function) and `classroom_013_erp_push_hardening` (both applied live).

What it does: copies `classroom.exam_sessions.final_marks` into `erp.assessment_results`, scaled to the ERP assessment's `max_marks`.
Safety properties (all exercised by `scripts/erp-push-check.sql`, which runs inside one transaction and always rolls back):
- **Admin/principal only.** A mentor is refused ("Only the principal or admin can send marks to the school ERP"). EXECUTE is revoked from `anon`/`public`.
- **Only released, human-approved results.** Exam must be `results_released` with `released_by` set (a person released it, added in 013). Only sessions with `final_marks`, `needs_verify = false` and status `graded`/`verified` are written; a session still needing a teacher check was not written.
- **Writes only to one matching assessment.** Needs exactly one open ERP assessment with the same section, subject, term and a name equal to the exam title; otherwise nothing is written and the reason is returned (`no_matching_assessment`, `ambiguous_assessment`). Locked/published assessments are refused.
- **Idempotent.** Second run: `pushed 0, unchanged 2`. Upsert on `(org_id, assessment_id, student_id)`.
- **Respects ERP codes.** A student whose ERP row carries a code (`ab`, `ex`, `ml`) is skipped, never overwritten (added in 013).
- **Access-logged.** Every push and every refusal writes a `classroom.access_log` row (`erp_gradebook_push` / `erp_gradebook_push_refused`).
- No marks-lock function exists in ERP, so "locked/published" is judged from `erp.assessments.status` only.

Test result (live DB, 2026-12-04, rolled back): mentor denied; unreleased exam -> `not_released`; first push 2 written (20/20 -> 25.00, 10/20 -> 12.50), 2 skipped (the `ab` student and the unverified one); second push 0 written / 2 unchanged; unverified student not written; locked assessment -> `assessment_locked`; 3 log rows. Afterwards: `erp.assessment_results` 0 rows, assessment still `open`, no exam or grants left behind.
Re-run: paste `scripts/erp-push-check.sql` into the Supabase SQL editor; it ends with an intentional `ROLLBACK_REPORT {...}` error that carries the findings.
Not tested: a real principal login through the app UI (the check impersonates via JWT claims inside the transaction); a push with the real demo exam (the live project has no exams yet).

## 3. Load test (`scripts/load-test.mjs`)
120 simulated student devices (separate Supabase clients), one "board" client broadcasting a cursor every 2 s, each student sending a hand/lost signal and one read RPC every 3 to 5 s, for 30 s.
**Honest scope:** no demo login password is available in this environment, so the run was in **ANON mode**: a public throw-away broadcast channel plus the anon-callable `has_role` RPC. This measures websocket/broadcast/PostgREST capacity but **not** the private `cls:<section>` channel authorisation or authenticated RPCs. For that, run with `LT_EMAIL`, `LT_PASSWORD`, `LT_SECTION`.
Results (2 runs of 120 students, 30 s): 120/120 subscribed in about 2.5 s, 0 subscribe failures; about 840 RPC round trips, 0 errors, p50 about 305 ms, p95 about 355 ms (max about 0.9 s; includes the long path from this sandbox); cursor delivery latency p50 about 36-39 ms, p95 about 40-43 ms.
**Finding:** at this chatter level (about 30 student signals per second, far more than a real class) the board's cursor broadcast was delivered to only about 50 percent (480 and 840 of 1694 expected) because several board `send()`s returned `error`. A 20-student run delivered 100 percent. Real classes send far fewer signals and the board repeats its cursor every ~2 s, so this should self-heal, but it is not proven under real load. Needs a repeat in authenticated mode with a realistic mix before a 120-student claim.

## 4. Offline drill (`scripts/offline-drill.mjs`, Playwright)
Run: `npm run build && npm run preview` (port 4173), then `NODE_PATH=/opt/node-tools/node_modules node scripts/offline-drill.mjs`.
Results today: **PASS** app shell reloads with the network off (service worker). **SKIPPED** (no credentials available): worksheet written offline, draft kept across reload, submit refused offline then submitted after reconnect; mentor board mid-lesson offline, queue and flush. These are implemented in the script and run when `DRILL_STUDENT_*` and `DRILL_MENTOR_*` + `DRILL_CLASSROOM` are set. They have not been observed passing.
Code finding (from reading, not from a run): a worksheet submit goes through the `classroom-api` edge function and is **not queued offline**; the student's answers are kept in `localStorage` (`classroom.ws.<id>`) and must be submitted again once online. Only class-session calls (mentor/board) use the offline outbox. The edge function is also not deployed (STATUS item 1), so even the online submit cannot be confirmed yet.

## 5. Syllabus chapter names (`supabase/seed/syllabus.json`)
Checked from memory of the NCERT tables of contents; I could not open ncert.nic.in from here, so nothing below is verified against a book.
- **The file declares `syllabus_year` 2026-27, not 2023-24.** Classes 6-8 use the new NCERT books (Ganita Prakash / Curiosity), which did **not** exist in 2023-24 (old Class 6-8 books were in use). If the school truly follows 2023-24, Classes 6-8 are wrong in full.
- Classes 9 and 10 (Maths, Science) match the rationalised 2023-24 NCERT lists as I recall them (Class 9 Maths 12, Class 9 Science 12, Class 10 Maths 14, Class 10 Science 13 chapters). Class 9 and 10 are likely to move to new books in 2026-27, so check which edition the school buys.
Uncertain entries to confirm against the physical textbook:
- Class 6 Maths: order and titles of all 10; Class 6 Science: "Mindful Eating: A Path to a Healthy Body", "Nature's Treasures", "Beyond Earth" (wording).
- Class 7 Maths: Part 1/Part 2 split and order of the 15; "Finding Common Ground", "Another Peek Beyond the Point".
- Class 7 Science: all 12 titles and order (e.g. "Heat Transfer in Nature", "Earth, Moon, and the Sun").
- Class 8 Maths: Part 1/Part 2 split and order of the 14; hyphens in "Proportional Reasoning-1/-2". Class 8 Science: all 13 titles (long subtitle wording, e.g. "How Nature Works in Harmony", "Our Home: Earth, a Unique Life Sustaining Planet").
- Class 9 Science: "Improvement in Food Resources" is the last chapter in 2023-24; Class 10 Science "Light - Reflection and Refraction" dash style and "Heredity" (older books: "Heredity and Evolution").
- The file has no chapter numbers, so ordering cannot be checked against the book numbering.
