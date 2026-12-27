import { strict as assert } from "node:assert";
import {
  apply,
  visible,
  Invalid,
  Changed,
  type Actor,
  type Desk,
} from "../lib/historyDesk";
const fields = { title: "Title", year: "2029", body: "A story" };
const player: Actor = { id: "player", name: "Member", owner: false };
const owner: Actor = { ...player, id: "owner", owner: true };
let desk: Desk = { version: 0, published: [], requests: [] };
for (const kind of ["season", "hall", "graveyard"] as const)
  desk = apply(desk, player, { action: "submit", kind, fields });
for (const manages of ["hall", "season"] as const) {
  const manager: Actor = { id: manages, name: manages, owner: false, manages };
  const view = visible(desk, manager);
  assert.equal(view.owner, false);
  assert.deepEqual(
    view.queue.map((r) => r.kind),
    [manages],
  );
  assert.ok(!("user" in view.queue[0]));
  const id = view.queue[0].id;
  for (const r of desk.requests.filter((r) => r.kind !== manages)) {
    for (const action of ["approve", "return"] as const) {
      assert.throws(
        () => apply(desk, manager, { action, ids: [r.id] }),
        Invalid,
      );
      assert.throws(
        () => apply(desk, manager, { action, ids: [id, r.id] }),
        Invalid,
      );
    }
    assert.throws(
      () => apply(desk, manager, { action: "publish", fields, kind: r.kind }),
      Invalid,
    );
  }
  const next = apply(desk, manager, {
    action: "approve",
    ids: [id],
    fields: { ...fields, body: "Edited" },
  });
  assert.equal(next.published[0].body, "Edited");
  const story = next.published[0];
  assert.throws(() => apply(next, manager, { action: "archive", id }), Invalid);
  const edit = {
    action: "publish" as const,
    kind: manages,
    target: id,
    base: story.published,
    fields: { ...fields, body: "Revised" },
  };
  const saved = apply(next, manager, edit, "2030-01-01T00:00:00Z");
  assert.equal(saved.version, next.version + 1);
  assert.equal(saved.published[0].author, "Member");
  assert.equal(saved.published[0].updatedBy, manager.name);
  assert.equal(saved.published[0].body, "Revised");
  assert.throws(() => apply(saved, manager, edit), Changed);
  assert.throws(() => apply(next, player, edit), Invalid);
  const returned = apply(desk, manager, {
    action: "return",
    ids: [id],
    reason: "Needs score",
  });
  assert.throws(
    () => apply(returned, manager, { action: "reopen", id }),
    Invalid,
  );
  assert.equal(
    visible(returned, player).queue.find((r) => r.id === id)?.reason,
    "Needs score",
  );
  assert.equal(
    apply(next, owner, { action: "archive", id }).published.length,
    0,
  );
  assert.equal(visible(desk, owner).queue.length, 3);
}
console.log("Both manager roles passed");
