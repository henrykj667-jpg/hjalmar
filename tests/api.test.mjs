import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
const ID={org:"00000000-0000-4000-8000-000000000001",other:"00000000-0000-4000-8000-000000000002",h1:"00000000-0000-4000-8000-000000000003",h2:"00000000-0000-4000-8000-000000000004",u1:"00000000-0000-4000-8000-000000000005",u2:"00000000-0000-4000-8000-000000000006",session:"00000000-0000-4000-8000-000000000007",booking:"00000000-0000-4000-8000-000000000008"};
const calls=[];let role="tenant",adminAllowed=false,rateAllowed=true,inviteAllowed=false,verifiedEmail=false,propertyError=null;
const houses=[{id:ID.h1,organization_id:ID.org,company_name:"A",city:"Test",address:"A",landlord_pin_hash:"hash"},{id:ID.h2,organization_id:ID.other,company_name:"B",city:"Test",address:"B",landlord_pin_hash:"hash"}];
const tenants=[{id:ID.u1,house_id:ID.h1,name:"Resident A",pin_hash:"hash",active:true},{id:ID.u2,house_id:ID.h2,name:"Resident B",pin_hash:"hash",active:true}];
const bookings=[{id:ID.booking,house_id:ID.h1,tenant_id:ID.u2,name:"Other Resident",date:"2027-01-01",start_time:"07:00:00",end_time:"14:00:00"}];
let sessionValue={id:ID.session,tenant_id:ID.u1,organization_id:ID.org,role};
function query(table){
  const filters=[];let single=false,mutation=false,kind="read";const q={
    select(){return q},eq(k,v){filters.push([k,v]);return q},is(){return q},gt(){return q},gte(){return q},lte(){return q},in(k,v){filters.push([k,v]);return q},order(){return q},limit(){return q},range(){return q},
    maybeSingle(){single=true;return q},single(){single=true;return q},
    update(){mutation=true;kind="update";return q},delete(){mutation=true;kind="delete";return q},insert(){mutation=true;kind="insert";return q},
    then(resolve){calls.push({table,filters,kind});let rows=table==="houses"?houses:table==="tenants"?tenants:table==="bookings"?bookings:table==="app_sessions"?[{...sessionValue,role}]:table==="hjalmar_admins"?(adminAllowed?[{user_id:ID.u1}]:[]):table==="organizations"?[{id:ID.org,name:"A",login_name:"A",login_key:"a",landlord_pin_hash:"hash",active:true,property_limit:3},{id:ID.other,name:"B",login_name:"B",login_key:"b",landlord_pin_hash:"hash",active:true,property_limit:1}]:[];
      rows=rows.filter(row=>filters.every(([k,v])=>k==="token_hash"||Array.isArray(v)?(k==="token_hash"||v.includes(row[k])):row[k]===v));
      resolve({data:mutation?(kind==="delete"?rows:null):single?rows[0]??null:rows,error:null});}
  };return q;
}
let handler;
globalThis.Deno={env:{get:()=>""},serve:fn=>{handler=fn}};
globalThis.__fakeClient={
  from:query,
  auth:{getUser:async()=>({data:{user:{id:ID.u1,email:"fixture@example.invalid",email_confirmed_at:verifiedEmail?"2026-12-28":null}},error:null})},
  rpc:async(name,params)=>{
    calls.push({rpc:name,params});
    if(name==="server_landlord_add_property"&&propertyError)return {data:null,error:propertyError};
    return {data:name==="server_claim_owner_invite"?inviteAllowed:name==="server_reserve_login"?rateAllowed:name==="server_verify_pin"?true:name==="server_hash_pin"?"newhash":name==="server_issue_session"?true:name==="server_change_tenant"?params.p_org_id===ID.org&&params.p_house_id===ID.h1&&params.p_tenant_id===ID.u1:name==="server_book_series"?[]:true,error:null};
  }
};
const raw=await readFile(new URL("../supabase/functions/hjalmar-api/index.ts",import.meta.url),"utf8");
const runnable=stripTypeScriptTypes(raw.replace(/^import .*;\n/gm,"").replace("const supabase = createClient(Deno.env.get(\"SUPABASE_URL\")!, Deno.env.get(\"SUPABASE_SERVICE_ROLE_KEY\")!,\n  { auth: { persistSession: false, autoRefreshToken: false } });","const supabase = globalThis.__fakeClient;"),{mode:"strip"});
await import("data:text/javascript;base64,"+Buffer.from(runnable).toString("base64"));
async function request(action,payload={},headers={}){calls.length=0;const r=await handler(new Request("https://test.invalid",{method:"POST",headers:{"x-session-token":"a".repeat(64),...headers},body:JSON.stringify({action,...payload})}));return {status:r.status,body:await r.json()};}
test("tenant cannot list another house",async()=>{role="tenant";assert.equal((await request("listBookings",{houseId:ID.h2})).status,403);assert.equal(calls.some(x=>x.table==="bookings"),false);});
test("resident sees only occupancy, no personal data",async()=>{role="tenant";let r=await request("listBookings",{houseId:ID.h1});assert.equal(r.status,200);assert.equal(r.body.bookings[0].name,"Bokat");assert.equal(r.body.bookings[0].tenant_id,null);assert.notEqual(r.body.bookings[0].id,ID.booking);});
test("tenant cannot run landlord operation",async()=>{role="tenant";assert.equal((await request("listTenants",{houseId:ID.h1})).status,403);});
test("landlord cannot list other customer's house",async()=>{role="landlord";assert.equal((await request("listTenants",{houseId:ID.h2})).status,403);});
test("landlord reads own house with stable organization ID",async()=>{role="landlord";let r=await request("listTenants",{houseId:ID.h1});assert.equal(r.status,200);assert.deepEqual(r.body.tenants.map(t=>t.id),[ID.u1]);assert.equal(calls.some(c=>c.table==="houses"&&c.filters.some(([k,v])=>k==="organization_id"&&v===ID.org)),true);assert.equal("pin_hash" in r.body.tenants[0],false);});
test("cross-customer reset must fail with no direct session mutation",async()=>{role="landlord";let r=await request("updateTenantPin",{houseId:ID.h1,tenantId:ID.u2,pin:"1234"});assert.equal(r.status,404);assert.equal(calls.some(c=>c.table==="app_sessions"&&c.kind==="update"),false);});
test("unknown action cannot mutate data",async()=>{role="landlord";assert.equal((await request("unknown",{houseId:ID.h1})).status,404);});
test("overlapping wash slots rejected",async()=>{role="landlord";assert.equal((await request("updateHouse",{houseId:ID.h1,wash_slots:[{start:"07:00",end:"14:00"},{start:"12:00",end:"21:00"}]})).status,400);assert.equal(calls.some(c=>c.kind==="update"),false);});
test("tenant cannot cancel a different resident's booking",async()=>{role="tenant";assert.equal((await request("cancelBooking",{bookingId:ID.booking})).status,404);});
test("rate limit enforced before verifying PIN",async()=>{rateAllowed=false;assert.equal((await request("loginLandlord",{companyName:"A",pin:"1234"})).status,429);assert.equal(calls.some(c=>c.rpc==="server_verify_pin"),false);rateAllowed=true;});
test("admin action rejects a normal app session",async()=>{assert.equal((await request("adminList")).status,401);});
test("valid Auth token without allowlist does not grant admin",async()=>{adminAllowed=false;assert.equal((await request("adminList",{},{"authorization":"Bearer test"})).status,403);});
test("authorized admin lists metadata without PIN hashes",async()=>{adminAllowed=true;assert.equal((await request("adminList",{},{"authorization":"Bearer test"})).status,200);});
test("client cannot select admin identity on onboarding",async()=>{adminAllowed=true;let r=await request("adminAddHouse",{organizationId:ID.org,city:"Test",address:"Test 1",p_admin:ID.u2},{"authorization":"Bearer test"});assert.equal(r.status,200);assert.equal(calls.find(c=>c.rpc==="server_admin_add_house").params.p_admin,ID.u1);});

test("unverified email cannot claim owner invite",async()=>{adminAllowed=false;verifiedEmail=false;inviteAllowed=true;assert.equal((await request("adminList",{},{"authorization":"Bearer test"})).status,403);assert.equal(calls.some(c=>c.rpc==="server_claim_owner_invite"),false);});
test("verified email without invite cannot claim admin",async()=>{adminAllowed=false;verifiedEmail=true;inviteAllowed=false;assert.equal((await request("adminList",{},{"authorization":"Bearer test"})).status,403);});
test("verified invited Auth identity claims role, not submitted email",async()=>{adminAllowed=false;verifiedEmail=true;inviteAllowed=true;assert.equal((await request("adminList",{email:"wrong@example.invalid"},{"authorization":"Bearer test"})).status,200);assert.deepEqual(calls.find(c=>c.rpc==="server_claim_owner_invite").params,{p_user:ID.u1,p_verified_email:"fixture@example.invalid"});});

test("owner customer pause uses verified admin UUID and validated boolean",async()=>{adminAllowed=true;let r=await request("adminSetCustomerActive",{organizationId:ID.org,active:false,p_admin:ID.u2},{"authorization":"Bearer test"});assert.equal(r.status,200);assert.deepEqual(calls.find(c=>c.rpc==="server_admin_set_customer_active").params,{p_admin:ID.u1,p_org_id:ID.org,p_active:false});});
test("landlord cannot pause customer",async()=>{role="landlord";assert.equal((await request("adminSetCustomerActive",{organizationId:ID.org,active:false})).status,401);});
test("invalid status cannot change customer",async()=>{adminAllowed=true;assert.equal((await request("adminSetCustomerActive",{organizationId:ID.org,active:"false"},{"authorization":"Bearer test"})).status,400);});


const property={city:"Fixture",address:"Test 7",postcode:"123 45",confirmAuthority:true};
test("landlord can add a property using authenticated organization and session, not payload",async()=>{role="landlord";let r=await request("landlordAddProperty",{...property,organizationId:ID.other,propertyLimit:1000,sessionId:ID.u2});assert.equal(r.status,200);assert.deepEqual(calls.find(c=>c.rpc==="server_landlord_add_property").params,{p_org_id:ID.org,p_session_id:ID.session,p_city:"Fixture",p_address:"Test 7",p_postcode:"12345"});});
test("resident cannot add a property",async()=>{role="tenant";assert.equal((await request("landlordAddProperty",property)).status,403);assert.equal(calls.some(c=>c.rpc==="server_landlord_add_property"),false);});
test("landlord must confirm authority and enter a valid postcode",async()=>{role="landlord";assert.equal((await request("landlordAddProperty",{...property,confirmAuthority:false})).status,400);assert.equal((await request("landlordAddProperty",{...property,postcode:"123x5"})).status,400);assert.equal(calls.some(c=>c.rpc==="server_landlord_add_property"),false);});
test("database quota is reported as a conflict",async()=>{role="landlord";try{propertyError={code:"P0001",message:"Fastighetsgränsen är uppnådd. Kontakta systemägaren."};const r=await request("landlordAddProperty",property);assert.equal(r.status,409);assert.match(r.body.error,/Fastighetsgränsen/);}finally{propertyError=null;}});
test("duplicate property returns a generic conflict",async()=>{role="landlord";try{propertyError={code:"23505",message:"secret customer address"};const r=await request("landlordAddProperty",property);assert.equal(r.status,409);assert.doesNotMatch(r.body.error,/secret/);}finally{propertyError=null;}});
test("revoked session rejected by DB on write",async()=>{role="landlord";try{propertyError={code:"P0001",message:"Sessionen har gått ut"};assert.equal((await request("landlordAddProperty",property)).status,401);}finally{propertyError=null;}});
test("landlord cannot change property limit",async()=>{role="landlord";assert.equal((await request("adminSaveCustomer",{organizationId:ID.org,propertyLimit:1000})).status,401);});
test("owner can register a customer before any property exists",async()=>{adminAllowed=true;const r=await request("adminSaveCustomer",{name:"Fixture",loginName:"fixture",pin:"12345678",propertyLimit:3,contact_email:"test@example.invalid",billing_address:"Billing 1",p_admin:ID.u2},{"authorization":"Bearer test"});assert.equal(r.status,200);const p=calls.find(c=>c.rpc==="server_admin_save_customer").params;assert.equal(p.p_admin,ID.u1);assert.equal(p.p_org_id,null);assert.equal(p.p_limit,3);assert.equal(p.p_profile.billing_address,"Billing 1");assert.equal(p.p_hash,"newhash");assert.equal(calls.some(c=>c.rpc==="server_admin_add_house"),false);});
test("owner edits existing customer without rotating credentials",async()=>{adminAllowed=true;const r=await request("adminSaveCustomer",{organizationId:ID.org,name:"A",propertyLimit:2,pin:"12345678",loginName:"changed"},{"authorization":"Bearer test"});assert.equal(r.status,200);const p=calls.find(c=>c.rpc==="server_admin_save_customer").params;assert.equal(p.p_org_id,ID.org);assert.equal(p.p_hash,null);assert.equal(p.p_login,null);});
test("invalid limits and contact email rejected",async()=>{adminAllowed=true;for(const form of [{propertyLimit:0},{propertyLimit:1.5},{propertyLimit:1001},{propertyLimit:2,contact_email:"bad"}]){const r=await request("adminSaveCustomer",{organizationId:ID.org,name:"A",...form},{"authorization":"Bearer test"});assert.equal(r.status,400);assert.equal(calls.some(c=>c.rpc==="server_admin_save_customer"),false);}});
test("landlord me includes capacity for own customer",async()=>{role="landlord";const r=await request("me");assert.equal(r.status,200);assert.deepEqual(r.body.customer,{name:"A",propertyLimit:3});assert.equal(r.body.houses.length,1);});


// Regression: the tenant overview must show both own bookings and anonymized occupancy.
import { loadUpcomingBookingGroups } from "../src/upcomingBookings.js";

test("overview shows other occupied times even when resident has no own booking", async () => {
  const now = new Date("2026-12-29T10:20:00Z");
  const occupied = { id: ID.booking, house_id: ID.h1, tenant_id: ID.u2, name: "Other Resident", date: "2026-12-29", start_time: "07:00:00", end_time: "14:00:00" };
  const requests = [];
  const result = await loadUpcomingBookingGroups(async (action, data) => {
    requests.push({ action, data });
    return { bookings: data.ownOnly ? [] : [occupied, { ...occupied, house_id: ID.h2 }] };
  }, ID.h1, ID.u1, now);
  assert.deepEqual(result.ownBookings, []);
  assert.deepEqual(result.occupiedBookings, [{ id: "occupied:2026-12-29:07:00:00", tenant_id: null, date: "2026-12-29", start_time: "07:00:00", end_time: "14:00:00" }]);
  assert.equal(requests.length, 2);
  assert.equal(requests.filter(x => x.data.ownOnly === true).length, 1);
  assert.equal(requests.every(x => x.action === "listBookings" && x.data.houseId === ID.h1 && x.data.from === "2026-12-29"), true);
});

test("overview preserves next own booking independently of other bookings and excludes expired slots", async () => {
  const now = new Date("2026-12-29T13:00:00Z"); // 14:00 in Sweden
  const expired = { id: "expired", house_id: ID.h1, tenant_id: ID.u1, date: "2026-12-29", start_time: "07:00:00", end_time: "14:00:00" };
  const own = { ...expired, id: "own-next", date: "2027-01-17" };
  const other = { ...expired, tenant_id: null, id: "anon", start_time: "14:00:00", end_time: "21:00:00" };
  const result = await loadUpcomingBookingGroups(async (_, data) => ({
    bookings: data.ownOnly ? [expired, own] : [expired, other, own],
  }), ID.h1, ID.u1, now);
  assert.deepEqual(result.ownBookings, [own]);
  assert.equal(result.occupiedBookings.length, 1);
  assert.equal(result.occupiedBookings[0].start_time, "14:00:00");
});

test("overview propagates booking feed failure rather than claiming no bookings", async () => {
  await assert.rejects(loadUpcomingBookingGroups(async (_, data) => {
    if (!data.ownOnly) throw new Error("unavailable");
    return { bookings: [] };
  }, ID.h1, ID.u1), /unavailable/);
});

test("property's opt-in display name never includes booking or tenant ID",async()=>{
  role="tenant"; houses[0].show_booking_names=true;
  try {
    const r=await request("listBookings",{houseId:ID.h1});
    assert.equal(r.status,200);
    assert.equal(r.body.bookings[0].display_name,"Other Resident");
    assert.equal(r.body.bookings[0].tenant_id,null);
    assert.notEqual(r.body.bookings[0].id,ID.booking);
    assert.equal((await request("listBookings",{houseId:ID.h2})).status,403);
  } finally { houses[0].show_booking_names=false; }
});

test("tenant cannot enable names via request or house update",async()=>{
  role="tenant";
  const r=await request("listBookings",{houseId:ID.h1,show_booking_names:true});
  assert.equal(r.status,200);
  assert.equal("display_name" in r.body.bookings[0],false);
  assert.equal((await request("updateHouse",{houseId:ID.h1,show_booking_names:true})).status,403);
  assert.equal(calls.some(c=>c.rpc==="server_update_house"),false);
});

test("landlord can configure only own property's boolean visibility", async()=>{
  role="landlord";
  const r=await request("updateHouse",{houseId:ID.h1,show_booking_names:true,organizationId:ID.other});
  assert.equal(r.status,200);
  assert.deepEqual(calls.find(c=>c.rpc==="server_update_house").params,{p_org_id:ID.org,p_house_id:ID.h1,p_changes:{show_booking_names:true}});
  assert.equal((await request("updateHouse",{houseId:ID.h2,show_booking_names:true})).status,403);
  assert.equal(calls.some(c=>c.rpc==="server_update_house"),false);
  assert.equal((await request("updateHouse",{houseId:ID.h1,show_booking_names:"true"})).status,400);
  assert.equal(calls.some(c=>c.rpc==="server_update_house"),false);
  assert.equal((await request("updateHouse",{houseId:ID.h1,show_booking_names:false})).status,200);
});

test("overview displays only explicit server-authorized optional display names",async()=>{
  const date="2027-01-03", now=new Date("2026-12-29T10:20:00Z");
  const anonymous={id:"private",house_id:ID.h1,tenant_id:null,name:"Hidden raw name",date,start_time:"07:00:00",end_time:"14:00:00"};
  const named={...anonymous,start_time:"14:00:00",end_time:"21:00:00",display_name:"Test J"};
  const {occupiedBookings}=await loadUpcomingBookingGroups(async (_,data)=>({bookings:data.ownOnly?[]:[anonymous,named]}),ID.h1,ID.u1,now);
  assert.equal("display_name" in occupiedBookings[0],false);
  assert.equal(occupiedBookings[1].display_name,"Test J");
  assert.ok(occupiedBookings.every(b=>b.tenant_id===null&&!("name" in b)&&b.id!=="private"));
});
