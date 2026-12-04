-- 013: hardening of the 011 function: requires a human release (released_by), never overwrites ERP rows that carry an
-- attendance/exemption code (ab/ex/ml). Otherwise identical to 011.
-- ERP gradebook push: copies released, human-approved exam marks into erp.assessment_results.
-- Writes ONLY when exactly one open/submitted erp.assessments row matches the exam (same section, subject, term and
-- name/component = exam title); otherwise returns a precise reason and writes nothing. No erp tables are created.
create or replace function classroom.erp_gradebook_push(p_exam uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e classroom.exams; v_subj uuid[]; v_ass erp.assessments; v_n int; s record;
  v_pushed int := 0; v_unchanged int := 0; v_skipped int := 0; v_marks numeric; v_old numeric; v_code text; v_found boolean;
begin
  select * into e from classroom.exams where id = p_exam;
  perform classroom.need(e.id is not null and classroom.has_role(e.org_id, 'admin', 'principal'), 'Only the principal or admin can send marks to the school ERP');
  if e.status <> 'results_released' or e.released_by is null then
    perform classroom.log_access(e.org_id, 'write', 'erp_gradebook_push_refused', p_exam, null, jsonb_build_object('reason', 'not_released'));
    return jsonb_build_object('pushed', 0, 'status', 'not_released', 'message', 'Release the results to students before sending them to the ERP.');
  end if;

  select array_agg(id) into v_subj from core.subjects
    where org_id = e.org_id and deleted_at is null and lower(trim(name)) = lower(trim(e.subject));
  select count(*) into v_n from erp.assessments a
    where a.org_id = e.org_id and a.deleted_at is null and a.section_id = e.section_id
      and a.subject_id = any(coalesce(v_subj, '{}')) and lower(trim(a.term)) = lower(trim(coalesce(e.term, 'Term 1')))
      and (lower(trim(a.name)) = lower(trim(e.title)) or lower(trim(coalesce(a.component, ''))) = lower(trim(e.title)));
  if v_n <> 1 then
    perform classroom.log_access(e.org_id, 'write', 'erp_gradebook_push_refused', p_exam, null, jsonb_build_object('reason', 'assessment_match', 'matches', v_n));
    return jsonb_build_object('pushed', 0, 'status', case when v_n = 0 then 'no_matching_assessment' else 'ambiguous_assessment' end, 'matches', v_n,
      'message', 'Create one assessment in the ERP gradebook for this class, subject and term, named exactly like the exam title, then push again.');
  end if;
  select a.* into v_ass from erp.assessments a
    where a.org_id = e.org_id and a.deleted_at is null and a.section_id = e.section_id
      and a.subject_id = any(coalesce(v_subj, '{}')) and lower(trim(a.term)) = lower(trim(coalesce(e.term, 'Term 1')))
      and (lower(trim(a.name)) = lower(trim(e.title)) or lower(trim(coalesce(a.component, ''))) = lower(trim(e.title)));
  if v_ass.status in ('locked', 'published') then
    perform classroom.log_access(e.org_id, 'write', 'erp_gradebook_push_refused', p_exam, null, jsonb_build_object('reason', 'assessment_' || v_ass.status));
    return jsonb_build_object('pushed', 0, 'status', 'assessment_' || v_ass.status, 'message', 'The ERP assessment is already ' || v_ass.status || '; marks cannot be changed from here.');
  end if;

  for s in select * from classroom.exam_sessions
           where exam_id = p_exam and final_marks is not null and max_marks > 0 and not coalesce(needs_verify, false)
             and status in ('graded', 'verified') loop
    if not exists (select 1 from core.students st where st.id = s.student_id and st.org_id = e.org_id and st.deleted_at is null) then continue; end if;
    v_marks := round(s.final_marks / s.max_marks * v_ass.max_marks, 2);
    select marks, code into v_old, v_code from erp.assessment_results where org_id = e.org_id and assessment_id = v_ass.id and student_id = s.student_id and deleted_at is null;
    v_found := found;
    if v_found and v_code is not null then continue; end if;
    if v_found and v_old is not distinct from v_marks then v_unchanged := v_unchanged + 1; else
      insert into erp.assessment_results(org_id, assessment_id, student_id, marks, remark)
      values (e.org_id, v_ass.id, s.student_id, v_marks, 'Classroom exam: ' || e.title)
      on conflict (org_id, assessment_id, student_id) do update set marks = excluded.marks, deleted_at = null, updated_at = now();
      v_pushed := v_pushed + 1;
    end if;
    update classroom.gradebook_entries set erp_assessment_id = v_ass.id where source = 'exam' and ref_id = s.id;
  end loop;
  v_skipped := (select count(*) from classroom.exam_sessions where exam_id = p_exam) - v_pushed - v_unchanged;
  perform classroom.log_access(e.org_id, 'write', 'erp_gradebook_push', p_exam, null,
    jsonb_build_object('assessment_id', v_ass.id, 'pushed', v_pushed, 'unchanged', v_unchanged, 'skipped', v_skipped));
  return jsonb_build_object('pushed', v_pushed, 'unchanged', v_unchanged, 'skipped', v_skipped, 'status', 'ok', 'assessment_id', v_ass.id);
end $$;
revoke execute on function classroom.erp_gradebook_push(uuid) from public, anon;
grant execute on function classroom.erp_gradebook_push(uuid) to authenticated;
