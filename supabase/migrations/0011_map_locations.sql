-- Where each property is on the map, for the stops map on the office home screen.
-- geo_checked_at is set once an address has been looked up, found or not, so it is only looked up once.
-- Access is unchanged: whoever may see a property sees its location, and whoever may edit it can move it.

alter table public.properties
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists geo_checked_at timestamptz;

alter table public.properties drop constraint if exists properties_location_check;
alter table public.properties add constraint properties_location_check
  check ((lat is null) = (lng is null) and lat between -90 and 90 and lng between -180 and 180);

-- A new address makes the old spot wrong, so it is cleared and looked up again.
create or replace function public.clear_old_location()
returns trigger language plpgsql set search_path = public as $$
begin
  if (new.address, new.city, new.state, new.zip) is distinct from (old.address, old.city, old.state, old.zip)
     and new.lat is not distinct from old.lat and new.lng is not distinct from old.lng then
    new.lat := null;
    new.lng := null;
    new.geo_checked_at := null;
  end if;
  return new;
end $$;
drop trigger if exists properties_clear_location on public.properties;
create trigger properties_clear_location before update on public.properties
  for each row execute function public.clear_old_location();
