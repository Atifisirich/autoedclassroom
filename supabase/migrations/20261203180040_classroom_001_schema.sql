-- AutoEd Classroom: schema + tables. Additive only. No FKs into core/os/erp (soft references) so existing
-- AutoEd behaviour (deletes, imports) is unaffected. Every table has RLS on; student data is reachable only
-- through security-definer RPCs (classroom_003+) that check role and write classroom.access_log.
create schema if not exists classroom;
revoke all on schema classroom from public, anon;
grant usage on schema classroom to authenticated, service_role;
alter default privileges in schema classroom grant all on tables to service_role;
alter default privileges in schema classroom grant all on sequences to service_role;
alter default privileges in schema classroom revoke execute on functions from public;
alter default privileges in schema classroom grant execute on functions to authenticated, service_role;

-- ───────────── access ─────────────
create table classroom.role_grants (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, branch_id uuid,
  user_id uuid not null,
  role text not null check (role in ('admin','principal','coordinator','reviewer','mentor','counsellor','student','parent')),
  section_id uuid, student_id uuid,
  granted_by uuid, created_at timestamptz not null default now(), revoked_at timestamptz,
  check (role not in ('student','parent') or student_id is not null)
);
create index on classroom.role_grants (user_id) where revoked_at is null;
create index on classroom.role_grants (org_id, role);

create table classroom.school_settings (
  org_id uuid not null, branch_id uuid not null,
  enabled boolean not null default false,
  plan text not null default 'classroom' check (plan in ('co_teacher','classroom')),
  price_per_student_paise integer not null default 29900,
  camera_mode text not null default 'off' check (camera_mode in ('off','attendance_exams','row_attention','student_attention')),
  languages text[] not null default '{en,hi,te}',
  teach_language text not null default 'en',
  lost_threshold numeric not null default 0.25,
  monthly_ai_limit_inr numeric not null default 7500,
  daily_ai_alert_inr numeric not null default 350,
  photoreal_avatar boolean not null default false,
  home_tutor boolean not null default true,
  whatsapp_live boolean not null default false,
  providers jsonb not null default '{"llm":"auto","tts":"browser","stt":"browser","ocr":"auto","avatar":"local3d"}',
  avatar jsonb not null default '{"name":"Asha","voice":"en-IN","skin":"#f1c9a5","accent":"#2f6fed"}',
  staff_rank_lists boolean not null default false,
  updated_by uuid, updated_at timestamptz not null default now(),
  primary key (org_id, branch_id)
);

create table classroom.classrooms (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, branch_id uuid not null, section_id uuid not null unique,
  label text not null, grade int not null, board text not null default 'CBSE',
  room_label text, device_code text unique, seating jsonb not null default '[]',
  active boolean not null default true, created_at timestamptz not null default now()
);

create table classroom.student_prefs (
  org_id uuid not null, student_id uuid primary key,
  house text, language text not null default 'en',
  dyslexia_font boolean not null default false, read_aloud boolean not null default false,
  slow_pace boolean not null default false, extra_time_pct int not null default 0,
  simplified_worksheets boolean not null default false, updated_at timestamptz not null default now()
);

-- ───────────── content ─────────────
create table classroom.syllabus_nodes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid, board text not null, grade int not null, subject text not null,
  kind text not null check (kind in ('chapter','topic','skill')),
  parent_id uuid references classroom.syllabus_nodes(id) on delete cascade,
  seq int not null default 0, name text not null, code text,
  prerequisites uuid[] not null default '{}', est_periods int not null default 1,
  syllabus_year text not null default '2026-27', os_topic_id uuid,
  created_at timestamptz not null default now()
);
create index on classroom.syllabus_nodes (board, grade, subject, kind, seq);
create index on classroom.syllabus_nodes (parent_id);
create unique index on classroom.syllabus_nodes (coalesce(org_id,'00000000-0000-0000-0000-000000000000'::uuid), board, grade, subject, kind, coalesce(parent_id,'00000000-0000-0000-0000-000000000000'::uuid), name);

create table classroom.textbook_chunks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid, node_id uuid references classroom.syllabus_nodes(id) on delete cascade,
  source text not null, page text, content text not null,
  tsv tsvector generated always as (to_tsvector('english', content)) stored,
  embedding vector(768), created_at timestamptz not null default now()
);
create index on classroom.textbook_chunks using gin (tsv);
create index on classroom.textbook_chunks (node_id);

create table classroom.lesson_plans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, branch_id uuid not null, section_id uuid not null, subject text not null,
  level text not null check (level in ('annual','term','week')),
  period_start date not null, period_end date,
  items jsonb not null default '[]',
  status text not null default 'draft' check (status in ('draft','proposed','approved','rejected')),
  proposed_by text not null default 'class_teacher_agent', approved_by uuid, approved_at timestamptz,
  created_at timestamptz not null default now()
);
create index on classroom.lesson_plans (section_id, subject, level, period_start);

create table classroom.lesson_scripts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid, node_id uuid references classroom.syllabus_nodes(id) on delete set null,
  board text not null default 'CBSE', grade int not null, subject text not null,
  title text not null, language text not null default 'en',
  version int not null default 1,
  status text not null default 'draft' check (status in ('draft','in_review','checked','retired')),
  script jsonb not null, checks jsonb not null default '{}', audio_refs jsonb not null default '{}',
  generated_by text not null default 'human', review_notes text,
  checked_by uuid, checked_at timestamptz, created_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on classroom.lesson_scripts (grade, subject, status);
create index on classroom.lesson_scripts (node_id);

create table classroom.lesson_flags (
  id uuid primary key default gen_random_uuid(), org_id uuid not null,
  script_id uuid references classroom.lesson_scripts(id) on delete cascade, session_id uuid, segment_id text,
  note text not null, flagged_by uuid, status text not null default 'open' check (status in ('open','resolved','dismissed')),
  resolved_by uuid, resolved_at timestamptz, created_at timestamptz not null default now()
);

create table classroom.question_bank (
  id uuid primary key default gen_random_uuid(), org_id uuid,
  node_id uuid references classroom.syllabus_nodes(id) on delete set null,
  grade int, subject text, qtype text not null, question jsonb not null,
  difficulty text not null default 'core', source text not null default 'generated',
  attempts int not null default 0, fails int not null default 0,
  qkey text, created_at timestamptz not null default now()
);
create unique index on classroom.question_bank (coalesce(org_id,'00000000-0000-0000-0000-000000000000'::uuid), qkey) where qkey is not null;

-- ───────────── live class ─────────────
create table classroom.class_sessions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, branch_id uuid not null, classroom_id uuid not null references classroom.classrooms(id),
  section_id uuid not null, script_id uuid references classroom.lesson_scripts(id),
  mode text not null default 'full_teach' check (mode in ('full_teach','co_teach','practice','revision','substitution','lab')),
  status text not null default 'live' check (status in ('scheduled','live','paused','ended')),
  mentor_user_id uuid not null, subject text, period_seq int, date date not null default current_date,
  started_at timestamptz not null default now(), ended_at timestamptz,
  cursor jsonb not null default '{"seg":0,"pace":1,"lang":"en"}', summary jsonb not null default '{}'
);
create index on classroom.class_sessions (section_id, date);
create index on classroom.class_sessions (org_id, status);

create table classroom.session_events (
  id bigint generated always as identity primary key, org_id uuid not null,
  session_id uuid not null references classroom.class_sessions(id) on delete cascade,
  at timestamptz not null default now(), actor text not null check (actor in ('agent','mentor','student','system')),
  user_id uuid, kind text not null, payload jsonb not null default '{}'
);
create index on classroom.session_events (session_id, id);

create table classroom.polls (
  id uuid primary key default gen_random_uuid(), org_id uuid not null,
  session_id uuid not null references classroom.class_sessions(id) on delete cascade,
  kind text not null default 'check' check (kind in ('prior','check','exit','poll','you_try')),
  question jsonb not null, answer_key text, node_id uuid, qref text,
  opened_at timestamptz not null default now(), closed_at timestamptz
);
create index on classroom.polls (session_id);
create table classroom.poll_responses (
  id uuid primary key default gen_random_uuid(), org_id uuid not null,
  poll_id uuid not null references classroom.polls(id) on delete cascade,
  student_id uuid not null, answer text not null, correct boolean, ms int,
  simulated boolean not null default false, at timestamptz not null default now(),
  unique (poll_id, student_id)
);
create table classroom.lost_signals (
  id bigint generated always as identity primary key, org_id uuid not null,
  session_id uuid not null references classroom.class_sessions(id) on delete cascade,
  student_id uuid not null, segment_id text, at timestamptz not null default now()
);
create index on classroom.lost_signals (session_id, at);
create table classroom.hand_raises (
  id uuid primary key default gen_random_uuid(), org_id uuid not null,
  session_id uuid not null references classroom.class_sessions(id) on delete cascade,
  student_id uuid not null, status text not null default 'up' check (status in ('up','answered','down')),
  at timestamptz not null default now(), unique (session_id, student_id)
);
create table classroom.cold_calls (
  id bigint generated always as identity primary key, org_id uuid not null,
  session_id uuid not null references classroom.class_sessions(id) on delete cascade,
  student_id uuid not null, at timestamptz not null default now()
);

create table classroom.doubt_threads (
  id uuid primary key default gen_random_uuid(), org_id uuid not null,
  student_id uuid, session_id uuid, context text not null check (context in ('class','tutor')),
  subject text, node_id uuid, script_id uuid, title text, tries int not null default 0,
  created_at timestamptz not null default now()
);
create index on classroom.doubt_threads (student_id, created_at desc);
create table classroom.doubt_messages (
  id bigint generated always as identity primary key, org_id uuid not null,
  thread_id uuid not null references classroom.doubt_threads(id) on delete cascade,
  role text not null check (role in ('student','mentor','agent')),
  content text not null, board_commands jsonb, citations jsonb not null default '[]',
  confidence numeric, flagged boolean not null default false, safety jsonb,
  provider text, created_at timestamptz not null default now()
);
create index on classroom.doubt_messages (thread_id, id);

-- ───────────── worksheets, mastery, notes ─────────────
create table classroom.worksheets (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, section_id uuid,
  script_id uuid, session_id uuid, node_id uuid, subject text, title text not null,
  level text not null check (level in ('support','core','stretch')),
  questions jsonb not null, source text not null default 'class_teacher_agent',
  due_on date, created_at timestamptz not null default now()
);
create table classroom.worksheet_assignments (
  id uuid primary key default gen_random_uuid(), org_id uuid not null,
  worksheet_id uuid not null references classroom.worksheets(id) on delete cascade,
  student_id uuid not null, status text not null default 'assigned' check (status in ('assigned','submitted','graded','verified')),
  assigned_at timestamptz not null default now(), unique (worksheet_id, student_id)
);
create index on classroom.worksheet_assignments (student_id, status);
create table classroom.submissions (
  id uuid primary key default gen_random_uuid(), org_id uuid not null,
  assignment_id uuid not null references classroom.worksheet_assignments(id) on delete cascade,
  student_id uuid not null, attempt int not null default 1,
  answers jsonb not null default '{}', pages jsonb not null default '[]', ocr jsonb,
  ai_marks numeric, max_marks numeric, rubric_result jsonb, feedback jsonb, fixit jsonb not null default '{}',
  needs_review boolean not null default false, teacher_verified boolean not null default false,
  verified_by uuid, final_marks numeric, grader text,
  submitted_at timestamptz not null default now(), graded_at timestamptz
);
create index on classroom.submissions (assignment_id);
create index on classroom.submissions (student_id, submitted_at desc);

create table classroom.gradebook_entries (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, section_id uuid,
  student_id uuid not null, subject text, source text not null check (source in ('worksheet','exam','exit_ticket')),
  ref_id uuid, title text, marks numeric, max_marks numeric, date date not null default current_date,
  erp_assessment_id uuid, created_at timestamptz not null default now()
);
create index on classroom.gradebook_entries (student_id, date);

create table classroom.skill_mastery (
  org_id uuid not null, student_id uuid not null, node_id uuid not null,
  score numeric not null default 0.5, attempts int not null default 0, correct int not null default 0,
  evidence jsonb not null default '[]', updated_at timestamptz not null default now(),
  primary key (student_id, node_id)
);
create table classroom.error_patterns (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, student_id uuid not null,
  subject text, pattern text not null, count int not null default 1, examples jsonb not null default '[]',
  last_seen timestamptz not null default now(), unique (student_id, pattern)
);
create table classroom.practice_goals (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, student_id uuid not null,
  week_start date not null, title text not null, node_ids uuid[] not null default '{}',
  target int not null default 5, done int not null default 0,
  status text not null default 'active' check (status in ('active','done','expired')),
  created_at timestamptz not null default now()
);
create table classroom.student_stats (
  org_id uuid not null, student_id uuid primary key, streak_days int not null default 0,
  last_active date, badges jsonb not null default '[]', points int not null default 0
);
create table classroom.house_points (
  id bigint generated always as identity primary key, org_id uuid not null, house text not null,
  student_id uuid, points int not null, reason text, at timestamptz not null default now()
);
create table classroom.notes (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, student_id uuid not null,
  subject text, node_id uuid, session_id uuid,
  kind text not null check (kind in ('auto','hand','typed','voice','tidy')),
  title text not null, content jsonb not null default '{}', text_index text not null default '',
  teacher_remark text, stamped_by uuid, stamped_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on classroom.notes (student_id, updated_at desc);
create table classroom.revision_plans (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, student_id uuid not null,
  exam_id uuid, title text not null, items jsonb not null default '[]', created_at timestamptz not null default now()
);
create table classroom.peer_pairs (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, section_id uuid not null,
  node_id uuid, strong_student_id uuid not null, weak_student_id uuid not null, task text,
  status text not null default 'proposed', created_at timestamptz not null default now()
);

-- ───────────── exams ─────────────
create table classroom.exams (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, branch_id uuid not null,
  section_id uuid not null, subject text not null, title text not null, term text,
  questions jsonb not null, duration_min int not null default 40,
  starts_at timestamptz, ends_at timestamptz,
  settings jsonb not null default '{"shuffle_questions":true,"shuffle_options":true,"camera_snapshots":false,"max_tab_switches":3}',
  status text not null default 'draft' check (status in ('draft','scheduled','live','closed','results_released')),
  os_question_paper_id uuid, created_by uuid, released_by uuid, released_at timestamptz,
  created_at timestamptz not null default now()
);
create table classroom.exam_sessions (
  id uuid primary key default gen_random_uuid(), org_id uuid not null,
  exam_id uuid not null references classroom.exams(id) on delete cascade, student_id uuid not null,
  seed int not null, seat text, started_at timestamptz not null default now(), deadline timestamptz not null,
  submitted_at timestamptz, auto_submitted boolean not null default false,
  answers jsonb not null default '{}', proctor_events jsonb not null default '[]',
  ai_marks jsonb, teacher_marks jsonb not null default '{}', needs_verify boolean not null default false,
  verified_by uuid, verified_at timestamptz, final_marks numeric, max_marks numeric,
  status text not null default 'in_progress' check (status in ('in_progress','submitted','graded','verified')),
  unique (exam_id, student_id)
);
create table classroom.report_card_drafts (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, student_id uuid not null,
  section_id uuid, term text not null, marks jsonb not null default '[]',
  ai_remark text, mentor_remark text, principal_remark text,
  status text not null default 'draft' check (status in ('draft','mentor_edited','principal_signed')),
  edited_by uuid, signed_by uuid, signed_at timestamptz, created_at timestamptz not null default now(),
  unique (student_id, term)
);

-- ───────────── agents ─────────────
create table classroom.agent_runs (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, branch_id uuid,
  agent text not null, trigger text not null default 'schedule', scope jsonb not null default '{}',
  status text not null default 'running' check (status in ('running','ok','failed','skipped')),
  steps jsonb not null default '[]', output jsonb, error text, cost_inr numeric not null default 0,
  started_at timestamptz not null default now(), finished_at timestamptz
);
create index on classroom.agent_runs (org_id, agent, started_at desc);
create table classroom.agent_reports (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, branch_id uuid,
  from_agent text not null, to_agent text not null, section_id uuid,
  kind text not null check (kind in ('daily','weekly','brief','group')),
  period_start date not null, period_end date not null,
  content jsonb not null, narrative text, run_id uuid, created_at timestamptz not null default now()
);
create index on classroom.agent_reports (org_id, to_agent, period_start desc);
create unique index on classroom.agent_reports (org_id, coalesce(branch_id,'00000000-0000-0000-0000-000000000000'::uuid), from_agent, kind, coalesce(section_id,'00000000-0000-0000-0000-000000000000'::uuid), period_start);
create table classroom.agent_decisions (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, branch_id uuid,
  agent text not null, kind text not null, title text not null, detail text, payload jsonb not null default '{}',
  needs_role text not null default 'coordinator',
  status text not null default 'proposed' check (status in ('proposed','approved','rejected','done')),
  decided_by uuid, decided_at timestamptz, decision_note text, dedupe_key text,
  created_at timestamptz not null default now()
);
create unique index on classroom.agent_decisions (org_id, dedupe_key) where dedupe_key is not null;
create table classroom.wellbeing_flags (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, student_id uuid not null,
  reason text not null, signals jsonb not null default '{}',
  status text not null default 'open' check (status in ('open','acknowledged','closed')),
  handled_by uuid, notes text, dedupe_key text, created_at timestamptz not null default now()
);
create unique index on classroom.wellbeing_flags (org_id, dedupe_key) where dedupe_key is not null;
create table classroom.behaviour_logs (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, student_id uuid not null,
  section_id uuid, session_id uuid, category text not null default 'note', note text,
  logged_by uuid, at timestamptz not null default now()
);
create table classroom.mood_checkins (
  id bigint generated always as identity primary key, org_id uuid not null, student_id uuid not null,
  mood int not null check (mood between 1 and 5), at timestamptz not null default now()
);
create table classroom.parent_messages (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, student_id uuid, guardian_id uuid,
  to_role text not null default 'parent', to_user_id uuid,
  kind text not null, language text not null default 'en', body text not null, data jsonb not null default '{}',
  channel text not null default 'whatsapp',
  status text not null default 'queued' check (status in ('queued','sent','failed','held','skipped')),
  dedupe_key text, core_outbox_id uuid, created_at timestamptz not null default now(), sent_at timestamptz
);
create unique index on classroom.parent_messages (org_id, dedupe_key) where dedupe_key is not null;
create table classroom.mentor_training (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, user_id uuid not null,
  script_id uuid references classroom.lesson_scripts(id) on delete cascade,
  status text not null default 'watching' check (status in ('watching','practised','passed')),
  quiz_score numeric, self_notes text, feedback text, updated_at timestamptz not null default now(),
  unique (user_id, script_id)
);

-- ───────────── compliance, cost, billing ─────────────
create table classroom.consent_records (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, student_id uuid not null, guardian_id uuid,
  purpose text not null check (purpose in ('classroom_ai','camera_attendance','camera_row_attention','camera_student_attention','exam_camera','home_tutor','parent_whatsapp')),
  granted boolean not null, wording_version text not null default 'v1', source text not null default 'paper_form',
  recorded_by uuid, granted_at timestamptz not null default now(), withdrawn_at timestamptz
);
create index on classroom.consent_records (student_id, purpose, granted_at desc);
create table classroom.access_log (
  id bigint generated always as identity primary key, org_id uuid, user_id uuid, role text,
  action text not null, entity text, entity_id uuid, student_id uuid, detail jsonb, at timestamptz not null default now()
);
create index on classroom.access_log (org_id, at desc);
create index on classroom.access_log (student_id, at desc);
create table classroom.data_requests (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, student_id uuid not null,
  requested_by uuid, kind text not null check (kind in ('export','delete')),
  status text not null default 'open' check (status in ('open','approved','done','rejected')),
  handled_by uuid, result jsonb, created_at timestamptz not null default now(), completed_at timestamptz
);
create table classroom.ai_usage_ledger (
  id bigint generated always as identity primary key, org_id uuid not null, branch_id uuid,
  classroom_id uuid, section_id uuid, student_id uuid, feature text not null,
  provider text not null, model text, input_tokens int not null default 0, output_tokens int not null default 0,
  chars int not null default 0, seconds numeric not null default 0, cost_inr numeric not null default 0,
  cached boolean not null default false, meta jsonb, at timestamptz not null default now()
);
create index on classroom.ai_usage_ledger (org_id, at desc);
create table classroom.ai_cache (
  key text primary key, kind text not null, value jsonb not null, hits int not null default 0,
  created_at timestamptz not null default now()
);
create table classroom.addon_subscriptions (
  id uuid primary key default gen_random_uuid(), org_id uuid not null,
  kind text not null check (kind in ('home_tutor','photoreal_avatar','olympiad_track')),
  student_id uuid, classroom_id uuid, price_paise int not null,
  status text not null default 'active' check (status in ('active','cancelled')),
  started_on date not null default current_date, ended_on date, created_by uuid
);
create table classroom.meter_events (
  id bigint generated always as identity primary key, org_id uuid not null, kind text not null,
  qty numeric not null, ref uuid, at timestamptz not null default now()
);

-- RLS on everything; policies come with the API migration.
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'classroom' loop
    execute format('alter table classroom.%I enable row level security', t.tablename);
  end loop;
end $$;;
