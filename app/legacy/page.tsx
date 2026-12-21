import { ReportPage } from "@/components/hub/ReportPage";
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
  return (
    <ReportPage path="/legacy" style="hb lg">
      <Legacy />
    </ReportPage>
  );
}
