import { leagueIcon } from "@/lib/leagueIcon";
export const size = { width: 64, height: 64 };
export const contentType = "image/png";
export default function Icon() {
  return leagueIcon(size.width);
}
