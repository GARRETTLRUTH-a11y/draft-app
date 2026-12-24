// Pick one SDK storage location before OAuth initialization. Never duplicate
// the session or carry it to another origin in a link.
export function sessionStorageChoice(
  browser: Pick<Window, "localStorage" | "sessionStorage">,
) {
  for (const mode of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = browser[mode];
      const key = "genesis:storage-probe:" + Math.random();
      storage.setItem(key, "1");
      const readable = storage.getItem(key) === "1";
      storage.removeItem(key);
      if (readable) return { mode, storage };
    } catch {
      // Browsers can block either the getter or the first write.
    }
  }
  return { mode: "memory" as const, storage: undefined };
}
