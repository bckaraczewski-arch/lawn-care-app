-- Messages: templates seeded, completion email queued once, isolation, crew logging limits.
\set ON_ERROR_STOP 0
grant select, insert, update, delete on all tables in schema public to authenticated;
insert into auth.users values ('00000000-0000-0000-0000-0000000000a3'),('00000000-0000-0000-0000-0000000000b3'),('00000000-0000-0000-0000-0000000000c3');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select public.create_company('Msg Co','Amy') as co \gset
select 'templates seeded (expect 5):', count(*) from message_templates where company_id = :'co';
insert into clients(company_id, name, email, phone) values (:'co','Pat Green','pat@example.com','555') returning id as cl \gset
insert into properties(company_id, client_id, address) values (:'co', :'cl', '12 Oak St') returning id as pr \gset
select id as sv from services where company_id = :'co' and name = 'Mowing' \gset
insert into invites(company_id, created_by) values (:'co', '00000000-0000-0000-0000-0000000000a3') returning token as t \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
select accept_invite(:'t', 'Cy') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
insert into jobs(company_id, property_id, service_id, scheduled_date, crew_user_id) values (:'co', :'pr', :'sv', current_date, '00000000-0000-0000-0000-0000000000c3') returning id as job \gset
insert into jobs(company_id, property_id, service_id, scheduled_date) values (:'co', :'pr', :'sv', current_date + 1) returning id as job2 \gset

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
update jobs set status = 'done' where id = :'job';
update jobs set status = 'scheduled' where id = :'job';
update jobs set status = 'done' where id = :'job';
insert into messages(company_id, client_id, job_id, kind, channel, to_address, body, status) values (:'co', :'cl', :'job', 'on_the_way', 'sms', '555', 'otw', 'sent_from_phone');
\echo expect error: crew queueing a server-sent message
insert into messages(company_id, client_id, job_id, kind, channel, to_address, body) values (:'co', :'cl', :'job', 'custom', 'email', 'x@y.z', 'spam');
select 'crew sees only own messages (expect 1):', count(*) from messages;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select 'completed emails queued once (expect 1):', count(*) from messages where kind = 'completed';
select 'rendered:', subject, body from messages where kind = 'completed';

reset role;
-- Force the 4 PM window: pretend the company is in a time zone where it's evening.
update companies set timezone = (select name from pg_timezone_names where extract(hour from now() at time zone name) between 16 and 22 and (now() at time zone name)::date = current_date limit 1) where id = :'co';
select 'reminders scanned:', queue_tomorrow_reminders() >= 1;
select 'reminder queued (expect 1):', count(*) from messages where kind = 'reminder' and job_id = :'job2';
select queue_tomorrow_reminders() is not null as rerun;
select 'still one reminder:', count(*) from messages where kind = 'reminder' and job_id = :'job2';

