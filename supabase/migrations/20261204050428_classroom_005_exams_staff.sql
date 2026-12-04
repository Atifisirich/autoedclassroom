
create or replace function classroom.exam_paper(p_questions jsonb, p_seed int, p_sq boolean, p_so boolean) returns jsonb language sql immutable set search_path='' as $$
  select coalesce(jsonb_agg(
    case when p_so and jsonb_typeof(q->'options')='array' then
      jsonb_set(classroom.sanitize_question(q),'{options}',(select jsonb_agg(o order by md5(p_seed::text||(q->>'id')||(o #>> '{}'))) from jsonb_array_elements(q->'options') o))
    else classroom.sanitize_question(q) end
    order by case when p_sq then md5(p_seed::text||(q->>'id')) else lpad(ord::text,6,'0') end),'[]')
  from jsonb_array_elements(p_questions) with ordinality as t(q,ord) $$;
revoke execute on function classroom.exam_paper(jsonb,int,boolean,boolean) from authenticated;

create or replace function classroom.exam_start(p_exam uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare e classroom.exams; v_student uuid; es classroom.exam_sessions; v_extra int; v_deadline timestamptz; v_prefs classroom.student_prefs;
begin
  select * into e from classroom.exams where id=p_exam;
  perform classroom.need(e.id is not null,'Exam not found');
  v_student := classroom.me_student(e.section_id);
  perform classroom.need(v_student is not null,'This exam is not for you');
  perform classroom.need(e.status='live','This exam is not open right now');
  perform classroom.need(e.ends_at is null or now()<=e.ends_at,'This exam has closed');
  select * into es from classroom.exam_sessions where exam_id=p_exam and student_id=v_student;
  if es.id is not null and es.status<>'in_progress' then raise exception 'You have already submitted this exam' using errcode='42501'; end if;
  if es.id is null then
    select * into v_prefs from classroom.student_prefs where student_id=v_student;
    v_extra := coalesce(v_prefs.extra_time_pct,0);
    v_deadline := now() + make_interval(mins => ceil(e.duration_min*(100+v_extra)/100.0)::int);
    if e.ends_at is not null then v_deadline := least(v_deadline,e.ends_at + interval '5 minutes'); end if;
    insert into classroom.exam_sessions(org_id,exam_id,student_id,seed,started_at,deadline,answers,proctor_events,status,max_marks)
    values (e.org_id,p_exam,v_student,floor(random()*1000000)::int,now(),v_deadline,'{}','[]','in_progress',(select coalesce(sum((q->>'marks')::numeric),0) from jsonb_array_elements(e.questions) q))
    returning * into es;
  else
    update classroom.exam_sessions set proctor_events=proctor_events||jsonb_build_array(jsonb_build_object('kind','resume','at',now())) where id=es.id;
  end if;
  perform classroom.log_access(e.org_id,'read','exam_paper',e.id,v_student);
  return jsonb_build_object('exam_session_id',es.id,
    'exam',jsonb_build_object('id',e.id,'title',e.title,'subject',e.subject,'duration_min',e.duration_min,'settings',coalesce(e.settings,'{}'::jsonb)),
    'questions',classroom.exam_paper(e.questions,es.seed,coalesce((e.settings->>'shuffle_questions')::boolean,true),coalesce((e.settings->>'shuffle_options')::boolean,true)),
    'answers',coalesce(es.answers,'{}'::jsonb),'deadline',es.deadline,'seat',es.seat,'status',es.status);
end $$;

create or replace function classroom.exam_save(p_exam_session uuid, p_answers jsonb) returns void language plpgsql security definer set search_path='' as $$
declare es classroom.exam_sessions;
begin
  select * into es from classroom.exam_sessions where id=p_exam_session;
  perform classroom.need(es.id is not null and classroom.my_student(es.student_id));
  if es.status='in_progress' and now()<=es.deadline+interval '90 seconds' then
    update classroom.exam_sessions set answers=coalesce(p_answers,answers) where id=p_exam_session;
  end if;
end $$;

create or replace function classroom.exam_event(p_exam_session uuid, p_kind text, p_detail jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare es classroom.exam_sessions; e classroom.exams; v_limit int; v_count int; v_store boolean := true; v_cam text;
begin
  select * into es from classroom.exam_sessions where id=p_exam_session;
  perform classroom.need(es.id is not null and classroom.my_student(es.student_id));
  select * into e from classroom.exams where id=es.exam_id;
  v_limit := coalesce((e.settings->>'max_tab_switches')::int,3);
  if p_kind='snapshot' then
    select camera_mode into v_cam from classroom.school_settings where org_id=e.org_id and branch_id=e.branch_id;
    v_store := coalesce((e.settings->>'camera_snapshots')::boolean,false) and coalesce(v_cam,'off')<>'off'
      and exists(select 1 from classroom.consent_records c where c.student_id=es.student_id and c.purpose='exam_camera' and c.granted and c.withdrawn_at is null);
  end if;
  if v_store and es.status='in_progress' then
    update classroom.exam_sessions set proctor_events=proctor_events||jsonb_build_array(jsonb_build_object('kind',p_kind,'at',now(),'detail',case when p_kind='snapshot' then jsonb_build_object('thumb',left(p_detail->>'thumb',20000)) else coalesce(p_detail,'{}'::jsonb) end)) where id=p_exam_session;
  end if;
  select count(*) into v_count from classroom.exam_sessions s, jsonb_array_elements(s.proctor_events) ev where s.id=p_exam_session and ev->>'kind' in ('tab_switch','blur','fullscreen_exit','paste');
  return jsonb_build_object('count',v_count,'limit',v_limit);
end $$;

create or replace function classroom.exam_list(p_section uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.staff_section(p_section));
  return (select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'title',e.title,'subject',e.subject,'section_id',e.section_id,'duration_min',e.duration_min,'starts_at',e.starts_at,'ends_at',e.ends_at,'status',e.status,
    'n_questions',jsonb_array_length(e.questions),'max_marks',(select coalesce(sum((q->>'marks')::numeric),0) from jsonb_array_elements(e.questions) q),'term',e.term,'settings',e.settings,
    'counts',jsonb_build_object('started',(select count(*) from classroom.exam_sessions s where s.exam_id=e.id),'submitted',(select count(*) from classroom.exam_sessions s where s.exam_id=e.id and s.status<>'in_progress'),
      'needs_verify',(select count(*) from classroom.exam_sessions s where s.exam_id=e.id and s.needs_verify))) order by e.created_at desc),'[]')
    from classroom.exams e where e.section_id=p_section);
end $$;

create or replace function classroom.exam_create(p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare c classroom.classrooms; v_id uuid; v_q jsonb;
begin
  select * into c from classroom.classrooms where section_id=(p->>'section_id')::uuid;
  perform classroom.need(c.id is not null and classroom.has_role(c.org_id,'mentor','coordinator','principal','admin') and classroom.staff_section(c.section_id));
  select coalesce(jsonb_agg(case when q ? 'id' then q else q||jsonb_build_object('id','q'||ord) end order by ord),'[]') into v_q from jsonb_array_elements(p->'questions') with ordinality t(q,ord);
  insert into classroom.exams(org_id,branch_id,section_id,subject,title,term,questions,duration_min,starts_at,settings,created_by)
  values (c.org_id,c.branch_id,c.section_id,p->>'subject',p->>'title',p->>'term',v_q,coalesce((p->>'duration_min')::int,45),nullif(p->>'starts_at','')::timestamptz,coalesce(p->'settings','{}'::jsonb),(select auth.uid())) returning id into v_id;
  perform classroom.log_access(c.org_id,'write','exam',v_id);
  return v_id;
end $$;

create or replace function classroom.exam_draft(p_section uuid, p_subject text, p_nodes uuid[] default null, p_n int default 10) returns jsonb language plpgsql security definer set search_path='' as $$
declare c classroom.classrooms; r jsonb;
begin
  perform classroom.need(classroom.staff_section(p_section));
  select * into c from classroom.classrooms where section_id=p_section;
  select coalesce(jsonb_agg(q||jsonb_build_object('id','q'||rn) order by rn),'[]') into r from (
    select q, row_number() over () rn from (
      select q from (
        select je.value q from classroom.lesson_scripts l, jsonb_each(coalesce(l.script->'questions','{}'::jsonb)||coalesce(l.script->'worksheetQuestions','{}'::jsonb)) je
        where l.status='checked' and l.grade=c.grade and l.subject=p_subject and (l.org_id is null or l.org_id=c.org_id) and (p_nodes is null or l.node_id=any(p_nodes))
        union all
        select b.question from classroom.question_bank b where b.grade=c.grade and b.subject=p_subject and (b.org_id is null or b.org_id=c.org_id) and (p_nodes is null or b.node_id=any(p_nodes))
      ) u order by random() limit greatest(1,least(p_n,60))) z) y;
  return r;
end $$;

create or replace function classroom.exam_set_status(p_exam uuid, p_status text) returns void language plpgsql security definer set search_path='' as $$
declare e classroom.exams;
begin
  select * into e from classroom.exams where id=p_exam;
  perform classroom.need(e.id is not null and classroom.has_role(e.org_id,'mentor','coordinator','principal','admin') and classroom.staff_section(e.section_id));
  perform classroom.need(p_status in ('scheduled','live','closed'));
  perform classroom.need(not (p_status='live' and jsonb_array_length(e.questions)=0),'Add questions first');
  perform classroom.need(e.status<>'results_released','Results are already released');
  update classroom.exams set status=p_status,starts_at=case when p_status='live' and starts_at is null then now() else starts_at end where id=p_exam;
  if p_status='closed' then
    update classroom.exam_sessions set status='submitted',submitted_at=coalesce(submitted_at,now()),auto_submitted=true,needs_verify=true where exam_id=p_exam and status='in_progress' and deadline<now();
  end if;
end $$;

create or replace function classroom.exam_review(p_exam uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare e classroom.exams;
begin
  select * into e from classroom.exams where id=p_exam;
  perform classroom.need(e.id is not null and classroom.staff_section(e.section_id));
  perform classroom.log_access(e.org_id,'read','exam_review',p_exam);
  return jsonb_build_object('exam',to_jsonb(e),
    'sessions',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'student_id',s.student_id,'name',classroom.student_name(s.student_id),'status',s.status,'answers',coalesce(s.answers,'{}'),'ai_marks',s.ai_marks,'teacher_marks',coalesce(s.teacher_marks,'{}'),
        'final_marks',s.final_marks,'max_marks',s.max_marks,'needs_verify',coalesce(s.needs_verify,false),'proctor_events',coalesce(s.proctor_events,'[]'),'auto_submitted',coalesce(s.auto_submitted,false)) order by classroom.student_name(s.student_id)),'[]') from classroom.exam_sessions s where s.exam_id=p_exam),
    'analysis',(select coalesce(jsonb_agg(jsonb_build_object('id',q->>'id','text',q->>'text','n',x.n,'accuracy',x.acc) order by ord),'[]')
      from jsonb_array_elements(e.questions) with ordinality t(q,ord)
      cross join lateral (select count(*)::int n, round(avg(m/nullif((q->>'marks')::numeric,0))::numeric,2) acc from (
        select coalesce((s.teacher_marks->>(q->>'id'))::numeric,(select (r->>'marks')::numeric from jsonb_array_elements(coalesce(s.ai_marks->'results','[]'::jsonb)) r where r->>'id'=q->>'id' limit 1)) m
        from classroom.exam_sessions s where s.exam_id=p_exam and s.status<>'in_progress') mm where m is not null) x));
end $$;

create or replace function classroom.exam_verify(p_exam_session uuid, p_marks jsonb) returns void language plpgsql security definer set search_path='' as $$
declare es classroom.exam_sessions; e classroom.exams; v_tm jsonb; v_final numeric; v_open boolean;
begin
  select * into es from classroom.exam_sessions where id=p_exam_session;
  select * into e from classroom.exams where id=es.exam_id;
  perform classroom.need(es.id is not null and classroom.has_role(e.org_id,'mentor','coordinator','principal','admin') and classroom.staff_section(e.section_id));
  v_tm := coalesce(es.teacher_marks,'{}'::jsonb)||coalesce(p_marks,'{}'::jsonb);
  select coalesce(sum(coalesce((v_tm->>(r->>'id'))::numeric,(r->>'marks')::numeric)),0),
         coalesce(bool_or(coalesce((r->>'needsReview')::boolean,false) and not (v_tm ? (r->>'id'))),false)
    into v_final,v_open from jsonb_array_elements(coalesce(es.ai_marks->'results','[]'::jsonb)) r;
  update classroom.exam_sessions set teacher_marks=v_tm,final_marks=v_final,needs_verify=v_open,verified_by=(select auth.uid()),verified_at=now(),status=case when v_open then status else 'verified' end where id=p_exam_session;
  perform classroom.log_access(e.org_id,'write','exam_verify',p_exam_session,es.student_id);
end $$;

create or replace function classroom.exam_release(p_exam uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare e classroom.exams; s record; v_n int := 0; v_term text; v_pct numeric; v_remark text; v_name text;
begin
  select * into e from classroom.exams where id=p_exam;
  perform classroom.need(e.id is not null and classroom.has_role(e.org_id,'coordinator','principal','admin','mentor') and classroom.staff_section(e.section_id));
  perform classroom.need(not exists(select 1 from classroom.exam_sessions where exam_id=p_exam and needs_verify),'Some long answers still need a teacher check before results can be released');
  perform classroom.need(e.status in ('closed','live'),'Close the exam before releasing results');
  v_term := coalesce(e.term,'Term');
  for s in select * from classroom.exam_sessions where exam_id=p_exam and final_marks is not null loop
    v_n := v_n+1;
    v_pct := round(100*s.final_marks/nullif(s.max_marks,0));
    v_name := split_part(classroom.student_name(s.student_id),' ',1);
    v_remark := v_name||' scored '||coalesce(v_pct::text,'0')||'% in '||e.subject||'. '||
      case when v_pct>=85 then 'Excellent understanding; ready for extension work.' when v_pct>=65 then 'Solid understanding with room to polish a few topics.' when v_pct>=40 then 'Understanding is developing; regular short practice will help.' else 'Needs focused support; a catch-up plan is recommended.' end;
    insert into classroom.report_card_drafts(org_id,student_id,section_id,term,marks,ai_remark)
    values (e.org_id,s.student_id,e.section_id,v_term,jsonb_build_array(jsonb_build_object('exam_id',e.id,'subject',e.subject,'title',e.title,'marks',s.final_marks,'max',s.max_marks,'pct',v_pct)),v_remark)
    on conflict (student_id,term) do update set marks=(select coalesce(jsonb_agg(m),'[]') from jsonb_array_elements(classroom.report_card_drafts.marks) m where m->>'exam_id'<>e.id::text)||excluded.marks,
      ai_remark=excluded.ai_remark;
    if not exists(select 1 from classroom.gradebook_entries g where g.source='exam' and g.ref_id=s.id) then
      insert into classroom.gradebook_entries(org_id,section_id,student_id,subject,source,ref_id,title,marks,max_marks,date) values (e.org_id,e.section_id,s.student_id,e.subject,'exam',s.id,e.title,s.final_marks,s.max_marks,current_date);
    end if;
  end loop;
  update classroom.exams set status='results_released',released_by=(select auth.uid()),released_at=now() where id=p_exam;
  perform classroom.log_access(e.org_id,'write','exam_release',p_exam);
  return jsonb_build_object('released',v_n);
end $$;

create or replace function classroom.report_cards(p_section uuid, p_term text) returns jsonb language plpgsql security definer set search_path='' as $$
declare c classroom.classrooms;
begin
  perform classroom.need(classroom.staff_section(p_section));
  select * into c from classroom.classrooms where section_id=p_section;
  perform classroom.log_access(c.org_id,'read','report_cards',p_section);
  return (select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'student_id',r.student_id,'name',classroom.student_name(r.student_id),'term',r.term,'marks',coalesce(r.marks,'[]'),'ai_remark',r.ai_remark,'mentor_remark',r.mentor_remark,'principal_remark',r.principal_remark,'status',r.status) order by classroom.student_name(r.student_id)),'[]')
    from classroom.report_card_drafts r where r.section_id=p_section and r.term=p_term);
end $$;

create or replace function classroom.report_card_save(p_id uuid, p_patch jsonb) returns void language plpgsql security definer set search_path='' as $$
declare r classroom.report_card_drafts; v_signer boolean;
begin
  select * into r from classroom.report_card_drafts where id=p_id;
  perform classroom.need(r.id is not null and classroom.staff_student(r.student_id));
  v_signer := classroom.has_role(r.org_id,'principal','admin');
  if p_patch ? 'mentor_remark' then
    perform classroom.need(classroom.has_role(r.org_id,'mentor','coordinator','principal','admin'));
    update classroom.report_card_drafts set mentor_remark=left(p_patch->>'mentor_remark',1000),edited_by=(select auth.uid()),status=case when status='principal_signed' then status else 'mentor_edited' end where id=p_id;
  end if;
  if p_patch ? 'principal_remark' then
    perform classroom.need(v_signer,'Only the principal can write this remark');
    update classroom.report_card_drafts set principal_remark=left(p_patch->>'principal_remark',1000) where id=p_id;
  end if;
  if coalesce((p_patch->>'sign')::boolean,false) then
    perform classroom.need(v_signer,'Only the principal can sign');
    update classroom.report_card_drafts set status='principal_signed',signed_by=(select auth.uid()),signed_at=now() where id=p_id;
  end if;
  perform classroom.log_access(r.org_id,'write','report_card',p_id,r.student_id);
end $$;

create or replace function classroom.section_overview(p_section uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare c classroom.classrooms;
begin
  perform classroom.need(classroom.staff_section(p_section));
  select * into c from classroom.classrooms where section_id=p_section;
  perform classroom.log_access(c.org_id,'read','section_overview',p_section);
  return jsonb_build_object(
   'students',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',classroom.student_name(s.id),'roll_no',s.roll_no,
        'mastery',(select round(avg(score)::numeric,2) from classroom.skill_mastery m where m.student_id=s.id),
        'weak',(select count(*) from classroom.skill_mastery m where m.student_id=s.id and m.score<0.45),
        'pending',(select count(*) from classroom.worksheet_assignments a where a.student_id=s.id and a.status='assigned'),
        'last_active',(select last_active from classroom.student_stats t where t.student_id=s.id),
        'follow_up',exists(select 1 from classroom.behaviour_logs b where b.student_id=s.id and b.category='follow_up' and b.at>now()-interval '14 days')) order by s.roll_no,s.first_name),'[]')
      from core.students s where s.section_id=p_section and s.deleted_at is null),
   'topics',(select coalesce(jsonb_agg(jsonb_build_object('node_id',x.id,'name',x.name,'subject',x.subject,'class_avg',x.avg,'weak_students',x.weak) order by x.avg),'[]') from (
      select n.id,n.name,n.subject,round(avg(m.score)::numeric,2) avg,count(*) filter (where m.score<0.45) weak
      from classroom.skill_mastery m join classroom.syllabus_nodes n on n.id=m.node_id join core.students s on s.id=m.student_id and s.section_id=p_section group by n.id,n.name,n.subject order by avg(m.score) limit 12) x),
   'coverage',(select coalesce(jsonb_agg(jsonb_build_object('subject',g.subject,'taught',g.taught,'planned',g.planned)),'[]') from (
      select n.subject,(select count(distinct cs.script_id) from classroom.class_sessions cs where cs.section_id=p_section and cs.status='ended' and cs.subject=n.subject) taught,count(*) planned
      from classroom.syllabus_nodes n where n.kind='topic' and n.grade=c.grade and n.board=c.board group by n.subject) g));
end $$;

create or replace function classroom.submissions_review(p_section uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.staff_section(p_section));
  return (select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'student_id',s.student_id,'name',classroom.student_name(s.student_id),'title',w.title,'ai_marks',s.ai_marks,'max_marks',s.max_marks,'needs_review',s.needs_review,'teacher_verified',s.teacher_verified,'submitted_at',s.submitted_at,'feedback',s.feedback,'answers',s.answers,'pages',s.pages) order by s.needs_review desc,s.submitted_at desc),'[]')
    from classroom.submissions s join classroom.worksheet_assignments a on a.id=s.assignment_id join classroom.worksheets w on w.id=a.worksheet_id join core.students st on st.id=s.student_id
    where st.section_id=p_section and (s.needs_review or s.submitted_at>now()-interval '7 days') and (select max(attempt) from classroom.submissions x where x.assignment_id=s.assignment_id)=s.attempt);
end $$;

create or replace function classroom.submission_verify(p_submission uuid, p_final_marks numeric) returns void language plpgsql security definer set search_path='' as $$
declare s classroom.submissions; w classroom.worksheets; a classroom.worksheet_assignments;
begin
  select * into s from classroom.submissions where id=p_submission;
  perform classroom.need(s.id is not null and classroom.staff_student(s.student_id));
  select * into a from classroom.worksheet_assignments where id=s.assignment_id;
  select * into w from classroom.worksheets where id=a.worksheet_id;
  update classroom.submissions set final_marks=least(p_final_marks,max_marks),teacher_verified=true,needs_review=false,verified_by=(select auth.uid()) where id=p_submission;
  update classroom.worksheet_assignments set status='verified' where id=a.id;
  if not exists(select 1 from classroom.gradebook_entries g where g.ref_id=p_submission) then
    insert into classroom.gradebook_entries(org_id,section_id,student_id,subject,source,ref_id,title,marks,max_marks,date)
    values (s.org_id,(select section_id from core.students where id=s.student_id),s.student_id,w.subject,'worksheet',p_submission,w.title,least(p_final_marks,s.max_marks),s.max_marks,current_date);
  else
    update classroom.gradebook_entries set marks=least(p_final_marks,s.max_marks) where ref_id=p_submission;
  end if;
  perform classroom.log_access(s.org_id,'write','submission_verify',p_submission,s.student_id);
end $$;

create or replace function classroom.peer_pairs_list(p_section uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.staff_section(p_section));
  return (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'topic',(select name from classroom.syllabus_nodes where id=p.node_id),'strong',classroom.student_name(p.strong_student_id),'weak',classroom.student_name(p.weak_student_id),'task',p.task,'status',p.status) order by p.created_at desc),'[]')
    from classroom.peer_pairs p where p.section_id=p_section);
end $$;

create or replace function classroom.plan_approve(p_plan uuid, p_approve boolean) returns void language plpgsql security definer set search_path='' as $$
declare l classroom.lesson_plans;
begin
  select * into l from classroom.lesson_plans where id=p_plan;
  perform classroom.need(l.id is not null and classroom.has_role(l.org_id,'coordinator','principal','admin'));
  update classroom.lesson_plans set status=case when p_approve then 'approved' else 'rejected' end,approved_by=(select auth.uid()),approved_at=now() where id=p_plan;
end $$;
;
