import { type DB, casebook, change } from "./botStore";
import { validId } from "./discordActivity";
import { genesisRoom } from "./genesisRelease";
import { readSeats } from "./roleTracker";
import { latestRevision, readEdition } from "./handbookStore";
import { coachStats, rulesAnswer, nextGame, weekName } from "./botLeague";
import type { SeasonData } from "./season";
import type { Cases } from "./botDesk";
type Option = { name?: string; value?: string | number | boolean };
type Input = {
  id?: string;
  member?: { user?: { username?: string } };
  data?: { options?: Option[] };
};
export function ticketView(c: Cases, uid: string, key: string) {
  const mine = c.tickets.filter((t) => t.from === uid);
  const item = mine.find((t) => t.id === key);
  if (key && !item) return "No such ticket on this account.";
  if (item)
    return [
      "**" + (item.closed ? "Closed" : "Open") + " · " + item.id + "**",
      item.text.slice(0, 300),
      ...item.replies
        .slice(-2)
        .map(
          (x) => (x.by === "coach" ? "You" : "Commissioner") + " · " + x.text
        ),
    ].join("\n\n");
  return (
    mine
      .slice(0, 10)
      .map(
        (t) =>
          (t.closed ? "Closed" : "Open") +
          " · " +
          t.id +
          " · " +
          t.text.slice(0, 75)
      )
      .join("\n") ||
    "No tickets. Use /report with a message to contact the commissioner privately."
  );
}
export function submitTicket(
  c: Cases,
  uid: string,
  id: string,
  author: string,
  text: string,
  key: string
) {
  const item = c.tickets.find((t) => t.id === key && t.from === uid);
  if (!validId(id) || !validId(uid) || !text.trim() || text.length > 700)
    return false;
  if (key) {
    if (
      !item ||
      item.closed ||
      item.replies.length >= 40 ||
      item.replies.some((r) => r.id === id)
    )
      return false;
    item.replies.push({ id, by: "coach", text, at: Date.now() });
  } else {
    if (
      c.tickets.some((t) => t.id === id) ||
      c.tickets.filter((t) => t.from === uid && !t.closed).length >= 5
    )
      return false;
    c.tickets.unshift({
      id,
      from: uid,
      author,
      text,
      at: Date.now(),
      closed: false,
      replies: [],
    });
  }
  return true;
}
export async function botReply(
  db: DB,
  name: string,
  uid: string,
  interaction: Input
) {
  const arg = (k: string) =>
    String(
      interaction.data?.options?.find((x) => x.name === k)?.value ?? ""
    ).trim();
  if (name === "report") {
    const text = arg("message"),
      key = arg("ticket"),
      id = interaction.id || "";
    if (!text) return ticketView(await casebook(db), uid, key);
    const ok = await change(db, "cases", (c) =>
      submitTicket(
        c,
        uid,
        id,
        interaction.member?.user?.username || uid,
        text,
        key
      )
    );
    return ok
      ? "Sent privately to the commissioner. Ticket " +
          (key || id) +
          ". Use /report with this ticket number for updates."
      : "Could not add that message. Use /report to check your open tickets. Limit of five open tickets.";
  }
  const fields = "updated_at,players:season_data->players";
  const { data, error } = await db
    .from("seasons")
    .select(fields)
    .eq("id", genesisRoom)
    .single();
  if (error || !Array.isArray(data?.players)) throw Error();
  const seats = await readSeats(db, data as unknown as SeasonData);
  const caller = seats.find((x) => x.discord === uid);
  if (!caller)
    return "Claim your team and link Discord on https://genesiscfb.vercel.app/ to use this command.";
  if (name === "rules") {
    const rev = await latestRevision(db);
    if (!rev)
      return "Open the league rulebook at https://genesiscfb.vercel.app/rules";
    return rulesAnswer((await readEdition(db, rev)).articles, arg("search"));
  }
  const self =
    name === "h2h"
      ? caller
      : seats.find((x) => x.discord === (arg("coach") || uid));
  const opponent =
    name === "h2h" ? seats.find((x) => x.discord === arg("opponent")) : null;
  if (
    !self ||
    (name === "h2h" && (!opponent || opponent.player === self.player))
  )
    return "Select a different, linked Genesis coach.";
  // Matchup commands need no historical archive. Career views need no wager details.
  const projection =
    name === "matchup"
      ? "currentWeek:season_data->currentWeek,seasonYear:season_data->seasonYear,periodLabel:season_data->periodLabel,dynastyWeek:season_data->dynastyWeek,matchups:season_data->genesisPicks->matchups,cpuTerms:season_data->cpuTerms"
      : "updated_at,genesisHistory:season_data->genesisHistory";
  const cached =
    name !== "matchup" &&
    data.updated_at &&
    archive?.version === data.updated_at
      ? archive
      : null;
  const row = cached
    ? { data: cached.data, error: null }
    : await db
        .from("seasons")
        .select(projection)
        .eq("id", genesisRoom)
        .single();
  if (row.error || !row.data) throw Error();
  const projected = row.data as unknown as Record<string, unknown>;
  if (!cached && name !== "matchup" && typeof projected.updated_at === "string")
    archive = { version: projected.updated_at, data: projected };
  const room = {
    ...projected,
    ...(name === "matchup"
      ? { genesisPicks: { matchups: projected.matchups || [] } }
      : {}),
    players: data.players,
  } as unknown as SeasonData;
  const p = room.players.find((p) => p.id === self.player)!,
    q = room.players.find((p) => p.id === opponent?.player);
  if (name === "matchup")
    return (
      "**" +
      weekName(room) +
      " · " +
      self.team +
      "**\n" +
      nextGame(room, self.team)
    );
  const stats = coachStats(room, p.name, q?.name);
  return [
    "**" +
      p.name +
      " · " +
      self.team +
      (q ? " vs " + q.name + " · " + q.team : "") +
      "**",
    "Archived PvP · " + stats.record,
    !q && p.overallRating ? "Team rating · " + p.overallRating : null,
    !q && stats.titles + stats.conf
      ? "Titles · " + stats.titles + " national, " + stats.conf + " conference"
      : null,
    ...stats.recent,
  ]
    .filter(Boolean)
    .join("\n");
}

// Only the Genesis history projection, revalidated against the season version.
let archive: { version: string; data: Record<string, unknown> } | undefined;
