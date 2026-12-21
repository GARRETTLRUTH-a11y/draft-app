import { notFound } from "next/navigation";
import { isGenesisPreview } from "@/lib/previewScope";
import { CoachPortal } from "@/app/coach/CoachPortal";
import "@/components/hub/hub.css";
import "@/components/room/room.css";
import "@/components/hub/genesis.css";
import "../coach/coach.css";
export const metadata = {
  title: "Sportsbook | Genesis Dynasty",
  robots: { index: false, follow: false },
};

export default function Page() {
  if (!isGenesisPreview()) notFound();
  return (
    <div className="gh genesis">
      <CoachPortal sportsbook />
    </div>
  );
}
