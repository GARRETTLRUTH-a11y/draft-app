// Discord and email authentication can use the URL fragment themselves.
// Carry only known league sections through the external round trip.
const section =
  /^(?:(?:picks|draft|weekly)(?:\/[a-zA-Z0-9_-]+)?|extension|season-summary|cfb-hall-of-fame|coach-graveyard|operations|discord-settings|onboarding|pvp-status|war-room|inbox|rulings|coaches|accounts|rules|rta|matchup-form|updates|rivalries|rankings|results|recruiting)$/;

export function leagueReturnUrl(path: string, origin: string) {
  const url = new URL(path, origin);
  if (url.origin !== origin) return origin + "/";
  const tab = url.hash.slice(1);
  if (section.test(tab)) {
    url.searchParams.set("leagueSection", tab);
    url.hash = "";
  }
  return url.href;
}

export function restoreLeagueSection() {
  const url = new URL(window.location.href);
  const tab = url.searchParams.get("leagueSection");
  if (!tab || !section.test(tab) || url.hash) return;
  url.searchParams.delete("leagueSection");
  url.hash = tab;
  window.history.replaceState(window.history.state, "", url.href);
}
