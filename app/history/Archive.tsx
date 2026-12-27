"use client";
import { useState, useRef, useEffect } from "react";

import Link from "next/link";
import Image from "next/image";
import { supabase } from "@/lib/supabaseClient";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import { SchoolName, Score } from "@/components/School";
import type { LeagueHistory } from "@/lib/leagueHistory";
import type { MemberWeek } from "@/lib/memberWeek";
import {
  archiveKinds,
  sections,
  paths,
  limits,
  type Story,
  type DeskView,
  type DeskAction,
  type Fields,
  type Kind,
  type Proposal,
} from "@/lib/historyDesk";
import { hallQuote, hallNames } from "@/lib/hallChampions";
import "./archive.css";

const date = (v: string) =>
  new Date(v).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/New_York",
  });
const blank = { title: "", year: "", body: "" };
const values = ({ title, body, year, school, leftOn }: Fields) => ({
  title,
  body,
  year,
  school,
  leftOn,
});
function useDesk() {
  const feed = useCommissionerFeed<DeskView>("/api/genesis/archive");
  const [notice, show] = useState(""),
    [problem, warn] = useState(""),
    [saving, wait] = useState(false);
  const savingNow = useRef(false);
  async function save(action: DeskAction, success: string) {
    if (savingNow.current || !feed.result) return false;
    savingNow.current = true;
    wait(true);
    warn("");
    show("");
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw Error("Sign in to continue.");
      const r = await fetch("/api/genesis/archive", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + session.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...action, version: feed.result.version }),
        signal: AbortSignal.timeout(30000),
      });
      const response = await r.json();
      if (!r.ok) throw Error(response.error || "Refresh before retrying.");
      feed.replace(response);
      show(success);
      return true;
    } catch (e) {
      warn(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "Unable to confirm the save. Refresh before retrying.",
      );
      return false;
    } finally {
      wait(false);
      savingNow.current = false;
    }
  }
  return { ...feed, save, saving, notice, problem };
}
type DeskHook = ReturnType<typeof useDesk>;
export function useInbox() {
  const desk = useDesk();
  const { refresh, saving } = desk;
  useEffect(() => {
    if (saving) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 60000);
    return () => clearInterval(timer);
  }, [refresh, saving]);
  return desk;
}
function Feedback({ desk }: { desk: DeskHook }) {
  return (
    <div className="ar-feedback">
      <div role={desk.problem || desk.error ? "alert" : "status"}>
        {desk.problem ||
          desk.error ||
          desk.notice ||
          (desk.saving ? "Saving…" : desk.busy ? "Refreshing…" : "")}
      </div>
      <button
        disabled={desk.busy || desk.saving}
        onClick={() => void desk.refresh()}
      >
        Refresh ↻
      </button>
    </div>
  );
}
function Body({ text }: { text: string }) {
  return (
    <div className="ar-body">
      <Inline text={text} />
    </div>
  );
}
function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*|https?:\/\/[^\s<>*]+)/g).map((v, i) =>
        v.startsWith("**") ? (
          <strong key={i}>{v.slice(2, -2)}</strong>
        ) : v.startsWith("https://") || v.startsWith("http://") ? (
          <a key={i} href={v} target="_blank" rel="noreferrer">
            {v}
          </a>
        ) : (
          v
        ),
      )}
    </>
  );
}

const hallMentions = new RegExp("(" + hallNames.join("|") + ")", "g");
function HallText({ text }: { text: string }) {
  return (
    <div className="hall-copy">
      {text.split("\n").map((raw, i) => {
        const line = raw.trim().replace(/\*\*/g, "");
        if (!line) return null;
        if (
          /^(Former Champions|Teams with Championships|NCAA 2[67]):?$/i.test(
            line,
          )
        )
          return (
            <h3 data-verbatim="" key={i}>
              {line}
            </h3>
          );
        if (/^>|^\*/.test(line))
          return (
            <blockquote key={i}>
              {line.replace(/^>+\s*/, "").replace(/^\*|\*$/g, "")}
            </blockquote>
          );
        return (
          <div
            className={/^(?:@|CPU)/.test(line) ? "hall-name" : "hall-result"}
            key={i}
          >
            {line.split(hallMentions).map((part, j) =>
              j % 2 ? (
                <span className="hall-mention" key={j}>
                  {part}
                </span>
              ) : (
                part
              ),
            )}
          </div>
        );
      })}
    </div>
  );
}

function CoachStory({ item, view }: { item: Story; view: DeskView }) {
  const parts = item.body.split(
    /^(Cause of Death|Manner of Death|Last Words):[ \t]*/gim,
  );
  const video = item.media?.find((path) => !path.endsWith(".jpg"));
  const photos = item.media?.filter((path) => path.endsWith(".jpg")) ?? [];
  const url = video && view.uploads?.[video];
  const film = item.film
    ? view.films?.[item.film]
    : url
      ? { url, poster: undefined }
      : undefined;
  // A background refresh can rotate the signed URL during playback.
  const [playing, setPlaying] = useState("");
  const [failed, setFailed] = useState("");
  return (
    <div className={item.film || video ? "ar-film-layout" : undefined}>
      <div>
        {parts[0].trim() && <Body text={parts[0].trim()} />}
        {parts.length > 1 && (
          <dl className="ar-epitaph">
            {parts.map(
              (label, i) =>
                i % 2 === 1 && (
                  <div key={i}>
                    <dt className="ar-eyebrow">{label}</dt>
                    <dd>
                      <Body text={parts[i + 1].trim()} />
                    </dd>
                  </div>
                ),
            )}
          </dl>
        )}
      </div>
      {(item.film || video) && (
        <figure className="ar-film" id={"film-" + item.id}>
          <figcaption className="ar-eyebrow">
            {item.film
              ? "Remembering " + item.title + "’s High School Career"
              : item.title + " · Video"}
          </figcaption>
          {film && failed !== film.url ? (
            <video
              aria-label={
                item.title + (item.film ? "’s high school video" : " video")
              }
              controls
              playsInline
              preload="metadata"
              poster={film.poster}
              src={playing || film.url}
              onPlay={() => setPlaying(playing || film.url)}
              onEnded={() => setPlaying("")}
              onError={() => {
                setFailed(playing || film.url);
                setPlaying("");
              }}
            />
          ) : (
            <p>
              {url
                ? "This browser couldn’t play the clip. Open the original below."
                : "Refresh the archive to reload this video."}
            </p>
          )}
          {url && (
            <a href={url} target="_blank" rel="noreferrer">
              Open Original Video ↗
            </a>
          )}
        </figure>
      )}
      {photos.length > 0 && (
        <div className="ar-coach-photos">
          {photos.map((path, i) => {
            const src = view.uploads?.[path];
            return src ? (
              <a key={path} href={src} target="_blank" rel="noreferrer">
                <Image
                  unoptimized
                  src={src}
                  alt={item.title + " · photo " + (i + 1)}
                  width={720}
                  height={540}
                />
              </a>
            ) : (
              <p key={path}>Refresh to load this photo.</p>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Original posts span two editions with overlapping in-game years.
const archived: Record<string, number> = {
  "1455951390491803700": 2604,
  "1455989531038978305": 2604,
  "1472758866436686087": 2605,
  "1472758879237705790": 2605,
  "1491840553053192192": 2606,
  "1509985776094674955": 2607,
  "1527018227434000529": 2608,
  "1546914791438684220": 2701,
  "1560710837386354821": 2702,
};
// Hall of Fame results for CFB 26 and the recorded CFB 27 final.
const finals: Record<number, string> = {
  2601: "Texas A&M (CPU) 41, Clemson (CPU) 14",
  2602: "TeddysDad 48, KarlHungus 0",
  2603: "TeddysDad 42, KarlHungus 28",
  2703: "Baylor (Dee) 59, Boston College (Teddy) 22",
};
function keyFor(s: Story) {
  const key = archived[s.id.replace(/^discord-/, "")];
  if (key) return key;
  const label = s.title + " " + s.year;
  const edition = Number(label.match(/\bCFB\s*(26|27)\b/i)?.[1] || 27);
  const n = Number(label.match(/\bseason\s*#?(\d{1,2})\b/i)?.[1]);
  const year = Number(s.year.match(/\b20\d\d\b/)?.[0]);
  const number = n || year - (1998 + edition);
  if (number >= 1 && number <= (edition === 26 ? 8 : 99))
    return edition * 100 + number;
}
function seasonArchive(stories: Story[], year: number) {
  const current = Math.max(2029, year || 2029);
  const groups = new Map<number, Story[]>();
  for (let k = 2601; k <= 2608; k++) groups.set(k, []);
  for (let k = 2701; k <= 2700 + Math.min(99, current - 2025); k++)
    groups.set(k, []);
  const other: Story[] = [];
  for (const s of stories) {
    const k = keyFor(s);
    if (!k) {
      other.push(s);
      continue;
    }
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(s);
  }
  return [
    ...Array.from(groups.keys())
      .sort((a, b) => a - b)
      .map((k) => {
        const edition = Math.floor(k / 100),
          n = k % 100;
        const year = 1998 + edition + n;
        return {
          title: "CFB " + edition + " Genesis Dynasty - Season " + n,
          year: String(year),
          items: groups.get(k)!,
          final: finals[k] || "",
          active: edition === 27 && year === current,
        };
      }),
    ...other.map((s) => ({
      title: s.title,
      year: s.year,
      items: [s],
      final: "",
      active: false,
    })),
  ];
}

function recap(item: Story) {
  const lines = item.body
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  let title = item.title;
  if (
    item.source &&
    item.photos?.length &&
    item.body === "See the attached record." &&
    /^IMG[_-]?\d+\.\w+$/i.test(title)
  ) {
    return {
      title: item.photos.length === 1 ? "Season snapshot" : "Season snapshots",
      lines: [],
    };
  }
  const first = lines[0] || "";
  if (
    first &&
    first
      .replace(/[*_#~\x60]/g, "")
      .trim()
      .slice(0, 130) === title
  ) {
    if (first.length > 110 && item.source) {
      title = /^The 4th season of the Genesis Dynasty/i.test(first)
        ? "Genesis Dynasty · Season 4"
        : "League notes";
    } else lines.shift();
  }
  title = title
    .replace(
      /^(\d+)(?:st|nd|rd|th) season of the Genesis( 27)? Dynasty(?: recap)?$/i,
      (_, n, edition) => "Genesis" + (edition || "") + " Dynasty · Season " + n,
    )
    .replace(
      /^8th\s*\(and final\) season of the cfb26 dynasty$/i,
      "CFB 26 Dynasty · Season 8 (Final)",
    )
    .replace(/^Season overview:$/i, "Season overview");
  return { title, lines };
}

const recapLabels: Record<string, string> = {
  acc: "ACC",
  sec: "SEC",
  big10: "Big Ten",
  big12: "Big 12",
  "pac 12": "Pac-12",
  reviving: "Receiving",
  "hesiman winner": "Heisman winner",
  "heisman winner": "Heisman winner",
  "winning user": "Winning coach",
  "losing user": "Losing coach",
  ints: "Interceptions",
  "tackles(by a user player)": "Tackles (user team)",
};

function SeasonText({ item }: { item: Story }) {
  const { lines } = recap(item);
  if (!lines.length) return null;
  const names = [...(item.coachLabels || [])]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const pattern = names.length
    ? new RegExp(
        "(" +
          names
            .map((name) => name.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&"))
            .join("|") +
          ")",
        "g",
      )
    : null;
  function copy(value: string) {
    return (pattern ? value.split(pattern) : [value]).map((part, i) =>
      i % 2 ? (
        <span key={i} className="hall-mention">
          {part}
        </span>
      ) : (
        <Inline key={i} text={part} />
      ),
    );
  }
  return (
    <div className="season-copy" data-verbatim="">
      {lines.map((raw, i) => {
        const line = raw.replace(/^Key stat (\d)/i, "Key stat: $1");
        if (/^Champions?:$/i.test(line) && lines[i + 1]) return null;
        if (
          /^Champions?:\s*.+/i.test(line) ||
          /^Champions?:$/i.test(lines[i - 1] || "")
        ) {
          return (
            <div key={i} className="season-winner">
              <small>National champion</small>
              <strong>{copy(line.replace(/^Champions?:\s*/i, ""))}</strong>
            </div>
          );
        }
        if (
          /^(Conference champs|Stat leaders|Season recap|Playoff summary|CFP summary):$/i.test(
            line,
          ) ||
          /^#{1,3} /.test(line)
        ) {
          return (
            <h3 key={i} data-verbatim="">
              {copy(
                line
                  .replace(/^#{1,3} /, "")
                  .replace(/:$/, "")
                  .replace(/^Conference champs$/i, "Conference champions"),
              )}
            </h3>
          );
        }
        const pair = line.match(/^(?:- )?([^:]{2,44}):\s+(.+)$/);
        if (
          pair &&
          /^(?:(?:acc|sec|big ?1[02]|pac[ -]?12(?: .*)?|american|mountain west)(?: champs)?|(?:passing|rushing|receiving|reviving)(?: yards & TDs)?|sacks|ints|interceptions|tackles(?:\(by a user player\))?|heisman winner|hesiman winner|key stat|national championship MVP|(?:winning|losing) user)$/i.test(
            pair[1],
          )
        ) {
          const label = pair[1].replace(/ champs$/i, "");
          return (
            <div key={i}>
              {/ champs$/i.test(pair[1]) &&
                !/ champs:/i.test(lines[i - 1] || "") && (
                  <h3 data-verbatim="">Conference champions</h3>
                )}
              <div className="season-stat">
                <strong>
                  {Object.prototype.hasOwnProperty.call(
                    recapLabels,
                    label.toLowerCase(),
                  )
                    ? recapLabels[label.toLowerCase()]
                    : label}
                </strong>
                <span>{copy(pair[2])}</span>
              </div>
            </div>
          );
        }
        return <p key={i}>{copy(raw)}</p>;
      })}
    </div>
  );
}

function Content({ item, view }: { item: Story; view: DeskView }) {
  const files =
    view.files?.[item.film || item.source?.split("/").at(-1) || ""] || [];
  return (
    <>
      {item.kind === "graveyard" && (item.school || item.leftOn) && (
        <div className="ar-departure">
          {item.school
            ?.split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .map((name, i) =>
              name.toLowerCase() === "various teams" ? (
                <span key={i}>{name}</span>
              ) : (
                <SchoolName name={name} size={32} key={i} />
              ),
            )}
          {item.leftOn && (
            <time dateTime={item.leftOn}>
              Left {date(item.leftOn + "T12:00:00Z")}
            </time>
          )}
        </div>
      )}
      {item.kind === "graveyard" ? (
        <CoachStory item={item} view={view} />
      ) : item.kind === "hall" &&
        item.source &&
        (item.title === hallQuote || item.title === "Championship History") ? (
        <HallText text={item.body} />
      ) : item.kind === "season" ? (
        <SeasonText item={item} />
      ) : (
        <Body text={item.body} />
      )}
      {item.photos?.map((id, i) =>
        view.images[id] ? (
          <a
            className="ar-photo"
            key={id}
            href={view.originals?.[id] || view.images[id]}
            target="_blank"
            rel="noreferrer"
          >
            <Image
              unoptimized
              width={900}
              height={620}
              src={view.images[id]}
              alt={item.title + " · image " + (i + 1)}
            />
            {view.originals?.[id]
              ? "Open full-resolution image ↗"
              : "Open full image ↗"}
          </a>
        ) : (
          <p key={id}>Refresh to load the saved graphic.</p>
        ),
      )}
      {files.map((f, i) => (
        <p key={f.url}>
          <a href={f.url} download rel="noreferrer">
            {item.film ? "Download Original Video" : "Download attachment"}{" "}
            {files.length > 1 ? i + 1 : ""} ({f.ext.toUpperCase()}) ↓
          </a>
        </p>
      ))}
      {item.source && item.kind === "graveyard" && (
        <details className="ar-source">
          <summary>Source</summary>
          <a href={item.source} target="_blank" rel="noreferrer">
            Original Discord post ↗
          </a>
        </details>
      )}
      {item.kind === "graveyard" && (item.missing || 0) > files.length && (
        <p>See the original Discord post for the remaining attachment.</p>
      )}
    </>
  );
}
function Inputs({
  fields,
  set,
  kind,
}: {
  fields: Fields;
  set: (f: Fields) => void;
  kind: Kind;
}) {
  const season = kind === "season";
  const grave = kind === "graveyard";
  return (
    <div className="ar-fields">
      <label>
        Season or edition
        <input
          placeholder="CFB 27 · 2029"
          maxLength={limits.year}
          value={fields.year}
          onChange={(e) => set({ ...fields, year: e.target.value })}
        />
      </label>
      <label>
        {season
          ? "Headline"
          : grave
            ? "Coach name or handle"
            : "Inductee or honor"}
        <input
          required
          maxLength={limits.title}
          placeholder={
            season
              ? "CFB 27 Genesis Dynasty - Season 4"
              : grave
                ? "Coach name"
                : "Name · School"
          }
          value={fields.title}
          onChange={(e) => set({ ...fields, title: e.target.value })}
        />
      </label>
      {grave && (
        <div className="ar-departure-fields">
          <label>
            School or schools
            <input
              value={fields.school || ""}
              maxLength={500}
              placeholder="Separate schools with commas"
              onChange={(e) => set({ ...fields, school: e.target.value })}
            />
          </label>
          <label>
            Date left (optional)
            <input
              type="date"
              value={fields.leftOn || ""}
              onChange={(e) => set({ ...fields, leftOn: e.target.value })}
            />
          </label>
        </div>
      )}
      <label>
        {season
          ? "Season summary"
          : grave
            ? "Departure notes"
            : "Career and accomplishments"}
        <textarea
          required
          rows={7}
          maxLength={limits.body}
          value={fields.body}
          placeholder={
            season
              ? "Champions, big games and the moments to remember"
              : grave
                ? "When did they leave? Include the week, record or other confirmed details."
                : "Records, accolades and memorable performances"
          }
          onChange={(e) => set({ ...fields, body: e.target.value })}
        />
      </label>
    </div>
  );
}
function Board({
  history,
  error,
}: {
  history: LeagueHistory | null;
  error: string;
}) {
  const { result } = useCommissionerFeed<{ week: MemberWeek | null }>(
    "/api/genesis/home?weekly=1",
  );
  const [year, pick] = useState(""),
    [query, search] = useState(""),
    [limit, more] = useState(12),
    [pvp, filter] = useState(false);
  const years = [
    ...new Set([
      ...(history?.games || []).map((g) => g.year),
      ...(history ? [history.season] : []),
    ]),
  ].sort((a, b) => b - a);
  const q = query.trim().toLowerCase();
  const games = (history?.games || [])
    .filter(
      (g) =>
        (!year || String(g.year) === year) &&
        (!pvp || g.pvp) &&
        [g.a.team, g.b.team, g.a.coach, g.b.coach, g.stage]
          .join(" ")
          .toLowerCase()
          .includes(q),
    )
    .reverse();
  const week = result?.week;
  const upcoming =
    week?.games.filter(
      (g) =>
        !g.final &&
        (!year || String(week.year) === year) &&
        !pvp &&
        (g.away + " " + g.home).toLowerCase().includes(q),
    ) || [];
  return (
    <div className="ar-panel">
      <div className="ar-row">
        <h2>Game archive</h2>
        <Link href="/gameday">Game day →</Link>
      </div>
      <div className="ar-controls">
        <select
          aria-label="Game season"
          value={year}
          onChange={(e) => {
            pick(e.target.value);
            more(12);
          }}
        >
          <option value="">All seasons</option>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
        <input
          aria-label="Find a game"
          type="search"
          placeholder="Team, coach or week"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            more(12);
          }}
        />
        <button
          aria-pressed={pvp}
          onClick={() => {
            filter(!pvp);
            more(12);
          }}
        >
          PvP finals
        </button>
      </div>
      {upcoming.length > 0 && (
        <details>
          <summary>This week · {upcoming.length} awaiting results</summary>
          {upcoming.map((g) => (
            <div className="ar-game" key={g.away + g.home}>
              {g.away} at {g.home}
            </div>
          ))}
        </details>
      )}
      {!history ? (
        <p>{error || "Checking season results…"}</p>
      ) : (
        <>
          {history.rulings
            ?.filter((r) => !year || String(r.year) === year)
            .filter((r) =>
              [r.away, r.home, r.note, r.decision]
                .join(" ")
                .toLowerCase()
                .includes(query.trim().toLowerCase()),
            )
            .map((r) => (
              <article className="ar-panel" key={r.at + r.away}>
                <div className="ar-eyebrow">
                  * Commissioner ruling · {r.year} · Week {r.week}
                </div>
                <h3>
                  {r.away} at {r.home} · {r.decision}
                </h3>
                <strong>Genesis · {r.result}</strong>
                <p>EA · {r.ea}</p>
                <p>
                  {[r.quarter, r.clock, r.note].filter(Boolean).join(" · ")}
                </p>
                {r.stream && (
                  <a href={r.stream} target="_blank" rel="noreferrer">
                    View stream ↗
                  </a>
                )}
              </article>
            ))}
          <p>
            {games.length} recorded finals
            {!history.fresh || history.missing.length
              ? " · Some results may be missing"
              : ""}
          </p>
          {games.slice(0, limit).map((g, i) => (
            <div className="ar-game" key={i}>
              <small>
                {g.year} · {g.stage} · {g.pvp ? "PvP" : "CPU"}
                {g.ruling ? " * " + g.ruling : ""}
              </small>
              {[g.a, g.b].map((t) => (
                <div className="ar-row" key={t.team}>
                  <SchoolName name={t.team} player={t.human} size={22} />
                  {t.coach && <small>{t.coach}</small>}
                  <Score value={t.score} player={t.human} />
                </div>
              ))}
            </div>
          ))}
          {limit < games.length && (
            <button onClick={() => more(limit + 24)}>Show more games ↓</button>
          )}
        </>
      )}
    </div>
  );
}
type Draft = Fields & { target?: string; base?: string };
export function ArchivePage({
  kind,
  history,
  historyError,
}: {
  kind: Kind;
  history: LeagueHistory | null;
  historyError: string;
}) {
  const desk = useDesk(),
    view = desk.result;
  const [q, search] = useState(""),
    [draft, set] = useState<Draft>(),
    [old, sort] = useState(kind !== "graveyard");
  const form = useRef<HTMLDivElement>(null);
  const season = kind === "season";
  const grave = kind === "graveyard";
  const sortDate = (s: Story) => s.leftOn || s.created;
  const stories = (view?.stories || [])
    .filter((s) => s.kind === kind)
    .sort((a, b) => (old ? 1 : -1) * sortDate(a).localeCompare(sortDate(b)));
  const matches = (s: Story) =>
    [
      s.year,
      s.title,
      season ? recap(s).title : "",
      s.handle,
      s.school,
      s.leftOn,
      s.body,
      s.author,
      date(s.created),
    ]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase());
  const list = stories.filter(matches);
  const archive =
    season && view
      ? seasonArchive(
          [...stories].sort((a, b) => a.created.localeCompare(b.created)),
          history?.season ?? 2029,
        )
      : [];
  const visibleSeasons = archive.filter(
    (g) =>
      [
        g.title,
        g.title.replace(" Genesis Dynasty", ""),
        g.year,
        g.final,
        g.items[0] && date(g.items[0].created),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()) || g.items.some(matches),
  );
  if (!old) visibleSeasons.reverse();
  const editor = !grave && (view?.owner || view?.manages === kind);
  const pending =
    view?.queue.filter((r) => r.kind === kind && r.status === "pending") || [];
  function actions(s: Story) {
    if (!view) return null;
    return (
      <div className="ar-row">
        <button onClick={() => start(s, s)}>
          {editor ? "Edit entry" : "Suggest an update"}
        </button>
        {view.owner && (
          <button
            disabled={desk.saving}
            onClick={() => {
              if (
                confirm(
                  "Remove this entry from member view? Its history will be retained.",
                )
              )
                void desk.save(
                  { action: "archive", id: s.id },
                  "Removed from member view.",
                );
            }}
          >
            Unpublish
          </button>
        )}
      </div>
    );
  }
  const mine =
    view?.queue.filter(
      (r) =>
        r.kind === kind &&
        !r.source &&
        !view.owner &&
        (!editor || r.status !== "pending"),
    ) || [];
  function start(s?: Story, target?: Story, preset = blank) {
    set(
      s
        ? { ...values(s), target: target?.id, base: target?.published }
        : preset,
    );
    requestAnimationFrame(() =>
      form.current?.scrollIntoView({ block: "start" }),
    );
  }
  return (
    <div className={"ar " + kind}>
      <section className="hb-hero">
        <div className="gh-kicker">Genesis Dynasty · League history</div>
        {!season && !grave && (
          <a className="gh-btn" href="/film-vault?view=Champions">
            Play of the Year Champions →
          </a>
        )}
        <h1>
          {season ? "Season " : grave ? "Coach " : "CFB "}
          <em>{season ? "Summary" : grave ? "Graveyard" : "Hall of Fame"}</em>
        </h1>
        {!grave && (
          <div className="ar-manager" data-verbatim="">
            Managed by{" "}
            <strong>{season ? "Teddy (@TeddysDad)" : "@Jimmy"}</strong>
          </div>
        )}
        <div className="ar-row">
          <span>
            {season
              ? archive.length + " seasons"
              : stories.length +
                " published " +
                (stories.length === 1 ? "entry" : "entries")}
          </span>
          {view && (
            <button className="ar-gold" onClick={() => start()}>
              +{" "}
              {season
                ? editor
                  ? "Add summary"
                  : "Submit summary"
                : grave
                  ? "Add a coach"
                  : editor
                    ? "Add Hall entry"
                    : "Nominate for the Hall"}
            </button>
          )}
        </div>
      </section>
      {desk.login ? (
        <Link
          className="gh-btn"
          href={"/login?redirect=" + encodeURIComponent(paths[kind])}
        >
          League sign-in →
        </Link>
      ) : (
        <Feedback desk={desk} />
      )}
      {view && (
        <>
          {view.owner && (
            <a className="ar-link" href="/commissioner#inbox">
              Commissioner inbox ·{" "}
              {
                view.queue.filter(
                  (r) => r.kind === kind && r.status === "pending",
                ).length
              }{" "}
              awaiting review →
            </a>
          )}
          {editor && (
            <section className="ar-panel">
              <div className="ar-eyebrow">{sections[kind]} · Page manager</div>
              <strong>
                {pending.length
                  ? pending.length + " awaiting review"
                  : "No submissions awaiting review"}
              </strong>
              {pending.map((r) => (
                <Review key={r.id} request={r} desk={desk} />
              ))}
            </section>
          )}
          <div ref={form} className="ar-anchor">
            {draft && (
              <form
                className="ar-panel"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (
                    editor &&
                    !confirm(
                      "Publish to " +
                        sections[kind] +
                        " for all league members?",
                    )
                  )
                    return;
                  if (
                    await desk.save(
                      {
                        action: editor ? "publish" : "submit",
                        kind,
                        fields: values(draft),
                        target: draft.target,
                        base: draft.base,
                      },
                      editor
                        ? "Published to " + sections[kind] + "."
                        : "Sent for review. Nothing has been published.",
                    )
                  ) {
                    set(undefined);
                    form.current?.scrollIntoView({ block: "center" });
                  }
                }}
              >
                <h2>
                  {draft.target
                    ? editor
                      ? "Edit entry"
                      : "Suggest a correction"
                    : season
                      ? "New season summary"
                      : grave
                        ? "Record a departure"
                        : "New nomination"}
                </h2>
                <p>
                  {editor
                    ? "Publishing makes this entry visible to the league immediately."
                    : grave
                      ? "Only you and the commissioner can see this until approved."
                      : "Only you, the page manager and the commissioner can see this until approved."}
                </p>
                <Inputs
                  fields={draft}
                  set={(f) => set({ ...draft, ...f })}
                  kind={kind}
                />
                <div className="ar-row">
                  <button className="ar-gold" disabled={desk.saving}>
                    {editor
                      ? draft.target
                        ? "Publish changes"
                        : "Publish entry"
                      : "Submit for review"}
                  </button>
                  <button type="button" onClick={() => set(undefined)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
          {mine.length > 0 && (
            <details className="ar-panel">
              <summary>
                My submissions ·{" "}
                {mine.filter((r) => r.status === "pending").length} pending
              </summary>
              {mine.map((r) => (
                <div className="ar-game" key={r.id}>
                  <b>{r.title}</b> · {r.status}
                  {r.reason && <p>{r.reason}</p>}
                  {r.status === "returned" && (
                    <button
                      onClick={() =>
                        start(
                          r,
                          view.stories.find((s) => s.id === r.target),
                        )
                      }
                    >
                      Revise
                    </button>
                  )}
                </div>
              ))}
            </details>
          )}
          <div className="ar-controls">
            <input
              type="search"
              aria-label="Search the archive"
              placeholder={
                season ? "Search summaries" : "Find a name or school"
              }
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            <button onClick={() => sort(!old)}>
              {old ? "Oldest first ↑" : "Newest first ↓"}
            </button>
          </div>
          {!(season ? visibleSeasons : list).length && (
            <p>
              {q
                ? "No matching entries."
                : season
                  ? "Approved recaps will appear here. Explore the game archive below."
                  : grave
                    ? "No departures published yet. Submit one entry per coach who quit the league."
                    : "Approved Hall of Fame entries will appear here."}
            </p>
          )}
          {grave && list.length > 1 && (
            <nav className="ar-index" aria-label="Jump to a coach">
              {list.map((s) => (
                <button
                  key={s.id}
                  data-verbatim=""
                  onClick={() => {
                    const card = document.getElementById("entry-" + s.id);
                    card?.focus({ preventScroll: true });
                    card?.scrollIntoView({ block: "start" });
                  }}
                >
                  {s.title}
                  {s.film ? " ▶ Video" : ""}
                </button>
              ))}
            </nav>
          )}
          {season
            ? visibleSeasons.map((g) => (
                <article
                  key={g.items[0]?.id || g.title}
                  className="ar-panel ar-entry ar-anchor"
                  id={
                    "entry-" +
                    (g.items[0]?.id ||
                      g.title
                        .replace(" Genesis Dynasty", "")
                        .replaceAll(" ", "-"))
                  }
                >
                  <header className="season-heading">
                    <div className="ar-eyebrow" data-verbatim="">
                      Season Summary ·{" "}
                      {g.items[0] ? date(g.items[0].created) : g.year}
                      {g.active ? " · In progress" : ""}
                    </div>
                    <h2 data-verbatim="">{g.title}</h2>
                    {g.items[0] && (
                      <p data-verbatim="">
                        By {g.items[0].author}
                        {g.items[0].updatedBy
                          ? " · Updated by " + g.items[0].updatedBy
                          : ""}
                      </p>
                    )}
                  </header>
                  {g.final &&
                    !g.items.some((s) =>
                      /^National championship:/im.test(s.body),
                    ) && (
                      <div className="season-winner">
                        <small>National championship</small>
                        <strong data-verbatim="">{g.final}</strong>
                      </div>
                    )}
                  {g.items.map((s, i) => {
                    const note = s.id === "discord-1455989531038978305";
                    const body = (
                      <>
                        {i > 0 && (
                          <p data-verbatim="">
                            By {s.author} · {date(s.created)}
                            {s.updatedBy ? " · Updated by " + s.updatedBy : ""}
                          </p>
                        )}
                        <Content item={s} view={view} />
                        {actions(s)}
                      </>
                    );
                    return (
                      <div
                        key={s.id}
                        id={i ? "entry-" + s.id : undefined}
                        className="season-part"
                      >
                        {note ? (
                          <details>
                            <summary>League note from {s.author}</summary>
                            {body}
                          </details>
                        ) : (
                          <>
                            {s.id === "discord-1472758879237705790" && (
                              <h3>Season overview</h3>
                            )}
                            {body}
                          </>
                        )}
                      </div>
                    );
                  })}
                  {!g.items.length && (
                    <div className="ar-row">
                      <button
                        onClick={() =>
                          start(undefined, undefined, {
                            title: g.title,
                            year: g.year,
                            body: g.final
                              ? "National championship: " + g.final
                              : "",
                          })
                        }
                      >
                        {editor
                          ? g.final
                            ? "Edit season record"
                            : "Add recap"
                          : "Submit recap"}
                      </button>
                    </div>
                  )}
                </article>
              ))
            : list.map((s) => (
                <article
                  className="ar-panel ar-entry ar-anchor"
                  id={"entry-" + s.id}
                  tabIndex={-1}
                  key={s.id}
                >
                  <div className="ar-eyebrow">
                    {s.year || sections[s.kind]} · {grave ? "Recorded " : ""}
                    {date(s.created)}
                  </div>
                  <h2
                    className={s.title === hallQuote ? "hall-quote" : undefined}
                    data-verbatim={
                      grave || season || kind === "hall" ? "" : undefined
                    }
                  >
                    {s.title}
                    {s.handle && <small> @{s.handle}</small>}
                  </h2>
                  <p>
                    {grave ? "Submitted by " : season ? "By " : ""}
                    {s.author}
                    {s.updatedBy ? " · Updated by " + s.updatedBy : ""}
                  </p>
                  <Content item={s} view={view} />
                  {actions(s)}
                </article>
              ))}
        </>
      )}
      {season && !desk.login && (
        <Board history={history} error={historyError} />
      )}
    </div>
  );
}

function Review({
  request: r,
  desk,
}: {
  request: Omit<Proposal, "user">;
  desk: DeskHook;
}) {
  const [draft, edit] = useState<Fields>(),
    [reason, note] = useState("");
  const view = desk.result!;
  const prior = view.stories.find((s) => s.id === r.target);
  const obsolete = r.target && (!prior || prior.published !== r.base);
  return (
    <details className="ar-review">
      <summary>
        <span className="ar-eyebrow">
          {sections[r.kind]} ·{" "}
          {r.target
            ? "Correction"
            : r.source
              ? "Archive"
              : r.id.startsWith("history-")
                ? "Discord submission"
                : "Website submission"}
        </span>
        <strong>{r.title}</strong>
        <small>
          {r.author} · {date(r.created)}
          {r.photos?.length ? " · " + r.photos.length + " images" : ""}
        </small>
      </summary>
      {prior && (
        <details>
          <summary>Compare with published version</summary>
          <h3>{prior.title}</h3>
          <Content item={prior} view={view} />
        </details>
      )}
      {r.year && <p>{r.year}</p>}
      <Content item={r} view={view} />
      {obsolete && (
        <p role="alert">
          The published entry changed. Return this suggestion for a fresh
          review.
        </p>
      )}
      {draft && <Inputs fields={draft} set={edit} kind={r.kind} />}
      <div className="ar-row">
        <button
          disabled={desk.saving || !!obsolete}
          onClick={() => edit(draft ? undefined : values(r))}
        >
          {draft ? "Undo edits" : "Edit before approval"}
        </button>
        <button
          className="ar-gold"
          disabled={desk.saving || !!obsolete}
          onClick={() => {
            if (
              confirm(
                "Publish this " +
                  sections[r.kind] +
                  " entry to league members?",
              )
            )
              void desk.save(
                { action: "approve", ids: [r.id], fields: draft },
                "Published to " + sections[r.kind] + ".",
              );
          }}
        >
          Approve & publish
        </button>
      </div>
      <div className="ar-controls">
        <input
          aria-label="Review note"
          placeholder="Optional feedback"
          value={reason}
          maxLength={600}
          onChange={(e) => note(e.target.value)}
        />
        <button
          disabled={desk.saving}
          onClick={() => {
            if (
              confirm(
                "Leave this entry unpublished and remove it from pending review?",
              )
            )
              void desk.save(
                { action: "return", ids: [r.id], reason },
                "Entry left unpublished.",
              );
          }}
        >
          {r.source ? "Skip post" : "Return to author"}
        </button>
      </div>
    </details>
  );
}
export function Inbox({ desk }: { desk: DeskHook }) {
  const v = desk.result;
  const [selection, select] = useState<string[]>([]);
  const pending = v?.queue.filter((r) => r.status === "pending") || [];
  const submissions = pending.filter((r) => !r.source);
  return (
    <div className="ar inbox">
      <div className="ar-panel ar-inbox-head">
        <div className="ar-eyebrow">Commissioner · Private</div>
        <h2>Notification center</h2>
        <div className="ar-row">
          <span>
            {submissions.length} member submission
            {submissions.length === 1 ? "" : "s"}
          </span>
          <span>{pending.length - submissions.length} archived posts</span>
          <span>
            {v?.notices.length || 0} weekly alert
            {v?.notices.length === 1 ? "" : "s"}
          </span>
        </div>
        <Feedback desk={desk} />
      </div>
      {v?.owner && (
        <>
          <div className="ar-panel">
            <h2>This week</h2>
            {!v.notices.length && (
              <p>
                No pending extensions, flagged coaches or outstanding matchup
                alerts.
              </p>
            )}
            {v.notices.map((n) => (
              <a className="ar-alert" href={n.url} key={n.label}>
                <strong>
                  {n.count} · {n.label} →
                </strong>
                <span>{n.detail}</span>
              </a>
            ))}
          </div>
          <div className="ar-panel">
            <h2>Member submissions</h2>
            {!submissions.length && (
              <p>No member submissions awaiting approval.</p>
            )}
            {submissions.map((r) => (
              <Review key={r.id} request={r} desk={desk} />
            ))}
          </div>
          {archiveKinds.map((kind) => {
            const posts = pending.filter((r) => r.kind === kind && r.source);
            const ids = posts
              .map((r) => r.id)
              .filter((id) => selection.includes(id));
            return (
              <div className="ar-panel" key={kind}>
                <div className="ar-eyebrow">
                  Discord archive · {posts.length} pending
                </div>
                <div className="ar-row">
                  <h2>{sections[kind]}</h2>
                  <a href={paths[kind]}>View tab →</a>
                </div>
                {posts.length > 0 && (
                  <>
                    <p>
                      Expand posts to review their text and graphics. Bulk
                      approval publishes the original copies. Approve edited
                      posts individually.
                    </p>
                    <div className="ar-row">
                      <button
                        onClick={() =>
                          select(
                            ids.length === posts.length
                              ? []
                              : posts.map((r) => r.id),
                          )
                        }
                      >
                        {ids.length === posts.length
                          ? "Clear selection"
                          : "Select all " + posts.length}
                      </button>
                      <button
                        className="ar-gold"
                        disabled={!ids.length || desk.saving}
                        onClick={async () => {
                          if (
                            confirm(
                              "Publish " +
                                ids.length +
                                " original Discord posts in " +
                                sections[kind] +
                                "? Individual draft edits will not be included.",
                            ) &&
                            (await desk.save(
                              { action: "approve", ids },
                              "Published " + ids.length + " archive entries.",
                            ))
                          )
                            select([]);
                        }}
                      >
                        Publish selected ({ids.length})
                      </button>
                    </div>
                    {kind === "graveyard" && (
                      <p>
                        Review each post for a confirmed departure. Skip chat
                        replies or duplicates. Use Edit before approval to add
                        the coach’s school and departure date.
                      </p>
                    )}
                    {posts.map((r) => (
                      <div className="ar-import" key={r.id}>
                        <input
                          type="checkbox"
                          checked={ids.includes(r.id)}
                          aria-label={"Select " + r.title}
                          onChange={(e) =>
                            select(
                              e.target.checked
                                ? [...selection, r.id]
                                : selection.filter((id) => id !== r.id),
                            )
                          }
                        />
                        <Review request={r} desk={desk} />
                      </div>
                    ))}
                  </>
                )}
              </div>
            );
          })}
          <details className="ar-panel">
            <summary>Review history</summary>
            {v.queue
              .filter((r) => r.status !== "pending")
              .sort((a, b) => (b.decided || "").localeCompare(a.decided || ""))
              .map((r) => (
                <details key={r.id} className="ar-game">
                  <summary>
                    {r.status === "returned" ? "Unpublished" : "Approved"} ·{" "}
                    {r.title} · {date(r.decided!)}
                  </summary>
                  <p>
                    {r.reason || "Original submission"} · {r.author}
                  </p>
                  <Content item={r} view={v} />
                  {r.status === "returned" && r.source && (
                    <button
                      onClick={() =>
                        void desk.save(
                          { action: "reopen", id: r.id },
                          "Restored to the review queue.",
                        )
                      }
                    >
                      Reopen for review
                    </button>
                  )}
                </details>
              ))}
          </details>
        </>
      )}
    </div>
  );
}
