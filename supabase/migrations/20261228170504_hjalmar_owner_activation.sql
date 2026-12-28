-- A verified Auth email alone does not grant access. A single pre-approved
-- invitation may be consumed once by the verified user's stable Auth UUID.
create table public.hjalmar_owner_invites (
  email_key text primary key check(email_key=lower(btrim(email_key))),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  accepted_user_id uuid references auth.users(id),
  accepted_at timestamptz,
  check((accepted_user_id is null)=(accepted_at is null))
);
alter table public.hjalmar_owner_invites enable row level security;
alter table public.hjalmar_owner_invites force row level security;
revoke all on public.hjalmar_owner_invites from public,anon,authenticated;
grant select,update on public.hjalmar_owner_invites to service_role;
grant insert on public.hjalmar_admins to service_role;
create policy "deny direct client access" on public.hjalmar_owner_invites for all to anon,authenticated using(false) with check(false);
create function public.server_claim_owner_invite(p_user uuid,p_verified_email text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare v public.hjalmar_owner_invites%rowtype;
begin
 if exists(select 1 from public.hjalmar_admins where user_id=p_user) then return true;end if;
 select * into v from public.hjalmar_owner_invites
 where email_key=lower(btrim(p_verified_email)) and accepted_at is null and expires_at>now() for update;
 if not found then return false;end if;
 insert into public.hjalmar_admins(user_id) values(p_user) on conflict do nothing;
 update public.hjalmar_owner_invites set accepted_user_id=p_user,accepted_at=now() where email_key=v.email_key;
 return true;
end $$;
revoke all on function public.server_claim_owner_invite(uuid,text) from public,anon,authenticated;
grant execute on function public.server_claim_owner_invite(uuid,text) to service_role;
