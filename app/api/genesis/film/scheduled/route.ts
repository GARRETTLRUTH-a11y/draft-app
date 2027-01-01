import {config} from "@/lib/botStore";
import { weeklyRelease } from "@/lib/genesisRelease";
import { deliverFilm } from "@/lib/filmDiscord";
export const maxDuration = 120;
export async function GET(request: Request) {
  if (
    !weeklyRelease() ||
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 404 });
  if ((await config()).options.film === false) return new Response(null, {status:204});
  await deliverFilm();
  return Response.json(
    { ok: true },
    { headers: { "cache-control": "no-store" } },
  );
}
