-- Access helpers, policies, script status guard, identity + admin RPCs.
create or replace function classroom.has_role(p_org uuid, variadic p_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from classroom.role_grants g where g.user_id = (select auth.uid()) and g.org_id = p_org
                and g.revoked_at is null and g.role = any(p_roles)) $$;
create or replace function classroom.in_org(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from classroom.role_grants g where g.user_id = (select auth.uid()) and g.org_id = p_org and g.revoked_at is null) $$;
create or replace function classroom.is_staff(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select classroom.has_role(p_org,'admin','principal','coordinator','reviewer','mentor','counsellor') $$;
create or replace function classroom.any_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from classroom.role_grants g where g.user_id = (select auth.uid()) and g.revoked_at is null
                and g.role in ('admin','principal','coordinator','reviewer','mentor','counsellor')) $$;
create or replace function classroom.student_name(p_student uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(s.full_name,''), trim(s.first_name||' '||coalesce(s.last_name,''))) from core.students s where s.id = p_student $$;
-- staff with student-data roles (reviewer excluded), mentor limited to granted section; or the student / their parent
create or replace function classroom.can_student(p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from classroom.role_grants g join core.students s on s.id = p_student and s.org_id = g.org_id
    where g.user_id = (select auth.uid()) and g.revoked_at is null and (
      g.role in ('admin','principal','coordinator','counsellor')
      or (g.role = 'mentor' and (g.section_id is null or g.section_id = s.section_id))
      or (g.role in ('student','parent') and g.student_id = p_student))) $$;
create or replace function classroom.staff_student(p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from classroom.role_grants g join core.students s on s.id = p_student and s.org_id = g.org_id
    where g.user_id = (select auth.uid()) and g.revoked_at is null and (
      g.role in ('admin','principal','coordinator','counsellor')
      or (g.role = 'mentor' and (g.section_id is null or g.section_id = s.section_id)))) $$;
create or replace function classroom.staff_section(p_section uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from classroom.role_grants g join classroom.classrooms c on c.section_id = p_section and c.org_id = g.org_id
    where g.user_id = (select auth.uid()) and g.revoked_at is null and (
      g.role in ('admin','principal','coordinator','counsellor')
      or (g.role = 'mentor' and (g.section_id is null or g.section_id = p_section)))) $$;
create or replace function classroom.can_section(p_section uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select classroom.staff_section(p_section) or exists(
    select 1 from classroom.role_grants g join core.students s on s.id = g.student_id
    where g.user_id = (select auth.uid()) and g.revoked_at is null and g.role in ('student','parent') and s.section_id = p_section) $$;
create or replace function classroom.my_student(p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from classroom.role_grants g where g.user_id = (select auth.uid()) and g.revoked_at is null
                and g.role = 'student' and g.student_id = p_student) $$;
create or replace function classroom.need(p_ok boolean, p_msg text default 'Not allowed') returns void
language plpgsql immutable set search_path = '' as $$
begin if not coalesce(p_ok,false) then raise exception '%', p_msg using errcode = '42501'; end if; end $$;
create or replace function classroom.log_access(p_org uuid, p_action text, p_entity text, p_entity_id uuid, p_student uuid default null, p_detail jsonb default null)
returns void language sql security definer set search_path = '' as $$
  insert into classroom.access_log(org_id,user_id,role,action,entity,entity_id,student_id,detail)
  values (p_org,(select auth.uid()),
    (select string_agg(distinct g.role, ',') from classroom.role_grants g where g.user_id = (select auth.uid()) and g.org_id = p_org and g.revoked_at is null),
    p_action,p_entity,p_entity_id,p_student,p_detail) $$;
revoke execute on function classroom.log_access(uuid,text,text,uuid,uuid,jsonb) from authenticated;
create or replace function classroom.module_on(p_org uuid, p_branch uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select enabled from classroom.school_settings where org_id = p_org and branch_id = p_branch), false) $$;

-- ── policies (config/content only; student data has none → RPC only) ──
grant select on classroom.role_grants, classroom.school_settings, classroom.classrooms, classroom.syllabus_nodes,
  classroom.textbook_chunks, classroom.lesson_scripts, classroom.lesson_plans, classroom.lesson_flags,
  classroom.question_bank, classroom.agent_runs, classroom.agent_reports, classroom.agent_decisions,
  classroom.mentor_training to authenticated;
grant insert, update on classroom.lesson_scripts, classroom.mentor_training to authenticated;

create policy sel on classroom.role_grants for select to authenticated
  using (user_id = (select auth.uid()) or classroom.has_role(org_id,'admin','principal'));
create policy sel on classroom.school_settings for select to authenticated using (classroom.in_org(org_id));
create policy sel on classroom.classrooms for select to authenticated using (classroom.in_org(org_id));
create policy sel on classroom.syllabus_nodes for select to authenticated using (org_id is null or classroom.in_org(org_id));
create policy sel on classroom.textbook_chunks for select to authenticated using (classroom.any_staff() and (org_id is null or classroom.is_staff(org_id)));
create policy sel on classroom.lesson_scripts for select to authenticated
  using ((org_id is null and classroom.any_staff()) or classroom.is_staff(org_id));
create policy ins on classroom.lesson_scripts for insert to authenticated
  with check (org_id is not null and classroom.has_role(org_id,'admin','principal','coordinator','reviewer'));
create policy upd on classroom.lesson_scripts for update to authenticated
  using (org_id is not null and classroom.has_role(org_id,'admin','principal','coordinator','reviewer'))
  with check (org_id is not null and classroom.has_role(org_id,'admin','principal','coordinator','reviewer'));
create policy sel on classroom.lesson_plans for select to authenticated using (classroom.is_staff(org_id));
create policy sel on classroom.lesson_flags for select to authenticated using (classroom.is_staff(org_id));
create policy sel on classroom.question_bank for select to authenticated using ((org_id is null and classroom.any_staff()) or classroom.is_staff(org_id));
create policy sel on classroom.agent_runs for select to authenticated using (classroom.has_role(org_id,'admin','principal','coordinator'));
create policy sel on classroom.agent_reports for select to authenticated using (classroom.has_role(org_id,'admin','principal','coordinator'));
create policy sel on classroom.agent_decisions for select to authenticated using (classroom.has_role(org_id,'admin','principal','coordinator'));
create policy own on classroom.mentor_training for all to authenticated
  using (user_id = (select auth.uid()) and classroom.is_staff(org_id)) with check (user_id = (select auth.uid()) and classroom.is_staff(org_id));

-- ── a lesson can only become "checked" through the reviewer RPC; edits to a checked lesson reset it ──
create or replace function classroom.trg_script_guard() returns trigger language plpgsql set search_path = '' as $$
declare via_rpc boolean := coalesce(current_setting('classroom.rpc', true),'') = '1';
begin
  if tg_op = 'INSERT' then
    if (select auth.uid()) is not null and not via_rpc then
      new.status := 'draft'; new.created_by := (select auth.uid()); new.checked_by := null; new.checked_at := null;
    end if;
    return new;
  end if;
  new.updated_at := now();
  if (select auth.uid()) is not null and not via_rpc then
    if new.status is distinct from old.status or new.checked_by is distinct from old.checked_by then
      raise exception 'Lesson status changes go through review' using errcode = '42501';
    end if;
    if new.org_id is distinct from old.org_id then raise exception 'Cannot move a lesson between schools' using errcode = '42501'; end if;
    if new.script is distinct from old.script and old.status in ('checked','in_review') then
      new.status := 'draft'; new.version := old.version + 1; new.checked_by := null; new.checked_at := null;
    end if;
  end if;
  return new;
end $$;
create trigger script_guard before insert or update on classroom.lesson_scripts
  for each row execute function classroom.trg_script_guard();

-- ── identity ──
create or replace function classroom.whoami() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', (select auth.uid()),
    'email', (select u.email from auth.users u where u.id = (select auth.uid())),
    'grants', coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'org_id',g.org_id,'org_name',o.name,'branch_id',g.branch_id,
        'role',g.role,'section_id',g.section_id,'student_id',g.student_id,
        'student_name', classroom.student_name(g.student_id), 'student_section_id', s.section_id) order by g.created_at)
      from classroom.role_grants g join core.organizations o on o.id = g.org_id left join core.students s on s.id = g.student_id
      where g.user_id = (select auth.uid()) and g.revoked_at is null), '[]'::jsonb),
    'settings', coalesce((select jsonb_agg(to_jsonb(ss) || jsonb_build_object('branch_name', b.name))
      from classroom.school_settings ss join core.branches b on b.id = ss.branch_id where classroom.in_org(ss.org_id)), '[]'::jsonb)) $$;

create or replace function classroom.sections(p_org uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('classroom_id',c.id,'section_id',c.section_id,'label',c.label,'grade',c.grade,
      'board',c.board,'branch_id',c.branch_id,'room',c.room_label,
      'device_code', case when classroom.is_staff(p_org) then c.device_code end,
      'n_students',(select count(*) from core.students s where s.section_id = c.section_id and s.deleted_at is null))
    order by c.grade, c.label), '[]'::jsonb)
  from classroom.classrooms c where c.org_id = p_org and c.active and classroom.can_section(c.section_id) $$;

create or replace function classroom.roster(p_section uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid; r jsonb;
begin
  perform classroom.need(classroom.staff_section(p_section));
  select org_id into v_org from classroom.classrooms where section_id = p_section;
  select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',classroom.student_name(s.id),'roll_no',s.roll_no,
      'house',coalesce(p.house,s.house),'prefs',to_jsonb(p) - 'org_id' - 'student_id') order by s.roll_no, s.first_name),'[]'::jsonb)
    into r from core.students s left join classroom.student_prefs p on p.student_id = s.id
    where s.section_id = p_section and s.deleted_at is null;
  perform classroom.log_access(v_org,'read','roster',p_section);
  return r;
end $$;

create or replace function classroom.settings_update(p_org uuid, p_branch uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r classroom.school_settings;
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal'), 'Only the principal or an admin can change Classroom settings');
  if p_patch ? 'camera_mode' and (p_patch->>'camera_mode') not in ('off','attendance_exams','row_attention','student_attention') then
    raise exception 'Unknown camera mode'; end if;
  insert into classroom.school_settings(org_id, branch_id) values (p_org, p_branch) on conflict do nothing;
  update classroom.school_settings s set
    enabled = coalesce((p_patch->>'enabled')::boolean, s.enabled),
    plan = coalesce(p_patch->>'plan', s.plan),
    camera_mode = coalesce(p_patch->>'camera_mode', s.camera_mode),
    teach_language = coalesce(p_patch->>'teach_language', s.teach_language),
    lost_threshold = coalesce((p_patch->>'lost_threshold')::numeric, s.lost_threshold),
    monthly_ai_limit_inr = coalesce((p_patch->>'monthly_ai_limit_inr')::numeric, s.monthly_ai_limit_inr),
    daily_ai_alert_inr = coalesce((p_patch->>'daily_ai_alert_inr')::numeric, s.daily_ai_alert_inr),
    photoreal_avatar = coalesce((p_patch->>'photoreal_avatar')::boolean, s.photoreal_avatar),
    home_tutor = coalesce((p_patch->>'home_tutor')::boolean, s.home_tutor),
    staff_rank_lists = coalesce((p_patch->>'staff_rank_lists')::boolean, s.staff_rank_lists),
    providers = coalesce(s.providers || (p_patch->'providers'), s.providers),
    avatar = coalesce(s.avatar || (p_patch->'avatar'), s.avatar),
    updated_by = (select auth.uid()), updated_at = now()
  where s.org_id = p_org and s.branch_id = p_branch returning * into r;
  perform classroom.log_access(p_org,'update','school_settings',null,null,p_patch);
  return to_jsonb(r);
end $$;

create or replace function classroom.grant_role(p_org uuid, p_email text, p_role text, p_section uuid default null, p_student uuid default null, p_branch uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_id uuid;
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal'), 'Only the principal or an admin can grant Classroom roles');
  select id into v_user from auth.users where lower(email) = lower(p_email);
  if v_user is null then raise exception 'No AutoEd login found for %', p_email; end if;
  if p_student is not null and not exists(select 1 from core.students where id = p_student and org_id = p_org) then
    raise exception 'Student is not in this school'; end if;
  insert into classroom.role_grants(org_id,branch_id,user_id,role,section_id,student_id,granted_by)
    values (p_org,p_branch,v_user,p_role,p_section,p_student,(select auth.uid())) returning id into v_id;
  perform classroom.log_access(p_org,'grant','role',v_id,p_student,jsonb_build_object('role',p_role,'email',p_email));
  return v_id;
end $$;
create or replace function classroom.revoke_role(p_grant uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  select org_id into v_org from classroom.role_grants where id = p_grant;
  perform classroom.need(classroom.has_role(v_org,'admin','principal'));
  update classroom.role_grants set revoked_at = now() where id = p_grant;
  perform classroom.log_access(v_org,'revoke','role',p_grant);
end $$;
create or replace function classroom.staff_list(p_org uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal'));
  return coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'email',u.email,'role',g.role,'section_id',g.section_id,
      'student_id',g.student_id,'student_name',classroom.student_name(g.student_id)) order by g.role, u.email)
    from classroom.role_grants g join auth.users u on u.id = g.user_id where g.org_id = p_org and g.revoked_at is null),'[]'::jsonb);
end $$;

-- reviewer workflow: draft → in_review → checked (or back to draft); checked → retired
create or replace function classroom.script_review(p_script uuid, p_action text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s classroom.lesson_scripts; v_new text;
begin
  select * into s from classroom.lesson_scripts where id = p_script for update;
  if s.id is null or s.org_id is null then raise exception 'Lesson not found or is a shared library lesson'; end if;
  if p_action = 'submit' then
    perform classroom.need(classroom.has_role(s.org_id,'admin','principal','coordinator','reviewer'));
    if s.status <> 'draft' then raise exception 'Only a draft can be submitted'; end if;
    if coalesce((s.checks->>'ok')::boolean, false) is not true then raise exception 'Automatic checks have not passed for this lesson'; end if;
    v_new := 'in_review';
  elsif p_action in ('approve','reject') then
    perform classroom.need(classroom.has_role(s.org_id,'reviewer','admin'), 'Only a Reviewer (subject teacher) can check a lesson');
    if s.status <> 'in_review' then raise exception 'Lesson is not waiting for review'; end if;
    v_new := case p_action when 'approve' then 'checked' else 'draft' end;
  elsif p_action = 'retire' then
    perform classroom.need(classroom.has_role(s.org_id,'reviewer','admin','coordinator','principal'));
    v_new := 'retired';
  else raise exception 'Unknown action';
  end if;
  perform set_config('classroom.rpc','1',true);
  update classroom.lesson_scripts set status = v_new, review_notes = coalesce(p_note, review_notes),
    checked_by = case when v_new = 'checked' then (select auth.uid()) else null end,
    checked_at = case when v_new = 'checked' then now() else null end
  where id = p_script returning * into s;
  perform set_config('classroom.rpc','',true);
  perform classroom.log_access(s.org_id,'review:'||p_action,'lesson_script',p_script,null,jsonb_build_object('note',p_note));
  return jsonb_build_object('id',s.id,'status',s.status,'version',s.version);
end $$;

create or replace function classroom.flag_resolve(p_flag uuid, p_status text) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  select org_id into v_org from classroom.lesson_flags where id = p_flag;
  perform classroom.need(classroom.has_role(v_org,'reviewer','admin','coordinator'));
  update classroom.lesson_flags set status = p_status, resolved_by = (select auth.uid()), resolved_at = now() where id = p_flag;
end $$;;
