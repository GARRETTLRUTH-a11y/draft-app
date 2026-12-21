import { createClient } from "@supabase/supabase-js";
import { memberAccess } from "@/lib/memberAccess";
import { memberRelease } from "@/lib/genesisRelease";
import { cached } from "@/lib/memberReports";
import { connectDynasty } from "@/lib/readDynasty";
import { bonusFeed } from "@/lib/bonusFeed";
import { bettingReport, lockBonus, type BonusOrder } from "@/lib/bonusBook";
import { replace } from "@/lib/wagerStore";
import { verifyThread, scanStream, snowflake } from "@/lib/pvpStream";
import type { SeasonData } from "@/lib/season";
export const maxDuration = 60;
function reply(data: object, status = 200) {
  return Response.json(data, {
    status,
    headers: { "cache-control": "private, no-store" },
  });
}
async function markets(req: Request, save: boolean) {
  if (!memberRelease()) return new Response(null, { status: 404 });
  try {
    const access = await memberAccess(req);
    if (!access) return reply({ error: "Sign in to Genesis." }, 401);
    if (!("season_data" in access.data) || !access.data.season_data)
      return reply({ error: "Season unavailable." }, 503);
    const row = {
      season_data: access.data.season_data as SeasonData,
      updated_at: access.data.updated_at,
    };
    const room = row.season_data;
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const teams = room.players.filter(
      (p) =>
        p.name.trim().toLowerCase() === access.playerName?.trim().toLowerCase(),
    );
    const team = teams.length === 1 ? teams[0].team : null;
    const link = team
      ? await db
          .from("discord_links")
          .select("discord_user_id")
          .eq("user_id", access.userId)
          .maybeSingle()
      : null;
    const id = link?.data?.discord_user_id;
    const member = team && snowflake(id) ? { id, team } : null;
    if (!member && save)
      return reply(
        { error: "Claim a team and link Discord before playing." },
        403,
      );
    const league = Number(process.env.GENESIS_LEAGUE_ID);
    const read = async () =>
      bonusFeed(
        room,
        await connectDynasty(league, process.env.DYNASTY_API_KEY!.trim()),
        league,
      );
    if (!save) {
      const feed = member
        ? await cached(
            [
              "bonus-v1",
              league,
              room.seasonYear,
              room.currentWeek,
              room.players.map((p) => p.team).join("-"),
            ].join("/"),
            read,
          ).catch(() => null)
        : null;
      return reply(bettingReport(room, member, feed));
    }
    if (!member) return reply({ error: "Verify your team." }, 403);
    const order = (await req.json().catch(() => null)) as BonusOrder | null;
    if (!order || !["future", "parlay"].includes(order.kind))
      return reply({ error: "Check your selection." }, 400);
    // The order is only a quote. Derive every leg, price, team and balance from fresh server data.
    const feed = await read();
    let updated: SeasonData;
    try {
      updated = lockBonus(room, member, feed, order);
    } catch {
      return reply(
        {
          error:
            "Check your credits and refresh. A selection may already be locked or unavailable.",
        },
        409,
      );
    }
    if (order.kind === "parlay") {
      const started = await Promise.all(
        order.legs.map(async (leg) => {
          const m = room.genesisPicks!.matchups.find((m) => m.id === leg.id)!;
          const guild = await verifyThread(m);
          return !!(await scanStream(db, room, m, guild));
        }),
      );
      if (started.some(Boolean))
        return reply({ error: "A stream is up. That game is closed." }, 409);
      try {
        updated = lockBonus(room, member, feed, order);
      } catch {
        return reply({ error: "A game just closed. Refresh the board." }, 409);
      }
    }
    if (!(await replace(db, row, updated)))
      return reply(
        { error: "The league changed. Refresh and check your tickets." },
        409,
      );
    return reply(bettingReport(updated, member, feed));
  } catch {
    return reply(
      {
        error:
          "Couldn’t verify the league. Refresh and check your tickets before retrying.",
      },
      503,
    );
  }
}
export async function GET(request: Request) {
  return markets(request, false);
}
export async function POST(request: Request) {
  return markets(request, true);
}
