-- Newer Supabase projects don't grant table access to the API roles automatically.
-- Signed-in users get table privileges (row-level security still decides which rows);
-- signed-out visitors get none.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on all tables in schema public from anon;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public revoke all on tables from anon;
grant execute on function public.generate_jobs(uuid, date) to authenticated;
grant execute on function public.plan_date(date, public.frequency, int) to authenticated;
