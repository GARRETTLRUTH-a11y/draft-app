import { isGenesisPreview } from "@/lib/previewScope";
import { notFound, redirect } from "next/navigation";
import { Hub } from "@/components/hub/Hub";
import { initial } from "@/components/hub/sample";
export default function Preview() {
  if (process.env.VERCEL_ENV === "production") notFound();
  if (isGenesisPreview()) redirect("/#weekly");
  return <Hub initialRoom={initial} start="weekly" />;
}
