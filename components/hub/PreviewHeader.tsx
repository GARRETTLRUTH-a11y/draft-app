import Link from "next/link";

const sections = [
  ["/commissioner", "Control"],
  ["/newsroom", "Newsroom"],
  ["/history", "History"],
  ["/legacy", "Legacy"],
  ["/teams", "Teams"],
  ["/weekly-preview", "Weekly"],
  ["/recruiting", "Recruiting"],
  ["/sportsbook", "Sportsbook"],
];
export function PreviewHeader({ active }: { active: string }) {
  return (
    <header className="gh-top">
      <div className="gh-wrap gh-row gh-preview-header">
        <Link className="gh-brand" href="/" aria-label="Genesis home">
          <i className="gh-trophy" aria-hidden="true" />
          GENESIS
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
