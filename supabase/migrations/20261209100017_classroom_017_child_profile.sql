-- 017: the child picture for the Teacher ID (server side) and for the student's own profile page.
-- No contact data, no surnames, no ids beyond student_id. Every call is written to the access log.
create or replace function classroom.student_level(p_student uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when count(*) = 0 then 'core' when avg(score) < 0.45 then 'support' when avg(score) >= 0.75 then 'stretch' else 'core' end
  from classroom.skill_mastery where student_id = p_student and attempts > 0 $$;
revoke execute on function classroom.student_level(uuid) from public, anon, authenticated;
grant execute on function classroom.student_level(uuid) to service_role;

create or replace function classroom.student_snapshot_for_section(p_section uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; r jsonb; v_marked boolean;
begin
  perform classroom.need(classroom.staff_section(p_section) or (select auth.role()) = 'service_role','Only the class mentor or school staff can read the class picture');
  select org_id into v_org from classroom.classrooms where section_id = p_section;
  v_marked := exists(select 1 from core.student_attendance_marks m join core.students s on s.id = m.student_id
                     where s.section_id = p_section and m.date = (now() at time zone 'Asia/Kolkata')::date and m.deleted_at is null);
  select coalesce(jsonb_agg(jsonb_build_object(
      'student_id', s.id,
      'first_name', s.first_name,
      'language', case when p.language in ('en','hi','te') then p.language else 'en' end,
      'level', classroom.student_level(s.id),
      -- not marked yet today -> assume present; marked -> present or late only
      'present', case when not v_marked then true else exists(select 1 from core.student_attendance_marks m where m.student_id = s.id
                   and m.date = (now() at time zone 'Asia/Kolkata')::date and m.deleted_at is null and m.status in ('present','late')) end,
      'mastery', coalesce((select jsonb_object_agg(coalesce(n.code, n.name), round(sm.score::numeric, 2)) from classroom.skill_mastery sm
                           join classroom.syllabus_nodes n on n.id = sm.node_id where sm.student_id = s.id), '{}'::jsonb),
      'recentMistakes', coalesce((select jsonb_agg(jsonb_build_object('skill', coalesce(e.subject,''), 'pattern', e.pattern) order by e.last_seen desc)
                                  from (select * from classroom.error_patterns where student_id = s.id order by last_seen desc limit 5) e), '[]'::jsonb),
      'needs', to_jsonb(array_remove(array[
          case when p.dyslexia_font then 'dyslexia-friendly text helps' end,
          case when p.read_aloud then 'likes things read aloud' end,
          case when p.slow_pace then 'needs a slower pace' end,
          case when p.simplified_worksheets then 'simpler wording helps' end,
          case when coalesce(p.extra_time_pct,0) > 0 then 'needs extra time' end], null)),
      'lastAskedAt', (select max(cc.at) from classroom.cold_calls cc where cc.student_id = s.id)
    ) order by s.roll_no, s.first_name), '[]'::jsonb)
  into r
  from core.students s left join classroom.student_prefs p on p.student_id = s.id
  where s.section_id = p_section and s.deleted_at is null;
  perform classroom.log_access(v_org, 'read', 'student_snapshot', p_section);
  return r;
end $$;

create or replace function classroom.student_profile_me(p_student uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_st uuid := p_student; s core.students; c classroom.classrooms; p classroom.student_prefs;
begin
  if v_st is null then
    select g.student_id into v_st from classroom.role_grants g where g.user_id = (select auth.uid()) and g.role = 'student' and g.revoked_at is null limit 1;
  end if;
  perform classroom.need(v_st is not null and classroom.can_student(v_st),'Not allowed');
  select * into s from core.students where id = v_st;
  select * into c from classroom.classrooms where section_id = s.section_id;
  select * into p from classroom.student_prefs where student_id = v_st;
  perform classroom.log_access(s.org_id,'read','student_profile',v_st,v_st);
  return jsonb_build_object(
    'student', jsonb_build_object('id',s.id,'first_name',s.first_name,'section_id',s.section_id,'section',c.label,'grade',c.grade),
    'language', case when p.language in ('en','hi','te') then p.language else 'en' end,
    'level', classroom.student_level(v_st),
    'skills', coalesce((select jsonb_agg(jsonb_build_object('node_id',x.id,'name',x.name,'subject',x.subject,'score',x.score,'attempts',x.attempts,
         'status',case when x.score >= 0.75 then 'mastered' when x.score >= 0.45 then 'shaky' else 'weak' end) order by x.subject, x.name)
       from (select n.id,n.name,n.subject,round(sm.score::numeric,2) score,sm.attempts from classroom.skill_mastery sm join classroom.syllabus_nodes n on n.id = sm.node_id
             where sm.student_id = v_st and sm.attempts > 0) x), '[]'::jsonb),
    'work_on', coalesce((select jsonb_agg(jsonb_build_object('node_id',x.id,'name',x.name,'subject',x.subject,'score',x.score) order by x.score)
       from (select n.id,n.name,n.subject,round(sm.score::numeric,2) score from classroom.skill_mastery sm join classroom.syllabus_nodes n on n.id = sm.node_id
             where sm.student_id = v_st and sm.attempts > 0 and sm.score < 0.6 order by sm.score limit 4) x), '[]'::jsonb),
    'patterns', coalesce((select jsonb_agg(jsonb_build_object('subject',e.subject,'pattern',e.pattern,'count',e.count) order by e.last_seen desc)
       from (select * from classroom.error_patterns where student_id = v_st order by last_seen desc limit 5) e), '[]'::jsonb),
    'prefs', coalesce(to_jsonb(p) - 'org_id' - 'student_id' - 'updated_at', '{}'::jsonb),
    'teachers', coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'subject',t.subject,'persona',t.persona) order by t.subject)
       from classroom.teacher_ids t where t.section_id = s.section_id and t.active), '[]'::jsonb));
end $$;

do $$ declare f text; begin
  foreach f in array array['student_snapshot_for_section(uuid)','student_profile_me(uuid)'] loop
    execute format('revoke execute on function classroom.%s from public, anon', f);
    execute format('grant execute on function classroom.%s to authenticated, service_role', f);
  end loop; end $$;
