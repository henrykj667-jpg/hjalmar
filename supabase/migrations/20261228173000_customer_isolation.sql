-- Additive, service-only customer boundary; preserves old app sessions and booking IDs.
-- Existing company names and active PIN hashes are deliberately retained for compatibility.
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 150),
  login_name text not null check (length(btrim(login_name)) between 1 and 150),
  login_key text generated always as (lower(btrim(login_name))) stored,
  landlord_pin_hash text not null,
  created_at timestamptz not null default now()
);
create unique index organizations_login_unique on public.organizations(login_key);
alter table public.organizations enable row level security;
revoke all on public.organizations from public, anon, authenticated;
grant select,insert,update,delete on public.organizations to service_role;

-- Abort instead of silently merging ambiguous legacy identities.
do $$ begin
  if exists (select 1 from public.houses where nullif(btrim(company_name),'') is null or landlord_pin_hash is null)
     or exists (select 1 from public.houses group by lower(btrim(company_name)) having count(distinct company_name)>1)
     or exists (select 1 from public.houses group by lower(btrim(city)),lower(btrim(address)) having count(*)>1)
  then raise exception 'Ambiguous legacy customer identity; migration aborted'; end if;
end $$;
insert into public.organizations(name,login_name,landlord_pin_hash)
select distinct on (company_name) company_name,company_name,landlord_pin_hash
from public.houses order by company_name,address,id;
alter table public.houses add column organization_id uuid references public.organizations(id);
update public.houses h set organization_id=o.id from public.organizations o where h.company_name=o.login_name;
alter table public.houses alter column organization_id set not null;
create index houses_organization_idx on public.houses(organization_id);
create unique index houses_address_unique on public.houses(lower(btrim(city)),lower(btrim(address)));

alter table public.app_sessions add column organization_id uuid references public.organizations(id);
update public.app_sessions s set organization_id=o.id from public.organizations o where s.role='landlord' and s.company_name=o.login_name;
create index app_sessions_organization_idx on public.app_sessions(organization_id);
-- Backward compatibility for existing edge version during rollout and rollback.
create function public.server_bind_legacy_session() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if new.role='landlord' and new.organization_id is null then
    select id into new.organization_id from public.organizations where login_name=new.company_name;
  end if;
  return new;
end $$;
revoke all on function public.server_bind_legacy_session() from public,anon,authenticated;
grant execute on function public.server_bind_legacy_session() to service_role;
create trigger hj_bind_legacy_session before insert on public.app_sessions for each row execute function public.server_bind_legacy_session();

alter table public.tenants add column active boolean not null default true;
create unique index tenants_active_name_unique on public.tenants(house_id,lower(btrim(name))) where active;
create table public.hjalmar_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.hjalmar_admins enable row level security;
revoke all on public.hjalmar_admins from public,anon,authenticated;
grant select on public.hjalmar_admins to service_role;

-- Count every admitted attempt before expensive verification, with serialized updates.
create function public.server_reserve_login(p_key text,p_limit integer)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare a public.login_attempts%rowtype; t timestamptz:=clock_timestamp();
begin
  if p_key !~ '^[0-9a-f]{64}$' or p_limit not between 1 and 100 then raise exception 'Invalid rate key'; end if;
  perform pg_advisory_xact_lock(hashtextextended('hj-login:'||p_key,0));
  select * into a from public.login_attempts where attempt_key=p_key for update;
  if a.locked_until>t then return false; end if;
  if not found or a.window_started_at <= t-interval '15 minutes' then
    insert into public.login_attempts(attempt_key,failed_count,window_started_at,locked_until,updated_at)
      values(p_key,1,t,null,t)
    on conflict(attempt_key) do update set failed_count=1, window_started_at=t,locked_until=null,updated_at=t;
    return true;
  end if;
  if a.failed_count>=p_limit then return false; end if;
  update public.login_attempts set failed_count=a.failed_count+1,
    locked_until=case when a.failed_count+1>=p_limit then a.window_started_at+interval '15 minutes' else null end,
    updated_at=t where attempt_key=p_key;
  return true;
end $$;

-- Existing weekly policy, but serialized per resident and each insert checked before next.
-- Local Swedish civil time, not the database server's UTC clock.
create or replace function public.server_book_series(p_tenant_id uuid,p_house_id uuid,p_dates date[],p_start time,p_end time)
returns setof public.bookings language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 h public.houses%rowtype; u public.tenants%rowtype; d date; w date; n integer;
 t timestamp:=clock_timestamp() at time zone 'Europe/Stockholm';
begin
 if p_dates is null or cardinality(p_dates) not between 1 and 4 or p_start is null or p_end is null or p_start>=p_end
   or exists(select 1 from unnest(p_dates) x where x is null)
   or (select count(distinct x) from unnest(p_dates) x)<>cardinality(p_dates)
 then raise exception 'Ogiltig bokningsserie'; end if;
 select * into u from public.tenants where id=p_tenant_id and house_id=p_house_id and active for update;
 select * into h from public.houses where id=p_house_id for share;
 if u.id is null or h.id is null then raise exception 'Obehörig'; end if;
 if not exists(select 1 from jsonb_array_elements(h.wash_slots) s where (s->>'start')::time=p_start and (s->>'end')::time=p_end)
 then raise exception 'Tvättpasset finns inte'; end if;
 for d in select x from unnest(p_dates) x order by x loop
   perform pg_advisory_xact_lock(hashtextextended(p_house_id::text||':'||d::text,0));
   if d+p_end<=t then raise exception 'Tvättpasset har redan passerat'; end if;
   w:=d-extract(isodow from d)::integer+1;
   select count(distinct date) into n from public.bookings where tenant_id=p_tenant_id and date between w and w+6 and date+end_time>t;
   if not exists(select 1 from public.bookings where tenant_id=p_tenant_id and date=d and date+end_time>t)
     and n>=greatest(coalesce(h.max_booking_days,1),1) then raise exception 'Max antal bokningsdagar per vecka är uppnått'; end if;
   select count(*) into n from public.bookings where tenant_id=p_tenant_id and date=d and date+end_time>t;
   if n>=greatest(coalesce(h.max_slots_per_day,2),1) then raise exception 'Max antal pass samma dag är uppnått'; end if;
   return query insert into public.bookings(house_id,tenant_id,name,date,start_time,end_time)
     values(p_house_id,p_tenant_id,u.name,d,p_start,p_end) returning *;
 end loop;
exception when exclusion_violation then raise exception 'Passet är redan bokat';
end $$;

create function public.server_change_tenant(p_org_id uuid,p_house_id uuid,p_tenant_id uuid,p_hash text,p_deactivate boolean)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_id uuid;
begin
 update public.tenants t set pin_hash=case when p_deactivate then t.pin_hash else p_hash end,
   active=not p_deactivate,pin=null
 where t.id=p_tenant_id and t.house_id=p_house_id and t.active
   and exists(select 1 from public.houses h where h.id=t.house_id and h.organization_id=p_org_id)
 returning t.id into v_id;
 if v_id is null then return false; end if;
 update public.app_sessions set revoked_at=now() where tenant_id=v_id and revoked_at is null;
 return true;
end $$;

create function public.server_change_landlord_pin(p_org_id uuid,p_hash text,p_session_id uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 perform 1 from public.organizations where id=p_org_id for update;
 if not found then return false; end if;
 if not exists(select 1 from public.app_sessions where id=p_session_id and organization_id=p_org_id and role='landlord' and revoked_at is null and expires_at>now()) then return false; end if;
 update public.organizations set landlord_pin_hash=p_hash where id=p_org_id;
 if not found then return false; end if;
 update public.houses set landlord_pin_hash=p_hash,landlord_pin=null where organization_id=p_org_id;
 update public.app_sessions set revoked_at=now() where organization_id=p_org_id and id<>p_session_id and revoked_at is null;
 return true;
end $$;

-- Create customer plus first property atomically, or add property to an existing customer.
-- Owner identity comes from a verified Auth access token, never from form input.
create function public.server_admin_add_house(p_admin uuid,p_org_id uuid,p_name text,p_login text,p_hash text,p_city text,p_address text)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.organizations%rowtype; v_id uuid;
begin
 if not exists(select 1 from public.hjalmar_admins where user_id=p_admin) then raise exception 'Obehörig'; end if;
 if length(btrim(coalesce(p_city,''))) not between 1 and 120 or length(btrim(coalesce(p_address,''))) not between 1 and 180 then raise exception 'Ogiltig adress'; end if;
 if p_org_id is null then
   if length(btrim(coalesce(p_name,''))) not between 1 and 150 or length(btrim(coalesce(p_login,''))) not between 1 and 150 or p_hash is null then raise exception 'Ogiltig kund'; end if;
   insert into public.organizations(name,login_name,landlord_pin_hash) values(btrim(p_name),btrim(p_login),p_hash) returning * into o;
 else
   select * into o from public.organizations where id=p_org_id for share;
   if not found then raise exception 'Kunden finns inte'; end if;
 end if;
 insert into public.houses(organization_id,company_name,city,address,landlord_pin_hash,landlord_pin)
 values(o.id,o.login_name,btrim(p_city),btrim(p_address),o.landlord_pin_hash,null) returning id into v_id;
 return v_id;
end $$;

revoke all on function public.server_reserve_login(text,integer),public.server_book_series(uuid,uuid,date[],time,time),public.server_change_tenant(uuid,uuid,uuid,text,boolean),public.server_change_landlord_pin(uuid,text,uuid),public.server_admin_add_house(uuid,uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.server_reserve_login(text,integer),public.server_book_series(uuid,uuid,date[],time,time),public.server_change_tenant(uuid,uuid,uuid,text,boolean),public.server_change_landlord_pin(uuid,text,uuid),public.server_admin_add_house(uuid,uuid,text,text,text,text,text) to service_role;

-- No client credentials can reach the new tables even if default privileges change.
alter table public.organizations force row level security;
alter table public.hjalmar_admins force row level security;

-- Session issuance checks the credential version under the same row lock as PIN rotation.
create function public.server_issue_session(p_role text,p_identity uuid,p_expected_hash text,p_token_hash text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare h text; n text;
begin
 if p_role='tenant' then
   select pin_hash into h from public.tenants where id=p_identity and active for share;
   if h is null or h is distinct from p_expected_hash then return false; end if;
   insert into public.app_sessions(role,tenant_id,token_hash,expires_at)
     values('tenant',p_identity,p_token_hash,now()+interval '12 hours');
 elsif p_role='landlord' then
   select landlord_pin_hash,login_name into h,n from public.organizations where id=p_identity for share;
   if h is null or h is distinct from p_expected_hash then return false; end if;
   insert into public.app_sessions(role,company_name,organization_id,token_hash,expires_at)
     values('landlord',n,p_identity,p_token_hash,now()+interval '12 hours');
 else return false;
 end if;
 return true;
end $$;
revoke all on function public.server_issue_session(text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.server_issue_session(text,uuid,text,text) to service_role;

-- Do not remove a pass which still has a future booking; serialize with booking inserts.
create function public.server_update_house(p_org_id uuid,p_house_id uuid,p_changes jsonb)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare h public.houses%rowtype;
begin
 select * into h from public.houses where id=p_house_id and organization_id=p_org_id for update;
 if not found then return false; end if;
 if p_changes ? 'wash_slots' and exists(
   select 1 from public.bookings b where b.house_id=h.id and b.date+b.end_time > (clock_timestamp() at time zone 'Europe/Stockholm')
   and not exists(select 1 from jsonb_array_elements(p_changes->'wash_slots') s
                  where (s->>'start')::time=b.start_time and (s->>'end')::time=b.end_time)
 ) then raise exception 'Ett ändrat tvättpass har redan en kommande bokning. Avboka eller behåll passet först.'; end if;
 update public.houses set notice=case when p_changes?'notice' then p_changes->>'notice' else h.notice end,
   max_booking_days=case when p_changes?'max_booking_days' then (p_changes->>'max_booking_days')::integer else h.max_booking_days end,
   max_slots_per_day=case when p_changes?'max_slots_per_day' then (p_changes->>'max_slots_per_day')::integer else h.max_slots_per_day end,
   wash_slots=case when p_changes?'wash_slots' then p_changes->'wash_slots' else h.wash_slots end
 where id=h.id and organization_id=p_org_id;
 return true;
end $$;
revoke all on function public.server_update_house(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.server_update_house(uuid,uuid,jsonb) to service_role;
