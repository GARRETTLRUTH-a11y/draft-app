import { PreviewHeader } from "@/components/hub/PreviewHeader";
import { notFound } from "next/navigation";
import { Anton } from "next/font/google";
import { isGenesisPreview } from "@/lib/previewScope";
import { Center } from "./Center";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "./center.css";

const display = Anton({
  weight: "400",
  subsets: ["latin"],
  variable: "--hub-display",
});
export const metadata = {
  title: "Recruiting Center | Genesis Dynasty",
  robots: { index: false, follow: false },
};
export default function Recruiting() {
  if (!isGenesisPreview()) notFound();
  return (
    <div className={"gh " + display.variable}>
      <PreviewHeader active="/recruiting" />
      <main className="gh-wrap gw rc">
        <div className="gh-kicker">
          <i />
          Commissioner · Read only
        </div>
        <h1>
          Recruiting <em>Center</em>
        </h1>
        <Center />
      </main>
    </div>
  );
}
