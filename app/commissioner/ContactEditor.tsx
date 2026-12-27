"use client";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import {
  fields,
  labels,
  zones,
  type Contact,
  type ContactUpdate,
} from "@/lib/contactFields";
import type { Directory } from "@/lib/coachDirectory";

async function contacts(update?: ContactUpdate) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error("Sign in as commissioner.");
  const res = await fetch("/api/genesis/contacts", {
    method: update ? "PUT" : "GET",
    cache: "no-store",
    headers: {
      Authorization: "Bearer " + session.access_token,
      "Content-Type": "application/json",
    },
    body: update ? JSON.stringify(update) : undefined,
  });
  const body = await res.json();
  if (!res.ok) throw Error(body.error || "Cannot load contacts.");
  return body;
}
export function ContactEditor({
  player,
  close,
}: {
  player: { id: number; team?: string; name: string };
  close: (message?: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [initial, set] = useState<{ revision: string; row: Contact }>();
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    let active = true;
    const node = dialog.current!;
    node.showModal();
    contacts()
      .then((d: Directory & { revision: string }) => {
        const row = d.rows.find(
          (r) => r.id === player.id && r.team === player.team,
        );
        if (!row || !d.revision)
          throw Error("Refresh the roster and sign in as commissioner.");
        if (active) set({ revision: d.revision, row });
      })
      .catch((e) => {
        if (active) warn(e.message);
      });
    return () => {
      active = false;
      node.close();
    };
  }, [player.id, player.team]);
  async function save(form: FormData | null) {
    if (!initial || busy) return;
    const changes = form
      ? Object.fromEntries(
          fields
            .filter((k) => k !== "dynastyName")
            .map((k) => [k, String(form.get(k) || "").trim()])
            .filter(([k, v]) => v !== (initial.row[k as keyof Contact] ?? "")),
        )
      : null;
    wait(true);
    warn("");
    try {
      if (!changes || Object.keys(changes).length)
        await contacts({ id: player.id, revision: initial.revision, changes });
      close(
        player.team +
          (form ? " contact saved." : " automatic contact details restored."),
      );
    } catch (e) {
      warn(e instanceof Error ? e.message : "Save failed.");
      wait(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="gr-contact"
      aria-labelledby="contact-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="wp-tag">
        {player.team} · {player.name}
      </div>
      <h2 id="contact-title">Edit contact</h2>
      <p>
        Only changed fields override the directory. Clearing a field hides its
        value. Sign-in and Discord linking stay the same.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(new FormData(e.currentTarget));
        }}
      >
        {initial
          ? fields
              .filter((k) => k !== "dynastyName")
              .map((k) => (
                <label key={k}>
                  {labels[k]}
                  {k === "zone" || k === "platform" ? (
                    <select name={k} defaultValue={initial.row[k] ?? ""}>
                      <option value="">Unconfirmed</option>
                      {k === "zone" ? (
                        Object.keys(zones).map((z) => (
                          <option key={z}>{z}</option>
                        ))
                      ) : (
                        <>
                          <option value="PS">PlayStation</option>
                          <option>Xbox</option>
                          <option>PC</option>
                        </>
                      )}
                    </select>
                  ) : (
                    <input
                      name={k}
                      required={k === "name"}
                      defaultValue={initial.row[k] ?? ""}
                      maxLength={80}
                      autoComplete="off"
                      spellCheck={false}
                    />
                  )}
                </label>
              ))
          : !error && <p>Loading contacts…</p>}
        {error && <p role="alert">{error}</p>}
        <div className="gr-actions">
          <button type="submit" className="wp-main" disabled={!initial || busy}>
            {busy ? "Saving…" : "Save contact"}
          </button>
          <button type="button" disabled={busy} onClick={() => close()}>
            Cancel
          </button>
          {initial && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Remove all manual contact edits for " +
                      player.name +
                      " and restore automatic directory values?",
                  )
                )
                  void save(null);
              }}
            >
              Restore automatic values
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
