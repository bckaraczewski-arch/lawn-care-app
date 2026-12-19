-- Checks that companies cannot see or change each other's data.
-- Run with scripts/test-db.sh against a throwaway local Postgres. Expected errors are the point:
-- every ERROR line below must be an RLS or permission refusal.
\set ON_ERROR_STOP 0
grant select, insert, update, delete on all tables in schema public to authenticated;
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.create_company('Acme Lawns','Alice') as acme \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.create_company('Bob Mowing','Bob') as bob \gset
-- B sees only own company
select 'B sees companies:', count(*) from companies;
select 'B sees A memberships:', count(*) from memberships where company_id = :'acme';
-- B cannot insert invite into A's company
insert into invites(company_id, created_by) values (:'acme', '00000000-0000-0000-0000-00000000000b');
-- B cannot add himself as member of A
insert into memberships(company_id,user_id,role) values (:'acme','00000000-0000-0000-0000-00000000000b','owner');
-- A creates crew invite
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into invites(company_id, created_by, label) values (:'acme','00000000-0000-0000-0000-00000000000a','Carl') returning token as tok \gset
-- C accepts
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select * from peek_invite(:'tok');
select accept_invite(:'tok','Carl') is not null as accepted;
select 'C role:', role from memberships where user_id='00000000-0000-0000-0000-00000000000c';
-- crew C cannot promote self or create invites
update memberships set role='owner' where user_id='00000000-0000-0000-0000-00000000000c';
select 'C role after promote attempt:', role from memberships where user_id='00000000-0000-0000-0000-00000000000c';
insert into invites(company_id, created_by) values (:'acme','00000000-0000-0000-0000-00000000000c');
select 'C sees invites:', count(*) from invites;
-- reuse invite fails
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select accept_invite(:'tok','Bob');
-- anon cannot create company
reset role; set role anon; set request.jwt.claim.sub = '';
select create_company('x','y');
