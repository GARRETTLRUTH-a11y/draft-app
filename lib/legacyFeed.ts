import { teamKey } from "./dynasty";
import { coachName, type LeagueHistory } from "./leagueHistory";
import type { HistorySource } from "./historySource";
import type { SeasonData } from "./season";
import type { Member } from "cfb27-dynasty";
import type { Change, Register, LegacyFeed } from "./legacy";
import { records } from "./records";
const norm = (n?: string) => n?.trim().replace(/\s+/g, " ").toLowerCase() || "";
export const emptyRegister = (): Register => ({
  revision: 0,
  hall: [],
  credits: [],
});
export function legacyFeed(
  room: SeasonData,
  history: LeagueHistory,
  source: HistorySource,
  members: Member[],
  saved: Register | null,
): LegacyFeed {
  const { season, syncedAt, fresh, games, honorsAvailable, missing } = history;
  const directory = new Map(
    records(games, "Coaches").map((r) => [
      norm(r.name),
      { name: r.name, current: null as string | null },
    ]),
  );
  const eaNames = new Map<string, Set<string>>();
  for (const p of room.players) {
    const name = coachName(p.name);
    if (!name || !p.team) continue;
    const key = norm(name);
    directory.set(key, { name, current: p.team });
    const linked = members.filter(
      (m) =>
        m.user_id >= 0 &&
        teamKey(m.team_name) === teamKey(p.team) &&
        norm(m.user_name) !== "pc-sync-01",
    );
    if (linked.length !== 1) continue;
    const user = norm(linked[0].user_name);
    if (!user) continue;
    const names = eaNames.get(user) ?? new Set<string>();
    names.add(name);
    eaNames.set(user, names);
  }
  const known = (x?: string) => directory.get(norm(x))?.name;
  const trophies = history.titles
    .filter((t) => t.user)
    .map((t) => {
      const id = [
        t.year,
        t.national ? "national" : "conference",
        teamKey(t.winner),
        teamKey(t.loser),
      ].join("/");
      const manual = saved?.credits.find((c) => c.id === id);
      const matches = new Map<string, string>();
      function evidence(n: string | undefined, reason: string) {
        const found = known(n);
        if (found && !matches.has(found)) matches.set(found, reason);
      }
      for (const entry of source.honors ?? []) {
        if (
          entry.season !== t.year ||
          entry.kind !==
            (t.national
              ? "national_championship"
              : "conference_championship") ||
          teamKey(entry.team.name) !== teamKey(t.winner) ||
          teamKey(entry.opponent?.name) !== teamKey(t.loser)
        )
          continue;
        for (const n of eaNames.get(norm(entry.team.user)) ?? [])
          evidence(n, "Dynasty account");
        evidence(entry.team.user, "Recorded username");
      }
      for (const g of games) {
        if (g.year !== t.year || g.order !== (t.national ? 20 : 16)) continue;
        const [win, loss] = g.a.score > g.b.score ? [g.a, g.b] : [g.b, g.a];
        if (win.team === t.winner && loss.team === t.loser && win.coach)
          evidence(win.coach, "Title game");
      }
      for (const a of room.genesisHistory?.postseasonAchievements ?? []) {
        if (
          a.seasonYear === t.year &&
          teamKey(a.team) === teamKey(t.winner) &&
          a.type === (t.national ? "championship" : "conference_championship")
        )
          evidence(a.player, "Room honors");
      }
      const coach = manual
        ? (known(manual.coach ?? undefined) ?? null)
        : matches.size === 1
          ? [...matches.keys()][0]
          : null;
      const basis = manual
        ? coach
          ? "Commissioner"
          : "On hold"
        : coach
          ? matches.get(coach)!
          : matches.size
            ? "Conflicting records"
            : "Unassigned";
      return {
        ...t,
        id,
        coach,
        basis,
        manual: !!manual,
        evidence: [...matches].map(([name, reason]) => ({ name, reason })),
      };
    });
  // Keep spelling consistent across career totals, game details and rivalry links.
  const canonical = (side: (typeof games)[number]["a"]) =>
    side.coach ? { ...side, coach: known(side.coach) ?? side.coach } : side;
  return {
    season,
    syncedAt,
    fresh,
    games: games.map((g) => ({ ...g, a: canonical(g.a), b: canonical(g.b) })),
    missing,
    honorsAvailable,
    trophies,
    coaches: [...directory.values()],
    hall: saved?.hall ?? [],
    revision: saved?.revision ?? null,
  };
}
const object = (o: unknown): o is Record<string, unknown> =>
  !!o && typeof o === "object" && !Array.isArray(o);
const keys = (o: object, allowed: string[]) =>
  Object.keys(o).length === allowed.length &&
  Object.keys(o).every((k) => allowed.includes(k));
const name = (s: unknown): s is string =>
  typeof s === "string" && !!s && s === coachName(s);
function validPlaque(p: unknown) {
  return (
    object(p) &&
    keys(p, ["status", "classYear", "name", "note"]) &&
    name(p.name) &&
    ["inducted", "nominee"].some((s) => s === p.status) &&
    Number.isSafeInteger(p.classYear) &&
    typeof p.note === "string" &&
    p.note.length <= 360 &&
    p.note.trim() === p.note
  );
}
export function validRegister(v: unknown): v is Register {
  return (
    object(v) &&
    keys(v, ["revision", "hall", "credits"]) &&
    typeof v.revision === "number" &&
    Number.isSafeInteger(v.revision) &&
    v.revision >= 0 &&
    Array.isArray(v.hall) &&
    v.hall.every(validPlaque) &&
    Array.isArray(v.credits) &&
    v.credits.every(
      (c) =>
        object(c) &&
        keys(c, ["id", "coach"]) &&
        typeof c.id === "string" &&
        (c.coach === null || name(c.coach)),
    )
  );
}
export function editRegister(
  state: Register,
  d: LegacyFeed,
  value: unknown,
): Register | null {
  if (
    !object(value) ||
    value.revision !== state.revision ||
    value.season !== d.season ||
    d.revision !== state.revision
  )
    return null;
  const v = value as Change;
  const exact = (...fields: string[]) =>
    keys(value, ["season", "revision", "action", ...fields]);
  const exists = (n: string) => d.coaches.some((c) => c.name === n);
  const next = { ...state, revision: state.revision + 1 };
  switch (v.action) {
    case "save": {
      const p = v.entry;
      if (
        !exact("entry") ||
        !validPlaque(p) ||
        p.classYear < 2026 ||
        p.classYear > d.season ||
        !exists(p.name)
      )
        return null;
      next.hall = [...state.hall.filter((h) => h.name !== p.name), { ...p }];
      break;
    }
    case "remove":
      if (!exact("name") || !state.hall.some((h) => h.name === v.name))
        return null;
      next.hall = state.hall.filter((h) => h.name !== v.name);
      break;
    case "reset":
    case "credit":
      if (!d.trophies.some((t) => t.id === v.id)) return null;
      next.credits = state.credits.filter((c) => c.id !== v.id);
      if (v.action === "credit") {
        if (!exact("id", "coach") || !(v.coach === null || exists(v.coach)))
          return null;
        next.credits.push({ id: v.id, coach: v.coach });
      } else if (!exact("id") || state.credits.length === next.credits.length)
        return null;
      break;
    default:
      return null;
  }
  return next;
}
