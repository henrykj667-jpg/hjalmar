-- No real customer or booking is mutated. Uses a verified owner's ID solely
-- as authorization evidence, and rolls all synthetic fixture rows back.
do $$
declare
 a uuid; o uuid; h uuid; h2 uuid; u uuid; tag text:='fixture-'||gen_random_uuid();
 pin_hash text; new_hash text; k1 text; k2 text; k3 text; d date:=(date_trunc('week',now() at time zone 'Europe/Stockholm')+interval '14 days')::date;
begin
 select x.user_id into a from public.hjalmar_admins x join auth.users au on au.id=x.user_id where au.email_confirmed_at is not null limit 1;
 if a is null then raise exception 'Activate a verified owner before running owner lifecycle test'; end if;
 begin
   pin_hash:=public.server_hash_pin('12345678');
   new_hash:=public.server_hash_pin('87654321');
   k1:=encode(extensions.digest(gen_random_uuid()::text,'sha256'),'hex');
   k2:=encode(extensions.digest(gen_random_uuid()::text,'sha256'),'hex');
   k3:=encode(extensions.digest(gen_random_uuid()::text,'sha256'),'hex');
   h:=public.server_admin_add_house(a,null,tag,tag,pin_hash,tag,'First');
   select organization_id into o from public.houses where id=h;
   if o is null then raise exception 'Onboarding failed';end if;
   perform public.server_admin_save_customer(a,o,tag,null,null,2,'{}'::jsonb);
   h2:=public.server_admin_add_house(a,o,null,null,null,tag,'Second');
   if h2=h or not exists(select 1 from public.houses where id=h2 and organization_id=o) then raise exception 'Additional property failed';end if;
   insert into public.tenants(house_id,name,pin_hash) values(h,'Fixture resident',pin_hash) returning id into u;
   if not public.server_issue_session('tenant',u,pin_hash,k1) then raise exception 'Resident session failed';end if;
   if not public.server_issue_session('landlord',o,pin_hash,k2) then raise exception 'Landlord session failed';end if;
   perform public.server_book_series(u,h,array[d],time '07:00',time '14:00');
   if not public.server_admin_set_customer_active(a,o,false) then raise exception 'Pause failed';end if;
   if exists(select 1 from public.app_sessions where token_hash in (k1,k2) and revoked_at is null) then raise exception 'Pause left active synthetic sessions';end if;
   if public.server_issue_session('tenant',u,pin_hash,k3) then raise exception 'Paused resident admitted';end if;
   if public.server_issue_session('landlord',o,pin_hash,k3) then raise exception 'Paused landlord admitted';end if;
   if not public.server_admin_reset_customer_pin(a,o,new_hash) then raise exception 'Recovery failed';end if;
   if not public.server_admin_set_customer_active(a,o,true) then raise exception 'Reactivation failed';end if;
   if public.server_issue_session('landlord',o,pin_hash,k3) then raise exception 'Old PIN admitted';end if;
   if not public.server_issue_session('landlord',o,new_hash,k3) then raise exception 'New PIN rejected';end if;
   if (select count(*) from public.bookings where house_id=h)<>1 then raise exception 'Booking lost during lifecycle';end if;
   if (select count(*) from public.houses where organization_id=o and landlord_pin_hash=new_hash)<>2 then raise exception 'PIN not synced to both properties';end if;
   raise exception 'HJALMAR_OWNER_TESTS_PASSED' using errcode='HJ999';
 exception when sqlstate 'HJ999' then
   if sqlerrm<>'HJALMAR_OWNER_TESTS_PASSED' then raise;end if;
 end;
end $$;
select 'PASS: owner onboarding, additional property, login, pause/revocation, reset, reactivate, booking history' as test_result;
