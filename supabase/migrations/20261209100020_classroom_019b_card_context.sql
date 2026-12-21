-- 019b: everything the feedback-card action needs about one submission in a single service-role call
-- (first name only, no contact data; the answer keys stay on the server).
create or replace function classroom.card_context(p_submission uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s classroom.submissions; w classroom.worksheets; st core.students; v_lang text;
begin
  select * into s from classroom.submissions where id = p_submission;
  perform classroom.need(s.id is not null,'Submission not found');
  select w2.* into w from classroom.worksheet_assignments a join classroom.worksheets w2 on w2.id = a.worksheet_id where a.id = s.assignment_id;
  select * into st from core.students where id = s.student_id;
  select language into v_lang from classroom.student_prefs where student_id = s.student_id;
  return jsonb_build_object('org_id',s.org_id,'branch_id',st.branch_id,'section_id',st.section_id,'student_id',s.student_id,'first_name',st.first_name,
    'language',case when v_lang in ('en','hi','te') then v_lang else 'en' end,'subject',w.subject,'title',w.title,'level',w.level,'node_id',w.node_id,'attempt',s.attempt,
    'items',coalesce(w.questions->'items','[]'::jsonb),'skills',coalesce(w.questions->'skills','[]'::jsonb),'results',coalesce(s.rubric_result,'[]'::jsonb),
    'patterns',coalesce((select jsonb_agg(e.pattern order by e.last_seen desc) from (select * from classroom.error_patterns where student_id = s.student_id order by last_seen desc limit 6) e),'[]'::jsonb));
end $$;
revoke execute on function classroom.card_context(uuid) from public, anon, authenticated;
grant execute on function classroom.card_context(uuid) to service_role;
