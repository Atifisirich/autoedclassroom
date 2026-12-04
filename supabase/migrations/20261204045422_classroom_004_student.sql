
create or replace function classroom.assign_row(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
select jsonb_build_object('assignment_id',a.id,'worksheet_id',w.id,'title',w.title,'subject',w.subject,'level',w.level,'status',a.status,'due_on',w.due_on,
 'marks',(select coalesce(s.final_marks,s.ai_marks) from classroom.submissions s where s.assignment_id=a.id order by s.attempt desc limit 1),
 'max_marks',(select s.max_marks from classroom.submissions s where s.assignment_id=a.id order by s.attempt desc limit 1),
 'n_questions',jsonb_array_length(coalesce(w.questions->'items','[]'::jsonb)))
from classroom.worksheet_assignments a join classroom.worksheets w on w.id=a.worksheet_id where a.id=p_id $$;
revoke execute on function classroom.assign_row(uuid) from authenticated;

create or replace function classroom.prefs_update(p_student uuid, p_patch jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare st core.students; v_staff boolean; r classroom.student_prefs; patch jsonb := coalesce(p_patch,'{}');
begin
  select * into st from core.students where id=p_student and deleted_at is null;
  v_staff := classroom.staff_student(p_student);
  perform classroom.need(v_staff or classroom.my_student(p_student));
  if not v_staff then patch := jsonb_strip_nulls(jsonb_build_object('dyslexia_font',patch->'dyslexia_font','read_aloud',patch->'read_aloud','slow_pace',patch->'slow_pace','language',patch->'language')); end if;
  insert into classroom.student_prefs(org_id,student_id) values (st.org_id,p_student) on conflict (student_id) do nothing;
  update classroom.student_prefs set
    house = case when patch ? 'house' then patch->>'house' else house end,
    language = coalesce(patch->>'language',language),
    dyslexia_font = coalesce((patch->>'dyslexia_font')::boolean,dyslexia_font),
    read_aloud = coalesce((patch->>'read_aloud')::boolean,read_aloud),
    slow_pace = coalesce((patch->>'slow_pace')::boolean,slow_pace),
    extra_time_pct = coalesce((patch->>'extra_time_pct')::int,extra_time_pct),
    simplified_worksheets = coalesce((patch->>'simplified_worksheets')::boolean,simplified_worksheets),
    updated_at=now()
  where student_id=p_student returning * into r;
  perform classroom.log_access(st.org_id,'write','student_prefs',p_student,p_student,patch);
  return to_jsonb(r) - 'org_id' - 'student_id' - 'updated_at';
end $$;

create or replace function classroom.exams_for_student(p_student uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare st core.students; r jsonb;
begin
  perform classroom.need(classroom.can_student(p_student));
  select * into st from core.students where id=p_student;
  select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'title',e.title,'subject',e.subject,'section_id',e.section_id,'duration_min',e.duration_min,
     'starts_at',e.starts_at,'ends_at',e.ends_at,'status',e.status,'n_questions',jsonb_array_length(e.questions),
     'max_marks',(select coalesce(sum((q->>'marks')::numeric),0) from jsonb_array_elements(e.questions) q),
     'my',(select jsonb_build_object('status',es.status,'final_marks',case when e.status='results_released' then es.final_marks end,'max_marks',case when e.status='results_released' then es.max_marks end)
           from classroom.exam_sessions es where es.exam_id=e.id and es.student_id=p_student)) order by coalesce(e.starts_at,e.created_at) desc),'[]')
  into r from classroom.exams e where e.section_id=st.section_id and e.status<>'draft';
  return r;
end $$;

create or replace function classroom.student_home(p_student uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare st core.students; v_cls classroom.classrooms; v_prefs jsonb; v_live jsonb; v_tutor boolean; v_sec text;
begin
  perform classroom.need(classroom.can_student(p_student));
  select * into st from core.students where id=p_student;
  select * into v_cls from classroom.classrooms where section_id=st.section_id;
  select name into v_sec from core.sections where id=st.section_id;
  select to_jsonb(p) - 'org_id' - 'student_id' - 'updated_at' into v_prefs from classroom.student_prefs p where p.student_id=p_student;
  select to_jsonb(cs) into v_live from classroom.class_sessions cs where cs.section_id=st.section_id and cs.status in ('live','paused') order by cs.started_at desc limit 1;
  v_tutor := coalesce((select home_tutor from classroom.school_settings where org_id=st.org_id and branch_id=st.branch_id),false)
             or exists(select 1 from classroom.addon_subscriptions a where a.student_id=p_student and a.kind='home_tutor' and a.status='active');
  perform classroom.log_access(st.org_id,'read','student_home',p_student,p_student);
  return jsonb_build_object(
    'student',jsonb_build_object('id',st.id,'name',classroom.student_name(st.id),'section_id',st.section_id,'section',coalesce(v_cls.label,v_sec),'grade',v_cls.grade,'house',coalesce(v_prefs->>'house',st.house),'prefs',v_prefs),
    'live',v_live,
    'pending',(select coalesce(jsonb_agg(classroom.assign_row(a.id) order by a.assigned_at desc),'[]') from classroom.worksheet_assignments a where a.student_id=p_student and a.status='assigned'),
    'goals',(select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'title',g.title,'target',g.target,'done',g.done,'status',g.status)),'[]') from classroom.practice_goals g where g.student_id=p_student and g.status in ('active','done') and g.week_start>=current_date-7),
    'stats',jsonb_build_object('streak_days',coalesce((select streak_days from classroom.student_stats where student_id=p_student),0),'points',coalesce((select points from classroom.student_stats where student_id=p_student),0),'badges',coalesce((select badges from classroom.student_stats where student_id=p_student),'[]'::jsonb)),
    'notes',(select coalesce(jsonb_agg(to_jsonb(n) - 'org_id' - 'content' order by n.updated_at desc),'[]') from (select * from classroom.notes where student_id=p_student order by updated_at desc limit 5) n),
    'exams',(select coalesce(jsonb_agg(e),'[]') from jsonb_array_elements(classroom.exams_for_student(p_student)) e where e->>'status' in ('scheduled','live')),
    'house_board',(select coalesce(jsonb_agg(jsonb_build_object('house',h.house,'points',h.pts) order by h.pts desc),'[]') from (select house, sum(points)::int pts from classroom.house_points where org_id=st.org_id and at>=date_trunc('month',now()) group by house) h),
    'home_tutor',v_tutor,
    'mood_today',(select mood from classroom.mood_checkins where student_id=p_student and at>=current_date order by at desc limit 1));
end $$;

create or replace function classroom.notes_list(p_student uuid, p_q text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare st core.students; r jsonb;
begin
  perform classroom.need(classroom.can_student(p_student));
  select * into st from core.students where id=p_student;
  select coalesce(jsonb_agg(to_jsonb(n) - 'org_id' - 'node_id' - 'session_id' - 'stamped_by' order by n.updated_at desc),'[]') into r
  from (select * from classroom.notes where student_id=p_student and (p_q is null or p_q='' or title ilike '%'||p_q||'%' or text_index ilike '%'||p_q||'%') order by updated_at desc limit 200) n;
  perform classroom.log_access(st.org_id,'read','notes',p_student,p_student);
  return r;
end $$;

create or replace function classroom.note_get(p_note uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare n classroom.notes;
begin
  select * into n from classroom.notes where id=p_note;
  perform classroom.need(n.id is not null and classroom.can_student(n.student_id));
  perform classroom.log_access(n.org_id,'read','note',n.id,n.student_id);
  return to_jsonb(n) - 'org_id' - 'node_id' - 'session_id' - 'stamped_by';
end $$;

create or replace function classroom.note_save(p_student uuid, p_id uuid, p_kind text, p_title text, p_subject text, p_content jsonb, p_text text) returns uuid language plpgsql security definer set search_path='' as $$
declare st core.students; v_id uuid;
begin
  perform classroom.need(classroom.my_student(p_student),'Only the student can write in their notebook');
  perform classroom.need(p_kind in ('hand','typed','voice','tidy'));
  select * into st from core.students where id=p_student;
  if p_id is null then
    insert into classroom.notes(org_id,student_id,subject,kind,title,content,text_index) values (st.org_id,p_student,p_subject,p_kind,left(coalesce(nullif(p_title,''),'Untitled'),200),coalesce(p_content,'{}'),left(coalesce(p_text,''),20000)) returning id into v_id;
  else
    update classroom.notes set title=left(coalesce(nullif(p_title,''),title),200),subject=coalesce(p_subject,subject),content=coalesce(p_content,content),text_index=left(coalesce(p_text,text_index),20000),updated_at=now()
      where id=p_id and student_id=p_student and kind<>'auto' returning id into v_id;
    perform classroom.need(v_id is not null,'Note not found');
  end if;
  return v_id;
end $$;

create or replace function classroom.note_delete(p_note uuid) returns void language plpgsql security definer set search_path='' as $$
declare n classroom.notes;
begin
  select * into n from classroom.notes where id=p_note;
  perform classroom.need(n.id is not null and classroom.my_student(n.student_id) and n.kind<>'auto');
  delete from classroom.notes where id=p_note;
end $$;

create or replace function classroom.note_stamp(p_note uuid, p_remark text) returns void language plpgsql security definer set search_path='' as $$
declare n classroom.notes;
begin
  select * into n from classroom.notes where id=p_note;
  perform classroom.need(n.id is not null and classroom.staff_student(n.student_id));
  update classroom.notes set teacher_remark=left(p_remark,500), stamped_by=(select auth.uid()), stamped_at=now() where id=p_note;
  perform classroom.log_access(n.org_id,'write','note_stamp',p_note,n.student_id);
end $$;

create or replace function classroom.assignments_list(p_student uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare st core.students; r jsonb;
begin
  perform classroom.need(classroom.can_student(p_student));
  select * into st from core.students where id=p_student;
  select coalesce(jsonb_agg(classroom.assign_row(a.id) order by a.assigned_at desc),'[]') into r from (select id,assigned_at from classroom.worksheet_assignments where student_id=p_student order by assigned_at desc limit 100) a;
  perform classroom.log_access(st.org_id,'read','assignments',p_student,p_student);
  return r;
end $$;

create or replace function classroom.assignment_get(p_assignment uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a classroom.worksheet_assignments; w classroom.worksheets; s classroom.submissions;
begin
  select * into a from classroom.worksheet_assignments where id=p_assignment;
  perform classroom.need(a.id is not null and classroom.can_student(a.student_id));
  select * into w from classroom.worksheets where id=a.worksheet_id;
  select * into s from classroom.submissions where assignment_id=p_assignment order by attempt desc limit 1;
  perform classroom.log_access(a.org_id,'read','assignment',p_assignment,a.student_id);
  return jsonb_build_object('assignment',classroom.assign_row(p_assignment),
    'items',(select coalesce(jsonb_agg(classroom.sanitize_question(q)),'[]') from jsonb_array_elements(coalesce(w.questions->'items','[]'::jsonb)) q),
    'last_submission',case when s.id is null then null else jsonb_build_object('id',s.id,'answers',s.answers,'pages',coalesce(s.pages,'[]'::jsonb),'ai_marks',s.ai_marks,'max_marks',s.max_marks,'feedback',coalesce(s.feedback,'[]'::jsonb),'final_marks',s.final_marks,'teacher_verified',s.teacher_verified,'needs_review',s.needs_review,'fixit',coalesce(s.fixit,'{}'::jsonb)) end);
end $$;

create or replace function classroom.skill_map(p_student uuid, p_subject text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare st core.students; v_grade int; v_board text; v_subjects jsonb; v_weak text[]; v_err jsonb; v_trend jsonb;
begin
  perform classroom.need(classroom.can_student(p_student));
  select * into st from core.students where id=p_student;
  select grade, board into v_grade, v_board from classroom.classrooms where section_id=st.section_id;
  select coalesce(jsonb_agg(jsonb_build_object('subject',subj,'chapters',chs) order by subj),'[]') into v_subjects from (
    select ch.subject subj, jsonb_agg(jsonb_build_object('id',ch.id,'name',ch.name,'topics',coalesce(tp.topics,'[]'::jsonb)) order by ch.seq) chs
    from classroom.syllabus_nodes ch
    left join lateral (
      select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'status',m.status,'score',m.score,'attempts',m.attempts,'evidence',m.ev) order by t.seq) topics
      from classroom.syllabus_nodes t
      cross join lateral (
        select round(avg(sm.score)::numeric,2) score, coalesce(sum(sm.attempts),0)::int attempts,
          case when count(sm.*)=0 then 'not_started' when avg(sm.score)>=0.75 then 'mastered' when avg(sm.score)>=0.45 then 'shaky' else 'weak' end status,
          (select coalesce(jsonb_agg(z.e),'[]'::jsonb) from (select e from classroom.skill_mastery s2, jsonb_array_elements(s2.evidence) e
             where s2.student_id=p_student and (s2.node_id=t.id or s2.node_id in (select c.id from classroom.syllabus_nodes c where c.parent_id=t.id)) order by e->>'at' desc limit 6) z) ev
        from classroom.skill_mastery sm where sm.student_id=p_student and (sm.node_id=t.id or sm.node_id in (select c.id from classroom.syllabus_nodes c where c.parent_id=t.id))) m
      where t.parent_id=ch.id and t.kind='topic') tp on true
    where ch.kind='chapter' and ch.grade=v_grade and ch.board=v_board and (p_subject is null or ch.subject=p_subject) and (ch.org_id is null or ch.org_id=st.org_id)
    group by ch.subject) x;
  select coalesce(array_agg(q.name),'{}') into v_weak from (select n.name from classroom.skill_mastery sm join classroom.syllabus_nodes n on n.id=sm.node_id where sm.student_id=p_student and sm.score<0.45 order by sm.score limit 3) q;
  select coalesce(jsonb_agg(jsonb_build_object('subject',e.subject,'pattern',e.pattern,'count',e.count,'last_seen',e.last_seen) order by e.count desc),'[]') into v_err from classroom.error_patterns e where e.student_id=p_student;
  select coalesce(jsonb_agg(jsonb_build_object('week',to_char(w,'YYYY-MM-DD'),'accuracy',acc) order by w),'[]') into v_trend from (
    select date_trunc('week',(e->>'at')::timestamptz)::date w, round(avg(((e->>'ok')::boolean)::int)::numeric,2) acc
    from classroom.skill_mastery sm, jsonb_array_elements(sm.evidence) e where sm.student_id=p_student and (e->>'at')::timestamptz > now()-interval '42 days' group by 1) t;
  perform classroom.log_access(st.org_id,'read','skill_map',p_student,p_student);
  return jsonb_build_object('student',jsonb_build_object('id',st.id,'name',classroom.student_name(st.id)),'subjects',v_subjects,'error_patterns',v_err,'trend',v_trend,
    'advice',jsonb_build_object(
      'student',case when cardinality(v_weak)=0 then jsonb_build_array('Great start. Keep practising a little every day.') else (select jsonb_agg('Spend 15 minutes on '||x) from unnest(v_weak) x) end,
      'mentor',case when cardinality(v_weak)=0 then '[]'::jsonb else (select jsonb_agg('Revisit '||x||' with a short group activity') from unnest(v_weak) x) end,
      'parent',case when cardinality(v_weak)=0 then jsonb_build_array('Ask your child to explain today''s lesson in their own words.') else (select jsonb_agg('Ask your child to teach you about '||x) from unnest(v_weak) x) end));
end $$;

create or replace function classroom.mood_checkin(p_student uuid, p_mood int) returns void language plpgsql security definer set search_path='' as $$
declare st core.students;
begin
  perform classroom.need(classroom.my_student(p_student));
  select * into st from core.students where id=p_student;
  insert into classroom.mood_checkins(org_id,student_id,mood) values (st.org_id,p_student,p_mood);
end $$;

create or replace function classroom.tutor_threads(p_student uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb;
begin
  perform classroom.need(classroom.can_student(p_student));
  select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'title',t.title,'subject',t.subject,'created_at',t.created_at,'tries',t.tries) order by t.created_at desc),'[]') into r
    from (select * from classroom.doubt_threads where student_id=p_student and context='tutor' order by created_at desc limit 50) t;
  return r;
end $$;

create or replace function classroom.tutor_thread(p_thread uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare t classroom.doubt_threads;
begin
  select * into t from classroom.doubt_threads where id=p_thread;
  perform classroom.need(t.id is not null and t.student_id is not null and classroom.can_student(t.student_id));
  perform classroom.log_access(t.org_id,'read','tutor_thread',p_thread,t.student_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'role',m.role,'content',m.content,'board_commands',m.board_commands,'citations',coalesce(m.citations,'[]'::jsonb),'flagged',coalesce(m.flagged,false),'created_at',m.created_at) order by m.id),'[]') from classroom.doubt_messages m where m.thread_id=p_thread);
end $$;

create or replace function classroom.revision_plan(p_student uuid, p_subject text default null, p_exam uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare st core.students; v_items jsonb; v_id uuid; v_title text;
begin
  perform classroom.need(classroom.my_student(p_student) or classroom.staff_student(p_student));
  select * into st from core.students where id=p_student;
  select coalesce(jsonb_agg(jsonb_build_object('day',rn,'node_id',id,'topic',name,'why',why,'minutes',20) order by rn),'[]') into v_items from (
    select row_number() over (order by sc) rn, id, name, case when sc<0.45 then 'Needs more practice' else 'Quick refresh' end why from (
      select n.id, n.name, coalesce(avg(sm.score),0.5) sc from classroom.syllabus_nodes n
      join classroom.classrooms c on c.section_id=st.section_id and c.grade=n.grade and c.board=n.board
      left join classroom.skill_mastery sm on sm.student_id=p_student and (sm.node_id=n.id or sm.node_id in (select k.id from classroom.syllabus_nodes k where k.parent_id=n.id))
      where n.kind='topic' and (p_subject is null or n.subject=p_subject) group by n.id,n.name having count(sm.*)>0 order by 3 limit 7) z) y;
  v_title := 'Revision plan'||coalesce(' — '||p_subject,'');
  insert into classroom.revision_plans(org_id,student_id,exam_id,title,items) values (st.org_id,p_student,p_exam,v_title,v_items) returning id into v_id;
  return jsonb_build_object('id',v_id,'title',v_title,'items',v_items);
end $$;

-- ───── service-only functions (edge function, service role)
create or replace function classroom.usage_allowed(p_org uuid, p_branch uuid) returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select coalesce((select sum(cost_inr) from classroom.ai_usage_ledger l where l.org_id=p_org and (p_branch is null or l.branch_id=p_branch) and l.at>=date_trunc('month',now())),0) < s.monthly_ai_limit_inr
     from classroom.school_settings s where s.org_id=p_org and (p_branch is null or s.branch_id=p_branch) order by s.enabled desc limit 1),true) $$;

create or replace function classroom.record_usage(p jsonb) returns void language plpgsql security definer set search_path='' as $$
begin
  insert into classroom.ai_usage_ledger(org_id,branch_id,classroom_id,section_id,student_id,feature,provider,model,input_tokens,output_tokens,chars,seconds,cost_inr,cached)
  values ((p->>'org_id')::uuid,nullif(p->>'branch_id','')::uuid,
    coalesce(nullif(p->>'classroom_id','')::uuid,(select id from classroom.classrooms where section_id=nullif(p->>'section_id','')::uuid)),
    nullif(p->>'section_id','')::uuid,nullif(p->>'student_id','')::uuid,p->>'feature',coalesce(p->>'provider','local'),p->>'model',
    coalesce((p->>'input_tokens')::int,0),coalesce((p->>'output_tokens')::int,0),coalesce((p->>'chars')::int,0),coalesce((p->>'seconds')::numeric,0),coalesce((p->>'cost_inr')::numeric,0),coalesce((p->>'cached')::boolean,false));
end $$;

create or replace function classroom.cache_get(p_key text) returns jsonb language plpgsql security definer set search_path='' as $$
declare v jsonb;
begin
  update classroom.ai_cache set hits=hits+1 where key=p_key returning value into v;
  return v;
end $$;

create or replace function classroom.cache_put(p_key text, p_kind text, p_value jsonb) returns void language sql security definer set search_path='' as $$
  insert into classroom.ai_cache(key,kind,value) values (p_key,p_kind,p_value) on conflict (key) do update set value=excluded.value $$;

create or replace function classroom.record_practice(p_student uuid, p_node uuid, p_correct boolean, p_src text, p_q text) returns void language plpgsql security definer set search_path='' as $$
declare v_org uuid;
begin
  select org_id into v_org from core.students where id=p_student;
  perform classroom.apply_evidence(v_org,p_student,p_node,p_correct,jsonb_build_object('src',coalesce(p_src,'practice'),'q',left(coalesce(p_q,''),160)));
end $$;

create or replace function classroom.record_submission(p_assignment uuid, p_answers jsonb, p_pages jsonb, p_result jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare a classroom.worksheet_assignments; w classroom.worksheets; v_id uuid; v_attempt int; r jsonb; v_item jsonb; v_skill text; v_node uuid; v_sec uuid; v_review boolean;
begin
  select * into a from classroom.worksheet_assignments where id=p_assignment;
  select * into w from classroom.worksheets where id=a.worksheet_id;
  select coalesce(max(attempt),0)+1 into v_attempt from classroom.submissions where assignment_id=p_assignment;
  v_review := coalesce((p_result->>'needsReview')::boolean,false);
  insert into classroom.submissions(org_id,assignment_id,student_id,attempt,answers,pages,ai_marks,max_marks,rubric_result,feedback,needs_review,grader,graded_at)
  values (a.org_id,p_assignment,a.student_id,v_attempt,coalesce(p_answers,'{}'),coalesce(p_pages,'[]'),(p_result->>'marks')::numeric,(p_result->>'max')::numeric,p_result->'results',p_result->'results',v_review,p_result->>'grader',now())
  returning id into v_id;
  update classroom.worksheet_assignments set status=case when v_review then 'submitted' else 'graded' end where id=p_assignment;
  if v_attempt=1 then
    for r in select * from jsonb_array_elements(coalesce(p_result->'results','[]'::jsonb)) loop
      select i into v_item from jsonb_array_elements(coalesce(w.questions->'items','[]'::jsonb)) i where i->>'id'=r->>'id' limit 1;
      v_skill := v_item->>'skill';
      select nullif(sk->>'nodeId','')::uuid into v_node from jsonb_array_elements(coalesce(w.questions->'skills','[]'::jsonb)) sk where sk->>'id'=v_skill limit 1;
      if v_node is null then v_node := w.node_id; end if;
      if not coalesce((r->>'needsReview')::boolean,false) then
        perform classroom.apply_evidence(a.org_id,a.student_id,v_node,coalesce((r->>'correct')::boolean,false),jsonb_build_object('src','worksheet','q',left(coalesce(v_item->>'text',''),120)));
      end if;
      if r->>'errorPattern' is not null then
        insert into classroom.error_patterns(org_id,student_id,subject,pattern,count,examples) values (a.org_id,a.student_id,w.subject,r->>'errorPattern',1,'[]')
        on conflict (student_id,pattern) do update set count=classroom.error_patterns.count+1,last_seen=now();
      end if;
    end loop;
    if not v_review then
      select section_id into v_sec from core.students where id=a.student_id;
      insert into classroom.gradebook_entries(org_id,section_id,student_id,subject,source,ref_id,title,marks,max_marks,date)
      values (a.org_id,v_sec,a.student_id,w.subject,'worksheet',v_id,w.title,(p_result->>'marks')::numeric,(p_result->>'max')::numeric,current_date);
    end if;
  end if;
  return v_id;
end $$;

create or replace function classroom.record_exam(p_exam_session uuid, p_answers jsonb, p_result jsonb, p_auto boolean) returns void language plpgsql security definer set search_path='' as $$
declare v_review boolean := coalesce((p_result->>'needsReview')::boolean,false);
begin
  update classroom.exam_sessions set answers=coalesce(p_answers,answers),submitted_at=now(),auto_submitted=coalesce(p_auto,false),ai_marks=p_result,
    max_marks=(p_result->>'max')::numeric,needs_verify=v_review,final_marks=case when v_review then null else (p_result->>'marks')::numeric end,
    status=case when v_review then 'submitted' else 'graded' end
  where id=p_exam_session and status='in_progress';
end $$;

create or replace function classroom.record_doubt(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_thread uuid := nullif(p->>'thread_id','')::uuid; v_tries int; v_ans jsonb := p->'answer'; v_org uuid := (p->>'org_id')::uuid; v_ctx text := p->>'context';
begin
  if v_thread is null then
    insert into classroom.doubt_threads(org_id,student_id,session_id,context,subject,script_id,title)
    values (v_org,nullif(p->>'student_id','')::uuid,nullif(p->>'session_id','')::uuid,v_ctx,p->>'subject',nullif(p->>'script_id','')::uuid,left(p->>'question',80)) returning id into v_thread;
  end if;
  insert into classroom.doubt_messages(org_id,thread_id,role,content) values (v_org,v_thread,'student',left(p->>'question',2000));
  insert into classroom.doubt_messages(org_id,thread_id,role,content,board_commands,citations,confidence,flagged,provider)
  values (v_org,v_thread,'agent',coalesce(v_ans->>'answer',''),v_ans->'boardCommands',coalesce(v_ans->'citations','[]'),(v_ans->>'confidence')::numeric,coalesce((v_ans->>'flagged')::boolean,false),v_ans->>'provider');
  update classroom.doubt_threads set tries=tries+1 where id=v_thread returning tries into v_tries;
  if v_ctx='class' and nullif(p->>'session_id','') is not null then
    insert into classroom.session_events(org_id,session_id,actor,kind,payload)
    values (v_org,(p->>'session_id')::uuid,'agent',case when coalesce((v_ans->>'flagged')::boolean,false) then 'doubt.flagged' else 'doubt.answered' end,jsonb_build_object('question',left(p->>'question',300),'flagged',coalesce((v_ans->>'flagged')::boolean,false)));
  end if;
  return jsonb_build_object('thread_id',v_thread,'tries',v_tries);
end $$;

do $$ declare f text; begin
  foreach f in array array['usage_allowed(uuid,uuid)','record_usage(jsonb)','cache_get(text)','cache_put(text,text,jsonb)','record_practice(uuid,uuid,boolean,text,text)','record_submission(uuid,jsonb,jsonb,jsonb)','record_exam(uuid,jsonb,jsonb,boolean)','record_doubt(jsonb)'] loop
    execute format('revoke execute on function classroom.%s from authenticated, anon, public', f);
    execute format('grant execute on function classroom.%s to service_role', f);
  end loop; end $$;
;
