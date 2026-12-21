import { ReportPage } from "@/components/hub/ReportPage";
import { History } from "./History";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "./history.css";

import "@/components/hub/genesis.css";
export const metadata = {
  title: "League History & Record Books | Genesis Dynasty",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <ReportPage path="/history" style="hb">
      <History />
    </ReportPage>
  );
}
