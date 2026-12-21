import { ReportPage } from "@/components/hub/ReportPage";
import { Newsroom } from "./Newsroom";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "./newsroom.css";

import "@/components/hub/genesis.css";
export const metadata = {
  title: "Power Rankings & Newsroom | Genesis Dynasty",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <ReportPage path="/newsroom" style="nr">
      <Newsroom />
    </ReportPage>
  );
}
