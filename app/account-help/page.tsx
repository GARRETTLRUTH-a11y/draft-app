import { memberRelease } from "@/lib/genesisRelease";
import { notFound } from "next/navigation";
import { RepairCode } from "./RepairCode";
import "@/components/hub/genesis.css";
export const metadata = {
  title: "Account help | Genesis Dynasty",
  robots: { index: false, follow: false },
};
export default function Help() {
  if (!memberRelease()) notFound();
  return (
    <main className="genesis genesis-login">
      <a href="/" className="genesis-logo" aria-label="Genesis Dynasty home" />
      <RepairCode />
    </main>
  );
}
