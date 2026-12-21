import { ReportPage } from "@/components/hub/ReportPage";
import { Markets } from "@/components/hub/Markets";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "@/components/hub/genesis.css";
import "@/components/hub/extra.css";
export const metadata = {
  title: "Betting Center | Genesis Dynasty",
  robots: { index: false, follow: false },
};
export default function Page() {
  return (
    <ReportPage path="/markets" style="gx">
      <Markets />
    </ReportPage>
  );
}
