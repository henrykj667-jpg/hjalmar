-- Additive, preserving every existing customer, property and booking.
alter table public.organizations
 add column property_limit integer not null default 1 check(property_limit between 1 and 1000),
 add column registration_number text,
 add column contact_name text,
 add column contact_email text,
 add column contact_phone text,
 add column billing_address text,
 add column billing_postcode text,
 add column billing_city text;
alter table public.houses add column postcode text check(postcode is null or postcode ~ '^[0-9]{5}$');
-- Existing customers keep all properties; no automatic expansion of their entitlement.
update public.organizations o set property_limit=greatest(1,(select count(*)::int from public.houses h where h.organization_id=o.id));

-- Lock the customer row before every insert. This serializes quota reservations,
-- customer pausing, PIN rotation and owner limit changes across all insert paths.
create function public.server_enforce_property_limit() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.organizations%rowtype;
begin
 select * into o from public.organizations where id=new.organization_id for update;
 if not found or not o.active then raise exception 'Kundens tjänst är pausad eller saknas'; end if;
 if (select count(*) from public.houses where organization_id=o.id)>=o.property_limit then
   raise exception 'Fastighetsgränsen är uppnådd. Kontakta systemägaren.';
 end if;
 return new;
end $$;
create trigger hjalmar_property_limit before insert on public.houses for each row execute function public.server_enforce_property_limit();

-- Owner can register a customer before any property exists.
-- Profile keys are explicit and contain no credentials.
create function public.server_admin_save_customer(p_admin uuid,p_org_id uuid,p_name text,p_login text,p_hash text,p_limit integer,p_profile jsonb)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.organizations%rowtype;
begin
 if not exists(select 1 from public.hjalmar_admins where user_id=p_admin) then raise exception 'Obehörig'; end if;
 if p_limit is null or p_limit not between 1 and 1000 or length(btrim(coalesce(p_name,''))) not between 1 and 150 then raise exception 'Ogiltiga kunduppgifter'; end if;
 if jsonb_typeof(p_profile) is distinct from 'object' then raise exception 'Ogiltiga kunduppgifter'; end if;
 if p_org_id is null then
   if length(btrim(coalesce(p_login,''))) not between 1 and 150 or p_hash is null then raise exception 'Ogiltig inloggning'; end if;
   insert into public.organizations(name,login_name,landlord_pin_hash,property_limit)
   values(btrim(p_name),btrim(p_login),p_hash,p_limit) returning * into o;
 else
   select * into o from public.organizations where id=p_org_id for update;
   if not found then raise exception 'Kunden finns inte'; end if;
   if (select count(*) from public.houses where organization_id=o.id)>p_limit then
     raise exception 'Gränsen får inte understiga antalet registrerade fastigheter.';
   end if;
 end if;
 update public.organizations set name=btrim(p_name),property_limit=p_limit,
   registration_number=nullif(left(btrim(p_profile->>'registration_number'),40),''),
   contact_name=nullif(left(btrim(p_profile->>'contact_name'),150),''),
   contact_email=nullif(left(btrim(p_profile->>'contact_email'),254),''),
   contact_phone=nullif(left(btrim(p_profile->>'contact_phone'),50),''),
   billing_address=nullif(left(btrim(p_profile->>'billing_address'),180),''),
   billing_postcode=nullif(left(btrim(p_profile->>'billing_postcode'),16),''),
   billing_city=nullif(left(btrim(p_profile->>'billing_city'),120),'')
 where id=o.id;
 return o.id;
end $$;

-- Existing owner RPC still works for old clients but shares the same quota trigger.
-- Lock the row exclusively (not share) before insert to avoid lock-upgrade deadlocks.
create or replace function public.server_admin_add_house(p_admin uuid,p_org_id uuid,p_name text,p_login text,p_hash text,p_city text,p_address text)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.organizations%rowtype; v_id uuid;
begin
 if not exists(select 1 from public.hjalmar_admins where user_id=p_admin) then raise exception 'Obehörig'; end if;
 if length(btrim(coalesce(p_city,''))) not between 1 and 120 or length(btrim(coalesce(p_address,''))) not between 1 and 180 then raise exception 'Ogiltig adress'; end if;
 if p_org_id is null then
   if length(btrim(coalesce(p_name,''))) not between 1 and 150 or length(btrim(coalesce(p_login,''))) not between 1 and 150 or p_hash is null then raise exception 'Ogiltig kund'; end if;
   insert into public.organizations(name,login_name,landlord_pin_hash) values(btrim(p_name),btrim(p_login),p_hash) returning * into o;
 else
   select * into o from public.organizations where id=p_org_id for update;
   if not found then raise exception 'Kunden finns inte'; end if;
 end if;
 insert into public.houses(organization_id,company_name,city,address,landlord_pin_hash,landlord_pin)
 values(o.id,o.login_name,btrim(p_city),btrim(p_address),o.landlord_pin_hash,null) returning id into v_id;
 return v_id;
end $$;

create function public.server_admin_add_property(p_admin uuid,p_org_id uuid,p_city text,p_address text,p_postcode text)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_id uuid;
begin
 if p_org_id is null or p_postcode is null or p_postcode !~ '^[0-9]{5}$' then raise exception 'Ogiltigt postnummer eller kund';end if;
 v_id:=public.server_admin_add_house(p_admin,p_org_id,null,null,null,p_city,p_address);
 update public.houses set postcode=p_postcode where id=v_id and organization_id=p_org_id;
 return v_id;
end $$;

-- The Edge Function supplies the authenticated organization and session, never
-- the customer's client payload. Recheck role, expiry, revocation and active
-- customer under lock before inserting. No existing property is ever reassigned.
create function public.server_landlord_add_property(p_org_id uuid,p_session_id uuid,p_city text,p_address text,p_postcode text)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.organizations%rowtype; v_id uuid;
begin
 if length(btrim(coalesce(p_city,''))) not between 1 and 120 or length(btrim(coalesce(p_address,''))) not between 1 and 180 or p_postcode is null or p_postcode !~ '^[0-9]{5}$' then raise exception 'Ogiltig fastighetsadress'; end if;
 select * into o from public.organizations where id=p_org_id for update;
 if not found or not o.active then raise exception 'Kundens tjänst är pausad eller saknas'; end if;
 perform 1 from public.app_sessions where id=p_session_id and organization_id=o.id and role='landlord' and revoked_at is null and expires_at>clock_timestamp() for update;
 if not found then raise exception 'Sessionen har gått ut'; end if;
 insert into public.houses(organization_id,company_name,city,address,postcode,landlord_pin_hash,landlord_pin)
 values(o.id,o.login_name,btrim(p_city),btrim(p_address),p_postcode,o.landlord_pin_hash,null) returning id into v_id;
 return v_id;
end $$;

revoke all on function public.server_enforce_property_limit(), public.server_admin_save_customer(uuid,uuid,text,text,text,integer,jsonb), public.server_admin_add_property(uuid,uuid,text,text,text), public.server_landlord_add_property(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.server_enforce_property_limit(), public.server_admin_save_customer(uuid,uuid,text,text,text,integer,jsonb), public.server_admin_add_property(uuid,uuid,text,text,text), public.server_landlord_add_property(uuid,uuid,text,text,text) to service_role;
