import { recruitingHandler } from "@/lib/recruitingHandler";
export function GET(request: Request) {
  return recruitingHandler(request, false);
}
