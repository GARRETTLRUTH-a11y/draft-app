import { notFound } from "next/navigation";
import { isGenesisPreview } from "@/lib/previewScope";
import { PreviewHeader } from "@/components/hub/PreviewHeader";
import { Legacy } from "./Legacy";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "../history/history.css";
import "./legacy.css";

import "@/components/hub/genesis.css";
export const metadata = {
  title: "Coach Legacy & Hall of Fame | Genesis Dynasty",
  robots: { index: false, follow: false },
};

export default function Page() {
  if (!isGenesisPreview()) notFound();
  return (
    <div className="gh genesis">
      <PreviewHeader active="/legacy" />
      <main className="gh-wrap gw hb lg">
        <Legacy />
      </main>
    </div>
  );
}
