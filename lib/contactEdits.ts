import {
  createHash,
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
import { fields, zones, type Profile } from "./contactFields";
import { genesisRoom } from "./genesisRelease";
import { ReviewError } from "./dynasty";
import type { SeasonData } from "./season";

export function parseChanges(value: unknown): Profile {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ReviewError("Invalid contact details.");
  const out: Record<string, string | null> = {};
  for (const [key, v] of Object.entries(value)) {
    if (!fields.some((f) => f === key) || (v !== null && typeof v !== "string"))
      throw new ReviewError("Unknown contact field.");
    const text = typeof v === "string" ? v.trim() : "";
    if (
      text.length > 80 ||
      /[<>\x00-\x1F\x7F]/.test(text) ||
      (key === "name" && !text) ||
      (key === "platform" && text && !["PS", "Xbox", "PC"].includes(text)) ||
      (key === "zone" && text && !Object.hasOwn(zones, text))
    )
      throw new ReviewError(
        "Check the name, platform and time zone. Use up to 80 characters per field.",
      );
    out[key] = text || null;
  }
  return out as Profile;
}
// The season JSON is visible outside the directory. Only member routes decrypt these fields.
function key(id: number) {
  const secret =
    process.env.GENESIS_CONTACT_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw Error("Missing contact key");
  return createHash("sha256")
    .update(JSON.stringify(["contacts-v1", genesisRoom, id, secret]))
    .digest();
}
export function readProfile(room: SeasonData, id: number): Profile {
  const sealed = room.contactEdits?.[id];
  if (!sealed) return {};
  const buf = Buffer.from(sealed, "base64");
  const cipher = createDecipheriv("aes-256-gcm", key(id), buf.subarray(0, 12));
  cipher.setAuthTag(buf.subarray(12, 28));
  return parseChanges(
    JSON.parse(
      Buffer.concat([
        cipher.update(buf.subarray(28)),
        cipher.final(),
      ]).toString(),
    ),
  );
}
export function updateProfile(room: SeasonData, id: number, changes: unknown) {
  if (
    !Number.isSafeInteger(id) ||
    !room.players.some((p) => p.id === id && p.team)
  )
    throw new ReviewError("Select an active coach.");
  const contactEdits = { ...room.contactEdits };
  if (changes === null) delete contactEdits[id];
  else {
    const profile = { ...readProfile(room, id), ...parseChanges(changes) };
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key(id), iv);
    const data = Buffer.concat([
      cipher.update(JSON.stringify(profile)),
      cipher.final(),
    ]);
    contactEdits[id] = Buffer.concat([iv, cipher.getAuthTag(), data]).toString(
      "base64",
    );
  }
  return { ...room, contactEdits };
}
export function revision(room: SeasonData) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        room.players.map((p) => [p.id, p.name, p.team]),
        room.contactEdits,
      ]),
    )
    .digest("hex");
}
