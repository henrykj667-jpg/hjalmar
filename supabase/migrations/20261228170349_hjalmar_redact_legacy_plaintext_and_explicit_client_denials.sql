-- Historical backups retain every row and all non-credential fields.
-- Old plaintext PIN copies are unnecessary after the verified hash migration.
do $$ begin
  if exists(select 1 from public.houses where landlord_pin is not null or landlord_pin_hash is null)
     or exists(select 1 from public.tenants where pin is not null or pin_hash is null)
     or exists(select 1 from public.organizations where landlord_pin_hash is null)
  then raise exception 'Active credentials have not been safely migrated'; end if;
end $$;
update private.houses_backup_20261201 set landlord_pin=null where landlord_pin is not null;
update private.tenants_backup_20261201 set pin=null where pin is not null;
create policy "deny direct client access" on public.organizations for all to anon,authenticated using(false) with check(false);
create policy "deny direct client access" on public.hjalmar_admins for all to anon,authenticated using(false) with check(false);
