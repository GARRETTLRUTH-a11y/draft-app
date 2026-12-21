import { genesisRoom, memberRelease } from "@/lib/genesisRelease";
import { MemberHub } from "@/components/hub/MemberHub";
import { redirect } from "next/navigation";
export default async function LeagueHome({
  params,
}: {
  params: Promise<{ seasonId: string }>;
}) {
  if (process.env.VERCEL_ENV === "preview") redirect("/");
  const { seasonId } = await params;
  return (
    <MemberHub
      seasonId={seasonId}
      genesis={seasonId === genesisRoom && memberRelease()}
    />
  );
}
