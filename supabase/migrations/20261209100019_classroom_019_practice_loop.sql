-- 019: the practice loop (feedback card -> short practice set -> re-check in 2 days -> mastery moves),
-- the student's "today" and the parent's weekly summary.
create table if not exists classroom.practice_sets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, student_id uuid not null, feedback_card_id uuid, node_id uuid,
  skill text, subject text, title text not null,
  questions jsonb not null,                      -- {items:[Question]} with answer keys: read through practice_set_get (sanitised) or the service role
  recheck_on date not null, status text not null default 'open' check (status in ('open','done')),
  correct int, total int, score numeric, goal_id uuid,
  created_at timestamptz not null default now(), completed_at timestamptz
);
create index if not exists practice_sets_student on classroom.practice_sets (student_id, status, created_at desc);
alter table classroom.practice_sets enable row level security;     -- no policies: RPC only

create or replace function classroom.practice_set_create(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_student uuid := (p->>'student_id')::uuid; v_org uuid := (p->>'org_id')::uuid; v_node uuid := nullif(p->>'node_id','')::uuid; v_id uuid; v_goal uuid; v_n int;
  v_days int := coalesce((p->>'recheck_days')::int, 2);
begin
  v_n := jsonb_array_length(coalesce(p->'questions','[]'::jsonb));
  perform classroom.need(v_n > 0,'A practice set needs questions');
  -- one open set per child and skill at a time
  select id into v_id from classroom.practice_sets where student_id = v_student and status = 'open' and node_id is not distinct from v_node and skill is not distinct from (p->>'skill') limit 1;
  if v_id is not null then
    update classroom.practice_sets set feedback_card_id = coalesce(nullif(p->>'feedback_card_id','')::uuid, feedback_card_id) where id = v_id;
    return v_id;
  end if;
  -- the re-check date lives on the set; practice_goals gives the child the "this week" target
  insert into classroom.practice_goals(org_id,student_id,week_start,title,node_ids,target)
  values (v_org,v_student,date_trunc('week',now())::date,left(coalesce(p->>'title','Practice'),160),case when v_node is null then '{}' else array[v_node] end,least(v_n,5)) returning id into v_goal;
  insert into classroom.practice_sets(org_id,student_id,feedback_card_id,node_id,skill,subject,title,questions,recheck_on,goal_id)
  values (v_org,v_student,nullif(p->>'feedback_card_id','')::uuid,v_node,p->>'skill',p->>'subject',left(coalesce(p->>'title','Practice'),160),
    jsonb_build_object('items',p->'questions'),(now() at time zone 'Asia/Kolkata')::date + v_days,v_goal) returning id into v_id;
  return v_id;
end $$;

-- the child opens a practice set: questions without answers
create or replace function classroom.practice_set_get(p_set uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s classroom.practice_sets;
begin
  select * into s from classroom.practice_sets where id = p_set;
  perform classroom.need(s.id is not null and classroom.can_student(s.student_id),'Not allowed');
  return jsonb_build_object('id',s.id,'title',s.title,'skill',s.skill,'subject',s.subject,'recheck_on',s.recheck_on,'status',s.status,'correct',s.correct,'total',s.total,
    'items',(select coalesce(jsonb_agg(classroom.sanitize_question(q)),'[]') from jsonb_array_elements(s.questions->'items') q));
end $$;

create or replace function classroom.practice_sets_list(p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform classroom.need(classroom.can_student(p_student),'Not allowed');
  return (select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'skill',s.skill,'subject',s.subject,'recheck_on',s.recheck_on,'status',s.status,
      'n_questions',jsonb_array_length(s.questions->'items'),'correct',s.correct,'total',s.total,'check_due',s.status = 'open' and s.recheck_on <= (now() at time zone 'Asia/Kolkata')::date) order by s.created_at desc),'[]')
    from (select * from classroom.practice_sets where student_id = p_student order by created_at desc limit 20) s);
end $$;

-- service role: marks come from the edge function (it holds the answer keys). Updates mastery once per set.
create or replace function classroom.practice_record(p_set uuid, p_results jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s classroom.practice_sets; r jsonb; v_ok int := 0; v_n int := 0; v_score numeric;
begin
  select * into s from classroom.practice_sets where id = p_set for update;
  perform classroom.need(s.id is not null,'Practice set not found');
  if s.status = 'done' then
    return jsonb_build_object('already_done',true,'correct',s.correct,'total',s.total,'mastery',(select score from classroom.skill_mastery where student_id = s.student_id and node_id = s.node_id));
  end if;
  for r in select * from jsonb_array_elements(coalesce(p_results,'[]'::jsonb)) loop
    v_n := v_n + 1;
    if coalesce((r->>'correct')::boolean,false) then v_ok := v_ok + 1; end if;
    perform classroom.apply_evidence(s.org_id,s.student_id,s.node_id,coalesce((r->>'correct')::boolean,false),jsonb_build_object('src','practice','q',left(coalesce(r->>'id',''),160)));
  end loop;
  update classroom.practice_sets set status = 'done', correct = v_ok, total = v_n, score = case when v_n = 0 then 0 else round(v_ok::numeric / v_n,2) end, completed_at = now() where id = p_set;
  if s.goal_id is not null then update classroom.practice_goals set done = least(target, v_ok), status = case when v_ok >= target then 'done' else status end where id = s.goal_id; end if;
  select score into v_score from classroom.skill_mastery where student_id = s.student_id and node_id = s.node_id;
  return jsonb_build_object('already_done',false,'correct',v_ok,'total',v_n,'mastery',v_score,'recheck_on',s.recheck_on);
end $$;

-- "My day": today's timetable, what the teachers taught, what is due, newest feedback and open practice
create or replace function classroom.student_today(p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st core.students; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_wd int := extract(isodow from (now() at time zone 'Asia/Kolkata'))::int;
begin
  perform classroom.need(classroom.can_student(p_student),'Not allowed');
  select * into st from core.students where id = p_student;
  perform classroom.log_access(st.org_id,'read','student_today',p_student,p_student);
  return jsonb_build_object('date',v_today,'weekday',v_wd,
    'timetable',(select coalesce(jsonb_agg(jsonb_build_object('start_time',to_char(x.start_time,'HH24:MI'),'end_time',to_char(x.end_time,'HH24:MI'),'period_label',x.period_label,
        'subject',t.subject,'teacher_name',t.persona->>'name') order by x.start_time),'[]')
      from classroom.timetable_slots x join classroom.teacher_ids t on t.id = x.teacher_id where x.section_id = st.section_id and x.weekday = v_wd and t.active),
    'taught',(select coalesce(jsonb_agg(jsonb_build_object('session_id',cs.id,'subject',cs.subject,'title',coalesce(l.title,cs.subject),'recap',coalesce(l.script->'recap'->'points','[]'::jsonb),'date',cs.date) order by cs.started_at),'[]')
      from classroom.class_sessions cs left join classroom.lesson_scripts l on l.id = cs.script_id where cs.section_id = st.section_id and cs.date = v_today and cs.status = 'ended'),
    'due',(select coalesce(jsonb_agg(classroom.assign_row(a.id) order by w.due_on nulls last),'[]')
      from classroom.worksheet_assignments a join classroom.worksheets w on w.id = a.worksheet_id where a.student_id = p_student and a.status = 'assigned'),
    'cards',(select coalesce(jsonb_agg(classroom.feedback_card_json(c) order by c.created_at desc),'[]') from (select * from classroom.feedback_cards where student_id = p_student order by created_at desc limit 3) c),
    'practice',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'skill',s.skill,'subject',s.subject,'recheck_on',s.recheck_on,'check_due',s.recheck_on <= v_today) order by s.recheck_on),'[]')
      from classroom.practice_sets s where s.student_id = p_student and s.status = 'open'));
end $$;

-- Parent: what was taught this week, how my child did, one thing to do at home. Text only; nothing is sent from here.
create or replace function classroom.parent_weekly_summary(p_student uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st core.students; v_from date := (now() at time zone 'Asia/Kolkata')::date - 6; v_lang text; v_tip text; v_ex text;
begin
  perform classroom.need(classroom.can_student(p_student),'Not allowed');
  select * into st from core.students where id = p_student;
  select case when language in ('en','hi','te') then language else 'en' end into v_lang from classroom.student_prefs where student_id = p_student;
  select c.do_next[1] into v_tip from classroom.feedback_cards c where c.student_id = p_student and c.created_at >= now() - interval '7 days' and cardinality(c.do_next) > 0 order by c.created_at desc limit 1;
  perform classroom.log_access(st.org_id,'read','parent_weekly_summary',p_student,p_student);
  return jsonb_build_object('first_name',st.first_name,'from',v_from,'to',(now() at time zone 'Asia/Kolkata')::date,'lang',coalesce(v_lang,'en'),
    'taught',(select coalesce(jsonb_agg(jsonb_build_object('date',cs.date,'subject',cs.subject,'title',coalesce(l.title,cs.subject),'recap',coalesce(l.script->'recap'->'points','[]'::jsonb),'dinner',coalesce(l.script->'dinner','[]'::jsonb)) order by cs.date desc),'[]')
      from classroom.class_sessions cs left join classroom.lesson_scripts l on l.id = cs.script_id where cs.section_id = st.section_id and cs.date >= v_from and cs.status = 'ended'),
    'did',jsonb_build_object(
      'worksheets',(select count(*) from classroom.submissions s where s.student_id = p_student and s.submitted_at >= now() - interval '7 days'),
      'items',(select coalesce(jsonb_agg(jsonb_build_object('title',g.title,'subject',g.subject,'marks',g.marks,'max',g.max_marks) order by g.date desc),'[]') from classroom.gradebook_entries g where g.student_id = p_student and g.date >= v_from and g.source = 'worksheet'),
      'practice_done',(select count(*) from classroom.practice_sets s where s.student_id = p_student and s.status = 'done' and s.completed_at >= now() - interval '7 days'),
      'practice_open',(select count(*) from classroom.practice_sets s where s.student_id = p_student and s.status = 'open')),
    'strong',(select coalesce(jsonb_agg(x),'[]') from (select unnest(c.strengths) x from classroom.feedback_cards c where c.student_id = p_student and c.created_at >= now() - interval '7 days' order by c.created_at desc limit 3) q),
    'practise',(select coalesce(jsonb_agg(x),'[]') from (select unnest(c.fix) x from classroom.feedback_cards c where c.student_id = p_student and c.created_at >= now() - interval '7 days' order by c.created_at desc limit 3) q),
    'home_tip',v_tip);
end $$;

do $$ declare f text; begin
  foreach f in array array['practice_set_create(jsonb)','practice_record(uuid,jsonb)'] loop
    execute format('revoke execute on function classroom.%s from public, anon, authenticated', f);
    execute format('grant execute on function classroom.%s to service_role', f);
  end loop;
  foreach f in array array['practice_set_get(uuid)','practice_sets_list(uuid)','student_today(uuid)','parent_weekly_summary(uuid)'] loop
    execute format('revoke execute on function classroom.%s from public, anon', f);
    execute format('grant execute on function classroom.%s to authenticated, service_role', f);
  end loop; end $$;
