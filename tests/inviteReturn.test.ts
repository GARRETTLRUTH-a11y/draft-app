import test from "node:test";
import assert from "node:assert/strict";
import {
  callbackOrigin,
  clearLogin,
  inviteKey,
  markLogin,
  pastedInvite,
  resumeLogin,
  stageInvite,
} from "../lib/inviteReturn";
import { leagueOrigin } from "../lib/leagueShare";
const token = "ab".repeat(32);
test("Discord fallback on the old domain resumes a private invitation once", () => {
  const url = new URL(stageInvite(leagueOrigin, token)!);
  assert.equal(url.origin, callbackOrigin);
  assert.equal(url.pathname, "/onboarding");
  assert.equal(url.search, "?discord=1");
  assert.equal(stageInvite(callbackOrigin, token), null);
  const data = new Map<string, string>();
  const store = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  } as unknown as Storage;
  store.setItem(inviteKey, pastedInvite(url.href));
  assert.equal(resumeLogin(store), false);
  markLogin(store, 100);
  assert.equal(resumeLogin(store, 200), true);
  assert.equal(resumeLogin(store, 1800100), false);
  clearLogin(store);
  assert.equal(resumeLogin(store, 200), false);
  assert.equal(store.getItem(inviteKey), token);
});
test("manual recovery only accepts Genesis invitation fragments", () => {
  assert.equal(
    pastedInvite(leagueOrigin + "/onboarding?v=genesis#invite=" + token),
    token,
  );
  for (const link of [
    "https://example.org/onboarding#invite=" + token,
    leagueOrigin + "/onboarding?invite=" + token,
    leagueOrigin + "/#invite=" + token,
    leagueOrigin + "/onboarding#invite=bad",
  ])
    assert.equal(pastedInvite(link), "");
});
