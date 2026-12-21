import { leagueShare } from "@/lib/leagueShare";
import { genesisRoom, memberRelease } from "@/lib/genesisRelease";
import { MemberHub } from "@/components/hub/MemberHub";
import { redirect } from "next/navigation";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ seasonId: string }>;
}) {
  const { seasonId } = await params;
  const genesis =
    memberRelease() && seasonId === process.env.GENESIS_ROOM_ID?.trim();
  return {
    ...(genesis
      ? leagueShare(
          "Player Dashboard | Genesis Dynasty",
          "Review weekly matchups, check-ins and picks.",
        )
      : { title: "League dashboard" }),
    robots: { index: false, follow: false },
  };
}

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
