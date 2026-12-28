-- Execute in a transaction; fixtures roll back inside the DO subtransaction.
do $$
declare
 o1 uuid; o2 uuid; h1 uuid; h2 uuid; u1 uuid; u2 uuid;
 old_hash text; fixture_hash text; t1 text:=encode(extensions.digest(gen_random_uuid()::text,'sha256'),'hex'); t2 text:=encode(extensions.digest(gen_random_uuid()::text,'sha256'),'hex');
 d date:=(date_trunc('week',now() at time zone 'Europe/Stockholm')+interval '14 days')::date;
 k text:=encode(extensions.digest(gen_random_uuid()::text,'sha256'),'hex');
 n int;
begin
 begin
   fixture_hash:=public.server_hash_pin('12345678');
   old_hash:=fixture_hash;
   insert into public.organizations(name,login_name,landlord_pin_hash) values('Fixture A','fixture-a-'||gen_random_uuid(),fixture_hash) returning id into o1;
   insert into public.organizations(name,login_name,landlord_pin_hash) values('Fixture B','fixture-b-'||gen_random_uuid(),fixture_hash) returning id into o2;
   insert into public.houses(organization_id,company_name,city,address,landlord_pin_hash,max_booking_days,max_slots_per_day)
     values(o1,'Fixture A','Fixture','A-'||gen_random_uuid(),fixture_hash,1,1) returning id into h1;
   insert into public.houses(organization_id,company_name,city,address,landlord_pin_hash,max_booking_days,max_slots_per_day)
     values(o2,'Fixture B','Fixture','B-'||gen_random_uuid(),fixture_hash,1,1) returning id into h2;
   insert into public.tenants(house_id,name,pin_hash) values(h1,'Fixture Resident',fixture_hash) returning id into u1;
   insert into public.tenants(house_id,name,pin_hash) values(h2,'Fixture Resident',fixture_hash) returning id into u2;
   if public.server_issue_session('tenant',u1,fixture_hash,t1) is not true then raise exception 'Fixture sign-in failed'; end if;
   if public.server_issue_session('tenant',u2,fixture_hash,t2) is not true then raise exception 'Second sign-in failed'; end if;
   if public.server_change_tenant(o1,h1,u2,fixture_hash,false) is not false then raise exception 'Cross-customer PIN reset'; end if;
   if public.server_change_tenant(o1,h2,u2,null,true) is not false then raise exception 'Cross-customer deactivation'; end if;
   if not exists(select 1 from public.app_sessions where tenant_id=u2 and revoked_at is null) then raise exception 'Cross-customer session revoked'; end if;
   begin
     perform public.server_book_series(u1,h2,array[d],time '07:00',time '14:00');
     raise exception 'Unexpected cross-house booking' using errcode='HJ001';
   exception when sqlstate 'P0001' then
     if sqlerrm<>'Obehörig' then raise; end if;
   end;
   begin
     perform public.server_book_series(u1,h1,array[d,d+1],time '07:00',time '14:00');
     raise exception 'Unexpected weekly limit acceptance' using errcode='HJ001';
   exception when sqlstate 'P0001' then
     if sqlerrm<>'Max antal bokningsdagar per vecka är uppnått' then raise; end if;
   end;
   if exists(select 1 from public.bookings where tenant_id=u1) then raise exception 'Partial booking batch survived'; end if;
   select count(*) into n from public.server_book_series(u1,h1,array[d,d+7],time '07:00',time '14:00');
   if n<>2 then raise exception 'Weekly series failed'; end if;
   if public.server_update_house(o2,h1,'{"notice":"wrong customer"}') is not false then raise exception 'Wrong customer house update'; end if;
   begin
     perform public.server_update_house(o1,h1,'{"wash_slots":[{"start":"14:00","end":"21:00"}]}');
     raise exception 'Unexpected removal of booked pass' using errcode='HJ001';
   exception when sqlstate 'P0001' then
     if sqlerrm not like 'Ett ändrat tvättpass%' then raise; end if;
   end;
   begin
     perform public.server_book_series(u1,h1,array[d],time '14:00',time '21:00');
     raise exception 'Unexpected daily limit acceptance' using errcode='HJ001';
   exception when sqlstate 'P0001' then
     if sqlerrm<>'Max antal pass samma dag är uppnått' then raise; end if;
   end;
   select count(*) into n from public.server_book_series(u2,h2,array[d],time '07:00',time '14:00');
   if n<>1 then raise exception 'Independent customer booking failed'; end if;
   if public.server_reserve_login(k,2) is not true or public.server_reserve_login(k,2) is not true or public.server_reserve_login(k,2) is not false then raise exception 'Rate reservation failed'; end if;
   if public.server_change_tenant(o1,h1,u1,public.server_hash_pin('87654321'),false) is not true then raise exception 'Scoped PIN change failed'; end if;
   if exists(select 1 from public.app_sessions where tenant_id=u1 and revoked_at is null) then raise exception 'Old session active'; end if;
   if public.server_issue_session('tenant',u1,old_hash,repeat('3',64)) is not false then raise exception 'Old credential accepted'; end if;
   if public.server_change_tenant(o1,h1,u1,null,true) is not true then raise exception 'Deactivation failed'; end if;
   if (select count(*) from public.bookings where tenant_id=u1)<>2 then raise exception 'Booking history lost'; end if;
   if has_table_privilege('anon','public.organizations','SELECT') or has_table_privilege('authenticated','public.hjalmar_admins','SELECT')
     or has_function_privilege('anon','public.server_admin_add_house(uuid,uuid,text,text,text,text,text)','EXECUTE') then raise exception 'Client privilege exposure'; end if;
   begin
     perform public.server_admin_add_house(gen_random_uuid(),o1,null,null,null,'Fixture','Unauthorized');
     raise exception 'Unexpected admin admission' using errcode='HJ001';
   exception when sqlstate 'P0001' then if sqlerrm<>'Obehörig' then raise; end if; end;
   -- Deliberate rollback of all test fixture rows; every other error propagates.
   raise exception 'HJALMAR_TESTS_PASSED' using errcode='HJ999';
 exception when sqlstate 'HJ999' then
   if sqlerrm<>'HJALMAR_TESTS_PASSED' then raise; end if;
 end;
end $$;
select 'PASS: customer boundaries, session revocation, booking rules, rollback, rate limit, admin privileges' as test_result;
