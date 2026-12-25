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
  ["/history", "Record Books"],
  ["/film-vault", "Film Vault"],
  ["/history/images", "ChatGPT Imaging"],
  ["/history#season-summary", "Season Summary"],
  ["/history#cfb-hall-of-fame", "CFB Hall of Fame"],
  ["/history#coach-graveyard", "Coach Graveyard"],
  ["/stats", "Stat Leaders"],
  ["/legacy", "Coach Legacy"],
  ["/coaches", "Coaching Résumés"],
  ["/#picks/leaderboard", "Betting Leaders"],
];
const news = [
  ["/sportscenter", "SportsCenter"],
  ["/gameday", "Game Day"],
  ["/newsroom", "Power Rankings & Results"],
  ["/awards", "Weekly Awards"],
  ["/recruiting", "Recruiting Center"],
];
const teams = [
  ["/teams", "Team Dashboard"],
  ["/programs", "Rosters & Development"],
];
type Path =
  | "/markets"
  | "/gameday"
  | "/sportscenter"
  | "/coaches"
  | "/programs"
  | "/history"
  | "/film-vault"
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
        "/film-vault",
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
        path !== "/film-vault" && path !== "/history/images" &&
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
              ? "League History"
              : group === "teams"
                ? "Team Reports"
                : "Weekly News"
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
