import { ReportPage } from "@/components/hub/ReportPage";
import { Stats } from "./Stats";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "@/components/hub/genesis.css";
import "./stats.css";

export const metadata = {
  title: "Stat leaders | Genesis Dynasty",
  robots: { index: false, follow: false },
};
export default function Page() {
  return (
    <ReportPage path="/stats" style="ls">
      <Stats />
    </ReportPage>
  );
}
