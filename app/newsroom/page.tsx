import { notFound } from "next/navigation";
import { Anton } from "next/font/google";
import { isGenesisPreview } from "@/lib/previewScope";
import { PreviewHeader } from "@/components/hub/PreviewHeader";
import { Newsroom } from "./Newsroom";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "./newsroom.css";

const display = Anton({
  weight: "400",
  subsets: ["latin"],
  variable: "--hub-display",
});
export const metadata = {
  title: "Power Rankings & Newsroom | Genesis Dynasty",
  robots: { index: false, follow: false },
};

export default function Page() {
  if (!isGenesisPreview()) notFound();
  return (
    <div className={"gh " + display.variable}>
      <PreviewHeader active="/newsroom" />
      <main className="gh-wrap gw nr">
        <Newsroom />
      </main>
    </div>
  );
}
