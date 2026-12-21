-- classroom_025: Teaching Blueprints (made once per topic, verified by a Master Teacher / reviewer, reused by every class).
-- Tier B = AI-drafted (status draft / in_review); Tier A = verified. Editing a verified blueprint resets it to draft.
create table classroom.blueprints (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, node_id uuid,
  topic text not null, chapter text, grade int not null check (grade between 1 and 12), subject text not null, board text not null default 'CBSE',
  tier text not null default 'B' check (tier in ('A','B')),
  status text not null default 'draft' check (status in ('draft','in_review','verified')),
  blueprint jsonb not null,
  version int not null default 1,
  review_notes text,
  created_by uuid, verified_by uuid, verified_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on classroom.blueprints (org_id, grade, subject, status);
create index on classroom.blueprints (org_id, lower(topic));
alter table classroom.blueprints enable row level security;
grant select on classroom.blueprints to authenticated;
create policy sel on classroom.blueprints for select to authenticated using (classroom.is_staff(org_id));

-- Save a draft (new, or an edit). Any edit of an in_review / verified blueprint puts it back to draft (tier B) and bumps the version.
create or replace function classroom.blueprint_save(p_org uuid, p_blueprint jsonb, p_id uuid default null, p_node uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r classroom.blueprints; v_bp jsonb := coalesce(p_blueprint,'{}'::jsonb);
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal','coordinator','reviewer'), 'Only reviewers and school leaders can save a blueprint');
  if jsonb_typeof(v_bp) <> 'object' or (v_bp->>'v') is distinct from '2' or jsonb_typeof(v_bp->'seeds') <> 'array' then raise exception 'This is not a Teaching Blueprint v2'; end if;
  if coalesce(v_bp->>'topic','') = '' or coalesce(v_bp->>'subject','') = '' or coalesce((v_bp->>'grade')::int,0) not between 1 and 12 then raise exception 'topic, subject and grade are required'; end if;
  if p_id is null then
    insert into classroom.blueprints(org_id,node_id,topic,chapter,grade,subject,board,tier,status,blueprint,created_by)
    values (p_org,p_node,v_bp->>'topic',nullif(v_bp->>'chapter',''),(v_bp->>'grade')::int,v_bp->>'subject',coalesce(nullif(v_bp->>'board',''),'CBSE'),'B','draft',jsonb_set(v_bp,'{tier}','"B"'),(select auth.uid()))
    returning * into r;
  else
    select * into r from classroom.blueprints where id = p_id and org_id = p_org for update;
    if r.id is null then raise exception 'Blueprint not found'; end if;
    update classroom.blueprints set topic = v_bp->>'topic', chapter = nullif(v_bp->>'chapter',''), grade = (v_bp->>'grade')::int, subject = v_bp->>'subject',
      board = coalesce(nullif(v_bp->>'board',''),board), node_id = coalesce(p_node,node_id), blueprint = jsonb_set(v_bp,'{tier}','"B"'), tier = 'B', status = 'draft',
      version = version + 1, verified_by = null, verified_at = null, updated_at = now()
    where id = p_id returning * into r;
  end if;
  perform classroom.log_access(p_org,'write','blueprint',r.id,null,jsonb_build_object('version',r.version));
  return jsonb_build_object('id',r.id,'status',r.status,'tier',r.tier,'version',r.version);
end $$;

create or replace function classroom.blueprint_get(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r classroom.blueprints;
begin
  select * into r from classroom.blueprints where id = p_id;
  if r.id is null then raise exception 'Blueprint not found'; end if;
  perform classroom.need(classroom.is_staff(r.org_id));
  return jsonb_build_object('id',r.id,'org_id',r.org_id,'node_id',r.node_id,'topic',r.topic,'chapter',r.chapter,'grade',r.grade,'subject',r.subject,'board',r.board,'tier',r.tier,'status',r.status,
    'version',r.version,'review_notes',r.review_notes,'verified_at',r.verified_at,'updated_at',r.updated_at,'blueprint',r.blueprint);
end $$;

create or replace function classroom.blueprint_list(p_org uuid, p_grade int default null, p_subject text default null, p_status text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform classroom.need(classroom.is_staff(p_org));
  return coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'topic',b.topic,'chapter',b.chapter,'grade',b.grade,'subject',b.subject,'board',b.board,'tier',b.tier,'status',b.status,'version',b.version,
      'seeds',jsonb_array_length(coalesce(b.blueprint->'seeds','[]'::jsonb)),'durationMin',b.blueprint->'durationMin','node_id',b.node_id,'updated_at',b.updated_at) order by b.updated_at desc)
    from classroom.blueprints b where b.org_id = p_org and (p_grade is null or b.grade = p_grade) and (p_subject is null or lower(b.subject) = lower(p_subject)) and (p_status is null or b.status = p_status)),'[]'::jsonb);
end $$;

-- draft → in_review (submit) → verified (reviewer / admin only) or back to draft (reject). verified → draft again with 'unverify'.
create or replace function classroom.blueprint_verify(p_id uuid, p_action text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r classroom.blueprints; v_status text; v_tier text;
begin
  select * into r from classroom.blueprints where id = p_id for update;
  if r.id is null then raise exception 'Blueprint not found'; end if;
  if p_action = 'submit' then
    perform classroom.need(classroom.has_role(r.org_id,'admin','principal','coordinator','reviewer'));
    if r.status <> 'draft' then raise exception 'Only a draft can be submitted'; end if;
    v_status := 'in_review'; v_tier := 'B';
  elsif p_action in ('verify','reject') then
    perform classroom.need(classroom.has_role(r.org_id,'reviewer','admin'), 'Only a Reviewer (Master Teacher) can verify a blueprint');
    if r.status <> 'in_review' then raise exception 'The blueprint is not waiting for review'; end if;
    v_status := case p_action when 'verify' then 'verified' else 'draft' end; v_tier := case p_action when 'verify' then 'A' else 'B' end;
  elsif p_action = 'unverify' then
    perform classroom.need(classroom.has_role(r.org_id,'reviewer','admin','coordinator','principal'));
    v_status := 'draft'; v_tier := 'B';
  else raise exception 'Unknown action'; end if;
  update classroom.blueprints set status = v_status, tier = v_tier, blueprint = jsonb_set(blueprint,'{tier}',to_jsonb(v_tier)), review_notes = coalesce(p_note,review_notes),
    verified_by = case when v_status = 'verified' then (select auth.uid()) else null end, verified_at = case when v_status = 'verified' then now() else null end, updated_at = now()
  where id = p_id returning * into r;
  perform classroom.log_access(r.org_id,'review:'||p_action,'blueprint',r.id,null,jsonb_build_object('note',p_note));
  return jsonb_build_object('id',r.id,'status',r.status,'tier',r.tier,'version',r.version);
end $$;
