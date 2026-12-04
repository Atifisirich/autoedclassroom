-- classroom_009: settings_update saves price/languages/whatsapp_live; billing uses the plan price.
create or replace function classroom.plan_price_paise(p_plan text) returns integer
language sql immutable set search_path = '' as $$ select case p_plan when 'co_teacher' then 14900 else 29900 end $$;

create or replace function classroom.settings_update(p_org uuid, p_branch uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r classroom.school_settings; v_langs text[]; v_plan text;
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal'), 'Only the principal or an admin can change Classroom settings');
  if p_patch ? 'camera_mode' and (p_patch->>'camera_mode') not in ('off','attendance_exams','row_attention','student_attention') then
    raise exception 'Unknown camera mode'; end if;
  if p_patch ? 'plan' and (p_patch->>'plan') not in ('co_teacher','classroom') then
    raise exception 'Unknown plan'; end if;
  if p_patch ? 'price_per_student_paise' and ((p_patch->>'price_per_student_paise')::int < 0) then
    raise exception 'Price cannot be negative'; end if;
  if p_patch ? 'languages' and jsonb_typeof(p_patch->'languages') = 'array' then
    select coalesce(array_agg(x), '{}') into v_langs from jsonb_array_elements_text(p_patch->'languages') x;
    if exists (select 1 from unnest(v_langs) l where l not in ('en','hi','te')) then raise exception 'Unknown language'; end if;
  end if;
  insert into classroom.school_settings(org_id, branch_id) values (p_org, p_branch) on conflict do nothing;
  v_plan := coalesce(p_patch->>'plan', (select plan from classroom.school_settings where org_id=p_org and branch_id=p_branch));
  update classroom.school_settings s set
    enabled = coalesce((p_patch->>'enabled')::boolean, s.enabled),
    plan = v_plan,
    price_per_student_paise = coalesce((p_patch->>'price_per_student_paise')::int,
        case when p_patch ? 'plan' then classroom.plan_price_paise(v_plan) else s.price_per_student_paise end),
    languages = coalesce(v_langs, s.languages),
    whatsapp_live = coalesce((p_patch->>'whatsapp_live')::boolean, s.whatsapp_live),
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

-- billing: unit price is the plan's price (149 Co-Teacher / 299 Classroom), not a stale stored default
create or replace function classroom.billing_summary(p_org uuid, p_month text) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_lines jsonb; v_add jsonb; v_total bigint;
begin
  perform classroom.need(classroom.has_role(p_org,'principal','admin'));
  select coalesce(jsonb_agg(jsonb_build_object('branch',b.name,'plan',s.plan,'students',n,'unit_paise',classroom.plan_price_paise(s.plan),'amount_paise',n*classroom.plan_price_paise(s.plan))),'[]'), coalesce(sum(n*classroom.plan_price_paise(s.plan)),0)
    into v_lines,v_total from classroom.school_settings s join core.branches b on b.id=s.branch_id
    cross join lateral (select count(*)::bigint n from classroom.classrooms c join core.students st on st.section_id=c.section_id and st.deleted_at is null where c.branch_id=s.branch_id and c.active) q
    where s.org_id=p_org and s.enabled;
  select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'count',n,'amount_paise',amt)),'[]'), v_total+coalesce(sum(amt),0) into v_add,v_total from (select kind,count(*) n,sum(price_paise)::bigint amt from classroom.addon_subscriptions where org_id=p_org and status='active' group by kind) a;
  return jsonb_build_object('month',p_month,'lines',v_lines,'addons',v_add,'total_paise',v_total);
end $$;

-- bring stored prices in line with the plan
update classroom.school_settings set price_per_student_paise = classroom.plan_price_paise(plan) where price_per_student_paise <> classroom.plan_price_paise(plan);
