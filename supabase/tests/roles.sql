-- Roles: secretary, receptionist, client limits. Each "expect error" line must print an ERROR.
\set ON_ERROR_STOP 0
grant select, insert, update, delete on all tables in schema public to authenticated;
insert into auth.users values
 ('00000000-0000-0000-0000-0000000000a4'),('00000000-0000-0000-0000-0000000000b4'),
 ('00000000-0000-0000-0000-0000000000c4'),('00000000-0000-0000-0000-0000000000d4'),
 ('00000000-0000-0000-0000-0000000000e4');
set role authenticated;
-- a4 owner, b4 secretary, c4 receptionist, d4 client, e4 crew
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a4';
select public.create_company('Role Co','Olive') as co \gset
insert into clients(company_id, name) values (:'co','Pat') returning id as pat \gset
insert into clients(company_id, name) values (:'co','Other') returning id as other \gset
insert into properties(company_id, client_id, address) values (:'co', :'pat', '1 Pat St') returning id as patprop \gset
insert into properties(company_id, client_id, address) values (:'co', :'other', '2 Other St') returning id as otherprop \gset
select id as sv, default_price as std from services where company_id = :'co' and name = 'Mowing' \gset
insert into invites(company_id, created_by, role) values (:'co', '00000000-0000-0000-0000-0000000000a4', 'secretary') returning token as tsec \gset
insert into invites(company_id, created_by, role) values (:'co', '00000000-0000-0000-0000-0000000000a4', 'receptionist') returning token as trec \gset
insert into invites(company_id, created_by, role, client_id) values (:'co', '00000000-0000-0000-0000-0000000000a4', 'client', :'pat') returning token as tcli \gset
insert into invites(company_id, created_by, role) values (:'co', '00000000-0000-0000-0000-0000000000a4', 'crew') returning token as tcrew \gset
\echo expect error: client invite without a client record
insert into invites(company_id, created_by, role) values (:'co', '00000000-0000-0000-0000-0000000000a4', 'client');
insert into jobs(company_id, property_id, service_id, scheduled_date, price) values (:'co', :'patprop', :'sv', current_date, 99) returning id as patjob \gset
insert into jobs(company_id, property_id, service_id, scheduled_date, price) values (:'co', :'otherprop', :'sv', current_date, 99) returning id as otherjob \gset

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b4'; select accept_invite(:'tsec', 'Sue') is not null as sec_joined;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c4'; select accept_invite(:'trec', 'Rae') is not null as rec_joined;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d4'; select accept_invite(:'tcli', 'Pat') is not null as client_joined;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e4'; select accept_invite(:'tcrew', 'Cy') is not null as crew_joined;

-- Secretary
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b4';
insert into invites(company_id, created_by, role) values (:'co', '00000000-0000-0000-0000-0000000000b4', 'crew');
select 'secretary invited crew:', count(*) from invites where created_by = '00000000-0000-0000-0000-0000000000b4';
\echo expect error: secretary inviting an owner
insert into invites(company_id, created_by, role) values (:'co', '00000000-0000-0000-0000-0000000000b4', 'owner');
update jobs set price = 55 where id = :'patjob';
select 'secretary changed price:', price from jobs where id = :'patjob';
\echo expect 0 rows: secretary editing company settings
with u as (update companies set name = 'Hacked' where id = :'co' returning 1) select count(*) from u;

-- Receptionist
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c4';
insert into clients(company_id, name) values (:'co', 'Walk-in') returning id as walkin \gset
insert into properties(company_id, client_id, address) values (:'co', :'walkin', '3 Walk St') returning id as walkprop \gset
insert into jobs(company_id, property_id, service_id, scheduled_date, price) values (:'co', :'walkprop', :'sv', current_date, 1) returning id as rjob, price as rprice \gset
select 'receptionist job price forced to standard:', :'rprice' = :'std' as ok;
update jobs set scheduled_date = current_date + 1 where id = :'rjob';
select 'receptionist moved job:', scheduled_date = current_date + 1 from jobs where id = :'rjob';
\echo expect error: receptionist changing a price
update jobs set price = 5 where id = :'rjob';
\echo expect error: receptionist inviting crew
insert into invites(company_id, created_by, role) values (:'co', '00000000-0000-0000-0000-0000000000c4', 'crew');
\echo expect error: receptionist editing services
insert into services(company_id, name) values (:'co', 'Free stuff');
select 'receptionist generate_jobs ok:', generate_jobs(:'co', current_date + 7) >= 0;

-- Client
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d4';
select 'client sees clients (expect 1):', count(*) from clients;
select 'client sees properties (expect 1):', count(*) from properties;
select 'client sees jobs (expect 1):', count(*) from jobs;
select 'client sees team (expect only self 1):', count(*) from memberships;
select 'client sees services:', count(*) > 0 from services;
select 'client sees company:', count(*) from companies;
select 'client sees invites (expect 0):', count(*) from invites;
insert into messages(company_id, client_id, kind, channel, direction, to_address, body, status) values (:'co', :'pat', 'custom', 'portal', 'in', 'office', 'Can you skip next week?', 'sent');
select 'client message saved:', count(*) from messages;
\echo expect error: client sending as the company
insert into messages(company_id, client_id, kind, channel, direction, to_address, body, status) values (:'co', :'pat', 'custom', 'email', 'out', 'x@y.z', 'spam', 'queued');
\echo expect error: client writing in another client thread
insert into messages(company_id, client_id, kind, channel, direction, to_address, body, status) values (:'co', :'other', 'custom', 'portal', 'in', 'office', 'hi', 'sent');
insert into service_requests(company_id, client_id, property_id, job_id, kind, details) values (:'co', :'pat', :'patprop', :'patjob', 'reschedule', 'Thursday please');
select 'client request saved:', count(*) from service_requests;
\echo expect error: client request for another property
insert into service_requests(company_id, client_id, property_id, kind) values (:'co', :'pat', :'otherprop', 'new_service');
\echo expect 0 rows: client editing a job
with u as (update jobs set status = 'done' where id = :'patjob' returning 1) select count(*) from u;

-- Crew can't see the client portal data
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e4';
select 'crew sees requests (expect 0):', count(*) from service_requests;
select 'crew sees messages (expect 0):', count(*) from messages;

-- Receptionist sees the request and message
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c4';
select 'receptionist sees requests:', count(*) from service_requests;
select 'receptionist sees client message:', count(*) from messages where direction = 'in';
