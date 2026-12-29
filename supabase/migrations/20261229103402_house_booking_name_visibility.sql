-- Private by default: only the authenticated property context decides visibility.
alter table public.houses add column show_booking_names boolean not null default false;

create or replace function public.server_update_house(p_org_id uuid, p_house_id uuid, p_changes jsonb)
returns boolean
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare h public.houses%rowtype;
begin
 select * into h from public.houses where id=p_house_id and organization_id=p_org_id for update;
 if not found then return false; end if;
 if p_changes ? 'show_booking_names' and jsonb_typeof(p_changes->'show_booking_names') is distinct from 'boolean' then
   raise exception 'Ogiltig namnvisning';
 end if;
 if p_changes ? 'wash_slots' and exists(
   select 1 from public.bookings b where b.house_id=h.id and b.date+b.end_time > (clock_timestamp() at time zone 'Europe/Stockholm')
   and not exists(select 1 from jsonb_array_elements(p_changes->'wash_slots') s
                  where (s->>'start')::time=b.start_time and (s->>'end')::time=b.end_time)
 ) then raise exception 'Ett ändrat tvättpass har redan en kommande bokning. Avboka eller behåll passet först.'; end if;
 update public.houses set notice=case when p_changes?'notice' then p_changes->>'notice' else h.notice end,
   max_booking_days=case when p_changes?'max_booking_days' then (p_changes->>'max_booking_days')::integer else h.max_booking_days end,
   max_slots_per_day=case when p_changes?'max_slots_per_day' then (p_changes->>'max_slots_per_day')::integer else h.max_slots_per_day end,
   wash_slots=case when p_changes?'wash_slots' then p_changes->'wash_slots' else h.wash_slots end,
   show_booking_names=case when p_changes?'show_booking_names' then (p_changes->>'show_booking_names')::boolean else h.show_booking_names end
 where id=h.id and organization_id=p_org_id;
 return true;
end
$function$;

revoke all on function public.server_update_house(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.server_update_house(uuid,uuid,jsonb) to service_role;
