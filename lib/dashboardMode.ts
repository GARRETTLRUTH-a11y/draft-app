// UI preference only. Every sensitive view and action still verifies ownership.
const key = "genesis:dashboard:v1";
const tabs = ["weekly", "operations", "discord-settings", "onboarding", "pvp-status", "war-room", "inbox", "rulings", "coaches", "accounts", "rta", "rules", "draft"];
export function modeTab(value: string) {
  return tabs.includes(value) ? value : "weekly";
}
export function remembered(user: string) {
  try {
    const entry = JSON.parse(localStorage.getItem(key) || "null");
    return user && entry?.user === user ? modeTab(entry.tab) : null;
  } catch {
    return null;
  }
}
export function remember(user: string, tab: string) {
  try {
    if (user)
      localStorage.setItem(key, JSON.stringify({ user, tab: modeTab(tab) }));
  } catch {}
}
export function playerMode() {
  try {
    localStorage.removeItem(key);
  } catch {}
}
