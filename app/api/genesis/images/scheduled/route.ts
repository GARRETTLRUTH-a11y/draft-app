import {config} from "@/lib/botStore";
import { weeklyRelease } from "@/lib/genesisRelease";
import { dailyGallery } from "@/lib/galleryDaily";
export const maxDuration = 60;
export async function GET(request: Request) {
  if (
    !weeklyRelease() ||
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 404 });
  if ((await config()).options.gallery === false) return new Response(null, {status:204});
  try {
    const outcome = await dailyGallery();
    if (outcome !== "outside-window")
      console.info("Genesis daily gallery", outcome);
    return Response.json(
      { outcome },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    console.warn("Genesis daily gallery delivery needs verification");
    return new Response(null, { status: 503 });
  }
}
