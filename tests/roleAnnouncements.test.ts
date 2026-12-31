import { test } from "node:test";
import assert from "node:assert/strict";
import { snapshot, changes, notices, payload } from "../lib/roleAnnouncements";
const id = "12345678901234567",
  a = "12345678901234568",
  b = "12345678901234569",
  roles = [{ id: a }, { id: b }];
const user = { id };
test("first poll, bots, leavers, role reordering and partial data", () => {
  const now = snapshot([
    { user, roles: [b, a] },
    { user: { id: a, bot: true }, roles: [a] },
  ]);
  assert.deepEqual(now, { [id]: [a, b] });
  assert.deepEqual(changes(null, now, roles), []);
  assert.deepEqual(changes({ ...now, [b]: [a] }, now, roles), []);
  assert.throws(() => snapshot([]));
});
test("new member and removals skip managed or deleted roles", () => {
  assert.deepEqual(
    changes({}, { [id]: [a, b] }, [{ id: b, managed: true }, { id: a }]),
    [{ id, added: [a], removed: [] }],
  );
  assert.deepEqual(changes({ [id]: [a, b] }, { [id]: [] }, [{ id: b }]), [
    { id, added: [], removed: [b] },
  ]);
});
test("one quiet gold update with stable retry ID per team move", () => {
  const events = changes({ [id]: [a] }, { [id]: [b] }, roles);
  const n = notices(events, 10);
  assert.equal(n.length, 1);
  assert.match(n[0].description, /→/);
  assert.deepEqual(n, notices(events, 10));
  assert.notDeepEqual(n, notices(events, 11));
  assert.deepEqual(payload(n[0]).allowed_mentions.parse, []);
  assert.equal(payload(n[0]).embeds[0].color, 0xf5d273);
  assert.equal(payload(n[0]).flags, 4096);
});
