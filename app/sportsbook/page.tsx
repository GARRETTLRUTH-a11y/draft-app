import Link from "next/link";
import { notFound } from "next/navigation";
import { Anton } from "next/font/google";
import { isGenesisPreview } from "@/lib/previewScope";
import { PreviewHeader } from "@/components/hub/PreviewHeader";
import { Sportsbook } from "./Sportsbook";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "./sportsbook.css";

const display = Anton({
  weight: "400",
  subsets: ["latin"],
  variable: "--hub-display",
});
export const metadata = {
  title: "Sportsbook | Genesis Dynasty",
  robots: { index: false, follow: false },
};

export default function Page() {
  if (!isGenesisPreview()) notFound();
  return (
    <div className={"gh " + display.variable}>
      <PreviewHeader active="/sportsbook" />
      <main className="gh-wrap gw sb">
        <Link href="/#lines" className="gh-btn">
          Genesis lines &amp; shared bankroll →
        </Link>
        <p>
          Additional markets below use a separate practice balance on this
          device.
        </p>
        <Sportsbook />
      </main>
    </div>
  );
}
