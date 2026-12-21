import { memberRelease } from "@/lib/genesisRelease";
import { memberReport } from "@/lib/memberReports";
export const maxDuration = 60;
export function GET(request: Request) {
  return memberRelease()
    ? memberReport(request, "programs")
    : new Response(null, { status: 404 });
}
