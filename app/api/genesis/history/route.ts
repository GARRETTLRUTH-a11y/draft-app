import { memberRelease } from "@/lib/genesisRelease";
import { memberReport } from "@/lib/memberReports";
import { reply, withPreviewRoom } from "@/lib/previewRoom";
import { connectDynasty, snapshotFrom } from "@/lib/readDynasty";
import { historySource } from "@/lib/historySource";
import { leagueHistory } from "@/lib/leagueHistory";
import {
  readArchive,
  mergeWeeks,
  pendingWeeks,
  includePending,
} from "@/lib/rankArchive";
import { rankingWeeks } from "@/lib/newsroom";
export async function GET(request: Request) {
  if (memberRelease()) return memberReport(request, "history");
  return withPreviewRoom(request, false, async (scope) => {
    const { league, room, apiKey } = scope;
    const source = await connectDynasty(league, apiKey);
    const snap = await snapshotFrom(source, true);
    const [data, archive, queued] = await Promise.all([
      historySource(source, snap.schedule, snap.standings),
      readArchive(scope).catch(() => null),
      pendingWeeks(scope).catch(() => []),
    ]);
    const history = leagueHistory(room, snap, data, league);
    const saved = archive?.weeks ?? [];
    const current =
      history.week !== null && history.week <= 15
        ? rankingWeeks(room, snap, league)
        : [];
    return reply({
      ...history,
      weeks: mergeWeeks(includePending(saved, queued), current),
      archived: saved.map((w) => [w.season, w.week, w.version].join("/")),
      storage: !!archive,
    });
  });
}
