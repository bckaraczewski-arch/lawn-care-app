-- Quotes, invoices and payments. Every "ok" column must be t, and each "expect error" line
-- must be followed by an ERROR.
\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned
grant select, insert, update, delete on all tables in schema public to authenticated;
insert into auth.users select ('00000000-0000-0000-0000-0000000000' || x)::uuid from unnest(array['a7','b7','c7','d7','e7','f7']) x;
set role authenticated;
-- a7 owner, b7 secretary, c7 receptionist, d7 client Pat, e7 crew, f7 owner of another company
\set a7 '00000000-0000-0000-0000-0000000000a7'
set request.jwt.claim.sub = :'a7';
select public.create_company('Bill Co','Ona') as co \gset
insert into clients(company_id, name) values (:'co','Pat') returning id as pat \gset
insert into clients(company_id, name) values (:'co','Other') returning id as other \gset
insert into properties(company_id, client_id, address) values (:'co', :'pat', '1 Pat St') returning id as patprop \gset
insert into properties(company_id, client_id, address) values (:'co', :'other', '2 Other St') returning id as otherprop \gset
select id as sv from services where company_id = :'co' and name = 'Mowing' \gset
insert into jobs(company_id, property_id, service_id, scheduled_date, price, status) values (:'co', :'patprop', :'sv', current_date, 45, 'done') returning id as job \gset
insert into jobs(company_id, property_id, service_id, scheduled_date, price, status) values (:'co', :'otherprop', :'sv', current_date, 45, 'done') returning id as otherjob \gset
insert into invites(company_id, created_by, role) values (:'co', :'a7', 'secretary') returning token as tsec \gset
insert into invites(company_id, created_by, role) values (:'co', :'a7', 'receptionist') returning token as trec \gset
insert into invites(company_id, created_by, role, client_id) values (:'co', :'a7', 'client', :'pat') returning token as tcli \gset
insert into invites(company_id, created_by, role) values (:'co', :'a7', 'crew') returning token as tcrew \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b7'; select 'joined', accept_invite(:'tsec', 'Sue') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c7'; select 'joined', accept_invite(:'trec', 'Rae') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d7'; select 'joined', accept_invite(:'tcli', 'Pat') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e7'; select 'joined', accept_invite(:'tcrew', 'Cy') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f7';
select public.create_company('Rival Co','Riv') as rival \gset

select jsonb_build_object('kind', 'quote', 'client_id', :'pat', 'property_id', :'patprop', 'issue_date', current_date, 'due_date', current_date + 30, 'tax_rate', 8.25) as quote \gset
select jsonb_build_object('kind', 'invoice', 'client_id', :'pat', 'issue_date', current_date, 'due_date', current_date + 14) as inv \gset
select jsonb_build_array(jsonb_build_object('description', 'Mowing', 'qty', 1, 'unit_price', 45, 'job_id', :'job')) as visit \gset
\set lines '[{"description":"Cleanup","qty":2,"unit_price":100},{"description":"Discount","qty":1,"unit_price":-10.05}]'

-- Making a quote
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b7';
select save_billing_doc(:'co', null, null, :'quote', :'lines') as q1 \gset
select 'secretary makes quote 1 with the right totals', number = 1 and subtotal = 189.95 and tax = 15.67 and total = 205.62 as ok from billing_docs where id = :'q1';
\echo expect error: no lines
select save_billing_doc(:'co', null, null, :'quote', '[]');
\echo expect error: total below zero
select save_billing_doc(:'co', null, null, :'quote', '[{"description":"x","qty":1,"unit_price":-5}]');
\echo expect error: another client''s property
select save_billing_doc(:'co', null, null, (:'quote'::jsonb || jsonb_build_object('property_id', :'otherprop')), :'lines');
with u as (update billing_docs set total = 1 where id = :'q1' returning 1) select 'direct edits change nothing', count(*) = 0 as ok from u;

-- Who sees it
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d7';
select 'client does not see a draft', count(*) = 0 as ok from billing_docs;
\echo expect error: client answering a draft
select respond_to_quote(:'q1', 1, true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b7';
select 'sent', send_billing_doc(:'q1');
\echo expect error: sending twice
select send_billing_doc(:'q1');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d7';
select 'client sees the quote and lines', (select count(*) from billing_docs) = 1 and (select count(*) from billing_lines) = 2 as ok;
select 'client gets a message without the amount', count(*) = 1 and bool_and(body not like '%205%') as ok from messages where direction = 'out';
\echo expect error: client making an invoice
select save_billing_doc(:'co', null, null, :'inv', :'lines');
\echo expect error: client canceling
select cancel_billing_doc(:'q1');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c7';
select 'receptionist sees nothing', (select count(*) from billing_docs) + (select count(*) from billing_lines) = 0 as ok;
\echo expect error: receptionist making a quote
select save_billing_doc(:'co', null, null, :'quote', :'lines');
\echo expect error: receptionist answering a quote
select respond_to_quote(:'q1', 1, true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e7';
select 'crew sees nothing', count(*) = 0 as ok from billing_docs;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f7';
select 'another company sees nothing', count(*) = 0 as ok from billing_docs;
\echo expect error: another company editing it
select save_billing_doc(:'rival', :'q1', 1, :'quote'::jsonb - 'property_id', :'lines');
\echo expect error: another company sending to this client
select save_billing_doc(:'rival', null, null, :'quote'::jsonb - 'property_id', :'lines');
\echo expect error: another company canceling it
select cancel_billing_doc(:'q1');

-- Editing after sending, then approval of the version on screen
set request.jwt.claim.sub = :'a7';
select 'edited', save_billing_doc(:'co', :'q1', 1, :'quote', '[{"description":"Cleanup","qty":1,"unit_price":150}]') = :'q1' as ok;
\echo expect error: saving over a newer version
select save_billing_doc(:'co', :'q1', 1, :'quote', :'lines');
\echo expect error: moving a sent quote to another client
select save_billing_doc(:'co', :'q1', 2, (:'quote'::jsonb - 'property_id' || jsonb_build_object('client_id', :'other')), :'lines');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d7';
\echo expect error: approving the old version
select respond_to_quote(:'q1', 1, true);
select 'answered', respond_to_quote(:'q1', 2, true, 'Go ahead');
select 'approved by the client', status = 'approved' and by_client and response_name = 'Pat' and response_note = 'Go ahead' as ok from billing_docs where id = :'q1';
\echo expect error: changing the answer
select respond_to_quote(:'q1', 2, false);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c7';
select 'the office inbox hears about it', count(*) = 1 as ok from messages where direction = 'in' and body = E'Approved quote 1.\nGo ahead' and read_at is null;
set request.jwt.claim.sub = :'a7';
\echo expect error: editing an approved quote
select save_billing_doc(:'co', :'q1', 2, :'quote', :'lines');

update jobs set quote_id = :'q1', crew_user_id = '00000000-0000-0000-0000-0000000000e7' where id = :'job';
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e7';
\echo expect error: crew unlinking a visit from its quote
update jobs set quote_id = null where id = :'job';
set request.jwt.claim.sub = :'a7';

-- Expired, declined and edited, and answered by phone
select save_billing_doc(:'co', null, null, :'quote'::jsonb || jsonb_build_object('issue_date', current_date - 40, 'due_date', current_date - 10), :'lines') as q2 \gset
select 'sent', send_billing_doc(:'q2');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d7';
\echo expect error: approving an expired quote
select respond_to_quote(:'q2', 1, true);
set request.jwt.claim.sub = :'a7';
select 'phone', respond_to_quote(:'q2', 1, false, 'Too much');
select 'declined, recorded by the office', number = 2 and status = 'declined' and not by_client and response_name = 'Ona' as ok from billing_docs where id = :'q2';
select 'edited', save_billing_doc(:'co', :'q2', 1, :'quote', :'lines') = :'q2' as ok;
select 'editing a declined quote makes it a draft', status = 'draft' and response_name is null as ok from billing_docs where id = :'q2';

-- Invoices: a visit is billed once
select save_billing_doc(:'co', null, null, :'inv'::jsonb || jsonb_build_object('quote_id', :'q1'), :'visit') as i1 \gset
select 'invoices have their own numbers', number = 1 and total = 45 and quote_id = :'q1' as ok from billing_docs where id = :'i1';
\echo expect error: billing the same visit twice
select save_billing_doc(:'co', null, null, :'inv', :'visit');
\echo expect error: billing another client''s visit
select save_billing_doc(:'co', null, null, :'inv', jsonb_build_array(jsonb_build_object('description', 'x', 'qty', 1, 'unit_price', 1, 'job_id', :'otherjob')));
\echo expect error: paying a draft
select record_payment(:'i1', 10, 'cash', current_date);
select 'saving again keeps its visit', save_billing_doc(:'co', :'i1', 1, :'inv', :'visit') = :'i1' as ok;
select 'sent', send_billing_doc(:'i1');
select 'canceled', cancel_billing_doc(:'i1');
select save_billing_doc(:'co', null, null, :'inv', :'visit') as i2 \gset
select 'canceling frees the visit', number = 2 as ok from billing_docs where id = :'i2';

-- Payments
select 'sent', send_billing_doc(:'i2');
\echo expect error: paying too much
select record_payment(:'i2', 45.01, 'cash', current_date);
\echo expect error: unknown method
select record_payment(:'i2', 5, 'barter', current_date);
select 'part', record_payment(:'i2', 20, 'check', current_date, '1042');
select 'part paid', status = 'sent' and amount_paid = 20 as ok from billing_docs where id = :'i2';
\echo expect error: editing after a payment
select save_billing_doc(:'co', :'i2', 1, :'inv', :'visit');
\echo expect error: canceling with a payment on it
select cancel_billing_doc(:'i2');
select 'rest', record_payment(:'i2', 25, 'cash', current_date);
select 'paid', status = 'paid' and amount_paid = 45 as ok from billing_docs where id = :'i2';
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d7';
select 'client sees both payments', count(*) = 2 as ok from billing_payments;
\echo expect error: client recording a payment
select record_payment(:'i2', 1, 'cash', current_date);
select id as pay from billing_payments where reference = '1042' \gset
\echo expect error: client removing a payment
select remove_payment(:'pay');
set request.jwt.claim.sub = :'a7';
select 'bounced', remove_payment(:'pay');
select 'removing a payment reopens it', status = 'sent' and amount_paid = 25 as ok from billing_docs where id = :'i2';

-- Drafts can go, records stay
\echo expect error: deleting something that was sent
select delete_billing_draft(:'i2');
select 'deleted', delete_billing_draft(:'q2');
\echo expect error: deleting a client who has invoices
delete from clients where id = :'pat';

-- Owner controls: starting number, permissions, and the whole feature
select update_company_settings(:'co', '{"billing":{"invoice_start":1200}}');
select save_billing_doc(:'co', null, null, :'inv', :'lines') as i3 \gset
select 'numbering starts where the owner says', number = 1200 as ok from billing_docs where id = :'i3';
update company_roles set permissions = '{"view_billing":true,"manage_billing":false}' where company_id = :'co' and base = 'secretary' and builtin;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b7';
select 'secretary can still look', count(*) > 0 as ok from billing_docs;
\echo expect error: secretary without manage_billing
select send_billing_doc(:'i3');
set request.jwt.claim.sub = :'a7';
select update_company_settings(:'co', '{"features":{"billing":false}}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d7';
select 'feature off hides it from clients', count(*) = 0 as ok from billing_docs;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b7';
select 'and from staff', count(*) = 0 as ok from billing_docs;

set role anon;
\echo expect error: signed-out visitors
select respond_to_quote(:'q1', 2, true);
reset role;
\pset tuples_only off
\pset format aligned
