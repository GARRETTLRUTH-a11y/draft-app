import { editionKey } from "@/lib/newsroom";
import { getCache } from "@vercel/functions";
import { withPreviewRoom, reply } from "@/lib/previewRoom";
import {
  weeklyKey,
  recruitingKey,
  readPauses,
  setPause,
  validUpdate,
} from "@/lib/previewControls";
import { bookKey } from "@/lib/bookSnapshot";
import { connectDynasty, snapshotFrom } from "@/lib/readDynasty";
import { recruitingFrom } from "@/lib/readRecruiting";
import { commissionerOverview, type Monitor } from "@/lib/commissioner";

async function cached<T>(key: string) {
  try {
    return ((await getCache().get(key)) as T | null) ?? null;
  } catch {
    return null;
  }
}
export function GET(request: Request) {
  return withPreviewRoom(request, false, async (scope) => {
    const { room, league, id, apiKey } = scope;
    const connect = connectDynasty(league, apiKey);
    const [snap, raw, pauses, weekly, recruiting, sportsbook, newsroom] =
      await Promise.all([
        connect.then((c) => snapshotFrom(c, true)).catch(() => null),
        connect.then((c) => recruitingFrom(c)).catch(() => null),
        readPauses(scope).catch(() => null),
        cached<Monitor["weekly"]>(weeklyKey(league, id)),
        cached<Monitor["recruiting"]>(
          recruitingKey(league, id, room.seasonYear),
        ),
        cached<Monitor["sportsbook"]>(bookKey(league, id, room.seasonYear)),
        cached<Monitor["newsroom"]>(editionKey(league, id, room.seasonYear)),
      ]);
    return reply({
      live: scope.live,
      ...commissionerOverview(room, league, snap, raw, {
        pauses,
        weekly,
        recruiting,
        sportsbook,
        newsroom,
      }),
    });
  });
}
export function PUT(request: Request) {
  return withPreviewRoom(request, false, async (scope) => {
    if (
      request.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return reply({ error: "Expected JSON." }, 415);
    const input: unknown = await request.json().catch(() => null);
    if (!validUpdate(input, scope.room.seasonYear))
      return reply(
        { error: "Invalid preview control or season. Refresh the dashboard." },
        400,
      );
    try {
      const until = await setPause(scope, input.setting, input.paused);
      return reply({ setting: input.setting, until });
    } catch {
      return reply(
        { error: "Unable to confirm the setting. Refresh before retrying." },
        503,
      );
    }
  });
}
