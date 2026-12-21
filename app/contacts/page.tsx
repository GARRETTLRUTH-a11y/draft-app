import { notFound } from "next/navigation";
import { genesisRoom, memberRelease } from "@/lib/genesisRelease";
import { PlayerNav } from "@/components/hub/PlayerNav";
import { Contacts } from "./Contacts";
import "./contacts.css";
export const metadata = {
  title: "Coach contacts | Genesis Dynasty",
  robots: { index: false, follow: false },
};
export default function Page() {
  if (!memberRelease()) notFound();
  return (
    <div className="gh genesis">
      <PlayerNav
        room
        active="contacts"
        checkIn={"/season/room/" + genesisRoom + "?view=player"}
      />
      <main className="gh-wrap gc-directory">
        <Contacts />
      </main>
    </div>
  );
}
