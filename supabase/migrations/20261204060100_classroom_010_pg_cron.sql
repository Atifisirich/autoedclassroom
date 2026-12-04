-- classroom_010: nightly agents at 23:00 IST (17:30 UTC) via pg_cron.
create extension if not exists pg_cron;

create or replace function classroom.nightly_all() returns void language plpgsql security definer set search_path='' as $$
declare o record;
begin
  for o in select distinct org_id from classroom.school_settings where enabled loop
    begin perform classroom._agent_exec(o.org_id, null, 'nightly', '{}', 'cron');
    exception when others then null; -- one school's failure must not stop the others (errors are on agent_runs)
    end;
  end loop;
end $$;
revoke execute on function classroom.nightly_all() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'classroom-nightly';
select cron.schedule('classroom-nightly', '30 17 * * *', $$select classroom.nightly_all()$$);
