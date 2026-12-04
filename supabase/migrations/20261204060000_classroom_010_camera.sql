-- Classroom camera (on-device detection). Only counts and flags are stored: no frames, no images, no faces.
-- Attendance = a head-count. Row attention = per-row counts. Student attention = a flag per student who has consented.
create table if not exists classroom.camera_readings (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  session_id uuid not null references classroom.class_sessions(id) on delete cascade,
  kind text not null check (kind in ('attendance','row_attention','student_attention')),
  student_id uuid,                       -- only for student_attention, and only with consent
  present int not null default 0 check (present >= 0 and present <= 500),
  attentive int not null default 0 check (attentive >= 0 and attentive <= 500),
  rows jsonb not null default '[]',      -- [{row:1,present:n,attentive:n}]
  flag text check (flag in ('low_attention')),
  at timestamptz not null default now()
);
create index if not exists camera_readings_session_idx on classroom.camera_readings (session_id, at);
alter table classroom.camera_readings enable row level security;
drop policy if exists sel on classroom.camera_readings;
create policy sel on classroom.camera_readings for select to authenticated using (classroom.is_staff(org_id));

create or replace function classroom.camera_report(p_session uuid, p_kind text, p_present int, p_attentive int default 0,
  p_rows jsonb default '[]', p_student uuid default null, p_flag text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare s classroom.class_sessions; v_mode text; v_purpose text;
begin
  select * into s from classroom.class_sessions where id = p_session;
  perform classroom.need(s.id is not null and s.status <> 'ended' and classroom.staff_section(s.section_id));
  perform classroom.need(p_kind in ('attendance','row_attention','student_attention'));
  select camera_mode into v_mode from classroom.school_settings where org_id = s.org_id and branch_id = s.branch_id;
  -- the school setting must allow this mode (a stricter mode includes the milder ones)
  perform classroom.need(case p_kind
    when 'attendance' then coalesce(v_mode,'off') in ('attendance_exams','row_attention','student_attention')
    when 'row_attention' then coalesce(v_mode,'off') in ('row_attention','student_attention')
    else coalesce(v_mode,'off') = 'student_attention' end);
  perform classroom.need(jsonb_typeof(coalesce(p_rows,'[]')) = 'array' and jsonb_array_length(coalesce(p_rows,'[]')) <= 20);
  if p_kind in ('attendance','row_attention') then
    -- a room-wide camera is used only when every student in the section has consented to that purpose
    v_purpose := case p_kind when 'attendance' then 'camera_attendance' else 'camera_row_attention' end;
    perform classroom.need(not exists(select 1 from core.students st where st.section_id = s.section_id and st.deleted_at is null
      and not coalesce((select c.granted and c.withdrawn_at is null from classroom.consent_records c
        where c.student_id = st.id and c.purpose = v_purpose order by c.granted_at desc limit 1), false)),
      'Every student in this class needs consent first');
  end if;
  if p_kind = 'student_attention' then
    perform classroom.need(p_student is not null and exists(select 1 from core.students st where st.id = p_student and st.section_id = s.section_id));
    v_purpose := 'camera_student_attention';
    perform classroom.need(coalesce((select c.granted and c.withdrawn_at is null from classroom.consent_records c
      where c.student_id = p_student and c.purpose = v_purpose order by c.granted_at desc limit 1), false));
  else
    p_student := null;
  end if;
  insert into classroom.camera_readings(org_id,session_id,kind,student_id,present,attentive,rows,flag)
  values (s.org_id,p_session,p_kind,p_student,greatest(0,least(500,p_present)),greatest(0,least(500,p_attentive)),coalesce(p_rows,'[]'),
          case when p_flag = 'low_attention' then p_flag end);
end $$;
revoke all on function classroom.camera_report(uuid,text,int,int,jsonb,uuid,text) from public, anon;
grant execute on function classroom.camera_report(uuid,text,int,int,jsonb,uuid,text) to authenticated;
