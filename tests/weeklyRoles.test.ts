import { editionPosts } from "../lib/editionMatch";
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
test("Weekly headings and player schools get mentions, prose stays plain across pages", () => {
  const posts = weeklyText(
    "Week 6",
    2029,
    "**Tier 1**\n#1 Baylor (5–0)\nBaylor won.\n[Genesis SportsCenter](<https://example.com/sportscenter>)",
    {
      title: "Genesis SportsCenter • Week 5 recap",
      color: 0,
      description: "Baylor hosts Florida",
      footer: { text: "LSU" },
      fields: [
        {
          name: "Baylor 28–20 Florida",
          value:
            "Baylor beat Florida. ".repeat(215) +
            "\n⭐ D. Baylor (Baylor) · 164 yards\nWeek 6 · Baylor vs. LSU.",
        },
        {
          name: "Players of the week",
          value: "Offense · J. Doe (Florida)\n100 yards",
        },
      ],
      url: "https://example.com/sportscenter?week=5",
    },
    mention,
  );
  const text = posts.join("\n");
  assert.ok(
    posts.length > 3 && posts.every((p) => p.length <= 2000 && p.trim()),
  );
  assert.ok(text.includes("#1 " + tag(0) + " (5–0)\nBaylor won."));
  assert.ok(text.includes("### " + tag(0) + " 28–20 " + tag(1)));
  assert.ok(text.includes("⭐ D. Baylor (" + tag(0) + ")"));
  assert.ok(text.includes("J. Doe (" + tag(1) + ")"));
  assert.ok(text.includes("Week 6 · Baylor vs. LSU."));
  assert.equal(text.split(tag(0)).length - 1, 3);
  assert.equal(text.split("Baylor beat Florida.").length - 1, 215);
  assert.doesNotMatch(text, /continued/i);
  assert.match(text, /━+$/);
  const live = posts
    .map((content, i) => ({
      id: "12345678901234567" + i,
      author: { id: "bot", bot: true },
      channel_id: guild,
      content,
      type: 0,
    }))
    .reverse();
  const pick = (m: typeof live) => editionPosts(m, "bot", guild, 2029, 6);
  assert.equal(pick(live).length, posts.length);
  assert.deepEqual(pick(live.filter((_, i) => i !== 1)), []);
  assert.deepEqual(
    pick([
      live[0],
      { ...live[1], content: "unrelated", id: "123456789012345699" },
      ...live.slice(1),
    ]),
    [],
  );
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

test("CPU opponents are bold even with leftover roles, only in headings and player lines", () => {
  const tags = weeklyRoles(
    {
      seasonYear: 2029,
      currentWeek: 6,
      players: [{ team: "Baylor" }, { team: "LSU" }],
      cpuTerms: [{ team: "LSU", season: 2029, from: 5, until: 6 }],
    },
    guild,
    roles,
  );
  assert.equal(tags.mention("LSU"), tag(2));
  assert.equal(tags.mention("LSU", true), "**LSU**");
  assert.equal(tags.mention("Florida State"), "**Florida State**");
  const posts = weeklyText(
    "Week 5",
    2029,
    "**#1 Baylor (4–0)**\nBaylor plays Florida.",
    {
      title: "Genesis SportsCenter • Week 4 recap",
      description: "Baylor beat Florida.",
      footer: { text: "Final" },
      color: 0,
      fields: [
        {
          name: "Baylor 28–20 #7 Florida · vs CPU",
          value:
            "Florida trailed Baylor.\n⭐ J. Smith (Florida) · 125 yards\nWeek 5 · Baylor vs. Indiana.",
        },
      ],
      url: "https://example.com/sportscenter?week=4",
    },
    tags.mention,
  ).join("\n");
  assert.ok(posts.includes("### " + tag(0) + " 28–20 #7 **Florida** · vs CPU"));
  assert.ok(posts.includes("⭐ J. Smith (**Florida**) · 125 yards"));
  assert.ok(posts.includes("Florida trailed Baylor."));
  assert.ok(posts.includes("Week 5 · Baylor vs. Indiana."));
  assert.ok(!posts.includes(tag(1)));
});

test("Movement, bad beat, classes and commit destinations use roles and Houston keeps its color on autopilot", () => {
  const labels = ["Houston", "Missouri", "LSU"];
  const tags = weeklyRoles(
    {
      players: labels.map((team) => ({ team })),
      seasonYear: 2029,
      currentWeek: 6,
      cpuTerms: [{ season: 2029, from: 4, team: "Houston" }],
    },
    guild,
    roles.slice(0, 3).map((r, i) => ({ ...r, name: labels[i] })),
  );
  const posts = weeklyText(
    "Week 5",
    2029,
    "**🚀 Biggest Risers**\nHouston · #8 → #5\n**📉 Biggest Slides**\nMissouri · #3 → #6",
    {
      title: "Genesis SportsCenter • Week 4 recap",
      color: 0,
      description: "Missouri beat Houston.",
      footer: { text: "Final" },
      fields: [
        { name: "🎯 Bad beat", value: "Houston missed the cover against LSU." },
        {
          name: "Top 10 Genesis Recruiting Classes · Week 4",
          value: "1. Missouri · #8",
        },
        { name: "Big Movers", value: "LSU · #44 → #10" },
        {
          name: "4★ and 5★ Hard Commits · Week 4",
          value: "4★ QB D. Washington commits to Houston",
        },
        {
          name: "Other Hard Commits · Week 4",
          value: "3★ HB A. Smith commits to Missouri",
        },
      ],
      url: "https://example.com/sportscenter?week=4",
    },
    tags.mention,
  ).join("\n");
  assert.equal(posts.split(tag(0)).length - 1, 3);
  assert.equal(posts.split(tag(1)).length - 1, 3);
  assert.equal(posts.split(tag(2)).length - 1, 2);
  assert.ok(posts.includes("D. Washington commits to " + tag(0)));
  assert.ok(posts.includes("Missouri beat Houston."));
});
