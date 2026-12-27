import test from "node:test";
import assert from "node:assert/strict";
import {
  historyKind,
  historyForm,
  parseHistoryForm,
  queueHistory,
} from "../lib/historySubmission";
import { apply, visible, type Desk, Invalid } from "../lib/historyDesk";
import { receiptKind } from "../lib/discordReceipt";
const empty: Desk = { version: 0, requests: [], published: [] };
const me = { id: "member", owner: false, name: "Coach" };
const owner = { id: "owner", owner: true, name: "Commissioner" };
const event = "1488888888888888881";
const id = "1488888888888888882";
const image = {
  id,
  size: 100,
  content_type: "image/png",
  url:
    "https://cdn.discordapp.com/ephemeral-attachments/1488888888888888883/" +
    id +
    "/pic.png?ex=xxxxx",
};
const data = {
  components: [
    { component: { custom_id: "title", value: "Title" } },
    { component: { custom_id: "year", value: "2029" } },
    { component: { custom_id: "body", value: "Details" } },
    { component: { custom_id: "photos", values: [id] } },
  ],
  resolved: { attachments: { [id]: image } },
};
test("Only the three league history destinations open modals, with deferred private receipt only for submit", () => {
  for (const kind of ["season", "hall", "graveyard"] as const) {
    const modal = historyForm(kind);
    assert.equal(modal.type, 9);
    assert.equal(historyKind(modal.data.custom_id), kind);
    assert.ok(modal.data.components.length <= 5);
    assert.equal(receiptKind({ type: 3, data: modal.data }), undefined);
    assert.equal(
      receiptKind({ type: 5, data: modal.data }),
      "history submission",
    );
  }
  assert.equal(historyKind("history:records"), undefined);
});
test("Submissions with photos are private, idempotent, and editable by the commissioner before publishing", () => {
  const form = parseHistoryForm(data);
  const q = queueHistory(empty, me, event, "hall", form)!;
  assert.equal(visible(q, { ...me, id: "someone" }).queue.length, 0);
  assert.equal(visible(q, me).stories.length, 0);
  assert.equal(visible(q, me).queue[0].title, "Title");
  assert.equal(queueHistory(q, me, event, "hall", form), null);
  assert.throws(() => queueHistory(q, me, id, "hall", form), Invalid);
  const approve = {
    action: "approve" as const,
    ids: [q.requests[0].id],
    fields: { ...form.fields, title: "Edited" },
  };
  assert.throws(() => apply(q, me, approve), Invalid);
  const accepted = apply(q, owner, approve);
  assert.equal(accepted.published[0].title, "Edited");
  assert.deepEqual(accepted.published[0].photos, [id]);
  assert.equal(accepted.published[0].kind, "hall");
  assert.equal(queueHistory(accepted, me, event, "hall", form), null);
});
test("A return is private and leaves the website unchanged, even for a commissioner submission", () => {
  const form = parseHistoryForm({ components: data.components.slice(0, 3) });
  const q = queueHistory(empty, owner, event, "season", form)!;
  const after = apply(q, owner, {
    action: "return",
    ids: [q.requests[0].id],
    reason: "more info",
  });
  assert.deepEqual(after.published, []);
  assert.equal(visible(after, me).queue.length, 0);
});
test("Invalid, mismatched, or missing image attachments fail closed", () => {
  for (const patch of [
    { url: "https://example.org/test.jpg" },
    { id: event },
    { size: 10000001 },
    { content_type: "image/svg+xml" },
  ]) {
    assert.throws(
      () =>
        parseHistoryForm({
          ...data,
          resolved: { attachments: { [id]: { ...image, ...patch } } },
        }),
      Invalid,
    );
  }
  assert.throws(
    () => parseHistoryForm({ components: data.components }),
    Invalid,
  );
});
