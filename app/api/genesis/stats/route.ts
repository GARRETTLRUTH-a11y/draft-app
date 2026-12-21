import { memberRelease } from "@/lib/genesisRelease";
import { memberReport } from "@/lib/memberReports";
export function GET(request: Request) {
  return memberRelease()
    ? memberReport(request, "stats")
    : new Response(null, { status: 404 });
}
