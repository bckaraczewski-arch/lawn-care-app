-- Before/after photos for jobs, stored in Supabase Storage under <company_id>/<job_id>/<file>.

create table public.job_photos (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null,
  job_id      uuid not null,
  path        text not null unique,
  kind        text not null default 'after' check (kind in ('before', 'after', 'issue')),
  created_by  uuid not null default auth.uid() references auth.users(id),
  taken_at    timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  foreign key (company_id, job_id) references public.jobs(company_id, id) on delete cascade,
  check (path like company_id::text || '/' || job_id::text || '/%')
);
create index job_photos_job_idx on public.job_photos(job_id);

-- True when the caller is the crew member assigned to the job (or an owner of its company).
create or replace function public.can_work_job(jid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from jobs j
    where j.id = jid
      and (public.is_owner(j.company_id) or (j.crew_user_id = auth.uid() and public.is_member(j.company_id)))
  );
$$;

alter table public.job_photos enable row level security;
create policy job_photos_select on public.job_photos for select using (public.can_work_job(job_id));
create policy job_photos_insert on public.job_photos for insert
  with check (public.can_work_job(job_id) and created_by = auth.uid());
create policy job_photos_delete on public.job_photos for delete
  using (public.is_owner(company_id) or created_by = auth.uid());

-- Storage bucket (private) and access rules mirroring the table above.
insert into storage.buckets (id, name, public)
values ('job-photos', 'job-photos', false)
on conflict (id) do nothing;

create policy "job photos read" on storage.objects for select
  using (bucket_id = 'job-photos'
         and public.can_work_job(((storage.foldername(name))[2])::uuid)
         and public.is_member(((storage.foldername(name))[1])::uuid));
create policy "job photos upload" on storage.objects for insert
  with check (bucket_id = 'job-photos'
              and public.can_work_job(((storage.foldername(name))[2])::uuid)
              and exists (select 1 from public.jobs j
                          where j.id = ((storage.foldername(name))[2])::uuid
                            and j.company_id = ((storage.foldername(name))[1])::uuid));
create policy "job photos delete" on storage.objects for delete
  using (bucket_id = 'job-photos' and public.is_owner(((storage.foldername(name))[1])::uuid));
