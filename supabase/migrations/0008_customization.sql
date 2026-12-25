-- Owner customization: teams, custom roles with editable permissions, richer services,
-- custom fields, custom repeat schedules, reminder timing, and per-company app settings.
-- Permissions are checked here in the database, not only on the screens.
-- New enum values are compared as text so this file can run in one go.

-- Company settings --------------------------------------------------------------
-- settings holds look-and-feel choices: accent, logo, app_name, features, labels, home, ...
alter table public.companies add column if not exists settings jsonb not null default '{}'
  check (jsonb_typeof(settings) = 'object' and length(settings::text) < 400000);
alter table public.companies add column if not exists reminder_hour int not null default 16 check (reminder_hour between 0 and 23);
alter table public.companies add column if not exists reminder_days int not null default 1 check (reminder_days between 1 and 7);

-- Merges only the keys being saved, so two settings pages never overwrite each other.
-- Runs with the caller's rights: the companies_update policy limits it to owners.
create or replace function public.update_company_settings(cid uuid, patch jsonb)
returns void language plpgsql set search_path = public as $$
begin
  update companies set settings = settings || patch where id = cid;
  if not found then raise exception 'only owners can change app settings'; end if;
end $$;
revoke all on function public.update_company_settings(uuid, jsonb) from public, anon;
grant execute on function public.update_company_settings(uuid, jsonb) to authenticated;

-- Roles -------------------------------------------------------------------------
-- Built-in rows hold each standard role's name and permission changes. Other rows are roles
-- the owner made up ("Foreman"), based on a standard role that decides which home screen they get.
create table public.company_roles (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 40),
  base         public.member_role not null,
  builtin      boolean not null default false,
  permissions  jsonb not null default '{}' check (jsonb_typeof(permissions) = 'object'),
  created_at   timestamptz not null default now(),
  unique (company_id, id, base),
  check (builtin or base::text in ('secretary', 'receptionist', 'crew'))
);
create unique index company_roles_builtin_key on public.company_roles(company_id, base) where builtin;

create or replace function public.seed_company_roles()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into company_roles(company_id, name, base, builtin) values
    (new.id, 'Owner', 'owner', true), (new.id, 'Secretary', 'secretary', true),
    (new.id, 'Receptionist', 'receptionist', true), (new.id, 'Crew member', 'crew', true),
    (new.id, 'Client', 'client', true)
  on conflict do nothing;
  return new;
end $$;
create trigger companies_seed_roles after insert on public.companies
  for each row execute function public.seed_company_roles();
insert into public.company_roles(company_id, name, base, builtin)
  select c.id, r.name, r.base::public.member_role, true from public.companies c,
  (values ('Owner', 'owner'), ('Secretary', 'secretary'), ('Receptionist', 'receptionist'),
          ('Crew member', 'crew'), ('Client', 'client')) as r(name, base)
  on conflict do nothing;

-- A person can hold a custom role; its base always matches their standard role.
alter table public.memberships add column if not exists custom_role_id uuid;
alter table public.memberships add constraint memberships_custom_role_fk
  foreign key (company_id, custom_role_id, role) references public.company_roles(company_id, id, base)
  on delete set null (custom_role_id);
alter table public.invites add column if not exists custom_role_id uuid;
alter table public.invites add constraint invites_custom_role_fk
  foreign key (company_id, custom_role_id, role) references public.company_roles(company_id, id, base)
  on delete set null (custom_role_id);

-- What each standard role may do until the owner changes it. Keep in step with src/lib/permissions.ts.
create or replace function public.default_perm(r text, perm text)
returns boolean language sql immutable as $$
  select case r
    when 'secretary' then perm not like 'portal\_%'
    when 'receptionist' then perm in ('view_schedule', 'manage_schedule', 'view_clients', 'manage_clients',
      'message_clients', 'handle_requests', 'add_photos', 'text_clients', 'skip_jobs')
    when 'crew' then perm in ('view_clients', 'view_team', 'add_photos', 'text_clients', 'skip_jobs')
    when 'client' then perm in ('portal_requests', 'portal_messages', 'portal_photos')
    else false
  end;
$$;

-- The one permission check behind every policy. Owners can do everything. Client logins can
-- only ever hold portal permissions, and switched-off features are off for everyone else.
create or replace function public.has_perm(cid uuid, perm text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select m.role::text = 'owner' or (
      (m.role::text = 'client') = (perm like 'portal\_%')
      and not coalesce(c.settings -> 'features' -> (case
            when perm in ('handle_requests', 'portal_requests') then 'requests'
            when perm = 'portal_messages' then 'messages'
            when perm in ('add_photos', 'portal_photos') then 'photos'
            when perm = 'text_clients' then 'texting' end) = 'false'::jsonb, false)
      and coalesce(r.permissions -> perm = 'true'::jsonb, public.default_perm(m.role::text, perm)))
    from memberships m
    join companies c on c.id = m.company_id
    left join company_roles r on r.company_id = m.company_id
      and (case when m.custom_role_id is null then r.builtin and r.base = m.role else r.id = m.custom_role_id end)
    where m.company_id = cid and m.user_id = auth.uid()
  ), false);
$$;

alter table public.company_roles enable row level security;
create policy company_roles_read on public.company_roles for select using (public.in_company(company_id));
create policy company_roles_add on public.company_roles for insert with check (public.is_owner(company_id) and not builtin);
create policy company_roles_edit on public.company_roles for update using (public.is_owner(company_id)) with check (public.is_owner(company_id));
create policy company_roles_delete on public.company_roles for delete using (public.is_owner(company_id) and not builtin);

-- People can edit their own name, nothing else; and a company always keeps an owner.
create or replace function public.memberships_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if (new.company_id, new.user_id) is distinct from (old.company_id, old.user_id) then
    raise exception 'a membership cannot be moved';
  end if;
  if (new.role, new.custom_role_id, new.client_id) is distinct from (old.role, old.custom_role_id, old.client_id)
     and not public.is_owner(old.company_id) then
    raise exception 'only owners can change roles';
  end if;
  if old.role::text = 'owner' and new.role::text <> 'owner' then
    perform 1 from companies where id = old.company_id for update;
    if not exists (select 1 from memberships where company_id = old.company_id and role::text = 'owner' and user_id <> old.user_id) then
      raise exception 'make someone else an owner first';
    end if;
  end if;
  return new;
end $$;
create trigger memberships_guard before update on public.memberships
  for each row execute function public.memberships_guard();

-- Owners invite anyone. Others with permission invite standard receptionists, crew and clients.
drop policy if exists invites_manage on public.invites;
create policy invites_manage on public.invites for all
  using (public.is_owner(company_id) or (public.has_perm(company_id, 'invite_people') and role::text in ('receptionist', 'crew', 'client') and custom_role_id is null))
  with check (public.is_owner(company_id) or (public.has_perm(company_id, 'invite_people') and role::text in ('receptionist', 'crew', 'client') and custom_role_id is null));

drop function if exists public.peek_invite(text);
create function public.peek_invite(invite_token text)
returns table(company_name text, role public.member_role, client_name text, role_name text)
language sql stable security definer set search_path = public as $$
  select c.name, i.role, cl.name, r.name from invites i
  join companies c on c.id = i.company_id
  left join clients cl on cl.id = i.client_id
  left join company_roles r on r.company_id = i.company_id
    and (case when i.custom_role_id is null then r.builtin and r.base = i.role else r.id = i.custom_role_id end)
  where i.token = invite_token and i.accepted_at is null and i.expires_at > now();
$$;
grant execute on function public.peek_invite(text) to anon, authenticated;

create or replace function public.accept_invite(invite_token text, member_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare inv invites;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into inv from invites
    where token = invite_token and accepted_at is null and expires_at > now()
    for update;
  if not found then raise exception 'invite is invalid or expired'; end if;
  insert into memberships(company_id, user_id, role, full_name, client_id, custom_role_id)
    values (inv.company_id, auth.uid(), inv.role, trim(member_name), inv.client_id, inv.custom_role_id)
    on conflict (company_id, user_id) do nothing;
  update invites set accepted_by = auth.uid(), accepted_at = now() where id = inv.id;
  return inv.company_id;
end $$;

-- Teams -------------------------------------------------------------------------
create table public.teams (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  color       text not null default '#3ECF6E' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at  timestamptz not null default now(),
  unique (company_id, id)
);
create table public.team_members (
  company_id  uuid not null,
  team_id     uuid not null,
  user_id     uuid not null,
  primary key (team_id, user_id),
  foreign key (company_id, team_id) references public.teams(company_id, id) on delete cascade,
  foreign key (company_id, user_id) references public.memberships(company_id, user_id) on delete cascade
);
create index team_members_user_idx on public.team_members(user_id);
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
create policy teams_read on public.teams for select using (public.is_member(company_id));
create policy teams_manage on public.teams for all using (public.has_perm(company_id, 'manage_teams')) with check (public.has_perm(company_id, 'manage_teams'));
create policy team_members_read on public.team_members for select using (public.is_member(company_id));
create policy team_members_manage on public.team_members for all using (public.has_perm(company_id, 'manage_teams')) with check (public.has_perm(company_id, 'manage_teams'));

-- A visit belongs to one person or one team, never both.
alter table public.jobs add column if not exists team_id uuid;
alter table public.jobs add constraint jobs_team_fk foreign key (company_id, team_id)
  references public.teams(company_id, id) on delete set null (team_id);
alter table public.jobs add constraint jobs_one_assignee check (crew_user_id is null or team_id is null);
alter table public.recurring_plans add column if not exists team_id uuid;
alter table public.recurring_plans add constraint plans_team_fk foreign key (company_id, team_id)
  references public.teams(company_id, id) on delete set null (team_id);
alter table public.recurring_plans add constraint plans_one_assignee check (crew_user_id is null or team_id is null);
create index if not exists jobs_team_date_idx on public.jobs(team_id, scheduled_date);
create index if not exists jobs_property_idx on public.jobs(property_id);

-- Assigned to the caller, directly or through a team.
create or replace function public.is_my_job(cid uuid, crew uuid, team uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_member(cid) and (coalesce(crew = auth.uid(), false)
    or exists (select 1 from team_members t where t.team_id = team and t.user_id = auth.uid()));
$$;

-- Clients and properties --------------------------------------------------------
-- Office work needs names and addresses. Someone without any of those permissions still
-- sees the clients on their own jobs.
create or replace function public.can_read_clients(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_perm(cid, 'view_clients') or public.has_perm(cid, 'manage_clients')
      or public.has_perm(cid, 'view_schedule') or public.has_perm(cid, 'manage_schedule')
      or public.has_perm(cid, 'handle_requests') or public.has_perm(cid, 'message_clients');
$$;
create or replace function public.on_my_route(prop uuid, cl uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from jobs j join properties p on p.id = j.property_id
                 where (p.id = prop or p.client_id = cl) and public.is_my_job(j.company_id, j.crew_user_id, j.team_id));
$$;
drop policy if exists clients_read on public.clients;
create policy clients_read on public.clients for select
  using (public.can_read_clients(company_id) or public.on_my_route(null, id));
drop policy if exists clients_staff on public.clients;
create policy clients_manage on public.clients for all
  using (public.has_perm(company_id, 'manage_clients')) with check (public.has_perm(company_id, 'manage_clients'));
drop policy if exists properties_read on public.properties;
create policy properties_read on public.properties for select
  using (public.can_read_clients(company_id) or public.on_my_route(id, null));
drop policy if exists properties_staff on public.properties;
create policy properties_manage on public.properties for all
  using (public.has_perm(company_id, 'manage_clients')) with check (public.has_perm(company_id, 'manage_clients'));

-- Services ----------------------------------------------------------------------
alter table public.services add column if not exists description text not null default '' check (char_length(description) <= 500);
alter table public.services add column if not exists color text check (color ~ '^#[0-9A-Fa-f]{6}$');
alter table public.services add column if not exists sort_order int not null default 0;
alter table public.services add column if not exists client_visible boolean not null default true;
drop policy if exists services_manage on public.services;
create policy services_manage on public.services for all
  using (public.has_perm(company_id, 'manage_services')) with check (public.has_perm(company_id, 'manage_services'));

-- Repeat schedules: any number of days, on top of the four standard ones ----------------
alter type public.frequency add value if not exists 'custom';
alter table public.recurring_plans add column if not exists interval_days int check (interval_days between 1 and 366);
alter table public.recurring_plans add constraint plans_custom_interval
  check ((frequency::text = 'custom') = (interval_days is not null));
create or replace function public.plan_date(start date, f public.frequency, k int, days int)
returns date language sql immutable as $$
  select case when f::text = 'custom' then start + days * k else public.plan_date(start, f, k) end;
$$;
grant execute on function public.plan_date(date, public.frequency, int, int) to authenticated;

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
                         original_date, crew_user_id, team_id, price, notes)
        values (cid, p.property_id, p.service_id, p.id, d, d, p.crew_user_id, p.team_id, p.price, p.notes)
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

-- Jobs and plans ----------------------------------------------------------------
drop policy if exists plans_staff on public.recurring_plans;
create policy plans_read on public.recurring_plans for select using (public.has_perm(company_id, 'view_schedule'));
create policy plans_manage on public.recurring_plans for all
  using (public.has_perm(company_id, 'manage_schedule')) with check (public.has_perm(company_id, 'manage_schedule'));
drop policy if exists jobs_staff on public.jobs;
create policy jobs_read on public.jobs for select using (public.has_perm(company_id, 'view_schedule'));
create policy jobs_manage on public.jobs for all
  using (public.has_perm(company_id, 'manage_schedule')) with check (public.has_perm(company_id, 'manage_schedule'));
drop policy if exists jobs_crew_read on public.jobs;
create policy jobs_crew_read on public.jobs for select using (public.is_my_job(company_id, crew_user_id, team_id));
drop policy if exists jobs_crew_update on public.jobs;
create policy jobs_crew_update on public.jobs for update
  using (public.is_my_job(company_id, crew_user_id, team_id)) with check (public.is_my_job(company_id, crew_user_id, team_id));

-- People who can't change prices get the plan's price for recurring visits and the
-- service's standard price for everything else.
create or replace function public.guard_price()
returns trigger language plpgsql set search_path = public as $$
begin
  if public.has_perm(new.company_id, 'change_prices') then return new; end if;
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      select default_price into new.price from services where id = new.service_id;
      if tg_table_name = 'jobs' and to_jsonb(new) ->> 'plan_id' is not null then
        select price into new.price from recurring_plans
          where id = (to_jsonb(new) ->> 'plan_id')::uuid and service_id = new.service_id;
        if not found then raise exception 'this visit does not match its recurring service'; end if;
      end if;
    end if;
  elsif new.price is distinct from old.price then
    raise exception 'you do not have permission to change prices';
  end if;
  return new;
end $$;

create or replace function public.jobs_guard_crew_update()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if auth.uid() is null or public.has_perm(old.company_id, 'manage_schedule') then return new; end if;
  if (new.company_id, new.property_id, new.service_id, new.plan_id, new.scheduled_date,
      new.original_date, new.crew_user_id, new.team_id, new.price, new.notes, new.route_order)
     is distinct from
     (old.company_id, old.property_id, old.service_id, old.plan_id, old.scheduled_date,
      old.original_date, old.crew_user_id, old.team_id, old.price, old.notes, old.route_order)
     -- Removing a team or person clears the assignment; that is not a crew edit.
     and pg_trigger_depth() = 1 then
    raise exception 'crew members can only update status and notes on their jobs';
  end if;
  if new.status::text not in ('scheduled', 'in_progress', 'done', 'skipped') then
    raise exception 'crew members cannot cancel jobs';
  end if;
  if new.status::text = 'skipped' and old.status::text <> 'skipped' and not public.has_perm(old.company_id, 'skip_jobs') then
    raise exception 'you do not have permission to skip jobs';
  end if;
  return new;
end $$;

-- Photos --------------------------------------------------------------------------
create or replace function public.can_work_job(jid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from jobs j where j.id = jid
    and (public.has_perm(j.company_id, 'manage_schedule') or public.is_my_job(j.company_id, j.crew_user_id, j.team_id)));
$$;
create or replace function public.can_see_job(jid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_work_job(jid) or exists (select 1 from jobs j where j.id = jid
    and (public.has_perm(j.company_id, 'view_schedule')
         or (public.is_my_property(j.property_id) and public.has_perm(j.company_id, 'portal_photos'))));
$$;
drop policy if exists job_photos_insert on public.job_photos;
create policy job_photos_insert on public.job_photos for insert
  with check (public.can_work_job(job_id) and public.has_perm(company_id, 'add_photos') and created_by = auth.uid());
drop policy if exists "job photos upload" on storage.objects;
create policy "job photos upload" on storage.objects for insert
  with check (bucket_id = 'job-photos'
              and public.can_work_job(((storage.foldername(name))[2])::uuid)
              and public.has_perm(((storage.foldername(name))[1])::uuid, 'add_photos')
              and exists (select 1 from public.jobs j
                          where j.id = ((storage.foldername(name))[2])::uuid
                            and j.company_id = ((storage.foldername(name))[1])::uuid));

-- Messages, templates and requests ---------------------------------------------------
drop policy if exists messages_staff on public.messages;
create policy messages_manage on public.messages for all
  using (public.has_perm(company_id, 'message_clients')) with check (public.has_perm(company_id, 'message_clients'));
drop policy if exists messages_crew_log on public.messages;
create policy messages_crew_log on public.messages for insert
  with check (created_by = auth.uid() and status = 'sent_from_phone' and channel = 'sms' and direction = 'out'
              and job_id is not null and public.can_work_job(job_id) and public.has_perm(company_id, 'text_clients'));
drop policy if exists messages_client_write on public.messages;
create policy messages_client_write on public.messages for insert
  with check (client_id = public.my_client_id(company_id) and public.has_perm(company_id, 'portal_messages') and direction = 'in'
              and channel::text = 'portal' and status::text = 'sent' and created_by = auth.uid());
drop policy if exists templates_manage on public.message_templates;
create policy templates_manage on public.message_templates for all
  using (public.has_perm(company_id, 'edit_templates')) with check (public.has_perm(company_id, 'edit_templates'));
drop policy if exists requests_staff on public.service_requests;
create policy requests_manage on public.service_requests for all
  using (public.has_perm(company_id, 'handle_requests')) with check (public.has_perm(company_id, 'handle_requests'));
drop policy if exists requests_client_create on public.service_requests;
create policy requests_client_create on public.service_requests for insert
  with check (client_id = public.my_client_id(company_id) and public.has_perm(company_id, 'portal_requests')
              and status = 'open' and created_by = auth.uid()
              and (property_id is null or public.is_my_property(property_id))
              and (job_id is null or exists (select 1 from public.jobs j where j.id = job_id and public.is_my_property(j.property_id))));

-- Reminders go out at the hour, and as many days ahead, as each company chose.
create or replace function public.queue_tomorrow_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare j jobs; n int := 0;
begin
  for j in
    select jb.* from jobs jb join companies co on co.id = jb.company_id
    where jb.status = 'scheduled'
      and jb.scheduled_date = (now() at time zone co.timezone)::date + co.reminder_days
      and extract(hour from now() at time zone co.timezone) >= co.reminder_hour
  loop
    perform public.queue_job_email(j, 'reminder');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.queue_tomorrow_reminders() from public, anon, authenticated;

-- Custom fields ---------------------------------------------------------------------
-- Extra questions the owner adds to clients, properties or jobs. Answers live in their own
-- table so crew only receive the ones marked for them, and client logins receive none.
create table public.custom_fields (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  entity        text not null check (entity in ('client', 'property', 'job')),
  label         text not null check (char_length(label) between 1 and 60),
  kind          text not null default 'text' check (kind in ('text', 'number', 'date', 'choice', 'yesno')),
  options       text[] not null default '{}',
  crew_can_see  boolean not null default false,
  sort_order    int not null default 0,
  created_at    timestamptz not null default now(),
  unique (company_id, id)
);
create table public.custom_values (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null,
  field_id     uuid not null,
  client_id    uuid,
  property_id  uuid,
  job_id       uuid,
  value        text not null check (char_length(value) <= 1000),
  check (num_nonnulls(client_id, property_id, job_id) = 1),
  unique (field_id, client_id),
  unique (field_id, property_id),
  unique (field_id, job_id),
  foreign key (company_id, field_id)    references public.custom_fields(company_id, id) on delete cascade,
  foreign key (company_id, client_id)   references public.clients(company_id, id) on delete cascade,
  foreign key (company_id, property_id) references public.properties(company_id, id) on delete cascade,
  foreign key (company_id, job_id)      references public.jobs(company_id, id) on delete cascade
);
create index custom_values_client_idx on public.custom_values(client_id);
create index custom_values_property_idx on public.custom_values(property_id);
create index custom_values_job_idx on public.custom_values(job_id);
alter table public.custom_fields enable row level security;
alter table public.custom_values enable row level security;
create policy custom_fields_read on public.custom_fields for select using (public.is_member(company_id));
create policy custom_fields_manage on public.custom_fields for all using (public.is_owner(company_id)) with check (public.is_owner(company_id));
-- The clients/properties/jobs lookups below run under the reader's own access to those tables.
create policy custom_values_read on public.custom_values for select using (
  public.is_member(company_id)
  and (public.role_in(company_id) <> 'crew' or public.has_perm(company_id, 'manage_clients') or exists (select 1 from public.custom_fields f where f.id = field_id and f.crew_can_see))
  and (exists (select 1 from public.clients c where c.id = client_id)
    or exists (select 1 from public.properties p where p.id = property_id)
    or exists (select 1 from public.jobs j where j.id = job_id)));
create policy custom_values_manage on public.custom_values for all
  using (public.has_perm(company_id, case when job_id is null then 'manage_clients' else 'manage_schedule' end))
  with check (public.has_perm(company_id, case when job_id is null then 'manage_clients' else 'manage_schedule' end));

grant select, insert, update, delete on public.company_roles, public.teams, public.team_members,
  public.custom_fields, public.custom_values to authenticated;
revoke all on public.company_roles, public.teams, public.team_members, public.custom_fields, public.custom_values from anon;
