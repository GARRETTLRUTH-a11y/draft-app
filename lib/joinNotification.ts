import { resolveIdentity } from "./coachAccess";
import { genesisRoom } from "./genesisRelease";
import type { adminDB } from "./genesisStore";
import { IdleQueue, isScheduled } from "./scheduledReads";
import { directCoachMessage, inviteVersion, openLedger } from "./onboarding";
type DB = ReturnType<typeof adminDB>;

export async function commissioner(db: DB, owner: string) {
  const { data: room, error } = await db
    .from("seasons")
    .select("user_id")
    .eq("id", genesisRoom)
    .single();
  if (error || room?.user_id !== owner) throw Error();
  const {
    data: { user },
  } = await db.auth.admin.getUserById(owner);
  if (!user || user.id !== owner) throw Error();
  const { discord } = await resolveIdentity(db, genesisRoom, user);
  if (!discord) throw Error();
  return discord;
}

const joins = new IdleQueue();

// The encrypted ledger queues new completions only. Claim before delivery;
// a concurrent worker with the same ledger version cannot also claim it.
export async function notifyJoin(db: DB, id?: string) {
  try {
    const sweep = !id && isScheduled(db);
    if (sweep && await joins.unchanged("", () => inviteVersion(db))) return;
    const book = await openLedger(db);
    const i = book.invites.find(
      (x) =>
        (!id || x.id === id) &&
        x.joined &&
        x.profile &&
        x.joinNotice &&
        !x.joinNotice.sent &&
        x.joinNotice.attempts < 3 &&
        x.joinNotice.next <= Date.now(),
    );
    if (!i?.joinNotice || !i.joined || !i.profile) {
      if (sweep) {
        const retry = book.invites.reduce((at, x) => {
          const job = x.joinNotice;
          return x.joined && x.profile && job && !job.sent && job.attempts < 3
            ? Math.min(at, job.next) : at;
        }, Infinity);
        joins.idle("", book.version, retry);
      }
      return;
    }
    const job = i.joinNotice;
    job.attempts++;
    job.next = Date.now() + 35000;
    await book.save();
    const recipient = await commissioner(db, i.owner);
    if (recipient === i.discord) throw Error();
    const name = i.profile.name.replace(/[\r\n`]/g, " ");
    await directCoachMessage(recipient, {
      content:
        "🏈 **Genesis Dynasty · Onboarding complete**\nCoach **" +
        name +
        "** selected **" +
        i.joined.team +
        "**.",
      nonce: "j" + i.id,
    });
    for (let tries = 0; tries < 3; tries++) {
      const fresh = await openLedger(db);
      const record = fresh.invites.find((x) => x.id === i.id)?.joinNotice;
      if (!record || record.sent) return;
      record.sent = true;
      try {
        await fresh.save();
        return;
      } catch {
        if (tries === 2) throw Error();
      }
    }
  } catch {
    console.warn("Genesis commissioner join DM unconfirmed");
  }
}
