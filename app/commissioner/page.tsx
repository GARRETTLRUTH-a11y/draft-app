import { notFound } from "next/navigation";
import { isGenesisPreview } from "@/lib/previewScope";
import { PreviewHeader } from "@/components/hub/PreviewHeader";
import { Commissioner } from "./Commissioner";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "./commissioner.css";

import "@/components/hub/genesis.css";
export const metadata = {
  title: "Commissioner Control Center | Genesis Dynasty",
  robots: { index: false, follow: false },
};

export default function Page() {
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
