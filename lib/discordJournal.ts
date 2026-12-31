import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { genesisRoom } from "./genesisRelease";
import {
  adminDB,
  latestVersion,
  latest,
  verifyVault,
  append,
  vault,
} from "./genesisStore";
import {
  defaults,
  validSettings,
  publicEvent,
  recent,
  type Profiles,
  type Sample,
  type EventRow,
  type Settings,
} from "./discordActivity";
export type DB = ReturnType<typeof adminDB>;
const folder = "discord-activity/" + genesisRoom + "/v1";
export type Journal = {
  settings: Settings;
  revision: number;
  checked: number;
  warnings: string[];
  events: EventRow[];
  people?: Profiles;
  posts?: Sample[];
  bans?: string;
  banRetry?: number;
  banStatus?: "audit" | "list" | "denied" | "waiting" | "disabled" | "error";
  pending: EventRow[];
};
export const empty = (): Journal => ({
  settings: { ...defaults },
  revision: 0,
  checked: 0,
  warnings: [],
  events: [],
  pending: [],
});
// Private bucket plus authenticated encryption. Never send raw snapshots to the browser.
function key() {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw Error("Missing service identity");
  return Buffer.from(hkdfSync("sha256", secret, genesisRoom, folder, 32));
}
export function seal(value: Journal, version: number) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(folder + "/" + version));
  const data = Buffer.concat([
    cipher.update(gzipSync(JSON.stringify(value))),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}
export function openJournal(value: string, version: number): Journal {
  const data = Buffer.from(value, "base64"),
    cipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  cipher.setAAD(Buffer.from(folder + "/" + version));
  cipher.setAuthTag(data.subarray(12, 28));
  const state = JSON.parse(
    gunzipSync(
      Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]),
    ).toString(),
  );
  // Journals written before public ban notices always start private.
  if (state.settings && !Object.hasOwn(state.settings, "publicBan"))
    state.settings.publicBan = false;
  if (
    !validSettings(state.settings) ||
    !Array.isArray(state.events) ||
    !Array.isArray(state.pending)
  )
    throw Error("Invalid state");
  return state;
}
let warm: { version: number; data: string } | undefined;
export async function journal(db: DB) {
  await verifyVault(db);
  const cached = warm;
  if (cached && cached.version === (await latestVersion(db, folder))) {
    return {
      version: cached.version,
      state: openJournal(cached.data, cached.version),
    };
  }
  const { version, value } = await latest<string>(db, folder);
  if (version && !value) throw Error("Missing activity");
  if (value) warm = { version, data: value };
  return { version, state: value ? openJournal(value, version) : empty() };
}
// A new file is a compare-and-swap. Remove older ciphertext only after commit,
// including leftovers from an interrupted cleanup, never a concurrent writer's file.
export async function saveJournal(db: DB, version: number, state: Journal) {
  const data = seal(state, version + 1);
  if (!(await append(db, folder, version, data)))
    throw Error("Activity changed");
  warm = { version: version + 1, data };
  if (version) {
    const store = db.storage.from(vault);
    const list = await store.list(folder, {
      limit: 100,
      sortBy: { column: "name", order: "asc" },
    });
    const stale = list.data
      ?.filter(
        (row) =>
          /^\d{12}\.json$/.test(row.name) && parseInt(row.name, 10) <= version,
      )
      .map((row) => folder + "/" + row.name);
    if (
      list.error ||
      !stale ||
      (stale.length && (await store.remove(stale)).error)
    )
      console.warn("Discord journal cleanup will retry");
  }
  return version + 1;
}
export function configure(state: Journal, s: Settings, clear: boolean) {
  if (
    clear ||
    s.edit !== state.settings.edit ||
    s.delete !== state.settings.delete
  )
    delete state.posts;
  if (clear || s.ban !== state.settings.ban) {
    delete state.bans;
    delete state.banRetry;
    delete state.banStatus;
  }
  state.events = clear ? [] : recent(state.events, Date.now());
  state.pending =
    clear || state.settings.channel !== s.channel
      ? []
      : state.pending.filter((e) => publicEvent(e, s));
  if (clear) delete state.people;
  state.settings = s;
  state.revision++;
}
