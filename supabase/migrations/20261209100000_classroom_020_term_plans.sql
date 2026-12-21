-- classroom_020: Coordinator OS — term plans, school calendar, planner inputs. Additive only.
create table if not exists classroom.term_plans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, branch_id uuid not null, section_id uuid not null,
  subject text not null, grade int not null, academic_year text not null default '2026-27', term text not null default 'Term 1',
  start_date date not null, end_date date not null,
  items jsonb not null default '[]',               -- [{week,node_id,periods,status,label?,locked?}]
  params jsonb not null default '{}',              -- planner settings used (periods/week, order, buffers) so it can be re-planned
  status text not null default 'draft' check (status in ('draft','proposed','approved','superseded')),
  version int not null default 1,
  approved_by uuid, approved_at timestamptz,
  created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists term_plans_section on classroom.term_plans (section_id, subject, term, status);
create table if not exists classroom.school_calendar (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, branch_id uuid, section_id uuid,
  kind text not null check (kind in ('holiday','no_class','exam_window','event')),
  title text not null, starts_on date not null, ends_on date not null,
  created_by uuid, created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index if not exists school_calendar_org on classroom.school_calendar (org_id, starts_on);
alter table classroom.term_plans enable row level security;
alter table classroom.school_calendar enable row level security;
grant select on classroom.term_plans, classroom.school_calendar to authenticated;
drop policy if exists sel on classroom.term_plans; drop policy if exists sel on classroom.school_calendar;
create policy sel on classroom.term_plans for select to authenticated using (classroom.is_staff(org_id));
create policy sel on classroom.school_calendar for select to authenticated using (classroom.is_staff(org_id));

-- chapter that owns any syllabus node (itself, its parent or its grandparent)
create or replace function classroom._chapter_of(p_node uuid) returns uuid language sql stable security definer set search_path='' as $$
  select case when n.kind='chapter' then n.id when p.kind='chapter' then p.id when g.kind='chapter' then g.id end
  from classroom.syllabus_nodes n left join classroom.syllabus_nodes p on p.id=n.parent_id left join classroom.syllabus_nodes g on g.id=p.parent_id where n.id=p_node $$;
revoke execute on function classroom._chapter_of(uuid) from public, anon, authenticated;

create or replace function classroom._plan_lead(p_org uuid, p_section uuid) returns boolean language sql stable security definer set search_path='' as $$
  select classroom.has_role(p_org,'coordinator','principal','admin') and classroom.staff_section(p_section) $$;
revoke execute on function classroom._plan_lead(uuid,uuid) from public, anon, authenticated;

-- everything the planner needs for one class + subject, in one call (coordinator / principal / admin)
create or replace function classroom.plan_inputs(p_section uuid, p_subject text) returns jsonb language plpgsql security definer set search_path='' as $$
declare c classroom.classrooms; v_ppw int; v_days jsonb; v_cal jsonb; v_year jsonb;
begin
  select * into c from classroom.classrooms where section_id=p_section;
  perform classroom.need(c.id is not null and classroom._plan_lead(c.org_id,p_section),'Only coordinators, principals and admins can plan a term');
  select count(*), coalesce(jsonb_agg(distinct te.day),'[]') into v_ppw, v_days
    from core.timetable_entries te join core.timetable_versions v on v.id=te.version_id and v.status='published' and v.deleted_at is null
    join core.subjects s on s.id=te.subject_id where te.section_id=p_section and te.deleted_at is null and te.org_id=c.org_id and lower(s.name)=lower(p_subject);
  select coalesce(jsonb_agg(x order by x->>'start'),'[]') into v_cal from (
    select jsonb_build_object('id',k.id,'kind',k.kind,'title',k.title,'start',k.starts_on,'end',k.ends_on,'source','classroom') x
      from classroom.school_calendar k where k.org_id=c.org_id and (k.branch_id is null or k.branch_id=c.branch_id) and (k.section_id is null or k.section_id=p_section)
    union all
    select jsonb_build_object('id',e.id,'kind',case when e.layer='holiday' then 'holiday' else 'exam_window' end,'title',e.title,'start',e.starts_on,'end',coalesce(e.ends_on,e.starts_on),'source','school')
      from core.calendar_events e where e.org_id=c.org_id and e.deleted_at is null and e.layer in ('holiday','exam') and coalesce(e.audience,'all')='all'
        and (e.branch_id is null or e.branch_id=c.branch_id) and e.starts_on is not null and not (e.layer='holiday' and coalesce(e.is_working_day,false))) y;
  select to_jsonb(a) into v_year from (select name,starts_on,ends_on from core.academic_years where org_id=c.org_id and deleted_at is null order by is_current desc nulls last, starts_on desc limit 1) a;
  perform classroom.log_access(c.org_id,'read','plan_inputs',p_section);
  return jsonb_build_object('section_id',p_section,'org_id',c.org_id,'branch_id',c.branch_id,'label',c.label,'grade',c.grade,'board',c.board,'subject',p_subject,
    'periods_per_week',nullif(v_ppw,0),'timetable_days',v_days,'calendar',v_cal,'academic_year',v_year,
    'chapters',(select coalesce(jsonb_agg(jsonb_build_object('id',ch.id,'name',ch.name,'seq',ch.seq,'periods',greatest(1,ch.est_periods),
        'prereqs',(select coalesce(jsonb_agg(distinct pc.id),'[]') from classroom.syllabus_nodes t cross join lateral unnest(t.prerequisites) pr(id)
            join classroom.syllabus_nodes pn on pn.id=pr.id join classroom.syllabus_nodes pc on pc.id=case when pn.kind='chapter' then pn.id else pn.parent_id end
            where (t.id=ch.id or t.parent_id=ch.id) and pc.id<>ch.id and pc.kind='chapter')) order by ch.seq),'[]')
        from classroom.syllabus_nodes ch where ch.kind='chapter' and ch.board=c.board and ch.grade=c.grade and lower(ch.subject)=lower(p_subject) and (ch.org_id is null or ch.org_id=c.org_id)),
    'taught',(select coalesce(jsonb_object_agg(x.ch,x.n),'{}') from (select classroom._chapter_of(l.node_id) ch, count(*) n from classroom.class_sessions cs join classroom.lesson_scripts l on l.id=cs.script_id
        where cs.section_id=p_section and cs.status='ended' and lower(l.subject)=lower(p_subject) and l.node_id is not null group by 1) x where x.ch is not null),
    'plans',(select coalesce(jsonb_agg(to_jsonb(t) order by t.updated_at desc),'[]') from classroom.term_plans t where t.section_id=p_section and lower(t.subject)=lower(p_subject) and t.status<>'superseded'));
end $$;

create or replace function classroom.term_plan_save(p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare c classroom.classrooms; old classroom.term_plans; v_id uuid; v_status text; v_keep boolean := coalesce((p->>'keep_approved')::boolean,false);
begin
  select * into c from classroom.classrooms where section_id=(p->>'section_id')::uuid;
  perform classroom.need(c.id is not null and classroom._plan_lead(c.org_id,c.section_id),'Only coordinators, principals and admins can save a plan');
  perform classroom.need(jsonb_typeof(p->'items')='array','Plan items must be a list');
  v_status := case when p->>'status' in ('draft','proposed') then p->>'status' else 'draft' end;
  if p ? 'id' and nullif(p->>'id','') is not null then
    select * into old from classroom.term_plans where id=(p->>'id')::uuid and org_id=c.org_id;
    perform classroom.need(old.id is not null,'Plan not found');
    update classroom.term_plans set items=p->'items',params=coalesce(p->'params',params),start_date=coalesce(nullif(p->>'start_date','')::date,start_date),end_date=coalesce(nullif(p->>'end_date','')::date,end_date),
      status=case when old.status='approved' and v_keep then 'approved' when old.status='superseded' then 'superseded' else v_status end,
      approved_by=case when old.status='approved' and v_keep then (select auth.uid()) else old.approved_by end,approved_at=case when old.status='approved' and v_keep then now() else old.approved_at end,
      version=old.version+1,updated_at=now() where id=old.id returning id into v_id;
  else
    insert into classroom.term_plans(org_id,branch_id,section_id,subject,grade,academic_year,term,start_date,end_date,items,params,status,created_by)
    values (c.org_id,c.branch_id,c.section_id,p->>'subject',c.grade,coalesce(p->>'academic_year','2026-27'),coalesce(p->>'term','Term 1'),(p->>'start_date')::date,(p->>'end_date')::date,p->'items',coalesce(p->'params','{}'),v_status,(select auth.uid())) returning id into v_id;
  end if;
  perform classroom.log_access(c.org_id,'write','term_plan',v_id);
  return v_id;
end $$;

create or replace function classroom.term_plan_approve(p_plan uuid, p_approve boolean) returns void language plpgsql security definer set search_path='' as $$
declare t classroom.term_plans;
begin
  select * into t from classroom.term_plans where id=p_plan;
  perform classroom.need(t.id is not null and classroom._plan_lead(t.org_id,t.section_id),'Only coordinators, principals and admins can approve a plan');
  perform classroom.need(t.status<>'superseded','This plan was replaced by a newer approved plan');
  if p_approve then
    update classroom.term_plans set status='superseded',updated_at=now() where section_id=t.section_id and lower(subject)=lower(t.subject) and term=t.term and status='approved' and id<>t.id;
    update classroom.term_plans set status='approved',approved_by=(select auth.uid()),approved_at=now(),updated_at=now() where id=p_plan;
  else
    update classroom.term_plans set status='draft',approved_by=null,approved_at=null,updated_at=now() where id=p_plan;
  end if;
  perform classroom.log_access(t.org_id,'write','term_plan_approve',p_plan);
end $$;

create or replace function classroom.term_plan_list(p_section uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.staff_section(p_section));
  return (select coalesce(jsonb_agg(to_jsonb(t) order by t.subject,t.term,t.updated_at desc),'[]') from classroom.term_plans t where t.section_id=p_section and t.status<>'superseded');
end $$;

create or replace function classroom.calendar_list(p_org uuid, p_branch uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.is_staff(p_org));
  return (select coalesce(jsonb_agg(to_jsonb(k) order by k.starts_on),'[]') from classroom.school_calendar k where k.org_id=p_org and (p_branch is null or k.branch_id is null or k.branch_id=p_branch));
end $$;
create or replace function classroom.calendar_save(p_org uuid, p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
  perform classroom.need(classroom.has_role(p_org,'coordinator','principal','admin'),'Only coordinators, principals and admins can edit the calendar');
  perform classroom.need(p->>'kind' in ('holiday','no_class','exam_window','event') and length(coalesce(p->>'title',''))>0,'Give the entry a kind and a title');
  if nullif(p->>'id','') is not null then
    update classroom.school_calendar set kind=p->>'kind',title=left(p->>'title',200),starts_on=(p->>'starts_on')::date,ends_on=coalesce(nullif(p->>'ends_on','')::date,(p->>'starts_on')::date),branch_id=nullif(p->>'branch_id','')::uuid,section_id=nullif(p->>'section_id','')::uuid
      where id=(p->>'id')::uuid and org_id=p_org returning id into v_id;
    perform classroom.need(v_id is not null,'Calendar entry not found');
  else
    insert into classroom.school_calendar(org_id,branch_id,section_id,kind,title,starts_on,ends_on,created_by)
    values (p_org,nullif(p->>'branch_id','')::uuid,nullif(p->>'section_id','')::uuid,p->>'kind',left(p->>'title',200),(p->>'starts_on')::date,coalesce(nullif(p->>'ends_on','')::date,(p->>'starts_on')::date),(select auth.uid())) returning id into v_id;
  end if;
  return v_id;
end $$;
create or replace function classroom.calendar_delete(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare k classroom.school_calendar;
begin
  select * into k from classroom.school_calendar where id=p_id;
  perform classroom.need(k.id is not null and classroom.has_role(k.org_id,'coordinator','principal','admin'),'Only coordinators, principals and admins can edit the calendar');
  delete from classroom.school_calendar where id=p_id;
end $$;
