import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import type {
  GenesisPickMatchup,
  GenesisPick,
  GenesisPickSide,
} from "@/lib/season";
import type { Live } from "./Sections";

function label(m: GenesisPickMatchup, side: GenesisPickSide) {
  const points = side === "away" ? m.awayLine : -m.awayLine;
  return (
    (side === "away" ? m.awayTeam : m.homeTeam) +
    " " +
    (points === 0 ? "PK" : (points > 0 ? "+" : "") + points)
  );
}

export function WagerEditor({
  match: m,
  viewer,
  live,
  available,
}: {
  match: GenesisPickMatchup;
  viewer: string;
  live: Live;
  available: number;
}) {
  const limit = Math.floor(available);
  const [draft, setDraft] = useState<{
    side: GenesisPickSide | null;
    amount: string;
    line: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (m.picks[viewer]) return null;
  const changed = draft && draft.line !== m.awayLine;
  function open() {
    setDraft({
      side: null,
      amount: String(Math.min(25, limit)),
      line: m.awayLine,
    });
    setError("");
  }
  if (!draft)
    return (
      <button
        type="button"
        className="pl-go wager-open"
        onClick={open}
        disabled={limit < 1}
      >
        {limit < 1 ? "No available balance" : "Make a pick"}
      </button>
    );
  const amount = Number(draft.amount);
  const invalid =
    busy ||
    changed ||
    !draft.side ||
    !Number.isSafeInteger(amount) ||
    amount < 1 ||
    amount > limit;
  async function confirm() {
    if (invalid || !draft || !draft.side) return;
    setBusy(true);
    setError("");
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setError("Sign in to make a pick.");
        return;
      }
      const response = await fetch("/api/genesis/picks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + session.access_token,
        },
        body: JSON.stringify({
          matchupId: m.id,
          viewer,
          side: draft.side,
          wager: amount,
          awayLine: draft.line,
          revision: null,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result?.pick) {
        setError(result?.error || "Check My picks before retrying.");
        return;
      }
      const pick: GenesisPick = result.pick;
      live.saved?.(m.id, pick, result.synced);
      setDraft(null);
    } catch {
      setError("Couldn’t confirm the save. Check My picks before retrying.");
    } finally {
      setBusy(false);
      window.dispatchEvent(new Event("genesis:refresh"));
    }
  }
  return (
    <form
      className="wager-form"
      onSubmit={(e) => {
        e.preventDefault();
        void confirm();
      }}
    >
      <div className="wager-sides" role="group" aria-label="Choose your pick">
        {(["away", "home"] as const).map((side) => (
          <button
            type="button"
            key={side}
            disabled={busy}
            aria-pressed={draft.side === side}
            onClick={() => {
              setDraft({ ...draft, side });
              setError("");
            }}
          >
            {label(m, side)}
          </button>
        ))}
      </div>
      <label>
        Wager · up to ${limit}
        <input
          className="gh-input"
          type="number"
          inputMode="numeric"
          min="1"
          max={limit}
          step="1"
          required
          value={draft.amount}
          disabled={busy}
          onChange={(e) => {
            setDraft({ ...draft, amount: e.target.value });
            setError("");
          }}
        />
      </label>
      {changed ? (
        <p role="alert">
          The line changed.{" "}
          <button type="button" onClick={open}>
            Review latest
          </button>
        </p>
      ) : (
        <>
          <p>
            {draft.side ? label(m, draft.side) : "Choose a team"} ·{" "}
            {amount > 0 && Number.isSafeInteger(amount) && amount <= limit
              ? `$${amount} in play money`
              : `Enter $1 to $${limit}`}
            . Your pick and wager will appear in Discord. Neither can be changed
            after confirmation.
          </p>
          {error && <p role="alert">{error}</p>}
        </>
      )}
      <div className="wager-actions">
        <button type="button" disabled={busy} onClick={() => setDraft(null)}>
          Cancel
        </button>
        <button type="submit" disabled={!!invalid} className="pl-go">
          {busy ? "Saving…" : "Lock in pick"}
        </button>
      </div>
    </form>
  );
}
