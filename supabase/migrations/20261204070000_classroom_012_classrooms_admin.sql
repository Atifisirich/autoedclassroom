-- classroom_012: create / edit classrooms from the Admin screen (replaces manual SQL, ADMIN_GUIDE §11).
create or replace function classroom.classroom_list(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal'), 'Only the principal or an admin can manage classrooms');
  return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'section_id',c.section_id,'branch_id',c.branch_id,'branch_name',b.name,
      'label',c.label,'grade',c.grade,'board',c.board,'room_label',c.room_label,'device_code',c.device_code,'active',c.active,
      'students',(select count(*) from core.students st where st.section_id=c.section_id and st.deleted_at is null)) order by b.name,c.grade,c.label)
    from classroom.classrooms c join core.branches b on b.id=c.branch_id where c.org_id=p_org),'[]');
end $$;

create or replace function classroom.classroom_sections_available(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal'), 'Only the principal or an admin can manage classrooms');
  return coalesce((select jsonb_agg(jsonb_build_object('section_id',s.id,'name',s.name,'programme',p.name,'branch_id',p.branch_id,'branch_name',b.name,
      'grade',p.level,'board',coalesce(p.board,'CBSE'),'students',(select count(*) from core.students st where st.section_id=s.id and st.deleted_at is null)) order by b.name,p.level,s.name)
    from core.sections s join core.programmes p on p.id=s.programme_id join core.branches b on b.id=p.branch_id
    where s.org_id=p_org and s.deleted_at is null and p.deleted_at is null
      and not exists (select 1 from classroom.classrooms c where c.section_id=s.id)),'[]');
end $$;

-- p_id null = create (needs p_section); p_id set = edit (section cannot change)
create or replace function classroom.classroom_save(p_org uuid, p_id uuid, p_section uuid, p_label text, p_grade int, p_board text,
  p_room text default null, p_code text default null, p_active boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c classroom.classrooms; v_branch uuid; v_code text; v_label text := nullif(trim(p_label),'');
begin
  perform classroom.need(classroom.has_role(p_org,'admin','principal'), 'Only the principal or an admin can manage classrooms');
  perform classroom.need(v_label is not null, 'Give the classroom a name, for example 8B');
  perform classroom.need(p_grade between 1 and 12, 'Grade must be between 1 and 12');
  perform classroom.need(coalesce(nullif(trim(p_board),''),'CBSE') in ('CBSE','ICSE','State','Cambridge','IB'), 'Unknown board');
  v_code := nullif(trim(coalesce(p_code,'')),'');
  if p_id is null then
    perform classroom.need(p_section is not null, 'Choose the class section this board belongs to');
    select p.branch_id into v_branch from core.sections s join core.programmes p on p.id=s.programme_id where s.id=p_section and s.org_id=p_org and s.deleted_at is null;
    perform classroom.need(v_branch is not null, 'That section does not belong to this school');
    perform classroom.need(not exists(select 1 from classroom.classrooms where section_id=p_section), 'That section already has a classroom');
    v_code := coalesce(v_code, upper(regexp_replace(v_label,'[^A-Za-z0-9]','','g'))||'-'||substr(replace(gen_random_uuid()::text,'-',''),1,5));
    perform classroom.need(not exists(select 1 from classroom.classrooms where device_code=v_code), 'That board code is already used by another classroom');
    insert into classroom.classrooms(org_id,branch_id,section_id,label,grade,board,room_label,device_code,active)
      values (p_org,v_branch,p_section,v_label,p_grade,coalesce(nullif(trim(p_board),''),'CBSE'),nullif(trim(coalesce(p_room,'')),''),v_code,coalesce(p_active,true)) returning * into c;
    insert into classroom.school_settings(org_id,branch_id) values (p_org,v_branch) on conflict do nothing;
  else
    select * into c from classroom.classrooms where id=p_id and org_id=p_org;
    perform classroom.need(c.id is not null, 'Classroom not found');
    if v_code is not null then
      perform classroom.need(not exists(select 1 from classroom.classrooms where device_code=v_code and id<>p_id), 'That board code is already used by another classroom');
    end if;
    update classroom.classrooms set label=v_label, grade=p_grade, board=coalesce(nullif(trim(p_board),''),'CBSE'),
      room_label=nullif(trim(coalesce(p_room,'')),''), device_code=coalesce(v_code,device_code), active=coalesce(p_active,active)
      where id=p_id returning * into c;
  end if;
  perform classroom.log_access(p_org,case when p_id is null then 'create' else 'update' end,'classroom',c.id,null,jsonb_build_object('label',c.label,'active',c.active));
  return to_jsonb(c);
end $$;

revoke execute on function classroom.classroom_list(uuid), classroom.classroom_sections_available(uuid),
  classroom.classroom_save(uuid,uuid,uuid,text,int,text,text,text,boolean) from public, anon;
grant execute on function classroom.classroom_list(uuid), classroom.classroom_sections_available(uuid),
  classroom.classroom_save(uuid,uuid,uuid,text,int,text,text,text,boolean) to authenticated;
