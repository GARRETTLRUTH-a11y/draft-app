import test from "node:test";
import assert from "node:assert/strict";
import { initial } from "../components/hub/sample";
import { ruleGame } from "../lib/ruleGame";
import { tickets, ticketResult } from "../lib/pickLedger";
import { marker } from "../lib/pvpTitles";
import { buildGenesisMatchupComponents } from "../lib/genesisPicks";
import { genesisRoom } from "../lib/genesisRelease";
import { wagerLimit } from "../lib/weeklyWager";
test("Both rulings release all stakes, disable controls and leave other games alone", () => {
  const room = structuredClone(initial);
  const g = room.genesisPicks!.matchups[1];
  const bet = {
    side: "away" as const,
    discordUserId: "user",
    discordUsername: "Coach",
    team: "Baylor",
    pickedAt: new Date().toISOString(),
    wager: 45,
  };
  g.picks = { user: bet };
  g.marketPicks = [
    { ...bet, price: { market: "spread", side: "away", odds: 100, points: 3 } },
  ];
  const base = { id: g.id, note: "Test" };
  assert.equal(
    buildGenesisMatchupComponents(genesisRoom, g)[1].components.length,
    2,
  );
  assert.throws(() => ruleGame(room, { ...base, kind: "force" }));
  assert.throws(() =>
    ruleGame(room, { ...base, kind: "force", winner: "Other" }),
  );
  assert.throws(() =>
    ruleGame(room, { ...base, kind: "sim", winner: g.homeTeam }),
  );
  for (const winner of [g.awayTeam, g.homeTeam, undefined]) {
    const kind = winner ? "force" : "sim";
    const next = ruleGame(room, { ...base, kind, winner });
    const game = next.genesisPicks!.matchups[1];
    assert.equal(game.ruling?.winner, winner);
    assert.equal(game.status, "voided");
    assert.equal(marker(game), kind);
    assert.equal(game.voidReason, winner ? "force_win" : "auto_sim");
    assert.equal(
      next.genesisPicks!.matchups[0],
      room.genesisPicks!.matchups[0],
    );
    assert.equal(buildGenesisMatchupComponents(genesisRoom, game).length, 1);
    assert.equal(wagerLimit(next, "user") - wagerLimit(room, "user"), 90);
    for (const t of tickets(game))
      assert.equal(ticketResult(game, t).result, "void");
    assert.throws(() => ruleGame(next, { ...base, kind, winner }));
  }
});
