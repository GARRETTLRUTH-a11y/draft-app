import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { weeklyRelease, genesisRoom } from "./genesisRelease";
import { readWagerRoom, replace } from "./wagerStore";
import { verifyThread, snowflake } from "./pvpStream";
import { titleGames } from "./pvpTitles";
import { ruleGame, InvalidRuling } from "./ruleGame";
import { syncRuling } from "./rulingSync";
import { tickets } from "./pickLedger";
import type { GenesisPickMatchup as Game } from "./season";

export async function leagueOwner(db: SupabaseClient, user: string) {
  if (!snowflake(user)) return false;
  const { data, error } = await db
    .from("discord_links")
    .select("user_id")
    .eq("discord_user_id", user)
    .maybeSingle();
  if (error || !data?.user_id) return false;
  const owner = await db
    .from("seasons")
    .select("user_id")
    .eq("id", genesisRoom)
    .maybeSingle();
  return !owner.error && owner.data?.user_id === data.user_id;
}
function key(g: Game) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        g.id,
        g.threadId,
        g.starterMessageId,
        g.seasonYear,
        g.seasonWeek,
        g.homeTeam,
        g.awayTeam,
        g.status,
        g.ruling,
        g.createdAt,
        g.watch?.candidate,
        tickets(g),
      ]),
    )
    .digest("hex")
    .slice(0, 24);
}
export async function discordRuling(
  db: SupabaseClient,
  user: string,
  guild: string,
  thread: string,
  message: string,
  control: string,
) {
  const reply = (
    content: string,
    buttons: { label: string; custom_id: string }[] = [],
  ) =>
    Response.json({
      type: 4,
      data: {
        flags: 64,
        content,
        components: buttons.length
          ? [
              {
                type: 1,
                components: buttons.map((b) => ({ ...b, type: 2, style: 4 })),
              },
            ]
          : [],
      },
    });
  if (
    !weeklyRelease() ||
    ![guild, thread, message].every(snowflake) ||
    !(await leagueOwner(db, user))
  )
    return reply("Only the linked Genesis commissioner can make a ruling.");
  const row = await readWagerRoom(db);
  const g =
    row && titleGames(row.season_data).find((m) => m.threadId === thread);
  if (
    !row ||
    !g ||
    !["open", "locked"].includes(g.status) ||
    (await verifyThread(g)) !== guild
  )
    return reply("Use an active current-week Genesis game.");
  const hash = key(g);
  const match = g.awayTeam + " at " + g.homeTeam;
  const count = tickets(g).length;
  const warning =
    "This voids all bets (" +
    count +
    ") and releases stakes. The ruling is final in Genesis. Apply it separately in EA.";
  if (message === g.starterMessageId) {
    if (control === "gr:sim:" + g.id)
      return reply(
        match + " · Fair Sim without an awarded winner. " + warning,
        [{ label: "Confirm Fair Sim", custom_id: "gr:save:sim:" + hash }],
      );
    if (control === "gr:force:" + g.id)
      return reply(
        match +
          " · Select the winning team to confirm the force win. " +
          warning,
        (["away", "home"] as const).map((side) => ({
          label: (
            "Confirm " +
            (side === "away" ? g.awayTeam : g.homeTeam) +
            " Win"
          ).slice(0, 80),
          custom_id: "gr:save:" + side + ":" + hash,
        })),
      );
  }
  const action = ["sim", "away", "home"].find(
    (a) => control === "gr:save:" + a + ":" + hash,
  );
  if (!action)
    return reply("The matchup changed. Open the controls again to review it.");
  const winner =
    action === "away" ? g.awayTeam : action === "home" ? g.homeTeam : undefined;
  const note = winner
    ? "Force win awarded to " + winner + "."
    : "Fair sim approved without an awarded winner.";
  try {
    const next = ruleGame(row.season_data, {
      kind: winner ? "force" : "sim",
      winner,
      id: g.id,
      note,
    });
    if (!(await replace(db, row, next)))
      return reply("The league changed. Review the matchup again.");
    const result = next.genesisPicks!.matchups.find((m) => m.id === g.id)!;
    const pending = await syncRuling(row.season_data, next, result).catch(
      () => "Discord sync pending.",
    );
    return reply(note + " Bets voided and stakes released. " + pending);
  } catch (e) {
    if (e instanceof InvalidRuling) return reply(e.message);
    throw e;
  }
}
