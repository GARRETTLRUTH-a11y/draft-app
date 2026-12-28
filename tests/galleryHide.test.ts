import { test } from "node:test";
import assert from "node:assert/strict";
import { editGallery, visibleImages, type Gallery } from "../lib/imageGallery";

function gallery() {
  return { photos: ["published", "pending", "published", "hidden"].map((status, i) => ({
    id: String(i), status, caption: "Original", date: "2026-12-27"
  })) } as Gallery;
}

test("bulk hide preserves records and leaves unselected photos visible", () => {
  const g = gallery();
  assert.ok(editGallery(g, { action: "hideSelected", ids: ["0", "1"] }));
  assert.deepEqual(visibleImages(g, false).map(p => p.id), ["2"]);
  assert.equal(visibleImages(g, true).length, 4);
  assert.equal(g.photos[0].caption, "Original");
  assert.deepEqual(g.photos.map(p => p.status), ["hidden", "hidden", "published", "hidden"]);
});

test("invalid bulk selections never partially hide photos", () => {
  for (const ids of [[], ["0", "0"], ["1", "missing"], ["0", "3"]]) {
    const g = gallery();
    assert.equal(editGallery(g, { action: "hideSelected", ids }), false);
    assert.deepEqual(g, gallery());
  }
});

test("republish only the chosen hidden photos, preserving all other fields", () => {
  const g = gallery();
  assert.ok(editGallery(g, { action: "hideSelected", ids: ["0", "2"] }));
  assert.ok(editGallery(g, { action: "republishSelected", ids: ["2", "0"] }));
  assert.deepEqual(g, gallery());
  assert.deepEqual(visibleImages(g, false).map(p => p.id).sort(), ["0", "2"]);
});

test("reject stale or mixed republish requests without changing any photo", () => {
  for (const ids of [[], ["3", "3"], ["3", "missing"], ["3", "1"], ["3", "0"]]) {
    const g = gallery();
    assert.equal(editGallery(g, { action: "republishSelected", ids }), false);
    assert.deepEqual(g, gallery());
  }
});
