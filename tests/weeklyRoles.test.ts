import test from "node:test";
import assert from "node:assert/strict";
import { weeklyRoles } from "../lib/weeklyRoles";
import { weeklyText } from "../lib/weeklyText";
import { sendWeeklyText } from "../lib/discordSend";

const guild = "112233445566778899";
const roles = [
  "Baylor",
  "Florida",
  "LSU",
  "Georgia Tech",
  "Georgia Tech",
  "North Carolina",
  "NC State",
].map((name, i) => ({
  id: "12345678901234567" + i,
  name,
  permissions: "0",
  position: 1,
  managed: false,
}));
const { mention, display } = weeklyRoles({}, guild, roles);
const tag = (i: number) => "<@&" + roles[i].id + ">";
test("School matches use the whole name, explicit mappings and aliases", () => {
  assert.equal(
    mention(
      "Baylor’s @LSU · Florida State at Florida · UNC vs North Carolina State",
    ),
    tag(0) +
      "’s " +
      tag(2) +
      " · Florida State at " +
      tag(1) +
      " · " +
      tag(5) +
      " vs " +
      tag(6),
  );
  assert.equal(mention("Georgia Tech"), "Georgia Tech");
  const mapped = weeklyRoles(
    { discordTeamRoleIds: { "Georgia Tech": roles[4].id } },
    guild,
    roles,
  );
  assert.equal(mapped.mention("Georgia Tech"), tag(4));
  assert.equal(display(mention("Baylor at LSU")), "@Baylor at @LSU");
  const untouched =
    "https://genesiscfb.com/Baylor <https://example.com/LSU> Baylorville " +
    tag(0);
  assert.equal(mention(untouched), untouched);
});
test("All weekly sections and recaps paginate after inserting complete mentions", () => {
  const posts = weeklyText(
    "Week 6",
    2029,
    "**Power rankings** · " +
      "Baylor vs LSU. ".repeat(160) +
      "\n**Recruiting**\nFlorida",
    {
      title: "Week 5 recap",
      description: "Baylor",
      footer: { text: "LSU" },
      fields: [{ name: "Baylor", value: "Florida" }],
      url: "https://example.com/Baylor",
    } as NonNullable<Parameters<typeof weeklyText>[3]>,
    mention,
  );
  assert.ok(posts.length > 3);
  assert.ok(
    posts.every(
      (p) => p.length <= 2000 && !p.replace(/<@&\d+>/g, "").includes("<@&"),
    ),
  );
  assert.equal(posts.join("").split(tag(0)).length - 1, 162);
  assert.ok(posts.at(-1)?.includes("### " + tag(0) + "\n" + tag(1)));
});
test("Discord transport suppresses role notifications", async (t) => {
  const old = process.env.DISCORD_BOT_TOKEN;
  process.env.DISCORD_BOT_TOKEN = "fake";
  t.after(() => {
    if (old === undefined) delete process.env.DISCORD_BOT_TOKEN;
    else process.env.DISCORD_BOT_TOKEN = old;
  });
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: unknown, init: RequestInit) => {
      const payload = JSON.parse(String(init.body));
      assert.deepEqual(payload.allowed_mentions, { parse: [] });
      assert.equal(payload.content, tag(0));
      return new Response("{}");
    },
  );
  assert.ok((await sendWeeklyText(guild, mention("Baylor"), "test")).ok);
});
