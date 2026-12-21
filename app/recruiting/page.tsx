import { ReportPage } from "@/components/hub/ReportPage";
import { Center } from "./Center";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "./center.css";

import "@/components/hub/genesis.css";
export const metadata = {
  title: "Recruiting Center | Genesis Dynasty",
  robots: { index: false, follow: false },
};
export default function Recruiting() {
  return (
    <ReportPage path="/recruiting" style="rc">
      <div className="gh-kicker">
        <i />
        Genesis Dynasty
      </div>
      <h1>
        Recruiting <em>Center</em>
      </h1>
      <Center />
    </ReportPage>
  );
}
