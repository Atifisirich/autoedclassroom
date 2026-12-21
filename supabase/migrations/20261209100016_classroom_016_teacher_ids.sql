-- 016: Teacher IDs (one AI teacher per class-subject) + timetable. Additive. Not student data: readable by anyone in the school.
create table if not exists classroom.teacher_ids (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, section_id uuid not null, subject text not null, grade int not null, board text not null default 'CBSE',
  persona jsonb not null default '{"name":"Teacher","languages":["en"],"style":"warm","paceWpm":130,"honorific":"Ma''am"}',
  coordinator_user_id uuid, active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (section_id, subject)
);
create table if not exists classroom.timetable_slots (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, section_id uuid not null, teacher_id uuid not null references classroom.teacher_ids(id) on delete cascade,
  weekday int not null check (weekday between 1 and 7),
  start_time time not null, end_time time not null check (end_time > start_time),
  period_label text, blueprint_id uuid, plan_item_id text,
  created_at timestamptz not null default now()
);
create index if not exists timetable_slots_sec on classroom.timetable_slots (section_id, weekday, start_time);
alter table classroom.teacher_ids enable row level security;
alter table classroom.timetable_slots enable row level security;
grant select on classroom.teacher_ids, classroom.timetable_slots to authenticated;
drop policy if exists sel on classroom.teacher_ids; drop policy if exists sel on classroom.timetable_slots;
create policy sel on classroom.teacher_ids for select to authenticated using (classroom.in_org(org_id));
create policy sel on classroom.timetable_slots for select to authenticated using (classroom.in_org(org_id));

create or replace function classroom.teacher_id_upsert(p_org uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := nullif(p->>'id','')::uuid; v_sec uuid := (p->>'section_id')::uuid; v_grade int; v_board text; v_persona jsonb;
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal','coordinator'),'Only admin, principal or coordinator can edit Teacher IDs');
  select grade, board into v_grade, v_board from classroom.classrooms where section_id = v_sec and org_id = p_org;
  perform classroom.need(v_grade is not null,'Unknown class');
  v_persona := coalesce(p->'persona','{}'::jsonb);
  perform classroom.need(coalesce(nullif(trim(v_persona->>'name'),''),'') <> '','A Teacher ID needs a name');
  if v_id is not null then
    update classroom.teacher_ids set subject = coalesce(nullif(trim(p->>'subject'),''),subject), board = coalesce(nullif(p->>'board',''),board),
      persona = v_persona, coordinator_user_id = case when p ? 'coordinator_user_id' then nullif(p->>'coordinator_user_id','')::uuid else coordinator_user_id end,
      active = coalesce((p->>'active')::boolean, active), updated_at = now()
    where id = v_id and org_id = p_org;
    perform classroom.need(found,'Teacher ID not found');
  else
    insert into classroom.teacher_ids(org_id,section_id,subject,grade,board,persona,coordinator_user_id,active)
    values (p_org,v_sec,trim(p->>'subject'),v_grade,coalesce(nullif(p->>'board',''),v_board),v_persona,nullif(p->>'coordinator_user_id','')::uuid,coalesce((p->>'active')::boolean,true))
    on conflict (section_id,subject) do update set persona = excluded.persona, board = excluded.board, active = excluded.active,
      coordinator_user_id = excluded.coordinator_user_id, updated_at = now()
    returning id into v_id;
  end if;
  perform classroom.log_access(p_org,'write','teacher_id',v_id);
  return v_id;
end $$;

create or replace function classroom.teacher_id_list(p_org uuid, p_section uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal','coordinator'),'Not allowed');
  return (select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'org_id',t.org_id,'section_id',t.section_id,'section_label',c.label,'subject',t.subject,'grade',t.grade,
      'board',t.board,'persona',t.persona,'coordinator_user_id',t.coordinator_user_id,'active',t.active) order by t.grade, c.label, t.subject),'[]')
    from classroom.teacher_ids t left join classroom.classrooms c on c.section_id = t.section_id
    where t.org_id = p_org and (p_section is null or t.section_id = p_section));
end $$;

-- Replaces the whole timetable of one class. p_slots: [{teacher_id, weekday, start_time, end_time, period_label?, blueprint_id?, plan_item_id?}]
create or replace function classroom.timetable_set(p_section uuid, p_slots jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; s jsonb; n int := 0;
begin
  select org_id into v_org from classroom.classrooms where section_id = p_section;
  perform classroom.need(v_org is not null and classroom.has_role(v_org,'admin','principal','coordinator'),'Only admin, principal or coordinator can set the timetable');
  perform classroom.need(jsonb_typeof(coalesce(p_slots,'[]'::jsonb)) = 'array','Slots must be a list');
  delete from classroom.timetable_slots where section_id = p_section;
  for s in select * from jsonb_array_elements(coalesce(p_slots,'[]'::jsonb)) loop
    perform classroom.need(exists(select 1 from classroom.teacher_ids t where t.id = (s->>'teacher_id')::uuid and t.section_id = p_section),'Teacher ID is not for this class');
    insert into classroom.timetable_slots(org_id,section_id,teacher_id,weekday,start_time,end_time,period_label,blueprint_id,plan_item_id)
    values (v_org,p_section,(s->>'teacher_id')::uuid,(s->>'weekday')::int,(s->>'start_time')::time,(s->>'end_time')::time,
      nullif(s->>'period_label',''),nullif(s->>'blueprint_id','')::uuid,nullif(s->>'plan_item_id',''));
    n := n + 1;
  end loop;
  perform classroom.log_access(v_org,'write','timetable',p_section,null,jsonb_build_object('slots',n));
  return n;
end $$;

create or replace function classroom.timetable_get(p_section uuid, p_weekday int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform classroom.need(classroom.can_section(p_section),'Not allowed');
  return (select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'teacher_id',x.teacher_id,'weekday',x.weekday,'start_time',to_char(x.start_time,'HH24:MI'),'end_time',to_char(x.end_time,'HH24:MI'),
      'period_label',x.period_label,'blueprint_id',x.blueprint_id,'plan_item_id',x.plan_item_id,'subject',t.subject,'teacher_name',t.persona->>'name','persona',t.persona) order by x.weekday, x.start_time),'[]')
    from classroom.timetable_slots x join classroom.teacher_ids t on t.id = x.teacher_id
    where x.section_id = p_section and t.active and (p_weekday is null or x.weekday = p_weekday));
end $$;

-- What should the board teach now? Time is read in India (IST). Returns {none:true} between periods.
create or replace function classroom.current_slot(p_section uuid, p_at timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_ist timestamp := p_at at time zone 'Asia/Kolkata'; v_wd int := extract(isodow from (p_at at time zone 'Asia/Kolkata'))::int; x record;
begin
  perform classroom.need(classroom.can_section(p_section) or (select auth.role()) = 'service_role','Not allowed');
  select s.*, t.subject, t.grade, t.board, t.persona, t.id tid into x from classroom.timetable_slots s join classroom.teacher_ids t on t.id = s.teacher_id
    where s.section_id = p_section and t.active and s.weekday = v_wd and v_ist::time >= s.start_time and v_ist::time < s.end_time order by s.start_time limit 1;
  if not found then return jsonb_build_object('none',true,'now_ist',to_char(v_ist,'YYYY-MM-DD"T"HH24:MI'),'weekday',v_wd); end if;
  return jsonb_build_object('none',false,'now_ist',to_char(v_ist,'YYYY-MM-DD"T"HH24:MI'),'weekday',v_wd,
    'slot',jsonb_build_object('id',x.id,'start_time',to_char(x.start_time,'HH24:MI'),'end_time',to_char(x.end_time,'HH24:MI'),'period_label',x.period_label),
    'teacher',jsonb_build_object('id',x.tid,'section_id',p_section,'subject',x.subject,'grade',x.grade,'board',x.board,'persona',x.persona),
    'blueprint_id',x.blueprint_id,'plan_item_id',x.plan_item_id);
end $$;

-- Demo data: personas for every class of the school + a Monday–Saturday timetable (6 periods of 40 minutes from 09:00).
create or replace function classroom.seed_demo_teacher_ids(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; subj text[] := array['Maths','Science','English','Social Science','Hindi','Maths'];
  names text[] := array['Meera','Arun','Kavya','Ravi','Sunita','Meera']; hon text[] := array['Ma''am','Sir','Ma''am','Sir','Ma''am','Ma''am'];
  v_ids uuid[]; v_id uuid; i int; wd int; v_n int := 0; v_slots int := 0; k int;
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal'),'Only admin or principal can load demo Teacher IDs');
  for c in select * from classroom.classrooms where org_id = p_org and active loop
    v_ids := '{}';
    for i in 1..5 loop
      insert into classroom.teacher_ids(org_id,section_id,subject,grade,board,persona)
      values (p_org,c.section_id,subj[i],c.grade,c.board,jsonb_build_object('name',names[i]||' '||hon[i],'languages',jsonb_build_array('en','hi','te'),
        'style',case when i in (1,3) then 'warm' when i = 2 then 'playful' else 'crisp' end,'paceWpm',130,'honorific',hon[i]))
      on conflict (section_id,subject) do update set updated_at = now() returning id into v_id;
      v_ids := v_ids || v_id; v_n := v_n + 1;
    end loop;
    delete from classroom.timetable_slots where section_id = c.section_id;
    for wd in 1..6 loop
      for i in 0..5 loop
        k := ((i + wd - 1) % 5) + 1; -- rotate subjects through the week
        insert into classroom.timetable_slots(org_id,section_id,teacher_id,weekday,start_time,end_time,period_label)
        values (p_org,c.section_id,v_ids[k],wd,time '09:00' + i * interval '40 minutes',time '09:40' + i * interval '40 minutes','Period '||(i+1));
        v_slots := v_slots + 1;
      end loop;
    end loop;
  end loop;
  perform classroom.log_access(p_org,'write','seed_demo_teacher_ids',null,null,jsonb_build_object('teachers',v_n,'slots',v_slots));
  return jsonb_build_object('teacher_ids',v_n,'slots',v_slots);
end $$;

do $$ declare f text; begin
  foreach f in array array['teacher_id_upsert(uuid,jsonb)','teacher_id_list(uuid,uuid)','timetable_set(uuid,jsonb)','timetable_get(uuid,int)','current_slot(uuid,timestamptz)','seed_demo_teacher_ids(uuid)'] loop
    execute format('revoke execute on function classroom.%s from public, anon', f);
    execute format('grant execute on function classroom.%s to authenticated, service_role', f);
  end loop; end $$;
