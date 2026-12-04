-- classroom_008: cost_dashboard without nested aggregates (already applied to the live project)
create or replace function classroom.cost_dashboard(p_org uuid, p_branch uuid, p_month text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v_start timestamptz := (p_month||'-01')::timestamptz; v_end timestamptz := ((p_month||'-01')::date + interval '1 month'); s classroom.school_settings;
begin
  perform classroom.need(classroom.has_role(p_org,'principal','admin','coordinator'));
  select * into s from classroom.school_settings where org_id=p_org and branch_id=p_branch;
  return jsonb_build_object('month',p_month,'total_inr',(select coalesce(sum(cost_inr),0) from classroom.ai_usage_ledger where org_id=p_org and branch_id=p_branch and at>=v_start and at<v_end),
   'limit_inr',coalesce(s.monthly_ai_limit_inr,0),'daily_alert_inr',coalesce(s.daily_ai_alert_inr,0),
   'by_feature',(select coalesce(jsonb_agg(jsonb_build_object('feature',x.feature,'cost_inr',round(x.cost,2),'calls',x.calls,'cached',x.cached)),'[]') from (select feature,sum(cost_inr) cost,count(*) calls,count(*) filter (where cached) cached from classroom.ai_usage_ledger where org_id=p_org and branch_id=p_branch and at>=v_start and at<v_end group by feature) x),
   'by_provider',(select coalesce(jsonb_agg(jsonb_build_object('provider',x.provider,'cost_inr',round(x.cost,2))),'[]') from (select provider,sum(cost_inr) cost from classroom.ai_usage_ledger where org_id=p_org and branch_id=p_branch and at>=v_start and at<v_end group by provider) x),
   'by_classroom',(select coalesce(jsonb_agg(jsonb_build_object('classroom_id',c.id,'label',c.label,'cost_inr',round(coalesce(x.cost,0),2),'per_student_inr',round(coalesce(x.cost,0)/greatest((select count(*) from core.students st where st.section_id=c.section_id and st.deleted_at is null),1),2),'over_limit',coalesce(x.cost,0)>coalesce(s.monthly_ai_limit_inr,1e9)/greatest((select count(*) from classroom.classrooms where branch_id=p_branch),1)) order by c.label),'[]')
      from classroom.classrooms c left join (select classroom_id,sum(cost_inr) cost from classroom.ai_usage_ledger where org_id=p_org and at>=v_start and at<v_end group by classroom_id) x on x.classroom_id=c.id where c.branch_id=p_branch),
   'by_day',(select coalesce(jsonb_agg(jsonb_build_object('day',z.d,'cost_inr',round(z.cost,2),'alert',z.cost>coalesce(s.daily_ai_alert_inr,1e9)) order by z.d),'[]') from (select (at at time zone 'Asia/Kolkata')::date d,sum(cost_inr) cost from classroom.ai_usage_ledger where org_id=p_org and branch_id=p_branch and at>=v_start and at<v_end group by 1) z));
end $function$;
