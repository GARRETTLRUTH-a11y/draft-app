export const discordSetting =
  "Discord → You (profile picture) → Settings ⚙️ → App Settings → Web Browser";
export const browserChoice =
  "Choose External Browser, your default browser, or Safari or Chrome if listed.";
export function embeddedBrowser(ua: string, standalone = false) {
  if (standalone) return false;
  return (
    /\bDiscord(?:App)?\b|;\s*wv\)|\b(?:FBAN|FBAV|Instagram|Line\/|GSA\/)/i.test(
      ua,
    ) ||
    (/iPhone|iPad|iPod/i.test(ua) &&
      /AppleWebKit/i.test(ua) &&
      !/Safari\/|CriOS|FxiOS|EdgiOS/i.test(ua))
  );
}
export function recentAttempts(raw: string | null, now: number) {
  try {
    const list: unknown = JSON.parse(raw || "[]");
    return Array.isArray(list)
      ? (list
          .filter(
            (t) => Number.isSafeInteger(t) && t <= now && now - t < 600000,
          )
          .slice(-2) as number[])
      : [];
  } catch {
    return [];
  }
}
const key = "genesis:sign-in-attempts:v1";
let fallback: number[] = [];
export function attempts(action: "read" | "add" | "clear" = "read") {
  const now = Date.now();
  let list = recentAttempts(JSON.stringify(fallback), now);
  try {
    const saved = window.sessionStorage.getItem(key);
    if (saved !== null) list = recentAttempts(saved, now);
  } catch {}
  if (action === "clear") list = [];
  if (action === "add") list = [...list, now].slice(-2);
  fallback = list;
  if (action !== "read") {
    try {
      if (list.length) window.sessionStorage.setItem(key, JSON.stringify(list));
      else window.sessionStorage.removeItem(key);
    } catch {}
    window.dispatchEvent(new Event("genesis:login-attempt"));
  }
  return list.length;
}
