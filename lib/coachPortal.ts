import type { Market } from "./sportsbook";
import { ReviewError, teamKey } from "./dynasty";
import type { roomConsole, Input } from "./roomConsole";
import type { SeasonPlayer } from "./season";
import type { Identity } from "./coachAccess";

type Current = ReturnType<typeof roomConsole>;
export function coachView(
  run: Current,
  player: SeasonPlayer,
  discord: string | undefined,
  paused: boolean,
  now = Date.now(),
) {
  const d = run.data;
  const me = d.coaches.find(
    (p) =>
      p.id === player.id && p.team === player.team && p.name === player.name,
  );
  if (!me || d.staging)
    throw new ReviewError(
      "The commissioner is reviewing a different roster. Try again soon.",
    );
  const board = d.board;
  const turns = board.order.map((p, i) => ({
    name: p.name,
    team: board.selected[i] ?? null,
  }));
  const next = board.order[board.selected.length];
  const mine = next?.id === me.id && next.name === me.name;
  const expired = board.deadline !== null && board.deadline <= now;
  const canDraft =
    !!mine &&
    !board.sealed &&
    !board.paused &&
    !expired &&
    board.source === "New draft";
  const taken = new Set(board.selected.map(teamKey));
  return {
    season: d.season,
    label: d.label,
    ready: d.ready,
    total: d.coaches.length,
    window: d.window,
    warning: d.warning,
    syncedAt: d.syncedAt,
    me,
    paused,
    book: run.ownBook(discord),
    standings: d.ledger
      .filter((r) => !r.simulated)
      .map(({ name, balance, settled }) => ({ name, balance, settled })),
    proposed: d.proposed.map(({ away, home, display }) => ({
      away,
      home,
      display,
    })),
    board: {
      title: board.title,
      turns,
      next: next?.name,
      mine,
      paused: board.paused,
      expired,
      deadline: board.deadline,
      canDraft,
      pool: canDraft ? board.pool.filter((t) => !taken.has(teamKey(t))) : [],
    },
  };
}

export type CoachView = ReturnType<typeof coachView>;
export type CoachAction =
  | { action: "ready" }
  | { action: "request"; value: string; reason: string }
  | {
      action: "pick";
      market?: Market;
      game: string;
      side: "away" | "home";
      stake: number;
    }
  | { action: "select"; value: string };
export type Change =
  CoachAction | { action: "grant" | "remove"; player: number; code: string };
export type Portal = {
  revision: string;
  playRevision?: string;
  code: string;
  discord: boolean;
  owner: boolean;
  previewing: boolean;
  view: CoachView | null;
  staged: boolean;
  roster?: {
    player: number;
    name: string;
    team: string;
    active?: string;
    stale: boolean;
    suggestion?: string;
    discord?: boolean;
  }[];
};
export function coachChange(
  run: Current,
  player: SeasonPlayer,
  account: Identity,
  paused: boolean,
  body: Record<string, unknown>,
  now = Date.now(),
) {
  const view = coachView(run, player, account.discord, paused, now);
  const { action, reason, value, game, side, stake } = body;
  const reject = (): never => {
    throw new ReviewError(
      "This action is unavailable for your account. Refresh and try again.",
    );
  };
  const allowed = (...fields: string[]) =>
    Object.keys(body).every((k) =>
      ["revision", "action", ...fields].includes(k),
    );
  const input: Input = { action: "ready", player: player.id };
  switch (action) {
    case "ready":
      if (!allowed() || view.me.rta) return reject();
      break;
    case "request": {
      const today = new Date(now).toLocaleDateString("sv-SE", {
        timeZone: "America/New_York",
      });
      if (
        !allowed("value", "reason") ||
        typeof value !== "string" ||
        value < today ||
        typeof reason !== "string" ||
        reason.length > 180
      )
        return reject();
      Object.assign(input, { action, value, reason: reason.trim() });
      break;
    }
    case "pick":
      if (
        !allowed("game", "side", "stake", "market") ||
        !account.discord ||
        paused ||
        typeof game !== "string" ||
        typeof stake !== "number" ||
        !Number.isSafeInteger(stake) ||
        (side !== "home" && side !== "away")
      )
        return reject();
      Object.assign(input, { action, game, side, stake, market: body.market });
      break;
    case "select":
      if (
        !allowed("value") ||
        !view.board.canDraft ||
        typeof value !== "string" ||
        !view.board.pool.includes(value)
      )
        return reject();
      Object.assign(input, { action, value });
      break;
    default:
      return reject();
  }
  return run.apply(input, account.discord);
}
