import { Anton } from "next/font/google";
import { PreviewHeader } from "@/components/hub/PreviewHeader";
import { Room } from "./Room";
import "@/components/hub/hub.css";
import "./room.css";
const display = Anton({
  weight: "400",
  subsets: ["latin"],
  variable: "--hub-display",
});
export function Home() {
  return (
    <div className={"gh " + display.variable}>
      <PreviewHeader active="/" />
      <main className="gh-wrap">
        <Room />
      </main>
    </div>
  );
}
