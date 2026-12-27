const entries = [
  "Power Rankings",
  "PvP Recaps",
  "CPU Recaps",
  "Players of the Week",
  "Sportsbook",
  "Recruiting Report",
  "Hard Commits",
  "Games to Watch",
  "Coach Stability",
  "League Links",
];
export function linkedCover(
  parts: string[],
  ids: string[],
  guild: string,
  channel: string,
) {
  if (
    ![...ids, guild, channel].every((x) => /^[1-9]\d{15,20}$/.test(x)) ||
    ids.length !== parts.length
  )
    throw Error("Invalid weekly destinations");
  const links = entries.flatMap((name) => {
    const i = parts.findIndex((p) =>
      p.split("\n").some((l) => l.startsWith("## ") && l.includes(name)),
    );
    return i > 0
      ? [
          "[" +
            name +
            "](<https://discord.com/channels/" +
            guild +
            "/" +
            channel +
            "/" +
            ids[i] +
            ">)",
        ]
      : [];
  });
  const cover = parts[0] + "\n" + links.join("  ·  ");
  if (!links.length || cover.length > 2000) throw Error("Check weekly links");
  return cover;
}
export function stripIndex(content: string) {
  const marker = "**Jump to**";
  const at = content.indexOf(marker + "\n");
  return at < 0 ? content : content.slice(0, at + marker.length);
}
export function imageName(i: number) {
  return "genesis-weekly-" + i + ".png";
}
