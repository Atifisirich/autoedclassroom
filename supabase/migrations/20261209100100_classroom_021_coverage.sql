-- classroom_021: live coverage (planned vs taught vs understood), lag alerts + nightly refresh, Teacher-ID quality view.
create or replace function classroom._cov_status(p_planned int, p_taught int, p_und numeric) returns text language sql immutable set search_path='' as $$
  select case
    when p_taught>0 and p_und is not null and p_und<0.4 then 'at-risk'
    when p_planned is null then case when p_und is not null and p_taught>0 and p_und<0.55 then 'behind' when p_taught>0 then 'on-track' else 'upcoming' end
    when p_planned-p_taught>=3 then 'at-risk'
    when p_planned-p_taught>=1 then 'behind'
    when p_taught>0 and p_und is not null and p_und<0.55 then 'behind'
    when p_planned=0 and p_taught=0 then 'upcoming'
    when p_taught>p_planned and (p_und is null or p_und>=0.6) then 'ahead'
    else 'on-track' end $$;

create or replace function classroom._coverage_subjects(p_section uuid) returns text[] language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(distinct s),'{}') from (
    select t.subject s from classroom.term_plans t where t.section_id=p_section and t.status<>'superseded'
    union select l.subject from classroom.class_sessions cs join classroom.lesson_scripts l on l.id=cs.script_id where cs.section_id=p_section and cs.status='ended') x $$;

create or replace function classroom._coverage_calc(p_section uuid, p_subject text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c classroom.classrooms; pl classroom.term_plans; v_week int;
begin
  select * into c from classroom.classrooms where section_id=p_section;
  select * into pl from classroom.term_plans where section_id=p_section and lower(subject)=lower(p_subject) and status='approved' order by approved_at desc nulls last limit 1;
  if pl.id is not null then v_week := ((date_trunc('week',current_date)::date - date_trunc('week',pl.start_date)::date)/7)+1; end if;
  return jsonb_build_object('subject',p_subject,'plan_id',pl.id,'plan_status',pl.status,'week',v_week,'chapters',(
    select coalesce(jsonb_agg(r.j order by r.seq),'[]') from (
      select ch.seq, jsonb_build_object('node_id',ch.id,'name',ch.name,'seq',ch.seq,
        'planned_to_date', case when pl.id is null then null else x.ptd end,
        'planned_total', case when pl.id is null then ch.est_periods else x.ptot end,
        'taught', x.taught,'understood', x.und,'students', x.n,
        'status', classroom._cov_status(case when pl.id is null then null else x.ptd end, x.taught, x.und)) j
      from classroom.syllabus_nodes ch
      cross join lateral (select
        (select coalesce(sum((i->>'periods')::int),0) from jsonb_array_elements(coalesce(pl.items,'[]')) i where i->>'node_id'=ch.id::text and i->>'status' in ('planned','catchup') and (i->>'week')::int < coalesce(v_week,0))::int ptd,
        (select coalesce(sum((i->>'periods')::int),0) from jsonb_array_elements(coalesce(pl.items,'[]')) i where i->>'node_id'=ch.id::text and i->>'status' in ('planned','catchup'))::int ptot,
        (select count(*) from classroom.class_sessions cs join classroom.lesson_scripts l on l.id=cs.script_id where cs.section_id=p_section and cs.status='ended' and classroom._chapter_of(l.node_id)=ch.id)::int taught,
        (select round(avg(a.s)::numeric,2) from (select avg(m.score) s from classroom.skill_mastery m join core.students st on st.id=m.student_id and st.section_id=p_section and st.deleted_at is null
            where classroom._chapter_of(m.node_id)=ch.id group by m.student_id) a) und,
        (select count(distinct m.student_id) from classroom.skill_mastery m join core.students st on st.id=m.student_id and st.section_id=p_section and st.deleted_at is null where classroom._chapter_of(m.node_id)=ch.id)::int n) x
      where ch.kind='chapter' and ch.board=c.board and ch.grade=c.grade and lower(ch.subject)=lower(p_subject) and (ch.org_id is null or ch.org_id=c.org_id)) r));
end $$;
revoke execute on function classroom._coverage_calc(uuid,text) from public, anon, authenticated;
revoke execute on function classroom._coverage_subjects(uuid) from public, anon, authenticated;

create or replace function classroom.coverage_snapshot(p_section uuid, p_subject text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare c classroom.classrooms; s text;
begin
  perform classroom.need(classroom.staff_section(p_section));
  select * into c from classroom.classrooms where section_id=p_section;
  perform classroom.log_access(c.org_id,'read','coverage',p_section);
  return jsonb_build_object('section_id',p_section,'label',c.label,'as_of',current_date,'subjects',
    (select coalesce(jsonb_agg(classroom._coverage_calc(p_section,x.s) order by x.s),'[]') from unnest(case when p_subject is not null then array[p_subject] else classroom._coverage_subjects(p_section) end) x(s)));
end $$;

-- one row per class x chapter that is behind or at risk (coordinator / principal / admin)
create or replace function classroom.coverage_alerts(p_org uuid, p_branch uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'coordinator','principal','admin'));
  return (select coalesce(jsonb_agg(a order by (case a->>'status' when 'at-risk' then 0 else 1 end),a->>'section'),'[]') from (
    select jsonb_build_object('section_id',c.section_id,'section',c.label,'branch_id',c.branch_id,'subject',cv->>'subject','node_id',ch->>'node_id','chapter',ch->>'name','status',ch->>'status',
      'lag',coalesce((ch->>'planned_to_date')::int,0)-(ch->>'taught')::int,'understood',ch->'understood','plan_id',cv->>'plan_id') a
    from classroom.classrooms c cross join lateral unnest(classroom._coverage_subjects(c.section_id)) sj(s)
    cross join lateral (select classroom._coverage_calc(c.section_id,sj.s) cv) q cross join lateral jsonb_array_elements(q.cv->'chapters') ch
    where c.org_id=p_org and c.active and (p_branch is null or c.branch_id=p_branch) and ch->>'status' in ('behind','at-risk')) z);
end $$;

create table if not exists classroom.coverage_snapshots (
  org_id uuid not null, section_id uuid not null, subject text not null, as_of date not null,
  data jsonb not null, created_at timestamptz not null default now(), primary key (section_id, subject, as_of)
);
alter table classroom.coverage_snapshots enable row level security;
grant select on classroom.coverage_snapshots to authenticated;
drop policy if exists sel on classroom.coverage_snapshots;
create policy sel on classroom.coverage_snapshots for select to authenticated using (classroom.has_role(org_id,'admin','principal','coordinator'));

-- nightly: store a snapshot per class + subject and propose a catch-up decision for every lagging chapter
create or replace function classroom.coverage_refresh(p_org uuid) returns int language plpgsql security definer set search_path='' as $$
declare c record; s text; cv jsonb; ch jsonb; n int := 0; v_lag int;
begin
  for c in select cl.* from classroom.classrooms cl join classroom.school_settings ss on ss.branch_id=cl.branch_id and ss.enabled where cl.org_id=p_org and cl.active loop
    foreach s in array classroom._coverage_subjects(c.section_id) loop
      cv := classroom._coverage_calc(c.section_id,s);
      insert into classroom.coverage_snapshots(org_id,section_id,subject,as_of,data) values (p_org,c.section_id,s,current_date,cv)
        on conflict (section_id,subject,as_of) do update set data=excluded.data,created_at=now();
      n := n+1;
      for ch in select e.value from jsonb_array_elements(cv->'chapters') e where e.value->>'status' in ('behind','at-risk') loop
        v_lag := coalesce((ch->>'planned_to_date')::int,0)-(ch->>'taught')::int;
        perform classroom._decide(p_org,c.branch_id,'coverage_agent','coverage_lag',
          c.label||' · '||s||': '||(ch->>'name')||' is '||(ch->>'status'),
          case when v_lag>0 then v_lag||' period(s) behind the approved plan. ' else '' end||'Add a catch-up slot in the Plan board.',
          jsonb_build_object('section_id',c.section_id,'subject',s,'node_id',ch->>'node_id','status',ch->>'status','lag',v_lag),
          case when ch->>'status'='at-risk' then 'principal' else 'coordinator' end,
          'cov:'||c.section_id||':'||(ch->>'node_id')||':'||date_trunc('week',current_date)::date);
      end loop;
    end loop;
  end loop;
  return n;
end $$;
revoke execute on function classroom.coverage_refresh(uuid) from public, anon, authenticated;

-- hook into the existing nightly job (same body as classroom_010 plus coverage, in its own protected block)
create or replace function classroom.nightly_all() returns void language plpgsql security definer set search_path='' as $$
declare o record;
begin
  for o in select distinct org_id from classroom.school_settings where enabled loop
    begin perform classroom._agent_exec(o.org_id, null, 'nightly', '{}', 'cron');
    exception when others then null;
    end;
    begin perform classroom.coverage_refresh(o.org_id);
    exception when others then null;
    end;
    begin perform classroom.exams_tick(o.org_id);
    exception when others then null;
    end;
  end loop;
end $$;
revoke execute on function classroom.nightly_all() from public, anon, authenticated;

-- ───────────── Teacher-ID quality ─────────────
create table if not exists classroom.quality_notes (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, section_id uuid, script_id uuid, session_id uuid,
  kind text not null check (kind in ('parent_complaint','facilitator_note','review')),
  note text not null, status text not null default 'open' check (status in ('open','resolved')),
  created_by uuid, created_at timestamptz not null default now()
);
create index if not exists quality_notes_org on classroom.quality_notes (org_id, created_at desc);
create table if not exists classroom.lesson_pauses (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, script_id uuid not null, section_id uuid,
  swap_script_id uuid, reason text, active boolean not null default true,
  paused_by uuid, paused_at timestamptz not null default now(), resumed_at timestamptz
);
create unique index if not exists lesson_pauses_one on classroom.lesson_pauses (org_id, script_id, coalesce(section_id,'00000000-0000-0000-0000-000000000000'::uuid)) where active;
alter table classroom.quality_notes enable row level security; alter table classroom.lesson_pauses enable row level security;
grant select on classroom.quality_notes, classroom.lesson_pauses to authenticated;
drop policy if exists sel on classroom.quality_notes; drop policy if exists sel on classroom.lesson_pauses;
create policy sel on classroom.quality_notes for select to authenticated using (classroom.has_role(org_id,'admin','principal','coordinator','reviewer'));
create policy sel on classroom.lesson_pauses for select to authenticated using (classroom.is_staff(org_id));

create or replace function classroom.teacher_quality(p_org uuid, p_branch uuid default null, p_days int default 30) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal','coordinator','reviewer'));
  perform classroom.log_access(p_org,'read','teacher_quality',null);
  return (select coalesce(jsonb_agg(r order by (r->>'lost_rate')::numeric desc nulls last),'[]') from (
    select jsonb_build_object('section_id',c.section_id,'teacher_id',c.label||' · '||coalesce(l.subject,cs.subject,'—'),'section',c.label,'subject',coalesce(l.subject,cs.subject),
      'script_id',l.id,'title',l.title,'node_id',l.node_id,'shared',l.org_id is null,
      'sessions',count(*),'last_session',max(cs.date),
      'lost_rate',round(avg(x.lost::numeric/nullif(x.size,0)),3),
      'lost_students',coalesce(sum(x.lost),0),
      'open_flags',(select count(*) from classroom.lesson_flags f where f.script_id=l.id and f.org_id=p_org and f.status='open'),
      'flagged_answers',coalesce(sum(x.fl),0),
      'complaints',(select count(*) from classroom.quality_notes q where q.org_id=p_org and q.kind='parent_complaint' and q.status='open' and q.section_id=c.section_id and (q.script_id is null or q.script_id=l.id)),
      'facilitator_notes',(select count(*) from classroom.quality_notes q where q.org_id=p_org and q.kind='facilitator_note' and q.section_id=c.section_id and (q.script_id is null or q.script_id=l.id)),
      'paused',exists(select 1 from classroom.lesson_pauses p where p.org_id=p_org and p.script_id=l.id and p.active and (p.section_id is null or p.section_id=c.section_id))) r
    from classroom.class_sessions cs join classroom.classrooms c on c.id=cs.classroom_id left join classroom.lesson_scripts l on l.id=cs.script_id
    cross join lateral (select (select count(distinct ls.student_id) from classroom.lost_signals ls where ls.session_id=cs.id)::int lost,
        (select count(*) from core.students s where s.section_id=cs.section_id and s.deleted_at is null)::int size,
        (select count(*) from classroom.doubt_messages dm join classroom.doubt_threads dt on dt.id=dm.thread_id where dt.session_id=cs.id and dm.flagged)::int fl) x
    where cs.org_id=p_org and cs.status='ended' and cs.date>=current_date-greatest(1,p_days) and (p_branch is null or cs.branch_id=p_branch)
    group by c.section_id,c.label,l.id,l.title,l.node_id,l.org_id,l.subject,cs.subject) z);
end $$;

-- ~10% of recent ended sessions, picked by a stable hash, for the Master Teacher to review
create or replace function classroom.quality_samples(p_org uuid, p_days int default 14, p_pct int default 10) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal','coordinator','reviewer'));
  return (select coalesce(jsonb_agg(r order by r->>'date' desc),'[]') from (
    select jsonb_build_object('session_id',cs.id,'section',c.label,'subject',cs.subject,'title',l.title,'script_id',l.id,'date',cs.date,
      'lost',(select count(distinct ls.student_id) from classroom.lost_signals ls where ls.session_id=cs.id),
      'reviewed',exists(select 1 from classroom.quality_notes q where q.session_id=cs.id and q.kind='review')) r
    from classroom.class_sessions cs join classroom.classrooms c on c.id=cs.classroom_id left join classroom.lesson_scripts l on l.id=cs.script_id
    where cs.org_id=p_org and cs.status='ended' and cs.date>=current_date-greatest(1,p_days)
    order by md5(cs.id::text||'q') limit greatest(1,ceil((select count(*) from classroom.class_sessions x where x.org_id=p_org and x.status='ended' and x.date>=current_date-greatest(1,p_days))*least(100,greatest(1,p_pct))/100.0)::int)) z);
end $$;

create or replace function classroom.quality_note_add(p_org uuid, p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_kind text := p->>'kind';
begin
  perform classroom.need(v_kind in ('parent_complaint','facilitator_note','review'),'Unknown note kind');
  perform classroom.need(length(coalesce(p->>'note',''))>0,'Write a note');
  if v_kind='facilitator_note' then perform classroom.need(classroom.has_role(p_org,'mentor','coordinator','principal','admin') and (nullif(p->>'section_id','') is null or classroom.staff_section((p->>'section_id')::uuid)));
  else perform classroom.need(classroom.has_role(p_org,'admin','principal','coordinator','reviewer')); end if;
  insert into classroom.quality_notes(org_id,section_id,script_id,session_id,kind,note,created_by)
  values (p_org,nullif(p->>'section_id','')::uuid,nullif(p->>'script_id','')::uuid,nullif(p->>'session_id','')::uuid,v_kind,left(p->>'note',1000),(select auth.uid())) returning id into v_id;
  return v_id;
end $$;
create or replace function classroom.quality_note_resolve(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare q classroom.quality_notes;
begin
  select * into q from classroom.quality_notes where id=p_id;
  perform classroom.need(q.id is not null and classroom.has_role(q.org_id,'admin','principal','coordinator'));
  update classroom.quality_notes set status='resolved' where id=p_id;
end $$;
create or replace function classroom.quality_notes_list(p_org uuid, p_script uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal','coordinator','reviewer'));
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc),'[]') from (select * from classroom.quality_notes where org_id=p_org and (p_script is null or script_id=p_script) order by created_at desc limit 100) q);
end $$;

-- Pause (or swap) a lesson for this school, or for one class. The shared library lesson itself is never changed.
create or replace function classroom.lesson_pause_set(p_org uuid, p_script uuid, p_paused boolean, p_section uuid default null, p_swap uuid default null, p_reason text default null) returns void language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal','coordinator'),'Only coordinators and the principal can pause a lesson');
  perform classroom.need(exists(select 1 from classroom.lesson_scripts l where l.id=p_script and (l.org_id is null or l.org_id=p_org)),'Lesson not found');
  perform classroom.need(p_swap is null or exists(select 1 from classroom.lesson_scripts l where l.id=p_swap and l.status='checked' and (l.org_id is null or l.org_id=p_org)),'The replacement lesson must be a checked lesson');
  perform classroom.need(p_section is null or classroom.staff_section(p_section));
  if p_paused then
    update classroom.lesson_pauses set swap_script_id=p_swap,reason=left(p_reason,300) where org_id=p_org and script_id=p_script and coalesce(section_id,'00000000-0000-0000-0000-000000000000')=coalesce(p_section,'00000000-0000-0000-0000-000000000000') and active;
    if not found then insert into classroom.lesson_pauses(org_id,script_id,section_id,swap_script_id,reason,paused_by) values (p_org,p_script,p_section,p_swap,left(p_reason,300),(select auth.uid())); end if;
  else
    update classroom.lesson_pauses set active=false,resumed_at=now() where org_id=p_org and script_id=p_script and active and (p_section is null or section_id=p_section);
  end if;
  perform classroom.log_access(p_org,'write','lesson_pause',p_script);
end $$;
create or replace function classroom.lesson_pauses_list(p_org uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.is_staff(p_org));
  return (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'script_id',p.script_id,'title',l.title,'section_id',p.section_id,'swap_script_id',p.swap_script_id,'swap_title',s.title,'reason',p.reason,'paused_at',p.paused_at) order by p.paused_at desc),'[]')
    from classroom.lesson_pauses p join classroom.lesson_scripts l on l.id=p.script_id left join classroom.lesson_scripts s on s.id=p.swap_script_id where p.org_id=p_org and p.active);
end $$;
