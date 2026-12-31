import { memberAccess } from "@/lib/memberAccess";
import { genesisRoom } from "@/lib/genesisRelease";
import { adminDB } from "@/lib/genesisStore";
import { journal, configure, saveJournal } from "@/lib/discordJournal";
import { channels, teamLabels } from "@/lib/discordMonitor";
import { legacyStatus } from "@/lib/discordCoverage";
import {
  reviewNames,
  validSettings,
  recent,
  type Report,
} from "@/lib/discordActivity";

const reply = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", Vary: "Authorization" },
  });
async function handle(req: Request, write: boolean) {
  try {
    const owner = await memberAccess(req, false);
    if (!owner?.owner || owner.id !== genesisRoom)
      return reply({ error: "Commissioner access required." }, 403);
    const db = adminDB();
    const { state, version } = await journal(db);
    const options = await channels().catch(() => []);
    if (write) {
      if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
        return reply({}, 415);
      const body = await req.json().catch(() => null);
      if (
        !body ||
        !validSettings(body.settings) ||
        typeof body.clear !== "boolean"
      )
        return reply({ error: "Invalid settings." }, 400);
      if (body.revision !== state.revision)
        return reply(
          { error: "Settings changed. Refresh and try again." },
          409,
        );
      if (
        body.settings.channel !== state.settings.channel &&
        !options.some((c) => c.id === body.settings.channel)
      )
        return reply(
          { error: "Select an available Genesis text channel." },
          422,
        );
      configure(state, body.settings, body.clear);
      await saveJournal(db, version, state);
    }
    const warnings = [...state.warnings];
    if (!options.length) warnings.push("Channel list unavailable.");
    const [labels, legacy] = await Promise.all([
      state.people ? teamLabels(db).catch(() => null) : null,
      legacyStatus().catch(() => undefined),
    ]);
    if (legacy === undefined) warnings.push("Could not verify installed Discord apps.");
    if (state.people && !labels) warnings.push("Roster check unavailable.");
    const report: Report = {
      legacy,
      settings: state.settings,
      revision: state.revision,
      checked: state.checked,
      channels: options,
      events: recent(state.events, Date.now()),
      warnings,
      reviews: labels && state.people ? reviewNames(state.people, labels) : [],
    };
    return reply(report);
  } catch {
    return reply(
      { error: "Couldn't confirm the latest data. Refresh and retry." },
      503,
    );
  }
}
export const GET = (req: Request) => handle(req, false);
export const PUT = (req: Request) => handle(req, true);
