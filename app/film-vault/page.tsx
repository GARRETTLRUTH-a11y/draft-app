import { ReportPage } from "@/components/hub/ReportPage";
import Vault from "./Vault";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "@/components/hub/genesis.css";
import "./film.css";
export const metadata = {
  title: "Film Vault | Genesis Dynasty",
  robots: { index: false, follow: false },
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    manage?: string;
    play?: string;
    view?: string;
    ballot?: string;
  }>;
}) {
  const q = await searchParams;
  return (
    <ReportPage path="/film-vault" style="film-page">
      <Vault
        manage={q.manage === "1"}
        view={q.view || ""}
        play={q.play || ""}
        ballot={q.ballot || ""}
      />
    </ReportPage>
  );
}
