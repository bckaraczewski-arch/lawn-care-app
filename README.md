# Lawn Care App (working name)

A multi-company job management app for lawn care businesses: owners create and schedule jobs, crews complete them from their phones (even offline), and clients get automatic updates.

It is an installable PWA built with React, Vite and TypeScript, with Supabase (Postgres) for logins, data and photos.

## How company data stays separate

All companies share one database. Every business table carries a `company_id`, and Postgres row-level security refuses any read or write outside the companies the signed-in user belongs to. Companies and memberships are only created through the `create_company` and `accept_invite` functions, so nobody can add themselves to another company. See `supabase/migrations/` and the isolation test in `supabase/tests/`.

## What owners can customize

Owners shape their own company under **Settings**: business details, services, teams, roles and permissions (including roles they make up), app name, logo and color, which features are on, home screen sections, menu and status wording, custom fields on clients, properties and jobs, repeat schedules, skip reasons, reminder timing, templates and saved replies, and what quotes and invoices start with.

Permissions live in `company_roles` and are enforced by `has_perm()` in the database policies; `src/lib/permissions.ts` mirrors the same names and defaults for the screens. Two are screen-only: "See prices and earnings" and "Open the team page". Look-and-feel choices live in `companies.settings`.

## Quotes and invoices

Staff with permission write quotes and invoices under **Billing**. Sending one shows it in the client's portal, where the client approves or declines quotes. Invoices can be filled from finished visits (each visit is billed once) or from an approved quote, and payments are recorded by hand.

All changes go through functions in `0009_quotes_invoices.sql`; the tables themselves are read-only to the app, and totals are worked out in the database. Unlike "See prices and earnings", the billing permissions are enforced by the database.

## Set up

1. Create a free project at [supabase.com](https://supabase.com).
2. In the Supabase dashboard, open **SQL Editor** and run each file in `supabase/migrations/` in order.
3. Copy `.env.example` to `.env.local` and paste your project URL and anon key from **Project Settings > API**.
4. Install and run:

   ```bash
   npm install
   npm run dev
   ```

5. Open the app, choose **Create a company account**, then invite crew from the **Team** tab. Invite links can be texted to crew members.

Supabase asks new users to confirm their email by default. The app handles that: the company is created the first time the owner signs in after confirming.

## Live site

Every push to `main` builds and deploys two copies to GitHub Pages:

- **Demo, no login:** https://bckaraczewski-arch.github.io/lawn-care-app/
- **Real app, with login:** https://bckaraczewski-arch.github.io/lawn-care-app/app/

They share one database, and keep separate logins and saved work on a device. The demo accounts can only reach the demo company.

(Settings > Pages > Source must be "GitHub Actions"). The Supabase URL and publishable key in the workflow are public values.

## Before a real business signs up

Do these in order. Supabase's built-in email only reaches your own project team, so turning on Confirm email before step 2 locks new people out.

1. Create a [Resend](https://resend.com) account and verify a sending domain you own.
2. In Supabase, turn on custom SMTP under Authentication with Resend's SMTP details.
3. In Supabase under Authentication > URL Configuration, set the Site URL to the real app's address and add `https://bckaraczewski-arch.github.io/lawn-care-app/app/**` to the redirect URLs.
4. Turn on **Confirm email**. The smoke test and `seed-demo.mjs` need it off when they create accounts; existing demo logins keep working.

## Stops map

The owner and secretary home screen shows today's stops on a map, tilted in 3D or flat. Each person's choice is kept on their device (`src/lib/mapView.ts`), and can be changed on the map or under **Settings > Stops map**. Lines join each crew's stops in route order; they are straight lines, not driving directions.

- **Map:** [OpenFreeMap](https://openfreemap.org), free with no account and no uptime promise, drawn with MapLibre. It loads only when the map is shown and is left out of the offline copy.
- **Addresses:** the first time an address has a visit on the map, the browser looks it up with the free [US Census geocoder](https://geocoding.geo.census.gov/geocoder/) (US only; the street address is sent, never the client's name) and saves the spot on the property (`0011_map_locations.sql`). Spots it can't find, or gets a little wrong, are placed by hand from the map.

## Crew updates and weak signal

A crew member's changes are saved on the phone first (`src/lib/offline.ts`) and are only cleared once the server has them. If the server refuses one, the route shows it with the reason, a retry and a remove button. Notes from two people on the same visit are combined.

## Automatic client emails

1. Create a [Resend](https://resend.com) account and verify a sending domain you own.
2. Deploy `supabase/functions/send-messages` (dashboard: Edge Functions > Deploy a new function > Via Editor, name it `send-messages`, paste `index.ts`, and turn off "Verify JWT").
3. Add Edge Function secrets: `RESEND_API_KEY`, `EMAIL_FROM` (for example `Updates <updates@yourdomain.com>`), and `CRON_SECRET` (any long random string).
4. Fill in and run `supabase/setup-email-scheduler.sql` in the SQL Editor. It calls the function every 5 minutes.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server |
| `npm run build` | Type check and production build (includes the service worker) |
| `npm run lint` | Lint |
| `node --env-file=.env.local scripts/smoke-test.mjs` | End-to-end check against your real Supabase project (needs Confirm email off; creates test companies) |
| `scripts/test-db.sh` | Applies migrations to a throwaway Postgres and runs the database tests (company isolation, crew limits, recurring jobs, roles, customization, billing, stop order, map locations) |

## Roadmap

1. Company signup, login, crew invites (done)
2. Clients, properties, jobs, recurring schedule, weekly calendar, crew "today" list (done)
3. Offline sync and photos for the crew view
4. Client messages: automatic reminder and job-complete emails, one-tap texts from the user's phone, message history (done)
6. Paid automatic texts (Twilio) as an upgrade
5. Basic reports
7. Quotes, invoices and recorded payments (done)
8. Online card payment (needs Stripe)
