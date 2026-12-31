import { after } from "next/server";
import { notifyJoin } from "@/lib/joinNotification";
import {
  botConnected,
  connectBot,
  guideStore,
  pairAfterJoin,
} from "@/lib/joinGuide";
import { walkthrough } from "@/lib/onboardingPreview";
import { adminDB } from "@/lib/genesisStore";
import { genesisRoom, weeklyRelease } from "@/lib/genesisRelease";
import { memberAccess } from "@/lib/memberAccess";
import { inviteIdentity } from "@/lib/inviteIdentity";
import { latestRevision, readEdition } from "@/lib/handbookStore";
import { ReviewError } from "@/lib/dynasty";
import { readSnapshot } from "@/lib/readDynasty";
import {
  defaultPrestigeCap,
  newCoachLimits,
  publicLimits,
  unrestricted,
  type TeamLimits,
} from "@/lib/teamLimits";
import { confirmedSchool, eligibleSchools } from "@/lib/onboardingTeams";
import { listGenesisDiscordRoles } from "@/lib/discordPvpThreads";
import type { SeasonData } from "@/lib/season";
import {
  active,
  admit,
  checkInvite,
  claimsFor,
  createInvite,
  replaceLockedInvite,
  hasClaim,
  hasSeat,
  inviteLink,
  inviteSettings,
  eligibilityStore,
  openLedger,
  prepareCoach,
  requireRules,
  resolvePending,
  sendInvitation,
  validateProfile,
  type Invite,
} from "@/lib/onboarding";

const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function programs(
  room: SeasonData,
  cap: number,
  limits: TeamLimits = unrestricted,
) {
  const league = Number(process.env.GENESIS_LEAGUE_ID);
  const feed = await readSnapshot(
    league,
    process.env.DYNASTY_API_KEY!.trim(),
    true,
  ).catch(() => null);
  if (!feed?.league.data.name?.trim())
    throw new ReviewError(
      "Dynasty is unavailable. Refresh to try again. Your progress is saved.",
    );
  return {
    schools: eligibleSchools(room, feed, cap, league, Date.now(), limits),
    synced: feed.league.data.last_sync_at,
    league: feed.league.data.name,
  };
}
async function welcome(db: ReturnType<typeof adminDB>, i: Invite) {
  const [{ view }, linked] = await Promise.all([
    guideStore(db, i.owner),
    botConnected(db, i.user!, i.discord).catch(() => false),
  ]);

  return reply({
    step: "welcome",
    year: i.year,
    profile: i.profile,
    team: i.joined!.team,
    stars: i.joined!.stars,
    league: view.name || i.joined!.league,
    guide: view,
    linked,
    emailAccount: !i.discord,
    instructions: i.instructions,
    method: i.method,
  });
}
export async function POST(request: Request) {
  try {
    const auth = request.headers.get("authorization");
    if (!weeklyRelease() || !auth || !/^Bearer \S+$/i.test(auth))
      return reply({ error: "Sign in with email or Discord." }, 401);
    if (
      request.headers.get("content-type")?.split(";")[0] !==
        "application/json" ||
      Number(request.headers.get("content-length")) > 8192
    )
      return reply({}, 400);
    const input = await request.json().catch(() => null);
    const action = input?.action;
    if (!action || typeof action !== "string") return reply({}, 400);
    const db = adminDB();
    if (
      [
        "list",
        "create",
        "revoke",
        "replaceLocked",
        "preview",
        "saveEligibility",
        "walkthrough",
        "guide",
        "saveGuide",
        "alerts",
        "review",
      ].includes(action)
    ) {
      const owner = await memberAccess(request);
      if (
        !owner?.owner ||
        owner.id !== genesisRoom ||
        !("season_data" in owner.data)
      )
        return reply({ error: "Commissioner access required." }, 403);
      const room = owner.data.season_data as SeasonData;
      if (action === "guide" || action === "saveGuide") {
        const store = await guideStore(db, owner.userId);
        return reply(action === "guide" ? store.view : await store.save(input));
      }
      if (action === "saveEligibility") {
        const settings = inviteSettings({
          cap: input.cap,
          limits: input.limits,
          recipient: "",
          method: "search",
          instructions: "",
        });
        const { schools, synced } = await programs(
          room,
          settings.cap,
          settings.limits,
        );
        const store = await eligibilityStore(db, owner.userId);
        const revision = await store.save(input.revision, settings);
        return reply({ schools, synced, revision });
      }
      // Preview requests return before the invitation ledger or any write path.
      if (action === "preview" || action === "walkthrough") {
        const { cap, method, instructions, limits } = inviteSettings({
          ...input,
          recipient: "",
        });
        if (action === "preview") {
          const { schools, synced } = await programs(room, cap, limits);
          return reply({ schools, synced });
        }
        const screen = await walkthrough(
          room,
          { cap, method, instructions, limits },
          input,
          {
            revision: () => latestRevision(db),
            edition: (rev) => readEdition(db, rev),
            claims: () => claimsFor(db),
            programs: () => programs(room, cap, limits),
          },
        );
        if (screen.step === "welcome" && "league" in screen) {
          const { view } = await guideStore(db, owner.userId);
          return reply({
            ...screen,
            league: view.name || screen.league,
            guide: view,
            linked: false,
          });
        }
        return reply(screen);
      }
      const book = await openLedger(db);
      if (action === "alerts") {
        return reply({
          alerts: book.invites
            .filter(
              (i) =>
                i.owner === owner.userId &&
                i.year === room.seasonYear &&
                i.joined &&
                !i.reviewedAt,
            )
            .map((i) => ({
              id: i.id,
              name: i.profile?.name,
              team: i.joined!.team,
              at: i.joined!.at,
              method: i.method,
              role: !!room.discordTeamRoleIds?.[i.joined!.team],
            })),
        });
      }
      let notice = "";
      if (action === "review") {
        const item = book.invites.find(
          (i) => i.id === input.id && i.owner === owner.userId && i.joined,
        );
        if (!item) throw new ReviewError("Refresh the invite tracker.");
        if (!item.reviewedAt) {
          item.reviewedAt = Date.now();
          await book.save();
        }
        return reply({ reviewed: true });
      }
      const eligibility = await eligibilityStore(db, owner.userId);
      if (action === "create") {
        eligibility.check(input.revision);
        if (!eligibility.value)
          throw new ReviewError(
            "Save team eligibility before creating an invite.",
          );
        const item = createInvite(owner.userId, room.seasonYear, {
          ...input,
          ...eligibility.value,
        });
        if (input.send === true && !item.recipient)
          throw new ReviewError(
            "Enter a Discord user ID for a direct message.",
          );
        if (
          item.recipient &&
          book.invites.some(
            (x) =>
              active(x, room.seasonYear) &&
              [x.recipient, x.discord].includes(item.recipient),
          )
        )
          throw new ReviewError(
            "An invite already exists for this account. Copy it below or revoke it first.",
          );
        if (!(await programs(room, item.cap, item.limits)).schools.length)
          throw new ReviewError(
            "No schools qualify right now. Adjust team eligibility before inviting a coach.",
          );
        book.invites.unshift(item);
        await book.save();
        notice = "Invite created. Copy the private link below.";
        if (input.send === true) {
          try {
            await sendInvitation(item);
            notice = "Invitation sent by Discord DM.";
          } catch {
            notice =
              "Discord delivery could not be confirmed. Copy the same private link below and send it directly.";
          }
        }
      }
      if (action === "replaceLocked") {
        const old = book.invites.find(
          (x) => x.owner === owner.userId && x.id === input.id,
        );
        if (!old) throw new ReviewError("Refresh the invite tracker.");
        book.invites.unshift(replaceLockedInvite(old, room.seasonYear));
        await book.save();
        notice =
          "Old invite revoked. Copy the new private link below and send it directly to the coach.";
      }
      if (action === "revoke") {
        const item = book.invites.find(
          (x) => x.id === input.id && x.owner === owner.userId,
        );
        if (!item || !active(item, room.seasonYear) || item.pending)
          throw new ReviewError(
            "This invite can no longer be revoked. Refresh the list.",
          );
        item.revoked = Date.now();
        await book.save();
        notice = "Invite revoked.";
      }
      const previous = book.invites.find(
        (i) =>
          i.year === room.seasonYear && i.owner === owner.userId && i.limits,
      );
      return reply({
        revision: eligibility.version,
        defaults: eligibility.value ?? {
          cap: previous?.cap ?? defaultPrestigeCap,
          limits: previous?.limits ?? newCoachLimits,
        },
        notice,
        year: room.seasonYear,
        items: book.invites
          .filter((i) => i.owner === owner.userId)
          .map((i) => {
            const done = i.joined ?? i.pending;
            const state = i.joined
              ? "Joined"
              : i.pending
                ? "Confirming"
                : i.revoked
                  ? "Revoked"
                  : !active(i, room.seasonYear)
                    ? "Expired"
                    : i.profile
                      ? "Choosing Team"
                      : i.accepted
                        ? "Contact Details"
                        : "Invited";
            return {
              id: i.id,
              cap: i.cap,
              limits: i.limits ?? unrestricted,
              created: i.created,
              expires: i.expires,
              recipient: i.discord || i.recipient,
              replaceable: !!(
                i.recipient &&
                !i.user &&
                !i.accepted &&
                !i.pending &&
                active(i, room.seasonYear)
              ),
              state,
              accepted: i.accepted,
              reviewed: !!i.reviewedAt,
              name: i.profile?.name,
              link:
                active(i, room.seasonYear) && !i.pending
                  ? inviteLink(i)
                  : undefined,
              team: done?.team,
              contact: done ? i.profile : undefined,
              role: done && !!room.discordTeamRoleIds?.[done.team],
              method: i.method,
            };
          }),
      });
    }
    if (
      !["view", "agree", "profile", "join", "password", "linkBot"].includes(
        action,
      ) ||
      typeof input.token !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.token)
    )
      return reply({ error: "Open your private invitation link." }, 400);
    const {
      data: { user },
      error,
    } = await db.auth.getUser(auth.slice(7));
    if (error || !user || user.is_anonymous)
      return reply({ error: "Sign in with email or Discord." }, 401);
    const book = await openLedger(db);
    const i = book.invites.find((x) => x.token === input.token);
    if (!i)
      throw new ReviewError(
        "Check your invitation link or ask the commissioner for another.",
      );
    const { data: row, error: issue } = await db
      .from("seasons")
      .select("user_id,season_data,updated_at")
      .eq("id", genesisRoom)
      .single();
    if (issue || !row?.season_data) throw Error();
    const room = row.season_data as SeasonData;
    if (row.user_id !== i.owner || user.id === row.user_id)
      throw new ReviewError("This invitation is for a new coach.");
    const result = await inviteIdentity(
      db,
      user,
      i,
      room.seasonYear,
      action === "view" ? input.discordOAuth : undefined,
    );
    if (!result) return reply({ step: "discord" });
    const { discord } = result;
    checkInvite(i, room.seasonYear, user.id, discord);
    const claims = await claimsFor(db);
    // Save only the verified IDs on this private invitation. A view never
    // accepts the rules, reserves a team or links a global Discord account.
    if (result.storeProof && discord) {
      i.oauth = { uid: user.id, discord };
      await book.save();
    }
    const receipt = i.joined ?? i.pending;
    if (receipt) {
      if (hasSeat(room, i, receipt) && hasClaim(claims, i)) {
        if (i.pending) {
          await resolvePending(db, i, true);
          after(() => notifyJoin(db, i.id));
        }
        if (
          i.year !== room.seasonYear ||
          i.user !== user.id ||
          i.discord !== discord
        )
          throw new ReviewError("This onboarding period has ended.");
        if (action === "password")
          return reply({
            password: (await guideStore(db, i.owner)).guide.password,
          });
        if (action === "linkBot") {
          if (discord)
            await connectBot(db, result.account ?? user, discord, i.oauth);
          else await pairAfterJoin(db, user.id, input.link);
        }
        return await welcome(db, { ...i, joined: receipt });
      }
      if (
        i.pending &&
        Date.now() - Date.parse(receipt.at) > 90000 &&
        !room.coachEvents?.some(
          (e) => e.at === receipt.at && e.player === receipt.player,
        ) &&
        !claims.some((c) => c.user_id === user.id)
      ) {
        await resolvePending(db, i, false);
        throw new ReviewError(
          "The save was interrupted. Refresh and choose again.",
        );
      }
      throw new ReviewError(
        "This seat needs verification. Refresh or contact your commissioner.",
      );
    }
    if (
      claims.some((c) => c.user_id === user.id) ||
      book.invites.some(
        (x) =>
          x !== i &&
          (x.user === user.id || (!!discord && x.discord === discord)) &&
          (x.pending || active(x, room.seasonYear)),
      )
    )
      throw new ReviewError(
        "This account already has a seat or another invitation in progress.",
      );
    if (action === "password" || action === "linkBot")
      return reply({ error: "Finish joining the league first." }, 403);
    const revision = await latestRevision(db);
    const identity = user.identities?.find(
      (x) => x.provider === "discord",
    )?.identity_data;
    const common = {
      cap: i.cap,
      limits: publicLimits(i.limits ?? unrestricted),
      year: i.year,
      expires: i.expires,
      revision,
      handle: identity?.preferred_username || identity?.user_name || "",
    };
    if (action === "agree") {
      if (input.accepted !== true || input.revision !== revision || !revision)
        throw new ReviewError(
          "Review the current rulebook and confirm your agreement.",
        );
      i.user = user.id;
      i.discord = discord;
      i.accepted = { revision, at: Date.now() };
      await book.save();
      return reply({ ...common, step: "profile", profile: i.profile });
    }
    if (action === "view" && i.accepted?.revision !== revision)
      return reply({
        ...common,
        step: "rules",
        changed: !!i.accepted,
        book: await readEdition(db, revision),
      });
    requireRules(i, revision);
    if (i.user !== user.id || i.discord !== discord)
      throw new ReviewError(
        "Use the account you started this invitation with.",
      );
    if (action === "profile") {
      i.profile = validateProfile(input.profile, room, claims);
      await book.save();
    }
    if (!i.profile) {
      if (action !== "view")
        throw new ReviewError("Complete your contact details first.");
      return reply({ ...common, step: "profile" });
    }
    const { schools, synced, league } = await programs(room, i.cap, i.limits);
    if (action !== "join")
      return reply({
        ...common,
        step: "team",
        schools,
        synced,
        profile: i.profile,
        version:
          book.version + (action === "profile" || result.storeProof ? 1 : 0),
      });
    const school = confirmedSchool(schools, input);
    if (
      input.version !== book.version ||
      book.invites.some((x) => x.pending?.team === input.team)
    )
      throw new ReviewError(
        "Availability or your invitation changed. Refresh your choices before confirming.",
      );
    const roles = room.discordTeamRoleIds?.[school.name]
      ? []
      : await listGenesisDiscordRoles().catch(() => []);
    const { room: next, receipt: seat } = prepareCoach(
      room,
      validateProfile(i.profile, room, claims),
      school,
      league,
      roles,
    );
    requireRules(i, await latestRevision(db));
    checkInvite(i, room.seasonYear, user.id, discord);
    i.pending = seat;
    await book.save();
    await admit(db, i, room, row.updated_at, next);
    after(() => notifyJoin(db, i.id));
    return await welcome(db, { ...i, joined: seat });
  } catch (error) {
    return error instanceof ReviewError
      ? reply({ error: error.message }, 409)
      : reply(
          {
            error:
              "Could not verify the latest league data. Refresh before trying again.",
          },
          503,
        );
  }
}
