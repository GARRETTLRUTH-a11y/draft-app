import { leagueOrigin } from "./leagueShare";

export const inviteKey = "genesis-invite-v1";
const pending = "genesis-invite-login-v1";
export const callbackOrigin = "https://cfb-draft.vercel.app";
export const validInvite = (token: string) => /^[a-f0-9]{64}$/.test(token);

// Supabase can fall back to its site root. Stage the invitation in that
// origin's tab before leaving for Discord. Never transfer an auth session.
export function stageInvite(origin: string, token: string) {
  if (origin !== leagueOrigin || !validInvite(token)) return null;
  return callbackOrigin + "/onboarding?discord=1#invite=" + token;
}

export function markLogin(store: Storage, now = Date.now()) {
  store.setItem(pending, String(now));
}
export function clearLogin(store: Storage) {
  store.removeItem(pending);
}
export function resumeLogin(store: Storage, now = Date.now()) {
  const start = Number(store.getItem(pending));
  return (
    start > 0 &&
    start <= now &&
    now - start < 1800000 &&
    validInvite(store.getItem(inviteKey) || "")
  );
}
export function pastedInvite(value: string) {
  try {
    const url = new URL(value.trim());
    const token = new URLSearchParams(url.hash.slice(1)).get("invite") || "";
    if (
      [leagueOrigin, callbackOrigin].includes(url.origin) &&
      url.pathname === "/onboarding" &&
      validInvite(token)
    )
      return token;
  } catch {}
  return "";
}
