type Side = { name: string; score: number };
const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && !!v && !Array.isArray(v);
function totals(raw: unknown, score: number) {
  if (!object(raw) || Number(raw.Score) !== score) return {};
  const q = raw.Quarters;
  const stats = object(raw.Stats) ? raw.Stats : {};
  const checked = (n: unknown) =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
  return {
    q:
      Array.isArray(q) &&
      q.length >= 4 &&
      q.length <= 20 &&
      q.every((n) => checked(n) !== null) &&
      q.reduce((a, b) => a + b, 0) === score
        ? (q as number[])
        : null,
    yards: checked(stats.offYardsGained),
    turnovers: checked(stats.turnovers),
  };
}
// Use only scoring checkpoints. A quarter split doesn't tell us play order.
export function gameFlow(box: Record<string, unknown>, away: Side, home: Side) {
  const [w, l, x, y] =
    away.score > home.score
      ? [away, home, totals(box.Away, away.score), totals(box.Home, home.score)]
      : [
          home,
          away,
          totals(box.Home, home.score),
          totals(box.Away, away.score),
        ];
  const out: string[] = [];
  if (x.q && y.q && x.q.length === y.q.length) {
    const a = x.q,
      b = y.q;
    const half = a[0] + a[1],
      other = b[0] + b[1],
      three = half + a[2],
      opp = other + b[2],
      reg = three + a[3],
      oppReg = opp + b[3];
    if (reg === oppReg && w.score > reg)
      out.push(
        "Regulation ended tied at " +
          reg +
          ". " +
          w.name +
          " outscored " +
          l.name +
          " " +
          (w.score - reg) +
          "–" +
          (l.score - reg) +
          " in overtime.",
      );
    else if (reg === w.score && oppReg === l.score) {
      if (three <= opp)
        out.push(
          (three === opp ? "Tied at " + three : "Down " + three + "–" + opp) +
            " entering the fourth, " +
            w.name +
            " won the quarter " +
            a[3] +
            "–" +
            b[3] +
            ".",
        );
      else if (half <= other)
        out.push(
          (half === other
            ? "Tied at " + half
            : "Trailing " + half + "–" + other) +
            " at halftime, " +
            w.name +
            " outscored " +
            l.name +
            " " +
            (w.score - half) +
            "–" +
            (l.score - other) +
            " after the break.",
        );
      else if (half === three && other === opp)
        out.push(
          w.name +
            " led " +
            half +
            "–" +
            other +
            " at the half. Neither team scored in the third quarter.",
        );
      else if (b[3] > a[3] && b[3] - a[3] >= 3)
        out.push(
          l.name +
            " cut a " +
            (three - opp) +
            "-point deficit to " +
            (w.score - l.score) +
            " with a " +
            b[3] +
            "–" +
            a[3] +
            " fourth quarter.",
        );
      else
        out.push(
          w.name +
            " led " +
            half +
            "–" +
            other +
            " at halftime and " +
            three +
            "–" +
            opp +
            " entering the fourth.",
        );
    }
  }
  if (x.yards != null && y.yards != null && x.yards + y.yards > 0)
    out.push(
      x.yards === y.yards
        ? "Both teams gained " + x.yards + " yards."
        : x.yards > y.yards
          ? w.name +
            " outgained " +
            l.name +
            " " +
            x.yards +
            "–" +
            y.yards +
            " yards."
          : l.name +
            " outgained " +
            w.name +
            " " +
            y.yards +
            "–" +
            x.yards +
            " yards in the loss.",
    );
  if (x.turnovers != null && y.turnovers != null)
    out.push(
      x.turnovers === y.turnovers
        ? x.turnovers
          ? x.turnovers === 1
            ? "Each team turned it over once."
            : "Each side had " + x.turnovers + " turnovers."
          : "Neither team turned it over."
        : w.name +
            " committed " +
            x.turnovers +
            (x.turnovers === 1 ? " turnover" : " turnovers") +
            " to " +
            l.name +
            "’s " +
            y.turnovers +
            ".",
    );
  return out;
}

export function splits(box:Record<string,unknown>,away:Side,home:Side){
 const a=totals(box.Away,away.score),b=totals(box.Home,home.score)
 const half=(q:number[])=>q[0]+q[1]
 return {half:a.q&&b.q?[half(a.q),half(b.q)]:null,yards:a.yards!=null&&b.yards!=null?[a.yards,b.yards]:null,turnovers:a.turnovers!=null&&b.turnovers!=null?[a.turnovers,b.turnovers]:null,ot:!!a.q&&!!b.q&&a.q.length===b.q.length&&a.q.length>4&&a.q.slice(0,4).reduce((x,y)=>x+y,0)===b.q.slice(0,4).reduce((x,y)=>x+y,0)&&[...a.q.slice(4),...b.q.slice(4)].some(n=>n>0)}
}
