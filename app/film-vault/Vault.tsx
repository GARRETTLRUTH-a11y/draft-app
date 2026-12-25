"use client";
import {
  useState,
  useCallback,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import Link from "next/link";
import { browserSession, supabase } from "@/lib/supabaseClient";
import { SchoolName } from "@/components/School";
import {
  stage,
  hours48,
  type nextRound,
  type publicView,
} from "@/lib/filmBallot";
import { filmWeekName } from "@/lib/filmWindow";
type Data = ReturnType<typeof publicView> & {
  teams: string[];
  season: number;
  week: number;
  votingWeek: number;
  afterTitle: boolean;
  draws: { year: number; draw: NonNullable<ReturnType<typeof nextRound>> }[];
};
type Play = Data["clips"][number];
type Info = {
  team: string;
  player: string;
  title: string;
  match: string;
  note: string;
};
type Action = Record<string, unknown>;
const empty: Info = { team: "", player: "", title: "", match: "", note: "" };
async function api(owner: boolean, body?: Action, play?: string) {
  const auth = await browserSession();
  if (!auth) throw Error("Sign in to your Genesis account.");
  const response = await fetch(
    "/api/genesis/film?" +
      (owner ? "manage=1&" : "") +
      (play ? "play=" + encodeURIComponent(play) : ""),
    {
      method: body ? "POST" : "GET",
      cache: "no-store",
      headers: {
        authorization: "Bearer " + auth.access_token,
        "content-type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  );
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Please reload Genesis.");
  return result;
}
function Movie({
  clip,
  owner,
  children,
}: {
  clip: Play;
  owner: boolean;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [url, setUrl] = useState(""),
    [error, setError] = useState(false);
  useEffect(() => {
    const player = ref.current;
    if (!player) return;
    let live = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) {
          player.pause();
          return;
        }
        if (!url) {
          api(owner, undefined, clip.id)
            .then((r) => {
              if (live) setUrl(r.url);
            })
            .catch(() => {
              if (live) setError(true);
            });
        } else if (
          !window.matchMedia("(prefers-reduced-motion: reduce)").matches
        )
          void player.play().catch(() => {});
      },
      { threshold: 0.65 },
    );
    observer.observe(player);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [clip.id, owner, url]);
  return (
    <article className="fv-card">
      <video
        aria-label={clip.title}
        ref={ref}
        muted
        loop
        playsInline
        controls
        preload="metadata"
        src={url || undefined}
        onError={() => {
          if (url) setError(true);
        }}
        onVolumeChange={(e) => {
          if (!e.currentTarget.muted)
            document
              .querySelectorAll<HTMLVideoElement>(".fv-card video")
              .forEach((v) => {
                if (v !== e.currentTarget) v.muted = true;
              });
        }}
      />
      {error && (
        <button
          onClick={() => {
            setUrl("");
            setError(false);
          }}
        >
          Reload Video
        </button>
      )}
      <div>
        <small>
          {clip.season} / {filmWeekName(clip.week)} ·{" "}
          <SchoolName name={clip.team} />
        </small>
        <h3>{clip.title}</h3>
        <p>{[clip.player, clip.match].filter(Boolean).join(" · ")}</p>
        {owner && clip.note && <p>{clip.note}</p>}
        {children}
        {owner && url && (
          <a href={url} target="_blank" rel="noreferrer">
            Open Original Clip ↗
          </a>
        )}
      </div>
    </article>
  );
}
function Upload({
  data,
  week,
  done,
}: {
  data: Data;
  week: number;
  done: (s: string) => void;
}) {
  const [file, setFile] = useState<File>(),
    [info, setInfo] = useState(empty),
    [url, setUrl] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    function accept(e: MessageEvent) {
      if (
        !/^http:\/\/127\.0\.0\.1:\d+$/.test(e.origin) ||
        e.source !== window.opener ||
        !window.opener ||
        e.data?.kind !== "genesis-candidate" ||
        !(e.data.file instanceof File) ||
        e.data.file.size > 9500000
      )
        return;
      const m = e.data.info;
      if (!m || !Object.keys(empty).every((k) => typeof m[k] === "string"))
        return;
      if (
        (Number.isInteger(e.data.week) &&
          e.data.week >= 0 &&
          e.data.week !== week) ||
        (Number.isInteger(e.data.year) && e.data.year !== data.season)
      ) {
        setError(
          "The recording and shortlist dates differ. Check the season and nomination week before sending again.",
        );
        window.opener.postMessage("genesis-check-week", e.origin);
        return;
      }
      setFile(e.data.file);
      setInfo({
        ...m,
        team:
          data.teams.find((t) => t.toLowerCase() === m.team.toLowerCase()) ||
          "",
      });
      window.opener.postMessage("genesis-loaded", e.origin);
    }
    window.addEventListener("message", accept);
    return () => window.removeEventListener("message", accept);
  }, [data.teams, data.season, week]);
  useEffect(() => {
    if (!file) return;
    const u = URL.createObjectURL(file);
    const id = setTimeout(() => setUrl(u), 0);
    return () => {
      clearTimeout(id);
      URL.revokeObjectURL(u);
    };
  }, [file]);
  async function save() {
    if (!file || busy) return;
    setError("");
    setBusy(true);
    try {
      if (!info.team || !info.title.trim())
        throw Error("Choose the team and add a title.");
      const length = ref.current?.duration || 0;
      if (
        !(length > 0 && length <= 90) ||
        !ref.current?.videoWidth ||
        file.size > 9500000
      )
        throw Error(
          "Use a playable H.264 MP4 up to 90 seconds and 9.5 MB. Wait for the video to load.",
        );
      const digest = Array.from(
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
        ),
        (b) => b.toString(16).padStart(2, "0"),
      ).join("");
      const ticket = await api(true, { op: "ticket" });
      const upload = await supabase.storage
        .from("genesis-film-vault")
        .uploadToSignedUrl(
          ticket.path,
          ticket.token,
          new Blob([file], { type: "video/mp4" }),
          { contentType: "video/mp4", upsert: false },
        );
      if (upload.error)
        throw Error("Private upload failed. Keep your recording and retry.");
      const result = await api(true, {
        ...info,
        op: "submit",
        digest,
        season: data.season,
        week,
        id: ticket.id,
      });
      setFile(undefined);
      setInfo(empty);
      setUrl("");
      done(result.message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="fv-panel">
      <h2>Nominate a Play</h2>
      <p>
        Open the Mac companion alongside Film Room to see suggested plays, or
        use a finished MP4. Nothing posts from this step.
      </p>
      <div className="fv-actions">
        <a href="/Genesis-Film-Room.zip" download>
          Download Mac Companion ↓
        </a>
        <label className="fv-file">
          Choose MP4
          <input
            type="file"
            accept="video/mp4"
            onChange={(e) => setFile(e.target.files?.[0])}
          />
        </label>
      </div>
      {file && (
        <>
          <video ref={ref} src={url || undefined} controls playsInline />
          <div className="fv-grid">
            <label>
              Team
              <select
                value={info.team}
                onChange={(e) => setInfo({ ...info, team: e.target.value })}
              >
                <option value="">Select Team</option>
                {data.teams.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            {(["title", "player", "match", "note"] as const).map((k, i) => (
              <label key={k}>
                {
                  [
                    "Play Title",
                    "Player",
                    "Matchup / Clock",
                    "Private Scouting Note",
                  ][i]
                }
                <input
                  value={info[k]}
                  maxLength={[90, 54, 75, 200][i]}
                  onChange={(e) => setInfo({ ...info, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <button className="fv-primary" disabled={busy} onClick={save}>
            {busy ? "Verifying…" : "Save Privately · " + filmWeekName(week)}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export default function Vault({
  manage,
  play,
  ballot,
  view,
}: {
  manage: boolean;
  play: string;
  ballot: string;
  view: string;
}) {
  const tabs = [
    ...(manage ? ["Review"] : []),
    "Ballots",
    "Library",
    "Weekly Winners",
    "Leaderboard",
    "Tournament",
    "Champions",
  ];
  const [tab, setTab] = useState(
      play ? "Library" : tabs.includes(view) ? view : tabs[0],
    ),
    [data, setData] = useState<Data>(),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [week, setWeek] = useState<number>(),
    [selected, choose] = useState<string[]>([]),
    [team, setTeam] = useState(""),
    [search, query] = useState("");
  const refresh = useCallback(async () => {
    try {
      const d: Data = await api(manage);
      setData(d);
      setError("");
      setWeek((w) => {
        const q = new URLSearchParams(location.search).get("week");
        return (
          w ??
          (q && /^\d+$/.test(q) && Number(q) <= d.week
            ? Number(q)
            : Math.max(0, d.votingWeek))
        );
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }, [manage]);
  useEffect(() => {
    const i = setTimeout(refresh, 0);
    const interval = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 60000);
    return () => {
      clearTimeout(i);
      clearInterval(interval);
    };
  }, [refresh]);
  async function act(body: Action, confirm?: string) {
    if (busy || (confirm && !window.confirm(confirm))) return;
    setBusy(true);
    setMessage("");
    try {
      const r = await api(manage, body);
      setMessage(r.message);
      if (body.op === "approve") choose([]);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const year = data?.season,
    ws = week ?? 0;
  const top = (
    <header>
      <small>
        GENESIS DYNASTY &nbsp; / &nbsp; {year ?? "FILM ROOM"}{" "}
        {manage ? " · COMMISSIONER" : ""}
      </small>
      <h1>
        Film <em>Vault</em>
      </h1>
      <p>
        {manage
          ? "Private review · Only approved ballots go to Discord."
          : "The league’s best plays, decided by the coaches."}
      </p>
    </header>
  );
  if (!data)
    return (
      <div className="fv">
        {top}
        {error ? (
          <>
            <p>{error}</p>
            <Link
              href={{
                pathname: "/login",
                query: {
                  redirect:
                    "/film-vault" +
                    (manage
                      ? "?manage=1" +
                        (/^\d+$/.test(
                          new URLSearchParams(location.search).get("week") ??
                            "",
                        )
                          ? "&week=" +
                            Number(
                              new URLSearchParams(location.search).get("week"),
                            )
                          : "")
                      : ""),
                },
              }}
            >
              League Sign-In →
            </Link>
          </>
        ) : (
          <p>Loading Film Vault…</p>
        )}
      </div>
    );
  const wait = !data.afterTitle && ws === data.week && ws >= 0;
  const canReview = wait || (ws >= 0 && ws === data.votingWeek);
  const clip = (id: string) => data.clips.find((c) => c.id === id)!;
  const entries = [...data.ballots]
    .reverse()
    .sort((a, b) => Number(b.id === ballot) - Number(a.id === ballot));
  const weekly = entries.filter((b) => !b.round && b.winner);
  const locked = (id: string) => entries.some((b) => b.ids.includes(id));
  const pending = data.clips.filter(
    (c) => c.season === year && c.week === ws && !locked(c.id),
  );
  const taken = entries.some(
    (b) => b.season === year && (b.round || b.week === ws),
  );
  const results =
    tab === "Champions"
      ? entries.filter((b) => b.round === 2 && b.winner)
      : tab === "Tournament"
        ? entries.filter((b) => b.round)
        : tab === "Weekly Winners"
          ? weekly
          : entries.filter((b) => !b.winner);
  const library = data.clips
    .filter(
      (c) =>
        !c.rejected &&
        (!team || c.team === team) &&
        [c.title, c.player, c.team, c.match, c.season, c.week]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .reverse()
    .sort((a, b) => Number(b.id === play) - Number(a.id === play));
  const leaders = (key: "coach" | "team") => {
    const count = new Map<string, number>();
    for (const b of weekly) {
      const name = clip(b.winner!)[key];
      count.set(name, (count.get(name) ?? 0) + 1);
    }
    return [...count].sort((a, b) => b[1] - a[1]);
  };
  return (
    <div className="fv">
      {top}
      <nav>
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={t === tab}
            onClick={() => {
              setTab(t);
              setMessage("");
            }}
          >
            {t}
          </button>
        ))}
        <button disabled={busy} onClick={refresh}>
          Refresh ↻
        </button>
      </nav>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {manage && data.error && (
        <p role="alert">
          {data.error}{" "}
          <button disabled={busy} onClick={() => act({ op: "retry" })}>
            Retry Approved Deliveries
          </button>
        </p>
      )}
      {(tab === "Review" || tab === "Ballots") && (
        <p className="fv-panel">
          {data.votingWeek < 0
            ? "Voting starts after Week 0."
            : data.afterTitle
              ? "CFP National Championship · Final weekly ballot. Voting lasts 48 hours after publication."
              : "Voting for " +
                filmWeekName(data.votingWeek) +
                " · Collecting plays for " +
                filmWeekName(data.week) +
                "."}
          {tab === "Review" &&
            (wait
              ? " Approval schedules this ballot for the next advance."
              : canReview
                ? " Approval publishes this ballot now."
                : " This week is view-only.")}
        </p>
      )}
      {tab === "Review" ? (
        <>
          <div className="fv-actions">
            <label>
              Nomination Week{" "}
              <select
                value={data.week < 0 ? -1 : ws}
                onChange={(e) => {
                  setWeek(Number(e.target.value));
                  choose([]);
                }}
              >
                {Array.from(
                  { length: Math.max(1, data.week + 1) },
                  (_, i) => data.week - i,
                ).map((n) => (
                  <option key={n} value={n}>
                    {year} · {filmWeekName(n)}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={busy} onClick={() => act({ op: "check" })}>
              Check Storage & Discord
            </button>
            {message.includes("will try to create") && (
              <button disabled={busy} onClick={() => act({ op: "channel" })}>
                Create Empty Voting Channel
              </button>
            )}
          </div>
          {!canReview ? null : !taken ? (
            <Upload
              key={year + "-" + ws}
              data={data}
              week={ws}
              done={(m) => {
                setMessage(m);
                void refresh();
              }}
            />
          ) : (
            <p>Nominees locked. See Ballots or Weekly Winners.</p>
          )}
          <h2>Private Shortlist · {selected.length} / 5</h2>
          {!pending.length && <p>There are no pending clips for this week.</p>}
          <div className="fv-grid">
            {pending.map((c) => (
              <Movie clip={c} owner key={c.id}>
                {canReview && !c.rejected && !taken && (
                  <button
                    disabled={!selected.includes(c.id) && selected.length >= 5}
                    aria-pressed={selected.includes(c.id)}
                    onClick={() =>
                      choose(
                        selected.includes(c.id)
                          ? selected.filter((id) => id !== c.id)
                          : [...selected, c.id],
                      )
                    }
                  >
                    {selected.includes(c.id) ? "✓ Selected" : "Select Nominee"}
                  </button>
                )}
                <button
                  disabled={busy || !canReview || selected.includes(c.id)}
                  onClick={() =>
                    act({ op: c.rejected ? "restore" : "reject", id: c.id })
                  }
                >
                  {c.rejected ? "Restore" : "Pass"}
                </button>
              </Movie>
            ))}
          </div>
          {canReview && !taken && (
            <section className="fv-panel">
              <h2>Approve Ballot · {filmWeekName(ws)}</h2>
              <p>
                Select 2–5 clips. Approval locks the list and authorizes the bot
                to publish the ballot and announce its winner. Ties come back to
                you.
              </p>
              <ol>
                {selected.map((id) => (
                  <li key={id}>
                    {clip(id)?.team} · {clip(id)?.title}
                  </li>
                ))}
              </ol>
              <button
                className="fv-primary"
                disabled={busy || selected.length < 2}
                onClick={() =>
                  act(
                    {
                      op: "approve",
                      ids: selected,
                      week: ws,
                      season: year,
                      wait,
                      confirm: true,
                    },
                    "Approve these " +
                      selected.length +
                      " nominees for " +
                      filmWeekName(ws) +
                      "? Genesis will publish in #play-of-the-week " +
                      (wait ? "after the advance" : "now") +
                      " and announce the winner in #gameday-chat.",
                  )
                }
              >
                {wait
                  ? "Approve for Next Advance"
                  : "Approve & Publish to Discord"}
              </button>
            </section>
          )}
        </>
      ) : tab === "Library" ? (
        <>
          <div className="fv-actions">
            <select
              aria-label="Team"
              value={team}
              onChange={(e) => setTeam(e.target.value)}
            >
              <option value="">All Teams</option>
              {[...new Set(data.clips.map((c) => c.team))].sort().map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <input
              value={search}
              onChange={(e) => query(e.target.value)}
              placeholder="Find a player, play or year"
            />
          </div>
          <div className="fv-grid">
            {library.map((c) => (
              <Movie key={c.id} clip={c} owner={manage} />
            ))}
          </div>
          {!library.length && <p>No matching plays yet.</p>}
        </>
      ) : tab === "Leaderboard" ? (
        <div className="fv-grid">
          {(["coach", "team"] as const).map((k) => (
            <section key={k} className="fv-panel">
              <h2>{k === "coach" ? "Coaches" : "Teams"}</h2>
              {leaders(k).map(([name, n], i) => (
                <p key={name}>
                  #{i + 1} · {name} · {n} {n === 1 ? "win" : "wins"}
                </p>
              ))}
              {!weekly.length && <p>Weekly titles will appear here.</p>}
            </section>
          ))}
        </div>
      ) : (
        <>
          {tab === "Ballots" && (
            <p>
              One vote per active coach in each matchup. Vote here or in
              Discord. You can change your choice until closing. Results stay
              hidden until a winner is selected.
            </p>
          )}
          {tab === "Tournament" && (
            <section className="fv-panel">
              <h2>Play of the Year</h2>
              <p>
                Weekly champions qualify automatically. Winners advance head to
                head. Earlier weekly winners receive byes when needed.
              </p>
              {manage &&
                data.draws.map(({ draw, year: y }) => (
                  <div key={y}>
                    <h3>
                      {y} ·{" "}
                      {
                        stage({ round: draw.round, week: -1, pair: 1 }).split(
                          " · ",
                        )[0]
                      }
                    </h3>
                    {draw.pairs.map((pair) => (
                      <p key={pair[0]}>
                        {pair
                          .map((id) => clip(id).team + " — " + clip(id).title)
                          .join(" vs. ")}
                      </p>
                    ))}
                    {draw.byes.map((id) => (
                      <p key={id}>
                        Bye · {clip(id).team} — {clip(id).title}
                      </p>
                    ))}
                    <button
                      className="fv-primary"
                      disabled={
                        busy ||
                        entries.some(
                          (b) => b.season === y && !b.round && !b.winner,
                        )
                      }
                      onClick={() =>
                        act(
                          {
                            op: "bracket",
                            year: y,
                            approval: JSON.stringify(draw),
                            confirm: true,
                          },
                          "Approve this round for Discord? The weekly field for " +
                            y +
                            " will lock. Only launch after the last weekly winner.",
                        )
                      }
                    >
                      Approve Round & Publish
                    </button>
                  </div>
                ))}
            </section>
          )}
          {!results.length && (
            <section className="fv-panel">
              <h2>{tab === "Ballots" ? "No Open Ballots" : tab}</h2>
              <p>
                {tab === "Ballots"
                  ? "Watch for the next ballot in #play-of-the-week. Voting lasts 48 hours."
                  : "The first results will appear here."}
              </p>
            </section>
          )}
          {results.map((b) => (
            <section key={b.id}>
              <small>
                {b.season} / {b.status}
                {b.opened && !b.winner
                  ? " · " + new Date(b.opened + hours48).toLocaleString()
                  : ""}
                {b.tieBreak ? " · Commissioner Tiebreak" : ""}
              </small>
              <h2>{stage(b)}</h2>
              {b.totals && (
                <p>
                  {b.totals
                    .map((t) => clip(t.id).team + " · " + t.n)
                    .join(" / ")}
                </p>
              )}
              <div className="fv-grid">
                {(b.winner ? [b.winner] : b.ids).map((id, i) => (
                  <Movie key={id} clip={clip(id)} owner={manage}>
                    {b.status === "Open" && (
                      <button
                        disabled={busy || !clip(id).eligible}
                        aria-pressed={b.mine === id}
                        onClick={() => act({ op: "vote", ballot: b.id, id })}
                      >
                        {b.mine === id
                          ? "✓ Your Vote"
                          : !data.voter
                            ? "Active Coaches Only"
                            : !clip(id).eligible
                              ? "Own Team"
                              : "Vote " + String.fromCharCode(i + 65)}
                      </button>
                    )}
                    {manage &&
                      b.status === "Closed" &&
                      b.totals &&
                      b.totals[0].n === b.totals[1].n &&
                      b.totals.find((t) => t.id === id)?.n ===
                        b.totals[0].n && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            act(
                              { op: "tie", ballot: b.id, id },
                              "Choose " +
                                clip(id).title +
                                " as the winner and announce it?",
                            )
                          }
                        >
                          Break Tie & Announce
                        </button>
                      )}
                    {b.winner && (
                      <strong>
                        🏆 {clip(id).coach} · {clip(id).team}
                      </strong>
                    )}
                  </Movie>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
