import test from "node:test";
import assert from "node:assert/strict";
import { stability, insertWatch, watchText } from "../lib/stability";
import {
  sealEdition,
  checkEdition,
  endLine,
  editionFooter,
} from "../lib/editionSeal";
import type { SchoolGradesResponse, StandingsResponse } from "cfb27-dynasty";
test("Coach stability uses national rank, current conference and excludes the midpoint", () => {
  const data = ["SEC", "Big Ten", "ACC", "Big 12", "MAC"].map(
    (conference, i) => ({ team_key: i + 1, name: "School" + i, conference }),
  );
  const standings = {
    league_id: 1,
    period: { season: 2029, id: 7 },
    data,
  } as StandingsResponse;
  const grades = {
    league_id: 1,
    period: { season: 2029, id: 7 },
    data: [
      {
        grade: "Coach Stability",
        rows: data.map((t) => ({ ...t, rank: t.team_key, letter: "C" })),
      },
    ],
  } as unknown as SchoolGradesResponse;
  const result = stability(grades, standings);
  assert.deepEqual(
    result?.teams.map((t) => t.rank),
    [4],
  );
  assert.match(watchText(result), /School3/);
  assert.equal(stability(null, standings), null);
  const posts = sealEdition([
    "# Week 6 preview\n**Jump to**",
    endLine + "\n## 🔗 League Links\n" + editionFooter("https://example.org"),
  ]);
  const next = insertWatch(posts, watchText(result))!;
  assert.ok(checkEdition(next));
  assert.equal(insertWatch(next, "duplicate"), null);
  const prev = structuredClone(grades);
  prev.period.id = 4;
  prev.data[0].rows.reverse();
  const prior = prev.data[0].rows.find(r=>r.team_key===4)!;
  for(const [rank, symbol] of [[5,"↑1"],[4,"="],[1,"↓3"]] as const){
    prior.rank = rank;
    const body = watchText(stability(grades, standings, prev));
    assert.ok(body.includes("#4 " + symbol));
    const edited = insertWatch(next,body,true)!;
    assert.ok(checkEdition(edited));
    assert.equal(edited.join("").split("## 🔥 Coach Stability").length, 2);
  }
  assert.match(watchText(stability(grades,standings,grades)),/unavailable/);
  grades.data[0].rows[0].letter="Incomplete";
  assert.deepEqual(stability(grades,standings)?.teams.map(t=>t.rank),[4]);
});

import { previousStability } from "../lib/readStability";
test("grades must come from the immediately preceding displayed week",async()=>{
  const period = {id:29, season:2029, season_text:"Week 6"};
  const prior = {...period,id:13,season_text:"Week 5"};
  const current = {league_id:4,data_version:2,period,data:[]} as unknown as SchoolGradesResponse;
  const source = {
    calendar:async()=>({label:String,period:(p:unknown)=>p,league:{data:{current_period:period}}}),
    api:{
      listPeriods:async()=>({...current,data:[period,prior]}),
      listSchoolGrades:async(q:{period:string})=>{assert.equal(q.period,"13");return {...current,period:prior}}
    }
  } as unknown as Parameters<typeof previousStability>[0];
  assert.equal((await previousStability(source,current))?.period.id,13);
  prior.season_text="Week 4";
  assert.equal(await previousStability(source,current),null);
});
