import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { BlobPreconditionFailedError } from "@vercel/blob";
import { isGenesisPreview } from "@/lib/previewScope";
import { reply } from "@/lib/previewRoom";
import {
  assigned,
  manage,
  resolveIdentity,
  rosterLinks,
  fits,
} from "@/lib/coachAccess";
import { coachView, coachChange, type Portal } from "@/lib/coachPortal";
import { readOperations, writeOperations } from "@/lib/roomStore";
import { readSnapshot } from "@/lib/readDynasty";
import { loadBoard } from "@/lib/roomDraft";
import { roomConsole } from "@/lib/roomConsole";
import { getPause } from "@/lib/previewControls";
import { ReviewError } from "@/lib/dynasty";
import type { SeasonData } from "@/lib/season";

const stale = () =>
  reply(
    {
      error: "The roster, week or picks changed. Refresh before trying again.",
    },
    409,
  );
const denied = () =>
  reply({ error: "This account cannot make that change." }, 403);

async function handle(req: Request, write: boolean) {
  if (!isGenesisPreview()) return reply({}, 404);
  const token = /^Bearer (\S+)$/i.exec(
    req.headers.get("authorization") || "",
  )?.[1];
  if (!token) return reply({ error: "Sign in to Genesis." }, 401);
  const id = process.env.GENESIS_ROOM_ID?.trim(),
    league = Number(process.env.GENESIS_LEAGUE_ID),
    key = process.env.DYNASTY_API_KEY?.trim(),
    url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (
    !id ||
    !key ||
    !url ||
    !secret ||
    !Number.isSafeInteger(league) ||
    league <= 0
  )
    return reply({ error: "Preview configuration incomplete." }, 503);
  try {
    const admin = createClient(url, secret, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    const {
      data: { user },
      error,
    } = await admin.auth.getUser(token);
    if (error || !user || user.is_anonymous)
      return reply({ error: "Sign in to Genesis." }, 401);
    const [{ data: row, error: failure }, account] = await Promise.all([
      admin
        .from("seasons")
        .select("user_id,season_data")
        .eq("id", id)
        .maybeSingle(),
      resolveIdentity(admin, id, user),
    ]);
    if (failure || !row?.season_data) throw Error();
    const owner = row.user_id === user.id;
    const room = row.season_data as SeasonData;
    const scope = { id, league, room };
    const inspect = new URL(req.url).searchParams.get("view");
    if (inspect !== null && (!owner || write)) return denied();
    const state = await readOperations(scope);
    const mine = assigned(room, state.data, account.code);
    let input: Record<string, unknown> | undefined;
    if (write) {
      if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
        return reply({}, 415);
      const body = await req.text();
      if (body.length > 2048) return reply({}, 413);
      try {
        input = JSON.parse(body);
      } catch {}
      if (
        !input ||
        typeof input.action !== "string" ||
        typeof input.revision !== "string"
      )
        return reply({}, 400);
      if (!owner && (!mine || ["grant", "remove"].includes(input.action)))
        return denied();
    }
    const chosen =
      inspect !== null
        ? room.players.find((p) => String(p.id) === inspect)
        : mine;
    const links = owner ? await rosterLinks(admin, id, room) : [];
    const staged = !!state.data.showStaged;
    const result: Portal = {
      code: account.code,
      discord: !!account.discord,
      owner,
      previewing: inspect !== null,
      staged,
      view: null,
      revision: "",
    };
    if (owner)
      result.roster = room.players.map((p) => {
        const grant = state.data.access?.find((g) => g.player === p.id);
        const link = links.find((l) => l.player === p.id);
        return {
          player: p.id,
          name: p.name,
          team: p.team ?? "",
          active: grant?.code,
          stale: !!grant && !fits(p, grant),
          suggestion: link?.code,
          discord: link?.discord,
        };
      });
    const managing = input?.action === "grant" || input?.action === "remove";
    const version = (action: string) =>
      createHash("sha256")
        .update(
          JSON.stringify([
            account.code,
            account.discord,
            room.seasonYear,
            owner,
            state.data.version,
            state.etag,
            room.players,
            links,
            action,
          ]),
        )
        .digest("hex");
    // Access changes are independent of the score feed. An account cannot
    // authorize itself by submitting another coach's code or player number.
    result.revision = version("");
    if (input && managing) {
      if (!owner) return denied();
      if (input.revision !== result.revision) return stale();
      if (
        typeof input.player !== "number" ||
        !Number.isSafeInteger(input.player) ||
        typeof input.code !== "string" ||
        (input.action === "grant" && !input.code)
      )
        return reply({}, 400);
      const next = manage(
        room,
        state.data,
        input.player,
        input.action === "remove" ? "" : input.code,
      );
      await writeOperations(scope, next, state.etag);
      return reply({ ok: true });
    }
    if (!chosen || staged) return write ? denied() : reply(result);
    const [board, snapshot, paused] = await Promise.all([
      loadBoard(admin, row.user_id, room),
      readSnapshot(league, key, true).catch(() => null),
      getPause(scope, "picks").catch(() => -1),
    ]);
    const run = roomConsole(room, state.data, board, snapshot, league);
    const revision = version(run.data.revision);
    if (input) {
      if (!mine || inspect !== null) return denied();
      if (input.revision !== revision) return stale();
      const next = coachChange(run, mine, account, !!paused, input);
      await writeOperations(scope, next, state.etag);
      return reply({ ok: true });
    }
    result.view = coachView(
      run,
      chosen,
      inspect !== null ? undefined : account.discord,
      !!paused,
    );
    return reply({ ...result, playRevision: revision });
  } catch (e) {
    if (e instanceof BlobPreconditionFailedError) return stale();
    if (e instanceof ReviewError) return reply({ error: e.message }, 422);
    return reply(
      {
        error:
          "Could not verify the private preview. Refresh to check your account and saved changes.",
      },
      503,
    );
  }
}
export function GET(req: Request) {
  return handle(req, false);
}
export function PUT(req: Request) {
  return handle(req, true);
}
