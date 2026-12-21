import { ReportPage } from "@/components/hub/ReportPage";
import { Extra } from "@/components/hub/Extra";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "@/components/hub/genesis.css";
import "@/components/hub/extra.css";

export const metadata = {
  title: "SportsCenter | Genesis Dynasty",
  robots: { index: false, follow: false },
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const { week } = await searchParams;
  const selected =
    week && /^(?:[0-9]|1[0-5])$/.test(week) ? Number(week) : undefined;
  return (
    <ReportPage path="/sportscenter" style="gx">
      <Extra kind="sportscenter" key={selected ?? "last"} week={selected} />
    </ReportPage>
  );
}
