
create or replace function classroom.load_syllabus(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare b jsonb; ch jsonb; tp jsonb; sk text; v_ch uuid; v_tp uuid; v_seq int; v_tseq int; v_n int := 0; v_blocks int := 0;
begin
  perform classroom.need(exists(select 1 from classroom.role_grants g where g.user_id=(select auth.uid()) and g.revoked_at is null and g.role in ('admin','principal')),'Only an admin can load the syllabus');
  for b in select * from jsonb_array_elements(p->'subjects') loop
    if exists(select 1 from classroom.syllabus_nodes where org_id is null and board=b->>'board' and grade=(b->>'grade')::int and subject=b->>'subject') then continue; end if;
    v_blocks := v_blocks+1; v_seq := 0;
    for ch in select * from jsonb_array_elements(b->'chapters') loop
      v_seq := v_seq+1;
      insert into classroom.syllabus_nodes(org_id,board,grade,subject,kind,seq,name,est_periods,syllabus_year) values (null,b->>'board',(b->>'grade')::int,b->>'subject','chapter',v_seq,ch->>'name',coalesce((ch->>'est_periods')::int,8),p->>'syllabus_year') returning id into v_ch;
      v_tseq := 0;
      for tp in select * from jsonb_array_elements(ch->'topics') loop
        v_tseq := v_tseq+1;
        insert into classroom.syllabus_nodes(org_id,board,grade,subject,kind,parent_id,seq,name,syllabus_year) values (null,b->>'board',(b->>'grade')::int,b->>'subject','topic',v_ch,v_tseq,tp->>'name',p->>'syllabus_year') returning id into v_tp;
        v_n := v_n+1;
        for sk in select jsonb_array_elements_text(coalesce(tp->'skills','[]'::jsonb)) loop
          insert into classroom.syllabus_nodes(org_id,board,grade,subject,kind,parent_id,seq,name,syllabus_year) values (null,b->>'board',(b->>'grade')::int,b->>'subject','skill',v_tp,0,sk,p->>'syllabus_year');
        end loop;
      end loop;
    end loop;
  end loop;
  -- resolve prerequisites by topic name (same subject, same or lower grade)
  for b in select * from jsonb_array_elements(p->'subjects') loop
    for ch in select * from jsonb_array_elements(b->'chapters') loop
      for tp in select * from jsonb_array_elements(ch->'topics') loop
        if jsonb_array_length(coalesce(tp->'prerequisites','[]'::jsonb))>0 then
          update classroom.syllabus_nodes t set prerequisites=coalesce((select array_agg(distinct x.id) from classroom.syllabus_nodes x where x.kind='topic' and x.org_id is null and x.subject=t.subject and x.grade<=t.grade and x.id<>t.id and x.name in (select jsonb_array_elements_text(tp->'prerequisites'))),'{}')
          where t.kind='topic' and t.org_id is null and t.board=b->>'board' and t.grade=(b->>'grade')::int and t.subject=b->>'subject' and t.name=tp->>'name' and coalesce(cardinality(t.prerequisites),0)=0;
        end if;
      end loop;
    end loop;
  end loop;
  return jsonb_build_object('blocks_loaded',v_blocks,'topics',v_n);
end $$;
;
