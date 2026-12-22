import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanArticles } from "../lib/handbook";
import {
  initializeBook,
  publishEdition,
  readEdition,
  RevisionConflict,
} from "../lib/handbookStore";
import { PUT } from "../app/api/genesis/rules/route";
const rule = {
  label: "Article I",
  title: "Test title",
  body: "League policy",
  section: "General",
};
function mock() {
  const objects = new Map<string, Blob>();
  const storage = {
    getBucket: async () => ({ data: { public: false } }),
    from: () => ({
      list: async () => ({
        data: Array.from(objects.keys())
          .sort()
          .reverse()
          .map((name) => ({ name })),
      }),
      download: async (name: string) => ({ data: objects.get(name) }),
      upload: async (
        name: string,
        data: Uint8Array,
        options: { upsert: boolean },
      ) => {
        assert.equal(options.upsert, false);
        if (objects.has(name)) return { error: "duplicate" };
        objects.set(name, new Blob([new Uint8Array(data)]));
        return {};
      },
    }),
  };
  return { storage } as unknown as SupabaseClient;
}
test("Only valid, bounded rules are accepted", async () => {
  assert.equal((await PUT(new Request("https://test.local/"))).status, 401);
  for (const input of [
    null,
    [],
    [null],
    [{ ...rule, label: " " }],
    [{ ...rule, body: "x".repeat(12001) }],
    [{ ...rule, title: 1 }],
  ])
    assert.equal(cleanArticles(input), null);
  assert.deepEqual(cleanArticles([{ ...rule, owner: true }]), [rule]);
});
test("Concurrent publications cannot overwrite another edit. Restoring creates a new version, and future builds keep edits.", async () => {
  const db = mock();
  const seed = gzipSync(JSON.stringify(Array(14).fill(rule))).toString(
    "base64",
  );
  const first = await initializeBook(db, seed);
  assert.equal(first.revision, 1);
  const results = await Promise.allSettled(
    ["one", "two"].map((title) => publishEdition(db, 1, [{ ...rule, title }])),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(
    results.some(
      (r) => r.status === "rejected" && r.reason instanceof RevisionConflict,
    ),
  );
  await assert.rejects(() => publishEdition(db, 1, [rule]), RevisionConflict);
  assert.deepEqual(await readEdition(db, 1), first);
  assert.equal((await initializeBook(db, "")).revision, 2);
  const restored = await publishEdition(db, 2, first.articles);
  assert.equal(restored.revision, 3);
  assert.deepEqual(restored.articles, first.articles);
  assert.equal((await readEdition(db, 2)).articles.length, 1);
});
