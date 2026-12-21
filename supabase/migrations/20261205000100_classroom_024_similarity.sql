-- classroom_024: "same wrong answers" detection between students of one exam. A review flag for staff, never proof.
create or replace function classroom._norm_ans(a jsonb) returns text language sql immutable set search_path='' as $$
  select lower(regexp_replace(trim(coalesce(
    case jsonb_typeof(a) when 'string' then a #>> '{}' when 'object' then coalesce(a->>'final','') when 'null' then '' else a::text end, '')), '\s+', ' ', 'g')) $$;

create or replace function classroom._ans_ok(q jsonb, a jsonb) returns boolean language sql immutable set search_path='' as $$
  select exists(
    select 1 from unnest(string_to_array(coalesce(q->>'answer',''), '|')) alt
    where classroom._norm_ans(to_jsonb(alt)) = classroom._norm_ans(a)
       or (trim(alt) ~ '^-?[0-9]+(\.[0-9]+)?$' and classroom._norm_ans(a) ~ '^-?[0-9]+(\.[0-9]+)?$'
           and trim(alt)::numeric = classroom._norm_ans(a)::numeric)) $$;

create or replace function classroom.exam_similarity(p_exam uuid, p_min_shared int default 3, p_min_ratio numeric default 0.6) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e classroom.exams;
begin
  select * into e from classroom.exams where id = p_exam;
  perform classroom.need(e.id is not null and classroom.staff_section(e.section_id));
  perform classroom.need(p_min_shared >= 1 and p_min_ratio between 0 and 1);
  perform classroom.log_access(e.org_id,'read','exam_similarity',p_exam);
  return coalesce((
    with qs as (
      select q->>'id' qid, q from jsonb_array_elements(e.questions) q
      where q->>'type' in ('mcq','numeric','short') and coalesce(q->>'answer','') <> ''),
    wrong as (
      select s.id sid, s.student_id, s.seat, qs.qid, classroom._norm_ans(s.answers->qs.qid) ans,
        case when qs.q->>'type' = 'mcq' and jsonb_typeof(qs.q->'options') = 'array' then 1.0/greatest(jsonb_array_length(qs.q->'options')-1,1) else 0 end chance
      from classroom.exam_sessions s cross join qs
      where s.exam_id = p_exam and s.status <> 'in_progress'
        and classroom._norm_ans(s.answers->qs.qid) <> '' and not classroom._ans_ok(qs.q, s.answers->qs.qid)),
    n as (select sid, count(*) nw from wrong group by sid),
    pairs as (
      select a.sid sa, b.sid sb, a.student_id st_a, b.student_id st_b, a.seat seat_a, b.seat seat_b,
        count(*) both_wrong, count(*) filter (where a.ans = b.ans) same_wrong,
        round(sum(a.chance) filter (where a.ans = b.ans)::numeric, 2) expected_by_chance
      from wrong a join wrong b on a.qid = b.qid and a.sid < b.sid
      group by a.sid, b.sid, a.student_id, b.student_id, a.seat, b.seat)
    select jsonb_agg(jsonb_build_object(
      'student_a', p.st_a, 'name_a', classroom.student_name(p.st_a), 'seat_a', p.seat_a,
      'student_b', p.st_b, 'name_b', classroom.student_name(p.st_b), 'seat_b', p.seat_b,
      'same_wrong', p.same_wrong, 'both_wrong', p.both_wrong, 'wrong_a', na.nw, 'wrong_b', nb.nw,
      'ratio', round(p.same_wrong::numeric / least(na.nw, nb.nw), 2), 'expected_by_chance', coalesce(p.expected_by_chance, 0),
      'objective_questions', (select count(*) from qs),
      'note', 'Same wrong answer on ' || p.same_wrong || ' of the ' || least(na.nw, nb.nw) || ' questions the one with fewer mistakes got wrong. A reason to look, not proof.')
      order by p.same_wrong::numeric / least(na.nw, nb.nw) desc, p.same_wrong desc)
    from pairs p join n na on na.sid = p.sa join n nb on nb.sid = p.sb
    where p.same_wrong >= p_min_shared and p.same_wrong::numeric / least(na.nw, nb.nw) >= p_min_ratio), '[]'::jsonb);
end $$;
revoke all on function classroom.exam_similarity(uuid,int,numeric) from public, anon;
grant execute on function classroom.exam_similarity(uuid,int,numeric) to authenticated;
revoke all on function classroom._norm_ans(jsonb) from public, anon;
revoke all on function classroom._ans_ok(jsonb,jsonb) from public, anon;
