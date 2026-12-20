import { notFound } from "next/navigation";
import { Anton } from "next/font/google";
import { isGenesisPreview } from "@/lib/previewScope";
import { PreviewHeader } from "@/components/hub/PreviewHeader";
import { History } from "./History";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "./history.css";

const display = Anton({
  weight: "400",
  subsets: ["latin"],
  variable: "--hub-display",
});
export const metadata = {
  title: "League History & Record Books | Genesis Dynasty",
  robots: { index: false, follow: false },
};

export default function Page() {
  if (!isGenesisPreview()) notFound();
  return (
    <div className={"gh " + display.variable}>
      <PreviewHeader active="/history" />
      <main className="gh-wrap gw hb">
        <History />
      </main>
    </div>
  );
}
