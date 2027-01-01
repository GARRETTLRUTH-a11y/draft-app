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
  vault,
  append,
} from "./genesisStore";
import {
  initial,
  validOptions,
  type Cases,
  type Delivery,
  type Options,
  type Config,
} from "./botDesk";
export type DB = ReturnType<typeof adminDB>;
type Tables = {
  settings: Omit<Config, "version">;
  cases: Cases;
  outbox: Delivery[];
};
type Table = keyof Tables;
const dir = (kind: Table) => "bot-desk/" + genesisRoom + "/" + kind;
const cache = new Map<Table, { version: number; value: string }>();
function key(kind: Table) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw Error("Missing credentials");
  return Buffer.from(hkdfSync("sha256", secret, genesisRoom, dir(kind), 32));
}
export function pack(kind: Table, ver: number, obj: unknown) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key(kind), iv);
  c.setAAD(Buffer.from(dir(kind) + "/" + ver));
  const body = Buffer.concat([
    c.update(gzipSync(JSON.stringify(obj))),
    c.final(),
  ]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
export function unpack(kind: Table, ver: number, blob: string) {
  const b = Buffer.from(blob, "base64"),
    c = createDecipheriv("aes-256-gcm", key(kind), b.subarray(0, 12));
  c.setAAD(Buffer.from(dir(kind) + "/" + ver));
  c.setAuthTag(b.subarray(12, 28));
  return JSON.parse(
    gunzipSync(Buffer.concat([c.update(b.subarray(28)), c.final()])).toString()
  );
}
async function read<K extends Table>(db: DB, kind: K) {
  await verifyVault(db);
  const path = dir(kind),
    prev = cache.get(kind);
  const { version, value } =
    prev && prev.version === (await latestVersion(db, path))
      ? prev
      : await latest<string>(db, path);
  if (version && !value) throw Error("Incomplete settings");
  if (value) cache.set(kind, { version, value });
  const defaults: Tables = {
    settings: { options: { ...initial }, newsSince: 0 },
    cases: { tickets: [], entries: [] },
    outbox: [],
  };
  const data: Tables[K] = value ? unpack(kind, version, value) : defaults[kind];
  return { version, data };
}
async function write<K extends Table>(
  db: DB,
  kind: K,
  v: number,
  obj: Tables[K]
) {
  const path = dir(kind),
    value = pack(kind, v + 1, obj);
  if (!(await append(db, path, v, value))) return false;
  cache.set(kind, { version: v + 1, value });
  // Keep only the newest encrypted snapshot and one rollback version.
  if (v > 1)
    await db.storage
      .from(vault)
      .remove([path + "/" + String(v - 1).padStart(12, "0") + ".json"])
      .catch(() => console.warn("Bot desk snapshot cleanup pending"));
  return true;
}
export async function config(db: DB = adminDB()): Promise<Config> {
  const { version, data } = await read(db, "settings");
  const options = { ...initial, ...data.options };
  if (!validOptions(options)) throw Error("Invalid bot preferences");
  return { version, options, newsSince: data.newsSince };
}
export async function saveConfig(db: DB, version: number, options: Options) {
  const prev = await config(db);
  if (prev.version !== version || !validOptions(options)) return false;
  const newsSince =
    options.news &&
    (!prev.options.news || prev.options.newsChannel !== options.newsChannel)
      ? Date.now()
      : prev.newsSince;
  return write(db, "settings", version, { options, newsSince });
}
export const casebook = async (db: DB) => (await read(db, "cases")).data;
export const deliveries = async (db: DB) => (await read(db, "outbox")).data;
export async function change<K extends "cases" | "outbox">(
  db: DB,
  kind: K,
  mutate: (data: Tables[K]) => boolean
) {
  for (let i = 0; i < 3; i++) {
    const { version, data } = await read(db, kind);
    if (!mutate(data)) return false;
    if (await write(db, kind, version, data)) return true;
  }
  throw Error("Busy");
}
export async function once(
  db: DB,
  key: string,
  title: string,
  send: () => Promise<void>
) {
  const at = Date.now();
  const claimed = await change(db, "outbox", (list) => {
    const prev = list.find((x) => x.key === key);
    if (prev && (prev.state !== "failed" || at - prev.at < 300000))
      return false;
    if (prev) list.splice(list.indexOf(prev), 1);
    list.unshift({ key, title, at, state: "sending" });
    list.splice(250);
    return true;
  });
  if (!claimed) return false;
  let sent = false;
  try {
    await send();
    sent = true;
  } finally {
    await change(db, "outbox", (list) => {
      const item = list.find((x) => x.key === key && x.at === at);
      if (!item) return false;
      item.state = sent ? "sent" : "failed";
      return true;
    });
  }
  return sent;
}
export const commandGate: Record<string, keyof Options> = {
  profile: "profile",
  h2h: "h2h",
  matchup: "matchup",
  rules: "rules",
  report: "report",
  rta: "rta",
  schedule: "schedule",
  kickoff: "schedule",
  final: "final",
  stream: "stream",
  nominate: "nominate",
};
export function gate(name: string, custom: string) {
  if (name && Object.hasOwn(commandGate, name)) return commandGate[name];
  if (custom.startsWith("genesis_pick")) return "picks";
  if (custom.startsWith("genesis_stream")) return "stream";
  if (custom.startsWith("genesis_final_score")) return "final";
  if (custom.startsWith("ready:")) return "rta";
  if (custom.startsWith("pvp:")) return "schedule";
}
