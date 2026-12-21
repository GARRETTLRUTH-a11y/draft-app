import { notFound } from "next/navigation";
import { genesisRoom, memberRelease } from "@/lib/genesisRelease";
import { PlayerNav } from "@/components/hub/PlayerNav";
import { Rules } from "./Rules";
import "./rules.css";
export const metadata = {
  title: "League rules | Genesis Dynasty",
  robots: { index: false, follow: false },
};
export default function Page() {
  if (!memberRelease()) notFound();
  return (
    <div className="gh genesis">
      <PlayerNav
        room
        active="rules"
        checkIn={"/season/room/" + genesisRoom + "?view=player"}
      />
      <main className="gh-wrap g-rulebook">
        <Rules />
      </main>
    </div>
  );
}
