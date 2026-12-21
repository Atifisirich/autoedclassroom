-- classroom_022: exam wizard — blueprint/variants/marking scheme, review approval, release dates, reminders, moderation sample.
alter table classroom.exams
  add column if not exists release_at timestamptz,
  add column if not exists results_release_at timestamptz,
  add column if not exists results_auto boolean not null default false,
  add column if not exists scheduled_by uuid,
  add column if not exists syllabus jsonb not null default '[]',
  add column if not exists blueprint jsonb,
  add column if not exists marking_scheme jsonb,
  add column if not exists variants jsonb not null default '[]',
  add column if not exists meta jsonb not null default '{}',
  add column if not exists review_status text not null default 'none',
  add column if not exists reviewed_by uuid, add column if not exists reviewed_at timestamptz, add column if not exists review_note text,
  add column if not exists announced_at timestamptz, add column if not exists reminded_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='exams_review_status_chk') then
    alter table classroom.exams add constraint exams_review_status_chk check (review_status in ('none','pending','approved','rejected'));
  end if;
end $$;
alter table classroom.exam_sessions add column if not exists variant text;

create table if not exists classroom.exam_moderation (
  id uuid primary key default gen_random_uuid(), org_id uuid not null,
  exam_id uuid not null references classroom.exams(id) on delete cascade,
  exam_session_id uuid not null references classroom.exam_sessions(id) on delete cascade,
  question_id text not null, ai_marks numeric, max_marks numeric,
  status text not null default 'open' check (status in ('open','confirmed','changed')),
  moderator_marks numeric, moderated_by uuid, moderated_at timestamptz, created_at timestamptz not null default now(),
  unique (exam_session_id, question_id)
);
create index if not exists exam_moderation_exam on classroom.exam_moderation (exam_id, status);
alter table classroom.exam_moderation enable row level security;   -- no policies: reachable only through the RPCs below

-- ───────────── student side: release date rule, variants
create or replace function classroom.exams_for_student(p_student uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare st core.students; r jsonb;
begin
  perform classroom.need(classroom.can_student(p_student));
  select * into st from core.students where id=p_student;
  select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'title',e.title,'subject',e.subject,'section_id',e.section_id,'duration_min',e.duration_min,
     'starts_at',e.starts_at,'ends_at',e.ends_at,'status',e.status,'n_questions',jsonb_array_length(e.questions),
     'max_marks',(select coalesce(sum((q->>'marks')::numeric),0) from jsonb_array_elements(e.questions) q),
     'release_at',e.release_at,'syllabus',coalesce(e.syllabus,'[]'),'term',e.term,
     'my',(select jsonb_build_object('status',es.status,
              'final_marks',case when e.status='results_released' and (e.results_release_at is null or e.results_release_at<=now()) then es.final_marks end,
              'max_marks',case when e.status='results_released' and (e.results_release_at is null or e.results_release_at<=now()) then es.max_marks end)
           from classroom.exam_sessions es where es.exam_id=e.id and es.student_id=p_student)) order by coalesce(e.starts_at,e.created_at) desc),'[]')
  into r from classroom.exams e where e.section_id=st.section_id and e.status<>'draft' and (e.release_at is null or e.release_at<=now());
  return r;
end $$;

create or replace function classroom.exam_paper_variant(p_questions jsonb, p_variant jsonb) returns jsonb language sql immutable set search_path='' as $$
  select coalesce(jsonb_agg(case when p_variant->'options' ? (x.q->>'id') then jsonb_set(classroom.sanitize_question(x.q),'{options}',p_variant->'options'->(x.q->>'id')) else classroom.sanitize_question(x.q) end order by o.ord),'[]')
  from jsonb_array_elements_text(p_variant->'order') with ordinality o(qid,ord)
  join lateral (select qq as q from jsonb_array_elements(p_questions) qq where qq->>'id'=o.qid limit 1) x on true $$;
revoke execute on function classroom.exam_paper_variant(jsonb,jsonb) from authenticated;

create or replace function classroom.exam_start(p_exam uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare e classroom.exams; v_student uuid; es classroom.exam_sessions; v_extra int; v_deadline timestamptz; v_prefs classroom.student_prefs;
  v_n int; v_var jsonb; v_paper jsonb;
begin
  select * into e from classroom.exams where id=p_exam;
  perform classroom.need(e.id is not null,'Exam not found');
  v_student := classroom.me_student(e.section_id);
  perform classroom.need(v_student is not null,'This exam is not for you');
  perform classroom.need(e.status='live','This exam is not open right now');
  perform classroom.need(e.ends_at is null or now()<=e.ends_at,'This exam has closed');
  v_n := jsonb_array_length(coalesce(e.variants,'[]'::jsonb));
  select * into es from classroom.exam_sessions where exam_id=p_exam and student_id=v_student;
  if es.id is not null and es.status<>'in_progress' then raise exception 'You have already submitted this exam' using errcode='42501'; end if;
  if es.id is null then
    select * into v_prefs from classroom.student_prefs where student_id=v_student;
    v_extra := coalesce(v_prefs.extra_time_pct,0);
    v_deadline := now() + make_interval(mins => ceil(e.duration_min*(100+v_extra)/100.0)::int);
    if e.ends_at is not null then v_deadline := least(v_deadline,e.ends_at + interval '5 minutes'); end if;
    if v_n>0 then v_var := e.variants->((abs(hashtext(v_student::text||e.id::text)::bigint) % v_n)::int); end if;
    insert into classroom.exam_sessions(org_id,exam_id,student_id,seed,started_at,deadline,answers,proctor_events,status,max_marks,variant)
    values (e.org_id,p_exam,v_student,floor(random()*1000000)::int,now(),v_deadline,'{}','[]','in_progress',(select coalesce(sum((q->>'marks')::numeric),0) from jsonb_array_elements(e.questions) q),v_var->>'label')
    returning * into es;
  else
    if es.variant is not null then select v into v_var from jsonb_array_elements(e.variants) v where v->>'label'=es.variant limit 1; end if;
    update classroom.exam_sessions set proctor_events=proctor_events||jsonb_build_array(jsonb_build_object('kind','resume','at',now())) where id=es.id;
  end if;
  perform classroom.log_access(e.org_id,'read','exam_paper',e.id,v_student);
  v_paper := case when v_var is not null then classroom.exam_paper_variant(e.questions,v_var) end;
  if v_paper is null or jsonb_array_length(v_paper)<>jsonb_array_length(e.questions) then
    v_paper := classroom.exam_paper(e.questions,es.seed,coalesce((e.settings->>'shuffle_questions')::boolean,true),coalesce((e.settings->>'shuffle_options')::boolean,true));
  end if;
  return jsonb_build_object('exam_session_id',es.id,
    'exam',jsonb_build_object('id',e.id,'title',e.title,'subject',e.subject,'duration_min',e.duration_min,'settings',coalesce(e.settings,'{}'::jsonb)),
    'questions',v_paper,'variant',es.variant,
    'answers',coalesce(es.answers,'{}'::jsonb),'deadline',es.deadline,'seat',es.seat,'status',es.status);
end $$;

-- ───────────── staff list: add release / review fields
create or replace function classroom.exam_list(p_section uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.staff_section(p_section));
  return (select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'title',e.title,'subject',e.subject,'section_id',e.section_id,'duration_min',e.duration_min,'starts_at',e.starts_at,'ends_at',e.ends_at,'status',e.status,
    'n_questions',jsonb_array_length(e.questions),'max_marks',(select coalesce(sum((q->>'marks')::numeric),0) from jsonb_array_elements(e.questions) q),'term',e.term,'settings',e.settings,
    'release_at',e.release_at,'results_release_at',e.results_release_at,'review_status',e.review_status,'n_variants',jsonb_array_length(coalesce(e.variants,'[]')),'syllabus',e.syllabus,
    'counts',jsonb_build_object('started',(select count(*) from classroom.exam_sessions s where s.exam_id=e.id),'submitted',(select count(*) from classroom.exam_sessions s where s.exam_id=e.id and s.status<>'in_progress'),
      'needs_verify',(select count(*) from classroom.exam_sessions s where s.exam_id=e.id and s.needs_verify))) order by e.created_at desc),'[]')
    from classroom.exams e where e.section_id=p_section);
end $$;

-- a wizard paper cannot go live or be scheduled until a reviewer approved it
create or replace function classroom.exam_set_status(p_exam uuid, p_status text) returns void language plpgsql security definer set search_path='' as $$
declare e classroom.exams;
begin
  select * into e from classroom.exams where id=p_exam;
  perform classroom.need(e.id is not null and classroom.has_role(e.org_id,'mentor','coordinator','principal','admin') and classroom.staff_section(e.section_id));
  perform classroom.need(p_status in ('scheduled','live','closed'));
  perform classroom.need(not (p_status='live' and jsonb_array_length(e.questions)=0),'Add questions first');
  perform classroom.need(e.status<>'results_released','Results are already released');
  perform classroom.need(not (p_status in ('scheduled','live') and e.review_status in ('pending','rejected')),'A reviewer must approve this paper first');
  update classroom.exams set status=p_status,starts_at=case when p_status='live' and starts_at is null then now() else starts_at end where id=p_exam;
  if p_status='closed' then
    update classroom.exam_sessions set status='submitted',submitted_at=coalesce(submitted_at,now()),auto_submitted=true,needs_verify=true where exam_id=p_exam and status='in_progress' and deadline<now();
  end if;
end $$;

-- ───────────── wizard
create or replace function classroom.exam_wizard_inputs(p_section_ids uuid[], p_node_ids uuid[]) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_org uuid; v_grade int; v_board text; v_sub text; v_cnt int; v_branch uuid;
begin
  perform classroom.need(coalesce(array_length(p_section_ids,1),0)>0 and coalesce(array_length(p_node_ids,1),0)>0,'Pick at least one class and one chapter');
  select count(distinct c.org_id::text||c.grade::text||c.board), min(c.org_id::text)::uuid, min(c.grade), min(c.board), min(c.branch_id::text)::uuid into v_cnt, v_org, v_grade, v_board, v_branch from classroom.classrooms c where c.section_id=any(p_section_ids);
  perform classroom.need(v_cnt=1 and (select count(*) from classroom.classrooms where section_id=any(p_section_ids))=array_length(p_section_ids,1),'Classes must be from the same grade and board');
  perform classroom.need(classroom.has_role(v_org,'mentor','coordinator','principal','admin') and not exists(select 1 from unnest(p_section_ids) s where not classroom.staff_section(s)),'Not allowed');
  perform classroom.need((select count(*) from classroom.syllabus_nodes n where n.id=any(p_node_ids) and n.kind='chapter' and n.grade=v_grade and n.board=v_board and (n.org_id is null or n.org_id=v_org))=array_length(p_node_ids,1),'Chapters must be chapters of this grade and board');
  select min(subject) into v_sub from classroom.syllabus_nodes where id=any(p_node_ids);
  perform classroom.need((select count(distinct subject) from classroom.syllabus_nodes where id=any(p_node_ids))=1,'Pick chapters of one subject');
  perform classroom.log_access(v_org,'read','exam_wizard',null);
  return jsonb_build_object('org_id',v_org,'branch_id',v_branch,'grade',v_grade,'board',v_board,'subject',v_sub,
    'chapters',(select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'name',n.name,'periods',greatest(1,n.est_periods)) order by n.seq),'[]') from classroom.syllabus_nodes n where n.id=any(p_node_ids)),
    'bank',(select coalesce(jsonb_agg(u.x),'[]') from (
        select jsonb_build_object('id',b.id::text,'node_id',classroom._chapter_of(b.node_id),'question',b.question,'difficulty',b.difficulty,'source','question_bank') x
          from classroom.question_bank b where (b.org_id is null or b.org_id=v_org) and (b.grade is null or b.grade=v_grade) and b.question ? 'type' and b.question ? 'text' and classroom._chapter_of(b.node_id)=any(p_node_ids)
        union all
        select jsonb_build_object('id',md5(l.id::text||je.key),'node_id',classroom._chapter_of(l.node_id),'question',je.value,'difficulty','medium','source','lesson')
          from classroom.lesson_scripts l, jsonb_each(coalesce(l.script->'questions','{}'::jsonb)||coalesce(l.script->'worksheetQuestions','{}'::jsonb)) je
          where l.status='checked' and l.grade=v_grade and (l.org_id is null or l.org_id=v_org) and je.value ? 'type' and je.value ? 'text' and classroom._chapter_of(l.node_id)=any(p_node_ids)) u),
    'chunks',(select coalesce(jsonb_agg(jsonb_build_object('id',k.id,'node_id',k.ch,'text',left(k.content,700),'ref',k.source||coalesce(' p.'||k.page,''))),'[]') from (
        select t.id,classroom._chapter_of(t.node_id) ch,t.content,t.source,t.page,row_number() over (partition by classroom._chapter_of(t.node_id) order by t.created_at) rn
        from classroom.textbook_chunks t where (t.org_id is null or t.org_id=v_org) and classroom._chapter_of(t.node_id)=any(p_node_ids)) k where k.rn<=8));
end $$;

create or replace function classroom.exam_wizard_save(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid; c classroom.classrooms; v_ids jsonb := '[]'; v_id uuid; v_secs uuid[];
begin
  select array_agg(x::uuid) into v_secs from jsonb_array_elements_text(p->'section_ids') x;
  perform classroom.need(v_secs is not null and jsonb_typeof(p->'questions')='array' and jsonb_array_length(p->'questions')>0,'The paper has no questions');
  perform classroom.need((select count(*)=count(distinct q->>'id') from jsonb_array_elements(p->'questions') q),'Question ids must be unique');
  foreach s in array v_secs loop
    select * into c from classroom.classrooms where section_id=s;
    perform classroom.need(c.id is not null and classroom.has_role(c.org_id,'mentor','coordinator','principal','admin') and classroom.staff_section(s));
    insert into classroom.exams(org_id,branch_id,section_id,subject,title,term,questions,duration_min,starts_at,ends_at,release_at,results_release_at,settings,created_by,
      syllabus,blueprint,marking_scheme,variants,meta,review_status)
    values (c.org_id,c.branch_id,s,p->>'subject',left(p->>'title',200),p->>'term',p->'questions',coalesce((p->>'duration_min')::int,45),nullif(p->>'starts_at','')::timestamptz,nullif(p->>'ends_at','')::timestamptz,
      nullif(p->>'release_at','')::timestamptz,nullif(p->>'results_release_at','')::timestamptz,
      coalesce(p->'settings','{"shuffle_questions":true,"shuffle_options":true,"camera_snapshots":false,"max_tab_switches":3,"moderation_sample_pct":10}'::jsonb),(select auth.uid()),
      coalesce(p->'syllabus','[]'),p->'blueprint',p->'marking_scheme',coalesce(p->'variants','[]'),coalesce(p->'meta','{}'::jsonb)||'{"wizard":true}'::jsonb,'pending')
    returning id into v_id;
    v_ids := v_ids||to_jsonb(v_id);
    perform classroom.log_access(c.org_id,'write','exam_wizard',v_id);
  end loop;
  return v_ids;
end $$;

-- the plan behind a paper: blueprint, variants, marking scheme, flags (staff of the class, or a reviewer of the school)
create or replace function classroom.exam_plan_get(p_exam uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare e classroom.exams;
begin
  select * into e from classroom.exams where id=p_exam;
  perform classroom.need(e.id is not null and (classroom.staff_section(e.section_id) or classroom.has_role(e.org_id,'reviewer')));
  perform classroom.log_access(e.org_id,'read','exam_plan',p_exam);
  return jsonb_build_object('id',e.id,'title',e.title,'subject',e.subject,'status',e.status,'review_status',e.review_status,'review_note',e.review_note,'reviewed_at',e.reviewed_at,
    'created_by',e.created_by,'starts_at',e.starts_at,'ends_at',e.ends_at,'release_at',e.release_at,'results_release_at',e.results_release_at,'results_auto',e.results_auto,'duration_min',e.duration_min,
    'syllabus',e.syllabus,'blueprint',e.blueprint,'marking_scheme',e.marking_scheme,'variants',e.variants,'meta',e.meta,'questions',e.questions,
    'moderation',jsonb_build_object('open',(select count(*) from classroom.exam_moderation m where m.exam_id=p_exam and m.status='open'),'done',(select count(*) from classroom.exam_moderation m where m.exam_id=p_exam and m.status<>'open')));
end $$;

create or replace function classroom.exam_review_decide(p_exam uuid, p_approve boolean, p_note text default null) returns void language plpgsql security definer set search_path='' as $$
declare e classroom.exams;
begin
  select * into e from classroom.exams where id=p_exam;
  perform classroom.need(e.id is not null and classroom.has_role(e.org_id,'reviewer','coordinator','principal','admin'),'Only a reviewer or coordinator can approve a paper');
  perform classroom.need(e.status='draft' and e.review_status in ('pending','rejected','approved'),'Only a draft paper can be reviewed');
  perform classroom.need(coalesce(e.created_by,'00000000-0000-0000-0000-000000000000'::uuid)<>(select auth.uid()) or classroom.has_role(e.org_id,'principal','admin'),'Someone else must approve the paper you made');
  perform classroom.need(p_approve or length(coalesce(p_note,''))>0,'Say what must change');
  update classroom.exams set review_status=case when p_approve then 'approved' else 'rejected' end,reviewed_by=(select auth.uid()),reviewed_at=now(),review_note=left(p_note,500) where id=p_exam;
  perform classroom.log_access(e.org_id,'write','exam_review_decide',p_exam);
end $$;

-- schedule an approved (or classic) paper with its release rules
create or replace function classroom.exam_schedule(p_exam uuid, p_starts timestamptz, p_ends timestamptz default null, p_release_at timestamptz default null, p_results_release_at timestamptz default null, p_results_auto boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare e classroom.exams;
begin
  select * into e from classroom.exams where id=p_exam;
  perform classroom.need(e.id is not null and classroom.has_role(e.org_id,'mentor','coordinator','principal','admin') and classroom.staff_section(e.section_id));
  perform classroom.need(e.status in ('draft','scheduled'),'Only a draft or scheduled exam can be scheduled');
  perform classroom.need(e.review_status in ('none','approved'),'A reviewer must approve this paper first');
  perform classroom.need(jsonb_array_length(e.questions)>0,'Add questions first');
  perform classroom.need(p_starts is not null,'Choose the exam date and time');
  perform classroom.need(p_release_at is null or p_release_at<=p_starts,'The release date must be before the exam starts');
  perform classroom.need(p_ends is null or p_ends>p_starts,'The exam must end after it starts');
  perform classroom.need(p_results_release_at is null or p_results_release_at>=coalesce(p_ends,p_starts),'Results cannot be released before the exam ends');
  update classroom.exams set status='scheduled',starts_at=p_starts,ends_at=p_ends,release_at=p_release_at,results_release_at=p_results_release_at,results_auto=coalesce(p_results_auto,false),scheduled_by=(select auth.uid()),announced_at=null,reminded_at=null where id=p_exam;
  perform classroom.log_access(e.org_id,'write','exam_schedule',p_exam);
  perform classroom._exams_tick_one(p_exam);
  return jsonb_build_object('visible_from',coalesce(p_release_at,now()),'starts_at',p_starts);
end $$;

-- ───────────── reminders (parent outbox) + auto results release
create or replace function classroom._exam_note(p_lang text, p_kind text, p_name text, p_title text, p_subject text, p_when text, p_syl text) returns text language sql immutable set search_path='' as $$
  select case p_lang
    when 'hi' then case p_kind when 'announce' then 'परीक्षा सूचना: '||p_name||' की '||p_subject||' ("'||p_title||'") परीक्षा '||p_when||' को होगी।'||case when p_syl<>'' then ' पाठ्यक्रम: '||p_syl||'।' else '' end
                                else 'याद दिलाना: '||p_name||' की '||p_subject||' परीक्षा कल, '||p_when||' को है।' end
    when 'te' then case p_kind when 'announce' then 'పరీక్ష సమాచారం: '||p_name||' యొక్క '||p_subject||' ("'||p_title||'") పరీక్ష '||p_when||' న జరుగుతుంది.'||case when p_syl<>'' then ' సిలబస్: '||p_syl||'.' else '' end
                                else 'గుర్తు చేస్తున్నాం: '||p_name||' యొక్క '||p_subject||' పరీక్ష రేపు, '||p_when||' న ఉంది.' end
    else case p_kind when 'announce' then 'Exam notice: '||p_name||'''s '||p_subject||' exam "'||p_title||'" is on '||p_when||'.'||case when p_syl<>'' then ' Syllabus: '||p_syl||'.' else '' end
                                else 'Reminder: '||p_name||'''s '||p_subject||' exam is tomorrow, '||p_when||'.' end end $$;

create or replace function classroom._exams_tick_one(p_exam uuid) returns int language plpgsql security definer set search_path='' as $$
declare e classroom.exams; v_n int := 0; v_k int; v_when text; v_syl text;
begin
  select * into e from classroom.exams where id=p_exam;
  if e.id is null or e.status not in ('scheduled','live') or (e.scheduled_by is null and coalesce(e.meta->>'wizard','')<>'true') then return 0; end if;
  v_when := to_char(e.starts_at at time zone 'Asia/Kolkata','DD Mon YYYY, HH12:MI AM');
  select coalesce(string_agg(s->>'name',', '),'') into v_syl from jsonb_array_elements(coalesce(e.syllabus,'[]')) s;
  if e.announced_at is null and coalesce(e.release_at,e.created_at)<=now() and e.starts_at is not null and e.starts_at>now() then
    insert into classroom.parent_messages(org_id,student_id,to_role,kind,language,body,data,status,dedupe_key,channel)
    select e.org_id,s.id,'parent','exam_announce',coalesce(pp.language,'en'),classroom._exam_note(coalesce(pp.language,'en'),'announce',split_part(classroom.student_name(s.id),' ',1),e.title,e.subject,v_when,v_syl),
      jsonb_build_object('exam_id',e.id,'starts_at',e.starts_at),'held','exam:'||e.id||':announce:'||s.id,'whatsapp'
    from core.students s left join classroom.student_prefs pp on pp.student_id=s.id where s.section_id=e.section_id and s.deleted_at is null
    on conflict do nothing;
    get diagnostics v_k = row_count; v_n := v_n+v_k;
    update classroom.exams set announced_at=now() where id=e.id;
  end if;
  if e.reminded_at is null and e.starts_at is not null and e.starts_at-interval '24 hours'<=now() and e.starts_at>now() and coalesce(e.release_at,e.created_at)<=now() then
    insert into classroom.parent_messages(org_id,student_id,to_role,kind,language,body,data,status,dedupe_key,channel)
    select e.org_id,s.id,'parent','exam_reminder',coalesce(pp.language,'en'),classroom._exam_note(coalesce(pp.language,'en'),'reminder',split_part(classroom.student_name(s.id),' ',1),e.title,e.subject,v_when,v_syl),
      jsonb_build_object('exam_id',e.id,'starts_at',e.starts_at),'held','exam:'||e.id||':reminder:'||s.id,'whatsapp'
    from core.students s left join classroom.student_prefs pp on pp.student_id=s.id where s.section_id=e.section_id and s.deleted_at is null
    on conflict do nothing;
    get diagnostics v_k = row_count; v_n := v_n+v_k;
    update classroom.exams set reminded_at=now() where id=e.id;
  end if;
  return v_n;
end $$;
revoke execute on function classroom._exams_tick_one(uuid) from public, anon, authenticated;

-- ───────────── moderation: ~10% of AI-marked long answers are checked by a person
create or replace function classroom.record_exam(p_exam_session uuid, p_answers jsonb, p_result jsonb, p_auto boolean) returns void language plpgsql security definer set search_path='' as $$
declare v_review boolean := coalesce((p_result->>'needsReview')::boolean,false); es classroom.exam_sessions; e classroom.exams; v_pct int; v_llm boolean; v_sample boolean := false;
begin
  select * into es from classroom.exam_sessions where id=p_exam_session;
  select * into e from classroom.exams where id=es.exam_id;
  v_pct := coalesce((e.settings->>'moderation_sample_pct')::int,0);
  v_llm := position('+' in coalesce(p_result->>'grader',''))>0;     -- marked by a model, not only by local rules
  if v_review and v_pct>0 and v_llm then v_sample := true; v_review := false; end if;
  update classroom.exam_sessions set answers=coalesce(p_answers,answers),submitted_at=now(),auto_submitted=coalesce(p_auto,false),ai_marks=p_result,
    max_marks=(p_result->>'max')::numeric,needs_verify=v_review,final_marks=case when v_review then null else (p_result->>'marks')::numeric end,
    status=case when v_review then 'submitted' else 'graded' end
  where id=p_exam_session and status='in_progress';
  if v_sample and found then
    insert into classroom.exam_moderation(org_id,exam_id,exam_session_id,question_id,ai_marks,max_marks)
    select e.org_id,e.id,p_exam_session,r->>'id',(r->>'marks')::numeric,(r->>'max')::numeric
    from jsonb_array_elements(coalesce(p_result->'results','[]')) r
    where coalesce((r->>'needsReview')::boolean,false) and (('x'||substr(md5(p_exam_session::text||(r->>'id')),1,6))::bit(24)::int % 100) < v_pct
    on conflict do nothing;
  end if;
end $$;

create or replace function classroom.exam_moderation_queue(p_exam uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare e classroom.exams;
begin
  select * into e from classroom.exams where id=p_exam;
  perform classroom.need(e.id is not null and (classroom.staff_section(e.section_id) or classroom.has_role(e.org_id,'reviewer')));
  perform classroom.log_access(e.org_id,'read','exam_moderation',p_exam);
  return (select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'exam_session_id',m.exam_session_id,'question_id',m.question_id,'student',classroom.student_name(es.student_id),
      'question',(select q->>'text' from jsonb_array_elements(e.questions) q where q->>'id'=m.question_id),'rubric',(select q->'rubric' from jsonb_array_elements(e.questions) q where q->>'id'=m.question_id),
      'answer',es.answers->m.question_id,'ai_marks',m.ai_marks,'max_marks',m.max_marks,
      'feedback',(select r->>'feedback' from jsonb_array_elements(coalesce(es.ai_marks->'results','[]')) r where r->>'id'=m.question_id limit 1),
      'status',m.status,'moderator_marks',m.moderator_marks) order by (m.status='open') desc,m.created_at),'[]')
    from classroom.exam_moderation m join classroom.exam_sessions es on es.id=m.exam_session_id where m.exam_id=p_exam);
end $$;

create or replace function classroom.exam_moderate(p_item uuid, p_marks numeric) returns void language plpgsql security definer set search_path='' as $$
declare m classroom.exam_moderation; e classroom.exams; es classroom.exam_sessions; v_tm jsonb; v_final numeric;
begin
  select * into m from classroom.exam_moderation where id=p_item;
  select * into e from classroom.exams where id=m.exam_id;
  perform classroom.need(m.id is not null and classroom.has_role(e.org_id,'reviewer','mentor','coordinator','principal','admin') and (classroom.staff_section(e.section_id) or classroom.has_role(e.org_id,'reviewer')));
  perform classroom.need(e.status<>'results_released','Results are already released');
  perform classroom.need(p_marks>=0 and p_marks<=m.max_marks,'Marks must be between 0 and '||m.max_marks);
  select * into es from classroom.exam_sessions where id=m.exam_session_id;
  if p_marks is distinct from m.ai_marks then
    v_tm := coalesce(es.teacher_marks,'{}'::jsonb)||jsonb_build_object(m.question_id,p_marks);
    select coalesce(sum(coalesce((v_tm->>(r->>'id'))::numeric,(r->>'marks')::numeric)),0) into v_final from jsonb_array_elements(coalesce(es.ai_marks->'results','[]')) r;
    update classroom.exam_sessions set teacher_marks=v_tm,final_marks=v_final,verified_by=(select auth.uid()),verified_at=now() where id=es.id;
  end if;
  update classroom.exam_moderation set status=case when p_marks is distinct from ai_marks then 'changed' else 'confirmed' end,moderator_marks=p_marks,moderated_by=(select auth.uid()),moderated_at=now() where id=p_item;
  perform classroom.log_access(e.org_id,'write','exam_moderate',m.exam_id,es.student_id);
end $$;

-- ───────────── result release: same rules as before + results date + moderation must be finished
create or replace function classroom._exam_release(p_exam uuid, p_by uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare e classroom.exams; s record; v_n int := 0; v_term text; v_pct numeric; v_remark text; v_name text;
begin
  select * into e from classroom.exams where id=p_exam;
  perform classroom.need(not exists(select 1 from classroom.exam_sessions where exam_id=p_exam and needs_verify),'Some long answers still need a teacher check before results can be released');
  perform classroom.need(not exists(select 1 from classroom.exam_moderation where exam_id=p_exam and status='open'),'The moderation sample still has answers to check');
  perform classroom.need(e.status in ('closed','live'),'Close the exam before releasing results');
  v_term := coalesce(e.term,'Term');
  for s in select * from classroom.exam_sessions where exam_id=p_exam and final_marks is not null loop
    v_n := v_n+1;
    v_pct := round(100*s.final_marks/nullif(s.max_marks,0));
    v_name := split_part(classroom.student_name(s.student_id),' ',1);
    v_remark := v_name||' scored '||coalesce(v_pct::text,'0')||'% in '||e.subject||'. '||
      case when v_pct>=85 then 'Excellent understanding; ready for extension work.' when v_pct>=65 then 'Solid understanding with room to polish a few topics.' when v_pct>=40 then 'Understanding is developing; regular short practice will help.' else 'Needs focused support; a catch-up plan is recommended.' end;
    insert into classroom.report_card_drafts(org_id,student_id,section_id,term,marks,ai_remark)
    values (e.org_id,s.student_id,e.section_id,v_term,jsonb_build_array(jsonb_build_object('exam_id',e.id,'subject',e.subject,'title',e.title,'marks',s.final_marks,'max',s.max_marks,'pct',v_pct)),v_remark)
    on conflict (student_id,term) do update set marks=(select coalesce(jsonb_agg(m),'[]') from jsonb_array_elements(classroom.report_card_drafts.marks) m where m->>'exam_id'<>e.id::text)||excluded.marks,
      ai_remark=excluded.ai_remark;
    if not exists(select 1 from classroom.gradebook_entries g where g.source='exam' and g.ref_id=s.id) then
      insert into classroom.gradebook_entries(org_id,section_id,student_id,subject,source,ref_id,title,marks,max_marks,date) values (e.org_id,e.section_id,s.student_id,e.subject,'exam',s.id,e.title,s.final_marks,s.max_marks,current_date);
    end if;
  end loop;
  update classroom.exams set status='results_released',released_by=p_by,released_at=now() where id=p_exam;
  return jsonb_build_object('released',v_n);
end $$;
revoke execute on function classroom._exam_release(uuid,uuid) from public, anon, authenticated;

create or replace function classroom.exam_release(p_exam uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare e classroom.exams; r jsonb;
begin
  select * into e from classroom.exams where id=p_exam;
  perform classroom.need(e.id is not null and classroom.has_role(e.org_id,'coordinator','principal','admin','mentor') and classroom.staff_section(e.section_id));
  perform classroom.need(e.results_release_at is null or e.results_release_at<=now() or classroom.has_role(e.org_id,'principal','admin'),'Results are set to be released on '||to_char(e.results_release_at at time zone 'Asia/Kolkata','DD Mon YYYY, HH12:MI AM'));
  r := classroom._exam_release(p_exam,(select auth.uid()));
  perform classroom.log_access(e.org_id,'write','exam_release',p_exam);
  return r;
end $$;

create or replace function classroom.exams_tick(p_org uuid default null) returns int language plpgsql security definer set search_path='' as $$
declare e record; v_n int := 0;
begin
  for e in select id from classroom.exams where status in ('scheduled','live') and (p_org is null or org_id=p_org) loop
    begin v_n := v_n+classroom._exams_tick_one(e.id); exception when others then null; end;
  end loop;
  for e in select id,scheduled_by from classroom.exams where status='closed' and results_auto and results_release_at<=now() and scheduled_by is not null and (p_org is null or org_id=p_org) loop
    begin perform classroom._exam_release(e.id,e.scheduled_by); v_n := v_n+1; exception when others then null; end;   -- stays closed if a check is still open
  end loop;
  return v_n;
end $$;
revoke execute on function classroom.exams_tick(uuid) from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname='classroom-exams-tick';
select cron.schedule('classroom-exams-tick','10 * * * *',$$select classroom.exams_tick(null)$$);

-- upcoming exams month view for the principal / group desk tiles
create or replace function classroom.exams_month(p_org uuid, p_branch uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform classroom.need(classroom.has_role(p_org,'coordinator','principal','admin'));
  return jsonb_build_object('month',to_char(current_date,'YYYY-MM'),
    'exams',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'title',e.title,'subject',e.subject,'section',c.label,'starts_at',e.starts_at,'status',e.status,'review_status',e.review_status) order by e.starts_at),'[]')
      from classroom.exams e join classroom.classrooms c on c.section_id=e.section_id where e.org_id=p_org and (p_branch is null or e.branch_id=p_branch) and e.status<>'draft' and e.starts_at>=date_trunc('month',now()) and e.starts_at<date_trunc('month',now())+interval '1 month'),
    'drafts_waiting',(select count(*) from classroom.exams e where e.org_id=p_org and (p_branch is null or e.branch_id=p_branch) and e.status='draft' and e.review_status='pending'));
end $$;
