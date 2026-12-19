-- Reply-to address for each company's client emails (clients reply straight to the business).
alter table public.companies add column if not exists reply_to_email text;

-- Lets the app show whether automatic email is configured, without exposing secrets.
-- The scheduler itself is set up by running supabase/setup-email-scheduler.sql once
-- (it needs your project URL and CRON_SECRET, which don't belong in the repo).
