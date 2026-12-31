import { randomInt, randomBytes } from "node:crypto";
import type { User } from "@supabase/supabase-js";
import { resolveIdentity } from "./coachAccess";
import { genesisRoom } from "./genesisRelease";
import { ReviewError } from "./dynasty";
import {
  active,
  claimsFor,
  checkInvite,
  directCoachMessage,
  type Invite,
  type openLedger,
} from "./onboarding";
import type { adminDB } from "./genesisStore";
type DB = ReturnType<typeof adminDB>;
type Book = Awaited<ReturnType<typeof openLedger>>;
export type Verification = { step: "verify"; targeted: boolean; sent: boolean };

// The signed-in user may have no identities in the session response. Read
// authoritative provider records, never the editable profile or a display name.
export async function inviteIdentity(
  db: DB,
  user: User,
  book: Book,
  i: Invite,
  year: number,
  input: Record<string, unknown>,
  now = Date.now(),
): Promise<string | Verification> {
  const resolved = await resolveIdentity(db, genesisRoom, user);
  if (resolved.discord) return resolved.discord;
  const { data, error } = await db.auth.admin.getUserById(user.id);
  if (error || !data.user || data.user.id !== user.id || data.user.is_anonymous)
    throw new ReviewError("Please sign in again with Discord.");
  const fresh = await resolveIdentity(db, genesisRoom, data.user);
  if (fresh.discord) return fresh.discord;

  const v = i.verification;
  const uid = user.id;
  const target = i.discord || i.recipient;
  const owned = v?.uid === uid ? v : undefined;
  if (
    !owned?.verified &&
    (!active(i, year) || i.pending || i.joined || (i.user && i.user !== uid))
  )
    throw new ReviewError(
      "Reopen an active invite with the account you used to join.",
    );
  const request = input.action === "view" ? input.verification : undefined;
  const sent = !!owned?.code && owned.sent + 600000 > now && owned.attempts < 5;
  if (!owned?.verified && !request) {
    console.info("Genesis onboarding needs Discord verification");
    return { step: "verify", targeted: !!target, sent };
  }
  const discord =
    owned?.verified || request === "confirm"
      ? owned?.discord
      : target || input.discordId;
  if (!owned?.verified && request === "confirm" && !sent)
    throw new ReviewError("Request a new Discord code before continuing.");
  if (typeof discord !== "string" || !/^[1-9]\d{15,20}$/.test(discord))
    throw new ReviewError("Enter your numeric Discord user ID.");
  checkInvite(i, year, uid, discord);
  const { data: link, error: lookupError } = await db
    .from("discord_links")
    .select("user_id")
    .eq("discord_user_id", discord)
    .maybeSingle();
  if (lookupError) throw Error();
  if (link && link.user_id !== uid)
    throw new ReviewError(
      "This Discord is linked to another login. Switch to that account.",
    );
  if (owned?.verified) return discord;
  if (
    (await claimsFor(db)).some((c) => c.user_id === uid) ||
    book.invites.some(
      (x) =>
        x !== i &&
        (x.user === uid || x.discord === discord || x.recipient === discord) &&
        (x.pending || active(x, year)),
    )
  ) {
    throw new ReviewError(
      "You already have a seat or a different active invitation. Open the invitation sent directly to your Discord account.",
    );
  }
  if (request === "send") {
    if (v && now - v.sent < 60000)
      throw new ReviewError("Wait one minute before requesting another code.");
    if (v && now - v.sent < 3600000 && v.count >= 5)
      throw new ReviewError("Too many codes requested. Try again in an hour.");
    const code = String(randomInt(100000, 1000000));
    i.verification = {
      uid,
      discord,
      code,
      sent: now,
      count: v && now - v.sent < 3600000 ? v.count + 1 : 1,
      attempts: 0,
    };
    await book.save();
    try {
      await directCoachMessage(discord, {
        content:
          "Genesis Dynasty sign-in code **" +
          code +
          "**. Enter it only on your Genesis invitation page within 10 minutes. Never share it. Ignore this message if you didn’t request it.",
        nonce: randomBytes(12).toString("hex"),
      });
    } catch {
      throw new ReviewError(
        "The bot couldn’t DM you. Allow DMs from the Genesis server or choose Switch Discord Account and sign in with Discord.",
      );
    }
    return { step: "verify", targeted: !!target, sent: true };
  }
  if (request !== "confirm" || !owned?.code || !sent)
    throw new ReviewError("Request a new code.");
  if (input.code !== owned.code) {
    owned.attempts++;
    await book.save();
    throw new ReviewError(
      owned.attempts >= 5
        ? "Request a new code."
        : "That code did not match. Enter the latest code from Discord.",
    );
  }
  delete owned.code;
  owned.verified = true;
  // Proof applies only to this invite and this authenticated user. No global
  // Discord link, league membership or rule acceptance is created here.
  i.user = uid;
  i.discord = discord;
  await book.save();
  return discord;
}
