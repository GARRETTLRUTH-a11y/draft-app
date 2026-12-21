import { notFound } from "next/navigation";
import { isGenesisPreview } from "@/lib/previewScope";
import Finish from "./Finish";
import "@/components/hub/genesis.css";
export const metadata = {
  title: "Sign in | Genesis Preview",
  referrer: "no-referrer" as const,
  robots: { index: false, follow: false },
};
export default function Callback() {
  if (!isGenesisPreview()) notFound();
  return (
    <div className="genesis genesis-login">
      <Finish />
    </div>
  );
}
