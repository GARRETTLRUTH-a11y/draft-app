import { weeklyHandler } from "@/lib/weeklyHandler";

export function GET(request: Request) {
  return weeklyHandler(request, false);
}
