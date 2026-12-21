import { notFound } from "next/navigation";
import { isGenesisPreview } from "@/lib/previewScope";
import { CoachPortal } from "./CoachPortal";
import "@/components/hub/hub.css";
import "@/components/room/room.css";
import "@/components/hub/genesis.css";
import "./coach.css";
export const metadata = {
  title: "Coach Portal | Genesis Dynasty",
  robots: { index: false, follow: false },
};
export default function CoachPage() {
  if (!isGenesisPreview()) notFound();
  return (
    <div className="gh genesis">
      <CoachPortal />
    </div>
  );
}
