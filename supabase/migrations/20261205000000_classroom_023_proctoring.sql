-- classroom_023: secure exam signals. Proctor events (batched, server-timed), live invigilator state, pause / extra time,
-- exam policy (server time, secure-lock setting, face-check policy). Signals are review flags for a human, never a punishment.

alter table classroom.school_settings
  add column if not exists exam_secure_required boolean not null default true,   -- false = web "practice mode" exams allowed
  add column if not exists exam_exit_salt text,
  add column if not exists exam_exit_hash text;                                  -- sha256(salt || staff exit code), hex

alter table classroom.exam_sessions
  add column if not exists last_seen_at timestamptz,
  add column if not exists live_state jsonb not null default '{}',               -- {locked, face, battery, answered, practice}
  add column if not exists paused_at timestamptz,
  add column if not exists paused_remaining_ms bigint,
  add column if not exists extra_minutes int not null default 0;

create table if not exists classroom.proctor_events (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  exam_id uuid not null,
  exam_session_id uuid not null references classroom.exam_sessions(id) on delete cascade,
  student_id uuid not null,
  kind text not null check (kind in (
    'app_background','focus_lost','copy_paste_attempt','face_absent','multiple_faces','network_drop','time_anomaly','rapid_answers','devtools',
    'fullscreen_exit','screenshot_attempt','overlay','unpinned','lock_failed','lock_released','identity_pass','identity_fail',
    'resume','paused','resumed','extra_time','practice_mode')),
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create index if not exists proctor_events_session_idx on classroom.proctor_events (exam_session_id, at);
create index if not exists proctor_events_exam_kind_idx on classroom.proctor_events (exam_id, kind);
alter table classroom.proctor_events enable row level security;
drop policy if exists sel on classroom.proctor_events;
create policy sel on classroom.proctor_events for select to authenticated using (classroom.is_staff(org_id));

-- Server clock, so the exam timer never depends on the tablet's date.
create or replace function classroom.server_time() returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('server_now_ms', floor(extract(epoch from clock_timestamp())*1000)::bigint) $$;
revoke all on function classroom.server_time() from public, anon;
grant execute on function classroom.server_time() to authenticated;

-- What this student's exam must do on this device. The exit code is only ever sent as a salted hash.
create or replace function classroom.exam_policy(p_exam uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare e classroom.exams; v_student uuid; ss classroom.school_settings; v_consent boolean; v_face text;
begin
  select * into e from classroom.exams where id = p_exam;
  perform classroom.need(e.id is not null, 'Exam not found');
  v_student := classroom.me_student(e.section_id);
  perform classroom.need(v_student is not null, 'This exam is not for you');
  select * into ss from classroom.school_settings where org_id = e.org_id and branch_id = e.branch_id;
  v_consent := exists(select 1 from classroom.consent_records c where c.student_id = v_student and c.purpose = 'exam_camera' and c.granted and c.withdrawn_at is null)
    and coalesce(ss.camera_mode,'off') <> 'off';
  v_face := case when v_consent then coalesce(nullif(e.settings->>'face_check',''),'flag') else 'off' end;
  if v_face not in ('off','flag','required') then v_face := 'flag'; end if;
  return jsonb_build_object(
    'server_now_ms', floor(extract(epoch from clock_timestamp())*1000)::bigint,
    'secure_required', coalesce(ss.exam_secure_required, true),
    'exit_salt', ss.exam_exit_salt, 'exit_hash', ss.exam_exit_hash,
    'camera_consent', v_consent, 'face_check', v_face,
    'snapshot', coalesce((e.settings->>'camera_snapshots')::boolean,false) and v_consent,
    'min_battery_pct', coalesce((e.settings->>'min_battery_pct')::int, 30));
end $$;
revoke all on function classroom.exam_policy(uuid) from public, anon;
grant execute on function classroom.exam_policy(uuid) to authenticated;

-- Principal / admin sets whether web practice mode is allowed and the staff exit code (stored salted+hashed).
create or replace function classroom.exam_security_set(p_org uuid, p_branch uuid, p_secure_required boolean, p_exit_code text default null) returns void
language plpgsql security definer set search_path='' as $$
declare v_salt text;
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal'), 'Only the principal or an admin can change exam security');
  insert into classroom.school_settings(org_id, branch_id) values (p_org, p_branch) on conflict do nothing;
  update classroom.school_settings set exam_secure_required = coalesce(p_secure_required, exam_secure_required) where org_id = p_org and branch_id = p_branch;
  if p_exit_code is not null then
    perform classroom.need(p_exit_code ~ '^[0-9]{4,8}$', 'The exit code must be 4 to 8 digits');
    v_salt := encode(extensions.gen_random_bytes(12), 'hex');
    update classroom.school_settings set exam_exit_salt = v_salt,
      exam_exit_hash = encode(extensions.digest(convert_to(v_salt || p_exit_code, 'utf8'), 'sha256'), 'hex')
      where org_id = p_org and branch_id = p_branch;
  end if;
  perform classroom.log_access(p_org,'update','exam_security',null,null,jsonb_build_object('secure_required',p_secure_required,'exit_code_changed',p_exit_code is not null));
end $$;
revoke all on function classroom.exam_security_set(uuid,uuid,boolean,text) from public, anon;
grant execute on function classroom.exam_security_set(uuid,uuid,boolean,text) to authenticated;

-- Batched signals from the student's device. Each event carries `ago_ms` (how long ago it happened on the device);
-- the stored time is server now() minus that, so a wrong tablet clock cannot move events around.
-- Returns the control state (paused, deadline, server time) so the tablet re-anchors its timer on every call.
create or replace function classroom.proctor_log(p_exam_session uuid, p_events jsonb default '[]', p_state jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare es classroom.exam_sessions; ev jsonb; v_kind text; v_ago bigint; v_detail jsonb; v_n int; v_existing int;
begin
  select * into es from classroom.exam_sessions where id = p_exam_session;
  perform classroom.need(es.id is not null and classroom.my_student(es.student_id));
  perform classroom.need(jsonb_typeof(coalesce(p_events,'[]')) = 'array' and jsonb_array_length(coalesce(p_events,'[]')) <= 100, 'Too many events in one batch');
  if es.status = 'in_progress' then
    select count(*) into v_existing from classroom.proctor_events where exam_session_id = p_exam_session;
    for ev in select * from jsonb_array_elements(coalesce(p_events,'[]')) loop
      v_kind := ev->>'kind';
      continue when v_kind is null or v_existing >= 2000;
      v_ago := least(greatest(coalesce((ev->>'ago_ms')::bigint, 0), 0), 21600000);
      v_detail := case when jsonb_typeof(ev->'detail') = 'object' and length((ev->'detail')::text) <= 2000 then ev->'detail' else '{}'::jsonb end;
      begin
        insert into classroom.proctor_events(org_id, exam_id, exam_session_id, student_id, kind, detail, at)
        values (es.org_id, es.exam_id, es.id, es.student_id, v_kind, v_detail, clock_timestamp() - make_interval(secs => v_ago / 1000.0));
        v_existing := v_existing + 1;
      exception when check_violation then null; -- unknown kind from an old / modified client: ignore
      end;
    end loop;
    update classroom.exam_sessions set last_seen_at = now(),
      live_state = case when jsonb_typeof(p_state) = 'object' and length(p_state::text) <= 1000 then p_state else live_state end
      where id = p_exam_session;
  end if;
  select * into es from classroom.exam_sessions where id = p_exam_session;
  return jsonb_build_object('server_now_ms', floor(extract(epoch from clock_timestamp())*1000)::bigint,
    'deadline', es.deadline, 'deadline_ms', floor(extract(epoch from es.deadline)*1000)::bigint,
    'paused', es.paused_at is not null, 'paused_remaining_ms', es.paused_remaining_ms,
    'extra_minutes', es.extra_minutes, 'status', es.status);
end $$;
revoke all on function classroom.proctor_log(uuid,jsonb,jsonb) from public, anon;
grant execute on function classroom.proctor_log(uuid,jsonb,jsonb) to authenticated;

-- Staff: every student of the exam's class (started or not) with live state and counts per signal kind.
create or replace function classroom.proctor_summary(p_exam uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare e classroom.exams;
begin
  select * into e from classroom.exams where id = p_exam;
  perform classroom.need(e.id is not null and classroom.staff_section(e.section_id));
  perform classroom.log_access(e.org_id,'read','proctor_summary',p_exam);
  return jsonb_build_object('server_now_ms', floor(extract(epoch from clock_timestamp())*1000)::bigint, 'exam_status', e.status,
    'students', (select coalesce(jsonb_agg(row order by row->>'name'),'[]') from (
      select jsonb_build_object('student_id', st.id, 'name', classroom.student_name(st.id), 'exam_session_id', s.id,
        'status', coalesce(s.status,'not_started'), 'seat', s.seat, 'deadline', s.deadline, 'deadline_ms', floor(extract(epoch from s.deadline)*1000)::bigint,
        'paused', s.paused_at is not null, 'extra_minutes', coalesce(s.extra_minutes,0),
        'last_seen_ms_ago', case when s.last_seen_at is null then null else floor(extract(epoch from (clock_timestamp()-s.last_seen_at))*1000)::bigint end,
        'live', coalesce(s.live_state,'{}'::jsonb),
        'counts', coalesce((select jsonb_object_agg(k, n) from (select kind k, count(*) n from classroom.proctor_events pe where pe.exam_session_id = s.id group by kind) x),'{}'::jsonb)) as row
      from core.students st
      left join classroom.exam_sessions s on s.exam_id = p_exam and s.student_id = st.id
      where st.section_id = e.section_id and st.deleted_at is null) r));
end $$;
revoke all on function classroom.proctor_summary(uuid) from public, anon;
grant execute on function classroom.proctor_summary(uuid) to authenticated;

-- Staff: the event list of one sitting (for the detail view and the explainable review score).
create or replace function classroom.proctor_events_for(p_exam_session uuid, p_limit int default 300) returns jsonb language plpgsql security definer set search_path='' as $$
declare es classroom.exam_sessions; e classroom.exams;
begin
  select * into es from classroom.exam_sessions where id = p_exam_session;
  select * into e from classroom.exams where id = es.exam_id;
  perform classroom.need(es.id is not null and classroom.staff_section(e.section_id));
  return coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'at',at,'detail',detail) order by at)
    from (select * from classroom.proctor_events where exam_session_id = p_exam_session order by at desc limit least(greatest(p_limit,1),1000)) x),'[]');
end $$;
revoke all on function classroom.proctor_events_for(uuid,int) from public, anon;
grant execute on function classroom.proctor_events_for(uuid,int) to authenticated;

-- Staff: pause / resume one student's clock (e.g. a toilet break or a device problem). The remaining time is kept.
create or replace function classroom.exam_pause(p_exam_session uuid, p_paused boolean, p_reason text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare es classroom.exam_sessions; e classroom.exams; v_rem bigint;
begin
  select * into es from classroom.exam_sessions where id = p_exam_session;
  select * into e from classroom.exams where id = es.exam_id;
  perform classroom.need(es.id is not null and classroom.staff_section(e.section_id));
  perform classroom.need(es.status = 'in_progress', 'This exam has already been handed in');
  if p_paused and es.paused_at is null then
    v_rem := greatest(0, floor(extract(epoch from (es.deadline - clock_timestamp()))*1000)::bigint);
    -- the deadline is pushed out while paused so closing the exam cannot hand in a paused sitting
    update classroom.exam_sessions set paused_at = now(), paused_remaining_ms = v_rem, deadline = clock_timestamp() + make_interval(secs => v_rem/1000.0) + interval '6 hours' where id = es.id;
  elsif not p_paused and es.paused_at is not null then
    update classroom.exam_sessions set deadline = clock_timestamp() + make_interval(secs => coalesce(paused_remaining_ms,0)/1000.0), paused_at = null, paused_remaining_ms = null where id = es.id;
  end if;
  insert into classroom.proctor_events(org_id, exam_id, exam_session_id, student_id, kind, detail)
  values (es.org_id, es.exam_id, es.id, es.student_id, case when p_paused then 'paused' else 'resumed' end,
    jsonb_build_object('by', (select auth.uid()), 'reason', left(coalesce(p_reason,''),200)));
  perform classroom.log_access(e.org_id,'write','exam_pause',es.id,es.student_id,jsonb_build_object('paused',p_paused));
  select * into es from classroom.exam_sessions where id = es.id;
  return jsonb_build_object('paused', es.paused_at is not null, 'deadline', es.deadline);
end $$;
revoke all on function classroom.exam_pause(uuid,boolean,text) from public, anon;
grant execute on function classroom.exam_pause(uuid,boolean,text) to authenticated;

-- Staff: give one student extra minutes (1 to 120). Logged with who and why.
create or replace function classroom.exam_extend(p_exam_session uuid, p_minutes int, p_reason text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare es classroom.exam_sessions; e classroom.exams;
begin
  select * into es from classroom.exam_sessions where id = p_exam_session;
  select * into e from classroom.exams where id = es.exam_id;
  perform classroom.need(es.id is not null and classroom.staff_section(e.section_id));
  perform classroom.need(es.status = 'in_progress', 'This exam has already been handed in');
  perform classroom.need(p_minutes between 1 and 120, 'Extra time must be between 1 and 120 minutes');
  update classroom.exam_sessions set deadline = deadline + make_interval(mins => p_minutes), extra_minutes = extra_minutes + p_minutes,
    paused_remaining_ms = case when paused_at is not null then coalesce(paused_remaining_ms,0) + p_minutes*60000 else paused_remaining_ms end
    where id = es.id;
  insert into classroom.proctor_events(org_id, exam_id, exam_session_id, student_id, kind, detail)
  values (es.org_id, es.exam_id, es.id, es.student_id, 'extra_time', jsonb_build_object('minutes', p_minutes, 'by', (select auth.uid()), 'reason', left(coalesce(p_reason,''),200)));
  perform classroom.log_access(e.org_id,'write','exam_extend',es.id,es.student_id,jsonb_build_object('minutes',p_minutes));
  select * into es from classroom.exam_sessions where id = es.id;
  return jsonb_build_object('deadline', es.deadline, 'extra_minutes', es.extra_minutes);
end $$;
revoke all on function classroom.exam_extend(uuid,int,text) from public, anon;
grant execute on function classroom.exam_extend(uuid,int,text) to authenticated;
