-- classroom_009_outbox_recipient (already applied live): guardian phone lookup for the WhatsApp sender (service role only)
create or replace function classroom.outbox_recipient(p_student uuid)
returns jsonb language sql security definer set search_path to '' as $function$
  select to_jsonb(x) from (
    select g.phone, g.language
    from core.students s join core.guardians g on g.household_id = s.household_id and g.deleted_at is null
    where s.id = p_student and g.phone is not null and g.phone <> ''
    order by g.is_primary desc nulls last, g.created_at limit 1) x
$function$;
revoke execute on function classroom.outbox_recipient(uuid) from public, anon, authenticated;
