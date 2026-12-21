import { memberRelease } from "@/lib/genesisRelease";
import { memberReport } from "@/lib/memberReports";
import { recruitingHandler } from "@/lib/recruitingHandler";
export function GET(request: Request) {
  if (memberRelease()) return memberReport(request, "recruiting");
  return recruitingHandler(request, false);
}
