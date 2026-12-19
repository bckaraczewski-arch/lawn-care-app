-- Job photos: only the assigned crew member or an owner can add or see them.
\set ON_ERROR_STOP 0
grant select, insert, update, delete on all tables in schema public to authenticated;
insert into auth.users values ('00000000-0000-0000-0000-0000000000a2'),('00000000-0000-0000-0000-0000000000b2'),('00000000-0000-0000-0000-0000000000c2'),('00000000-0000-0000-0000-0000000000d2');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
select public.create_company('Photo Co','Ann') as co \gset
insert into clients(company_id, name) values (:'co','Client') returning id as cl \gset
insert into properties(company_id, client_id, address) values (:'co', :'cl', '1 Elm') returning id as pr \gset
select id as sv from services where company_id = :'co' limit 1 \gset
insert into invites(company_id, created_by) values (:'co', '00000000-0000-0000-0000-0000000000a2') returning token as t1 \gset
insert into invites(company_id, created_by) values (:'co', '00000000-0000-0000-0000-0000000000a2') returning token as t2 \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
select accept_invite(:'t1','Cal') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select accept_invite(:'t2','Dee') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
insert into jobs(company_id, property_id, service_id, scheduled_date, crew_user_id) values (:'co', :'pr', :'sv', current_date, '00000000-0000-0000-0000-0000000000c2') returning id as job \gset

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
insert into storage.objects(bucket_id, name) values ('job-photos', :'co' || '/' || :'job' || '/a.jpg');
insert into job_photos(company_id, job_id, path) values (:'co', :'job', :'co' || '/' || :'job' || '/a.jpg');
select 'assigned crew sees photos:', count(*) from job_photos;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select 'other crew sees photos (expect 0):', count(*) from job_photos;
select 'other crew sees files (expect 0):', count(*) from storage.objects;
\echo expect error: other crew uploading to that job
insert into storage.objects(bucket_id, name) values ('job-photos', :'co' || '/' || :'job' || '/b.jpg');

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select public.create_company('Other Co','Bo') as other \gset
\echo expect error: another company uploading to that job
insert into storage.objects(bucket_id, name) values ('job-photos', :'other' || '/' || :'job' || '/c.jpg');
select 'other company sees photos (expect 0):', count(*) from job_photos;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
select 'owner sees photos:', count(*) from job_photos;
