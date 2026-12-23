import type { SupabaseClient } from "@supabase/supabase-js";
import { BlobPreconditionFailedError } from "@vercel/blob";
import { rosterLinks } from "./coachAccess";
import { ReviewError } from "./dynasty";
import { checkBackup } from "./launchBackup";
import { launchRoster, checkBot, approveSelected } from "./launchRoster";
import { readOperations, writeOperations } from "./roomStore";
import { readSnapshot } from "./readDynasty";
import { buildWeeklyPreview } from "./weeklyPreview";
import { genesisRoom } from "./genesisRelease";
import type { SeasonData } from "./season";

type Scope = {
  room: SeasonData;
  owner: string;
  id: string;
  league: number;
  apiKey: string;
};
export async function compareWeek(
  scope: Pick<Scope, "room" | "league" | "apiKey">,
) {
  const snap = await readSnapshot(scope.league, scope.apiKey, true);
  const { review, details } = buildWeeklyPreview(
    scope.room,
    snap,
    scope.league,
  );
  const age = Date.now() - Date.parse(review.week.syncedAt);
  return {
    room: details.roomLabel,
    dynasty: review.week.label,
    ratingCount: details.ratings,
    changed: details.changed,
    matched: details.matched,
    aligned: details.ahead === 0,
    nextWeek: details.ahead === 1,
    verified: details.verified,
    syncedAt: review.week.syncedAt,
    fresh: age >= -60000 && age <= 3600000,
  };
}
export async function launchReview(admin: SupabaseClient, s: Scope) {
  const [state, links, bot, backup, week] = await Promise.all([
    readOperations(s),
    rosterLinks(admin, s.id, s.room),
    checkBot(),
    checkBackup(admin, s).catch(() => null),
    compareWeek(s).catch(() => null),
  ]);
  const roster = launchRoster(s.room, state.data, links, bot, state.etag);
  const concerns: string[] = [];
  if (s.id !== genesisRoom)
    concerns.push("Room ID differs from the original Genesis address.");
  if (!backup?.verified)
    concerns.push("Save and verify a current copy of the original records.");
  if (!bot?.endpoint)
    concerns.push("Verify the existing bot, channels and interaction URL.");
  if (!week)
    concerns.push(
      "Dynasty comparison unavailable. Check sync and season mapping.",
    );
  else {
    if (!week.aligned)
      concerns.push(
        "Review the week difference before carrying check-ins or lines forward.",
      );
    if (!week.fresh)
      concerns.push(
        "Refresh Dynasty before release. The sync is outside the one-hour review window.",
      );
    if (!week.verified) concerns.push("Review the schedule and coach matches.");
  }
  if (state.data.showStaged)
    concerns.push("Switch back to the current roster to review access.");
  const { rows } = roster;
  if (rows.some((r) => r.mapping !== "Original room"))
    concerns.push("Resolve missing or preview-only team roles.");
  const missing = rows.filter((r) => !r.linked),
    oauth = rows.filter((r) => r.source === "Discord sign-in");
  if (missing.length)
    concerns.push(
      "Verify the season account for " +
        missing.map((r) => r.team).join(", ") +
        ".",
    );
  if (oauth.length)
    concerns.push(
      "Discord sign-in works independently of the original bot. Confirm /link for " +
        oauth.map((r) => r.team).join(", ") +
        ".",
    );
  return {
    ...roster,
    week,
    backup,
    bot: bot?.endpoint ?? false,
    concerns,
    checkedAt: Date.now(),
  };
}
export type Launch = Awaited<ReturnType<typeof launchReview>>;

export async function launchAction(
  admin: SupabaseClient,
  s: Scope,
  input: Record<string, unknown>,
) {
  if (input.action === "backup") {
    const copy = await checkBackup(admin, s, true);
    return { verified: copy.verified };
  }
  if (input.action !== "approve")
    throw new ReviewError("Unknown launch action.");
  const [state, links] = await Promise.all([
    readOperations(s),
    rosterLinks(admin, s.id, s.room),
  ]);
  const next = approveSelected(
    s.room,
    state.data,
    links,
    state.etag,
    input.revision,
    input.players,
  );
  try {
    await writeOperations(s, next, state.etag);
  } catch (e) {
    if (e instanceof BlobPreconditionFailedError)
      throw new ReviewError("Another update arrived. Refresh the roster.");
    throw e;
  }
  return { verified: true };
}
