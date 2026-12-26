import test from "node:test";
import assert from "node:assert/strict";
import { pendingCleanup } from "../lib/editionMatch";
test("Resume only verified weekly replacements, without reposting or touching changed originals", () => {
  const post = (i: number, content: string) => ({
    id: "12345678912345678" + i,
    channel_id: "weekly",
    author: { id: "bot", bot: true },
    type: 0,
    content,
  });
  const a = post(1, "# Week 5 preview · 2029\n[Genesis SportsCenter]");
  const b = post(
    2,
    "# Genesis SportsCenter • Week 4 recap\n[Full recap](<https://example.com/sportscenter?week=4>)",
  );
  const c = post(3, a.content + "\n<@&12345678912345678>");
  const d = post(4, b.content);
  const check = (messages: Parameters<typeof pendingCleanup>[0]) =>
    pendingCleanup(
      messages,
      { weekly: "weekly", old: [a, b], parts: [c.content, d.content] },
      "bot",
      "weekly",
      2029,
      5,
    );
  assert.deepEqual(check([d, c, b])?.remaining, [b]);
  assert.equal(check([d, c]), undefined);
  assert.equal(check([c, b]), undefined);
  assert.equal(check([d, c, { ...b, reactions: [{}] }]), undefined);
  assert.equal(check([d, c, { ...b, content: b.content + "!" }]), undefined);
  assert.equal(check([d, { ...c, content: "changed" }, b]), undefined);
});
