import { leagueShare } from "@/lib/leagueShare";
import { memberRelease } from "@/lib/genesisRelease";
import { Home as IntegratedRoom } from "@/components/room/Home";
import { isGenesisPreview } from "@/lib/previewScope";
import LeagueDirectoryHome from "@/components/LeagueDirectoryHome";
import { Hub } from "@/components/hub/Hub";
import { MemberHub } from "@/components/hub/MemberHub";
import { initial } from "@/components/hub/sample";

export const metadata = leagueShare(
  "Genesis Dynasty | League Hub",
  "Check in for the week, see matchups and follow Genesis Picks.",
);

export default function Home() {
  if (isGenesisPreview()) return <IntegratedRoom />;
  if (process.env.VERCEL_ENV !== "production")
    return <Hub initialRoom={initial} />;
  return memberRelease() ? <MemberHub /> : <LeagueDirectoryHome />;
}
