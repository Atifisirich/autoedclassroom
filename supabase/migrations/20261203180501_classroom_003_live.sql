-- Live classroom API: scripts for students, sessions, polls, lost/hand signals, mastery evidence, end-of-class hand-off.
create or replace function classroom.me_student(p_section uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select g.student_id from classroom.role_grants g join core.students s on s.id = g.student_id
  where g.user_id = (select auth.uid()) and g.role = 'student' and g.revoked_at is null and s.section_id = p_section limit 1 $$;

create or replace function classroom.sanitize_script(p_script jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select (p_script - 'worksheetQuestions' - 'worksheets') || jsonb_build_object('questions',
    coalesce((select jsonb_object_agg(k, v - 'answer' - 'explain' - 'rubric') from jsonb_each(p_script->'questions') as e(k,v)), '{}'::jsonb)) $$;
create or replace function classroom.sanitize_question(p_q jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select p_q - 'answer' - 'explain' - 'rubric' - 'similar' $$;

create or replace function classroom.checked_scripts(p_section uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c classroom.classrooms;
begin
  select * into c from classroom.classrooms where section_id = p_section;
  perform classroom.need(classroom.can_section(p_section));
  return coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'title',l.title,'subject',l.subject,'grade',l.grade,'version',l.version,
      'node_id',l.node_id,'shared',l.org_id is null,'segments',jsonb_array_length(l.script->'segments'),'checked_at',l.checked_at) order by l.subject, l.title)
    from classroom.lesson_scripts l where l.status = 'checked' and l.grade = c.grade and (l.org_id is null or l.org_id = c.org_id)), '[]'::jsonb);
end $$;

create or replace function classroom.student_script(p_script uuid, p_section uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l classroom.lesson_scripts; c classroom.classrooms;
begin
  perform classroom.need(classroom.can_section(p_section));
  select * into c from classroom.classrooms where section_id = p_section;
  select * into l from classroom.lesson_scripts where id = p_script and status = 'checked' and (org_id is null or org_id = c.org_id);
  if l.id is null then raise exception 'Lesson is not available'; end if;
  return jsonb_build_object('id',l.id,'title',l.title,'subject',l.subject,'grade',l.grade,'version',l.version,'script',classroom.sanitize_script(l.script));
end $$;

-- mastery: exponentially weighted score per student × skill node, with the evidence trail kept (last 12)
create or replace function classroom.apply_evidence(p_org uuid, p_student uuid, p_node uuid, p_correct boolean, p_ref jsonb default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare v_house text;
begin
  if p_node is not null then
    insert into classroom.skill_mastery as m (org_id, student_id, node_id, score, attempts, correct, evidence)
    values (p_org, p_student, p_node, 0.5 + 0.3 * (case when p_correct then 0.5 else -0.5 end), 1, p_correct::int,
            jsonb_build_array(p_ref || jsonb_build_object('ok',p_correct,'at',now())))
    on conflict (student_id, node_id) do update set
      score = m.score + 0.3 * ((case when p_correct then 1 else 0 end) - m.score),
      attempts = m.attempts + 1, correct = m.correct + p_correct::int,
      evidence = (select coalesce(jsonb_agg(e),'[]'::jsonb) from (select e from jsonb_array_elements(
                   m.evidence || jsonb_build_array(p_ref || jsonb_build_object('ok',p_correct,'at',now()))) with ordinality as t(e,i)
                   order by i desc limit 12) x),
      updated_at = now();
    if p_correct then
      update classroom.practice_goals set done = least(target, done + 1),
        status = case when done + 1 >= target then 'done' else status end
      where student_id = p_student and status = 'active' and p_node = any(node_ids);
    end if;
  end if;
  insert into classroom.student_stats as s (org_id, student_id, streak_days, last_active, points)
  values (p_org, p_student, 1, current_date, p_correct::int)
  on conflict (student_id) do update set
    streak_days = case when s.last_active = current_date then s.streak_days
                       when s.last_active = current_date - 1 then s.streak_days + 1 else 1 end,
    last_active = current_date, points = s.points + p_correct::int;
  if p_correct and coalesce(p_ref->>'src','') in ('worksheet','fixit','tutor') then
    select coalesce(p.house, st.house) into v_house from core.students st left join classroom.student_prefs p on p.student_id = st.id where st.id = p_student;
    if v_house is not null then
      insert into classroom.house_points(org_id, house, student_id, points, reason) values (p_org, v_house, p_student, 1, 'practice');
    end if;
  end if;
end $$;
revoke execute on function classroom.apply_evidence(uuid,uuid,uuid,boolean,jsonb) from authenticated;

create or replace function classroom.session_start(p_classroom uuid, p_script uuid, p_mode text default 'full_teach', p_period int default null, p_lang text default 'en')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c classroom.classrooms; l classroom.lesson_scripts; s classroom.class_sessions;
begin
  select * into c from classroom.classrooms where id = p_classroom and active;
  if c.id is null then raise exception 'Classroom not found'; end if;
  perform classroom.need(classroom.staff_section(c.section_id) and classroom.has_role(c.org_id,'mentor','coordinator','admin','principal'),
    'A Classroom Mentor must start the class');
  perform classroom.need(classroom.module_on(c.org_id, c.branch_id), 'AutoEd Classroom is switched off for this campus');
  if p_script is not null then
    select * into l from classroom.lesson_scripts where id = p_script;
    if l.id is null or l.status <> 'checked' or (l.org_id is not null and l.org_id <> c.org_id) then
      raise exception 'Only a checked lesson can be taught'; end if;
  elsif p_mode not in ('co_teach','practice') then
    raise exception 'Pick a checked lesson for this mode';
  end if;
  update classroom.class_sessions set status = 'ended', ended_at = now() where classroom_id = c.id and status in ('live','paused');
  insert into classroom.class_sessions(org_id,branch_id,classroom_id,section_id,script_id,mode,mentor_user_id,subject,period_seq,cursor)
  values (c.org_id,c.branch_id,c.id,c.section_id,p_script,p_mode,(select auth.uid()),l.subject,p_period,
          jsonb_build_object('seg',0,'pace',1,'lang',p_lang))
  returning * into s;
  insert into classroom.session_events(org_id,session_id,actor,user_id,kind,payload)
  values (c.org_id,s.id,'mentor',(select auth.uid()),'session.start',jsonb_build_object('mode',p_mode,'script',p_script,'version',l.version));
  return to_jsonb(s);
end $$;

create or replace function classroom.session_update(p_session uuid, p_status text default null, p_cursor jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s classroom.class_sessions;
begin
  select * into s from classroom.class_sessions where id = p_session;
  perform classroom.need(classroom.staff_section(s.section_id));
  if s.status = 'ended' then return; end if;
  update classroom.class_sessions set status = coalesce(p_status, status), cursor = cursor || coalesce(p_cursor,'{}'::jsonb)
  where id = p_session and coalesce(p_status,'live') in ('live','paused');
end $$;

create or replace function classroom.session_event(p_session uuid, p_actor text, p_kind text, p_payload jsonb default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare s classroom.class_sessions;
begin
  select * into s from classroom.class_sessions where id = p_session;
  perform classroom.need(classroom.staff_section(s.section_id));
  insert into classroom.session_events(org_id,session_id,actor,user_id,kind,payload)
  values (s.org_id,p_session,p_actor,(select auth.uid()),p_kind,coalesce(p_payload,'{}'::jsonb));
end $$;

create or replace function classroom.active_session(p_section uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform classroom.need(classroom.can_section(p_section));
  return (select to_jsonb(s) from classroom.class_sessions s where s.section_id = p_section and s.status in ('live','paused')
          order by s.started_at desc limit 1);
end $$;

create or replace function classroom.lost_count(p_session uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'count', (select count(distinct l.student_id) from classroom.lost_signals l where l.session_id = p_session and l.at > now() - interval '3 minutes'),
    'total', (select count(*) from core.students st join classroom.class_sessions s on s.section_id = st.section_id where s.id = p_session and st.deleted_at is null)) $$;
revoke execute on function classroom.lost_count(uuid) from authenticated;

create or replace function classroom.poll_tally(p_poll uuid, p_names boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('poll_id',p.id,'kind',p.kind,'closed',p.closed_at is not null,
    'question', case when p_names or p.closed_at is not null then p.question else classroom.sanitize_question(p.question) end,
    'answer', case when p_names or p.closed_at is not null then p.answer_key end,
    'counts', coalesce((select jsonb_object_agg(a, n) from (select r.answer a, count(*) n from classroom.poll_responses r where r.poll_id = p.id group by 1) x),'{}'::jsonb),
    'responded', (select count(*) from classroom.poll_responses r where r.poll_id = p.id),
    'correct', (select count(*) from classroom.poll_responses r where r.poll_id = p.id and r.correct),
    'total', (select count(*) from core.students st join classroom.class_sessions s on s.section_id = st.section_id where s.id = p.session_id and st.deleted_at is null),
    'waiting', case when p_names then (select coalesce(jsonb_agg(jsonb_build_object('id',st.id,'name',classroom.student_name(st.id))),'[]'::jsonb)
        from core.students st join classroom.class_sessions s on s.section_id = st.section_id
        where s.id = p.session_id and st.deleted_at is null and not exists(select 1 from classroom.poll_responses r where r.poll_id = p.id and r.student_id = st.id)) end)
  from classroom.polls p where p.id = p_poll $$;
revoke execute on function classroom.poll_tally(uuid,boolean) from authenticated;

create or replace function classroom.session_state(p_session uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s classroom.class_sessions; v_staff boolean; v_me uuid; v_poll uuid;
begin
  select * into s from classroom.class_sessions where id = p_session;
  if s.id is null then raise exception 'Session not found'; end if;
  perform classroom.need(classroom.can_section(s.section_id));
  v_staff := classroom.staff_section(s.section_id);
  v_me := classroom.me_student(s.section_id);
  select id into v_poll from classroom.polls where session_id = p_session and closed_at is null order by opened_at desc limit 1;
  return jsonb_build_object('session', to_jsonb(s), 'staff', v_staff, 'me', v_me,
    'poll', case when v_poll is not null then classroom.poll_tally(v_poll, v_staff) end,
    'my_answer', (select r.answer from classroom.poll_responses r where r.poll_id = v_poll and r.student_id = v_me),
    'lost', classroom.lost_count(p_session),
    'hands', case when v_staff then (select coalesce(jsonb_agg(jsonb_build_object('student_id',h.student_id,'name',classroom.student_name(h.student_id),'at',h.at) order by h.at),'[]'::jsonb)
        from classroom.hand_raises h where h.session_id = p_session and h.status = 'up')
      else (select coalesce(jsonb_agg(jsonb_build_object('student_id',h.student_id)),'[]'::jsonb) from classroom.hand_raises h where h.session_id = p_session and h.status = 'up' and h.student_id = v_me) end);
end $$;

create or replace function classroom.poll_open(p_session uuid, p_qref text default null, p_kind text default 'check', p_question jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s classroom.class_sessions; q jsonb; v_node uuid; v_id uuid; v_script jsonb;
begin
  select * into s from classroom.class_sessions where id = p_session;
  perform classroom.need(classroom.staff_section(s.section_id));
  if s.status = 'ended' then raise exception 'Class has ended'; end if;
  if p_qref is not null then
    select script into v_script from classroom.lesson_scripts where id = s.script_id;
    q := v_script->'questions'->p_qref;
    if q is null then raise exception 'Question % is not in this lesson', p_qref; end if;
    select nullif(sk->>'nodeId','')::uuid into v_node from jsonb_array_elements(coalesce(v_script->'skills','[]'::jsonb)) sk where sk->>'id' = q->>'skill';
  else q := p_question; end if;
  if q is null then raise exception 'No question given'; end if;
  update classroom.polls set closed_at = now() where session_id = p_session and closed_at is null;
  insert into classroom.polls(org_id,session_id,kind,question,answer_key,node_id,qref)
  values (s.org_id,p_session,p_kind,q,q->>'answer',v_node,p_qref) returning id into v_id;
  insert into classroom.session_events(org_id,session_id,actor,user_id,kind,payload)
  values (s.org_id,p_session,'agent',(select auth.uid()),'poll.open',jsonb_build_object('poll',v_id,'qref',p_qref,'kind',p_kind));
  return jsonb_build_object('poll_id',v_id,'kind',p_kind,'question',classroom.sanitize_question(q));
end $$;

create or replace function classroom.answer_matches(p_answer text, p_key text) returns boolean language sql immutable set search_path = '' as $$
  select case when p_key is null then null
    when lower(regexp_replace(trim(p_answer),'\s+','','g')) = lower(regexp_replace(trim(p_key),'\s+','','g')) then true
    when p_answer ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$' and p_key ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$' then abs(p_answer::numeric - p_key::numeric) < 0.0005
    else false end $$;

create or replace function classroom.poll_respond(p_poll uuid, p_answer text, p_ms int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p classroom.polls; s classroom.class_sessions; v_student uuid; v_ok boolean;
begin
  select * into p from classroom.polls where id = p_poll;
  select * into s from classroom.class_sessions where id = p.session_id;
  v_student := classroom.me_student(s.section_id);
  perform classroom.need(v_student is not null, 'Only a student of this class can answer');
  if p.closed_at is not null then raise exception 'This question is closed'; end if;
  if length(coalesce(p_answer,'')) > 500 then raise exception 'Answer too long'; end if;
  v_ok := classroom.answer_matches(p_answer, p.answer_key);
  insert into classroom.poll_responses(org_id,poll_id,student_id,answer,correct,ms)
  values (p.org_id,p_poll,v_student,p_answer,v_ok,p_ms)
  on conflict (poll_id, student_id) do nothing;
  if found and v_ok is not null then
    perform classroom.apply_evidence(p.org_id, v_student, p.node_id, v_ok,
      jsonb_build_object('src', case when p.kind = 'exit' then 'exit_ticket' else 'poll' end, 'poll', p_poll, 'q', left(p.question->>'text',120)));
  end if;
  return jsonb_build_object('recorded', true);
end $$;

create or replace function classroom.poll_results(p_poll uuid, p_close boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p classroom.polls; s classroom.class_sessions;
begin
  select * into p from classroom.polls where id = p_poll;
  select * into s from classroom.class_sessions where id = p.session_id;
  perform classroom.need(classroom.staff_section(s.section_id));
  if p_close and p.closed_at is null then
    update classroom.polls set closed_at = now() where id = p_poll;
    insert into classroom.session_events(org_id,session_id,actor,kind,payload) values (p.org_id,p.session_id,'agent','poll.close',classroom.poll_tally(p_poll,false) - 'question');
  end if;
  return classroom.poll_tally(p_poll, true);
end $$;

-- demo aid for sales visits: fills in answers for students without a device. Marked simulated, never feeds mastery.
create or replace function classroom.simulate_poll(p_poll uuid, p_accuracy numeric default 0.7) returns int
language plpgsql security definer set search_path = '' as $$
declare p classroom.polls; s classroom.class_sessions; n int; v_opts jsonb;
begin
  select * into p from classroom.polls where id = p_poll;
  select * into s from classroom.class_sessions where id = p.session_id;
  perform classroom.need(classroom.staff_section(s.section_id));
  if p.closed_at is not null then return 0; end if;
  v_opts := coalesce(p.question->'options','[]'::jsonb);
  insert into classroom.poll_responses(org_id,poll_id,student_id,answer,correct,ms,simulated)
  select p.org_id, p.id, st.id, x.ans, classroom.answer_matches(x.ans, p.answer_key), (2000 + random()*9000)::int, true
  from core.students st
  cross join lateral (select case when random() + (st.id is null)::int < p_accuracy or jsonb_array_length(v_opts) = 0 then coalesce(p.answer_key,'')
       else coalesce((select o from jsonb_array_elements_text(v_opts) o where o <> p.answer_key order by random() + (st.id is null)::int limit 1), p.answer_key) end ans) x
  where st.section_id = s.section_id and st.deleted_at is null and random() < 0.92
    and not exists(select 1 from classroom.role_grants g where g.student_id = st.id and g.role = 'student' and g.revoked_at is null)
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function classroom.lost_signal(p_session uuid, p_segment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare s classroom.class_sessions; v_student uuid;
begin
  select * into s from classroom.class_sessions where id = p_session;
  v_student := classroom.me_student(s.section_id);
  perform classroom.need(v_student is not null and s.status <> 'ended');
  if not exists(select 1 from classroom.lost_signals where session_id = p_session and student_id = v_student and at > now() - interval '45 seconds') then
    insert into classroom.lost_signals(org_id,session_id,student_id,segment_id) values (s.org_id,p_session,v_student,p_segment);
  end if;
end $$;
create or replace function classroom.simulate_lost(p_session uuid, p_n int default 6) returns void
language plpgsql security definer set search_path = '' as $$
declare s classroom.class_sessions;
begin
  select * into s from classroom.class_sessions where id = p_session;
  perform classroom.need(classroom.staff_section(s.section_id));
  insert into classroom.lost_signals(org_id,session_id,student_id,segment_id)
  select s.org_id, p_session, st.id, 'simulated' from core.students st where st.section_id = s.section_id and st.deleted_at is null order by random() limit p_n;
end $$;

create or replace function classroom.hand_raise(p_session uuid, p_up boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare s classroom.class_sessions; v_student uuid;
begin
  select * into s from classroom.class_sessions where id = p_session;
  v_student := classroom.me_student(s.section_id);
  perform classroom.need(v_student is not null and s.status <> 'ended');
  insert into classroom.hand_raises(org_id,session_id,student_id,status) values (s.org_id,p_session,v_student, case when p_up then 'up' else 'down' end)
  on conflict (session_id, student_id) do update set status = excluded.status, at = now();
end $$;
create or replace function classroom.hand_answer(p_session uuid, p_student uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s classroom.class_sessions;
begin
  select * into s from classroom.class_sessions where id = p_session;
  perform classroom.need(classroom.staff_section(s.section_id));
  update classroom.hand_raises set status = 'answered' where session_id = p_session and student_id = p_student;
end $$;

create or replace function classroom.cold_call(p_session uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s classroom.class_sessions; v_student uuid;
begin
  select * into s from classroom.class_sessions where id = p_session;
  perform classroom.need(classroom.staff_section(s.section_id));
  select st.id into v_student from core.students st where st.section_id = s.section_id and st.deleted_at is null
  order by (select count(*) from classroom.cold_calls c where c.session_id = p_session and c.student_id = st.id), random() limit 1;
  insert into classroom.cold_calls(org_id,session_id,student_id) values (s.org_id,p_session,v_student);
  return jsonb_build_object('id',v_student,'name',classroom.student_name(v_student));
end $$;

create or replace function classroom.behaviour_log(p_student uuid, p_category text, p_note text, p_session uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_section uuid; v_id uuid;
begin
  perform classroom.need(classroom.staff_student(p_student));
  select org_id, section_id into v_org, v_section from core.students where id = p_student;
  insert into classroom.behaviour_logs(org_id,student_id,section_id,session_id,category,note,logged_by)
  values (v_org,p_student,v_section,p_session,coalesce(p_category,'note'),p_note,(select auth.uid())) returning id into v_id;
  perform classroom.log_access(v_org,'write','behaviour_log',v_id,p_student);
  return v_id;
end $$;

create or replace function classroom.lesson_flag(p_session uuid, p_segment text, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s classroom.class_sessions; v_id uuid;
begin
  select * into s from classroom.class_sessions where id = p_session;
  perform classroom.need(classroom.staff_section(s.section_id));
  insert into classroom.lesson_flags(org_id,script_id,session_id,segment_id,note,flagged_by)
  values (s.org_id,s.script_id,p_session,p_segment,p_note,(select auth.uid())) returning id into v_id;
  insert into classroom.session_events(org_id,session_id,actor,user_id,kind,payload)
  values (s.org_id,p_session,'mentor',(select auth.uid()),'lesson.flag',jsonb_build_object('segment',p_segment,'note',p_note));
  return v_id;
end $$;

-- end of class: recap → every student's notebook, levelled worksheets assigned by each child's mastery
create or replace function classroom.session_end(p_session uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s classroom.class_sessions; l classroom.lesson_scripts; v_nodes uuid[]; lvl text; v_ws uuid; v_notes int := 0; v_assigned int := 0;
        v_qs jsonb; v_recap text;
begin
  select * into s from classroom.class_sessions where id = p_session;
  perform classroom.need(classroom.staff_section(s.section_id));
  if s.status = 'ended' then return s.summary; end if;
  update classroom.polls set closed_at = now() where session_id = p_session and closed_at is null;
  select * into l from classroom.lesson_scripts where id = s.script_id;
  if l.id is not null then
    select array_agg(nullif(sk->>'nodeId','')::uuid) filter (where nullif(sk->>'nodeId','') is not null) into v_nodes
      from jsonb_array_elements(coalesce(l.script->'skills','[]'::jsonb)) sk;
    select string_agg(pt, E'\n') into v_recap from jsonb_array_elements_text(coalesce(l.script->'recap'->'points','[]'::jsonb)) pt;
    insert into classroom.notes(org_id,student_id,subject,node_id,session_id,kind,title,content,text_index)
    select s.org_id, st.id, l.subject, l.node_id, p_session, 'auto', l.title,
           jsonb_build_object('script_id',l.id,'version',l.version,'recap',l.script->'recap','dinner',l.script->'dinner'),
           l.title || E'\n' || coalesce(v_recap,'')
    from core.students st where st.section_id = s.section_id and st.deleted_at is null
      and not exists(select 1 from classroom.notes n where n.student_id = st.id and n.session_id = p_session and n.kind = 'auto');
    get diagnostics v_notes = row_count;
    if l.script ? 'worksheets' then
      foreach lvl in array array['support','core','stretch'] loop
        select coalesce(jsonb_agg(l.script->'worksheetQuestions'->(qid #>> '{}')),'[]'::jsonb) into v_qs
          from jsonb_array_elements(coalesce(l.script->'worksheets'->lvl,'[]'::jsonb)) qid
          where l.script->'worksheetQuestions' ? (qid #>> '{}');
        if jsonb_array_length(v_qs) > 0 then
          insert into classroom.worksheets(org_id,section_id,script_id,session_id,node_id,subject,title,level,questions,due_on)
          values (s.org_id,s.section_id,l.id,p_session,l.node_id,l.subject,l.title||' — practice',lvl,
                  jsonb_build_object('items',v_qs,'skills',l.script->'skills'), current_date + 1) returning id into v_ws;
          insert into classroom.worksheet_assignments(org_id,worksheet_id,student_id)
          select s.org_id, v_ws, x.id from (
            select st.id, case when coalesce(p.simplified_worksheets,false) then 'support'
                when m.avg_score is null then 'core' when m.avg_score < 0.45 then 'support' when m.avg_score >= 0.8 then 'stretch' else 'core' end as lv
            from core.students st left join classroom.student_prefs p on p.student_id = st.id
            left join lateral (select avg(score) avg_score from classroom.skill_mastery sm where sm.student_id = st.id and sm.node_id = any(coalesce(v_nodes,'{}'))) m on true
            where st.section_id = s.section_id and st.deleted_at is null) x where x.lv = lvl;
          get diagnostics v_assigned = row_count;
        end if;
      end loop;
    end if;
  end if;
  update classroom.class_sessions set status = 'ended', ended_at = now(),
    summary = jsonb_build_object('notes',v_notes,
      'polls',(select count(*) from classroom.polls where session_id = p_session),
      'accuracy',(select round(avg(r.correct::int)::numeric,2) from classroom.poll_responses r join classroom.polls p on p.id = r.poll_id where p.session_id = p_session and r.correct is not null),
      'exit_accuracy',(select round(avg(r.correct::int)::numeric,2) from classroom.poll_responses r join classroom.polls p on p.id = r.poll_id where p.session_id = p_session and p.kind = 'exit' and r.correct is not null),
      'lost_signals',(select count(*) from classroom.lost_signals where session_id = p_session),
      'doubts',(select count(*) from classroom.doubt_threads where session_id = p_session),
      'flags',(select count(*) from classroom.lesson_flags where session_id = p_session),
      'worksheets_assigned',(select count(*) from classroom.worksheet_assignments a join classroom.worksheets w on w.id = a.worksheet_id where w.session_id = p_session))
  where id = p_session returning summary into v_qs;
  insert into classroom.session_events(org_id,session_id,actor,user_id,kind,payload) values (s.org_id,p_session,'mentor',(select auth.uid()),'session.end',v_qs);
  return v_qs;
end $$;

create or replace function classroom.session_log(p_session uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s classroom.class_sessions;
begin
  select * into s from classroom.class_sessions where id = p_session;
  perform classroom.need(classroom.staff_section(s.section_id));
  perform classroom.log_access(s.org_id,'read','session_log',p_session);
  return jsonb_build_object('session',to_jsonb(s),
    'events',(select coalesce(jsonb_agg(jsonb_build_object('at',e.at,'actor',e.actor,'kind',e.kind,'payload',e.payload) order by e.id),'[]'::jsonb) from classroom.session_events e where e.session_id = p_session));
end $$;

create or replace function classroom.sessions_recent(p_section uuid, p_limit int default 20) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform classroom.need(classroom.can_section(p_section));
  return coalesce((select jsonb_agg(x) from (select jsonb_build_object('id',s.id,'date',s.date,'status',s.status,'mode',s.mode,'subject',s.subject,
      'script_id',s.script_id,'title',l.title,'started_at',s.started_at,'ended_at',s.ended_at,'summary',s.summary) x
    from classroom.class_sessions s left join classroom.lesson_scripts l on l.id = s.script_id
    where s.section_id = p_section order by s.started_at desc limit p_limit) t),'[]'::jsonb);
end $$;

-- Realtime: private channel "cls:<section_id>" for board mirror / polls / signals. Only members of that section may join.
create or replace function classroom.can_topic(p_topic text) returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if p_topic !~ '^cls:[0-9a-f-]{36}$' then return false; end if;
  return classroom.can_section(substr(p_topic, 5)::uuid);
end $$;
create policy classroom_rt_read on realtime.messages for select to authenticated using (classroom.can_topic((select realtime.topic())));
create policy classroom_rt_write on realtime.messages for insert to authenticated with check (classroom.can_topic((select realtime.topic())));;
