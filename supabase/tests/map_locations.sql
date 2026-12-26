-- Map locations on properties: who can set them, and clearing them when the address changes.
-- Every "ok" column must be t, and each "expect error" line must be followed by an ERROR.
\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned
grant select, insert, update, delete on all tables in schema public to authenticated;
insert into auth.users select ('00000000-0000-0000-0000-0000000000' || x)::uuid from unnest(array['a9','b9','c9']) x;
set role authenticated;
-- a9 owner, b9 owner of another company, c9 crew
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b9';
select public.create_company('Far Co','Bo') as other \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a9';
select public.create_company('Map Co','Ona') as co \gset
insert into invites(company_id, created_by, role) values (:'co', '00000000-0000-0000-0000-0000000000a9', 'crew') returning token as t \gset
insert into clients(company_id, name) values (:'co','Pat') returning id as pat \gset
insert into properties(company_id, client_id, address, city) values (:'co', :'pat', '1 Pat St', 'Springfield') returning id as p \gset

update properties set lat = 39.8, lng = -89.65, geo_checked_at = now() where id = :'p';
select 'owner sets a location', lat = 39.8 and lng = -89.65 as ok from properties where id = :'p';
update properties set address = '1 Pat St', city = 'Springfield', notes = 'Dog' where id = :'p';
select 'other edits keep it', lat = 39.8 and geo_checked_at is not null as ok from properties where id = :'p';
update properties set address = '9 New Rd' where id = :'p';
select 'a new address clears it', lat is null and lng is null and geo_checked_at is null as ok from properties where id = :'p';
update properties set address = '10 New Rd', lat = 40, lng = -90 where id = :'p';
select 'address and location together are kept', lat = 40 as ok from properties where id = :'p';
\echo expect error: half a location
update properties set lng = null where id = :'p';
\echo expect error: not on Earth
update properties set lat = 120 where id = :'p';

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c9'; select 'joined', accept_invite(:'t', 'Cal') is not null;
with u as (update properties set lat = 1, lng = 1 where id = :'p' returning 1) select 'crew cannot move a property', count(*) = 0 as ok from u;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b9';
with u as (update properties set lat = 1, lng = 1 where id = :'p' returning 1) select 'another company cannot move it', count(*) = 0 as ok from u;
select 'another company cannot see it', count(*) = 0 as ok from properties where id = :'p';
reset role;
select 'still where the owner put it', lat = 40 and lng = -90 as ok from properties where id = :'p';
\pset tuples_only off
\pset format aligned
