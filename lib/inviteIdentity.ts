import type { User } from "@supabase/supabase-js";
import { resolveIdentity } from "./coachAccess";
import { genesisRoom } from "./genesisRelease";
import { ReviewError } from "./dynasty";
import { active, checkInvite, type Invite } from "./onboarding";
import type { adminDB } from "./genesisStore";

type DB = ReturnType<typeof adminDB>;

// If the auth service omitted the Discord identity, verify the provider
// token against Discord itself. No guild, bot, or user-supplied ID is used.
async function discordAccount(token: unknown, user: User) {
  if (typeof token !== "string" || !/^[A-Za-z0-9._~-]{10,512}$/.test(token))
    throw new ReviewError("Sign in with Discord again to verify your account.");
  const response = await fetch("https://discord.com/api/v10/users/@me", {
    headers: { Authorization: "Bearer " + token },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response?.ok)
    throw new ReviewError(
      "Discord couldn’t verify your login. Sign in with Discord again.",
    );
  const profile = await response.json();
  if (
    profile?.bot ||
    profile?.system ||
    typeof profile?.id !== "string" ||
    !/^[1-9]\d{15,20}$/.test(profile.id)
  )
    throw new ReviewError("Use your personal Discord account.");
  if (
    !user.email_confirmed_at ||
    !user.email ||
    profile.verified !== true ||
    typeof profile.email !== "string" ||
    profile.email.toLowerCase() !== user.email.toLowerCase()
  )
    throw new ReviewError(
      "Verify your Discord email and sign in again with the same Discord account.",
    );
  return profile.id as string;
}

export async function inviteIdentity(
  db: DB,
  user: User,
  i: Invite,
  year: number,
  providerToken?: unknown,
) {
  if (!user.id || user.is_anonymous)
    throw new ReviewError("Sign in with email or Discord.");
  if (i.revoked || (!active(i, year) && !i.joined && !i.pending))
    throw new ReviewError(
      "This invitation is no longer active. Ask the commissioner for a new one.",
    );
  if (i.user && i.user !== user.id)
    throw new ReviewError(
      "Sign in with the account you started this invitation with.",
    );
  // A private link can bind to an authenticated email account at agreement.
  // A typed username never proves Discord ownership. Preserve Discord locks.
  const emailAllowed =
    !i.recipient && !i.discord && !!user.email && !!user.email_confirmed_at;
  if (
    emailAllowed &&
    (i.user === user.id ||
      (!providerToken &&
        !i.oauth &&
        user.app_metadata?.provider === "email" &&
        !user.identities?.some((x) => x.provider === "discord")))
  )
    return { discord: undefined };
  // Standard Discord OAuth and existing bot links already have verified IDs.
  const session = await resolveIdentity(db, genesisRoom, user);
  if (session.discord) return { discord: session.discord };
  const { data, error } = await db.auth.admin.getUserById(user.id);
  if (error || !data.user || data.user.id !== user.id || data.user.is_anonymous)
    throw new ReviewError("Please sign in again with Discord.");
  const fresh = await resolveIdentity(db, genesisRoom, data.user);
  if (fresh.discord) return { discord: fresh.discord, account: data.user };
  const saved = i.oauth?.uid === user.id ? i.oauth.discord : undefined;
  if (!saved && !providerToken)
    return emailAllowed ? { discord: undefined } : null;
  const discord = saved || (await discordAccount(providerToken, data.user));
  checkInvite(i, year, user.id, discord);
  const { data: link, error: lookupError } = await db
    .from("discord_links")
    .select("user_id")
    .eq("discord_user_id", discord)
    .maybeSingle();
  if (lookupError) throw Error();
  if (link && link.user_id !== user.id)
    throw new ReviewError(
      "This Discord account is already linked to another login.",
    );
  return { discord, storeProof: !saved };
}
