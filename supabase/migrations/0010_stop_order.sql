-- The office sets the order of a crew's stops, and repeat visits remember it.
-- Also: changing or stopping a recurring service no longer deletes today's visit from under a crew
-- that may already have finished it with no signal.

alter table public.recurring_plans add column if not exists route_order int not null default 0;

-- Puts one day's visits in the order given. With remember, each visit's recurring service takes the
-- same place, so later visits start out in this order. Runs with the caller's rights.
create or replace function public.set_stop_order(cid uuid, job_ids uuid[], remember boolean default false)
returns void language plpgsql set search_path = public as $$
begin
  if not public.has_perm(cid, 'manage_schedule') then
    raise exception 'you do not have permission to change the route';
  end if;
  update jobs j set route_order = x.place
    from unnest(job_ids) with ordinality as x(id, place)
   where j.id = x.id and j.company_id = cid and j.route_order is distinct from x.place;
  if remember then
    update recurring_plans p set route_order = x.place
      from unnest(job_ids) with ordinality as x(id, place) join jobs j on j.id = x.id
     where p.id = j.plan_id and p.company_id = cid and p.route_order is distinct from x.place;
    update jobs later set route_order = x.place
      from unnest(job_ids) with ordinality as x(id, place) join jobs j on j.id = x.id
     where later.plan_id = j.plan_id and later.company_id = cid and later.status = 'scheduled'
       and later.scheduled_date > j.scheduled_date;
  end if;
end $$;
revoke all on function public.set_stop_order(uuid, uuid[], boolean) from public, anon;
grant execute on function public.set_stop_order(uuid, uuid[], boolean) to authenticated;

create or replace function public.generate_jobs(cid uuid, through_date date)
returns int language plpgsql set search_path = public as $$
declare
  p recurring_plans;
  d date;
  k int;
  made int := 0;
  n int;
begin
  if not public.has_perm(cid, 'manage_schedule') then raise exception 'you do not have permission to generate jobs'; end if;
  if through_date > current_date + 400 then raise exception 'through_date too far ahead'; end if;
  for p in select * from recurring_plans where company_id = cid and active loop
    k := 0;
    d := p.start_date;
    while d <= least(through_date, coalesce(p.end_date, through_date)) loop
      if d >= current_date then
        insert into jobs(company_id, property_id, service_id, plan_id, scheduled_date,
                         original_date, crew_user_id, team_id, price, notes, route_order)
        values (cid, p.property_id, p.service_id, p.id, d, d, p.crew_user_id, p.team_id, p.price, p.notes, p.route_order)
        on conflict (plan_id, original_date) where plan_id is not null do nothing;
        get diagnostics n = row_count;
        made := made + n;
      end if;
      k := k + 1;
      d := public.plan_date(p.start_date, p.frequency, k, p.interval_days);
    end loop;
  end loop;
  return made;
end $$;

-- When a plan changes, its later untouched visits are cleared and rebuilt, as before. Today's visit
-- is kept: it takes on whatever changed, or is canceled if the service no longer covers today. The
-- crew's own report still lands on it, where before it had nothing left to land on.
create or replace function public.reset_future_plan_jobs()
returns trigger language plpgsql set search_path = public as $$
declare local_today date;
begin
  select (now() at time zone timezone)::date into local_today from companies where id = new.company_id;
  local_today := coalesce(local_today, current_date);
  delete from jobs
   where plan_id = old.id and status = 'scheduled'
     and scheduled_date > local_today and scheduled_date = original_date;
  if not new.active or new.start_date > local_today or new.end_date < local_today then
    update jobs set status = 'canceled'
     where plan_id = old.id and status = 'scheduled' and scheduled_date = local_today and original_date = local_today;
  else
    update jobs j set
        property_id  = case when new.property_id is distinct from old.property_id then new.property_id else j.property_id end,
        service_id   = case when new.service_id is distinct from old.service_id then new.service_id else j.service_id end,
        crew_user_id = case when (new.crew_user_id, new.team_id) is distinct from (old.crew_user_id, old.team_id) then new.crew_user_id else j.crew_user_id end,
        team_id      = case when (new.crew_user_id, new.team_id) is distinct from (old.crew_user_id, old.team_id) then new.team_id else j.team_id end,
        price        = case when new.price is distinct from old.price then new.price else j.price end,
        notes        = case when new.notes is distinct from old.notes then new.notes else j.notes end
     where j.plan_id = old.id and j.status = 'scheduled' and j.scheduled_date = local_today and j.original_date = local_today;
  end if;
  return new;
end $$;
-- Remembering a stop's place is not a change to the service, so it must not rebuild anything.
drop trigger if exists recurring_plans_reset on public.recurring_plans;
create trigger recurring_plans_reset after update on public.recurring_plans
  for each row
  when ((old.property_id, old.service_id, old.crew_user_id, old.team_id, old.frequency, old.interval_days,
         old.start_date, old.end_date, old.price, old.notes, old.active)
        is distinct from
        (new.property_id, new.service_id, new.crew_user_id, new.team_id, new.frequency, new.interval_days,
         new.start_date, new.end_date, new.price, new.notes, new.active))
  execute function public.reset_future_plan_jobs();
