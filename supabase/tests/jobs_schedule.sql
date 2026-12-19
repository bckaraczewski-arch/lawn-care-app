-- Clients, jobs and recurring plans: company isolation, crew limits, job generation.
-- Run with scripts/test-db.sh. Each "expect error" line must print an ERROR.
\set ON_ERROR_STOP 0
grant select, insert, update, delete on all tables in schema public to authenticated;
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000b1'),('00000000-0000-0000-0000-0000000000c1');
set role authenticated;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.create_company('Acme Lawns','Alice') as acme \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select public.create_company('Bob Mowing','Bob') as bob \gset
select id as bob_service from services where company_id = :'bob' limit 1 \gset
insert into clients(company_id, name) values (:'bob', 'Bob client') returning id as bob_client \gset

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select 'A default services:', count(*) from services;
insert into clients(company_id, name, phone) values (:'acme', 'Pat Green', '555-0100') returning id as client \gset
insert into properties(company_id, client_id, address) values (:'acme', :'client', '12 Oak St') returning id as prop \gset
select id as mow from services where company_id = :'acme' and name = 'Mowing' \gset
\echo expect error: property pointing at another company client
insert into properties(company_id, client_id, address) values (:'acme', :'bob_client', 'x');
\echo expect error: job using another company service
insert into jobs(company_id, property_id, service_id, scheduled_date) values (:'acme', :'prop', :'bob_service', current_date);
select 'A sees clients:', count(*) from clients;

-- crew member C joins Acme
insert into invites(company_id, created_by) values (:'acme','00000000-0000-0000-0000-0000000000a1') returning token as tok \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select accept_invite(:'tok', 'Carl') is not null as joined;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into recurring_plans(company_id, property_id, service_id, crew_user_id, frequency, start_date, price)
  values (:'acme', :'prop', :'mow', '00000000-0000-0000-0000-0000000000c1', 'weekly', current_date, 45) returning id as plan \gset
select 'generated 8 weeks:', generate_jobs(:'acme', current_date + 55);
select 'generated again (expect 0):', generate_jobs(:'acme', current_date + 55);
insert into jobs(company_id, property_id, service_id, scheduled_date, price) values (:'acme', :'prop', :'mow', current_date, 30) returning id as unassigned \gset
select 'monthly from Jan 31:', plan_date('2027-01-31', 'monthly', 1), plan_date('2027-01-31', 'monthly', 2);

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'B sees A jobs:', count(*) from jobs where company_id = :'acme';
\echo expect error: B generating jobs for A
select generate_jobs(:'acme', current_date + 7);

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'crew sees jobs (expect 8, not the unassigned one):', count(*) from jobs;
select id as cjob from jobs order by scheduled_date limit 1 \gset
update jobs set status = 'done', crew_notes = 'Gate was open', completed_at = now() where id = :'cjob';
select 'crew completed:', status, crew_notes from jobs where id = :'cjob';
\echo expect error: crew changing price
update jobs set price = 1 where id = :'cjob';
with u as (update jobs set status = 'done' where id = :'unassigned' returning 1) select 'crew update unassigned job rows (expect 0):', count(*) from u;
\echo expect error: crew inserting a client
insert into clients(company_id, name) values (:'acme', 'x');

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
update recurring_plans set price = 50 where id = :'plan';
select 'future untouched jobs cleared:', count(*) from jobs where plan_id = :'plan';
select 'regenerated:', generate_jobs(:'acme', current_date + 55);
select 'new price on future jobs:', min(price), max(price) from jobs where plan_id = :'plan' and status = 'scheduled';
