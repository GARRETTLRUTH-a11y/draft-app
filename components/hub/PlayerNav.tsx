import Link from "next/link";
import "./hub.css";
import "./genesis.css";
import "./player.css";

export function PlayerNav({
  active,
  checkIn,
  room = false,
}: {
  active: string;
  checkIn: string;
  room?: boolean;
}) {
  const root = room ? "/" : "";
  return (
    <header className="gh-top pl-top">
      <div className="gh-wrap gh-bar">
        <a
          href={root + "#home"}
          className="genesis-logo"
          aria-label="Genesis Dynasty home"
        />
        <nav aria-label="League sections">
          {(
            [
              ["home", "Home", root + "#home"],
              ["weekly", "RTA", checkIn],
              ["picks", "Betting", root + "#picks"],
              ["teams", "Teams", "/teams"],
              ["news", "News", "/newsroom"],
              ["history", "League history", "/history"],
              ["contacts", "Contacts", "/contacts"],
              ["rules", "Rules", "/rules"],
            ] as const
          ).map(([id, text, link]) => (
            <a
              key={id}
              href={link}
              aria-current={active === id ? "page" : undefined}
              title={id === "weekly" ? "Ready to advance" : undefined}
            >
              {id === "history" ? (
                <span>
                  <span className="pl-long">League </span>History
                </span>
              ) : (
                text
              )}
            </a>
          ))}
        </nav>
        <div className="pl-extra">
          <a
            href={root + "#draft"}
            aria-current={active === "draft" ? "page" : undefined}
          >
            Draft
          </a>
          <Link className="gh-subtle" href="/league">
            My leagues
          </Link>
        </div>
      </div>
    </header>
  );
}
