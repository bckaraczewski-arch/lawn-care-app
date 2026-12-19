-- Multi-company foundation.
-- Every business table carries company_id, and row-level security (RLS)
-- makes the database refuse any read or write outside the caller's companies.

create extension if not exists pgcrypto;

-- Companies -----------------------------------------------------------------
create table public.companies (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 120),
  phone       text,
  timezone    text not null default 'America/Chicago',
  created_at  timestamptz not null default now()
);

-- Memberships: which users belong to which company, and their role -----------
create type public.member_role as enum ('owner', 'crew');

create table public.memberships (
  company_id  uuid not null references public.companies(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        public.member_role not null,
  full_name   text not null default '',
  created_at  timestamptz not null default now(),
  primary key (company_id, user_id)
);
create index memberships_user_idx on public.memberships(user_id);

-- Invites: an owner invites a crew member (or co-owner) by link -------------
create table public.invites (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  token       text not null unique default encode(gen_random_bytes(24), 'hex'),
  role        public.member_role not null default 'crew',
  label       text not null default '',          -- name or phone, for the owner's reference
  created_by  uuid not null references auth.users(id),
  accepted_by uuid references auth.users(id),
  accepted_at timestamptz,
  expires_at  timestamptz not null default now() + interval '14 days',
  created_at  timestamptz not null default now()
);
create index invites_company_idx on public.invites(company_id);

-- Helper functions used by every policy -------------------------------------
-- SECURITY DEFINER so policies on memberships don't recurse into themselves.
create or replace function public.is_member(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships where company_id = cid and user_id = auth.uid());
$$;

create or replace function public.is_owner(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships
                 where company_id = cid and user_id = auth.uid() and role = 'owner');
$$;

-- RLS -----------------------------------------------------------------------
alter table public.companies   enable row level security;
alter table public.memberships enable row level security;
alter table public.invites     enable row level security;

create policy companies_select on public.companies
  for select using (public.is_member(id));
create policy companies_update on public.companies
  for update using (public.is_owner(id)) with check (public.is_owner(id));
-- No insert/delete policies: companies are created only through create_company().

create policy memberships_select on public.memberships
  for select using (public.is_member(company_id));
create policy memberships_update_owner on public.memberships
  for update using (public.is_owner(company_id)) with check (public.is_owner(company_id));
create policy memberships_update_self on public.memberships
  for update using (user_id = auth.uid())
  with check (user_id = auth.uid() and role = (select m.role from public.memberships m
              where m.company_id = memberships.company_id and m.user_id = auth.uid()));
create policy memberships_delete_owner on public.memberships
  for delete using (public.is_owner(company_id) and user_id <> auth.uid());
-- Inserts happen only through create_company() and accept_invite().

create policy invites_owner_all on public.invites
  for all using (public.is_owner(company_id)) with check (public.is_owner(company_id));

-- RPCs ----------------------------------------------------------------------
-- Called right after signup: makes the company and the caller its owner.
create or replace function public.create_company(company_name text, owner_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into companies(name) values (trim(company_name)) returning id into cid;
  insert into memberships(company_id, user_id, role, full_name)
    values (cid, auth.uid(), 'owner', trim(owner_name));
  return cid;
end $$;

-- Lets an invitee see which company invited them before accepting.
create or replace function public.peek_invite(invite_token text)
returns table(company_name text, role public.member_role)
language sql stable security definer set search_path = public as $$
  select c.name, i.role from invites i join companies c on c.id = i.company_id
  where i.token = invite_token and i.accepted_at is null and i.expires_at > now();
$$;

create or replace function public.accept_invite(invite_token text, member_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare inv invites;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into inv from invites
    where token = invite_token and accepted_at is null and expires_at > now()
    for update;
  if not found then raise exception 'invite is invalid or expired'; end if;
  insert into memberships(company_id, user_id, role, full_name)
    values (inv.company_id, auth.uid(), inv.role, trim(member_name))
    on conflict (company_id, user_id) do nothing;
  update invites set accepted_by = auth.uid(), accepted_at = now() where id = inv.id;
  return inv.company_id;
end $$;

revoke all on function public.create_company(text, text) from public, anon;
revoke all on function public.accept_invite(text, text) from public, anon;
grant execute on function public.create_company(text, text) to authenticated;
grant execute on function public.accept_invite(text, text) to authenticated;
grant execute on function public.peek_invite(text) to anon, authenticated;
