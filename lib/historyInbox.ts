import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { genesisRoom } from "./genesisRelease";
import { resolveIdentity } from "./coachAccess";
import type { SeasonData } from "./season";
import { Changed, Invalid, paths, sections, type Kind } from "./historyDesk";
import { loadDesk, saveDesk } from "./historyDeskStore";
import { leagueOrigin } from "./leagueShare";
import {
  parseHistoryForm,
  queueHistory,
  type Picture,
  type SubmissionData,
} from "./historySubmission";

async function author(db: SupabaseClient, user: string) {
  const { data, error } = await db
    .from("seasons")
    .select("season_data")
    .eq("id", genesisRoom)
    .single();
  if (error || !data?.season_data) throw Error("No roster");
  const room = data.season_data as SeasonData;
  const participants = await db
    .from("season_participants")
    .select("user_id,player_name")
    .eq("season_id", genesisRoom);
  if (participants.error || !participants.data) throw Error("No participants");
  const people = participants.data as {
    user_id: string;
    player_name: string;
  }[];
  const linked = await db
    .from("discord_links")
    .select("user_id,discord_user_id")
    .in(
      "user_id",
      people.map((p) => p.user_id),
    );
  if (linked.error) throw Error("Link lookup");
  const matches = await Promise.all(
    people.map(async (person) => {
      const links = linked.data.filter((l) => l.user_id === person.user_id);
      if (
        links.length > 1 ||
        (links.length === 1 && links[0].discord_user_id !== user)
      )
        return;
      // Include coaches who signed in via Discord without running /link.
      const account = await db.auth.admin.getUserById(person.user_id);
      if (account.data.user?.id !== person.user_id) return;
      const verified = await resolveIdentity(
        db,
        genesisRoom,
        account.data.user,
      );
      if (verified.discord === user) return person;
    }),
  );
  const found = matches.filter((p) => p !== undefined);
  if (found.length !== 1) return;
  const person = found[0];
  const players = room.players.filter((p) => p.name === person.player_name);
  if (
    players.length !== 1 ||
    !players[0].team ||
    people.filter((p) => p.player_name === person.player_name).length !== 1
  )
    return;
  return { id: person.user_id, owner: false, name: players[0].name };
}

async function storeImage(db: SupabaseClient, file: Picture) {
  const response = await fetch(file.url, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (
    !response.ok ||
    Number(response.headers.get("content-length")) > 10_000_000
  )
    throw Error("Image fetch");
  const bytes = Buffer.from(await response.arrayBuffer());
  // Discord may serve a lossless PNG for an upload described as JPEG.
  // Enforce the decoded type and actual wire size independently of that hint.
  const length = response.headers.get("content-length");
  if (
    !bytes.length ||
    bytes.length > 10_000_000 ||
    (length &&
      !response.headers.has("content-encoding") &&
      bytes.length !== Number(length))
  )
    throw Error("Incomplete image");
  const image = sharp(bytes, { limitInputPixels: 42_000_000 });
  const info = await image.metadata();
  if (
    !["jpeg", "png", "webp"].includes(info.format ?? "") ||
    (info.pages ?? 1) > 1
  )
    throw new Invalid("Please attach still JPG, PNG or WebP images.");
  const webp = await image
    .rotate()
    .resize(2400, 3000, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 90 })
    .toBuffer();
  const store = db.storage.from("genesis-history-library");
  const key = "art/" + file.id + ".webp";
  const result = await store.upload(key, webp, {
    contentType: "image/webp",
    upsert: false,
  });
  if (result.error) {
    const saved = await store.download(key);
    if (
      !saved.data ||
      !Buffer.from(await saved.data.arrayBuffer()).equals(webp)
    )
      throw Error("Image storage");
  }
}

export async function submitHistory(
  db: SupabaseClient,
  user: string,
  event: string,
  kind: Kind,
  data: SubmissionData,
) {
  const url = leagueOrigin + paths[kind];
  const actor = await author(db, user);
  if (!actor)
    return {
      link: true,
      content:
        "Link your Discord account and claim a Genesis team to submit here. You can also use the website at <" +
        url +
        ">.",
    };
  try {
    const form = parseHistoryForm(data);
    for (let attempt = 0; attempt < 3; attempt++) {
      const desk = await loadDesk(db);
      const next = queueHistory(desk, actor, event, kind, form);
      if (!next)
        return {
          content:
            "This entry was already received. Check its status at <" +
            url +
            ">.",
        };
      if (!attempt)
        for (const image of form.images) await storeImage(db, image);
      try {
        await saveDesk(db, next);
        return {
          content:
            "Submitted for review in **" +
            sections[kind] +
            "**. Your entry stays private until approved. Track it at <" +
            url +
            ">.",
        };
      } catch (e) {
        if (!(e instanceof Changed)) throw e;
      }
    }
    return {
      content:
        "The inbox is busy. Check your submissions at <" +
        url +
        "> before trying again.",
    };
  } catch (e) {
    if (e instanceof Invalid) return { content: e.message };
    return {
      content:
        "I couldn’t confirm this entry. Check your submissions at <" +
        url +
        "> before trying again.",
    };
  }
}
