do $$
declare t text;
begin
  foreach t in array array['houses','tenants','bookings','slots'] loop
    execute format('drop policy if exists "deny direct client access" on public.%I', t);
    execute format('create policy "deny direct client access" on public.%I for all to anon, authenticated using (false) with check (false)', t);
  end loop;
end $$;

alter extension btree_gist set schema extensions;
create index if not exists app_sessions_tenant_id_idx on public.app_sessions(tenant_id);
