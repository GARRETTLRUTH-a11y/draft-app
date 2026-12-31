import test from "node:test";
import assert from "node:assert/strict";
import type { User } from "@supabase/supabase-js";
import { inviteIdentity } from "../lib/inviteIdentity";
import { createInvite, checkInvite, requireRules } from "../lib/onboarding";
import { unrestricted } from "../lib/teamLimits";

const target = "123456789012345678",
  other = "123456789012345679";
const coach = {
  id: "coach",
  identities: [],
  email: "new@example.com",
  email_confirmed_at: "2026-12-31T00:00:00Z",
  user_metadata: { provider_id: target },
} as unknown as User;
function fixture(recipient = target) {
  const invite = createInvite("owner", 2029, {
    recipient,
    method: "invite",
    cap: 3,
    limits: unrestricted,
    instructions: "",
  });
  const state = { user: coach, link: "" };
  const db = {
    auth: {
      admin: { getUserById: async () => ({ data: { user: state.user } }) },
    },
    from: (table: string) => ({
      select: () => ({
        eq: (key: string) =>
          table === "season_participants"
            ? { data: [] }
            : {
                maybeSingle: async () => ({
                  data:
                    key === "discord_user_id" && state.link
                      ? { user_id: state.link }
                      : null,
                }),
              },
      }),
    }),
  } as unknown as Parameters<typeof inviteIdentity>[0];

  return {
    state,
    invite,
    run: (providerToken?: unknown) =>
      inviteIdentity(db, coach, invite, 2029, providerToken),
  };
}
const discordUser = {
  ...coach,
  identities: [{ id: target, provider: "discord", user_id: coach.id }],
} as unknown as User;
test("new coach with a Discord OAuth identity needs no server membership, bot link or DM", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw Error("unexpected Discord call");
  });
  const { state, run } = fixture();
  assert.equal(await run(), null);
  state.user = discordUser;
  assert.equal((await run())?.discord, target);
});
test("resolve a missing identity directly with Discord and keep the verified IDs scoped to this invite", async (t) => {
  const { invite, run, state } = fixture();
  let calls = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      calls++;
      assert.equal(url, "https://discord.com/api/v10/users/@me");
      assert.equal(
        new Headers(options.headers).get("authorization"),
        "Bearer test-provider-token",
      );
      assert.equal(options.redirect, "error");
      return Response.json({ id: target, verified: true, email: coach.email });
    },
  );
  const result = await run("test-provider-token");
  assert.equal(result?.discord, target);
  assert.ok(result?.storeProof);
  assert.equal(invite.user, undefined);
  assert.throws(() => requireRules(invite, 1));
  invite.oauth = { uid: coach.id, discord: target };
  assert.equal((await run())?.discord, target);
  assert.equal(calls, 1);
  assert.equal(invite.joined, undefined);
  assert.throws(() => checkInvite(invite, 2029, coach.id, other));
  state.link = "different";
  await assert.rejects(run(), /another login/);
});
test("editable metadata, old codes and IDs never establish a Discord identity", async () => {
  const { invite, run } = fixture(target);
  Object.assign(invite, {
    verification: { uid: coach.id, discord: target, verified: true },
  });
  assert.equal(await run(), null);
  invite.oauth = { uid: "other", discord: target };
  assert.equal(await run(), null);
  await assert.rejects(run({ discordId: target, code: "123456" }));
});
test("wrong Discord, unverified email, failed authorization and revoked invites fail closed", async (t) => {
  const { invite, run } = fixture();
  const token = "test-provider-token";
  let result: object = { id: other, email: coach.email, verified: true };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(result, { status: Object.keys(result).length ? 200 : 401 }),
  );
  await assert.rejects(run(token), /account for this invitation/);
  result = { id: target, email: coach.email, verified: false };
  await assert.rejects(run(token), /email/);
  result = { id: target, email: "different@example.com", verified: true };
  await assert.rejects(run(token), /email/);
  result = {};
  await assert.rejects(run(token), /verify/);
  invite.revoked = 1;
  await assert.rejects(run(token), /no longer active/);
  assert.equal(invite.oauth, undefined);
});

test("a confirmed email account can join via private link only and keeps access after linking Discord", async () => {
  const { run, invite, state } = fixture("");
  assert.deepEqual(await run(), { discord: undefined });
  invite.user = coach.id;
  state.user = discordUser;
  assert.deepEqual(await run(), { discord: undefined });
  invite.user = "someone-else";
  await assert.rejects(run(), /account/);
  const locked = fixture(target);
  assert.equal(await locked.run(), null);
});
