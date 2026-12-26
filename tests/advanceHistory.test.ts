import { test } from "node:test";
import assert from "node:assert/strict";
import { clearBeforeBoard } from "../lib/advanceHistory";
import { genesisRoom } from "../lib/genesisRelease";
import type { SeasonData } from "../lib/season";
const app = "113456789012345678",
  channel = "223456789012345678",
  msg = String(BigInt(Date.now() - 1420070400000) << BigInt(22));
const config = {
  app,
  channel,
  msg,
  room: {
    seasonYear: 2029,
    currentWeek: 5,
    periodLabel: "Week 4",
  } as SeasonData,
  token: "mock",
};
const board = {
  id: msg,
  author: { id: app },
  channel_id: channel,
  content: "# Week 4 2029\n## ⏰ Next Advance · Tomorrow\n**RTA · 1 ready**",
  components: [{ components: [{ custom_id: "ready:" + genesisRoom }] }],
};
const offset = (i: number) => String(BigInt(msg) + BigInt(i));
test("380 earlier messages removed; current board and newer chat survive retries", async () => {
  const ids = new Set([
    msg,
    offset(1),
    ...Array.from({ length: 379 }, (_, i) => offset(-1 - i)),
    "112345678901234567",
  ]);
  const request: typeof fetch = async (url, init) => {
    const u = new URL(String(url));
    assert.ok(
      u.pathname.startsWith("/api/v10/channels/" + channel + "/messages"),
    );
    if (init?.method === "GET") {
      if (u.pathname.endsWith("/" + msg)) return Response.json(board);
      assert.equal(u.searchParams.get("before"), msg);
      return Response.json(
        [...ids]
          .filter((id) => BigInt(id) < BigInt(msg))
          .slice(0, 100)
          .map((id) => ({ id, channel_id: channel })),
      );
    }
    const batch: string[] =
      init?.method === "POST"
        ? JSON.parse(String(init.body)).messages
        : [u.pathname.split("/").pop()];
    for (const id of batch) {
      assert.ok(BigInt(id) < BigInt(msg));
      assert.ok(ids.delete(id));
    }
    return new Response(null, { status: 204 });
  };
  assert.deepEqual(await clearBeforeBoard(config, request), {
    removed: 380,
    empty: true,
  });
  assert.deepEqual([...ids], [msg, offset(1)]);
  assert.deepEqual(await clearBeforeBoard(config, request), {
    removed: 0,
    empty: true,
  });
});
test("wrong channel, wrong board, unverified author, week or cutoff block deletion", async () => {
  for (const [b, p] of [
    [{ channel_id: app }, {}],
    [{ author: { id: channel } }, {}],
    [{ components: [] }, {}],
    [{ content: board.content.replace("Week 4", "Week 3") }, {}],
    [{}, { channel_id: app }],
    [{}, { id: msg }],
    [{}, { id: offset(1) }],
  ]) {
    let writes = 0;
    await assert.rejects(
      clearBeforeBoard(config, async (u, opt) => {
        if (opt?.method !== "GET") writes++;
        return Response.json(
          String(u).endsWith("/" + msg)
            ? { ...board, ...b }
            : [Object.assign({ id: offset(-1), channel_id: channel }, p)],
        );
      }),
    );
    assert.equal(writes, 0);
  }
});
