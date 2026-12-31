import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
  createHash,
} from "node:crypto";
import { append, latest, latestVersion, verifyVault, vault, type adminDB } from "./genesisStore";
import { genesisRoom } from "./genesisRelease";
import { leagueOrigin, genesisBanner } from "./leagueShare";
import { ReviewError, teamKey } from "./dynasty";
import { changeRoster } from "./coachJobs";
import { fields, type Contact } from "./contactFields";
import { parseChanges, updateProfile } from "./contactEdits";
import { readLimits, type School } from "./onboardingTeams";
import {
  prestigePolicy,
  describeLimits,
  unrestricted,
  type TeamLimits,
} from "./teamLimits";
import type { SeasonData } from "./season";
import { saveSeason } from "./saveSeason";

type DB = ReturnType<typeof adminDB>;
type Receipt = {
  team: string;
  stars: number;
  player: number;
  at: string;
  league: string;
};
export type Invite = {
  id: string;
  token: string;
  owner: string;
  year: number;
  created: number;
  expires: number;
  recipient: string;
  cap: number;
  limits?: TeamLimits;
  instructions: string;
  method: "invite" | "search";
  revoked?: number;
  user?: string;
  discord?: string;
  accepted?: { revision: number; at: number };
  profile?: Contact;
  pending?: Receipt;
  joined?: Receipt;
  joinNotice?: { attempts: number; next: number; sent?: boolean };
  reviewedAt?: number;
  oauth?: { uid: string; discord: string };
};
export type Claim = { user_id: string; player_name: string; role: string };
const folder = "onboarding/" + genesisRoom + "/v1";
function key() {
  const secret =
    process.env.GENESIS_CONTACT_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw Error();
  return createHash("sha256")
    .update(JSON.stringify([folder, secret]))
    .digest();
}
// One encrypted, versioned ledger serializes competing claims and revocations.
export const inviteVersion = (db: DB) => latestVersion(db, folder);
export async function openLedger(db: DB) {
  await verifyVault(db);
  const { value, version } = await latest<string>(db, folder);
  let invites: Invite[] = [];
  if (value) {
    const bytes = Buffer.from(value, "base64");
    const cipher = createDecipheriv(
      "aes-256-gcm",
      key(),
      bytes.subarray(0, 12),
    );
    cipher.setAuthTag(bytes.subarray(12, 28));
    invites = JSON.parse(
      Buffer.concat([
        cipher.update(bytes.subarray(28)),
        cipher.final(),
      ]).toString(),
    );
  }
  return {
    invites,
    version,
    async save() {
      const iv = randomBytes(12),
        cipher = createCipheriv("aes-256-gcm", key(), iv);
      const data = Buffer.concat([
        cipher.update(JSON.stringify(invites)),
        cipher.final(),
      ]);
      const ok = await append(
        db,
        folder,
        version,
        Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64"),
      );
      if (!ok)
        throw new ReviewError(
          "Invites changed or could not be saved. Refresh and try again.",
        );
    },
  };
}
export function inviteSettings(input: Record<string, unknown>) {
  const { cap, method, instructions, recipient } = input;
  if (
    typeof cap !== "number" ||
    cap < 0.5 ||
    cap > 5 ||
    !Number.isInteger(cap * 2)
  )
    throw new ReviewError("Choose a half-star limit between 0.5 and 5.");
  if (
    typeof recipient !== "string" ||
    (recipient && !/^[1-9]\d{15,20}$/.test(recipient))
  )
    throw new ReviewError("Use the numeric Discord user ID.");
  if (
    (method !== "invite" && method !== "search") ||
    typeof instructions !== "string" ||
    instructions.length > 700
  )
    throw new ReviewError("Check the joining method and instructions.");
  return {
    recipient,
    cap,
    limits: readLimits(input.limits, cap),
    method,
    instructions: instructions.trim(),
  } as const;
}
export function createInvite(
  owner: string,
  year: number,
  input: Record<string, unknown>,
  now = Date.now(),
): Invite {
  return {
    owner,
    year,
    ...inviteSettings(input),
    id: randomBytes(12).toString("hex"),
    token: randomBytes(32).toString("hex"),
    created: now,
    expires: now + 7 * 86400000,
  };
}
export const inviteLink = (i: Invite) =>
  leagueOrigin +
  "/onboarding?v=genesis#invite=" +
  i.token +
  (i.recipient ? "&locked=1" : "");

// The old token must never inherit the broader sign-in options.
export function replaceLockedInvite(i: Invite, year: number, now = Date.now()) {
  if (
    !active(i, year) ||
    !i.recipient ||
    i.user ||
    i.accepted ||
    i.pending ||
    i.profile
  )
    throw new ReviewError("Only an unused Discord invitation can be replaced.");
  const replacement = createInvite(i.owner, year, { ...i, recipient: "" }, now);
  i.revoked = now;
  return replacement;
}
export function active(i: Invite, year: number) {
  return !i.revoked && !i.joined && i.expires > Date.now() && i.year === year;
}
export function checkInvite(
  i: Invite | undefined,
  year: number,
  uid: string,
  discord: string | undefined,
): asserts i is Invite {
  if (!i || i.revoked || (!active(i, year) && !i.joined && !i.pending))
    throw new ReviewError(
      "This invitation is no longer active. Ask the commissioner for a new one.",
    );
  if (
    !uid ||
    (i.recipient && i.recipient !== discord) ||
    (i.user && i.user !== uid) ||
    (i.discord && i.discord !== discord)
  )
    throw new ReviewError(
      "Sign in with the Discord account for this invitation.",
    );
}
export function requireRules(i: Invite, revision: number) {
  if (!i.accepted || i.accepted.revision !== revision)
    throw new ReviewError(
      "Review and accept the latest rules first. Refresh to open them.",
    );
}
const clean = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();
export function validateProfile(
  input: unknown,
  room: SeasonData,
  claims: Claim[],
) {
  const p = parseChanges(input);
  if (
    fields.some((k) => k !== "dynastyName" && k !== "discord" && !p[k]) ||
    !p.name ||
    p.name.length > 48 ||
    p.name.includes("@")
  )
    throw new ReviewError(
      "Enter your name, platform, platform username and time zone. Use up to 48 characters and no @ in your name.",
    );
  p.name = p.name.replace(/\s+/g, " ");
  if (
    room.players.some((x) => clean(x.name) === clean(p.name!)) ||
    claims.some((c) => clean(c.player_name || "") === clean(p.name!))
  )
    throw new ReviewError(
      "That coach name is taken. Choose a different display name.",
    );
  return {
    ...p,
    discord: p.discord || null,
    dynastyName: p.dynastyName || null,
  } as Contact;
}
export function prepareCoach(
  room: SeasonData,
  p: Contact,
  s: School,
  league: string,
  roles: { name: string; id: string }[],
) {
  const next = changeRoster(room, {
    action: "add",
    name: p.name,
    team: s.name,
  });
  const event = next.coachEvents!.at(-1)!;
  const player = next.players.find((x) => x.id === event.player)!;
  Object.assign(player, {
    overallRating: s.overall,
    offenseRating: s.offense,
    defenseRating: s.defense,
  });
  const map = room.discordTeamRoleIds ?? {};
  const matches = roles.filter(
    (r) =>
      teamKey(r.name) === teamKey(s.name) && !Object.values(map).includes(r.id),
  );
  if (!map[s.name] && matches.length === 1)
    next.discordTeamRoleIds = { ...map, [s.name]: matches[0].id };
  return {
    room: updateProfile(next, player.id, p),
    receipt: {
      team: s.name,
      stars: s.stars,
      player: player.id,
      at: event.at,
      league,
    },
  };
}
export async function claimsFor(db: DB) {
  const { data, error } = await db
    .from("season_participants")
    .select("user_id,player_name,role")
    .eq("season_id", genesisRoom);
  if (error || !data) throw Error();
  return data as Claim[];
}
export function hasSeat(room: SeasonData, i: Invite, r: Receipt) {
  return (
    room.coachEvents?.some(
      (e) =>
        e.action === "add" &&
        e.player === r.player &&
        e.at === r.at &&
        e.to === r.team,
    ) &&
    room.players.some(
      (p) =>
        p.id === r.player && p.name === i.profile?.name && p.team === r.team,
    )
  );
}
export async function resolvePending(db: DB, i: Invite, joined: boolean) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const book = await openLedger(db);
    const item = book.invites.find((x) => x.id === i.id);
    if (!item?.pending || item.pending.at !== i.pending?.at) return;
    if (joined) {
      item.joined = item.pending;
      item.joinNotice = { attempts: 0, next: 0 };
    }
    delete item.pending;
    try {
      await book.save();
      return;
    } catch {
      if (attempt === 2) throw Error();
    }
  }
}
export function hasClaim(claims: Claim[], i: Invite) {
  const rows = claims.filter(
    (c) =>
      c.user_id === i.user ||
      clean(c.player_name || "") === clean(i.profile!.name),
  );
  return (
    rows.length === 1 &&
    rows[0].user_id === i.user &&
    rows[0].player_name === i.profile!.name &&
    rows[0].role === "participant"
  );
}
export async function admit(
  db: DB,
  i: Invite,
  original: SeasonData,
  updated: string,
  next: SeasonData,
) {
  const saved = await saveSeason(db, genesisRoom, next, undefined, updated);
  if (saved.error || !saved.data?.[0]) {
    // An interrupted response may conceal a successful write. Reconcile on reload.
    if (!saved.data) throw Error();
    await resolvePending(db, i, false);
    throw new ReviewError("The roster changed. Refresh your team choices.");
  }
  const result = await db.from("season_participants").insert({
    season_id: genesisRoom,
    user_id: i.user,
    player_name: i.profile!.name,
    role: "participant",
    is_co_admin: false,
  });
  const claims = await claimsFor(db);
  if (!hasClaim(claims, i)) {
    if (
      result.error &&
      !claims.some((c) => c.player_name === i.profile!.name)
    ) {
      const undo = await saveSeason(
        db,
        genesisRoom,
        original,
        undefined,
        saved.data[0].updated_at,
      );
      if (!undo.error) await resolvePending(db, i, false);
    }
    throw new ReviewError(
      "Unable to verify membership. Refresh or ask the commissioner to check your seat.",
    );
  }
  await resolvePending(db, i, true);
}
export async function directCoachMessage(recipient: string, payload: object) {
  const call = async (path: string, body: object) => {
    const result = await fetch("https://discord.com/api/v10" + path, {
      method: "POST",
      headers: {
        Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok) throw Error();
    return result.json();
  };
  const dm = await call("/users/@me/channels", { recipient_id: recipient });
  if (
    dm.type !== 1 ||
    !/^\d+$/.test(dm.id) ||
    dm.recipients?.length !== 1 ||
    dm.recipients[0].id !== recipient
  )
    throw Error();
  await call("/channels/" + dm.id + "/messages", {
    ...payload,
    allowed_mentions: { parse: [] },
    enforce_nonce: true,
  });
}
export async function sendInvitation(i: Invite) {
  await directCoachMessage(i.recipient, {
    content:
      "🏈 **You’re invited to Genesis Dynasty!**\nReview the rules, complete your contact card and choose an available program.\n" +
      prestigePolicy +
      "\nYour invitation · " +
      describeLimits(i.cap, i.limits ?? unrestricted) +
      "\nThis private invite expires <t:" +
      Math.floor(i.expires / 1000) +
      ":R>.\n<" +
      inviteLink(i) +
      ">",
    embeds: [{ image: { url: genesisBanner } }],
    nonce: i.id,
  });
}

// Store only team filters, independently of invitation tokens and coach details.
type Eligibility = { cap: number; limits: TeamLimits };
export async function eligibilityStore(db: DB, owner: string) {
  if ((await db.storage.getBucket(vault)).data?.public !== false) throw Error();
  const path = "onboarding/" + genesisRoom + "/eligibility/" + owner;
  const { value, version } = await latest<Eligibility>(db, path);
  function check(expected: unknown) {
    if (expected !== version)
      throw new ReviewError("Eligibility changed. Reload before continuing.");
  }
  return {
    value,
    version,
    check,
    async save(expected: unknown, settings: Eligibility) {
      check(expected);
      const { cap, limits } = inviteSettings({
        cap: settings.cap,
        limits: settings.limits,
        method: "search",
        recipient: "",
        instructions: "",
      });
      if (value && JSON.stringify({ cap, limits }) === JSON.stringify(value))
        return version;
      if (!(await append(db, path, version, { cap, limits })))
        throw new ReviewError(
          "Could not save eligibility. Reload and try again.",
        );
      return version + 1;
    },
  };
}
