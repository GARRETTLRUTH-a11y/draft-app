import { actionPlan, signed, type Rated } from "@/lib/warIntel";
import type { WarData } from "@/lib/warRoom";
export const lenses = {
  hidden: [
    "Hidden opportunities",
    (r: Rated) => r.hidden,
    "Open prospects in possible or known pipelines with at most one listed rival gaining. Any dealbreaker must have a Baylor grade of B− or better and match or beat all comparable rivals.",
  ],
  pace: [
    "Momentum",
    (r: Rated) => r.pace !== null,
    "Baylor’s weekly gain minus the strongest listed rival’s gain. Positive means Baylor gained ground.",
  ],
  win: [
    "Winnable",
    (r: Rated) => r.chase,
    "Baylor could catch every listed rival in one to three weeks if this week’s pace holds. A recruit may decide sooner.",
  ],
  cut: [
    "Reassess hours",
    (r: Rated) => r.cut,
    "Baylor trails and is not closing in a late battle or has lost ground since the previous snapshot. Check your actual hours in-game.",
  ],
  new: [
    "Decommitments",
    (r: Rated) => !!r.reopened,
    "Uncommitted players whose most recent change was a decommitment. New alerts are marked for this week.",
  ],
  nil: [
    "NIL bargains",
    (r: Rated) => r.bargain,
    "Open or listing Baylor, at least 15% below the median ask of similarly ranked peers at the same star level. Sort by need to address roster gaps.",
  ],
  fit: [
    "Dealbreakers",
    (r: Rated) => !!r.deal,
    "Expand to compare Baylor’s grade with known rival grades. The required threshold may differ by recruit.",
  ],
  users: [
    "User rivals",
    (r: Rated) => !!r.userSchools.length,
    "Active Genesis coaches listed by the recruit. A gain signals movement, not a confirmed offer or a specific hours allocation.",
  ],
  protect: [
    "Protect leads",
    (r: Rated) => r.protect,
    "Baylor leads or is tied, but the closest rival gained more this week.",
  ],
} as const;
export type Lens = keyof typeof lenses;
const stamp = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
    timeZoneName: "short",
  });
export function Brief({
  rows,
  data: d,
  open,
  focus,
}: {
  rows: Rated[];
  data: WarData;
  open: (lens: Lens) => void;
  focus: (id: number) => void;
}) {
  const plan = actionPlan(rows);
  const alerts = rows.filter((r) => r.reopened?.fresh);
  const actions = (list: typeof plan) => (
    <div className="wi-plan">
      {list.map((a) => (
        <button
          key={a.id}
          onClick={() => focus(a.id)}
          disabled={!rows.some((r) => r.id === a.id)}
        >
          <span data-action={a.title}>{a.title}</span>
          <strong>
            {a.pos} · {a.name}
          </strong>
          <small>{a.detail}</small>
          <b>
            {a.score}
            <small>/100</small>
          </b>
        </button>
      ))}
    </div>
  );
  return (
    <div className="wi">
      {alerts.length > 0 && (
        <button className="wi-alert" onClick={() => open("new")}>
          {alerts.length} reopened this week ·{" "}
          {alerts
            .slice(0, 3)
            .map((r) => r.name)
            .join(", ")}{" "}
          →
        </button>
      )}
      <div className="wi-head">
        <h3>{d.label} action plan</h3>
        <small>
          {d.intel?.synced
            ? "Synced " + stamp(d.intel.synced)
            : "Latest recruiting snapshot"}
        </small>
      </div>
      <p>
        Select a recommendation to open the recruit. Scores estimate
        opportunity. Catch-up times assume unchanged weekly gains.
      </p>
      <div className="wi-body">
        <div>
          {plan.length ? (
            actions(plan)
          ) : (
            <p>
              No actionable races in this snapshot. Check the national board.
            </p>
          )}
        </div>
        <div className="wi-signals">
          {(Object.keys(lenses) as Lens[]).map((k) => (
            <button key={k} onClick={() => open(k)}>
              {lenses[k][0]}
              <b>{rows.filter(lenses[k][1]).length} ›</b>
            </button>
          ))}
        </div>
      </div>
      {d.snapshot && (
        <details className="wr-settings">
          <summary>Saved weekly report · {stamp(d.snapshot.at)}</summary>
          <p>
            Original recommendations after the advance. The live plan above
            reflects your latest changes.
          </p>
          {actions(d.snapshot.actions)}
        </details>
      )}
    </div>
  );
}
export function Forecast({
  data: d,
  find,
}: {
  data: WarData;
  find: (pos: string) => void;
}) {
  const list = d.intel?.depth || [];
  return (
    <div className="wi">
      <div className="wi-head">
        <h3>{d.year + 1} depth forecast</h3>
      </div>
      <p>
        Assumes seniors leave unless redshirting this year. Adds current
        commitments, including transfers. Targets two players per estimated
        starting spot and one per specialist or fullback spot. Early departures
        and future flips are unknown.
      </p>
      {!list.length && <p>Waiting for a matching Baylor roster.</p>}
      <div className="wi-depth">
        {list.map((n) => (
          <button key={n.pos} onClick={() => find(n.pos)}>
            <strong>{n.pos}</strong>
            <b className={n.need >= 6 ? "wi-warn" : ""}>
              {n.gap
                ? "Short " + n.gap
                : n.need >= 8
                  ? "OVR risk"
                  : n.starters
                    ? "Replace " + n.starters
                    : "Covered"}
            </b>
            <span>
              {n.total} now · {n.seniors} seniors · {n.starters} projected
              starters leaving
            </span>
            <span>
              {n.remaining} back + {n.incoming} commits · Target {n.goal}
            </span>
            <small>
              Best returner {n.best ?? "—"} OVR
              {n.drop ? " · Down " + n.drop : ""} · Find recruits →
            </small>
          </button>
        ))}
      </div>
    </div>
  );
}
export function Metrics({ r }: { r: Rated }) {
  const price = (v: number) =>
    v.toLocaleString("en-US", { maximumFractionDigits: 1 });
  return (
    <div className="wi">
      <div className="wi-title">
        <b>Opportunity · {r.score}/100</b>
        <span>
          {!r.reachable
            ? "Check stage eligibility"
            : r.cut
              ? "Review hours"
              : r.protect
                ? "Defend lead"
                : r.chase
                  ? "Push this week"
                  : r.hidden
                    ? "Scout now"
                    : r.bargain
                      ? "NIL value"
                      : "Review fit"}
        </span>
      </div>
      <div className="wi-parts">
        {Object.entries(r.parts).map(([k, v]) => (
          <span key={k}>
            {k} <b>{v}</b>
          </span>
        ))}
      </div>
      {r.reopened && (
        <p>
          Reopened · Left {r.reopened.from} in {r.reopened.when}.
        </p>
      )}
      {r.gap !== null ? (
        <p>
          <b>
            {r.gap === 0
              ? "Tied with "
              : Math.abs(r.gap) + (r.gap > 0 ? " behind " : " ahead of ")}
            {r.leader}
          </b>{" "}
          ·{" "}
          {r.pace !== null
            ? signed(r.pace) + " relative gain this week"
            : "Weekly change unavailable"}
          {r.prior !== undefined
            ? " · Last week " +
              (r.prior === 0
                ? "tied"
                : Math.abs(r.prior) + (r.prior > 0 ? " behind" : " ahead"))
            : ""}
          .{" "}
          {r.eta !== null
            ? "About " +
              r.eta +
              " week" +
              (r.eta === 1 ? "" : "s") +
              " to catch all listed rivals at this pace."
            : r.gap > 0
              ? "No catch-up projected from available gains."
              : ""}
        </p>
      ) : (
        <p>
          {r.baylor
            ? "Incomplete rival influence data."
            : "Baylor isn’t listed. Check access in-game."}
        </p>
      )}
      {r.known && <p>{r.active} listed rivals gaining this week.</p>}
      {r.deal && (
        <p>
          {r.deal} ·{" "}
          {r.pitch
            ? "Baylor " +
              r.pitch.ours +
              (r.edge === null
                ? " · No comparable rival grades"
                : r.edge === 0
                  ? " · Tied with best graded rival"
                  : r.edge > 0
                    ? " · Better than graded rivals"
                    : " · Trails best graded rival") +
              (r.pitch.detail ? " · " + r.pitch.detail : "")
            : "Grade unavailable"}
        </p>
      )}
      <p>
        Desired NIL · {r.nil ? price(r.nil) + " units" : "Unknown"}
        {r.value
          ? " · " +
            Math.abs(r.value.saving) +
            "% " +
            (r.value.saving >= 0 ? "below" : "above") +
            " median of " +
            price(r.value.median) +
            " (" +
            r.value.peers +
            " comparable " +
            r.value.group +
            ")"
          : r.nil
            ? " · Insufficient peers"
            : ""}
      </p>
      {r.depth && (
        <p>
          {r.depth.pos} outlook · {r.depth.remaining} returners +{" "}
          {r.depth.incoming} commits ·{" "}
          {r.depth.gap
            ? r.depth.gap + " below depth target"
            : "Depth target met"}{" "}
          · {r.depth.starters} projected starters leaving
        </p>
      )}
    </div>
  );
}
