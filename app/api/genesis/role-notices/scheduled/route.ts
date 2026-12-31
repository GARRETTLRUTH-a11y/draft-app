import { weeklyRelease } from "@/lib/genesisRelease";
import { announceRoles } from "@/lib/roleAnnouncements";
export const maxDuration = 60;
export async function GET(request: Request) {
  if (
    !weeklyRelease() ||
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 403 });
  try {
    const result = await announceRoles();
    if (!("changed" in result))
      console.info("Genesis role notifications", result);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.warn(
      "Role notifications will retry",
      e instanceof Error ? e.name : "failure",
    );
    return new Response(null, { status: 503 });
  }
}
