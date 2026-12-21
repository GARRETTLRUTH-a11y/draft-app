// The original directory and existing bot remain the default. This switch
// enables the member home and a commissioner review, never the test console.
export const genesisRoom = "30f1ea6f-4f86-4a46-8826-508c6456e0b6";
type Env = Record<string, string | undefined>;
export function releaseIssues(e: Env) {
  const errors: string[] = [];
  if (e.VERCEL_ENV !== "production" || e.VERCEL_GIT_COMMIT_REF !== "main")
    errors.push("Expected main production build");
  if (e.GENESIS_RELEASE_MODE !== "members")
    errors.push("Member release disabled");
  if (e.GENESIS_ROOM_ID?.trim() !== genesisRoom)
    errors.push("Unexpected season room");
  if (
    !Number.isSafeInteger(Number(e.GENESIS_LEAGUE_ID)) ||
    Number(e.GENESIS_LEAGUE_ID) <= 0
  )
    errors.push("Invalid league");
  for (const name of [
    "DYNASTY_API_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "DISCORD_CHANNEL_ID",
    "DISCORD_BOT_TOKEN",
    "DISCORD_PUBLIC_KEY",
    "DISCORD_APPLICATION_ID",
    "CRON_SECRET",
  ]) {
    if (!e[name]?.trim()) errors.push("Missing " + name);
  }
  if (
    Object.keys(e).some((k) => k.startsWith("GENESIS_TEST_DISCORD_") && e[k]) ||
    e.DISCORD_APPLICATION_ID?.trim() === "1584391599729934378"
  )
    errors.push("Remove test bot settings");
  return errors;
}
export function memberRelease() {
  return releaseIssues(process.env).length === 0;
}

// Publishing is a separate, explicit opt-in even after the member site ships.
export function weeklyRelease(env: Env = process.env) {
  return (
    env.GENESIS_WEEK_PUBLISH === "enabled" && releaseIssues(env).length === 0
  );
}
