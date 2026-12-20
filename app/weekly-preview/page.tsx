import Link from "next/link";
import { notFound } from "next/navigation";
import { Anton } from "next/font/google";
import { isGenesisPreview } from "@/lib/previewScope";
import { Weekly } from "./Weekly";
import "@/components/hub/hub.css";
import "./weekly.css";

const display = Anton({
  weight: "400",
  subsets: ["latin"],
  variable: "--hub-display",
});
export const metadata = {
  title: "Weekly review | Genesis Dynasty",
  robots: { index: false, follow: false },
};

export default function Page() {
  if (!isGenesisPreview()) notFound();
  const configured = !!process.env.DYNASTY_API_KEY?.trim();
  return (
    <div className={"gh " + display.variable}>
      <header className="gh-top">
        <div className="gh-wrap gh-row gw-head">
          <Link className="gh-brand" href="/">
            <i className="gh-trophy" aria-hidden="true" />
            GENESIS
          </Link>
          <Link className="gh-api" href="/recruiting">
            Recruiting center →
          </Link>
        </div>
      </header>
      <main className="gh-wrap gw">
        <div className="gh-kicker">
          <i />
          Commissioner · Read only
        </div>
        <h1>
          Weekly <em>review</em>
        </h1>
        <p>
          Compare Dynasty with Ready to Advance. Nothing here changes the room,
          sends Discord messages or settles picks.
        </p>
        {configured ? (
          <Weekly />
        ) : (
          <section className="gw-setup">
            <div className="gh-kicker">Setup pending</div>
            <h2>Connect the Genesis key</h2>
            <p>
              The league and room are selected. Save{" "}
              <code>DYNASTY_API_KEY</code> as a sensitive variable in Vercel for
              Preview only, on <code>preview/genesis-dynasty-sync</code>.
              Redeploy this branch after saving.
            </p>
            <a
              className="gh-btn"
              href="https://vercel.com/garrett-ruth-s-projects/cfb-draft/settings/environment-variables"
              target="_blank"
              rel="noopener noreferrer"
            >
              Open Vercel settings →
            </a>
            <Link className="gh-api" href="/#weekly">
              Try sample data →
            </Link>
          </section>
        )}
      </main>
    </div>
  );
}
