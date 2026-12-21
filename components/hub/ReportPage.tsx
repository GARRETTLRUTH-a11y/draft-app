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
  ["/#picks/leaderboard", "Betting leaders"],
];
const news = [
  ["/newsroom", "Power rankings & results"],
  ["/awards", "Weekly awards"],
  ["/recruiting", "Recruiting center"],
];
type Path =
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
    (!isGenesisPreview() || path === "/stats" || path === "/awards")
  )
    notFound();
  const group = history.some(([p]) => p === path)
    ? "history"
    : path === "/teams"
      ? "teams"
      : "news";
  const links = group === "history" ? history : group === "news" ? news : [];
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
        path !== "/awards" && <PreviewHeader active={path} />
      )}
      {member && !!links.length && (
        <div
          className="gh-wrap report-menu"
          role="navigation"
          aria-label={group === "history" ? "League history" : "Weekly news"}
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
