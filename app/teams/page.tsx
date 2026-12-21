import { ReportPage } from "@/components/hub/ReportPage";
import { Teams } from "./Teams";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "./teams.css";

import "@/components/hub/genesis.css";
export const metadata = {
  title: "Team dashboard | Genesis Dynasty",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <ReportPage path="/teams" style="td">
      <Teams />
    </ReportPage>
  );
}
