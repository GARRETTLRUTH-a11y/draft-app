import assert from "node:assert/strict";
import { test } from "node:test";
import {
  guideStore,
  botConnected,
  connectBot,
  validateGuide,
  emptyGuide,
} from "../lib/joinGuide";
import type { adminDB } from "../lib/genesisStore";
import type { User } from "@supabase/supabase-js";
type DB = ReturnType<typeof adminDB>;
const draft = {
  ...emptyGuide,
  name: "CFB Test",
  leagueId: "00127",
  description: "Check the advance clock",
  discordUrl: "https://discord.gg/abcdef",
  password: "pAsSOnly",
};
test("joining guide is encrypted separately, versioned, redacted and preserves the password on text edits", async () => {
  process.env.GENESIS_CONTACT_KEY = "test-only";
  const files = new Map<string, string>();
  const db = {
    storage: {
      getBucket: async () => ({ data: { public: false } }),
      from: () => ({
        list: async (path: string) => ({
          data: [...files.keys()]
            .filter((x) => x.startsWith(path + "/"))
            .sort()
            .reverse()
            .map((k) => ({ name: k.split("/").at(-1) })),
        }),
        download: async (k: string) => ({ data: new Blob([files.get(k)!]) }),
        upload: async (k: string, b: Buffer) => {
          if (files.has(k)) return { error: true };
          files.set(k, b.toString());
          return { error: null };
        },
      }),
    },
  } as unknown as DB;
  const first = await guideStore(db, "owner");
  const v = await first.save({ ...draft, version: 0 });
  assert.equal(v.protected, true);
  assert.equal(v.leagueId, "00127");
  assert.equal("password" in v, false);
  assert.equal(
    JSON.stringify([...files.values()]).includes(draft.password),
    false,
  );
  assert.equal((await guideStore(db, "other")).guide.password, "");
  await assert.rejects(() => first.save({ ...draft, version: 0 }));
  const next = await guideStore(db, "owner");
  await assert.rejects(() => next.save({ ...draft, version: 0 }));
  await next.save({ ...v, description: "Updated" });
  const edit = await guideStore(db, "owner");
  assert.equal(edit.guide.password, draft.password);
  assert.equal(edit.guide.description, "Updated");
  await edit.save({ ...edit.view, password: "" });
  assert.equal((await guideStore(db, "owner")).view.protected, false);
  await assert.rejects(() =>
    guideStore(
      {
        storage: { getBucket: async () => ({ data: { public: true } }) },
      } as unknown as DB,
      "owner",
    ),
  );
});
test("only accept Discord invitation links and preserve case-sensitive data", () => {
  for (const discordUrl of [
    "javascript:alert(1)",
    "https://discord.gg.evil/abc",
    "https://discord.com/invite/abc?x=y",
  ])
    assert.throws(() => validateGuide({ ...draft, discordUrl }, emptyGuide));
  assert.equal(
    validateGuide({ ...draft, password: " AbCd " }, emptyGuide).password,
    " AbCd ",
  );
});
test("linking is explicit, repeatable and limited to the verified Discord OAuth identity", async () => {
  const discord = "123456789012345678",
    user = {
      id: "me",
      identities: [{ id: discord, provider: "discord", user_id: "me" }],
    } as unknown as User;
  let link = "",
    writes = 0;
  const db = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: link ? { discord_user_id: link } : null,
          }),
        }),
      }),
      insert: async (row: { user_id: string; discord_user_id: string }) => {
        assert.equal(row.user_id, user.id);
        link = row.discord_user_id;
        writes++;
        return { error: null };
      },
    }),
  } as unknown as DB;
  assert.equal(await botConnected(db, user.id, discord), false);
  await assert.rejects(() => connectBot(db, user, "123456789012345679"));
  await connectBot(db, user, discord);
  await connectBot(db, user, discord);
  assert.equal(await botConnected(db, user.id, discord), true);
  assert.equal(writes, 1);
});
