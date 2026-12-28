-- All test rows exist inside a rolled-back subtransaction only.
do $$
declare
 a uuid; o1 uuid; o2 uuid; h1 uuid; h2 uuid; h3 uuid; s1 uuid; s2 uuid; st uuid; t uuid;
 tag text:='fixture-'||gen_random_uuid(); hash text;
 k1 text:=encode(extensions.digest(gen_random_uuid()::text,'sha256'),'hex');
 k2 text:=encode(extensions.digest(gen_random_uuid()::text,'sha256'),'hex');
 kt text:=encode(extensions.digest(gen_random_uuid()::text,'sha256'),'hex');
begin
 select x.user_id into a from public.hjalmar_admins x join auth.users au on au.id=x.user_id where au.email_confirmed_at is not null limit 1;
 if a is null then raise exception 'Verified owner required';end if;
 begin
  hash:=public.server_hash_pin('12345678');
  o1:=public.server_admin_save_customer(a,null,tag,tag||'-a',hash,2,'{"billing_address":"Synthetic Billing","contact_email":"qa@example.invalid"}');
  o2:=public.server_admin_save_customer(a,null,tag,tag||'-b',hash,1,'{}');
  if exists(select 1 from public.houses where organization_id in(o1,o2)) then raise exception 'Unexpected initial property';end if;
  if not exists(select 1 from public.organizations where id=o1 and billing_address='Synthetic Billing' and property_limit=2) then raise exception 'Profile not persisted';end if;
  if not public.server_issue_session('landlord',o1,hash,k1) or not public.server_issue_session('landlord',o2,hash,k2) then raise exception 'Empty customer cannot log in';end if;
  select id into s1 from public.app_sessions where token_hash=k1;
  select id into s2 from public.app_sessions where token_hash=k2;
  h1:=public.server_landlord_add_property(o1,s1,tag,'First','12345');
  if not exists(select 1 from public.houses where id=h1 and organization_id=o1 and postcode='12345' and landlord_pin_hash=hash) then raise exception 'Wrong property binding';end if;
  begin
   perform public.server_landlord_add_property(o2,s1,tag,'Cross org','12345');
   raise exception 'Cross organization session accepted' using errcode='HJ001';
  exception when sqlstate 'P0001' then if sqlerrm<>'Sessionen har gått ut' then raise;end if;end;
  begin
   perform public.server_landlord_add_property(o2,s2,upper(tag),' FIRST ','12345');
   raise exception 'Existing address reassigned' using errcode='HJ001';
  exception when unique_violation then null;end;
  h2:=public.server_landlord_add_property(o2,s2,tag,'Second','12345');
  insert into public.tenants(house_id,name,pin_hash) values(h1,'Fixture Resident',hash) returning id into t;
  if not public.server_issue_session('tenant',t,hash,kt) then raise exception 'Resident login failed';end if;
  select id into st from public.app_sessions where token_hash=kt;
  begin
   perform public.server_landlord_add_property(o1,st,tag,'Resident attempt','12345');
   raise exception 'Resident added property' using errcode='HJ001';
  exception when sqlstate 'P0001' then if sqlerrm<>'Sessionen har gått ut' then raise;end if;end;
  h3:=public.server_admin_add_property(a,o1,tag,'Third','12345');
  begin
   perform public.server_landlord_add_property(o1,s1,tag,'Above cap','12345');
   raise exception 'Cap exceeded' using errcode='HJ001';
  exception when sqlstate 'P0001' then if sqlerrm not like 'Fastighetsgränsen%' then raise;end if;end;
  begin
   perform public.server_admin_add_property(a,o1,tag,'Above cap admin','12345');
   raise exception 'Owner bypassed cap' using errcode='HJ001';
  exception when sqlstate 'P0001' then if sqlerrm not like 'Fastighetsgränsen%' then raise;end if;end;
  begin
   perform public.server_admin_save_customer(a,o1,tag,null,null,1,'{}');
   raise exception 'Limit lowered below existing count' using errcode='HJ001';
  exception when sqlstate 'P0001' then if sqlerrm not like 'Gränsen får inte%' then raise;end if;end;
  begin
   perform public.server_admin_save_customer(gen_random_uuid(),o1,tag,null,null,3,'{}');
   raise exception 'Unauthorized limit change' using errcode='HJ001';
  exception when sqlstate 'P0001' then if sqlerrm<>'Obehörig' then raise;end if;end;
  perform public.server_admin_save_customer(a,o1,tag,null,null,3,'{}');
  perform public.server_landlord_add_property(o1,s1,tag,'Fourth','12345');
  if (select count(*) from public.houses where organization_id=o1)<>3 then raise exception 'Raised cap not applied';end if;
  perform public.server_admin_set_customer_active(a,o2,false);
  begin
   perform public.server_landlord_add_property(o2,s2,tag,'Paused','12345');
   raise exception 'Paused customer accepted' using errcode='HJ001';
  exception when sqlstate 'P0001' then if sqlerrm not like 'Kundens tjänst är pausad%' then raise;end if;end;
  perform public.server_admin_set_customer_active(a,o2,true);
  perform public.server_admin_save_customer(a,o2,tag,null,null,2,'{}');
  begin
   perform public.server_landlord_add_property(o2,s2,tag,'Revoked','12345');
   raise exception 'Revoked session accepted' using errcode='HJ001';
  exception when sqlstate 'P0001' then if sqlerrm<>'Sessionen har gått ut' then raise;end if;end;
  if has_function_privilege('anon','public.server_landlord_add_property(uuid,uuid,text,text,text)','EXECUTE') or has_function_privilege('authenticated','public.server_admin_save_customer(uuid,uuid,text,text,text,integer,jsonb)','EXECUTE') or has_table_privilege('anon','public.organizations','SELECT') then raise exception 'Client privilege exposure';end if;
  raise exception 'HJALMAR_SELF_SERVICE_PASS' using errcode='HJ999';
 exception when sqlstate 'HJ999' then if sqlerrm<>'HJALMAR_SELF_SERVICE_PASS' then raise;end if;end;
end $$;
select 'PASS: owner profile, zero-property login, property self-service, quota, cross-customer isolation, duplicate address, tenant denial, pause, revocation and privileges' as test_result;
