import { teamKey, weekNumber } from "./dynasty";
import { fit, type Grade } from "./scouting";
import type { connectDynasty } from "./readDynasty";
type Source = Awaited<ReturnType<typeof connectDynasty>>;
export async function readInsights(
  source: Source,
  school: string,
  season: number,
) {
  const { api, league } = source,
    cal = await source.calendar(true),
    period = league.data.current_period!;
  const valid = (x: { league_id: number; data_version: number }) =>
    x.league_id === league.league_id && x.data_version === league.data_version;
  const matches = cal.members.data.filter(
    (m) => teamKey(m.team_name) === teamKey(school) && m.user_id >= 0,
  );
  if (!valid(cal.members) || matches.length !== 1 || period.season !== season)
    throw Error("Unverified team");
  const team = matches[0].team_key;
  const competitors = new Map<string, Map<string, string>>();
  const gradesFor = async (id: number) => {
    const opts =
      id === period.id ? { period: String(id) } : { team, period: String(id) };
    const [schoolGrades, style, pro] = await Promise.all([
      api.listSchoolGrades(opts).catch(() => null),
      api.listPlayingStyleGrades(opts).catch(() => null),
      api.listProPotentialGrades(opts).catch(() => null),
    ]);
    const result: Grade[] = [];
    function grade(item: Grade, rows: { name: string; letter: string }[]) {
      result.push(item);
      if (id === period.id)
        competitors.set(
          item.name,
          new Map(rows.map((s) => [teamKey(s.name), s.letter])),
        );
    }
    if (schoolGrades && valid(schoolGrades) && schoolGrades.period.id === id)
      for (const g of schoolGrades.data) {
        const row = g.rows.find((r) => r.team_key === team);
        if (row)
          grade({ name: g.grade, letter: row.letter, rank: row.rank }, g.rows);
      }
    if (style && valid(style) && style.period.id === id)
      for (const g of style.data) {
        const row = g.rows.find((r) => r.team_key === team);
        if (row)
          for (const archetype of g.archetypes)
            grade(
              {
                name: "Playing Style · " + archetype,
                letter: row.letter,
                rank: row.rank,
                detail: g.stat + " · " + row.stat_value,
              },
              g.rows,
            );
      }
    if (pro && valid(pro) && pro.period.id === id)
      for (const g of pro.data) {
        const row = g.rows.find((r) => r.team_key === team);
        if (row)
          grade(
            {
              name: "Pro Potential · " + g.position_group,
              letter: row.letter,
              rank: row.rank,
            },
            g.rows,
          );
      }
    return result;
  };
  const prior = async () => {
    const w = weekNumber(cal.label(period.season_text), season);
    if (w === null || w < 1) return [];
    const periods = await api.listPeriods();
    if (!valid(periods)) return [];
    const list = periods.data.filter(
      (p) =>
        p.season === season &&
        weekNumber(cal.label(p.season_text), season) === w - 1,
    );
    return list.length === 1 ? gradesFor(list[0].id) : [];
  };
  const [roster, skills, board, grades, prev] = await Promise.all([
    api.listRosters({ season, team }).catch(() => null),
    api.listRosterSkills({ season, team }).catch(() => null),
    api.listRecruits({ type: "overall" }).catch(() => null),
    gradesFor(period.id),
    prior().catch(() => []),
  ]);
  for (const g of grades)
    g.previous = prev.find((p) => p.name === g.name)?.letter;
  const athletes = (
    roster && valid(roster) && roster.season === season ? roster.data : []
  )
    .filter((p) => p.team_key === team)
    .map((p) => {
      const track =
        skills && valid(skills) && skills.season === season
          ? skills.data.find(
              (h) => h.team_key === team && h.player_key === p.player_key,
            )?.history
          : [];
      return {
        id: p.player_key,
        name: p.name || p.first_name + " " + p.last_name,
        trait: p.dev_trait,
        points: p.skill_points,
        abilities: p.abilities || [],
        ratings: Object.entries(p.ratings || {})
          .filter(([, v]) => Number.isFinite(v))
          .sort((a, b) => b[1] - a[1]),
        groups: p.skill_groups || [],
        redshirt: p.redshirt,
        history: (track || []).map((h) => ({
          label: cal.label(h.season_text),
          ovr: h.overall,
          levels: h.levels_gained,
          points: h.points_change,
        })),
      };
    });
  const boardOK = board && valid(board) && board.period.season === season;
  const prospects = (boardOK ? board.data : [])
    .flatMap((r) => {
      const schoolKey = teamKey(school),
        onList = r.top_schools?.some(
          (t) => t.name && teamKey(t.name) === schoolKey,
        ),
        ours = r.school?.name && teamKey(r.school.name) === schoolKey;
      const grade = fit(r, grades),
        top =
          r.top_schools?.map((t) => t.name).filter((n): n is string => !!n) ||
          [];
      const rivals =
        onList && grade
          ? top.flatMap((name) => {
              const letter = competitors.get(grade.name)?.get(teamKey(name));
              return letter && teamKey(name) !== schoolKey
                ? [{ name, letter }]
                : [];
            })
          : [];
      return [
        {
          id: (r.transfer ? "tr" : "hs") + r.prospect_key,
          name: r.name,
          pos: r.position,
          archetype: r.archetype,
          rank: r.national_rank,
          stars: r.stars,
          stage: r.stage,
          origin: r.transfer_from?.name,
          portal: r.transfer,
          school: r.school?.name,
          ours: !!ours,
          target: onList && !r.committed && !r.signed,
          deal: r.dealbreaker,
          grade,
          top,
          rivals,
        },
      ];
    })
    .sort((a, b) => b.stars - a.stars || a.rank - b.rank);
  return {
    school,
    season,
    version: league.data_version,
    athletes,
    grades,
    prospects,
    asOf: boardOK ? cal.label(board.period.season_text) : null,
  };
}
export type Insights = Awaited<ReturnType<typeof readInsights>>;
