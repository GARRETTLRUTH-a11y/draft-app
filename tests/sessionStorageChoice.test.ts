import test from "node:test";
import assert from "node:assert/strict";
import { sessionStorageChoice } from "../lib/sessionStorageChoice";
function storage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
    clear: () => data.clear(),
    key: () => null,
    get length() {
      return data.size;
    },
  } as Storage;
}
test("Returning coaches keep existing local storage, without copying into another store", () => {
  const browser = { localStorage: storage(), sessionStorage: storage() };
  browser.localStorage.setItem("fixture", "existing");
  const chosen = sessionStorageChoice(browser);
  assert.equal(chosen.mode, "localStorage");
  assert.equal(chosen.storage?.getItem("fixture"), "existing");
  assert.equal(browser.localStorage.length, 1);
  assert.equal(browser.sessionStorage.length, 0);
});
test("Restricted local storage preserves the SDK state across page loads in this tab", () => {
  const browser = {
    get localStorage(): Storage {
      throw Error("blocked");
    },
    sessionStorage: storage(),
  };
  const selected = sessionStorageChoice(browser);
  assert.equal(selected.mode, "sessionStorage");
  selected.storage!.setItem("fixture", "same tab");
  const navigation = sessionStorageChoice(browser);
  assert.equal(navigation.storage?.getItem("fixture"), "same tab");
  navigation.storage?.removeItem("fixture");
  assert.equal(sessionStorageChoice(browser).storage?.getItem("fixture"), null);
});
test("Write failures and silently discarded writes produce a storage warning instead of a crash", () => {
  const localStorage = storage(),
    sessionStorage = storage();
  localStorage.setItem = () => {
    throw Error("quota");
  };
  assert.equal(
    sessionStorageChoice({ localStorage, sessionStorage }).mode,
    "sessionStorage",
  );
  sessionStorage.setItem = () => {};
  assert.equal(
    sessionStorageChoice({ localStorage, sessionStorage }).mode,
    "memory",
  );
});
