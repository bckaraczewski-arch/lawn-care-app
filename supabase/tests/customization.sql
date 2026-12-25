-- Owner customization: permissions, custom roles, teams, custom fields and repeat schedules.
-- Every "ok" column must be t, and each "expect error" line must be followed by an ERROR.
\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned
grant select, insert, update, delete on all tables in schema public to authenticated;
insert into auth.users select ('00000000-0000-0000-0000-0000000000' || x)::uuid from unnest(array['a5','b5','c5','d5','e5','f5']) x;
set role authenticated;
-- a5 owner, b5 secretary, c5 receptionist, d5 client, e5 crew, f5 foreman (custom role)
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a5';
select public.create_company('Custom Co','Ona') as co \gset
select 'five built-in roles seeded', count(*) = 5 as ok from company_roles where company_id = :'co';
insert into company_roles(company_id, name, base, permissions) values (:'co', 'Foreman', 'crew', '{"view_schedule":true,"manage_schedule":true,"skip_jobs":false}') returning id as foreman \gset
insert into clients(company_id, name) values (:'co','Pat') returning id as pat \gset
insert into clients(company_id, name) values (:'co','Other') returning id as other \gset
insert into properties(company_id, client_id, address) values (:'co', :'pat', '1 Pat St') returning id as patprop \gset
insert into properties(company_id, client_id, address) values (:'co', :'other', '2 Other St') returning id as otherprop \gset
select id as sv, default_price as std from services where company_id = :'co' and name = 'Mowing' \gset
\set a5 '00000000-0000-0000-0000-0000000000a5'
insert into invites(company_id, created_by, role) values (:'co', :'a5', 'secretary') returning token as tsec \gset
insert into invites(company_id, created_by, role) values (:'co', :'a5', 'receptionist') returning token as trec \gset
insert into invites(company_id, created_by, role, client_id) values (:'co', :'a5', 'client', :'pat') returning token as tcli \gset
insert into invites(company_id, created_by, role) values (:'co', :'a5', 'crew') returning token as tcrew \gset
insert into invites(company_id, created_by, role, custom_role_id) values (:'co', :'a5', 'crew', :'foreman') returning token as tfore \gset
\echo expect error: custom role on the wrong base
insert into invites(company_id, created_by, role, custom_role_id) values (:'co', :'a5', 'secretary', :'foreman');
select 'invite shows the custom role name', role_name = 'Foreman' as ok from peek_invite(:'tfore');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b5'; select 'joined', accept_invite(:'tsec', 'Sue') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c5'; select 'joined', accept_invite(:'trec', 'Rae') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d5'; select 'joined', accept_invite(:'tcli', 'Pat') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e5'; select 'joined', accept_invite(:'tcrew', 'Cy') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f5'; select 'joined', accept_invite(:'tfore', 'Flo') is not null;

-- Self-promotion
\echo expect error: crew promoting themselves
update memberships set role = 'owner' where user_id = auth.uid();
\echo expect error: crew dropping their custom role
update memberships set custom_role_id = null where user_id = auth.uid();
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d5';
\echo expect error: client pointing their login at another client
update memberships set client_id = :'other' where user_id = auth.uid();
set request.jwt.claim.sub = :'a5';
\echo expect error: last owner stepping down
update memberships set role = 'crew' where user_id = auth.uid();

-- Teams: a team visit is visible to its members only
insert into teams(company_id, name) values (:'co', 'North') returning id as north \gset
insert into team_members(company_id, team_id, user_id) values (:'co', :'north', '00000000-0000-0000-0000-0000000000e5');
insert into jobs(company_id, property_id, service_id, scheduled_date, price, team_id) values (:'co', :'patprop', :'sv', current_date, 99, :'north') returning id as teamjob \gset
insert into jobs(company_id, property_id, service_id, scheduled_date, price) values (:'co', :'otherprop', :'sv', current_date, 99) returning id as loose \gset
\echo expect error: a job for both a person and a team
update jobs set crew_user_id = :'a5' where id = :'teamjob';
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e5';
select 'team member sees only the team job', count(*) = 1 and bool_and(id = :'teamjob') as ok from jobs;
with u as (update jobs set status = 'in_progress' where id = :'teamjob' returning 1) select 'team member starts it', count(*) = 1 as ok from u;
\echo expect error: crew moving a job to another assignee
update jobs set team_id = null where id = :'teamjob';
\echo expect error: crew creating a team
insert into teams(company_id, name) values (:'co', 'Mine');

-- Custom role: foreman books jobs at standard price, cannot change prices
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f5';
select 'foreman sees the whole schedule', count(*) = 2 as ok from jobs;
insert into jobs(company_id, property_id, service_id, scheduled_date, price) values (:'co', :'patprop', :'sv', current_date, 1) returning id as fjob, price as fprice \gset
select 'foreman booking uses standard price', :'fprice' = :'std' as ok;
\echo expect error: foreman changing a price
update jobs set price = 5 where id = :'fjob';

-- Turning permissions off
set request.jwt.claim.sub = :'a5';
update company_roles set permissions = '{"view_clients":false,"skip_jobs":false}' where company_id = :'co' and base = 'crew' and builtin;
update company_roles set permissions = '{"manage_clients":false,"invite_people":true}' where company_id = :'co' and base = 'receptionist' and builtin;
update company_roles set permissions = '{"manage_clients":true,"view_schedule":true,"portal_requests":false}' where company_id = :'co' and base = 'client' and builtin;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e5';
select 'crew without view_clients sees only their route', count(*) = 1 and bool_and(id = :'pat') as ok from clients;
select 'and only its address', count(*) = 1 as ok from properties;
\echo expect error: crew skipping when not allowed
update jobs set status = 'skipped' where id = :'teamjob';
\echo expect error: crew editing role permissions
insert into company_roles(company_id, name, base, permissions) values (:'co', 'Boss', 'crew', '{}');
with u as (update company_roles set permissions = '{"change_prices":true}' where company_id = :'co' returning 1) select 'crew cannot edit roles', count(*) = 0 as ok from u;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c5';
\echo expect error: receptionist adding a client after losing it
insert into clients(company_id, name) values (:'co', 'Nope');
\echo expect error: non-owner inviting to a custom role
insert into invites(company_id, created_by, role, custom_role_id) values (:'co', auth.uid(), 'crew', :'foreman');
\echo expect error: receptionist changing app settings
select update_company_settings(:'co', '{"accent":"#000000"}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d5';
select 'client never gains staff permissions', not has_perm(:'co', 'manage_clients') and count(*) = 1 as ok from clients;
\echo expect error: client request while requests are off
insert into service_requests(company_id, client_id, kind) values (:'co', :'pat', 'other');

-- Settings merge, and features switched off
set request.jwt.claim.sub = :'a5';
select update_company_settings(:'co', '{"accent":"#112233"}'), update_company_settings(:'co', '{"features":{"messages":false}}');
select 'settings merge', settings ->> 'accent' = '#112233' and settings ? 'features' as ok from companies where id = :'co';
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d5';
\echo expect error: client message while messages are off
insert into messages(company_id, client_id, kind, channel, direction, to_address, body, status) values (:'co', :'pat', 'custom', 'portal', 'in', 'office', 'hi', 'sent');

-- Custom fields
set request.jwt.claim.sub = :'a5';
insert into custom_fields(company_id, entity, label, crew_can_see) values (:'co', 'client', 'Credit risk', false) returning id as fsecret \gset
insert into custom_fields(company_id, entity, label, crew_can_see) values (:'co', 'property', 'Mow height', true) returning id as fopen \gset
insert into custom_values(company_id, field_id, client_id, value) values (:'co', :'fsecret', :'pat', 'High');
insert into custom_values(company_id, field_id, property_id, value) values (:'co', :'fopen', :'patprop', '3 in'), (:'co', :'fopen', :'otherprop', '4 in');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e5';
select 'crew sees only shared answers on their route', count(*) = 1 and bool_and(value = '3 in') as ok from custom_values;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d5';
select 'client sees no custom answers', count(*) = 0 as ok from custom_values;

-- Every 10 days, for a team, at a plan price; a person without price rights keeps the plan price
set request.jwt.claim.sub = :'a5';
insert into recurring_plans(company_id, property_id, service_id, frequency, interval_days, start_date, price, team_id) values (:'co', :'otherprop', :'sv', 'custom', 10, current_date, 77, :'north') returning id as plan \gset
\echo expect error: custom schedule without a number of days
insert into recurring_plans(company_id, property_id, service_id, frequency, start_date) values (:'co', :'otherprop', :'sv', 'custom', current_date);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c5';
select 'receptionist generates 4 visits', generate_jobs(:'co', current_date + 30) = 4 as ok;
select 'ten days apart, plan price, team kept', max(scheduled_date) = current_date + 30 and bool_and(price = 77 and team_id = :'north') as ok from jobs where plan_id = :'plan';

-- Deleting a team or role keeps the jobs and people
set request.jwt.claim.sub = :'a5';
delete from teams where id = :'north';
-- Changing a plan clears its future visits so they are rebuilt from the new plan.
select 'rebuilt', generate_jobs(:'co', current_date + 30);
select 'jobs survive the team', count(*) = 5 as ok from jobs where company_id = :'co' and team_id is null and (id = :'teamjob' or plan_id = :'plan');
delete from company_roles where id = :'foreman';
select 'foreman falls back to crew', role = 'crew' and custom_role_id is null as ok from memberships where user_id = '00000000-0000-0000-0000-0000000000f5';
with d as (delete from company_roles where company_id = :'co' and builtin returning 1) select 'built-in roles stay', count(*) = 0 as ok from d;

-- Another company sees nothing
reset role;
insert into auth.users values ('00000000-0000-0000-0000-0000000000f6');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f6';
select 'outsider sees nothing', (select count(*) from teams) + (select count(*) from company_roles) + (select count(*) from custom_fields) + (select count(*) from custom_values) = 0 as ok;
\pset tuples_only off
\pset format aligned
