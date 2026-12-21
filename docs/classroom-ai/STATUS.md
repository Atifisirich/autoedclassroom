# STATUS — AutoEd Classroom

Last updated 2026-12-04. "Works" means exercised against the live Supabase project `autoed-crm-mumbai` or in unit tests (28 files, 570 tests pass; type-check and production build clean).

## Working
- Database: `classroom` schema, RLS everywhere, role-gated RPCs, access log; migrations 001–015 applied live (the repo has two files each numbered 010 and 013 because parallel agents added them; apply order is by timestamp).
- Board engine + synced narration, lesson studio with human review gate, live classroom (mentor kiosk, phone remote, student mirror), student app, tutor (cite-or-flag, now also textbook citations when text is loaded), worksheets/grading, exams + review/release, report cards, rule-based agent hierarchy, consent, cost dashboard, parent view/export/delete, inspection export.
- Pricing/plan, languages and WhatsApp switch now save; daily alert is a whole-campus figure.
- Settings → Classrooms screen to create/edit classrooms.
- Wellbeing queue is counsellor-only; principal/admin see anonymised counts.
- Nightly agents scheduled with pg_cron at 23:00 IST (job `classroom-nightly`).
- Principal brief carries attendance from core/ERP data (shows "not marked yet" when absent).
- Edge function `classroom-api` deployed (v2). Student-role smoke tests passed. LLM grading, AI-written report drafts (human-approved), WhatsApp sender (stub/Meta, only when `whatsapp_live` and consent), `textbook_ingest`.
- Camera attendance / row-attention / per-student attention in the mentor kiosk: on-device, consent-gated, off by default, only counts stored (`camera_report` RPC). Not tried on a real camera.
- Photoreal avatar: provider interface + fallback to the 3D avatar (no real provider registered).
- E-note taker at `/enote` (offline-first handwriting, kiosk lock) and Capacitor Android project (see PACKAGING.md).
- ERP gradebook push `erp_gradebook_push` (released exams only, idempotent, access-logged; rollback-tested).
- Worksheets handed in while offline are kept and submitted automatically when the internet returns.

## Not done / needs you
1. **No AI vendor keys set** (Gemini/Anthropic/Sarvam) and no WhatsApp credentials. Everything runs on built-in rule-based/stub paths until keys are added as function secrets.
2. Staff-only edge paths (agent_narrate, outbox_send, textbook_ingest) and the LLM-key paths are deployed but untested live (no key, no leader login in the test).
3. Load test (authenticated) and most of the offline drill have not run; anonymous load test: 120 students connected, p95 RPC ≈355 ms, but cursor broadcasts reached only ~50% under heavy chatter (20-student run: 100%).
4. No installable Android build (needs Android Studio, see PACKAGING.md); Tauri desktop not created; nothing tested on real tablets/e-ink.
5. Photoreal avatar has no real provider; camera features untested on hardware; no screen shows stored camera readings yet.
6. Fees panel on the principal desk not connected (hidden).
7. Syllabus: CBSE Maths & Science 6–10 only, not checked against books (see OPS.md; classes 6–8 follow the new NCERT books). Have teachers verify before use.
8. Handwriting-to-text/voice notes in /enote not built; handwriting OCR only in tutor photo flow.
9. Demo has 6×20 students (not 3×40); command-tour demo lesson is a draft.
10. Mumbai-region claim in inspection text must be confirmed in the Supabase dashboard.
11. Edge function was deployed by pasting the built bundle; redeploy with the Supabase CLI for a clean copy.

## Update — AI teacher live (Gemini)
- `classroom-api` is deployed as a small loader that imports the pinned bundle `DEPLOY_index.ts` (commit 793f018) from GitHub. To ship a new version: commit a new bundle, then redeploy the loader pointing at the new commit hash.
- `GEMINI_API_KEY` is set. Live test: `ai_ping` OK; `generate_lesson` returns provider `gemini`, ~40 s, ~₹2 per lesson, ~10 min / 14 segments, checks pass. Each call writes a row in `classroom.ai_usage_ledger`.
- Still open: lessons are ~10 min (target 20–30; plan is two parallel calls); no Sarvam/Anthropic/WhatsApp keys; Android APK not built; syllabus needs teacher verification; delete temp function `ai-diag-tmp`; rotate the Gemini key.

## Update — Teaching Engine v2 built (21 Dec 2026)
Built against `MASTER_PLAN.md`: layout engine + board critic + teacher pen; teacher brain (blueprints, adaptive beats, answer-and-draw); live runtime (BeatRunner, offline pack, Sarvam-ready voice, personal student cards, facilitator remote); Teacher IDs + timetable; child profile; homework, feedback cards, practice loop; coordinator plan/coverage/exam wizard; secure exam (native Android lock code, session state machine, proctoring, invigilator board); Blueprint Studio. Migrations 016–026 applied. 1022 tests pass; type-check and build clean. Edge function v7 and the web app are deployed.

**Not verified live:**
- Gemini prepaid credits ran out on 21 Dec, so `blueprint_generate`, `next_beat` and `answer_and_draw` have NOT run against a real model. First step after topping up: generate a Class 7 Maths blueprint (see ad-hoc test in the builder report) and play it on the board.
- Android exam lock has never been compiled or run on a device.
- No Sarvam key: voice falls back to the device voice.
- Nothing calls `homework_generate` automatically at the end of a period yet; lesson pause/swap is stored but not enforced by the board.
