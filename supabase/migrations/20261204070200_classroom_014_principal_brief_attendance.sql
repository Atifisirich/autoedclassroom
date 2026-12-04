-- classroom_014: principal brief reads attendance / staff-absent / auto-cover from core + erp data.
-- Where nothing has been marked, the brief says so explicitly (note fields) instead of showing zeros.
create or replace function classroom._brief_attendance(p_org uuid, p_branch uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v_asof date; v_tot int; v_pres int; v_names jsonb; v_staff_marked int; v_cover int; v_note text[] := '{}';
begin
  select max(m.date) into v_asof from core.student_attendance_marks m join core.students st on st.id=m.student_id
    where st.org_id=p_org and st.branch_id=p_branch and m.deleted_at is null and m.date<=v_today;
  if v_asof is not null then
    select count(*), count(*) filter (where m.status in ('present','late')) into v_tot, v_pres from core.student_attendance_marks m join core.students st on st.id=m.student_id
      where st.org_id=p_org and st.branch_id=p_branch and m.deleted_at is null and m.date=v_asof;
    if v_asof < v_today then v_note := v_note || ('Student attendance for today is not marked yet; showing '||to_char(v_asof,'DD Mon YYYY')||'.'); end if;
  else v_note := v_note || 'Student attendance has not been marked in the school system yet.'; end if;

  select count(*) into v_staff_marked from core.staff_attendance a where a.org_id=p_org and a.branch_id=p_branch and a.date=v_today and a.deleted_at is null;
  select coalesce(jsonb_agg(distinct x.full_name),'[]') into v_names from (
      select s.full_name from core.staff_attendance a join core.staff s on s.id=a.staff_id where a.org_id=p_org and a.branch_id=p_branch and a.date=v_today and a.status='absent' and a.deleted_at is null
      union select s.full_name from core.leave_requests l join core.staff s on s.id=l.staff_id where l.org_id=p_org and l.branch_id=p_branch and l.status='approved' and l.deleted_at is null and v_today between l.start_date and l.end_date) x;
  if v_staff_marked = 0 and v_names = '[]'::jsonb then v_note := v_note || 'Staff attendance is not marked for today, so absences are not known.'; end if;
  select count(*) into v_cover from erp.substitutions u where u.org_id=p_org and u.branch_id=p_branch and u.date=v_today and u.substitute_staff_id is not null and u.deleted_at is null;
  return jsonb_build_object('students_pct',case when v_tot>0 then round(v_pres::numeric/v_tot,3) end,'students_as_of',v_asof,'staff_absent',v_names,'auto_cover',v_cover,
    'staff_marked',v_staff_marked>0,'note',nullif(array_to_string(v_note,' '),''),'source','core.student_attendance_marks, core.staff_attendance, core.leave_requests, erp.substitutions');
end $$;
revoke execute on function classroom._brief_attendance(uuid,uuid) from public, anon, authenticated;

do $mig$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('classroom._agent_exec(uuid,uuid,text,jsonb,text)'::regprocedure);
  if v_def like '%_brief_attendance%' then return; end if;
  v_new := replace(v_def, $a$'open_flags',(select count(*) from classroom.lesson_flags where org_id=p_org and status='open'),$a$,
                          $a$'open_flags',(select count(*) from classroom.lesson_flags where org_id=p_org and status='open'),'attendance',classroom._brief_attendance(p_org,c.branch_id),$a$);
  if v_new = v_def then raise exception 'principal_brief patch point not found'; end if;
  execute v_new;
end $mig$;
