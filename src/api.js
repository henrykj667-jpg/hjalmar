const endpoint = "https://uzufirmyjsizifnpbewe.supabase.co/functions/v1/hjalmar-api";
const publishableKey = "sb_publishable_ozDL7S1_8KlfAOhpxbQbGA_MRjrx9j2";

export function getSessionToken() { return sessionStorage.getItem("hjalmarSession"); }
export function setSessionToken(token) { token ? sessionStorage.setItem("hjalmarSession", token) : sessionStorage.removeItem("hjalmarSession"); }

export async function api(action, payload = {}) {
  const token = getSessionToken();
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "apikey": publishableKey,
      ...(token ? { "x-session-token": token } : {}),
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && action !== "loginTenant" && action !== "loginLandlord") setSessionToken(null);
    throw new Error(result.error || "Kunde inte kontakta servern");
  }
  return result;
}
