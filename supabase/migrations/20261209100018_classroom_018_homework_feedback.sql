-- 018: homework that comes from what was taught, and the personal feedback card.
-- Homework questions live in classroom.worksheets (so the existing marking flow, answer keys and fix-it keep working);
-- homework_sets is the record that ties a lesson / blueprint to its three level worksheets, due date and minutes.
alter table classroom.school_settings add column if not exists homework_minutes_per_day int not null default 40;

create table if not exists classroom.homework_sets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, section_id uuid not null,
  session_id uuid, blueprint_id uuid, script_id uuid, subject text, title text not null,
  due_at timestamptz, minutes_budget int not null default 20,
  levels jsonb not null default '{}',            -- {support:{worksheet_id,n_questions,minutes}, core:{...}, stretch:{...}}
  n_assigned int not null default 0, source text not null default 'teacher_id',
  created_by uuid, created_at timestamptz not null default now()
);
create index if not exists homework_sets_sec on classroom.homework_sets (section_id, created_at desc);

create table if not exists classroom.feedback_cards (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, student_id uuid not null, submission_id uuid not null unique,
  subject text, skill_node uuid,
  strengths text[] not null default '{}', fix text[] not null default '{}', do_next text[] not null default '{}',
  summary text, recheck_on date, practice_set_id uuid,
  lang text not null default 'en' check (lang in ('en','hi','te')),
  provider text not null default 'rules', fallback boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists feedback_cards_student on classroom.feedback_cards (student_id, created_at desc);
alter table classroom.homework_sets enable row level security;
alter table classroom.feedback_cards enable row level security;   -- no policies: only the RPCs below can read them
grant select on classroom.homework_sets to authenticated;
drop policy if exists sel on classroom.homework_sets;
create policy sel on classroom.homework_sets for select to authenticated using (classroom.is_staff(org_id));

-- service role (edge function) only: publish one homework = 3 worksheets + one assignment per child at that child's level
create or replace function classroom.homework_publish(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := (p->>'org_id')::uuid; v_sec uuid := (p->>'section_id')::uuid; lv text; v_ws uuid; v_lv jsonb := '{}'; v_due date := nullif(p->>'due_on','')::date;
  v_n int := 0; st record; v_items jsonb; v_hw uuid; v_wsids jsonb := '{}';
begin
  foreach lv in array array['support','core','stretch'] loop
    v_items := coalesce(p->'levels'->lv,'[]'::jsonb);
    if jsonb_array_length(v_items) = 0 then continue; end if;
    insert into classroom.worksheets(org_id,section_id,script_id,session_id,node_id,subject,title,level,questions,source,due_on)
    values (v_org,v_sec,nullif(p->>'script_id','')::uuid,nullif(p->>'session_id','')::uuid,nullif(p->>'node_id','')::uuid,p->>'subject',p->>'title',lv,
      jsonb_build_object('items',v_items,'skills',coalesce(p->'skills','[]'::jsonb)),'homework',v_due) returning id into v_ws;
    v_wsids := v_wsids || jsonb_build_object(lv,v_ws);
    v_lv := v_lv || jsonb_build_object(lv,jsonb_build_object('worksheet_id',v_ws,'n_questions',jsonb_array_length(v_items),'minutes',coalesce((p->'minutes'->>lv)::int,0)));
  end loop;
  perform classroom.need(v_lv <> '{}'::jsonb,'No questions to publish');
  for st in select key::uuid sid, value #>> '{}' lvl from jsonb_each(coalesce(p->'assign','{}'::jsonb)) loop
    -- a child whose level has no worksheet gets the core one
    v_ws := coalesce((v_wsids->>st.lvl)::uuid,(v_wsids->>'core')::uuid,(select value::uuid from jsonb_each_text(v_wsids) limit 1));
    if v_ws is null then continue; end if;
    if exists(select 1 from core.students s where s.id = st.sid and s.section_id = v_sec and s.org_id = v_org) then
      insert into classroom.worksheet_assignments(org_id,worksheet_id,student_id) values (v_org,v_ws,st.sid) on conflict (worksheet_id,student_id) do nothing;
      v_n := v_n + 1;
    end if;
  end loop;
  insert into classroom.homework_sets(org_id,section_id,session_id,blueprint_id,script_id,subject,title,due_at,minutes_budget,levels,n_assigned,source,created_by)
  values (v_org,v_sec,nullif(p->>'session_id','')::uuid,nullif(p->>'blueprint_id','')::uuid,nullif(p->>'script_id','')::uuid,p->>'subject',p->>'title',
    nullif(p->>'due_at','')::timestamptz,coalesce((p->>'minutes_budget')::int,20),v_lv,v_n,coalesce(p->>'source','teacher_id'),nullif(p->>'created_by','')::uuid)
  returning id into v_hw;
  return jsonb_build_object('homework_id',v_hw,'worksheets',v_wsids,'assigned',v_n);
end $$;

-- minutes already given to a class for a due date (the per-day cap is checked by the edge action)
create or replace function classroom.homework_minutes_used(p_section uuid, p_due date) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(minutes_budget),0)::int from classroom.homework_sets
  where section_id = p_section and (due_at at time zone 'Asia/Kolkata')::date = p_due $$;

create or replace function classroom.homework_sets_list(p_section uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform classroom.need(classroom.staff_section(p_section),'Not allowed');
  return (select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'title',h.title,'subject',h.subject,'due_at',h.due_at,'minutes_budget',h.minutes_budget,'levels',h.levels,'n_assigned',h.n_assigned,'created_at',h.created_at) order by h.created_at desc),'[]')
    from (select * from classroom.homework_sets where section_id = p_section order by created_at desc limit 50) h);
end $$;

-- service role: write the card (one per submission)
create or replace function classroom.feedback_card_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into classroom.feedback_cards(org_id,student_id,submission_id,subject,skill_node,strengths,fix,do_next,summary,recheck_on,practice_set_id,lang,provider,fallback)
  values ((p->>'org_id')::uuid,(p->>'student_id')::uuid,(p->>'submission_id')::uuid,p->>'subject',nullif(p->>'skill_node','')::uuid,
    coalesce((select array_agg(x) from jsonb_array_elements_text(p->'strengths') x),'{}'),
    coalesce((select array_agg(x) from jsonb_array_elements_text(p->'fix') x),'{}'),
    coalesce((select array_agg(x) from jsonb_array_elements_text(p->'do_next') x),'{}'),
    left(p->>'summary',1500),nullif(p->>'recheck_on','')::date,nullif(p->>'practice_set_id','')::uuid,coalesce(p->>'lang','en'),coalesce(p->>'provider','rules'),coalesce((p->>'fallback')::boolean,true))
  on conflict (submission_id) do update set practice_set_id = coalesce(excluded.practice_set_id, classroom.feedback_cards.practice_set_id)
  returning id into v_id;
  return v_id;
end $$;

create or replace function classroom.feedback_card_json(c classroom.feedback_cards) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('id',c.id,'submission_id',c.submission_id,'subject',c.subject,'strengths',to_jsonb(c.strengths),'fix',to_jsonb(c.fix),'do_next',to_jsonb(c.do_next),
    'summary',c.summary,'recheck_on',c.recheck_on,'practice_set_id',c.practice_set_id,'lang',c.lang,'created_at',c.created_at) $$;
revoke execute on function classroom.feedback_card_json(classroom.feedback_cards) from public, anon, authenticated;

create or replace function classroom.feedback_cards_list(p_student uuid, p_limit int default 10) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform classroom.need(classroom.can_student(p_student),'Not allowed');
  return (select coalesce(jsonb_agg(classroom.feedback_card_json(c) order by c.created_at desc),'[]')
    from (select * from classroom.feedback_cards where student_id = p_student order by created_at desc limit least(greatest(coalesce(p_limit,10),1),50)) c);
end $$;

create or replace function classroom.feedback_card_for_submission(p_submission uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c classroom.feedback_cards;
begin
  select * into c from classroom.feedback_cards where submission_id = p_submission;
  perform classroom.need(c.id is not null and classroom.can_student(c.student_id),'Not allowed');
  return classroom.feedback_card_json(c);
end $$;

do $$ declare f text; begin
  foreach f in array array['homework_publish(jsonb)','homework_minutes_used(uuid,date)','feedback_card_save(jsonb)'] loop
    execute format('revoke execute on function classroom.%s from public, anon, authenticated', f);
    execute format('grant execute on function classroom.%s to service_role', f);
  end loop;
  foreach f in array array['homework_sets_list(uuid)','feedback_cards_list(uuid,int)','feedback_card_for_submission(uuid)'] loop
    execute format('revoke execute on function classroom.%s from public, anon', f);
    execute format('grant execute on function classroom.%s to authenticated, service_role', f);
  end loop; end $$;
