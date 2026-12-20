import { withPreviewRoom, reply } from "@/lib/previewRoom";
import { readSnapshot } from "@/lib/readDynasty";
import { buildTeams } from "@/lib/teamDashboard";

export function GET(request: Request) {
  return withPreviewRoom(request, false, async ({ room, league, apiKey }) =>
    reply(buildTeams(room, await readSnapshot(league, apiKey, true), league)),
  );
}
