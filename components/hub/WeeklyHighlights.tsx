"use client";
import { SchoolName } from "@/components/School";
import { RecruitingText } from "@/components/RecruitStars";
import Link from "next/link";
import { useCommissionerFeed } from "./useCommissionerFeed";
import { fastestClimber } from "@/lib/weeklyEdition";
import type { NewsFeed } from "@/lib/newsroom";
export function WeeklyHighlights({
  team,
  season,
  stage,
}: {
  team?: string;
  season: number;
  stage: number;
}) {
  const { result } = useCommissionerFeed<NewsFeed>("/api/genesis/newsroom");
  const news =
    result?.fresh && result.season === season && result.week === stage - 1
      ? result
      : null;
  const mover = news && !news.mismatches ? fastestClimber(news) : null;
  const first = news && !news.mismatches ? news.rankings[0] : null;
  const mine = news?.rankings.find((r) => r.name === team);
  const recruits = news?.recruiting;
  const update =
    recruits?.recent[0] ?? recruits?.battles[0] ?? recruits?.commits[0];
  return (
    <>
      <div className="pl-editions">
        <Link href="/sportscenter">Genesis SportsCenter →</Link>
        <Link href="/gameday">Game previews & recaps →</Link>
      </div>
      <section aria-label="Around Genesis" className="pl-highlights">
        <Link href="/newsroom">
          <span>Power rankings</span>
          <strong>
            {first ? (
              <SchoolName name={first.name} rank={1} size={22} />
            ) : news?.mismatches ? (
              "Provisional rankings"
            ) : (
              "Weekly newsroom"
            )}
          </strong>
          <small>
            {mover
              ? mover.name + " ↑" + mover.change + " to #" + mover.rank
              : "Rankings, upsets and results"}{" "}
            →
          </small>
        </Link>
        <Link
          href={
            recruits?.recent.length
              ? "/recruiting#updates"
              : recruits?.battles.length
                ? "/newsroom#recruiting"
                : "/recruiting"
          }
        >
          <span>Recruiting</span>
          <strong>{update?.headline ?? "Commitments & flips"}</strong>
          <small>
            {update?.detail ? (
              <RecruitingText text={update.detail} />
            ) : (
              "See the recruiting board"
            )}{" "}
            →
          </small>
        </Link>
        <Link href="/awards">
          <span>Weekly awards</span>
          <strong>Players of the week</strong>
          <small>PvP, CPU & league honors →</small>
        </Link>
        <Link href="/teams">
          <span>{team ? "My team" : "Teams"}</span>
          <strong>
            {team ? <SchoolName name={team} size={22} /> : "Scout the league"}
          </strong>
          <small>
            {mine && !news?.mismatches
              ? "#" + mine.rank + " in Genesis · "
              : ""}
            Schedule & recruits →
          </small>
        </Link>
      </section>
    </>
  );
}
