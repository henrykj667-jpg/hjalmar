import { useState, useEffect, Fragment } from "react";
import { api, getSessionToken, setSessionToken } from "./api";
import AdminPage from "./AdminPage";

import { getLocalDateString, loadUpcomingBookingGroups } from "./upcomingBookings.js";

function getFriendlyBookingDate(dateString) {
  const bookingDate = new Date(`${dateString}T12:00:00`);
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const daysAway = Math.round((bookingDate - today) / 86400000);

  if (daysAway === 0) return "Idag";
  if (daysAway === 1) return "Imorgon";

  return bookingDate.toLocaleDateString("sv-SE", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

export default function App() {
 const [view, setView] = useState("start");
 const [loggedInTenant, setLoggedInTenant] = useState(null);
 const [currentHouse, setCurrentHouse] = useState(null);
  const [landlordHouses, setLandlordHouses] = useState([]);
  const [landlordCustomer, setLandlordCustomer] = useState(null);
const [selectedLandlordHouse, setSelectedLandlordHouse] = useState(null);
  useEffect(() => {
    if (!getSessionToken()) return;
    api("me").then((data) => {
      if (data.role === "tenant") { setLoggedInTenant(data.tenant); setCurrentHouse(data.house); setView("tenantHome"); }
      else { setLandlordHouses(data.houses); setLandlordCustomer(data.customer??null); setView("landlordHome"); }
    }).catch(() => { setSessionToken(null); setView("start"); });
  }, []);
  useEffect(() => {
    const handleBack = () => setView("start");
    window.addEventListener("popstate", handleBack);
    return () => window.removeEventListener("popstate", handleBack);
  }, []);

  return (
    <div className="hj-app">
      <AppHeader view={view} setView={setView} />
      <main id="hjalmar-content">
      {view === "start" && <StartPage setView={setView} />}

      {view === "tenant" && (
        <TenantLogin
          setView={setView}
          setLoggedInTenant={setLoggedInTenant}
          setCurrentHouse={setCurrentHouse}
        />
      )}

      {view === "tenantHome" && (
        <TenantHome
          key={`${currentHouse.id}:${loggedInTenant.id}`}
          setView={setView}
          tenant={loggedInTenant}
          house={currentHouse}
        />
      )}

{view === "manual" && <ManualPage setView={setView} />}

      {view === "booking" && (
        <BookingPage
          setView={setView}
          tenant={loggedInTenant}
          house={currentHouse}
        />
      )}

      {view === "landlord" && (
        <LandlordLogin
          setView={setView}
          setLandlordHouses={setLandlordHouses}
          setLandlordCustomer={setLandlordCustomer}
        />
      )}

      {view === "landlordHome" && (
  <LandlordHome
    setView={setView}
    houses={landlordHouses}
    setHouses={setLandlordHouses}
    customer={landlordCustomer}
    setCustomer={setLandlordCustomer}
    setSelectedLandlordHouse={setSelectedLandlordHouse}
  />
)}

{view === "houseDetails" && (
  <LandlordHousePage
    setView={setView}
    house={selectedLandlordHouse}
    onHouseUpdate={updated => {
      setSelectedLandlordHouse(old => ({ ...old, ...updated }));
      setLandlordHouses(old => old.map(h => h.id === selectedLandlordHouse.id ? { ...h, ...updated } : h));
    }}
  />
)}

      {view === "admin" && <AdminPage setView={setView} />}
      </main>
    </div>
  );
}

function Icon({ name }) {
  const shapes = {
    wash: <><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 8h18M7 5.5h.01M10 5.5h.01"/><circle cx="12" cy="14" r="4"/><path d="M8.6 14.8c1-.7 2.2-.8 3.4-.2 1.2.6 2.4.5 3.4-.2"/></>,
    person: <><circle cx="12" cy="7" r="3.3"/><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2"/></>,
    house: <><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h1m4 0h1m-6 4h1m4 0h1m-6 4h1m4 0h1m-4 6v-3h2v3"/></>,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4m8-4v4m-9 7h1m4 0h1m4 0h1m-11 3h1m4 0h1"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    trash: <><path d="M3 6h18m-2 0-1 14H6L5 6m4 0V3h6v3m-5 3v7m4-7v7"/></>,
  };
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shapes[name]}</svg>;
}

function useAccessibleDialogs(dialogKey) {
  useEffect(() => {
    const dialogs = [...document.querySelectorAll(".hj-dialog[role='dialog']")];
    const dialog = dialogs.at(-1);
    if (!dialog) return undefined;
    const previouslyFocused = document.activeElement;
    const focusables = () => [...dialog.querySelectorAll("button:not(:disabled), select:not(:disabled), input:not(:disabled)")];
    const dismiss = [...focusables()].reverse().find((element) => /^(Avbryt|Behåll bokningen|OK|Klart)$/.test(element.textContent.trim()));
    const frame = requestAnimationFrame(() => (dismiss || focusables()[0])?.focus());
    function keepFocus(event) {
      if (event.key === "Escape" && dismiss && !dismiss.disabled) {
        event.preventDefault();
        dismiss.click();
      } else if (event.key === "Tab") {
        const controls = focusables();
        if (!controls.length) { event.preventDefault(); return; }
        const first = controls[0];
        const last = controls.at(-1);
        if (!dialog.contains(document.activeElement) || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    }
    document.addEventListener("keydown", keepFocus);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", keepFocus);
      if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) previouslyFocused.focus();
    };
  }, [dialogKey]);
}

function AppHeader({ view, setView }) {
  return (
    <header className="hj-header">
      <div className="hj-header-inner">
        <span className="hj-brand"><span className="hj-mark"><Icon name="wash" /></span>HJALMAR</span>
        {["tenantHome", "booking", "manual"].includes(view) && (
          <nav className="hj-nav" aria-label="Hyresgästens navigation">
            <button type="button" aria-current={view === "tenantHome" ? "page" : undefined} onClick={() => setView("tenantHome")}>Översikt</button>
            <button type="button" aria-current={view === "booking" ? "page" : undefined} onClick={() => setView("booking")}>Boka</button>
          </nav>
        )}
      </div>
    </header>
  );
}

function StartPage({ setView }) {
  return (
    <div className="hj-landing">
      <div className="hj-landing-grid">
        <section className="hj-cover" aria-labelledby="hj-home-title">
          <div className="hj-kicker"><Icon name="calendar" /> Digital tvättstugebokning</div>
          <h1 id="hj-home-title">Boka tvättstugan, enkelt.</h1>
          <p>Hitta en ledig tid och se dina bokningar. Direkt i mobilen.</p>
        </section>
        <section className="hj-access" aria-labelledby="hj-access-title">
          <div className="hj-kicker">Kom igång</div>
          <h2 id="hj-access-title">Logga in</h2>
          <p>Välj hur du vill använda HJALMAR.</p>
          <div className="hj-access-actions">
            <button className="hj-role hj-prominent" onClick={() => { window.history.pushState({}, ""); setView("tenant"); }}>
              <Icon name="person" /><span>Hyresgäst</span>
            </button>
            <button className="hj-role" onClick={() => { window.history.pushState({}, ""); setView("landlord"); }}>
              <Icon name="house" /><span>Hyresvärd</span>
            </button>
            <button className="hj-admin hj-secondary" style={backButton} onClick={() => { window.history.pushState({}, ""); setView("admin"); }}>
              <Icon name="lock" /> Admin
            </button>
          </div>
        </section>
      </div>
      <footer className="hj-footer">HJALMAR · Din digitala tvättstuga</footer>
    </div>
  );
}

function TenantLogin({ setView, setLoggedInTenant, setCurrentHouse }) {
  const [city, setCity] = useState(() => localStorage.getItem("hjalmarCity") || "");
  const [address, setAddress] = useState(() => localStorage.getItem("hjalmarAddress") || "");
  const [name, setName] = useState(() => localStorage.getItem("hjalmarTenantName") || "");
  const [pin, setPin] = useState("");
  const [feedback, setFeedback] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <div style={pageContainer}>
      <div className="hj-card" style={card}>
        <h2 style={pageTitle}>Hyresgäst</h2>
        <p style={pageText}>Logga in till din tvättstuga.</p>

        <label className="hj-field"><span className="hj-field-label">Stad</span>
<input style={inputStyle} placeholder="Stad"
          value={city}
          onChange={(e) => setCity(e.target.value)} id="hj-login-city" />
</label>

        <label className="hj-field"><span className="hj-field-label">Adress</span>
<input style={inputStyle} placeholder="Adress"
          value={address}
          onChange={(e) => setAddress(e.target.value)} id="hj-login-street" />
</label>

<label className="hj-field"><span className="hj-field-label">Namn</span>
<input style={inputStyle} placeholder="Namn"
  value={name}
  onChange={(e) => setName(e.target.value)} id="hj-login-name" />
</label>

        <label className="hj-field"><span className="hj-field-label">PIN-kod</span>
<input style={inputStyle} placeholder="PIN-kod"
          type="password"
          inputMode="numeric"
          maxLength="4"
          value={pin}
          onChange={(e) => setPin(e.target.value)} id="hj-login-pin" />
</label>

        <button
          style={primaryButton}
          className="hj-primary"
          aria-busy={pending}
          disabled={pending}
          onClick={async () => {
            if (pending) return;
            setFeedback("");
            setPending(true);
            try {
              const result = await api("loginTenant", { city, address, name, pin });
              localStorage.setItem("hjalmarCity", city.trim());
              localStorage.setItem("hjalmarAddress", address.trim());
              localStorage.setItem("hjalmarTenantName", name.trim());
              setSessionToken(result.token); setLoggedInTenant(result.tenant); setCurrentHouse(result.house); setView("tenantHome");
            } catch (error) { setFeedback(error.message); } finally { setPending(false); }
          }}
        >
          {pending ? "Loggar in…" : "Logga in"}
        </button>
        {feedback && <p className="hj-feedback" role="alert">{feedback}</p>}

        <button style={backButton} onClick={() => setView("start")}>
          ← Tillbaka
        </button>
      </div>
    </div>
  );
}

function TenantHome({ setView, tenant, house }) {
  const [bookingGroups, setBookingGroups] = useState({ ownBookings: [], occupiedBookings: [] });
  const [upcomingStatus, setUpcomingStatus] = useState("loading");
  const [homeFeedback, setHomeFeedback] = useState(null);

  useEffect(() => {
    let current = true;
    loadUpcomingBookingGroups(api, house.id, tenant.id)
      .then(groups => { if (current) { setBookingGroups(groups); setUpcomingStatus("ready"); } })
      .catch(() => { if (current) { setBookingGroups({ ownBookings: [], occupiedBookings: [] }); setUpcomingStatus("error"); } });
    return () => { current = false; };
  }, [house.id, tenant.id]);

  async function loadUpcomingBookings() {
    setUpcomingStatus("loading");
    try {
      setBookingGroups(await loadUpcomingBookingGroups(api, house.id, tenant.id));
      setUpcomingStatus("ready");
    } catch {
      setBookingGroups({ ownBookings: [], occupiedBookings: [] });
      setUpcomingStatus("error");
    }
  }

  async function cancelUpcomingBooking(bookingId) {
    if (!window.confirm("Vill du verkligen avboka tiden?")) return;

    setHomeFeedback(null);
    try { await api("cancelBooking", { bookingId }); } catch (error) { setHomeFeedback({ error: error.message }); return; }

    await loadUpcomingBookings();
    setHomeFeedback({ message: "Tvättiden är avbokad." });
  }

  const [nextBooking, ...laterBookings] = bookingGroups.ownBookings;
  const { occupiedBookings } = bookingGroups;

  function renderBookingCard(booking, featured = false) {
    const isMine = booking.tenant_id === tenant.id;
    const bookingDate = new Date(`${booking.date}T12:00:00`);
    const day = bookingDate.getDate();
    const month = bookingDate
      .toLocaleDateString("sv-SE", { month: "short" })
      .replace(".", "")
      .toUpperCase();

    return (
      <article className="hj-booking-card" data-own={isMine} data-featured={featured}>
        <div className="hj-date-badge" aria-hidden="true"><strong>{day}</strong><small>{month}</small></div>
        <div className="hj-booking-meta">
          <div className="hj-detail">{getFriendlyBookingDate(booking.date)}</div>
          <div className="hj-time">{booking.start_time.slice(0, 5)}–{booking.end_time.slice(0, 5)}</div>
          <div className="hj-detail">{isMine ? "Din bokning" : (booking.display_name || "Upptagen")}</div>
          {isMine && <button className="hj-warning-button" style={{ marginTop: 8 }} onClick={() => cancelUpcomingBooking(booking.id)}>Avboka</button>}
        </div>
      </article>
    );
  }

  return (
    <div style={pageContainer}>
      <div className="hj-card" style={card}>
        <div className="hj-page-intro">
          <span className="hj-kicker">Din tvättstuga</span>
          <h2 style={pageTitle}>Välkommen {tenant?.name}</h2>
          <p>{house?.address}, {house?.city}</p>
        </div>
        <h3 style={{ marginBottom: 0 }}>Din nästa tvättid</h3>

        {upcomingStatus === "loading" ? <p role="status" className="hj-status">Hämtar kommande tvättider…</p>
          : upcomingStatus === "error" ? <p role="alert" className="hj-feedback">Det gick inte att hämta kommande tvättider.</p>
          : nextBooking ? renderBookingCard(nextBooking, true)
          : <div className="hj-empty">Du har ingen kommande bokad tvättid.</div>}
        {homeFeedback?.error && <p className="hj-feedback" role="alert">{homeFeedback.error}</p>}
        {homeFeedback?.message && <p className="hj-status" role="status">{homeFeedback.message}</p>}
        <button className="hj-primary" style={primaryButton} onClick={() => setView("booking")}>
          + Boka ny tvättid
        </button>

        {upcomingStatus === "ready" && laterBookings.length > 0 && (
          <>
            <h3 style={{ marginBottom: 0, fontSize: "16px", color: "#334155" }}>
              Fler egna bokningar
            </h3>
            {laterBookings.map((booking) => (
              <Fragment key={booking.id}>{renderBookingCard(booking)}</Fragment>
            ))}
          </>
        )}


        {upcomingStatus === "ready" && (
          <>
            <h3 style={{ marginBottom: 0, fontSize: "16px", color: "#334155" }}>Övriga bokade tvättider</h3>
            {occupiedBookings.length ? occupiedBookings.map(booking => (
              <Fragment key={booking.id}>{renderBookingCard(booking)}</Fragment>
            )) : <div className="hj-empty">Inga andra kommande bokade tider visas.</div>}
          </>
        )}

        <button
  style={primaryButton}
  onClick={() => setView("manual")}
>
  Hjälp och instruktioner
</button>

<button
  style={backButton}
  onClick={() => {
    api("logout").catch(() => {}); setSessionToken(null);
    setView("start");
  }}
>
  Logga ut
</button>
      </div>
    </div>
  );
}

function BookingPage({ setView, tenant, house }) {
  const today = getLocalDateString();
  const [selectedDate, setSelectedDate] = useState(today);
  const [bookings, setBookings] = useState([]);
  const [monthBookings, setMonthBookings] = useState([]);
  const [bookingConfirmation, setBookingConfirmation] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelConfirmation, setCancelConfirmation] = useState(null);
  const [recurringSlot, setRecurringSlot] = useState(null);
  const [recurringFrequency, setRecurringFrequency] = useState(1);
  const [recurringCount, setRecurringCount] = useState(4);
  const [recurringSaving, setRecurringSaving] = useState(false);
  const [recurringResult, setRecurringResult] = useState(null);
  const [bookingFeedback, setBookingFeedback] = useState("");
  const [loadingDate, setLoadingDate] = useState(null);
  const [dialogFeedback, setDialogFeedback] = useState("");
  useAccessibleDialogs(recurringSlot ? "repeat" : recurringResult ? "repeat-result" : cancelTarget ? "cancel" : cancelConfirmation ? "cancel-result" : bookingConfirmation ? "book-result" : null);

  const washSlots = house?.wash_slots || [
    { start: "07:00", end: "14:00" },
    { start: "14:00", end: "21:00" },
  ];

  const firstDay = new Date(selectedDate.slice(0, 7) + "-01").getDay();
  const emptyDays = firstDay === 0 ? 6 : firstDay - 1;
  const daysInMonth = new Date(
    Number(selectedDate.slice(0, 4)),
    Number(selectedDate.slice(5, 7)),
    0
  ).getDate();

  useEffect(() => {
    const monthStart = selectedDate.slice(0, 8) + "01";
    const monthEnd = selectedDate.slice(0, 8) + String(daysInMonth).padStart(2, "0");
    let current = true;
    setLoadingDate(null);
    setBookingFeedback("");
    Promise.all([
      api("listBookings", { houseId: house.id, date: selectedDate }),
      api("listBookings", { houseId: house.id, from: monthStart, to: monthEnd }),
    ]).then(([day, month]) => {
      if (!current) return;
      setBookings(day.bookings);
      setMonthBookings(month.bookings);
    }).catch(() => {
      if (!current) return;
      setBookings([]);
      setMonthBookings([]);
      setBookingFeedback("Det gick inte att hämta tvättider. Prova att välja datum igen.");
    }).finally(() => { if (current) setLoadingDate(selectedDate); });
    return () => { current = false; };
  }, [selectedDate, daysInMonth, house.id]);

  async function loadBookings() {
    try { const { bookings } = await api("listBookings", { houseId: house.id, date: selectedDate }); setBookings(bookings); } catch { setBookings([]); }
  }

  async function loadMonthBookings() {
    const monthStart = selectedDate.slice(0, 8) + "01";
    const monthEnd = selectedDate.slice(0, 8) + String(daysInMonth).padStart(2, "0");

    try { const { bookings } = await api("listBookings", { houseId: house.id, from: monthStart, to: monthEnd }); setMonthBookings(bookings); } catch { setMonthBookings([]); }
  }

  async function bookSlot(startTime, endTime) {
    setBookingFeedback("");
    try { await api("book", { date: selectedDate, start: startTime, end: endTime }); }
    catch (error) { setBookingFeedback(error.message); return; }

    await loadBookings();
    await loadMonthBookings();
    setBookingConfirmation({ date: selectedDate, startTime, endTime });
  }

  async function bookRecurringSlot() {
    if (!recurringSlot || recurringSaving) return;
    setRecurringSaving(true);
    setDialogFeedback("");
    try {
      const start = new Date(selectedDate + "T12:00:00");
      const dates = Array.from({ length: recurringCount }, (_, i) => {
        const day = new Date(start);
        day.setDate(start.getDate() + i * recurringFrequency * 7);
        return getLocalDateString(day);
      });
      if (new Date(selectedDate + "T" + recurringSlot.end + ":00") <= new Date()) {
        setDialogFeedback("Välj ett tvättpass som inte redan har passerat.");
        return;
      }
      try { await api("book", { dates, start: recurringSlot.start, end: recurringSlot.end }); }
      catch (error) { setDialogFeedback(error.message); return; }
      setRecurringSlot(null);
      setRecurringResult({ dates, start: recurringSlot.start, end: recurringSlot.end });
      await loadBookings();
      await loadMonthBookings();
    } finally {
      setRecurringSaving(false);
    }
  }

  async function cancelBooking(booking) {
    setDialogFeedback("");
    try { await api("cancelBooking", { bookingId: booking.id }); } catch (error) { setDialogFeedback(error.message); return; }

    await loadBookings();
    await loadMonthBookings();
    setCancelTarget(null);
    setCancelConfirmation(booking);
  }

  function changeMonth(monthChange) {
    const currentDate = new Date(selectedDate);
    currentDate.setMonth(currentDate.getMonth() + monthChange);
    currentDate.setDate(1);

    setSelectedDate(currentDate.toISOString().split("T")[0]);
  }

  return (
    <div style={pageContainer}>
      <div className="hj-card" style={card}>
        {recurringSlot && (
          <div className="hj-dialog-layer" style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(15,23,42,.5)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }} onClick={() => !recurringSaving && setRecurringSlot(null)}>
            <div className="hj-dialog" role="dialog" aria-modal="true" aria-labelledby="hj-dialog-repeat" style={{ width: "100%", maxWidth: "360px", background: "white", borderRadius: "24px", padding: "24px", boxShadow: "0 24px 70px rgba(15,23,42,.25)" }} onClick={(e) => e.stopPropagation()}>
              <h2 id="hj-dialog-repeat" style={{ color: "#102f70", textAlign: "center" }}>Återkommande tvättid</h2>
              <p style={{ color: "#64748b", textAlign: "center", fontSize: "14px" }}>Samma veckodag och tid, högst fyra tillfällen. En aktiv bokningsdag per vecka som standard.</p>
              <div style={{ background: "#eff6ff", borderRadius: "14px", padding: "14px", color: "#102f70", marginBottom: "14px" }}>
                <strong>{getFriendlyBookingDate(selectedDate)}</strong>
                <div>{recurringSlot.start}–{recurringSlot.end}</div>
              </div>
              <label style={{ display: "block", color: "#334155", fontWeight: "700" }}>Upprepning</label>
              <select style={inputStyle} value={recurringFrequency} onChange={(e) => setRecurringFrequency(Number(e.target.value))}>
                <option value={1}>Varje vecka</option><option value={2}>Varannan vecka</option>
              </select>
              <label style={{ display: "block", color: "#334155", fontWeight: "700", marginTop: "12px" }}>Antal tillfällen</label>
              <select style={inputStyle} value={recurringCount} onChange={(e) => setRecurringCount(Number(e.target.value))}>
                <option value={2}>2 tillfällen</option><option value={3}>3 tillfällen</option><option value={4}>4 tillfällen</option>
              </select>
              <p style={{ color: "#64748b", fontSize: "12px" }}>Alla tillfällen måste vara lediga och följa veckans bokningsgräns. Hela serien bokas samtidigt. Tiderna kan avbokas var för sig.</p>
              {dialogFeedback && <p className="hj-feedback" role="alert">{dialogFeedback}</p>}
              <button className="hj-primary" style={primaryButton} disabled={recurringSaving} onClick={bookRecurringSlot}>{recurringSaving ? "Bokar…" : "Boka återkommande"}</button>
              <button style={backButton} disabled={recurringSaving} onClick={() => setRecurringSlot(null)}>Avbryt</button>
            </div>
          </div>
        )}
        {recurringResult && (
          <div className="hj-dialog-layer" style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(15,23,42,.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }} onClick={() => setRecurringResult(null)}>
            <div className="hj-dialog" role="dialog" aria-modal="true" aria-labelledby="hj-dialog-repeat-result" style={{ width: "100%", maxWidth: "360px", background: "white", borderRadius: "24px", padding: "24px", textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
              <div style={{ fontSize: "40px", color: "#15803d" }}><Icon name="check" /></div>
              <h2 id="hj-dialog-repeat-result" style={{ color: "#102f70" }}>Tiderna är bokade!</h2>
              <p style={{ color: "#64748b" }}>{recurringResult.dates.length} återkommande tvättider:</p>
              <div style={{ background: "#f8fafc", borderRadius: "14px", padding: "12px", textAlign: "left", color: "#334155" }}>
                {recurringResult.dates.map((date) => <div key={date} style={{ padding: "5px 0" }}>{getFriendlyBookingDate(date)} · {recurringResult.start}–{recurringResult.end}</div>)}
              </div>
              <button style={primaryButton} onClick={() => setRecurringResult(null)}>Klart</button>
            </div>
          </div>
        )}
        {cancelTarget && (
          <div className="hj-dialog-layer" style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(15, 23, 42, 0.48)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }} onClick={() => setCancelTarget(null)}>
            <div className="hj-dialog" role="dialog" aria-modal="true" aria-labelledby="hj-dialog-cancel" style={{ width: "100%", maxWidth: "360px", background: "white", borderRadius: "26px", padding: "28px 24px 22px", textAlign: "center", boxShadow: "0 24px 70px rgba(15, 23, 42, 0.28)" }} onClick={(e) => e.stopPropagation()}>
              <div style={{ width: "68px", height: "68px", margin: "0 auto 16px", borderRadius: "50%", background: "#fee2e2", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "30px" }}><Icon name="trash" /></div>
              <h2 id="hj-dialog-cancel" style={{ margin: "0 0 8px", color: "#102f70", fontSize: "24px" }}>Avboka tvättid?</h2>
              <p style={{ margin: "0 0 18px", color: "#64748b", fontSize: "14px" }}>Tiden blir ledig för andra hyresgäster.</p>
              <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "16px", padding: "14px", marginBottom: "18px" }}>
                <strong style={{ color: "#102f70" }}>{getFriendlyBookingDate(cancelTarget.date)}</strong>
                <div style={{ color: "#334155", marginTop: "5px", fontWeight: "800", fontSize: "18px" }}>{cancelTarget.start_time.slice(0,5)}–{cancelTarget.end_time.slice(0,5)}</div>
              </div>
              {dialogFeedback && <p className="hj-feedback" role="alert">{dialogFeedback}</p>}
              <button onClick={() => cancelBooking(cancelTarget)} style={{ width: "100%", border: "none", borderRadius: "14px", padding: "14px", background: "#dc2626", color: "white", fontSize: "16px", fontWeight: "800", cursor: "pointer", marginBottom: "10px" }}>Avboka tiden</button>
              <button onClick={() => setCancelTarget(null)} style={{ width: "100%", border: "none", borderRadius: "14px", padding: "13px", background: "#f1f5f9", color: "#1f6feb", fontSize: "15px", fontWeight: "800", cursor: "pointer" }}>Behåll bokningen</button>
            </div>
          </div>
        )}

        {cancelConfirmation && (
          <div className="hj-dialog-layer" style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(15, 23, 42, 0.48)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }} onClick={() => setCancelConfirmation(null)}>
            <div className="hj-dialog" role="dialog" aria-modal="true" aria-labelledby="hj-dialog-cancel-result" style={{ width: "100%", maxWidth: "360px", background: "white", borderRadius: "26px", padding: "28px 24px 22px", textAlign: "center", boxShadow: "0 24px 70px rgba(15, 23, 42, 0.28)" }} onClick={(e) => e.stopPropagation()}>
              <div style={{ width: "72px", height: "72px", margin: "0 auto 16px", borderRadius: "50%", background: "linear-gradient(135deg, #dcfce7, #bbf7d0)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "36px", color: "#15803d", fontWeight: "900" }}><Icon name="check" /></div>
              <h2 id="hj-dialog-cancel-result" style={{ margin: "0 0 8px", color: "#102f70", fontSize: "24px" }}>Tvättiden är avbokad!</h2>
              <p style={{ margin: "0 0 18px", color: "#64748b", fontSize: "14px" }}>Tiden är nu ledig och kan bokas av andra.</p>
              <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "16px", padding: "14px", marginBottom: "18px" }}>
                <strong style={{ color: "#102f70" }}>{getFriendlyBookingDate(cancelConfirmation.date)}</strong>
                <div style={{ color: "#334155", marginTop: "5px", fontWeight: "800", fontSize: "18px" }}>{cancelConfirmation.start_time.slice(0,5)}–{cancelConfirmation.end_time.slice(0,5)}</div>
              </div>
              <button onClick={() => setCancelConfirmation(null)} style={{ width: "100%", border: "none", borderRadius: "14px", padding: "14px", background: "linear-gradient(135deg, #1f6feb, #1557b0)", color: "white", fontSize: "16px", fontWeight: "800", cursor: "pointer" }}>OK</button>
            </div>
          </div>
        )}

        {bookingConfirmation && (
          <div
            className="hj-dialog-layer"
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 9999,
              background: "rgba(15, 23, 42, 0.48)",
              backdropFilter: "blur(4px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "20px",
            }}
            onClick={() => setBookingConfirmation(null)}
          >
            <div
              className="hj-dialog" role="dialog" aria-modal="true" aria-labelledby="hj-dialog-booking-result"
              style={{
                width: "100%",
                maxWidth: "360px",
                background: "white",
                borderRadius: "26px",
                padding: "28px 24px 22px",
                textAlign: "center",
                boxShadow: "0 24px 70px rgba(15, 23, 42, 0.28)",
                border: "1px solid rgba(148, 163, 184, 0.22)",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                style={{
                  width: "72px",
                  height: "72px",
                  margin: "0 auto 16px",
                  borderRadius: "50%",
                  background: "linear-gradient(135deg, #dcfce7, #bbf7d0)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "36px",
                  color: "#15803d",
                  fontWeight: "900",
                }}
              >
                <Icon name="check" />
              </div>

              <h2 id="hj-dialog-booking-result" style={{ margin: "0 0 6px", color: "#102f70", fontSize: "24px" }}>
                Tvättid bokad!
              </h2>
              <p style={{ margin: "0 0 20px", color: "#64748b", fontSize: "14px" }}>
                Din bokning är klar.
              </p>

              <div
                style={{
                  background: "linear-gradient(135deg, #eff6ff, #f8fafc)",
                  border: "1px solid #dbeafe",
                  borderRadius: "18px",
                  padding: "16px",
                  marginBottom: "20px",
                  textAlign: "left",
                }}
              >
                <div style={{ fontWeight: "800", color: "#102f70", marginBottom: "7px" }}>
                  {getFriendlyBookingDate(bookingConfirmation.date)}
                </div>
                <div style={{ color: "#334155", marginBottom: "7px", fontWeight: "700" }}>
                  {bookingConfirmation.startTime.slice(0, 5)}–{bookingConfirmation.endTime.slice(0, 5)}
                </div>
                <div style={{ color: "#64748b", fontSize: "14px" }}>
                  {house?.address}{house?.city ? `, ${house.city}` : ""}
                </div>
              </div>

              <button
                style={{
                  width: "100%",
                  border: "none",
                  borderRadius: "14px",
                  padding: "14px 18px",
                  background: "linear-gradient(135deg, #1f6feb, #1557b0)",
                  color: "white",
                  fontSize: "16px",
                  fontWeight: "800",
                  cursor: "pointer",
                  boxShadow: "0 8px 20px rgba(31, 111, 235, 0.24)",
                }}
                onClick={() => setBookingConfirmation(null)}
              >
                Klart
              </button>
            </div>
          </div>
        )}
        <div className="hj-page-intro">
          <span className="hj-kicker">Tvättstugan</span>
          <h2 style={pageTitle}>Välj tvättpass</h2>
          <p>{house?.address}</p>
        </div>

        <label className="hj-field">
          <span className="hj-field-label">Gå till datum</span>
          <input style={inputStyle} type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} />
        </label>

        {house?.notice && (
          <div
            style={{
              background: "#fef3c7",
              padding: "15px",
              borderRadius: "12px",
              marginBottom: "15px",
              whiteSpace: "pre-line",
            }}
          >
            <strong>Meddelande från hyresvärden</strong>
            <br />
            {house.notice}
          </div>
        )}

        <section className="hj-calendar" aria-label="Bokningskalender">
        <div className="hj-calendar-controls">
          <button aria-label="Föregående månad" style={backButton} onClick={() => changeMonth(-1)}>
            ←
          </button>

          <h3 style={{ margin: 0 }}>
            {new Date(selectedDate).toLocaleDateString("sv-SE", {
              month: "long",
              year: "numeric",
            })}
          </h3>

          <button aria-label="Nästa månad" style={backButton} onClick={() => changeMonth(1)}>
            →
          </button>
        </div>

        <div style={calendarHeader}>
          <span>Må</span>
          <span>Ti</span>
          <span>On</span>
          <span>To</span>
          <span>Fr</span>
          <span>Lö</span>
          <span>Sö</span>
        </div>

        <div style={calendarGrid}>
          {[
            ...Array(emptyDays).fill(null),
            ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
          ].map((day, index) => {
            if (!day) {
              return <div key={`empty-${index}`}></div>;
            }

            const date =
              selectedDate.slice(0, 8) + String(day).padStart(2, "0");

            const bookingsForDay = monthBookings.filter(
              (booking) => booking.date === date
            );

const bookingCount = bookingsForDay.length;

const myBooking = bookingsForDay.some(
  (booking) => booking.tenant_id === tenant.id
);



            const isSelected = date === selectedDate;
            const state = myBooking ? "mine" : bookingCount >= washSlots.length ? "full" : bookingCount > 0 ? "partial" : "free";
            const stateLabel = { mine: "Min bokning", full: "Fullbokad", partial: "Delvis bokad", free: "Ledig" }[state];
            const dateLabel = new Date(date + "T12:00:00").toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long" });
            return (
              <button key={date} style={calendarDay} className="hj-calendar-day" data-state={state}
                aria-label={dateLabel + (loadingDate === selectedDate && !bookingFeedback ? ", " + stateLabel : "")}
                aria-pressed={isSelected} aria-current={date === today ? "date" : undefined}
                onClick={() => setSelectedDate(date)}>
                <span>{day}</span>
                <span className="hj-cal-mark" aria-hidden="true">{myBooking ? "✓" : bookingCount > 0 ? bookingCount : "·"}</span>
              </button>
            );
          })}
        </div>

        <div className="hj-calendar-legend" aria-label="Förklaring av kalendern">
          <span className="hj-chip" data-state="free">· Ledig</span>
          <span className="hj-chip" data-state="partial">Delvis bokad</span>
          <span className="hj-chip" data-state="full">Fullbokad</span>
          <span className="hj-chip" data-state="mine">✓ Min bokning</span>
          <span className="hj-chip" data-state="selected">Vald dag</span>
          <span className="hj-chip">◉ Idag</span>
        </div>
        </section>
        {loadingDate !== selectedDate && <p className="hj-status" role="status">Hämtar tvättider…</p>}
        {bookingFeedback && <p className="hj-feedback" role="alert">{bookingFeedback}</p>}

<h3>
  {new Date(selectedDate).toLocaleDateString("sv-SE", {
    day: "numeric",
    month: "long",
    year: "numeric",
  })}
</h3>

        {washSlots.map((slot) => {
          const booked = bookings.find((b) =>
            b.start_time.startsWith(slot.start)
          );

          const state = !booked ? "free" : booked.tenant_id === tenant.id ? "mine" : "full";
          return (
            <div className="hj-slot" key={slot.start}>
              <button className="hj-slot-main" data-state={state} onClick={() => bookSlot(slot.start, slot.end)}>
                <span className="hj-slot-time">{slot.start}–{slot.end}</span>
                <span>{state === "mine" ? "Min bokning" : booked ? (booked.display_name || "Upptagen") : "Ledig"}</span>
              </button>
              <button className="hj-secondary hj-slot-repeat" disabled={Boolean(booked)} style={backButton} onClick={() => { setDialogFeedback(""); setRecurringFrequency(1); setRecurringCount(4); setRecurringSlot(slot); }}>Återkommande tid</button>
            </div>
          );
        })}

        <h3>Dagens bokningar</h3>

        {bookings.map((booking) => (
          <div className="hj-daily-row" key={booking.id}>
            <span><span className="hj-time">{booking.start_time.slice(0, 5)}–{booking.end_time.slice(0, 5)}</span><br />{booking.display_name || booking.name}</span>

            {booking.tenant_id === tenant.id && (
              <button
                onClick={() => { setDialogFeedback(""); setCancelTarget(booking); }}
                className="hj-warning-button"
              >
                Avboka
              </button>
            )}
          </div>
        ))}

<button
  style={primaryButton}
 onClick={() => setView("manual")}
>
  Hjälp och instruktioner
</button>


        <button className="hj-secondary" style={backButton} onClick={() => setView("tenantHome")}>
          ← Tillbaka
        </button>
      </div>
    </div>
  );
}

function LandlordLogin({ setView, setLandlordHouses, setLandlordCustomer }) {
 const [companyName, setCompanyName] = useState("");
  const [pin, setPin] = useState("");

  return (
    <div style={pageContainer}>
      <div className="hj-card" style={card}>
        <h2 style={pageTitle}>Hyresvärd</h2>
        <p style={pageText}>Logga in och hantera dina fastigheter.</p>

        <input
          style={inputStyle}
          placeholder="Inloggningsnamn"
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
        />

        <input
          style={inputStyle}
          placeholder="PIN-kod"
          type="password"
          inputMode="numeric"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
        />

        <button
          style={primaryButton}
          onClick={async () => {
            try { const result = await api("loginLandlord", { companyName, pin }); setSessionToken(result.token); setLandlordHouses(result.houses); setLandlordCustomer(result.customer??null); setView("landlordHome"); }
            catch (error) { alert(error.message); }
          }}
        >
          Logga in
        </button>

        <button style={backButton} onClick={() => setView("start")}>
          ← Tillbaka
        </button>
      </div>
    </div>
  );
}

function LandlordHome({ setView, houses, setHouses, customer, setCustomer, setSelectedLandlordHouse }) {
  const [adding,setAdding]=useState(false);
  const [form,setForm]=useState({city:"",address:"",postcode:"",confirmAuthority:false});
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState("");
  const [error,setError]=useState("");
  const canAdd=Number.isInteger(customer?.propertyLimit)&&houses.length<customer.propertyLimit;
  async function refresh(){
    const result=await api("me");setHouses(result.houses);setCustomer(result.customer??null);
  }
  async function addProperty(e){
    e.preventDefault();if(busy||!canAdd)return;
    setBusy(true);setError("");setFeedback("");
    try{
      await api("landlordAddProperty",form);
      setForm({city:"",address:"",postcode:"",confirmAuthority:false});setAdding(false);
      setFeedback("Fastigheten är skapad. Öppna den för att ställa in tvättpass och lägga till hyresgäster.");
      try{await refresh();}catch{setFeedback("Fastigheten är skapad. Logga in igen för att uppdatera listan.");setCustomer(null);}
    }catch(e){setError(e.message);try{await refresh();}catch{/* Keep the original error. */}}
    finally{setBusy(false);}
  }
  return (
    <div style={{ ...pageContainer, alignItems: "flex-start" }}>
      <div style={{ ...card, maxWidth: "420px", marginTop: "18px", gap: "18px" }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ width: "58px", height: "58px", margin: "0 auto 10px", borderRadius: "18px", background: "linear-gradient(135deg, #dbeafe, #eff6ff)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "29px" }}>🏢</div>
          <h2 style={{ ...pageTitle, fontSize: "27px" }}>Hyresvärd</h2>
          <p style={{ ...pageText, marginTop: "6px" }}>{customer?.name??"Hantera dina fastigheter i HJALMAR"}</p>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0, color: "#102f70" }}>Mina fastigheter</h3>
          <span style={{ background: "#eff6ff", color: "#1f6feb", padding: "6px 10px", borderRadius: "999px", fontSize: "13px", fontWeight: "800" }}>{houses.length}{Number.isInteger(customer?.propertyLimit)?" / "+customer.propertyLimit:""} st</span>
        </div>

        {houses.length === 0 ? (
          <div style={{ padding: "22px", borderRadius: "18px", background: "#f8fafc", textAlign: "center", color: "#64748b" }}>Inga fastigheter hittades.</div>
        ) : houses.map((house) => (
          <button key={house.id} onClick={() => { setSelectedLandlordHouse(house); setView("houseDetails"); }} style={{ width: "100%", border: "1px solid #dbeafe", borderRadius: "20px", padding: "17px", background: "linear-gradient(135deg, #ffffff, #f8fbff)", boxShadow: "0 8px 22px rgba(31, 111, 235, 0.08)", cursor: "pointer", textAlign: "left", display: "flex", alignItems: "center", gap: "14px" }}>
            <div style={{ width: "48px", height: "48px", flexShrink: 0, borderRadius: "15px", background: "#e8f1ff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "24px" }}>🏠</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: "#102f70", fontWeight: "900", fontSize: "17px" }}>{house.address}</div>
              <div style={{ color: "#64748b", fontSize: "14px", marginTop: "3px" }}>{house.postcode?house.postcode+" ":""}{house.city}</div>
            </div>
            <div style={{ color: "#1f6feb", fontSize: "25px", fontWeight: "800" }}>›</div>
          </button>
        ))}

        {feedback&&<p role="status" className="hj-feedback" style={{color:"#166534"}}>{feedback}</p>}
        {error&&<p role="alert" className="hj-feedback">{error}</p>}
        {canAdd?<button style={primaryButton} type="button" disabled={busy} onClick={()=>{setAdding(v=>!v);setError("");}}>{adding?"Avbryt":"+ Lägg till fastighet"}</button>:<p style={{...pageText,margin:0}}>{customer?"Fastighetsgränsen är uppnådd. Kontakta HJALMAR för att utöka abonnemanget.":"Logga in igen för att hämta din fastighetsgräns."}</p>}
        {adding&&canAdd&&<form onSubmit={addProperty} style={{display:"grid",gap:12,textAlign:"left"}}>
          {[
            ["city","Fastighetens ort",{maxLength:120}],
            ["address","Fastighetens gatuadress",{maxLength:180}],
            ["postcode","Fastighetens postnummer",{maxLength:6,pattern:"[0-9]{3} ?[0-9]{2}",inputMode:"numeric"}]
          ].map(([key,label,props])=><label key={key} className="hj-field"><span className="hj-field-label">{label}</span><input style={inputStyle} required disabled={busy} value={form[key]} onChange={e=>setForm(prev=>({...prev,[key]:e.target.value}))} {...props}/></label>)}
          <label style={{display:"flex",gap:10,alignItems:"flex-start",fontSize:14}}><input type="checkbox" required disabled={busy} checked={form.confirmAuthority} onChange={e=>setForm(prev=>({...prev,confirmAuthority:e.target.checked}))}/> Jag har rätt att administrera tvättstugan för den här fastigheten.</label>
          <button type="submit" style={primaryButton} disabled={busy}>{busy?"Sparar…":"Skapa fastighet"}</button>
        </form>}
        <button style={{ ...backButton, marginTop: "4px" }} disabled={busy} onClick={() => { api("logout").catch(() => {}); setSessionToken(null); setHouses([]);setCustomer(null);setView("start"); }}>Logga ut</button>
      </div>
    </div>
  );
}

function ManualPage({ setView }) {
  return (
    <div style={pageContainer}>
      <div className="hj-card" style={card}>
        <h2 style={pageTitle}>Hjälp / Instruktioner</h2>

        <img
          src="/manual.png"
          alt="Instruktionsmanual"
          style={{
            width: "100%",
            borderRadius: "12px",
            marginBottom: "15px",
          }}
        />

        <button
          style={backButton}
          onClick={() => setView("tenantHome")}
        >
          ← Tillbaka
        </button>
      </div>
    </div>
  );
}


function LandlordHousePage({ setView, house, onHouseUpdate }) {
  const [bookings, setBookings] = useState([]);
  const today = new Date().toISOString().split("T")[0];
const [selectedDate, setSelectedDate] = useState(today);
const [monthBookings, setMonthBookings] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [notice, setNotice] = useState(house?.notice || "");
  const [newTenantName, setNewTenantName] = useState("");
  const [newTenantPin, setNewTenantPin] = useState("");
const [washSlots, setWashSlots] = useState(
  house?.wash_slots || [
    { start: "07:00", end: "14:00" },
    { start: "14:00", end: "21:00" },
  ]
);
const [newSlotStart, setNewSlotStart] = useState("");
const [newSlotEnd, setNewSlotEnd] = useState("");
  
const [maxBookingDays, setMaxBookingDays] = useState(
  house?.max_booking_days || 1
);
const [maxSlotsPerDay, setMaxSlotsPerDay] = useState(
  house?.max_slots_per_day || 2
);

  const [editingTenantId, setEditingTenantId] = useState(null);
  const [editPin, setEditPin] = useState("");
  const [newLandlordPin, setNewLandlordPin] = useState("");
  const [showBookingNames, setShowBookingNames] = useState(house?.show_booking_names === true);
  const [nameVisibilityBusy, setNameVisibilityBusy] = useState(false);
  const [nameVisibilityFeedback, setNameVisibilityFeedback] = useState(null);

  useEffect(() => {
    const monthStart = selectedDate.slice(0, 8) + "01";
    const dim = new Date(Number(selectedDate.slice(0, 4)), Number(selectedDate.slice(5, 7)), 0).getDate();
    const monthEnd = selectedDate.slice(0, 8) + String(dim).padStart(2, "0");
    Promise.all([
      api("listBookings", { houseId: house.id, date: selectedDate }),
      api("listBookings", { houseId: house.id, from: monthStart, to: monthEnd }),
      api("listTenants", { houseId: house.id }),
    ]).then(([day, month, people]) => { setBookings(day.bookings); setMonthBookings(month.bookings); setTenants(people.tenants); })
      .catch(() => { setBookings([]); setMonthBookings([]); setTenants([]); });
  }, [selectedDate, house.id]);

  async function loadBookings() {
    try { const { bookings } = await api("listBookings", { houseId: house.id, date: selectedDate }); setBookings(bookings); } catch { setBookings([]); }
  }

  async function loadTenants() {
    try { const { tenants } = await api("listTenants", { houseId: house.id }); setTenants(tenants); } catch { setTenants([]); }
  }

  async function saveNotice() {
    try { await api("updateHouse", { houseId: house.id, notice }); } catch (error) { alert(error.message); return; }

    alert("Anslag sparat");
  }

  async function addTenant() {
    try { await api("addTenant", { houseId: house.id, name: newTenantName, pin: newTenantPin }); } catch (error) { alert(error.message); return; }

    await loadTenants();
    setNewTenantName("");
    setNewTenantPin("");
    alert("Hyresgäst tillagd!");
  }

  async function saveTenantPin(id) {
    if (!editPin.trim()) {
      alert("PIN får inte vara tom");
      return;
    }

    try { await api("updateTenantPin", { houseId: house.id, tenantId: id, pin: editPin.trim() }); } catch (error) { alert(error.message); return; }

    await loadTenants();
    setEditingTenantId(null);
    setEditPin("");
    alert("PIN uppdaterad");
  }

  async function deleteTenant(id) {
    if (!window.confirm("Inaktivera hyresgästen? Inloggningen spärras, bokningshistoriken sparas och befintliga bokningar kan avbokas separat.")) return;

    try { await api("deleteTenant", { houseId: house.id, tenantId: id }); } catch (error) { alert(error.message); return; }

    await loadTenants();
    alert("Hyresgästen är inaktiverad.");
  }

async function deleteBooking(id) {
  if (!window.confirm("Ta bort bokningen?")) return;

  try { await api("cancelBooking", { bookingId: id }); } catch (error) { alert(error.message); return; }

  await loadBookings();
  alert("Bokning borttagen");
}

async function saveNameVisibility() {
  setNameVisibilityBusy(true);
  setNameVisibilityFeedback(null);
  try {
    await api("updateHouse", { houseId: house.id, show_booking_names: showBookingNames });
    onHouseUpdate({ show_booking_names: showBookingNames });
    setNameVisibilityFeedback({ text: "Namnvisning sparad." });
  } catch (error) {
    setNameVisibilityFeedback({ text: error.message, error: true });
  } finally { setNameVisibilityBusy(false); }
}

async function saveBookingRules() {
  try { await api("updateHouse", { houseId: house.id, max_booking_days: Number(maxBookingDays), max_slots_per_day: Number(maxSlotsPerDay) }); } catch (error) { alert(error.message); return; }

  alert("Bokningsregler sparade");
}

async function changeLandlordPin() {
  if (!/^\d{8}$/.test(newLandlordPin)) { alert("Ny hyresvärds-PIN måste bestå av 8 siffror"); return; }
  try { await api("updateLandlordPin", { houseId: house.id, pin: newLandlordPin }); }
  catch (error) { alert(error.message); return; }
  setNewLandlordPin("");
  alert("Hyresvärdens PIN är uppdaterad. Använd den nya koden nästa gång du loggar in.");
}

function addWashSlot() {
  if (!newSlotStart || !newSlotEnd) {
    alert("Fyll i både starttid och sluttid");
    return;
  }

  setWashSlots([
    ...washSlots,
    { start: newSlotStart, end: newSlotEnd },
  ]);

  setNewSlotStart("");
  setNewSlotEnd("");
}

function removeWashSlot(index) {
  setWashSlots(washSlots.filter((_, i) => i !== index));
}

async function saveWashSlots() {
  try { await api("updateHouse", { houseId: house.id, wash_slots: washSlots }); } catch (error) { alert(error.message); return; }

  alert("Tvättpass sparade");
}

const firstDay = new Date(selectedDate.slice(0, 7) + "-01").getDay();
const emptyDays = firstDay === 0 ? 6 : firstDay - 1;

const daysInMonth = new Date(
  Number(selectedDate.slice(0, 4)),
  Number(selectedDate.slice(5, 7)),
  0
).getDate();



function changeMonth(monthChange) {
  const currentDate = new Date(selectedDate);
  currentDate.setMonth(currentDate.getMonth() + monthChange);
  currentDate.setDate(1);

  setSelectedDate(currentDate.toISOString().split("T")[0]);
}

  const sectionStyle = {
    background: "#ffffff",
    border: "1px solid #e2e8f0",
    borderRadius: "20px",
    padding: "18px",
    boxShadow: "0 7px 22px rgba(15, 23, 42, 0.05)",
  };

  const sectionTitle = {
    margin: "0 0 14px",
    color: "#102f70",
    fontSize: "18px",
  };

  return (
    <div style={{ ...pageContainer, alignItems: "flex-start" }}>
      <div style={{ ...card, maxWidth: "440px", marginTop: "10px", background: "#f8fafc", gap: "14px" }}>
        <div style={{ background: "linear-gradient(135deg, #102f70, #1f6feb)", borderRadius: "22px", padding: "20px", color: "white", boxShadow: "0 12px 28px rgba(31, 111, 235, 0.22)" }}>
          <div style={{ fontSize: "13px", opacity: 0.8, fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.7px" }}>Fastighet</div>
          <h2 style={{ margin: "5px 0 2px", fontSize: "26px" }}>{house?.address}</h2>
          <div style={{ opacity: 0.9 }}>{house?.city}</div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "16px" }}>
            <span style={{ background: "rgba(255,255,255,.16)", padding: "7px 10px", borderRadius: "999px", fontSize: "13px", fontWeight: "700" }}>👥 {tenants.length} hyresgäster</span>
            <span style={{ background: "rgba(255,255,255,.16)", padding: "7px 10px", borderRadius: "999px", fontSize: "13px", fontWeight: "700" }}>🧺 {washSlots.length} tvättpass</span>
          </div>
        </div>

        <div style={sectionStyle}>
          <h3 style={sectionTitle}>📅 Kalender & bokningar</h3>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <button style={{ ...backButton, width: "48px", margin: 0, padding: "9px" }} onClick={() => changeMonth(-1)}>←</button>
            <strong style={{ color: "#102f70", textTransform: "capitalize" }}>{new Date(selectedDate).toLocaleDateString("sv-SE", { month: "long", year: "numeric" })}</strong>
            <button style={{ ...backButton, width: "48px", margin: 0, padding: "9px" }} onClick={() => changeMonth(1)}>→</button>
          </div>

          <div style={calendarHeader}><span>Må</span><span>Ti</span><span>On</span><span>To</span><span>Fr</span><span>Lö</span><span>Sö</span></div>
          <div style={calendarGrid}>
            {[...Array(emptyDays).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1), ...Array(42 - (emptyDays + daysInMonth)).fill(null)].map((day, index) => {
              if (!day) return <div key={`empty-${index}`} style={{ ...calendarDay, visibility: "hidden" }} />;
              const date = selectedDate.slice(0, 8) + String(day).padStart(2, "0");
              const bookingsForDay = monthBookings.filter((booking) => booking.date === date);
              const isSelected = date === selectedDate;
              return (
                <button key={date} style={{ ...calendarDay, background: isSelected ? "#1f6feb" : bookingsForDay.length >= washSlots.length ? "#fecaca" : bookingsForDay.length > 0 ? "#fef3c7" : "#dcfce7", color: isSelected ? "white" : "#111827", border: date === today ? "2px solid #102f70" : "none" }} onClick={() => setSelectedDate(date)}>
                  <div>{day}</div><div style={{ fontSize: "10px", marginTop: "3px" }}>{bookingsForDay.length || ""}</div>
                </button>
              );
            })}
          </div>
          <div style={{ fontSize: "12px", color: "#64748b", marginBottom: "16px", lineHeight: 1.8 }}>🟩 Ledig &nbsp; 🟨 Delvis bokad &nbsp; 🟥 Fullbokad &nbsp; 🟦 Vald</div>

          <div style={{ color: "#102f70", fontWeight: "800", marginBottom: "9px" }}>Bokningar {selectedDate}</div>
          {bookings.length === 0 ? <div style={{ padding: "14px", borderRadius: "14px", background: "#f8fafc", color: "#64748b", textAlign: "center" }}>Inga bokningar denna dag.</div> : bookings.map((booking) => (
            <div key={booking.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", padding: "12px", background: "#f8fafc", borderRadius: "14px", marginBottom: "8px" }}>
              <div><strong style={{ color: "#102f70" }}>{booking.start_time.slice(0,5)}–{booking.end_time.slice(0,5)}</strong><div style={{ color: "#64748b", fontSize: "13px", marginTop: "2px" }}>{booking.name}</div></div>
              <button style={{ background: "#fee2e2", color: "#dc2626", border: "none", borderRadius: "10px", padding: "8px 10px", cursor: "pointer" }} onClick={() => deleteBooking(booking.id)}>✕</button>
            </div>
          ))}
        </div>

        <div style={sectionStyle}>
          <h3 style={sectionTitle}>📌 Anslagstavla</h3>
          <p style={{ margin: "-6px 0 12px", color: "#64748b", fontSize: "13px" }}>Meddelandet visas för hyresgästerna.</p>
          <textarea style={{ ...inputStyle, minHeight: "100px", resize: "vertical", background: "#f8fafc" }} placeholder="Skriv meddelande till hyresgästerna..." value={notice} onChange={(e) => setNotice(e.target.value)} />
          <button style={primaryButton} onClick={saveNotice}>Spara anslag</button>
        </div>

        <div style={sectionStyle}>
          <h3 style={sectionTitle}>👥 Hyresgäster <span style={{ float: "right", fontSize: "13px", background: "#eff6ff", color: "#1f6feb", padding: "5px 9px", borderRadius: "999px" }}>{tenants.length}</span></h3>
          {tenants.map((tenant) => (
            <div key={tenant.id} style={{ padding: "12px", borderRadius: "14px", background: "#f8fafc", marginBottom: "9px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                <div style={{ color: "#334155", fontWeight: "700" }}>👤 {tenant.name}</div>
                <div style={{ display: "flex", gap: "6px" }}>
                  <button style={{ background: "#e8f1ff", color: "#1f6feb", border: "none", borderRadius: "9px", padding: "7px 9px", cursor: "pointer" }} onClick={() => { setEditingTenantId(tenant.id); setEditPin(""); }}>🔑</button>
                  <button style={{ background: "#fee2e2", color: "#dc2626", border: "none", borderRadius: "9px", padding: "7px 9px", cursor: "pointer" }} onClick={() => deleteTenant(tenant.id)}>✕</button>
                </div>
              </div>
              {editingTenantId === tenant.id && <div style={{ marginTop: "10px" }}><input style={inputStyle} placeholder="Ny PIN" type="password" inputMode="numeric" autoComplete="new-password" value={editPin} onChange={(e) => setEditPin(e.target.value)} /><button style={primaryButton} onClick={() => saveTenantPin(tenant.id)}>Spara ny PIN</button></div>}
            </div>
          ))}
          <div style={{ borderTop: "1px solid #e2e8f0", margin: "15px 0", paddingTop: "15px" }}>
            <input style={inputStyle} placeholder="Namn" value={newTenantName} onChange={(e) => setNewTenantName(e.target.value)} />
            <input style={inputStyle} placeholder="PIN-kod" type="password" inputMode="numeric" autoComplete="new-password" value={newTenantPin} onChange={(e) => setNewTenantPin(e.target.value)} />
            <button style={primaryButton} onClick={addTenant}>+ Lägg till hyresgäst</button>
          </div>
        </div>

        <div style={sectionStyle}>
          <h3 style={sectionTitle}>🧺 Tvättpass</h3>
          {washSlots.map((slot, index) => (
            <div key={index} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "11px 12px", background: "#f8fafc", borderRadius: "13px", marginBottom: "8px" }}>
              <strong style={{ color: "#334155" }}>{slot.start}–{slot.end}</strong>
              <button style={{ background: "#fee2e2", color: "#dc2626", border: "none", borderRadius: "9px", padding: "7px 10px", cursor: "pointer" }} onClick={() => removeWashSlot(index)}>✕</button>
            </div>
          ))}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginTop: "12px" }}>
            <input style={inputStyle} placeholder="07:00" value={newSlotStart} onChange={(e) => setNewSlotStart(e.target.value)} />
            <input style={inputStyle} placeholder="14:00" value={newSlotEnd} onChange={(e) => setNewSlotEnd(e.target.value)} />
          </div>
          <button style={{ ...primaryButton, background: "#e8f1ff", color: "#1f6feb", boxShadow: "none" }} onClick={addWashSlot}>+ Lägg till tvättpass</button>
          <button style={primaryButton} onClick={saveWashSlots}>Spara tvättpass</button>
        </div>

        <div style={sectionStyle}>
          <h3 style={sectionTitle}>⚙️ Bokningsregler</h3>
          <p style={{ ...pageText, textAlign: "left", marginBottom: "6px" }}>Max antal aktiva bokningsdagar per vecka</p>
          <input style={inputStyle} type="number" min="1" value={maxBookingDays} onChange={(e) => setMaxBookingDays(e.target.value)} />
          <p style={{ ...pageText, textAlign: "left", marginBottom: "6px", marginTop: "4px" }}>Max antal pass samma dag</p>
          <input style={inputStyle} type="number" min="1" value={maxSlotsPerDay} onChange={(e) => setMaxSlotsPerDay(e.target.value)} />
          <button style={primaryButton} onClick={saveBookingRules}>Spara bokningsregler</button>
        </div>

        <div style={sectionStyle}>
          <h3 style={sectionTitle}>Namnvisning</h3>
          <label style={{ display: "flex", alignItems: "flex-start", gap: "10px", marginBottom: "12px", color: "var(--ink)" }}>
            <input type="checkbox" checked={showBookingNames} disabled={nameVisibilityBusy} onChange={event => { setShowBookingNames(event.target.checked); setNameVisibilityFeedback(null); }} />
            Visa bokarens visningsnamn för andra hyresgäster i denna fastighet
          </label>
          <p style={{ ...pageText, textAlign: "left", marginBottom: "12px" }}>När avstängt visas bara att tiden är upptagen. Informera hyresgästerna innan namnvisning aktiveras.</p>
          <button style={primaryButton} disabled={nameVisibilityBusy || showBookingNames === (house.show_booking_names === true)} onClick={saveNameVisibility}>{nameVisibilityBusy ? "Sparar…" : "Spara namnvisning"}</button>
          {nameVisibilityFeedback && <p role={nameVisibilityFeedback.error ? "alert" : "status"} className="hj-feedback">{nameVisibilityFeedback.text}</p>}
        </div>

        <div style={sectionStyle}>
          <h3 style={sectionTitle}>Byt hyresvärds-PIN</h3>
          <p style={{ ...pageText, textAlign: "left" }}>Byt koden om den kan ha blivit känd. Ändringen gäller företagets samtliga fastigheter.</p>
          <input style={inputStyle} type="password" inputMode="numeric" placeholder="Ny PIN (8 siffror)" value={newLandlordPin} onChange={(e) => setNewLandlordPin(e.target.value)} />
          <button style={primaryButton} onClick={changeLandlordPin}>Byt PIN</button>
        </div>

        <button style={backButton} onClick={() => setView("landlordHome")}>← Till mina fastigheter</button>
      </div>
    </div>
  );
}

const calendarHeader = {
  display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: "4px",
  marginBottom: "4px", textAlign: "center", fontSize: "13px", fontWeight: 740, color: "var(--muted)",
};
const pageContainer = {
  minHeight: "calc(100svh - 66px)", display: "flex", justifyContent: "center", alignItems: "flex-start",
  padding: "clamp(12px, 4vw, 32px) 12px max(28px, env(safe-area-inset-bottom))",
};
const card = {
  width: "100%", maxWidth: "620px", background: "var(--surface)", border: "1px solid var(--soft-line)",
  borderRadius: "clamp(17px, 4vw, 24px)", padding: "clamp(12px, 4vw, 28px)", boxShadow: "var(--shadow)",
  display: "flex", flexDirection: "column", gap: "13px",
};
const pageTitle = { margin: 0, color: "var(--ink)", fontSize: "clamp(1.55rem, 5vw, 2.15rem)", fontWeight: 820 };
const pageText = { margin: 0, marginBottom: "4px", color: "var(--muted)", fontSize: "1rem" };
const calendarGrid = { display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: "4px", marginBottom: "10px" };
const calendarDay = { padding: "4px 1px", borderRadius: "8px", fontSize: ".9rem", fontWeight: 750, cursor: "pointer" };
const inputStyle = { width: "100%", minHeight: "49px", padding: "11px 12px", borderRadius: "11px", border: "1px solid #879eb4", fontSize: "16px" };
const primaryButton = {
  width: "100%", minHeight: "51px", padding: "12px 14px", borderRadius: "12px", border: "1px solid transparent",
  background: "var(--brand)", color: "white", fontSize: "1rem", fontWeight: 740, cursor: "pointer", marginTop: "3px",
};
const backButton = {
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "8px", padding: "8px 12px",
  borderRadius: "11px", background: "var(--tint)", border: "1px solid var(--line)", color: "var(--brand-dark)",
  fontSize: ".9rem", fontWeight: 700, cursor: "pointer", marginTop: "3px",
};

