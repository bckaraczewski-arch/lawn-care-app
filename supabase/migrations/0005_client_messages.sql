-- Client communication: editable templates, a message log per client, and automatic
-- "job complete" / "visit tomorrow" emails queued for the send-messages Edge Function.

create type public.message_kind as enum ('reminder', 'on_the_way', 'completed', 'custom');
create type public.message_channel as enum ('sms', 'email');
-- queued: waiting for the server to send · sent: delivered to the provider
-- sent_from_phone: opened in the user's own texting app · failed: provider refused
create type public.message_status as enum ('queued', 'sent', 'sent_from_phone', 'failed', 'skipped');

create table public.message_templates (
  company_id  uuid not null references public.companies(id) on delete cascade,
  kind        public.message_kind not null,
  channel     public.message_channel not null,
  subject     text not null default '',
  body        text not null check (char_length(body) between 1 and 2000),
  auto_send   boolean not null default false,
  primary key (company_id, kind, channel)
);

create table public.messages (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null,
  client_id   uuid not null,
  job_id      uuid,
  kind        public.message_kind not null,
  channel     public.message_channel not null,
  to_address  text not null,
  subject     text not null default '',
  body        text not null,
  status      public.message_status not null default 'queued',
  error       text,
  attempts    int not null default 0,
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  foreign key (company_id, client_id) references public.clients(company_id, id) on delete cascade,
  foreign key (company_id, job_id) references public.jobs(company_id, id) on delete set null (job_id)
);
create index messages_client_idx on public.messages(company_id, client_id, created_at desc);
create index messages_queued_idx on public.messages(created_at) where status = 'queued';
-- One automatic message of each kind per job and channel, so retries never double-send.
create unique index messages_auto_once on public.messages(job_id, kind, channel)
  where job_id is not null and kind in ('reminder', 'completed');

alter table public.message_templates enable row level security;
alter table public.messages enable row level security;
create policy templates_read  on public.message_templates for select using (public.is_member(company_id));
create policy templates_owner on public.message_templates for all using (public.is_owner(company_id)) with check (public.is_owner(company_id));
create policy messages_owner  on public.messages for all using (public.is_owner(company_id)) with check (public.is_owner(company_id));
-- Crew can log texts they send from their phone for their own jobs, and see those.
create policy messages_crew_read on public.messages for select
  using (created_by = auth.uid() and public.is_member(company_id));
create policy messages_crew_log on public.messages for insert
  with check (created_by = auth.uid() and status = 'sent_from_phone' and channel = 'sms'
              and job_id is not null and public.can_work_job(job_id));

grant select, insert, update, delete on public.message_templates, public.messages to authenticated;

-- Default templates. Placeholders: {client} {company} {service} {date} {address}
create or replace function public.seed_message_templates(cid uuid)
returns void language sql security definer set search_path = public as $$
  insert into message_templates(company_id, kind, channel, subject, body, auto_send) values
    (cid, 'reminder',   'sms',   '', 'Hi {client}, {company} is scheduled for {service} at {address} on {date}. Reply if you need to reschedule.', false),
    (cid, 'on_the_way', 'sms',   '', 'Hi {client}, {company} is on the way to {address} for {service}.', false),
    (cid, 'completed',  'sms',   '', 'Hi {client}, your {service} at {address} is done. Thanks for choosing {company}!', false),
    (cid, 'reminder',   'email', 'Reminder: {service} on {date}', E'Hi {client},\n\n{company} is scheduled for {service} at {address} on {date}.\n\nReply to this email if you need to reschedule.\n\n{company}', true),
    (cid, 'completed',  'email', 'Your {service} is done', E'Hi {client},\n\nYour {service} at {address} was completed today.\n\nThanks for choosing {company}!', true)
  on conflict do nothing;
$$;
create or replace function public.seed_company_templates_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.seed_message_templates(new.id); return new; end $$;
create trigger companies_seed_templates after insert on public.companies
  for each row execute function public.seed_company_templates_trigger();
select public.seed_message_templates(id) from public.companies;

-- Fill a template's placeholders for a job.
create or replace function public.render_template(t text, j public.jobs)
returns text language sql stable security definer set search_path = public as $$
  select replace(replace(replace(replace(replace(t,
    '{client}',  coalesce(split_part(c.name, ' ', 1), '')),
    '{company}', co.name),
    '{service}', lower(s.name)),
    '{date}',    to_char(j.scheduled_date, 'FMDay, FMMonth FMDD')),
    '{address}', p.address)
  from properties p
  join clients c on c.id = p.client_id
  join companies co on co.id = j.company_id
  join services s on s.id = j.service_id
  where p.id = j.property_id;
$$;

-- Queue an automatic email for a job if the template is on and the client has an email.
create or replace function public.queue_job_email(j public.jobs, k public.message_kind)
returns void language plpgsql security definer set search_path = public as $$
declare t message_templates; c clients;
begin
  select * into t from message_templates where company_id = j.company_id and kind = k and channel = 'email';
  if not found or not t.auto_send then return; end if;
  select cl.* into c from clients cl join properties p on p.client_id = cl.id where p.id = j.property_id;
  if c.email is null or c.email = '' or c.archived then return; end if;
  insert into messages(company_id, client_id, job_id, kind, channel, to_address, subject, body, created_by)
  values (j.company_id, c.id, j.id, k, 'email', c.email,
          public.render_template(t.subject, j), public.render_template(t.body, j), null)
  on conflict do nothing;
end $$;

-- "Job complete" email the moment a job is marked done (works for offline crews too:
-- it fires when their change reaches the server).
create or replace function public.jobs_completed_email()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' then
    perform public.queue_job_email(new, 'completed');
  end if;
  return new;
end $$;
create trigger jobs_completed_email after update of status on public.jobs
  for each row execute function public.jobs_completed_email();

-- Reminder emails for tomorrow's jobs, sent from 4 PM the day before in each company's
-- own time zone. Called every few minutes by the scheduler; queues each reminder once.
create or replace function public.queue_tomorrow_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare j jobs; n int := 0;
begin
  for j in
    select jb.* from jobs jb join companies co on co.id = jb.company_id
    where jb.status = 'scheduled'
      and jb.scheduled_date = (now() at time zone co.timezone)::date + 1
      and extract(hour from now() at time zone co.timezone) >= 16
  loop
    perform public.queue_job_email(j, 'reminder');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.queue_tomorrow_reminders() from public, anon, authenticated;
revoke all on function public.queue_job_email(public.jobs, public.message_kind) from public, anon, authenticated;
