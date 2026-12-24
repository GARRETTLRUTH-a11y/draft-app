import { ReportPage } from "@/components/hub/ReportPage";
import Gallery from "./Gallery";
import "@/components/hub/hub.css";
import "../../weekly-preview/weekly.css";
import "@/components/hub/genesis.css";
import "./gallery.css";
export const metadata = {
  title: "ChatGPT Imaging | Genesis Dynasty",
  robots: { index: false, follow: false },
};
export default function Page() {
  return (
    <ReportPage path="/history/images" style="gallery-page">
      <Gallery />
    </ReportPage>
  );
}
