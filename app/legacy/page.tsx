import { notFound } from "next/navigation";
import { Anton } from "next/font/google";
import { isGenesisPreview } from "@/lib/previewScope";
import { PreviewHeader } from "@/components/hub/PreviewHeader";
import { Legacy } from "./Legacy";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "../history/history.css";
import "./legacy.css";

const display = Anton({
  weight: "400",
  subsets: ["latin"],
  variable: "--hub-display",
});
export const metadata = {
  title: "Coach Legacy & Hall of Fame | Genesis Dynasty",
  robots: { index: false, follow: false },
};

export default function Page() {
  if (!isGenesisPreview()) notFound();
  return (
    <div className={"gh " + display.variable}>
      <PreviewHeader active="/legacy" />
      <main className="gh-wrap gw hb lg">
        <Legacy />
      </main>
    </div>
  );
}
