import { PreviewHeader } from "@/components/hub/PreviewHeader";
import { Room } from "./Room";
import "@/components/hub/hub.css";
import "./room.css";
import "@/components/hub/genesis.css";
export function Home() {
  return (
    <div className="gh genesis">
      <PreviewHeader active="/" />
      <main className="gh-wrap">
        <Room />
      </main>
    </div>
  );
}
