import Link from "next/link";

const sections = [
  ["/", "Room"],
  ["/commissioner", "Control"],
  ["/newsroom", "Newsroom"],
  ["/history", "History"],
  ["/legacy", "Legacy"],
  ["/teams", "Teams"],
  ["/recruiting", "Recruiting"],
  ["/sportsbook", "Markets"],
];
export function PreviewHeader({ active }: { active: string }) {
  return (
    <header className="gh-top">
      <div className="gh-wrap gh-row gh-preview-header">
        <Link className="gh-brand" href="/" aria-label="Genesis Dynasty home">
          <span className="genesis-logo" aria-hidden="true" />
        </Link>
        <nav aria-label="Commissioner preview">
          {sections.map(([url, label]) => (
            <Link
              href={url}
              key={url}
              aria-current={active === url ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
