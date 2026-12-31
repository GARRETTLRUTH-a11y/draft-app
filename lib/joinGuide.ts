import { leagueOrigin } from "./leagueShare";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import type { User } from "@supabase/supabase-js";
import { latest, append, vault, type adminDB } from "./genesisStore";
import { genesisRoom } from "./genesisRelease";
import { ReviewError } from "./dynasty";
import { verifiedIdentity } from "./coachAccess";

type DB = ReturnType<typeof adminDB>;
export type Guide = {
  leagueId?: string;
  name: string;
  description: string;
  discordUrl: string;
  password: string;
};
export type GuideView = Omit<Guide, "password"> & {
  protected: boolean;
  version: number;
};
export const emptyGuide: Guide = {
  name: "",
  description: "",
  discordUrl: "",
  password: "",
};
const folder = "onboarding/" + genesisRoom + "/join-guide-v1";
function key(owner: string) {
  const secret =
    process.env.GENESIS_CONTACT_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !owner) throw Error();
  return createHash("sha256")
    .update(JSON.stringify([folder, owner, secret]))
    .digest();
}
export function guideView(guide: Guide, version: number): GuideView {
  return {
    version,
    ...(guide.leagueId ? { leagueId: guide.leagueId } : {}),
    name: guide.name,
    description: guide.description,
    discordUrl: guide.discordUrl,
    protected: !!guide.password,
  };
}
export function validateGuide(
  input: Record<string, unknown>,
  previous: Guide,
): Guide {
  const { name, description, discordUrl } = input;
  const leagueId =
    input.leagueId === undefined ? (previous.leagueId ?? "") : input.leagueId;
  if (
    typeof leagueId !== "string" ||
    leagueId.length > 100 ||
    /[\r\n]/.test(leagueId)
  )
    throw new ReviewError("Enter a league ID of up to 100 characters.");
  const password =
    input.password === undefined ? previous.password : input.password;
  if (
    typeof name !== "string" ||
    name.length > 100 ||
    /[\r\n]/.test(name) ||
    typeof description !== "string" ||
    description.length > 1500 ||
    typeof password !== "string" ||
    password.length > 128 ||
    /[\r\n]/.test(password)
  )
    throw new ReviewError(
      "Check the dynasty name, password and welcome instructions.",
    );
  if (
    typeof discordUrl !== "string" ||
    discordUrl.length > 200 ||
    (discordUrl.trim() &&
      !/^https:\/\/(?:discord\.gg\/|discord\.com\/invite\/)[a-zA-Z0-9_-]+\/?$/.test(
        discordUrl.trim(),
      ))
  )
    throw new ReviewError(
      "Use a Discord invite starting with https://discord.gg/ or leave it blank.",
    );
  return {
    ...(leagueId.trim() ? { leagueId: leagueId.trim() } : {}),
    name: name.trim(),
    description: description.trim(),
    discordUrl: discordUrl.trim(),
    password,
  };
}
export async function guideStore(db: DB, owner: string) {
  if ((await db.storage.getBucket(vault)).data?.public !== false) throw Error();
  const path = folder + "/" + owner;
  const { version, value } = await latest<string>(db, path);
  let guide = emptyGuide;
  if (value) {
    const bytes = Buffer.from(value, "base64");
    const cipher = createDecipheriv(
      "aes-256-gcm",
      key(owner),
      bytes.subarray(0, 12),
    );
    cipher.setAuthTag(bytes.subarray(12, 28));
    guide = JSON.parse(
      Buffer.concat([
        cipher.update(bytes.subarray(28)),
        cipher.final(),
      ]).toString(),
    );
  }
  return {
    guide,
    view: guideView(guide, version),
    async save(input: Record<string, unknown>) {
      if (input.version !== version)
        throw new ReviewError(
          "The joining guide has changed. Reload before editing.",
        );
      const next = validateGuide(input, guide);
      const iv = randomBytes(12),
        cipher = createCipheriv("aes-256-gcm", key(owner), iv);
      const ciphertext = Buffer.concat([
        cipher.update(JSON.stringify(next)),
        cipher.final(),
      ]);
      if (
        !(await append(
          db,
          path,
          version,
          Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
            "base64",
          ),
        ))
      )
        throw new ReviewError(
          "Could not save the guide. Reload before trying again.",
        );
      return guideView(next, version + 1);
    },
  };
}
export async function botConnected(db: DB, uid: string, discord?: string) {
  const { data, error } = await db
    .from("discord_links")
    .select("discord_user_id")
    .eq("user_id", uid)
    .maybeSingle();
  if (error) throw Error();
  return (
    !!data?.discord_user_id && (!discord || data.discord_user_id === discord)
  );
}
// An explicit click links only the Discord account authenticated via OAuth.
// Never replace another bot link, even if a competing write wins the race.
export async function connectBot(
  db: DB,
  user: User,
  discord: string,
  proof?: { uid: string; discord: string },
) {
  if (await botConnected(db, user.id, discord)) return;
  const provider = verifiedIdentity(genesisRoom, user).discord;
  const verified =
    provider ?? (proof?.uid === user.id ? proof.discord : undefined);
  if (!discord || verified !== discord)
    throw new ReviewError("Use /link in Genesis Discord to finish linking.");
  const id = user.identities?.find(
    (x) => x.provider === "discord",
  )?.identity_data;
  const username = String(
    id?.preferred_username || id?.user_name || discord,
  ).slice(0, 80);
  const { error } = await db.from("discord_links").insert({
    user_id: user.id,
    discord_user_id: discord,
    discord_username: username,
    linked_at: new Date().toISOString(),
  });
  if (error && !(await botConnected(db, user.id, discord)))
    throw new ReviewError(
      "Could not link this Discord account. Run /link in Genesis Discord or ask the commissioner for help.",
    );
}

// A new email member may paste the private response from /link here
// instead of opening a separate browser session on mobile.
export async function pairAfterJoin(db: DB, uid: string, link: unknown) {
  let url: URL;
  try {
    url = new URL(typeof link === "string" ? link.trim() : "");
  } catch {
    throw new ReviewError(
      "Paste the private link the bot gives you when you run /link.",
    );
  }
  const token = url.searchParams.get("token");
  if (
    url.origin !== leagueOrigin ||
    url.pathname !== "/link-discord" ||
    !token ||
    !/^[a-f0-9]{48}$/.test(token)
  )
    throw new ReviewError(
      "Run /link in Genesis Discord and paste the full private link.",
    );
  if (await botConnected(db, uid)) return;
  const { data, error } = await db
    .from("discord_link_tokens")
    .delete()
    .eq("token", token)
    .gt("expires_at", new Date().toISOString())
    .select("discord_user_id,discord_username")
    .maybeSingle();
  if (error || !data || !/^[1-9]\d{15,20}$/.test(data.discord_user_id))
    throw new ReviewError("Link expired or already used. Run /link again.");
  const { error: issue } = await db
    .from("discord_links")
    .insert({
      user_id: uid,
      discord_user_id: data.discord_user_id,
      discord_username: data.discord_username || data.discord_user_id,
      linked_at: new Date().toISOString(),
    });
  if (issue && !(await botConnected(db, uid, data.discord_user_id)))
    throw new ReviewError(
      "Could not link these accounts. Check whether either is already linked.",
    );
}
