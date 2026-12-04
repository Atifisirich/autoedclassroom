-- classroom_013: wellbeing is counsellor-only. Principal/admin get anonymised counts, never names, notes or signals.
create or replace function classroom.wellbeing_list(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'counsellor'),'This page is for the school counsellor');
  perform classroom.log_access(p_org,'read','wellbeing_flags',null);
  return (select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'student_id',f.student_id,'name',classroom.student_name(f.student_id),'section',(select cl.label from core.students s join classroom.classrooms cl on cl.section_id=s.section_id where s.id=f.student_id),'reason',f.reason,'signals',f.signals,'status',f.status,'notes',f.notes,'created_at',f.created_at) order by f.created_at desc),'[]')
    from classroom.wellbeing_flags f where f.org_id=p_org);
end $$;

create or replace function classroom.wellbeing_update(p_flag uuid, p_status text, p_notes text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare f classroom.wellbeing_flags;
begin
  select * into f from classroom.wellbeing_flags where id=p_flag;
  perform classroom.need(f.id is not null and classroom.has_role(f.org_id,'counsellor'),'This page is for the school counsellor');
  perform classroom.need(p_status in ('acknowledged','closed'),'Unknown status');
  update classroom.wellbeing_flags set status=p_status,notes=coalesce(p_notes,notes),handled_by=(select auth.uid()) where id=p_flag;
  perform classroom.log_access(f.org_id,'update','wellbeing_flags',p_flag,f.student_id,jsonb_build_object('status',p_status));
end $$;

-- anonymised counts only: no names, sections, reasons, signals or notes
create or replace function classroom.wellbeing_counts(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'principal','admin','counsellor'));
  return (select jsonb_build_object('open',count(*) filter (where status not in ('acknowledged','closed')),'acknowledged',count(*) filter (where status='acknowledged'),
      'closed',count(*) filter (where status='closed'),'new_7d',count(*) filter (where created_at>now()-interval '7 days')) from classroom.wellbeing_flags where org_id=p_org);
end $$;

-- the wellbeing agent (which writes the private flags) is the counsellor's tool; the nightly cron still runs it as the system
create or replace function classroom.agent_run(p_org uuid, p_branch uuid, p_agent text, p_args jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform classroom.need(case when p_agent='wellbeing' then classroom.has_role(p_org,'counsellor')
                              else classroom.has_role(p_org,'coordinator','principal','admin') end);
  perform classroom.need(p_agent in ('class_daily','coordinator_weekly','principal_brief','wellbeing','parent_digest','group','plan_week','nightly'),'Unknown agent');
  -- a manual 'nightly' run by a principal/coordinator must not create wellbeing flags they cannot see
  if p_agent='nightly' and not classroom.has_role(p_org,'counsellor') then
    perform classroom._agent_exec(p_org,p_branch,'class_daily','{}','manual');
    perform classroom._agent_exec(p_org,p_branch,'parent_digest','{}','manual');
    if extract(dow from current_date)=0 then perform classroom._agent_exec(p_org,p_branch,'coordinator_weekly','{}','manual'); end if;
    return classroom._agent_exec(p_org,p_branch,'principal_brief','{}','manual');
  end if;
  return classroom._agent_exec(p_org,p_branch,p_agent,coalesce(p_args,'{}'),'manual');
end $$;

revoke execute on function classroom.wellbeing_counts(uuid) from public, anon;
grant execute on function classroom.wellbeing_counts(uuid) to authenticated;
