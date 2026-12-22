import test from "node:test";
import assert from "node:assert/strict";
import {
  apply,
  Changed,
  Invalid,
  visible,
  type Desk,
  type DeskAction,
} from "../lib/historyDesk";
import { GET, POST } from "../app/api/genesis/archive/route";
import { leagueReturnUrl } from "../lib/leagueNavigation";
const admin = { id: "a", name: "Host", owner: true },
  coach = { id: "b", name: "Coach", owner: false },
  other = { ...coach, id: "c" };
const original: Desk = { version: 0, published: [], requests: [] };
const submit: DeskAction = {
  action: "submit",
  kind: "season",
  fields: { year: "CFB 26", title: "Fall", body: "Championship" },
};
const initial = apply(original, coach, submit);
const id = initial.requests[0].id;
const accepted = apply(
  initial,
  admin,
  { action: "approve", ids: [id] },
  "2026-12-21T22:30:00Z",
);
test("Member additions and notes are private and only the owner can publish", () => {
  assert.equal(visible(initial, other).queue.length, 0);
  assert.equal(visible(initial, coach).queue.length, 1);
  assert.equal(visible(initial, admin).queue.length, 1);
  assert.equal(initial.published.length, 0);
  assert.throws(
    () => apply(initial, coach, { action: "approve", ids: [id] }),
    Invalid,
  );
  assert.throws(() => apply(initial, coach, submit), Invalid);
  const declined = apply(initial, admin, {
    action: "return",
    ids: [id],
    reason: "Please add the score.",
  });
  assert.equal(
    visible(declined, coach).queue[0].reason,
    "Please add the score.",
  );
  assert.equal(visible(declined, other).queue.length, 0);
  assert.equal(visible(accepted, other).stories[0].body, "Championship");
  assert.equal("user" in accepted.published[0], false);
  assert.equal("status" in accepted.published[0], false);
  assert.equal("user" in visible(initial, coach).queue[0], false);
  assert.throws(
    () => apply(accepted, admin, { action: "approve", ids: [id] }),
    Changed,
  );
});
test("Concurrent corrections cannot erase approved history", () => {
  const edit = {
    ...submit,
    target: id,
    base: accepted.published[0].published,
    fields: { ...submit.fields, body: "updated" },
  };
  const edited = apply(apply(accepted, coach, edit), other, edit);
  assert.equal(edited.published[0].body, "Championship");
  const revised = apply(edited, admin, {
    action: "approve",
    ids: [edited.requests[0].id],
    fields: { ...submit.fields, body: "reviewed" },
  });
  assert.equal(revised.published.length, 1);
  assert.equal(revised.published[0].body, "reviewed");
  assert.equal(revised.published[0].id, id);
  assert.throws(
    () =>
      apply(revised, admin, {
        action: "approve",
        ids: [edited.requests[1].id],
      }),
    Changed,
  );
  assert.throws(
    () => apply(revised, other, { action: "archive", id }),
    Invalid,
  );
  assert.equal(
    apply(revised, admin, { action: "archive", id }).published.length,
    0,
  );
});
test("Only staged Discord history can be approved in batches", () => {
  const desk: Desk = {
    ...original,
    requests: ["q", "z"].map((id) => ({
      id,
      source: "https://discord.com",
      kind: "hall",
      author: "manager",
      created: "2026-01-01",
      photos: ["123"],
      ...submit.fields,
      status: "pending",
    })),
  };
  assert.equal(visible(desk, coach).queue.length, 0);
  assert.throws(
    () =>
      apply(apply(desk, coach, submit), admin, {
        action: "approve",
        ids: ["q", "invalid"],
      }),
    Changed,
  );
  const mixed = apply(desk, coach, submit);
  assert.throws(
    () =>
      apply(mixed, admin, {
        action: "approve",
        ids: ["q", mixed.requests[0].id],
      }),
    Invalid,
  );
  const result = apply(desk, admin, { action: "approve", ids: ["q", "z"] });
  assert.equal(result.published.length, 2);
  assert.equal(result.published[0].photos?.[0], "123");
  const saved = apply(result, admin, { action: "archive", id: "q" });
  const reopened = apply(saved, admin, {
    action: "reopen",
    id: saved.requests[0].id,
  });
  assert.equal(reopened.requests[0].status, "pending");
  assert.equal(reopened.published.length, 1);
});
test("Invalid data, unauthenticated calls and forged metadata", async () => {
  const req = new Request("https://example.test");
  assert.equal((await GET(req)).status, 401);
  assert.equal((await POST(req)).status, 401);
  assert.throws(
    () =>
      apply(original, coach, {
        ...submit,
        fields: { ...submit.fields, body: " " },
      }),
    Invalid,
  );
  const forged = apply(original, coach, {
    ...submit,
    kind: "hall",
    author: "Host",
    status: "approved",
    source: "https://example.test",
  } as DeskAction);
  assert.equal(forged.requests[0].author, "Coach");
  assert.equal(forged.requests[0].status, "pending");
  assert.equal(forged.requests[0].source, undefined);
  for (const tab of ["season-summary", "cfb-hall-of-fame", "inbox"]) {
    assert.ok(
      leagueReturnUrl("/history#" + tab, "https://example.test").endsWith(
        "?leagueSection=" + tab,
      ),
    );
  }
});
