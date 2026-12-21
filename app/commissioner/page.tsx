import { OwnerWeek } from "./OwnerWeek";
import Link from "next/link";
import { weeklyRelease } from "@/lib/genesisRelease";
import { notFound } from "next/navigation";
import { isGenesisPreview } from "@/lib/previewScope";
import { PreviewHeader } from "@/components/hub/PreviewHeader";
import { Commissioner } from "./Commissioner";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "./commissioner.css";
import "./week.css";

import "@/components/hub/genesis.css";
export const metadata = {
  title: "Commissioner Control Center | Genesis Dynasty",
  robots: { index: false, follow: false },
};

export default function Page() {
  if (weeklyRelease())
    return (
      <div className="gh genesis">
        <main className="gh-wrap gw cc">
          <Link className="cc-link" href="/">
            ← Genesis Dynasty
          </Link>
          <div className="cc-hero">
            <h1>Commissioner</h1>
          </div>
          <OwnerWeek />
        </main>
      </div>
    );
  if (!isGenesisPreview()) notFound();
  return (
    <div className="gh genesis">
      <PreviewHeader active="/commissioner" />
      <main className="gh-wrap gw cc">
        <Commissioner />
      </main>
    </div>
  );
}
