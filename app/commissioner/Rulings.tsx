"use client";
import { useState } from "react";
import { SchoolName } from "@/components/School";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import { supabase } from "@/lib/supabaseClient";
import { decisions, type Decision, type RulingBoard } from "@/lib/rulings";
import type { Input } from "@/lib/ruleGame";
import "./rulings.css";
type Game = RulingBoard["games"][number];
function Editor({
  game: g,
  save,
  busy,
}: {
  game: Game;
  save: (i: Input) => void;
  busy: boolean;
}) {
  const settled = g.status === "settled";
  const prior = g.ruling;
  const replay =
    prior?.kind === "replay" || g.previous.some((r) => r.kind === "replay");
  const options: Decision[] = settled
    ? [prior?.kind || "accept"]
    : g.status === "voided"
      ? [prior!.kind]
      : [
          ...(replay ? ["played" as const] : []),
          "accept",
          "replay",
          "force",
          "forfeit",
          "void",
        ];
  const [kind, choose] = useState<Decision>(options[0]);
  const final = kind === "accept" || kind === "played";
  const award = kind === "force" || kind === "forfeit";
  const effect = settled
    ? "The saved score, picks and payouts stay unchanged."
    : kind === "replay"
      ? "Keep picks locked. Automatic grading stays paused until you confirm the replay final here."
      : final
        ? "Grade locked picks at this score. " +
          (kind === "accept"
            ? "This score overrides EA in Genesis history and gets half weight in future lines."
            : "Use normal model weight for the completed replay.")
        : award
          ? "Record the awarded win, void bets and release stakes. No simulated margin enters the line model."
          : "Cancel bets, release stakes and exclude this game from Genesis performance records.";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const field = (key: string) => String(data.get(key) || "").trim();
        const away = final ? Number(field("away")) : undefined,
          home = final ? Number(field("home")) : undefined;
        if (
          !confirm(
            g.away +
              " at " +
              g.home +
              " · " +
              decisions[kind] +
              "\n" +
              (final
                ? g.away + " " + away + " – " + g.home + " " + home + "\n"
                : award
                  ? field("winner") + " wins\n"
                  : "") +
              effect +
              "\nSave and update the Discord game controls?",
          )
        )
          return;
        save({
          id: g.id,
          kind,
          away,
          home,
          note: field("note"),
          clock: field("clock"),
          quarter: field("quarter"),
          stream: field("stream"),
          winner: field("winner") || undefined,
        });
      }}
    >
      <label>
        Commissioner ruling
        <select
          value={kind}
          onChange={(e) => choose(e.target.value as Decision)}
        >
          {options.map((k) => (
            <option key={k} value={k}>
              {decisions[k]}
            </option>
          ))}
        </select>
      </label>
      {final && (
        <div className="dc-pair">
          {(["away", "home"] as const).map((side) => (
            <label key={side}>
              {g[side]} score
              <input
                type="number"
                min={0}
                max={255}
                name={side}
                required
                readOnly={settled}
                defaultValue={side === "away" ? g.awayScore : g.homeScore}
              />
            </label>
          ))}
        </div>
      )}
      {award && (
        <label>
          Awarded winner
          <select required name="winner" defaultValue={prior?.winner || ""}>
            <option value="">Choose winner</option>
            <option>{g.away}</option>
            <option>{g.home}</option>
          </select>
        </label>
      )}
      <div className="dc-pair">
        <label>
          Quarter
          <select name="quarter" defaultValue={prior?.quarter}>
            <option value="">Unknown</option>
            {["Q1", "Q2", "Q3", "Q4", "OT"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Time left
          <input
            name="clock"
            placeholder="3:12"
            defaultValue={prior?.clock}
            maxLength={5}
          />
        </label>
      </div>
      <label>
        League history note
        <textarea
          required
          name="note"
          maxLength={500}
          rows={3}
          placeholder="What happened and how was the result verified?"
          defaultValue={prior?.kind !== "reported" ? prior?.note : ""}
        />
      </label>
      <label>
        Stream link (optional)
        <input
          type="url"
          name="stream"
          maxLength={500}
          defaultValue={prior?.stream}
          placeholder="https://www.twitch.tv/…"
        />
      </label>
      <p>{effect}</p>
      <button className="dc-save" disabled={busy}>
        {busy ? "Saving…" : settled ? "Save notation only" : "Confirm ruling"}
      </button>
      {!!g.previous.length && (
        <details>
          <summary>Earlier rulings</summary>
          {g.previous.map((r) => (
            <p key={r.at}>
              {new Date(r.at).toLocaleDateString()} · {decisions[r.kind]} ·{" "}
              {r.note}
            </p>
          ))}
        </details>
      )}
    </form>
  );
}
export function Rulings({ refreshInbox }: { refreshInbox: () => unknown }) {
  const { result, error, refresh, replace, busy } =
    useCommissionerFeed<RulingBoard>("/api/genesis/rulings", false);
  const [selected, select] = useState(() =>
    typeof window === "undefined"
      ? ""
      : new URLSearchParams(window.location.search).get("game") || "",
  );
  const [query, search] = useState("");
  const [status, tell] = useState("");
  const [saving, wait] = useState(false);
  async function save(data: Input) {
    if (!result || saving) return;
    wait(true);
    tell("");
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw Error();
      const res = await fetch("/api/genesis/rulings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + session.access_token,
        },
        body: JSON.stringify({ ...data, version: result.version }),
      });
      const body = await res.json();
      if (!res.ok) {
        tell(body.error || "Refresh before retrying.");
        if (res.status === 409) await refresh();
        return;
      }
      if (body.board) replace(body.board);
      else await refresh();
      tell("Ruling saved. " + body.warning);
      select("");
      void refreshInbox();
    } catch {
      tell("Could not confirm the save. Refresh before retrying.");
    } finally {
      wait(false);
    }
  }
  const games = (result?.games || []).filter((g) =>
    [g.away, g.home, g.year, "week " + g.week, g.ruling?.kind]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const selectedGame = games.find((g) => g.id === selected);
  return (
    <section className="dc">
      <div className="dc-head">
        <div>
          <div className="gh-kicker">Commissioner · PvP</div>
          <h2>Disconnects &amp; rulings</h2>
        </div>
        <button
          disabled={saving || busy}
          onClick={() => {
            tell("");
            void refresh();
          }}
        >
          Refresh ↻
        </button>
      </div>
      <p>
        Reports appear first. Choose a game to record a disconnect or resolve a
        replay. EA controls the console result.
      </p>
      <input
        type="search"
        aria-label="Find a matchup"
        placeholder="Team, season or week"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div role="status">
        {error || status || (busy ? "Checking matchups…" : "")}
      </div>
      {result && !games.length && <p>No matching games.</p>}
      {(selectedGame
        ? [selectedGame, ...games.filter((g) => g !== selectedGame)]
        : games
      ).map((g) => (
        <article key={g.id}>
          <div className="dc-head">
            <div className="dc-meta">
              {g.year} · Week {g.week} · {g.picks} picks
            </div>
            <strong>
              {g.ruling ? decisions[g.ruling.kind] : g.status}
              {g.status === "settled"
                ? " · " + g.awayScore + "–" + g.homeScore
                : ""}
            </strong>
          </div>
          <div className="dc-head">
            <div className="dc-teams">
              <SchoolName name={g.away} /> at <SchoolName name={g.home} />
            </div>
            <button
              disabled={saving}
              onClick={() => {
                tell("");
                select(selected === g.id ? "" : g.id);
                requestAnimationFrame(() =>
                  document
                    .querySelector(".dc")
                    ?.scrollIntoView({ block: "start" }),
                );
              }}
            >
              {selected === g.id
                ? "Close"
                : g.status === "voided"
                  ? "View ruling"
                  : g.ruling
                    ? "Review ruling"
                    : "Disconnect / Ruling"}
            </button>
          </div>
          {g.ruling && (
            <p>
              {g.ruling.winner ? g.ruling.winner + " wins · " : ""}
              {g.ruling.note}
            </p>
          )}
          {selected === g.id &&
            (g.status === "voided" ? (
              <p>Stakes released · {new Date(g.ruling!.at).toLocaleString()}</p>
            ) : (
              <Editor
                key={g.ruling?.at || g.status}
                game={g}
                save={save}
                busy={saving}
              />
            ))}
        </article>
      ))}
    </section>
  );
}
