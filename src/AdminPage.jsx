import { useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { adminApi, publishableKey } from "./api";

// Production fallback stays on the existing Vercel origin until an explicit build configuration is set.
const ownerRedirect = (() => {
  const value = import.meta.env.VITE_HJALMAR_ORIGIN || "https://hjalmar.vercel.app";
  const parsed = new URL(value);
  if (parsed.protocol !== "https:" || parsed.origin !== value || parsed.hostname.includes("*") || parsed.port) {
    throw new Error("Ogiltig HJALMAR-domän i byggkonfigurationen");
  }
  return parsed.origin + "/";
})();
const auth = createClient("https://uzufirmyjsizifnpbewe.supabase.co", publishableKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const blank = { organizationId: "", name: "", loginName: "", pin: "", propertyLimit: 1, registration_number: "", contact_name: "", contact_email: "", contact_phone: "", billing_address: "", billing_postcode: "", billing_city: "" };
const blankProperty = { organizationId: "", city: "", address: "", postcode: "" };
const fieldStyle = { display: "grid", gap: 5, fontSize: 14, fontWeight: 650 };
const inputStyle = { width:"100%", minHeight:46, padding:"10px 12px", borderRadius:10, border:"1px solid #879eb4", fontSize:16 };
const primary = { minHeight:48, border:0, borderRadius:11, background:"var(--brand)", color:"white", fontWeight:750, padding:"10px 16px", cursor:"pointer" };
const secondary = { ...primary, background:"var(--tint)", color:"var(--brand-dark)", border:"1px solid var(--line)" };

export default function AdminPage({ setView }) {
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [activation,setActivation]=useState(false);
  const [accessToken,setAccessToken]=useState("");
  const [data,setData]=useState({ organizations:[],houses:[] });
  const [form,setForm]=useState(blank);
  const [property,setProperty]=useState(blankProperty);
  const [resetId,setResetId]=useState("");
  const [resetPin,setResetPin]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  function change(key,value){setForm(prev=>({...prev,[key]:value}));}
  async function login(e){
    e.preventDefault(); if(busy)return;
    setBusy(true);setError("");setMessage("");
    try{
      if(activation){
        if(password.length<12)throw new Error("Välj ett lösenord med minst 12 tecken.");
        const result=await auth.auth.signUp({email:email.trim(),password,options:{emailRedirectTo:ownerRedirect}});
        if(result.error)throw new Error("Aktivering misslyckades: "+result.error.message);
        setActivation(false);
        setMessage("Kontrollera din inkorg och bekräfta e-postadressen. Logga sedan in här. Endast den förgodkända ägaren får administratörsbehörighet.");
        return;
      }
      const result=await auth.auth.signInWithPassword({email:email.trim(),password});
      if(result.error||!result.data.session)throw new Error("Inloggningen misslyckades.");
      const token=result.data.session.access_token;
      const list=await adminApi("adminList",token);
      setData(list);setAccessToken(token);
    }catch(e){setError(e.message);await auth.auth.signOut({scope:"local"});}
    finally{setPassword("");setBusy(false);}
  }
  async function logout(){
    setAccessToken("");setData({organizations:[],houses:[]});setForm(blank);setProperty(blankProperty);setMessage("");setError("");
    await auth.auth.signOut({scope:"local"});setView("start");
  }
  async function refresh(fallback){
    try{setData(await adminApi("adminList",accessToken));}catch{setMessage(fallback+" Logga in igen för att hämta listan.");}
  }
  async function saveCustomer(e){
    e.preventDefault();if(busy)return;
    setBusy(true);setMessage("");setError("");
    try{
      const result=await adminApi("adminSaveCustomer",accessToken,{...form,propertyLimit:Number(form.propertyLimit)});
      const msg=form.organizationId?"Kunduppgifterna är uppdaterade.":"Kunden är skapad och kan logga in och själv lägga till fastigheter.";
      setMessage(msg);setForm(blank);
      setProperty({...blankProperty,organizationId:result.id});
      await refresh(msg);
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  function editCustomer(o){
    setForm({...blank,...Object.fromEntries(Object.keys(blank).filter(k=>k in o).map(k=>[k,o[k]??""])),organizationId:o.id,loginName:o.login_name,propertyLimit:o.property_limit});
    setError("");setMessage("");
    window.requestAnimationFrame(()=>document.getElementById("customer-form")?.scrollIntoView({behavior:"smooth",block:"start"}));
  }
  async function addProperty(e){
    e.preventDefault();if(busy)return;
    setBusy(true);setMessage("");setError("");
    try{
      await adminApi("adminAddProperty",accessToken,property);
      setMessage("Fastigheten är tillagd.");setProperty({...blankProperty,organizationId:property.organizationId});
      await refresh("Fastigheten är tillagd.");
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function lifecycle(action,org,payload){
    if(busy)return;
    const prompt=action==="adminSetCustomerActive"?(payload.active?"Återaktivera kunden?":"Pausa tjänsten? Kundens användare loggas ut. Inga bokningar raderas."):"Återställ kundens hyresvärds-PIN? Alla dess hyresvärdssessioner loggas ut.";
    if(!window.confirm(prompt))return;
    setBusy(true);setError("");setMessage("");
    try{
      await adminApi(action,accessToken,{organizationId:org.id,...payload});
      setMessage(action==="adminSetCustomerActive"?(payload.active?"Kunden är återaktiverad.":"Kundens tjänst är pausad."):"PIN-koden är uppdaterad. Dela den säkert med rätt kund.");
      setResetId("");setResetPin("");
      try{setData(await adminApi("adminList",accessToken));}catch{setMessage("Ändringen är sparad. Logga in igen för att hämta listan.");}
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  function field(key,label,props={}){
    return <label style={fieldStyle}>{label}<input style={inputStyle} value={form[key]} onChange={e=>change(key,e.target.value)} disabled={busy} {...props}/></label>;
  }
  function propertyField(key,label,props={}){
    return <label style={fieldStyle}>{label}<input style={inputStyle} value={property[key]} onChange={e=>setProperty(prev=>({...prev,[key]:e.target.value}))} required disabled={busy} {...props}/></label>;
  }
  const count=id=>data.houses.filter(h=>h.organization_id===id).length;
  const propertyCustomer=data.organizations.find(o=>o.id===property.organizationId);
  const canAdd=propertyCustomer?.active&&count(propertyCustomer.id)<propertyCustomer.property_limit;
  return <section style={{maxWidth:820,margin:"0 auto",padding:"22px 14px"}}>
    <div className="hj-card" style={{padding:"clamp(16px,4vw,28px)",display:"grid",gap:16}}>
      <div>
        <p className="hj-kicker">HJALMAR · Ägarportal</p>
        <h1 style={{margin:0,fontSize:"clamp(1.6rem,4vw,2.2rem)"}}>Systemadministration</h1>
        <p style={{color:"var(--muted)",marginBottom:0}}>{accessToken?"Hantera kunder och fastigheter.":"Endast särskilt inbjudna systemadministratörer."}</p>
      </div>
      {error&&<p role="alert" style={{padding:12,borderRadius:8,background:"#fee2e2",color:"#991b1b"}}>{error}</p>}
      {message&&<p role="status" style={{padding:12,borderRadius:8,background:"#dcfce7",color:"#166534"}}>{message}</p>}
      {!accessToken?<form onSubmit={login} style={{display:"grid",gap:14}}>
        <label style={fieldStyle}>E-post<input type="email" autoComplete="username" style={inputStyle} value={email} onChange={e=>setEmail(e.target.value)} required disabled={busy}/></label>
        <label style={fieldStyle}>Lösenord<input type="password" autoComplete={activation?"new-password":"current-password"} minLength={activation?12:undefined} style={inputStyle} value={password} onChange={e=>setPassword(e.target.value)} required disabled={busy}/></label>
        <button style={primary} disabled={busy}>{busy?"Arbetar…":activation?"Skapa ägarkonto":"Logga in"}</button>
        <button type="button" style={secondary} disabled={busy} onClick={()=>{setActivation(v=>!v);setPassword("");setError("");setMessage("");}}>{activation?"Tillbaka till inloggning":"Aktivera inbjudet ägarkonto"}</button>
        <button type="button" style={secondary} onClick={()=>setView("start")} disabled={busy}>Tillbaka</button>
      </form>:<>
        <div style={{display:"flex",gap:16,flexWrap:"wrap"}}>
          <div><strong style={{fontSize:24}}>{data.organizations.length}</strong><div>Kunder</div></div>
          <div><strong style={{fontSize:24}}>{data.houses.length}</strong><div>Fastigheter</div></div>
        </div>
        <div style={{display:"grid",gap:10}}>
          <h2 style={{marginBottom:0,fontSize:19}}>Registrerade kunder</h2>
          {data.organizations.map(o=><div key={o.id} style={{border:"1px solid var(--line)",borderRadius:11,padding:12}}>
            <div style={{display:"flex",justifyContent:"space-between",gap:10}}><strong>{o.name}</strong><span style={{fontSize:13,color:o.active?"#166534":"#92400e"}}>{o.active?"Aktiv":"Pausad"}</span></div><div style={{color:"var(--muted)",fontSize:13}}>Inloggning: {o.login_name}</div>
            <p style={{fontWeight:650,margin:"10px 0 4px"}}>{count(o.id)} av {o.property_limit} fastigheter</p>
            {o.contact_name&&<div style={{fontSize:13,color:"var(--muted)"}}>{o.contact_name}{o.contact_email?" · "+o.contact_email:""}</div>}
            <ul style={{paddingLeft:20}}>{data.houses.filter(h=>h.organization_id===o.id).map(h=><li key={h.id}>{h.address}, {h.postcode? h.postcode+" ":""}{h.city}</li>)}</ul>
            <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
              <button type="button" style={secondary} disabled={busy} onClick={()=>editCustomer(o)}>Redigera kund</button>
              <button type="button" style={secondary} disabled={busy} onClick={()=>lifecycle("adminSetCustomerActive",o,{active:!o.active})}>{o.active?"Pausa kund":"Återaktivera"}</button>
              <button type="button" style={secondary} disabled={busy} onClick={()=>{setResetId(resetId===o.id?"":o.id);setResetPin("");}}>Återställ PIN</button>
            </div>
            {resetId===o.id&&<form style={{display:"grid",gap:8,marginTop:10}} onSubmit={e=>{e.preventDefault();lifecycle("adminResetCustomerPin",o,{pin:resetPin});}}>
              <label style={fieldStyle}>Ny hyresvärds-PIN (8 siffror)<input style={inputStyle} type="password" inputMode="numeric" pattern="[0-9]{8}" maxLength={8} required value={resetPin} onChange={e=>setResetPin(e.target.value)} autoComplete="new-password"/></label>
              <button style={primary} disabled={busy}>Spara ny PIN</button>
            </form>}
          </div>)}
        </div>
        <form id="customer-form" onSubmit={saveCustomer} style={{display:"grid",gap:12,borderTop:"1px solid var(--line)",paddingTop:14,scrollMarginTop:20}}>
          <h2 style={{margin:0,fontSize:19}}>{form.organizationId?"Redigera kund":"Skapa kund"}</h2>
          {field("name","Kund- / företagsnamn",{maxLength:150,required:true})}
          {field("registration_number","Organisationsnummer (valfritt)",{maxLength:40})}
          {field("contact_name","Kontaktperson (valfritt)",{maxLength:150})}
          {field("contact_email","Kontaktmejl (valfritt)",{type:"email",maxLength:254})}
          {field("contact_phone","Telefon (valfritt)",{type:"tel",maxLength:50})}
          <h3 style={{fontSize:16,margin:"6px 0 0"}}>Faktureringsuppgifter</h3>
          {field("billing_address","Faktureringsadress (valfritt)",{maxLength:180})}
          {field("billing_postcode","Postnummer (valfritt)",{maxLength:16})}
          {field("billing_city","Faktureringsort (valfritt)",{maxLength:120})}
          <h3 style={{fontSize:16,margin:"6px 0 0"}}>Abonnemang och åtkomst</h3>
          {field("propertyLimit","Max antal fastigheter",{type:"number",min:Math.max(1,form.organizationId?count(form.organizationId):1),max:1000,step:1,required:true})}
          <p style={{fontSize:13,margin:0,color:"var(--muted)"}}>Kunden kan själv lägga till fastigheter upp till denna gräns. Ingen automatisk debitering.</p>
          {!form.organizationId?<>{field("loginName","Unikt inloggningsnamn",{maxLength:150,autoComplete:"off",required:true})}
            {field("pin","Tillfällig hyresvärds-PIN (8 siffror)",{type:"password",inputMode:"numeric",pattern:"[0-9]{8}",maxLength:8,autoComplete:"new-password",required:true})}
            <p style={{fontSize:13,color:"var(--muted)",margin:0}}>Lämna inloggningsnamn och PIN till kunden via en säker kanal. Ingen automatisk e-post skickas.</p>
          </>:<p style={{fontSize:13,color:"var(--muted)",margin:0}}>Inloggningsnamn: {form.loginName}. PIN återställs separat.</p>}
          <button type="submit" style={primary} disabled={busy}>{busy?"Sparar…":form.organizationId?"Spara kunduppgifter":"Skapa kund"}</button>
          {form.organizationId&&<button type="button" style={secondary} disabled={busy} onClick={()=>setForm(blank)}>Avbryt redigering</button>}
        </form>
        <form onSubmit={addProperty} style={{display:"grid",gap:12,borderTop:"1px solid var(--line)",paddingTop:14}}>
          <h2 style={{margin:0,fontSize:19}}>Lägg till fastighet åt kund</h2>
          <label style={fieldStyle}>Kund<select style={inputStyle} value={property.organizationId} onChange={e=>setProperty(prev=>({...prev,organizationId:e.target.value}))} required disabled={busy}>
            <option value="">Välj kund</option>{data.organizations.filter(o=>o.active).map(o=><option key={o.id} value={o.id}>{o.name} ({count(o.id)}/{o.property_limit})</option>)}
          </select></label>
          {propertyField("city","Fastighetens ort",{maxLength:120})}
          {propertyField("address","Fastighetens gatuadress",{maxLength:180})}
          {propertyField("postcode","Fastighetens postnummer",{inputMode:"numeric",pattern:"[0-9]{3} ?[0-9]{2}",maxLength:6})}
          {propertyCustomer&&!canAdd&&<p role="status" style={{fontSize:13,color:"var(--muted)",margin:0}}>Kundens fastighetsgräns är uppnådd. Ändra den under Redigera kund.</p>}
          <button type="submit" style={{...primary,opacity:canAdd?1:.55}} disabled={busy||!canAdd}>{busy?"Sparar…":"Skapa fastighet"}</button>
        </form>
        <button style={secondary} onClick={logout} disabled={busy}>Logga ut</button>
      </>}
    </div>
  </section>;
}
