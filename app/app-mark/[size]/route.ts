import { leagueIcon } from "@/lib/leagueIcon";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ size: string }> },
) {
  const { size } = await params;
  return ["192", "512"].includes(size)
    ? leagueIcon(Number(size))
    : new Response(null, { status: 404 });
}
