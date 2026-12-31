import test from "node:test";
import assert from "node:assert/strict";
import type { User } from "@supabase/supabase-js";
import { inviteIdentity } from "../lib/inviteIdentity";
import { createInvite, checkInvite, requireRules } from "../lib/onboarding";
import { unrestricted } from "../lib/teamLimits";

process.env.DISCORD_BOT_TOKEN = "simulated-bot-token";
const target = "123456789012345678",
  other = "123456789012345679";
const coach = {
  id: "coach",
  identities: [],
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
  const state = { user: coach, link: "", saves: 0 };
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
  const book = {
    version: 1,
    invites: [invite],
    save: async () => {
      state.saves++;
    },
  };
  return {
    state,
    invite,
    run: (args: object = {}, now = Date.now()) =>
      inviteIdentity(
        db,
        coach,
        book,
        invite,
        2029,
        { action: "view", ...args },
        now,
      ),
  };
}
test("missing session identity resolves from authoritative user data, never profile metadata", async () => {
  const { state, run } = fixture();
  assert.deepEqual(await run(), {
    step: "verify",
    targeted: true,
    sent: false,
  });
  state.user = {
    ...coach,
    identities: [{ id: target, user_id: coach.id, provider: "discord" }],
  } as unknown as User;
  assert.equal(await run(), target);
  assert.equal(state.saves, 0);
});
test("only invited Discord can verify, no team or rules bypass", async (t) => {
  const { state, run, invite } = fixture();
  let code = "";
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      const payload = JSON.parse(options.body as string);
      if (url.endsWith("/users/@me/channels")) {
        assert.equal(payload.recipient_id, target);
        return Response.json({
          id: "123",
          type: 1,
          recipients: [{ id: target }],
        });
      }
      code = payload.content.match(/[0-9]{6}/)[0];
      assert.ok(!payload.content.includes(invite.token));
      return Response.json({});
    },
  );
  assert.deepEqual(await run({ verification: "send", discordId: other }), {
    step: "verify",
    targeted: true,
    sent: true,
  });
  assert.match(code, /^\d{6}$/);
  await assert.rejects(run({ verification: "send" }), /minute/);
  await assert.rejects(
    run({ verification: "confirm", code: "wrong" }),
    /not match/,
  );
  assert.equal(invite.user, undefined);
  assert.equal(await run({ verification: "confirm", code }), target);
  assert.equal(invite.verification?.code, undefined);
  assert.equal(await run(), target);
  assert.throws(() => checkInvite(invite, 2029, "other", target));
  assert.throws(() => requireRules(invite, 1));
  assert.equal(invite.joined, undefined);
  state.link = "other";
  await assert.rejects(run(), /another login/);
});
test("expired, exhausted, wrong login, revoked and linked elsewhere cannot redeem", async () => {
  const { invite, run, state } = fixture();
  const v = (invite.verification = {
    uid: coach.id,
    discord: target,
    sent: Date.now(),
    attempts: 0,
    count: 1,
    code: "111111",
  });
  const confirm = { verification: "confirm", code: v.code };
  await assert.rejects(run(confirm, v.sent + 600001));
  v.uid = "someoneElse";
  await assert.rejects(run(confirm));
  v.uid = coach.id;
  v.attempts = 5;
  await assert.rejects(run(confirm));
  v.attempts = 0;
  state.link = "different";
  await assert.rejects(run(confirm));
  state.link = "";
  invite.revoked = 1;
  await assert.rejects(run(confirm));
  assert.equal(invite.user, undefined);
});
test("untargeted link requires an explicit Discord ID and proof", async () => {
  const { run } = fixture("");
  assert.deepEqual(await run(), {
    step: "verify",
    targeted: false,
    sent: false,
  });
  await assert.rejects(
    run({ verification: "send", discordId: "name" }),
    /numeric/,
  );
});
