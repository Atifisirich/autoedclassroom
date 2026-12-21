-- classroom_026: every beat of a live period is recorded (sampling, replay, homework from what was actually taught), plus the
-- server-side class picture the teacher reads (first names, level, mastery — never contact data).
create table classroom.session_beats (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  session_id uuid not null references classroom.class_sessions(id) on delete cascade,
  seq int not null,
  beat jsonb not null,
  check_result jsonb,
  created_at timestamptz not null default now(),
  unique (session_id, seq)
);
create index on classroom.session_beats (session_id, seq);
alter table classroom.session_beats enable row level security;   -- no policies: reached only through the RPCs below

-- The mentor / kiosk (or staff of the section) logs a beat and, later, the result of its check.
create or replace function classroom.beat_log(p_session uuid, p_seq int, p_beat jsonb default null, p_check jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare s classroom.class_sessions;
begin
  select * into s from classroom.class_sessions where id = p_session;
  if s.id is null then raise exception 'Session not found'; end if;
  perform classroom.need(classroom.staff_section(s.section_id));
  if p_seq is null or p_seq < 0 then raise exception 'seq is required'; end if;
  if p_beat is null and p_check is null then raise exception 'Nothing to log'; end if;
  if p_beat is not null and jsonb_typeof(p_beat) <> 'object' then raise exception 'beat must be an object'; end if;
  insert into classroom.session_beats(org_id,session_id,seq,beat,check_result)
  values (s.org_id,p_session,p_seq,coalesce(p_beat,'{}'::jsonb),p_check)
  on conflict (session_id,seq) do update set
    beat = case when p_beat is not null then excluded.beat else classroom.session_beats.beat end,
    check_result = coalesce(excluded.check_result, classroom.session_beats.check_result);
end $$;

-- Recent beats of a session (cold-call fairness, replay): newest last.
create or replace function classroom.beat_recent(p_session uuid, p_n int default 10) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s classroom.class_sessions;
begin
  select * into s from classroom.class_sessions where id = p_session;
  if s.id is null then raise exception 'Session not found'; end if;
  perform classroom.need(classroom.staff_section(s.section_id));
  return coalesce((select jsonb_agg(x order by x.seq) from (select b.seq, b.beat, b.check_result, b.created_at from classroom.session_beats b where b.session_id = p_session order by b.seq desc limit greatest(1,least(coalesce(p_n,10),200))) x),'[]'::jsonb);
end $$;

-- Full record of a finished (or running) period for sampling / replay by staff of the section.
create or replace function classroom.beat_list(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s classroom.class_sessions;
begin
  select * into s from classroom.class_sessions where id = p_session;
  if s.id is null then raise exception 'Session not found'; end if;
  perform classroom.need(classroom.staff_section(s.section_id));
  perform classroom.log_access(s.org_id,'read','session_beats',p_session);
  return coalesce((select jsonb_agg(jsonb_build_object('seq',b.seq,'beat',b.beat,'check_result',b.check_result,'at',b.created_at) order by b.seq) from classroom.session_beats b where b.session_id = p_session),'[]'::jsonb);
end $$;

-- The class picture for the Teacher ID: one row per child of the section. Loaded on the server so a client can never ask for another
-- child's data. First name only; no surname, no contact, no ids beyond the student id. Absent = marked absent today (unmarked counts as present).
create or replace function classroom.teach_snapshots(p_section uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid; r jsonb;
begin
  perform classroom.need(classroom.staff_section(p_section));
  select org_id into v_org from classroom.classrooms where section_id = p_section limit 1;
  select coalesce(jsonb_agg(row order by row->>'first_name', row->>'student_id'),'[]'::jsonb) into r from (
    select jsonb_build_object(
      'student_id', st.id,
      'first_name', coalesce(nullif(trim(st.first_name),''),'Student'),
      'language', case when p.language in ('hi','te') then p.language else 'en' end,
      'level', case when m.avg_score is null then 'core' when m.avg_score < 0.45 then 'support' when m.avg_score >= 0.75 then 'stretch' else 'core' end,
      'present', coalesce((select a.status in ('present','late') from core.student_attendance_marks a where a.student_id = st.id and a.date = current_date and a.deleted_at is null order by a.created_at desc limit 1), true),
      'mastery', coalesce((select jsonb_object_agg(x.name, x.score) from (select n.name, round(sm.score::numeric,2) score from classroom.skill_mastery sm join classroom.syllabus_nodes n on n.id = sm.node_id where sm.student_id = st.id order by sm.updated_at desc limit 40) x),'{}'::jsonb),
      'recentMistakes', coalesce((select jsonb_agg(jsonb_build_object('skill',coalesce(e.subject,''),'pattern',e.pattern)) from (select * from classroom.error_patterns ep where ep.student_id = st.id order by ep.last_seen desc limit 5) e),'[]'::jsonb),
      'needs', to_jsonb(array_remove(array[case when p.slow_pace then 'needs a slower pace' end, case when p.dyslexia_font then 'needs clear large text' end, case when p.simplified_worksheets then 'needs simpler wording' end], null)),
      'lastAskedAt', (select max(b.created_at) from classroom.session_beats b join classroom.class_sessions cs on cs.id = b.session_id where cs.section_id = p_section and b.beat->'callOn'->>'student_id' = st.id::text and b.created_at > now() - interval '30 days')
    ) as row
    from core.students st
    left join classroom.student_prefs p on p.student_id = st.id
    left join lateral (select avg(sm.score) avg_score from classroom.skill_mastery sm where sm.student_id = st.id) m on true
    where st.section_id = p_section and st.deleted_at is null
  ) q;
  perform classroom.log_access(v_org,'read','teach_snapshots',p_section);
  return r;
end $$;
