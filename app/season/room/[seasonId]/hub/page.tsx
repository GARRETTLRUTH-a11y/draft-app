import { genesisRoom, memberRelease } from "@/lib/genesisRelease";
import { MemberHub } from "@/components/hub/MemberHub";
import { redirect } from "next/navigation";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ seasonId: string }>;
}) {
  const { seasonId } = await params;
  return {
    title:
      seasonId === genesisRoom && memberRelease()
        ? "Player dashboard | Genesis Dynasty"
        : "League dashboard",
    description: "Review weekly matchups, check-ins and picks.",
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
