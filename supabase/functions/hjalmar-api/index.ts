import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.107.0";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const allowedOrigins = new Set([
  "https://hjalmar.vercel.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

function cors(req: Request) {
  const origin = req.headers.get("origin") || "";
  return {
    "access-control-allow-origin": allowedOrigins.has(origin) ? origin : "https://hjalmar.vercel.app",
    "access-control-allow-headers": "content-type,x-session-token,apikey,authorization",
    "access-control-allow-methods": "POST,OPTIONS",
    "vary": "Origin",
  };
}
function response(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), "content-type": "application/json", "cache-control": "no-store" } });
}
function fail(message: string, status = 400) { throw { status, message }; }
function clean(value: string) { return String(value || "").trim(); }
function publicHouse(h: any) {
  const { landlord_pin, landlord_pin_hash, ...safe } = h;
  return safe;
}
function publicTenant(t: any) {
  const { pin, pin_hash, ...safe } = t;
  return safe;
}
async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map(b => b.toString(16).padStart(2, "0")).join("");
}
function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes).map(b => b.toString(16).padStart(2, "0")).join("");
}
async function verifyPin(pin: string, hash: string) {
  const { data, error } = await supabase.rpc("server_verify_pin", { p_pin: pin, p_hash: hash });
  if (error) throw error;
  return data === true;
}
async function hashPin(pin: string) {
  if (!/^\d{4,8}$/.test(pin)) fail("PIN måste bestå av 4–8 siffror");
  const { data, error } = await supabase.rpc("server_hash_pin", { p_pin: pin });
  if (error) throw error;
  return data as string;
}
async function rateKey(req: Request, role: string, identity: string) {
  const ip = (req.headers.get("x-forwarded-for") || req.headers.get("cf-connecting-ip") || "unknown").split(",")[0].trim();
  return sha256(`${ip}|${role}|${identity.toLocaleLowerCase("sv-SE")}`);
}
async function checkRate(key: string) {
  const { data } = await supabase.from("login_attempts").select("*").eq("attempt_key", key).maybeSingle();
  if (data?.locked_until && new Date(data.locked_until) > new Date()) fail("För många försök. Vänta 15 minuter och försök igen.", 429);
}
async function loginFailed(key: string) {
  const now = new Date();
  const { data } = await supabase.from("login_attempts").select("*").eq("attempt_key", key).maybeSingle();
  const fresh = !data || now.getTime() - new Date(data.window_started_at).getTime() > 15 * 60_000;
  const count = fresh ? 1 : Number(data.failed_count) + 1;
  await supabase.from("login_attempts").upsert({
    attempt_key: key, failed_count: count,
    window_started_at: fresh ? now.toISOString() : data.window_started_at,
    locked_until: count >= 5 ? new Date(now.getTime() + 15 * 60_000).toISOString() : null,
    updated_at: now.toISOString(),
  });
}
async function createSession(role: "tenant" | "landlord", identity: { tenant_id?: string; company_name?: string }) {
  const token = newToken();
  const token_hash = await sha256(token);
  const expires_at = new Date(Date.now() + 12 * 60 * 60_000).toISOString();
  const { error } = await supabase.from("app_sessions").insert({ token_hash, role, ...identity, expires_at });
  if (error) throw error;
  return token;
}
async function session(req: Request) {
  const token = req.headers.get("x-session-token");
  if (!token) fail("Session saknas", 401);
  const token_hash = await sha256(token);
  const { data, error } = await supabase.from("app_sessions").select("*").eq("token_hash", token_hash).is("revoked_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (error || !data) fail("Sessionen har gått ut. Logga in igen.", 401);
  await supabase.from("app_sessions").update({ last_seen_at: new Date().toISOString() }).eq("id", data.id);
  return data;
}
async function context(s: any) {
  if (s.role === "tenant") {
    const { data: tenant } = await supabase.from("tenants").select("*").eq("id", s.tenant_id).single();
    const { data: house } = await supabase.from("houses").select("*").eq("id", tenant.house_id).single();
    return { tenant, house };
  }
  const { data: houses } = await supabase.from("houses").select("*").eq("company_name", s.company_name).order("address");
  return { houses: houses || [] };
}
function canHouse(s: any, house: any) {
  return s.role === "landlord" && house?.company_name === s.company_name;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  try {
    if (req.method !== "POST") fail("Metoden stöds inte", 405);
    const body = await req.json();
    const action = clean(body.action);

    if (action === "loginTenant") {
      const city = clean(body.city), address = clean(body.address), name = clean(body.name), pin = clean(body.pin);
      const key = await rateKey(req, "tenant", `${city}|${address}|${name}`); await checkRate(key);
      const { data: house } = await supabase.from("houses").select("*").eq("city", city).eq("address", address).maybeSingle();
      const { data: tenant } = house ? await supabase.from("tenants").select("*").eq("house_id", house.id).eq("name", name).maybeSingle() : { data: null };
      if (!tenant || !(await verifyPin(pin, tenant.pin_hash))) { await loginFailed(key); fail("Fel adress, namn eller PIN", 401); }
      await supabase.from("login_attempts").delete().eq("attempt_key", key);
      const token = await createSession("tenant", { tenant_id: tenant.id });
      return response(req, { token, tenant: publicTenant(tenant), house: publicHouse(house) });
    }
    if (action === "loginLandlord") {
      const companyName = clean(body.companyName), pin = clean(body.pin);
      const key = await rateKey(req, "landlord", companyName); await checkRate(key);
      const { data: houses } = await supabase.from("houses").select("*").eq("company_name", companyName).order("address");
      const valid = houses?.length && await verifyPin(pin, houses[0].landlord_pin_hash);
      if (!valid) { await loginFailed(key); fail("Fel företagsnamn eller PIN", 401); }
      await supabase.from("login_attempts").delete().eq("attempt_key", key);
      const token = await createSession("landlord", { company_name: companyName });
      return response(req, { token, houses: houses.map(publicHouse) });
    }

    const s = await session(req);
    if (action === "me") {
      const c = await context(s);
      return response(req, s.role === "tenant" ? { role: s.role, tenant: publicTenant(c.tenant), house: publicHouse(c.house) } : { role: s.role, houses: c.houses.map(publicHouse) });
    }
    if (action === "logout") {
      await supabase.from("app_sessions").update({ revoked_at: new Date().toISOString() }).eq("id", s.id);
      return response(req, { ok: true });
    }
    if (action === "listBookings") {
      const houseId = clean(body.houseId); const c = await context(s);
      if (s.role === "tenant" ? c.house.id !== houseId : !canHouse(s, c.houses.find((h:any)=>h.id===houseId))) fail("Obehörig", 403);
      let q = supabase.from("bookings").select("*").eq("house_id", houseId).order("date").order("start_time");
      if (body.date) q = q.eq("date", body.date); if (body.from) q = q.gte("date", body.from); if (body.to) q = q.lte("date", body.to); if (body.limit) q = q.limit(Math.min(Number(body.limit), 100));
      const { data, error } = await q; if (error) throw error; return response(req, { bookings: data || [] });
    }
    if (action === "book") {
      if (s.role !== "tenant") fail("Obehörig", 403); const c = await context(s);
      const dates = Array.isArray(body.dates) ? body.dates : [body.date];
      const { data, error } = await supabase.rpc("server_book_series", { p_tenant_id: c.tenant.id, p_house_id: c.house.id, p_dates: dates, p_start: body.start, p_end: body.end });
      if (error) fail(error.message.replace(/^.*ERROR:\s*/i, ""), 409); return response(req, { bookings: data });
    }
    if (action === "cancelBooking") {
      const { data: booking } = await supabase.from("bookings").select("*").eq("id", body.bookingId).maybeSingle(); if (!booking) fail("Bokningen finns inte", 404);
      const c = await context(s); const allowed = s.role === "tenant" ? booking.tenant_id === c.tenant.id : canHouse(s, c.houses.find((h:any)=>h.id===booking.house_id));
      if (!allowed) fail("Obehörig", 403); const { error } = await supabase.from("bookings").delete().eq("id", booking.id); if (error) throw error; return response(req, { ok: true });
    }
    if (s.role !== "landlord") fail("Obehörig", 403);
    const c = await context(s); const house = c.houses.find((h:any) => h.id === body.houseId); if (!house) fail("Obehörig", 403);
    if (action === "listTenants") { const { data } = await supabase.from("tenants").select("*").eq("house_id", house.id).order("name"); return response(req, { tenants: (data||[]).map(publicTenant) }); }
    if (action === "addTenant") { const pin_hash = await hashPin(clean(body.pin)); const { error } = await supabase.from("tenants").insert({ house_id: house.id, name: clean(body.name), pin_hash, pin: null }); if (error) throw error; return response(req,{ok:true}); }
    if (action === "updateTenantPin") { const pin_hash = await hashPin(clean(body.pin)); const { error } = await supabase.from("tenants").update({pin_hash,pin:null}).eq("id",body.tenantId).eq("house_id",house.id); if(error) throw error; await supabase.from("app_sessions").update({revoked_at:new Date().toISOString()}).eq("tenant_id",body.tenantId); return response(req,{ok:true}); }
    if (action === "deleteTenant") { const { error } = await supabase.from("tenants").delete().eq("id",body.tenantId).eq("house_id",house.id); if(error) fail("Hyresgästen har bokningshistorik och kan inte tas bort",409); return response(req,{ok:true}); }
    if (action === "updateHouse") { const allowed:any = {}; if (body.notice !== undefined) allowed.notice=String(body.notice).slice(0,2000); if(body.max_booking_days!==undefined) allowed.max_booking_days=Math.max(1,Math.min(7,Number(body.max_booking_days))); if(body.max_slots_per_day!==undefined) allowed.max_slots_per_day=Math.max(1,Math.min(10,Number(body.max_slots_per_day))); if(body.wash_slots!==undefined) allowed.wash_slots=body.wash_slots; const {error}=await supabase.from("houses").update(allowed).eq("id",house.id); if(error) throw error; return response(req,{ok:true}); }
    if (action === "updateLandlordPin") { const pin_hash=await hashPin(clean(body.pin)); const {error}=await supabase.from("houses").update({landlord_pin_hash:pin_hash,landlord_pin:null}).eq("company_name",s.company_name); if(error) throw error; await supabase.from("app_sessions").update({revoked_at:new Date().toISOString()}).eq("company_name",s.company_name).neq("id",s.id); return response(req,{ok:true}); }
    fail("Okänd åtgärd", 404);
  } catch (error) {
    const status = Number(error?.status) || 500;
    if (status >= 500) console.error("HJALMAR API error", error?.message || error);
    return response(req, { error: status >= 500 ? "Ett serverfel uppstod" : error.message }, status);
  }
});
