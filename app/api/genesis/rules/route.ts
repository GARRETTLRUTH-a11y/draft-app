import { createClient } from "@supabase/supabase-js";
import backup from "@/lib/rule-index.json";
import { memberAccess } from "@/lib/memberAccess";
import { genesisRoom } from "@/lib/genesisRelease";
import type { SeasonData } from "@/lib/season";
import { cleanArticles, edition } from "@/lib/handbook";
import {
  latestRevision,
  readEdition,
  publishEdition,
  RevisionConflict,
} from "@/lib/handbookStore";

const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function rulebook(request: Request, write: boolean) {
  let owner = false;
  const requested = new URL(request.url).searchParams.get("revision");
  try {
    const access = await memberAccess(request);
    if (
      !access ||
      access.id !== genesisRoom ||
      !("season_data" in access.data) ||
      !access.data.season_data
    )
      return reply({ error: "Sign in to Genesis." }, 401);
    const room = access.data.season_data as SeasonData;
    owner = access.owner;
    if (!owner && (write || requested !== null))
      return reply({ error: "Only the commissioner can manage rules." }, 403);
    if (
      !owner &&
      !room.players.some(
        (p) =>
          p.team &&
          p.name.trim().toLowerCase() ===
            access.playerName?.trim().toLowerCase(),
      )
    )
      return reply(
        { error: "Claim your current team to view league rules." },
        403,
      );
  } catch {
    return reply(
      { error: "Unable to verify Genesis membership. Try again." },
      503,
    );
  }
  try {
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    if (write) {
      const input = await request.json().catch(() => null);
      const articles = cleanArticles(input?.articles);
      if (
        !articles ||
        !Number.isSafeInteger(input?.revision) ||
        input.revision < 1
      )
        return reply(
          { error: "Fill in every field and keep the book under 180 KB." },
          400,
        );
      const next = await publishEdition(db, input.revision, articles);
      return reply({ ...next, owner });
    }
    const latest = await latestRevision(db);
    const version = requested === null ? latest : Number(requested);
    if (
      requested !== null &&
      (!Number.isSafeInteger(version) || version < 1 || version > latest)
    )
      return reply({ error: "Unknown revision." }, 404);
    return reply({ ...(await readEdition(db, version)), owner });
  } catch (error) {
    if (error instanceof RevisionConflict)
      return reply(
        {
          error:
            "A newer revision exists. Copy your changes, then reload the latest version.",
        },
        409,
      );
    if (!write && requested === null) {
      const saved = edition(backup);
      if (saved) return reply({ ...saved, owner, offline: true });
    }
    return reply(
      {
        error: write
          ? "Could not confirm publication. Check the member page before retrying."
          : "Rulebook unavailable. Please retry.",
      },
      503,
    );
  }
}
export const GET = (request: Request) => rulebook(request, false);
export const PUT = (request: Request) => rulebook(request, true);
