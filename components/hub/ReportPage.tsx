import { HistoryTabs } from "./HistoryTabs";
import Link from "next/link";
import { notFound } from "next/navigation";
import { memberRelease, genesisRoom } from "@/lib/genesisRelease";
import { isGenesisPreview } from "@/lib/previewScope";
import { PlayerNav } from "./PlayerNav";
import { PreviewHeader } from "./PreviewHeader";
import { MemberProvider } from "./MemberView";
import "./reports.css";

import { reports } from "./sections";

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
    Object.keys(reports).find((key) =>
      reports[key].links.some(([url]) => url === path),
    ) ?? "picks";
  const section = reports[group];
  const links = section?.links.map(([url, label]) => [url, label]) ?? [];
  return (
    <div className="gh genesis">
      {member ? (
        <PlayerNav
          active={group}
          room
          checkIn={"/season/room/" + genesisRoom + "?view=player"}
        />
      ) : (
        path !== "/film-vault" &&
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
          aria-label={section.title}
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
