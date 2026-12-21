import { leagueShare } from "@/lib/leagueShare";
import { memberRelease, weeklyRelease } from "@/lib/genesisRelease";
import { GenesisProvider } from "@/components/DynastyPanel";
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
          "Ready to Advance | Genesis Dynasty",
          "See who’s ready, check in for the week or request an extension.",
        )
      : { title: "Season check-in" }),
    robots: { index: false, follow: false },
  };
}

export default async function RoomLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ seasonId: string }>;
}) {
  const { seasonId } = await params;
  const enabled =
    !!seasonId && seasonId === process.env.GENESIS_ROOM_ID?.trim();
  if (enabled && process.env.VERCEL_ENV === "preview")
    redirect("/dynasty-preview");
  return (
    <GenesisProvider
      enabled={enabled && memberRelease()}
      weekTools={enabled && weeklyRelease()}
    >
      {children}
    </GenesisProvider>
  );
}
