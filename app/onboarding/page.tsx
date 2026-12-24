import { Welcome } from "./Welcome";
import "./onboarding.css";
export const metadata = {
  title: "Join Genesis Dynasty",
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
