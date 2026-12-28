-- Non-destructive customer lifecycle, controlled by the verified owner only.
alter table public.organizations add column active boolean not null default true;

create function public.server_admin_set_customer_active(p_admin uuid,p_org_id uuid,p_active boolean)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from public.hjalmar_admins where user_id=p_admin) then raise exception 'Obehörig';end if;
 update public.organizations set active=p_active where id=p_org_id;
 if not found then return false;end if;
 if not p_active then
   update public.app_sessions s set revoked_at=now() where s.revoked_at is null and
     (s.organization_id=p_org_id or exists(select 1 from public.tenants t join public.houses h on h.id=t.house_id where t.id=s.tenant_id and h.organization_id=p_org_id));
 end if;
 return true;
end $$;

create function public.server_admin_reset_customer_pin(p_admin uuid,p_org_id uuid,p_hash text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from public.hjalmar_admins where user_id=p_admin) then raise exception 'Obehörig';end if;
 if p_hash is null then raise exception 'Ogiltig PIN';end if;
 update public.organizations set landlord_pin_hash=p_hash where id=p_org_id;
 if not found then return false;end if;
 update public.houses set landlord_pin_hash=p_hash,landlord_pin=null where organization_id=p_org_id;
 update public.app_sessions set revoked_at=now() where organization_id=p_org_id and role='landlord' and revoked_at is null;
 return true;
end $$;

-- Session issuance is bound to the active customer and the exact credential version.
create or replace function public.server_issue_session(p_role text,p_identity uuid,p_expected_hash text,p_token_hash text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare h text; n text; o_id uuid;
begin
 if p_role='tenant' then
   select hs.organization_id into o_id from public.tenants t join public.houses hs on hs.id=t.house_id where t.id=p_identity and t.active;
   if o_id is null then return false;end if;
   perform 1 from public.organizations where id=o_id and active for share;
   if not found then return false;end if;
   select t.pin_hash into h from public.tenants t join public.houses hs on hs.id=t.house_id
      where t.id=p_identity and t.active and hs.organization_id=o_id for share of t;
   if h is null or h is distinct from p_expected_hash then return false;end if;
   insert into public.app_sessions(role,tenant_id,token_hash,expires_at)
     values('tenant',p_identity,p_token_hash,now()+interval '12 hours');
 elsif p_role='landlord' then
   select landlord_pin_hash,login_name into h,n from public.organizations where id=p_identity and active for share;
   if h is null or h is distinct from p_expected_hash then return false;end if;
   insert into public.app_sessions(role,company_name,organization_id,token_hash,expires_at)
     values('landlord',n,p_identity,p_token_hash,now()+interval '12 hours');
 else return false;
 end if;
 return true;
end $$;
revoke all on function public.server_admin_set_customer_active(uuid,uuid,boolean),public.server_admin_reset_customer_pin(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.server_admin_set_customer_active(uuid,uuid,boolean),public.server_admin_reset_customer_pin(uuid,uuid,text) to service_role;
