import { withPreviewRoom, reply } from "@/lib/previewRoom";
import { ReviewError } from "@/lib/dynasty";

export function GET(request: Request) {
  return withPreviewRoom(request, false, async (s) => {
    try {
      return reply(await s.launchReview());
    } catch {
      return reply(
        {
          error:
            "Could not verify the original roster or preview storage. Refresh before continuing.",
        },
        503,
      );
    }
  });
}
export function PUT(request: Request) {
  return withPreviewRoom(request, false, async (s) => {
    if (
      request.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return reply({}, 415);
    const body = await request.text();
    if (body.length > 2048) return reply({}, 413);
    let input;
    try {
      input = JSON.parse(body);
    } catch {}
    if (!input || !["backup", "approve"].includes(input.action))
      return reply({ error: "Unknown launch action." }, 400);
    try {
      return reply(await s.launchAction(input));
    } catch (e) {
      if (e instanceof ReviewError) return reply({ error: e.message }, 409);
      return reply(
        { error: "Change could not be verified. Refresh before retrying." },
        503,
      );
    }
  });
}
