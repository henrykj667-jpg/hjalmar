import { useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { adminApi, publishableKey } from "./api";

const auth = createClient("https://uzufirmyjsizifnpbewe.supabase.co", publishableKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const blank = { organizationId: "", name: "", loginName: "", pin: "", city: "", address: "" };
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
        const result=await auth.auth.signUp({email:email.trim(),password,options:{emailRedirectTo:"https://hjalmar.vercel.app/"}});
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
    setAccessToken("");setData({organizations:[],houses:[]});setForm(blank);setMessage("");setError("");
    await auth.auth.signOut({scope:"local"});setView("start");
  }
  async function create(e){
    e.preventDefault();if(busy)return;
    setBusy(true);setMessage("");setError("");
    try{
      await adminApi("adminAddHouse",accessToken,form);
      setMessage(form.organizationId?"Fastigheten är tillagd.":"Kund och första fastighet är skapade. Kunden kan logga in med inloggningsnamnet och sin PIN.");
      setForm(blank);
      try{setData(await adminApi("adminList",accessToken));}catch{setMessage("Fastigheten är skapad. Listan kunde inte uppdateras – logga in igen.");}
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
    return <label style={fieldStyle}>{label}<input style={inputStyle} value={form[key]} onChange={e=>change(key,e.target.value)} required disabled={busy} {...props}/></label>;
  }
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
            <ul style={{paddingLeft:20}}>{data.houses.filter(h=>h.organization_id===o.id).map(h=><li key={h.id}>{h.address}, {h.city}</li>)}</ul>
            <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
              <button type="button" style={secondary} disabled={busy} onClick={()=>lifecycle("adminSetCustomerActive",o,{active:!o.active})}>{o.active?"Pausa kund":"Återaktivera"}</button>
              <button type="button" style={secondary} disabled={busy} onClick={()=>{setResetId(resetId===o.id?"":o.id);setResetPin("");}}>Återställ PIN</button>
            </div>
            {resetId===o.id&&<form style={{display:"grid",gap:8,marginTop:10}} onSubmit={e=>{e.preventDefault();lifecycle("adminResetCustomerPin",o,{pin:resetPin});}}>
              <label style={fieldStyle}>Ny hyresvärds-PIN (8 siffror)<input style={inputStyle} type="password" inputMode="numeric" pattern="[0-9]{8}" maxLength={8} required value={resetPin} onChange={e=>setResetPin(e.target.value)} autoComplete="new-password"/></label>
              <button style={primary} disabled={busy}>Spara ny PIN</button>
            </form>}
          </div>)}
        </div>
        <form onSubmit={create} style={{display:"grid",gap:12,borderTop:"1px solid var(--line)",paddingTop:12}}>
          <h2 style={{marginBottom:0,fontSize:19}}>Lägg till fastighet</h2>
          <label style={fieldStyle}>Kund<select style={inputStyle} value={form.organizationId} onChange={e=>change("organizationId",e.target.value)} disabled={busy}>
            <option value="">Ny kund</option>{data.organizations.filter(o=>o.active).map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
          </select></label>
          {!form.organizationId&&<>
            {field("name","Kundnamn",{maxLength:150})}
            {field("loginName","Unikt inloggningsnamn",{maxLength:150,autoComplete:"off"})}
            {field("pin","Tillfällig hyresvärds-PIN (8 siffror)",{type:"password",inputMode:"numeric",pattern:"[0-9]{8}",maxLength:8,autoComplete:"new-password"})}
            <p style={{fontSize:13,color:"var(--muted)",margin:0}}>Lämna PIN-koden till rätt kund via en säker kanal. Ingen automatisk e-post skickas.</p>
          </>}
          {field("city","Ort",{maxLength:120})}
          {field("address","Gatuadress",{maxLength:180})}
          <button type="submit" style={primary} disabled={busy}>{busy?"Sparar…":"Skapa fastighet"}</button>
        </form>
        <button style={secondary} onClick={logout} disabled={busy}>Logga ut</button>
      </>}
    </div>
  </section>;
}
