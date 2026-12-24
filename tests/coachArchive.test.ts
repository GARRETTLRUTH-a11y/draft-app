import test from "node:test";
import assert from "node:assert/strict";
import { apply, visible, type Story } from "../lib/historyDesk";
import { signFilms } from "../lib/historyDeskStore";
const owner = { id: "o", name: "Commish", owner: true };
const member = { id: "m", name: "Coach", owner: false };
const story: Story = {
  id: "one",
  kind: "graveyard",
  created: "2025-03-12",
  published: "2025-03-13",
  author: "Writer",
  film: "123456789012345678",
  handle: "hud",
  title: "Coach A",
  school: "Duke",
  year: "",
  body: "Story",
};
const initial = { version: 1, published: [story], requests: [] };
test("Member corrections preserve the original coach video and handle after approval", () => {
  const fields = {
    ...story,
    film: "100000000000000000",
    handle: "new",
    body: "Correction",
  };
  const review = apply(initial, member, {
    action: "submit",
    kind: story.kind,
    target: story.id,
    base: story.published,
    fields,
  });
  assert.equal(review.requests[0].film, undefined);
  const after = apply(review, owner, {
    action: "approve",
    ids: [review.requests[0].id],
  });
  assert.equal(after.published.length, 1);
  const [updated] = after.published;
  assert.equal(updated.film, story.film);
  assert.equal(updated.handle, story.handle);
  assert.equal(updated.author, story.author);
  assert.equal(updated.body, "Correction");
});
test("Sign only visible graveyard videos with valid attachment IDs, including after unpublishing", async () => {
  const paths: string[] = [];
  const db = {
    storage: {
      from(bucket: string) {
        assert.equal(bucket, "genesis-history-media");
        return {
          async createSignedUrls(keys: string[]) {
            paths.push(...keys);
            return {
              data: keys.map((path) => ({ path, signedUrl: "signed/" + path })),
            };
          },
        };
      },
    },
  } as unknown as Parameters<typeof signFilms>[0];
  const view = visible(initial, member);
  view.stories = [
    story,
    { ...story, kind: "hall", film: "100000000000000000" },
    { ...story, film: "../other" },
  ];
  await signFilms(db, view);
  assert.deepEqual(paths, [
    "graveyard/" + story.film + ".mp4",
    "graveyard/" + story.film + ".jpg",
  ]);
  assert.equal(view.films?.[story.film!].url, "signed/" + paths[0]);
  assert.equal(view.films?.[story.film!].poster, "signed/" + paths[1]);
  const hidden = visible(
    apply(initial, owner, { action: "archive", id: story.id }),
    member,
  );
  await signFilms(db, hidden);
  assert.equal(paths.length, 2);
  assert.equal(hidden.films, undefined);
});
