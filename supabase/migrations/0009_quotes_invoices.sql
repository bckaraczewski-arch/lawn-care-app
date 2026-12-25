-- Quotes, invoices and recorded payments.
-- Everyone reads through row-level security, but nobody writes to these tables directly: every
-- change goes through a function below that checks the permission, keeps the totals right and
-- only allows sensible steps (a paid invoice can't be edited, a visit can't be billed twice).

-- Permissions ---------------------------------------------------------------------
-- view_billing and manage_billing for staff, portal_billing for clients. Owners and secretaries
-- have them until the owner says otherwise. Keep in step with src/lib/permissions.ts.
create or replace function public.default_perm(r text, perm text)
returns boolean language sql immutable as $$
  select case r
    when 'secretary' then perm not like 'portal\_%'
    when 'receptionist' then perm in ('view_schedule', 'manage_schedule', 'view_clients', 'manage_clients',
      'message_clients', 'handle_requests', 'add_photos', 'text_clients', 'skip_jobs')
    when 'crew' then perm in ('view_clients', 'view_team', 'add_photos', 'text_clients', 'skip_jobs')
    when 'client' then perm in ('portal_requests', 'portal_messages', 'portal_photos', 'portal_billing')
    else false
  end;
$$;

create or replace function public.has_perm(cid uuid, perm text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select m.role::text = 'owner' or (
      (m.role::text = 'client') = (perm like 'portal\_%')
      and not coalesce(c.settings -> 'features' -> (case
            when perm in ('handle_requests', 'portal_requests') then 'requests'
            when perm = 'portal_messages' then 'messages'
            when perm in ('add_photos', 'portal_photos') then 'photos'
            when perm in ('view_billing', 'manage_billing', 'portal_billing') then 'billing'
            when perm = 'text_clients' then 'texting' end) = 'false'::jsonb, false)
      and coalesce(r.permissions -> perm = 'true'::jsonb, public.default_perm(m.role::text, perm)))
    from memberships m
    join companies c on c.id = m.company_id
    left join company_roles r on r.company_id = m.company_id
      and (case when m.custom_role_id is null then r.builtin and r.base = m.role else r.id = m.custom_role_id end)
    where m.company_id = cid and m.user_id = auth.uid()
  ), false);
$$;

-- A role the owner already stopped from seeing prices must not start seeing invoices.
update public.company_roles
  set permissions = permissions || '{"view_billing": false, "manage_billing": false}'
  where permissions -> 'see_prices' = 'false'::jsonb;

-- Tables --------------------------------------------------------------------------
create table public.billing_docs (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete cascade,
  kind           text not null check (kind in ('quote', 'invoice')),
  number         int not null,
  client_id      uuid not null,
  property_id    uuid,
  quote_id       uuid,                          -- the quote an invoice was made from
  status         text not null default 'draft',
  issue_date     date not null default current_date,
  due_date       date,                          -- invoices: pay by. quotes: good until.
  notes          text not null default '' check (char_length(notes) <= 2000),
  tax_rate       numeric(6,3) not null default 0 check (tax_rate between 0 and 30),
  subtotal       numeric(12,2) not null default 0,
  tax            numeric(12,2) not null default 0,
  total          numeric(12,2) not null default 0 check (total >= 0),
  amount_paid    numeric(12,2) not null default 0,
  version        int not null default 1,        -- goes up with every edit, so nobody approves an old copy
  sent_at        timestamptz,
  responded_at   timestamptz,
  response_name  text,
  response_note  text,
  by_client      boolean,                       -- true: the client answered. false: the office recorded it.
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, kind, number),
  check (status in ('draft', 'sent', 'void') or (kind = 'quote' and status in ('approved', 'declined')) or (kind = 'invoice' and status = 'paid')),
  check (due_date is null or due_date >= issue_date),
  check (amount_paid between 0 and total),
  -- No cascade: a client with invoices can be archived but not deleted.
  foreign key (company_id, client_id) references public.clients(company_id, id),
  foreign key (company_id, property_id) references public.properties(company_id, id) on delete set null (property_id),
  foreign key (company_id, quote_id) references public.billing_docs(company_id, id) on delete set null (quote_id)
);
create index billing_docs_client_idx on public.billing_docs(client_id, created_at desc);
create index billing_docs_quote_idx on public.billing_docs(quote_id);

create table public.billing_lines (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null,
  doc_id       uuid not null,
  position     int not null,
  description  text not null check (char_length(description) between 1 and 300),
  qty          numeric(10,2) not null check (qty > 0),
  unit_price   numeric(10,2) not null,          -- below zero for a discount
  amount       numeric(14,2) not null generated always as (round(qty * unit_price, 2)) stored,
  service_id   uuid,
  job_id       uuid unique,                     -- one visit is billed once; cleared when an invoice is canceled
  foreign key (company_id, doc_id) references public.billing_docs(company_id, id) on delete cascade,
  foreign key (company_id, service_id) references public.services(company_id, id) on delete set null (service_id),
  foreign key (company_id, job_id) references public.jobs(company_id, id) on delete set null (job_id)
);
create index billing_lines_doc_idx on public.billing_lines(doc_id, position);

create table public.billing_payments (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null,
  doc_id      uuid not null,
  amount      numeric(12,2) not null check (amount > 0),
  method      text not null check (method in ('cash', 'check', 'card', 'transfer', 'other')),
  paid_on     date not null,
  reference   text not null default '' check (char_length(reference) <= 100),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  foreign key (company_id, doc_id) references public.billing_docs(company_id, id) on delete cascade
);
create index billing_payments_doc_idx on public.billing_payments(doc_id);

-- A visit booked from an approved quote is billed through that quote, so it isn't also offered
-- as finished work to invoice. The crew guard below is unchanged except for this column.
alter table public.jobs add column if not exists quote_id uuid;
alter table public.jobs add constraint jobs_quote_fk foreign key (company_id, quote_id)
  references public.billing_docs(company_id, id) on delete set null (quote_id);
create index if not exists jobs_quote_idx on public.jobs(quote_id);
create or replace function public.jobs_guard_crew_update()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if auth.uid() is null or public.has_perm(old.company_id, 'manage_schedule') then return new; end if;
  if (new.company_id, new.property_id, new.service_id, new.plan_id, new.scheduled_date,
      new.original_date, new.crew_user_id, new.team_id, new.price, new.notes, new.route_order, new.quote_id)
     is distinct from
     (old.company_id, old.property_id, old.service_id, old.plan_id, old.scheduled_date,
      old.original_date, old.crew_user_id, old.team_id, old.price, old.notes, old.route_order, old.quote_id)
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

-- Reading -------------------------------------------------------------------------
alter table public.billing_docs     enable row level security;
alter table public.billing_lines    enable row level security;
alter table public.billing_payments enable row level security;
create policy billing_docs_staff on public.billing_docs for select
  using (public.has_perm(company_id, 'view_billing') or public.has_perm(company_id, 'manage_billing'));
create policy billing_docs_client on public.billing_docs for select
  using (client_id = public.my_client_id(company_id) and status <> 'draft' and public.has_perm(company_id, 'portal_billing'));
-- These look up the document under the reader's own access to it.
create policy billing_lines_read on public.billing_lines for select
  using (exists (select 1 from public.billing_docs d where d.id = doc_id));
create policy billing_payments_read on public.billing_payments for select
  using (exists (select 1 from public.billing_docs d where d.id = doc_id));
revoke all on public.billing_docs, public.billing_lines, public.billing_payments from anon, authenticated;
grant select on public.billing_docs, public.billing_lines, public.billing_payments to authenticated;

-- Writing -------------------------------------------------------------------------
-- Locks and returns a document the caller may manage. Says "not found" either way, so it never
-- confirms that another company's document exists.
create or replace function public.billing_doc_to_manage(did uuid)
returns public.billing_docs language plpgsql security definer set search_path = public as $$
declare d billing_docs;
begin
  select * into d from billing_docs where id = did for update;
  if not found or not public.has_perm(d.company_id, 'manage_billing') then raise exception 'quote or invoice not found'; end if;
  return d;
end $$;
revoke all on function public.billing_doc_to_manage(uuid) from public, anon, authenticated;

-- Creates (did is null) or edits a quote or invoice. Totals are always worked out here.
create or replace function public.save_billing_doc(cid uuid, did uuid, expected_version int, doc jsonb, lines jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  d billing_docs;
  k text := doc ->> 'kind';
  cl uuid := (doc ->> 'client_id')::uuid;
  prop uuid := (doc ->> 'property_id')::uuid;
  q uuid := (doc ->> 'quote_id')::uuid;
  start_at text;
  sub numeric;
  tx numeric;
begin
  if not public.has_perm(cid, 'manage_billing') then raise exception 'you do not have permission to manage quotes and invoices'; end if;
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) not between 1 and 100 then
    raise exception 'add at least one line (100 at most)';
  end if;
  if prop is not null and not exists (select 1 from properties where id = prop and company_id = cid and client_id = cl) then
    raise exception 'that property belongs to another client';
  end if;

  if did is null then
    if q is not null and (k <> 'invoice' or not exists (select 1 from billing_docs where id = q and company_id = cid and kind = 'quote' and client_id = cl)) then
      raise exception 'that quote belongs to another client';
    end if;
    -- One at a time per company, so two people saving together never get the same number.
    perform pg_advisory_xact_lock(hashtextextended(cid::text || k, 0));
    select settings -> 'billing' ->> (k || '_start') into start_at from companies where id = cid;
    insert into billing_docs(company_id, kind, number, client_id, property_id, quote_id, issue_date, due_date, notes, tax_rate, created_by)
    values (cid, k,
      greatest((select coalesce(max(number), 0) + 1 from billing_docs where company_id = cid and kind = k),
               case when start_at ~ '^[0-9]{1,8}$' then start_at::int else 1 end),
      cl, prop, q, (doc ->> 'issue_date')::date, (doc ->> 'due_date')::date,
      coalesce(doc ->> 'notes', ''), coalesce((doc ->> 'tax_rate')::numeric, 0), auth.uid())
    returning * into d;
  else
    d := public.billing_doc_to_manage(did);
    if d.company_id <> cid then raise exception 'quote or invoice not found'; end if;
    if d.version is distinct from expected_version then raise exception 'someone else just changed this; reload it and try again'; end if;
    if d.status not in ('draft', 'sent', 'declined') or d.amount_paid > 0 then raise exception 'this can no longer be edited'; end if;
    if d.status <> 'draft' and d.client_id <> cl then raise exception 'the client can only be changed on a draft'; end if;
    -- A declined quote that gets edited goes back to being a draft, ready to send again.
    update billing_docs set client_id = cl, property_id = prop, issue_date = (doc ->> 'issue_date')::date,
      due_date = (doc ->> 'due_date')::date, notes = coalesce(doc ->> 'notes', ''),
      quote_id = case when client_id = cl then quote_id end,
      tax_rate = coalesce((doc ->> 'tax_rate')::numeric, 0), version = version + 1, updated_at = now(),
      status = case when status = 'declined' then 'draft' else status end,
      responded_at = null, response_name = null, response_note = null, by_client = null
    where id = did returning * into d;
    delete from billing_lines where doc_id = did;
  end if;

  if exists (select 1 from jsonb_array_elements(lines) l where l ->> 'job_id' is not null
             and (d.kind <> 'invoice' or not exists (
               select 1 from jobs j join properties p on p.id = j.property_id
               where j.id = (l ->> 'job_id')::uuid and j.company_id = cid and p.client_id = cl))) then
    raise exception 'one of these visits belongs to another client';
  end if;
  begin
    insert into billing_lines(company_id, doc_id, position, description, qty, unit_price, service_id, job_id)
    select cid, d.id, l.ord, trim(l.v ->> 'description'), (l.v ->> 'qty')::numeric, (l.v ->> 'unit_price')::numeric,
           (l.v ->> 'service_id')::uuid, (l.v ->> 'job_id')::uuid
    from jsonb_array_elements(lines) with ordinality as l(v, ord);
  exception when unique_violation then
    raise exception 'one of these visits is already on another invoice';
  end;

  select sum(amount) into sub from billing_lines where doc_id = d.id;
  if sub < 0 then raise exception 'the total cannot be below zero'; end if;
  tx := round(sub * d.tax_rate / 100, 2);
  if d.kind = 'invoice' and d.status = 'sent' and sub + tx = 0 then raise exception 'an invoice needs an amount to pay'; end if;
  update billing_docs set subtotal = sub, tax = tx, total = sub + tx where id = d.id;
  return d.id;
end $$;

-- Shows a draft to the client in their portal, with a note in their message thread.
-- Messages can be read by staff who don't see prices, so the note leaves the amount out.
create or replace function public.send_billing_doc(did uuid)
returns void language plpgsql security definer set search_path = public as $$
declare d billing_docs := public.billing_doc_to_manage(did);
begin
  if d.status <> 'draft' then raise exception 'this was already sent'; end if;
  if d.kind = 'invoice' and d.total = 0 then raise exception 'an invoice needs an amount to pay'; end if;
  update billing_docs set status = 'sent', sent_at = now(), updated_at = now() where id = did;
  insert into messages(company_id, client_id, kind, channel, direction, to_address, body, status, created_by, sent_at)
  values (d.company_id, d.client_id, 'custom', 'portal', 'out', 'portal',
          format('%s %s is ready. Open Billing to see it.', initcap(d.kind), d.number), 'sent', auth.uid(), now());
end $$;

-- The client approves or declines a quote; staff can record an answer given by phone.
create or replace function public.respond_to_quote(did uuid, expected_version int, approve boolean, note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare
  d billing_docs;
  as_client boolean;
  who text;
begin
  select * into d from billing_docs where id = did and kind = 'quote' for update;
  as_client := coalesce(d.client_id = public.my_client_id(d.company_id) and d.status <> 'draft' and public.has_perm(d.company_id, 'portal_billing'), false);
  if d.id is null or not (as_client or public.has_perm(d.company_id, 'manage_billing')) then raise exception 'quote not found'; end if;
  if d.status <> 'sent' then raise exception 'this quote is not waiting for an answer'; end if;
  if d.version is distinct from expected_version then raise exception 'this quote was just updated; reload it to see the new version'; end if;
  if as_client and d.due_date < (select (now() at time zone timezone)::date from companies where id = d.company_id) then
    raise exception 'this quote has expired; ask the office for a new one';
  end if;
  select full_name into who from memberships where company_id = d.company_id and user_id = auth.uid();
  update billing_docs set status = case when approve then 'approved' else 'declined' end, responded_at = now(),
    response_name = who, response_note = left(trim(coalesce(note, '')), 1000), by_client = as_client, updated_at = now()
  where id = did;
  -- Lands in the office inbox like any other message from the client.
  if as_client then
    insert into messages(company_id, client_id, kind, channel, direction, to_address, body, status, created_by, sent_at)
    values (d.company_id, d.client_id, 'custom', 'portal', 'in', 'office',
            format('%s quote %s.', case when approve then 'Approved' else 'Declined' end, d.number)
              || case when trim(coalesce(note, '')) <> '' then E'\n' || left(trim(note), 1000) else '' end,
            'sent', auth.uid(), now());
  end if;
end $$;

create or replace function public.record_payment(did uuid, amount numeric, method text, paid_on date, reference text default '')
returns void language plpgsql security definer set search_path = public as $$
declare
  d billing_docs := public.billing_doc_to_manage(did);
  paid numeric(12,2) := round(amount, 2);
begin
  if d.kind <> 'invoice' or d.status <> 'sent' then raise exception 'payments can only be added to an unpaid invoice that was sent'; end if;
  if paid is null or paid <= 0 then raise exception 'enter an amount above zero'; end if;
  if paid > d.total - d.amount_paid then raise exception 'that is more than the balance due'; end if;
  insert into billing_payments(company_id, doc_id, amount, method, paid_on, reference, created_by)
  values (d.company_id, did, paid, method, paid_on, trim(coalesce(reference, '')), auth.uid());
  update billing_docs set amount_paid = d.amount_paid + paid, updated_at = now(),
    status = case when d.amount_paid + paid = d.total then 'paid' else 'sent' end where id = did;
end $$;

-- Takes back a payment entered by mistake or a check that bounced.
create or replace function public.remove_payment(pid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare p billing_payments; d billing_docs;
begin
  select * into p from billing_payments where id = pid;
  d := public.billing_doc_to_manage(p.doc_id);
  delete from billing_payments where id = pid returning * into p;
  if not found then raise exception 'that payment was already removed'; end if;
  update billing_docs set amount_paid = amount_paid - p.amount, status = 'sent', updated_at = now() where id = d.id;
end $$;

-- Cancels something already sent. It stays on record, and its visits can be billed again.
create or replace function public.cancel_billing_doc(did uuid)
returns void language plpgsql security definer set search_path = public as $$
declare d billing_docs := public.billing_doc_to_manage(did);
begin
  if d.status in ('draft', 'void') then raise exception 'only something that was sent can be canceled'; end if;
  if d.amount_paid > 0 then raise exception 'remove its payments first'; end if;
  update billing_docs set status = 'void', updated_at = now() where id = did;
  update billing_lines set job_id = null where doc_id = did;
end $$;

create or replace function public.delete_billing_draft(did uuid)
returns void language plpgsql security definer set search_path = public as $$
declare d billing_docs := public.billing_doc_to_manage(did);
begin
  if d.status <> 'draft' then raise exception 'only drafts can be deleted'; end if;
  delete from billing_docs where id = did;
end $$;

revoke all on function public.save_billing_doc(uuid, uuid, int, jsonb, jsonb), public.send_billing_doc(uuid),
  public.respond_to_quote(uuid, int, boolean, text), public.record_payment(uuid, numeric, text, date, text),
  public.remove_payment(uuid), public.cancel_billing_doc(uuid), public.delete_billing_draft(uuid) from public, anon;
grant execute on function public.save_billing_doc(uuid, uuid, int, jsonb, jsonb), public.send_billing_doc(uuid),
  public.respond_to_quote(uuid, int, boolean, text), public.record_payment(uuid, numeric, text, date, text),
  public.remove_payment(uuid), public.cancel_billing_doc(uuid), public.delete_billing_draft(uuid) to authenticated;
