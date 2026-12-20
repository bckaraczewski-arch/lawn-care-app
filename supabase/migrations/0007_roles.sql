-- Five roles: owner, secretary, receptionist, crew, client.
--   managers = owner + secretary     (everything except company settings / owners)
--   staff    = managers + receptionist (clients, schedule, messages; no price changes)
--   crew     = their own jobs only
--   client   = their own portal: their properties, visits, photos, messages, requests
-- Role values are compared as text so this file can add them and use them in one run.

alter type public.member_role add value if not exists 'secretary';
alter type public.member_role add value if not exists 'receptionist';
alter type public.member_role add value if not exists 'client';
alter type public.message_channel add value if not exists 'portal';

-- A client login is tied to one client record.
alter table public.memberships add column if not exists client_id uuid;
alter table public.memberships
  add constraint memberships_client_fk foreign key (company_id, client_id)
  references public.clients(company_id, id) on delete cascade;
alter table public.memberships
  add constraint memberships_client_role check ((role::text = 'client') = (client_id is not null));
alter table public.invites add column if not exists client_id uuid;
alter table public.invites
  add constraint invites_client_fk foreign key (company_id, client_id)
  references public.clients(company_id, id) on delete cascade;
alter table public.invites
  add constraint invites_client_role check ((role::text = 'client') = (client_id is not null));

-- Role helpers -----------------------------------------------------------------
create or replace function public.role_in(cid uuid)
returns text language sql stable security definer set search_path = public as $$
  select role::text from memberships where company_id = cid and user_id = auth.uid();
$$;

-- is_member now means "works for the company" (staff or crew), so every existing
-- policy built on it automatically excludes client logins.
create or replace function public.is_member(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.role_in(cid) in ('owner', 'secretary', 'receptionist', 'crew'), false);
$$;
create or replace function public.is_owner(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.role_in(cid) = 'owner', false);
$$;
create or replace function public.is_manager(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.role_in(cid) in ('owner', 'secretary'), false);
$$;
create or replace function public.is_staff(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.role_in(cid) in ('owner', 'secretary', 'receptionist'), false);
$$;
create or replace function public.in_company(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.role_in(cid) is not null;
$$;
create or replace function public.my_client_id(cid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select client_id from memberships where company_id = cid and user_id = auth.uid() and role::text = 'client';
$$;
create or replace function public.is_my_property(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from properties p where p.id = pid and p.client_id = public.my_client_id(p.company_id));
$$;

-- Companies and memberships ------------------------------------------------------
drop policy if exists companies_select on public.companies;
create policy companies_select on public.companies for select using (public.in_company(id));

drop policy if exists memberships_select on public.memberships;
create policy memberships_select on public.memberships for select
  using (public.is_member(company_id) or user_id = auth.uid());

-- Owners invite anyone; secretaries invite receptionists, crew and clients.
drop policy if exists invites_owner_all on public.invites;
create policy invites_manage on public.invites for all
  using (public.is_owner(company_id) or (public.is_manager(company_id) and role::text in ('receptionist', 'crew', 'client')))
  with check (public.is_owner(company_id) or (public.is_manager(company_id) and role::text in ('receptionist', 'crew', 'client')));

drop function if exists public.peek_invite(text);
create function public.peek_invite(invite_token text)
returns table(company_name text, role public.member_role, client_name text)
language sql stable security definer set search_path = public as $$
  select c.name, i.role, cl.name from invites i
  join companies c on c.id = i.company_id
  left join clients cl on cl.id = i.client_id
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
  insert into memberships(company_id, user_id, role, full_name, client_id)
    values (inv.company_id, auth.uid(), inv.role, trim(member_name), inv.client_id)
    on conflict (company_id, user_id) do nothing;
  update invites set accepted_by = auth.uid(), accepted_at = now() where id = inv.id;
  return inv.company_id;
end $$;

-- Clients and properties: staff manage; a client sees only their own --------------------
drop policy if exists clients_owner on public.clients;
create policy clients_staff on public.clients for all using (public.is_staff(company_id)) with check (public.is_staff(company_id));
create policy clients_self on public.clients for select using (id = public.my_client_id(company_id));
drop policy if exists properties_owner on public.properties;
create policy properties_staff on public.properties for all using (public.is_staff(company_id)) with check (public.is_staff(company_id));
create policy properties_self on public.properties for select using (client_id = public.my_client_id(company_id));

-- Services: managers edit; everyone in the company (clients too) can read the names.
drop policy if exists services_owner on public.services;
drop policy if exists services_read on public.services;
create policy services_read on public.services for select using (public.in_company(company_id));
create policy services_manage on public.services for all using (public.is_manager(company_id)) with check (public.is_manager(company_id));

-- Recurring plans and jobs: staff book and move them; only managers change prices ---------
drop policy if exists plans_owner on public.recurring_plans;
create policy plans_staff on public.recurring_plans for all using (public.is_staff(company_id)) with check (public.is_staff(company_id));
drop policy if exists jobs_owner on public.jobs;
create policy jobs_staff on public.jobs for all using (public.is_staff(company_id)) with check (public.is_staff(company_id));
create policy jobs_client_read on public.jobs for select using (public.is_my_property(property_id));

-- Receptionists get the service's standard price and can't change it.
create or replace function public.guard_price()
returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_manager(new.company_id) then return new; end if;
  if tg_op = 'INSERT' then
    if public.is_staff(new.company_id) then
      select default_price into new.price from services where id = new.service_id;
    end if;
  elsif new.price is distinct from old.price then
    raise exception 'only owners and secretaries can change prices';
  end if;
  return new;
end $$;
create trigger recurring_plans_guard_price before insert or update on public.recurring_plans
  for each row execute function public.guard_price();
create trigger jobs_guard_price before insert or update on public.jobs
  for each row execute function public.guard_price();

-- The crew guard lets any staff member through (prices are guarded above).
create or replace function public.jobs_guard_crew_update()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if public.is_staff(old.company_id) or auth.uid() is null then return new; end if;
  if (new.company_id, new.property_id, new.service_id, new.plan_id, new.scheduled_date,
      new.original_date, new.crew_user_id, new.price, new.notes, new.route_order)
     is distinct from
     (old.company_id, old.property_id, old.service_id, old.plan_id, old.scheduled_date,
      old.original_date, old.crew_user_id, old.price, old.notes, old.route_order) then
    raise exception 'crew members can only update status and notes on their jobs';
  end if;
  if new.status::text not in ('scheduled', 'in_progress', 'done', 'skipped') then
    raise exception 'crew members cannot cancel jobs';
  end if;
  return new;
end $$;

create or replace function public.generate_jobs(cid uuid, through_date date)
returns int language plpgsql set search_path = public as $$
declare
  p recurring_plans;
  d date;
  k int;
  made int := 0;
  n int;
begin
  if not public.is_staff(cid) then raise exception 'only office staff can generate jobs'; end if;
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

-- Photos: staff and the assigned crew member; clients see photos of their own visits ------
create or replace function public.can_work_job(jid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from jobs j
    where j.id = jid
      and (public.is_staff(j.company_id) or (j.crew_user_id = auth.uid() and public.is_member(j.company_id)))
  );
$$;
create or replace function public.can_see_job(jid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_work_job(jid)
      or exists (select 1 from jobs j where j.id = jid and public.is_my_property(j.property_id));
$$;
drop policy if exists job_photos_select on public.job_photos;
create policy job_photos_select on public.job_photos for select using (public.can_see_job(job_id));
drop policy if exists job_photos_delete on public.job_photos;
create policy job_photos_delete on public.job_photos for delete
  using (public.is_manager(company_id) or created_by = auth.uid());
drop policy if exists "job photos read" on storage.objects;
create policy "job photos read" on storage.objects for select
  using (bucket_id = 'job-photos'
         and public.can_see_job(((storage.foldername(name))[2])::uuid)
         and public.in_company(((storage.foldername(name))[1])::uuid));
drop policy if exists "job photos delete" on storage.objects;
create policy "job photos delete" on storage.objects for delete
  using (bucket_id = 'job-photos' and public.is_manager(((storage.foldername(name))[1])::uuid));

-- Messages: staff handle all; clients see their own thread and write in the portal ---------
alter table public.messages add column if not exists direction text not null default 'out'
  check (direction in ('out', 'in'));
alter table public.messages add column if not exists read_at timestamptz;
drop policy if exists messages_owner on public.messages;
create policy messages_staff on public.messages for all using (public.is_staff(company_id)) with check (public.is_staff(company_id));
create policy messages_client_read on public.messages for select
  using (client_id = public.my_client_id(company_id) and channel::text in ('portal', 'email', 'sms'));
create policy messages_client_write on public.messages for insert
  with check (client_id = public.my_client_id(company_id) and direction = 'in'
              and channel::text = 'portal' and status::text = 'sent' and created_by = auth.uid());
drop policy if exists templates_owner on public.message_templates;
create policy templates_manage on public.message_templates for all using (public.is_manager(company_id)) with check (public.is_manager(company_id));

-- Service requests from the client portal ----------------------------------------------
create table if not exists public.service_requests (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null,
  client_id       uuid not null,
  property_id     uuid,
  job_id          uuid,
  kind            text not null check (kind in ('new_service', 'reschedule', 'skip', 'other')),
  service_id      uuid,
  preferred_date  date,
  details         text not null default '' check (char_length(details) <= 2000),
  status          text not null default 'open' check (status in ('open', 'done', 'declined')),
  created_by      uuid not null default auth.uid() references auth.users(id),
  created_at      timestamptz not null default now(),
  handled_by      uuid references auth.users(id),
  handled_at      timestamptz,
  foreign key (company_id, client_id) references public.clients(company_id, id) on delete cascade,
  foreign key (company_id, property_id) references public.properties(company_id, id) on delete set null (property_id),
  foreign key (company_id, job_id) references public.jobs(company_id, id) on delete set null (job_id),
  foreign key (company_id, service_id) references public.services(company_id, id) on delete set null (service_id)
);
create index if not exists service_requests_open_idx on public.service_requests(company_id, status, created_at desc);
alter table public.service_requests enable row level security;
create policy requests_staff on public.service_requests for all using (public.is_staff(company_id)) with check (public.is_staff(company_id));
create policy requests_client_read on public.service_requests for select using (client_id = public.my_client_id(company_id));
create policy requests_client_create on public.service_requests for insert
  with check (client_id = public.my_client_id(company_id) and status = 'open' and created_by = auth.uid()
              and (property_id is null or public.is_my_property(property_id))
              and (job_id is null or exists (select 1 from public.jobs j where j.id = job_id and public.is_my_property(j.property_id))));
grant select, insert, update, delete on public.service_requests to authenticated;
