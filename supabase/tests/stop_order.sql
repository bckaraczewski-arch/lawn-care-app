-- The order of a crew's stops, and keeping today's visit when its recurring service changes.
-- Every "ok" column must be t, and each "expect error" line must be followed by an ERROR.
\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned
grant select, insert, update, delete on all tables in schema public to authenticated;
insert into auth.users select ('00000000-0000-0000-0000-0000000000' || x)::uuid from unnest(array['a8','b8','c8']) x;
set role authenticated;
-- a8 owner, b8 owner of another company, c8 crew
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b8';
select public.create_company('Other Co','Bo') as other \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a8';
select public.create_company('Route Co','Ona') as co \gset
\set crew '''00000000-0000-0000-0000-0000000000c8'''
insert into invites(company_id, created_by, role) values (:'co', '00000000-0000-0000-0000-0000000000a8', 'crew') returning token as t \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c8'; select 'joined', accept_invite(:'t', 'Cal') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a8';
select (now() at time zone timezone)::date as d from companies where id = :'co' \gset
select id as sv from services where company_id = :'co' and name = 'Mowing' \gset
insert into clients(company_id, name) values (:'co','Pat') returning id as pat \gset
insert into properties(company_id, client_id, address) values (:'co', :'pat', '1 Pat St') returning id as p1 \gset
insert into properties(company_id, client_id, address) values (:'co', :'pat', '2 Pat St') returning id as p2 \gset
insert into recurring_plans(company_id, property_id, service_id, crew_user_id, frequency, start_date, price) values (:'co', :'p1', :'sv', :crew, 'weekly', :'d', 45) returning id as plan1 \gset
insert into recurring_plans(company_id, property_id, service_id, crew_user_id, frequency, start_date, price) values (:'co', :'p2', :'sv', :crew, 'weekly', :'d', 50) returning id as plan2 \gset
-- Today's visits are added by hand: generate_jobs works from the server's date, which can be a day ahead.
insert into jobs(company_id, property_id, service_id, plan_id, scheduled_date, original_date, crew_user_id, price) values (:'co', :'p1', :'sv', :'plan1', :'d', :'d', :crew, 45) returning id as j1 \gset
insert into jobs(company_id, property_id, service_id, plan_id, scheduled_date, original_date, crew_user_id, price) values (:'co', :'p2', :'sv', :'plan2', :'d', :'d', :crew, 50) returning id as j2 \gset
select generate_jobs(:'co', :'d'::date + 21) >= 0 as ok;
select count(*) as before from jobs where company_id = :'co' \gset

select set_stop_order(:'co', array[:'j2', :'j1']::uuid[], false);
select 'today is in the new order', (select route_order from jobs where id = :'j2') = 1 and (select route_order from jobs where id = :'j1') = 2 as ok;
select 'later visits untouched without remember', bool_and(route_order = 0) as ok from jobs where company_id = :'co' and scheduled_date > :'d';
select set_stop_order(:'co', array[:'j2', :'j1']::uuid[], true);
select 'remembered on later visits', bool_and(route_order = case when plan_id = :'plan2' then 1 else 2 end) as ok from jobs where company_id = :'co' and scheduled_date > :'d';
select 'remembering deletes no visits', count(*) = :before as ok from jobs where company_id = :'co';
select generate_jobs(:'co', :'d'::date + 42) > 0 as ok;
select 'new visits start in that order', bool_and(route_order = 1) as ok from jobs where plan_id = :'plan2';

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c8';
\echo expect error: crew changing the route
select set_stop_order(:'co', array[:'j1', :'j2']::uuid[], true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b8';
\echo expect error: another company changing the route
select set_stop_order(:'co', array[:'j1', :'j2']::uuid[], true);
select set_stop_order(:'other', array[:'j1', :'j2']::uuid[], true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a8';
select 'another company moved nothing', (select route_order from jobs where id = :'j2') = 1 as ok;

update jobs set price = 99 where id = :'j1';
update recurring_plans set notes = 'Use the side gate' where id = :'plan1';
select 'today''s visit keeps its id and price, and gets the change', notes = 'Use the side gate' and price = 99 and status = 'scheduled' as ok from jobs where id = :'j1';
select 'later visits are cleared to be rebuilt', count(*) = 0 as ok from jobs where plan_id = :'plan1' and scheduled_date > :'d';
update recurring_plans set active = false where id = :'plan1';
select 'stopping cancels today', status = 'canceled' as ok from jobs where id = :'j1';
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c8';
update jobs set status = 'done', completed_at = now() where id = :'j1';
select 'work finished with no signal still lands', status = 'done' as ok from jobs where id = :'j1';
