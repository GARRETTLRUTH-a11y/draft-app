import { ReviewError } from "./dynasty";
import type { ConsoleData, Input } from "./roomConsole";
import { gameButtons, kickoffInstant, weekButtons } from "./discordCards";

// Match only controls generated from the current server-side room. A changed
// week, kickoff or price invalidates the old component and any open modal.
export function discordAction(
  d: Pick<ConsoleData, "season" | "stage" | "coaches" | "lines">,
  input: Input,
  now: number,
): Input {
  const coach = d.coaches.find((c) => c.id === input.player);
  const id = input.control;
  if (!coach || !id)
    throw new ReviewError("Choose an active coach and control.");
  const player = coach.id;
  const [ready, request] = weekButtons(d.season, d.stage)[0];
  if (id === ready.custom_id) return { action: "discordReady", player };
  if (id === request.custom_id) {
    if (
      !input.value ||
      input.value <
        new Date(now).toLocaleDateString("sv-SE", {
          timeZone: "America/New_York",
        })
    )
      throw new ReviewError("Choose today or a later date.");
    return {
      action: "request",
      player,
      value: input.value,
      reason: input.reason,
    };
  }
  for (const g of d.lines) {
    if (g.status !== "open" || !g.marketLine) continue;
    const buttons = gameButtons(d.season, d.stage, g);
    if (id === buttons[0][0].custom_id) {
      if (![g.away, g.home].includes(coach.team))
        throw new ReviewError(
          "Only a coach in this game can schedule kickoff.",
        );
      if (g.kickoff && g.votes.length)
        throw new ReviewError(
          "Tickets are in. Ask the commissioner to reschedule.",
        );
      const value = kickoffInstant(input.value ?? "", input.zone ?? "");
      if (!value)
        throw new ReviewError(
          "Choose a valid, unambiguous local time and zone.",
        );
      return { action: "kickoff", player, game: g.key, value };
    }
    if (
      buttons
        .slice(1)
        .flat()
        .some((b) => b.custom_id === id)
    ) {
      const [market, side] = id.split(":").slice(6);
      if (!Number.isSafeInteger(input.stake) || input.stake! <= 0)
        throw new ReviewError("Use a positive whole number of credits.");
      return {
        action: "pick",
        player,
        game: g.key,
        stake: input.stake,
        market: market as Input["market"],
        side: side as Input["side"],
      };
    }
  }
  throw new ReviewError(
    "That control has expired. Check the current week, kickoff and prices.",
  );
}
