"use client";
/* eslint-disable @next/next/no-img-element -- Short-lived private URLs must bypass shared image optimization. */
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import { browserSession } from "@/lib/supabaseClient";
import { type Edit, type Photo, type View, themes } from "@/lib/imageGallery";
import { CFB_TEAMS } from "@/lib/cfbTeams";

const endpoint = "/api/genesis/images";
const date = (p: Photo) =>
  new Date(p.date).toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const statusText = {
  pending: "Review",
  published: "Published",
  hidden: "Hidden",
};
const options = (list: string[]) =>
  Array.from(new Set(list.filter(Boolean)))
    .sort()
    .map((v) => <option key={v}>{v}</option>);
async function request(path: string, body?: object) {
  const session = await browserSession();
  if (!session) throw Error("Please sign in again.");
  const response = await fetch(endpoint + path, {
    method: body ? "PUT" : "GET",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.access_token,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json();
  if (!response.ok) throw Error(json.error || "Refresh and retry.");
  return json;
}
export default function Gallery() {
  const { result, busy, error, login, refresh } =
    useCommissionerFeed<View>(endpoint);
  const [selected, choose] = useState("");
  const [search, find] = useState("");
  const [author, byAuthor] = useState("");
  const [category, byCategory] = useState("");
  const [team, byTeam] = useState("");
  const [season, bySeason] = useState("");
  const [status, byStatus] = useState("");
  const [reverse, oldest] = useState(false);
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState("");
  const [limit, more] = useState(48);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const id = params.get("image");
    const contributor = params.get("author");
    const query = params.get("q");
    if (!id && (contributor || query)) {
      requestAnimationFrame(() => {
        if (contributor) byAuthor(contributor);
        if (query) find(query);
      });
    }
    if (id && /^[a-f0-9]{64}$/.test(id))
      requestAnimationFrame(() => choose(id));
  }, []);
  const [sheet, showSheet] =
    useState<{ index: number; url: string; proof: string }[]>();
  useEffect(() => {
    if (
      !result?.owner ||
      !new URLSearchParams(location.search).has("gameReview")
    )
      return;
    void request("?gameReview=1")
      .then((d) => showSheet(d.items))
      .catch(() => setIssue("Review unavailable"));
  }, [result?.owner]);
  const all = result?.photos || [];
  const query = search.trim().toLowerCase();
  const filtered = all.filter(
    (p) =>
      (!team || team === p.team) &&
      (!status || p.status === status) &&
      (!author || p.author === author) &&
      (!season || season === p.season) &&
      (!category || p.category === category) &&
      [
        p.author,
        p.author.replace(/\s+/g, ""),
        p.caption,
        p.season,
        p.team,
        p.category,
        date(p),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query),
  );
  if (reverse) filtered.reverse();
  const index = filtered.findIndex((p) => p.id === selected);
  const hasMore = filtered.length > limit;
  useEffect(() => {
    const el = end.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) more((n) => n + 48);
      },
      { rootMargin: "700px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, limit]);
  const title = (
    <div className="ig-title">
      <div>
        <div className="gh-kicker">
          <i />
          Genesis Dynasty · Media vault
        </div>
        <h1>
          ChatGPT <em>Imaging</em>
        </h1>
      </div>
      {result && (
        <button
          className="ig-control"
          disabled={busy}
          onClick={() => {
            setIssue("");
            void refresh();
          }}
        >
          {busy ? "Updating…" : "↻ Refresh"}
        </button>
      )}
    </div>
  );
  if (!result)
    return (
      <div className="ig">
        {title}
        {login ? (
          <Link
            className="gh-btn"
            href={{
              pathname: "/login",
              query: { redirect: "/history/images" + window.location.search },
            }}
          >
            League sign-in →
          </Link>
        ) : error ? (
          <p role="alert">
            {error}{" "}
            <button className="ig-control" onClick={refresh}>
              Retry
            </button>
          </p>
        ) : (
          <p>Opening the archive…</p>
        )}
      </div>
    );
  if (result.owner && sheet)
    return (
      <div className="ig" style={{ maxWidth: 1100, margin: "auto" }}>
        <h1>Game day review · {sheet.length}</h1>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(10,minmax(0,1fr))",
            gap: 3,
          }}
        >
          {sheet.map((x) => (
            <div
              key={x.index}
              style={{
                textAlign: "center",
                background: "#252629",
                minWidth: 0,
              }}
            >
              <img
                src={x.url}
                alt={"Review " + x.index}
                style={{
                  display: "block",
                  width: "100%",
                  height: 94,
                  objectFit: "contain",
                }}
              />
              <strong
                style={{
                  font: "bold 14px Arial",
                  color: x.proof === "size" ? "white" : "gold",
                }}
              >
                {x.index} {x.proof}
              </strong>
            </div>
          ))}
        </div>
      </div>
    );
  const d = result;
  const today = all.find((p) => p.id === d.today && p.status === "published");
  const pending = all.filter((p) => p.status === "pending").length;
  function close() {
    choose("");
    const url = new URL(location.href);
    if (url.searchParams.has("image")) {
      url.searchParams.delete("image");
      history.replaceState(history.state, "", url);
    }
  }
  async function save(edit: Edit) {
    setSaving(true);
    setIssue("");
    try {
      await request("", { edit, revision: d.revision });
      close();
      await refresh();
    } catch (err) {
      setIssue(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }
  function reset() {
    const url = new URL(location.href);
    url.searchParams.delete("author");
    url.searchParams.delete("q");
    history.replaceState(history.state, "", url);
    find("");
    byAuthor("");
    bySeason("");
    byTeam("");
    byStatus("");
    byCategory("");
    more(48);
  }
  const filter = !!(team || status || category || author || season || search);
  return (
    <div className="ig">
      {title}
      <div className="ig-info">
        {all.length} {all.length === 1 ? "image" : "images"} ·{" "}
        {new Set(all.map((p) => p.author)).size} contributors
        {d.name && " · #" + d.name}
        {d.importing && d.owner && " · Syncing history"}
      </div>
      {today && (
        <button
          className="ig-today"
          onClick={() => {
            reset();
            choose(today.id);
          }}
        >
          <img alt="" src={d.urls[today.id]} />
          <span>
            <strong>On This Day</strong>
            <span data-verbatim>
              {date(today)} · {today.author}
            </span>
          </span>
          <span>View Image →</span>
        </button>
      )}
      {d.owner && (
        <details className="ig-admin">
          <summary>
            Commissioner · {pending} awaiting review ·{" "}
            {d.auto ? "Auto-publish on" : "Review imports"}
          </summary>
          <p>
            Only you can see pending and hidden images. Open a photo to edit its
            tags or visibility.{" "}
            {d.skipped > 0 && d.skipped + " posts or files need another check."}
          </p>
          <div className="ig-tools">
            <button
              disabled={saving || !d.name}
              onClick={() => {
                if (
                  d.auto ||
                  window.confirm(
                    "Publish future imports to signed-in Genesis coaches automatically? Existing pending images will stay in review.",
                  )
                )
                  void save({ action: "mode", auto: !d.auto });
              }}
            >
              {d.auto ? "Review future images" : "Auto-publish future images"}
            </button>
            {pending > 0 && (
              <button
                disabled={saving}
                onClick={() => {
                  if (
                    window.confirm(
                      "Publish all " +
                        pending +
                        " pending images to Genesis coaches? Hidden images will stay hidden.",
                    )
                  )
                    void save({ action: "publishPending" });
                }}
              >
                Publish all {pending} pending
              </button>
            )}
          </div>
        </details>
      )}
      {issue && <p role="alert">{issue}</p>}
      {all.length > 0 && (
        <>
          <div className="ig-tools">
            <input
              type="search"
              aria-label="Search gallery"
              placeholder="Search captions, teams, coaches…"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
            <button aria-pressed={reverse} onClick={() => oldest(!reverse)}>
              {reverse ? "Oldest first ↑" : "Newest first ↓"}
            </button>
          </div>
          <div className="ig-tools ig-filters">
            {d.owner && (
              <select
                aria-label="Visibility"
                value={status}
                onChange={(e) => byStatus(e.target.value)}
              >
                <option value="">All images</option>
                <option value="pending">Review ({pending})</option>
                <option value="published">Published</option>
                <option value="hidden">Hidden</option>
              </select>
            )}
            <select
              aria-label="Contributor"
              value={author}
              onChange={(e) => byAuthor(e.target.value)}
            >
              <option value="">All contributors</option>
              {options(all.map((p) => p.author))}
            </select>
            {all.some((p) => p.team) && (
              <select
                aria-label="Team"
                value={team}
                onChange={(e) => byTeam(e.target.value)}
              >
                <option value="">All teams</option>
                {options(all.map((p) => p.team))}
              </select>
            )}
            {all.some((p) => p.season) && (
              <select
                aria-label="Season"
                value={season}
                onChange={(e) => bySeason(e.target.value)}
              >
                <option value="">All seasons</option>
                {options(all.map((p) => p.season))}
              </select>
            )}
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => byCategory(e.target.value)}
            >
              <option value="">All categories</option>
              {options(all.map((p) => p.category))}
            </select>
            {filter && (
              <button onClick={reset}>Clear · {filtered.length} results</button>
            )}
          </div>
        </>
      )}
      {!all.length ? (
        <p className="ig-empty">
          {d.owner
            ? "Waiting for the first image sync from Discord."
            : "The first gallery photos are awaiting publication."}
        </p>
      ) : !filtered.length ? (
        <p className="ig-empty">No images match these filters.</p>
      ) : null}
      {selected && index === -1 && (
        <p>
          That photo is unavailable in this view.{" "}
          <button className="ig-control" onClick={close}>
            Dismiss
          </button>
        </p>
      )}
      <Wall photos={filtered.slice(0, limit)} data={d} choose={choose} />
      <div ref={end}>
        {hasMore && (
          <button className="ig-control" onClick={() => more((n) => n + 48)}>
            Show more
          </button>
        )}
      </div>
      {index !== -1 && (
        <Viewer
          p={filtered[index]}
          data={d}
          index={index}
          count={filtered.length}
          close={close}
          step={(n) =>
            choose(filtered[(index + n + filtered.length) % filtered.length].id)
          }
          save={save}
          issue={issue}
          saving={saving}
        />
      )}
    </div>
  );
}

function Wall({
  photos,
  data,
  choose,
}: {
  photos: Photo[];
  data: View;
  choose: (id: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(360);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      resize(entry.contentRect.width),
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const cols = Math.min(5, Math.max(2, Math.floor(width / 235)));
  const gap = width < 600 ? 9 : 15;
  const size = (width - gap * (cols - 1)) / cols;
  const heights = Array(cols).fill(0) as number[];
  const cards = photos.map((p, i) => {
    const col = heights.indexOf(Math.min(...heights));
    const top = heights[col];
    const height = Math.max(92, (size * p.height) / p.width);
    heights[col] += height + gap;
    return (
      <button
        key={p.id}
        type="button"
        className="ig-tile"
        aria-label={"View " + (p.caption || "photo") + " by " + p.author}
        onClick={() => choose(p.id)}
        style={{ top, left: col * (size + gap), width: size, height }}
      >
        <img
          src={data.urls[p.id]}
          alt={p.caption || "Genesis art by " + p.author}
          width={p.width}
          height={p.height}
          loading={i < 8 ? "eager" : "lazy"}
          decoding="async"
        />
        {data.owner && p.status !== "published" && (
          <small>{statusText[p.status]}</small>
        )}
        <span>
          <strong>{p.author}</strong>
          <time>{date(p)}</time>
        </span>
      </button>
    );
  });
  return (
    <div ref={ref} className="ig-wall" style={{ height: Math.max(...heights) }}>
      {cards}
    </div>
  );
}

function Viewer({
  p,
  data,
  index,
  count,
  close,
  step,
  save,
  saving,
  issue,
}: {
  p: Photo;
  data: View;
  index: number;
  count: number;
  close: () => void;
  step: (n: number) => void;
  save: (e: Edit) => Promise<void>;
  saving: boolean;
  issue: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<[number, number] | null>(null);
  const [asset, load] = useState<{
    id: string;
    url: string;
    download: string;
  }>();
  const [notice, show] = useState("");
  useEffect(() => {
    const el = dialog.current!;
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    el.showModal();
    return () => {
      el.close();
      document.body.style.overflow = scroll;
    };
  }, []);
  useEffect(() => {
    let active = true;
    const read = () =>
      request("?image=" + p.id)
        .then((r) => {
          if (active) load({ ...r, id: p.id });
        })
        .catch(() => {
          if (active) show("Full image unavailable. Refresh and retry.");
        });
    void read();
    const timer = setInterval(read, 480000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [p.id]);
  const full = asset?.id === p.id ? asset : null;
  function next(n: number) {
    show("");
    step(n);
  }
  async function share() {
    const url = location.origin + "/history/images?image=" + p.id;
    try {
      if (navigator.share)
        await navigator.share({ title: "Genesis · ChatGPT Imaging", url });
      else {
        await navigator.clipboard.writeText(url);
        show("League link copied.");
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError")
        show("Link unavailable. Try again.");
    }
  }
  return (
    <dialog
      className="ig-view"
      ref={dialog}
      aria-label="Image viewer"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).matches("input,textarea,select")) return;
        if (e.key === "ArrowRight") next(1);
        if (e.key === "ArrowLeft") next(-1);
      }}
    >
      <div className="ig-viewbar">
        <span>
          {index + 1} / {count}
        </span>
        <div className="ig-tools">
          {full && (
            <a href={full.download} download>
              Save image
            </a>
          )}
          {p.status === "published" && <button onClick={share}>Share</button>}
          <button aria-label="Close image" onClick={close}>
            ✕
          </button>
        </div>
      </div>
      <div
        className="ig-stage"
        onTouchStart={(e) => {
          start.current =
            e.touches.length === 1
              ? [e.touches[0].clientX, e.touches[0].clientY]
              : null;
        }}
        onTouchEnd={(e) => {
          if (!start.current) return;
          const dx = e.changedTouches[0].clientX - start.current[0],
            dy = e.changedTouches[0].clientY - start.current[1];
          if (Math.abs(dx) > 55 && Math.abs(dx) > 1.5 * Math.abs(dy))
            next(dx < 0 ? 1 : -1);
          start.current = null;
        }}
      >
        <img
          key={p.id}
          src={full?.url || data.urls[p.id]}
          alt={p.caption || "Genesis art by " + p.author}
        />
        {count > 1 && (
          <>
            <button aria-label="Previous image" onClick={() => next(-1)}>
              ‹
            </button>
            <button aria-label="Next image" onClick={() => next(1)}>
              ›
            </button>
          </>
        )}
      </div>
      <div className="ig-detail">
        <strong>{p.author}</strong> · {date(p)} ·{" "}
        {[p.category, p.team, p.season].filter(Boolean).join(" · ")}
        {p.caption && <p className="ui-caption">{p.caption}</p>}
        {notice && <p role="status">{notice}</p>}
        {data.owner && (
          <details key={p.id} open={p.status === "pending"}>
            <summary>Commissioner · {statusText[p.status]} · Edit</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const fields = new FormData(e.currentTarget);
                const submit = (e.nativeEvent as SubmitEvent)
                  .submitter as HTMLButtonElement;
                if (
                  submit?.value === "published" &&
                  p.status !== "published" &&
                  !window.confirm("Publish this photo to Genesis coaches?")
                )
                  return;
                void save({
                  action: "review",
                  id: p.id,
                  caption: String(fields.get("caption")),
                  category: String(fields.get("category")),
                  team: String(fields.get("team")),
                  season: String(fields.get("season")),
                  status: (submit?.value || p.status) as Photo["status"],
                });
              }}
            >
              <div className="ig-tools">
                <button disabled={saving} value="published">
                  {p.status === "published" ? "Save changes" : "Publish"}
                </button>
                {p.status !== "hidden" && (
                  <button disabled={saving} value="hidden">
                    Hide
                  </button>
                )}
                {p.status !== "published" && (
                  <button disabled={saving} value={p.status}>
                    Save privately
                  </button>
                )}
              </div>
              <div className="ig-tools">
                <select aria-label="Tag team" name="team" defaultValue={p.team}>
                  <option value="">No team</option>
                  {options(CFB_TEAMS.map((t) => t.name))}
                </select>
                <select
                  aria-label="Tag category"
                  name="category"
                  defaultValue={p.category}
                >
                  {options([...themes])}
                </select>
                <input
                  aria-label="Tag season"
                  name="season"
                  defaultValue={p.season}
                  placeholder="Season"
                  pattern="20[2-9][0-9]"
                  inputMode="numeric"
                  maxLength={4}
                />
              </div>
              <textarea
                aria-label="Edit caption"
                placeholder="Caption"
                name="caption"
                maxLength={2000}
                defaultValue={p.caption}
              />
              {issue && <p role="alert">{issue}</p>}
            </form>
          </details>
        )}
      </div>
    </dialog>
  );
}
