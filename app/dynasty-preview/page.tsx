import { isGenesisPreview } from "@/lib/previewScope";
import { notFound } from "next/navigation";
import { Hub } from "@/components/hub/Hub";
import { initial } from "@/components/hub/sample";
export default function Preview() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return (
    <Hub
      commissioner={isGenesisPreview()}
      initialRoom={initial}
      start="weekly"
    />
  );
}
