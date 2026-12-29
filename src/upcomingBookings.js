// Keep tenant bookings independent from the limited occupancy feed.
export function getLocalDateString(date = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function isBookingActive(booking, now) {
  const endTime = booking.end_time.slice(0, 5);
  const local = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  return `${booking.date} ${endTime}` > local;
}

export async function loadUpcomingBookingGroups(request, houseId, tenantId, now = new Date()) {
  const scope = { houseId, from: getLocalDateString(now), limit: 100 };
  const [own, all] = await Promise.all([
    request("listBookings", { ...scope, ownOnly: true }),
    request("listBookings", scope),
  ]);
  const activeHere = (booking) => booking.house_id === houseId && isBookingActive(booking, now);
  const ownBookings = own.bookings.filter(booking => activeHere(booking) && booking.tenant_id === tenantId).slice(0, 10);
  // Retain only occupancy data and an explicit, server-authorized optional display name.
  const occupiedBookings = all.bookings.filter(booking => activeHere(booking) && booking.tenant_id !== tenantId)
    .slice(0, 10)
    .map(({ date, start_time, end_time, display_name }) => ({ id: `occupied:${date}:${start_time}`, tenant_id: null, date, start_time, end_time, ...(typeof display_name === "string" && display_name.trim() ? { display_name: display_name.trim() } : {}) }));
  return { ownBookings, occupiedBookings };
}
