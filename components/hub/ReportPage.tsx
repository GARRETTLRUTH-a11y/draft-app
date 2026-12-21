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
  | "/gameday"
  | "/sportscenter"
  | "/coaches"
  | "/programs"
  | "/history"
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
        "/stats",
        "/awards",
        "/gameday",
        "/sportscenter",
        "/coaches",
        "/programs",
      ].includes(path))
  )
    notFound();
  const group = history.some(([p]) => p === path)
    ? "history"
    : teams.some(([p]) => p === path)
      ? "teams"
      : "news";
  const links = group === "history" ? history : group === "news" ? news : teams;
  return (
    <div className="gh genesis">
      {member ? (
        <PlayerNav
          active={group}
          room
          checkIn={"/season/room/" + genesisRoom + "?view=player"}
        />
      ) : (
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
          {links.map(([url, label]) => (
            <Link
              key={url}
              href={url}
              aria-current={url === path ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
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
