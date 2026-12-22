import { memberAccess } from "@/lib/memberAccess";
import { cached } from "@/lib/memberReports";
import { connectDynasty } from "@/lib/readDynasty";
import { readInsights } from "@/lib/readInsights";
import type { SeasonData } from "@/lib/season";
const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function GET(req: Request) {
  try {
    const access = await memberAccess(req);
    if (!access?.playerName || !("season_data" in access.data))
      return reply({ error: "Claim your team to view private insights." }, 403);
    const room = access.data.season_data as SeasonData;
    const players = room.players.filter(
      (p) =>
        p.name.trim().toLowerCase() === access.playerName!.trim().toLowerCase(),
    );
    const team = players[0]?.team;
    if (!team || players.length !== 1)
      return reply({ error: "Confirm your team assignment first." }, 403);
    const id = Number(process.env.GENESIS_LEAGUE_ID);
    const source = await connectDynasty(
      id,
      process.env.DYNASTY_API_KEY!.trim(),
    );
    const result = await cached(
      [
        "insights-v1",
        id,
        source.league.data_version,
        room.seasonYear,
        team,
      ].join("/"),
      () => readInsights(source, team, room.seasonYear),
    );
    return reply(result);
  } catch {
    return reply(
      { error: "Waiting for matching program and Dynasty data." },
      503,
    );
  }
}
