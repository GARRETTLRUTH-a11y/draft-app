import { filmWindow, publication } from "@/lib/filmWindow";
import { after } from "next/server";
import { randomUUID } from "node:crypto";
import { memberAccess } from "@/lib/memberAccess";
import { weeklyRelease } from "@/lib/genesisRelease";
import {
  active,
  editFilm,
  ledger,
  privateFilm,
  pathFor,
  clipBytes,
} from "@/lib/filmStorage";
import {
  vote,
  requireFilm,
  FilmError,
  publicView,
  approve,
  selectDraft,
  bracket,
  nextRound,
  settle,
  type Clip,
} from "@/lib/filmBallot";
import { channelStatus, deliverFilm } from "@/lib/filmDiscord";
import type { SeasonData } from "@/lib/season";
export const maxDuration = 180;
const json = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
function clean(v: unknown, n: number) {
  return typeof v === "string"
    ? v
        .replace(/[\r\n<>@`\\*_~|]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, n)
    : "";
}
async function serve(request: Request) {
  try {
    if (!weeklyRelease()) return json({}, 404);
    const access = await memberAccess(request);
    if (!access || !("season_data" in access.data))
      return json({ error: "Sign in with a Genesis membership." }, 401);
    const room = access.data.season_data as SeasonData;
    const voter = active(room, access.playerName),
      now = Date.now(),
      season = room.seasonYear,
      { week, votingWeek, afterTitle } = filmWindow(room.currentWeek);
    const query = new URL(request.url).searchParams;
    const owner = access.owner && query.get("manage") === "1";
    if (query.has("manage") && !owner)
      return json({ error: "Commissioner access required." }, 403);
    if (request.method === "GET") {
      const { state } = await ledger();
      const view = publicView(state, voter, owner, now);
      const play = query.get("play");
      if (play) {
        requireFilm(
          view.clips.some((c) => c.id === play),
          "Play unavailable.",
        );
        const { data } = await (
          await privateFilm()
        ).createSignedUrl(pathFor(play), 3600);
        requireFilm(data?.signedUrl, "Video unavailable.");
        return json({ url: data.signedUrl });
      }
      const teams = room.players
        .flatMap((p) => (p.team ? [p.team] : []))
        .sort();
      const years = [
        ...new Set([season, ...view.ballots.map((b) => b.season)]),
      ];
      return json({
        ...view,
        teams,
        season,
        week,
        votingWeek,
        afterTitle,
        draws: owner
          ? years.flatMap((year) => {
              const d = nextRound(state, year);
              return d ? [{ year, draw: d }] : [];
            })
          : [],
      });
    }
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return json({}, 415);
    const body = await request.text();
    requireFilm(body.length < 12000, "Send metadata only.");
    const input = JSON.parse(body);
    const { op, id } = input;
    if (op === "vote") {
      const c = await editFilm((s) =>
        vote(s, input.ballot, id, voter, Date.now(),undefined,room),
      );
      return json({ message: "Vote saved for " + c.team + "." });
    }
    if (!owner)
      return json(
        { error: "Only the Genesis commissioner can manage clips." },
        403,
      );
    if (op === "check" || op === "channel") {
      await privateFilm(true);
      return json({
        message:
          "Private uploads ready. " + (await channelStatus(op === "channel")),
      });
    }
    if (op === "readback") {
      const { state } = await ledger();
      const clip = state.clips.find((c) => c.id === id && !c.rejected);
      if (!clip) return json({error:"Private clip unavailable."},404);
      await clipBytes(clip.id,clip.digest);
      return json({verified:true,id:clip.id});
    }
    if (op === "ticket") {
      const store = await privateFilm(true),
        key = randomUUID().replaceAll("-", "");
      const { data } = await store.createSignedUploadUrl(pathFor(key), {
        upsert: false,
      });
      requireFilm(data?.token, "Upload unavailable.");
      return json({ id: key, path: pathFor(key), token: data.token });
    }
    const validWeek =
      Number.isInteger(input.week) &&
      input.week >= 0 &&
      input.week <= week &&
      input.season === season;
    const timing = publication(room.currentWeek, input.week);
    // The owner can check an interrupted upload by content. Never trust the
    // client's count, uploaded file name, or receipt from opening the form.
    const samePlay = (c:Clip) => c.season === season && c.week === input.week &&
      c.team === input.team && !!clean(input.match,75) && c.match === clean(input.match,75) &&
      c.title === clean(input.title,90);
    if (op === "quickCheck") {
      requireFilm(typeof input.digest === "string" && /^[a-f0-9]{64}$/.test(input.digest),
        "Invalid clip digest.");
      const { state } = await ledger();
      const found = state.clips.find((c) => c.digest === input.digest);
      if (found) {
        requireFilm(!found.rejected && found.season === input.season &&
          found.week === input.week && found.team === input.team &&
          found.title === clean(input.title, 90) &&
          found.player === clean(input.player, 54) &&
          found.match === clean(input.match, 75),
          "An existing clip has different details or was passed over. Check Commissioner Review.");
        await clipBytes(found.id, found.digest);
        return json({ verified:true, id:found.id, digest:found.digest,
          season:found.season, week:found.week, team:found.team, drafted:!!found.drafted });
      }
      requireFilm(!state.clips.some(samePlay), "This play is already in the vault with a different clip. Check Commissioner Review.");
      requireFilm(validWeek && (timing === "publish" || timing === "schedule"),
        "Check the season and week in League Desk. Use this week or the previous voting week.");
      requireFilm(room.players.some((p) => p.team && p.team === input.team) &&
          !!clean(input.title,90), "Check the nomination team and title in Quick Highlights.");
      requireFilm(!state.ballots.some((b) => b.season === season &&
          (b.week === input.week || b.round)), "This ballot is locked. Keep your recording.");
      return json({ verified:false });
    }
    if (op === "draft") {
      requireFilm(validWeek && (timing === "schedule" || timing === "publish") &&
        typeof id === "string" && typeof input.add === "boolean", "Refresh the ballot week.");
      const drafted = await editFilm(s => selectDraft(s,id,season,input.week,input.add));
      return json({ drafted, message: drafted ? "Added to the private ballot draft." : "Removed from the ballot draft. Clip kept." });
    }
    if (op === "submit") {
      requireFilm(
        timing === "schedule" || timing === "publish",
        "Select the current game week or the previous voting week.",
      );
      const p = room.players.find((p) => p.team && p.team === input.team);
      const title = clean(input.title, 90);
      requireFilm(
        validWeek &&
          p?.team &&
          title &&
          typeof id === "string" &&
          typeof input.digest === "string",
        "Check the week, coach, team and play title.",
      );
      await clipBytes(id, input.digest);
      const c: Clip = {
        id,
        season,
        week: input.week,
        team: p.team,
        coach: p.name,
        player: clean(input.player, 54),
        title,
        match: clean(input.match, 75),
        note: clean(input.note, 200),
        digest: input.digest,
      };
      await editFilm((s) => {
        requireFilm(
          !s.ballots.some(
            (b) => b.season === season && (b.week === c.week || b.round),
          ),
          "This ballot is already locked.",
        );
        requireFilm(
          !s.clips.some((t) => t.id === id || t.digest === c.digest || samePlay(t)),
          "That clip has already been saved.",
        );
        s.clips.push(c);
        if (input.draft === true) selectDraft(s, c.id, season, c.week, true);
      });
      return json({
        message: "Verified and saved privately. No Discord post.",
      });
    }
    if (op === "reject" || op === "restore") {
      await editFilm((s) => {
        const c = s.clips.find((t) => t.id === id);
        requireFilm(
          c && !s.ballots.some((b) => b.ids.includes(c.id)),
          "Only unpublished clips can be changed.",
        );
        c.rejected = op === "reject";
        if (c.rejected) c.drafted = false;
      });
      return json({ message: "Review updated." });
    }
    if (op === "approve") {
      requireFilm(
        timing === "schedule" || timing === "publish",
        "Only last week's ballot or the next scheduled ballot can be approved.",
      );
      requireFilm(
        input.wait === (timing === "schedule"),
        "The voting window changed. Refresh and review the publication time.",
      );
      requireFilm(
        validWeek &&
          Array.isArray(input.ids) &&
          typeof input.wait === "boolean" &&
          input.confirm === true,
        "Approve the selected nominees first.",
      );
      await editFilm((s) => {
        const saved = s.clips.filter(c => c.season === season && c.week === input.week && c.drafted && !c.rejected);
        requireFilm(saved.length === input.ids.length && saved.every(c => input.ids.includes(c.id)),
          "The draft changed. Refresh and review the nominees before approval.");
        approve(
          s,
          input.ids,
          season,
          input.week,
          timing === "schedule",
          Date.now(),
        );
      });
    } else if (op === "bracket") {
      requireFilm(
        input.confirm === true &&
          Number.isInteger(input.year) &&
          input.year <= season,
        "Approve this tournament round first.",
      );
      await editFilm((s) => bracket(s, input.year, input.approval, Date.now()));
    } else if (op === "tie") {
      await editFilm((s) => {
        const b = s.ballots.find((t) => t.id === input.ballot);
        requireFilm(b && typeof id === "string" && id, "Select a tied leader.");
        settle(b, Date.now(), id);
      });
    } else if (op !== "retry") return json({}, 400);
    after(async () => {
      await deliverFilm().catch(() =>
        console.warn("Film dispatch needs review"),
      );
    });
    return json({
      message:
        op === "approve" && timing === "schedule"
          ? "Approved for the next advance."
          : "Saved. Approved deliveries run in the background.",
    });
  } catch (e) {
    return e instanceof FilmError
      ? json({ error: e.message }, 422)
      : json({ error: "Film Vault unavailable. Refresh and try again." }, 503);
  }
}
export const GET = serve;
export const POST = serve;
