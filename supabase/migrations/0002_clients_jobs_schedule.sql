-- Clients, properties, services, recurring plans and jobs.
-- Every table carries company_id. Composite foreign keys (company_id, id) make it
-- impossible to link a row to a parent that belongs to another company.

-- Clients -------------------------------------------------------------------
create table public.clients (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 200),
  phone       text,
  email       text,
  notes       text not null default '',
  sms_opt_in  boolean not null default true,
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (company_id, id)
);
create index clients_company_idx on public.clients(company_id, name);

-- Properties (a client can have several) -------------------------------------
create table public.properties (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null,
  client_id   uuid not null,
  address     text not null check (char_length(address) between 1 and 300),
  city        text not null default '',
  state       text not null default '',
  zip         text not null default '',
  gate_code   text not null default '',
  notes       text not null default '',
  created_at  timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, client_id) references public.clients(company_id, id) on delete cascade
);
create index properties_client_idx on public.properties(company_id, client_id);

-- Services the company offers ----------------------------------------------
create table public.services (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies(id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 100),
  default_price   numeric(10,2) not null default 0 check (default_price >= 0),
  default_minutes int not null default 30 check (default_minutes > 0),
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (company_id, id)
);

-- Recurring plans: "mow 12 Oak St every week on Tuesdays" ---------------------
create type public.frequency as enum ('weekly', 'biweekly', 'every4weeks', 'monthly');

create table public.recurring_plans (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null,
  property_id   uuid not null,
  service_id    uuid not null,
  crew_user_id  uuid,
  frequency     public.frequency not null,
  start_date    date not null,
  end_date      date,
  price         numeric(10,2) not null default 0 check (price >= 0),
  notes         text not null default '',
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (company_id, id),
  check (end_date is null or end_date >= start_date),
  foreign key (company_id, property_id) references public.properties(company_id, id) on delete cascade,
  foreign key (company_id, service_id)  references public.services(company_id, id),
  foreign key (company_id, crew_user_id) references public.memberships(company_id, user_id) on delete set null (crew_user_id)
);

-- Jobs: one visit on one date ----------------------------------------------
create type public.job_status as enum ('scheduled', 'in_progress', 'done', 'skipped', 'canceled');

create table public.jobs (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null,
  property_id     uuid not null,
  service_id      uuid not null,
  plan_id         uuid,
  scheduled_date  date not null,
  original_date   date,                       -- the plan's date, kept when a recurring visit is moved
  route_order     int not null default 0,
  crew_user_id    uuid,
  status          public.job_status not null default 'scheduled',
  price           numeric(10,2) not null default 0 check (price >= 0),
  notes           text not null default '',   -- office notes for the crew
  crew_notes      text not null default '',   -- what the crew reports back
  started_at      timestamptz,
  completed_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, property_id)  references public.properties(company_id, id) on delete cascade,
  foreign key (company_id, service_id)   references public.services(company_id, id),
  foreign key (company_id, plan_id)      references public.recurring_plans(company_id, id) on delete set null (plan_id),
  foreign key (company_id, crew_user_id) references public.memberships(company_id, user_id) on delete set null (crew_user_id)
);
-- A plan produces at most one job per planned date, so generating twice is harmless.
create unique index jobs_plan_date_key on public.jobs(plan_id, original_date) where plan_id is not null;
create index jobs_company_date_idx on public.jobs(company_id, scheduled_date);
create index jobs_crew_date_idx on public.jobs(crew_user_id, scheduled_date);

-- Crew members may only report progress on their own jobs, not edit price, date, etc.
create or replace function public.jobs_guard_crew_update()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if public.is_owner(old.company_id) then return new; end if;
  if (new.company_id, new.property_id, new.service_id, new.plan_id, new.scheduled_date,
      new.original_date, new.crew_user_id, new.price, new.notes, new.route_order)
     is distinct from
     (old.company_id, old.property_id, old.service_id, old.plan_id, old.scheduled_date,
      old.original_date, old.crew_user_id, old.price, old.notes, old.route_order) then
    raise exception 'crew members can only update status and notes on their jobs';
  end if;
  if new.status not in ('scheduled', 'in_progress', 'done', 'skipped') then
    raise exception 'crew members cannot cancel jobs';
  end if;
  return new;
end $$;
create trigger jobs_guard_crew_update before update on public.jobs
  for each row execute function public.jobs_guard_crew_update();

-- Default services for every new company -------------------------------------
create or replace function public.seed_company_services()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into services(company_id, name, default_price, default_minutes) values
    (new.id, 'Mowing', 45, 30),
    (new.id, 'Edging and trimming', 25, 20),
    (new.id, 'Leaf cleanup', 120, 90),
    (new.id, 'Hedge and shrub trimming', 75, 60),
    (new.id, 'Fertilization', 60, 20);
  return new;
end $$;
create trigger companies_seed_services after insert on public.companies
  for each row execute function public.seed_company_services();
insert into public.services(company_id, name, default_price, default_minutes)
  select c.id, s.name, s.price, s.mins from public.companies c,
  (values ('Mowing', 45, 30), ('Edging and trimming', 25, 20), ('Leaf cleanup', 120, 90),
          ('Hedge and shrub trimming', 75, 60), ('Fertilization', 60, 20)) as s(name, price, mins)
  where not exists (select 1 from public.services x where x.company_id = c.id);

-- RLS -----------------------------------------------------------------------
alter table public.clients         enable row level security;
alter table public.properties      enable row level security;
alter table public.services        enable row level security;
alter table public.recurring_plans enable row level security;
alter table public.jobs            enable row level security;

-- Owners manage everything in their company. Crew can read clients, properties and
-- services (they need addresses and gate codes) and only the jobs assigned to them.
create policy clients_read    on public.clients    for select using (public.is_member(company_id));
create policy clients_owner   on public.clients    for all using (public.is_owner(company_id)) with check (public.is_owner(company_id));
create policy properties_read on public.properties for select using (public.is_member(company_id));
create policy properties_owner on public.properties for all using (public.is_owner(company_id)) with check (public.is_owner(company_id));
create policy services_read   on public.services   for select using (public.is_member(company_id));
create policy services_owner  on public.services   for all using (public.is_owner(company_id)) with check (public.is_owner(company_id));
create policy plans_owner     on public.recurring_plans for all using (public.is_owner(company_id)) with check (public.is_owner(company_id));

create policy jobs_owner on public.jobs for all
  using (public.is_owner(company_id)) with check (public.is_owner(company_id));
create policy jobs_crew_read on public.jobs for select
  using (crew_user_id = auth.uid() and public.is_member(company_id));
create policy jobs_crew_update on public.jobs for update
  using (crew_user_id = auth.uid() and public.is_member(company_id))
  with check (crew_user_id = auth.uid() and public.is_member(company_id));

-- Recurring job generation --------------------------------------------------
-- The k-th planned date of a plan (k = 0 is the start date). Monthly keeps the day of
-- month, falling back to the month's last day (Jan 31 -> Feb 28 -> Mar 31).
create or replace function public.plan_date(start date, f public.frequency, k int)
returns date language sql immutable as $$
  select case f
    when 'weekly'      then start + 7 * k
    when 'biweekly'    then start + 14 * k
    when 'every4weeks' then start + 28 * k
    when 'monthly'     then (start + make_interval(months => k))::date
  end;
$$;

-- Creates any missing jobs for active plans up to through_date. Runs with the caller's
-- rights, so RLS limits it to the owner's own company. Safe to call repeatedly.
create or replace function public.generate_jobs(cid uuid, through_date date)
returns int language plpgsql set search_path = public as $$
declare
  p recurring_plans;
  d date;
  k int;
  made int := 0;
  n int;
begin
  if not public.is_owner(cid) then raise exception 'only owners can generate jobs'; end if;
  if through_date > current_date + 400 then raise exception 'through_date too far ahead'; end if;
  for p in select * from recurring_plans where company_id = cid and active loop
    k := 0;
    d := p.start_date;
    while d <= least(through_date, coalesce(p.end_date, through_date)) loop
      if d >= current_date then
        insert into jobs(company_id, property_id, service_id, plan_id, scheduled_date,
                         original_date, crew_user_id, price, notes)
        values (cid, p.property_id, p.service_id, p.id, d, d, p.crew_user_id, p.price, p.notes)
        on conflict (plan_id, original_date) where plan_id is not null do nothing;
        get diagnostics n = row_count;
        made := made + n;
      end if;
      k := k + 1;
      d := public.plan_date(p.start_date, p.frequency, k);
    end loop;
  end loop;
  return made;
end $$;

-- When a plan changes (crew, price, frequency, stops), clear its future untouched jobs
-- so the next generate_jobs call rebuilds them from the new plan.
create or replace function public.reset_future_plan_jobs()
returns trigger language plpgsql set search_path = public as $$
begin
  delete from jobs
   where plan_id = old.id and status = 'scheduled'
     and scheduled_date >= current_date and scheduled_date = original_date;
  return new;
end $$;
create trigger recurring_plans_reset after update on public.recurring_plans
  for each row execute function public.reset_future_plan_jobs();

revoke all on function public.generate_jobs(uuid, date) from public, anon;
grant execute on function public.generate_jobs(uuid, date) to authenticated;
