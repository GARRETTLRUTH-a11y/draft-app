import { classTables, classLines } from "./classMovement";
import { cpuAt } from "./autopilot";
import type { RecruitEvent, RecruitingClass, Recruit } from "cfb27-dynasty";
import { ReviewError, teamKey, weekNumber } from "./dynasty";
import type { recruitingFeeds } from "./readRecruiting";
import type { SeasonData } from "./season";

const clean = (s: string) =>
  s
    .replace(/[\r\n<@>_*~`|\\]/g, " ")
    .trim()
    .slice(0, 75);
type TeamLookup = (name?: string) => string | undefined;
export type News = {
  id: string;
  period: string;
  kind: string;
  headline: string;
  body: string;
  schools: string[];
  destination?: string;
  prospect?: number;
  position?: string;
  nationalRank?: number;
  stars: number;
  transfer: boolean;
};
export function eventDraft(e: RecruitEvent, lookup: TeamLookup): News | null {
  const to = e.school?.name,
    from = e.previous_school;
  const schools = Array.from(
    new Set(
      [lookup(to), lookup(from), lookup(e.transfer_from)].filter(
        (v): v is string => !!v,
      ),
    ),
  );
  if (
    !schools.length ||
    !Number.isInteger(e.prospect_key) ||
    !Number.isInteger(e.period_id) ||
    !e.name?.trim()
  )
    return null;
  let action: string, kind: string;
  if (e.kind === "decommit" && from) {
    kind = "Decommitment";
    action = "reopens recruiting after leaving " + clean(from);
  } else if (e.kind === "sign" && to) {
    kind = "Signing";
    action = "signs with " + clean(to);
  } else if (e.kind === "commit" && to) {
    const flip = from && teamKey(from) !== teamKey(to);
    kind = flip
      ? "Flip"
      : e.transfer
        ? "Transfer"
        : e.stars === 5
          ? "Five-star commitment"
          : "Commitment";
    action = flip
      ? "flips from " + clean(from) + " to " + clean(to)
      : "commits to " + clean(to);
  } else return null;
  const headline = clean(e.name) + " " + action;
  const tag = [
    e.stars > 0 ? e.stars + "★" : "",
    clean(e.position),
    e.national_rank > 0
      ? (e.transfer ? "Portal" : "National") + " #" + e.national_rank
      : "",
    e.transfer_from ? "From " + clean(e.transfer_from) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const period = clean(e.season_text);
  return {
    id: [
      e.period_id,
      Number(e.transfer),
      e.prospect_key,
      e.kind,
      teamKey(from),
      teamKey(to),
    ].join("/"),
    kind,
    headline,
    destination: e.kind !== "decommit" ? lookup(to) : undefined,
    prospect: e.prospect_key,
    position: clean(e.position),
    nationalRank: e.national_rank,
    body:
      "**Genesis Recruiting · " +
      kind +
      "**\n" +
      headline +
      "\n" +
      tag +
      "\n" +
      period,
    period,
    stars: e.stars,
    transfer: e.transfer,
    schools,
  };
}
function player(r: Recruit, lookup: TeamLookup) {
  const normalize = (name: string) => lookup(name) || name;
  const top = [
    ...new Set(
      (r.top_schools ?? []).flatMap((t) => (t.name ? [normalize(t.name)] : [])),
    ),
  ];
  const school = r.school?.name ? normalize(r.school.name) : null;
  const targets = top.filter((t) => lookup(t));
  return {
    id: (r.transfer ? "tr" : "hs") + r.prospect_key,
    name: r.name,
    rank: r.national_rank,
    pos: r.position,
    stars: r.stars,
    archetype: r.archetype,
    stage: r.stage,
    year: r.class,
    place: [r.hometown, r.state].filter(Boolean).join(", "),
    state: r.state,
    weight: r.weight,
    height: r.height,
    positionRank: r.position_rank,
    school,
    top,
    targets,
    transfer: r.transfer,
    origin: r.transfer_from?.name,
    committed: r.committed || r.signed,
    signed: r.signed,
    trait: r.signed ? r.dev_trait : null,
    battle: !r.committed && !r.signed && targets.length >= 2,
  };
}
export type Prospect = ReturnType<typeof player>;
function classRow(r: RecruitingClass, lookup: TeamLookup) {
  const team = lookup(r.name);
  return {
    name: team || r.name,
    genesis: !!team,
    conference: r.conference,
    rank: r.rank,
    conferenceRank: r.conference_rank,
    commits: r.commits.total,
    five: r.commits.five_star,
    four: r.commits.four_star,
    points: r.points,
    nil: r.nil_committed,
  };
}
export function buildCenter(
  raw: Omit<Awaited<ReturnType<typeof recruitingFeeds>>, "history"> & {
    history?: import("cfb27-dynasty").RecruitingClassesResponse[];
  },
  room: Pick<SeasonData, "players" | "seasonYear" | "cpuTerms">,
  expected: number,
  now = Date.now(),
) {
  const { league, feeds } = raw;
  const period = league.data.current_period;
  if (
    !period ||
    !Number.isSafeInteger(expected) ||
    expected <= 0 ||
    league.league_id !== expected ||
    league.data.league_id !== expected ||
    period.season !== room.seasonYear
  )
    throw new ReviewError(
      "The Genesis room and Dynasty recruiting season do not match.",
    );
  const schools = room.players
    .flatMap((p) => (p.team ? [p.team.trim()] : []))
    .filter(Boolean)
    .sort();
  const keys = new Map<string, string>();
  for (const name of schools) {
    const k = teamKey(name);
    if (!k || keys.has(k))
      throw new ReviewError(
        "Review duplicate school assignments before preparing recruiting updates.",
      );
    keys.set(k, name);
  }
  if (!keys.size)
    throw new ReviewError("No schools are assigned in this room.");
  const lookup: TeamLookup = (name) => keys.get(teamKey(name ?? ""));
  const [prospects, rankings, events] = feeds;
  if (prospects.status === "rejected") throw prospects.reason;
  if (rankings.status === "rejected") throw rankings.reason;
  if (events.status === "rejected") throw events.reason;
  const board = prospects.value,
    classes = rankings.value,
    activity = events.value;
  if (
    !Number.isInteger(league.data_version) ||
    [board, classes, activity].some(
      (r) => r.league_id !== expected || r.data_version !== league.data_version,
    ) ||
    board.period?.season !== period.season ||
    classes.period?.season !== period.season ||
    activity.season !== period.season
  )
    throw new ReviewError(
      "The recruiting feeds don’t match the current snapshot. Refresh after the next sync.",
    );
  if (!board.data.length)
    throw new ReviewError(
      "Dynasty has no recruiting board for this period yet.",
    );
  const age = now - Date.parse(league.data.last_sync_at || "");
  const fresh =
    league.data.status === "active" &&
    /^(ok|success|succeeded|complete|completed|successful)$/i.test(
      league.data.last_sync_status,
    ) &&
    age >= -300000 &&
    age <= 86400000;
  const rows = board.data
    .map((r) => player(r, lookup))
    .sort((a, b) => (a.rank || 99999) - (b.rank || 99999));
  const ranks = classes.data
    .map((c) => ({
      ...classRow(c, lookup),
      auto: cpuAt(
        room,
        c.name,
        (weekNumber(classes.period.season_text, room.seasonYear) ?? -1) + 1,
      ),
    }))
    .sort((a, b) => (a.rank || 9999) - (b.rank || 9999));
  const updates = new Map<string, News>();
  for (const e of activity.data) {
    const item = eventDraft(e, lookup);
    if (item && !updates.has(item.id)) updates.set(item.id, item);
  }
  const battles = rows.filter((r) => r.battle);
  const commits = rows.filter(
    (r) => r.committed && r.school && lookup(r.school),
  );
  const tables = classTables(classes, raw.history ?? [], (week, school) =>
    cpuAt(room, school, week + 1) ? undefined : lookup(school),
  );
  const leaders = tables.find(
    (t) => t.week === weekNumber(classes.period.season_text, room.seasonYear),
  );
  const digest = [
    "**Genesis Recruiting · " + clean(board.period.season_text) + "**",
    commits.length +
      " commitments across " +
      schools.length +
      " Genesis schools",
    leaders && classes.period.id === board.period.id
      ? "**Top classes · Genesis top " +
        leaders.rows.length +
        " · National rank (weekly change)**\n" +
        classLines(leaders).join("\n")
      : "",
    battles.length ? "**Shared targets**" : "",
    ...battles
      .slice(0, 3)
      .map(
        (p) =>
          "• " +
          p.stars +
          "★ " +
          clean(p.pos) +
          " " +
          clean(p.name) +
          " · " +
          p.targets.slice(0, 5).map(clean).join(", "),
      ),
  ]
    .filter(Boolean)
    .join("\n");
  return {
    season: period.season,
    period: board.period.id,
    version: league.data_version,
    week: period.season_text,
    boardWeek: board.period.season_text,
    classWeek: classes.period.season_text,
    syncedAt: league.data.last_sync_at,
    fresh,
    schools,
    rows,
    ranks,
    tables,
    news: [...updates.values()],
    digest,
    commitCount: commits.length,
    battles: battles.length,
    checkedAt: new Date(now).toISOString(),
  };
}
export type Center = ReturnType<typeof buildCenter>;
export type Poll = {
  season: number;
  version: number;
  checkedAt: string;
  startedAt: string;
  seen: string[];
  alerts: (News & { detectedAt: string })[];
  digest: string;
  period: number;
};

// A cold or evicted cache starts a baseline. Never replay prior changes as alerts.
export function updatePoll(view: Center, previous: Poll | null): Poll {
  if (!view.fresh)
    throw new ReviewError(
      "Waiting for a successful Dynasty sync within 24 hours.",
    );
  const last = previous?.season === view.season ? previous : null;
  if (last && (last.version > view.version || last.checkedAt > view.checkedAt))
    return last;
  const seen = new Set(last?.seen);
  const added = last
    ? view.news
        .filter((e) => !seen.has(e.id))
        .map((e) => ({ ...e, detectedAt: view.checkedAt }))
    : [];
  for (const e of view.news) seen.add(e.id);
  return {
    season: view.season,
    version: view.version,
    checkedAt: view.checkedAt,
    startedAt: last?.startedAt || view.checkedAt,
    seen: [...seen],
    alerts: [...added, ...(last?.alerts || [])].slice(0, 60),
    digest: view.digest,
    period: view.period,
  };
}
export type CenterResult = Center & {
  alertPause?: number | null;
  poll: Omit<Poll, "seen"> | null;
};
