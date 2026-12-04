# STATUS — AutoEd Classroom

Last updated 2026-12-04. Everything below is honest: "works" means exercised against the live Supabase project `autoed-crm-mumbai` or in tests.

## Working and verified
- Database: `classroom` schema, RLS on all tables, role-gated security-definer RPCs, access log, migrations 001–008 (live project has all applied).
- Board engine + synced narration, lesson studio with human review gate (only checked lessons can be taught), live classroom (mentor kiosk, phone remote, student mirror over realtime), student app, personal tutor (cite-or-flag), worksheets/grading, exams + review/release, report cards, agent hierarchy (rule-based), consent, cost dashboard, parent view/export/delete requests, inspection export.
- 464 unit tests pass; production build passes; browser crawl of every route per role: no errors.
- Demo school seeded (Demo International School, 6 sections, 120 students, 6 checked lessons, CBSE Maths & Science 6–10 syllabus).

## Not done / known gaps
1. **Edge function `classroom-api` is NOT deployed** (bundle builds; needs `supabase functions deploy classroom-api` with the CLI). Until then AI features (lesson generation, LLM grading, tutor LLM) use the built-in deterministic providers or are unavailable.
2. **No LLM/TTS vendor keys configured** (GEMINI/ANTHROPIC/SARVAM). Agent reports and grading are SQL/local rules, not LLM-written.
3. **Pricing not saved:** `settings_update` ignores `price_per_student_paise`, `languages`, `whatsapp_live`; billing uses the stored default ₹299 even for Co-Teacher (₹149). Fix needed in migration 002 function.
4. **No nightly schedule:** `pg_cron` not installed; call `agent_run('nightly')` manually or enable pg_cron (snippet in AGENTS.md).
5. **WhatsApp** parent digests are created as `held`; nothing sends them.
6. **Camera features** other than exam snapshots (attendance, attention modes) are settings/consent only. Photoreal avatar is a setting/add-on only; avatar is 3D.
7. **Principal desk** attendance / staff-absent / fees panels show dashes (no source data).
8. Textbook-page citations: `textbook_chunks` unused; citations point to lesson segments.
9. No UI to create `classroom.classrooms` rows (manual SQL; see ADMIN_GUIDE §11).
10. Wellbeing queue is also visible to principal/admin (spec: counsellor only) — decide policy.
11. Native packaging (Capacitor/Tauri), e-note-taker Android build, ERP gradebook push, load tests and offline drills: not done.
12. Syllabus chapter lists must be verified against the school's textbooks.
13. Demo has 6×20 students rather than 3×40; command-tour demo lesson is a draft; handwriting OCR only in tutor photo flow.
14. Mumbai-region claim in the inspection text should be confirmed in the Supabase dashboard.

See PLAN.md "Remaining" for the full spec-vs-code list.
