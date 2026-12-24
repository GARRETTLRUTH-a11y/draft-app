"use client";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { TeamLogo } from "@/components/School";
import { limits } from "@/lib/historyDesk";
import {
  coachBucket,
  maxPhotos,
  maxPhoto,
  maxVideo,
  mediaTypes,
  type Departure,
  type Ext,
} from "@/lib/coachDeparture";
import "./departure.css";

type Picked = { file: File; url: string; ext: Ext; path?: string };
async function archive(action: string, key: string, data: object) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error("Sign in as commissioner.");
  const r = await fetch("/api/genesis/archive", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify({ action, key, ...data }),
    signal: AbortSignal.timeout(45000),
  });
  const result = await r.json();
  if (!r.ok)
    throw Error(result.error || "Check the Graveyard before trying again.");
  return result;
}
// Resize locally so photos stay small and GPS metadata never gets published.
async function photo(url: string) {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    throw Error("This photo could not be read. Try a JPEG, PNG or WebP file.");
  }
  const scale = Math.min(
    1,
    2048 / Math.max(image.naturalWidth, image.naturalHeight),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Could not prepare the photo.");
  ctx.fillStyle = "#151619";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, "image/jpeg", 0.9),
  );
  if (!blob || blob.size > maxPhoto) throw Error("Choose a smaller photo.");
  return blob;
}
export function DepartureEditor({
  draft,
  close,
}: {
  draft: Departure;
  close: (published: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    urls = useRef(new Set<string>()),
    saving = useRef(false);
  const [school, setSchool] = useState(draft.school),
    [body, write] = useState(""),
    [files, setFiles] = useState<Picked[]>([]),
    [error, warn] = useState(""),
    [progress, setProgress] = useState("");
  const count = files.filter((f) => f.ext === "jpg").length;
  const busy = !!progress;
  useEffect(() => {
    const node = dialog.current!,
      active = urls.current;
    node.showModal();
    return () => {
      node.close();
      for (const url of active) URL.revokeObjectURL(url);
      active.clear();
    };
  }, []);
  function skip() {
    if (saving.current) return;
    if (
      (files.length || body.trim()) &&
      !confirm("Discard this draft? You can start again from Coaching History.")
    )
      return;
    close(false);
  }
  function attach(input: HTMLInputElement, video = false) {
    const chosen = Array.from(input.files ?? []);
    input.value = "";
    warn("");
    if (!chosen.length) return;
    if (!video && count + chosen.length > maxPhotos)
      return warn("Choose up to six photos in total.");
    if (video && files.length > count)
      return warn("Remove the current video first.");
    const additions: Picked[] = [];
    for (const file of chosen) {
      const ext: Ext = !video
        ? "jpg"
        : /\.mov$/i.test(file.name) || file.type === "video/quicktime"
          ? "mov"
          : /\.webm$/i.test(file.name) || file.type === "video/webm"
            ? "webm"
            : "mp4";
      if (
        video &&
        !/\.(mov|webm|mp4|m4v)$/i.test(file.name) &&
        !["video/quicktime", "video/mp4", "video/webm"].includes(file.type)
      )
        return warn("Use a MOV, WebM or MP4 video.");
      if (!video && !/^image\/(jpeg|png|webp|heic|heif|gif)$/.test(file.type))
        return warn("Choose a JPEG, PNG, WebP or supported phone photo.");
      if (!file.size || file.size > (video ? maxVideo : 25 * 1024 * 1024))
        return warn(
          video
            ? "Choose a video up to 50 MB."
            : "Choose photos up to 25 MB each.",
        );
      additions.push({ file, ext, url: "" });
    }
    for (const item of additions) {
      item.url = URL.createObjectURL(item.file);
      urls.current.add(item.url);
    }
    setFiles([...files, ...additions]);
  }
  async function submit(form: FormData) {
    if (saving.current) return;
    saving.current = true;
    warn("");
    setProgress("Preparing Entry…");
    try {
      const pending = files.filter((f) => !f.path);
      if (pending.length) {
        const { tickets } = await archive("prepareCoachUploads", draft.key, {
          types: pending.map((f) => f.ext),
        });
        for (const [i, item] of pending.entries()) {
          setProgress("Uploading " + (i + 1) + " of " + pending.length + "…");
          const blob =
            item.ext === "jpg"
              ? await photo(item.url)
              : item.file.slice(0, item.file.size, mediaTypes[item.ext]);
          const { path, token } = tickets[i];
          const { error } = await supabase.storage
            .from(coachBucket)
            .uploadToSignedUrl(path, token, blob, {
              contentType: mediaTypes[item.ext],
              cacheControl: "0",
            });
          if (error)
            throw Error(
              "Upload failed for " +
                item.file.name +
                ". Retry or choose a smaller file.",
            );
          item.path = path;
        }
      }
      setProgress("Publishing…");
      const result = await archive("publishDeparture", draft.key, {
        fields: {
          school,
          body:
            body.trim() || "Left the league during " + form.get("year") + ".",
          leftOn: form.get("leftOn"),
          year: form.get("year"),
        },
        media: files.map((f) => f.path),
      });
      if (!result.published)
        throw Error("Check the Graveyard before retrying.");
      close(true);
    } catch (e) {
      warn(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "Save unconfirmed. Check the Graveyard before retrying.",
      );
    } finally {
      saving.current = false;
      setProgress("");
    }
  }
  return (
    <dialog
      ref={dialog}
      className="gr-contact gr-depart"
      aria-labelledby="depart-title"
      onCancel={(e) => {
        e.preventDefault();
        skip();
      }}
    >
      <div className="wp-tag">Commissioner · Coach Graveyard</div>
      <h2 id="depart-title">Add {draft.name} to the Graveyard?</h2>
      <p>
        The roster change is complete. Publish for league members now, or come
        back through Coaching History.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(new FormData(e.currentTarget));
        }}
      >
        <fieldset disabled={busy}>
          <div className="gr-path" aria-label="Team history">
            {school
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
              .map((s, i) => (
                <span key={i}>
                  {i > 0 && <b aria-hidden>→</b>}
                  <TeamLogo name={s} size={28} />
                  {s}
                </span>
              ))}
          </div>
          <label>
            Team History
            <input
              maxLength={500}
              value={school}
              onChange={(e) => setSchool(e.target.value)}
              placeholder="Schools in order, separated by commas"
            />
          </label>
          <small>
            Review recorded schools and add any missing stops, separated by
            commas.
          </small>
          <div className="gr-dates">
            <label>
              Season &amp; Week
              <input
                name="year"
                maxLength={limits.year}
                required
                defaultValue={draft.year}
              />
            </label>
            <label>
              Departure Date
              <input
                name="leftOn"
                type="date"
                required
                defaultValue={draft.leftOn}
              />
            </label>
          </div>
          <label>
            Write-Up
            <textarea
              rows={5}
              maxLength={limits.body}
              value={body}
              onChange={(e) => write(e.target.value)}
              placeholder="What will the league remember about this coach?"
            />
          </label>
          <button
            type="button"
            className="gr-lines"
            onClick={() =>
              write(
                (
                  body.trimEnd() +
                  "\n\nCause of Death: \nManner of Death: \nLast Words: "
                ).trimStart(),
              )
            }
            disabled={
              /^(Cause of Death|Manner of Death|Last Words):/im.test(body) ||
              body.length > limits.body - 60
            }
          >
            + Add Graveyard Prompts
          </button>
          <div className="gr-dates">
            <label>
              Photos · {count} of 6
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                disabled={count === maxPhotos}
                onChange={(e) => attach(e.currentTarget)}
              />
            </label>
            <label>
              Video · Up to 50 MB
              <input
                type="file"
                accept="video/mp4,video/quicktime,video/webm,.mov,.mp4,.webm"
                disabled={files.length > count}
                onChange={(e) => attach(e.currentTarget, true)}
              />
            </label>
          </div>
          <small>
            MP4 works best across devices. MOV and WebM are also accepted.
            Videos are shared as uploaded.
          </small>
          {files.length > 0 && (
            <div className="gr-previews">
              {files.map((f) => (
                <div key={f.url}>
                  {f.ext === "jpg" ? (
                    <div
                      role="img"
                      aria-label={f.file.name}
                      style={{ backgroundImage: "url(" + f.url + ")" }}
                    />
                  ) : (
                    <video
                      aria-label={f.file.name}
                      src={f.url}
                      controls
                      playsInline
                      preload="metadata"
                    />
                  )}
                  <small>{f.file.name}</small>
                  <button
                    type="button"
                    aria-label={"Remove " + f.file.name}
                    onClick={() => {
                      URL.revokeObjectURL(f.url);
                      urls.current.delete(f.url);
                      setFiles(files.filter((x) => x !== f));
                      warn("");
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="gr-actions">
            <button
              className="wp-main"
              disabled={!body.trim() && !files.length}
            >
              {progress || "Publish to Graveyard"}
            </button>
            <button type="button" onClick={skip}>
              Skip for Now
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
