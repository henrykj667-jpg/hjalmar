create extension if not exists pgcrypto;
create extension if not exists btree_gist;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Point-in-time safety copy before credentials are transformed.
create table if not exists private.houses_backup_20261201 as table public.houses;
create table if not exists private.tenants_backup_20261201 as table public.tenants;
create table if not exists private.bookings_backup_20261201 as table public.bookings;
create table if not exists private.slots_backup_20261201 as table public.slots;

alter table public.tenants add column if not exists pin_hash text;
alter table public.houses add column if not exists landlord_pin_hash text;

update public.tenants
set pin_hash = crypt(pin, gen_salt('bf', 12))
where pin is not null and pin_hash is null;

update public.houses
set landlord_pin_hash = crypt(landlord_pin, gen_salt('bf', 12))
where landlord_pin is not null and landlord_pin_hash is null;

alter table public.tenants alter column pin drop not null;
alter table public.houses alter column landlord_pin drop not null;
update public.tenants set pin = null where pin_hash is not null;
update public.houses set landlord_pin = null where landlord_pin_hash is not null;

create table if not exists public.app_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  role text not null check (role in ('tenant', 'landlord')),
  tenant_id uuid references public.tenants(id) on delete cascade,
  company_name text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint app_sessions_identity check (
    (role = 'tenant' and tenant_id is not null and company_name is null) or
    (role = 'landlord' and tenant_id is null and company_name is not null)
  )
);

create table if not exists public.login_attempts (
  attempt_key text primary key,
  failed_count integer not null default 0,
  window_started_at timestamptz not null default now(),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.app_sessions enable row level security;
alter table public.login_attempts enable row level security;
create policy "deny client session access" on public.app_sessions for all to anon, authenticated using (false) with check (false);
create policy "deny client attempt access" on public.login_attempts for all to anon, authenticated using (false) with check (false);

revoke all on public.app_sessions, public.login_attempts from anon, authenticated;
revoke all on public.houses, public.tenants, public.bookings, public.slots from anon, authenticated;

create index if not exists bookings_house_date_idx on public.bookings(house_id, date);
create index if not exists bookings_tenant_id_idx on public.bookings(tenant_id);
create index if not exists tenants_house_id_idx on public.tenants(house_id);
create index if not exists slots_house_id_idx on public.slots(house_id);
create index if not exists app_sessions_expires_idx on public.app_sessions(expires_at) where revoked_at is null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'bookings_no_overlap') then
    alter table public.bookings add constraint bookings_no_overlap exclude using gist (
      house_id with =,
      date with =,
      int4range(extract(epoch from start_time)::integer, extract(epoch from end_time)::integer, '[)') with &&
    );
  end if;
end $$;

create or replace function public.server_book_series(
  p_tenant_id uuid, p_house_id uuid, p_dates date[], p_start time, p_end time
) returns setof public.bookings
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_house public.houses%rowtype;
  v_tenant public.tenants%rowtype;
  v_date date;
  v_week_start date;
  v_days integer;
  v_slots integer;
begin
  if cardinality(p_dates) < 1 or cardinality(p_dates) > 4 or p_start >= p_end then
    raise exception 'Ogiltig bokningsserie';
  end if;
  select * into v_house from public.houses where id = p_house_id;
  select * into v_tenant from public.tenants where id = p_tenant_id and house_id = p_house_id;
  if v_house.id is null or v_tenant.id is null then raise exception 'Obehörig'; end if;
  if not exists (
    select 1 from jsonb_array_elements(v_house.wash_slots) s
    where (s->>'start')::time = p_start and (s->>'end')::time = p_end
  ) then raise exception 'Tvättpasset finns inte'; end if;

  foreach v_date in array p_dates loop
    perform pg_advisory_xact_lock(hashtextextended(p_house_id::text || ':' || v_date::text, 0));
    if v_date + p_end <= localtimestamp then raise exception 'Tvättpasset har redan passerat'; end if;
    v_week_start := v_date - extract(isodow from v_date)::integer + 1;
    select count(distinct date) into v_days from public.bookings
      where tenant_id = p_tenant_id and date between v_week_start and v_week_start + 6
        and date + end_time > localtimestamp;
    if not exists (select 1 from public.bookings where tenant_id=p_tenant_id and date=v_date and date+end_time>localtimestamp)
       and v_days >= greatest(coalesce(v_house.max_booking_days,1),1) then
      raise exception 'Max antal bokningsdagar per vecka är uppnått';
    end if;
    select count(*) into v_slots from public.bookings
      where tenant_id=p_tenant_id and date=v_date and date+end_time>localtimestamp;
    if v_slots >= greatest(coalesce(v_house.max_slots_per_day,2),1) then
      raise exception 'Max antal pass samma dag är uppnått';
    end if;
  end loop;

  return query insert into public.bookings(house_id, tenant_id, name, date, start_time, end_time)
    select p_house_id, p_tenant_id, v_tenant.name, d, p_start, p_end from unnest(p_dates) d
    returning *;
exception when exclusion_violation then
  raise exception 'Passet är redan bokat';
end $$;

revoke all on function public.server_book_series(uuid,uuid,date[],time,time) from public, anon, authenticated;
grant execute on function public.server_book_series(uuid,uuid,date[],time,time) to service_role;

create or replace function public.server_verify_pin(p_pin text, p_hash text)
returns boolean language sql security invoker immutable set search_path = public, pg_temp as $$
  select p_hash is not null and extensions.crypt(p_pin, p_hash) = p_hash
$$;
create or replace function public.server_hash_pin(p_pin text)
returns text language sql security invoker volatile set search_path = public, pg_temp as $$
  select extensions.crypt(p_pin, extensions.gen_salt('bf', 12))
$$;
revoke all on function public.server_verify_pin(text,text), public.server_hash_pin(text) from public, anon, authenticated;
grant execute on function public.server_verify_pin(text,text), public.server_hash_pin(text) to service_role;

