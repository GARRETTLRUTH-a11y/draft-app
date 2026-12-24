import { HistoryTabs } from "./HistoryTabs";
import Link from "next/link";
import { notFound } from "next/navigation";
import { memberRelease, genesisRoom } from "@/lib/genesisRelease";
import { isGenesisPreview } from "@/lib/previewScope";
import { PlayerNav } from "./PlayerNav";
import { PreviewHeader } from "./PreviewHeader";
import { MemberProvider } from "./MemberView";
import "./reports.css";

const history = [
  ["/history", "Record books"],
  ["/history/images", "ChatGPT Imaging"],
  ["/history#season-summary", "Season Summary"],
  ["/history#cfb-hall-of-fame", "CFB Hall of Fame"],
  ["/history#coach-graveyard", "Coach Graveyard"],
  ["/stats", "Stat leaders"],
  ["/legacy", "Coach legacy"],
  ["/coaches", "Coaching résumés"],
  ["/#picks/leaderboard", "Betting leaders"],
];
const news = [
  ["/sportscenter", "SportsCenter"],
  ["/gameday", "Game day"],
  ["/newsroom", "Power rankings & results"],
  ["/awards", "Weekly awards"],
  ["/recruiting", "Recruiting center"],
];
const teams = [
  ["/teams", "Team dashboard"],
  ["/programs", "Rosters & development"],
];
type Path =
  | "/markets"
  | "/gameday"
  | "/sportscenter"
  | "/coaches"
  | "/programs"
  | "/history"
  | "/history/images"
  | "/stats"
  | "/legacy"
  | "/teams"
  | "/newsroom"
  | "/recruiting"
  | "/awards";
export function ReportPage({
  path,
  style,
  children,
}: {
  path: Path;
  style: string;
  children: React.ReactNode;
}) {
  const member = memberRelease();
  if (
    !member &&
    (!isGenesisPreview() ||
      [
        "/markets",
        "/history/images",
        "/stats",
        "/awards",
        "/gameday",
        "/sportscenter",
        "/coaches",
        "/programs",
      ].includes(path))
  )
    notFound();
  const group =
    path === "/markets"
      ? "picks"
      : history.some(([p]) => p === path)
        ? "history"
        : teams.some(([p]) => p === path)
          ? "teams"
          : "news";
  const links =
    group === "picks"
      ? []
      : group === "history"
        ? history
        : group === "news"
          ? news
          : teams;
  return (
    <div className="gh genesis">
      {member ? (
        <PlayerNav
          active={group}
          room
          checkIn={"/season/room/" + genesisRoom + "?view=player"}
        />
      ) : (
        path !== "/history/images" &&
        path !== "/markets" &&
        path !== "/stats" &&
        path !== "/awards" &&
        path !== "/programs" &&
        path !== "/sportscenter" &&
        path !== "/gameday" &&
        path !== "/coaches" && <PreviewHeader active={path} />
      )}
      {member && !!links.length && (
        <div
          className="gh-wrap report-menu"
          role="navigation"
          aria-label={
            group === "history"
              ? "League history"
              : group === "teams"
                ? "Team reports"
                : "Weekly news"
          }
        >
          {group === "history" ? (
            <HistoryTabs links={links} path={path} />
          ) : (
            links.map(([url, label]) => (
              <Link
                key={url}
                href={url}
                aria-current={url === path ? "page" : undefined}
              >
                {label}
              </Link>
            ))
          )}
        </div>
      )}
      <main
        className={"gh-wrap gw " + style + (member ? " member-report" : "")}
      >
        <MemberProvider value={member}>{children}</MemberProvider>
      </main>
    </div>
  );
}
