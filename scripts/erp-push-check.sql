-- Rollback-safe check of classroom.erp_gradebook_push. Everything runs in one DO block and ends with RAISE EXCEPTION,
-- so nothing is committed; the findings come back in the error message (prefix 'ROLLBACK_REPORT').
do $$
declare
  org uuid := 'beedea9b-b584-4c8b-a555-bf778f59c72e'; br uuid := '11142f7b-cb16-4761-a89f-5e9ae5bbaf26';
  sec uuid := '864b1238-8d34-4203-9b54-cee3fb240e45'; ass uuid := 'd94325ea-1f15-4654-9894-f4de25246ae8';
  admin_u uuid := gen_random_uuid(); mentor_u uuid := gen_random_uuid(); ex uuid; studs uuid[]; i int;
  r jsonb := '{}'; x jsonb; logs_before int;
begin
  select array_agg(id) into studs from (select id from core.students where org_id = org and section_id = sec and deleted_at is null limit 4) q;
  select count(*) into logs_before from classroom.access_log;
  insert into classroom.role_grants(user_id, org_id, role) values (admin_u, org, 'principal'), (mentor_u, org, 'mentor');
  insert into classroom.exams(org_id, branch_id, section_id, subject, title, term, questions, status)
    values (org, br, sec, 'English', 'Unit Test 1 · 1A', 'Term 1', '[]', 'closed') returning id into ex;
  for i in 1..4 loop
    insert into classroom.exam_sessions(org_id, exam_id, student_id, seed, deadline, final_marks, max_marks, status, needs_verify)
      values (org, ex, studs[i], i, now(), case i when 1 then 20 when 2 then 10 when 3 then 5 else 12 end, 20,
              case when i = 4 then 'submitted' else 'verified' end, i = 4);
  end loop;
  insert into erp.assessment_results(org_id, assessment_id, student_id, marks, code) values (org, ass, studs[3], null, 'ab');

  perform set_config('request.jwt.claims', json_build_object('sub', mentor_u, 'role', 'authenticated')::text, true);
  begin x := classroom.erp_gradebook_push(ex); r := r || jsonb_build_object('mentor', 'ALLOWED?!'); exception when others then r := r || jsonb_build_object('mentor', 'denied: ' || sqlerrm); end;

  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  x := classroom.erp_gradebook_push(ex); r := r || jsonb_build_object('not_released', x);
  update classroom.exams set status = 'results_released', released_by = admin_u, released_at = now() where id = ex;
  x := classroom.erp_gradebook_push(ex); r := r || jsonb_build_object('first', x);
  x := classroom.erp_gradebook_push(ex); r := r || jsonb_build_object('second_idempotent', x);
  r := r || jsonb_build_object('rows', (select jsonb_agg(jsonb_build_object('marks', marks, 'code', code) order by marks) from erp.assessment_results where assessment_id = ass),
    'unapproved_row_written', exists(select 1 from erp.assessment_results where assessment_id = ass and student_id = studs[4]),
    'log_rows_added', (select count(*) from classroom.access_log) - logs_before);
  update erp.assessments set status = 'locked' where id = ass;
  x := classroom.erp_gradebook_push(ex); r := r || jsonb_build_object('locked', x);
  raise exception 'ROLLBACK_REPORT %', r::text;
end $$;
