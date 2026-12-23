import { finalsKey } from "@/lib/wagerStore";
import type { SeasonData } from "@/lib/season";
import { getCache } from "@vercel/functions";
import { weeklyBundle, coachWeek, type WeeklyBundle } from "@/lib/memberWeek";
import { leagueServer } from "@/lib/leagueGuild";

import { readSnapshot } from "@/lib/readDynasty";
import { weeklyRelease } from "@/lib/genesisRelease";
import { adminDB } from "@/lib/genesisStore";
import { matchesWarOwner } from "@/lib/warOwner";
import { memberAccess } from "@/lib/memberAccess";

export async function GET(request: Request) {
  const weekly = new URL(request.url).searchParams.get("weekly") === "1";
  const headers = { "Cache-Control": "private, no-store" };
  const access = await memberAccess(request, weekly);
  if (!access) return new Response(null, { status: 404, headers });
  const { id, data, playerName, owner } = access;
  const commissioner = weeklyRelease() && owner;
  if (!weekly || !("season_data" in data) || !data.season_data)
    return Response.json(
      {
        id,
        commissioner,
        ...(commissioner &&
        new URL(request.url).searchParams.get("desk") === "1"
          ? {
              warRoom: await matchesWarOwner(adminDB(), access.userId).catch(
                () => false,
              ),
            }
          : {}),
      },
      { headers },
    );
  const league = Number(process.env.GENESIS_LEAGUE_ID);
  const server = leagueServer();
  const key = ["genesis-week-v3", id, league, data.updated_at].join("/");
  let bundle: WeeklyBundle | null = null;
  try {
    const cache = getCache();
    bundle = (await cache.get(key).catch(() => null)) as WeeklyBundle | null;
    if (!bundle) {
      const snap = await readSnapshot(
        league,
        process.env.DYNASTY_API_KEY!.trim(),
        true,
      );
      bundle = weeklyBundle(data.season_data as SeasonData, snap, league);
      if (bundle) {
        await cache.set(key, bundle, { ttl: 60 }).catch(() => {});
        const finals = bundle.games.filter((game) => game.final);
        if (finals.length)
          await cache
            .set(finalsKey(data.season_data as SeasonData), finals, {
              ttl: 86400,
            })
            .catch(() => {});
      }
    }
  } catch {
    /* A coach can always use the original check-in while Dynasty refreshes. */
  }
  const week = bundle
    ? coachWeek(bundle, data.season_data as SeasonData, playerName)
    : null;
  return Response.json(
    { id, updatedAt: data.updated_at, week, guild: await server },
    { headers },
  );
}
