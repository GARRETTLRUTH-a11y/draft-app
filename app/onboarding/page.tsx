import { leagueShare } from "@/lib/leagueShare";
import { Welcome } from "./Welcome";
import "./onboarding.css";
export const metadata = {
  ...leagueShare(
    "Join Genesis Dynasty",
    "Review the league rules, complete your coach profile and choose an available team in College Football 27.",
  ),
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default function Page() {
  return (
    <main className="ob-page">
      <div className="ob">
        <header className="ob-top">
          <div aria-label="Genesis Dynasty" className="ob-mark" />
          <span>College Football 27</span>
        </header>
        <Welcome />
      </div>
    </main>
  );
}
