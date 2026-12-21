import { ReportPage } from "@/components/hub/ReportPage";
import { Awards } from "./Awards";
import "@/components/hub/hub.css";
import "../weekly-preview/weekly.css";
import "@/components/hub/genesis.css";
import "./awards.css";

export const metadata = {
  title: "Weekly awards | Genesis Dynasty",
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
    <ReportPage path="/awards" style="wa">
      <Awards key={selected ?? "last"} week={selected} />
    </ReportPage>
  );
}
