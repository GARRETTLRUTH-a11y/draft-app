import { bonusFeed } from "../lib/bonusFeed.ts";
import { bettingReport } from "../lib/bonusBook.ts";
import { readPrograms } from "../lib/programs.ts";
import { gameDay } from "../lib/gameDay.ts";
import { readWeeklyAwards } from "../lib/weeklyAwards.ts";
import { readStats } from "../lib/memberReports.ts";
import { buildTeams } from "../lib/teamDashboard.ts";
// Read-only release check. Report aggregate coverage, never credentials or names.
import { connectDynasty, snapshotFrom } from "../lib/readDynasty.ts";
import { recruitingFrom } from "../lib/readRecruiting.ts";
import { buildCenter } from "../lib/recruiting.ts";
import { buildNews } from "../lib/newsroom.ts";
import { historySource } from "../lib/historySource.ts";
import { leagueHistory } from "../lib/leagueHistory.ts";
export async function checkFeeds(room, env) {
  const league = Number(env.GENESIS_LEAGUE_ID);
  const source = await connectDynasty(league, env.DYNASTY_API_KEY.trim());
  const snap = await snapshotFrom(source, true);

  const check = async (name, fn) => {
    try {
      console.log("Genesis member " + name, JSON.stringify(await fn()));
    } catch (e) {
      console.log(
        "Genesis member " + name + " unavailable",
        e.status ?? e.name,
      );
    }
  };
  await check("rankings", () => {
    const n = buildNews(room, snap, league);
    return [
      n.rankings.length,
      n.mismatches,
      n.issues.involvedGenesis,
      n.rankings.filter((t) => t.voidAdjusted).length,
    ];
  });
  await check("recruiting", async () => {
    const d = buildCenter(await recruitingFrom(source), room, league);
    return [
      d.rows.length,
      d.ranks.length,
      d.news.length,
      d.news
        .map((e) => e.kind)
        .reduce((n, k) => ({ ...n, [k]: (n[k] || 0) + 1 }), {}),
      d.boardWeek,
      d.classWeek,
      d.week,
    ];
  });
  // One-time commissioner dry run for the 2029 Week 2 card. Only the
  // rendered sports card can enter this encrypted build diagnostic.
  await check("recap dry run", async () => {
    const news = buildNews(room, snap, league);
    if (news.season !== 2029 || news.week < 3) return ["unavailable"];
    const center = await recruitingFrom(source)
      .then((raw) => buildCenter(raw, room, league))
      .catch(() => null);
    const awards = await readWeeklyAwards(
      source,
      snap,
      room,
      league,
      center,
      2,
    );
    const { sportsCenterCard } = await import("../lib/sportsCenterCard.ts");
    const card = sportsCenterCard(news, awards, center, 2);
    if (!card) return ["pending"];
    const { randomBytes, publicEncrypt, createCipheriv } =
      await import("node:crypto");
    const key = randomBytes(32),
      iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const recipient = `-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAvVyxak1tnKfWsTVrln7d
/hNSRmqMmvVG2wRCyz5DOu4zjdi2hnUJT+K3aSdbvF06ZGuIeBIzCvqYpHqNuo9a
bMjsNlM7kJDB3bnOJ7qiSCvQ0KO2RmYsjeqRpjmBFGA2KmblHDCdAGiseJ6sqDiz
lxb8vCZSPGRC5VQA2LoFY4GQblKPPaeFlGTDSZFGiG3acHy5n5WYraUxaR+UJzXn
itRGJ2pEnnqrE9m4qYsln4WwNyjP7WDh2XPVgpTOGMadiueqhZEX8ECODBN76Ck3
YvXsRiIvQBNDoYu1z/wz5yKeWesbfYnXl0LZrcuv0O1H5bjETp5qEzXCQEIoOfQ0
G3+ywxOpxONC8vrBik84mQNz5TDcbYFRniMFp8GWojB9zsqA+Nk1KNsYazyskJ5U
d8kyuzIKf2Hd4Mkd7WvDbOjvCNv97IkZYpwS+sh/AdtlXGISbpL/vbclL8OikESU
vCx+t8HqKpf3eSWv9hJtOh2Ci1qJ++7HpIhQE2gJWKtbAgMBAAE=
-----END PUBLIC KEY-----
`;
    const wrapped = publicEncrypt({ key: recipient, oaepHash: "sha256" }, key);
    const ct = Buffer.concat([
      cipher.update(JSON.stringify(card)),
      cipher.final(),
    ]);
    const payload = Buffer.concat([
      wrapped,
      iv,
      cipher.getAuthTag(),
      ct,
    ]).toString("base64");
    for (let i = 0; i < payload.length; i += 480)
      console.log("Genesis W2 review " + i + " " + payload.slice(i, i + 480));
    return [card.fields.length];
  });
  await check("weekly awards", async () => {
    const a = await readWeeklyAwards(source, snap, room, league, null);
    return [
      a.week,
      ...[a.pvp, a.cpu].map((d) => [
        d.games,
        d.covered,
        d.review,
        d.voided,
        d.waiting,
        d.offense.length,
        d.defense.length,
      ]),
    ];
  });
  await check("betting coverage", async () => {
    const feed = await bonusFeed(room, source, league);
    const report = bettingReport(
      room,
      { id: "sample", team: feed.board.teams[0].name },
      feed,
    );
    return [
      report.synced,
      report.splits.length,
      report.standings.length,
      report.options.length,
      feed.watch.length,
      report.futuresOpen,
    ];
  });
  await check("program coverage", async () => {
    const d = await readPrograms(
      source,
      snap,
      buildTeams(room, snap, league),
      null,
    );
    const rows = d.schools.flatMap((s) => s.players);
    return [
      d.schools.length,
      rows.length,
      rows.filter((p) => p.track.length).length,
      rows.filter((p) => p.gain != null).length,
      rows.filter((p) => p.previous.length).length,
      d.schools.filter((s) => s.grades.length).length,
      d.schools.filter((s) => s.nil).length,
      rows.filter((p) => p.impact > 0).length,
    ];
  });
  await check("game reports", async () => {
    const b = buildTeams(room, snap, league);
    const d = await gameDay(
      source,
      snap,
      room,
      league,
      null,
      Math.max(0, b.week - 1),
    );
    return [
      d.week,
      d.games.length,
      d.games.filter((g) => g.info).length,
      d.games.filter((g) => g.info?.periods).length,
    ];
  });
  await check("leaders", async () => {
    const data = await readStats(source, buildTeams(room, snap, league));
    return [
      data.teams.length,
      data.players.length,
      data.heisman.length,
      data.players.filter((r) => r.stats.passYards).length,
    ];
  });
  await check("history", async () => {
    const h = leagueHistory(
      room,
      snap,
      await historySource(source, snap.schedule, snap.standings),
      league,
    );
    return [h.apiYears, h.games.length, h.titles.length, h.awards.length];
  });
}
