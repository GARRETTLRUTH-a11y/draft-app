import test from "node:test";
import assert from "node:assert/strict";
import { changeRoster } from "../lib/coachJobs";
import {
  departureFor,
  checkDeparture,
  eventKey,
  publishDeparture,
  verifyMediaList,
} from "../lib/coachDeparture";
import {
  apply,
  visible,
  Changed,
  Invalid,
  type Desk,
} from "../lib/historyDesk";
import {
  prepareUploads,
  signCoachUploads,
  verifyUploads,
  matchesFormat,
} from "../lib/coachUploads";
import type { SeasonData } from "../lib/season";
const before = {
  players: [{ id: 2, team: "Duke", name: "Test Coach" }],
  seasonYear: 2029,
  currentWeek: 5,
  periodLabel: "Week 4",
  extensionRequests: [],
  readyPlayerIdsByWeek: { 5: [2] },
  genesisHistory: {
    games: [
      { seasonYear: 2026, playerB: "TEST COACH", teamB: "Kansas" },
      { seasonYear: 2027, playerA: "Test Coach", teamA: "Miami" },
      { seasonYear: 2027, playerA: "Test Coach", teamA: "Pitt" },
      { seasonYear: 2028, playerA: "Other", teamA: "Colorado" },
      { seasonYear: 2028, playerA: "Test Coach", teamA: "Duke" },
    ],
  },
} as unknown as SeasonData;
const move = changeRoster(
  before,
  { action: "move", id: 2, team: "Oregon" },
  new Date("2026-10-21T00:00Z"),
);
const room = changeRoster(
  move,
  { action: "delete", id: 2 },
  new Date("2026-12-24T02:00:00Z"),
);
const event = room.coachEvents!.at(-1)!;
const draft = departureFor(room, event);
const owner = { id: "owner", owner: true, name: "Test Commissioner" };
const coach = { id: "coach", owner: false, name: "User" };
const desk: Desk = { version: 5, requests: [], published: [] };
const path = (ext: string) => draft.key + "/" + crypto.randomUUID() + "." + ext;
const input = {
  key: draft.key,
  media: [path("jpg"), path("mov")],
  fields: {
    body: "Game write-up",
    title: "Other coach",
    year: draft.year,
    school: draft.school,
    leftOn: draft.leftOn,
  },
};
test("Departure prefill follows moves in order and uses only unambiguous prior results and the Eastern date", () => {
  assert.deepEqual(draft, {
    key: eventKey(event),
    year: "2029 · Week 4",
    leftOn: "2026-12-23",
    name: "Test Coach",
    school: "Kansas, Duke, Oregon",
  });
  assert.equal(room.players.length, 0);
  assert.equal(desk.published.length, 0);
  const reused = {
    ...room,
    players: [{ name: "Test Coach", id: 5, team: "Kansas" }],
  };
  assert.equal(departureFor(reused, event).school, "Duke, Oregon");
});
test("A newly hired coach inherits no school from an old nickname, and return moves remain visible", () => {
  let r = changeRoster(
    { ...before, players: [] },
    { action: "add", name: "Test Coach", team: "Duke" },
  );
  r = changeRoster(r, { action: "move", team: "Oregon", id: 3 });
  r = changeRoster(r, { action: "move", team: "Duke", id: 3 });
  r = changeRoster(r, { action: "delete", id: 3 });
  assert.equal(
    departureFor(r, r.coachEvents!.at(-1)!).school,
    "Duke, Oregon, Duke",
  );
});
test("Only a recorded departure and a commissioner can publish, once, with the original identity", () => {
  assert.throws(() => publishDeparture(coach, room, desk, input), Invalid);
  assert.throws(
    () => checkDeparture(owner, room, desk, eventKey(room.coachEvents![0])),
    Invalid,
  );
  assert.throws(() => publishDeparture(owner, move, desk, input), Invalid);
  const next = publishDeparture(owner, room, desk, input);
  assert.equal(next.version, 6);
  assert.equal(next.published[0].title, draft.name);
  assert.deepEqual(next.published[0].media, input.media);
  assert.throws(() => publishDeparture(owner, room, next, input), Changed);
  const story = next.published[0];
  const review = apply(next, coach, {
    action: "submit",
    kind: "graveyard",
    target: story.id,
    base: story.published,
    fields: { ...input.fields, title: draft.name, body: "Updated" },
  });
  const updated = apply(review, owner, {
    action: "approve",
    ids: [review.requests[0].id],
  });
  assert.deepEqual(updated.published[0].media, input.media);
  assert.equal(updated.published[0].departure, draft.key);
});
test("Reject cross-entry media, extra videos, invalid types, oversized batches and duplicate paths", () => {
  for (const files of [
    [path("exe")],
    [path("mov"), path("mp4")],
    [path("jpg").replace(draft.key, "3-1782222222222")],
    [path("../test")],
    Array.from({ length: 7 }, () => path("jpg")),
    Array(2).fill(path("jpg")),
  ]) {
    assert.throws(() => verifyMediaList(draft.key, files), Invalid);
  }
  assert.ok(matchesFormat("mp4", Buffer.from("0000ftyp")));
  assert.ok(!matchesFormat("jpg", Buffer.from("invalid")));
});
test("Upload paths are scoped, private and signed only for currently visible stories", async () => {
  let isPublic = false;
  const calls: string[] = [];
  const db = {
    storage: {
      getBucket: async () => ({ data: { public: isPublic } }),
      from: () => ({
        createSignedUploadUrl: async (path: string) => ({
          data: { path, token: "test" },
        }),
        createSignedUrls: async (paths: string[]) => {
          calls.push(...paths);
          return {
            data: paths.map((path) => ({ path, signedUrl: "signed/" + path })),
          };
        },
        list: async () => ({ data: [] }),
      }),
    },
  } as unknown as Parameters<typeof prepareUploads>[0];
  const tickets = await prepareUploads(db, draft.key, ["mp4", "jpg"]);
  verifyMediaList(
    draft.key,
    tickets.map((t) => t.path),
  );
  assert.equal(tickets.length, 2);
  const next = publishDeparture(owner, room, desk, input);
  const view = visible(next, coach);
  await signCoachUploads(db, view);
  assert.deepEqual(calls, input.media);
  assert.equal(view.uploads?.[input.media[1]], "signed/" + input.media[1]);
  const hidden = apply(next, owner, {
    action: "archive",
    id: next.published[0].id,
  });
  await signCoachUploads(db, visible(hidden, coach));
  assert.equal(calls.length, 2);
  await assert.rejects(
    () => verifyUploads(db, draft.key, input.media),
    Invalid,
  );
  isPublic = true;
  await assert.rejects(() => prepareUploads(db, draft.key, ["jpg"]), Invalid);
  await assert.rejects(() => signCoachUploads(db, view), Invalid);
});
