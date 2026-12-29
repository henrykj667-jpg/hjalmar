import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.107.0";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } });
const origins = new Set(["https://hjalmar.vercel.app", "http://localhost:5173", "http://127.0.0.1:5173"]);
function cors(req: Request) {
  const origin = req.headers.get("origin") || "";
  return {"access-control-allow-origin": origins.has(origin) ? origin : "https://hjalmar.vercel.app",
    "access-control-allow-headers":"content-type,x-session-token,apikey,authorization",
    "access-control-allow-methods":"POST,OPTIONS","vary":"Origin"};
}
function response(req: Request, body: unknown, status=200) {
  return new Response(JSON.stringify(body),{status,headers:{...cors(req),"content-type":"application/json","cache-control":"no-store"}});
}
function fail(message:string,status=400):never {throw {status,message};}
function clean(v:unknown) {return typeof v==="string"?v.trim():"";}
function field(v:unknown,max:number,label:string) {const s=clean(v);if(!s||s.length>max)fail(label+" är ogiltigt");return s;}
function uuid(v:unknown,label="ID") {const s=clean(v);if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s))fail(label+" är ogiltigt");return s;}
function time(v:unknown){const s=clean(v);if(!/^(?:[01]\d|2[0-3]):[0-5]\d(?::00)?$/.test(s))fail("Ogiltig tid");return s.slice(0,5);}
function date(v:unknown){const s=clean(v);if(!/^\d{4}-\d{2}-\d{2}$/.test(s))fail("Ogiltigt datum");const d=new Date(s+"T00:00:00Z");if(Number.isNaN(+d)||d.toISOString().slice(0,10)!==s)fail("Ogiltigt datum");return s;}
function integer(v:unknown,min:number,max:number){if(typeof v!=="number"||!Number.isInteger(v)||v<min||v>max)fail("Ogiltig bokningsregel");return v;}
function check<T>(r:{data:T,error:any}):T {if(r.error)throw r.error;return r.data;}
function publicHouse(h:any){return {id:h.id,company_name:h.company_name,city:h.city,address:h.address,postcode:h.postcode??null,notice:h.notice,max_booking_days:h.max_booking_days,max_slots_per_day:h.max_slots_per_day,wash_slots:h.wash_slots,show_booking_names:h.show_booking_names===true};}
function propertyLimit(v:unknown){if(typeof v!=="number"||!Number.isInteger(v)||v<1||v>1000)fail("Fastighetsgränsen måste vara 1–1000");return v;}
function postcode(v:unknown){const s=clean(v).replace(/\s/g,"");if(!/^\d{5}$/.test(s))fail("Ange ett postnummer med fem siffror");return s;}
function profile(body:any){
  const values:any={};
  for(const [key,max] of Object.entries({registration_number:40,contact_name:150,contact_email:254,contact_phone:50,billing_address:180,billing_postcode:16,billing_city:120})){
    const value=clean(body[key]);if(value.length>max)fail("En kunduppgift är för lång");values[key]=value;
  }
  if(values.contact_email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.contact_email))fail("Ogiltig kontaktadress");
  return values;
}
function propertyArgs(body:any){return {p_city:field(body.city,120,"Fastighetens ort"),p_address:field(body.address,180,"Fastighetens gatuadress"),p_postcode:postcode(body.postcode)};}
function propertyResult(r:any){
  if(r.error?.code==="23505")fail("Adressen är redan registrerad. Kontakta systemägaren.",409);
  if(r.error?.code==="P0001")fail(r.error.message,r.error.message==="Sessionen har gått ut"?401:409);
  return check(r);
}
async function ownerRows(table:string,columns:string){
  const rows:any[]=[];
  for(let offset=0;;offset+=500){
    const page=check(await supabase.from(table).select(columns).order("id").range(offset,offset+499));
    rows.push(...page);if(page.length<500)return rows;
  }
}
function publicTenant(t:any){return {id:t.id,house_id:t.house_id,name:t.name};}
function bookingView(b:any,s:any,showNames=false){
  if(s.role==="landlord"||b.tenant_id===s.tenant_id)return {id:b.id,house_id:b.house_id,tenant_id:b.tenant_id,name:b.name,date:b.date,start_time:b.start_time,end_time:b.end_time};
  // Never disclose another resident's actual booking ID or tenant ID. Display names are opt-in per property.
  return {id:"occupied:"+b.date+":"+b.start_time,house_id:b.house_id,tenant_id:null,name:"Bokat",date:b.date,start_time:b.start_time,end_time:b.end_time,...(showNames&&clean(b.name)?{display_name:clean(b.name)}:{})};
}
function washSlots(v:any){
  if(!Array.isArray(v)||v.length<1||v.length>24)fail("Ange 1–24 tvättpass");
  const slots=v.map(x=>({start:time(x?.start),end:time(x?.end)})).sort((a,b)=>a.start.localeCompare(b.start));
  for(let i=0;i<slots.length;i++) if(slots[i].start>=slots[i].end||(i>0&&slots[i-1].end>slots[i].start))fail("Tvättpassen får inte överlappa");
  return slots;
}
async function sha256(v:string){return [...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v)))].map(b=>b.toString(16).padStart(2,"0")).join("");}
function token(){return [...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,"0")).join("");}
async function hashPin(pin:string,min=4){if(!new RegExp("^\\d{"+min+",8}$").test(pin))fail("PIN måste bestå av "+min+"–8 siffror");return check(await supabase.rpc("server_hash_pin",{p_pin:pin}));}
async function verifyPin(pin:string,hash:string){return /^\d{4,8}$/.test(pin)&&!!hash&&check(await supabase.rpc("server_verify_pin",{p_pin:pin,p_hash:hash}))===true;}
async function reserve(req:Request,role:string,identity:string){
  const ip=(req.headers.get("x-forwarded-for")||req.headers.get("cf-connecting-ip")||"unknown").split(",")[0].trim();
  // Identity-only quota is independent of client supplied forwarding headers.
  for(const [key,limit] of [[await sha256("hj:identity:"+role+":"+identity.toLowerCase()),5],[await sha256("hj:ip:"+ip),50]] as const){
    if(check(await supabase.rpc("server_reserve_login",{p_key:key,p_limit:limit}))!==true)fail("För många försök. Vänta 15 minuter och försök igen.",429);
  }
}
async function issue(role:string,id:string,hash:string){
  const value=token();
  if(check(await supabase.rpc("server_issue_session",{p_role:role,p_identity:id,p_expected_hash:hash,p_token_hash:await sha256(value)}))!==true)fail("Inloggningen ändrades. Försök igen.",401);
  return value;
}
async function session(req:Request){
  const t=req.headers.get("x-session-token")||"";
  if(!/^[a-f0-9]{64}$/.test(t))fail("Session saknas",401);
  const s=check(await supabase.from("app_sessions").select("*").eq("token_hash",await sha256(t)).is("revoked_at",null).gt("expires_at",new Date().toISOString()).maybeSingle());
  if(!s||!["tenant","landlord"].includes(s.role))fail("Sessionen har gått ut. Logga in igen.",401);
  if(s.role==="landlord"&&!s.organization_id)fail("Logga in igen.",401);
  return s;
}
async function context(s:any){
  if(s.role==="tenant"){
    const tenant=check(await supabase.from("tenants").select("*").eq("id",s.tenant_id).eq("active",true).maybeSingle());
    if(!tenant)fail("Kontot är inte aktivt",401);
    const house=check(await supabase.from("houses").select("*").eq("id",tenant.house_id).maybeSingle());
    if(!house)fail("Fastigheten finns inte",401);
    const org=check(await supabase.from("organizations").select("id,active").eq("id",house.organization_id).eq("active",true).maybeSingle());
    if(!org)fail("Kundens tjänst är pausad",403);
    return {tenant,house,houses:[]};
  }
  const org=check(await supabase.from("organizations").select("id,active,name,property_limit").eq("id",s.organization_id).eq("active",true).maybeSingle());
  if(!org)fail("Kundens tjänst är pausad",403);
  const houses=check(await supabase.from("houses").select("*").eq("organization_id",s.organization_id).order("address"));
  return {houses:houses||[],tenant:null,house:null,customer:{name:org.name,propertyLimit:org.property_limit}};
}
function scopedHouse(s:any,c:any,id:string){
  const house=s.role==="tenant"?(c.house?.id===id?c.house:null):c.houses.find((h:any)=>h.id===id&&h.organization_id===s.organization_id);
  if(!house)fail("Obehörig",403);return house;
}
async function admin(req:Request){
  const auth=req.headers.get("authorization")||"";
  if(!auth.startsWith("Bearer "))fail("Logga in som systemadministratör",401);
  const {data,error}=await supabase.auth.getUser(auth.slice(7));
  if(error||!data?.user)fail("Logga in som systemadministratör",401);
  const a=check(await supabase.from("hjalmar_admins").select("user_id").eq("user_id",data.user.id).maybeSingle());
  if(!a){
    const u=data.user;
    if(!u.email||!u.email_confirmed_at||
       check(await supabase.rpc("server_claim_owner_invite",{p_user:u.id,p_verified_email:u.email}))!==true)
      fail("Administratörsbehörighet saknas",403);
  }
  return data.user.id;
}
async function adminAction(req:Request,body:any,action:string){
  const uid=await admin(req);
  if(action==="adminList"){
    const organizations=await ownerRows("organizations","id,name,login_name,created_at,active,property_limit,registration_number,contact_name,contact_email,contact_phone,billing_address,billing_postcode,billing_city");
    const houses=await ownerRows("houses","id,organization_id,city,address,postcode");
    organizations.sort((a,b)=>a.name.localeCompare(b.name,"sv"));houses.sort((a,b)=>a.address.localeCompare(b.address,"sv"));
    return response(req,{organizations,houses});
  }
  if(action==="adminSetCustomerActive"){
    if(typeof body.active!=="boolean")fail("Ogiltig kundstatus");
    if(!check(await supabase.rpc("server_admin_set_customer_active",{p_admin:uid,p_org_id:uuid(body.organizationId),p_active:body.active})))fail("Kunden finns inte",404);
    return response(req,{ok:true});
  }
  if(action==="adminResetCustomerPin"){
    if(!check(await supabase.rpc("server_admin_reset_customer_pin",{p_admin:uid,p_org_id:uuid(body.organizationId),p_hash:await hashPin(clean(body.pin),8)})))fail("Kunden finns inte",404);
    return response(req,{ok:true});
  }
  if(action==="adminSaveCustomer"){
    const org=body.organizationId?uuid(body.organizationId):null;
    const r=await supabase.rpc("server_admin_save_customer",{p_admin:uid,p_org_id:org,p_name:field(body.name,150,"Kundnamn"),p_login:org?null:field(body.loginName,150,"Inloggningsnamn"),p_hash:org?null:await hashPin(clean(body.pin),8),p_limit:propertyLimit(body.propertyLimit),p_profile:profile(body)});
    if(r.error?.code==="23505")fail("Inloggningsnamnet används redan",409);
    if(r.error?.code==="P0001")fail(r.error.message,409);
    return response(req,{id:check(r)});
  }
  if(action==="adminAddProperty"){
    const r=await supabase.rpc("server_admin_add_property",{p_admin:uid,p_org_id:uuid(body.organizationId),...propertyArgs(body)});
    return response(req,{id:propertyResult(r)});
  }
  if(action==="adminAddHouse"){
    const org=body.organizationId?uuid(body.organizationId):null;
    const hash=org?null:await hashPin(clean(body.pin),8);
    const r=await supabase.rpc("server_admin_add_house",{p_admin:uid,p_org_id:org,p_name:org?null:field(body.name,150,"Kundnamn"),p_login:org?null:field(body.loginName,150,"Inloggningsnamn"),p_hash:hash,p_city:field(body.city,120,"Ort"),p_address:field(body.address,180,"Adress")});
    if(r.error?.code==="23505")fail("Kundens inloggningsnamn eller fastighetens adress finns redan",409);
    return response(req,{id:propertyResult(r)});
  }
  fail("Okänd administratörsåtgärd",404);
}

Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors(req)});
  try{
    if(req.method!=="POST")fail("Metoden stöds inte",405);
    const length=Number(req.headers.get("content-length")||0);
    if(length>16384)fail("För stor begäran",413);
    const raw=await req.text();if(raw.length>16384)fail("För stor begäran",413);
    let b:any;try{b=JSON.parse(raw);}catch{fail("Ogiltig begäran");}
    if(!b||typeof b!=="object"||Array.isArray(b))fail("Ogiltig begäran");
    const a=clean(b.action);
    if(a.startsWith("admin"))return await adminAction(req,b,a);
    if(a==="loginTenant"){
      const city=field(b.city,120,"Ort"),address=field(b.address,180,"Adress"),name=field(b.name,150,"Namn"),pin=clean(b.pin);
      await reserve(req,"tenant",JSON.stringify([city,address,name]));
      const house=check(await supabase.from("houses").select("*").eq("city",city).eq("address",address).maybeSingle());
      const tenant=house?check(await supabase.from("tenants").select("*").eq("house_id",house.id).eq("name",name).eq("active",true).maybeSingle()):null;
      if(!tenant||!await verifyPin(pin,tenant.pin_hash))fail("Fel adress, namn eller PIN",401);
      return response(req,{token:await issue("tenant",tenant.id,tenant.pin_hash),tenant:publicTenant(tenant),house:publicHouse(house)});
    }
    if(a==="loginLandlord"){
      const login=field(b.companyName,150,"Företagsnamn"),pin=clean(b.pin);
      await reserve(req,"landlord",login);
      const org=check(await supabase.from("organizations").select("*").eq("login_key",login.toLowerCase()).eq("active",true).maybeSingle());
      if(!org||!await verifyPin(pin,org.landlord_pin_hash))fail("Fel företagsnamn eller PIN",401);
      const houses=check(await supabase.from("houses").select("*").eq("organization_id",org.id).order("address"));
      return response(req,{token:await issue("landlord",org.id,org.landlord_pin_hash),houses:houses.map(publicHouse),customer:{name:org.name,propertyLimit:org.property_limit}});
    }
    const s=await session(req);
    if(a==="logout"){check(await supabase.from("app_sessions").update({revoked_at:new Date().toISOString()}).eq("id",s.id));return response(req,{ok:true});}
    const c=await context(s);
    if(a==="me")return response(req,s.role==="tenant"?{role:s.role,tenant:publicTenant(c.tenant),house:publicHouse(c.house)}:{role:s.role,houses:c.houses.map(publicHouse),customer:c.customer});
    if(a==="listBookings"){
      const house=scopedHouse(s,c,uuid(b.houseId));
      let q=supabase.from("bookings").select("id,house_id,tenant_id,name,date,start_time,end_time").eq("house_id",house.id).order("date").order("start_time");
      if(b.date)q=q.eq("date",date(b.date));if(b.from)q=q.gte("date",date(b.from));if(b.to)q=q.lte("date",date(b.to));
      if(b.ownOnly===true&&s.role==="tenant")q=q.eq("tenant_id",s.tenant_id);
      q=q.limit(b.limit===undefined?1000:integer(b.limit,1,100));
      const rows=check(await q);
      return response(req,{bookings:(rows||[]).map((x:any)=>bookingView(x,s,house.show_booking_names===true))});
    }
    if(a==="book"){
      if(s.role!=="tenant")fail("Obehörig",403);
      const dates=Array.isArray(b.dates)?b.dates:[b.date];if(dates.length<1||dates.length>4)fail("Ogiltig bokningsserie");
      const r=await supabase.rpc("server_book_series",{p_tenant_id:c.tenant.id,p_house_id:c.house.id,p_dates:dates.map(date),p_start:time(b.start),p_end:time(b.end)});
      if(r.error){if(r.error.code==="P0001")fail(r.error.message,409);throw r.error;}
      return response(req,{bookings:r.data.map((x:any)=>bookingView(x,s))});
    }
    if(a==="cancelBooking"){
      let q=supabase.from("bookings").delete().eq("id",uuid(b.bookingId));
      if(s.role==="tenant")q=q.eq("tenant_id",c.tenant.id).eq("house_id",c.house.id);
      else { if (!c.houses.length)fail("Bokningen finns inte",404); q=q.in("house_id",c.houses.map((h:any)=>h.id)); }
      const deleted=check(await q.select("id"));
      if(!deleted?.length)fail("Bokningen finns inte eller är inte din",404);
      return response(req,{ok:true});
    }
    if(s.role!=="landlord")fail("Obehörig",403);
    if(a==="landlordAddProperty"){
      if(b.confirmAuthority!==true)fail("Bekräfta att du har rätt att administrera fastigheten");
      const r=await supabase.rpc("server_landlord_add_property",{p_org_id:s.organization_id,p_session_id:s.id,...propertyArgs(b)});
      const id=propertyResult(r);
      return response(req,{id});
    }
    const h=scopedHouse(s,c,uuid(b.houseId));
    if(a==="listTenants"){
      const rows=check(await supabase.from("tenants").select("id,house_id,name").eq("house_id",h.id).eq("active",true).order("name"));
      return response(req,{tenants:rows.map(publicTenant)});
    }
    if(a==="addTenant"){
      const r=await supabase.from("tenants").insert({house_id:h.id,name:field(b.name,150,"Namn"),pin_hash:await hashPin(clean(b.pin)),pin:null,active:true});
      if(r.error?.code==="23505")fail("Hyresgästen finns redan på fastigheten",409);check(r);return response(req,{ok:true});
    }
    if(a==="updateTenantPin"||a==="deleteTenant"){
      const deactivate=a==="deleteTenant";
      const ok=check(await supabase.rpc("server_change_tenant",{p_org_id:s.organization_id,p_house_id:h.id,p_tenant_id:uuid(b.tenantId),p_hash:deactivate?null:await hashPin(clean(b.pin)),p_deactivate:deactivate}));
      if(!ok)fail("Hyresgästen finns inte på fastigheten",404);return response(req,{ok:true});
    }
    if(a==="updateHouse"){
      const allowed:any={};
      if(b.notice!==undefined)allowed.notice=clean(b.notice).slice(0,2000);
      if(b.max_booking_days!==undefined)allowed.max_booking_days=integer(b.max_booking_days,1,7);
      if(b.max_slots_per_day!==undefined)allowed.max_slots_per_day=integer(b.max_slots_per_day,1,10);
      if(b.wash_slots!==undefined)allowed.wash_slots=washSlots(b.wash_slots);
      if(b.show_booking_names!==undefined){if(typeof b.show_booking_names!=="boolean")fail("Ogiltig namnvisning");allowed.show_booking_names=b.show_booking_names;}
      if(!Object.keys(allowed).length)fail("Ingen ändring angiven");
      const r=await supabase.rpc("server_update_house",{p_org_id:s.organization_id,p_house_id:h.id,p_changes:allowed});
      if(r.error?.code==="P0001")fail(r.error.message,409);
      if(!check(r))fail("Obehörig",403);
      return response(req,{ok:true});
    }
    if(a==="updateLandlordPin"){
      const hash=await hashPin(clean(b.pin),8);
      if(!check(await supabase.rpc("server_change_landlord_pin",{p_org_id:s.organization_id,p_hash:hash,p_session_id:s.id})))fail("Sessionen har gått ut",401);
      return response(req,{ok:true});
    }
    fail("Okänd åtgärd",404);
  }catch(e:any){
    const status=Number(e?.status)||500;
    if(status>=500)console.error("HJALMAR API error",e?.code||"internal");
    return response(req,{error:status>=500?"Ett serverfel uppstod":e.message},status);
  }
});
