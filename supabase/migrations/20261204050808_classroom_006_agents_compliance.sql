
-- ───────── agents (internal runner has no auth check; public wrapper checks roles) ─────────
create or replace function classroom._report(p_org uuid, p_branch uuid, p_from text, p_to text, p_section uuid, p_kind text, p_start date, p_end date, p_content jsonb, p_narr text, p_run uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  delete from classroom.agent_reports where org_id=p_org and from_agent=p_from and kind=p_kind and period_start=p_start and coalesce(section_id,'00000000-0000-0000-0000-000000000000')=coalesce(p_section,'00000000-0000-0000-0000-000000000000') and coalesce(branch_id,'00000000-0000-0000-0000-000000000000')=coalesce(p_branch,'00000000-0000-0000-0000-000000000000');
  insert into classroom.agent_reports(org_id,branch_id,from_agent,to_agent,section_id,kind,period_start,period_end,content,narrative,run_id) values (p_org,p_branch,p_from,p_to,p_section,p_kind,p_start,p_end,p_content,p_narr,p_run);
end $$;

create or replace function classroom._decide(p_org uuid, p_branch uuid, p_agent text, p_kind text, p_title text, p_detail text, p_payload jsonb, p_role text, p_key text) returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from classroom.agent_decisions where org_id=p_org and dedupe_key=p_key and status='proposed') then
    insert into classroom.agent_decisions(org_id,branch_id,agent,kind,title,detail,payload,needs_role,status,dedupe_key) values (p_org,p_branch,p_agent,p_kind,p_title,p_detail,p_payload,p_role,'proposed',p_key);
  end if;
end $$;

create or replace function classroom._agent_exec(p_org uuid, p_branch uuid, p_agent text, p_args jsonb, p_trigger text) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_run uuid; v_steps jsonb := '[]'; v_out jsonb := '{}'; c record; v_content jsonb; v_n int := 0; v_week date := (current_date - 6); v_txt text; v_sec uuid; v_pl jsonb;
begin
  insert into classroom.agent_runs(org_id,branch_id,agent,trigger,scope,status) values (p_org,p_branch,p_agent,p_trigger,p_args,'running') returning id into v_run;
  begin
    if p_agent='class_daily' then
      for c in select cl.* from classroom.classrooms cl join classroom.school_settings s on s.branch_id=cl.branch_id and s.enabled where cl.org_id=p_org and (p_branch is null or cl.branch_id=p_branch) and cl.active loop
        v_content := jsonb_build_object('section',c.label,'date',current_date,
          'sessions',(select coalesce(jsonb_agg(jsonb_build_object('title',l.title,'subject',cs.subject,'mode',cs.mode,'accuracy',cs.summary->'accuracy','exit_accuracy',cs.summary->'exit_accuracy','lost_signals',cs.summary->'lost_signals','doubts',cs.summary->'doubts')),'[]')
              from classroom.class_sessions cs left join classroom.lesson_scripts l on l.id=cs.script_id where cs.section_id=c.section_id and cs.date=current_date and cs.status='ended'),
          'syllabus',jsonb_build_object('taught',(select count(distinct script_id) from classroom.class_sessions where section_id=c.section_id and status='ended'),'planned',(select count(*) from classroom.syllabus_nodes n where n.kind='topic' and n.grade=c.grade and n.board=c.board)),
          'mastery',jsonb_build_object('avg',(select round(avg(m.score)::numeric,2) from classroom.skill_mastery m join core.students s on s.id=m.student_id where s.section_id=c.section_id),
              'weak_topics',(select coalesce(jsonb_agg(jsonb_build_object('name',x.name,'avg',x.a)),'[]') from (select n.name,round(avg(m.score)::numeric,2) a from classroom.skill_mastery m join classroom.syllabus_nodes n on n.id=m.node_id join core.students s on s.id=m.student_id where s.section_id=c.section_id group by n.name having avg(m.score)<0.5 order by 2 limit 5) x)),
          'need_help',(select coalesce(jsonb_agg(jsonb_build_object('name',classroom.student_name(x.student_id),'weak',x.w)),'[]') from (select m.student_id,count(*) w from classroom.skill_mastery m join core.students s on s.id=m.student_id where s.section_id=c.section_id and m.score<0.4 group by m.student_id order by 2 desc limit 5) x),
          'worksheets',jsonb_build_object('assigned',(select count(*) from classroom.worksheet_assignments a join core.students s on s.id=a.student_id where s.section_id=c.section_id and a.status='assigned'),
              'submitted',(select count(*) from classroom.worksheet_assignments a join core.students s on s.id=a.student_id where s.section_id=c.section_id and a.status in ('submitted','graded','verified'))),
          'issues',(select coalesce(jsonb_agg(f.note),'[]') from classroom.lesson_flags f join classroom.class_sessions cs on cs.id=f.session_id where cs.section_id=c.section_id and f.status='open'));
        -- behaviour notes are counted only, never named, and wellbeing never enters this report
        v_content := v_content || jsonb_build_object('behaviour_notes',(select count(*) from classroom.behaviour_logs where section_id=c.section_id and at>=current_date));
        perform classroom._report(p_org,c.branch_id,'class_agent','coordinator',c.section_id,'daily',current_date,current_date,v_content,
          c.label||': '||jsonb_array_length(v_content->'sessions')||' class(es) today.',v_run);
        v_n := v_n+1; v_steps := v_steps||jsonb_build_array(jsonb_build_object('tool','report','section',c.label));
      end loop;
    elsif p_agent='coordinator_weekly' then
      for c in select distinct branch_id from classroom.classrooms where org_id=p_org and (p_branch is null or branch_id=p_branch) loop
        v_content := jsonb_build_object('week',v_week,
          'sections',(select coalesce(jsonb_agg(jsonb_build_object('label',cl.label,'pace',(select count(*) from classroom.class_sessions cs where cs.section_id=cl.section_id and cs.date>=v_week and cs.status='ended'),
              'accuracy',(select round(avg((cs.summary->>'accuracy')::numeric),2) from classroom.class_sessions cs where cs.section_id=cl.section_id and cs.date>=v_week and cs.status='ended'),
              'coverage',(select count(distinct script_id) from classroom.class_sessions cs where cs.section_id=cl.section_id and cs.status='ended')) order by cl.label),'[]') from classroom.classrooms cl where cl.branch_id=c.branch_id),
          'remedial_groups',(select coalesce(jsonb_agg(jsonb_build_object('topic',x.name,'section',x.label,'students',x.names)),'[]') from (
              select n.name,cl.label,array_agg(classroom.student_name(m.student_id)) names from classroom.skill_mastery m join classroom.syllabus_nodes n on n.id=m.node_id join core.students s on s.id=m.student_id join classroom.classrooms cl on cl.section_id=s.section_id and cl.branch_id=c.branch_id
              where m.score<0.4 group by n.name,cl.label having count(*)>=3 order by count(*) desc limit 6) x),
          'behind',(select coalesce(jsonb_agg(cl.label),'[]') from classroom.classrooms cl where cl.branch_id=c.branch_id and not exists(select 1 from classroom.class_sessions cs where cs.section_id=cl.section_id and cs.date>=v_week and cs.status='ended')),
          'risks','[]'::jsonb);
        perform classroom._report(p_org,c.branch_id,'coordinator_agent','principal',null,'weekly',current_date,current_date,v_content,'Weekly summary for the principal.',v_run);
        for v_pl in select * from jsonb_array_elements(v_content->'remedial_groups') loop
          perform classroom._decide(p_org,c.branch_id,'coordinator_agent','remedial_group','Remedial group: '||(v_pl->>'topic')||' — '||(v_pl->>'section'),'Students struggling with this topic could join a 20-minute catch-up this week.',v_pl,'coordinator','remedial:'||(v_pl->>'topic')||':'||(v_pl->>'section')||':'||current_date);
        end loop;
        for v_pl in select to_jsonb(label) from jsonb_array_elements_text(v_content->'behind') label loop
          perform classroom._decide(p_org,c.branch_id,'coordinator_agent','pace','No lessons taught this week: '||(v_pl #>> '{}'),'Consider assigning a catch-up period or a substitute mentor.',jsonb_build_object('section',v_pl),'principal','pace:'||(v_pl #>> '{}')||':'||current_date);
        end loop;
        v_n := v_n+1;
      end loop;
    elsif p_agent='principal_brief' then
      for c in select distinct branch_id from classroom.classrooms where org_id=p_org and (p_branch is null or branch_id=p_branch) loop
        v_content := jsonb_build_object('date',current_date,'classes_today',(select count(*) from classroom.class_sessions cs where cs.branch_id=c.branch_id and cs.date=current_date),
          'behind',(select coalesce(jsonb_agg(jsonb_build_object('section',cl.label,'lag','No lesson in 7 days')),'[]') from classroom.classrooms cl where cl.branch_id=c.branch_id and not exists(select 1 from classroom.class_sessions cs where cs.section_id=cl.section_id and cs.date>=v_week and cs.status='ended')),
          'at_risk',(select count(distinct m.student_id) from classroom.skill_mastery m join core.students s on s.id=m.student_id join classroom.classrooms cl on cl.section_id=s.section_id and cl.branch_id=c.branch_id where m.score<0.35),
          'open_decisions',(select count(*) from classroom.agent_decisions where org_id=p_org and status='proposed'),
          'open_flags',(select count(*) from classroom.lesson_flags where org_id=p_org and status='open'),
          'ai_cost',jsonb_build_object('month_inr',(select coalesce(sum(cost_inr),0) from classroom.ai_usage_ledger where org_id=p_org and branch_id=c.branch_id and at>=date_trunc('month',now())),'limit_inr',(select monthly_ai_limit_inr from classroom.school_settings where org_id=p_org and branch_id=c.branch_id)));
        v_content := v_content || jsonb_build_object('headline',jsonb_build_array(
          (v_content->>'classes_today')||' AI-assisted classes today',(v_content->>'at_risk')||' students need support',(v_content->>'open_decisions')||' decisions waiting for you'));
        v_txt := 'Good morning. '||(v_content->>'classes_today')||' classes today, '||(v_content->>'at_risk')||' students need support, '||(v_content->>'open_decisions')||' decisions are waiting for your approval.';
        perform classroom._report(p_org,c.branch_id,'principal_agent','principal',null,'brief',current_date,current_date,v_content,v_txt,v_run);
        v_n := v_n+1;
      end loop;
    elsif p_agent='wellbeing' then
      -- visible to counsellor/principal only; never written into agent_reports
      insert into classroom.wellbeing_flags(org_id,student_id,reason,signals,dedupe_key)
      select m.org_id,m.student_id,'Low mood check-ins',jsonb_build_object('low_checkins',count(*),'window_days',7),'mood:'||m.student_id||':'||date_trunc('week',now())::date
      from classroom.mood_checkins m where m.org_id=p_org and m.mood<=2 and m.at>now()-interval '7 days' group by m.org_id,m.student_id having count(*)>=2
      and not exists(select 1 from classroom.wellbeing_flags f where f.dedupe_key='mood:'||m.student_id||':'||date_trunc('week',now())::date);
      get diagnostics v_n = row_count;
      insert into classroom.wellbeing_flags(org_id,student_id,reason,signals,dedupe_key)
      select p_org,x.student_id,'Sudden drop in recent answers',jsonb_build_object('recent_accuracy',x.recent,'earlier_accuracy',x.earlier),'drop:'||x.student_id||':'||date_trunc('week',now())::date
      from (select m.student_id, avg(((e->>'ok')::boolean)::int) filter (where (e->>'at')::timestamptz>now()-interval '7 days') recent, avg(((e->>'ok')::boolean)::int) filter (where (e->>'at')::timestamptz<=now()-interval '7 days') earlier
            from classroom.skill_mastery m, jsonb_array_elements(m.evidence) e where m.org_id=p_org group by m.student_id) x
      where x.recent is not null and x.earlier is not null and x.earlier-x.recent>=0.4
      and not exists(select 1 from classroom.wellbeing_flags f where f.dedupe_key='drop:'||x.student_id||':'||date_trunc('week',now())::date);
    elsif p_agent='parent_digest' then
      insert into classroom.parent_messages(org_id,student_id,to_role,kind,language,body,status,dedupe_key,channel)
      select s.org_id,s.id,'parent','daily_digest',coalesce(pp.language,'en'),
        classroom.student_name(s.id)||' learned today: '||string_agg(distinct l.title,', ')||'. Open the app to watch a 3-minute replay.','held','digest:'||s.id||':'||current_date,'whatsapp'
      from classroom.class_sessions cs join classroom.lesson_scripts l on l.id=cs.script_id join core.students s on s.section_id=cs.section_id and s.deleted_at is null
      left join classroom.student_prefs pp on pp.student_id=s.id
      where cs.org_id=p_org and cs.date=current_date and cs.status='ended'
        and exists(select 1 from classroom.consent_records c where c.student_id=s.id and c.purpose='parent_whatsapp' and c.granted and c.withdrawn_at is null)
        and not exists(select 1 from classroom.parent_messages x where x.dedupe_key='digest:'||s.id||':'||current_date)
      group by s.org_id,s.id,pp.language;
      get diagnostics v_n = row_count;
    elsif p_agent='group' then
      v_content := jsonb_build_object('branches',(select coalesce(jsonb_agg(b),'[]') from jsonb_array_elements(classroom.dashboard_group(p_org)->'branches') b));
      perform classroom._report(p_org,null,'group_agent','group',null,'group',current_date,current_date,v_content,'Cross-campus benchmark.',v_run);
      v_n := 1;
    elsif p_agent='plan_week' then
      v_sec := nullif(p_args->>'section_id','')::uuid;
      for c in select * from classroom.classrooms where org_id=p_org and (v_sec is null or section_id=v_sec) and (p_branch is null or branch_id=p_branch) loop
        insert into classroom.lesson_plans(org_id,branch_id,section_id,subject,level,period_start,period_end,items,status,proposed_by)
        select c.org_id,c.branch_id,c.section_id,sub.subject,'week',current_date+(7-extract(dow from current_date)::int)%7+1,current_date+(7-extract(dow from current_date)::int)%7+5,
          coalesce((select jsonb_agg(jsonb_build_object('script_id',l.id,'title',l.title,'reason',case when m.avg is null then 'Next topic in sequence' else 'Reinforce — class average '||round(m.avg::numeric,2) end))
             from (select l2.* from classroom.lesson_scripts l2 where l2.status='checked' and l2.grade=c.grade and l2.subject=sub.subject and (l2.org_id is null or l2.org_id=c.org_id)
                   and not exists(select 1 from classroom.class_sessions cs where cs.section_id=c.section_id and cs.script_id=l2.id and cs.status='ended') order by l2.title limit 3) l
             left join lateral (select avg(sm.score) avg from classroom.skill_mastery sm join core.students st on st.id=sm.student_id and st.section_id=c.section_id where sm.node_id=l.node_id) m on true),'[]'),'proposed','class_agent'
        from (select distinct subject from classroom.lesson_scripts where status='checked' and grade=c.grade) sub
        where not exists(select 1 from classroom.lesson_plans lp where lp.section_id=c.section_id and lp.subject=sub.subject and lp.level='week' and lp.status in ('proposed','approved') and lp.period_start>current_date);
        v_n := v_n+1;
      end loop;
    elsif p_agent='nightly' then
      perform classroom._agent_exec(p_org,p_branch,'class_daily','{}','cron');
      perform classroom._agent_exec(p_org,p_branch,'wellbeing','{}','cron');
      perform classroom._agent_exec(p_org,p_branch,'parent_digest','{}','cron');
      if extract(dow from current_date)=0 then perform classroom._agent_exec(p_org,p_branch,'coordinator_weekly','{}','cron'); end if;
      perform classroom._agent_exec(p_org,p_branch,'principal_brief','{}','cron');
    end if;
    v_out := jsonb_build_object('items',v_n);
    update classroom.agent_runs set status='ok',steps=v_steps,output=v_out,finished_at=now() where id=v_run;
  exception when others then
    update classroom.agent_runs set status='failed',error=sqlerrm,finished_at=now() where id=v_run;
    v_out := jsonb_build_object('error',sqlerrm);
  end;
  return jsonb_build_object('run_id',v_run,'status',(select status from classroom.agent_runs where id=v_run),'output',v_out);
end $$;
revoke execute on function classroom._report(uuid,uuid,text,text,uuid,text,date,date,jsonb,text,uuid) from authenticated;
revoke execute on function classroom._decide(uuid,uuid,text,text,text,text,jsonb,text,text) from authenticated;
revoke execute on function classroom._agent_exec(uuid,uuid,text,jsonb,text) from authenticated;

create or replace function classroom.agent_run(p_org uuid, p_branch uuid, p_agent text, p_args jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(case when p_agent='wellbeing' then classroom.has_role(p_org,'counsellor','principal','admin')
                              else classroom.has_role(p_org,'coordinator','principal','admin') end);
  perform classroom.need(p_agent in ('class_daily','coordinator_weekly','principal_brief','wellbeing','parent_digest','group','plan_week','nightly'),'Unknown agent');
  return classroom._agent_exec(p_org,p_branch,p_agent,coalesce(p_args,'{}'),'manual');
end $$;

create or replace function classroom.decision_act(p_decision uuid, p_action text, p_note text default null) returns void language plpgsql security definer set search_path='' as $$
declare d classroom.agent_decisions;
begin
  select * into d from classroom.agent_decisions where id=p_decision;
  perform classroom.need(d.id is not null and classroom.has_role(d.org_id,d.needs_role,'principal','admin'),'This decision is waiting for '||coalesce(d.needs_role,'another role'));
  perform classroom.need(p_action in ('approve','reject'));
  update classroom.agent_decisions set status=case when p_action='approve' then 'approved' else 'rejected' end,decided_by=(select auth.uid()),decided_at=now(),decision_note=p_note where id=p_decision and status='proposed';
end $$;

create or replace function classroom.wellbeing_list(p_org uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'counsellor','principal','admin'),'This page is for the school counsellor');
  perform classroom.log_access(p_org,'read','wellbeing_flags',null);
  return (select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'student_id',f.student_id,'name',classroom.student_name(f.student_id),'section',(select cl.label from core.students s join classroom.classrooms cl on cl.section_id=s.section_id where s.id=f.student_id),'reason',f.reason,'signals',f.signals,'status',f.status,'notes',f.notes,'created_at',f.created_at) order by f.created_at desc),'[]')
    from classroom.wellbeing_flags f where f.org_id=p_org);
end $$;

create or replace function classroom.wellbeing_update(p_flag uuid, p_status text, p_notes text default null) returns void language plpgsql security definer set search_path='' as $$
declare f classroom.wellbeing_flags;
begin
  select * into f from classroom.wellbeing_flags where id=p_flag;
  perform classroom.need(f.id is not null and classroom.has_role(f.org_id,'counsellor','principal','admin'));
  update classroom.wellbeing_flags set status=p_status,notes=coalesce(p_notes,notes),handled_by=(select auth.uid()) where id=p_flag;
end $$;

-- ───────── dashboards ─────────
create or replace function classroom.dashboard_school(p_org uuid, p_branch uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'principal','admin','coordinator'));
  return jsonb_build_object(
   'kpis',jsonb_build_object('classrooms',(select count(*) from classroom.classrooms where branch_id=p_branch and active),
      'students',(select count(*) from classroom.classrooms c join core.students s on s.section_id=c.section_id and s.deleted_at is null where c.branch_id=p_branch),
      'sessions_7d',(select count(*) from classroom.class_sessions where branch_id=p_branch and date>=current_date-6 and status='ended'),
      'accuracy_7d',(select round(avg((summary->>'accuracy')::numeric),2) from classroom.class_sessions where branch_id=p_branch and date>=current_date-6 and status='ended'),
      'worksheets_pct',(select round(100.0*count(*) filter (where a.status<>'assigned')/nullif(count(*),0)) from classroom.worksheet_assignments a join core.students s on s.id=a.student_id join classroom.classrooms c on c.section_id=s.section_id and c.branch_id=p_branch),
      'lessons_checked',(select count(*) from classroom.lesson_scripts where status='checked' and (org_id=p_org or org_id is null)),
      'open_flags',(select count(*) from classroom.lesson_flags where org_id=p_org and status='open'),
      'open_decisions',(select count(*) from classroom.agent_decisions where org_id=p_org and status='proposed')),
   'sections',(select coalesce(jsonb_agg(jsonb_build_object('label',c.label,'sessions',(select count(*) from classroom.class_sessions cs where cs.section_id=c.section_id and cs.status='ended' and cs.date>=current_date-29),
        'accuracy',(select round(avg((cs.summary->>'accuracy')::numeric),2) from classroom.class_sessions cs where cs.section_id=c.section_id and cs.status='ended' and cs.date>=current_date-29),
        'coverage',(select count(distinct script_id) from classroom.class_sessions cs where cs.section_id=c.section_id and cs.status='ended')) order by c.label),'[]') from classroom.classrooms c where c.branch_id=p_branch),
   'trend',(select coalesce(jsonb_agg(jsonb_build_object('day',d,'accuracy',a) order by d),'[]') from (select date d,round(avg((summary->>'accuracy')::numeric),2) a from classroom.class_sessions where branch_id=p_branch and status='ended' and date>=current_date-29 group by date) t));
end $$;

create or replace function classroom.dashboard_group(p_org uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'principal','admin','coordinator'));
  return jsonb_build_object('branches',(select coalesce(jsonb_agg(jsonb_build_object('branch_id',b.id,'name',b.name,'enabled',coalesce(s.enabled,false),
     'classrooms',(select count(*) from classroom.classrooms c where c.branch_id=b.id and c.active),
     'students',(select count(*) from classroom.classrooms c join core.students st on st.section_id=c.section_id and st.deleted_at is null where c.branch_id=b.id),
     'syllabus_pace',(select round(count(distinct cs.script_id)::numeric/nullif((select count(*) from classroom.syllabus_nodes n where n.kind='topic'),0),3) from classroom.class_sessions cs where cs.branch_id=b.id and cs.status='ended'),
     'accuracy',(select round(avg((summary->>'accuracy')::numeric),2) from classroom.class_sessions where branch_id=b.id and status='ended' and date>=current_date-29),
     'attendance',null,
     'ai_cost_inr',(select coalesce(sum(cost_inr),0) from classroom.ai_usage_ledger where branch_id=b.id and at>=date_trunc('month',now())),
     'sessions_30d',(select count(*) from classroom.class_sessions where branch_id=b.id and status='ended' and date>=current_date-29)) order by b.name),'[]')
   from core.branches b left join classroom.school_settings s on s.branch_id=b.id where b.org_id=p_org and b.active));
end $$;

create or replace function classroom.parent_messages_list(p_org uuid, p_student uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'principal','admin','coordinator','mentor') or (p_student is not null and classroom.can_student(p_student)));
  return (select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'student_id',m.student_id,'name',classroom.student_name(m.student_id),'to_role',m.to_role,'kind',m.kind,'language',m.language,'body',m.body,'status',m.status,'created_at',m.created_at) order by m.created_at desc),'[]')
    from (select * from classroom.parent_messages where org_id=p_org and (p_student is null or student_id=p_student) order by created_at desc limit 200) m);
end $$;

-- ───────── consent, cost, billing ─────────
create or replace function classroom.consent_list(p_section uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.staff_section(p_section));
  return (select coalesce(jsonb_agg(jsonb_build_object('student_id',s.id,'name',classroom.student_name(s.id),'consents',
      (select coalesce(jsonb_object_agg(c.purpose,jsonb_build_object('granted',c.granted and c.withdrawn_at is null,'at',coalesce(c.withdrawn_at,c.granted_at),'source',c.source)),'{}')
         from (select distinct on (purpose) * from classroom.consent_records where student_id=s.id order by purpose,granted_at desc) c)) order by s.roll_no,s.first_name),'[]')
    from core.students s where s.section_id=p_section and s.deleted_at is null);
end $$;

create or replace function classroom.consent_set(p_student uuid, p_purpose text, p_granted boolean, p_source text default 'paper_form') returns void language plpgsql security definer set search_path='' as $$
declare st core.students;
begin
  select * into st from core.students where id=p_student;
  perform classroom.need(classroom.staff_student(p_student) and classroom.has_role(st.org_id,'principal','admin','coordinator','mentor') or classroom.my_student(p_student) is false and exists(select 1 from classroom.role_grants g where g.user_id=(select auth.uid()) and g.role='parent' and g.student_id=p_student and g.revoked_at is null));
  insert into classroom.consent_records(org_id,student_id,purpose,granted,wording_version,source,recorded_by,withdrawn_at) values (st.org_id,p_student,p_purpose,p_granted,'v1',p_source,(select auth.uid()),case when p_granted then null else now() end);
  perform classroom.log_access(st.org_id,'write','consent',p_student,p_student,jsonb_build_object('purpose',p_purpose,'granted',p_granted));
end $$;

create or replace function classroom.cost_dashboard(p_org uuid, p_branch uuid, p_month text) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_start timestamptz := (p_month||'-01')::timestamptz; v_end timestamptz := ((p_month||'-01')::date + interval '1 month'); s classroom.school_settings;
begin
  perform classroom.need(classroom.has_role(p_org,'principal','admin','coordinator'));
  select * into s from classroom.school_settings where org_id=p_org and branch_id=p_branch;
  return jsonb_build_object('month',p_month,'total_inr',(select coalesce(sum(cost_inr),0) from classroom.ai_usage_ledger where org_id=p_org and branch_id=p_branch and at>=v_start and at<v_end),
   'limit_inr',coalesce(s.monthly_ai_limit_inr,0),'daily_alert_inr',coalesce(s.daily_ai_alert_inr,0),
   'by_feature',(select coalesce(jsonb_agg(jsonb_build_object('feature',feature,'cost_inr',round(sum(cost_inr),2),'calls',count(*),'cached',count(*) filter (where cached))),'[]') from classroom.ai_usage_ledger where org_id=p_org and branch_id=p_branch and at>=v_start and at<v_end group by feature),
   'by_provider',(select coalesce(jsonb_agg(jsonb_build_object('provider',provider,'cost_inr',round(sum(cost_inr),2))),'[]') from classroom.ai_usage_ledger where org_id=p_org and branch_id=p_branch and at>=v_start and at<v_end group by provider),
   'by_classroom',(select coalesce(jsonb_agg(jsonb_build_object('classroom_id',c.id,'label',c.label,'cost_inr',round(coalesce(x.cost,0),2),'per_student_inr',round(coalesce(x.cost,0)/greatest((select count(*) from core.students st where st.section_id=c.section_id and st.deleted_at is null),1),2),'over_limit',coalesce(x.cost,0)>coalesce(s.monthly_ai_limit_inr,1e9)/greatest((select count(*) from classroom.classrooms where branch_id=p_branch),1)) order by c.label),'[]')
      from classroom.classrooms c left join (select classroom_id,sum(cost_inr) cost from classroom.ai_usage_ledger where org_id=p_org and at>=v_start and at<v_end group by classroom_id) x on x.classroom_id=c.id where c.branch_id=p_branch),
   'by_day',(select coalesce(jsonb_agg(jsonb_build_object('day',d,'cost_inr',round(cost,2),'alert',cost>coalesce(s.daily_ai_alert_inr,1e9)) order by d),'[]') from (select (at at time zone 'Asia/Kolkata')::date d,sum(cost_inr) cost from classroom.ai_usage_ledger where org_id=p_org and branch_id=p_branch and at>=v_start and at<v_end group by 1) z));
end $$;

create or replace function classroom.billing_summary(p_org uuid, p_month text) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_lines jsonb; v_add jsonb; v_total bigint;
begin
  perform classroom.need(classroom.has_role(p_org,'principal','admin'));
  select coalesce(jsonb_agg(jsonb_build_object('branch',b.name,'plan',s.plan,'students',n,'unit_paise',s.price_per_student_paise,'amount_paise',n*s.price_per_student_paise)),'[]'), coalesce(sum(n*s.price_per_student_paise),0)
    into v_lines,v_total from classroom.school_settings s join core.branches b on b.id=s.branch_id
    cross join lateral (select count(*)::bigint n from classroom.classrooms c join core.students st on st.section_id=c.section_id and st.deleted_at is null where c.branch_id=s.branch_id and c.active) q
    where s.org_id=p_org and s.enabled;
  select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'count',n,'amount_paise',amt)),'[]'), v_total+coalesce(sum(amt),0) into v_add,v_total from (select kind,count(*) n,sum(price_paise)::bigint amt from classroom.addon_subscriptions where org_id=p_org and status='active' group by kind) a;
  return jsonb_build_object('month',p_month,'lines',v_lines,'addons',v_add,'total_paise',v_total);
end $$;

create or replace function classroom.addon_set(p_org uuid, p_kind text, p_student uuid default null, p_classroom uuid default null, p_on boolean default true) returns void language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'principal','admin'));
  if p_on then
    insert into classroom.addon_subscriptions(org_id,kind,student_id,classroom_id,price_paise,status,created_by)
    select p_org,p_kind,p_student,p_classroom,case p_kind when 'home_tutor' then 29900 when 'photoreal_avatar' then 500000 else 9900 end,'active',(select auth.uid())
    where not exists(select 1 from classroom.addon_subscriptions where org_id=p_org and kind=p_kind and status='active' and student_id is not distinct from p_student and classroom_id is not distinct from p_classroom);
  else
    update classroom.addon_subscriptions set status='cancelled',ended_on=current_date where org_id=p_org and kind=p_kind and status='active' and student_id is not distinct from p_student and classroom_id is not distinct from p_classroom;
  end if;
end $$;

-- ───────── privacy: access log, requests, export, inspection ─────────
create or replace function classroom.access_log_list(p_org uuid, p_student uuid default null, p_limit int default 200) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'principal','admin') or (p_student is not null and classroom.can_student(p_student) and exists(select 1 from classroom.role_grants g where g.user_id=(select auth.uid()) and g.role='parent' and g.student_id=p_student and g.revoked_at is null)));
  return (select coalesce(jsonb_agg(jsonb_build_object('at',l.at,'email',u.email,'role',l.role,'action',l.action,'entity',l.entity,'student',classroom.student_name(l.student_id)) order by l.at desc),'[]')
    from (select * from classroom.access_log where org_id=p_org and (p_student is null or student_id=p_student) order by at desc limit least(p_limit,500)) l left join auth.users u on u.id=l.user_id);
end $$;

create or replace function classroom.data_request_create(p_student uuid, p_kind text) returns uuid language plpgsql security definer set search_path='' as $$
declare st core.students; v_id uuid;
begin
  select * into st from core.students where id=p_student;
  perform classroom.need(exists(select 1 from classroom.role_grants g where g.user_id=(select auth.uid()) and g.student_id=p_student and g.role in ('parent','student') and g.revoked_at is null) or classroom.has_role(st.org_id,'principal','admin'));
  insert into classroom.data_requests(org_id,student_id,requested_by,kind) values (st.org_id,p_student,(select auth.uid()),p_kind) returning id into v_id;
  perform classroom.log_access(st.org_id,'write','data_request',v_id,p_student,jsonb_build_object('kind',p_kind));
  return v_id;
end $$;

create or replace function classroom.data_requests_list(p_org uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'principal','admin'));
  return (select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'student_id',r.student_id,'name',classroom.student_name(r.student_id),'kind',r.kind,'status',r.status,'created_at',r.created_at) order by r.created_at desc),'[]') from classroom.data_requests r where r.org_id=p_org);
end $$;

create or replace function classroom.data_export(p_student uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare st core.students;
begin
  select * into st from core.students where id=p_student;
  perform classroom.need(classroom.can_student(p_student));
  perform classroom.log_access(st.org_id,'export','student_data',p_student,p_student);
  return jsonb_build_object('student',jsonb_build_object('id',st.id,'name',classroom.student_name(st.id)),'generated_at',now(),
    'counts',jsonb_build_object('notes',(select count(*) from classroom.notes where student_id=p_student),'submissions',(select count(*) from classroom.submissions where student_id=p_student),'poll_answers',(select count(*) from classroom.poll_responses where student_id=p_student and not coalesce(simulated,false)),
       'skills',(select count(*) from classroom.skill_mastery where student_id=p_student),'exam_sessions',(select count(*) from classroom.exam_sessions where student_id=p_student),'tutor_threads',(select count(*) from classroom.doubt_threads where student_id=p_student),'consents',(select count(*) from classroom.consent_records where student_id=p_student)),
    'prefs',(select to_jsonb(p) - 'org_id' from classroom.student_prefs p where student_id=p_student),
    'notes',(select coalesce(jsonb_agg(jsonb_build_object('title',title,'kind',kind,'subject',subject,'created_at',created_at,'text',text_index)),'[]') from classroom.notes where student_id=p_student),
    'submissions',(select coalesce(jsonb_agg(jsonb_build_object('submitted_at',submitted_at,'marks',coalesce(final_marks,ai_marks),'max',max_marks)),'[]') from classroom.submissions where student_id=p_student),
    'skills',(select coalesce(jsonb_agg(jsonb_build_object('node',(select name from classroom.syllabus_nodes where id=node_id),'score',score,'attempts',attempts)),'[]') from classroom.skill_mastery where student_id=p_student),
    'exams',(select coalesce(jsonb_agg(jsonb_build_object('exam',(select title from classroom.exams where id=exam_id),'marks',final_marks,'max',max_marks)),'[]') from classroom.exam_sessions where student_id=p_student),
    'consents',(select coalesce(jsonb_agg(jsonb_build_object('purpose',purpose,'granted',granted,'at',granted_at,'withdrawn_at',withdrawn_at)),'[]') from classroom.consent_records where student_id=p_student));
end $$;

create or replace function classroom.data_request_handle(p_request uuid, p_action text) returns jsonb language plpgsql security definer set search_path='' as $$
declare r classroom.data_requests; v_res jsonb;
begin
  select * into r from classroom.data_requests where id=p_request;
  perform classroom.need(r.id is not null and classroom.has_role(r.org_id,'principal','admin'));
  perform classroom.need(p_action in ('approve','reject'));
  if p_action='reject' then update classroom.data_requests set status='rejected',handled_by=(select auth.uid()),completed_at=now() where id=p_request; return jsonb_build_object('status','rejected'); end if;
  if r.kind='export' then
    update classroom.data_requests set status='done',handled_by=(select auth.uid()),completed_at=now() where id=p_request;
    return jsonb_build_object('status','done','export',classroom.data_export(r.student_id));
  end if;
  -- deletion: removes the child's Classroom learning data; keeps audit trail and the request itself
  delete from classroom.notes where student_id=r.student_id;
  delete from classroom.submissions where student_id=r.student_id;
  delete from classroom.worksheet_assignments where student_id=r.student_id;
  delete from classroom.poll_responses where student_id=r.student_id;
  delete from classroom.skill_mastery where student_id=r.student_id;
  delete from classroom.error_patterns where student_id=r.student_id;
  delete from classroom.practice_goals where student_id=r.student_id;
  delete from classroom.revision_plans where student_id=r.student_id;
  delete from classroom.exam_sessions where student_id=r.student_id;
  delete from classroom.report_card_drafts where student_id=r.student_id;
  delete from classroom.gradebook_entries where student_id=r.student_id;
  delete from classroom.mood_checkins where student_id=r.student_id;
  delete from classroom.behaviour_logs where student_id=r.student_id;
  delete from classroom.wellbeing_flags where student_id=r.student_id;
  delete from classroom.parent_messages where student_id=r.student_id;
  delete from classroom.lost_signals where student_id=r.student_id;
  delete from classroom.hand_raises where student_id=r.student_id;
  delete from classroom.cold_calls where student_id=r.student_id;
  delete from classroom.doubt_messages where thread_id in (select id from classroom.doubt_threads where student_id=r.student_id);
  delete from classroom.doubt_threads where student_id=r.student_id;
  delete from classroom.student_stats where student_id=r.student_id;
  delete from classroom.student_prefs where student_id=r.student_id;
  update classroom.data_requests set status='done',handled_by=(select auth.uid()),completed_at=now(),result=jsonb_build_object('deleted',true) where id=p_request;
  perform classroom.log_access(r.org_id,'delete','student_data',r.student_id,r.student_id);
  return jsonb_build_object('status','done','deleted',true);
end $$;

create or replace function classroom.inspection_report(p_org uuid, p_branch uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'principal','admin'));
  perform classroom.log_access(p_org,'export','inspection_report',p_branch);
  return jsonb_build_object('generated_at',now(),'campus',(select name from core.branches where id=p_branch),
   'staff',(select coalesce(jsonb_agg(jsonb_build_object('role',g.role,'email',u.email)),'[]') from classroom.role_grants g left join auth.users u on u.id=g.user_id where g.org_id=p_org and g.revoked_at is null and g.role not in ('student','parent')),
   'syllabus_coverage',(select coalesce(jsonb_agg(jsonb_build_object('class',c.label,'subject',x.subject,'topics_taught',x.taught,'topics_in_syllabus',(select count(*) from classroom.syllabus_nodes n where n.kind='topic' and n.grade=c.grade and n.board=c.board and n.subject=x.subject))),'[]')
      from classroom.classrooms c cross join lateral (select cs.subject,count(distinct cs.script_id) taught from classroom.class_sessions cs where cs.section_id=c.section_id and cs.status='ended' and cs.subject is not null group by cs.subject) x where c.branch_id=p_branch),
   'assessments',(select coalesce(jsonb_agg(jsonb_build_object('title',e.title,'subject',e.subject,'status',e.status,'date',e.starts_at,'sat',(select count(*) from classroom.exam_sessions s where s.exam_id=e.id and s.status<>'in_progress'))),'[]') from classroom.exams e where e.branch_id=p_branch),
   'lesson_checking',(select coalesce(jsonb_agg(jsonb_build_object('title',l.title,'grade',l.grade,'subject',l.subject,'version',l.version,'checked_at',l.checked_at,'checked_by',(select email from auth.users where id=l.checked_by))),'[]') from classroom.lesson_scripts l where l.status='checked' and (l.org_id=p_org or l.org_id is null)),
   'safety_and_consent',jsonb_build_object('camera_mode',(select camera_mode from classroom.school_settings where org_id=p_org and branch_id=p_branch),'consents_recorded',(select count(*) from classroom.consent_records where org_id=p_org and granted),'access_log_entries',(select count(*) from classroom.access_log where org_id=p_org),'open_wrong_statement_flags',(select count(*) from classroom.lesson_flags where org_id=p_org and status='open')),
   'ai_usage_policy',jsonb_build_object('statement','Only lessons checked by a teacher are taught. AI answers cite the checked lesson or are flagged to the mentor. A human mentor is present in every class. Student data stays in India (Mumbai region) and is never used for advertising or sold.'));
end $$;

create or replace function classroom.parent_home(p_student uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare st core.students; c classroom.classrooms;
begin
  select * into st from core.students where id=p_student;
  perform classroom.need(classroom.can_student(p_student));
  select * into c from classroom.classrooms where section_id=st.section_id;
  perform classroom.log_access(st.org_id,'read','parent_home',p_student,p_student);
  return jsonb_build_object('student',jsonb_build_object('id',st.id,'name',classroom.student_name(st.id),'section',c.label,'grade',c.grade),
   'today',(select coalesce(jsonb_agg(jsonb_build_object('session_id',cs.id,'script_id',cs.script_id,'section_id',cs.section_id,'title',l.title,'subject',cs.subject,'date',cs.date,'dinner',coalesce(l.script->'dinner','[]'),'recap',coalesce(l.script->'recap'->'points','[]')) order by cs.date desc,cs.started_at desc),'[]')
      from classroom.class_sessions cs join classroom.lesson_scripts l on l.id=cs.script_id where cs.section_id=st.section_id and cs.status='ended' and cs.date>=current_date-3),
   'progress',(select coalesce(jsonb_agg(jsonb_build_object('subject',x.subject,'mastered',x.m,'shaky',x.s,'weak',x.w)),'[]') from (
      select n.subject,count(*) filter (where sm.score>=0.75) m,count(*) filter (where sm.score>=0.45 and sm.score<0.75) s,count(*) filter (where sm.score<0.45) w from classroom.skill_mastery sm join classroom.syllabus_nodes n on n.id=sm.node_id where sm.student_id=p_student group by n.subject) x),
   'messages',(select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'body',body,'created_at',created_at,'language',language) order by created_at desc),'[]') from (select * from classroom.parent_messages where student_id=p_student order by created_at desc limit 20) m),
   'addons',jsonb_build_object('home_tutor',coalesce((select home_tutor from classroom.school_settings where org_id=st.org_id and branch_id=st.branch_id),false) or exists(select 1 from classroom.addon_subscriptions a where a.student_id=p_student and a.kind='home_tutor' and a.status='active')),
   'requests',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'kind',kind,'status',status,'created_at',created_at) order by created_at desc),'[]') from classroom.data_requests where student_id=p_student));
end $$;

-- ───────── exposure ─────────
grant select on all tables in schema classroom to service_role;
alter role authenticator set pgrst.db_schemas = 'public, graphql_public, core, erp, audit, classroom';
notify pgrst, 'reload config';
;
